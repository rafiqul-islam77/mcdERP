import { cache } from 'react'
import type { User } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient } from '@/lib/supabase/admin'
import {
  resolvePermissionsFromProfileData,
  isSiteAdmin as checkIsSiteAdmin,
} from '@/lib/permissions'
import { redirect } from 'next/navigation'
import type { CurrentUser, ProfileWithRelations } from '@/types'

/**
 * Returns basic Supabase authenticated user.
 * Request-scoped deduplication via React cache().
 */
export const getCurrentUser = cache(async () => {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
})

/**
 * Returns full profile record joined with designations, roles, floors.
 * Accepts an already-verified Supabase `User` from the same trusted server operation
 * to avoid duplicate `auth/v1/user` calls in contexts where React cache() is inactive
 * (such as Next.js Server Actions).
 * Request-scoped deduplication via React cache().
 */
export const getCurrentProfile = cache(async (existingUser?: User | null): Promise<ProfileWithRelations | null> => {
  const user = existingUser !== undefined ? existingUser : await getCurrentUser()
  if (!user) return null

  const supabase = await createClient()
  const { data: profile } = await supabase
    .from('profiles')
    .select(`
      *,
      designations:designation_id(id, name, code),
      roles:role_id(id, name, is_system, active),
      floors:floor_id(id, name, code)
    `)
    .eq('id', user.id)
    .single()

  if (!profile) return null

  const p = profile as unknown as ProfileWithRelations
  if (p.deleted_at) return null

  const floorIds: string[] = Array.isArray(p.floor_ids) && p.floor_ids.length > 0
    ? (p.floor_ids as string[])
    : (p.floor_id ? [p.floor_id] : [])

  if (floorIds.length > 0) {
    const { data: assignedFloors } = await supabase
      .from('floors')
      .select('id, code, name, description, active, sort_order')
      .in('id', floorIds)
      .eq('active', true)
      .order('sort_order', { ascending: true })

    p.assigned_floors = assignedFloors || []
  } else {
    p.assigned_floors = []
  }

  return p
})

/**
 * Returns full context: user, profile, permissions, and site admin flag.
 * Request-scoped deduplication via React cache().
 */
export const getCurrentUserFull = cache(async (): Promise<CurrentUser | null> => {
  const user = await getCurrentUser()
  if (!user) return null

  const profile = await getCurrentProfile(user)
  if (!profile) return null

  // Resolve permissions directly from the already-loaded profile+role relation
  // instead of re-querying `profiles` inside getUserPermissions(profile.id).
  const isActiveAccount = !profile.deleted_at && profile.account_state === 'active'
  const permissions = await resolvePermissionsFromProfileData(profile)
  const isSiteAdmin =
    isActiveAccount &&
    (profile.roles
      ? Boolean(profile.roles.active !== false && profile.roles.is_system && profile.roles.name === 'Site Admin')
      : profile.role_id
        ? await checkIsSiteAdmin(profile.id)
        : false)

  return {
    id: user.id,
    email: user.email || profile.email,
    profile,
    permissions,
    isSiteAdmin,
  }
})

/**
 * Route protection: requires authenticated session.
 */
export async function requireAuth(): Promise<CurrentUser> {
  const current = await getCurrentUserFull()
  if (!current) {
    redirect('/login')
  }
  return current
}

/**
 * Route protection: requires active account state.
 * Directs pending_activation, credential_reset_required, or disabled accounts appropriately.
 * Request-scoped deduplication via React cache().
 */
export const requireActiveAccount = cache(async (): Promise<CurrentUser> => {
  const current = await requireAuth()

  if (current.profile.deleted_at) {
    redirect('/login?error=deleted')
  }

  if (current.profile.account_state === 'disabled') {
    redirect('/login?error=disabled')
  }

  if (current.profile.account_state === 'pending_activation') {
    redirect('/activate')
  }

  if (current.profile.account_state === 'credential_reset_required') {
    redirect('/recover')
  }

  return current
})

/**
 * Non-redirecting active user resolver for API route handlers.
 * Returns null if unauthenticated, soft-deleted, or not in active state.
 */
export const getActiveApiActor = cache(async (): Promise<CurrentUser | null> => {
  const current = await getCurrentUserFull()
  if (!current) return null
  if (current.profile.deleted_at) return null
  if (current.profile.account_state !== 'active') return null
  if (current.profile.roles && current.profile.roles.active === false) return null
  return current
})

/**
 * Resolves an Employee ID to their associated Auth email server-side.
 * Used during login so users enter Employee ID instead of email.
 */
export async function resolveEmployeeId(
  employeeId: string
): Promise<{ id: string; email: string; accountState: string; isDeleted?: boolean } | null> {
  const admin = getAdminClient()
  let { data: profile, error } = await admin
    .from('profiles')
    .select('id, email, account_state, deleted_at')
    .ilike('employee_id', employeeId.trim())
    .maybeSingle()

  if (error && (error.code === '42703' || error.message?.includes('deleted_at'))) {
    const fallback = await admin
      .from('profiles')
      .select('id, email, account_state')
      .ilike('employee_id', employeeId.trim())
      .maybeSingle()
    profile = fallback.data as typeof profile
    error = fallback.error
  }

  if (error) {
    console.error('[auth] Employee lookup failed:', error.code, error.message)
    throw new Error('Employee lookup unavailable')
  }

  if (!profile) return null

  return {
    id: profile.id,
    email: profile.email,
    accountState: profile.account_state,
    isDeleted: Boolean((profile as { deleted_at?: string | null }).deleted_at),
  }
}

/**
 * Updates last_login_at timestamp.
 */
export async function updateLastLogin(userId: string): Promise<void> {
  try {
    const admin = getAdminClient()
    const { error } = await admin
      .from('profiles')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', userId)
      .is('deleted_at', null)

    if (error && (error.code === '42703' || error.message?.includes('deleted_at'))) {
      await admin
        .from('profiles')
        .update({ last_login_at: new Date().toISOString() })
        .eq('id', userId)
    }
  } catch (err) {
    console.error('Failed to update last login:', err)
  }
}

/**
 * Heartbeat: updates last_seen_at timestamp.
 */
export async function updateLastSeen(userId: string): Promise<void> {
  try {
    const admin = getAdminClient()
    const { error } = await admin
      .from('profiles')
      .update({ last_seen_at: new Date().toISOString() })
      .eq('id', userId)
      .is('deleted_at', null)

    if (error && (error.code === '42703' || error.message?.includes('deleted_at'))) {
      await admin
        .from('profiles')
        .update({ last_seen_at: new Date().toISOString() })
        .eq('id', userId)
    }
  } catch (err) {
    console.error('Failed to update last seen:', err)
  }
}
