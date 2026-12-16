import type { DashboardData, DashboardFilters } from '@/lib/dashboard/dashboard-types'
import type { DigitalDisplayOrganogramData } from '@/lib/digital-display/display-types'
import type { OrganogramPagePayload } from '@/lib/organogram/types'
import { getDhakaTodayStr } from '@/lib/date/dhaka'

export const ANALYTICS_CACHE_DB_NAME = 'mcd_erp_analytics_cache_v1'
export const ANALYTICS_CACHE_DB_VERSION = 1

export const DASHBOARD_SNAPSHOTS_STORE = 'dashboard_snapshots'
export const ORGANOGRAM_SNAPSHOTS_STORE = 'organogram_snapshots'

export const DASHBOARD_CACHE_SCHEMA_VERSION = 1
export const ORGANOGRAM_CACHE_SCHEMA_VERSION = 1
export const MAX_DASHBOARD_CACHE_ENTRIES = 25

let activeAnalyticsUserId: string | null = null
let analyticsCacheEpoch = 0

/**
 * Tracks the currently active authenticated user for Phase 3/4 analytics caches
 * and advances the cache epoch on account change to block late stale writes.
 */
export function setActiveAnalyticsCacheUser(userId: string | null): void {
  if (activeAnalyticsUserId !== userId) {
    activeAnalyticsUserId = userId
    analyticsCacheEpoch += 1
  }
}

export function getAnalyticsCacheEpoch(): number {
  return analyticsCacheEpoch
}

export interface DashboardCacheEntry {
  cacheKey: string
  userId: string
  scopeId: string
  schemaVersion: number
  filters: DashboardFilters
  data: DashboardData
  fetchedAt: string
  fetchedBusinessDate: string
  lastAccessedAt: number
}

export type OrganogramCacheScope = 'full' | 'display'

export interface OrganogramCacheEntry<
  TPayload = OrganogramPagePayload | DigitalDisplayOrganogramData,
> {
  cacheKey: string
  userId: string
  scope: OrganogramCacheScope
  permissionScope: string
  schemaVersion: number
  businessDate: string
  generatedAt: string
  fetchedAt: string
  payload: TPayload
}

export interface OrganogramCacheReadResult<TPayload> {
  entry: OrganogramCacheEntry<TPayload>
  isSameBusinessDay: boolean
}

function getIndexedDbFactory(customFactory?: IDBFactory | null): IDBFactory | null {
  if (customFactory !== undefined) return customFactory
  if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
    return globalThis.indexedDB
  }
  return null
}

function openAnalyticsDb(customFactory?: IDBFactory | null): Promise<IDBDatabase | null> {
  const factory = getIndexedDbFactory(customFactory)
  if (!factory) {
    return Promise.resolve(null)
  }

  return new Promise((resolve) => {
    try {
      const request = factory.open(ANALYTICS_CACHE_DB_NAME, ANALYTICS_CACHE_DB_VERSION)

      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(DASHBOARD_SNAPSHOTS_STORE)) {
          const store = db.createObjectStore(DASHBOARD_SNAPSHOTS_STORE, { keyPath: 'cacheKey' })
          store.createIndex('by_userId', 'userId', { unique: false })
          store.createIndex('by_lastAccessedAt', 'lastAccessedAt', { unique: false })
        }
        if (!db.objectStoreNames.contains(ORGANOGRAM_SNAPSHOTS_STORE)) {
          const store = db.createObjectStore(ORGANOGRAM_SNAPSHOTS_STORE, { keyPath: 'cacheKey' })
          store.createIndex('by_userId', 'userId', { unique: false })
        }
      }

      request.onsuccess = () => {
        resolve(request.result)
      }

      request.onerror = () => {
        resolve(null)
      }
    } catch {
      resolve(null)
    }
  })
}

function idbRequestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

/**
 * Computes a deterministic permission-scope identifier so cached Dashboard data
 * can never be reused across users or changed floor/category permissions.
 */
export function buildDashboardScopeId(input: {
  isSiteAdmin: boolean
  floors: Array<{ id: string }>
  allowedCategories: string[]
}): string {
  const floorIds = Array.from(new Set(input.floors.map((f) => f.id))).sort().join(',')
  const cats = Array.from(new Set(input.allowedCategories)).sort().join(',')
  return `v${DASHBOARD_CACHE_SCHEMA_VERSION}|adm:${input.isSiteAdmin ? '1' : '0'}|fl:${floorIds}|cat:${cats}`
}

/**
 * Builds the canonical Dashboard snapshot cache key.
 */
export function buildDashboardCacheKey(input: {
  userId: string
  scopeId: string
  filters: DashboardFilters
}): string {
  const { userId, scopeId, filters } = input
  const month = String(filters.month).padStart(2, '0')
  return [
    `u:${userId}`,
    `s:${scopeId}`,
    `v:${DASHBOARD_CACHE_SCHEMA_VERSION}`,
    `d:${filters.date}`,
    `f:${filters.floorId || 'all'}`,
    `c:${filters.category || 'ALL'}`,
    `m:${filters.year}-${month}`,
  ].join('::')
}

/**
 * Purges cache rows from both stores that do not match the current user ID.
 */
async function purgeForeignUserEntriesInDb(
  db: IDBDatabase,
  currentUserId: string
): Promise<void> {
  const storeNames = [DASHBOARD_SNAPSHOTS_STORE, ORGANOGRAM_SNAPSHOTS_STORE]
  const tx = db.transaction(storeNames, 'readwrite')

  for (const storeName of storeNames) {
    const store = tx.objectStore(storeName)
    const entries = (await idbRequestToPromise(store.getAll())) as Array<{
      cacheKey: string
      userId?: string
    }>
    for (const item of entries) {
      if (item.userId !== currentUserId) {
        store.delete(item.cacheKey)
      }
    }
  }

  await txDone(tx)
}

/**
 * Reads a persisted Dashboard snapshot matching exact user, authorization scope,
 * schema version, and filter combination.
 */
export async function readDashboardCache(
  input: {
    userId: string
    scopeId: string
    filters: DashboardFilters
  },
  customFactory?: IDBFactory | null
): Promise<DashboardCacheEntry | null> {
  if (!input.userId || !input.scopeId) return null
  const db = await openAnalyticsDb(customFactory)
  if (!db) return null

  try {
    const cacheKey = buildDashboardCacheKey(input)
    const tx = db.transaction(DASHBOARD_SNAPSHOTS_STORE, 'readwrite')
    const store = tx.objectStore(DASHBOARD_SNAPSHOTS_STORE)
    const entry = (await idbRequestToPromise(store.get(cacheKey))) as
      | DashboardCacheEntry
      | undefined

    if (
      !entry ||
      entry.userId !== input.userId ||
      entry.scopeId !== input.scopeId ||
      entry.schemaVersion !== DASHBOARD_CACHE_SCHEMA_VERSION
    ) {
      await txDone(tx)
      return null
    }

    const updated: DashboardCacheEntry = {
      ...entry,
      lastAccessedAt: Date.now(),
    }
    store.put(updated)
    await txDone(tx)
    return updated
  } catch {
    return null
  } finally {
    db.close()
  }
}

/**
 * Persists a validated Dashboard snapshot with user isolation and bounded LRU eviction.
 */
export async function writeDashboardCache(
  input: {
    userId: string
    scopeId: string
    filters: DashboardFilters
    data: DashboardData
    fetchedAt?: string
    expectedEpoch?: number
  },
  customFactory?: IDBFactory | null
): Promise<DashboardCacheEntry | null> {
  if (!input.userId || !input.scopeId) return null
  if (
    input.expectedEpoch !== undefined &&
    input.expectedEpoch !== analyticsCacheEpoch
  ) {
    return null
  }
  if (activeAnalyticsUserId !== null && activeAnalyticsUserId !== input.userId) {
    return null
  }
  const db = await openAnalyticsDb(customFactory)
  if (!db) return null

  try {
    if (
      (input.expectedEpoch !== undefined && input.expectedEpoch !== analyticsCacheEpoch) ||
      (activeAnalyticsUserId !== null && activeAnalyticsUserId !== input.userId)
    ) {
      return null
    }
    await purgeForeignUserEntriesInDb(db, input.userId)

    const nowMs = Date.now()
    const fetchedAt = input.fetchedAt ?? new Date(nowMs).toISOString()
    const cacheKey = buildDashboardCacheKey({
      userId: input.userId,
      scopeId: input.scopeId,
      filters: input.filters,
    })

    const entry: DashboardCacheEntry = {
      cacheKey,
      userId: input.userId,
      scopeId: input.scopeId,
      schemaVersion: DASHBOARD_CACHE_SCHEMA_VERSION,
      filters: { ...input.filters },
      data: input.data,
      fetchedAt,
      fetchedBusinessDate: getDhakaTodayStr(new Date(nowMs)),
      lastAccessedAt: nowMs,
    }

    const tx = db.transaction(DASHBOARD_SNAPSHOTS_STORE, 'readwrite')
    const store = tx.objectStore(DASHBOARD_SNAPSHOTS_STORE)
    store.put(entry)

    const allEntries = (await idbRequestToPromise(store.getAll())) as DashboardCacheEntry[]
    if (allEntries.length > MAX_DASHBOARD_CACHE_ENTRIES) {
      const sortedOldestFirst = allEntries
        .filter((item) => item.cacheKey !== cacheKey)
        .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt)
      const excessCount = allEntries.length - MAX_DASHBOARD_CACHE_ENTRIES
      for (let i = 0; i < excessCount && i < sortedOldestFirst.length; i++) {
        store.delete(sortedOldestFirst[i].cacheKey)
      }
    }

    await txDone(tx)
    return entry
  } catch {
    return null
  } finally {
    db.close()
  }
}

export function buildOrganogramCacheKey(input: {
  userId: string
  scope: OrganogramCacheScope
  permissionScope: string
}): string {
  return `u:${input.userId}::scope:${input.scope}::perm:${input.permissionScope}::v:${ORGANOGRAM_CACHE_SCHEMA_VERSION}`
}

/**
 * Reads persisted Organogram data for the specified user, view scope, and
 * permission signature without enforcing automatic expiry deletion (callers
 * inspect `isSameBusinessDay` and may keep stale data on failed refreshes).
 */
export async function readOrganogramCache<
  TPayload = OrganogramPagePayload | DigitalDisplayOrganogramData,
>(
  input: {
    userId: string
    scope: OrganogramCacheScope
    permissionScope: string
    referenceDate?: Date
  },
  customFactory?: IDBFactory | null
): Promise<OrganogramCacheReadResult<TPayload> | null> {
  if (!input.userId || !input.permissionScope) return null
  const db = await openAnalyticsDb(customFactory)
  if (!db) return null

  try {
    const cacheKey = buildOrganogramCacheKey(input)
    const tx = db.transaction(ORGANOGRAM_SNAPSHOTS_STORE, 'readonly')
    const store = tx.objectStore(ORGANOGRAM_SNAPSHOTS_STORE)
    const entry = (await idbRequestToPromise(store.get(cacheKey))) as
      | OrganogramCacheEntry<TPayload>
      | undefined
    await txDone(tx)

    if (
      !entry ||
      entry.userId !== input.userId ||
      entry.scope !== input.scope ||
      entry.permissionScope !== input.permissionScope ||
      entry.schemaVersion !== ORGANOGRAM_CACHE_SCHEMA_VERSION
    ) {
      return null
    }

    const todayDhaka = getDhakaTodayStr(input.referenceDate)
    return {
      entry,
      isSameBusinessDay: entry.businessDate === todayDhaka,
    }
  } catch {
    return null
  } finally {
    db.close()
  }
}

/**
 * Persists validated Organogram data keyed by user, view scope, and permission scope,
 * anchored to the Asia/Dhaka business date.
 */
export async function writeOrganogramCache<
  TPayload = OrganogramPagePayload | DigitalDisplayOrganogramData,
>(
  input: {
    userId: string
    scope: OrganogramCacheScope
    permissionScope: string
    generatedAt: string
    payload: TPayload
    businessDate?: string
    fetchedAt?: string
    expectedEpoch?: number
  },
  customFactory?: IDBFactory | null
): Promise<OrganogramCacheEntry<TPayload> | null> {
  if (!input.userId || !input.permissionScope) return null
  if (
    input.expectedEpoch !== undefined &&
    input.expectedEpoch !== analyticsCacheEpoch
  ) {
    return null
  }
  if (activeAnalyticsUserId !== null && activeAnalyticsUserId !== input.userId) {
    return null
  }
  const db = await openAnalyticsDb(customFactory)
  if (!db) return null

  try {
    if (
      (input.expectedEpoch !== undefined && input.expectedEpoch !== analyticsCacheEpoch) ||
      (activeAnalyticsUserId !== null && activeAnalyticsUserId !== input.userId)
    ) {
      return null
    }
    await purgeForeignUserEntriesInDb(db, input.userId)

    const now = new Date()
    const entry: OrganogramCacheEntry<TPayload> = {
      cacheKey: buildOrganogramCacheKey(input),
      userId: input.userId,
      scope: input.scope,
      permissionScope: input.permissionScope,
      schemaVersion: ORGANOGRAM_CACHE_SCHEMA_VERSION,
      businessDate: input.businessDate ?? getDhakaTodayStr(now),
      generatedAt: input.generatedAt || now.toISOString(),
      fetchedAt: input.fetchedAt ?? now.toISOString(),
      payload: input.payload,
    }

    const tx = db.transaction(ORGANOGRAM_SNAPSHOTS_STORE, 'readwrite')
    tx.objectStore(ORGANOGRAM_SNAPSHOTS_STORE).put(entry)
    await txDone(tx)
    return entry
  } catch {
    return null
  } finally {
    db.close()
  }
}

/**
 * Clears all Phase 3 Dashboard and Organogram caches on logout or account switch.
 * Never touches `mcd_erp_daily_entry_v1` drafts or pending sync queues.
 */
export async function clearAnalyticsCache(
  customFactory?: IDBFactory | null
): Promise<void> {
  activeAnalyticsUserId = null
  analyticsCacheEpoch += 1
  const db = await openAnalyticsDb(customFactory)
  if (!db) return

  try {
    const tx = db.transaction(
      [DASHBOARD_SNAPSHOTS_STORE, ORGANOGRAM_SNAPSHOTS_STORE],
      'readwrite'
    )
    tx.objectStore(DASHBOARD_SNAPSHOTS_STORE).clear()
    tx.objectStore(ORGANOGRAM_SNAPSHOTS_STORE).clear()
    await txDone(tx)
  } catch {
    // Ignore storage cleanup errors on unload
  } finally {
    db.close()
  }
}
