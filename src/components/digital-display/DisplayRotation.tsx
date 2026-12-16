'use client'

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Tv, ShieldAlert, LayoutDashboard, RefreshCw } from 'lucide-react'
import type {
  DigitalDisplayDataPayload,
  DigitalDisplayOrganogramData,
} from '@/lib/digital-display/display-types'
import { getDhakaTodayStr } from '@/lib/date/dhaka'
import {
  DIGITAL_DISPLAY_STATS_REFRESH_MS,
  ORGANOGRAM_DAILY_CHECK_INTERVAL_MS,
  isHourlyRefreshDue,
  isOrganogramDailyRefreshDue,
} from '@/lib/refresh/policies'
import {
  getAnalyticsCacheEpoch,
  readOrganogramCache,
  setActiveAnalyticsCacheUser,
  writeOrganogramCache,
} from '@/lib/offline/phase3-cache-db'
import { DisplayLayout, getDisplayThemeTokens } from './DisplayLayout'
import { DisplayHeader, type DisplayScreenMeta } from './DisplayHeader'
import { LiveOperationsScreen } from './LiveOperationsScreen'
import { StockMonitoringScreen } from './StockMonitoringScreen'
import { PerformanceAlertsScreen } from './PerformanceAlertsScreen'
import { LeadershipOrganogramScreen } from './LeadershipOrganogramScreen'

interface DisplayRotationProps {
  initialPayload: DigitalDisplayDataPayload
  userId: string
  permissionScope: string
}

export function DisplayRotation({
  initialPayload,
  userId,
  permissionScope,
}: DisplayRotationProps) {
  const router = useRouter()
  const [payload, setPayload] = React.useState<DigitalDisplayDataPayload>(initialPayload)
  const [slideState, setSlideState] = React.useState<{
    screenId: number
    secondsRemaining: number
  }>({
    screenId: 1,
    secondsRemaining: initialPayload.settings.screen1Duration,
  })
  const activeScreenId = slideState.screenId
  const secondsRemaining = slideState.secondsRemaining
  const [isPaused, setIsPaused] = React.useState<boolean>(false)
  const [isOnline, setIsOnline] = React.useState<boolean>(true)
  const [isRefreshing, setIsRefreshing] = React.useState<boolean>(false)
  const [isOrganogramRefreshing, setIsOrganogramRefreshing] = React.useState<boolean>(false)
  const [isFullscreen, setIsFullscreen] = React.useState<boolean>(false)
  const [accessError, setAccessError] = React.useState<string | null>(null)

  const inFlightRef = React.useRef<boolean>(false)
  const organogramInFlightRef = React.useRef<boolean>(false)
  const mountedRef = React.useRef<boolean>(true)
  const abortRef = React.useRef<AbortController | null>(null)
  const organogramAbortRef = React.useRef<AbortController | null>(null)
  const lastStatsRefreshedAtRef = React.useRef<number>(
    Date.parse(initialPayload.refreshedAt) || Date.now()
  )
  const organogramBusinessDateRef = React.useRef<string | null>(
    initialPayload.organogram ? getDhakaTodayStr() : null
  )

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abortRef.current?.abort()
      organogramAbortRef.current?.abort()
    }
  }, [])

  const screens = React.useMemo<DisplayScreenMeta[]>(() => {
    const s = payload.settings
    const list: DisplayScreenMeta[] = [
      {
        id: 1,
        shortLabel: 'Live Ops',
        title: 'Live Daily Operations',
        durationSeconds: s.screen1Duration,
      },
      {
        id: 2,
        shortLabel: 'Stock',
        title: 'Needle Stock & Inventory Monitoring',
        durationSeconds: s.screen2Duration,
      },
      {
        id: 3,
        shortLabel: 'Performance',
        title: 'MCD Operational Performance & Alerts',
        durationSeconds: s.screen3Duration,
      },
    ]
    if (s.showOrganogram) {
      list.push({
        id: 4,
        shortLabel: 'Organogram',
        title: 'Department Leadership & Organizational Structure',
        durationSeconds: s.screen4Duration,
      })
    }
    return list
  }, [payload.settings])

  // Ensure active screen remains valid if showOrganogram setting toggles off
  React.useEffect(() => {
    setSlideState((prev) => {
      const exists = screens.some((scr) => scr.id === prev.screenId)
      if (!exists && screens.length > 0) {
        return { screenId: screens[0].id, secondsRemaining: screens[0].durationSeconds }
      }
      return prev
    })
  }, [screens])

  const getDurationForScreen = React.useCallback(
    (screenId: number): number => {
      return (
        screens.find((s) => s.id === screenId)?.durationSeconds ??
        payload.settings.screen1Duration
      )
    },
    [screens, payload.settings.screen1Duration]
  )

  const selectScreen = React.useCallback(
    (nextId: number) => {
      setSlideState({
        screenId: nextId,
        secondsRemaining: getDurationForScreen(nextId),
      })
    },
    [getDurationForScreen]
  )

  const goToAdjacentScreen = React.useCallback(
    (step: 1 | -1) => {
      if (screens.length === 0) return
      setSlideState((prev) => {
        const curIdx = Math.max(
          0,
          screens.findIndex((s) => s.id === prev.screenId)
        )
        const nextIdx = (curIdx + step + screens.length) % screens.length
        const nextScr = screens[nextIdx]
        return { screenId: nextScr.id, secondsRemaining: nextScr.durationSeconds }
      })
    },
    [screens]
  )

  // Automatic Rotation Countdown Timer (preserves screen state across background data refreshes)
  React.useEffect(() => {
    if (!payload.enabled || !payload.settings.autoRotate || isPaused || screens.length === 0) {
      return
    }

    const timer = setInterval(() => {
      setSlideState((prev) => {
        if (prev.secondsRemaining <= 1) {
          const curIdx = Math.max(
            0,
            screens.findIndex((s) => s.id === prev.screenId)
          )
          const nextIdx = (curIdx + 1) % screens.length
          const nextScr = screens[nextIdx]
          return { screenId: nextScr.id, secondsRemaining: nextScr.durationSeconds }
        }
        return { ...prev, secondsRemaining: prev.secondsRemaining - 1 }
      })
    }, 1000)

    return () => clearInterval(timer)
  }, [
    payload.enabled,
    payload.settings.autoRotate,
    isPaused,
    screens,
  ])

  const refreshPayload = React.useCallback(async () => {
    if (inFlightRef.current) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (mountedRef.current) setIsOnline(false)
      return
    }

    inFlightRef.current = true
    if (mountedRef.current) setIsRefreshing(true)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await fetch('/api/digital-display', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      })

      if (res.status === 401) {
        router.replace('/login?redirectTo=/digital-display')
        return
      }

      if (res.status === 403) {
        const json = await res.json().catch(() => null)
        if (mountedRef.current) {
          setAccessError(
            json?.error ||
              'Access to Digital Display Board has been revoked.'
          )
        }
        return
      }

      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success || !json?.data) {
        if (mountedRef.current) setIsOnline(false)
        return
      }

      const nextStats = json.data as DigitalDisplayDataPayload
      lastStatsRefreshedAtRef.current = Date.now()
      if (mountedRef.current) {
        setAccessError(null)
        setPayload((prev) => ({
          ...nextStats,
          // Preserve independently cached Organogram state during statistical refreshes
          organogram: prev.organogram,
          organogramError: prev.organogramError,
        }))
        setIsOnline(true)
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') return
      if (mountedRef.current) setIsOnline(false)
    } finally {
      inFlightRef.current = false
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      if (mountedRef.current) setIsRefreshing(false)
    }
  }, [router])

  const refreshOrganogram = React.useCallback(async () => {
    if (organogramInFlightRef.current) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (mountedRef.current) setIsOnline(false)
      return
    }

    organogramInFlightRef.current = true
    setActiveAnalyticsCacheUser(userId)
    const requestEpoch = getAnalyticsCacheEpoch()
    if (mountedRef.current) setIsOrganogramRefreshing(true)

    const controller = new AbortController()
    organogramAbortRef.current = controller

    try {
      const res = await fetch('/api/organogram?scope=display', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      })

      if (res.status === 401) {
        router.replace('/login?redirectTo=/digital-display')
        return
      }

      if (res.status === 403) {
        const json = await res.json().catch(() => null)
        if (mountedRef.current) {
          setPayload((prev) => ({
            ...prev,
            organogramError:
              json?.error || 'Unauthorized to load Organogram display data.',
          }))
        }
        return
      }

      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.success || !json?.data) {
        if (mountedRef.current) {
          setPayload((prev) => ({
            ...prev,
            organogramError:
              prev.organogram
                ? null
                : json?.error || 'Unable to load Organogram data.',
          }))
        }
        return
      }

      const nextOrganogram = json.data as DigitalDisplayOrganogramData
      const todayDhaka = getDhakaTodayStr()
      organogramBusinessDateRef.current = todayDhaka

      const written = await writeOrganogramCache({
        userId,
        scope: 'display',
        permissionScope,
        businessDate: todayDhaka,
        generatedAt: nextOrganogram.generatedAt,
        payload: nextOrganogram,
        expectedEpoch: requestEpoch,
      })
      if (!written || requestEpoch !== getAnalyticsCacheEpoch()) {
        return
      }

      if (mountedRef.current) {
        setPayload((prev) => ({
          ...prev,
          organogram: nextOrganogram,
          organogramError: null,
        }))
        setIsOnline(true)
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') return
      if (mountedRef.current) {
        setIsOnline(false)
      }
    } finally {
      organogramInFlightRef.current = false
      if (organogramAbortRef.current === controller) {
        organogramAbortRef.current = null
      }
      if (mountedRef.current) setIsOrganogramRefreshing(false)
    }
  }, [router, userId, permissionScope])

  // Hourly Statistical Background Refresh (Phase 3 Policy: strictly 60 minutes, no operating-hour limits)
  React.useEffect(() => {
    const id = setInterval(() => {
      if (isHourlyRefreshDue(lastStatsRefreshedAtRef.current, Date.now(), DIGITAL_DISPLAY_STATS_REFRESH_MS)) {
        void refreshPayload()
      }
    }, DIGITAL_DISPLAY_STATS_REFRESH_MS)
    return () => clearInterval(id)
  }, [refreshPayload])

  // Independent Daily Organogram Hydration & Midnight Asia/Dhaka Rollover Check
  React.useEffect(() => {
    if (!payload.enabled || !payload.settings.showOrganogram) return
    let cancelled = false

    async function hydrateDailyOrganogram() {
      const cached = await readOrganogramCache<DigitalDisplayOrganogramData>({
        userId,
        scope: 'display',
        permissionScope,
      })

      if (cancelled || !mountedRef.current) return

      if (cached) {
        organogramBusinessDateRef.current = cached.entry.businessDate
        setPayload((prev) => ({
          ...prev,
          organogram: cached.entry.payload,
          organogramError: null,
        }))
        if (!cached.isSameBusinessDay) {
          void refreshOrganogram()
        }
        return
      }

      await refreshOrganogram()
    }

    void hydrateDailyOrganogram()

    const dailyCheckId = setInterval(() => {
      if (isOrganogramDailyRefreshDue(organogramBusinessDateRef.current)) {
        void refreshOrganogram()
      }
    }, ORGANOGRAM_DAILY_CHECK_INTERVAL_MS)

    return () => {
      cancelled = true
      clearInterval(dailyCheckId)
    }
  }, [payload.enabled, payload.settings.showOrganogram, userId, permissionScope, refreshOrganogram])

  // Browser Offline / Online Listeners + BroadcastChannel Instant Settings Sync
  React.useEffect(() => {
    if (typeof window === 'undefined') return

    setIsOnline(navigator.onLine !== false)

    const handleOffline = () => setIsOnline(false)
    const handleOnline = () => {
      setIsOnline(true)
      // Avoid network flicker storms: refresh stats or organogram only if their window is actually due
      if (isHourlyRefreshDue(lastStatsRefreshedAtRef.current, Date.now(), DIGITAL_DISPLAY_STATS_REFRESH_MS)) {
        void refreshPayload()
      }
      if (
        payload.enabled &&
        payload.settings.showOrganogram &&
        isOrganogramDailyRefreshDue(organogramBusinessDateRef.current)
      ) {
        void refreshOrganogram()
      }
    }

    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    let bc: BroadcastChannel | null = null
    try {
      bc = new BroadcastChannel('gms-erp-system-settings')
      bc.onmessage = (ev) => {
        if (ev?.data?.type === 'organogram-settings-updated') {
          void refreshOrganogram()
        } else if (
          ev?.data?.type === 'digital-display-settings-updated' ||
          ev?.data?.type === 'dashboard-general-updated'
        ) {
          void refreshPayload()
        }
      }
    } catch {
      // Ignore BroadcastChannel unavailability
    }

    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', handleFsChange)

    return () => {
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
      document.removeEventListener('fullscreenchange', handleFsChange)
      bc?.close()
    }
  }, [payload.enabled, payload.settings.showOrganogram, refreshPayload, refreshOrganogram])

  const toggleFullscreen = React.useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
      } else {
        await document.exitFullscreen()
      }
    } catch {
      // Ignore fullscreen denial in restricted kiosk contexts
    }
  }, [])

  if (accessError) {
    const tokens = getDisplayThemeTokens(payload.settings.theme)
    return (
      <DisplayLayout theme={payload.settings.theme}>
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className={`${tokens.cardClass} p-10 max-w-md flex flex-col items-center gap-4`}>
            <ShieldAlert className="w-16 h-16 text-[#DC2626]" />
            <h2 className="text-2xl font-black text-[#17243B]">Access Denied</h2>
            <p className="text-[#64748B]">{accessError}</p>
            <Link
              href="/dashboard"
              className="px-4 py-2 rounded-xl bg-[#2563EB] text-white font-bold text-sm hover:bg-[#1D4ED8]"
            >
              Return to Dashboard
            </Link>
          </div>
        </div>
      </DisplayLayout>
    )
  }

  return (
    <DisplayLayout theme={payload.settings.theme}>
      <DisplayHeader
        title={payload.settings.title}
        theme={payload.settings.theme}
        screens={screens}
        activeScreenId={activeScreenId}
        secondsRemaining={secondsRemaining}
        autoRotate={payload.settings.autoRotate}
        isPaused={isPaused}
        isOnline={isOnline}
        isRefreshing={isRefreshing}
        lastSyncedAt={payload.refreshedAt}
        canControl={payload.canControlDisplay}
        isFullscreen={isFullscreen}
        onSelectScreen={selectScreen}
        onPrevScreen={() => goToAdjacentScreen(-1)}
        onNextScreen={() => goToAdjacentScreen(1)}
        onTogglePause={() => setIsPaused((p) => !p)}
        onManualRefresh={() => void refreshPayload()}
        showOrganogramRefresh={payload.enabled && payload.settings.showOrganogram}
        isOrganogramRefreshing={isOrganogramRefreshing}
        onRefreshOrganogram={() => void refreshOrganogram()}
        onToggleFullscreen={() => void toggleFullscreen()}
      />

      {!payload.enabled ? (
        <main className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <div className="bg-white border border-[#E2E8F0] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.06)] p-10 max-w-xl flex flex-col items-center gap-4">
            <Tv className="w-16 h-16 text-[#F59E0B]" />
            <h2 className="text-3xl font-black text-[#17243B] uppercase tracking-wide">
              Digital Display Board Paused by Administrator
            </h2>
            <p className="text-[#64748B] text-lg">
              This display will automatically resume once re-enabled under Administration → System Settings → Digital Display Settings.
            </p>
            {payload.canControlDisplay && (
              <div className="flex items-center gap-3 mt-2">
                <button
                  type="button"
                  onClick={() => void refreshPayload()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-[#17243B] font-bold text-sm hover:bg-[#EFF6FF]"
                >
                  <RefreshCw className="w-4 h-4 text-[#2563EB]" />
                  <span>Check Status</span>
                </button>
                <Link
                  href="/administration/system-settings"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2563EB] text-white font-bold text-sm hover:bg-[#1D4ED8]"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  <span>Open System Settings</span>
                </Link>
              </div>
            )}
          </div>
        </main>
      ) : (
        <main className="relative flex-1 min-h-0 w-full overflow-hidden">
          {/* Keep all mounted screens alive inside smooth opacity layers so rotation never unmounts charts or flashes */}
          <section
            aria-hidden={activeScreenId !== 1}
            className={`absolute inset-0 transition-opacity duration-500 ease-in-out ${
              activeScreenId === 1
                ? 'opacity-100 z-10 pointer-events-auto'
                : 'opacity-0 z-0 pointer-events-none'
            }`}
          >
            <LiveOperationsScreen payload={payload} isActive={activeScreenId === 1} />
          </section>

          <section
            aria-hidden={activeScreenId !== 2}
            className={`absolute inset-0 transition-opacity duration-500 ease-in-out ${
              activeScreenId === 2
                ? 'opacity-100 z-10 pointer-events-auto'
                : 'opacity-0 z-0 pointer-events-none'
            }`}
          >
            <StockMonitoringScreen payload={payload} isActive={activeScreenId === 2} />
          </section>

          <section
            aria-hidden={activeScreenId !== 3}
            className={`absolute inset-0 transition-opacity duration-500 ease-in-out ${
              activeScreenId === 3
                ? 'opacity-100 z-10 pointer-events-auto'
                : 'opacity-0 z-0 pointer-events-none'
            }`}
          >
            <PerformanceAlertsScreen
              payload={payload}
              isActive={activeScreenId === 3}
            />
          </section>

          {payload.settings.showOrganogram && (
            <section
              aria-hidden={activeScreenId !== 4}
              className={`absolute inset-0 transition-opacity duration-500 ease-in-out ${
                activeScreenId === 4
                  ? 'opacity-100 z-10 pointer-events-auto'
                  : 'opacity-0 z-0 pointer-events-none'
              }`}
            >
              <LeadershipOrganogramScreen payload={payload} />
            </section>
          )}
        </main>
      )}
    </DisplayLayout>
  )
}
