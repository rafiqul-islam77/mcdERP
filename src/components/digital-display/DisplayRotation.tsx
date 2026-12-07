'use client'

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Tv, ShieldAlert, LayoutDashboard, RefreshCw } from 'lucide-react'
import type { DigitalDisplayDataPayload } from '@/lib/digital-display/display-types'
import { DisplayLayout, getDisplayThemeTokens } from './DisplayLayout'
import { DisplayHeader, type DisplayScreenMeta } from './DisplayHeader'
import { LiveOperationsScreen } from './LiveOperationsScreen'
import { StockMonitoringScreen } from './StockMonitoringScreen'
import { PerformanceAlertsScreen } from './PerformanceAlertsScreen'
import { LeadershipOrganogramScreen } from './LeadershipOrganogramScreen'
import { useDigitalDisplayRealtime } from './use-digital-display-realtime'

interface DisplayRotationProps {
  initialPayload: DigitalDisplayDataPayload
}

export function DisplayRotation({ initialPayload }: DisplayRotationProps) {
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
  const [isFullscreen, setIsFullscreen] = React.useState<boolean>(false)
  const [accessError, setAccessError] = React.useState<string | null>(null)

  const inFlightRef = React.useRef<boolean>(false)
  const mountedRef = React.useRef<boolean>(true)
  const abortRef = React.useRef<AbortController | null>(null)

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abortRef.current?.abort()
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

      if (mountedRef.current) {
        setAccessError(null)
        setPayload(json.data as DigitalDisplayDataPayload)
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

  // Periodic Fallback Reconciliation (Default: 60s)
  React.useEffect(() => {
    const intervalMs = Math.max(15, payload.settings.refreshInterval) * 1000
    const id = setInterval(() => {
      void refreshPayload()
    }, intervalMs)
    return () => clearInterval(id)
  }, [payload.settings.refreshInterval, refreshPayload])

  // Browser Offline / Online Listeners + BroadcastChannel Instant Settings Sync
  React.useEffect(() => {
    if (typeof window === 'undefined') return

    setIsOnline(navigator.onLine !== false)

    const handleOffline = () => setIsOnline(false)
    const handleOnline = () => {
      void refreshPayload()
    }

    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    let bc: BroadcastChannel | null = null
    try {
      bc = new BroadcastChannel('gms-erp-system-settings')
      bc.onmessage = (ev) => {
        if (
          ev?.data?.type === 'digital-display-settings-updated' ||
          ev?.data?.type === 'dashboard-general-updated' ||
          ev?.data?.type === 'organogram-settings-updated'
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
  }, [refreshPayload])

  // Shared Single-Channel Supabase Realtime Subscription
  useDigitalDisplayRealtime({
    enabled: true,
    onInventoryChange: () => {
      void refreshPayload()
    },
    onSettingsChange: () => {
      void refreshPayload()
    },
    onOrganogramChange: () => {
      void refreshPayload()
    },
    onConnectionHealthChange: (health) => {
      if (health === 'disconnected') {
        void refreshPayload()
      }
    },
    inventoryDebounceMs: 3000,
  })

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
