'use client'

import * as React from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useToast } from '@/components/ui/toast'
import { formatBytes } from '@/lib/offline/storage-management/format'
import {
  clearCurrentUserReferenceCache,
  readUserOfflineProtectionSummary,
} from '@/lib/offline/storage-management/offline-protection'
import {
  inspectOriginStorage,
  requestPersistentStorage,
} from '@/lib/offline/storage-management/storage-monitor'
import {
  checkForPwaUpdates,
  getAppBuildId,
} from '@/lib/pwa/update-management/update-manager'
import type {
  StorageEstimateSnapshot,
  UserOfflineProtectionSummary,
} from '@/lib/offline/storage-management/types'

interface LocalStorageSectionProps {
  userId: string
}

const PERSISTENCE_LABELS = {
  enabled: {
    text: 'Enabled',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  not_enabled: {
    text: 'Not enabled',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  unsupported: {
    text: 'Unsupported',
    className: 'bg-slate-100 text-ink-muted border-surface-border',
  },
  unknown: {
    text: 'Unable to determine',
    className: 'bg-slate-100 text-ink-muted border-surface-border',
  },
} as const

const PRESSURE_BADGE = {
  normal: {
    text: 'Normal',
    barClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  elevated: {
    text: 'Elevated usage',
    barClass: 'bg-amber-500',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  high: {
    text: 'High usage',
    barClass: 'bg-danger',
    badgeClass: 'bg-danger/10 text-danger border-danger/20',
  },
  unavailable: {
    text: 'Unavailable',
    barClass: 'bg-slate-300',
    badgeClass: 'bg-slate-100 text-ink-muted border-surface-border',
  },
} as const

export function LocalStorageSection({ userId }: LocalStorageSectionProps) {
  const { toast } = useToast()

  const [estimate, setEstimate] = React.useState<StorageEstimateSnapshot | null>(null)
  const [summary, setSummary] = React.useState<UserOfflineProtectionSummary | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [persisting, setPersisting] = React.useState(false)
  const [clearing, setClearing] = React.useState(false)
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [checkingUpdates, setCheckingUpdates] = React.useState(false)

  const handleCheckUpdates = async () => {
    setCheckingUpdates(true)
    try {
      const snap = await checkForPwaUpdates()
      if (snap.state === 'update_available') {
        toast('A new application version is available. Review the prompt to update safely.', 'info')
      } else if (snap.state === 'up_to_date') {
        toast('Application is up to date.', 'success')
      } else if (snap.state === 'unsupported') {
        toast('Automatic app update checks are not supported in this browser.', 'info')
      } else if (snap.state === 'error') {
        toast(snap.errorMessage || 'Unable to check for updates right now.', 'warning')
      }
    } finally {
      setCheckingUpdates(false)
    }
  }

  const refreshInfo = React.useCallback(async () => {
    setLoading(true)
    try {
      const [nextEstimate, nextSummary] = await Promise.all([
        inspectOriginStorage(),
        readUserOfflineProtectionSummary(userId),
      ])
      setEstimate(nextEstimate)
      setSummary(nextSummary)
    } finally {
      setLoading(false)
    }
  }, [userId])

  React.useEffect(() => {
    let active = true
    ;(async () => {
      const [nextEstimate, nextSummary] = await Promise.all([
        inspectOriginStorage(),
        readUserOfflineProtectionSummary(userId),
      ])
      if (!active) return
      setEstimate(nextEstimate)
      setSummary(nextSummary)
      setLoading(false)
    })()
    return () => {
      active = false
    }
  }, [userId])

  const handleRequestPersistence = async () => {
    setPersisting(true)
    try {
      const result = await requestPersistentStorage()
      const nextEstimate = await inspectOriginStorage()
      setEstimate(nextEstimate)

      if (result.outcome === 'granted') {
        toast('Persistent storage enabled for this browser.', 'success')
      } else if (result.outcome === 'denied') {
        toast(
          'Persistent storage was not granted by the browser. Normal ERP usage is unaffected.',
          'warning'
        )
      } else if (result.outcome === 'unsupported') {
        toast('Persistent storage is not supported by this browser.', 'info')
      } else {
        toast('Unable to update persistent storage status.', 'error')
      }
    } finally {
      setPersisting(false)
    }
  }

  const handleConfirmClearReferenceCache = async () => {
    setClearing(true)
    try {
      const result = await clearCurrentUserReferenceCache(userId)
      setConfirmOpen(false)

      if (result.success) {
        toast(
          result.deletedCount > 0
            ? `Cleared ${result.deletedCount} temporary reference record${result.deletedCount === 1 ? '' : 's'}.`
            : 'No temporary reference cache records to clear.',
          'success'
        )
      } else if (result.aborted) {
        toast('Cache cleanup was aborted because the active session changed.', 'warning')
      } else {
        toast(result.error || 'Unable to clear temporary reference cache.', 'error')
      }

      await refreshInfo()
    } finally {
      setClearing(false)
    }
  }

  const pressureMeta = PRESSURE_BADGE[estimate?.pressure ?? 'unavailable']
  const persistMeta = PERSISTENCE_LABELS[estimate?.persistence ?? 'unknown']
  const usagePercent = estimate?.usagePercent ?? null

  return (
    <div className="bg-white border border-surface-border rounded-erp-xl shadow-erp p-6 sm:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-surface-border">
        <div>
          <div className="flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-brand shrink-0" />
            <h2 className="text-base font-bold text-ink">
              Local Storage &amp; Offline Data
            </h2>
          </div>
          <p className="text-xs text-ink-muted mt-1">
            Approximate browser-origin storage usage, persistence status, and offline data protection.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={refreshInfo}
          loading={loading}
          loadingText="Refreshing..."
          className="gap-1.5 self-start sm:self-auto"
        >
          {!loading && <RefreshCw className="w-3.5 h-3.5" />}
          <span>Refresh Storage Information</span>
        </Button>
      </div>

      {/* High / Elevated Pressure Warning */}
      {(estimate?.pressure === 'high' || estimate?.pressure === 'elevated') && (
        <div
          className={`rounded-erp border p-3.5 flex items-start gap-2.5 text-xs ${
            estimate.pressure === 'high'
              ? 'bg-danger/10 border-danger/20 text-danger'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              {estimate.pressure === 'high'
                ? 'Browser storage is nearly full.'
                : 'Browser storage usage is elevated.'}
            </p>
            <p className="leading-relaxed">
              Low browser storage may affect saving new offline data. Reconnect to sync pending Daily Entry work through the normal workflow. Unsynchronized operations and drafts are never deleted automatically.
            </p>
          </div>
        </div>
      )}

      {/* Origin-Wide Storage Estimate */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Origin Storage Usage (Approximate)
          </h3>
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${pressureMeta.badgeClass}`}
          >
            {loading && !estimate ? 'Checking...' : pressureMeta.text}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-erp bg-surface-muted border border-surface-border p-3">
            <p className="text-[11px] text-ink-muted">Storage Used</p>
            <p className="text-sm font-bold text-ink mt-0.5">
              {loading && !estimate ? '—' : formatBytes(estimate?.usageBytes)}
            </p>
          </div>
          <div className="rounded-erp bg-surface-muted border border-surface-border p-3">
            <p className="text-[11px] text-ink-muted">Estimated Quota</p>
            <p className="text-sm font-bold text-ink mt-0.5">
              {loading && !estimate ? '—' : formatBytes(estimate?.quotaBytes)}
            </p>
          </div>
          <div className="rounded-erp bg-surface-muted border border-surface-border p-3">
            <p className="text-[11px] text-ink-muted">Estimated Available</p>
            <p className="text-sm font-bold text-ink mt-0.5">
              {loading && !estimate ? '—' : formatBytes(estimate?.availableBytes)}
            </p>
          </div>
        </div>

        <div className="space-y-1">
          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden border border-surface-border">
            <div
              className={`h-full transition-all duration-200 ${pressureMeta.barClass}`}
              style={{ width: `${usagePercent !== null ? Math.max(usagePercent > 0 ? 1 : 0, usagePercent) : 0}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-ink-muted">
            <span>
              {usagePercent !== null ? `${usagePercent}% of estimated browser quota` : 'Quota utilization unavailable'}
            </span>
            <span>Approximate origin-wide value</span>
          </div>
        </div>
      </div>

      {/* Persistent Storage */}
      <div className="pt-4 border-t border-surface-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Persistent Storage
            </h3>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${persistMeta.className}`}
            >
              {estimate?.persistence === 'enabled' && <CheckCircle2 className="w-3 h-3" />}
              {loading && !estimate ? 'Checking...' : persistMeta.text}
            </span>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed max-w-xl">
            Helps reduce automatic browser eviction of saved data. It does not replace server synchronization or protect against manual browser-data clearing.
          </p>
        </div>

        {estimate?.persistSupported && estimate.persistence === 'not_enabled' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRequestPersistence}
            loading={persisting}
            loadingText="Requesting..."
            className="gap-1.5 self-start sm:self-auto shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Request Persistent Storage</span>
          </Button>
        )}
      </div>

      {/* Offline Data Protection (Read-Only, Current User Only) */}
      <div className="pt-4 border-t border-surface-border space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Offline Data Protection (Read-Only)
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-erp bg-emerald-50/60 border border-emerald-200/80 p-3">
            <p className="text-[11px] text-emerald-900/80">Pending Operations</p>
            <p className="text-sm font-bold text-emerald-900 mt-0.5">
              {loading && !summary ? '—' : summary?.pendingCount ?? 0}
            </p>
          </div>
          <div
            className={`rounded-erp border p-3 ${
              (summary?.attentionCount ?? 0) > 0
                ? 'bg-amber-50 border-amber-200'
                : 'bg-surface-muted border-surface-border'
            }`}
          >
            <p className="text-[11px] text-ink-muted">Requiring Attention</p>
            <p className="text-sm font-bold text-ink mt-0.5">
              {loading && !summary ? '—' : summary?.attentionCount ?? 0}
            </p>
          </div>
          <div className="rounded-erp bg-emerald-50/60 border border-emerald-200/80 p-3">
            <p className="text-[11px] text-emerald-900/80">Offline Drafts</p>
            <p className="text-sm font-bold text-emerald-900 mt-0.5">
              {loading && !summary ? '—' : summary?.draftCount ?? 0}
            </p>
          </div>
        </div>

        <p className="text-xs text-ink-muted">
          Your unsynchronized Daily Entry operations, transfers, and offline drafts are protected and are never removed by temporary-cache cleanup or age-based expiry.
        </p>
      </div>

      {/* Temporary Reference Cache Cleanup */}
      <div className="pt-4 border-t border-surface-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-ink-muted shrink-0" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Temporary Reference Cache
            </h3>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed max-w-xl">
            {summary?.referenceAvailable
              ? `${summary.referenceRecordCount} record${summary.referenceRecordCount === 1 ? '' : 's'} (approx. ${formatBytes(summary.referenceApproxBytes)} serialized payload estimate for your account).`
              : 'No temporary reference cache records stored for your account.'}{' '}
            Safe to clear — Dashboard cache, Organogram cache, Service Worker files, pending transactions, and drafts remain untouched.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setConfirmOpen(true)}
          disabled={clearing || loading}
          className="gap-1.5 self-start sm:self-auto shrink-0 text-danger border-danger/30 hover:bg-danger/10"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Clear Temporary Reference Cache</span>
        </Button>
      </div>

      {/* Application Updates (Phase 15 — explicit user check, zero polling) */}
      <div className="pt-4 border-t border-surface-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-ink-muted shrink-0" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Application Updates
            </h3>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed max-w-xl">
            Current build: <span className="font-mono">{getAppBuildId()}</span>. Updates are never applied automatically while you have unsynchronized Daily Entry work.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleCheckUpdates}
          loading={checkingUpdates}
          loadingText="Checking..."
          className="gap-1.5 self-start sm:self-auto shrink-0"
        >
          {!checkingUpdates && <RefreshCw className="w-3.5 h-3.5" />}
          <span>Check for Updates</span>
        </Button>
      </div>

      {/* Confirmation Modal */}
      <Modal
        isOpen={confirmOpen}
        onClose={() => !clearing && setConfirmOpen(false)}
        title="Clear Temporary Reference Cache?"
        description="This removes only your account's disposable local reference metadata (mcd_erp_reference_cache_v1)."
        maxWidth="sm"
      >
        <div className="space-y-4">
          <div className="rounded-erp bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 space-y-1">
            <p className="font-semibold">Protected data will NOT be affected:</p>
            <ul className="list-disc list-inside space-y-0.5 text-emerald-800">
              <li>Daily Entry pending operations &amp; transfers</li>
              <li>Offline drafts &amp; stock snapshots</li>
              <li>Dashboard &amp; Organogram cached snapshots</li>
              <li>Active session &amp; authentication</li>
            </ul>
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={clearing}
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              loading={clearing}
              loadingText="Clearing..."
              onClick={handleConfirmClearReferenceCache}
              className="gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Cache</span>
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
