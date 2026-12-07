import { sortEmployeesByEmployeeId } from '@/lib/employees/sort'
import { buildAvatarUrl } from '@/lib/profile-picture/validation'
import type {
  OrganogramBuiltTree,
  OrganogramEmployeeCardData,
  OrganogramGeneralSettings,
  OrganogramRoleNodeConfig,
  OrganogramRoleOption,
  OrganogramSettingsValidationResult,
  OrganogramTreeNode,
} from './types'

export const ORGANOGRAM_SETTING_KEYS = {
  TITLE: 'organogram.title',
  SUBTITLE: 'organogram.subtitle',
  DEPARTMENT_NAME: 'organogram.department_name',
  SHOW_EMPLOYEE_ID: 'organogram.show_employee_id',
  SHOW_DESIGNATION: 'organogram.show_designation',
  SHOW_DEPARTMENT: 'organogram.show_department',
  HIERARCHY_CONFIG: 'organogram.hierarchy_config',
} as const

export const DEFAULT_ORGANOGRAM_GENERAL_SETTINGS: OrganogramGeneralSettings = {
  title: 'MCD Department Organogram',
  subtitle: 'Role-Based Organizational Structure',
  departmentName: 'MCD Department',
  showEmployeeId: true,
  showDesignation: true,
  showDepartment: false,
}

export interface RawOrganogramEmployeeInput {
  id: string
  employee_id: string
  name: string
  role_id: string | null
  avatar_path?: string | null
  account_state?: string | null
  deleted_at?: string | null
  designations?: { name?: string | null } | Array<{ name?: string | null }> | null
}

function parseBooleanFlag(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === null || raw === '') return fallback
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false
  return fallback
}

export function extractOrganogramGeneralSettings(
  settings: Map<string, string> | Array<{ setting_key: string; setting_value: string }>
): OrganogramGeneralSettings {
  const map = Array.isArray(settings)
    ? new Map(settings.map((item) => [item.setting_key, item.setting_value]))
    : settings

  const titleRaw = map.get(ORGANOGRAM_SETTING_KEYS.TITLE)
  const subtitleRaw = map.get(ORGANOGRAM_SETTING_KEYS.SUBTITLE)
  const departmentRaw = map.get(ORGANOGRAM_SETTING_KEYS.DEPARTMENT_NAME)

  return {
    title:
      titleRaw !== undefined && titleRaw.trim() !== ''
        ? titleRaw.trim()
        : DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.title,
    subtitle:
      subtitleRaw !== undefined ? subtitleRaw.trim() : DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.subtitle,
    departmentName:
      departmentRaw !== undefined
        ? departmentRaw.trim()
        : DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.departmentName,
    showEmployeeId: parseBooleanFlag(
      map.get(ORGANOGRAM_SETTING_KEYS.SHOW_EMPLOYEE_ID),
      DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.showEmployeeId
    ),
    showDesignation: parseBooleanFlag(
      map.get(ORGANOGRAM_SETTING_KEYS.SHOW_DESIGNATION),
      DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.showDesignation
    ),
    showDepartment: parseBooleanFlag(
      map.get(ORGANOGRAM_SETTING_KEYS.SHOW_DEPARTMENT),
      DEFAULT_ORGANOGRAM_GENERAL_SETTINGS.showDepartment
    ),
  }
}

export function parseOrganogramHierarchyConfig(rawJson: string | undefined | null): OrganogramRoleNodeConfig[] {
  if (!rawJson || !rawJson.trim()) return []
  try {
    const parsed = JSON.parse(rawJson)
    if (!Array.isArray(parsed)) return []

    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        roleId: typeof item.roleId === 'string' ? item.roleId.trim() : '',
        displayLabel: typeof item.displayLabel === 'string' ? item.displayLabel.trim() : '',
        parentRoleId:
          typeof item.parentRoleId === 'string' && item.parentRoleId.trim() !== ''
            ? item.parentRoleId.trim()
            : null,
        displayOrder:
          typeof item.displayOrder === 'number' && Number.isFinite(item.displayOrder)
            ? Math.max(0, Math.floor(item.displayOrder))
            : idx + 1,
        visible: typeof item.visible === 'boolean' ? item.visible : true,
      }))
      .filter((item) => item.roleId !== '')
  } catch {
    return []
  }
}

/**
 * Checks whether assigning `candidateParentRoleId` as the parent of `roleId`
 * would create a self-link or a circular ancestor loop.
 */
export function wouldCreateHierarchyCycle(
  nodes: OrganogramRoleNodeConfig[],
  roleId: string,
  candidateParentRoleId: string | null
): boolean {
  if (!candidateParentRoleId) return false
  if (candidateParentRoleId === roleId) return true

  const parentByRoleId = new Map<string, string | null>()
  for (const node of nodes) {
    parentByRoleId.set(node.roleId, node.roleId === roleId ? candidateParentRoleId : node.parentRoleId)
  }

  const visited = new Set<string>([roleId])
  let cursor: string | null | undefined = candidateParentRoleId
  while (cursor) {
    if (visited.has(cursor)) return true
    visited.add(cursor)
    cursor = parentByRoleId.get(cursor) ?? null
  }
  return false
}

export function validateOrganogramHierarchyConfig(
  nodes: OrganogramRoleNodeConfig[],
  validRoleIds?: Set<string>
): OrganogramSettingsValidationResult {
  const errors: string[] = []
  const normalized: OrganogramRoleNodeConfig[] = []
  const seenRoleIds = new Set<string>()

  for (let idx = 0; idx < nodes.length; idx++) {
    const raw = nodes[idx]
    const roleId = (raw.roleId ?? '').trim()
    const displayLabel = (raw.displayLabel ?? '').trim()
    const parentRoleId = raw.parentRoleId ? raw.parentRoleId.trim() : null
    const displayOrder =
      typeof raw.displayOrder === 'number' && Number.isFinite(raw.displayOrder)
        ? Math.floor(raw.displayOrder)
        : idx + 1

    if (!roleId) {
      errors.push(`Row ${idx + 1}: Role selection is required.`)
      continue
    }

    if (seenRoleIds.has(roleId)) {
      errors.push(`Duplicate role configuration detected (${displayLabel || roleId}). Each role may appear once.`)
      continue
    }
    seenRoleIds.add(roleId)

    if (validRoleIds && !validRoleIds.has(roleId)) {
      errors.push(`Configured role "${displayLabel || roleId}" no longer exists or is inactive.`)
    }

    if (!displayLabel) {
      errors.push(`Row ${idx + 1}: Display label cannot be empty.`)
    } else if (displayLabel.length > 80) {
      errors.push(`Display label "${displayLabel}" exceeds the 80-character limit.`)
    }

    if (displayOrder < 0 || !Number.isInteger(displayOrder)) {
      errors.push(`Display order for "${displayLabel || roleId}" must be a non-negative whole number.`)
    }

    if (parentRoleId && parentRoleId === roleId) {
      errors.push(`Role "${displayLabel || roleId}" cannot be its own parent.`)
    }

    normalized.push({
      roleId,
      displayLabel,
      parentRoleId,
      displayOrder: Math.max(0, displayOrder),
      visible: Boolean(raw.visible),
    })
  }

  const configuredMap = new Map(normalized.map((item) => [item.roleId, item]))

  for (const node of normalized) {
    if (node.parentRoleId && !configuredMap.has(node.parentRoleId)) {
      errors.push(
        `Parent role for "${node.displayLabel || node.roleId}" must be included in the Organogram hierarchy.`
      )
    }
  }

  // Detect any cycle across configured parent links (0 = unvisited, 1 = visiting, 2 = done)
  const state = new Map<string, 0 | 1 | 2>()
  let cycleReported = false

  for (const node of normalized) {
    if (cycleReported) break
    let curr: string | null = node.roleId
    const pathSet = new Set<string>()

    while (curr) {
      const currState = state.get(curr) ?? 0
      if (currState === 2) break
      if (pathSet.has(curr) || currState === 1) {
        const cycleLabel = configuredMap.get(curr)?.displayLabel || curr
        errors.push(
          `Circular hierarchy detected involving "${cycleLabel}". Remove the circular parent relationship.`
        )
        cycleReported = true
        break
      }
      pathSet.add(curr)
      state.set(curr, 1)
      curr = configuredMap.get(curr)?.parentRoleId ?? null
    }

    for (const visitedId of pathSet) {
      state.set(visitedId, 2)
    }
  }

  normalized.sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder
    return a.displayLabel.localeCompare(b.displayLabel)
  })

  return {
    valid: errors.length === 0,
    errors,
    normalized,
  }
}

export function sanitizeEmployeeForOrganogram(
  raw: RawOrganogramEmployeeInput
): OrganogramEmployeeCardData | null {
  if (!raw || !raw.id || !raw.name) return null
  if (raw.deleted_at) return null
  if (raw.account_state === 'disabled') return null

  const relDesig = Array.isArray(raw.designations) ? raw.designations[0] : raw.designations
  const designationName = relDesig?.name?.trim() ? relDesig.name.trim() : null

  return {
    id: raw.id,
    employee_id: raw.employee_id || '',
    name: raw.name.trim(),
    role_id: raw.role_id ?? null,
    designation_name: designationName,
    avatar_url: buildAvatarUrl(raw.id, raw.avatar_path ?? null),
  }
}

/**
 * Builds a deterministic multi-level role tree populated with active employees sorted by Employee ID.
 * Handles missing/deleted roles, hidden intermediate levels, cyclic data defensively, and empty roles.
 */
export function buildOrganogramTree(params: {
  roles: OrganogramRoleOption[]
  employees: RawOrganogramEmployeeInput[]
  hierarchy: OrganogramRoleNodeConfig[]
}): OrganogramBuiltTree {
  const activeRoleMap = new Map<string, OrganogramRoleOption>()
  for (const role of params.roles) {
    if (role && role.id && role.active !== false) {
      activeRoleMap.set(role.id, role)
    }
  }

  // Group sanitized active employees by role_id and sort ascending by employee_id
  const employeesByRole = new Map<string, OrganogramEmployeeCardData[]>()
  for (const rawEmp of params.employees) {
    const clean = sanitizeEmployeeForOrganogram(rawEmp)
    if (!clean || !clean.role_id) continue
    const list = employeesByRole.get(clean.role_id) ?? []
    list.push(clean)
    employeesByRole.set(clean.role_id, list)
  }

  for (const [roleId, list] of employeesByRole.entries()) {
    employeesByRole.set(roleId, sortEmployeesByEmployeeId(list))
  }

  // Deduplicate and resolve configured hierarchy nodes against active roles
  const configByRoleId = new Map<string, OrganogramRoleNodeConfig>()
  let skippedMissingRoleCount = 0

  for (const item of params.hierarchy) {
    if (!item.roleId || configByRoleId.has(item.roleId)) continue
    if (!activeRoleMap.has(item.roleId)) {
      skippedMissingRoleCount++
      continue
    }
    configByRoleId.set(item.roleId, item)
  }

  // Determine nearest visible ancestor for each visible node (guarding against cycles/missing/hidden parents)
  const resolveNearestVisibleParent = (roleId: string): string | null => {
    const visited = new Set<string>([roleId])
    let cursor = configByRoleId.get(roleId)?.parentRoleId ?? null

    while (cursor) {
      if (visited.has(cursor)) {
        // Defensive break if persisted JSON ever contained a cycle
        return null
      }
      visited.add(cursor)
      const ancestor = configByRoleId.get(cursor)
      if (!ancestor) {
        // Ancestor role was deleted or not configured: promote subtree safely
        return null
      }
      if (ancestor.visible) {
        return ancestor.roleId
      }
      cursor = ancestor.parentRoleId
    }

    return null
  }

  const visibleConfigs = Array.from(configByRoleId.values()).filter((node) => node.visible)
  visibleConfigs.sort((a, b) => {
    if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder
    const labelA = a.displayLabel || activeRoleMap.get(a.roleId)?.name || ''
    const labelB = b.displayLabel || activeRoleMap.get(b.roleId)?.name || ''
    return labelA.localeCompare(labelB)
  })

  const treeNodeMap = new Map<string, OrganogramTreeNode>()
  const effectiveParentMap = new Map<string, string | null>()

  for (const cfg of visibleConfigs) {
    const role = activeRoleMap.get(cfg.roleId)!
    const effectiveParentId = resolveNearestVisibleParent(cfg.roleId)
    effectiveParentMap.set(cfg.roleId, effectiveParentId)

    treeNodeMap.set(cfg.roleId, {
      roleId: cfg.roleId,
      roleName: role.name,
      displayLabel: cfg.displayLabel.trim() || role.name,
      parentRoleId: effectiveParentId,
      displayOrder: cfg.displayOrder,
      level: 0,
      employees: employeesByRole.get(cfg.roleId) ?? [],
      children: [],
    })
  }

  const roots: OrganogramTreeNode[] = []
  for (const cfg of visibleConfigs) {
    const node = treeNodeMap.get(cfg.roleId)!
    const parentId = effectiveParentMap.get(cfg.roleId)
    if (parentId && treeNodeMap.has(parentId)) {
      treeNodeMap.get(parentId)!.children.push(node)
    } else {
      roots.push(node)
    }
  }

  let totalVisibleEmployees = 0
  let totalVisibleRoles = 0

  const assignLevels = (nodes: OrganogramTreeNode[], depth: number, seen: Set<string>) => {
    nodes.sort((a, b) => {
      if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder
      return a.displayLabel.localeCompare(b.displayLabel)
    })

    for (const node of nodes) {
      if (seen.has(node.roleId)) continue
      seen.add(node.roleId)
      node.level = depth
      totalVisibleRoles++
      totalVisibleEmployees += node.employees.length
      assignLevels(node.children, depth + 1, seen)
    }
  }

  assignLevels(roots, 0, new Set<string>())

  return {
    roots,
    totalVisibleRoles,
    totalVisibleEmployees,
    skippedMissingRoleCount,
  }
}
