import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  HEARTBEAT_INTERVAL_MS,
  DIGITAL_DISPLAY_STATS_REFRESH_MS,
  ORGANOGRAM_DAILY_CHECK_INTERVAL_MS,
  isHourlyRefreshDue,
  isOrganogramDailyRefreshDue,
  isCoordinatedHeartbeatDue,
  isHeartbeatAuthFailureResponse,
  performApplicationHeartbeat,
  writeHeartbeatMeta,
  clearHeartbeatMeta,
  formatDhakaDateTimeLabel,
} from '../src/lib/refresh/policies'
import {
  MAX_DASHBOARD_CACHE_ENTRIES,
  buildDashboardScopeId,
  buildDashboardCacheKey,
  readDashboardCache,
  writeDashboardCache,
  readOrganogramCache,
  writeOrganogramCache,
  clearAnalyticsCache,
} from '../src/lib/offline/phase3-cache-db'
import type { DashboardData, DashboardFilters } from '../src/lib/dashboard/dashboard-types'
import type { DigitalDisplayOrganogramData } from '../src/lib/digital-display/display-types'
import type { OrganogramPagePayload } from '../src/lib/organogram/types'

const ROOT = process.cwd()

/**
 * Minimal in-memory IDBFactory shim matching the exact IndexedDB APIs used by
 * `src/lib/offline/phase3-cache-db.ts` (open, objectStoreNames, transactions, get, put, delete, getAll, clear).
 */
function createMemoryIdbFactory(): IDBFactory {
  const storesData = new Map<string, Map<string, unknown>>()

  const ensureStore = (name: string) => {
    if (!storesData.has(name)) {
      storesData.set(name, new Map())
    }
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

  const factory = {
    open: (_name: string, _version?: number) => {
      const openReq = {} as unknown as IDBOpenDBRequest

      const db: Partial<IDBDatabase> = {
        objectStoreNames: {
          contains: (name: string) => storesData.has(name),
        } as DOMStringList,
        createObjectStore: (name: string) => {
          ensureStore(name)
          return {
            createIndex: () => ({}),
          } as unknown as IDBObjectStore
        },
        transaction: (storeNames: string | string[]) => {
          const names = Array.isArray(storeNames) ? storeNames : [storeNames]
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
                  makeReq(() =>
                    Array.from(map.values()).map((item) => structuredClone(item))
                  ),
              } as unknown as IDBObjectStore
            },
          } as unknown as IDBTransaction
          // Fire tx.oncomplete on a later tick after queued requests finish
          setTimeout(() => {
            tx.oncomplete?.({ target: tx } as unknown as Event)
          }, 0)
          void names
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
  }

  return factory as unknown as IDBFactory
}

function createMemoryWindowEnv() {
  const storage = new Map<string, string>()
  const prevWindow = (globalThis as { window?: unknown }).window
  ;(globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v)
      },
      removeItem: (k: string) => {
        storage.delete(k)
      },
    },
  }
  return () => {
    ;(globalThis as { window?: unknown }).window = prevWindow
  }
}

function makeDummyDashboardData(tag: string): DashboardData {
  return {
    facilityKpis: {
      totalEmployees: 10,
      runningLines: 5,
      totalMachinery: 120,
      tag,
    } as unknown as DashboardData['facilityKpis'],
  } as unknown as DashboardData
}

test('Phase 3 refresh policy constants match 60m heartbeat & display stats and 60s daily check', () => {
  assert.equal(HEARTBEAT_INTERVAL_MS, 60 * 60 * 1000)
  assert.equal(DIGITAL_DISPLAY_STATS_REFRESH_MS, 60 * 60 * 1000)
  assert.equal(ORGANOGRAM_DAILY_CHECK_INTERVAL_MS, 60 * 1000)
})

test('Heartbeat coordination: 60m multi-tab dedupe, account isolation, offline gate, overlap guard, and auth redirect stop', async () => {
  const restoreWindow = createMemoryWindowEnv()
  try {
    const t0 = Date.UTC(2026, 11, 15, 10, 0, 0)

    // 1. Offline skips network completely
    let fetchCount = 0
    const offlineResult = await performApplicationHeartbeat({
      userId: 'user-1',
      isOnline: () => false,
      fetchFn: (async () => {
        fetchCount += 1
        return new Response(JSON.stringify({ success: true }), { status: 200 })
      }) as typeof fetch,
      nowMs: () => t0,
    })
    assert.equal(offlineResult.status, 'skipped_offline')
    assert.equal(fetchCount, 0)

    // 2. Overlapping in-flight request is skipped
    const inFlightResult = await performApplicationHeartbeat({
      userId: 'user-1',
      isOnline: () => true,
      inFlightRef: { current: true },
      fetchFn: (async () => {
        fetchCount += 1
        return new Response(JSON.stringify({ success: true }), { status: 200 })
      }) as typeof fetch,
      nowMs: () => t0,
    })
    assert.equal(inFlightResult.status, 'skipped_in_flight')
    assert.equal(fetchCount, 0)

    // 3. First due heartbeat sends with redirect:'manual', records timestamp across tabs
    let capturedInit: RequestInit | undefined
    const sentResult = await performApplicationHeartbeat({
      userId: 'user-1',
      isOnline: () => true,
      nowMs: () => t0,
      fetchFn: (async (_url: RequestInfo | URL, init?: RequestInit) => {
        fetchCount += 1
        capturedInit = init
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }) as typeof fetch,
    })
    assert.equal(sentResult.status, 'sent')
    assert.equal(fetchCount, 1)
    assert.equal(capturedInit?.redirect, 'manual')

    // 4. Second tab for the SAME user 15 minutes later (or on reconnect) is deduplicated (0 requests)
    const tab2Early = await performApplicationHeartbeat({
      userId: 'user-1',
      isOnline: () => true,
      nowMs: () => t0 + 15 * 60 * 1000,
      fetchFn: (async () => {
        fetchCount += 1
        return new Response(JSON.stringify({ success: true }), { status: 200 })
      }) as typeof fetch,
    })
    assert.equal(tab2Early.status, 'skipped_deduped')
    assert.equal(fetchCount, 1)

    // 5. Different user account ('user-2') runs independently without sharing 'user-1' cooldown
    const user2Result = await performApplicationHeartbeat({
      userId: 'user-2',
      isOnline: () => true,
      nowMs: () => t0 + 15 * 60 * 1000,
      fetchFn: (async () => {
        fetchCount += 1
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }) as typeof fetch,
    })
    assert.equal(user2Result.status, 'sent')
    assert.equal(fetchCount, 2)

    // 6. After full 60 minutes, user-1 heartbeat becomes due again, detects 307 redirect HTML / 401 and stops retry loops
    assert.equal(isCoordinatedHeartbeatDue('user-1', t0 + 60 * 60 * 1000), true)
    const authHaltedRef = { current: false }
    let haltedCallbackCalls = 0
    const redirectStopResult = await performApplicationHeartbeat({
      userId: 'user-1',
      isOnline: () => true,
      nowMs: () => t0 + 60 * 60 * 1000,
      authHaltedRef,
      onAuthHalted: () => {
        haltedCallbackCalls += 1
      },
      fetchFn: (async () => {
        fetchCount += 1
        return {
          type: 'opaqueredirect',
          status: 0,
          ok: false,
          redirected: false,
          headers: new Headers(),
        } as unknown as Response
      }) as typeof fetch,
    })
    assert.equal(redirectStopResult.status, 'auth_failed')
    assert.equal(authHaltedRef.current, true)
    assert.equal(haltedCallbackCalls, 1)

    // Subsequent retries must stay halted (0 additional network calls)
    const retryAfterAuthFail = await performApplicationHeartbeat({
      userId: 'user-1',
      isOnline: () => true,
      nowMs: () => t0 + 120 * 60 * 1000,
      authHaltedRef,
      fetchFn: (async () => {
        fetchCount += 1
        return new Response(JSON.stringify({ success: true }), { status: 200 })
      }) as typeof fetch,
    })
    assert.equal(retryAfterAuthFail.status, 'skipped_halted')
    assert.equal(fetchCount, 3)

    // HTML response disguised as HTTP 200 also triggers auth halt
    assert.equal(
      isHeartbeatAuthFailureResponse({
        status: 200,
        headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      }),
      true
    )

    writeHeartbeatMeta('user-1', { lastBeatAt: t0, authHalted: false })
    clearHeartbeatMeta('user-1')
    assert.equal(isCoordinatedHeartbeatDue('user-1', t0 + 1000), true)
  } finally {
    restoreWindow()
  }
})

test('Dashboard IndexedDB cache isolates users, permission scopes, filter keys, and enforces 25-entry LRU cap', async () => {
  const idb = createMemoryIdbFactory()
  const scopeA = buildDashboardScopeId({
    isSiteAdmin: false,
    floors: [{ id: 'f1' }, { id: 'f2' }],
    allowedCategories: ['RUNNING', 'NEW'],
  })
  const scopeRestricted = buildDashboardScopeId({
    isSiteAdmin: false,
    floors: [{ id: 'f1' }],
    allowedCategories: ['RUNNING'],
  })
  const baseFilters: DashboardFilters = {
    date: '2026-12-15',
    floorId: 'all',
    category: 'ALL',
    month: 12,
    year: 2026,
  }

  // Write for user-1 + scopeA
  await writeDashboardCache(
    {
      userId: 'user-1',
      scopeId: scopeA,
      filters: baseFilters,
      data: makeDummyDashboardData('u1-scopeA'),
      fetchedAt: '2026-12-15T10:00:00.000Z',
    },
    idb
  )

  const hit = await readDashboardCache(
    { userId: 'user-1', scopeId: scopeA, filters: baseFilters },
    idb
  )
  assert.ok(hit)
  assert.equal((hit.data.facilityKpis as unknown as { tag: string }).tag, 'u1-scopeA')

  // Scope change miss
  const scopeMiss = await readDashboardCache(
    { userId: 'user-1', scopeId: scopeRestricted, filters: baseFilters },
    idb
  )
  assert.equal(scopeMiss, null)

  // User isolation: user-2 cannot read user-1 snapshot
  const crossUserRead = await readDashboardCache(
    { userId: 'user-2', scopeId: scopeA, filters: baseFilters },
    idb
  )
  assert.equal(crossUserRead, null)

  // Key differentiation on date change
  assert.notEqual(
    buildDashboardCacheKey({ userId: 'user-1', scopeId: scopeA, filters: baseFilters }),
    buildDashboardCacheKey({
      userId: 'user-1',
      scopeId: scopeA,
      filters: { ...baseFilters, date: '2026-12-14' },
    })
  )

  // Writing as user-1 across MAX_DASHBOARD_CACHE_ENTRIES + 3 distinct filter keys bounds cache to 25
  for (let i = 1; i <= MAX_DASHBOARD_CACHE_ENTRIES + 3; i++) {
    await writeDashboardCache(
      {
        userId: 'user-1',
        scopeId: scopeA,
        filters: { ...baseFilters, date: `2026-11-${String(i).padStart(2, '0')}` },
        data: makeDummyDashboardData(`entry-${i}`),
      },
      idb
    )
  }

  // Entry 1 (oldest) evicted, newest entry preserved
  const evicted = await readDashboardCache(
    { userId: 'user-1', scopeId: scopeA, filters: { ...baseFilters, date: '2026-11-01' } },
    idb
  )
  assert.equal(evicted, null)

  const newest = await readDashboardCache(
    {
      userId: 'user-1',
      scopeId: scopeA,
      filters: {
        ...baseFilters,
        date: `2026-11-${String(MAX_DASHBOARD_CACHE_ENTRIES + 3).padStart(2, '0')}`,
      },
    },
    idb
  )
  assert.ok(newest)

  // Logout cache clear empties store completely
  await clearAnalyticsCache(idb)
  const afterLogout = await readDashboardCache(
    {
      userId: 'user-1',
      scopeId: scopeA,
      filters: {
        ...baseFilters,
        date: `2026-11-${String(MAX_DASHBOARD_CACHE_ENTRIES + 3).padStart(2, '0')}`,
      },
    },
    idb
  )
  assert.equal(afterLogout, null)
})

test('Organogram daily Asia/Dhaka rollover check and display/full IndexedDB cache isolation', async () => {
  const idb = createMemoryIdbFactory()

  // Before midnight Bangladesh (17:59 UTC = 23:59 Asia/Dhaka on Dec 15)
  const beforeDhakaMidnight = new Date('2026-12-15T17:59:30.000Z')
  assert.equal(isOrganogramDailyRefreshDue('2026-12-15', beforeDhakaMidnight), false)

  // After midnight Bangladesh (18:00:30 UTC = 00:00:30 Asia/Dhaka on Dec 16)
  const afterDhakaMidnight = new Date('2026-12-15T18:00:30.000Z')
  assert.equal(isOrganogramDailyRefreshDue('2026-12-15', afterDhakaMidnight), true)
  assert.equal(isOrganogramDailyRefreshDue('2026-12-16', afterDhakaMidnight), false)

  // Hourly stats check
  const t0 = 1_700_000_000_000
  assert.equal(isHourlyRefreshDue(t0, t0 + 59 * 60 * 1000), false)
  assert.equal(isHourlyRefreshDue(t0, t0 + 60 * 60 * 1000), true)

  // Organogram cache reuse vs midnight rollover
  const sampleDisplayOrg = {
    generatedAt: '2026-12-15T06:00:00.000Z',
    roots: [],
    departmentHeads: [],
    sectionHeads: [],
    departmentHeadLabel: null,
    sectionHeadLabel: null,
    totalVisibleRoles: 0,
    totalVisibleEmployees: 0,
    general: {
      title: 'Org',
      subtitle: 'Sub',
      departmentName: 'MCD',
      showEmployeeId: false,
      showDesignation: true,
      showDepartment: true,
    },
  } as unknown as DigitalDisplayOrganogramData

  await writeOrganogramCache(
    {
      userId: 'tv-user',
      scope: 'display',
      permissionScope: 'viewer',
      businessDate: '2026-12-15',
      generatedAt: sampleDisplayOrg.generatedAt,
      payload: sampleDisplayOrg,
    },
    idb
  )

  const sameDayRead = await readOrganogramCache<DigitalDisplayOrganogramData>(
    {
      userId: 'tv-user',
      scope: 'display',
      permissionScope: 'viewer',
      referenceDate: beforeDhakaMidnight,
    },
    idb
  )
  assert.ok(sameDayRead)
  assert.equal(sameDayRead.isSameBusinessDay, true)

  // Next day preserves stale entry for fallback while marking isSameBusinessDay=false
  const nextDayRead = await readOrganogramCache<DigitalDisplayOrganogramData>(
    {
      userId: 'tv-user',
      scope: 'display',
      permissionScope: 'viewer',
      referenceDate: afterDhakaMidnight,
    },
    idb
  )
  assert.ok(nextDayRead)
  assert.equal(nextDayRead.isSameBusinessDay, false)

  // Different scope ('full') stays isolated from 'display'
  const fullScopeMiss = await readOrganogramCache<OrganogramPagePayload>(
    {
      userId: 'tv-user',
      scope: 'full',
      permissionScope: 'viewer',
      referenceDate: beforeDhakaMidnight,
    },
    idb
  )
  assert.equal(fullScopeMiss, null)

  // Dhaka operational date formatting works cleanly
  const formatted = formatDhakaDateTimeLabel('2026-12-15T12:00:00.000Z')
  assert.match(formatted, /15 Dec 2026/)
})

test('Source structural verification: strictly on-demand Dashboard, hourly Display/Heartbeat, decoupled Organogram, intact Daily Entry IDB & Phase 2 links', () => {
  const dashboardPageSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(protected)/dashboard/page.tsx'),
    'utf8'
  )
  const dashboardClientSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/dashboard/dashboard-client.tsx'),
    'utf8'
  )
  const dashboardFiltersSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/dashboard/dashboard-filters.tsx'),
    'utf8'
  )
  const presenceProviderSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/presence/presence-provider.tsx'),
    'utf8'
  )
  const displayRotationSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/digital-display/DisplayRotation.tsx'),
    'utf8'
  )
  const organogramPageSrc = fs.readFileSync(
    path.join(ROOT, 'src/app/(protected)/organogram/page.tsx'),
    'utf8'
  )
  const sidebarSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/layout/sidebar.tsx'),
    'utf8'
  )
  const avatarValidationSrc = fs.readFileSync(
    path.join(ROOT, 'src/lib/profile-picture/validation.ts'),
    'utf8'
  )

  // Dashboard SSR must never run analytical queries
  assert.equal(/getDashboardDataAction/.test(dashboardPageSrc), false)
  assert.equal(/userId=\{user\.profile\.id\}/.test(dashboardPageSrc), true)

  // Dashboard client must be strictly on-demand without Realtime, visibilitychange reload, or filter-Bar Refresh button
  assert.equal(/useDashboardRealtime/.test(dashboardClientSrc), false)
  assert.equal(/getDashboardFacilityKpisAction/.test(dashboardClientSrc), false)
  assert.equal(/visibilitychange/.test(dashboardClientSrc), false)
  assert.equal(dashboardClientSrc.includes('Load Dashboard'), true)
  assert.equal(/inFlightSetRef/.test(dashboardClientSrc), true)
  assert.equal(/latestViewKeyRef/.test(dashboardClientSrc), true)
  assert.equal(/\bonRefresh\b/.test(dashboardFiltersSrc), false)

  // Heartbeat must use 60m constant + redirect-safe helper, no 3-minute interval
  assert.equal(/HEARTBEAT_INTERVAL_MS/.test(presenceProviderSrc), true)
  assert.equal(/performApplicationHeartbeat/.test(presenceProviderSrc), true)
  assert.equal(/3\s*\*\s*60\s*\*\s*1000/.test(presenceProviderSrc), false)

  // Digital Display must use 60m stats refresh, independent daily Organogram, zero Realtime storms, and zero operating-hour caps
  assert.equal(/DIGITAL_DISPLAY_STATS_REFRESH_MS/.test(displayRotationSrc), true)
  assert.equal(/useDigitalDisplayRealtime/.test(displayRotationSrc), false)
  assert.equal(/payload\.settings\.refreshInterval\s*\)\s*\*\s*1000/.test(displayRotationSrc), false)
  assert.equal(/ORGANOGRAM_DAILY_CHECK_INTERVAL_MS/.test(displayRotationSrc), true)
  assert.equal(/\/api\/organogram\?scope=display/.test(displayRotationSrc), true)

  // Organogram page SSR must not hit Organogram DB tables on every visit
  assert.equal(/loadOrganogramData/.test(organogramPageSrc), false)

  // Logout clears analytics cache while preserving Phase 2 prefetch={false} and Daily Entry IDB
  assert.equal(/clearAnalyticsCache/.test(sidebarSrc), true)
  const linkTags = sidebarSrc.match(/<Link\b[\s\S]*?>/g) ?? []
  assert.equal(linkTags.length, 3)
  for (const tag of linkTags) {
    assert.equal(/\bprefetch=\{false\}/.test(tag), true)
  }

  // Profile photos use stable version query ?v= rather than Date.now() cache-busters
  assert.equal(/\?v=/.test(avatarValidationSrc), true)
  assert.equal(/Date\.now/.test(avatarValidationSrc), false)

  // Daily Entry IDB database remains completely untouched and separate from mcd_erp_analytics_cache_v1
  const dailyEntryDbSrc = fs.readFileSync(
    path.join(ROOT, 'src/lib/offline/daily-entry-db.ts'),
    'utf8'
  )
  assert.equal(dailyEntryDbSrc.includes('mcd_erp_daily_entry_v1'), true)
  assert.equal(dailyEntryDbSrc.includes('mcd_erp_analytics_cache_v1'), false)
})
