import type { createAuditLog } from '@/lib/audit'
import { PROFILE_PICTURE_BUCKET } from './validation'

type StorageBucketLike = {
  remove: (paths: string[]) => Promise<{ error: { message?: string } | null }>
  list?: (
    path?: string,
    options?: { limit?: number }
  ) => Promise<{
    data: Array<{ name: string; created_at?: string | null; updated_at?: string | null }> | null
    error: { message?: string } | null
  }>
}

type AdminClientLike = {
  storage: {
    from: (bucket: string) => StorageBucketLike
  }
}

const ORPHAN_GRACE_AGE_MS = 10 * 60 * 1000 // 10 minutes so active concurrent staging uploads are untouched

export interface AvatarCleanupResult {
  removed: string[]
  failed: Array<{ path: string; error: string }>
}

/**
 * Safely deletes obsolete original and thumbnail storage objects for an employee.
 * Also performs an optional stale-orphan sweep (>10 min unreferenced objects in user's folder)
 * unless active paths match `keepPaths`. Never silently ignores storage deletion failures.
 */
export async function cleanupEmployeeAvatarObjects(params: {
  admin: AdminClientLike
  userId: string
  explicitPaths: Array<string | null | undefined>
  keepPaths?: Array<string | null | undefined>
  sweepAllInFolder?: boolean
  actorUserId?: string
  auditLogger?: typeof createAuditLog
}): Promise<AvatarCleanupResult> {
  const {
    admin,
    userId,
    explicitPaths,
    keepPaths = [],
    sweepAllInFolder = false,
    actorUserId,
    auditLogger,
  } = params

  const keepSet = new Set(keepPaths.filter((p): p is string => Boolean(p)))
  const toDeleteSet = new Set(
    explicitPaths.filter((p): p is string => Boolean(p) && !keepSet.has(p as string))
  )

  const bucket = admin.storage.from(PROFILE_PICTURE_BUCKET)

  // Optional stale orphan recovery sweep when storage list() is supported
  if (typeof bucket.list === 'function') {
    try {
      const { data: items } = await bucket.list(userId, { limit: 100 })
      const now = Date.now()
      for (const item of items || []) {
        if (!item?.name) continue
        const fullPath = `${userId}/${item.name}`
        if (keepSet.has(fullPath) || toDeleteSet.has(fullPath)) continue

        if (sweepAllInFolder) {
          toDeleteSet.add(fullPath)
          continue
        }

        const stamp = item.updated_at || item.created_at
        const createdMs = stamp ? Date.parse(stamp) : 0
        if (!createdMs || now - createdMs > ORPHAN_GRACE_AGE_MS) {
          toDeleteSet.add(fullPath)
        }
      }
    } catch (listErr) {
      console.warn('[avatar-cleanup] Non-fatal storage list sweep warning:', listErr)
    }
  }

  const pathsToRemove = Array.from(toDeleteSet)
  if (pathsToRemove.length === 0) {
    return { removed: [], failed: [] }
  }

  const removed: string[] = []
  const failed: Array<{ path: string; error: string }> = []

  try {
    const { error: removeErr } = await bucket.remove(pathsToRemove)
    if (removeErr) {
      // Retry individually to isolate surviving objects vs actual failures
      for (const singlePath of pathsToRemove) {
        const { error: singleErr } = await bucket.remove([singlePath])
        if (singleErr) {
          failed.push({ path: singlePath, error: singleErr.message || 'Storage delete failed' })
        } else {
          removed.push(singlePath)
        }
      }
    } else {
      removed.push(...pathsToRemove)
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unexpected storage deletion error'
    for (const p of pathsToRemove) {
      failed.push({ path: p, error: msg })
    }
  }

  if (failed.length > 0) {
    console.warn('[avatar-cleanup] Failed to remove obsolete avatar object(s):', failed)
    if (auditLogger && actorUserId) {
      try {
        await auditLogger({
          eventType: 'PROFILE_PICTURE_REMOVED',
          actorUserId,
          targetUserId: userId,
          entityType: 'profile_storage_cleanup',
          entityId: userId,
          metadata: {
            cleanup_status: 'failed_retry_pending',
            bucket: PROFILE_PICTURE_BUCKET,
            failed_paths: failed,
            removed_paths: removed,
          },
        })
      } catch (auditErr) {
        console.warn('[avatar-cleanup] Audit warning:', auditErr)
      }
    }
  }

  return { removed, failed }
}
