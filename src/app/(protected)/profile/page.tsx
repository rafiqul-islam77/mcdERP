import { requireActiveAccount } from '@/lib/auth'
import { requireActorPermission } from '@/lib/permissions'
import { ProfileClient } from './_components/profile-client'

export default async function ProfilePage() {
  const user = await requireActiveAccount()
  await requireActorPermission(user, 'profile.view')

  return <ProfileClient user={user} />
}
