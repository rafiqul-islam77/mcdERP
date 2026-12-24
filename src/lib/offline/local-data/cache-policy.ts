import type {
  DatasetFreshnessPolicy,
  FreshnessStatus,
  LocalReferenceDataset,
  LocalReferenceRecord,
} from './types'

export const REFERENCE_CACHE_DB_NAME = 'mcd_erp_reference_cache_v1'
export const REFERENCE_CACHE_DB_VERSION = 1
export const REFERENCE_STORE_NAME = 'reference_records'
export const REFERENCE_CACHE_SCHEMA_VERSION = 1
export const MAX_TOTAL_REFERENCE_RECORDS = 250

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/**
 * Dataset-specific freshness and retention policies.
 * Assignments have tighter windows because they affect historical reports.
 */
export const DATASET_FRESHNESS_POLICIES: Record<LocalReferenceDataset, DatasetFreshnessPolicy> = {
  floors: {
    softTtlMs: 1 * HOUR_MS,
    hardMaxAgeMs: 7 * DAY_MS,
    maxBytes: 256 * 1024,
    maxRecordsPerDataset: 50,
    allowOfflineRead: true,
  },
  floor_locations: {
    softTtlMs: 1 * HOUR_MS,
    hardMaxAgeMs: 7 * DAY_MS,
    maxBytes: 128 * 1024,
    maxRecordsPerDataset: 50,
    allowOfflineRead: true,
  },
  needles_normal: {
    softTtlMs: 30 * MINUTE_MS,
    hardMaxAgeMs: 7 * DAY_MS,
    maxBytes: 1024 * 1024,
    maxRecordsPerDataset: 50,
    allowOfflineRead: true,
  },
  needles_idle: {
    softTtlMs: 30 * MINUTE_MS,
    hardMaxAgeMs: 7 * DAY_MS,
    maxBytes: 512 * 1024,
    maxRecordsPerDataset: 50,
    allowOfflineRead: true,
  },
  assignments_normal: {
    softTtlMs: 10 * MINUTE_MS,
    hardMaxAgeMs: 1 * DAY_MS,
    maxBytes: 1024 * 1024,
    maxRecordsPerDataset: 50,
    allowOfflineRead: true,
  },
  assignments_idle: {
    softTtlMs: 10 * MINUTE_MS,
    hardMaxAgeMs: 1 * DAY_MS,
    maxBytes: 512 * 1024,
    maxRecordsPerDataset: 50,
    allowOfflineRead: true,
  },
  settings_display: {
    softTtlMs: 15 * MINUTE_MS,
    hardMaxAgeMs: 7 * DAY_MS,
    maxBytes: 128 * 1024,
    maxRecordsPerDataset: 25,
    allowOfflineRead: true,
  },
  settings_report: {
    softTtlMs: 15 * MINUTE_MS,
    hardMaxAgeMs: 7 * DAY_MS,
    maxBytes: 128 * 1024,
    maxRecordsPerDataset: 25,
    allowOfflineRead: true,
  },
}

/**
 * Safely estimates UTF-8 serialized byte size of a reference payload.
 * Returns null if the value cannot be serialized as JSON.
 */
export function estimateSerializedBytes(value: unknown): number | null {
  try {
    const serialized = JSON.stringify(value)
    if (serialized === undefined) return null
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(serialized).byteLength
    }
    return serialized.length * 2
  } catch {
    return null
  }
}

/**
 * Evaluates record validity, scope isolation, schema version, and freshness.
 */
export function evaluateRecordFreshness<T>(
  record: LocalReferenceRecord<T> | undefined | null,
  expected: {
    environmentKey: string
    userId: string
    floorId: string
    category: string
    dataset: LocalReferenceDataset
    schemaVersion: number
    nowMs: number
  }
): FreshnessStatus {
  if (!record) return 'missing'
  if (record.schemaVersion !== expected.schemaVersion) return 'version_mismatch'
  if (
    record.environmentKey !== expected.environmentKey ||
    record.userId !== expected.userId ||
    record.floorId !== expected.floorId ||
    record.category !== expected.category ||
    record.dataset !== expected.dataset
  ) {
    return 'scope_mismatch'
  }

  const policy = DATASET_FRESHNESS_POLICIES[expected.dataset]
  const ageMs = Math.max(0, expected.nowMs - record.fetchedAt)

  if (ageMs > policy.hardMaxAgeMs) return 'expired'
  if (ageMs > policy.softTtlMs) return 'stale'
  return 'fresh'
}
