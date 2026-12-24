import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  fetchDashboardAnalyticsWithFallback,
  fetchDailyTxAggregatesWithFallback,
  fetchPeriodTxAggregatesWithFallback,
  type DashboardAnalyticsAggregateRow,
  type RawTransactionRow,
} from '@/lib/reports/shared-analytics-data'
import {
  DASHBOARD_CACHE_SCHEMA_VERSION,
  ORGANOGRAM_CACHE_SCHEMA_VERSION,
  ANALYTICS_CACHE_DB_VERSION,
} from '@/lib/offline/phase3-cache-db'

const ROOT = process.cwd()

function createChainableRpcMock(
  rows: any[],
  options: {
    pageCap?: number
    recordCall?: (info: { fnName: string; args: any; orders: string[]; range: [number, number] | null }) => void
  } = {}
) {
  const pageCap = options.pageCap ?? 1000
  return {
    rpc(fnName: string, args: any) {
      const orders: string[] = []
      let rangeSlice: [number, number] | null = null

      const builder: any = {
        order(col: string, opts?: { ascending?: boolean }) {
          orders.push(`${col}:${opts?.ascending === false ? 'desc' : 'asc'}`)
          return builder
        },
        range(from: number, to: number) {
          rangeSlice = [from, to]
          return builder
        },
        then(onFulfilled: any, onRejected: any) {
          options.recordCall?.({ fnName, args, orders: [...orders], range: rangeSlice })
          let result = [...rows]
          if (orders.length > 0) {
            result.sort((a, b) => {
              for (const spec of orders) {
                const [col, dir] = spec.split(':')
                const av = a[col] ?? ''
                const bv = b[col] ?? ''
                if (av < bv) return dir === 'desc' ? 1 : -1
                if (av > bv) return dir === 'desc' ? -1 : 1
              }
              return 0
            })
          }
          if (rangeSlice) {
            const [from, to] = rangeSlice
            const effectiveTo = Math.min(to, from + pageCap - 1)
            result = result.slice(from, effectiveTo + 1)
          } else {
            result = result.slice(0, pageCap)
          }
          return Promise.resolve({ data: result, error: null }).then(onFulfilled, onRejected)
        },
      }
      return builder
    },
    from() {
      throw new Error('Unexpected .from() fallback call')
    },
  } as any
}

function buildSyntheticMonthTargets(count = 12) {
  const targets: { startDate: string; endDate: string }[] = []
  for (let i = 0; i < count; i++) {
    const m = String(i + 1).padStart(2, '0')
    targets.push({ startDate: `2026-${m}-01`, endDate: `2026-${m}-28` })
  }
  return targets
}

test('Phase 8B-1: summary RPC path parses valid single-JSONB payload with exact totals', async () => {
  const monthTargets = buildSyntheticMonthTargets(12)
  const expectedMonths = monthTargets.map((_, idx) => ({
    month_index: idx + 1,
    closing_stock: 100 + idx * 5,
    received: 20 + idx,
    delivery: 15,
  }))
  const expectedMovements = [
    {
      floor_id: 'f1',
      needle_item_id: 'i1',
      first_tx_date: '2026-01-05',
      last_qualifying_date: '2026-12-10',
    },
    {
      floor_id: 'f1',
      needle_item_id: 'i2',
      first_tx_date: '2026-02-01',
      last_qualifying_date: null,
    },
  ]

  const rpcCalls: string[] = []
  const admin = {
    rpc(fnName: string) {
      rpcCalls.push(fnName)
      if (fnName === 'get_needle_dashboard_analytics_summary') {
        return Promise.resolve({
          data: {
            movements: expectedMovements,
            months: expectedMonths,
            total_movement_count: expectedMovements.length,
            total_month_count: expectedMonths.length,
          },
          error: null,
        })
      }
      throw new Error(`Unexpected RPC ${fnName}`)
    },
    from() {
      throw new Error('Unexpected table scan')
    },
  } as any

  const res = await fetchDashboardAnalyticsWithFallback({
    admin,
    category: 'RUNNING',
    floorIds: ['f1'],
    asOfDate: '2026-12-24',
    monthTargets,
  })

  assert.equal(res.usedRpc, true)
  assert.equal(res.usedSummaryRpc, true)
  assert.deepEqual(rpcCalls, ['get_needle_dashboard_analytics_summary'])
  assert.equal(res.summaryMovements?.length, 2)
  assert.equal(res.summaryMonths?.length, 12)
  assert.deepEqual(res.summaryMonths, expectedMonths)
  assert.deepEqual(res.summaryMovements, expectedMovements)
})

test('Phase 8B-1: summary RPC rejects incomplete JSONB payloads instead of silently accepting', async () => {
  const monthTargets = buildSyntheticMonthTargets(12)

  // Case 1: total_movement_count mismatch
  const adminMismatchMovements = {
    rpc(fnName: string) {
      if (fnName === 'get_needle_dashboard_analytics_summary') {
        return Promise.resolve({
          data: {
            movements: [{ floor_id: 'f1', needle_item_id: 'i1', first_tx_date: '2026-01-01', last_qualifying_date: null }],
            months: monthTargets.map((_, idx) => ({ month_index: idx + 1, closing_stock: 0, received: 0, delivery: 0 })),
            total_movement_count: 5,
            total_month_count: 12,
          },
          error: null,
        })
      }
      throw new Error(`Unexpected RPC ${fnName}`)
    },
  } as any

  await assert.rejects(
    () =>
      fetchDashboardAnalyticsWithFallback({
        admin: adminMismatchMovements,
        category: 'RUNNING',
        floorIds: ['f1'],
        asOfDate: '2026-12-24',
        monthTargets,
      }),
    /Incomplete summary response/
  )

  // Case 2: months.length !== monthTargets.length when floorIds is non-empty
  const adminMissingMonths = {
    rpc(fnName: string) {
      if (fnName === 'get_needle_dashboard_analytics_summary') {
        return Promise.resolve({
          data: {
            movements: [],
            months: [{ month_index: 1, closing_stock: 10, received: 5, delivery: 2 }],
            total_movement_count: 0,
            total_month_count: 1,
          },
          error: null,
        })
      }
      throw new Error(`Unexpected RPC ${fnName}`)
    },
  } as any

  await assert.rejects(
    () =>
      fetchDashboardAnalyticsWithFallback({
        admin: adminMissingMonths,
        category: 'NEW',
        floorIds: ['f1'],
        asOfDate: '2026-12-24',
        monthTargets,
      }),
    /Incomplete summary response/
  )
})

test('Phase 8B-1: pre-migration paginated RPC fallback retrieves full 2,834 NEW-scale and 5,720 RUNNING-scale datasets without truncation', async () => {
  const monthTargets = buildSyntheticMonthTargets(12)

  for (const scenario of [
    { category: 'NEW' as const, pairs: 218 }, // 218 * 13 = 2,834 rows (exact live NEW scale)
    { category: 'RUNNING' as const, pairs: 440 }, // 440 * 13 = 5,720 rows (exact live RUNNING scale)
  ]) {
    const allRows: DashboardAnalyticsAggregateRow[] = []
    for (let p = 0; p < scenario.pairs; p++) {
      const floorId = `fl-${String(p % 16).padStart(2, '0')}`
      const itemId = `it-${String(p).padStart(4, '0')}`
      allRows.push({
        record_kind: 'MOVEMENT',
        floor_id: floorId,
        needle_item_id: itemId,
        month_index: 0,
        closing_stock: 0,
        received: 0,
        delivery: 0,
        first_tx_date: '2026-01-01',
        last_qualifying_date: '2026-12-01',
      })
      for (let m = 1; m <= 12; m++) {
        allRows.push({
          record_kind: 'MONTH',
          floor_id: floorId,
          needle_item_id: itemId,
          month_index: m,
          closing_stock: 10 + m,
          received: 2,
          delivery: 1,
          first_tx_date: null,
          last_qualifying_date: null,
        })
      }
    }

    const calls: any[] = []
    const admin = {
      rpc(fnName: string, args: any) {
        if (fnName === 'get_needle_dashboard_analytics_summary') {
          return Promise.resolve({
            data: null,
            error: { code: 'PGRST202', message: 'Could not find the function' },
          })
        }
        return createChainableRpcMock(allRows, {
          pageCap: 1000,
          recordCall: (info) => calls.push(info),
        }).rpc(fnName, args)
      },
      from() {
        throw new Error('Should not fall back to raw table scan when pagination succeeds')
      },
    } as any

    const res = await fetchDashboardAnalyticsWithFallback({
      admin,
      category: scenario.category,
      floorIds: ['fl-00'],
      asOfDate: '2026-12-24',
      monthTargets,
    })

    assert.equal(res.usedRpc, true)
    assert.equal(res.usedSummaryRpc, false)
    assert.equal(res.rows.length, allRows.length, `Expected all ${allRows.length} rows for ${scenario.category}`)
    assert.equal(
      res.rows.filter((r) => r.record_kind === 'MOVEMENT').length,
      scenario.pairs
    )
    assert.equal(
      res.rows.filter((r) => r.record_kind === 'MONTH').length,
      scenario.pairs * 12
    )
    // Verify deterministic ordering columns were applied on every page
    assert.ok(calls.length >= Math.ceil(allRows.length / 500))
    for (const c of calls) {
      assert.deepEqual(c.orders, [
        'record_kind:asc',
        'floor_id:asc',
        'needle_item_id:asc',
        'month_index:asc',
      ])
    }
  }
})

test('Phase 8B-1: unpaginated >=1,000-row RPC response triggers TRUNCATED_RPC_RESPONSE and falls back to authoritative raw paginated scan', async () => {
  const monthTargets = buildSyntheticMonthTargets(12)
  const rawTxs: RawTransactionRow[] = [
    { id: 't1', floor_id: 'f1', needle_item_id: 'i1', transaction_date: '2026-01-01', transaction_type: 'OPENING', quantity: 50 },
    { id: 't2', floor_id: 'f1', needle_item_id: 'i1', transaction_date: '2026-01-10', transaction_type: 'RECEIVE', quantity: 20 },
    { id: 't3', floor_id: 'f1', needle_item_id: 'i1', transaction_date: '2026-01-15', transaction_type: 'ISSUE', quantity: 5 },
    { id: 't4', floor_id: 'f1', needle_item_id: 'i1', transaction_date: '2026-02-01', transaction_type: 'TRANSFER_OUT', quantity: 10 },
    { id: 't5', floor_id: 'f1', needle_item_id: 'i1', transaction_date: '2026-02-02', transaction_type: 'ADJUSTMENT_IN', quantity: 3 },
  ]

  let rawScanCalled = false
  const admin = {
    rpc(fnName: string) {
      if (fnName === 'get_needle_dashboard_analytics_summary') {
        return Promise.resolve({ data: null, error: { code: '42883', message: 'function does not exist' } })
      }
      if (fnName === 'get_needle_dashboard_analytics_aggregates') {
        // Non-chainable Promise returning exactly 1,000 rows (PostgREST cap cliff)
        const capped = Array.from({ length: 1000 }, (_, i) => ({
          record_kind: 'MONTH',
          floor_id: 'f1',
          needle_item_id: `i-${i}`,
          month_index: 1,
          closing_stock: 1,
          received: 0,
          delivery: 0,
          first_tx_date: null,
          last_qualifying_date: null,
        }))
        return Promise.resolve({ data: capped, error: null })
      }
      throw new Error(`Unexpected RPC ${fnName}`)
    },
    from(table: string) {
      assert.equal(table, 'needle_running_transactions')
      rawScanCalled = true
      let rangeSlice: [number, number] | null = null
      const q: any = {
        select() { return q },
        in() { return q },
        lte() { return q },
        order() { return q },
        range(from: number, to: number) {
          rangeSlice = [from, to]
          return q
        },
        then(onFulfilled: any, onRejected: any) {
          const out = rangeSlice ? rawTxs.slice(rangeSlice[0], rangeSlice[1] + 1) : rawTxs
          return Promise.resolve({ data: out, error: null }).then(onFulfilled, onRejected)
        },
      }
      return q
    },
  } as any

  const res = await fetchDashboardAnalyticsWithFallback({
    admin,
    category: 'RUNNING',
    floorIds: ['f1'],
    asOfDate: '2026-12-24',
    monthTargets,
  })

  assert.equal(rawScanCalled, true, 'Must fall back to authoritative raw paginated scan')
  assert.equal(res.usedRpc, false)
  assert.equal(res.rawTxs?.length, rawTxs.length)
})

test('Phase 8B-1: fetchDailyTxAggregatesWithFallback and fetchPeriodTxAggregatesWithFallback paginate deterministically past 1,000 rows', async () => {
  const totalRows = 1250
  const syntheticRows = Array.from({ length: totalRows }, (_, i) => ({
    floor_id: `fl-${String(i % 10).padStart(2, '0')}`,
    needle_item_id: `it-${String(i).padStart(4, '0')}`,
    previous: 100,
    received: 10,
    delivery: 5,
    transfer_in: 0,
    transfer_out: 0,
    adjustment: 0,
    req_no: null,
    receive_req_no: null,
    last_transfer_note: null,
  }))

  const dailyCalls: any[] = []
  const dailyAdmin = createChainableRpcMock(syntheticRows, {
    pageCap: 1000,
    recordCall: (info) => dailyCalls.push(info),
  })
  const dailyMap = await fetchDailyTxAggregatesWithFallback({
    admin: dailyAdmin,
    category: 'RUNNING',
    floorIds: ['fl-00'],
    date: '2026-12-24',
  })
  assert.equal(dailyMap.size, totalRows)
  assert.ok(dailyCalls.length >= 3)
  assert.deepEqual(dailyCalls[0].orders, ['floor_id:asc', 'needle_item_id:asc'])

  const periodCalls: any[] = []
  const periodAdmin = createChainableRpcMock(syntheticRows, {
    pageCap: 1000,
    recordCall: (info) => periodCalls.push(info),
  })
  const periodMap = await fetchPeriodTxAggregatesWithFallback({
    admin: periodAdmin,
    category: 'RUNNING',
    floorIds: ['fl-00'],
    startDate: '2026-12-01',
    endDate: '2026-12-24',
  })
  assert.equal(periodMap.size, totalRows)
  assert.ok(periodCalls.length >= 3)
  assert.deepEqual(periodCalls[0].orders, ['floor_id:asc', 'needle_item_id:asc'])
})

test('Phase 8B-1: Dashboard cache schema version bumped to 2 without disturbing DB or Organogram versions', () => {
  assert.equal(DASHBOARD_CACHE_SCHEMA_VERSION, 2)
  assert.equal(ANALYTICS_CACHE_DB_VERSION, 1)
  assert.equal(ORGANOGRAM_CACHE_SCHEMA_VERSION, 1)
})

test('Phase 8B-1: additive forward-only SQL migration follows strict security and compatibility hygiene', () => {
  const newMigrationPath = path.join(
    ROOT,
    'supabase',
    'migrations',
    '20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql'
  )
  const phase6MigrationPath = path.join(
    ROOT,
    'supabase',
    'migrations',
    '20261216000002_phase6_analytics_reporting_aggregation_rpcs.sql'
  )

  assert.equal(fs.existsSync(newMigrationPath), true)
  assert.equal(fs.existsSync(phase6MigrationPath), true)

  const sql = fs.readFileSync(newMigrationPath, 'utf8')
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_needle_dashboard_analytics_summary/i)
  assert.match(sql, /RETURNS JSONB/i)
  assert.match(sql, /STABLE/i)
  assert.match(sql, /SECURITY DEFINER/i)
  assert.match(sql, /SET search_path = pg_catalog, public/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION %s FROM PUBLIC;/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION %s FROM anon;/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION %s FROM authenticated;/i)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION %s TO service_role;/i)
  assert.match(sql, /total_movement_count/i)
  assert.match(sql, /total_month_count/i)
  assert.doesNotMatch(sql, /DROP FUNCTION public\.get_needle_dashboard_analytics_aggregates/i)
})
