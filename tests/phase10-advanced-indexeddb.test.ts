import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  DATASET_FRESHNESS_POLICIES,
  REFERENCE_CACHE_DB_NAME,
  REFERENCE_CACHE_DB_VERSION,
  REFERENCE_CACHE_SCHEMA_VERSION,
  REFERENCE_STORE_NAME,
  evaluateRecordFreshness,
} from '@/lib/offline/local-data/cache-policy'
import {
  advanceReferenceCacheEpoch,
  getBrowserStorageCapacity,
  getReferenceCacheEpoch,
  openReferenceCacheDb,
  setActiveReferenceCacheUser,
} from '@/lib/offline/local-data/database'
import {
  clearLocalReferenceCache,
  readLocalReferenceRecord,
  writeLocalReferenceRecord,
} from '@/lib/offline/local-data/repository'
import {
  buildLocalReferenceKey,
  getLocalEnvironmentKey,
} from '@/lib/offline/local-data/scope'
import {
  clearUserReferenceDataOnSignOut,
  readAuthorizedFloorsSnapshot,
  writeAuthorizedFloorsSnapshot,
} from '@/lib/offline/local-data/reference-data'

const ROOT = process.cwd()

function createMockIdbFactory(options: {
  failOpen?: boolean
  blockOpen?: boolean
  abortTx?: boolean
  quotaError?: boolean
  delayNextOpen?: () => Promise<void> | null
} = {}) {
  const stores = new Map<string, Map<string, any>>()
  const closedEvents: string[] = []
  let activeDb: any = null
  let openCount = 0

  const getStoreMap = (name: string) => {
    let m = stores.get(name)
    if (!m) {
      m = new Map()
      stores.set(name, m)
    }
    return m
  }

  const factory: any = {
    open(_name: string, _version: number) {
      const req: any = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      }

      openCount += 1
      const delayPromise = options.delayNextOpen ? options.delayNextOpen() : null
      const completeOpen = () => {
        if (options.blockOpen) {
          req.onblocked?.({ type: 'blocked' })
          return
        }
        if (options.failOpen) {
          req.error = new Error('IndexedDB open failed')
          req.onerror?.({ type: 'error' })
          return
        }

        const db: any = {
          objectStoreNames: {
            contains: (n: string) => stores.has(n),
          },
          createObjectStore(n: string) {
            getStoreMap(n)
            return {
              createIndex() {},
            }
          },
          onversionchange: null,
          close() {
            closedEvents.push('closed')
          },
          transaction(storeName: string, _mode: string) {
            const map = getStoreMap(storeName)
            let txScheduled = false
            const scheduleTxEnd = () => {
              if (txScheduled) return
              txScheduled = true
              setTimeout(() => {
                if (options.abortTx) {
                  tx.error = new Error('Transaction aborted')
                  tx.onabort?.()
                } else if (options.quotaError) {
                  // handled on put()
                } else {
                  tx.oncomplete?.()
                }
              }, 0)
            }

            const tx: any = {
              error: null,
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore() {
                return {
                  get(key: string) {
                    const r: any = { result: undefined, error: null, onsuccess: null, onerror: null }
                    queueMicrotask(() => {
                      r.result = map.has(key) ? structuredClone(map.get(key)) : undefined
                      r.onsuccess?.()
                      scheduleTxEnd()
                    })
                    return r
                  },
                  getAll() {
                    const r: any = { result: [], error: null, onsuccess: null, onerror: null }
                    queueMicrotask(() => {
                      r.result = Array.from(map.values()).map((v) => structuredClone(v))
                      r.onsuccess?.()
                      scheduleTxEnd()
                    })
                    return r
                  },
                  put(val: any) {
                    if (options.quotaError) {
                      tx.error = Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError' })
                      setTimeout(() => tx.onerror?.(), 0)
                      return
                    }
                    map.set(val.key, structuredClone(val))
                    scheduleTxEnd()
                  },
                  delete(key: string) {
                    map.delete(key)
                    scheduleTxEnd()
                  },
                  clear() {
                    map.clear()
                    scheduleTxEnd()
                  },
                }
              },
            }

            return tx
          },
        }

        activeDb = db
        req.result = db
        if (!stores.has(REFERENCE_STORE_NAME)) {
          req.onupgradeneeded?.({ target: req })
        }
        req.onsuccess?.({ target: req })
      }

      if (delayPromise) {
        void delayPromise.then(() => queueMicrotask(completeOpen))
      } else {
        queueMicrotask(completeOpen)
      }

      return req
    },
    _stores: stores,
    _closedEvents: closedEvents,
    _getOpenCount: () => openCount,
    _triggerVersionChange() {
      activeDb?.onversionchange?.({ type: 'versionchange' })
    },
  }

  return factory as IDBFactory & {
    _stores: Map<string, Map<string, any>>
    _closedEvents: string[]
    _getOpenCount: () => number
    _triggerVersionChange: () => void
  }
}

test('Phase 10: database write, read, replace, missing, and per-dataset cap work atomically', async () => {
  const idb = createMockIdbFactory()
  setActiveReferenceCacheUser('emp-1')

  // Missing read
  const miss = await readLocalReferenceRecord(
    { userId: 'emp-1', dataset: 'floors', environmentKey: 'prod.supabase.co' },
    idb
  )
  assert.equal(miss.status, 'missing')
  assert.equal(miss.record, null)
  assert.equal(miss.usableOffline, false)

  // First write + read
  const written1 = await writeLocalReferenceRecord(
    {
      userId: 'emp-1',
      dataset: 'floors',
      environmentKey: 'prod.supabase.co',
      data: [{ id: 'f1', name: 'Floor 1' }],
      fetchedAt: 1000,
    },
    idb
  )
  assert.ok(written1)
  const hit1 = await readLocalReferenceRecord<any[]>(
    { userId: 'emp-1', dataset: 'floors', environmentKey: 'prod.supabase.co', nowMs: 2000 },
    idb
  )
  assert.equal(hit1.status, 'fresh')
  assert.equal(hit1.usableOffline, true)
  assert.deepEqual(hit1.record?.data, [{ id: 'f1', name: 'Floor 1' }])

  // Replace existing record
  await writeLocalReferenceRecord(
    {
      userId: 'emp-1',
      dataset: 'floors',
      environmentKey: 'prod.supabase.co',
      data: [{ id: 'f1', name: 'Floor 1 Updated' }],
      fetchedAt: 3000,
    },
    idb
  )
  const hit2 = await readLocalReferenceRecord<any[]>(
    { userId: 'emp-1', dataset: 'floors', environmentKey: 'prod.supabase.co', nowMs: 4000 },
    idb
  )
  assert.equal(hit2.status, 'fresh')
  assert.deepEqual(hit2.record?.data, [{ id: 'f1', name: 'Floor 1 Updated' }])

  // Per-dataset cap enforcement on settings_report (cap = 25)
  for (let i = 0; i < 30; i++) {
    await writeLocalReferenceRecord(
      {
        userId: 'emp-1',
        floorId: `fl-${i}`,
        category: 'RUNNING',
        dataset: 'settings_report',
        environmentKey: 'prod.supabase.co',
        data: { idx: i },
      },
      idb
    )
  }
  const storeEntries = Array.from(idb._stores.get(REFERENCE_STORE_NAME)!.values())
  const reportEntries = storeEntries.filter((e) => e.dataset === 'settings_report')
  assert.equal(reportEntries.length, DATASET_FRESHNESS_POLICIES.settings_report.maxRecordsPerDataset)
  // Floors record untouched by settings_report cap
  assert.equal(storeEntries.filter((e) => e.dataset === 'floors').length, 1)
})

test('Phase 10: user, floor, category, and environment isolation + late-write epoch guard', async () => {
  const idb = createMockIdbFactory()
  setActiveReferenceCacheUser('emp-a')
  const epochA = getReferenceCacheEpoch()

  // Environment A vs B distinct keys
  const kA = buildLocalReferenceKey({
    environmentKey: 'prod.supabase.co',
    userId: 'emp-a',
    floorId: 'fl-1',
    category: 'RUNNING',
    dataset: 'needles_normal',
    schemaVersion: REFERENCE_CACHE_SCHEMA_VERSION,
  })
  const kB = buildLocalReferenceKey({
    environmentKey: 'staging.supabase.co',
    userId: 'emp-a',
    floorId: 'fl-1',
    category: 'RUNNING',
    dataset: 'needles_normal',
    schemaVersion: REFERENCE_CACHE_SCHEMA_VERSION,
  })
  assert.notEqual(kA, kB)
  assert.ok(getLocalEnvironmentKey().length > 0)

  // Employee A writes floors
  await writeAuthorizedFloorsSnapshot(
    { userId: 'emp-a', floors: [{ id: 'f1', code: 'A', name: 'A' } as any], environmentKey: 'prod.supabase.co' },
    idb
  )

  // Account switch to Employee B purges Employee A entries
  setActiveReferenceCacheUser('emp-b')
  const staleWriteBlocked = await writeLocalReferenceRecord(
    {
      userId: 'emp-a',
      dataset: 'floors',
      environmentKey: 'prod.supabase.co',
      data: [{ id: 'leak' }],
      expectedEpoch: epochA,
    },
    idb
  )
  assert.equal(staleWriteBlocked, null)

  await writeAuthorizedFloorsSnapshot(
    { userId: 'emp-b', floors: [{ id: 'f2', code: 'B', name: 'B' } as any], environmentKey: 'prod.supabase.co' },
    idb
  )
  const readA = await readAuthorizedFloorsSnapshot(
    { userId: 'emp-a', environmentKey: 'prod.supabase.co' },
    idb
  )
  assert.equal(readA.record, null)
  const readB = await readAuthorizedFloorsSnapshot(
    { userId: 'emp-b', environmentKey: 'prod.supabase.co' },
    idb
  )
  assert.equal(readB.record?.data[0].id, 'f2')

  // Sign-out clears reference cache completely
  await clearUserReferenceDataOnSignOut(idb)
  assert.equal(idb._stores.get(REFERENCE_STORE_NAME)!.size, 0)
  advanceReferenceCacheEpoch()
})

test('Phase 10: freshness policies distinguish fresh, stale, expired, version mismatch, and scope mismatch', () => {
  const base = {
    key: 'k',
    environmentKey: 'prod.supabase.co',
    userId: 'u1',
    floorId: 'f1',
    category: 'RUNNING',
    dataset: 'assignments_normal' as const,
    data: [],
    fetchedAt: 1_000_000,
    updatedAt: 1_000_000,
    schemaVersion: REFERENCE_CACHE_SCHEMA_VERSION,
    byteSize: 2,
  }
  const exp = {
    environmentKey: 'prod.supabase.co',
    userId: 'u1',
    floorId: 'f1',
    category: 'RUNNING',
    dataset: 'assignments_normal' as const,
    schemaVersion: REFERENCE_CACHE_SCHEMA_VERSION,
  }
  assert.equal(evaluateRecordFreshness(base, { ...exp, nowMs: 1_000_000 + 5 * 60_000 }), 'fresh')
  assert.equal(evaluateRecordFreshness(base, { ...exp, nowMs: 1_000_000 + 15 * 60_000 }), 'stale')
  assert.equal(evaluateRecordFreshness(base, { ...exp, nowMs: 1_000_000 + 25 * 60 * 60_000 }), 'expired')
  assert.equal(evaluateRecordFreshness(base, { ...exp, schemaVersion: 2, nowMs: 1_000_000 }), 'version_mismatch')
  assert.equal(evaluateRecordFreshness(base, { ...exp, floorId: 'f2', nowMs: 1_000_000 }), 'scope_mismatch')
})

test('Phase 10: failure handling (unavailable IDB, open failure, blocked upgrade, versionchange, abort, quota, oversized, circular)', async () => {
  setActiveReferenceCacheUser('u-fail')

  // Unavailable IndexedDB
  const noIdb = await writeLocalReferenceRecord({ userId: 'u-fail', dataset: 'floors', data: [] }, null)
  assert.equal(noIdb, null)

  // Open failure
  const failIdb = createMockIdbFactory({ failOpen: true })
  assert.equal(await openReferenceCacheDb(failIdb), null)

  // Blocked multi-tab upgrade
  const blockedIdb = createMockIdbFactory({ blockOpen: true })
  const origWarn = console.warn
  console.warn = () => {}
  try {
    assert.equal(await openReferenceCacheDb(blockedIdb), null)
  } finally {
    console.warn = origWarn
  }

  // versionchange closes connection cleanly
  const okIdb = createMockIdbFactory()
  const db = await openReferenceCacheDb(okIdb)
  assert.ok(db)
  okIdb._triggerVersionChange()
  assert.equal(okIdb._closedEvents.length, 1)

  // Transaction abort & quota exceeded return null without throwing
  const abortIdb = createMockIdbFactory({ abortTx: true })
  assert.equal(await writeLocalReferenceRecord({ userId: 'u-fail', dataset: 'floors', data: [{ id: '1' }] }, abortIdb), null)

  const quotaIdb = createMockIdbFactory({ quotaError: true })
  assert.equal(await writeLocalReferenceRecord({ userId: 'u-fail', dataset: 'floors', data: [{ id: '1' }] }, quotaIdb), null)

  // Oversized payload rejected (>256 KB for floors)
  const huge = 'x'.repeat(300 * 1024)
  assert.equal(await writeLocalReferenceRecord({ userId: 'u-fail', dataset: 'floors', data: huge }, okIdb), null)

  // Circular (unserializable) payload rejected
  const circular: any = {}
  circular.self = circular
  assert.equal(await writeLocalReferenceRecord({ userId: 'u-fail', dataset: 'floors', data: circular }, okIdb), null)

  await clearLocalReferenceCache(okIdb)
})

test('Phase 10: storage capacity estimate is feature-detected and existing databases/SW remain strictly untouched', async () => {
  const cap = await getBrowserStorageCapacity()
  assert.equal(typeof cap.available, 'boolean')

  // Verify database identity is strictly additive
  assert.equal(REFERENCE_CACHE_DB_NAME, 'mcd_erp_reference_cache_v1')
  assert.equal(REFERENCE_CACHE_DB_VERSION, 1)

  // Confirm existing DBs, SW, and auth files remain completely untouched & isolated
  const dailyDb = fs.readFileSync(path.join(ROOT, 'src/lib/offline/daily-entry-db.ts'), 'utf8')
  const analyticsDb = fs.readFileSync(path.join(ROOT, 'src/lib/offline/phase3-cache-db.ts'), 'utf8')
  const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8')
  const authSrc = fs.readFileSync(path.join(ROOT, 'src/lib/auth/index.ts'), 'utf8')

  assert.match(dailyDb, /const DB_NAME = 'mcd_erp_daily_entry_v1'/)
  assert.match(dailyDb, /const DB_VERSION = 5/)
  assert.doesNotMatch(dailyDb, /local-data/)
  assert.match(analyticsDb, /ANALYTICS_CACHE_DB_NAME = 'mcd_erp_analytics_cache_v1'/)
  assert.match(analyticsDb, /DASHBOARD_CACHE_SCHEMA_VERSION = 2/)
  assert.doesNotMatch(analyticsDb, /local-data/)
  assert.doesNotMatch(swSrc, /mcd_erp_reference_cache_v1|local-data/)
  assert.doesNotMatch(authSrc, /local-data|mcd_erp_reference_cache_v1/)

  // Confirm no automatic navigator.storage.persist() call exists in local-data
  const dbSrc = fs.readFileSync(path.join(ROOT, 'src/lib/offline/local-data/database.ts'), 'utf8')
  assert.doesNotMatch(dbSrc, /storage\.persist\(/)
})

test('Phase 10 (P10-CLEAR-EPOCH-001): delayed sign-out cleanup aborts without deleting newer user cache and closes DB', async () => {
  let holdCleanupOpen = false
  let releaseCleanupOpen: (() => void) | null = null
  const cleanupOpenGate = new Promise<void>((resolve) => {
    releaseCleanupOpen = resolve
  })

  const idb = createMockIdbFactory({
    delayNextOpen: () => {
      if (holdCleanupOpen) {
        holdCleanupOpen = false
        return cleanupOpenGate
      }
      return null
    },
  })

  // 1. Initialize Employee A and create Employee A's reference-cache record
  setActiveReferenceCacheUser('emp-a')
  const writtenA = await writeAuthorizedFloorsSnapshot(
    {
      userId: 'emp-a',
      floors: [{ id: 'fl-a', code: 'FL-A', name: 'Floor A' } as any],
      environmentKey: 'prod.supabase.co',
    },
    idb
  )
  assert.ok(writtenA)
  const closedBeforeCleanup = idb._closedEvents.length

  // 2. Start Employee A sign-out cleanup while holding its IndexedDB open
  holdCleanupOpen = true
  const epochBeforeCleanup = getReferenceCacheEpoch()
  const delayedCleanupPromise = clearLocalReferenceCache(idb)
  const epochAfterCleanupStart = getReferenceCacheEpoch()
  assert.ok(epochAfterCleanupStart > epochBeforeCleanup)

  // 3. Switch active user to Employee B and write Employee B's reference-cache record
  setActiveReferenceCacheUser('emp-b')
  const epochB = getReferenceCacheEpoch()
  assert.ok(epochB > epochAfterCleanupStart)

  const writtenB = await writeAuthorizedFloorsSnapshot(
    {
      userId: 'emp-b',
      floors: [{ id: 'fl-b', code: 'FL-B', name: 'Floor B' } as any],
      environmentKey: 'prod.supabase.co',
    },
    idb
  )
  assert.ok(writtenB)
  const closedBeforeRelease = idb._closedEvents.length
  assert.ok(closedBeforeRelease > closedBeforeCleanup)

  // 4. Release Employee A's delayed open and wait for outdated cleanup to settle
  releaseCleanupOpen!()
  await delayedCleanupPromise

  // 5. Verify Employee B's record is preserved, Employee A's record is absent, and delayed DB connection was closed
  assert.equal(idb._closedEvents.length, closedBeforeRelease + 1)
  const readB = await readAuthorizedFloorsSnapshot(
    { userId: 'emp-b', environmentKey: 'prod.supabase.co' },
    idb
  )
  assert.equal(readB.status, 'fresh')
  assert.equal(readB.record?.data[0].id, 'fl-b')

  const readA = await readAuthorizedFloorsSnapshot(
    { userId: 'emp-a', environmentKey: 'prod.supabase.co' },
    idb
  )
  assert.equal(readA.record, null)
  assert.equal(idb._stores.get(REFERENCE_STORE_NAME)!.size, 1)

  // 6. Verify normal sign-out cleanup still clears completely when epoch has not changed
  await clearLocalReferenceCache(idb)
  assert.equal(idb._stores.get(REFERENCE_STORE_NAME)!.size, 0)
})
