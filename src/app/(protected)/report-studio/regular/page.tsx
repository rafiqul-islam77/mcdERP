import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission, actorHasPermission } from '@/lib/permissions'
import { getAuthorizedContextAction } from '@/app/actions/daily-entry'
import { RegularReportClient } from '@/components/reports/regular-report-client'
import type { DailyEntryCategory, Floor } from '@/types'

export default async function ReportStudioRegularPage() {
  const user = await requireActiveAccount()
  await requireActorPermission(user, 'report_studio.regular.view')

  const contextRes = await getAuthorizedContextAction(user, { includeAllActiveFloors: false })
  const floors: Floor[] = contextRes.success && contextRes.data ? contextRes.data.floors : []

  // Check category-specific view permissions using already-resolved actor context
  const [canDaily, canMonthly, canNeedleDaily, canNeedleMonthly, canBrokenDaily, canBrokenMonthly, canIdleDaily, canIdleMonthly] =
    await Promise.all([
      actorHasPermission(user, 'daily_report.view'),
      actorHasPermission(user, 'monthly_report.view'),
      actorHasPermission(user, 'needle.daily_report.view'),
      actorHasPermission(user, 'needle.monthly_report.view'),
      actorHasPermission(user, 'broken.daily_report.view'),
      actorHasPermission(user, 'broken.monthly_report.view'),
      actorHasPermission(user, 'idle.daily_report.view'),
      actorHasPermission(user, 'idle.monthly_report.view'),
    ])

  const canRunning = user.isSiteAdmin || canNeedleDaily || canNeedleMonthly || canDaily || canMonthly
  const canNew = user.isSiteAdmin || canBrokenDaily || canBrokenMonthly || canDaily || canMonthly
  const canIdle = user.isSiteAdmin || canIdleDaily || canIdleMonthly || canDaily || canMonthly

  const allowedCategories: DailyEntryCategory[] = [
    ...(canRunning ? ['RUNNING' as const] : []),
    ...(canNew ? ['NEW' as const] : []),
    ...(canIdle ? ['IDLE' as const] : []),
  ]

  return (
    <div className="p-6">
      <RegularReportClient
        initialFloors={floors}
        allowedCategories={allowedCategories}
        isSiteAdmin={user.isSiteAdmin}
      />
    </div>
  )
}
