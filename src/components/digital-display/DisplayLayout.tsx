'use client'

import * as React from 'react'
import type { DigitalDisplayTheme } from '@/lib/digital-display/display-types'

export const DISPLAY_CATEGORICAL_PALETTE = [
  '#2563EB', // Royal Blue
  '#8B5CF6', // Violet
  '#06B6D4', // Cyan
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#FB7185', // Coral Pink
] as const

export const DISPLAY_GRADIENTS = {
  blueToPurple: 'linear-gradient(135deg, #2563EB, #7C3AED)',
  blueToCyan: 'linear-gradient(135deg, #1D4ED8, #0284C7)',
  emeraldToTeal: 'linear-gradient(135deg, #047857, #0F766E)',
  purpleToPink: 'linear-gradient(135deg, #7C3AED, #DB2777)',
  amberToOrange: 'linear-gradient(135deg, #FEF3C7, #F59E0B)',
  indigoDeep: 'linear-gradient(135deg, #1E3A8A, #4F46E5)',
} as const

export interface DisplayThemeTokens {
  canvasStyle: React.CSSProperties
  rootClass: string
  headerClass: string
  cardClass: string
  subtleCardClass: string
  pastelBlueCardClass: string
  pastelPurpleCardClass: string
  pastelGreenCardClass: string
  pastelOrangeCardClass: string
  pastelTealCardClass: string
  chartHaloColor: string
  gridLine: string
  axisTick: string
}

const SCOPED_CSS_VARS = {
  '--display-bg': '#F6F8FC',
  '--display-card': '#FFFFFF',
  '--display-surface-blue': '#EFF6FF',
  '--display-surface-purple': '#F5F3FF',
  '--display-surface-green': '#ECFDF5',
  '--display-surface-orange': '#FFF7ED',
  '--display-surface-pink': '#FDF2F8',
  '--display-text-primary': '#17243B',
  '--display-text-secondary': '#64748B',
  '--display-blue': '#2563EB',
  '--display-blue-light': '#3B82F6',
  '--display-purple': '#8B5CF6',
  '--display-cyan': '#06B6D4',
  '--display-green': '#10B981',
  '--display-teal': '#14B8A6',
  '--display-orange': '#F97316',
  '--display-amber': '#F59E0B',
  '--display-pink': '#FB7185',
  '--display-red': '#DC2626',
} as React.CSSProperties

export function getDisplayThemeTokens(
  theme: DigitalDisplayTheme
): DisplayThemeTokens {
  const baseCard =
    'bg-white border border-[#E2E8F0] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.06)]'
  const baseSubtle =
    'bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl'

  switch (theme) {
    case 'industrial-charcoal':
      return {
        canvasStyle: { ...SCOPED_CSS_VARS, '--display-bg': '#F4F7FA' } as React.CSSProperties,
        rootClass: 'bg-[#F4F7FA] text-[#17243B]',
        headerClass: 'bg-white border-b border-[#E2E8F0] shadow-xs',
        cardClass: baseCard,
        subtleCardClass: baseSubtle,
        pastelBlueCardClass:
          'bg-[#EFF6FF] border border-[#BFDBFE] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelPurpleCardClass:
          'bg-[#F5F3FF] border border-[#DDD6FE] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelGreenCardClass:
          'bg-[#ECFDF5] border border-[#A7F3D0] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelOrangeCardClass:
          'bg-[#FFF7ED] border border-[#FED7AA] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelTealCardClass:
          'bg-[#F0FDFA] border border-[#99F6E4] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        chartHaloColor: '#FFFFFF',
        gridLine: '#E2E8F0',
        axisTick: '#334155',
      }
    case 'midnight-indigo':
      return {
        canvasStyle: { ...SCOPED_CSS_VARS, '--display-bg': '#F5F6FC' } as React.CSSProperties,
        rootClass: 'bg-[#F5F6FC] text-[#17243B]',
        headerClass: 'bg-white border-b border-[#E0E7FF] shadow-xs',
        cardClass: baseCard,
        subtleCardClass: baseSubtle,
        pastelBlueCardClass:
          'bg-[#EFF6FF] border border-[#BFDBFE] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelPurpleCardClass:
          'bg-[#F5F3FF] border border-[#DDD6FE] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelGreenCardClass:
          'bg-[#ECFDF5] border border-[#A7F3D0] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelOrangeCardClass:
          'bg-[#FFF7ED] border border-[#FED7AA] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelTealCardClass:
          'bg-[#F0FDFA] border border-[#99F6E4] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        chartHaloColor: '#FFFFFF',
        gridLine: '#E2E8F0',
        axisTick: '#334155',
      }
    case 'dark-navy':
    default:
      return {
        canvasStyle: SCOPED_CSS_VARS,
        rootClass: 'bg-[#F6F8FC] text-[#17243B]',
        headerClass: 'bg-white border-b border-[#E2E8F0] shadow-xs',
        cardClass: baseCard,
        subtleCardClass: baseSubtle,
        pastelBlueCardClass:
          'bg-[#EFF6FF] border border-[#BFDBFE] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelPurpleCardClass:
          'bg-[#F5F3FF] border border-[#DDD6FE] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelGreenCardClass:
          'bg-[#ECFDF5] border border-[#A7F3D0] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelOrangeCardClass:
          'bg-[#FFF7ED] border border-[#FED7AA] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        pastelTealCardClass:
          'bg-[#F0FDFA] border border-[#99F6E4] rounded-[18px] shadow-[0_4px_18px_rgba(15,23,42,0.05)]',
        chartHaloColor: '#FFFFFF',
        gridLine: '#E2E8F0',
        axisTick: '#334155',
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
      style={tokens.canvasStyle}
      className={`min-h-screen lg:h-screen w-screen lg:overflow-hidden flex flex-col select-none ${tokens.rootClass}`}
    >
      {children}
    </div>
  )
}
