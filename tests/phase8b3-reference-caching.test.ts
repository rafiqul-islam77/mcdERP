import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()

function createFakeNextCache() {
  const store = new Map<string, { value: any; tags: string[]; revalidate: number; createdAt: number }>()
  const invalidatedTags: string[] = []
  let throwOnRevalidate = false

  return {
    store,
    invalidatedTags,
    setThrowOnRevalidate(v: boolean) {
      throwOnRevalidate = v
    },
    exports: {
      unstable_cache(fn: () => Promise<any>, keyParts: string[], opts: { tags: string[]; revalidate: number }) {
        const key = JSON.stringify(keyParts)
        return async () => {
          const hit = store.get(key)
          if (hit) return hit.value
          const value = await fn()
          store.set(key, {
            value,
            tags: opts.tags,
            revalidate: opts.revalidate,
            createdAt: Date.now(),
          })
          return value
        }
      },
      revalidateTag(tag: string) {
        if (throwOnRevalidate) {
          throw new Error('simulated revalidateTag outage')
        }
        invalidatedTags.push(tag)
        for (const [k, entry] of store.entries()) {
          if (entry.tags.includes(tag)) {
            store.delete(k)
          }
        }
      },
      revalidatePath() {},
    },
  }
}

function loadWithMocks(specifier: string, mocks: Record<string, any>) {
  const originals = new Map<string, any>()
  for (const [name, fakeExports] of Object.entries(mocks)) {
    const resolved = require.resolve(name)
    originals.set(resolved, require.cache[resolved])
    require.cache[resolved] = {
      id: resolved,
      filename: resolved,
      loaded: true,
      exports: fakeExports,
    } as any
  }
  const target = require.resolve(specifier)
  const origTarget = require.cache[target]
  delete require.cache[target]
  const mod = require(specifier)
  const restore = () => {
    if (origTarget) require.cache[target] = origTarget
    else delete require.cache[target]
    for (const [resolved, orig] of originals.entries()) {
      if (orig) require.cache[resolved] = orig
      else delete require.cache[resolved]
    }
  }
  return { mod, restore }
}

test('Phase 8B-3: unstable_cache hit/miss, selective tag invalidation, and no caching of failed queries', async () => {
  const fakeCache = createFakeNextCache()
  const counts: Record<string, number> = {}
  let failSettings = false

  const tables: Record<string, any[]> = {
    floors: [
      { id: 'f1', name: 'Floor 1', code: 'FL-1', active: true, sort_order: 1, floor_locations: { name: 'Bldg A' } },
      { id: 'f2', name: 'Floor 2', code: 'FL-2', active: true, sort_order: 2, floor_locations: { name: 'Bldg B' } },
    ],
    normal_needle_items: [
      { id: 'n1', item_code: 'SN-001', needle_type: 'DBx1', size_dia: '14', brand: 'ORGAN', unit_price_usd: 0.1, active: true },
    ],
    idle_needle_items: [],
    normal_needle_floor_assignments: [
      { id: 'a1', floor_id: 'f1', needle_item_id: 'n1', entry_type: 'running' },
      { id: 'a2', floor_id: 'f2', needle_item_id: 'n1', entry_type: 'running' },
    ],
    idle_needle_floor_assignments: [],
    system_settings: [
      { setting_key: 'total_needle_booth', setting_value: '14' },
      { setting_key: 'total_manpower', setting_value: '28' },
    ],
  }

  const mockAdmin = {
    from(table: string) {
      counts[table] = (counts[table] || 0) + 1
      let rangeSlice: [number, number] | null = null
      const q: any = {
        select() { return q },
        in() { return q },
        order() { return q },
        range(f: number, t: number) { rangeSlice = [f, t]; return q },
        then(onF: any, onR: any) {
          if (table === 'system_settings' && failSettings) {
            return Promise.resolve({ data: null, error: { code: '57014', message: 'db timeout' } }).then(onF, onR)
          }
          let rows = [...(tables[table] || [])]
          if (rangeSlice) rows = rows.slice(rangeSlice[0], rangeSlice[1] + 1)
          return Promise.resolve({ data: rows, error: null }).then(onF, onR)
        },
      }
      return q
    },
  }

  const { mod, restore } = loadWithMocks('@/lib/cache/reference-cache', {
    'next/cache': fakeCache.exports,
    '@/lib/supabase/admin': { getAdminClient: () => mockAdmin },
  })

  try {
    assert.equal(mod.REF_CACHE_TTL_SECONDS.MASTER_DATA, 600)
    assert.equal(mod.REF_CACHE_TTL_SECONDS.PUBLIC_SETTINGS, 300)

    // 1. Cold miss queries DB once per dataset
    const floors1 = await mod.getCachedFloorsWithLocations()
    const items1 = await mod.getCachedNormalNeedleItems()
    const assign1 = await mod.getCachedNormalNeedleAssignments()
    assert.equal(floors1.length, 2)
    assert.equal(items1.length, 1)
    assert.equal(assign1.length, 2)
    assert.equal(counts.floors, 1)
    assert.equal(counts.normal_needle_items, 1)
    assert.equal(counts.normal_needle_floor_assignments, 1)

    // 2. Warm hit executes 0 DB queries
    const floors2 = await mod.getCachedFloorsWithLocations()
    const items2 = await mod.getCachedNormalNeedleItems()
    assert.deepEqual(floors2, floors1)
    assert.deepEqual(items2, items1)
    assert.equal(counts.floors, 1)
    assert.equal(counts.normal_needle_items, 1)

    // 3. Selective invalidation: invalidating FLOORS does NOT evict normal_needle_items
    mod.revalidateReferenceTags([mod.REF_CACHE_TAGS.FLOORS])
    await mod.getCachedFloorsWithLocations()
    await mod.getCachedNormalNeedleItems()
    assert.equal(counts.floors, 2)
    assert.equal(counts.normal_needle_items, 1)

    // 4. Failed query throws and is NEVER cached as empty
    failSettings = true
    await assert.rejects(
      () => mod.getCachedPublicSettingsRows(),
      (err: any) => err?.code === '57014' && /db timeout/.test(String(err?.message || ''))
    )
    failSettings = false
    const settingsAfterRecovery = await mod.getCachedPublicSettingsRows()
    assert.equal(settingsAfterRecovery.length, 2)
    assert.equal(counts.system_settings, 2)

    // 5. Post-commit revalidateTag failure logs & swallows (never reports committed DB write as failed)
    fakeCache.setThrowOnRevalidate(true)
    const origErr = console.error
    console.error = () => {}
    try {
      assert.doesNotThrow(() => mod.revalidateReferenceTags([mod.REF_CACHE_TAGS.SETTINGS_PUBLIC]))
    } finally {
      console.error = origErr
      fakeCache.setThrowOnRevalidate(false)
    }
  } finally {
    restore()
  }
})

test('Phase 8B-3: cache namespace isolates Supabase host and deployment environment', async () => {
  const fakeCache = createFakeNextCache()
  const { mod, restore } = loadWithMocks('@/lib/cache/reference-cache', {
    'next/cache': fakeCache.exports,
    '@/lib/supabase/admin': { getAdminClient: () => ({}) },
  })
  const origUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const origEnv = process.env.VERCEL_ENV
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://proj-a.supabase.co'
    process.env.VERCEL_ENV = 'production'
    const nsA = mod.getReferenceCacheNamespace()

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://proj-b.supabase.co'
    process.env.VERCEL_ENV = 'preview'
    const nsB = mod.getReferenceCacheNamespace()

    assert.equal(nsA, 'production:proj-a.supabase.co')
    assert.equal(nsB, 'preview:proj-b.supabase.co')
    assert.notEqual(nsA, nsB)
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = origUrl
    process.env.VERCEL_ENV = origEnv
    restore()
  }
})

test('Phase 8B-3: loadSharedNeedleReferenceData filters globally cached floors/assignments strictly by live authorized floorIds', async () => {
  const fakeCache = createFakeNextCache()
  const tables: Record<string, any[]> = {
    floors: [
      { id: 'f-allowed', name: 'Allowed Floor', code: 'FL-A', active: true, sort_order: 1, floor_locations: { name: 'B1' } },
      { id: 'f-forbidden', name: 'Forbidden Floor', code: 'FL-X', active: true, sort_order: 2, floor_locations: { name: 'B2' } },
    ],
    normal_needle_items: [
      { id: 'n1', item_code: 'SN-001', needle_type: 'DBx1', size_dia: '14', brand: 'ORGAN', unit_price_usd: 0.1, active: true },
    ],
    idle_needle_items: [],
    normal_needle_floor_assignments: [
      { id: 'a1', floor_id: 'f-allowed', needle_item_id: 'n1', entry_type: 'running' },
      { id: 'a2', floor_id: 'f-forbidden', needle_item_id: 'n1', entry_type: 'running' },
    ],
    idle_needle_floor_assignments: [],
    system_settings: [],
  }
  const mockAdmin = {
    from(table: string) {
      let rangeSlice: [number, number] | null = null
      const q: any = {
        select() { return q },
        in() { return q },
        order() { return q },
        range(f: number, t: number) { rangeSlice = [f, t]; return q },
        then(onF: any, onR: any) {
          let rows = [...(tables[table] || [])]
          if (rangeSlice) rows = rows.slice(rangeSlice[0], rangeSlice[1] + 1)
          return Promise.resolve({ data: rows, error: null }).then(onF, onR)
        },
      }
      return q
    },
  }

  const { mod, restore } = loadWithMocks('@/lib/reports/shared-analytics-data', {
    'next/cache': fakeCache.exports,
    '@/lib/supabase/admin': { getAdminClient: () => mockAdmin },
  })
  try {
    const ref = await mod.loadSharedNeedleReferenceData({
      admin: mockAdmin,
      floorIds: ['f-allowed'],
      categories: ['RUNNING'],
      includeReportSettings: false,
    })
    assert.equal(ref.floorMetaMap.has('f-allowed'), true)
    assert.equal(ref.floorMetaMap.has('f-forbidden'), false)
    assert.equal(ref.normalAssignMap.has('f-allowed__RUNNING'), true)
    assert.equal(ref.normalAssignMap.has('f-forbidden__RUNNING'), false)
  } finally {
    restore()
  }
})

test('Phase 8B-3: allowlist hygiene, auth/stock uncached boundaries, and mutation invalidation coverage', () => {
  const cacheSrc = fs.readFileSync(path.join(ROOT, 'src/lib/cache/reference-cache.ts'), 'utf8')
  assert.doesNotMatch(cacheSrc, /new Map\(/, 'Must NOT implement module-level global Map persistent cache')
  assert.match(cacheSrc, /unstable_cache/)
  assert.match(cacheSrc, /revalidateTag/)

  // Verify auth, permissions, and daily-entry do NOT import reference-cache
  for (const rel of [
    'src/lib/auth/index.ts',
    'src/lib/permissions/index.ts',
    'src/app/actions/daily-entry.ts',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.doesNotMatch(src, /reference-cache/, `${rel} must never read persistent reference cache`)
    assert.doesNotMatch(src, /unstable_cache/, `${rel} must never use unstable_cache`)
  }

  // Verify all 4 mutation files invalidate affected tags
  for (const rel of [
    'src/app/actions/floors.ts',
    'src/app/actions/floor-locations.ts',
    'src/app/actions/needle.ts',
    'src/app/actions/system-settings.ts',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.match(src, /revalidateReferenceTags\(/, `${rel} must invalidate affected cache tags`)
  }

  // Verify no sensitive keywords in PUBLIC_SETTING_KEYS_ALLOWLIST string literals
  const allowlistBlock = cacheSrc.match(/PUBLIC_SETTING_KEYS_ALLOWLIST[\s\S]*?\.sort\(\)/)?.[0] || ''
  const literalValues = allowlistBlock.match(/'[^']+'/g)?.join(' ') || ''
  assert.doesNotMatch(literalValues, /secret|token|password|api_?key|role|permission|auth|organogram/i)
})
