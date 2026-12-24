import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission, actorHasPermission } from '@/lib/permissions'
import { getAdminClient } from '@/lib/supabase/admin'
import { DesignationManager } from '@/components/admin/designation-form'
import type { Designation } from '@/types'

export default async function DesignationsPage() {
  const user = await requireActiveAccount()
  await requireActorPermission(user, 'admin.designations.view')

  const admin = getAdminClient()
  const { data: designations } = await admin
    .from('designations')
    .select('*')
    .order('sort_order', { ascending: true })

  const [canCreate, canEdit] = await Promise.all([
    actorHasPermission(user, 'admin.designations.create'),
    actorHasPermission(user, 'admin.designations.edit'),
  ])

  return (
    <DesignationManager
      designations={(designations as Designation[]) || []}
      canCreate={canCreate}
      canEdit={canEdit}
    />
  )
}
