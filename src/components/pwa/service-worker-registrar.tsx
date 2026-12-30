'use client'

import * as React from 'react'
import { PwaUpdateNotification } from '@/components/pwa/pwa-update-notification'
import {
  getUpdateSnapshot,
  initPwaUpdateManager,
} from '@/lib/pwa/update-management/update-manager'
import { setPreloaderUpdateStateReader } from '@/lib/performance/smart-preloader'

/**
 * Single authoritative mount point for Phase 9 Service Worker registration
 * and Phase 15 controlled update notifications. Never triggers automatic
 * reloads, Supabase requests, or background synchronization.
 */
export function ServiceWorkerRegistrar(): React.ReactElement {
  React.useEffect(() => {
    setPreloaderUpdateStateReader(() => getUpdateSnapshot().state)
    initPwaUpdateManager()
  }, [])

  return <PwaUpdateNotification />
}
