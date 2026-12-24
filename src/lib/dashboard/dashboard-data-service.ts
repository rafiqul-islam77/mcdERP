import { getAdminClient } from '@/lib/supabase/admin'
import { getCachedPublicSettingsRows } from '@/lib/cache/reference-cache'
import { getBatchDailyReportData } from '@/lib/reports/daily-report-service'
import { getBatchMonthlyReportData, getMonthBoundaries } from '@/lib/reports/monthly-report-service'
import {
  loadSharedNeedleReferenceData,
  fetchDashboardAnalyticsWithFallback,
} from '@/lib/reports/shared-analytics-data'
import { getDhakaTodayStr } from '@/lib/date/dhaka'
import type {
  DailyEntryCategory,
  DailyReportData,
  MonthlyReportData,
  Floor,
  CurrentUser,
} from '@/types'
import type {
  DashboardData,
  DashboardFilters,
  MonthlyClosingStockPoint,
} from './dashboard-types'
import {
  aggregateCategoryFloorActivity,
  aggregateCategoryFloorStock,
  calculateIdleFloorDistribution,
  calculateIdleKPIs,
  calculateNormalKPIs,
  calculateNormalStockDistribution,
  combineNormalFloorActivity,
  combineNormalFloorStock,
  extractNonMovingItems,
} from './dashboard-aggregations'

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

function parseNonNegativeIntSetting(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null
  const trimmed = String(value).trim()
  if (trimmed === '' || !/^\d+$/.test(trimmed)) return null
  return parseInt(trimmed, 10)
}

/**
 * Fetches global Dashboard General Information settings (Total Needle Booth & Total Manpower)
 * from public.system_settings. Unset/missing values return null ("Not Available"); "0" returns 0.
 */
export async function getDashboardFacilitySettings(): Promise<{
  needleBoothCount: number | null
  manpowerCount: number | null
}> {
  try {
    const data = await getCachedPublicSettingsRows()
    if (!data || data.length === 0) {
      return { needleBoothCount: null, manpowerCount: null }
    }

    const map = new Map<string, string | null>()
    for (const row of data) {
      map.set(row.setting_key, row.setting_value)
    }

    return {
      needleBoothCount: parseNonNegativeIntSetting(map.get('total_needle_booth')),
      manpowerCount: parseNonNegativeIntSetting(map.get('total_manpower')),
    }
  } catch {
    return { needleBoothCount: null, manpowerCount: null }
  }
}

function createEmptyDashboardData(
  filters: DashboardFilters,
  authorizedFloorIds: string[],
  authorizedCategories: DailyEntryCategory[],
  allAuthorizedFloors: Floor[],
  monthStr: string,
  facilityKpis: { needleBoothCount: number | null; manpowerCount: number | null }
): DashboardData {
  const emptyActivity = (cat: DailyEntryCategory | 'NORMAL') => ({
    category: cat,
    items: [],
    totalReceived: 0,
    totalDelivery: 0,
  })
  const emptyStock = (cat: DailyEntryCategory | 'NORMAL') => ({
    category: cat,
    items: [],
    totalStock: 0,
  })

  return {
    filters,
    facilityKpis,
    normal: {
      kpis: {
        runningStock: 0,
        newStock: 0,
        totalNormalStock: 0,
        todayReceived: 0,
        todayRunningReceived: 0,
        todayNewReceived: 0,
        todayDelivery: 0,
        todayRunningDelivery: 0,
        todayNewDelivery: 0,
        monthlyReceived: 0,
        monthlyRunningReceived: 0,
        monthlyNewReceived: 0,
        monthlyDelivery: 0,
        monthlyRunningDelivery: 0,
        monthlyNewDelivery: 0,
      },
      dailyActivity: {
        RUNNING: emptyActivity('RUNNING'),
        NEW: emptyActivity('NEW'),
        combined: emptyActivity('NORMAL'),
      },
      monthlyActivity: {
        RUNNING: emptyActivity('RUNNING'),
        NEW: emptyActivity('NEW'),
        combined: emptyActivity('NORMAL'),
      },
      floorStock: {
        RUNNING: emptyStock('RUNNING'),
        NEW: emptyStock('NEW'),
        combined: emptyStock('NORMAL'),
      },
      stockDistribution: [],
      nonMovingItems: [],
      nonMovingByFloor: [],
    },
    idle: {
      kpis: {
        totalIdleStock: 0,
        todayReceived: 0,
        todayDelivery: 0,
        monthlyReceived: 0,
        monthlyDelivery: 0,
        activeIdleFloorsCount: 0,
        totalAuthorizedFloorsCount: authorizedFloorIds.length,
      },
      dailyActivity: emptyActivity('IDLE'),
      monthlyActivity: emptyActivity('IDLE'),
      floorStock: emptyStock('IDLE'),
      stockDistributionByFloor: [],
      nonMovingItems: [],
      nonMovingByFloor: [],
    },
    monthlyStockTrend: [],
    authorizedFloorIds,
    authorizedCategories,
    allAuthorizedFloors,
    asOfDate: filters.date,
    asOfMonth: monthStr,
  }
}

/**
 * Coordinated Dashboard Data Service
 *
 * Implements the single coordinated pipeline:
 * 1. Resolves authorized floors and categories for the current actor.
 * 2. Loads ALL authorized categories once (Normal: RUNNING + NEW, Idle: IDLE)
 *    via getBatchDailyReportData() & getBatchMonthlyReportData() (500-row batch pagination).
 *    This allows switching between Normal & Idle tabs without redundant DB queries.
 * 3. Extracts transaction movement dates for separated Normal vs Idle 2-month non-moving items.
 * 4. Computes 12-month closing stock & monthly movement trends from one batch preload.
 * 5. Strictly separates Normal Needle (RUNNING + NEW) from Idle Needle (IDLE only).
 */
export async function getDashboardDataWithReports(
  filters: DashboardFilters,
  actor: CurrentUser,
  allAuthorizedFloors: Floor[],
  authorizedCategories: DailyEntryCategory[]
): Promise<{ dashboard: DashboardData; dailyReports: DailyReportData[] }> {
  const admin = getAdminClient()
  const monthStr = `${filters.year}-${String(filters.month).padStart(2, '0')}`
  const facilityKpis = await getDashboardFacilitySettings()

  // 1. Determine target floors (strictly constrained to authorized floors)
  const authorizedFloorIds = allAuthorizedFloors.map((f) => f.id)
  const targetFloorIds =
    filters.floorId !== 'all' && authorizedFloorIds.includes(filters.floorId)
      ? [filters.floorId]
      : authorizedFloorIds

  // 2. Always fetch all authorized categories for the selected date/floor/month
  // so tab switching (Normal <-> Idle) and Normal sub-filtering never trigger DB reloads.
  const targetCategories: DailyEntryCategory[] = [...authorizedCategories]

  if (targetFloorIds.length === 0 || targetCategories.length === 0) {
    return {
      dashboard: createEmptyDashboardData(
        filters,
        authorizedFloorIds,
        authorizedCategories,
        allAuthorizedFloors,
        monthStr,
        facilityKpis
      ),
      dailyReports: [],
    }
  }

  // 3. Load shared reference data ONCE + compute 12-Month boundaries
  const monthTargets: {
    year: number
    month: number
    monthString: string
    label: string
    startDate: string
    endDate: string
  }[] = []

  const todayDhaka = getDhakaTodayStr()
  for (let i = 11; i >= 0; i--) {
    let y = filters.year
    let m = filters.month - i
    while (m <= 0) {
      m += 12
      y -= 1
    }
    const boundaries = getMonthBoundaries({ year: y, month: m })
    const isOngoingCurrentMonth =
      todayDhaka >= boundaries.monthStart && todayDhaka <= boundaries.monthEnd
    monthTargets.push({
      year: y,
      month: m,
      monthString: boundaries.monthString,
      label: `${MONTH_SHORT_NAMES[m - 1]} '${String(y).slice(-2)}`,
      startDate: boundaries.monthStart,
      endDate: isOngoingCurrentMonth ? todayDhaka : boundaries.monthEnd,
    })
  }

  const sharedRef = await loadSharedNeedleReferenceData({
    admin,
    floorIds: targetFloorIds,
    categories: targetCategories,
    includeReportSettings: false,
  })

  // 4. Load Daily Report, Monthly Report, and 12-Month/Non-Moving analytics in parallel
  //    using the shared reference dataset (eliminating duplicate reference & transaction scans).
  const [dailyRes, monthlyRes, analyticsByCategory] = await Promise.all([
    getBatchDailyReportData({
      date: filters.date,
      floorIds: targetFloorIds,
      categories: targetCategories,
      actor,
      sharedRef,
      includeReportSettings: false,
    }),
    getBatchMonthlyReportData({
      month: monthStr,
      floorIds: targetFloorIds,
      categories: targetCategories,
      actor,
      sharedRef,
      includeReportSettings: false,
    }),
    Promise.all(
      targetCategories.map(async (cat) => ({
        category: cat,
        res: await fetchDashboardAnalyticsWithFallback({
          admin,
          category: cat,
          floorIds: targetFloorIds,
          asOfDate: filters.date,
          monthTargets,
        }),
      }))
    ),
  ])

  if (!dailyRes.success || !dailyRes.data) {
    throw new Error(dailyRes.error || 'Failed to fetch batch daily report data.')
  }
  const dailyReports: DailyReportData[] = dailyRes.data

  if (!monthlyRes.success || !monthlyRes.data) {
    throw new Error(monthlyRes.error || 'Failed to fetch batch monthly report data.')
  }
  const monthlyReports: MonthlyReportData[] = monthlyRes.data

  const assignedFloorItemKeys = new Set<string>()
  for (const rep of dailyReports) {
    for (const row of rep.rows) {
      assignedFloorItemKeys.add(`${rep.floorId}__${rep.category}__${row.needle_item_id}`)
    }
  }
  for (const rep of monthlyReports) {
    for (const row of rep.rows) {
      assignedFloorItemKeys.add(`${rep.floorId}__${rep.category}__${row.needle_item_id}`)
    }
  }

  // 5. Build Movement History Map (Non-Moving Items) & 12-Month Trend Points
  const itemMovementMap = new Map<
    string,
    { lastDate: string | null; firstDate: string | null }
  >()
  const qualifyingTypes = new Set([
    'RECEIVE',
    'ISSUE',
    'TRANSFER_IN',
    'TRANSFER_OUT',
    'ADJUSTMENT_IN',
    'ADJUSTMENT_OUT',
  ])

  const monthBuckets = monthTargets.map((target) => ({
    monthString: target.monthString,
    monthLabel: target.label,
    runningStock: 0,
    newStock: 0,
    normalTotalStock: 0,
    idleStock: 0,
    runningReceived: 0,
    runningDelivery: 0,
    newReceived: 0,
    newDelivery: 0,
    normalReceived: 0,
    normalDelivery: 0,
    idleReceived: 0,
    idleDelivery: 0,
  }))

  for (const { category, res } of analyticsByCategory) {
    if (res.usedSummaryRpc && res.summaryMovements && res.summaryMonths) {
      for (const m of res.summaryMovements) {
        const key = `${m.floor_id}__${category}__${m.needle_item_id}`
        if (!assignedFloorItemKeys.has(key)) continue
        itemMovementMap.set(key, {
          firstDate: m.first_tx_date,
          lastDate: m.last_qualifying_date,
        })
      }
      for (const monthRow of res.summaryMonths) {
        const idx = monthRow.month_index - 1
        const bucket = monthBuckets[idx]
        if (!bucket) continue
        if (category === 'RUNNING') {
          bucket.runningStock += monthRow.closing_stock
          bucket.runningReceived += monthRow.received
          bucket.runningDelivery += monthRow.delivery
        } else if (category === 'NEW') {
          bucket.newStock += monthRow.closing_stock
          bucket.newReceived += monthRow.received
          bucket.newDelivery += monthRow.delivery
        } else if (category === 'IDLE') {
          bucket.idleStock += monthRow.closing_stock
          bucket.idleReceived += monthRow.received
          bucket.idleDelivery += monthRow.delivery
        }
      }
    } else if (res.usedRpc) {
      for (const row of res.rows) {
        const key = `${row.floor_id}__${category}__${row.needle_item_id}`
        if (!assignedFloorItemKeys.has(key)) continue

        if (row.record_kind === 'MOVEMENT') {
          itemMovementMap.set(key, {
            firstDate: row.first_tx_date,
            lastDate: row.last_qualifying_date,
          })
        } else if (row.record_kind === 'MONTH') {
          const idx = row.month_index - 1
          const bucket = monthBuckets[idx]
          if (!bucket) continue
          if (category === 'RUNNING') {
            bucket.runningStock += row.closing_stock
            bucket.runningReceived += row.received
            bucket.runningDelivery += row.delivery
          } else if (category === 'NEW') {
            bucket.newStock += row.closing_stock
            bucket.newReceived += row.received
            bucket.newDelivery += row.delivery
          } else if (category === 'IDLE') {
            bucket.idleStock += row.closing_stock
            bucket.idleReceived += row.received
            bucket.idleDelivery += row.delivery
          }
        }
      }
    } else if (res.rawTxs) {
      for (const tx of res.rawTxs) {
        if (tx.transaction_date > filters.date) continue
        const key = `${tx.floor_id}__${category}__${tx.needle_item_id}`
        if (!assignedFloorItemKeys.has(key)) continue
        const cur = itemMovementMap.get(key) || { lastDate: null, firstDate: null }

        if (!cur.firstDate || tx.transaction_date < cur.firstDate) {
          cur.firstDate = tx.transaction_date
        }
        if (qualifyingTypes.has(tx.transaction_type)) {
          if (!cur.lastDate || tx.transaction_date > cur.lastDate) {
            cur.lastDate = tx.transaction_date
          }
        }
        itemMovementMap.set(key, cur)
      }

      for (let idx = 0; idx < monthTargets.length; idx++) {
        const target = monthTargets[idx]
        const bucket = monthBuckets[idx]
        let bBalance = 0
        let bReceived = 0
        let bDelivery = 0

        for (const t of res.rawTxs) {
          const key = `${t.floor_id}__${category}__${t.needle_item_id}`
          if (!assignedFloorItemKeys.has(key)) continue
          const q = Number(t.quantity) || 0
          if (t.transaction_date <= target.endDate) {
            switch (t.transaction_type) {
              case 'OPENING':
              case 'RECEIVE':
              case 'TRANSFER_IN':
              case 'ADJUSTMENT_IN':
                bBalance += q
                break
              case 'ISSUE':
              case 'TRANSFER_OUT':
              case 'ADJUSTMENT_OUT':
                bBalance -= q
                break
            }
          }
          if (t.transaction_date >= target.startDate && t.transaction_date <= target.endDate) {
            if (t.transaction_type === 'RECEIVE') bReceived += q
            if (t.transaction_type === 'ISSUE') bDelivery += q
          }
        }

        if (category === 'RUNNING') {
          bucket.runningStock += bBalance
          bucket.runningReceived += bReceived
          bucket.runningDelivery += bDelivery
        } else if (category === 'NEW') {
          bucket.newStock += bBalance
          bucket.newReceived += bReceived
          bucket.newDelivery += bDelivery
        } else if (category === 'IDLE') {
          bucket.idleStock += bBalance
          bucket.idleReceived += bReceived
          bucket.idleDelivery += bDelivery
        }
      }
    }
  }

  const monthTrendPoints: MonthlyClosingStockPoint[] = monthBuckets.map((b) => ({
    ...b,
    normalTotalStock: b.runningStock + b.newStock,
    normalReceived: b.runningReceived + b.newReceived,
    normalDelivery: b.runningDelivery + b.newDelivery,
  }))

  // 6. Strictly Separate Group 1 (NORMAL: RUNNING + NEW) and Group 2 (IDLE: IDLE only)
  const dailyRunning = aggregateCategoryFloorActivity(dailyReports, 'RUNNING')
  const dailyNew = aggregateCategoryFloorActivity(dailyReports, 'NEW')
  const dailyIdle = aggregateCategoryFloorActivity(dailyReports, 'IDLE')
  const dailyNormalCombined = combineNormalFloorActivity(dailyRunning, dailyNew)

  const monthlyRunning = aggregateCategoryFloorActivity(monthlyReports, 'RUNNING')
  const monthlyNew = aggregateCategoryFloorActivity(monthlyReports, 'NEW')
  const monthlyIdle = aggregateCategoryFloorActivity(monthlyReports, 'IDLE')
  const monthlyNormalCombined = combineNormalFloorActivity(monthlyRunning, monthlyNew)

  const stockRunning = aggregateCategoryFloorStock(dailyReports, 'RUNNING')
  const stockNew = aggregateCategoryFloorStock(dailyReports, 'NEW')
  const stockIdle = aggregateCategoryFloorStock(dailyReports, 'IDLE')
  const stockNormalCombined = combineNormalFloorStock(stockRunning, stockNew)

  // Separated Stock Distributions
  const normalStockDistribution = calculateNormalStockDistribution(
    stockRunning.totalStock,
    stockNew.totalStock,
    authorizedCategories
  )
  const idleStockDistributionByFloor = calculateIdleFloorDistribution(stockIdle)

  // Separated KPIs
  const normalKpis = calculateNormalKPIs({
    dailyRunning,
    dailyNew,
    monthlyRunning,
    monthlyNew,
    stockRunning,
    stockNew,
  })

  const idleKpis = calculateIdleKPIs({
    dailyIdle,
    monthlyIdle,
    stockIdle,
    totalAuthorizedFloorsCount: targetFloorIds.length,
  })

  // Separated Non-Moving Items
  const normalDailyReports = dailyReports.filter(
    (r) => r.category === 'RUNNING' || r.category === 'NEW'
  )
  const idleDailyReports = dailyReports.filter((r) => r.category === 'IDLE')

  const normalNonMoving = extractNonMovingItems({
    dailyReports: normalDailyReports,
    itemLastMovementMap: itemMovementMap,
    selectedDate: filters.date,
  })

  const idleNonMoving = extractNonMovingItems({
    dailyReports: idleDailyReports,
    itemLastMovementMap: itemMovementMap,
    selectedDate: filters.date,
  })

  return {
    dashboard: {
      filters,
      facilityKpis,
      normal: {
        kpis: normalKpis,
        dailyActivity: {
          RUNNING: dailyRunning,
          NEW: dailyNew,
          combined: dailyNormalCombined,
        },
        monthlyActivity: {
          RUNNING: monthlyRunning,
          NEW: monthlyNew,
          combined: monthlyNormalCombined,
        },
        floorStock: {
          RUNNING: stockRunning,
          NEW: stockNew,
          combined: stockNormalCombined,
        },
        stockDistribution: normalStockDistribution,
        nonMovingItems: normalNonMoving.nonMovingItems,
        nonMovingByFloor: normalNonMoving.nonMovingByFloor,
      },
      idle: {
        kpis: idleKpis,
        dailyActivity: dailyIdle,
        monthlyActivity: monthlyIdle,
        floorStock: stockIdle,
        stockDistributionByFloor: idleStockDistributionByFloor,
        nonMovingItems: idleNonMoving.nonMovingItems,
        nonMovingByFloor: idleNonMoving.nonMovingByFloor,
      },
      monthlyStockTrend: monthTrendPoints,
      authorizedFloorIds,
      authorizedCategories,
      allAuthorizedFloors,
      asOfDate: filters.date,
      asOfMonth: monthStr,
    },
    dailyReports,
  }
}

export async function getDashboardData(
  filters: DashboardFilters,
  actor: CurrentUser,
  allAuthorizedFloors: Floor[],
  authorizedCategories: DailyEntryCategory[]
): Promise<DashboardData> {
  const { dashboard } = await getDashboardDataWithReports(
    filters,
    actor,
    allAuthorizedFloors,
    authorizedCategories
  )
  return dashboard
}
