import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { revalidatePath } from 'next/cache'
import { getActiveApiActor } from '@/lib/auth'
import { hasPermission } from '@/lib/permissions'
import { PERMISSIONS } from '@/lib/permissions/keys'
import { getAdminClient } from '@/lib/supabase/admin'
import { createAuditLog } from '@/lib/audit'
import {
  PROFILE_PICTURE_BUCKET,
  getExtensionForMime,
  inspectAndValidateImageBuffer,
  validateAvatarFileMetadata,
} from '@/lib/profile-picture/validation'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function inferContentTypeFromPath(storagePath: string): string {
  const ext = storagePath.split('.').pop()?.toLowerCase()
  if (ext === 'png') return 'image/png'
  if (ext === 'webp') return 'image/webp'
  return 'image/jpeg'
}

function isMissingAvatarSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  return (
    error.code === '42703' ||
    Boolean(error.message?.includes('avatar_path')) ||
    Boolean(error.message?.includes('deleted_at'))
  )
}

async function authorizeAvatarAccess(targetUserId: string, mode: 'read' | 'write') {
  if (!UUID_PATTERN.test(targetUserId)) {
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Invalid employee identifier.' }, { status: 400 }),
    }
  }

  const actor = await getActiveApiActor()
  if (!actor) {
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 }),
    }
  }

  const isSelf = actor.profile.id === targetUserId
  let hasAdminUsersView = false
  if (!isSelf) {
    if (actor.isSiteAdmin) {
      hasAdminUsersView = true
    } else if (mode === 'read') {
      const [canViewUsers, canViewOrganogram, canViewSettings, canViewDisplay] = await Promise.all([
        hasPermission(actor.profile.id, PERMISSIONS.ADMIN.USERS.VIEW),
        hasPermission(actor.profile.id, PERMISSIONS.ORGANOGRAM.VIEW),
        hasPermission(actor.profile.id, PERMISSIONS.ADMIN.SETTINGS.VIEW),
        hasPermission(actor.profile.id, PERMISSIONS.DIGITAL_DISPLAY.VIEW),
      ])
      hasAdminUsersView = canViewUsers
      if (!canViewUsers && !canViewOrganogram && !canViewSettings && !canViewDisplay) {
        return {
          errorResponse: NextResponse.json(
            { success: false, error: 'Unauthorized: You do not have permission to view this profile picture.' },
            { status: 403 }
          ),
        }
      }
    } else {
      const permitted = await hasPermission(actor.profile.id, PERMISSIONS.ADMIN.USERS.EDIT)
      if (!permitted) {
        return {
          errorResponse: NextResponse.json(
            { success: false, error: 'Unauthorized: You can only modify your own profile picture.' },
            { status: 403 }
          ),
        }
      }
    }
  }

  const admin = getAdminClient()
  const { data: targetProfile, error: profileErr } = await admin
    .from('profiles')
    .select('id, employee_id, name, avatar_path, deleted_at, account_state')
    .eq('id', targetUserId)
    .maybeSingle()

  if (profileErr) {
    if (isMissingAvatarSchemaError(profileErr)) {
      return {
        errorResponse: NextResponse.json(
          {
            success: false,
            error: 'Database schema update required: please run migration 20261125120000_employee_delete_and_avatar.sql.',
          },
          { status: mode === 'read' ? 404 : 503 }
        ),
      }
    }
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Unable to load employee profile.' }, { status: 500 }),
    }
  }

  if (!targetProfile || targetProfile.deleted_at) {
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Employee not found.' }, { status: 404 }),
    }
  }

  if (mode === 'read' && !isSelf && !hasAdminUsersView && targetProfile.account_state === 'disabled') {
    return {
      errorResponse: NextResponse.json({ success: false, error: 'Employee not found.' }, { status: 404 }),
    }
  }

  return { actor, admin, targetProfile }
}

/**
 * Serves an employee's private profile picture after verifying auth & RBAC.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const auth = await authorizeAvatarAccess(id, 'read')
  if ('errorResponse' in auth) return auth.errorResponse

  const { admin, targetProfile } = auth
  if (!targetProfile.avatar_path) {
    return NextResponse.json({ success: false, error: 'Profile picture not found.' }, { status: 404 })
  }

  const { data: fileBlob, error: downloadErr } = await admin.storage
    .from(PROFILE_PICTURE_BUCKET)
    .download(targetProfile.avatar_path)

  if (downloadErr || !fileBlob) {
    return NextResponse.json({ success: false, error: 'Profile picture unavailable.' }, { status: 404 })
  }

  const buffer = await fileBlob.arrayBuffer()
  const contentType = inferContentTypeFromPath(targetProfile.avatar_path)
  const versionParam = request.nextUrl.searchParams.get('v')
  const currentFileName = targetProfile.avatar_path.split('/').pop() || ''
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
 * Uploads or replaces an employee's passport profile picture in private storage.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const auth = await authorizeAvatarAccess(id, 'write')
  if ('errorResponse' in auth) return auth.errorResponse

  const { actor, admin, targetProfile } = auth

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
    const status = rawFile.size > 1024 * 1024 ? 413 : 400
    return NextResponse.json({ success: false, error: metaValidation.error }, { status })
  }

  const bytes = new Uint8Array(await rawFile.arrayBuffer())
  const binaryCheck = inspectAndValidateImageBuffer(bytes, rawFile.type)
  if (!binaryCheck.valid || !binaryCheck.mimeType) {
    const status = bytes.byteLength > 1024 * 1024 ? 413 : 400
    return NextResponse.json({ success: false, error: binaryCheck.error || 'Invalid image.' }, { status })
  }

  const ext = getExtensionForMime(binaryCheck.mimeType)
  const newPath = `${id}/${randomUUID()}.${ext}`
  const oldPath = targetProfile.avatar_path || null

  const { error: uploadErr } = await admin.storage
    .from(PROFILE_PICTURE_BUCKET)
    .upload(newPath, bytes, {
      contentType: binaryCheck.mimeType,
      upsert: false,
      cacheControl: '31536000',
    })

  if (uploadErr) {
    return NextResponse.json(
      { success: false, error: `Failed to store profile picture: ${uploadErr.message}` },
      { status: 500 }
    )
  }

  const { error: dbErr } = await admin
    .from('profiles')
    .update({
      avatar_path: newPath,
      updated_by: actor.profile.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .is('deleted_at', null)

  if (dbErr) {
    await admin.storage.from(PROFILE_PICTURE_BUCKET).remove([newPath]).catch(() => {})
    return NextResponse.json(
      { success: false, error: `Failed to save profile picture reference: ${dbErr.message}` },
      { status: 500 }
    )
  }

  // Safely delete obsolete image after replacement succeeds
  if (oldPath && oldPath !== newPath) {
    const { error: removeOldErr } = await admin.storage
      .from(PROFILE_PICTURE_BUCKET)
      .remove([oldPath])
    if (removeOldErr) {
      console.warn('[avatar] Failed to delete obsolete image:', oldPath, removeOldErr.message)
    }
  }

  await createAuditLog({
    eventType: 'PROFILE_PICTURE_UPDATED',
    actorUserId: actor.profile.id,
    targetUserId: id,
    entityType: 'profile',
    entityId: id,
    oldData: { avatar_path: oldPath },
    newData: {
      avatar_path: newPath,
      mime_type: binaryCheck.mimeType,
      width: binaryCheck.width,
      height: binaryCheck.height,
      size_bytes: bytes.byteLength,
    },
    metadata: {
      employee_id: targetProfile.employee_id,
      self_service: actor.profile.id === id,
    },
  })

  revalidatePath('/profile')
  revalidatePath(`/administration/employees/${id}`)

  return NextResponse.json({
    success: true,
    data: { avatarPath: newPath },
  })
}

/**
 * Removes an employee's existing profile picture and deletes the backing object.
 */
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const auth = await authorizeAvatarAccess(id, 'write')
  if ('errorResponse' in auth) return auth.errorResponse

  const { actor, admin, targetProfile } = auth
  const oldPath = targetProfile.avatar_path || null

  if (!oldPath) {
    return NextResponse.json({ success: true, data: { avatarPath: null } })
  }

  const { error: dbErr } = await admin
    .from('profiles')
    .update({
      avatar_path: null,
      updated_by: actor.profile.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .is('deleted_at', null)

  if (dbErr) {
    return NextResponse.json(
      { success: false, error: `Failed to remove profile picture: ${dbErr.message}` },
      { status: 500 }
    )
  }

  const { error: removeErr } = await admin.storage
    .from(PROFILE_PICTURE_BUCKET)
    .remove([oldPath])

  if (removeErr) {
    console.warn('[avatar] Failed to remove storage object:', oldPath, removeErr.message)
  }

  await createAuditLog({
    eventType: 'PROFILE_PICTURE_REMOVED',
    actorUserId: actor.profile.id,
    targetUserId: id,
    entityType: 'profile',
    entityId: id,
    oldData: { avatar_path: oldPath },
    newData: { avatar_path: null },
    metadata: {
      employee_id: targetProfile.employee_id,
      self_service: actor.profile.id === id,
    },
  })

  revalidatePath('/profile')
  revalidatePath(`/administration/employees/${id}`)

  return NextResponse.json({
    success: true,
    data: { avatarPath: null },
  })
}
