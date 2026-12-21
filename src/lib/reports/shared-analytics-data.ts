import { getAdminClient } from '@/lib/supabase/admin'
import { fetchAllRowsPaginated } from '@/lib/supabase/pagination'
import type { CurrentUser, DailyEntryCategory } from '@/types'

type AdminClient = ReturnType<typeof getAdminClient>

export interface FloorMetaEntry {
  floorName: string
  floorCode: string | null
  locationName: string | null
  sortOrder: number
}

export interface SharedNeedleReferenceData {
  categorySettingsMap: Map<DailyEntryCategory, { documentNo: string; versionNo: string }>
  floorMetaMap: Map<string, FloorMetaEntry>
  normalItemsMap: Map<string, any>
  idleItemsMap: Map<string, any>
  normalAssignMap: Map<string, string[]>
  idleAssignMap: Map<string, string[]>
}

export interface DailyTxAggregateRow {
  floor_id: string
  needle_item_id: string
  previous: number
  received: number
  delivery: number
  transfer_in: number
  transfer_out: number
  adjustment: number
  req_no: string | null
  receive_req_no: string | null
  last_transfer_note: string | null
}

export interface PeriodTxAggregateRow {
  floor_id: string
  needle_item_id: string
  previous: number
  received: number
  delivery: number
  transfer_in: number
  transfer_out: number
  adjustment: number
  last_transfer_note: string | null
}

export interface DashboardAnalyticsAggregateRow {
  record_kind: 'MOVEMENT' | 'MONTH'
  floor_id: string
  needle_item_id: string
  month_index: number
  closing_stock: number
  received: number
  delivery: number
  first_tx_date: string | null
  last_qualifying_date: string | null
}

export interface RawTransactionRow {
  id?: string
  needle_item_id: string
  floor_id: string
  transaction_date: string
  transaction_type: string
  quantity: number | string
  req_no?: string | null
  notes?: string | null
}

export interface ClosingStockActivityDateEntry {
  lastReceiveDate: string | null
  lastDeliveryDate: string | null
}

export function getCategoryTransactionTableName(category: DailyEntryCategory): string {
  switch (category) {
    case 'RUNNING':
      return 'needle_running_transactions'
    case 'NEW':
      return 'needle_new_transactions'
    case 'IDLE':
      return 'needle_idle_transactions'
  }
}

/**
 * Authoritative floor-scope filter used across batch analytical and reporting services
 * so non-Site-Admin callers can never request or aggregate unauthorized floors.
 */
export function filterAuthorizedFloorIds(actor: CurrentUser, requestedFloorIds: string[]): string[] {
  if (actor.isSiteAdmin) return requestedFloorIds
  const allowed = new Set<string>()
  const profile = actor.profile
  if (Array.isArray(profile?.floor_ids)) {
    for (const fid of profile.floor_ids) {
      if (fid) allowed.add(fid)
    }
  }
  if (profile?.floor_id) {
    allowed.add(profile.floor_id)
  }
  return requestedFloorIds.filter((id) => allowed.has(id))
}

function isRpcUnavailableError(error: any): boolean {
  if (!error) return false
  const code = String(error.code || '')
  const message = String(error.message || '')
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    message.includes('Could not find the function') ||
    message.includes('does not exist')
  )
}

async function fetchCategorySettingsOnce(
  admin: AdminClient
): Promise<Map<DailyEntryCategory, { documentNo: string; versionNo: string }>> {
  const categories: DailyEntryCategory[] = ['RUNNING', 'NEW', 'IDLE']
  const settingsMap = new Map<DailyEntryCategory, { documentNo: string; versionNo: string }>()
  for (const cat of categories) {
    settingsMap.set(cat, { documentNo: 'QA/03/310', versionNo: '01/2026' })
  }

  try {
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
    const { data, error } = await admin
      .from('system_settings')
      .select('setting_key, setting_value')
      .in('setting_key', keys)

    if (error || !data) return settingsMap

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
      settingsMap.set(cat, {
        documentNo: valMap.get(docKey) || valMap.get('daily_report.document_no') || 'QA/03/310',
        versionNo: valMap.get(verKey) || valMap.get('daily_report.version_no') || '01/2026',
      })
    }
    return settingsMap
  } catch {
    return settingsMap
  }
}

/**
 * Loads floors, master catalogs, floor assignments, and optional report settings ONCE
 * per logical request so Dashboard, Digital Display, Daily Report, Monthly Report, and
 * Report Studio never duplicate identical reference queries.
 */
export async function loadSharedNeedleReferenceData(params: {
  admin: AdminClient
  floorIds: string[]
  categories: DailyEntryCategory[]
  includeReportSettings?: boolean
}): Promise<SharedNeedleReferenceData> {
  const { admin, floorIds, categories, includeReportSettings = true } = params
  const needsNormal = categories.includes('NEW') || categories.includes('RUNNING')
  const needsIdle = categories.includes('IDLE')

  const defaultSettings = new Map<DailyEntryCategory, { documentNo: string; versionNo: string }>([
    ['RUNNING', { documentNo: 'QA/03/310', versionNo: '01/2026' }],
    ['NEW', { documentNo: 'QA/03/310', versionNo: '01/2026' }],
    ['IDLE', { documentNo: 'QA/03/310', versionNo: '01/2026' }],
  ])

  const [categorySettingsMap, floorResult, nItems, iItems, nAssign, iAssign] = await Promise.all([
    includeReportSettings ? fetchCategorySettingsOnce(admin) : Promise.resolve(defaultSettings),
    admin
      .from('floors')
      .select('id, name, code, active, sort_order, floor_locations(name)')
      .in('id', floorIds)
      .order('sort_order', { ascending: true }),
    needsNormal
      ? fetchAllRowsPaginated<any>(() =>
          admin
            .from('normal_needle_items')
            .select('id, item_code, needle_type, size_dia, brand, unit_price_usd, active')
            .order('id', { ascending: true })
        )
      : Promise.resolve([]),
    needsIdle
      ? fetchAllRowsPaginated<any>(() =>
          admin
            .from('idle_needle_items')
            .select('id, item_code, needle_type, size_dia, brand, unit_price_usd, active')
            .order('id', { ascending: true })
        )
      : Promise.resolve([]),
    needsNormal
      ? (async () => {
          try {
            return await fetchAllRowsPaginated<any>(() =>
              admin
                .from('normal_needle_floor_assignments')
                .select('id, needle_item_id, floor_id, entry_type')
                .in('floor_id', floorIds)
                .order('id', { ascending: true })
            )
          } catch (err: any) {
            if (err?.code === '42703' || err?.message?.includes('entry_type')) {
              const fb = await fetchAllRowsPaginated<any>(() =>
                admin
                  .from('normal_needle_floor_assignments')
                  .select('id, needle_item_id, floor_id')
                  .in('floor_id', floorIds)
                  .order('id', { ascending: true })
              )
              return [
                ...fb.map((a: any) => ({ ...a, entry_type: 'new' })),
                ...fb.map((a: any) => ({ ...a, entry_type: 'running' })),
              ]
            }
            throw err
          }
        })()
      : Promise.resolve([]),
    needsIdle
      ? fetchAllRowsPaginated<any>(() =>
          admin
            .from('idle_needle_floor_assignments')
            .select('id, floor_id, needle_item_id')
            .in('floor_id', floorIds)
            .order('id', { ascending: true })
        )
      : Promise.resolve([]),
  ])

  if (floorResult.error) throw floorResult.error

  const floorMetaMap = new Map<string, FloorMetaEntry>()
  for (const f of floorResult.data || []) {
    floorMetaMap.set(f.id, {
      floorName: f.name || 'Unknown Floor',
      floorCode: f.code || null,
      locationName: (f.floor_locations as any)?.name || null,
      sortOrder: f.sort_order ?? 0,
    })
  }

  const normalItemsMap = new Map<string, any>()
  for (const it of nItems) {
    normalItemsMap.set(it.id, it)
  }

  const idleItemsMap = new Map<string, any>()
  for (const it of iItems) {
    idleItemsMap.set(it.id, it)
  }

  const normalAssignMap = new Map<string, string[]>()
  for (const a of nAssign) {
    const entryType = (a.entry_type || '').toUpperCase()
    if (entryType === 'NEW') {
      const key = `${a.floor_id}__NEW`
      const list = normalAssignMap.get(key) || []
      list.push(a.needle_item_id)
      normalAssignMap.set(key, list)
    } else if (entryType === 'RUNNING') {
      const key = `${a.floor_id}__RUNNING`
      const list = normalAssignMap.get(key) || []
      list.push(a.needle_item_id)
      normalAssignMap.set(key, list)
    } else {
      const kNew = `${a.floor_id}__NEW`
      const lNew = normalAssignMap.get(kNew) || []
      lNew.push(a.needle_item_id)
      normalAssignMap.set(kNew, lNew)

      const kRun = `${a.floor_id}__RUNNING`
      const lRun = normalAssignMap.get(kRun) || []
      lRun.push(a.needle_item_id)
      normalAssignMap.set(kRun, lRun)
    }
  }

  const idleAssignMap = new Map<string, string[]>()
  for (const a of iAssign) {
    const key = `${a.floor_id}__IDLE`
    const list = idleAssignMap.get(key) || []
    list.push(a.needle_item_id)
    idleAssignMap.set(key, list)
  }

  return {
    categorySettingsMap,
    floorMetaMap,
    normalItemsMap,
    idleItemsMap,
    normalAssignMap,
    idleAssignMap,
  }
}

export async function fetchRawCategoryTransactionsUpTo(params: {
  admin: AdminClient
  category: DailyEntryCategory
  floorIds: string[]
  cutoffDate: string
  includeReqNo?: boolean
}): Promise<RawTransactionRow[]> {
  const table = getCategoryTransactionTableName(params.category)

  return fetchAllRowsPaginated<RawTransactionRow>(() => {
    const base = params.admin.from(table)
    const selected = params.includeReqNo
      ? base.select('id, needle_item_id, floor_id, transaction_date, transaction_type, quantity, req_no, notes')
      : base.select('id, needle_item_id, floor_id, transaction_date, transaction_type, quantity, notes')
    return selected
      .in('floor_id', params.floorIds)
      .lte('transaction_date', params.cutoffDate)
      .order('id', { ascending: true })
  })
}

/**
 * Pure TypeScript aggregator matching `get_needle_daily_tx_aggregates` SQL semantics.
 * Used both as pre-migration fallback and for shared in-memory preloads.
 */
export function aggregateDailyTransactionsInMemory(
  txs: RawTransactionRow[],
  targetDate: string
): Map<string, DailyTxAggregateRow> {
  const grouped = new Map<string, DailyTxAggregateRow>()

  for (const tx of txs) {
    if (tx.transaction_date > targetDate) continue
    const key = `${tx.floor_id}__${tx.needle_item_id}`
    let agg = grouped.get(key)
    if (!agg) {
      agg = {
        floor_id: tx.floor_id,
        needle_item_id: tx.needle_item_id,
        previous: 0,
        received: 0,
        delivery: 0,
        transfer_in: 0,
        transfer_out: 0,
        adjustment: 0,
        req_no: null,
        receive_req_no: null,
        last_transfer_note: null,
      }
      grouped.set(key, agg)
    }

    const qty = Number(tx.quantity) || 0
    if (tx.transaction_date < targetDate) {
      switch (tx.transaction_type) {
        case 'OPENING':
        case 'RECEIVE':
        case 'TRANSFER_IN':
        case 'ADJUSTMENT_IN':
          agg.previous += qty
          break
        case 'ISSUE':
        case 'TRANSFER_OUT':
        case 'ADJUSTMENT_OUT':
          agg.previous -= qty
          break
      }
    } else if (tx.transaction_date === targetDate) {
      if (tx.req_no) agg.req_no = tx.req_no
      if (tx.transaction_type === 'RECEIVE' && tx.req_no && !agg.receive_req_no) {
        agg.receive_req_no = tx.req_no
      }
      switch (tx.transaction_type) {
        case 'RECEIVE':
          agg.received += qty
          break
        case 'ISSUE':
          agg.delivery += qty
          break
        case 'TRANSFER_IN':
          agg.transfer_in += qty
          if (tx.notes) agg.last_transfer_note = tx.notes
          break
        case 'TRANSFER_OUT':
          agg.transfer_out += qty
          if (tx.notes) agg.last_transfer_note = tx.notes
          break
        case 'ADJUSTMENT_IN':
          agg.adjustment += qty
          break
        case 'ADJUSTMENT_OUT':
          agg.adjustment -= qty
          break
      }
    }
  }

  return grouped
}

/**
 * Pure TypeScript aggregator matching `get_needle_period_tx_aggregates` SQL semantics.
 */
export function aggregatePeriodTransactionsInMemory(
  txs: RawTransactionRow[],
  startDate: string,
  endDate: string
): Map<string, PeriodTxAggregateRow> {
  const grouped = new Map<string, PeriodTxAggregateRow>()

  for (const tx of txs) {
    if (tx.transaction_date > endDate) continue
    const key = `${tx.floor_id}__${tx.needle_item_id}`
    let agg = grouped.get(key)
    if (!agg) {
      agg = {
        floor_id: tx.floor_id,
        needle_item_id: tx.needle_item_id,
        previous: 0,
        received: 0,
        delivery: 0,
        transfer_in: 0,
        transfer_out: 0,
        adjustment: 0,
        last_transfer_note: null,
      }
      grouped.set(key, agg)
    }

    const qty = Number(tx.quantity) || 0
    if (tx.transaction_date < startDate) {
      switch (tx.transaction_type) {
        case 'OPENING':
        case 'RECEIVE':
        case 'TRANSFER_IN':
        case 'ADJUSTMENT_IN':
          agg.previous += qty
          break
        case 'ISSUE':
        case 'TRANSFER_OUT':
        case 'ADJUSTMENT_OUT':
          agg.previous -= qty
          break
      }
    } else if (tx.transaction_date >= startDate && tx.transaction_date <= endDate) {
      switch (tx.transaction_type) {
        case 'RECEIVE':
          agg.received += qty
          break
        case 'ISSUE':
          agg.delivery += qty
          break
        case 'TRANSFER_IN':
          agg.transfer_in += qty
          if (tx.notes) agg.last_transfer_note = tx.notes
          break
        case 'TRANSFER_OUT':
          agg.transfer_out += qty
          if (tx.notes) agg.last_transfer_note = tx.notes
          break
        case 'ADJUSTMENT_IN':
          agg.adjustment += qty
          break
        case 'ADJUSTMENT_OUT':
          agg.adjustment -= qty
          break
      }
    }
  }

  return grouped
}

export async function fetchDailyTxAggregatesWithFallback(params: {
  admin: AdminClient
  category: DailyEntryCategory
  floorIds: string[]
  date: string
  preloadedRawTxs?: RawTransactionRow[]
}): Promise<Map<string, DailyTxAggregateRow>> {
  if (params.preloadedRawTxs) {
    return aggregateDailyTransactionsInMemory(params.preloadedRawTxs, params.date)
  }

  if (typeof (params.admin as any)?.rpc === 'function') {
    try {
      const { data, error } = await (params.admin as any).rpc('get_needle_daily_tx_aggregates', {
        p_category: params.category,
        p_floor_ids: params.floorIds,
        p_date: params.date,
      })

      if (!error && Array.isArray(data)) {
        const map = new Map<string, DailyTxAggregateRow>()
        for (const r of data) {
          map.set(`${r.floor_id}__${r.needle_item_id}`, {
            floor_id: r.floor_id,
            needle_item_id: r.needle_item_id,
            previous: Number(r.previous) || 0,
            received: Number(r.received) || 0,
            delivery: Number(r.delivery) || 0,
            transfer_in: Number(r.transfer_in) || 0,
            transfer_out: Number(r.transfer_out) || 0,
            adjustment: Number(r.adjustment) || 0,
            req_no: r.req_no || null,
            receive_req_no: r.receive_req_no || null,
            last_transfer_note: r.last_transfer_note || null,
          })
        }
        return map
      }

      if (error && !isRpcUnavailableError(error)) {
        throw error
      }
    } catch (err) {
      if (!isRpcUnavailableError(err)) {
        throw err
      }
    }
  }

  const rawTxs = await fetchRawCategoryTransactionsUpTo({
    admin: params.admin,
    category: params.category,
    floorIds: params.floorIds,
    cutoffDate: params.date,
    includeReqNo: true,
  })
  return aggregateDailyTransactionsInMemory(rawTxs, params.date)
}

export async function fetchPeriodTxAggregatesWithFallback(params: {
  admin: AdminClient
  category: DailyEntryCategory
  floorIds: string[]
  startDate: string
  endDate: string
  preloadedRawTxs?: RawTransactionRow[]
}): Promise<Map<string, PeriodTxAggregateRow>> {
  if (params.preloadedRawTxs) {
    return aggregatePeriodTransactionsInMemory(params.preloadedRawTxs, params.startDate, params.endDate)
  }

  if (typeof (params.admin as any)?.rpc === 'function') {
    try {
      const { data, error } = await (params.admin as any).rpc('get_needle_period_tx_aggregates', {
        p_category: params.category,
        p_floor_ids: params.floorIds,
        p_start_date: params.startDate,
        p_end_date: params.endDate,
      })

      if (!error && Array.isArray(data)) {
        const map = new Map<string, PeriodTxAggregateRow>()
        for (const r of data) {
          map.set(`${r.floor_id}__${r.needle_item_id}`, {
            floor_id: r.floor_id,
            needle_item_id: r.needle_item_id,
            previous: Number(r.previous) || 0,
            received: Number(r.received) || 0,
            delivery: Number(r.delivery) || 0,
            transfer_in: Number(r.transfer_in) || 0,
            transfer_out: Number(r.transfer_out) || 0,
            adjustment: Number(r.adjustment) || 0,
            last_transfer_note: r.last_transfer_note || null,
          })
        }
        return map
      }

      if (error && !isRpcUnavailableError(error)) {
        throw error
      }
    } catch (err) {
      if (!isRpcUnavailableError(err)) {
        throw err
      }
    }
  }

  const rawTxs = await fetchRawCategoryTransactionsUpTo({
    admin: params.admin,
    category: params.category,
    floorIds: params.floorIds,
    cutoffDate: params.endDate,
    includeReqNo: false,
  })
  return aggregatePeriodTransactionsInMemory(rawTxs, params.startDate, params.endDate)
}

export async function fetchDashboardAnalyticsWithFallback(params: {
  admin: AdminClient
  category: DailyEntryCategory
  floorIds: string[]
  asOfDate: string
  monthTargets: { startDate: string; endDate: string }[]
  preloadedRawTxs?: RawTransactionRow[]
}): Promise<{ usedRpc: boolean; rows: DashboardAnalyticsAggregateRow[]; rawTxs?: RawTransactionRow[] }> {
  if (!params.preloadedRawTxs && typeof (params.admin as any)?.rpc === 'function') {
    try {
      const { data, error } = await (params.admin as any).rpc(
        'get_needle_dashboard_analytics_aggregates',
        {
          p_category: params.category,
          p_floor_ids: params.floorIds,
          p_as_of_date: params.asOfDate,
          p_month_starts: params.monthTargets.map((m) => m.startDate),
          p_month_ends: params.monthTargets.map((m) => m.endDate),
        }
      )

      if (!error && Array.isArray(data)) {
        const rows: DashboardAnalyticsAggregateRow[] = data.map((r: any) => ({
          record_kind: r.record_kind,
          floor_id: r.floor_id,
          needle_item_id: r.needle_item_id,
          month_index: Number(r.month_index) || 0,
          closing_stock: Number(r.closing_stock) || 0,
          received: Number(r.received) || 0,
          delivery: Number(r.delivery) || 0,
          first_tx_date: r.first_tx_date || null,
          last_qualifying_date: r.last_qualifying_date || null,
        }))
        return { usedRpc: true, rows }
      }

      if (error && !isRpcUnavailableError(error)) {
        throw error
      }
    } catch (err) {
      if (!isRpcUnavailableError(err)) {
        throw err
      }
    }
  }

  const maxEnd = params.monthTargets[params.monthTargets.length - 1]?.endDate || params.asOfDate
  const maxCutoff = params.asOfDate > maxEnd ? params.asOfDate : maxEnd
  const rawTxs =
    params.preloadedRawTxs ??
    (await fetchRawCategoryTransactionsUpTo({
      admin: params.admin,
      category: params.category,
      floorIds: params.floorIds,
      cutoffDate: maxCutoff,
      includeReqNo: true,
    }))

  return { usedRpc: false, rows: [], rawTxs }
}

/**
 * Batch-fetches the latest RECEIVE and ISSUE transaction dates (<= cutoffDate)
 * separately per (floor_id, category, needle_item_id) using the existing paginated
 * query system. Returns a Map keyed by `${floor_id}__${category}__${needle_item_id}`.
 */
export async function fetchClosingStockActivityDates(params: {
  cutoffDate: string
  newReports: { floorId: string }[]
  runningReports: { floorId: string }[]
  idleReports: { floorId: string }[]
  admin?: AdminClient
}): Promise<Map<string, ClosingStockActivityDateEntry>> {
  const admin = params.admin ?? getAdminClient()
  const result = new Map<string, ClosingStockActivityDateEntry>()

  const categoryGroups: Array<{ category: DailyEntryCategory; floorIds: string[] }> = (
    [
      {
        category: 'NEW' as DailyEntryCategory,
        floorIds: Array.from(new Set(params.newReports.map((r) => r.floorId))),
      },
      {
        category: 'RUNNING' as DailyEntryCategory,
        floorIds: Array.from(new Set(params.runningReports.map((r) => r.floorId))),
      },
      {
        category: 'IDLE' as DailyEntryCategory,
        floorIds: Array.from(new Set(params.idleReports.map((r) => r.floorId))),
      },
    ]
  ).filter((g) => g.floorIds.length > 0)

  if (categoryGroups.length === 0) {
    return result
  }

  const groupResults = await Promise.all(
    categoryGroups.map(async ({ category, floorIds }) => {
      const table = getCategoryTransactionTableName(category)
      const rows = await fetchAllRowsPaginated<{
        id: string
        floor_id: string
        needle_item_id: string
        transaction_date: string
        transaction_type: string
      }>(() =>
        admin
          .from(table)
          .select('id, floor_id, needle_item_id, transaction_date, transaction_type')
          .in('floor_id', floorIds)
          .in('transaction_type', ['RECEIVE', 'ISSUE'])
          .lte('transaction_date', params.cutoffDate)
          .order('id', { ascending: true })
      )
      return { category, rows }
    })
  )

  for (const { category, rows } of groupResults) {
    for (const row of rows) {
      const txDate =
        typeof row.transaction_date === 'string' ? row.transaction_date.slice(0, 10) : null
      if (!txDate) continue

      const key = `${row.floor_id}__${category}__${row.needle_item_id}`
      let entry = result.get(key)
      if (!entry) {
        entry = { lastReceiveDate: null, lastDeliveryDate: null }
        result.set(key, entry)
      }

      if (row.transaction_type === 'RECEIVE') {
        if (!entry.lastReceiveDate || txDate > entry.lastReceiveDate) {
          entry.lastReceiveDate = txDate
        }
      } else if (row.transaction_type === 'ISSUE') {
        if (!entry.lastDeliveryDate || txDate > entry.lastDeliveryDate) {
          entry.lastDeliveryDate = txDate
        }
      }
    }
  }

  return result
}
