'use client'

import * as React from 'react'

let registrationAttempted = false

function isLocalhostHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]'
  )
}

/**
 * Registers the minimal Phase 9 Service Worker once per browser page load.
 * Never triggers reloads, Supabase requests, or background synchronization.
 */
export function ServiceWorkerRegistrar(): null {
  React.useEffect(() => {
    if (registrationAttempted) return
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return
    if (!window.isSecureContext && !isLocalhostHostname(window.location.hostname)) return

    registrationAttempted = true

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch((err) => {
          // Non-fatal: ERP remains fully functional without Service Worker
          if (process.env.NODE_ENV !== 'production') {
            console.warn('[PWA] Service Worker registration skipped:', err)
          }
        })
    }

    if (document.readyState === 'complete') {
      register()
    } else {
      window.addEventListener('load', register, { once: true })
      return () => {
        window.removeEventListener('load', register)
      }
    }
  }, [])

  return null
}
