import type { Metadata } from 'next'
import { requireActiveAccount } from '@/lib/auth'
import { hasPermission, requirePermission } from '@/lib/permissions'
import { PERMISSIONS } from '@/lib/permissions/keys'
import { loadOrganogramData } from '@/lib/organogram/server'
import { OrganogramPageClient } from '@/components/organogram/organogram-page-client'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Organogram | GMS MCD ERP',
  description: 'Dynamic role-based organizational hierarchy chart',
}

export default async function OrganogramPage() {
  const user = await requireActiveAccount()
  if (!user.isSiteAdmin) {
    await requirePermission(user.profile.id, PERMISSIONS.ORGANOGRAM.VIEW)
  }

  const [{ payload }, canViewSettings] = await Promise.all([
    loadOrganogramData(),
    user.isSiteAdmin
      ? Promise.resolve(true)
      : hasPermission(user.profile.id, PERMISSIONS.ADMIN.SETTINGS.VIEW),
  ])

  return <OrganogramPageClient initialData={payload} canAccessSettings={canViewSettings} />
}
