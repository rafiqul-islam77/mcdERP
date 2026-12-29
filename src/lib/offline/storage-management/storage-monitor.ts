import { classifyStoragePressure } from './format'
import type {
  PersistRequestResult,
  PersistenceStatus,
  StorageEstimateSnapshot,
  StoragePressureThresholds,
} from './types'

interface StorageManagerLike {
  estimate?: () => Promise<{ usage?: number; quota?: number }>
  persisted?: () => Promise<boolean>
  persist?: () => Promise<boolean>
}

function getStorageManager(custom?: StorageManagerLike | null): StorageManagerLike | null {
  if (custom !== undefined) return custom
  if (typeof navigator !== 'undefined' && navigator.storage) {
    return navigator.storage as unknown as StorageManagerLike
  }
  return null
}

/**
 * Safely inspects approximate origin-wide storage usage, quota, and
 * persistent-storage status. Never invokes `navigator.storage.persist()` and
 * never throws when APIs are unavailable or denied (e.g., private browsing).
 */
export async function inspectOriginStorage(options?: {
  customStorage?: StorageManagerLike | null
  thresholds?: StoragePressureThresholds
  nowMs?: number
}): Promise<StorageEstimateSnapshot> {
  const storage = getStorageManager(options?.customStorage)
  const measuredAt = options?.nowMs ?? Date.now()

  if (!storage) {
    return {
      estimateSupported: false,
      persistSupported: false,
      usageBytes: null,
      quotaBytes: null,
      availableBytes: null,
      usagePercent: null,
      pressure: 'unavailable',
      persistence: 'unsupported',
      measuredAt,
    }
  }

  const estimateSupported = typeof storage.estimate === 'function'
  const persistSupported =
    typeof storage.persist === 'function' || typeof storage.persisted === 'function'

  let usageBytes: number | null = null
  let quotaBytes: number | null = null

  if (estimateSupported) {
    try {
      const est = await storage.estimate!()
      usageBytes =
        typeof est?.usage === 'number' && Number.isFinite(est.usage) && est.usage >= 0
          ? est.usage
          : null
      quotaBytes =
        typeof est?.quota === 'number' && Number.isFinite(est.quota) && est.quota > 0
          ? est.quota
          : null
    } catch {
      usageBytes = null
      quotaBytes = null
    }
  }

  let persistence: PersistenceStatus =
    typeof storage.persisted === 'function' ? 'unknown' : 'unsupported'

  if (typeof storage.persisted === 'function') {
    try {
      const isPersisted = await storage.persisted()
      persistence = isPersisted ? 'enabled' : 'not_enabled'
    } catch {
      persistence = 'unknown'
    }
  }

  const { usagePercent, availableBytes, pressure } = classifyStoragePressure(
    usageBytes,
    quotaBytes,
    options?.thresholds
  )

  return {
    estimateSupported,
    persistSupported: typeof storage.persist === 'function',
    usageBytes,
    quotaBytes,
    availableBytes,
    usagePercent,
    pressure,
    persistence,
    measuredAt,
  }
}

/**
 * Explicitly user-initiated persistent storage request.
 * MUST ONLY be called directly inside a user interaction handler (button click).
 */
export async function requestPersistentStorage(
  customStorage?: StorageManagerLike | null
): Promise<PersistRequestResult> {
  const storage = getStorageManager(customStorage)
  if (!storage || typeof storage.persist !== 'function') {
    return { outcome: 'unsupported', status: 'unsupported' }
  }

  try {
    const granted = await storage.persist()
    return {
      outcome: granted ? 'granted' : 'denied',
      status: granted ? 'enabled' : 'not_enabled',
    }
  } catch {
    return { outcome: 'error', status: 'unknown' }
  }
}
