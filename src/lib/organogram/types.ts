export interface OrganogramGeneralSettings {
  title: string
  subtitle: string
  departmentName: string
  showEmployeeId: boolean
  showDesignation: boolean
  showDepartment: boolean
}

export interface OrganogramRoleNodeConfig {
  roleId: string
  displayLabel: string
  parentRoleId: string | null
  displayOrder: number
  visible: boolean
}

export interface OrganogramRoleOption {
  id: string
  name: string
  description: string | null
  is_system: boolean
  active: boolean
}

export interface OrganogramEmployeeCardData {
  id: string
  employee_id: string
  name: string
  role_id: string | null
  designation_name: string | null
  avatar_url: string | null
}

export interface OrganogramTreeNode {
  roleId: string
  roleName: string
  displayLabel: string
  parentRoleId: string | null
  displayOrder: number
  level: number
  employees: OrganogramEmployeeCardData[]
  children: OrganogramTreeNode[]
}

export interface OrganogramBuiltTree {
  roots: OrganogramTreeNode[]
  totalVisibleRoles: number
  totalVisibleEmployees: number
  skippedMissingRoleCount: number
}

export interface OrganogramPagePayload {
  general: OrganogramGeneralSettings
  hierarchy: OrganogramRoleNodeConfig[]
  tree: OrganogramBuiltTree
  generatedAt: string
}

export interface OrganogramSettingsValidationResult {
  valid: boolean
  errors: string[]
  normalized: OrganogramRoleNodeConfig[]
}
