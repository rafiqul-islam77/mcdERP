/**
 * Phase 10 — Local Reference Data Architecture Types
 *
 * Strictly scoped to approved, non-sensitive, read-only reference datasets stored
 * inside `mcd_erp_reference_cache_v1`. Never store auth tokens, permissions as
 * authorization substitutes, pending writes, or calculated stock balances here.
 */

export type LocalReferenceDataset =
  | 'floors'
  | 'floor_locations'
  | 'needles_normal'
  | 'needles_idle'
  | 'assignments_normal'
  | 'assignments_idle'
  | 'settings_display'
  | 'settings_report'

export type FreshnessStatus =
  | 'fresh'
  | 'stale'
  | 'expired'
  | 'missing'
  | 'scope_mismatch'
  | 'version_mismatch'

export interface LocalReferenceRecord<T = unknown> {
  key: string
  environmentKey: string
  userId: string
  floorId: string
  category: string
  dataset: LocalReferenceDataset
  data: T
  fetchedAt: number
  updatedAt: number
  schemaVersion: number
  byteSize: number
}

export interface LocalReferenceQuery {
  userId: string
  floorId?: string
  category?: string
  dataset: LocalReferenceDataset
  environmentKey?: string
  schemaVersion?: number
  nowMs?: number
  isOnline?: boolean
}

export interface LocalReferenceWriteInput<T> {
  userId: string
  floorId?: string
  category?: string
  dataset: LocalReferenceDataset
  data: T
  environmentKey?: string
  fetchedAt?: number
  expectedEpoch?: number
}

export interface LocalReferenceReadResult<T = unknown> {
  status: FreshnessStatus
  record: LocalReferenceRecord<T> | null
  usableOffline: boolean
}

export interface DatasetFreshnessPolicy {
  softTtlMs: number
  hardMaxAgeMs: number
  maxBytes: number
  maxRecordsPerDataset: number
  allowOfflineRead: boolean
}

export interface StorageCapacitySnapshot {
  available: boolean
  usageBytes: number | null
  quotaBytes: number | null
  usageRatio: number | null
  persisted: boolean | null
}

/**
 * Type-only placeholder preparing metadata contracts for Phase 11
 * (seven-day incremental synchronization). Unused in Phase 10.
 */
export interface FutureSyncMetadataPlaceholder {
  lastCursorTimestamp: string | null
  lastSyncedBusinessDate: string | null
  syncVersion: number
}
