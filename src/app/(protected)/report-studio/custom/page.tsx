import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission } from '@/lib/permissions'
import { ModulePlaceholder } from '@/components/layout/module-placeholder'

export default async function ReportStudioCustomPage() {
  const user = await requireActiveAccount()
  await requireActorPermission(user, 'report_studio.custom.view')

  return (
    <ModulePlaceholder
      moduleName="Report Studio"
      pageName="Dynamic Custom Reports Builder"
      permissionKey="report_studio.custom.view"
      description="Dynamic custom report designer, field selector, filters, and custom export engine will be implemented in Phase 2."
    />
  )
}
