'use client'

import * as React from 'react'
import { AlertTriangle, Loader2, RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  applySafePwaUpdate,
  dismissPwaUpdate,
  subscribeUpdateSnapshot,
} from '@/lib/pwa/update-management/update-manager'
import type { UpdateSnapshot } from '@/lib/pwa/update-management/types'

/**
 * Unobtrusive, non-disruptive floating update notification banner.
 * Appears only when a new version is waiting, deferred due to active work,
 * activated by another tab, or failed during manual activation.
 */
export function PwaUpdateNotification() {
  const [snap, setSnap] = React.useState<UpdateSnapshot | null>(null)
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    return subscribeUpdateSnapshot(setSnap)
  }, [])

  if (!snap || snap.dismissed) return null

  const visible =
    snap.state === 'update_available' ||
    snap.state === 'deferred_unsafe' ||
    snap.state === 'activating' ||
    snap.state === 'updated_other_tab' ||
    snap.state === 'error'

  if (!visible) return null

  const handleUpdateClick = async () => {
    setBusy(true)
    try {
      await applySafePwaUpdate()
    } finally {
      setBusy(false)
    }
  }

  const isDeferred = snap.state === 'deferred_unsafe'
  const isError = snap.state === 'error'
  const isActivating = snap.state === 'activating' || busy
  const isOtherTab = snap.state === 'updated_other_tab'

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-[340px] z-50 bg-white border border-surface-border rounded-erp-xl shadow-xl p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          {isDeferred || isError ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          ) : isActivating ? (
            <Loader2 className="w-4 h-4 text-brand shrink-0 mt-0.5 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4 text-brand shrink-0 mt-0.5" />
          )}

          <div className="min-w-0 space-y-1">
            <h2 className="text-xs font-bold text-ink">
              {isDeferred
                ? 'Update After Sync'
                : isError
                ? 'Update Failed'
                : isActivating
                ? 'Updating Application...'
                : isOtherTab
                ? 'New Version Active'
                : 'Update Available'}
            </h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              {isDeferred
                ? 'Finish or sync your pending work before updating.'
                : isError
                ? snap.errorMessage || 'Unable to apply the update right now.'
                : isActivating
                ? 'Checking safety and applying the new version.'
                : isOtherTab
                ? 'A newer version of GMS MCD ERP is active. Reload when you finish working.'
                : 'A new version of GMS MCD ERP is ready to install.'}
            </p>
            {isDeferred && snap.reasons.length > 0 && (
              <ul className="text-[11px] text-amber-800 list-disc list-inside space-y-0.5 pt-0.5">
                {snap.reasons.slice(0, 2).map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {!isActivating && (
          <button
            type="button"
            onClick={dismissPwaUpdate}
            aria-label="Dismiss update notification"
            className="text-ink-light hover:text-ink transition-colors p-0.5 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex items-center justify-end gap-2">
        {!isActivating && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={dismissPwaUpdate}
          >
            {isError ? 'Dismiss' : 'Later'}
          </Button>
        )}

        {(snap.state === 'update_available' || isOtherTab || isActivating) && (
          <Button
            type="button"
            size="sm"
            loading={isActivating}
            loadingText="Updating..."
            onClick={handleUpdateClick}
          >
            {isOtherTab ? 'Reload When Ready' : 'Update Now'}
          </Button>
        )}
      </div>
    </div>
  )
}
