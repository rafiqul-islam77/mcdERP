import {
  REFERENCE_CACHE_DB_NAME,
  REFERENCE_STORE_NAME,
} from '@/lib/offline/local-data/cache-policy'
import {
  getActiveReferenceCacheUser,
  getReferenceCacheEpoch,
  idbRequestToPromise,
  openReferenceCacheDb,
  txDone,
} from '@/lib/offline/local-data/database'
import type { LocalReferenceRecord } from '@/lib/offline/local-data/types'
import type {
  ClearReferenceCacheResult,
  UserOfflineProtectionSummary,
} from './types'

const DAILY_ENTRY_DB_NAME = 'mcd_erp_daily_entry_v1'
const DAILY_ENTRY_DRAFTS_STORE = 'drafts'
const DAILY_ENTRY_QUEUE_STORE = 'pending_queue'

function getIdbFactory(customFactory?: IDBFactory | null): IDBFactory | null {
  if (customFactory !== undefined) return customFactory
  if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
    return globalThis.indexedDB
  }
  return null
}

/**
 * Opens an existing IndexedDB database strictly read-only WITHOUT creating
 * an empty shell database or altering its schema version.
 */
async function openExistingDbReadOnly(
  dbName: string,
  factory: IDBFactory
): Promise<IDBDatabase | null> {
  if (typeof factory.databases === 'function') {
    try {
      const list = await factory.databases()
      const exists = list.some((entry) => entry.name === dbName)
      if (!exists) return null
    } catch {
      // Proceed to guarded open below if databases() fails
    }
  }

  return new Promise((resolve) => {
    let settled = false
    const finish = (db: IDBDatabase | null) => {
      if (settled) return
      settled = true
      resolve(db)
    }

    try {
      const req = factory.open(dbName)
      req.onupgradeneeded = (event) => {
        // Never create a brand-new empty DB shell during read-only inspection
        try {
          const tx = (event.target as IDBOpenDBRequest).transaction
          tx?.abort()
        } catch {
          // Ignore abort errors
        }
        finish(null)
      }
      req.onsuccess = () => {
        finish(req.result)
      }
      req.onerror = () => finish(null)
      req.onblocked = () => finish(null)
    } catch {
      finish(null)
    }
  })
}

/**
 * Read-only, current-user-scoped offline data summary.
 * - Never modifies `mcd_erp_daily_entry_v1`, `mcd_erp_analytics_cache_v1`, or
 *   `mcd_erp_reference_cache_v1`.
 * - Never returns or logs transaction payloads.
 */
export async function readUserOfflineProtectionSummary(
  userId: string,
  customFactory?: IDBFactory | null
): Promise<UserOfflineProtectionSummary> {
  const empty: UserOfflineProtectionSummary = {
    dailyEntryAvailable: false,
    pendingCount: 0,
    attentionCount: 0,
    draftCount: 0,
    referenceAvailable: false,
    referenceRecordCount: 0,
    referenceApproxBytes: 0,
  }

  if (!userId) return empty
  const factory = getIdbFactory(customFactory)
  if (!factory) return empty

  let dailyEntryAvailable = false
  let pendingCount = 0
  let attentionCount = 0
  let draftCount = 0

  const deDb = await openExistingDbReadOnly(DAILY_ENTRY_DB_NAME, factory)
  if (deDb) {
    try {
      const storeNames: string[] = []
      const hasQueue = deDb.objectStoreNames.contains(DAILY_ENTRY_QUEUE_STORE)
      const hasDrafts = deDb.objectStoreNames.contains(DAILY_ENTRY_DRAFTS_STORE)
      if (hasQueue) storeNames.push(DAILY_ENTRY_QUEUE_STORE)
      if (hasDrafts) storeNames.push(DAILY_ENTRY_DRAFTS_STORE)

      if (storeNames.length > 0) {
        dailyEntryAvailable = true
        const tx = deDb.transaction(storeNames, 'readonly')

        if (hasQueue) {
          const ops = (await idbRequestToPromise(
            tx.objectStore(DAILY_ENTRY_QUEUE_STORE).getAll()
          )) as Array<{ user_id?: string; status?: string }>
          for (const op of ops) {
            if (op?.user_id !== userId) continue
            pendingCount += 1
            if (op.status === 'failed' || op.status === 'uncertain') {
              attentionCount += 1
            }
          }
        }

        if (hasDrafts) {
          const drafts = (await idbRequestToPromise(
            tx.objectStore(DAILY_ENTRY_DRAFTS_STORE).getAll()
          )) as Array<{ user_id?: string; cells?: Record<string, unknown> }>
          for (const draft of drafts) {
            if (draft?.user_id !== userId) continue
            if (draft.cells && typeof draft.cells === 'object' && Object.keys(draft.cells).length > 0) {
              draftCount += 1
            }
          }
        }

        await txDone(tx)
      }
    } catch {
      dailyEntryAvailable = false
      pendingCount = 0
      attentionCount = 0
      draftCount = 0
    } finally {
      try {
        deDb.close()
      } catch {
        // Ignore close errors
      }
    }
  }

  let referenceAvailable = false
  let referenceRecordCount = 0
  let referenceApproxBytes = 0

  const refDb = await openExistingDbReadOnly(REFERENCE_CACHE_DB_NAME, factory)
  if (refDb) {
    try {
      if (refDb.objectStoreNames.contains(REFERENCE_STORE_NAME)) {
        referenceAvailable = true
        const tx = refDb.transaction(REFERENCE_STORE_NAME, 'readonly')
        const records = (await idbRequestToPromise(
          tx.objectStore(REFERENCE_STORE_NAME).getAll()
        )) as LocalReferenceRecord[]
        for (const rec of records) {
          if (rec?.userId !== userId) continue
          referenceRecordCount += 1
          if (typeof rec.byteSize === 'number' && Number.isFinite(rec.byteSize) && rec.byteSize > 0) {
            referenceApproxBytes += rec.byteSize
          }
        }
        await txDone(tx)
      }
    } catch {
      referenceAvailable = false
      referenceRecordCount = 0
      referenceApproxBytes = 0
    } finally {
      try {
        refDb.close()
      } catch {
        // Ignore close errors
      }
    }
  }

  return {
    dailyEntryAvailable,
    pendingCount,
    attentionCount,
    draftCount,
    referenceAvailable,
    referenceRecordCount,
    referenceApproxBytes,
  }
}

/**
 * Safely deletes ONLY disposable Phase 10 `mcd_erp_reference_cache_v1` records
 * belonging strictly to `userId`.
 *
 * Safeguards:
 * - Never touches `mcd_erp_daily_entry_v1`, `mcd_erp_analytics_cache_v1`, or
 *   Service Worker Cache Storage.
 * - Never uses `store.clear()` so records belonging to another account in a
 *   concurrent tab cannot be removed.
 * - Enforces Phase 10 epoch recheck after async `openReferenceCacheDb()`
 *   (preserving `P10-CLEAR-EPOCH-001` protection).
 */
export async function clearCurrentUserReferenceCache(
  userId: string,
  customFactory?: IDBFactory | null
): Promise<ClearReferenceCacheResult> {
  if (!userId) {
    return { success: false, deletedCount: 0, aborted: true, error: 'Missing active user.' }
  }

  const activeBefore = getActiveReferenceCacheUser()
  if (activeBefore !== null && activeBefore !== userId) {
    return { success: false, deletedCount: 0, aborted: true, error: 'Active session changed.' }
  }

  const startEpoch = getReferenceCacheEpoch()
  const db = await openReferenceCacheDb(customFactory)
  if (!db) {
    return {
      success: false,
      deletedCount: 0,
      aborted: false,
      error: 'Temporary reference cache is unavailable.',
    }
  }

  try {
    // Recheck session epoch & active user synchronously after async open
    const activeAfter = getActiveReferenceCacheUser()
    if (getReferenceCacheEpoch() !== startEpoch || (activeAfter !== null && activeAfter !== userId)) {
      return { success: false, deletedCount: 0, aborted: true, error: 'Active session changed.' }
    }

    if (!db.objectStoreNames.contains(REFERENCE_STORE_NAME)) {
      return { success: true, deletedCount: 0, aborted: false }
    }

    const tx = db.transaction(REFERENCE_STORE_NAME, 'readwrite')
    const store = tx.objectStore(REFERENCE_STORE_NAME)
    const records = (await idbRequestToPromise(store.getAll())) as LocalReferenceRecord[]

    const activeAfterRead = getActiveReferenceCacheUser()
    if (
      getReferenceCacheEpoch() !== startEpoch ||
      (activeAfterRead !== null && activeAfterRead !== userId)
    ) {
      try {
        tx.abort()
      } catch {
        // Ignore abort errors
      }
      return { success: false, deletedCount: 0, aborted: true, error: 'Active session changed.' }
    }

    let deletedCount = 0
    for (const entry of records) {
      if (entry && entry.userId === userId) {
        store.delete(entry.key)
        deletedCount += 1
      }
    }

    await txDone(tx)
    return { success: true, deletedCount, aborted: false }
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to clear temporary reference cache.'
    return { success: false, deletedCount: 0, aborted: false, error: message }
  } finally {
    try {
      db.close()
    } catch {
      // Ignore close errors
    }
  }
}
