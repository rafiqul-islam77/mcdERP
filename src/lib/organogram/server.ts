import { getAdminClient } from '@/lib/supabase/admin'
import {
  buildOrganogramTree,
  extractOrganogramGeneralSettings,
  ORGANOGRAM_SETTING_KEYS,
  parseOrganogramHierarchyConfig,
  type RawOrganogramEmployeeInput,
} from './hierarchy'
import type { OrganogramPagePayload, OrganogramRoleOption } from './types'

const ORGANOGRAM_KEYS = Object.values(ORGANOGRAM_SETTING_KEYS)

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined, col: string): boolean {
  if (!err) return false
  return err.code === '42703' || Boolean(err.message?.includes(col))
}

/**
 * Fetches all data needed for the Organogram view or System Settings live preview.
 * Callers MUST enforce authentication and RBAC (organogram.view or admin.settings.view) before calling.
 * Exposes ONLY non-sensitive employee fields (id, employee_id, name, role_id, avatar_path, designation name).
 */
export async function loadOrganogramData(options?: {
  includeRoles?: boolean
}): Promise<{
  payload: OrganogramPagePayload
  roles: OrganogramRoleOption[]
}> {
  const admin = getAdminClient()

  const [settingsRes, rolesRes, profilesRes] = await Promise.all([
    admin
      .from('system_settings')
      .select('setting_key, setting_value')
      .in('setting_key', ORGANOGRAM_KEYS),
    admin
      .from('roles')
      .select('id, name, description, is_system, active')
      .order('name', { ascending: true }),
    admin
      .from('profiles')
      .select(`
        id,
        employee_id,
        name,
        role_id,
        avatar_path,
        account_state,
        deleted_at,
        designations:designation_id(name)
      `)
      .is('deleted_at', null)
      .neq('account_state', 'disabled'),
  ])

  const settingsRows =
    settingsRes.error && ['42P01', 'PGRST205'].includes(settingsRes.error.code || '')
      ? []
      : (settingsRes.data ?? [])

  if (settingsRes.error && !['42P01', 'PGRST205'].includes(settingsRes.error.code || '')) {
    throw settingsRes.error
  }

  if (rolesRes.error) {
    throw rolesRes.error
  }

  let profileRows: RawOrganogramEmployeeInput[] = (profilesRes.data ?? []) as RawOrganogramEmployeeInput[]

  if (profilesRes.error) {
    if (
      isMissingColumnError(profilesRes.error, 'deleted_at') ||
      isMissingColumnError(profilesRes.error, 'avatar_path')
    ) {
      const fallbackRes = await admin
        .from('profiles')
        .select(`
          id,
          employee_id,
          name,
          role_id,
          account_state,
          designations:designation_id(name)
        `)
        .neq('account_state', 'disabled')

      if (fallbackRes.error) throw fallbackRes.error
      profileRows = (fallbackRes.data ?? []) as RawOrganogramEmployeeInput[]
    } else {
      throw profilesRes.error
    }
  }

  const settingsMap = new Map<string, string>()
  for (const row of settingsRows) {
    settingsMap.set(row.setting_key, row.setting_value)
  }

  const allRoles = (rolesRes.data ?? []) as OrganogramRoleOption[]
  const activeRoles = allRoles.filter((r) => r.active !== false)
  const general = extractOrganogramGeneralSettings(settingsMap)
  const hierarchy = parseOrganogramHierarchyConfig(settingsMap.get(ORGANOGRAM_SETTING_KEYS.HIERARCHY_CONFIG))

  const tree = buildOrganogramTree({
    roles: activeRoles,
    employees: profileRows,
    hierarchy,
  })

  return {
    payload: {
      general,
      hierarchy,
      tree,
      generatedAt: new Date().toISOString(),
    },
    roles: options?.includeRoles ? activeRoles : [],
  }
}
