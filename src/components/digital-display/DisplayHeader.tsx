'use client'

import * as React from 'react'
import Link from 'next/link'
import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { BANGLADESH_TIMEZONE } from '@/lib/digital-display/display-settings'
import type { DigitalDisplayTheme } from '@/lib/digital-display/display-types'
import { getDisplayThemeTokens } from './DisplayLayout'
import { AppLogo } from '@/components/common/AppLogo'

export interface DisplayScreenMeta {
  id: number
  shortLabel: string
  title: string
  durationSeconds: number
}

interface DisplayHeaderProps {
  title: string
  theme: DigitalDisplayTheme
  screens: DisplayScreenMeta[]
  activeScreenId: number
  secondsRemaining: number
  autoRotate: boolean
  isPaused: boolean
  isOnline: boolean
  isRefreshing: boolean
  lastSyncedAt: string
  canControl: boolean
  isFullscreen: boolean
  onSelectScreen: (id: number) => void
  onPrevScreen: () => void
  onNextScreen: () => void
  onTogglePause: () => void
  onManualRefresh: () => void
  onToggleFullscreen: () => void
}

function formatDhakaClock(now: Date): {
  dateLabel: string
  timeLabel: string
} {
  const dateLabel = new Intl.DateTimeFormat('en-GB', {
    timeZone: BANGLADESH_TIMEZONE,
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })
    .format(now)
    .toUpperCase()

  const timeLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: BANGLADESH_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(now)

  return { dateLabel, timeLabel }
}

function formatDhakaSyncTime(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return '--:--:--'
  return new Intl.DateTimeFormat('en-US', {
    timeZone: BANGLADESH_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(dt)
}

export function DisplayHeader({
  title,
  theme,
  screens,
  activeScreenId,
  secondsRemaining,
  autoRotate,
  isPaused,
  isOnline,
  isRefreshing,
  lastSyncedAt,
  canControl,
  isFullscreen,
  onSelectScreen,
  onPrevScreen,
  onNextScreen,
  onTogglePause,
  onManualRefresh,
  onToggleFullscreen,
}: DisplayHeaderProps) {
  const tokens = getDisplayThemeTokens(theme)
  const [clock, setClock] = React.useState<{ dateLabel: string; timeLabel: string } | null>(
    null
  )

  React.useEffect(() => {
    setClock(formatDhakaClock(new Date()))
    const id = setInterval(() => {
      setClock(formatDhakaClock(new Date()))
    }, 1000)
    return () => clearInterval(id)
  }, [])

  const activeScreen = screens.find((s) => s.id === activeScreenId) || screens[0]
  const totalDur = Math.max(1, activeScreen?.durationSeconds ?? 30)
  const elapsedPct = Math.min(
    100,
    Math.max(0, ((totalDur - secondsRemaining) / totalDur) * 100)
  )

  return (
    <header className={`relative shrink-0 ${tokens.headerBg}`}>
      <div className="px-4 lg:px-6 2xl:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Company Brand & Department */}
        <div className="flex items-center gap-3 min-w-0">
          <AppLogo context="digital-display" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <h1 className="font-black tracking-wide text-white text-[clamp(16px,1.5vw,34px)] leading-tight truncate">
                GMS COMPOSITE KNITTING IND. LTD.
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[clamp(10px,0.75vw,16px)] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-400/30 shrink-0">
                {title || 'DIGITAL DISPLAY BOARD'}
              </span>
            </div>
            <p className="text-blue-300 font-bold tracking-wider uppercase text-[clamp(11px,0.9vw,20px)] leading-tight">
              MATERIAL CONTROL DEPARTMENT (MCD)
              {activeScreen && (
                <span className="text-slate-400 font-semibold ml-3">
                  • {activeScreen.title}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Right: Dhaka Date/Clock, Live/Offline Indicator, Screen Dots & Optional Admin HUD */}
        <div className="flex items-center gap-3 lg:gap-5 ml-auto">
          {/* Slide Indicators */}
          <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-950/50 border border-slate-700/60">
            {screens.map((scr, idx) => {
              const isActive = scr.id === activeScreenId
              return (
                <button
                  key={scr.id}
                  type="button"
                  disabled={!canControl}
                  onClick={() => canControl && onSelectScreen(scr.id)}
                  title={`${scr.shortLabel} (${scr.durationSeconds}s)`}
                  className={`px-2 py-0.5 rounded text-[11px] 2xl:text-sm font-bold tracking-wide transition-all ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  } ${canControl ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  S{idx + 1}
                </button>
              )
            })}
            {autoRotate && !isPaused && (
              <span className="ml-1.5 text-[11px] 2xl:text-sm font-mono font-bold text-cyan-300 min-w-[28px] text-right">
                {secondsRemaining}s
              </span>
            )}
          </div>

          {/* Live Connection & Sync Status */}
          <div className="flex flex-col items-end">
            {isOnline ? (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-extrabold text-[clamp(11px,0.8vw,18px)] tracking-wider uppercase">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                <Wifi className="w-3.5 h-3.5" />
                <span>LIVE</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-300 font-extrabold text-[clamp(11px,0.8vw,18px)] tracking-wider uppercase">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400 animate-pulse" />
                <WifiOff className="w-3.5 h-3.5" />
                <span>OFFLINE — LAST CONFIRMED DATA</span>
              </div>
            )}
            <span className="text-[10px] 2xl:text-xs font-mono text-slate-400 mt-0.5">
              {isOnline ? 'Last Sync' : 'Confirmed'}: {formatDhakaSyncTime(lastSyncedAt)} BST
            </span>
          </div>

          {/* Bangladesh Clock */}
          <div className="text-right border-l border-slate-700/70 pl-3 lg:pl-4">
            <div className="font-black text-white font-mono tracking-wider text-[clamp(15px,1.25vw,28px)] leading-none">
              {clock ? clock.timeLabel : '--:--:--'}
            </div>
            <div className="text-[clamp(10px,0.72vw,15px)] font-bold text-cyan-300 tracking-wider mt-1">
              {clock ? clock.dateLabel : 'ASIA/DHAKA'}
            </div>
          </div>

          {/* Admin-only Subtle Navigation HUD Controls */}
          {canControl && (
            <div className="flex items-center gap-1 bg-slate-950/70 border border-slate-700/70 rounded-lg p-1">
              <button
                type="button"
                onClick={onPrevScreen}
                title="Previous Screen"
                className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onTogglePause}
                title={isPaused ? 'Resume Auto Rotation' : 'Pause Auto Rotation'}
                className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
              >
                {isPaused ? (
                  <Play className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Pause className="w-4 h-4 text-amber-400" />
                )}
              </button>
              <button
                type="button"
                onClick={onNextScreen}
                title="Next Screen"
                className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onManualRefresh}
                disabled={isRefreshing}
                title="Refresh Display Data"
                className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-cyan-400' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={onToggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
              <Link
                href="/dashboard"
                title="Return to ERP Dashboard"
                className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <LayoutDashboard className="w-4 h-4 text-blue-400" />
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Subtle Rotation Countdown Progress Bar */}
      <div className="h-[3px] w-full bg-slate-900/90 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-blue-500 via-cyan-400 to-emerald-400 transition-all duration-1000 ease-linear"
          style={{ width: autoRotate && !isPaused ? `${elapsedPct}%` : '100%' }}
        />
      </div>
    </header>
  )
}
