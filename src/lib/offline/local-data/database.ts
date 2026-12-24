import {
  REFERENCE_CACHE_DB_NAME,
  REFERENCE_CACHE_DB_VERSION,
  REFERENCE_STORE_NAME,
} from './cache-policy'
import type { StorageCapacitySnapshot } from './types'

let activeReferenceUserId: string | null = null
let referenceCacheEpoch = 0

/**
 * Tracks active authenticated user and increments epoch on account change so
 * late async reference writes from a previous session cannot overwrite new data.
 */
export function setActiveReferenceCacheUser(userId: string | null): void {
  if (activeReferenceUserId !== userId) {
    activeReferenceUserId = userId
    referenceCacheEpoch += 1
  }
}

export function getActiveReferenceCacheUser(): string | null {
  return activeReferenceUserId
}

export function getReferenceCacheEpoch(): number {
  return referenceCacheEpoch
}

export function advanceReferenceCacheEpoch(): void {
  activeReferenceUserId = null
  referenceCacheEpoch += 1
}

function getIndexedDbFactory(customFactory?: IDBFactory | null): IDBFactory | null {
  if (customFactory !== undefined) return customFactory
  if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
    return globalThis.indexedDB
  }
  return null
}

/**
 * Safely opens the isolated, additive `mcd_erp_reference_cache_v1` database.
 * - Handles multi-tab `versionchange` by closing cleanly so upgrades never hang.
 * - Handles `blocked` gracefully without deleting databases or throwing.
 * - Returns null when IndexedDB is unavailable, blocked, or fails to open.
 */
export function openReferenceCacheDb(customFactory?: IDBFactory | null): Promise<IDBDatabase | null> {
  const factory = getIndexedDbFactory(customFactory)
  if (!factory) {
    return Promise.resolve(null)
  }

  return new Promise((resolve) => {
    let settled = false
    const finish = (db: IDBDatabase | null) => {
      if (settled) return
      settled = true
      resolve(db)
    }

    try {
      const request = factory.open(REFERENCE_CACHE_DB_NAME, REFERENCE_CACHE_DB_VERSION)

      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(REFERENCE_STORE_NAME)) {
          const store = db.createObjectStore(REFERENCE_STORE_NAME, { keyPath: 'key' })
          store.createIndex('by_userId', 'userId', { unique: false })
          store.createIndex('by_dataset', 'dataset', { unique: false })
          store.createIndex('by_updatedAt', 'updatedAt', { unique: false })
        }
      }

      request.onblocked = () => {
        // Multi-tab safe: never delete DB or force-reload active tabs
        if (process.env.NODE_ENV !== 'production') {
          console.warn('[local-data] Reference cache database upgrade blocked by another tab.')
        }
        finish(null)
      }

      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          try {
            db.close()
          } catch {
            // Ignore close errors during concurrent tab upgrade
          }
        }
        finish(db)
      }

      request.onerror = () => {
        finish(null)
      }
    } catch {
      finish(null)
    }
  })
}

export function idbRequestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/**
 * Resolves strictly when the IndexedDB transaction commits (`oncomplete`).
 * Rejects on error or abort so partial writes are never reported as saved.
 */
export function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'))
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'))
  })
}

/**
 * Feature-detected, read-only storage pressure and persistence check.
 * Never requests persistence automatically or triggers cleanup UI.
 */
export async function getBrowserStorageCapacity(): Promise<StorageCapacitySnapshot> {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return {
      available: false,
      usageBytes: null,
      quotaBytes: null,
      usageRatio: null,
      persisted: null,
    }
  }

  let usageBytes: number | null = null
  let quotaBytes: number | null = null
  let usageRatio: number | null = null
  let persisted: boolean | null = null

  try {
    if (typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate()
      usageBytes = typeof est.usage === 'number' ? est.usage : null
      quotaBytes = typeof est.quota === 'number' ? est.quota : null
      if (usageBytes !== null && quotaBytes !== null && quotaBytes > 0) {
        usageRatio = Math.min(1, usageBytes / quotaBytes)
      }
    }
  } catch {
    // Non-fatal: browser denied or failed estimate
  }

  try {
    if (typeof navigator.storage.persisted === 'function') {
      persisted = await navigator.storage.persisted()
    }
  } catch {
    // Non-fatal: browser denied or failed persisted check
  }

  return {
    available: true,
    usageBytes,
    quotaBytes,
    usageRatio,
    persisted,
  }
}
