import type { UpdateSafetyResult } from './types'

const DAILY_ENTRY_DB_NAME = 'mcd_erp_daily_entry_v1'
const DAILY_ENTRY_QUEUE_STORE = 'pending_queue'
const DAILY_ENTRY_DRAFTS_STORE = 'drafts'

const activeBlockers = new Map<string, string>()

/**
 * Registers an in-memory editing/mutation blocker so PWA updates never
 * interrupt active forms, Daily Entry sync, PDF exports, or in-flight work.
 */
export function registerUpdateBlocker(id: string, reason: string): void {
  if (!id) return
  activeBlockers.set(id, reason)
}

export function clearUpdateBlocker(id: string): void {
  if (!id) return
  activeBlockers.delete(id)
}

export function getActiveUpdateBlockers(): string[] {
  return Array.from(activeBlockers.values())
}

function getIdbFactory(customFactory?: IDBFactory | null): IDBFactory | null {
  if (customFactory !== undefined) return customFactory
  if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
    return globalThis.indexedDB
  }
  return null
}

function readAllFromStore<T>(store: IDBObjectStore): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const req = store.getAll()
    req.onsuccess = () => resolve((req.result || []) as T[])
    req.onerror = () => reject(req.error || new Error('IndexedDB read failed.'))
  })
}

async function openExistingDailyEntryReadOnly(
  factory: IDBFactory
): Promise<{ exists: boolean; db: IDBDatabase | null; failed: boolean }> {
  if (typeof factory.databases === 'function') {
    try {
      const list = await factory.databases()
      if (!list.some((d) => d.name === DAILY_ENTRY_DB_NAME)) {
        return { exists: false, db: null, failed: false }
      }
    } catch {
      // Fall through to guarded open
    }
  }

  return new Promise((resolve) => {
    let settled = false
    const finish = (result: { exists: boolean; db: IDBDatabase | null; failed: boolean }) => {
      if (settled) return
      settled = true
      resolve(result)
    }

    try {
      const req = factory.open(DAILY_ENTRY_DB_NAME)
      req.onupgradeneeded = (event) => {
        try {
          ;(event.target as IDBOpenDBRequest).transaction?.abort()
        } catch {
          // Ignore abort errors
        }
        finish({ exists: false, db: null, failed: false })
      }
      req.onsuccess = () => finish({ exists: true, db: req.result, failed: false })
      req.onerror = () => finish({ exists: true, db: null, failed: true })
      req.onblocked = () => finish({ exists: true, db: null, failed: true })
    } catch {
      finish({ exists: true, db: null, failed: true })
    }
  })
}

/**
 * Origin-wide, strictly read-only update safety verification.
 * Checks ALL users' pending operations and non-empty drafts in
 * `mcd_erp_daily_entry_v1` because Service Worker activation is origin-scoped.
 *
 * FAIL-CLOSED: if storage inspection cannot complete, returns `safe: false`.
 */
export async function evaluateLocalUpdateSafety(options?: {
  customFactory?: IDBFactory | null
  extraBlockers?: string[]
}): Promise<UpdateSafetyResult> {
  const blockers = [...getActiveUpdateBlockers(), ...(options?.extraBlockers ?? [])]
  const reasons = [...blockers]

  const factory = getIdbFactory(options?.customFactory)
  if (!factory) {
    return {
      safe: false,
      reasons: [...reasons, 'Offline storage status could not be verified.'],
      pendingCount: 0,
      draftCount: 0,
      activeBlockers: blockers,
      otherTabStatus: 'single',
    }
  }

  let pendingCount = 0
  let draftCount = 0

  const opened = await openExistingDailyEntryReadOnly(factory)
  if (opened.failed) {
    return {
      safe: false,
      reasons: [...reasons, 'Offline storage is busy or unreadable. Update deferred.'],
      pendingCount: 0,
      draftCount: 0,
      activeBlockers: blockers,
      otherTabStatus: 'single',
    }
  }

  if (opened.exists && opened.db) {
    const db = opened.db
    try {
      const storeNames: string[] = []
      const hasQueue = db.objectStoreNames.contains(DAILY_ENTRY_QUEUE_STORE)
      const hasDrafts = db.objectStoreNames.contains(DAILY_ENTRY_DRAFTS_STORE)
      if (hasQueue) storeNames.push(DAILY_ENTRY_QUEUE_STORE)
      if (hasDrafts) storeNames.push(DAILY_ENTRY_DRAFTS_STORE)

      if (storeNames.length > 0) {
        const tx = db.transaction(storeNames, 'readonly')
        if (hasQueue) {
          const ops = await readAllFromStore<{ status?: string }>(
            tx.objectStore(DAILY_ENTRY_QUEUE_STORE)
          )
          pendingCount = ops.filter(
            (op) =>
              op?.status === 'pending' ||
              op?.status === 'syncing' ||
              op?.status === 'uncertain' ||
              op?.status === 'failed' ||
              op?.status === 'conflict'
          ).length
        }

        if (hasDrafts) {
          const drafts = await readAllFromStore<{ cells?: Record<string, unknown> }>(
            tx.objectStore(DAILY_ENTRY_DRAFTS_STORE)
          )
          draftCount = drafts.filter(
            (d) => d?.cells && typeof d.cells === 'object' && Object.keys(d.cells).length > 0
          ).length
        }
      }
    } catch {
      return {
        safe: false,
        reasons: [...reasons, 'Could not verify pending Daily Entry data. Update deferred.'],
        pendingCount: 0,
        draftCount: 0,
        activeBlockers: blockers,
        otherTabStatus: 'single',
      }
    } finally {
      try {
        db.close()
      } catch {
        // Ignore close errors
      }
    }
  }

  if (pendingCount > 0) {
    reasons.push(
      `${pendingCount} unsynchronized Daily Entry operation${pendingCount === 1 ? '' : 's'} waiting to sync.`
    )
  }
  if (draftCount > 0) {
    reasons.push(
      `${draftCount} saved offline draft${draftCount === 1 ? '' : 's'} still open in this browser.`
    )
  }

  return {
    safe: reasons.length === 0,
    reasons,
    pendingCount,
    draftCount,
    activeBlockers: blockers,
    otherTabStatus: 'single',
  }
}
