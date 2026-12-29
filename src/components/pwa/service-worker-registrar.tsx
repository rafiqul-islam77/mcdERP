'use client'

import * as React from 'react'
import { PwaUpdateNotification } from '@/components/pwa/pwa-update-notification'
import { initPwaUpdateManager } from '@/lib/pwa/update-management/update-manager'

/**
 * Single authoritative mount point for Phase 9 Service Worker registration
 * and Phase 15 controlled update notifications. Never triggers automatic
 * reloads, Supabase requests, or background synchronization.
 */
export function ServiceWorkerRegistrar(): React.ReactElement {
  React.useEffect(() => {
    initPwaUpdateManager()
  }, [])

  return <PwaUpdateNotification />
}
