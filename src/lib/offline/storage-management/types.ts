export type StoragePressureLevel =
  | 'normal'
  | 'elevated'
  | 'high'
  | 'unavailable'

export type PersistenceStatus =
  | 'enabled'
  | 'not_enabled'
  | 'unsupported'
  | 'unknown'

export interface StoragePressureThresholds {
  elevatedPercent: number
  highPercent: number
}

export interface StorageEstimateSnapshot {
  estimateSupported: boolean
  persistSupported: boolean
  usageBytes: number | null
  quotaBytes: number | null
  availableBytes: number | null
  usagePercent: number | null
  pressure: StoragePressureLevel
  persistence: PersistenceStatus
  measuredAt: number
}

export interface PersistRequestResult {
  outcome: 'granted' | 'denied' | 'unsupported' | 'error'
  status: PersistenceStatus
}

export interface UserOfflineProtectionSummary {
  dailyEntryAvailable: boolean
  pendingCount: number
  attentionCount: number
  draftCount: number
  referenceAvailable: boolean
  referenceRecordCount: number
  referenceApproxBytes: number
}

export interface ClearReferenceCacheResult {
  success: boolean
  deletedCount: number
  aborted: boolean
  error?: string
}
