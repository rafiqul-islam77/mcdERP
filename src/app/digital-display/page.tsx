import type { Metadata } from 'next'
import { requireActiveAccount } from '@/lib/auth'
import { requirePermission } from '@/lib/permissions'
import { PERMISSIONS } from '@/lib/permissions/keys'
import { loadDigitalDisplayData } from '@/lib/digital-display/display-data-service'
import { DisplayRotation } from '@/components/digital-display/DisplayRotation'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Digital Display Board | GMS MCD ERP',
  description:
    'Live wall-mounted television monitoring display for the Material Control Department (MCD)',
}

export default async function DigitalDisplayPage() {
  const actor = await requireActiveAccount()
  if (!actor.isSiteAdmin) {
    await requirePermission(actor.profile.id, PERMISSIONS.DIGITAL_DISPLAY.VIEW)
  }

  const initialPayload = await loadDigitalDisplayData(actor, {
    includeOrganogram: false,
  })

  return (
    <DisplayRotation
      initialPayload={initialPayload}
      userId={actor.profile.id}
      permissionScope={actor.isSiteAdmin ? 'admin' : 'viewer'}
    />
  )
}
