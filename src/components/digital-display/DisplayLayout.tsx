'use client'

import * as React from 'react'
import type { DigitalDisplayTheme } from '@/lib/digital-display/display-types'

export interface DisplayThemeTokens {
  rootBg: string
  panelBg: string
  panelSubtleBg: string
  chartHaloColor: string
  headerBg: string
  accentBorder: string
  gridLine: string
  axisTick: string
}

export function getDisplayThemeTokens(
  theme: DigitalDisplayTheme
): DisplayThemeTokens {
  switch (theme) {
    case 'industrial-charcoal':
      return {
        rootBg:
          'bg-gradient-to-br from-[#0b0f14] via-[#121821] to-[#0b0f14] text-white',
        panelBg:
          'bg-[#161e29]/90 border border-zinc-700/70 shadow-2xl shadow-black/40',
        panelSubtleBg: 'bg-[#1d2735]/80 border border-zinc-700/60',
        chartHaloColor: '#161e29',
        headerBg:
          'bg-gradient-to-r from-[#0e141c] via-[#161f2c] to-[#0e141c] border-b border-zinc-700/70',
        accentBorder: 'border-zinc-700/70',
        gridLine: 'rgba(148, 163, 184, 0.14)',
        axisTick: '#CBD5E1',
      }
    case 'midnight-indigo':
      return {
        rootBg:
          'bg-gradient-to-br from-[#07091b] via-[#12163b] to-[#090c24] text-white',
        panelBg:
          'bg-[#131942]/90 border border-indigo-700/50 shadow-2xl shadow-black/45',
        panelSubtleBg: 'bg-[#1a2254]/80 border border-indigo-600/40',
        chartHaloColor: '#131942',
        headerBg:
          'bg-gradient-to-r from-[#090c26] via-[#151b4b] to-[#090c26] border-b border-indigo-700/50',
        accentBorder: 'border-indigo-700/50',
        gridLine: 'rgba(165, 180, 252, 0.15)',
        axisTick: '#E0E7FF',
      }
    case 'dark-navy':
    default:
      return {
        rootBg:
          'bg-gradient-to-br from-[#050b18] via-[#0b1630] to-[#060d1f] text-white',
        panelBg:
          'bg-[#0e1a36]/90 border border-slate-700/60 shadow-2xl shadow-black/45',
        panelSubtleBg: 'bg-[#132245]/80 border border-slate-700/60',
        chartHaloColor: '#0e1a36',
        headerBg:
          'bg-gradient-to-r from-[#060e20] via-[#0f1f42] to-[#060e20] border-b border-blue-900/60',
        accentBorder: 'border-slate-700/60',
        gridLine: 'rgba(148, 163, 184, 0.15)',
        axisTick: '#E2E8F0',
      }
  }
}

export function DisplayLayout({
  theme,
  children,
}: {
  theme: DigitalDisplayTheme
  children: React.ReactNode
}) {
  const tokens = getDisplayThemeTokens(theme)

  return (
    <div
      className={`min-h-screen lg:h-screen w-screen lg:overflow-hidden flex flex-col select-none ${tokens.rootBg}`}
    >
      {children}
    </div>
  )
}
