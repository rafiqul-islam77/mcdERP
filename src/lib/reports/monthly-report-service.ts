import { getAdminClient } from '@/lib/supabase/admin'
import { requireActiveAccount } from '@/lib/auth'
import { getDhakaTodayStr } from '@/lib/date/dhaka'
import {
  fetchAllRowsPaginated,
  formatFloorDisplayName,
} from './daily-report-service'
import {
  loadSharedNeedleReferenceData,
  fetchPeriodTxAggregatesWithFallback,
  filterAuthorizedFloorIds,
  type SharedNeedleReferenceData,
  type RawTransactionRow,
  type PeriodTxAggregateRow,
} from './shared-analytics-data'
import type {
  ActionResult,
  DailyEntryCategory,
  MonthlyReportData,
  MonthlyReportRowItem,
} from '@/types'

export { formatFloorDisplayName }

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export interface MonthBoundaries {
  year: number
  month: number // 1-12
  monthString: string // "YYYY-MM"
  monthStart: string // "YYYY-MM-01"
  monthEnd: string // "YYYY-MM-DD"
  monthLabel: string // "October 2026"
}

/**
 * Calculate precise calendar boundaries for a given month and year.
 * Handles February leap years (28/29 days) and 30/31 day months without timezone shifts.
 */
export function getMonthBoundaries(
  monthParam: string | { year: number; month: number }
): MonthBoundaries {
  let year: number
  let month: number

  if (typeof monthParam === 'string') {
    const parts = monthParam.trim().split('-')
    year = parseInt(parts[0], 10)
    month = parseInt(parts[1], 10)
  } else {
    year = monthParam.year
    month = monthParam.month
  }

  if (isNaN(year) || isNaN(month) || month < 1 || month > 12) {
    const now = new Date()
    year = now.getFullYear()
    month = now.getMonth() + 1
  }

  const monthStr = String(month).padStart(2, '0')
  const monthStart = `${year}-${monthStr}-01`
  // Date(year, month, 0) gives the last calendar day of `month` (since JS months are 0-indexed)
  const lastDay = new Date(year, month, 0).getDate()
  const monthEnd = `${year}-${monthStr}-${String(lastDay).padStart(2, '0')}`
  const monthLabel = `${MONTH_NAMES[month - 1]} ${year}`

  return {
    year,
    month,
    monthString: `${year}-${monthStr}`,
    monthStart,
    monthEnd,
    monthLabel,
  }
}

/**
 * Fetch authoritative Monthly Report for a single Floor and Category.
 */
export async function getMonthlyReportData(params: {
  month: string | { year: number; month: number }
  floorId: string
  category: DailyEntryCategory
  actor?: any
}): Promise<ActionResult<MonthlyReportData>> {
  const batchRes = await getBatchMonthlyReportData({
    month: params.month,
    floorIds: [params.floorId],
    categories: [params.category],
    actor: params.actor,
  })

  if (!batchRes.success || !batchRes.data) {
    return {
      success: false,
      error: batchRes.error || 'Failed to fetch monthly report data.',
    }
  }

  const report = batchRes.data[0]
  if (!report) {
    return {
      success: false,
      error: 'No report data found for this floor and category.',
    }
  }

  return {
    success: true,
    data: report,
  }
}

/**
 * HIGH-PERFORMANCE BATCH MONTHLY REPORT SERVICE
 * Loads all requested floors and categories in bulk queries, groups in-memory,
 * and calculates authoritative monthly balances without N+1 query loops.
 *
 * Rules:
 * - PREVIOUS: Closing stock balance on last calendar day of previous month (< monthStart)
 * - RECEIVED: Total received during selected month ([monthStart, monthEnd])
 * - DELIVERY: Total delivery/issue during selected month ([monthStart, monthEnd])
 * - PRESENT: Closing balance on final calendar day of selected month (previous + recv + xfer_in - del - xfer_out + adj)
 * - BNR: Total broken needle records during selected month (does not affect balance)
 * - REQ NO and UNIT PRICE: Omitted per Phase 4 specification.
 */
export async function getBatchMonthlyReportData(params: {
  month: string | { year: number; month: number }
  floorIds: string[]
  categories: DailyEntryCategory[]
  actor?: any
  sharedRef?: SharedNeedleReferenceData
  preloadedTxsByCategory?: Map<DailyEntryCategory, RawTransactionRow[]>
  includeReportSettings?: boolean
}): Promise<ActionResult<MonthlyReportData[]>> {
  if (params.floorIds.length === 0 || params.categories.length === 0) {
    return { success: true, data: [] }
  }

  const boundaries = getMonthBoundaries(params.month)
  const { monthStart, monthLabel, monthString } = boundaries
  let { monthEnd } = boundaries

  // Month-to-date handling: if reporting the current calendar month (Asia/Dhaka), clamp cutoff to today
  const today = getDhakaTodayStr()
  const isOngoingCurrentMonth = today >= monthStart && today <= monthEnd
  if (isOngoingCurrentMonth) {
    monthEnd = today
  }

  const actor = params.actor ?? (await requireActiveAccount())
  const authorizedFloorIds = filterAuthorizedFloorIds(actor, params.floorIds)
  if (authorizedFloorIds.length === 0) {
    return { success: true, data: [] }
  }

  const admin = getAdminClient()

  try {
    const refData =
      params.sharedRef ??
      (await loadSharedNeedleReferenceData({
        admin,
        floorIds: authorizedFloorIds,
        categories: params.categories,
        includeReportSettings: params.includeReportSettings ?? true,
      }))

    const {
      categorySettingsMap,
      floorMetaMap,
      normalItemsMap,
      idleItemsMap,
      normalAssignMap,
      idleAssignMap,
    } = refData

    const [txAggByCategory, bnrRows] = await Promise.all([
      (async () => {
        const entries = await Promise.all(
          params.categories.map(async (cat) => {
            const aggMap = await fetchPeriodTxAggregatesWithFallback({
              admin,
              category: cat,
              floorIds: authorizedFloorIds,
              startDate: monthStart,
              endDate: monthEnd,
              preloadedRawTxs: params.preloadedTxsByCategory?.get(cat),
            })
            return [cat, aggMap] as const
          })
        )
        return new Map<DailyEntryCategory, Map<string, PeriodTxAggregateRow>>(entries)
      })(),
      (async () => {
        try {
          return await fetchAllRowsPaginated<any>(() =>
            admin
              .from('needle_bnr_records')
              .select('id, needle_item_id, floor_id, category, quantity')
              .gte('record_date', monthStart)
              .lte('record_date', monthEnd)
              .in('floor_id', authorizedFloorIds)
              .in('category', params.categories)
              .order('id', { ascending: true })
          )
        } catch (bnrErr: any) {
          if (bnrErr?.code === '42P01' || bnrErr?.code === 'PGRST205' || bnrErr?.message?.includes('does not exist')) {
            return []
          }
          throw bnrErr
        }
      })(),
    ])

    const bnrMap = new Map<string, number>()
    for (const b of bnrRows) {
      const cat = (b.category || '').toUpperCase()
      const key = `${b.floor_id}__${cat}__${b.needle_item_id}`
      const cur = bnrMap.get(key) || 0
      bnrMap.set(key, cur + (Number(b.quantity) || 0))
    }

    // ─────────────────────────────────────────────────────────────────────────
    // STEP 7: In-Memory Assembly & Exact Stock Balance Calculation
    // ─────────────────────────────────────────────────────────────────────────
    const sortedFloorIds = [...authorizedFloorIds].sort((a, b) => {
      const orderA = floorMetaMap.get(a)?.sortOrder ?? 0
      const orderB = floorMetaMap.get(b)?.sortOrder ?? 0
      return orderA - orderB
    })

    const reports: MonthlyReportData[] = []

    for (const floorId of sortedFloorIds) {
      const floorMeta = floorMetaMap.get(floorId) || {
        floorName: 'Unknown Floor',
        floorCode: null,
        locationName: null,
        sortOrder: 0,
      }

      for (const category of params.categories) {
        const catSettings = categorySettingsMap.get(category) || {
          documentNo: 'QA/03/310',
          versionNo: '01/2026',
        }
        const catAggMap = txAggByCategory.get(category)

        const operatorName = actor.profile?.name || 'System Operator'

        const rawAssignedIds =
          category === 'IDLE'
            ? idleAssignMap.get(`${floorId}__IDLE`) || []
            : normalAssignMap.get(`${floorId}__${category}`) || []
        const assignedIds = Array.from(new Set(rawAssignedIds))

        const assignedItems = assignedIds
          .map((id) => (category === 'IDLE' ? idleItemsMap.get(id) : normalItemsMap.get(id)))
          .filter(Boolean)
          .sort((a, b) => (a.item_code || '').localeCompare(b.item_code || ''))

        let totalPrevious = 0
        let totalReceived = 0
        let totalDelivery = 0
        let totalPresent = 0
        let totalBnr = 0

        const rows: MonthlyReportRowItem[] = assignedItems.map((item, idx) => {
          const agg = catAggMap?.get(`${floorId}__${item.id}`)
          const previous = agg?.previous ?? 0
          const received = agg?.received ?? 0
          const delivery = agg?.delivery ?? 0
          const transfer_in = agg?.transfer_in ?? 0
          const transfer_out = agg?.transfer_out ?? 0
          const adjustment = agg?.adjustment ?? 0
          const last_transfer_note: string | null = agg?.last_transfer_note ?? null

          const present = previous + received + transfer_in - delivery - transfer_out + adjustment
          const bnr = bnrMap.get(`${floorId}__${category}__${item.id}`) || 0

          totalPrevious += previous
          totalReceived += received
          totalDelivery += delivery
          totalPresent += present
          totalBnr += bnr

          let note: string | null = null
          if (last_transfer_note) {
            note = last_transfer_note
          } else if (transfer_in > 0) {
            note = `Transfer In: +${transfer_in}`
          } else if (transfer_out > 0) {
            note = `Transfer Out: -${transfer_out}`
          }

          return {
            needle_item_id: item.id,
            item_code: item.item_code,
            needle_type: item.needle_type,
            size_dia: item.size_dia,
            brand: item.brand,
            previous,
            received,
            delivery,
            present,
            bnr,
            transfer_in,
            transfer_out,
            adjustment_in: 0,
            adjustment_out: 0,
            last_transfer_note,
            server_updated_at: Date.now(),
            sync_batch_id: '',
            sl: idx + 1,
            custom: null,
            note,
          }
        })

        // Source note
        let sourceNote = isOngoingCurrentMonth
          ? `✅ Month-to-date: ${monthLabel} (1–${parseInt(monthEnd.slice(8, 10), 10)})`
          : `✅ Actual data: ${monthLabel}`

        const hasTransactions = rows.some(
          (r) =>
            r.received > 0 ||
            r.delivery > 0 ||
            r.bnr > 0 ||
            (r.transfer_in ?? 0) > 0 ||
            (r.transfer_out ?? 0) > 0
        )
        if (!hasTransactions && rows.some((r) => r.previous > 0)) {
          sourceNote = isOngoingCurrentMonth
            ? `⏪ Carry (Month-to-date): ${monthLabel}`
            : `⏪ Carry: ${monthLabel}`
        } else if (!hasTransactions && rows.length === 0) {
          sourceNote = `ℹ️ No needle items assigned: ${monthLabel}`
        }

        reports.push({
          month: monthString,
          monthLabel,
          floorId,
          floorName: floorMeta.floorName,
          floorCode: floorMeta.floorCode,
          locationName: floorMeta.locationName,
          category,
          operatorName,
          sourceNote,
          rows,
          documentNo: catSettings.documentNo,
          versionNo: catSettings.versionNo,
          summary: {
            totalPrevious,
            totalReceived,
            totalDelivery,
            totalPresent,
            totalBnr,
          },
        })
      }
    }

    return {
      success: true,
      data: reports,
    }
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Failed to generate batch monthly report data.',
    }
  }
}
