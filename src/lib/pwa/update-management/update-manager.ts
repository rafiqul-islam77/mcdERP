'use client'

import { createUpdateCoordinator } from './update-coordination'
import { evaluateLocalUpdateSafety } from './update-safety'
import type { UpdateSnapshot } from './types'

const DISMISSED_VERSION_KEY = 'gms_mcd_erp_dismissed_sw_version'
const CONTROLLER_CHANGE_TIMEOUT_MS = 8000

type Listener = (snapshot: UpdateSnapshot) => void

export function getAppBuildId(): string {
  return (process.env.NEXT_PUBLIC_APP_BUILD_ID || '1.0.0').trim() || '1.0.0'
}

export function buildServiceWorkerUrl(version = getAppBuildId()): string {
  return `/sw.js?v=${encodeURIComponent(version)}`
}

function isLocalhostHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]'
  )
}

function readVersionFromScriptUrl(scriptURL?: string | null): string | null {
  if (!scriptURL) return null
  try {
    const parsed = new URL(scriptURL, window.location.origin)
    return parsed.searchParams.get('v')
  } catch {
    return null
  }
}

function querySwMessage<T>(
  worker: ServiceWorker | null | undefined,
  message: Record<string, unknown>,
  timeoutMs = 1500
): Promise<T | null> {
  if (!worker || typeof MessageChannel === 'undefined') {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    const ch = new MessageChannel()
    const timer = window.setTimeout(() => {
      try {
        ch.port1.close()
        ch.port2.close()
      } catch {
        // Ignore close errors
      }
      resolve(null)
    }, timeoutMs)

    ch.port1.onmessage = (event) => {
      window.clearTimeout(timer)
      try {
        ch.port1.close()
        ch.port2.close()
      } catch {
        // Ignore close errors
      }
      resolve(event.data as T)
    }

    try {
      worker.postMessage(message, [ch.port2])
    } catch {
      window.clearTimeout(timer)
      resolve(null)
    }
  })
}

function getDismissedVersion(): string | null {
  try {
    return typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(DISMISSED_VERSION_KEY)
      : null
  } catch {
    return null
  }
}

function setDismissedVersion(version: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(DISMISSED_VERSION_KEY, version)
    }
  } catch {
    // Non-fatal
  }
}

const tabSenderId = `tab-${Math.random().toString(36).slice(2, 10)}-${Date.now()}`

let initialized = false
let registrationRef: ServiceWorkerRegistration | null = null
let coordinatorRef: ReturnType<typeof createUpdateCoordinator> | null = null
let approvedReload = false
let reloadTriggered = false
let controllerChangeTimer: number | null = null

let snapshot: UpdateSnapshot = {
  state: 'idle',
  currentVersion: getAppBuildId(),
  availableVersion: null,
  dismissed: false,
  reasons: [],
  errorMessage: null,
  lastCheckedAt: null,
}

const listeners = new Set<Listener>()

function emit(patch: Partial<UpdateSnapshot>): void {
  snapshot = { ...snapshot, ...patch }
  for (const listener of listeners) {
    listener(snapshot)
  }
}

export function subscribeUpdateSnapshot(listener: Listener): () => void {
  listeners.add(listener)
  listener(snapshot)
  return () => {
    listeners.delete(listener)
  }
}

export function getUpdateSnapshot(): UpdateSnapshot {
  return snapshot
}

function inspectWaitingWorker(reg: ServiceWorkerRegistration): void {
  const waiting = reg.waiting
  if (!waiting) return

  const waitingVersion =
    readVersionFromScriptUrl(waiting.scriptURL) || `waiting-${getAppBuildId()}`
  const activeVersion = readVersionFromScriptUrl(reg.active?.scriptURL)

  // Suppress false notifications if waiting script has the exact same version ID
  if (activeVersion && waitingVersion === activeVersion) {
    return
  }

  const dismissed = getDismissedVersion() === waitingVersion
  emit({
    state: 'update_available',
    availableVersion: waitingVersion,
    dismissed,
    errorMessage: null,
  })
}

function attachRegistrationListeners(reg: ServiceWorkerRegistration): void {
  reg.addEventListener('updatefound', () => {
    const installing = reg.installing
    if (!installing) return
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        inspectWaitingWorker(reg)
      }
    })
  })
}

/**
 * Single authoritative initialization point for Phase 9 SW registration and
 * Phase 15 controlled update detection. Safe to call multiple times.
 */
export function initPwaUpdateManager(): void {
  if (initialized) return
  if (typeof window === 'undefined') return
  if (!('serviceWorker' in navigator)) {
    emit({ state: 'unsupported' })
    return
  }
  if (!window.isSecureContext && !isLocalhostHostname(window.location.hostname)) {
    emit({ state: 'unsupported' })
    return
  }

  initialized = true

  coordinatorRef = createUpdateCoordinator({
    senderId: tabSenderId,
    checkLocalSafety: async () => {
      const res = await evaluateLocalUpdateSafety()
      return { safe: res.safe, reasons: res.reasons }
    },
    getTotalClientCount: async () => {
      const target = navigator.serviceWorker.controller || registrationRef?.active || registrationRef?.waiting
      if (!target) return 1
      const reply = await querySwMessage<{ type: string; count: number | null }>(target, {
        type: 'GET_CLIENT_COUNT',
      })
      return typeof reply?.count === 'number' ? reply.count : null
    },
    onRemoteUpdateActivating: (version) => {
      if (!approvedReload) {
        emit({
          state: 'updated_other_tab',
          availableVersion: version,
          dismissed: false,
          reasons: [],
        })
      }
    },
  })

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (controllerChangeTimer !== null) {
      window.clearTimeout(controllerChangeTimer)
      controllerChangeTimer = null
    }

    // Never reload unrelated tabs automatically
    if (!approvedReload || reloadTriggered) {
      emit({
        state: 'updated_other_tab',
        dismissed: false,
        reasons: [],
      })
      return
    }

    // Final synchronous check before reloading the approving tab
    void (async () => {
      const safety = await evaluateLocalUpdateSafety()
      if (!safety.safe) {
        approvedReload = false
        emit({
          state: 'deferred_unsafe',
          reasons: safety.reasons,
          dismissed: false,
        })
        return
      }
      reloadTriggered = true
      window.location.reload()
    })()
  })

  const register = () => {
    navigator.serviceWorker
      .register(buildServiceWorkerUrl(), { scope: '/', updateViaCache: 'none' })
      .then((reg) => {
        registrationRef = reg
        attachRegistrationListeners(reg)
        if (reg.waiting && navigator.serviceWorker.controller) {
          inspectWaitingWorker(reg)
        }
      })
      .catch((err) => {
        if (process.env.NODE_ENV !== 'production') {
          console.warn('[PWA] Service Worker registration skipped:', err)
        }
      })
  }

  if (document.readyState === 'complete') {
    register()
  } else {
    window.addEventListener('load', register, { once: true })
  }
}

/**
 * Explicitly user-initiated update check (`Check for Updates` button).
 * Zero background polling or Supabase calls.
 */
export async function checkForPwaUpdates(): Promise<UpdateSnapshot> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    emit({ state: 'unsupported', lastCheckedAt: Date.now() })
    return snapshot
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emit({
      state: 'error',
      errorMessage: 'You are currently offline. Connect to the internet to check for updates.',
      lastCheckedAt: Date.now(),
    })
    return snapshot
  }

  emit({ state: 'checking', errorMessage: null })

  try {
    const reg =
      registrationRef ||
      (await navigator.serviceWorker.getRegistration('/')) ||
      null
    if (!reg) {
      emit({
        state: 'up_to_date',
        lastCheckedAt: Date.now(),
        errorMessage: null,
      })
      return snapshot
    }

    registrationRef = reg
    await reg.update()

    if (reg.waiting && navigator.serviceWorker.controller) {
      inspectWaitingWorker(reg)
      emit({ lastCheckedAt: Date.now() })
      return snapshot
    }

    if (reg.installing) {
      emit({
        state: 'checking',
        lastCheckedAt: Date.now(),
      })
      return snapshot
    }

    emit({
      state: 'up_to_date',
      availableVersion: null,
      errorMessage: null,
      lastCheckedAt: Date.now(),
    })
    return snapshot
  } catch {
    emit({
      state: 'error',
      errorMessage: 'Unable to check for updates right now. Please try again later.',
      lastCheckedAt: Date.now(),
    })
    return snapshot
  }
}

export function dismissPwaUpdate(): void {
  if (snapshot.availableVersion) {
    setDismissedVersion(snapshot.availableVersion)
  }
  emit({ dismissed: true })
}

/**
 * Controlled update activation:
 * 1. Verifies local Daily Entry queue, drafts, active editors & PDF Worker safety.
 * 2. Coordinates with all open same-origin tabs (fails closed if busy/unresponsive).
 * 3. Re-checks local safety synchronously before sending `{ type: 'SKIP_WAITING', approved: true }`.
 */
export async function applySafePwaUpdate(): Promise<{ ok: boolean; reasons?: string[] }> {
  if (snapshot.state === 'activating') {
    return { ok: false, reasons: ['Update is already in progress.'] }
  }

  // Case: another tab already activated the new version — just safely reload this tab
  if (snapshot.state === 'updated_other_tab') {
    const safety = await evaluateLocalUpdateSafety()
    if (!safety.safe) {
      emit({
        state: 'deferred_unsafe',
        reasons: safety.reasons,
        dismissed: false,
      })
      return { ok: false, reasons: safety.reasons }
    }
    if (!reloadTriggered) {
      reloadTriggered = true
      window.location.reload()
    }
    return { ok: true }
  }

  const reg =
    registrationRef ||
    (typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      ? await navigator.serviceWorker.getRegistration('/')
      : null)
  const waiting = reg?.waiting

  if (!waiting) {
    emit({
      state: 'error',
      errorMessage: 'No waiting update was found. The app may already be updated.',
      dismissed: false,
    })
    return { ok: false, reasons: ['Waiting update unavailable.'] }
  }

  // 1. Local safety check
  const localSafety = await evaluateLocalUpdateSafety()
  if (!localSafety.safe) {
    emit({
      state: 'deferred_unsafe',
      reasons: localSafety.reasons,
      dismissed: false,
    })
    return { ok: false, reasons: localSafety.reasons }
  }

  // 2. Multi-tab safety coordination
  if (coordinatorRef) {
    const multiTab = await coordinatorRef.verifyOtherTabsSafe()
    if (multiTab.status === 'blocked' || multiTab.status === 'unresponsive' || multiTab.status === 'unknown') {
      emit({
        state: 'deferred_unsafe',
        reasons: multiTab.reasons,
        dismissed: false,
      })
      return { ok: false, reasons: multiTab.reasons }
    }
  }

  // 3. Re-check local safety immediately prior to activation to reduce TOCTOU risk
  const finalSafety = await evaluateLocalUpdateSafety()
  if (!finalSafety.safe) {
    emit({
      state: 'deferred_unsafe',
      reasons: finalSafety.reasons,
      dismissed: false,
    })
    return { ok: false, reasons: finalSafety.reasons }
  }

  // 4. Approve activation & send strictly validated SKIP_WAITING message
  approvedReload = true
  emit({ state: 'activating', reasons: [], errorMessage: null })
  coordinatorRef?.notifyActivating(snapshot.availableVersion || getAppBuildId())

  try {
    waiting.postMessage({ type: 'SKIP_WAITING', approved: true })
  } catch {
    approvedReload = false
    emit({
      state: 'error',
      errorMessage: 'Unable to activate the update right now. Your work is safe.',
      dismissed: false,
    })
    return { ok: false, reasons: ['Failed to message waiting Service Worker.'] }
  }

  controllerChangeTimer = window.setTimeout(() => {
    controllerChangeTimer = null
    if (!reloadTriggered) {
      approvedReload = false
      emit({
        state: 'error',
        errorMessage: 'Update activation timed out. You can continue working safely.',
        dismissed: false,
      })
    }
  }, CONTROLLER_CHANGE_TIMEOUT_MS)

  return { ok: true }
}
