import * as React from 'react'
import Image from 'next/image'

export type AppLogoContext =
  | 'sidebar'
  | 'header'
  | 'dashboard'
  | 'login'
  | 'digital-display'
  | 'loading'
  | 'reports'

interface AppLogoProps {
  context?: AppLogoContext
  className?: string
  priority?: boolean
}

const CONTEXT_CONFIG: Record<
  AppLogoContext,
  { wrapper: string; sizes: string; defaultPriority: boolean }
> = {
  sidebar: {
    wrapper:
      'w-[46px] h-9 rounded-lg bg-white/95 p-1 border border-white/20 shadow-md shadow-black/20 shrink-0 flex items-center justify-center',
    sizes: '46px',
    defaultPriority: true,
  },
  header: {
    wrapper:
      'w-[42px] h-8 rounded-md bg-white p-0.5 border border-surface-border shadow-2xs shrink-0 flex items-center justify-center',
    sizes: '42px',
    defaultPriority: true,
  },
  dashboard: {
    wrapper:
      'w-[50px] h-10 rounded-lg bg-white p-1 border border-surface-border shadow-2xs shrink-0 flex items-center justify-center',
    sizes: '50px',
    defaultPriority: true,
  },
  login: {
    wrapper:
      'w-[84px] h-[68px] rounded-2xl bg-white p-2 border border-surface-border shadow-lg shadow-brand/15 mx-auto flex items-center justify-center',
    sizes: '84px',
    defaultPriority: true,
  },
  'digital-display': {
    wrapper:
      'w-[56px] h-[44px] lg:w-[62px] lg:h-[48px] 2xl:w-[82px] 2xl:h-[64px] rounded-xl bg-white/95 px-1.5 py-1 border border-white/30 shadow-lg shadow-blue-950/50 shrink-0 flex items-center justify-center',
    sizes: '(min-width: 1536px) 82px, 62px',
    defaultPriority: true,
  },
  loading: {
    wrapper:
      'w-[88px] h-[70px] rounded-2xl bg-white/95 px-2.5 py-1.5 border border-white/30 shadow-2xl shadow-blue-950/60 flex items-center justify-center animate-pulse',
    sizes: '88px',
    defaultPriority: true,
  },
  reports: {
    wrapper:
      'w-[52px] h-[42px] rounded bg-white p-0.5 shrink-0 flex items-center justify-center',
    sizes: '52px',
    defaultPriority: false,
  },
}

/**
 * Reusable official GMS MCD ERP logo rendered proportionally from public/logo.webp
 * (662x525 native resolution, object-contain with zero distortion or cropping).
 */
export function AppLogo({
  context = 'sidebar',
  className = '',
  priority,
}: AppLogoProps) {
  const cfg = CONTEXT_CONFIG[context]
  const isPriority = priority ?? cfg.defaultPriority

  return (
    <div className={`${cfg.wrapper} ${className}`.trim()}>
      <Image
        src="/logo.webp"
        alt="GMS Composite Knitting Ind. Ltd. Logo"
        width={662}
        height={525}
        sizes={cfg.sizes}
        priority={isPriority}
        className="w-full h-full object-contain select-none"
        draggable={false}
      />
    </div>
  )
}
