import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission } from '@/lib/permissions'
import { getAuthorizedMonthlyReportContextAction } from '@/app/actions/reports'
import { MonthlyReportClient } from '@/components/reports/monthly-report-client'
import { Metadata } from 'next'
import type { DailyEntryCategory } from '@/types'

export const metadata: Metadata = {
  title: 'Monthly Report (Regular Needle) | GMS ERP',
}

export default async function RegularNeedleMonthlyReportPage() {
  const user = await requireActiveAccount()
  if (!user.isSiteAdmin) {
    await requireActorPermission(user, 'needle.monthly_report.view')
  }

  const contextRes = await getAuthorizedMonthlyReportContextAction(user)
  const floors = contextRes.success && contextRes.data ? contextRes.data.floors : []
  const allowedCategories: DailyEntryCategory[] =
    contextRes.success && contextRes.data ? contextRes.data.allowedCategories : ['RUNNING']

  return (
    <MonthlyReportClient
      defaultCategory="RUNNING"
      initialFloors={floors}
      allowedCategories={allowedCategories}
      userPermissions={user.permissions || []}
      isSiteAdmin={user.isSiteAdmin}
    />
  )
}
