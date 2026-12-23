import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission } from '@/lib/permissions'
import { getAuthorizedContextAction } from '@/app/actions/daily-entry'
import { DashboardClient } from '@/components/dashboard/dashboard-client'
import { getDhakaTodayStr } from '@/lib/date/dhaka'

export const metadata = {
  title: 'Dashboard | GMS MCD ERP',
  description: 'Enterprise needle management and inventory analytics dashboard',
}

export default async function DashboardPage() {
  const user = await requireActiveAccount()
  await requireActorPermission(user, 'dashboard.view')

  const contextRes = await getAuthorizedContextAction(user, { includeAllActiveFloors: false })
  const initialFloors =
    contextRes.success && contextRes.data ? contextRes.data.floors : []
  const allowedCategories =
    contextRes.success && contextRes.data ? contextRes.data.allowedCategories : []

  // Default to current business date in Asia/Dhaka
  const today = getDhakaTodayStr()

  return (
    <DashboardClient
      initialFloors={initialFloors}
      allowedCategories={allowedCategories}
      initialDate={today}
      userId={user.profile.id}
      isSiteAdmin={user.isSiteAdmin}
    />
  )
}
