import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  classifyStoragePressure,
  formatBytes,
} from '@/lib/offline/storage-management/format'
import {
  inspectOriginStorage,
  requestPersistentStorage,
} from '@/lib/offline/storage-management/storage-monitor'
import {
  clearCurrentUserReferenceCache,
  readUserOfflineProtectionSummary,
} from '@/lib/offline/storage-management/offline-protection'
import {
  REFERENCE_CACHE_DB_NAME,
  REFERENCE_STORE_NAME,
} from '@/lib/offline/local-data/cache-policy'
import {
  getReferenceCacheEpoch,
  setActiveReferenceCacheUser,
} from '@/lib/offline/local-data/database'
import { writeAuthorizedFloorsSnapshot } from '@/lib/offline/local-data/reference-data'

const ROOT = process.cwd()

function createMockMultiDbFactory(options: {
  seedDailyEntry?: boolean
  seedAnalytics?: boolean
  delayNextOpen?: () => Promise<void> | null
  failTx?: boolean
} = {}) {
  const dbs = new Map<string, Map<string, Map<string, any>>>()

  const ensureStore = (dbName: string, storeName: string) => {
    let dbMap = dbs.get(dbName)
    if (!dbMap) {
      dbMap = new Map()
      dbs.set(dbName, dbMap)
    }
    let storeMap = dbMap.get(storeName)
    if (!storeMap) {
      storeMap = new Map()
      dbMap.set(storeName, storeMap)
    }
    return storeMap
  }

  if (options.seedDailyEntry) {
    const q = ensureStore('mcd_erp_daily_entry_v1', 'pending_queue')
    q.set('op-a-1', { id: 'op-a-1', user_id: 'emp-a', status: 'pending', value: 10 })
    q.set('op-a-2', { id: 'op-a-2', user_id: 'emp-a', status: 'failed', value: 5 })
    q.set('op-a-3', { id: 'op-a-3', user_id: 'emp-a', status: 'uncertain', value: 2 })
    q.set('op-b-1', { id: 'op-b-1', user_id: 'emp-b', status: 'pending', value: 99 })

    const d = ensureStore('mcd_erp_daily_entry_v1', 'drafts')
    d.set('emp-a:2026-12-29:fl-1:RUNNING', {
      sheet_key: 'emp-a:2026-12-29:fl-1:RUNNING',
      user_id: 'emp-a',
      cells: { 'item-1': { received: 10 } },
    })
    d.set('emp-a:empty', {
      sheet_key: 'emp-a:empty',
      user_id: 'emp-a',
      cells: {},
    })
    d.set('emp-b:2026-12-29:fl-1:RUNNING', {
      sheet_key: 'emp-b:2026-12-29:fl-1:RUNNING',
      user_id: 'emp-b',
      cells: { 'item-2': { delivery: 3 } },
    })
  }

  if (options.seedAnalytics) {
    const dash = ensureStore('mcd_erp_analytics_cache_v1', 'dashboard_snapshots')
    dash.set('k-dash', { cacheKey: 'k-dash', userId: 'emp-a', marker: 'KEEP_DASH' })
    const org = ensureStore('mcd_erp_analytics_cache_v1', 'organogram_snapshots')
    org.set('k-org', { cacheKey: 'k-org', userId: 'emp-a', marker: 'KEEP_ORG' })
  }

  const closedCount = { value: 0 }

  const factory: any = {
    async databases() {
      return Array.from(dbs.keys()).map((name) => ({ name, version: 1 }))
    },
    open(dbName: string, _version?: number) {
      const req: any = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
        transaction: { abort() {} },
      }
      const delay = options.delayNextOpen ? options.delayNextOpen() : null
      const complete = () => {
        if (!dbs.has(dbName)) {
          dbs.set(dbName, new Map())
        }
        const dbMap = dbs.get(dbName)!
        const db: any = {
          objectStoreNames: {
            contains: (n: string) => dbMap.has(n),
          },
          createObjectStore(n: string) {
            ensureStore(dbName, n)
            return { createIndex() {} }
          },
          onversionchange: null,
          close() {
            closedCount.value += 1
          },
          transaction(storeNames: string | string[], _mode: string) {
            const list = Array.isArray(storeNames) ? storeNames : [storeNames]
            let ended = false
            const scheduleEnd = () => {
              if (ended) return
              ended = true
              setTimeout(() => {
                if (options.failTx) {
                  tx.error = new Error('QuotaExceededError')
                  tx.onerror?.()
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
              abort() {
                ended = true
                setTimeout(() => tx.onabort?.(), 0)
              },
              objectStore(name: string) {
                const map = ensureStore(dbName, name)
                if (!list.includes(name)) throw new Error(`Store not in tx: ${name}`)
                return {
                  getAll() {
                    const r: any = { result: [], error: null, onsuccess: null, onerror: null }
                    queueMicrotask(() => {
                      r.result = Array.from(map.values()).map((v) => structuredClone(v))
                      r.onsuccess?.()
                      scheduleEnd()
                    })
                    return r
                  },
                  put(val: any) {
                    map.set(val.key ?? val.id ?? val.cacheKey ?? val.sheet_key, structuredClone(val))
                    scheduleEnd()
                  },
                  delete(key: string) {
                    map.delete(key)
                    scheduleEnd()
                  },
                  clear() {
                    throw new Error('clearCurrentUserReferenceCache must NEVER call store.clear()!')
                  },
                }
              },
            }
            return tx
          },
        }
        req.result = db
        if (dbName === REFERENCE_CACHE_DB_NAME && !dbMap.has(REFERENCE_STORE_NAME)) {
          req.onupgradeneeded?.({ target: req })
        }
        req.onsuccess?.({ target: req })
      }
      if (delay) void delay.then(() => queueMicrotask(complete))
      else queueMicrotask(complete)
      return req
    },
    _dbs: dbs,
    _closedCount: closedCount,
  }

  return factory as IDBFactory & {
    _dbs: Map<string, Map<string, Map<string, any>>>
    _closedCount: { value: number }
  }
}

test('Phase 13: byte formatting and storage pressure classification handle valid and invalid values', () => {
  assert.equal(formatBytes(null), 'Unavailable')
  assert.equal(formatBytes(-5), 'Unavailable')
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(2048), '2.0 KB')
  assert.equal(formatBytes(125 * 1024 * 1024), '125 MB')
  assert.equal(formatBytes(2.5 * 1024 * 1024 * 1024), '2.50 GB')

  assert.deepEqual(classifyStoragePressure(null, 1000), {
    usagePercent: null,
    availableBytes: null,
    pressure: 'unavailable',
  })
  assert.equal(classifyStoragePressure(50, 0).pressure, 'unavailable')
  assert.equal(classifyStoragePressure(100, 1000).pressure, 'normal')
  assert.equal(classifyStoragePressure(700, 1000).pressure, 'elevated')
  assert.equal(classifyStoragePressure(900, 1000).pressure, 'high')
  assert.equal(classifyStoragePressure(900, 1000).availableBytes, 100)
})

test('Phase 13: storage monitoring and user-initiated persistence handle supported, denied, error, and unsupported APIs', async () => {
  // Missing navigator.storage
  const missing = await inspectOriginStorage({ customStorage: null })
  assert.equal(missing.estimateSupported, false)
  assert.equal(missing.persistSupported, false)
  assert.equal(missing.persistence, 'unsupported')
  assert.equal(missing.pressure, 'unavailable')

  // Valid estimate + not enabled
  let persistCalls = 0
  const snap = await inspectOriginStorage({
    customStorage: {
      estimate: async () => ({ usage: 500, quota: 1000 }),
      persisted: async () => false,
      persist: async () => {
        persistCalls += 1
        return true
      },
    },
  })
  assert.equal(persistCalls, 0, 'inspectOriginStorage must NEVER call persist() automatically')
  assert.equal(snap.usagePercent, 50)
  assert.equal(snap.persistence, 'not_enabled')

  // Explicit persist granted
  const granted = await requestPersistentStorage({ persist: async () => true })
  assert.deepEqual(granted, { outcome: 'granted', status: 'enabled' })

  // Explicit persist denied
  const denied = await requestPersistentStorage({ persist: async () => false })
  assert.deepEqual(denied, { outcome: 'denied', status: 'not_enabled' })

  // Explicit persist error & unsupported
  const errored = await requestPersistentStorage({
    persist: async () => {
      throw new Error('Permission denied')
    },
  })
  assert.deepEqual(errored, { outcome: 'error', status: 'unknown' })
  assert.deepEqual(await requestPersistentStorage(null), {
    outcome: 'unsupported',
    status: 'unsupported',
  })

  // Estimate error returns unavailable cleanly without throwing
  const estErr = await inspectOriginStorage({
    customStorage: {
      estimate: async () => {
        throw new Error('Private mode blocked')
      },
      persisted: async () => {
        throw new Error('Private mode blocked')
      },
    },
  })
  assert.equal(estErr.pressure, 'unavailable')
  assert.equal(estErr.persistence, 'unknown')
})

test('Phase 13: read-only summary isolates users and never creates empty Daily Entry DB', async () => {
  // Fresh browser without Daily Entry DB
  const emptyIdb = createMockMultiDbFactory()
  const emptySummary = await readUserOfflineProtectionSummary('emp-a', emptyIdb)
  assert.equal(emptySummary.dailyEntryAvailable, false)
  assert.equal(emptyIdb._dbs.has('mcd_erp_daily_entry_v1'), false)

  // Populated DB with multiple users
  const idb = createMockMultiDbFactory({ seedDailyEntry: true, seedAnalytics: true })
  const summaryA = await readUserOfflineProtectionSummary('emp-a', idb)
  assert.equal(summaryA.dailyEntryAvailable, true)
  assert.equal(summaryA.pendingCount, 3)
  assert.equal(summaryA.attentionCount, 2) // failed + uncertain
  assert.equal(summaryA.draftCount, 1) // empty draft excluded

  const summaryB = await readUserOfflineProtectionSummary('emp-b', idb)
  assert.equal(summaryB.pendingCount, 1)
  assert.equal(summaryB.attentionCount, 0)
  assert.equal(summaryB.draftCount, 1)
})

test('Phase 13: selective reference-cache cleanup deletes ONLY current user reference records and preserves all critical DBs', async () => {
  const idb = createMockMultiDbFactory({ seedDailyEntry: true, seedAnalytics: true })
  const pendingBefore = JSON.stringify(Array.from(idb._dbs.get('mcd_erp_daily_entry_v1')!.get('pending_queue')!.values()))
  const draftsBefore = JSON.stringify(Array.from(idb._dbs.get('mcd_erp_daily_entry_v1')!.get('drafts')!.values()))
  const dashBefore = JSON.stringify(Array.from(idb._dbs.get('mcd_erp_analytics_cache_v1')!.get('dashboard_snapshots')!.values()))
  const orgBefore = JSON.stringify(Array.from(idb._dbs.get('mcd_erp_analytics_cache_v1')!.get('organogram_snapshots')!.values()))

  // Write Employee A reference record, plus manually seed a concurrent-tab Employee B record
  setActiveReferenceCacheUser('emp-a')
  await writeAuthorizedFloorsSnapshot(
    { userId: 'emp-a', floors: [{ id: 'fl-a', code: 'A', name: 'Floor A' } as any], environmentKey: 'prod.supabase.co' },
    idb
  )
  const refStore = idb._dbs.get(REFERENCE_CACHE_DB_NAME)!.get(REFERENCE_STORE_NAME)!
  refStore.set('env:prod.supabase.co::u:emp-b::f:all::c:ALL::ds:floors::v:1', {
    key: 'env:prod.supabase.co::u:emp-b::f:all::c:ALL::ds:floors::v:1',
    userId: 'emp-b',
    dataset: 'floors',
    byteSize: 40,
    data: [{ id: 'fl-b' }],
  })

  const clearRes = await clearCurrentUserReferenceCache('emp-a', idb)
  assert.equal(clearRes.success, true)
  assert.equal(clearRes.deletedCount, 1)
  assert.equal(clearRes.aborted, false)

  // Employee B's concurrent-tab record MUST remain intact
  assert.equal(refStore.size, 1)
  assert.equal(Array.from(refStore.values())[0].userId, 'emp-b')

  // ALL critical DBs preserved byte-for-byte
  assert.equal(JSON.stringify(Array.from(idb._dbs.get('mcd_erp_daily_entry_v1')!.get('pending_queue')!.values())), pendingBefore)
  assert.equal(JSON.stringify(Array.from(idb._dbs.get('mcd_erp_daily_entry_v1')!.get('drafts')!.values())), draftsBefore)
  assert.equal(JSON.stringify(Array.from(idb._dbs.get('mcd_erp_analytics_cache_v1')!.get('dashboard_snapshots')!.values())), dashBefore)
  assert.equal(JSON.stringify(Array.from(idb._dbs.get('mcd_erp_analytics_cache_v1')!.get('organogram_snapshots')!.values())), orgBefore)
})

test('Phase 13: delayed cleanup aborts on account switch without deleting records and handles tx errors safely', async () => {
  let hold = false
  let release: (() => void) | null = null
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const idb = createMockMultiDbFactory({
    delayNextOpen: () => {
      if (hold) {
        hold = false
        return gate
      }
      return null
    },
  })

  setActiveReferenceCacheUser('emp-a')
  await writeAuthorizedFloorsSnapshot(
    { userId: 'emp-a', floors: [{ id: 'fl-a', code: 'A', name: 'Floor A' } as any], environmentKey: 'prod.supabase.co' },
    idb
  )

  hold = true
  const e0 = getReferenceCacheEpoch()
  const p = clearCurrentUserReferenceCache('emp-a', idb)
  setActiveReferenceCacheUser('emp-b')
  assert.ok(getReferenceCacheEpoch() > e0)
  release!()

  const abortedRes = await p
  assert.equal(abortedRes.success, false)
  assert.equal(abortedRes.aborted, true)
  assert.equal(abortedRes.deletedCount, 0)

  // Tx failure returns error cleanly without throwing
  const failIdb = createMockMultiDbFactory({ failTx: true })
  setActiveReferenceCacheUser('emp-fail')
  failIdb._dbs.set(
    REFERENCE_CACHE_DB_NAME,
    new Map([[REFERENCE_STORE_NAME, new Map([['k1', { key: 'k1', userId: 'emp-fail', byteSize: 10 }]])]])
  )
  const failRes = await clearCurrentUserReferenceCache('emp-fail', failIdb)
  assert.equal(failRes.success, false)
  assert.match(failRes.error || '', /QuotaExceededError/)
})

test('Phase 13: Phase 9 SW, Phase 10 P10-CLEAR-EPOCH-001, Phase 12 Workers, and DB schemas remain preserved', () => {
  const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8')
  assert.doesNotMatch(swSrc, /storage-management|local-storage-section/i)

  const repoSrc = fs.readFileSync(path.join(ROOT, 'src/lib/offline/local-data/repository.ts'), 'utf8')
  assert.match(repoSrc, /clearEpoch = getReferenceCacheEpoch\(\)/)

  const deSrc = fs.readFileSync(path.join(ROOT, 'src/lib/offline/daily-entry-db.ts'), 'utf8')
  assert.match(deSrc, /const DB_VERSION = 5/)
  assert.doesNotMatch(deSrc, /storage-management/)

  const workerSrc = fs.readFileSync(path.join(ROOT, 'src/lib/workers/workers/pdf.worker.ts'), 'utf8')
  assert.doesNotMatch(workerSrc, /storage-management/)

  const uiSrc = fs.readFileSync(path.join(ROOT, 'src/components/profile/local-storage-section.tsx'), 'utf8')
  assert.doesNotMatch(uiSrc, /supabase|clearAllData|deleteDatabase|caches\.delete/i)
  assert.match(uiSrc, /Request Persistent Storage/)
  assert.match(uiSrc, /Clear Temporary Reference Cache/)
})
