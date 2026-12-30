'use client'

/**
 * Post-Phase 16 — Smart Idle Static-Resource Preloader
 *
 * Strictly warms ONLY current-build, client-side dynamic JS module chunks via
 * lazy `import()` factories during browser idle time.
 *
 * Security & Performance Guarantees:
 * - ZERO `router.prefetch()` calls (preserves Phase 2 sidebar prefetch disabling)
 * - ZERO Next.js RSC / Flight payload requests
 * - ZERO Server Actions or API calls
 * - ZERO Supabase auth/REST/RPC/Realtime requests
 * - ZERO business data preloading
 * - Strictly respects `navigator.onLine`, `document.visibilityState`,
 *   `saveData`, `effectiveType`, `deviceMemory`, and Phase 15 update state
 * - Scoped to `NEXT_PUBLIC_APP_BUILD_ID` so stale build chunks are never mixed
 * - Max concurrency 1, one-shot per key, zero retry loops on failure
 */

export type PreloadPriority = 1 | 2 | 3

export interface SmartPreloadTask {
  key: string
  priority: PreloadPriority
  load: () => Promise<unknown>
}

export interface NetworkConnectionLike {
  saveData?: boolean
  effectiveType?: string
}

export interface PreloadEnvironment {
  online: boolean
  visible: boolean
  saveData: boolean
  effectiveType: string | null
  deviceMemoryGb: number | null
  updateState: string | null
}

const SLOW_EFFECTIVE_TYPES = new Set(['slow-2g', '2g', '3g'])
const UNSAFE_UPDATE_STATES = new Set(['update_available', 'deferred_unsafe', 'activating'])

const warmedKeysByBuild = new Map<string, Set<string>>()
const queuedKeys = new Set<string>()
let queue: SmartPreloadTask[] = []
let running = false
let idleHandle: number | null = null
let timerHandle: ReturnType<typeof setTimeout> | null = null
let lifecycleBound = false

let updateStateReader: (() => string | null) | null = null

export function setPreloaderUpdateStateReader(reader: (() => string | null) | null): void {
  updateStateReader = reader
}

function getBuildId(): string {
  return (process.env.NEXT_PUBLIC_APP_BUILD_ID || '1.0.0').trim() || '1.0.0'
}

function getWarmedSet(buildId: string): Set<string> {
  let set = warmedKeysByBuild.get(buildId)
  if (!set) {
    // Drop previous build entries immediately so cross-version keys never linger
    warmedKeysByBuild.clear()
    set = new Set<string>()
    warmedKeysByBuild.set(buildId, set)
  }
  return set
}

export function readBrowserPreloadEnvironment(): PreloadEnvironment {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & {
    connection?: NetworkConnectionLike
    mozConnection?: NetworkConnectionLike
    webkitConnection?: NetworkConnectionLike
    deviceMemory?: number
  }) : null

  const conn = nav?.connection || nav?.mozConnection || nav?.webkitConnection || null
  const online = nav ? nav.onLine !== false : true
  const visible = typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  const saveData = Boolean(conn?.saveData)
  const effectiveType = typeof conn?.effectiveType === 'string' ? conn.effectiveType.toLowerCase() : null
  const deviceMemoryGb = typeof nav?.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
    ? nav.deviceMemory
    : null

  let updateState: string | null = null
  if (updateStateReader) {
    try {
      updateState = updateStateReader()
    } catch {
      updateState = null
    }
  }

  return {
    online,
    visible,
    saveData,
    effectiveType,
    deviceMemoryGb,
    updateState,
  }
}

/**
 * Pure eligibility predicate (exported for deterministic testing).
 * Conservative defaults: blocks offline, hidden tabs, Save-Data, slow-2g/2g/3g,
 * low-memory devices (<= 2 GB), and active/waiting Phase 15 PWA updates.
 */
export function isPreloadEligible(env: PreloadEnvironment): boolean {
  if (!env.online) return false
  if (!env.visible) return false
  if (env.saveData) return false
  if (env.effectiveType && SLOW_EFFECTIVE_TYPES.has(env.effectiveType)) return false
  if (env.deviceMemoryGb !== null && env.deviceMemoryGb <= 2) return false
  if (env.updateState && UNSAFE_UPDATE_STATES.has(env.updateState)) return false
  return true
}

function clearScheduledHandles(): void {
  if (idleHandle !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
    try {
      window.cancelIdleCallback(idleHandle)
    } catch {
      // Ignore cancel errors
    }
    idleHandle = null
  }
  if (timerHandle !== null) {
    clearTimeout(timerHandle)
    timerHandle = null
  }
}

function scheduleNextDrain(delayMs = 1500): void {
  if (running || queue.length === 0 || idleHandle !== null || timerHandle !== null) return
  if (typeof window === 'undefined') return

  const invoke = () => {
    idleHandle = null
    timerHandle = null
    void drainNext()
  }

  timerHandle = setTimeout(() => {
    timerHandle = null
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleHandle = window.requestIdleCallback(invoke, { timeout: 3000 })
    } else {
      invoke()
    }
  }, delayMs)
}

async function drainNext(): Promise<void> {
  if (running || queue.length === 0) return

  const env = readBrowserPreloadEnvironment()
  if (!isPreloadEligible(env)) {
    // Pause safely without spinning or retrying aggressively
    queue = []
    queuedKeys.clear()
    return
  }

  const next = queue.shift()
  if (!next) return
  queuedKeys.delete(next.key)

  const warmed = getWarmedSet(getBuildId())
  if (warmed.has(next.key)) {
    scheduleNextDrain(150)
    return
  }

  // Mark as attempted BEFORE running so transient errors never cause retry loops
  warmed.add(next.key)
  running = true
  try {
    await next.load()
  } catch {
    // Non-fatal: dynamic import will run naturally on user interaction
  } finally {
    running = false
  }

  if (queue.length > 0 && isPreloadEligible(readBrowserPreloadEnvironment())) {
    scheduleNextDrain(400)
  }
}

function bindLifecycleSafeguards(): void {
  if (lifecycleBound || typeof window === 'undefined') return
  lifecycleBound = true

  window.addEventListener('offline', () => {
    cancelSmartPreloader()
  })

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') {
        cancelSmartPreloader()
      }
    })
  }
}

/**
 * Enqueues one or more safe client dynamic-import warmup tasks ordered by
 * priority (1 = highest). Never runs immediately during startup or if the
 * browser environment is constrained.
 */
export function scheduleSmartPreload(
  tasks: SmartPreloadTask[],
  options?: { initialDelayMs?: number }
): () => void {
  if (typeof window === 'undefined' || tasks.length === 0) {
    return () => {}
  }

  bindLifecycleSafeguards()

  const env = readBrowserPreloadEnvironment()
  if (!isPreloadEligible(env)) {
    return () => {}
  }

  const warmed = getWarmedSet(getBuildId())
  const addedKeys: string[] = []

  for (const task of tasks) {
    if (!task.key || warmed.has(task.key) || queuedKeys.has(task.key)) continue
    queuedKeys.add(task.key)
    queue.push(task)
    addedKeys.push(task.key)
  }

  if (addedKeys.length === 0) {
    return () => {}
  }

  queue.sort((a, b) => a.priority - b.priority)
  scheduleNextDrain(options?.initialDelayMs ?? 1500)

  return () => {
    const removeSet = new Set(addedKeys)
    queue = queue.filter((t) => {
      if (removeSet.has(t.key)) {
        queuedKeys.delete(t.key)
        return false
      }
      return true
    })
    if (queue.length === 0) {
      clearScheduledHandles()
    }
  }
}

/**
 * Cancels pending idle preload tasks (e.g. on logout, offline, or tab hidden).
 */
export function cancelSmartPreloader(): void {
  clearScheduledHandles()
  queue = []
  queuedKeys.clear()
}

export function resetSmartPreloaderForTests(): void {
  cancelSmartPreloader()
  warmedKeysByBuild.clear()
  updateStateReader = null
  running = false
}

export function getSmartPreloaderState(): {
  queuedCount: number
  running: boolean
  warmedCount: number
} {
  const warmed = getWarmedSet(getBuildId())
  return {
    queuedCount: queue.length,
    running,
    warmedCount: warmed.size,
  }
}
