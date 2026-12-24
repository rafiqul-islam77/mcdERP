import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { revalidatePath } from 'next/cache'
import { getActiveApiActor } from '@/lib/auth'
import { hasPermission } from '@/lib/permissions'
import { PERMISSIONS } from '@/lib/permissions/keys'
import { getAdminClient } from '@/lib/supabase/admin'
import { createAuditLog } from '@/lib/audit'
import {
  ALLOWED_PROFILE_PICTURE_MIME_TYPES,
  MAX_PROFILE_PICTURE_BYTES,
  MAX_THUMBNAIL_BYTES,
  PROFILE_PICTURE_BUCKET,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  getExtensionForMime,
  inspectAndValidateImageBuffer,
  validateAvatarFileMetadata,
  validateThumbnailFileMetadata,
} from '@/lib/profile-picture/validation'
import { cleanupEmployeeAvatarObjects } from '@/lib/profile-picture/storage-cleanup'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

interface TargetProfileRow {
  id: string
  employee_id: string
  name: string
  avatar_path: string | null
  avatar_thumbnail_path?: string | null
  deleted_at: string | null
  account_state?: string | null
  updated_at?: string | null
}

function inferContentTypeFromPath(storagePath: string): string {
  const ext = storagePath.split('.').pop()?.toLowerCase()
  if (ext === 'png') return 'image/png'
  if (ext === 'webp') return 'image/webp'
  return 'image/jpeg'
}

function isMissingColumnError(
  error: { code?: string; message?: string } | null | undefined,
  columnName?: string
): boolean {
  if (!error) return false
  if (columnName && error.message?.includes(columnName)) return true
  return (
    error.code === '42703' ||
    Boolean(error.message?.includes('avatar_path')) ||
    Boolean(error.message?.includes('avatar_thumbnail_path')) ||
    Boolean(error.message?.includes('deleted_at'))
  )
}

function isSafeUserObjectPath(userId: string, storagePath: unknown, prefix: string): storagePath is string {
  if (typeof storagePath !== 'string') return false
  const trimmed = storagePath.trim()
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\')) return false
  return trimmed.startsWith(`${userId}/${prefix}`) && !trimmed.slice(userId.length + 1).includes('/')
}

async function ensureBucketCapacity(admin: ReturnType<typeof getAdminClient>) {
  try {
    const storageApi = admin.storage as unknown as {
      getBucket?: (id: string) => Promise<{ data?: { file_size_limit?: number | null } | null }>
      updateBucket?: (
        id: string,
        opts: { public: boolean; fileSizeLimit: number; allowedMimeTypes: string[] }
      ) => Promise<unknown>
    }

    if (typeof storageApi.getBucket === 'function' && typeof storageApi.updateBucket === 'function') {
      const { data: bucketInfo } = await storageApi.getBucket(PROFILE_PICTURE_BUCKET)
      const currentLimit = bucketInfo?.file_size_limit ?? 0
      if (currentLimit > 0 && currentLimit < MAX_PROFILE_PICTURE_BYTES) {
        await storageApi.updateBucket(PROFILE_PICTURE_BUCKET, {
          public: false,
          fileSizeLimit: MAX_PROFILE_PICTURE_BYTES,
          allowedMimeTypes: [...ALLOWED_PROFILE_PICTURE_MIME_TYPES],
        })
      }
    }
  } catch (err) {
    console.warn('[avatar] Non-fatal storage bucket check warning:', err)
  }
}

async function fetchTargetProfile(admin: ReturnType<typeof getAdminClient>, targetUserId: string) {
  const res = await admin
    .from('profiles')
    .select(
      'id, employee_id, name, avatar_path, avatar_thumbnail_path, deleted_at, account_state, updated_at'
    )
    .eq('id', targetUserId)
    .maybeSingle()

  if (!res.error) {
    return {
      profile: (res.data ?? null) as TargetProfileRow | null,
      hasThumbnailColumn: true,
      error: null,
    }
  }

  // Graceful fallback when database has not yet applied 20261214000000_profile_picture_dual_image.sql
  if (res.error.code === '42703' || res.error.message?.includes('avatar_thumbnail_path')) {
    const legacyRes = await admin
      .from('profiles')
      .select('id, employee_id, name, avatar_path, deleted_at, account_state, updated_at')
      .eq('id', targetUserId)
      .maybeSingle()

    if (!legacyRes.error) {
      return {
        profile: legacyRes.data
          ? ({ ...(legacyRes.data as TargetProfileRow), avatar_thumbnail_path: null } as TargetProfileRow)
          : null,
        hasThumbnailColumn: false,
        error: null,
      }
    }
    return { profile: null, hasThumbnailColumn: false, error: legacyRes.error }
  }

  return { profile: null, hasThumbnailColumn: true, error: res.error }
}

async function authorizeAvatarAccess(targetUserId: string, mode: 'read' | 'write') {
  if (!UUID_PATTERN.test(targetUserId)) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Invalid employee identifier.' },
        { status: 400 }
      ),
    }
  }

  const actor = await getActiveApiActor()
  if (!actor) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Authentication required.' },
        { status: 401 }
      ),
    }
  }

  const hasActorPerm = (key: string): Promise<boolean> => {
    if (actor.isSiteAdmin) return Promise.resolve(true)
    if (Array.isArray(actor.permissions)) {
      return Promise.resolve(actor.permissions.includes(key))
    }
    return hasPermission(actor.profile.id, key)
  }

  const isSelf = actor.profile.id === targetUserId
  let hasAdminUsersView = false
  if (!isSelf) {
    if (actor.isSiteAdmin) {
      hasAdminUsersView = true
    } else if (mode === 'read') {
      const [canViewUsers, canViewOrganogram, canViewSettings, canViewDisplay] = await Promise.all([
        hasActorPerm(PERMISSIONS.ADMIN.USERS.VIEW),
        hasActorPerm(PERMISSIONS.ORGANOGRAM.VIEW),
        hasActorPerm(PERMISSIONS.ADMIN.SETTINGS.VIEW),
        hasActorPerm(PERMISSIONS.DIGITAL_DISPLAY.VIEW),
      ])
      hasAdminUsersView = canViewUsers
      if (!canViewUsers && !canViewOrganogram && !canViewSettings && !canViewDisplay) {
        return {
          errorResponse: NextResponse.json(
            {
              success: false,
              error: 'Unauthorized: You do not have permission to view this profile picture.',
            },
            { status: 403 }
          ),
        }
      }
    } else {
      const permitted = await hasActorPerm(PERMISSIONS.ADMIN.USERS.EDIT)
      if (!permitted) {
        return {
          errorResponse: NextResponse.json(
            {
              success: false,
              error: 'Unauthorized: You can only modify your own profile picture.',
            },
            { status: 403 }
          ),
        }
      }
    }
  }

  const admin = getAdminClient()
  const { profile: targetProfile, hasThumbnailColumn, error: profileErr } = await fetchTargetProfile(
    admin,
    targetUserId
  )

  if (profileErr) {
    if (isMissingColumnError(profileErr)) {
      return {
        errorResponse: NextResponse.json(
          {
            success: false,
            error:
              'Database schema update required: please run migration 20261125120000_employee_delete_and_avatar.sql.',
          },
          { status: mode === 'read' ? 404 : 503 }
        ),
      }
    }
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Unable to load employee profile.' },
        { status: 500 }
      ),
    }
  }

  if (!targetProfile || targetProfile.deleted_at) {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Employee not found.' },
        { status: 404 }
      ),
    }
  }

  if (mode === 'read' && !isSelf && !hasAdminUsersView && targetProfile.account_state === 'disabled') {
    return {
      errorResponse: NextResponse.json(
        { success: false, error: 'Employee not found.' },
        { status: 404 }
      ),
    }
  }

  return { actor, admin, targetProfile, hasThumbnailColumn }
}

/**
 * Performs optimistic compare-and-swap update on profile avatar paths so concurrent uploads
 * never leave orphaned objects behind and deleted accounts are never updated.
 */
async function commitDualAvatarWithCas(params: {
  admin: ReturnType<typeof getAdminClient>
  userId: string
  actorUserId: string
  initialProfile: TargetProfileRow
  newOriginalPath: string
  newThumbnailPath: string | null
  hasThumbnailColumn: boolean
}) {
  const {
    admin,
    userId,
    actorUserId,
    initialProfile,
    newOriginalPath,
    newThumbnailPath,
    hasThumbnailColumn,
  } = params

  let currentSnapshot: TargetProfileRow = initialProfile

  for (let attempt = 0; attempt < 2; attempt++) {
    const nowIso = new Date().toISOString()
    const updatePayload: Record<string, unknown> = {
      avatar_path: newOriginalPath,
      updated_by: actorUserId,
      updated_at: nowIso,
    }
    if (hasThumbnailColumn) {
      updatePayload.avatar_thumbnail_path = newThumbnailPath
    }

    let query = admin
      .from('profiles')
      .update(updatePayload)
      .eq('id', userId)
      .is('deleted_at', null)

    if (currentSnapshot.avatar_path == null) {
      query = query.is('avatar_path', null)
    } else {
      query = query.eq('avatar_path', currentSnapshot.avatar_path)
    }

    if (currentSnapshot.updated_at) {
      query = query.eq('updated_at', currentSnapshot.updated_at)
    }

    const { data: updatedRow, error: dbErr } = await query.select('id').maybeSingle()
    if (dbErr) {
      return {
        ok: false as const,
        status: 500,
        error: `Failed to save profile picture reference: ${dbErr.message}`,
      }
    }

    if (updatedRow) {
      return {
        ok: true as const,
        supersededOriginalPath: currentSnapshot.avatar_path ?? null,
        supersededThumbnailPath: currentSnapshot.avatar_thumbnail_path ?? null,
      }
    }

    // Compare-and-swap missed: re-read latest row once to reconcile concurrent update cleanly
    const { profile: fresh, error: freshErr } = await fetchTargetProfile(admin, userId)
    if (freshErr) {
      return {
        ok: false as const,
        status: 500,
        error: 'Failed to synchronize concurrent profile picture update.',
      }
    }
    if (!fresh || fresh.deleted_at) {
      return {
        ok: false as const,
        status: 404,
        error: 'Employee not found.',
      }
    }
    currentSnapshot = fresh
  }

  return {
    ok: false as const,
    status: 409,
    error: 'Concurrent profile picture update detected. Please retry saving your picture.',
  }
}

/**
 * Serves either the original high-resolution passport image (default) or the
 * 128x128 header thumbnail (?variant=thumbnail). Never falls back to original for thumbnails.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const auth = await authorizeAvatarAccess(id, 'read')
  if ('errorResponse' in auth) return auth.errorResponse

  const { admin, targetProfile } = auth
  const variant = request.nextUrl.searchParams.get('variant')
  const isThumbnailRequest = variant === 'thumbnail'

  const targetPath = isThumbnailRequest
    ? targetProfile.avatar_thumbnail_path ?? null
    : targetProfile.avatar_path ?? null

  if (!targetPath) {
    return NextResponse.json(
      {
        success: false,
        error: isThumbnailRequest ? 'Profile thumbnail not found.' : 'Profile picture not found.',
      },
      { status: 404 }
    )
  }

  const { data: fileBlob, error: downloadErr } = await admin.storage
    .from(PROFILE_PICTURE_BUCKET)
    .download(targetPath)

  if (downloadErr || !fileBlob) {
    return NextResponse.json(
      {
        success: false,
        error: isThumbnailRequest ? 'Profile thumbnail unavailable.' : 'Profile picture unavailable.',
      },
      { status: 404 }
    )
  }

  const buffer = await fileBlob.arrayBuffer()
  const contentType = inferContentTypeFromPath(targetPath)
  const versionParam = request.nextUrl.searchParams.get('v')
  const currentFileName = targetPath.split('/').pop() || ''
  const isVersionMatched = Boolean(versionParam && versionParam === currentFileName)

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(buffer.byteLength),
      'Cache-Control': isVersionMatched ? 'private, max-age=31536000, immutable' : 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

/**
 * Handles direct signed-to-storage preparation/commit/abort and multipart upload fallback
 * for dual-version profile pictures (up to 20 MB original + <= 50 KB 128x128 thumbnail).
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const auth = await authorizeAvatarAccess(id, 'write')
  if ('errorResponse' in auth) return auth.errorResponse

  const { actor, admin, targetProfile, hasThumbnailColumn } = auth
  const contentTypeHeader = (request.headers.get('content-type') || '').toLowerCase()

  // ── JSON Workflow: Prepare / Commit / Abort / Legacy Thumbnail Backfill ───────
  if (contentTypeHeader.includes('application/json')) {
    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 })
    }

    const action = typeof body.action === 'string' ? body.action : ''

    if (action === 'abort') {
      const rawPaths = Array.isArray(body.paths) ? body.paths : []
      const safeStagingPaths = rawPaths.filter(
        (p): p is string =>
          typeof p === 'string' &&
          p.startsWith(`${id}/`) &&
          !p.includes('..') &&
          p !== targetProfile.avatar_path &&
          p !== targetProfile.avatar_thumbnail_path
      )

      if (safeStagingPaths.length > 0) {
        await cleanupEmployeeAvatarObjects({
          admin,
          userId: id,
          explicitPaths: safeStagingPaths,
          keepPaths: [targetProfile.avatar_path, targetProfile.avatar_thumbnail_path],
          actorUserId: actor.profile.id,
          auditLogger: createAuditLog,
        })
      }
      return NextResponse.json({ success: true })
    }

    if (action === 'prepare') {
      const originalMeta = (body.original ?? {}) as { name?: string; type?: string; size?: number }
      const thumbnailMeta = (body.thumbnail ?? {}) as { name?: string; type?: string; size?: number }

      const origCheck = validateAvatarFileMetadata({
        name: originalMeta.name ?? 'avatar.jpg',
        type: originalMeta.type ?? null,
        size: Number(originalMeta.size ?? 0),
      })
      if (!origCheck.valid || !origCheck.normalizedMime) {
        const status = Number(originalMeta.size ?? 0) > MAX_PROFILE_PICTURE_BYTES ? 413 : 400
        return NextResponse.json({ success: false, error: origCheck.error }, { status })
      }

      const thumbCheck = validateThumbnailFileMetadata({
        name: thumbnailMeta.name ?? 'thumb.webp',
        type: thumbnailMeta.type ?? null,
        size: Number(thumbnailMeta.size ?? 0),
      })
      if (!thumbCheck.valid || !thumbCheck.normalizedMime) {
        return NextResponse.json({ success: false, error: thumbCheck.error }, { status: 400 })
      }

      await ensureBucketCapacity(admin)

      const version = randomUUID()
      const origExt = getExtensionForMime(origCheck.normalizedMime)
      const thumbExt = getExtensionForMime(thumbCheck.normalizedMime)
      const originalPath = `${id}/original-${version}.${origExt}`
      const thumbnailPath = `${id}/thumbnail-${version}.${thumbExt}`

      const bucket = admin.storage.from(PROFILE_PICTURE_BUCKET)
      const [origSigned, thumbSigned] = await Promise.all([
        bucket.createSignedUploadUrl(originalPath),
        bucket.createSignedUploadUrl(thumbnailPath),
      ])

      if (origSigned.error || !origSigned.data || thumbSigned.error || !thumbSigned.data) {
        return NextResponse.json(
          {
            success: false,
            error:
              origSigned.error?.message ||
              thumbSigned.error?.message ||
              'Failed to initialize direct image upload.',
          },
          { status: 500 }
        )
      }

      return NextResponse.json({
        success: true,
        data: {
          version,
          originalPath,
          thumbnailPath,
          originalContentType: origCheck.normalizedMime,
          thumbnailContentType: thumbCheck.normalizedMime,
          originalUpload: {
            signedUrl: origSigned.data.signedUrl,
            token: origSigned.data.token,
          },
          thumbnailUpload: {
            signedUrl: thumbSigned.data.signedUrl,
            token: thumbSigned.data.token,
          },
        },
      })
    }

    if (action === 'commit') {
      const originalPath = body.originalPath
      const thumbnailPath = body.thumbnailPath

      if (
        !isSafeUserObjectPath(id, originalPath, 'original-') ||
        !isSafeUserObjectPath(id, thumbnailPath, 'thumbnail-')
      ) {
        return NextResponse.json(
          { success: false, error: 'Invalid uploaded image reference path.' },
          { status: 400 }
        )
      }

      const bucket = admin.storage.from(PROFILE_PICTURE_BUCKET)
      const [origDl, thumbDl] = await Promise.all([
        bucket.download(originalPath),
        bucket.download(thumbnailPath),
      ])

      if (origDl.error || !origDl.data || thumbDl.error || !thumbDl.data) {
        await cleanupEmployeeAvatarObjects({
          admin,
          userId: id,
          explicitPaths: [originalPath, thumbnailPath],
          keepPaths: [targetProfile.avatar_path, targetProfile.avatar_thumbnail_path],
          actorUserId: actor.profile.id,
          auditLogger: createAuditLog,
        })
        return NextResponse.json(
          { success: false, error: 'Uploaded image files could not be verified in storage.' },
          { status: 400 }
        )
      }

      const [origBytes, thumbBytes] = await Promise.all([
        origDl.data.arrayBuffer().then((buf) => new Uint8Array(buf)),
        thumbDl.data.arrayBuffer().then((buf) => new Uint8Array(buf)),
      ])

      const origBinary = inspectAndValidateImageBuffer(origBytes, inferContentTypeFromPath(originalPath), {
        maxBytes: MAX_PROFILE_PICTURE_BYTES,
      })
      if (!origBinary.valid || !origBinary.mimeType) {
        await cleanupEmployeeAvatarObjects({
          admin,
          userId: id,
          explicitPaths: [originalPath, thumbnailPath],
          keepPaths: [targetProfile.avatar_path, targetProfile.avatar_thumbnail_path],
          actorUserId: actor.profile.id,
          auditLogger: createAuditLog,
        })
        const status = origBytes.byteLength > MAX_PROFILE_PICTURE_BYTES ? 413 : 400
        return NextResponse.json(
          { success: false, error: origBinary.error || 'Invalid original image.' },
          { status }
        )
      }

      const thumbBinary = inspectAndValidateImageBuffer(
        thumbBytes,
        inferContentTypeFromPath(thumbnailPath),
        {
          maxBytes: MAX_THUMBNAIL_BYTES,
          exactWidth: THUMBNAIL_WIDTH,
          exactHeight: THUMBNAIL_HEIGHT,
        }
      )
      if (!thumbBinary.valid || !thumbBinary.mimeType) {
        await cleanupEmployeeAvatarObjects({
          admin,
          userId: id,
          explicitPaths: [originalPath, thumbnailPath],
          keepPaths: [targetProfile.avatar_path, targetProfile.avatar_thumbnail_path],
          actorUserId: actor.profile.id,
          auditLogger: createAuditLog,
        })
        return NextResponse.json(
          { success: false, error: thumbBinary.error || 'Invalid thumbnail image.' },
          { status: 400 }
        )
      }

      const casResult = await commitDualAvatarWithCas({
        admin,
        userId: id,
        actorUserId: actor.profile.id,
        initialProfile: targetProfile,
        newOriginalPath: originalPath,
        newThumbnailPath: thumbnailPath,
        hasThumbnailColumn,
      })

      if (!casResult.ok) {
        await cleanupEmployeeAvatarObjects({
          admin,
          userId: id,
          explicitPaths: [originalPath, thumbnailPath],
          actorUserId: actor.profile.id,
          auditLogger: createAuditLog,
        })
        return NextResponse.json({ success: false, error: casResult.error }, { status: casResult.status })
      }

      await cleanupEmployeeAvatarObjects({
        admin,
        userId: id,
        explicitPaths: [casResult.supersededOriginalPath, casResult.supersededThumbnailPath],
        keepPaths: [originalPath, thumbnailPath],
        actorUserId: actor.profile.id,
        auditLogger: createAuditLog,
      })

      await createAuditLog({
        eventType: 'PROFILE_PICTURE_UPDATED',
        actorUserId: actor.profile.id,
        targetUserId: id,
        entityType: 'profile',
        entityId: id,
        oldData: {
          avatar_path: casResult.supersededOriginalPath,
          avatar_thumbnail_path: casResult.supersededThumbnailPath,
        },
        newData: {
          avatar_path: originalPath,
          avatar_thumbnail_path: thumbnailPath,
          mime_type: origBinary.mimeType,
          width: origBinary.width,
          height: origBinary.height,
          size_bytes: origBytes.byteLength,
          thumbnail_mime_type: thumbBinary.mimeType,
          thumbnail_size_bytes: thumbBytes.byteLength,
        },
        metadata: {
          employee_id: targetProfile.employee_id,
          self_service: actor.profile.id === id,
          upload_mode: 'signed_direct',
        },
      })

      revalidatePath('/profile')
      revalidatePath(`/administration/employees/${id}`)
      revalidatePath('/organogram')

      return NextResponse.json({
        success: true,
        data: {
          avatarPath: originalPath,
          thumbnailPath: hasThumbnailColumn ? thumbnailPath : null,
        },
      })
    }

    if (action === 'prepare-thumbnail') {
      if (!hasThumbnailColumn) {
        return NextResponse.json(
          { success: false, error: 'Thumbnail column requires database migration.' },
          { status: 503 }
        )
      }
      const expectedAvatarPath = typeof body.expectedAvatarPath === 'string' ? body.expectedAvatarPath : ''
      if (
        !expectedAvatarPath ||
        targetProfile.avatar_path !== expectedAvatarPath ||
        targetProfile.avatar_thumbnail_path
      ) {
        return NextResponse.json(
          { success: false, error: 'Thumbnail backfill is not needed for this profile.' },
          { status: 409 }
        )
      }

      const thumbMeta = (body.thumbnail ?? {}) as { name?: string; type?: string; size?: number }
      const thumbCheck = validateThumbnailFileMetadata({
        name: thumbMeta.name ?? 'thumb.webp',
        type: thumbMeta.type ?? null,
        size: Number(thumbMeta.size ?? 0),
      })
      if (!thumbCheck.valid || !thumbCheck.normalizedMime) {
        return NextResponse.json({ success: false, error: thumbCheck.error }, { status: 400 })
      }

      const version = randomUUID()
      const thumbExt = getExtensionForMime(thumbCheck.normalizedMime)
      const thumbnailPath = `${id}/thumbnail-${version}.${thumbExt}`

      const thumbSigned = await admin.storage
        .from(PROFILE_PICTURE_BUCKET)
        .createSignedUploadUrl(thumbnailPath)

      if (thumbSigned.error || !thumbSigned.data) {
        return NextResponse.json(
          { success: false, error: thumbSigned.error?.message || 'Failed to prepare thumbnail upload.' },
          { status: 500 }
        )
      }

      return NextResponse.json({
        success: true,
        data: {
          thumbnailPath,
          thumbnailContentType: thumbCheck.normalizedMime,
          thumbnailUpload: {
            signedUrl: thumbSigned.data.signedUrl,
            token: thumbSigned.data.token,
          },
        },
      })
    }

    if (action === 'commit-thumbnail') {
      if (!hasThumbnailColumn) {
        return NextResponse.json(
          { success: false, error: 'Thumbnail column requires database migration.' },
          { status: 503 }
        )
      }
      const expectedAvatarPath = typeof body.expectedAvatarPath === 'string' ? body.expectedAvatarPath : ''
      const thumbnailPath = body.thumbnailPath

      if (!expectedAvatarPath || !isSafeUserObjectPath(id, thumbnailPath, 'thumbnail-')) {
        return NextResponse.json({ success: false, error: 'Invalid thumbnail commit payload.' }, { status: 400 })
      }

      const bucket = admin.storage.from(PROFILE_PICTURE_BUCKET)
      const { data: thumbBlob, error: thumbDlErr } = await bucket.download(thumbnailPath)
      if (thumbDlErr || !thumbBlob) {
        return NextResponse.json({ success: false, error: 'Uploaded thumbnail unavailable.' }, { status: 400 })
      }

      const thumbBytes = new Uint8Array(await thumbBlob.arrayBuffer())
      const thumbBinary = inspectAndValidateImageBuffer(
        thumbBytes,
        inferContentTypeFromPath(thumbnailPath),
        {
          maxBytes: MAX_THUMBNAIL_BYTES,
          exactWidth: THUMBNAIL_WIDTH,
          exactHeight: THUMBNAIL_HEIGHT,
        }
      )

      if (!thumbBinary.valid) {
        await cleanupEmployeeAvatarObjects({
          admin,
          userId: id,
          explicitPaths: [thumbnailPath],
          keepPaths: [targetProfile.avatar_path, targetProfile.avatar_thumbnail_path],
        })
        return NextResponse.json({ success: false, error: thumbBinary.error }, { status: 400 })
      }

      const { data: updatedRow, error: backfillDbErr } = await admin
        .from('profiles')
        .update({
          avatar_thumbnail_path: thumbnailPath,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .eq('avatar_path', expectedAvatarPath)
        .is('avatar_thumbnail_path', null)
        .is('deleted_at', null)
        .select('id')
        .maybeSingle()

      if (backfillDbErr || !updatedRow) {
        await cleanupEmployeeAvatarObjects({
          admin,
          userId: id,
          explicitPaths: [thumbnailPath],
          keepPaths: [targetProfile.avatar_path, targetProfile.avatar_thumbnail_path],
        })
        if (backfillDbErr) {
          return NextResponse.json(
            { success: false, error: `Failed to link backfilled thumbnail: ${backfillDbErr.message}` },
            { status: 500 }
          )
        }
        return NextResponse.json(
          { success: false, error: 'Profile picture changed before backfill completed.' },
          { status: 409 }
        )
      }

      revalidatePath('/profile')
      revalidatePath(`/administration/employees/${id}`)

      return NextResponse.json({
        success: true,
        data: { avatarPath: expectedAvatarPath, thumbnailPath },
      })
    }

    return NextResponse.json({ success: false, error: 'Unsupported upload action.' }, { status: 400 })
  }

  // ── Multipart FormData Workflow (Fallback / Direct Smaller Uploads) ───────────
  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid upload request.' }, { status: 400 })
  }

  const rawFile = formData.get('file')
  if (!rawFile || typeof rawFile === 'string' || typeof rawFile.arrayBuffer !== 'function') {
    return NextResponse.json({ success: false, error: 'Please provide an image file.' }, { status: 400 })
  }

  const fileName = 'name' in rawFile && typeof rawFile.name === 'string' ? rawFile.name : 'avatar.jpg'
  const metaValidation = validateAvatarFileMetadata({
    name: fileName,
    type: rawFile.type,
    size: rawFile.size,
  })
  if (!metaValidation.valid) {
    const status = rawFile.size > MAX_PROFILE_PICTURE_BYTES ? 413 : 400
    return NextResponse.json({ success: false, error: metaValidation.error }, { status })
  }

  const rawThumb = formData.get('thumbnail')
  let thumbBytes: Uint8Array | null = null
  let thumbMime: string | null = null

  if (rawThumb && typeof rawThumb !== 'string' && typeof rawThumb.arrayBuffer === 'function') {
    const thumbMeta = validateThumbnailFileMetadata({
      name: 'name' in rawThumb && typeof rawThumb.name === 'string' ? rawThumb.name : 'thumb.webp',
      type: rawThumb.type,
      size: rawThumb.size,
    })
    if (!thumbMeta.valid) {
      return NextResponse.json({ success: false, error: thumbMeta.error }, { status: 400 })
    }
    thumbBytes = new Uint8Array(await rawThumb.arrayBuffer())
    const thumbBinary = inspectAndValidateImageBuffer(thumbBytes, rawThumb.type, {
      maxBytes: MAX_THUMBNAIL_BYTES,
      exactWidth: THUMBNAIL_WIDTH,
      exactHeight: THUMBNAIL_HEIGHT,
    })
    if (!thumbBinary.valid || !thumbBinary.mimeType) {
      return NextResponse.json(
        { success: false, error: thumbBinary.error || 'Invalid thumbnail image.' },
        { status: 400 }
      )
    }
    thumbMime = thumbBinary.mimeType
  }

  const bytes = new Uint8Array(await rawFile.arrayBuffer())
  const binaryCheck = inspectAndValidateImageBuffer(bytes, rawFile.type, {
    maxBytes: MAX_PROFILE_PICTURE_BYTES,
  })
  if (!binaryCheck.valid || !binaryCheck.mimeType) {
    const status = bytes.byteLength > MAX_PROFILE_PICTURE_BYTES ? 413 : 400
    return NextResponse.json(
      { success: false, error: binaryCheck.error || 'Invalid image.' },
      { status }
    )
  }

  await ensureBucketCapacity(admin)

  const version = randomUUID()
  const ext = getExtensionForMime(binaryCheck.mimeType)
  const newOriginalPath = `${id}/original-${version}.${ext}`
  const newThumbnailPath =
    thumbBytes && thumbMime && hasThumbnailColumn
      ? `${id}/thumbnail-${version}.${getExtensionForMime(thumbMime as 'image/webp' | 'image/png' | 'image/jpeg')}`
      : null

  const bucket = admin.storage.from(PROFILE_PICTURE_BUCKET)

  const { error: uploadOrigErr } = await bucket.upload(newOriginalPath, bytes, {
    contentType: binaryCheck.mimeType,
    upsert: false,
    cacheControl: '31536000',
  })

  if (uploadOrigErr) {
    return NextResponse.json(
      { success: false, error: `Failed to store profile picture: ${uploadOrigErr.message}` },
      { status: 500 }
    )
  }

  if (newThumbnailPath && thumbBytes && thumbMime) {
    const { error: uploadThumbErr } = await bucket.upload(newThumbnailPath, thumbBytes, {
      contentType: thumbMime,
      upsert: false,
      cacheControl: '31536000',
    })

    if (uploadThumbErr) {
      await cleanupEmployeeAvatarObjects({
        admin,
        userId: id,
        explicitPaths: [newOriginalPath],
        keepPaths: [targetProfile.avatar_path, targetProfile.avatar_thumbnail_path],
      })
      return NextResponse.json(
        { success: false, error: `Failed to store header thumbnail: ${uploadThumbErr.message}` },
        { status: 500 }
      )
    }
  }

  const casResult = await commitDualAvatarWithCas({
    admin,
    userId: id,
    actorUserId: actor.profile.id,
    initialProfile: targetProfile,
    newOriginalPath,
    newThumbnailPath,
    hasThumbnailColumn,
  })

  if (!casResult.ok) {
    await cleanupEmployeeAvatarObjects({
      admin,
      userId: id,
      explicitPaths: [newOriginalPath, newThumbnailPath],
      actorUserId: actor.profile.id,
      auditLogger: createAuditLog,
    })
    return NextResponse.json({ success: false, error: casResult.error }, { status: casResult.status })
  }

  await cleanupEmployeeAvatarObjects({
    admin,
    userId: id,
    explicitPaths: [casResult.supersededOriginalPath, casResult.supersededThumbnailPath],
    keepPaths: [newOriginalPath, newThumbnailPath],
    actorUserId: actor.profile.id,
    auditLogger: createAuditLog,
  })

  await createAuditLog({
    eventType: 'PROFILE_PICTURE_UPDATED',
    actorUserId: actor.profile.id,
    targetUserId: id,
    entityType: 'profile',
    entityId: id,
    oldData: {
      avatar_path: casResult.supersededOriginalPath,
      avatar_thumbnail_path: casResult.supersededThumbnailPath,
    },
    newData: {
      avatar_path: newOriginalPath,
      avatar_thumbnail_path: newThumbnailPath,
      mime_type: binaryCheck.mimeType,
      width: binaryCheck.width,
      height: binaryCheck.height,
      size_bytes: bytes.byteLength,
      thumbnail_size_bytes: thumbBytes?.byteLength ?? null,
    },
    metadata: {
      employee_id: targetProfile.employee_id,
      self_service: actor.profile.id === id,
      upload_mode: 'multipart',
    },
  })

  revalidatePath('/profile')
  revalidatePath(`/administration/employees/${id}`)
  revalidatePath('/organogram')

  return NextResponse.json({
    success: true,
    data: {
      avatarPath: newOriginalPath,
      thumbnailPath: newThumbnailPath,
    },
  })
}

/**
 * Removes both original and thumbnail profile picture objects and clears database references.
 */
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const auth = await authorizeAvatarAccess(id, 'write')
  if ('errorResponse' in auth) return auth.errorResponse

  const { actor, admin, targetProfile, hasThumbnailColumn } = auth
  const oldPath = targetProfile.avatar_path || null
  const oldThumbPath = targetProfile.avatar_thumbnail_path || null

  if (!oldPath && !oldThumbPath) {
    return NextResponse.json({ success: true, data: { avatarPath: null, thumbnailPath: null } })
  }

  const updatePayload: Record<string, unknown> = {
    avatar_path: null,
    updated_by: actor.profile.id,
    updated_at: new Date().toISOString(),
  }
  if (hasThumbnailColumn) {
    updatePayload.avatar_thumbnail_path = null
  }

  const { error: dbErr } = await admin
    .from('profiles')
    .update(updatePayload)
    .eq('id', id)
    .is('deleted_at', null)

  if (dbErr) {
    return NextResponse.json(
      { success: false, error: `Failed to remove profile picture: ${dbErr.message}` },
      { status: 500 }
    )
  }

  await cleanupEmployeeAvatarObjects({
    admin,
    userId: id,
    explicitPaths: [oldPath, oldThumbPath],
    sweepAllInFolder: true,
    actorUserId: actor.profile.id,
    auditLogger: createAuditLog,
  })

  await createAuditLog({
    eventType: 'PROFILE_PICTURE_REMOVED',
    actorUserId: actor.profile.id,
    targetUserId: id,
    entityType: 'profile',
    entityId: id,
    oldData: { avatar_path: oldPath, avatar_thumbnail_path: oldThumbPath },
    newData: { avatar_path: null, avatar_thumbnail_path: null },
    metadata: {
      employee_id: targetProfile.employee_id,
      self_service: actor.profile.id === id,
    },
  })

  revalidatePath('/profile')
  revalidatePath(`/administration/employees/${id}`)
  revalidatePath('/organogram')

  return NextResponse.json({
    success: true,
    data: { avatarPath: null, thumbnailPath: null },
  })
}
