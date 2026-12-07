import { NextResponse } from 'next/server'
import { getActiveApiActor } from '@/lib/auth'
import { hasPermission } from '@/lib/permissions'
import { PERMISSIONS } from '@/lib/permissions/keys'
import { loadOrganogramData } from '@/lib/organogram/server'

export const dynamic = 'force-dynamic'

/**
 * Returns sanitized, role-hierarchy Organogram data for authorized viewers.
 */
export async function GET() {
  const actor = await getActiveApiActor()
  if (!actor) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 })
  }

  const canView =
    actor.isSiteAdmin || (await hasPermission(actor.profile.id, PERMISSIONS.ORGANOGRAM.VIEW))

  if (!canView) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: You do not have permission to view the Organogram.' },
      { status: 403 }
    )
  }

  try {
    const { payload } = await loadOrganogramData()
    return NextResponse.json(
      { success: true, data: payload },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    )
  } catch (err: any) {
    console.error('[GET /api/organogram] error:', err)
    return NextResponse.json(
      { success: false, error: 'Unable to load Organogram data.' },
      { status: 500 }
    )
  }
}
