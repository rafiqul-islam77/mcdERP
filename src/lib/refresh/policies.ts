import { BANGLADESH_TIMEZONE, getDhakaTodayStr } from '@/lib/date/dhaka'

/**
 * Approved Phase 3 background refresh intervals.
 * All automated intervals respect strict user requirements:
 * - Application HTTP heartbeat: 60 minutes
 * - Digital Display statistical refresh: 60 minutes
 * - Organogram: once per Asia/Dhaka business day or explicit manual refresh
 * - Dashboard analytics: strictly on-demand (no automatic background timer)
 */
export const HEARTBEAT_INTERVAL_MS = 60 * 60 * 1000
export const DIGITAL_DISPLAY_STATS_REFRESH_MS = 60 * 60 * 1000
export const ORGANOGRAM_DAILY_CHECK_INTERVAL_MS = 60 * 1000

const HEARTBEAT_STORAGE_PREFIX = 'mcd_erp_heartbeat_meta_'
export const HEARTBEAT_BROADCAST_CHANNEL = 'mcd_erp_heartbeat_v1'
const HEARTBEAT_CLOCK_SKEW_TOLERANCE_MS = 5_000

export interface HeartbeatCoordinationMeta {
  lastBeatAt: number
  authHalted: boolean
}

export interface HeartbeatBroadcastMessage {
  userId: string
  type: 'beat' | 'auth_halted' | 'auth_resumed'
  ts: number
}

/**
 * Evaluates whether an hourly refresh window has elapsed.
 */
export function isHourlyRefreshDue(
  lastRefreshedAtMs: number | null | undefined,
  nowMs: number = Date.now(),
  intervalMs: number = DIGITAL_DISPLAY_STATS_REFRESH_MS
): boolean {
  if (!lastRefreshedAtMs || !Number.isFinite(lastRefreshedAtMs) || lastRefreshedAtMs <= 0) {
    return true
  }
  return nowMs - lastRefreshedAtMs >= intervalMs
}

/**
 * Evaluates whether Organogram data should be refreshed based on the
 * authoritative Asia/Dhaka business date rather than client timezone.
 */
export function isOrganogramDailyRefreshDue(
  cachedBusinessDate: string | null | undefined,
  referenceDate: Date = new Date()
): boolean {
  if (!cachedBusinessDate) {
    return true
  }
  return cachedBusinessDate.trim() !== getDhakaTodayStr(referenceDate)
}

/**
 * Formats an ISO timestamp, epoch ms, or Date in Asia/Dhaka operational format.
 */
export function formatDhakaDateTimeLabel(
  value: string | number | Date | null | undefined
): string {
  if (value === null || value === undefined || value === '') {
    return 'Not loaded yet'
  }
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return 'Not loaded yet'
  }

  return new Intl.DateTimeFormat('en-GB', {
    timeZone: BANGLADESH_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}

/**
 * Builds the per-user localStorage key for cross-tab heartbeat coordination.
 */
export function getHeartbeatStorageKey(userId: string): string {
  return `${HEARTBEAT_STORAGE_PREFIX}${userId}`
}

export function readHeartbeatMeta(userId: string): HeartbeatCoordinationMeta {
  if (!userId || typeof window === 'undefined') {
    return { lastBeatAt: 0, authHalted: false }
  }
  try {
    const raw = window.localStorage.getItem(getHeartbeatStorageKey(userId))
    if (!raw) {
      return { lastBeatAt: 0, authHalted: false }
    }
    const parsed = JSON.parse(raw) as Partial<HeartbeatCoordinationMeta>
    return {
      lastBeatAt:
        typeof parsed.lastBeatAt === 'number' && Number.isFinite(parsed.lastBeatAt)
          ? parsed.lastBeatAt
          : 0,
      authHalted: Boolean(parsed.authHalted),
    }
  } catch {
    return { lastBeatAt: 0, authHalted: false }
  }
}

export function writeHeartbeatMeta(
  userId: string,
  meta: HeartbeatCoordinationMeta
): void {
  if (!userId || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(getHeartbeatStorageKey(userId), JSON.stringify(meta))
  } catch {
    // Ignore storage quota or private browsing write failures
  }
}

export function clearHeartbeatMeta(userId: string): void {
  if (!userId || typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(getHeartbeatStorageKey(userId))
  } catch {
    // Ignore storage errors
  }
}

/**
 * Returns true if the current authenticated user is due for an HTTP heartbeat,
 * coordinating across open same-origin tabs for the same user without sharing
 * state across different authenticated accounts.
 */
export function isCoordinatedHeartbeatDue(
  userId: string,
  nowMs: number = Date.now(),
  intervalMs: number = HEARTBEAT_INTERVAL_MS
): boolean {
  if (!userId) return false
  const meta = readHeartbeatMeta(userId)
  if (meta.authHalted) {
    return false
  }
  if (!meta.lastBeatAt) {
    return true
  }
  return nowMs - meta.lastBeatAt >= Math.max(0, intervalMs - HEARTBEAT_CLOCK_SKEW_TOLERANCE_MS)
}

/**
 * Runs a heartbeat attempt inside a non-blocking per-user Web Lock when supported
 * so simultaneous tabs do not issue duplicate concurrent POST /api/auth/heartbeat calls.
 */
export async function runWithUserHeartbeatLock(
  userId: string,
  fn: () => Promise<void>
): Promise<boolean> {
  if (!userId) return false
  const locks =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          locks?: {
            request: (
              name: string,
              options: { ifAvailable?: boolean },
              cb: (lock: unknown) => Promise<void> | void
            ) => Promise<void>
          }
        }).locks
      : undefined

  if (locks && typeof locks.request === 'function') {
    let executed = false
    try {
      await locks.request(
        `mcd_erp_hb_${userId}`,
        { ifAvailable: true },
        async (lock) => {
          if (!lock) return
          executed = true
          await fn()
        }
      )
      return executed
    } catch {
      // Fallback to direct execution if Web Locks throws in restricted contexts
    }
  }

  await fn()
  return true
}

/**
 * Inspects a fetch Response with redirect:'manual' to detect session expiry
 * (e.g. Next.js middleware 307 redirect to /login, 401/403 status, or HTML payload)
 * instead of silently treating redirected HTML as a successful heartbeat.
 */
export function isHeartbeatAuthFailureResponse(response: {
  type?: ResponseType
  status: number
  redirected?: boolean
  headers?: { get: (name: string) => string | null }
}): boolean {
  if (response.type === 'opaqueredirect' || response.redirected) {
    return true
  }
  if (response.status >= 300 && response.status < 400) {
    return true
  }
  if (response.status === 401 || response.status === 403) {
    return true
  }
  const contentType = response.headers?.get('content-type')?.toLowerCase() ?? ''
  if (contentType && !contentType.includes('application/json')) {
    return true
  }
  return false
}

export function broadcastHeartbeatState(message: HeartbeatBroadcastMessage): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return
  }
  try {
    const channel = new BroadcastChannel(HEARTBEAT_BROADCAST_CHANNEL)
    channel.postMessage(message)
    channel.close()
  } catch {
    // Ignore unsupported or closed BroadcastChannel
  }
}

export interface HeartbeatAttemptResult {
  status: 'sent' | 'skipped_offline' | 'skipped_in_flight' | 'skipped_deduped' | 'skipped_halted' | 'auth_failed' | 'network_error'
}

/**
 * Executes a single coordinated, redirect-safe application heartbeat for a specific user.
 * Halts retries on auth redirects/401/403/HTML responses instead of looping.
 */
export async function performApplicationHeartbeat(options: {
  userId: string
  fetchFn?: typeof fetch
  nowMs?: () => number
  intervalMs?: number
  isOnline?: () => boolean
  inFlightRef?: { current: boolean }
  authHaltedRef?: { current: boolean }
  onAuthHalted?: () => void
}): Promise<HeartbeatAttemptResult> {
  const {
    userId,
    fetchFn = fetch,
    nowMs = () => Date.now(),
    intervalMs = HEARTBEAT_INTERVAL_MS,
    isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    inFlightRef,
    authHaltedRef,
    onAuthHalted,
  } = options

  if (!userId || authHaltedRef?.current) {
    return { status: 'skipped_halted' }
  }

  if (!isOnline()) {
    return { status: 'skipped_offline' }
  }

  if (inFlightRef?.current) {
    return { status: 'skipped_in_flight' }
  }

  const timestamp = nowMs()
  if (!isCoordinatedHeartbeatDue(userId, timestamp, intervalMs)) {
    return { status: 'skipped_deduped' }
  }

  let outcome: HeartbeatAttemptResult = { status: 'skipped_deduped' }

  const lockAcquired = await runWithUserHeartbeatLock(userId, async () => {
    const lockedNow = nowMs()
    if (!isCoordinatedHeartbeatDue(userId, lockedNow, intervalMs)) {
      outcome = { status: 'skipped_deduped' }
      return
    }
    if (inFlightRef) inFlightRef.current = true
    try {
      const response = await fetchFn('/api/auth/heartbeat', {
        method: 'POST',
        redirect: 'manual',
        headers: {
          Accept: 'application/json',
        },
      })

      if (isHeartbeatAuthFailureResponse(response) || !response.ok) {
        if (isHeartbeatAuthFailureResponse(response)) {
          if (authHaltedRef) authHaltedRef.current = true
          writeHeartbeatMeta(userId, {
            lastBeatAt: readHeartbeatMeta(userId).lastBeatAt,
            authHalted: true,
          })
          broadcastHeartbeatState({ userId, type: 'auth_halted', ts: lockedNow })
          onAuthHalted?.()
          outcome = { status: 'auth_failed' }
          return
        }
        outcome = { status: 'network_error' }
        return
      }

      writeHeartbeatMeta(userId, { lastBeatAt: lockedNow, authHalted: false })
      broadcastHeartbeatState({ userId, type: 'beat', ts: lockedNow })
      outcome = { status: 'sent' }
    } catch {
      outcome = { status: 'network_error' }
    } finally {
      if (inFlightRef) inFlightRef.current = false
    }
  })

  if (!lockAcquired) {
    return { status: 'skipped_deduped' }
  }

  return outcome
}
