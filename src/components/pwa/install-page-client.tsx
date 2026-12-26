'use client'

import * as React from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  Info,
  Loader2,
  Monitor,
  Smartphone,
} from 'lucide-react'
import { AppLogo } from '@/components/common/AppLogo'
import { Button } from '@/components/ui/button'
import {
  detectInstallPlatform,
  getPlatformInstructions,
  isRunningStandalone,
  type BeforeInstallPromptEvent,
  type InstallPlatform,
  type InstallStatus,
} from '@/lib/pwa/install-helpers'

const ELIGIBILITY_TIMEOUT_MS = 1500

function getNavigatorStandalone(): boolean {
  if (typeof navigator === 'undefined') return false
  return Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
}

function getMatchMediaStandalone(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(display-mode: standalone)').matches
}

export function InstallPageClient() {
  const [platform, setPlatform] = React.useState<InstallPlatform>('unsupported')
  const [status, setStatus] = React.useState<InstallStatus>('checking')
  const [canPrompt, setCanPrompt] = React.useState(false)

  const deferredPromptRef = React.useRef<BeforeInstallPromptEvent | null>(null)
  const promptingRef = React.useRef(false)
  const settledRef = React.useRef(false)

  React.useEffect(() => {
    if (typeof window === 'undefined') return

    const detectedPlatform = detectInstallPlatform(
      navigator.userAgent,
      navigator.maxTouchPoints || 0
    )
    setPlatform(detectedPlatform)

    const standalone = isRunningStandalone({
      matchMediaStandalone: getMatchMediaStandalone(),
      navigatorStandalone: getNavigatorStandalone(),
    })

    if (standalone) {
      settledRef.current = true
      deferredPromptRef.current = null
      setCanPrompt(false)
      setStatus('installed')
      return
    }

    if (detectedPlatform === 'ios' || detectedPlatform === 'unsupported') {
      settledRef.current = true
      setCanPrompt(false)
      setStatus('manual')
    } else {
      setStatus('checking')
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      const installEvent = event as BeforeInstallPromptEvent
      if (typeof installEvent.prompt !== 'function') return
      installEvent.preventDefault()
      deferredPromptRef.current = installEvent
      settledRef.current = true
      setCanPrompt(true)
      setStatus((prev) => (prev === 'installed' || prev === 'accepted' ? prev : 'available'))
    }

    const handleAppInstalled = () => {
      deferredPromptRef.current = null
      promptingRef.current = false
      settledRef.current = true
      setCanPrompt(false)
      setStatus('installed')
    }

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null

    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        deferredPromptRef.current = null
        promptingRef.current = false
        settledRef.current = true
        setCanPrompt(false)
        setStatus('installed')
      }
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handleDisplayModeChange)
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(handleDisplayModeChange)
      }
    }

    let timeoutId: number | null = null
    if (detectedPlatform === 'android-chromium' || detectedPlatform === 'desktop-chromium') {
      timeoutId = window.setTimeout(() => {
        if (!settledRef.current) {
          setStatus('unavailable')
        }
      }, ELIGIBILITY_TIMEOUT_MS)
    }

    return () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId)
      }
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', handleDisplayModeChange)
        } else if (typeof mediaQuery.removeListener === 'function') {
          mediaQuery.removeListener(handleDisplayModeChange)
        }
      }
    }
  }, [])

  const handleInstallClick = React.useCallback(async () => {
    const promptEvent = deferredPromptRef.current
    if (!promptEvent || promptingRef.current) return

    promptingRef.current = true
    setStatus('prompting')

    try {
      await promptEvent.prompt()
      const choice = await promptEvent.userChoice
      // Chromium allows each BeforeInstallPromptEvent instance to be used once.
      deferredPromptRef.current = null
      setCanPrompt(false)

      if (choice.outcome === 'accepted') {
        setStatus('accepted')
      } else {
        setStatus('dismissed')
      }
    } catch {
      deferredPromptRef.current = null
      setCanPrompt(false)
      setStatus('unavailable')
    } finally {
      promptingRef.current = false
    }
  }, [])

  const instructions = getPlatformInstructions(platform)
  const isInstalledLike = status === 'installed' || status === 'accepted'
  const showInstructions =
    status === 'manual' || status === 'unavailable' || status === 'dismissed'

  return (
    <main className="min-h-screen w-full bg-surface flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md mx-auto">
        <div className="bg-white border border-surface-border rounded-erp-xl shadow-xl overflow-hidden">
          {/* Header Banner */}
          <div className="bg-slate-900 px-6 pt-8 pb-7 text-center">
            <AppLogo context="login" className="mb-4" />
            <h1 className="text-2xl font-bold text-white tracking-tight">
              GMS MCD ERP
            </h1>
            <p className="text-xs font-medium text-slate-300 mt-1">
              GMS MCD Enterprise Resource Planning System
            </p>
          </div>

          {/* Body */}
          <div className="p-6 sm:p-7 space-y-5">
            {/* Status Pill */}
            <div className="flex justify-center">
              {status === 'checking' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 text-ink-muted px-3 py-1 text-xs font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Checking installation availability...
                </span>
              )}
              {status === 'available' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 text-brand px-3 py-1 text-xs font-semibold">
                  <Download className="w-3.5 h-3.5" />
                  Ready to install
                </span>
              )}
              {status === 'prompting' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 text-brand px-3 py-1 text-xs font-semibold">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Confirm in browser dialog...
                </span>
              )}
              {status === 'installed' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 text-xs font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  App Installed
                </span>
              )}
              {status === 'accepted' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-1 text-xs font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Installation accepted
                </span>
              )}
              {status === 'dismissed' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 text-xs font-medium">
                  <Info className="w-3.5 h-3.5" />
                  Installation cancelled
                </span>
              )}
              {(status === 'manual' || status === 'unavailable') && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 text-ink-muted px-3 py-1 text-xs font-medium">
                  {platform === 'desktop-chromium' ? (
                    <Monitor className="w-3.5 h-3.5" />
                  ) : (
                    <Smartphone className="w-3.5 h-3.5" />
                  )}
                  {platform === 'unsupported'
                    ? 'Manual browser access'
                    : 'Install using browser menu'}
                </span>
              )}
            </div>

            {/* Primary & Secondary Actions */}
            <div className="space-y-2.5">
              {canPrompt && !isInstalledLike && (
                <Button
                  type="button"
                  onClick={handleInstallClick}
                  loading={status === 'prompting'}
                  loadingText="Opening prompt..."
                  className="w-full py-2.5 font-semibold"
                >
                  <Download className="w-4 h-4" />
                  <span>Install App</span>
                </Button>
              )}

              {isInstalledLike && (
                <Link
                  href="/"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-erp bg-brand hover:bg-brand-hover text-white text-sm font-semibold py-2.5 px-4 transition-colors"
                >
                  <span>Continue to ERP</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}

              {!isInstalledLike && (
                <Link
                  href="/"
                  className={`w-full inline-flex items-center justify-center gap-2 rounded-erp text-sm font-semibold py-2.5 px-4 transition-colors border ${
                    canPrompt
                      ? 'border-surface-border bg-white text-ink hover:bg-slate-50'
                      : 'border-brand bg-brand text-white hover:bg-brand-hover'
                  }`}
                >
                  <span>Open Web App</span>
                  <ExternalLink className="w-4 h-4" />
                </Link>
              )}
            </div>

            {/* Acceptance message */}
            {status === 'accepted' && (
              <p className="text-xs text-center text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-erp p-3">
                GMS MCD ERP installation was accepted. Once finished, launch it directly from your home screen or app launcher.
              </p>
            )}

            {/* Benefits List */}
            <div className="pt-2 border-t border-surface-border space-y-2 text-xs text-ink">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Quick access from home screen or desktop</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Standalone application window</span>
              </div>
              <div className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>Preserves existing offline capabilities</span>
              </div>
            </div>

            {/* Platform-Specific Instructions when native prompt is unavailable/unsupported/dismissed */}
            {showInstructions && (
              <div className="rounded-erp bg-slate-50 border border-surface-border p-4 space-y-2">
                <h2 className="text-xs font-semibold text-ink uppercase tracking-wide">
                  {instructions.title}
                </h2>
                {status === 'dismissed' && (
                  <p className="text-xs text-ink-muted">
                    You dismissed the installation prompt. You can still install GMS MCD ERP anytime from your browser menu:
                  </p>
                )}
                {status === 'unavailable' && (
                  <p className="text-xs text-ink-muted">
                    Direct prompt is not currently available in this browser session. If already installed, open GMS MCD ERP from your home screen or app menu. Otherwise:
                  </p>
                )}
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-ink-muted leading-relaxed">
                  {instructions.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            <p className="text-[11px] text-center text-ink-muted leading-relaxed">
              No APK or app store download required. Installing does not clear saved browser data or drafts. An active internet connection is required for live ERP data and sync.
            </p>
          </div>
        </div>

        <p className="mt-5 text-center text-xs text-ink-muted">
          GMS Composite Knitting Industries Ltd.
        </p>
      </div>
    </main>
  )
}
