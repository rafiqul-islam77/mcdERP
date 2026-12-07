'use client'

import { usePathname } from 'next/navigation'
import { AppLogo } from '@/components/common/AppLogo'

/**
 * Renders the top compact auth branding on non-login auth routes (/activate, /recover),
 * hiding it on /login where the main centered branding is already displayed.
 */
export function AuthTopBrand() {
  const pathname = usePathname()

  if (pathname === '/login') {
    return null
  }

  return (
    <div className="mb-6 flex items-center justify-center gap-2.5">
      <AppLogo context="header" />
      <div className="text-left">
        <h1 className="text-base font-bold text-ink tracking-tight leading-tight">
          GMS MCD ERP
        </h1>
        <p className="text-[11px] text-ink-muted leading-tight">
          Enterprise Resource Planning
        </p>
      </div>
    </div>
  )
}

/**
 * Keeps the copyright footer legible on /login over the factory background
 * while leaving all other auth routes unchanged.
 */
export function AuthFooter({ year }: { year: number }) {
  const pathname = usePathname()
  const isLogin = pathname === '/login'

  return (
    <p
      className={`relative z-10 mt-8 text-xs text-center ${
        isLogin
          ? 'text-slate-100 drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]'
          : 'text-ink-light'
      }`}
    >
      &copy; {year} GMS Needle Management. All rights reserved.
    </p>
  )
}
