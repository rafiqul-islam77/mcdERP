import { getAdminClient } from '@/lib/supabase/admin'
import { hasPermission } from '@/lib/permissions'
import { PERMISSIONS } from '@/lib/permissions/keys'
import { getDashboardDataWithReports } from '@/lib/dashboard/dashboard-data-service'
import { fetchAllRowsPaginated } from '@/lib/reports/daily-report-service'
import { loadOrganogramData } from '@/lib/organogram/server'
import { parseTransferNotes } from '@/lib/transfers/transfer-helpers'
import type { OrganogramTreeNode } from '@/lib/organogram/types'
import type { DashboardData } from '@/lib/dashboard/dashboard-types'
import type {
  CurrentUser,
  DailyEntryCategory,
  DailyReportData,
  Floor,
} from '@/types'
import type {
  DigitalDisplayBnrOverview,
  DigitalDisplayDataPayload,
  DigitalDisplayEmployeeProfile,
  DigitalDisplayFloorBnrItem,
  DigitalDisplayOrganogramData,
  DigitalDisplayOrganogramNode,
  DigitalDisplaySettings,
  DigitalDisplayStockAlerts,
  DigitalDisplayTopDeliveryFloor,
  DigitalDisplayTransferOverview,
  DigitalDisplayZeroStockFloorSummary,
} from './display-types'
import {
  ALL_DIGITAL_DISPLAY_SETTING_KEYS,
  extractDigitalDisplaySettings,
  getDhakaBusinessDateParts,
} from './display-settings'

type AdminClient = ReturnType<typeof getAdminClient>

interface TransferRawRow {
  id: string
  floor_id: string
  needle_item_id: string
  transaction_type: 'TRANSFER_OUT' | 'TRANSFER_IN'
  quantity: number
  req_no: string | null
  notes: string | null
  created_at: string
  transfer_group_id?: string | null
}

function getCategoryTransactionTable(category: DailyEntryCategory): string {
  switch (category) {
    case 'RUNNING':
      return 'needle_running_transactions'
    case 'NEW':
      return 'needle_new_transactions'
    case 'IDLE':
      return 'needle_idle_transactions'
  }
}

function isUserAuthorizedForFloor(actor: CurrentUser, floorId: string): boolean {
  if (actor.isSiteAdmin) return true
  const profile = actor.profile
  const assignedIds: string[] = Array.isArray(profile.floor_ids) ? [...profile.floor_ids] : []
  if (profile.floor_id && !assignedIds.includes(profile.floor_id)) {
    assignedIds.push(profile.floor_id)
  }
  return assignedIds.includes(floorId)
}

/**
 * Loads global Digital Display configuration from public.system_settings.
 */
export async function getDigitalDisplaySettings(): Promise<DigitalDisplaySettings> {
  try {
    const admin = getAdminClient()
    const { data, error } = await admin
      .from('system_settings')
      .select('setting_key, setting_value')
      .in('setting_key', ALL_DIGITAL_DISPLAY_SETTING_KEYS)

    if (error || !data) {
      return extractDigitalDisplaySettings([])
    }

    return extractDigitalDisplaySettings(data)
  } catch {
    return extractDigitalDisplaySettings([])
  }
}

/**
 * Resolves read-only display scope using existing floor and permission boundaries.
 * - Site Admin & dedicated read-only TV display roles (having digital_display.view without
 *   category-restricted ERP entry/report perms) receive read-only visibility for all three
 *   categories scoped strictly to their assigned floors.
 * - Roles that configure category-specific view permissions remain restricted to those categories.
 */
export async function resolveDigitalDisplayScope(actor: CurrentUser): Promise<{
  floors: Floor[]
  allowedCategories: DailyEntryCategory[]
}> {
  const admin = getAdminClient()
  const { data: rawFloors, error } = await admin
    .from('floors')
    .select('id, code, name, description, active, sort_order, created_at, updated_at')
    .eq('active', true)
    .order('sort_order', { ascending: true })

  if (error || !rawFloors) {
    throw new Error('Failed to load authorized factory floors.')
  }

  const allFloors = rawFloors as unknown as Floor[]
  const floors = actor.isSiteAdmin
    ? allFloors
    : allFloors.filter((f) => isUserAuthorizedForFloor(actor, f.id))

  if (actor.isSiteAdmin) {
    return { floors, allowedCategories: ['RUNNING', 'NEW', 'IDLE'] }
  }

  const perms = new Set(actor.permissions || [])
  const hasRunningPerm =
    perms.has(PERMISSIONS.NEEDLE.DAILY_ENTRY.VIEW) ||
    perms.has(PERMISSIONS.NEEDLE.DAILY_REPORT.VIEW) ||
    perms.has(PERMISSIONS.NEEDLE.MONTHLY_REPORT.VIEW)
  const hasNewPerm =
    perms.has(PERMISSIONS.BROKEN.DAILY_ENTRY.VIEW) ||
    perms.has(PERMISSIONS.BROKEN.DAILY_REPORT.VIEW) ||
    perms.has(PERMISSIONS.BROKEN.MONTHLY_REPORT.VIEW)
  const hasIdlePerm =
    perms.has(PERMISSIONS.IDLE.DAILY_ENTRY.VIEW) ||
    perms.has(PERMISSIONS.IDLE.DAILY_REPORT.VIEW) ||
    perms.has(PERMISSIONS.IDLE.MONTHLY_REPORT.VIEW)

  const hasExplicitCategoryPerms = hasRunningPerm || hasNewPerm || hasIdlePerm
  if (!hasExplicitCategoryPerms) {
    return { floors, allowedCategories: ['RUNNING', 'NEW', 'IDLE'] }
  }

  const allowedCategories: DailyEntryCategory[] = []
  if (hasRunningPerm) allowedCategories.push('RUNNING')
  if (hasNewPerm) allowedCategories.push('NEW')
  if (hasIdlePerm) allowedCategories.push('IDLE')

  return { floors, allowedCategories }
}

/**
 * Aggregates Daily BNR statistics strictly from authoritative DailyReportData[] rows
 * returned by getBatchDailyReportData(). Keeps Normal (RUNNING + NEW) separate from IDLE.
 */
export function buildDigitalDisplayBnrOverview(
  dailyReports: DailyReportData[],
  floors: Floor[]
): DigitalDisplayBnrOverview {
  const floorMap = new Map<string, DigitalDisplayFloorBnrItem>()
  for (const fl of floors) {
    floorMap.set(fl.id, {
      floorId: fl.id,
      floorName: fl.name,
      floorCode: fl.code,
      runningBnr: 0,
      newBnr: 0,
      idleBnr: 0,
      totalBnr: 0,
    })
  }

  let runningBnr = 0
  let newBnr = 0
  let idleBnr = 0

  for (const report of dailyReports) {
    const qty = Number(report.summary.totalBnr) || 0
    const entry = floorMap.get(report.floorId) || {
      floorId: report.floorId,
      floorName: report.floorName,
      floorCode: report.floorCode,
      runningBnr: 0,
      newBnr: 0,
      idleBnr: 0,
      totalBnr: 0,
    }

    if (report.category === 'RUNNING') {
      entry.runningBnr += qty
      runningBnr += qty
    } else if (report.category === 'NEW') {
      entry.newBnr += qty
      newBnr += qty
    } else if (report.category === 'IDLE') {
      entry.idleBnr += qty
      idleBnr += qty
    }
    entry.totalBnr = entry.runningBnr + entry.newBnr
    floorMap.set(report.floorId, entry)
  }

  const totalNormalBnr = runningBnr + newBnr

  return {
    totalNormalBnr,
    runningBnr,
    newBnr,
    idleBnr,
    totalAllBnr: totalNormalBnr + idleBnr,
    byFloor: Array.from(floorMap.values()),
  }
}

/**
 * Queries and deduplicates today's floor-to-floor transfer quantities without double-counting
 * paired TRANSFER_OUT and TRANSFER_IN ledger rows.
 */
export async function computeDeduplicatedDailyTransfers(params: {
  admin: AdminClient
  businessDate: string
  targetFloorIds: string[]
  targetCategories: DailyEntryCategory[]
  floors: Floor[]
}): Promise<DigitalDisplayTransferOverview> {
  const { admin, businessDate, targetFloorIds, targetCategories, floors } = params
  const floorNameMap = new Map(floors.map((f) => [f.id, f.name]))
  const floorOverviewMap = new Map(
    floors.map((f) => [
      f.id,
      {
        floorId: f.id,
        floorName: f.name,
        floorCode: f.code,
        outgoingQty: 0,
        incomingQty: 0,
      },
    ])
  )

  if (targetFloorIds.length === 0 || targetCategories.length === 0) {
    return {
      normalTransferQty: 0,
      idleTransferQty: 0,
      totalTransferQty: 0,
      normalTransferCount: 0,
      idleTransferCount: 0,
      byFloor: Array.from(floorOverviewMap.values()),
    }
  }

  let normalTransferQty = 0
  let idleTransferQty = 0
  let normalTransferCount = 0
  let idleTransferCount = 0

  const fetchCategoryTransfers = async (category: DailyEntryCategory): Promise<TransferRawRow[]> => {
    const table = getCategoryTransactionTable(category)
    try {
      return await fetchAllRowsPaginated<TransferRawRow>(() =>
        admin
          .from(table)
          .select(
            'id, floor_id, needle_item_id, transaction_type, quantity, req_no, notes, created_at, transfer_group_id'
          )
          .eq('transaction_date', businessDate)
          .in('floor_id', targetFloorIds)
          .in('transaction_type', ['TRANSFER_OUT', 'TRANSFER_IN'])
          .order('id', { ascending: true })
      )
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code
      const message = (err as { message?: string })?.message || ''
      if (code === '42703' || message.includes('transfer_group_id')) {
        return await fetchAllRowsPaginated<TransferRawRow>(() =>
          admin
            .from(table)
            .select(
              'id, floor_id, needle_item_id, transaction_type, quantity, req_no, notes, created_at'
            )
            .eq('transaction_date', businessDate)
            .in('floor_id', targetFloorIds)
            .in('transaction_type', ['TRANSFER_OUT', 'TRANSFER_IN'])
            .order('id', { ascending: true })
        )
      }
      throw err
    }
  }

  const results = await Promise.all(
    targetCategories.map(async (cat) => ({
      category: cat,
      rows: await fetchCategoryTransfers(cat),
    }))
  )

  for (const { category, rows } of results) {
    const seenGroupIds = new Set<string>()
    const matchedOutIds = new Set<string>()
    const unmatchedOutRows: TransferRawRow[] = []
    const unmatchedInRows: TransferRawRow[] = []

    // Tally per-floor directional totals for diagnostics
    for (const row of rows) {
      const qty = Number(row.quantity) || 0
      const flEntry = floorOverviewMap.get(row.floor_id)
      if (flEntry) {
        if (row.transaction_type === 'TRANSFER_OUT') flEntry.outgoingQty += qty
        else flEntry.incomingQty += qty
      }

      if (row.transfer_group_id) {
        const groupKey = `${category}:${row.transfer_group_id}`
        if (!seenGroupIds.has(groupKey)) {
          seenGroupIds.add(groupKey)
          if (category === 'IDLE') {
            idleTransferQty += qty
            idleTransferCount += 1
          } else {
            normalTransferQty += qty
            normalTransferCount += 1
          }
        }
      } else if (row.transaction_type === 'TRANSFER_OUT') {
        unmatchedOutRows.push(row)
      } else {
        unmatchedInRows.push(row)
      }
    }

    // Legacy rows without transfer_group_id: count every TRANSFER_OUT once, then add only
    // TRANSFER_IN rows that do not pair with any counted TRANSFER_OUT row.
    for (const outRow of unmatchedOutRows) {
      const qty = Number(outRow.quantity) || 0
      if (category === 'IDLE') {
        idleTransferQty += qty
        idleTransferCount += 1
      } else {
        normalTransferQty += qty
        normalTransferCount += 1
      }

      const outFloorName = floorNameMap.get(outRow.floor_id) || ''
      const parsedOut = parseTransferNotes(outRow.notes)

      const pairIdx = unmatchedInRows.findIndex((inRow) => {
        if (matchedOutIds.has(inRow.id)) return false
        if (inRow.needle_item_id !== outRow.needle_item_id) return false
        if ((Number(inRow.quantity) || 0) !== qty) return false
        if ((inRow.req_no || '') !== (outRow.req_no || '')) return false
        const inFloorName = floorNameMap.get(inRow.floor_id) || ''
        const parsedIn = parseTransferNotes(inRow.notes)
        if (parsedOut.counterpartyFloorName && parsedOut.counterpartyFloorName !== inFloorName) {
          return false
        }
        if (parsedIn.counterpartyFloorName && parsedIn.counterpartyFloorName !== outFloorName) {
          return false
        }
        return true
      })

      if (pairIdx !== -1) {
        matchedOutIds.add(unmatchedInRows[pairIdx].id)
      }
    }

    for (const inRow of unmatchedInRows) {
      if (matchedOutIds.has(inRow.id)) continue
      const qty = Number(inRow.quantity) || 0
      if (category === 'IDLE') {
        idleTransferQty += qty
        idleTransferCount += 1
      } else {
        normalTransferQty += qty
        normalTransferCount += 1
      }
    }
  }

  return {
    normalTransferQty,
    idleTransferQty,
    totalTransferQty: normalTransferQty + idleTransferQty,
    normalTransferCount,
    idleTransferCount,
    byFloor: Array.from(floorOverviewMap.values()),
  }
}

/**
 * Extracts Top 5 Floors by Normal Delivered quantity for the business date.
 */
export function buildTopDeliveryFloors(
  dashboard: DashboardData
): DigitalDisplayTopDeliveryFloor[] {
  const runningDelMap = new Map(
    dashboard.normal.dailyActivity.RUNNING.items.map((i) => [i.floorId, i.delivery])
  )
  const newDelMap = new Map(
    dashboard.normal.dailyActivity.NEW.items.map((i) => [i.floorId, i.delivery])
  )

  return [...dashboard.normal.dailyActivity.combined.items]
    .sort((a, b) => b.delivery - a.delivery)
    .slice(0, 5)
    .map((item, idx) => ({
      rank: idx + 1,
      floorId: item.floorId,
      floorName: item.floorName,
      floorCode: item.floorCode,
      delivery: item.delivery,
      runningDelivery: runningDelMap.get(item.floorId) || 0,
      newDelivery: newDelMap.get(item.floorId) || 0,
      received: item.received,
    }))
}

/**
 * Derives Stock Alerts strictly from authoritative DailyReportData[] and DashboardData.
 * Low Stock Threshold is NOT invented when unconfigured.
 */
export function buildDigitalDisplayStockAlerts(params: {
  dailyReports: DailyReportData[]
  dashboard: DashboardData
  floors: Floor[]
}): DigitalDisplayStockAlerts {
  const { dailyReports, dashboard, floors } = params
  const floorZeroMap = new Map<string, DigitalDisplayZeroStockFloorSummary>(
    floors.map((fl) => [
      fl.id,
      {
        floorId: fl.id,
        floorName: fl.name,
        floorCode: fl.code,
        normalZeroCount: 0,
        idleZeroCount: 0,
      },
    ])
  )

  let zeroStockNormalCount = 0
  let zeroStockIdleCount = 0
  let totalAssignedNormalPairs = 0
  let totalAssignedIdlePairs = 0

  for (const report of dailyReports) {
    const flSummary = floorZeroMap.get(report.floorId) || {
      floorId: report.floorId,
      floorName: report.floorName,
      floorCode: report.floorCode,
      normalZeroCount: 0,
      idleZeroCount: 0,
    }

    const isIdle = report.category === 'IDLE'
    for (const row of report.rows) {
      if (isIdle) {
        totalAssignedIdlePairs += 1
        if (row.present <= 0) {
          zeroStockIdleCount += 1
          flSummary.idleZeroCount += 1
        }
      } else {
        totalAssignedNormalPairs += 1
        if (row.present <= 0) {
          zeroStockNormalCount += 1
          flSummary.normalZeroCount += 1
        }
      }
    }
    floorZeroMap.set(report.floorId, flSummary)
  }

  const topZeroStockFloors = Array.from(floorZeroMap.values())
    .filter((f) => f.normalZeroCount > 0 || f.idleZeroCount > 0)
    .sort(
      (a, b) =>
        b.normalZeroCount + b.idleZeroCount - (a.normalZeroCount + a.idleZeroCount)
    )
    .slice(0, 6)

  const nonMovingNormalCount = dashboard.normal.nonMovingItems.length
  const nonMovingIdleCount = dashboard.idle.nonMovingItems.length
  const nonMovingTotalStockNormal = dashboard.normal.nonMovingItems.reduce(
    (sum, item) => sum + item.currentStock,
    0
  )
  const nonMovingTotalStockIdle = dashboard.idle.nonMovingItems.reduce(
    (sum, item) => sum + item.currentStock,
    0
  )

  return {
    zeroStockNormalCount,
    zeroStockIdleCount,
    totalAssignedNormalPairs,
    totalAssignedIdlePairs,
    lowStockThresholdConfigured: false,
    lowStockStatusLabel: 'Threshold Not Configured',
    nonMovingNormalCount,
    nonMovingIdleCount,
    nonMovingTotalStockNormal,
    nonMovingTotalStockIdle,
    topZeroStockFloors,
  }
}

const DEPT_HEAD_REGEX = /department\s*head|dept\.?\s*head|head\s*of\s*(department|mcd)/i
const SECTION_HEAD_REGEX = /section\s*head|head\s*of\s*section/i

/**
 * Sanitizes existing Organogram tree strictly for TV presentation:
 * strips employee_id cleanly and dynamically resolves Department Head and Section Head nodes.
 */
export function buildDigitalDisplayOrganogramView(
  payload: Awaited<ReturnType<typeof loadOrganogramData>>['payload']
): DigitalDisplayOrganogramData {
  const flattenNodes: Array<{
    node: OrganogramTreeNode
    employees: DigitalDisplayEmployeeProfile[]
  }> = []

  const convertNode = (node: OrganogramTreeNode): DigitalDisplayOrganogramNode => {
    const cleanEmployees: DigitalDisplayEmployeeProfile[] = node.employees.map((emp) => ({
      id: emp.id,
      name: emp.name,
      role_id: emp.role_id,
      designation_name: emp.designation_name,
      avatar_url: emp.avatar_url,
      roleLabel: node.displayLabel,
    }))

    flattenNodes.push({ node, employees: cleanEmployees })

    return {
      roleId: node.roleId,
      roleName: node.roleName,
      displayLabel: node.displayLabel,
      parentRoleId: node.parentRoleId,
      displayOrder: node.displayOrder,
      level: node.level,
      employees: cleanEmployees,
      children: node.children.map(convertNode),
    }
  }

  const roots = payload.tree.roots.map(convertNode)

  // Match Department Head by configured label/roleName first, then fallback to root node(s)
  const deptMatch = flattenNodes.filter(
    ({ node }) => DEPT_HEAD_REGEX.test(node.displayLabel) || DEPT_HEAD_REGEX.test(node.roleName)
  )
  const deptSource =
    deptMatch.length > 0 ? deptMatch : flattenNodes.filter(({ node }) => node.level === 0)

  // Match Section Head by configured label/roleName first, then fallback to level 1 nodes
  const sectMatch = flattenNodes.filter(
    ({ node }) =>
      SECTION_HEAD_REGEX.test(node.displayLabel) || SECTION_HEAD_REGEX.test(node.roleName)
  )
  const deptRoleIds = new Set(deptSource.map((d) => d.node.roleId))
  const sectSource =
    sectMatch.length > 0
      ? sectMatch
      : flattenNodes.filter(
          ({ node }) => node.level === 1 && !deptRoleIds.has(node.roleId)
        )

  const departmentHeads = deptSource.flatMap((item) => item.employees)
  const sectionHeads = sectSource.flatMap((item) => item.employees)

  return {
    general: {
      ...payload.general,
      showEmployeeId: false, // Strict TV privacy override
    },
    departmentHeads,
    sectionHeads,
    departmentHeadLabel: deptSource[0]?.node.displayLabel || null,
    sectionHeadLabel: sectSource[0]?.node.displayLabel || null,
    roots,
    totalVisibleRoles: payload.tree.totalVisibleRoles,
    totalVisibleEmployees: payload.tree.totalVisibleEmployees,
    generatedAt: payload.generatedAt,
  }
}

/**
 * Coordinates one authoritative pass loading all shared data for all 4 Digital Display screens.
 */
export async function loadDigitalDisplayData(
  actor: CurrentUser
): Promise<DigitalDisplayDataPayload> {
  const admin = getAdminClient()
  const settings = await getDigitalDisplaySettings()
  const { date, month, year, monthLabel } = getDhakaBusinessDateParts()
  const canControlDisplay =
    actor.isSiteAdmin ||
    (await hasPermission(actor.profile.id, PERMISSIONS.ADMIN.SETTINGS.VIEW))

  if (!settings.enabled) {
    return {
      enabled: false,
      settings,
      businessDate: date,
      businessMonth: month,
      businessYear: year,
      businessMonthLabel: monthLabel,
      refreshedAt: new Date().toISOString(),
      dashboard: null,
      bnrOverview: null,
      transferOverview: null,
      topDeliveryFloors: [],
      stockAlerts: null,
      organogram: null,
      organogramError: null,
      canControlDisplay,
    }
  }

  const { floors, allowedCategories } = await resolveDigitalDisplayScope(actor)
  const targetFloorIds = floors.map((f) => f.id)

  const [{ dashboard, dailyReports }, transferOverview, organogramResult] =
    await Promise.all([
      getDashboardDataWithReports(
        {
          date,
          floorId: 'all',
          category: 'ALL',
          month,
          year,
        },
        actor,
        floors,
        allowedCategories
      ),
      computeDeduplicatedDailyTransfers({
        admin,
        businessDate: date,
        targetFloorIds,
        targetCategories: allowedCategories,
        floors,
      }),
      settings.showOrganogram
        ? loadOrganogramData()
            .then(({ payload }) => ({
              data: buildDigitalDisplayOrganogramView(payload),
              error: null as string | null,
            }))
            .catch((err: unknown) => ({
              data: null as DigitalDisplayOrganogramData | null,
              error:
                err instanceof Error
                  ? err.message
                  : 'Unable to load Organogram data.',
            }))
        : Promise.resolve({
            data: null as DigitalDisplayOrganogramData | null,
            error: null as string | null,
          }),
    ])

  const bnrOverview = buildDigitalDisplayBnrOverview(dailyReports, floors)
  const topDeliveryFloors = buildTopDeliveryFloors(dashboard)
  const stockAlerts = buildDigitalDisplayStockAlerts({
    dailyReports,
    dashboard,
    floors,
  })

  return {
    enabled: true,
    settings,
    businessDate: date,
    businessMonth: month,
    businessYear: year,
    businessMonthLabel: monthLabel,
    refreshedAt: new Date().toISOString(),
    dashboard,
    bnrOverview,
    transferOverview,
    topDeliveryFloors,
    stockAlerts,
    organogram: organogramResult.data,
    organogramError: organogramResult.error,
    canControlDisplay,
  }
}
