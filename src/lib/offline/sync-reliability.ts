import type { PendingSyncOperation, SyncFailureKind } from '@/types'

export const SYNC_BROADCAST_CHANNEL = 'mcd_erp_daily_entry_sync_v1'
const SYNC_LEASE_PREFIX = 'mcd_erp_sync_lease_'
const SYNC_LEASE_TTL_MS = 45_000
const MAX_BACKOFF_DELAY_MS = 300_000

export interface ClassifiedSyncError {
  kind: SyncFailureKind
  retryable: boolean
  statusForQueue: 'uncertain' | 'failed' | 'conflict'
  message: string
}

/**
 * Classifies Daily Entry synchronization errors into deterministic recovery policies.
 */
export function classifySyncError(
  errorOrMessage: unknown,
  options?: { isNetworkException?: boolean; isConflict?: boolean }
): ClassifiedSyncError {
  const message =
    errorOrMessage instanceof Error
      ? errorOrMessage.message
      : typeof errorOrMessage === 'string'
        ? errorOrMessage
        : 'Synchronization error'

  if (options?.isConflict) {
    return {
      kind: 'conflict',
      retryable: false,
      statusForQueue: 'conflict',
      message,
    }
  }

  const lower = message.toLowerCase()

  if (
    lower.includes('session expired') ||
    lower.includes('authentication required') ||
    lower.includes('not authenticated') ||
    lower.includes('jwt') ||
    lower.includes('login') ||
    /\b401\b/.test(lower)
  ) {
    return {
      kind: 'auth',
      retryable: false,
      statusForQueue: 'failed',
      message,
    }
  }

  if (
    lower.includes('unauthorized') ||
    lower.includes('permission') ||
    lower.includes('forbidden') ||
    /\b403\b/.test(lower)
  ) {
    return {
      kind: 'permission',
      retryable: false,
      statusForQueue: 'failed',
      message,
    }
  }

  if (
    lower.includes('operation_id_payload_mismatch') ||
    lower.includes('different payload') ||
    lower.includes('positive number') ||
    lower.includes('greater than zero') ||
    lower.includes('cannot be empty') ||
    lower.includes('invalid')
  ) {
    return {
      kind: 'validation',
      retryable: false,
      statusForQueue: 'failed',
      message,
    }
  }

  if (
    lower.includes('exceeds available stock') ||
    lower.includes('insufficient available stock') ||
    lower.includes('insufficient stock') ||
    lower.includes('stale_overwrite') ||
    lower.includes('modified this') ||
    lower.includes('updated this cell')
  ) {
    return {
      kind: 'conflict',
      retryable: false,
      statusForQueue: 'conflict',
      message,
    }
  }

  if (lower.includes('rate limit') || lower.includes('too many requests') || /\b429\b/.test(lower)) {
    return {
      kind: 'rate_limit',
      retryable: true,
      statusForQueue: 'failed',
      message,
    }
  }

  if (
    options?.isNetworkException ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('aborted') ||
    lower.includes('connection') ||
    lower.includes('econnreset')
  ) {
    return {
      kind: 'uncertain',
      retryable: true,
      statusForQueue: 'uncertain',
      message:
        message ||
        'Connection interrupted before confirmation. Outcome will be verified safely before retry.',
    }
  }

  return {
    kind: 'server',
    retryable: true,
    statusForQueue: 'failed',
    message,
  }
}

/**
 * Computes bounded exponential backoff with jitter so transient outages do not
 * create retry storms and recoverable operations are never abandoned permanently.
 */
export function computeRetryDelayMs(
  retryCount: number,
  kind: SyncFailureKind,
  randomFactor: number = Math.random()
): number | null {
  if (
    kind === 'auth' ||
    kind === 'permission' ||
    kind === 'validation' ||
    kind === 'conflict'
  ) {
    return null
  }

  const baseMs = kind === 'rate_limit' ? 15_000 : 5_000
  const exp = Math.min(Math.max(0, retryCount - 1), 6)
  const raw = Math.min(MAX_BACKOFF_DELAY_MS, baseMs * Math.pow(2, exp))
  const clampedRandom = Math.min(1, Math.max(0, randomFactor))
  const jitter = Math.round(raw * 0.25 * clampedRandom)
  return Math.min(MAX_BACKOFF_DELAY_MS, raw + jitter)
}

export function isFailureKindAutoRetryable(kind?: SyncFailureKind | null): boolean {
  if (!kind) return true
  return (
    kind === 'network' ||
    kind === 'uncertain' ||
    kind === 'server' ||
    kind === 'rate_limit'
  )
}

export function isOperationDueForAutoRetry(
  op: Pick<PendingSyncOperation, 'status' | 'failure_kind' | 'next_retry_at'>,
  nowMs: number = Date.now()
): boolean {
  if (op.status === 'pending') return true
  if (op.status === 'uncertain') {
    return !op.next_retry_at || nowMs >= op.next_retry_at
  }
  if (op.status === 'failed') {
    if (!isFailureKindAutoRetryable(op.failure_kind)) return false
    return !op.next_retry_at || nowMs >= op.next_retry_at
  }
  return false
}

const RUNTIME_INSTANCE_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

function getCurrentTabId(): string {
  if (typeof window === 'undefined') return 'server'
  try {
    const existing = window.sessionStorage?.getItem('mcd_erp_tab_id')
    if (existing) return existing
    const next = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    window.sessionStorage?.setItem('mcd_erp_tab_id', next)
    return next
  } catch {
    return RUNTIME_INSTANCE_ID
  }
}

/**
 * Coordinates pending queue uploads across browser tabs using both Web Locks
 * and a stale-safe localStorage lease keyed by authenticated user + sheet scope.
 * Reloaded tabs reclaim their own previous runtime lease immediately, and
 * granted Web Locks reclaim stale storage leases left by crashed runtimes.
 */
export async function runWithSyncScopeLock(
  scopeKey: string,
  fn: () => Promise<void>
): Promise<boolean> {
  if (!scopeKey) return false

  const tryWithStorageLease = async (trustedExclusiveWebLock: boolean): Promise<boolean> => {
    const leaseKey = `${SYNC_LEASE_PREFIX}${scopeKey}`
    const ownerToken = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    const tabId = getCurrentTabId()

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const now = Date.now()
        const raw = window.localStorage.getItem(leaseKey)
        if (raw) {
          const parsed = JSON.parse(raw) as {
            expiresAt?: number
            tabId?: string
            runtimeId?: string
            locksSupported?: boolean
          }
          const isSameTabReloaded =
            Boolean(parsed.tabId) &&
            parsed.tabId === tabId &&
            Boolean(parsed.runtimeId) &&
            parsed.runtimeId !== RUNTIME_INSTANCE_ID
          const webLockProvesDead =
            Boolean(parsed.locksSupported) && trustedExclusiveWebLock
          if (
            !isSameTabReloaded &&
            !webLockProvesDead &&
            typeof parsed.expiresAt === 'number' &&
            parsed.expiresAt > now
          ) {
            return false
          }
        }
        window.localStorage.setItem(
          leaseKey,
          JSON.stringify({
            ownerToken,
            tabId,
            runtimeId: RUNTIME_INSTANCE_ID,
            locksSupported: trustedExclusiveWebLock,
            expiresAt: now + SYNC_LEASE_TTL_MS,
          })
        )
      } catch {
        // Proceed when localStorage is restricted
      }
    }

    try {
      await fn()
      return true
    } finally {
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const raw = window.localStorage.getItem(leaseKey)
          if (raw) {
            const parsed = JSON.parse(raw) as { ownerToken?: string }
            if (parsed.ownerToken === ownerToken) {
              window.localStorage.removeItem(leaseKey)
            }
          }
        } catch {
          // Ignore storage errors
        }
      }
    }
  }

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
        `mcd_erp_sync_${scopeKey}`,
        { ifAvailable: true },
        async (lock) => {
          if (!lock) return
          executed = await tryWithStorageLease(true)
        }
      )
      return executed
    } catch {
      // Fallback to storage lease alone
    }
  }

  return tryWithStorageLease(false)
}

export function broadcastDailyEntrySyncComplete(userId: string, sheetKey: string): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return
  try {
    const ch = new BroadcastChannel(SYNC_BROADCAST_CHANNEL)
    ch.postMessage({ type: 'queue-synced', userId, sheetKey, ts: Date.now() })
    ch.close()
  } catch {
    // Ignore unsupported BroadcastChannel
  }
}
