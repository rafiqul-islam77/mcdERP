import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  createClient,
  getSupabaseBrowserClient,
  removeAllBrowserRealtimeChannels,
  getBrowserRealtimeChannelCount,
} from '../src/lib/supabase/client'
import {
  buildDashboardScopeId,
  clearAnalyticsCache,
  getAnalyticsCacheEpoch,
  readDashboardCache,
  setActiveAnalyticsCacheUser,
  writeDashboardCache,
} from '../src/lib/offline/phase3-cache-db'
import type { DashboardData, DashboardFilters } from '../src/lib/dashboard/dashboard-types'

const ROOT = process.cwd()

function createMemoryIdbFactory(): IDBFactory {
  const storesData = new Map<string, Map<string, unknown>>()
  const ensureStore = (name: string) => {
    if (!storesData.has(name)) storesData.set(name, new Map())
    return storesData.get(name)!
  }
  const makeReq = <T>(resolver: () => T): IDBRequest<T> => {
    const req = {} as unknown as IDBRequest<T>
    queueMicrotask(() => {
      try {
        const res = resolver()
        ;(req as unknown as { result: T }).result = res
        req.onsuccess?.({ target: req } as unknown as Event)
      } catch (err) {
        ;(req as unknown as { error: DOMException }).error = err as DOMException
        req.onerror?.({ target: req } as unknown as Event)
      }
    })
    return req
  }

  return {
    open: () => {
      const openReq = {} as unknown as IDBOpenDBRequest
      const db: Partial<IDBDatabase> = {
        objectStoreNames: {
          contains: (name: string) => storesData.has(name),
        } as DOMStringList,
        createObjectStore: (name: string) => {
          ensureStore(name)
          return { createIndex: () => ({}) } as unknown as IDBObjectStore
        },
        transaction: () => {
          const tx = {
            objectStore: (storeName: string) => {
              const map = ensureStore(storeName)
              return {
                get: (key: string) => makeReq(() => structuredClone(map.get(key))),
                put: (val: { cacheKey: string }) =>
                  makeReq(() => {
                    map.set(val.cacheKey, structuredClone(val))
                    return val.cacheKey
                  }),
                delete: (key: string) =>
                  makeReq(() => {
                    map.delete(key)
                    return undefined
                  }),
                clear: () =>
                  makeReq(() => {
                    map.clear()
                    return undefined
                  }),
                getAll: () =>
                  makeReq(() => Array.from(map.values()).map((item) => structuredClone(item))),
              } as unknown as IDBObjectStore
            },
          } as unknown as IDBTransaction
          setTimeout(() => {
            tx.oncomplete?.({ target: tx } as unknown as Event)
          }, 0)
          return tx
        },
        close: () => undefined,
      }
      queueMicrotask(() => {
        ;(openReq as unknown as { result: IDBDatabase }).result = db as IDBDatabase
        if (!storesData.has('dashboard_snapshots') || !storesData.has('organogram_snapshots')) {
          openReq.onupgradeneeded?.({ target: openReq } as unknown as IDBVersionChangeEvent)
        }
        openReq.onsuccess?.({ target: openReq } as unknown as Event)
      })
      return openReq
    },
  } as unknown as IDBFactory
}

test('Supabase browser client returns a single reusable instance and supports channel cleanup', async () => {
  const c1 = createClient()
  const c2 = getSupabaseBrowserClient()
  assert.equal(c1, c2, 'Browser client must be reused as a singleton')
  assert.equal(typeof getBrowserRealtimeChannelCount(), 'number')
  await removeAllBrowserRealtimeChannels()
})

test('Logout and account-switch epoch guard blocks late responses from overwriting or deleting new account cache', async () => {
  const idb = createMemoryIdbFactory()
  const scope = buildDashboardScopeId({
    isSiteAdmin: false,
    floors: [{ id: 'f1' }],
    allowedCategories: ['RUNNING'],
  })
  const filters: DashboardFilters = {
    date: '2026-12-16',
    floorId: 'all',
    category: 'ALL',
    month: 12,
    year: 2026,
  }
  const makeData = (tag: string) =>
    ({ facilityKpis: { tag } }) as unknown as DashboardData

  // Account A starts an async fetch and captures its epoch
  setActiveAnalyticsCacheUser('user-a')
  const epochA = getAnalyticsCacheEpoch()

  // Before Account A resolves, user logs out and Account B logs in and caches its own snapshot
  await clearAnalyticsCache(idb)
  setActiveAnalyticsCacheUser('user-b')
  const epochB = getAnalyticsCacheEpoch()
  assert.notEqual(epochA, epochB)

  const bWritten = await writeDashboardCache(
    {
      userId: 'user-b',
      scopeId: scope,
      filters,
      data: makeData('account-b-fresh'),
      expectedEpoch: epochB,
    },
    idb
  )
  assert.ok(bWritten)

  // Account A's late async response arrives and attempts to write
  const lateAWrite = await writeDashboardCache(
    {
      userId: 'user-a',
      scopeId: scope,
      filters,
      data: makeData('stale-account-a'),
      expectedEpoch: epochA,
    },
    idb
  )
  assert.equal(lateAWrite, null, 'Late response from previous account must be rejected')

  // Account B's cache remains intact and Account A's cache was never written
  const bRead = await readDashboardCache({ userId: 'user-b', scopeId: scope, filters }, idb)
  assert.ok(bRead)
  assert.equal((bRead.data.facilityKpis as unknown as { tag: string }).tag, 'account-b-fresh')

  const aRead = await readDashboardCache({ userId: 'user-a', scopeId: scope, filters }, idb)
  assert.equal(aRead, null)
})

test('Phase 4 lifecycle invariants: primitive Presence deps, Strict Mode guard, offline Realtime gate, DELETE fallback, and obsolete hook removal', () => {
  // 1. Obsolete Realtime hooks must be removed
  assert.equal(
    fs.existsSync(path.join(ROOT, 'src/components/dashboard/use-dashboard-realtime.ts')),
    false
  )
  assert.equal(
    fs.existsSync(path.join(ROOT, 'src/components/digital-display/use-digital-display-realtime.ts')),
    false
  )

  // 2. PresenceProvider uses primitive dependencies [userId, employeeId, userName], never [user]
  const presenceProviderSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/presence/presence-provider.tsx'),
    'utf8'
  )
  assert.equal(/\[userId,\s*employeeId,\s*userName\]/.test(presenceProviderSrc), true)
  assert.equal(/\[\s*user\s*\]/.test(presenceProviderSrc), false)
  assert.equal(/removeAllBrowserRealtimeChannels/.test(presenceProviderSrc), true)

  // 3. createPresenceChannel prevents post-cleanup tracking / sync callbacks
  const presenceLibSrc = fs.readFileSync(path.join(ROOT, 'src/lib/presence/index.ts'), 'utf8')
  assert.equal(/let isActive = true/.test(presenceLibSrc), true)
  assert.equal(/if \(!isActive\) return/.test(presenceLibSrc), true)
  assert.equal(/supabase\.getChannels/.test(presenceLibSrc), true)

  // 4. Daily Entry Realtime respects offline state, prevents duplicate channels, and cleans up via removeChannel
  const dailyRealtimeSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/needle/daily-entry/use-daily-entry-realtime.ts'),
    'utf8'
  )
  assert.equal(/isOnline/.test(dailyRealtimeSrc), true)
  assert.equal(/hasSubscribedOnce/.test(dailyRealtimeSrc), true)
  assert.equal(/supabase\.getChannels/.test(dailyRealtimeSrc), true)
  assert.equal(/\[date,\s*floorId,\s*category,\s*enabled,\s*isOnline\]/.test(dailyRealtimeSrc), true)

  // 5. Daily Entry shell handles incomplete DELETE payloads authoritatively instead of silently dropping them
  const dailyShellSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/needle/daily-entry/daily-entry-shell.tsx'),
    'utf8'
  )
  assert.equal(
    /payload\.eventType === 'DELETE' && \(!record\?\.needle_item_id \|\| !record\?\.transaction_date\)/.test(
      dailyShellSrc
    ),
    true
  )
  assert.equal(
    /payload\.eventType === 'DELETE' && \(!record\?\.needle_item_id \|\| !record\?\.record_date\)/.test(
      dailyShellSrc
    ),
    true
  )

  // 6. Sidebar logout cleans up Realtime channels, analytics cache, and heartbeat meta while keeping prefetch={false}
  const sidebarSrc = fs.readFileSync(path.join(ROOT, 'src/components/layout/sidebar.tsx'), 'utf8')
  assert.equal(/removeAllBrowserRealtimeChannels/.test(sidebarSrc), true)
  assert.equal(/clearAnalyticsCache/.test(sidebarSrc), true)
  assert.equal(/clearHeartbeatMeta/.test(sidebarSrc), true)
})
