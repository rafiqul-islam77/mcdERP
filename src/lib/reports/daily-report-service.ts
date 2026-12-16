import { getAdminClient } from '@/lib/supabase/admin'
import { requireActiveAccount } from '@/lib/auth'
import { fetchAllRowsPaginated } from '@/lib/supabase/pagination'
import {
  loadSharedNeedleReferenceData,
  fetchDailyTxAggregatesWithFallback,
  filterAuthorizedFloorIds,
  type SharedNeedleReferenceData,
  type RawTransactionRow,
  type DailyTxAggregateRow,
} from '@/lib/reports/shared-analytics-data'
import type {
  ActionResult,
  DailyEntryCategory,
  DailyReportData,
  DailyReportRowItem,
} from '@/types'
import normalSeed from '@/lib/data/normal-needle-seed.json'
import idleSeed from '@/lib/data/idle-needle-seed.json'

// Fallback seed maps for unit prices
const normalPriceMap = new Map<string, number | null>()
for (const item of normalSeed as any[]) {
  normalPriceMap.set(item.item_code, item.unit_price_usd ?? null)
}

const idlePriceMap = new Map<string, number | null>()
for (const item of idleSeed as any[]) {
  idlePriceMap.set(item.item_code, item.unit_price_usd ?? null)
}

export { formatFloorDisplayName } from './report-utils'
export { fetchAllRowsPaginated }

/**
 * Fetch Document No and Version No for all categories in a SINGLE system_settings query
 */
export async function getAllCategorySettings(): Promise<
  Map<DailyEntryCategory, { documentNo: string; versionNo: string }>
> {
  const categories: DailyEntryCategory[] = ['RUNNING', 'NEW', 'IDLE']
  const keys = [
    'daily_report.running.document_no',
    'daily_report.running.version_no',
    'daily_report.new.document_no',
    'daily_report.new.version_no',
    'daily_report.idle.document_no',
    'daily_report.idle.version_no',
    'daily_report.document_no',
    'daily_report.version_no',
  ]

  const settingsMap = new Map<DailyEntryCategory, { documentNo: string; versionNo: string }>()
  for (const cat of categories) {
    settingsMap.set(cat, { documentNo: 'QA/03/310', versionNo: '01/2026' })
  }

  try {
    const admin = getAdminClient()
    const { data, error } = await admin
      .from('system_settings')
      .select('setting_key, setting_value')
      .in('setting_key', keys)

    if (error || !data) {
      return settingsMap
    }

    const valMap = new Map<string, string>()
    for (const s of data) {
      if (s.setting_value) {
        valMap.set(s.setting_key, s.setting_value)
      }
    }

    for (const cat of categories) {
      const catKey = cat.toLowerCase()
      const docKey = `daily_report.${catKey}.document_no`
      const verKey = `daily_report.${catKey}.version_no`
      const documentNo = valMap.get(docKey) || valMap.get('daily_report.document_no') || 'QA/03/310'
      const versionNo = valMap.get(verKey) || valMap.get('daily_report.version_no') || '01/2026'
      settingsMap.set(cat, { documentNo, versionNo })
    }

    return settingsMap
  } catch {
    return settingsMap
  }
}

/**
 * Fetch Document No and Version No for a specific category from system_settings with robust fallback
 */
export async function getSystemReportSettings(
  category: DailyEntryCategory = 'RUNNING'
): Promise<{ documentNo: string; versionNo: string }> {
  const catKey = (category || 'RUNNING').toLowerCase()
  const docKey = `daily_report.${catKey}.document_no`
  const verKey = `daily_report.${catKey}.version_no`

  try {
    const admin = getAdminClient()
    const { data, error } = await admin
      .from('system_settings')
      .select('setting_key, setting_value')
      .in('setting_key', [docKey, verKey, 'daily_report.document_no', 'daily_report.version_no'])

    if (error || !data) {
      return { documentNo: 'QA/03/310', versionNo: '01/2026' }
    }

    const map = new Map<string, string>()
    for (const s of data) {
      if (s.setting_value) {
        map.set(s.setting_key, s.setting_value)
      }
    }

    const documentNo = map.get(docKey) || map.get('daily_report.document_no') || 'QA/03/310'
    const versionNo = map.get(verKey) || map.get('daily_report.version_no') || '01/2026'

    return { documentNo, versionNo }
  } catch {
    return { documentNo: 'QA/03/310', versionNo: '01/2026' }
  }
}

/**
 * Authoritative Single-Floor Daily Report Service.
 * Delegates directly to getBatchDailyReportData so Individual Daily Report
 * and Report Studio Daily Report share the exact same authoritative pipeline
 * without duplicate floor, sheet, price, or transaction queries.
 */
export async function getDailyReportData(params: {
  date: string
  floorId: string
  category: DailyEntryCategory
  actor?: any
}): Promise<ActionResult<DailyReportData>> {
  const actor = params.actor ?? (await requireActiveAccount())
  const authorizedFloors = filterAuthorizedFloorIds(actor, [params.floorId])
  if (authorizedFloors.length === 0) {
    return {
      success: false,
      error: 'Unauthorized: You do not have access to this floor.',
    }
  }

  const batchRes = await getBatchDailyReportData({
    date: params.date,
    floorIds: authorizedFloors,
    categories: [params.category],
    actor,
  })

  if (!batchRes.success || !batchRes.data) {
    return {
      success: false,
      error: batchRes.error || 'Failed to fetch authoritative daily entry data.',
    }
  }

  const report = batchRes.data[0]
  if (!report) {
    return {
      success: false,
      error: 'Failed to fetch authoritative daily entry data.',
    }
  }

  return {
    success: true,
    data: report,
  }
}

/**
 * HIGH-PERFORMANCE BATCH DAILY REPORT SERVICE
 * Loads shared reference data once (or reuses caller's request-scoped reference data),
 * invokes PostgreSQL transaction aggregation RPCs (with automatic paginated fallback),
 * and calculates exact stock balances identically across single, batch, and studio exports.
 */
export async function getBatchDailyReportData(params: {
  date: string
  floorIds: string[]
  categories: DailyEntryCategory[]
  actor?: any
  sharedRef?: SharedNeedleReferenceData
  preloadedTxsByCategory?: Map<DailyEntryCategory, RawTransactionRow[]>
  includeReportSettings?: boolean
}): Promise<ActionResult<DailyReportData[]>> {
  if (params.floorIds.length === 0 || params.categories.length === 0) {
    return { success: true, data: [] }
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

    const [sheetRows, txAggByCategory, bnrRows] = await Promise.all([
      (async () => {
        try {
          return await fetchAllRowsPaginated<any>(() =>
            admin
              .from('needle_daily_sheets')
              .select(
                'id, floor_id, category, status, entry_date, req_no, created_by, profiles!needle_daily_sheets_created_by_fkey(name)'
              )
              .eq('entry_date', params.date)
              .in('floor_id', authorizedFloorIds)
              .in('category', params.categories)
              .order('id', { ascending: true })
          )
        } catch (sheetErr: any) {
          if (sheetErr?.code === '42703' || sheetErr?.message?.includes('req_no')) {
            return await fetchAllRowsPaginated<any>(() =>
              admin
                .from('needle_daily_sheets')
                .select(
                  'id, floor_id, category, status, entry_date, created_by, profiles!needle_daily_sheets_created_by_fkey(name)'
                )
                .eq('entry_date', params.date)
                .in('floor_id', authorizedFloorIds)
                .in('category', params.categories)
                .order('id', { ascending: true })
            )
          }
          throw sheetErr
        }
      })(),
      (async () => {
        const entries = await Promise.all(
          params.categories.map(async (cat) => {
            const aggMap = await fetchDailyTxAggregatesWithFallback({
              admin,
              category: cat,
              floorIds: authorizedFloorIds,
              date: params.date,
              preloadedRawTxs: params.preloadedTxsByCategory?.get(cat),
            })
            return [cat, aggMap] as const
          })
        )
        return new Map<DailyEntryCategory, Map<string, DailyTxAggregateRow>>(entries)
      })(),
      (async () => {
        try {
          return await fetchAllRowsPaginated<any>(() =>
            admin
              .from('needle_bnr_records')
              .select('id, needle_item_id, floor_id, category, quantity')
              .eq('record_date', params.date)
              .in('floor_id', authorizedFloorIds)
              .in('category', params.categories)
              .order('id', { ascending: true })
          )
        } catch (bnrErr: any) {
          if (
            bnrErr?.code === '42P01' ||
            bnrErr?.code === 'PGRST205' ||
            bnrErr?.message?.includes('does not exist')
          ) {
            return []
          }
          throw bnrErr
        }
      })(),
    ])

    const sheetMap = new Map<
      string,
      {
        id: string
        status: 'draft' | 'posted' | 'closed'
        req_no?: string | null
        operatorName: string | null
      }
    >()
    for (const s of sheetRows) {
      const cat = (s.category || '').toUpperCase()
      const key = `${s.floor_id}__${cat}`
      sheetMap.set(key, {
        id: s.id,
        status: s.status || 'draft',
        req_no: s.req_no ?? null,
        operatorName: (s.profiles as any)?.name || null,
      })
    }

    const bnrMap = new Map<string, number>()
    for (const b of bnrRows) {
      const cat = (b.category || '').toUpperCase()
      const key = `${b.floor_id}__${cat}__${b.needle_item_id}`
      bnrMap.set(key, Number(b.quantity) || 0)
    }

    const sortedFloorIds = [...authorizedFloorIds].sort((a, b) => {
      const orderA = floorMetaMap.get(a)?.sortOrder ?? 0
      const orderB = floorMetaMap.get(b)?.sortOrder ?? 0
      return orderA - orderB
    })

    const reports: DailyReportData[] = []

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

        const sheetKey = `${floorId}__${category}`
        const sheetInfo = sheetMap.get(sheetKey)
        const sheetStatus = sheetInfo?.status || 'draft'
        const operatorName = sheetInfo?.operatorName || actor.profile.name || 'System Operator'

        const assignedIds =
          category === 'IDLE'
            ? idleAssignMap.get(`${floorId}__IDLE`) || []
            : normalAssignMap.get(`${floorId}__${category}`) || []

        const assignedItems = assignedIds
          .map((id) => (category === 'IDLE' ? idleItemsMap.get(id) : normalItemsMap.get(id)))
          .filter(Boolean)
          .sort((a, b) => (a.item_code || '').localeCompare(b.item_code || ''))

        let sheetReqNo: string | null = sheetInfo?.req_no || null
        if (!sheetReqNo && catAggMap) {
          for (const item of assignedItems) {
            const agg = catAggMap.get(`${floorId}__${item.id}`)
            if (agg?.receive_req_no) {
              sheetReqNo = agg.receive_req_no
              break
            }
          }
        }

        let totalPrevious = 0
        let totalReceived = 0
        let totalDelivery = 0
        let totalPresent = 0
        let totalBnr = 0

        const rows: DailyReportRowItem[] = assignedItems.map((item, idx) => {
          const agg = catAggMap?.get(`${floorId}__${item.id}`)
          const previous = agg?.previous ?? 0
          const received = agg?.received ?? 0
          const delivery = agg?.delivery ?? 0
          const transfer_in = agg?.transfer_in ?? 0
          const transfer_out = agg?.transfer_out ?? 0
          const adjustment = agg?.adjustment ?? 0
          let req_no: string | null = agg?.req_no ?? null
          const last_transfer_note: string | null = agg?.last_transfer_note ?? null

          const present = previous + received + transfer_in - delivery - transfer_out + adjustment
          const bnr = bnrMap.get(`${floorId}__${category}__${item.id}`) || 0

          if (!req_no && sheetReqNo && received > 0) {
            req_no = sheetReqNo
          }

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

          let unitPriceUsd: number | null =
            item.unit_price_usd !== null && item.unit_price_usd !== undefined
              ? Number(item.unit_price_usd)
              : null

          if (unitPriceUsd === null) {
            if (category === 'IDLE') {
              unitPriceUsd = idlePriceMap.get(item.item_code) ?? null
            } else {
              unitPriceUsd = normalPriceMap.get(item.item_code) ?? null
            }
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
            req_no,
            transfer_in,
            transfer_out,
            last_transfer_note,
            sl: idx + 1,
            unit_price_usd: unitPriceUsd,
            custom: null,
            note,
          }
        })

        let sourceNote = `✅ Actual data: ${params.date}`
        const hasTransactions = rows.some(
          (r) =>
            r.received > 0 ||
            r.delivery > 0 ||
            r.bnr > 0 ||
            (r.transfer_in ?? 0) > 0 ||
            (r.transfer_out ?? 0) > 0
        )
        if (!hasTransactions && rows.some((r) => r.previous > 0)) {
          sourceNote = `⏪ Carry: ${params.date}`
        }

        reports.push({
          date: params.date,
          floorId,
          floorName: floorMeta.floorName,
          floorCode: floorMeta.floorCode,
          locationName: floorMeta.locationName,
          category,
          operatorName,
          sourceNote,
          requisitionNo: sheetReqNo,
          sheetStatus,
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

    return { success: true, data: reports }
  } catch (err: any) {
    console.error('[getBatchDailyReportData] error:', err)
    return { success: false, error: err.message || 'Failed to batch generate report data.' }
  }
}
