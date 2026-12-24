'use server'

import { getAdminClient } from '@/lib/supabase/admin'
import { requireActiveAccount } from '@/lib/auth'
import { hasPermission } from '@/lib/permissions'
import { createAuditLog } from '@/lib/audit'
import { revalidatePath } from 'next/cache'
import {
  PUBLIC_SETTING_KEYS_ALLOWLIST,
  REF_CACHE_TAGS,
  revalidateReferenceTags,
} from '@/lib/cache/reference-cache'
import {
  buildOrganogramTree,
  DEFAULT_ORGANOGRAM_GENERAL_SETTINGS,
  extractOrganogramGeneralSettings,
  ORGANOGRAM_SETTING_KEYS,
  parseOrganogramHierarchyConfig,
  validateOrganogramHierarchyConfig,
  type RawOrganogramEmployeeInput,
} from '@/lib/organogram/hierarchy'
import { loadOrganogramData } from '@/lib/organogram/server'
import {
  ALL_DIGITAL_DISPLAY_SETTING_KEYS,
  DIGITAL_DISPLAY_SETTING_KEYS,
  DIGITAL_DISPLAY_SETTING_META,
  extractDigitalDisplaySettings,
  validateDigitalDisplaySettingsInput,
} from '@/lib/digital-display/display-settings'
import type { DigitalDisplaySettings } from '@/lib/digital-display/display-types'
import type {
  OrganogramGeneralSettings,
  OrganogramPagePayload,
  OrganogramRoleNodeConfig,
} from '@/lib/organogram/types'
import type { ActionResult, SystemSetting } from '@/types'

const DASHBOARD_SETTING_META: Record<
  string,
  { label: string; description: string; section: string; setting_type: string }
> = {
  total_needle_booth: {
    label: 'Total Needle Booth',
    description: 'Configured factory-wide count of needle booths displayed on the Dashboard',
    section: 'dashboard',
    setting_type: 'integer',
  },
  total_manpower: {
    label: 'Total Manpower',
    description: 'Configured factory-wide needle section manpower displayed on the Dashboard',
    section: 'dashboard',
    setting_type: 'integer',
  },
}

const DEFAULT_SETTINGS: SystemSetting[] = [
  // RUNNING
  {
    id: 'daily_report.running.document_no',
    setting_key: 'daily_report.running.document_no',
    setting_value: 'QA/03/310',
    setting_type: 'string',
    section: 'daily_report',
    label: 'Document No.',
    description: 'Document identification number for Regular Needle Present Balance reports',
    updated_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'daily_report.running.version_no',
    setting_key: 'daily_report.running.version_no',
    setting_value: '01/2026',
    setting_type: 'string',
    section: 'daily_report',
    label: 'Version No.',
    description: 'Document version number for Regular Needle Present Balance reports',
    updated_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  // NEW
  {
    id: 'daily_report.new.document_no',
    setting_key: 'daily_report.new.document_no',
    setting_value: 'QA/03/310',
    setting_type: 'string',
    section: 'daily_report',
    label: 'Document No.',
    description: 'Document identification number for New Needle Present Balance reports',
    updated_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'daily_report.new.version_no',
    setting_key: 'daily_report.new.version_no',
    setting_value: '01/2026',
    setting_type: 'string',
    section: 'daily_report',
    label: 'Version No.',
    description: 'Document version number for New Needle Present Balance reports',
    updated_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  // IDLE
  {
    id: 'daily_report.idle.document_no',
    setting_key: 'daily_report.idle.document_no',
    setting_value: 'QA/03/310',
    setting_type: 'string',
    section: 'daily_report',
    label: 'Document No.',
    description: 'Document identification number for Idle Needle Present Balance reports',
    updated_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'daily_report.idle.version_no',
    setting_key: 'daily_report.idle.version_no',
    setting_value: '01/2026',
    setting_type: 'string',
    section: 'daily_report',
    label: 'Version No.',
    description: 'Document version number for Idle Needle Present Balance reports',
    updated_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  // DASHBOARD GENERAL INFORMATION (unset by default -> empty string)
  {
    id: 'total_needle_booth',
    setting_key: 'total_needle_booth',
    setting_value: '',
    setting_type: 'integer',
    section: 'dashboard',
    label: 'Total Needle Booth',
    description: DASHBOARD_SETTING_META.total_needle_booth.description,
    updated_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'total_manpower',
    setting_key: 'total_manpower',
    setting_value: '',
    setting_type: 'integer',
    section: 'dashboard',
    label: 'Total Manpower',
    description: DASHBOARD_SETTING_META.total_manpower.description,
    updated_by: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
]

async function actorHasPerm(
  actor: { isSiteAdmin: boolean; profile: { id: string }; permissions?: string[] },
  key: string
): Promise<boolean> {
  if (actor.isSiteAdmin) return true
  if (Array.isArray(actor.permissions)) {
    return actor.permissions.includes(key)
  }
  return hasPermission(actor.profile.id, key)
}

/**
 * Fetch all system settings. Protected by admin.settings.view or site admin.
 */
export async function getSystemSettingsAction(): Promise<ActionResult<SystemSetting[]>> {
  const actor = await requireActiveAccount()
  const canView = await actorHasPerm(actor, 'admin.settings.view')

  if (!canView) {
    return { success: false, error: 'Unauthorized: You do not have permission to view system settings.' }
  }

  const admin = getAdminClient()

  try {
    const { data, error } = await admin
      .from('system_settings')
      .select('*')
      .order('section', { ascending: true })
      .order('setting_key', { ascending: true })

    if (error) {
      if (['42P01', 'PGRST205'].includes(error.code)) {
        return { success: true, data: DEFAULT_SETTINGS }
      }
      throw error
    }

    const existingMap = new Map<string, string>()
    for (const item of (data || []) as SystemSetting[]) {
      existingMap.set(item.setting_key, item.setting_value)
    }

    // Legacy fallback
    const legacyDoc = existingMap.get('daily_report.document_no') || 'QA/03/310'
    const legacyVer = existingMap.get('daily_report.version_no') || '01/2026'

    const nowIso = new Date().toISOString()

    const categorySettings: SystemSetting[] = [
      {
        id: 'daily_report.running.document_no',
        setting_key: 'daily_report.running.document_no',
        setting_value: existingMap.get('daily_report.running.document_no') || legacyDoc,
        setting_type: 'string',
        section: 'daily_report',
        label: 'Document No.',
        description: 'Document identification number for Regular Needle Present Balance reports',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'daily_report.running.version_no',
        setting_key: 'daily_report.running.version_no',
        setting_value: existingMap.get('daily_report.running.version_no') || legacyVer,
        setting_type: 'string',
        section: 'daily_report',
        label: 'Version No.',
        description: 'Document version number for Regular Needle Present Balance reports',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'daily_report.new.document_no',
        setting_key: 'daily_report.new.document_no',
        setting_value: existingMap.get('daily_report.new.document_no') || legacyDoc,
        setting_type: 'string',
        section: 'daily_report',
        label: 'Document No.',
        description: 'Document identification number for New Needle Present Balance reports',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'daily_report.new.version_no',
        setting_key: 'daily_report.new.version_no',
        setting_value: existingMap.get('daily_report.new.version_no') || legacyVer,
        setting_type: 'string',
        section: 'daily_report',
        label: 'Version No.',
        description: 'Document version number for New Needle Present Balance reports',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'daily_report.idle.document_no',
        setting_key: 'daily_report.idle.document_no',
        setting_value: existingMap.get('daily_report.idle.document_no') || legacyDoc,
        setting_type: 'string',
        section: 'daily_report',
        label: 'Document No.',
        description: 'Document identification number for Idle Needle Present Balance reports',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'daily_report.idle.version_no',
        setting_key: 'daily_report.idle.version_no',
        setting_value: existingMap.get('daily_report.idle.version_no') || legacyVer,
        setting_type: 'string',
        section: 'daily_report',
        label: 'Version No.',
        description: 'Document version number for Idle Needle Present Balance reports',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'total_needle_booth',
        setting_key: 'total_needle_booth',
        setting_value: existingMap.has('total_needle_booth')
          ? (existingMap.get('total_needle_booth') ?? '')
          : '',
        setting_type: 'integer',
        section: 'dashboard',
        label: 'Total Needle Booth',
        description: DASHBOARD_SETTING_META.total_needle_booth.description,
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'total_manpower',
        setting_key: 'total_manpower',
        setting_value: existingMap.has('total_manpower')
          ? (existingMap.get('total_manpower') ?? '')
          : '',
        setting_type: 'integer',
        section: 'dashboard',
        label: 'Total Manpower',
        description: DASHBOARD_SETTING_META.total_manpower.description,
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: ORGANOGRAM_SETTING_KEYS.TITLE,
        setting_key: ORGANOGRAM_SETTING_KEYS.TITLE,
        setting_value:
          existingMap.get(ORGANOGRAM_SETTING_KEYS.TITLE) ||
          DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.title,
        setting_type: 'string',
        section: 'organogram',
        label: 'Organogram Title',
        description: 'Main heading displayed at the top of the Organogram page',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: ORGANOGRAM_SETTING_KEYS.SUBTITLE,
        setting_key: ORGANOGRAM_SETTING_KEYS.SUBTITLE,
        setting_value: existingMap.has(ORGANOGRAM_SETTING_KEYS.SUBTITLE)
          ? (existingMap.get(ORGANOGRAM_SETTING_KEYS.SUBTITLE) ?? '')
          : DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.subtitle,
        setting_type: 'string',
        section: 'organogram',
        label: 'Organogram Subtitle',
        description: 'Subtitle displayed below the Organogram title',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: ORGANOGRAM_SETTING_KEYS.DEPARTMENT_NAME,
        setting_key: ORGANOGRAM_SETTING_KEYS.DEPARTMENT_NAME,
        setting_value: existingMap.has(ORGANOGRAM_SETTING_KEYS.DEPARTMENT_NAME)
          ? (existingMap.get(ORGANOGRAM_SETTING_KEYS.DEPARTMENT_NAME) ?? '')
          : DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.departmentName,
        setting_type: 'string',
        section: 'organogram',
        label: 'Department Name',
        description: 'Department name badge shown on the Organogram',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: ORGANOGRAM_SETTING_KEYS.SHOW_EMPLOYEE_ID,
        setting_key: ORGANOGRAM_SETTING_KEYS.SHOW_EMPLOYEE_ID,
        setting_value:
          existingMap.get(ORGANOGRAM_SETTING_KEYS.SHOW_EMPLOYEE_ID) ||
          String(DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.showEmployeeId),
        setting_type: 'boolean',
        section: 'organogram',
        label: 'Show Employee ID',
        description: 'Display Employee ID on Organogram employee cards',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: ORGANOGRAM_SETTING_KEYS.SHOW_DESIGNATION,
        setting_key: ORGANOGRAM_SETTING_KEYS.SHOW_DESIGNATION,
        setting_value:
          existingMap.get(ORGANOGRAM_SETTING_KEYS.SHOW_DESIGNATION) ||
          String(DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.showDesignation),
        setting_type: 'boolean',
        section: 'organogram',
        label: 'Show Designation',
        description: 'Display designation title on Organogram employee cards',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: ORGANOGRAM_SETTING_KEYS.SHOW_DEPARTMENT,
        setting_key: ORGANOGRAM_SETTING_KEYS.SHOW_DEPARTMENT,
        setting_value:
          existingMap.get(ORGANOGRAM_SETTING_KEYS.SHOW_DEPARTMENT) ||
          String(DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.showDepartment),
        setting_type: 'boolean',
        section: 'organogram',
        label: 'Show Department',
        description: 'Display configured Department Name badge on the Organogram',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: ORGANOGRAM_SETTING_KEYS.HIERARCHY_CONFIG,
        setting_key: ORGANOGRAM_SETTING_KEYS.HIERARCHY_CONFIG,
        setting_value: existingMap.get(ORGANOGRAM_SETTING_KEYS.HIERARCHY_CONFIG) || '[]',
        setting_type: 'json',
        section: 'organogram',
        label: 'Organogram Role Hierarchy',
        description: 'Configured role hierarchy structure for the Organogram',
        updated_by: null,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ]

    return { success: true, data: categorySettings }
  } catch (err: any) {
    console.error('[getSystemSettingsAction] error:', err)
    return { success: true, data: DEFAULT_SETTINGS }
  }
}

/**
 * Update system settings. Protected by admin.settings.edit or site admin.
 */
export async function updateSystemSettingsAction(
  updates: { setting_key: string; setting_value: string }[]
): Promise<ActionResult> {
  const actor = await requireActiveAccount()
  const canEdit = await actorHasPerm(actor, 'admin.settings.edit')

  if (!canEdit) {
    return { success: false, error: 'Unauthorized: You do not have permission to modify system settings.' }
  }

  if (!updates || updates.length === 0) {
    return { success: false, error: 'No settings provided to update.' }
  }

  // Validate values per setting type
  for (const item of updates) {
    const trimmed = (item.setting_value ?? '').trim()
    if (item.setting_key in DASHBOARD_SETTING_META) {
      // Allow empty string (clears/unsets to "Not Available"), or strictly non-negative whole integer (including "0")
      if (trimmed !== '' && !/^\d+$/.test(trimmed)) {
        const label = DASHBOARD_SETTING_META[item.setting_key].label
        return {
          success: false,
          error: `${label} must be a non-negative whole number (0 or greater).`,
        }
      }
    } else if (!trimmed) {
      return { success: false, error: `Setting value for ${item.setting_key} cannot be empty.` }
    }
  }

  const admin = getAdminClient()

  try {
    // 1. Fetch current values for audit comparison
    const keys = updates.map((u) => u.setting_key)
    const { data: existingData } = await admin
      .from('system_settings')
      .select('setting_key, setting_value')
      .in('setting_key', keys)

    const existingMap = new Map<string, string>()
    for (const item of existingData || []) {
      existingMap.set(item.setting_key, item.setting_value)
    }

    // 2. Upsert (or clear) each setting
    for (const update of updates) {
      const trimmed = (update.setting_value ?? '').trim()
      const dashboardMeta = DASHBOARD_SETTING_META[update.setting_key]
      const isDashboardInt = Boolean(dashboardMeta)

      if (isDashboardInt && trimmed === '') {
        // Unset value: remove existing row if previously stored, otherwise skip no-op
        if (existingMap.has(update.setting_key)) {
          const oldVal = existingMap.get(update.setting_key) ?? ''
          const { error: delErr } = await admin
            .from('system_settings')
            .delete()
            .eq('setting_key', update.setting_key)

          if (delErr) throw delErr

          if (oldVal !== '') {
            await createAuditLog({
              actorUserId: actor.profile.id,
              eventType: 'SYSTEM_SETTING_UPDATED',
              entityType: 'system_settings',
              entityId: update.setting_key,
              oldData: { [update.setting_key]: oldVal },
              newData: { [update.setting_key]: null },
              metadata: {
                label: dashboardMeta.label,
                change: `${oldVal} → Not Available`,
                changed_by: actor.profile.name,
              },
            })
          }
        }
        continue
      }

      const cleanVal = isDashboardInt ? String(parseInt(trimmed, 10)) : trimmed
      const oldVal = existingMap.get(update.setting_key) ?? ''

      const upsertPayload: Record<string, unknown> = {
        setting_key: update.setting_key,
        setting_value: cleanVal,
        updated_by: actor.profile.id,
        updated_at: new Date().toISOString(),
      }

      if (dashboardMeta) {
        upsertPayload.setting_type = dashboardMeta.setting_type
        upsertPayload.section = dashboardMeta.section
        upsertPayload.label = dashboardMeta.label
        upsertPayload.description = dashboardMeta.description
      }

      const { error: upsertErr } = await admin
        .from('system_settings')
        .upsert(upsertPayload, { onConflict: 'setting_key' })

      if (upsertErr) {
        throw upsertErr
      }

      // 3. Record Audit Log for change
      if (!isDashboardInt || oldVal !== cleanVal) {
        await createAuditLog({
          actorUserId: actor.profile.id,
          eventType: 'SYSTEM_SETTING_UPDATED',
          entityType: 'system_settings',
          entityId: update.setting_key,
          oldData: { [update.setting_key]: oldVal || (isDashboardInt ? null : '') },
          newData: { [update.setting_key]: cleanVal },
          metadata: dashboardMeta
            ? {
                label: dashboardMeta.label,
                change: `${oldVal !== '' ? oldVal : 'Not Available'} → ${cleanVal}`,
                changed_by: actor.profile.name,
              }
            : undefined,
        })
      }
    }

    if (updates.some((u) => PUBLIC_SETTING_KEYS_ALLOWLIST.includes(u.setting_key))) {
      revalidateReferenceTags([REF_CACHE_TAGS.SETTINGS_PUBLIC])
    }
    revalidatePath('/administration/system-settings')
    revalidatePath('/dashboard')
    return { success: true, message: 'Settings saved successfully.' }
  } catch (err: any) {
    console.error('[updateSystemSettingsAction] error:', err)
    return { success: false, error: err.message || 'Failed to update system settings.' }
  }
}

const ORGANOGRAM_SETTING_META: Record<
  string,
  { label: string; description: string; section: string; setting_type: string }
> = {
  [ORGANOGRAM_SETTING_KEYS.TITLE]: {
    label: 'Organogram Title',
    description: 'Main heading displayed at the top of the Organogram page',
    section: 'organogram',
    setting_type: 'string',
  },
  [ORGANOGRAM_SETTING_KEYS.SUBTITLE]: {
    label: 'Organogram Subtitle',
    description: 'Subtitle or descriptive tagline displayed below the Organogram title',
    section: 'organogram',
    setting_type: 'string',
  },
  [ORGANOGRAM_SETTING_KEYS.DEPARTMENT_NAME]: {
    label: 'Department Name',
    description: 'Department name displayed on the Organogram when enabled',
    section: 'organogram',
    setting_type: 'string',
  },
  [ORGANOGRAM_SETTING_KEYS.SHOW_EMPLOYEE_ID]: {
    label: 'Show Employee ID',
    description: 'Display Employee ID badge on Organogram employee cards',
    section: 'organogram',
    setting_type: 'boolean',
  },
  [ORGANOGRAM_SETTING_KEYS.SHOW_DESIGNATION]: {
    label: 'Show Designation',
    description: 'Display designation title on Organogram employee cards',
    section: 'organogram',
    setting_type: 'boolean',
  },
  [ORGANOGRAM_SETTING_KEYS.SHOW_DEPARTMENT]: {
    label: 'Show Department',
    description: 'Display Department Name badge on the Organogram',
    section: 'organogram',
    setting_type: 'boolean',
  },
  [ORGANOGRAM_SETTING_KEYS.HIERARCHY_CONFIG]: {
    label: 'Organogram Role Hierarchy',
    description: 'JSON configuration defining role hierarchy, labels, order, and visibility',
    section: 'organogram',
    setting_type: 'json',
  },
}

/**
 * Generates an unsaved Organogram preview using live employees/roles and proposed settings.
 * Restricted strictly to System Settings viewers/editors (admin.settings.view / Site Admin).
 */
export async function getOrganogramPreviewDataAction(input: {
  general: OrganogramGeneralSettings
  hierarchy: OrganogramRoleNodeConfig[]
}): Promise<ActionResult<OrganogramPagePayload>> {
  const actor = await requireActiveAccount()
  const [canSettingsView, canSettingsEdit] = await Promise.all([
    actorHasPerm(actor, 'admin.settings.view'),
    actorHasPerm(actor, 'admin.settings.edit'),
  ])
  const canView = canSettingsView || canSettingsEdit

  if (!canView) {
    return { success: false, error: 'Unauthorized: System Settings access required to preview.' }
  }

  try {
    const validation = validateOrganogramHierarchyConfig(input.hierarchy)
    if (!validation.valid) {
      return { success: false, error: validation.errors[0] || 'Invalid Organogram hierarchy.' }
    }

    const admin = getAdminClient()
    const [{ roles }, profilesRes] = await Promise.all([
      loadOrganogramData({ includeRoles: true }),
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

    let profileRows: RawOrganogramEmployeeInput[] = (profilesRes.data ?? []) as RawOrganogramEmployeeInput[]
    if (profilesRes.error) {
      if (profilesRes.error.code === '42703') {
        const fallback = await admin
          .from('profiles')
          .select('id, employee_id, name, role_id, account_state, designations:designation_id(name)')
          .neq('account_state', 'disabled')
        if (fallback.error) throw fallback.error
        profileRows = (fallback.data ?? []) as RawOrganogramEmployeeInput[]
      } else {
        throw profilesRes.error
      }
    }

    const sanitizedGeneral: OrganogramGeneralSettings = {
      title: (input.general.title || '').trim() || DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.title,
      subtitle: (input.general.subtitle || '').trim(),
      departmentName: (input.general.departmentName || '').trim(),
      showEmployeeId: Boolean(input.general.showEmployeeId),
      showDesignation: Boolean(input.general.showDesignation),
      showDepartment: Boolean(input.general.showDepartment),
    }

    const tree = buildOrganogramTree({
      roles,
      employees: profileRows as any,
      hierarchy: validation.normalized,
    })

    return {
      success: true,
      data: {
        general: sanitizedGeneral,
        hierarchy: validation.normalized,
        tree,
        generatedAt: new Date().toISOString(),
      },
    }
  } catch (err: any) {
    console.error('[getOrganogramPreviewDataAction] error:', err)
    return { success: false, error: err?.message || 'Failed to generate Organogram preview.' }
  }
}

/**
 * Validates and persists Organogram General Settings & Role Hierarchy Configuration.
 * Strictly gated by admin.settings.edit (or Site Admin).
 */
export async function saveOrganogramSettingsAction(input: {
  general: OrganogramGeneralSettings
  hierarchy: OrganogramRoleNodeConfig[]
}): Promise<
  ActionResult<{
    general: OrganogramGeneralSettings
    hierarchy: OrganogramRoleNodeConfig[]
  }>
> {
  const actor = await requireActiveAccount()
  const canEdit = await actorHasPerm(actor, 'admin.settings.edit')

  if (!canEdit) {
    return {
      success: false,
      error: 'Unauthorized: You do not have permission to modify Organogram settings.',
    }
  }

  const title = (input.general?.title ?? '').trim()
  const subtitle = (input.general?.subtitle ?? '').trim()
  const departmentName = (input.general?.departmentName ?? '').trim()

  if (!title) {
    return { success: false, error: 'Organogram Title cannot be empty.' }
  }
  if (title.length > 100) {
    return { success: false, error: 'Organogram Title cannot exceed 100 characters.' }
  }
  if (subtitle.length > 160) {
    return { success: false, error: 'Organogram Subtitle cannot exceed 160 characters.' }
  }
  if (departmentName.length > 100) {
    return { success: false, error: 'Department Name cannot exceed 100 characters.' }
  }

  const sanitizedGeneral: OrganogramGeneralSettings = {
    title,
    subtitle,
    departmentName,
    showEmployeeId: Boolean(input.general?.showEmployeeId),
    showDesignation: Boolean(input.general?.showDesignation),
    showDepartment: Boolean(input.general?.showDepartment),
  }

  const admin = getAdminClient()

  try {
    const { data: activeRoles, error: rolesErr } = await admin
      .from('roles')
      .select('id, active')
      .eq('active', true)

    if (rolesErr) throw rolesErr

    const validRoleIds = new Set((activeRoles ?? []).map((r: { id: string }) => r.id))
    const validation = validateOrganogramHierarchyConfig(input.hierarchy || [], validRoleIds)

    if (!validation.valid) {
      return {
        success: false,
        error: validation.errors[0] || 'Invalid Organogram hierarchy configuration.',
      }
    }

    const serializedHierarchy = JSON.stringify(validation.normalized)

    const entries: Array<{ key: string; value: string }> = [
      { key: ORGANOGRAM_SETTING_KEYS.TITLE, value: sanitizedGeneral.title },
      { key: ORGANOGRAM_SETTING_KEYS.SUBTITLE, value: sanitizedGeneral.subtitle },
      { key: ORGANOGRAM_SETTING_KEYS.DEPARTMENT_NAME, value: sanitizedGeneral.departmentName },
      {
        key: ORGANOGRAM_SETTING_KEYS.SHOW_EMPLOYEE_ID,
        value: String(sanitizedGeneral.showEmployeeId),
      },
      {
        key: ORGANOGRAM_SETTING_KEYS.SHOW_DESIGNATION,
        value: String(sanitizedGeneral.showDesignation),
      },
      {
        key: ORGANOGRAM_SETTING_KEYS.SHOW_DEPARTMENT,
        value: String(sanitizedGeneral.showDepartment),
      },
      { key: ORGANOGRAM_SETTING_KEYS.HIERARCHY_CONFIG, value: serializedHierarchy },
    ]

    const { data: existingRows } = await admin
      .from('system_settings')
      .select('setting_key, setting_value')
      .in(
        'setting_key',
        entries.map((e) => e.key)
      )

    const existingMap = new Map<string, string>()
    for (const row of existingRows ?? []) {
      existingMap.set(row.setting_key, row.setting_value)
    }

    const oldGeneral = extractOrganogramGeneralSettings(existingMap)
    const oldHierarchy = parseOrganogramHierarchyConfig(
      existingMap.get(ORGANOGRAM_SETTING_KEYS.HIERARCHY_CONFIG)
    )

    const nowIso = new Date().toISOString()
    for (const entry of entries) {
      const meta = ORGANOGRAM_SETTING_META[entry.key]
      const { error: upsertErr } = await admin.from('system_settings').upsert(
        {
          setting_key: entry.key,
          setting_value: entry.value,
          setting_type: meta.setting_type,
          section: meta.section,
          label: meta.label,
          description: meta.description,
          updated_by: actor.profile.id,
          updated_at: nowIso,
        },
        { onConflict: 'setting_key' }
      )

      if (upsertErr) throw upsertErr
    }

    await createAuditLog({
      actorUserId: actor.profile.id,
      eventType: 'SYSTEM_SETTING_UPDATED',
      entityType: 'system_settings',
      entityId: 'organogram',
      oldData: {
        general: oldGeneral,
        hierarchyCount: oldHierarchy.length,
      },
      newData: {
        general: sanitizedGeneral,
        hierarchyCount: validation.normalized.length,
      },
      metadata: {
        section: 'organogram',
        changed_by: actor.profile.name,
      },
    })

    revalidatePath('/administration/system-settings')
    revalidatePath('/organogram')
    revalidatePath('/digital-display')

    return {
      success: true,
      message: 'Organogram settings saved successfully.',
      data: {
        general: sanitizedGeneral,
        hierarchy: validation.normalized,
      },
    }
  } catch (err: any) {
    console.error('[saveOrganogramSettingsAction] error:', err)
    return {
      success: false,
      error: err?.message || 'Failed to save Organogram settings.',
    }
  }
}

/**
 * Validates and persists Digital Display Board configuration in public.system_settings.
 * Strictly gated by admin.settings.edit (or Site Admin).
 */
export async function saveDigitalDisplaySettingsAction(
  input: DigitalDisplaySettings
): Promise<ActionResult<DigitalDisplaySettings>> {
  const actor = await requireActiveAccount()
  const canEdit = await actorHasPerm(actor, 'admin.settings.edit')

  if (!canEdit) {
    return {
      success: false,
      error: 'Unauthorized: You do not have permission to modify Digital Display settings.',
    }
  }

  const validation = validateDigitalDisplaySettingsInput(input)
  if (!validation.valid || !validation.normalized) {
    return {
      success: false,
      error: validation.error || 'Invalid Digital Display settings.',
    }
  }

  const normalized = validation.normalized
  const admin = getAdminClient()

  try {
    const entries: Array<{ key: string; value: string }> = [
      { key: DIGITAL_DISPLAY_SETTING_KEYS.ENABLED, value: String(normalized.enabled) },
      { key: DIGITAL_DISPLAY_SETTING_KEYS.TITLE, value: normalized.title },
      { key: DIGITAL_DISPLAY_SETTING_KEYS.THEME, value: normalized.theme },
      { key: DIGITAL_DISPLAY_SETTING_KEYS.AUTO_ROTATE, value: String(normalized.autoRotate) },
      {
        key: DIGITAL_DISPLAY_SETTING_KEYS.SCREEN1_DURATION,
        value: String(normalized.screen1Duration),
      },
      {
        key: DIGITAL_DISPLAY_SETTING_KEYS.SCREEN2_DURATION,
        value: String(normalized.screen2Duration),
      },
      {
        key: DIGITAL_DISPLAY_SETTING_KEYS.SCREEN3_DURATION,
        value: String(normalized.screen3Duration),
      },
      {
        key: DIGITAL_DISPLAY_SETTING_KEYS.SCREEN4_DURATION,
        value: String(normalized.screen4Duration),
      },
      {
        key: DIGITAL_DISPLAY_SETTING_KEYS.REFRESH_INTERVAL,
        value: String(normalized.refreshInterval),
      },
      {
        key: DIGITAL_DISPLAY_SETTING_KEYS.SHOW_STOCK_ALERTS,
        value: String(normalized.showStockAlerts),
      },
      {
        key: DIGITAL_DISPLAY_SETTING_KEYS.SHOW_ORGANOGRAM,
        value: String(normalized.showOrganogram),
      },
    ]

    const { data: existingRows } = await admin
      .from('system_settings')
      .select('setting_key, setting_value')
      .in('setting_key', ALL_DIGITAL_DISPLAY_SETTING_KEYS)

    const oldSettings = extractDigitalDisplaySettings(existingRows ?? [])
    const nowIso = new Date().toISOString()

    for (const entry of entries) {
      const meta = DIGITAL_DISPLAY_SETTING_META[entry.key]
      const { error: upsertErr } = await admin.from('system_settings').upsert(
        {
          setting_key: entry.key,
          setting_value: entry.value,
          setting_type: meta.setting_type,
          section: meta.section,
          label: meta.label,
          description: meta.description,
          updated_by: actor.profile.id,
          updated_at: nowIso,
        },
        { onConflict: 'setting_key' }
      )
      if (upsertErr) throw upsertErr
    }

    await createAuditLog({
      actorUserId: actor.profile.id,
      eventType: 'SYSTEM_SETTING_UPDATED',
      entityType: 'system_settings',
      entityId: 'digital_display',
      oldData: oldSettings as unknown as Record<string, unknown>,
      newData: normalized as unknown as Record<string, unknown>,
      metadata: {
        section: 'digital_display',
        changed_by: actor.profile.name,
      },
    })

    revalidateReferenceTags([REF_CACHE_TAGS.SETTINGS_PUBLIC])
    revalidatePath('/administration/system-settings')
    revalidatePath('/digital-display')

    return {
      success: true,
      message: 'Digital Display settings saved successfully.',
      data: normalized,
    }
  } catch (err: any) {
    console.error('[saveDigitalDisplaySettingsAction] error:', err)
    return {
      success: false,
      error: err?.message || 'Failed to save Digital Display settings.',
    }
  }
}
