'use client'

import * as React from 'react'
import { AlertCircle, Network } from 'lucide-react'
import { OrganogramChart } from '@/components/organogram/organogram-chart'
import type { OrganogramPagePayload } from '@/lib/organogram/types'

interface OrganogramPageClientProps {
  initialData: OrganogramPagePayload
  canAccessSettings: boolean
}

export function OrganogramPageClient({
  initialData,
  canAccessSettings,
}: OrganogramPageClientProps) {
  const [data, setData] = React.useState<OrganogramPagePayload>(initialData)
  const [refreshing, setRefreshing] = React.useState(false)
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)

  const handleRefresh = React.useCallback(async () => {
    setRefreshing(true)
    setErrorMessage(null)

    try {
      const res = await fetch('/api/organogram', {
        method: 'GET',
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success || !json?.data) {
        setErrorMessage(json?.error || 'Failed to refresh Organogram data.')
        return
      }
      setData(json.data as OrganogramPagePayload)
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to reach Organogram service.')
    } finally {
      setRefreshing(false)
    }
  }, [])

  React.useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const bc = new BroadcastChannel('gms-erp-system-settings')
    bc.onmessage = (event) => {
      if (event?.data?.type === 'organogram-settings-updated') {
        void handleRefresh()
      }
    }
    return () => bc.close()
  }, [handleRefresh])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink tracking-tight flex items-center gap-2.5">
            <Network className="w-5 h-5 text-brand" />
            <span>Organogram</span>
          </h1>
          <p className="text-xs text-ink-muted mt-0.5">
            Dynamic organizational hierarchy generated from active employees and configured roles.
          </p>
        </div>

        <span className="text-[11px] text-ink-muted">
          Last synced: {new Date(data.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>

      {errorMessage && (
        <div className="p-3 rounded-erp bg-danger/10 border border-danger/30 text-danger text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <OrganogramChart
        general={data.general}
        tree={data.tree}
        onRefresh={handleRefresh}
        isRefreshing={refreshing}
        emptyActionHref={canAccessSettings ? '/administration/system-settings' : undefined}
        emptyActionLabel={canAccessSettings ? 'Configure Organogram in System Settings' : undefined}
      />
    </div>
  )
}
