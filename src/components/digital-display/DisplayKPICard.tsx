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
  panelClass?: string
  valueColorClass?: string
  compact?: boolean
}

export function DisplayKPICard({
  label,
  value,
  unit = 'PCS',
  subtitle,
  accentClass = 'border-l-blue-500',
  badgeText,
  badgeClass = 'bg-blue-500/20 text-blue-300 border-blue-400/30',
  icon,
  panelClass = 'bg-[#0e1a36]/90 border border-slate-700/60',
  valueColorClass = 'text-white',
  compact = false,
}: DisplayKPICardProps) {
  const isUnavailable = value === 'Not Available' || value === 'Threshold Not Configured'

  return (
    <div
      className={`rounded-xl ${panelClass} border-l-4 ${accentClass} ${
        compact ? 'px-4 py-2.5' : 'px-4 py-3 2xl:px-6 2xl:py-5'
      } flex flex-col justify-between shadow-lg`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`block font-extrabold uppercase tracking-wider text-slate-300 truncate ${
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
              className={`px-2 py-0.5 rounded-full text-[10px] 2xl:text-xs font-bold uppercase border ${badgeClass}`}
            >
              {badgeText}
            </span>
          )}
          {icon && (
            <div className="w-8 h-8 2xl:w-11 2xl:h-11 rounded-lg bg-slate-950/60 border border-slate-700/60 flex items-center justify-center shrink-0">
              {icon}
            </div>
          )}
        </div>
      </div>

      <div className="my-1 2xl:my-2 flex items-baseline gap-2 min-w-0">
        {isUnavailable ? (
          <span className="font-bold italic text-amber-300 text-[clamp(18px,1.4vw,30px)]">
            {value}
          </span>
        ) : (
          <>
            <span
              className={`font-black font-mono tracking-tight leading-none ${valueColorClass} ${
                compact
                  ? 'text-[clamp(26px,2.1vw,48px)]'
                  : 'text-[clamp(32px,2.6vw,64px)]'
              }`}
            >
              {value}
            </span>
            {unit && (
              <span className="text-[clamp(11px,0.8vw,18px)] font-bold text-slate-400 uppercase">
                {unit}
              </span>
            )}
          </>
        )}
      </div>

      {subtitle && (
        <div className="text-[clamp(11px,0.78vw,17px)] font-semibold text-slate-300/90 truncate border-t border-slate-700/50 pt-1.5">
          {subtitle}
        </div>
      )}
    </div>
  )
}
