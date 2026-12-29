import type { StoragePressureLevel, StoragePressureThresholds } from './types'

export const DEFAULT_STORAGE_PRESSURE_THRESHOLDS: StoragePressureThresholds = {
  elevatedPercent: 65,
  highPercent: 85,
}

/**
 * Formats byte counts cleanly for display without inventing missing values.
 */
export function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return 'Unavailable'
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`
  const gb = mb / 1024
  return `${gb.toFixed(gb >= 100 ? 0 : 2)} GB`
}

/**
 * Conservative, configurable storage-pressure classification based strictly
 * on browser-reported origin-wide estimate values.
 */
export function classifyStoragePressure(
  usageBytes: number | null,
  quotaBytes: number | null,
  thresholds: StoragePressureThresholds = DEFAULT_STORAGE_PRESSURE_THRESHOLDS
): { usagePercent: number | null; availableBytes: number | null; pressure: StoragePressureLevel } {
  if (
    typeof usageBytes !== 'number' ||
    typeof quotaBytes !== 'number' ||
    !Number.isFinite(usageBytes) ||
    !Number.isFinite(quotaBytes) ||
    usageBytes < 0 ||
    quotaBytes <= 0
  ) {
    return {
      usagePercent: null,
      availableBytes: null,
      pressure: 'unavailable',
    }
  }

  const rawPercent = (usageBytes / quotaBytes) * 100
  const usagePercent = Math.min(100, Math.max(0, +rawPercent.toFixed(1)))
  const availableBytes = Math.max(0, quotaBytes - usageBytes)

  let pressure: StoragePressureLevel = 'normal'
  if (usagePercent >= thresholds.highPercent) {
    pressure = 'high'
  } else if (usagePercent >= thresholds.elevatedPercent) {
    pressure = 'elevated'
  }

  return { usagePercent, availableBytes, pressure }
}
