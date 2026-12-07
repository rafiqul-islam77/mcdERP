'use client'

import * as React from 'react'

export interface DisplayKPICardProps {
  label: string
  value: string
  unit?: string
  subtitle?: string
  accentClass?: string
  badgeText?: string
  badgeClass?: string
  icon?: React.ReactNode
  iconWrapperClass?: string
  panelClass?: string
  gradientBackground?: string
  isDarkGradient?: boolean
  labelColorClass?: string
  valueColorClass?: string
  unitColorClass?: string
  subtitleColorClass?: string
  dividerClass?: string
  compact?: boolean
}

export function DisplayKPICard({
  label,
  value,
  unit = 'PCS',
  subtitle,
  accentClass = 'border-l-[#2563EB]',
  badgeText,
  badgeClass,
  icon,
  iconWrapperClass,
  panelClass = 'bg-white border border-[#E2E8F0] shadow-[0_4px_18px_rgba(15,23,42,0.06)]',
  gradientBackground,
  isDarkGradient = false,
  labelColorClass,
  valueColorClass,
  unitColorClass,
  subtitleColorClass,
  dividerClass,
  compact = false,
}: DisplayKPICardProps) {
  const isUnavailable =
    value === 'Not Available' || value === 'Threshold Not Configured'

  const resolvedLabelColor =
    labelColorClass ||
    (isDarkGradient ? 'text-white/90' : 'text-[#475569]')
  const resolvedValueColor =
    valueColorClass || (isDarkGradient ? 'text-white' : 'text-[#17243B]')
  const resolvedUnitColor =
    unitColorClass || (isDarkGradient ? 'text-white/80' : 'text-[#64748B]')
  const resolvedSubtitleColor =
    subtitleColorClass || (isDarkGradient ? 'text-white/90' : 'text-[#64748B]')
  const resolvedDivider =
    dividerClass || (isDarkGradient ? 'border-white/20' : 'border-[#E2E8F0]')
  const resolvedIconWrapper =
    iconWrapperClass ||
    (isDarkGradient
      ? 'bg-white/20 border border-white/25 text-white'
      : 'bg-[#F8FAFC] border border-[#E2E8F0]')
  const resolvedBadge =
    badgeClass ||
    (isDarkGradient
      ? 'bg-white/20 text-white border-white/30'
      : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]')

  return (
    <div
      style={
        gradientBackground ? { background: gradientBackground } : undefined
      }
      className={`rounded-[18px] ${
        gradientBackground
          ? 'border border-white/15 shadow-[0_10px_24px_rgba(37,99,235,0.18)]'
          : `${panelClass} border-l-4 ${accentClass}`
      } ${
        compact ? 'px-4 py-2.5' : 'px-4 py-3 2xl:px-6 2xl:py-5'
      } flex flex-col justify-between transition-shadow`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`block font-extrabold uppercase tracking-wider truncate ${resolvedLabelColor} ${
              compact
                ? 'text-[clamp(12px,0.9vw,20px)]'
                : 'text-[clamp(13px,1.05vw,24px)]'
            }`}
          >
            {label}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {badgeText && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] 2xl:text-xs font-bold uppercase border ${resolvedBadge}`}
            >
              {badgeText}
            </span>
          )}
          {icon && (
            <div
              className={`w-9 h-9 2xl:w-12 2xl:h-12 rounded-xl flex items-center justify-center shrink-0 ${resolvedIconWrapper}`}
            >
              {icon}
            </div>
          )}
        </div>
      </div>

      <div className="my-1 2xl:my-2 flex items-baseline gap-2 min-w-0">
        {isUnavailable ? (
          <span
            className={`font-bold italic text-[clamp(18px,1.4vw,30px)] ${
              isDarkGradient ? 'text-amber-100' : 'text-[#B45309]'
            }`}
          >
            {value}
          </span>
        ) : (
          <>
            <span
              className={`font-black font-mono tracking-tight leading-none ${resolvedValueColor} ${
                compact
                  ? 'text-[clamp(26px,2.1vw,48px)]'
                  : 'text-[clamp(32px,2.6vw,64px)]'
              }`}
            >
              {value}
            </span>
            {unit && (
              <span
                className={`text-[clamp(11px,0.8vw,18px)] font-bold uppercase ${resolvedUnitColor}`}
              >
                {unit}
              </span>
            )}
          </>
        )}
      </div>

      {subtitle && (
        <div
          className={`text-[clamp(11px,0.78vw,17px)] font-semibold truncate border-t ${resolvedDivider} ${resolvedSubtitleColor} pt-1.5`}
        >
          {subtitle}
        </div>
      )}
    </div>
  )
}
