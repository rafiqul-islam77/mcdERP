import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()

type AnyObj = Record<string, any>

function installMockedModules(mocks: Record<string, any>) {
  const originals = new Map<string, any>()
  for (const [specifier, fakeExports] of Object.entries(mocks)) {
    const resolved = require.resolve(specifier)
    originals.set(resolved, require.cache[resolved])
    require.cache[resolved] = {
      id: resolved,
      filename: resolved,
      loaded: true,
      exports: fakeExports,
    } as any
  }
  return () => {
    for (const [resolved, orig] of originals.entries()) {
      if (orig) {
        require.cache[resolved] = orig
      } else {
        delete require.cache[resolved]
      }
    }
  }
}

function createSyntheticDataset() {
  const floorA = '11111111-1111-4111-8111-111111111111'
  const floorB = '22222222-2222-4222-8222-222222222222'
  const itemRun1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  const itemNew1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
  const itemIdle1 = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'

  const tables: Record<string, AnyObj[]> = {
    system_settings: [
      { setting_key: 'total_needle_booth', setting_value: '14' },
      { setting_key: 'total_manpower', setting_value: '28' },
      { setting_key: 'daily_report.running.document_no', setting_value: 'QA/03/310' },
      { setting_key: 'daily_report.running.version_no', setting_value: '01/2026' },
    ],
    floors: [
      { id: floorA, code: 'FL-A', name: 'Floor A', active: true, sort_order: 1, floor_locations: { name: 'Building 1' } },
      { id: floorB, code: 'FL-B', name: 'Floor B', active: true, sort_order: 2, floor_locations: { name: 'Building 2' } },
    ],
    normal_needle_items: [
      { id: itemRun1, item_code: 'SN-001', needle_type: 'DBx1', size_dia: '14', brand: 'ORGAN', unit_price_usd: 0.12, active: true },
      { id: itemNew1, item_code: 'SN-002', needle_type: 'DPx5', size_dia: '16', brand: 'GROZ', unit_price_usd: 0.15, active: true },
    ],
    idle_needle_items: [
      { id: itemIdle1, item_code: 'IN-001', needle_type: 'UY128', size_dia: '12', brand: 'SCHMETZ', unit_price_usd: 0.25, active: true },
    ],
    normal_needle_floor_assignments: [
      { id: 'a1', floor_id: floorA, needle_item_id: itemRun1, entry_type: 'running' },
      { id: 'a2', floor_id: floorB, needle_item_id: itemRun1, entry_type: 'running' },
      { id: 'a3', floor_id: floorA, needle_item_id: itemNew1, entry_type: 'new' },
    ],
    idle_needle_floor_assignments: [
      { id: 'ia1', floor_id: floorA, needle_item_id: itemIdle1 },
    ],
    needle_daily_sheets: [
      { id: 's1', floor_id: floorA, category: 'RUNNING', status: 'posted', entry_date: '2026-11-15', req_no: 'REQ-A1', created_by: 'u1', profiles: { name: 'Operator A' } },
    ],
    needle_running_transactions: [
      { id: 'r1', floor_id: floorA, needle_item_id: itemRun1, transaction_date: '2026-10-31', transaction_type: 'OPENING', quantity: 100, req_no: null, notes: null },
      { id: 'r2', floor_id: floorA, needle_item_id: itemRun1, transaction_date: '2026-11-05', transaction_type: 'RECEIVE', quantity: 40, req_no: 'REQ-05', notes: null },
      { id: 'r3', floor_id: floorA, needle_item_id: itemRun1, transaction_date: '2026-11-15', transaction_type: 'RECEIVE', quantity: 20, req_no: 'REQ-A1', notes: null },
      { id: 'r4', floor_id: floorA, needle_item_id: itemRun1, transaction_date: '2026-11-15', transaction_type: 'ISSUE', quantity: 15, req_no: null, notes: null },
      { id: 'r5', floor_id: floorA, needle_item_id: itemRun1, transaction_date: '2026-11-15', transaction_type: 'TRANSFER_OUT', quantity: 10, req_no: null, notes: 'To: Floor B | Receiver: Karim' },
      { id: 'r6', floor_id: floorB, needle_item_id: itemRun1, transaction_date: '2026-11-15', transaction_type: 'TRANSFER_IN', quantity: 10, req_no: null, notes: 'From: Floor A | Receiver: Karim' },
      { id: 'r7', floor_id: floorA, needle_item_id: itemRun1, transaction_date: '2026-11-15', transaction_type: 'ADJUSTMENT_IN', quantity: 5, req_no: null, notes: null },
    ],
    needle_new_transactions: [
      { id: 'n1', floor_id: floorA, needle_item_id: itemNew1, transaction_date: '2026-11-01', transaction_type: 'OPENING', quantity: 50, req_no: null, notes: null },
    ],
    needle_idle_transactions: [
      { id: 'i1', floor_id: floorA, needle_item_id: itemIdle1, transaction_date: '2026-10-20', transaction_type: 'OPENING', quantity: 30, req_no: null, notes: null },
      { id: 'i2', floor_id: floorA, needle_item_id: itemIdle1, transaction_date: '2026-11-15', transaction_type: 'ISSUE', quantity: 4, req_no: null, notes: null },
    ],
    needle_bnr_records: [
      { id: 'b1', floor_id: floorA, needle_item_id: itemRun1, category: 'RUNNING', record_date: '2026-11-15', quantity: 3 },
      { id: 'b2', floor_id: floorA, needle_item_id: itemIdle1, category: 'IDLE', record_date: '2026-11-15', quantity: 1 },
    ],
  }

  return { floorA, floorB, itemRun1, itemNew1, itemIdle1, tables }
}

function createMockAdmin(
  tables: Record<string, AnyObj[]>,
  options: { enablePhase6Rpcs: boolean }
) {
  const queryCounts: Record<string, number> = {}
  const rpcCalls: string[] = []

  const getTxTable = (cat: string) =>
    cat === 'NEW'
      ? 'needle_new_transactions'
      : cat === 'IDLE'
        ? 'needle_idle_transactions'
        : 'needle_running_transactions'

  const admin = {
    from(table: string) {
      queryCounts[table] = (queryCounts[table] || 0) + 1
      const eqFilters: [string, any][] = []
      const inFilters: [string, any[]][] = []
      let lteFilter: [string, string] | null = null
      let gteFilter: [string, string] | null = null
      let rangeSlice: [number, number] | null = null

      const q: any = {
        select() { return q },
        eq(k: string, v: any) { eqFilters.push([k, v]); return q },
        in(k: string, vals: any[]) { inFilters.push([k, vals]); return q },
        lte(k: string, v: string) { lteFilter = [k, v]; return q },
        gte(k: string, v: string) { gteFilter = [k, v]; return q },
        order() { return q },
        range(from: number, to: number) { rangeSlice = [from, to]; return q },
        then(resolve: any, reject: any) {
          let rows = [...(tables[table] || [])]
          for (const [k, v] of eqFilters) {
            rows = rows.filter((r) => r[k] === v)
          }
          for (const [k, vals] of inFilters) {
            rows = rows.filter((r) => vals.includes(r[k]))
          }
          if (lteFilter) {
            const [k, v] = lteFilter
            rows = rows.filter((r) => String(r[k]) <= v)
          }
          if (gteFilter) {
            const [k, v] = gteFilter
            rows = rows.filter((r) => String(r[k]) >= v)
          }
          if (rangeSlice) {
            rows = rows.slice(rangeSlice[0], rangeSlice[1] + 1)
          }
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject)
        },
      }
      return q
    },
    async rpc(fnName: string, params: AnyObj) {
      rpcCalls.push(`${fnName}:${params.p_category}`)
      if (!options.enablePhase6Rpcs) {
        return { data: null, error: { code: '42883', message: 'function does not exist' } }
      }

      const rawRows = (tables[getTxTable(params.p_category)] || []).filter((r) =>
        params.p_floor_ids.includes(r.floor_id)
      )

      if (fnName === 'get_needle_daily_tx_aggregates') {
        const { aggregateDailyTransactionsInMemory } = require('../src/lib/reports/shared-analytics-data')
        const map = aggregateDailyTransactionsInMemory(rawRows, params.p_date)
        return { data: Array.from(map.values()), error: null }
      }

      if (fnName === 'get_needle_period_tx_aggregates') {
        const { aggregatePeriodTransactionsInMemory } = require('../src/lib/reports/shared-analytics-data')
        const map = aggregatePeriodTransactionsInMemory(rawRows, params.p_start_date, params.p_end_date)
        return { data: Array.from(map.values()), error: null }
      }

      if (fnName === 'get_needle_dashboard_analytics_aggregates') {
        const out: AnyObj[] = []
        const qualifying = new Set(['RECEIVE', 'ISSUE', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT'])
        const byPair = new Map<string, AnyObj[]>()
        for (const r of rawRows) {
          const k = `${r.floor_id}__${r.needle_item_id}`
          const list = byPair.get(k) || []
          list.push(r)
          byPair.set(k, list)
        }
        for (const [k, list] of byPair.entries()) {
          const [floor_id, needle_item_id] = k.split('__')
          const asOfRows = list.filter((r) => r.transaction_date <= params.p_as_of_date)
          if (asOfRows.length > 0) {
            const dates = asOfRows.map((r) => r.transaction_date).sort()
            const qDates = asOfRows.filter((r) => qualifying.has(r.transaction_type)).map((r) => r.transaction_date).sort()
            out.push({
              record_kind: 'MOVEMENT',
              floor_id,
              needle_item_id,
              month_index: 0,
              closing_stock: 0,
              received: 0,
              delivery: 0,
              first_tx_date: dates[0] || null,
              last_qualifying_date: qDates.length > 0 ? qDates[qDates.length - 1] : null,
            })
          }
          for (let idx = 0; idx < params.p_month_starts.length; idx++) {
            const mStart = params.p_month_starts[idx]
            const mEnd = params.p_month_ends[idx]
            let closing = 0
            let recv = 0
            let delv = 0
            for (const r of list) {
              const q = Number(r.quantity) || 0
              if (r.transaction_date <= mEnd) {
                if (['OPENING', 'RECEIVE', 'TRANSFER_IN', 'ADJUSTMENT_IN'].includes(r.transaction_type)) closing += q
                else if (['ISSUE', 'TRANSFER_OUT', 'ADJUSTMENT_OUT'].includes(r.transaction_type)) closing -= q
              }
              if (r.transaction_date >= mStart && r.transaction_date <= mEnd) {
                if (r.transaction_type === 'RECEIVE') recv += q
                if (r.transaction_type === 'ISSUE') delv += q
              }
            }
            out.push({
              record_kind: 'MONTH',
              floor_id,
              needle_item_id,
              month_index: idx + 1,
              closing_stock: closing,
              received: recv,
              delivery: delv,
              first_tx_date: null,
              last_qualifying_date: null,
            })
          }
        }
        return { data: out, error: null }
      }

      return { data: null, error: { code: '42883', message: 'unknown rpc' } }
    },
  }

  return { admin, queryCounts, rpcCalls }
}

test('Phase 6: Dashboard, Daily Report, and Monthly Report achieve 100% parity between RPC mode and raw paginated fallback with single-pass reference queries', async () => {
  const { floorA, floorB, tables } = createSyntheticDataset()
  const adminActor = {
    isSiteAdmin: true,
    profile: { id: 'admin-1', name: 'Admin', floor_id: null, floor_ids: [] },
    permissions: [],
  }
  const floors = [
    { id: floorA, code: 'FL-A', name: 'Floor A', active: true, sort_order: 1 },
    { id: floorB, code: 'FL-B', name: 'Floor B', active: true, sort_order: 2 },
  ] as any

  const runWithMode = async (enablePhase6Rpcs: boolean) => {
    const { admin, queryCounts, rpcCalls } = createMockAdmin(tables, { enablePhase6Rpcs })
    const restore = installMockedModules({
      '@/lib/supabase/admin': { getAdminClient: () => admin },
      '@/lib/auth': { requireActiveAccount: async () => adminActor },
    })
    try {
      delete require.cache[require.resolve('../src/lib/reports/daily-report-service')]
      delete require.cache[require.resolve('../src/lib/reports/monthly-report-service')]
      delete require.cache[require.resolve('../src/lib/dashboard/dashboard-data-service')]

      const dailySvc = require('../src/lib/reports/daily-report-service') as typeof import('../src/lib/reports/daily-report-service')
      const monthlySvc = require('../src/lib/reports/monthly-report-service') as typeof import('../src/lib/reports/monthly-report-service')
      const dashSvc = require('../src/lib/dashboard/dashboard-data-service') as typeof import('../src/lib/dashboard/dashboard-data-service')

      const dashRes = await dashSvc.getDashboardDataWithReports(
        { date: '2026-11-15', floorId: 'all', category: 'ALL', month: 11, year: 2026 },
        adminActor as any,
        floors,
        ['RUNNING', 'NEW', 'IDLE']
      )

      const singleDaily = await dailySvc.getDailyReportData({
        date: '2026-11-15',
        floorId: floorA,
        category: 'RUNNING',
        actor: adminActor,
      })

      const batchMonthly = await monthlySvc.getBatchMonthlyReportData({
        month: '2026-11',
        floorIds: [floorA, floorB],
        categories: ['RUNNING', 'NEW', 'IDLE'],
        actor: adminActor,
      })

      return { dashRes, singleDaily, batchMonthly, queryCounts, rpcCalls }
    } finally {
      restore()
    }
  }

  const rpcRun = await runWithMode(true)
  const fallbackRun = await runWithMode(false)

  // 1. Exact calculation parity across Dashboard KPIs, 12-month trend, Daily Report, Monthly Report
  const stripTimestamps = (reports: any[]) =>
    reports.map((rep) => ({
      ...rep,
      rows: rep.rows.map((r: any) => ({ ...r, server_updated_at: 0 })),
    }))
  assert.deepEqual(rpcRun.dashRes.dashboard.normal.kpis, fallbackRun.dashRes.dashboard.normal.kpis)
  assert.deepEqual(rpcRun.dashRes.dashboard.idle.kpis, fallbackRun.dashRes.dashboard.idle.kpis)
  assert.deepEqual(rpcRun.dashRes.dashboard.monthlyStockTrend, fallbackRun.dashRes.dashboard.monthlyStockTrend)
  assert.deepEqual(rpcRun.singleDaily.data, fallbackRun.singleDaily.data)
  assert.deepEqual(stripTimestamps(rpcRun.batchMonthly.data!), stripTimestamps(fallbackRun.batchMonthly.data!))

  // 2. Verify concrete expected stock math for Floor A RUNNING on 2026-11-15:
  //    prior = 100 (OPENING) + 40 (RECEIVE Nov 5) = 140
  //    on Nov 15: +20 recv, -15 dvld, -10 transfer_out, +5 adj => 140 + 20 - 15 - 10 + 5 = 140
  const floorARunningDaily = rpcRun.singleDaily.data!
  assert.equal(floorARunningDaily.rows[0].previous, 140)
  assert.equal(floorARunningDaily.rows[0].received, 20)
  assert.equal(floorARunningDaily.rows[0].delivery, 15)
  assert.equal(floorARunningDaily.rows[0].transfer_out, 10)
  assert.equal(floorARunningDaily.rows[0].present, 140)
  assert.equal(floorARunningDaily.rows[0].bnr, 3)

  // 3. Individual Daily Report === Batch Daily Report for Floor A RUNNING
  const batchMatch = rpcRun.dashRes.dailyReports.find(
    (r) => r.floorId === floorA && r.category === 'RUNNING'
  )!
  assert.deepEqual(floorARunningDaily.rows, batchMatch.rows)
  assert.deepEqual(floorARunningDaily.summary, batchMatch.summary)

  // 4. In RPC mode, raw transaction tables are NEVER queried over PostgREST
  assert.equal(rpcRun.queryCounts['needle_running_transactions'] || 0, 0)
  assert.equal(rpcRun.queryCounts['needle_new_transactions'] || 0, 0)
  assert.equal(rpcRun.queryCounts['needle_idle_transactions'] || 0, 0)
  assert.ok(rpcRun.rpcCalls.includes('get_needle_daily_tx_aggregates:RUNNING'))
  assert.ok(rpcRun.rpcCalls.includes('get_needle_period_tx_aggregates:RUNNING'))
  assert.ok(rpcRun.rpcCalls.includes('get_needle_dashboard_analytics_aggregates:RUNNING'))
})

test('Phase 6: Non-Site-Admin floor restriction is enforced in Daily and Monthly batch/single report services', async () => {
  const { floorA, floorB, tables } = createSyntheticDataset()
  const { admin } = createMockAdmin(tables, { enablePhase6Rpcs: true })
  const restrictedActor = {
    isSiteAdmin: false,
    profile: { id: 'emp-1', name: 'Floor A Only', floor_id: floorA, floor_ids: [floorA] },
    permissions: ['needle.daily_report.view', 'needle.monthly_report.view'],
  }

  const restore = installMockedModules({
    '@/lib/supabase/admin': { getAdminClient: () => admin },
    '@/lib/auth': { requireActiveAccount: async () => restrictedActor },
  })
  try {
    delete require.cache[require.resolve('../src/lib/reports/daily-report-service')]
    delete require.cache[require.resolve('../src/lib/reports/monthly-report-service')]
    const dailySvc = require('../src/lib/reports/daily-report-service') as typeof import('../src/lib/reports/daily-report-service')
    const monthlySvc = require('../src/lib/reports/monthly-report-service') as typeof import('../src/lib/reports/monthly-report-service')

    const deniedSingle = await dailySvc.getDailyReportData({
      date: '2026-11-15',
      floorId: floorB,
      category: 'RUNNING',
      actor: restrictedActor,
    })
    assert.equal(deniedSingle.success, false)
    assert.match(deniedSingle.error || '', /Unauthorized/)

    const filteredBatchDaily = await dailySvc.getBatchDailyReportData({
      date: '2026-11-15',
      floorIds: [floorA, floorB],
      categories: ['RUNNING'],
      actor: restrictedActor,
    })
    assert.equal(filteredBatchDaily.success, true)
    assert.deepEqual(
      filteredBatchDaily.data!.map((r) => r.floorId),
      [floorA]
    )

    const filteredBatchMonthly = await monthlySvc.getBatchMonthlyReportData({
      month: '2026-11',
      floorIds: [floorA, floorB],
      categories: ['RUNNING'],
      actor: restrictedActor,
    })
    assert.equal(filteredBatchMonthly.success, true)
    assert.deepEqual(
      filteredBatchMonthly.data!.map((r) => r.floorId),
      [floorA]
    )
  } finally {
    restore()
  }
})

test('Phase 6 SQL migration pins search_path and restricts RPC execution strictly to service_role', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql'),
    'utf8'
  )
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_needle_daily_tx_aggregates/i)
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_needle_period_tx_aggregates/i)
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_needle_dashboard_analytics_aggregates/i)
  assert.match(sql, /SET search_path = pg_catalog, public/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION .* FROM PUBLIC/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION .* FROM anon/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION .* FROM authenticated/i)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION .* TO service_role/i)
})
