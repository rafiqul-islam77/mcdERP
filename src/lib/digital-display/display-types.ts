import type { DashboardData } from '@/lib/dashboard/dashboard-types'
import type { OrganogramGeneralSettings } from '@/lib/organogram/types'

export type DigitalDisplayTheme = 'dark-navy' | 'industrial-charcoal' | 'midnight-indigo'

export interface DigitalDisplaySettings {
  enabled: boolean
  title: string
  theme: DigitalDisplayTheme
  autoRotate: boolean
  screen1Duration: number
  screen2Duration: number
  screen3Duration: number
  screen4Duration: number
  refreshInterval: number
  showStockAlerts: boolean
  showOrganogram: boolean
}

export interface DigitalDisplayFloorBnrItem {
  floorId: string
  floorName: string
  floorCode: string | null
  runningBnr: number
  newBnr: number
  idleBnr: number
  totalBnr: number
}

export interface DigitalDisplayBnrOverview {
  totalNormalBnr: number
  runningBnr: number
  newBnr: number
  idleBnr: number
  totalAllBnr: number
  byFloor: DigitalDisplayFloorBnrItem[]
}

export interface DigitalDisplayTransferOverview {
  normalTransferQty: number
  idleTransferQty: number
  totalTransferQty: number
  normalTransferCount: number
  idleTransferCount: number
  byFloor: Array<{
    floorId: string
    floorName: string
    floorCode: string | null
    outgoingQty: number
    incomingQty: number
  }>
}

export interface DigitalDisplayTopDeliveryFloor {
  rank: number
  floorId: string
  floorName: string
  floorCode: string | null
  delivery: number
  runningDelivery: number
  newDelivery: number
  received: number
}

export interface DigitalDisplayZeroStockFloorSummary {
  floorId: string
  floorName: string
  floorCode: string | null
  normalZeroCount: number
  idleZeroCount: number
}

export interface DigitalDisplayStockAlerts {
  zeroStockNormalCount: number
  zeroStockIdleCount: number
  totalAssignedNormalPairs: number
  totalAssignedIdlePairs: number
  lowStockThresholdConfigured: boolean
  lowStockStatusLabel: string
  nonMovingNormalCount: number
  nonMovingIdleCount: number
  nonMovingTotalStockNormal: number
  nonMovingTotalStockIdle: number
  topZeroStockFloors: DigitalDisplayZeroStockFloorSummary[]
}

/**
 * Strictly sanitized employee profile for Screen 4 TV display.
 * Never includes employee_id, email, passwords, tokens, contacts, or permissions.
 */
export interface DigitalDisplayEmployeeProfile {
  id: string
  name: string
  role_id: string | null
  designation_name: string | null
  avatar_url: string | null
  roleLabel: string
}

export interface DigitalDisplayOrganogramNode {
  roleId: string
  roleName: string
  displayLabel: string
  parentRoleId: string | null
  displayOrder: number
  level: number
  employees: DigitalDisplayEmployeeProfile[]
  children: DigitalDisplayOrganogramNode[]
}

export interface DigitalDisplayOrganogramData {
  general: OrganogramGeneralSettings
  departmentHeads: DigitalDisplayEmployeeProfile[]
  sectionHeads: DigitalDisplayEmployeeProfile[]
  departmentHeadLabel: string | null
  sectionHeadLabel: string | null
  roots: DigitalDisplayOrganogramNode[]
  totalVisibleRoles: number
  totalVisibleEmployees: number
  generatedAt: string
}

export interface DigitalDisplayDataPayload {
  enabled: boolean
  settings: DigitalDisplaySettings
  businessDate: string
  businessMonth: number
  businessYear: number
  businessMonthLabel: string
  refreshedAt: string
  dashboard: DashboardData | null
  bnrOverview: DigitalDisplayBnrOverview | null
  transferOverview: DigitalDisplayTransferOverview | null
  topDeliveryFloors: DigitalDisplayTopDeliveryFloor[]
  stockAlerts: DigitalDisplayStockAlerts | null
  organogram: DigitalDisplayOrganogramData | null
  organogramError: string | null
  canControlDisplay: boolean
}
