'use client'

import * as React from 'react'
import { AlertCircle, Network, RefreshCw } from 'lucide-react'
import { OrganogramChart } from '@/components/organogram/organogram-chart'
import type { OrganogramPagePayload } from '@/lib/organogram/types'
import { getDhakaTodayStr } from '@/lib/date/dhaka'
import {
  formatDhakaDateTimeLabel,
  isOrganogramDailyRefreshDue,
  ORGANOGRAM_DAILY_CHECK_INTERVAL_MS,
} from '@/lib/refresh/policies'
import {
  getAnalyticsCacheEpoch,
  readOrganogramCache,
  setActiveAnalyticsCacheUser,
  writeOrganogramCache,
} from '@/lib/offline/phase3-cache-db'

interface OrganogramPageClientProps {
  userId: string
  permissionScope: string
  canAccessSettings: boolean
  initialData?: OrganogramPagePayload | null
}

export function OrganogramPageClient({
  userId,
  permissionScope,
  canAccessSettings,
  initialData = null,
}: OrganogramPageClientProps) {
  const [data, setData] = React.useState<OrganogramPagePayload | null>(initialData)
  const [cacheSource, setCacheSource] = React.useState<'none' | 'cache' | 'live'>(
    initialData ? 'live' : 'none'
  )
  const [cachedBusinessDate, setCachedBusinessDate] = React.useState<string | null>(
    initialData ? getDhakaTodayStr() : null
  )
  const [initializing, setInitializing] = React.useState<boolean>(!initialData)
  const [refreshing, setRefreshing] = React.useState(false)
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null)

  const inFlightRef = React.useRef<boolean>(false)
  const mountedRef = React.useRef<boolean>(true)
  const businessDateRef = React.useRef<string | null>(cachedBusinessDate)
  businessDateRef.current = cachedBusinessDate

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const fetchAndCacheOrganogram = React.useCallback(async () => {
    if (inFlightRef.current) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (mountedRef.current) {
        setErrorMessage(
          'You are currently offline. Showing last cached Organogram data where available.'
        )
      }
      return
    }

    inFlightRef.current = true
    setActiveAnalyticsCacheUser(userId)
    const requestEpoch = getAnalyticsCacheEpoch()
    if (mountedRef.current) {
      setRefreshing(true)
      setErrorMessage(null)
    }

    try {
      const res = await fetch('/api/organogram', {
        method: 'GET',
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success || !json?.data) {
        if (mountedRef.current && requestEpoch === getAnalyticsCacheEpoch()) {
          setErrorMessage(json?.error || 'Failed to refresh Organogram data.')
        }
        return
      }

      const nextPayload = json.data as OrganogramPagePayload
      const todayDhaka = getDhakaTodayStr()
      const written = await writeOrganogramCache({
        userId,
        scope: 'full',
        permissionScope,
        businessDate: todayDhaka,
        generatedAt: nextPayload.generatedAt,
        payload: nextPayload,
        expectedEpoch: requestEpoch,
      })
      if (!written || requestEpoch !== getAnalyticsCacheEpoch()) {
        return
      }

      if (mountedRef.current) {
        setData(nextPayload)
        setCachedBusinessDate(todayDhaka)
        setCacheSource('live')
      }
    } catch (err: unknown) {
      if (mountedRef.current) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to reach Organogram service.'
        )
      }
    } finally {
      inFlightRef.current = false
      if (mountedRef.current) {
        setRefreshing(false)
        setInitializing(false)
      }
    }
  }, [userId, permissionScope])

  // Daily cache hydration: reuse same-day snapshot with 0 server queries; fetch only when missing or new Asia/Dhaka day
  React.useEffect(() => {
    let cancelled = false

    async function hydrateOrFetch() {
      const cached = await readOrganogramCache<OrganogramPagePayload>({
        userId,
        scope: 'full',
        permissionScope,
      })

      if (cancelled) return

      if (cached) {
        setData(cached.entry.payload)
        setCachedBusinessDate(cached.entry.businessDate)
        setCacheSource('cache')
        setInitializing(false)
        if (!cached.isSameBusinessDay) {
          void fetchAndCacheOrganogram()
        }
        return
      }

      if (initialData) {
        const todayDhaka = getDhakaTodayStr()
        await writeOrganogramCache({
          userId,
          scope: 'full',
          permissionScope,
          businessDate: todayDhaka,
          generatedAt: initialData.generatedAt,
          payload: initialData,
        })
        if (!cancelled) {
          setCachedBusinessDate(todayDhaka)
          setInitializing(false)
        }
        return
      }

      await fetchAndCacheOrganogram()
    }

    void hydrateOrFetch()
    return () => {
      cancelled = true
    }
  }, [userId, permissionScope, initialData, fetchAndCacheOrganogram])

  // In-memory Bangladesh business-date rollover check (no network request unless date changed)
  React.useEffect(() => {
    const id = setInterval(() => {
      if (isOrganogramDailyRefreshDue(businessDateRef.current)) {
        void fetchAndCacheOrganogram()
      }
    }, ORGANOGRAM_DAILY_CHECK_INTERVAL_MS)
    return () => clearInterval(id)
  }, [fetchAndCacheOrganogram])

  // Update Organogram immediately when admin saves Organogram settings in the same browser
  React.useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const bc = new BroadcastChannel('gms-erp-system-settings')
    bc.onmessage = (event) => {
      if (event?.data?.type === 'organogram-settings-updated') {
        void fetchAndCacheOrganogram()
      }
    }
    return () => bc.close()
  }, [fetchAndCacheOrganogram])

  const handleRefresh = React.useCallback(() => {
    void fetchAndCacheOrganogram()
  }, [fetchAndCacheOrganogram])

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
          {data
            ? `${cacheSource === 'cache' ? 'Daily cached — ' : ''}Last synced: ${formatDhakaDateTimeLabel(data.generatedAt)} (Asia/Dhaka)`
            : initializing
              ? 'Loading Organogram...'
              : 'Organogram not loaded'}
        </span>
      </div>

      {errorMessage && (
        <div className="p-3 rounded-erp bg-danger/10 border border-danger/30 text-danger text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="px-2.5 py-1 rounded bg-danger text-white text-[11px] font-bold hover:bg-danger/90 disabled:opacity-60"
          >
            Retry
          </button>
        </div>
      )}

      {data ? (
        <OrganogramChart
          general={data.general}
          tree={data.tree}
          onRefresh={handleRefresh}
          isRefreshing={refreshing}
          emptyActionHref={canAccessSettings ? '/administration/system-settings' : undefined}
          emptyActionLabel={canAccessSettings ? 'Configure Organogram in System Settings' : undefined}
        />
      ) : (
        <div className="bg-white border border-surface-border rounded-erp-lg p-12 text-center space-y-2">
          <RefreshCw className={`w-6 h-6 text-brand mx-auto ${refreshing || initializing ? 'animate-spin' : ''}`} />
          <p className="text-xs font-medium text-ink-muted">
            {refreshing || initializing
              ? 'Loading organizational hierarchy...'
              : 'Organogram data is unavailable. Click Retry to load.'}
          </p>
        </div>
      )}
    </div>
  )
}
