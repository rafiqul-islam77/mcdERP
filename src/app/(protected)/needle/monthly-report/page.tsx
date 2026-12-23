import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission } from '@/lib/permissions'
import { ModulePlaceholder } from '@/components/layout/module-placeholder'

export default async function NeedleMonthlyReportPage() {
  const user = await requireActiveAccount()
  await requireActorPermission(user, 'needle.monthly_report.view')

  return (
    <ModulePlaceholder
      moduleName="Needle Management"
      pageName="Monthly Needle Report"
      permissionKey="needle.monthly_report.view"
      description="Monthly needle opening, closing, consumption, and carry-forward reports will be implemented in Phase 2."
    />
  )
}
