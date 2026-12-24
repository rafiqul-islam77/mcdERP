import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()

type AnyObj = Record<string, any>

function installMockedModules(mocks: Record<string, any>) {
  const originals = new Map<string, any>()
  for (const [specifier, fakeExports] of Object.entries(mocks)) {
    const resolved = require.resolve(specifier)
    originals.set(resolved, require.cache[resolved])
    require.cache[resolved] = {
      id: resolved,
      filename: resolved,
      loaded: true,
      exports: fakeExports,
    } as any
  }
  return () => {
    for (const [resolved, orig] of originals.entries()) {
      if (orig) {
        require.cache[resolved] = orig
      } else {
        delete require.cache[resolved]
      }
    }
  }
}

function clearModuleFromCache(specifiers: string[]) {
  for (const spec of specifiers) {
    try {
      const resolved = require.resolve(spec)
      delete require.cache[resolved]
    } catch {
      // ignore unresolved
    }
  }
}

function makeQueryCounterClient(state: {
  authUser: AnyObj | null
  profiles: AnyObj[]
  floors: AnyObj[]
  rolePermissions: AnyObj[]
  allPermissions: AnyObj[]
}) {
  const counts: Record<string, number> = {
    authGetUser: 0,
    profiles: 0,
    floors: 0,
    role_permissions: 0,
    permissions: 0,
  }

  const client = {
    auth: {
      getUser: async () => {
        counts.authGetUser += 1
        return { data: { user: state.authUser }, error: null }
      },
    },
    from: (table: string) => {
      counts[table] = (counts[table] || 0) + 1
      const filters: Record<string, any> = {}
      const inFilters: Record<string, any[]> = {}
      let isNullCheck: string | null = null

      const chain: any = {
        select: () => chain,
        eq: (col: string, val: any) => {
          filters[col] = val
          return chain
        },
        in: (col: string, vals: any[]) => {
          inFilters[col] = vals
          return chain
        },
        is: (col: string, val: any) => {
          if (val === null) isNullCheck = col
          return chain
        },
        order: () => chain,
        single: async () => {
          const rows = resolveRows()
          return rows[0] ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116' } }
        },
        maybeSingle: async () => {
          const rows = resolveRows()
          return { data: rows[0] ?? null, error: null }
        },
        then: (resolve: (v: any) => void) => resolve({ data: resolveRows(), error: null }),
      }

      function resolveRows(): AnyObj[] {
        if (table === 'profiles') {
          return state.profiles.filter((p) => {
            if (filters.id !== undefined && p.id !== filters.id) return false
            if (isNullCheck && p[isNullCheck] !== null && p[isNullCheck] !== undefined) return false
            return true
          })
        }
        if (table === 'floors') {
          return state.floors.filter((f) => {
            if (filters.active !== undefined && f.active !== filters.active) return false
            if (inFilters.id && !inFilters.id.includes(f.id)) return false
            return true
          })
        }
        if (table === 'role_permissions') {
          return state.rolePermissions.filter((rp) => {
            if (filters.role_id !== undefined && rp.role_id !== filters.role_id) return false
            return true
          })
        }
        if (table === 'permissions') {
          return [...state.allPermissions]
        }
        return []
      }

      return chain
    },
  }

  return { client, counts }
}

test('Phase 7: getCurrentUserFull executes single auth.getUser and single profiles query (no duplicate profile/role query)', async () => {
  const dbState = {
    authUser: { id: 'u-1', email: 'u1@example.com' },
    profiles: [
      {
        id: 'u-1',
        employee_id: 'EMP-001',
        name: 'Supervisor One',
        email: 'u1@example.com',
        account_state: 'active',
        must_set_password: false,
        deleted_at: null,
        role_id: 'role-sup',
        floor_id: 'fl-1',
        floor_ids: ['fl-1'],
        roles: { id: 'role-sup', name: 'Supervisor', is_system: false, active: true },
        designations: { id: 'des-1', name: 'Line Supervisor' },
        floors: { id: 'fl-1', name: 'Floor 1', code: 'FL-1', active: true },
      },
    ],
    floors: [{ id: 'fl-1', name: 'Floor 1', code: 'FL-1', active: true }],
    rolePermissions: [
      { role_id: 'role-sup', permissions: { key: 'needle.daily_entry.view' } },
      { role_id: 'role-sup', permissions: { key: 'dashboard.view' } },
    ],
    allPermissions: [
      { key: 'needle.daily_entry.view' },
      { key: 'dashboard.view' },
      { key: 'admin.users.view' },
    ],
  }

  const { client, counts } = makeQueryCounterClient(dbState)

  clearModuleFromCache(['../src/lib/auth/index.ts', '../src/lib/permissions/index.ts'])
  const restore = installMockedModules({
    react: {
      cache: <T extends (...args: any[]) => any>(fn: T): T => {
        const memo = new Map<string, any>()
        return ((...args: any[]) => {
          const key = JSON.stringify(args)
          if (memo.has(key)) return memo.get(key)
          const res = fn(...args)
          memo.set(key, res)
          return res
        }) as T
      },
    },
    '../src/lib/supabase/server.ts': { createClient: async () => client },
    '../src/lib/supabase/admin.ts': { getAdminClient: () => client },
    'next/navigation': {
      redirect: (target: string) => {
        throw new Error(`REDIRECT:${target}`)
      },
    },
  })

  try {
    const authMod = require('../src/lib/auth/index.ts')
    const permMod = require('../src/lib/permissions/index.ts')

    const [full, fullAgain, actorAgain] = await Promise.all([
      authMod.getCurrentUserFull(),
      authMod.getCurrentUserFull(),
      authMod.getActiveApiActor(),
    ])
    assert.ok(full)
    assert.equal(fullAgain?.profile.id, full.profile.id)
    assert.equal(actorAgain?.profile.id, full.profile.id)
    assert.equal(full.isSiteAdmin, false)
    assert.deepEqual(full.permissions, ['needle.daily_entry.view', 'dashboard.view'])

    // Critical Phase 7 invariant: auth.getUser and profiles queried ONCE for the entire request
    assert.equal(counts.authGetUser, 1)
    assert.equal(counts.profiles, 1)
    assert.equal(counts.floors, 1)
    assert.equal(counts.role_permissions, 1)
    assert.equal(counts.permissions, 0)

    // Subsequent actor-scoped checks consume 0 extra DB queries
    assert.equal(await permMod.actorHasPermission(full, 'dashboard.view'), true)
    assert.equal(await permMod.actorHasPermission(full, 'admin.users.view'), false)
    await permMod.requireActorPermission(full, 'dashboard.view')
    await assert.rejects(
      () => permMod.requireActorPermission(full, 'admin.users.view'),
      /REDIRECT:\/unauthorized/
    )

    assert.equal(counts.profiles, 1)
    assert.equal(counts.role_permissions, 1)
  } finally {
    restore()
    clearModuleFromCache(['../src/lib/auth/index.ts', '../src/lib/permissions/index.ts'])
  }
})

test('Phase 7: Fail-closed security for inactive role, disabled/deleted employee, and spoofed Site Admin role', async () => {
  const scenarios = [
    {
      name: 'inactive role denies all permissions and admin status',
      profile: {
        id: 'u-inactive-role',
        account_state: 'active',
        deleted_at: null,
        role_id: 'role-1',
        roles: { id: 'role-1', name: 'Site Admin', is_system: true, active: false },
      },
      expectedAdmin: false,
      expectedPerms: [],
    },
    {
      name: 'non-system role named Site Admin never receives Site Admin privilege',
      profile: {
        id: 'u-spoof',
        account_state: 'active',
        deleted_at: null,
        role_id: 'role-spoof',
        roles: { id: 'role-spoof', name: 'Site Admin', is_system: false, active: true },
      },
      expectedAdmin: false,
      expectedPerms: ['profile.view'],
    },
    {
      name: 'disabled account fails closed in resolvePermissionsFromProfileData and getActiveApiActor',
      profile: {
        id: 'u-disabled',
        account_state: 'disabled',
        deleted_at: null,
        role_id: 'role-1',
        roles: { id: 'role-1', name: 'Site Admin', is_system: true, active: true },
      },
      expectedAdmin: false,
      expectedPerms: [],
    },
    {
      name: 'soft-deleted account fails closed',
      profile: {
        id: 'u-deleted',
        account_state: 'active',
        deleted_at: '2026-12-01T00:00:00Z',
        role_id: 'role-1',
        roles: { id: 'role-1', name: 'Site Admin', is_system: true, active: true },
      },
      expectedAdmin: false,
      expectedPerms: [],
    },
    {
      name: 'authentic active system Site Admin receives all catalog permissions',
      profile: {
        id: 'u-admin',
        account_state: 'active',
        deleted_at: null,
        role_id: 'role-admin',
        roles: { id: 'role-admin', name: 'Site Admin', is_system: true, active: true },
      },
      expectedAdmin: true,
      expectedPerms: ['profile.view', 'dashboard.view', 'admin.roles.edit'],
    },
  ]

  for (const s of scenarios) {
    const dbState = {
      authUser: { id: s.profile.id },
      profiles: [s.profile],
      floors: [],
      rolePermissions: [{ role_id: 'role-spoof', permissions: { key: 'profile.view' } }],
      allPermissions: [
        { key: 'profile.view' },
        { key: 'dashboard.view' },
        { key: 'admin.roles.edit' },
      ],
    }
    const { client } = makeQueryCounterClient(dbState)
    clearModuleFromCache(['../src/lib/auth/index.ts', '../src/lib/permissions/index.ts'])
    const restore = installMockedModules({
      react: { cache: <T>(fn: T): T => fn },
      '../src/lib/supabase/server.ts': { createClient: async () => client },
      '../src/lib/supabase/admin.ts': { getAdminClient: () => client },
      'next/navigation': {
        redirect: (target: string) => {
          throw new Error(`REDIRECT:${target}`)
        },
      },
    })

    try {
      const authMod = require('../src/lib/auth/index.ts')
      const permMod = require('../src/lib/permissions/index.ts')
      const resolved = await permMod.resolvePermissionsFromProfileData(s.profile)
      assert.deepEqual(resolved, s.expectedPerms, s.name)

      const apiActor = await authMod.getActiveApiActor()
      if (
        s.profile.account_state !== 'active' ||
        s.profile.deleted_at ||
        s.profile.roles?.active === false
      ) {
        assert.equal(apiActor, null, `${s.name}: getActiveApiActor must return null`)
      } else {
        assert.ok(apiActor, s.name)
        assert.equal(apiActor.isSiteAdmin, s.expectedAdmin, s.name)
        assert.deepEqual(apiActor.permissions, s.expectedPerms, s.name)
      }
    } finally {
      restore()
      clearModuleFromCache(['../src/lib/auth/index.ts', '../src/lib/permissions/index.ts'])
    }
  }
})

test('Phase 7: Immediate revocation & multi-user request isolation without cross-user leakage', async () => {
  const dbState = {
    authUser: { id: 'user-a' } as AnyObj,
    profiles: [
      {
        id: 'user-a',
        account_state: 'active',
        deleted_at: null,
        role_id: 'role-a',
        floor_id: 'fl-a',
        floor_ids: ['fl-a'],
        roles: { id: 'role-a', name: 'Operator A', is_system: false, active: true },
      },
      {
        id: 'user-b',
        account_state: 'active',
        deleted_at: null,
        role_id: 'role-b',
        floor_id: 'fl-b',
        floor_ids: ['fl-b'],
        roles: { id: 'role-b', name: 'Operator B', is_system: false, active: true },
      },
    ],
    floors: [
      { id: 'fl-a', name: 'Floor A', code: 'A', active: true },
      { id: 'fl-b', name: 'Floor B', code: 'B', active: true },
    ],
    rolePermissions: [
      { role_id: 'role-a', permissions: { key: 'needle.daily_entry.view' } },
      { role_id: 'role-b', permissions: { key: 'dashboard.view' } },
    ],
    allPermissions: [{ key: 'needle.daily_entry.view' }, { key: 'dashboard.view' }],
  }

  const { client } = makeQueryCounterClient(dbState)
  clearModuleFromCache(['../src/lib/auth/index.ts', '../src/lib/permissions/index.ts'])
  const restore = installMockedModules({
    react: { cache: <T>(fn: T): T => fn },
    '../src/lib/supabase/server.ts': { createClient: async () => client },
    '../src/lib/supabase/admin.ts': { getAdminClient: () => client },
    'next/navigation': { redirect: (t: string) => { throw new Error(`REDIRECT:${t}`) } },
  })

  try {
    const authMod = require('../src/lib/auth/index.ts')

    // Request 1: User A
    const userA1 = await authMod.getCurrentUserFull()
    assert.deepEqual(userA1?.permissions, ['needle.daily_entry.view'])
    assert.equal(userA1?.profile.assigned_floors?.[0]?.id, 'fl-a')

    // Request 2: User B on same process - no cross-user leakage
    dbState.authUser = { id: 'user-b' }
    const userB = await authMod.getCurrentUserFull()
    assert.deepEqual(userB?.permissions, ['dashboard.view'])
    assert.equal(userB?.profile.assigned_floors?.[0]?.id, 'fl-b')

    // Revoke permission from User A's role -> next request for User A sees immediate denial
    dbState.authUser = { id: 'user-a' }
    dbState.rolePermissions = dbState.rolePermissions.filter((rp) => rp.role_id !== 'role-a')
    const userA2 = await authMod.getCurrentUserFull()
    assert.deepEqual(userA2?.permissions, [])
  } finally {
    restore()
    clearModuleFromCache(['../src/lib/auth/index.ts', '../src/lib/permissions/index.ts'])
  }
})

test('Phase 7: Request-scoped actor forwarding in daily-entry and reports avoids redundant permission queries and preserves mock fallback', async () => {
  let requireActiveCount = 0
  let hasPermissionCount = 0

  const mockActor = {
    profile: {
      id: 'u-op',
      employee_id: 'EMP-9',
      name: 'Report Operator',
      floor_id: 'fl-1',
      floor_ids: ['fl-1'],
      roles: { name: 'Operator' },
    },
    isSiteAdmin: false,
    permissions: ['needle.daily_entry.view', 'needle.daily_report.view', 'needle.monthly_report.view'],
    floors: [{ id: 'fl-1', name: 'Floor 1', code: 'FL-1', active: true }],
  }

  clearModuleFromCache(['../src/app/actions/daily-entry.ts', '../src/app/actions/reports.ts'])
  const restore = installMockedModules({
    '../src/lib/auth/index.ts': {
      requireActiveAccount: async () => {
        requireActiveCount += 1
        return mockActor
      },
    },
    '../src/lib/permissions/index.ts': {
      hasPermission: async (_uid: string, _key: string) => {
        hasPermissionCount += 1
        return false
      },
    },
    '../src/lib/supabase/admin.ts': {
      getAdminClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [{ id: 'fl-1', name: 'Floor 1', code: 'FL-1', active: true }], error: null }),
            }),
          }),
        }),
      }),
    },
  })

  try {
    const dailyEntryActions = require('../src/app/actions/daily-entry.ts')
    const reportActions = require('../src/app/actions/reports.ts')

    // Forwarding already-resolved actor executes 0 requireActiveAccount & 0 hasPermission DB lookups
    const ctx = await dailyEntryActions.getAuthorizedContextAction(mockActor)
    assert.equal(ctx.success, true)
    assert.deepEqual(ctx.data?.allowedCategories, ['RUNNING'])
    assert.equal(requireActiveCount, 0)
    assert.equal(hasPermissionCount, 0)

    const dailyCtx = await reportActions.getAuthorizedDailyReportContextAction(mockActor)
    assert.equal(dailyCtx.success, true)
    assert.deepEqual(dailyCtx.data?.allowedCategories, ['RUNNING'])
    assert.equal(requireActiveCount, 0)
    assert.equal(hasPermissionCount, 0)

    const monthlyCtx = await reportActions.getAuthorizedMonthlyReportContextAction(mockActor)
    assert.equal(monthlyCtx.success, true)
    assert.deepEqual(monthlyCtx.data?.allowedCategories, ['RUNNING'])
    assert.equal(requireActiveCount, 0)
    assert.equal(hasPermissionCount, 0)

    // Without passed actor (direct Server Action call): 1 requireActiveAccount, 0 extra hasPermission
    const directDailyCtx = await reportActions.getAuthorizedDailyReportContextAction()
    assert.equal(directDailyCtx.success, true)
    assert.equal(requireActiveCount, 1)
    assert.equal(hasPermissionCount, 0)

    // Fallback when actor.permissions is undefined (e.g. legacy mock): falls back to hasPermission
    const legacyActor = { ...mockActor, permissions: undefined }
    await dailyEntryActions.getAuthorizedContextAction(legacyActor)
    assert.equal(hasPermissionCount, 3)
  } finally {
    restore()
    clearModuleFromCache(['../src/app/actions/daily-entry.ts', '../src/app/actions/reports.ts'])
  }
})

test('Phase 7: Static security & hygiene audit (no global auth cache, middleware getUser preserved, pages use actorHasPermission)', () => {
  const authSrc = fs.readFileSync(path.join(ROOT, 'src/lib/auth/index.ts'), 'utf8')
  const permSrc = fs.readFileSync(path.join(ROOT, 'src/lib/permissions/index.ts'), 'utf8')
  const middlewareSrc = fs.readFileSync(path.join(ROOT, 'src/middleware.ts'), 'utf8')
  const roleActionsSrc = fs.readFileSync(path.join(ROOT, 'src/app/actions/roles.ts'), 'utf8')
  const profileActionsSrc = fs.readFileSync(path.join(ROOT, 'src/app/actions/profile.ts'), 'utf8')

  assert.match(authSrc, /resolvePermissionsFromProfileData/)
  assert.match(authSrc, /export const getActiveApiActor = cache/)
  assert.doesNotMatch(authSrc, /new Map\s*</, 'No process-global mutable cache Map in auth')
  assert.doesNotMatch(permSrc, /new Map\s*</, 'No process-global mutable cache Map in permissions')
  assert.match(middlewareSrc, /supabase\.auth\.getUser\(\)/)
  assert.match(roleActionsSrc, /revalidatePath\('\/', 'layout'\)/)
  assert.match(profileActionsSrc, /revalidatePath\('\/', 'layout'\)/)

  // Protected report & dashboard & admin pages must not bypass with redundant uncached requirePermission/hasPermission
  const regStudioSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(protected)/report-studio/regular/page.tsx'),
    'utf8'
  )
  assert.doesNotMatch(regStudioSrc, /\bhasPermission\(/)
  assert.match(regStudioSrc, /actorHasPermission\(user/)
  assert.match(regStudioSrc, /getAuthorizedContextAction\(user,\s*\{\s*includeAllActiveFloors:\s*false\s*\}\)/)
})

test('Post-Phase 7: getCurrentUserFull executes auth.getUser exactly ONCE even with React.cache disabled (Server Action mode)', async () => {
  const dbState = {
    authUser: { id: 'u-action', email: 'action@example.com' },
    profiles: [
      {
        id: 'u-action',
        employee_id: 'EMP-ACT',
        name: 'Action User',
        email: 'action@example.com',
        account_state: 'active',
        deleted_at: null,
        role_id: 'role-op',
        floor_id: 'fl-1',
        floor_ids: ['fl-1'],
        roles: { id: 'role-op', name: 'Operator', is_system: false, active: true },
      },
    ],
    floors: [
      { id: 'fl-1', code: 'FL-1', name: 'Floor 1', description: 'Main', active: true, sort_order: 1 },
    ],
    rolePermissions: [{ role_id: 'role-op', permissions: { key: 'needle.daily_entry.view' } }],
    allPermissions: [{ key: 'needle.daily_entry.view' }],
  }

  const { client, counts } = makeQueryCounterClient(dbState)
  clearModuleFromCache(['../src/lib/auth/index.ts', '../src/lib/permissions/index.ts'])
  const restore = installMockedModules({
    react: { cache: <T>(fn: T): T => fn }, // Simulates Next.js Server Action (no RSC cache scope)
    '../src/lib/supabase/server.ts': { createClient: async () => client },
    '../src/lib/supabase/admin.ts': { getAdminClient: () => client },
    'next/navigation': { redirect: (t: string) => { throw new Error(`REDIRECT:${t}`) } },
  })

  try {
    const authMod = require('../src/lib/auth/index.ts')
    const full = await authMod.getCurrentUserFull()
    assert.ok(full)
    assert.equal(counts.authGetUser, 1, 'Must verify auth.getUser ONCE per Server Action without React.cache')
    assert.equal(counts.profiles, 1)
    assert.equal(counts.floors, 1)
    assert.equal(counts.role_permissions, 1)
    assert.equal(full.profile.assigned_floors?.[0]?.active, true)
    assert.equal(full.profile.assigned_floors?.[0]?.sort_order, 1)
  } finally {
    restore()
    clearModuleFromCache(['../src/lib/auth/index.ts', '../src/lib/permissions/index.ts'])
  }
})

test('Post-Phase 7: getAuthorizedContextAction skips floors query for non-admin when includeAllActiveFloors=false, preserves full floors for Site Admin & transfers', async () => {
  let floorsQueryCount = 0
  const allFloors = [
    { id: 'fl-1', code: 'FL-1', name: 'Floor 1', description: null, active: true, sort_order: 1 },
    { id: 'fl-2', code: 'FL-2', name: 'Floor 2', description: null, active: true, sort_order: 2 },
  ]

  clearModuleFromCache(['../src/app/actions/daily-entry.ts'])
  const restore = installMockedModules({
    '../src/lib/auth/index.ts': {
      requireActiveAccount: async () => {
        throw new Error('Should not re-query auth when actor passed')
      },
    },
    '../src/lib/permissions/index.ts': {
      hasPermission: async () => false,
    },
    '../src/lib/supabase/admin.ts': {
      getAdminClient: () => ({
        from: (table: string) => {
          if (table === 'floors') floorsQueryCount += 1
          return {
            select: () => ({
              eq: () => ({
                order: async () => ({ data: allFloors, error: null }),
              }),
            }),
          }
        },
      }),
    },
  })

  try {
    const dailyEntry = require('../src/app/actions/daily-entry.ts')

    // Non-admin with active assigned_floors & includeAllActiveFloors: false -> 0 floors queries
    const nonAdmin = {
      isSiteAdmin: false,
      permissions: ['needle.daily_entry.view'],
      profile: {
        id: 'u-non-admin',
        floor_id: 'fl-1',
        floor_ids: ['fl-1'],
        assigned_floors: [allFloors[0]],
      },
    }
    const fastCtx = await dailyEntry.getAuthorizedContextAction(nonAdmin, {
      includeAllActiveFloors: false,
    })
    assert.equal(fastCtx.success, true)
    assert.equal(floorsQueryCount, 0)
    assert.deepEqual(fastCtx.data?.floors.map((f: AnyObj) => f.id), ['fl-1'])
    assert.deepEqual(fastCtx.data?.allowedCategories, ['RUNNING'])

    // Default / Daily Entry transfer mode (includeAllActiveFloors omitted/true) -> queries all active floors
    const fullCtx = await dailyEntry.getAuthorizedContextAction(nonAdmin)
    assert.equal(fullCtx.success, true)
    assert.equal(floorsQueryCount, 1)
    assert.deepEqual(fullCtx.data?.floors.map((f: AnyObj) => f.id), ['fl-1'])
    assert.deepEqual(fullCtx.data?.allActiveFloors.map((f: AnyObj) => f.id), ['fl-1', 'fl-2'])

    // Site Admin always queries all active floors even when includeAllActiveFloors: false
    const adminActor = {
      isSiteAdmin: true,
      permissions: [],
      profile: { id: 'u-admin', floor_id: 'fl-1', floor_ids: ['fl-1'], assigned_floors: [allFloors[0]] },
    }
    const adminCtx = await dailyEntry.getAuthorizedContextAction(adminActor, {
      includeAllActiveFloors: false,
    })
    assert.equal(adminCtx.success, true)
    assert.equal(floorsQueryCount, 2)
    assert.deepEqual(adminCtx.data?.floors.map((f: AnyObj) => f.id), ['fl-1', 'fl-2'])
  } finally {
    restore()
    clearModuleFromCache(['../src/app/actions/daily-entry.ts'])
  }
})

test('Post-Phase 7: DailyEntry SSR context handoff skips mount getAuthorizedContextAction while keeping needle master cache sync unchanged', () => {
  const pageSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(protected)/needle/daily-entry/page.tsx'),
    'utf8'
  )
  const shellSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/needle/daily-entry/daily-entry-shell.tsx'),
    'utf8'
  )

  assert.match(pageSrc, /initialAllActiveFloors=\{allActiveFloors\}/)
  assert.match(shellSrc, /Array\.isArray\(initialFloors\)\s*&&\s*Array\.isArray\(initialAllowedCategories\)\s*&&\s*Array\.isArray\(initialAllActiveFloors\)/)
  assert.match(shellSrc, /getAuthorizedNeedleMasterCacheAction\(\)/)
  assert.doesNotMatch(shellSrc, /CATALOG_TTL|MASTER_CACHE_TTL/)
})
