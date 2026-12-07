import { NextResponse } from 'next/server'
import { getActiveApiActor } from '@/lib/auth'
import { hasPermission } from '@/lib/permissions'
import { PERMISSIONS } from '@/lib/permissions/keys'
import { loadDigitalDisplayData } from '@/lib/digital-display/display-data-service'

export const dynamic = 'force-dynamic'

/**
 * Read-only Digital Display Board endpoint for periodic reconciliation & Realtime updates.
 * Strictly requires an active session and digital_display.view (or Site Admin).
 */
export async function GET() {
  const actor = await getActiveApiActor()
  if (!actor) {
    return NextResponse.json(
      { success: false, error: 'Authentication required.' },
      { status: 401 }
    )
  }

  const canView =
    actor.isSiteAdmin ||
    (await hasPermission(actor.profile.id, PERMISSIONS.DIGITAL_DISPLAY.VIEW))

  if (!canView) {
    return NextResponse.json(
      {
        success: false,
        error: 'Unauthorized: Digital Display Board view permission required.',
      },
      { status: 403 }
    )
  }

  try {
    const payload = await loadDigitalDisplayData(actor)
    return NextResponse.json(
      { success: true, data: payload },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    )
  } catch (err: unknown) {
    console.error('[GET /api/digital-display] error:', err)
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to load Digital Display data.',
      },
      { status: 500 }
    )
  }
}
