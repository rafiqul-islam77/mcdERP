import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission } from '@/lib/permissions'
import { getAuthorizedDailyReportContextAction } from '@/app/actions/reports'
import { DailyReportClient } from '@/components/reports/daily-report-client'
import { Metadata } from 'next'
import type { DailyEntryCategory } from '@/types'

export const metadata: Metadata = {
  title: 'Daily Report (New Needle) | GMS ERP',
}

export default async function NewNeedleDailyReportPage() {
  const user = await requireActiveAccount()
  if (!user.isSiteAdmin) {
    await requireActorPermission(user, 'broken.daily_report.view')
  }

  const contextRes = await getAuthorizedDailyReportContextAction(user)
  const floors = contextRes.success && contextRes.data ? contextRes.data.floors : []
  const allowedCategories: DailyEntryCategory[] =
    contextRes.success && contextRes.data ? contextRes.data.allowedCategories : ['NEW']

  return (
    <DailyReportClient
      defaultCategory="NEW"
      initialFloors={floors}
      allowedCategories={allowedCategories}
      userPermissions={user.permissions || []}
      isSiteAdmin={user.isSiteAdmin}
    />
  )
}
