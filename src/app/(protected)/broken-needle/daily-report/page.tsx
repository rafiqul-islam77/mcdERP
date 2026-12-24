import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission } from '@/lib/permissions'
import { ModulePlaceholder } from '@/components/layout/module-placeholder'

export default async function BrokenNeedleDailyReportPage() {
  const user = await requireActiveAccount()
  await requireActorPermission(user, 'broken.daily_report.view')

  return (
    <ModulePlaceholder
      moduleName="Broken Needle"
      pageName="Broken Needle Daily Report"
      permissionKey="broken.daily_report.view"
      description="Daily broken needle summary reports will be implemented in Phase 2."
    />
  )
}
