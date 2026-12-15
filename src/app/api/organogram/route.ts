import { NextRequest, NextResponse } from 'next/server'
import { getActiveApiActor } from '@/lib/auth'
import { hasPermission } from '@/lib/permissions'
import { PERMISSIONS } from '@/lib/permissions/keys'
import { loadOrganogramData } from '@/lib/organogram/server'
import { buildDigitalDisplayOrganogramView } from '@/lib/organogram/display-view'

export const dynamic = 'force-dynamic'

/**
 * Returns role-hierarchy Organogram data for authorized viewers.
 * - Default (scope=full): requires organogram.view (or Site Admin), returns full OrganogramPagePayload.
 * - Display (scope=display): requires digital_display.view or organogram.view, returns sanitized view without employee_id.
 */
export async function GET(request: NextRequest) {
  const actor = await getActiveApiActor()
  if (!actor) {
    return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 })
  }

  const maybeReq = request as NextRequest | undefined
  const scopeParam = maybeReq?.nextUrl?.searchParams?.get('scope') ?? null
  const scope = scopeParam === 'display' ? 'display' : 'full'

  const [canViewOrganogram, canViewDisplay] = await Promise.all([
    actor.isSiteAdmin
      ? Promise.resolve(true)
      : hasPermission(actor.profile.id, PERMISSIONS.ORGANOGRAM.VIEW),
    scope === 'display' && !actor.isSiteAdmin
      ? hasPermission(actor.profile.id, PERMISSIONS.DIGITAL_DISPLAY.VIEW)
      : Promise.resolve(false),
  ])

  const isAuthorized =
    scope === 'display' ? canViewOrganogram || canViewDisplay : canViewOrganogram

  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: You do not have permission to view the Organogram.' },
      { status: 403 }
    )
  }

  try {
    const { payload } = await loadOrganogramData()
    const data =
      scope === 'display' ? buildDigitalDisplayOrganogramView(payload) : payload

    return NextResponse.json(
      { success: true, data },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    )
  } catch (err: unknown) {
    console.error('[GET /api/organogram] error:', err)
    return NextResponse.json(
      { success: false, error: 'Unable to load Organogram data.' },
      { status: 500 }
    )
  }
}
