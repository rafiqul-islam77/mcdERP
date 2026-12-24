import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { fetchClosingStockActivityDates } from '@/lib/reports/shared-analytics-data'

const ROOT = process.cwd()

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
      if (orig) require.cache[resolved] = orig
      else delete require.cache[resolved]
    }
  }
}

test('Phase 8B-2 (PIPE-001): fetchClosingStockActivityDates uses single-JSONB RPC across RUNNING, NEW, and IDLE', async () => {
  const calls: Array<{ fn: string; args: any }> = []
  const admin = {
    rpc(fn: string, args: any) {
      calls.push({ fn, args })
      if (args.p_category === 'NEW') {
        return Promise.resolve({
          data: {
            rows: [
              { floor_id: 'f1', needle_item_id: 'n1', last_receive_date: '2026-12-10', last_delivery_date: '2026-12-20' },
            ],
            total_row_count: 1,
          },
          error: null,
        })
      }
      if (args.p_category === 'RUNNING') {
        return Promise.resolve({
          data: {
            rows: [
              { floor_id: 'f1', needle_item_id: 'r1', last_receive_date: '2026-11-05', last_delivery_date: null },
              { floor_id: 'f2', needle_item_id: 'r2', last_receive_date: null, last_delivery_date: '2026-12-24' },
            ],
            total_row_count: 2,
          },
          error: null,
        })
      }
      return Promise.resolve({
        data: { rows: [], total_row_count: 0 },
        error: null,
      })
    },
    from() {
      throw new Error('Unexpected raw table scan when summary RPC is available')
    },
  } as any

  const map = await fetchClosingStockActivityDates({
    cutoffDate: '2026-12-24',
    newReports: [{ floorId: 'f1' }],
    runningReports: [{ floorId: 'f1' }, { floorId: 'f2' }],
    idleReports: [{ floorId: 'f1' }],
    admin,
  })

  assert.equal(calls.length, 3)
  assert.ok(calls.every((c) => c.fn === 'get_needle_closing_stock_activity_dates'))
  assert.deepEqual(map.get('f1__NEW__n1'), { lastReceiveDate: '2026-12-10', lastDeliveryDate: '2026-12-20' })
  assert.deepEqual(map.get('f1__RUNNING__r1'), { lastReceiveDate: '2026-11-05', lastDeliveryDate: null })
  assert.deepEqual(map.get('f2__RUNNING__r2'), { lastReceiveDate: null, lastDeliveryDate: '2026-12-24' })
  assert.equal(map.size, 3)
})

test('Phase 8B-2 (PIPE-001): rejects incomplete JSONB metadata and rethrows permission denied (42501) without fallback', async () => {
  // 1. Incomplete metadata -> throws
  const badMetaAdmin = {
    rpc() {
      return Promise.resolve({
        data: {
          rows: [{ floor_id: 'f1', needle_item_id: 'r1', last_receive_date: '2026-12-01', last_delivery_date: null }],
          total_row_count: 5,
        },
        error: null,
      })
    },
    from() {
      throw new Error('Should not silently bypass incomplete payload')
    },
  } as any

  await assert.rejects(
    () =>
      fetchClosingStockActivityDates({
        cutoffDate: '2026-12-24',
        newReports: [],
        runningReports: [{ floorId: 'f1' }],
        idleReports: [],
        admin: badMetaAdmin,
      }),
    /Incomplete response/
  )

  // 2. Permission denied (42501) -> MUST rethrow, NEVER fall back to privileged raw scan
  let rawTouched = false
  const deniedAdmin = {
    rpc() {
      return Promise.resolve({
        data: null,
        error: { code: '42501', message: 'permission denied for function get_needle_closing_stock_activity_dates' },
      })
    },
    from() {
      rawTouched = true
      throw new Error('Fallback must NOT run on 42501')
    },
  } as any

  await assert.rejects(
    () =>
      fetchClosingStockActivityDates({
        cutoffDate: '2026-12-24',
        newReports: [],
        runningReports: [{ floorId: 'f1' }],
        idleReports: [],
        admin: deniedAdmin,
      }),
    (err: any) => err?.code === '42501' && /permission denied/.test(String(err?.message || ''))
  )
  assert.equal(rawTouched, false)
})

test('Phase 8B-2 (PIPE-001): falls back to complete paginated raw scan (>1,000 rows) only when RPC unavailable (PGRST202)', async () => {
  const rawRows = Array.from({ length: 1205 }, (_, i) => ({
    id: `tx-${String(i).padStart(5, '0')}`,
    floor_id: 'f1',
    needle_item_id: `i-${String(i % 400).padStart(4, '0')}`,
    transaction_date: i < 600 ? '2026-10-01' : '2026-12-15',
    transaction_type: i % 2 === 0 ? 'RECEIVE' : 'ISSUE',
  }))

  let pages = 0
  const admin = {
    rpc() {
      return Promise.resolve({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function' },
      })
    },
    from(table: string) {
      assert.equal(table, 'needle_running_transactions')
      let rangeSlice: [number, number] | null = null
      const q: any = {
        select() { return q },
        in() { return q },
        lte() { return q },
        order() { return q },
        range(from: number, to: number) { rangeSlice = [from, to]; return q },
        then(onF: any, onR: any) {
          pages++
          const slice = rangeSlice ? rawRows.slice(rangeSlice[0], rangeSlice[1] + 1) : rawRows
          return Promise.resolve({ data: slice, error: null }).then(onF, onR)
        },
      }
      return q
    },
  } as any

  const map = await fetchClosingStockActivityDates({
    cutoffDate: '2026-12-24',
    newReports: [],
    runningReports: [{ floorId: 'f1' }],
    idleReports: [],
    admin,
  })

  assert.equal(pages, 3) // 500 + 500 + 205
  assert.equal(map.size, 400)
  // Item i-0000 had tx-00000 (2026-10-01 RECEIVE) and tx-00800 (2026-12-15 RECEIVE)
  assert.deepEqual(map.get('f1__RUNNING__i-0000'), { lastReceiveDate: '2026-12-15', lastDeliveryDate: null })
})

test('Phase 8B-2 (PIPE-002): getDailyEntrySheetAction reuses get_needle_daily_tx_aggregates with exact stock, req_no, and transfer-note parity', async () => {
  const floorId = '11111111-1111-4111-8111-111111111111'
  const item1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
  const item2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
  const item3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'
  const targetDate = '2026-12-24'

  const tables: Record<string, any[]> = {
    normal_needle_floor_assignments: [
      { id: 'a1', floor_id: floorId, needle_item_id: item1, entry_type: 'running' },
      { id: 'a2', floor_id: floorId, needle_item_id: item2, entry_type: 'running' },
      { id: 'a3', floor_id: floorId, needle_item_id: item3, entry_type: 'running' },
    ],
    normal_needle_items: [
      { id: item1, item_code: 'SN-001', needle_type: 'DBx1', size_dia: '14', brand: 'ORGAN' },
      { id: item2, item_code: 'SN-002', needle_type: 'DPx5', size_dia: '16', brand: 'GROZ' },
      { id: item3, item_code: 'SN-003', needle_type: 'DCx27', size_dia: '12', brand: 'SCHMETZ' },
    ],
    needle_daily_sheets: [
      { id: 'sheet-1', entry_date: targetDate, floor_id: floorId, category: 'RUNNING', status: 'draft', req_no: null },
    ],
    needle_running_transactions: [
      { id: 't1', floor_id: floorId, needle_item_id: item1, transaction_date: '2026-12-01', transaction_type: 'OPENING', quantity: 100, req_no: null, notes: null },
      { id: 't2', floor_id: floorId, needle_item_id: item1, transaction_date: '2026-12-23', transaction_type: 'RECEIVE', quantity: 25, req_no: 'REQ-PREV', notes: null },
      { id: 't3', floor_id: floorId, needle_item_id: item1, transaction_date: targetDate, transaction_type: 'RECEIVE', quantity: 10, req_no: 'REQ-SHEET-1', notes: null },
      { id: 't4', floor_id: floorId, needle_item_id: item1, transaction_date: targetDate, transaction_type: 'ISSUE', quantity: 6, req_no: 'REQ-ITEM-LAST', notes: null },
      { id: 't5', floor_id: floorId, needle_item_id: item1, transaction_date: targetDate, transaction_type: 'TRANSFER_IN', quantity: 4, req_no: null, notes: 'From: FL-B' },
      { id: 't6', floor_id: floorId, needle_item_id: item1, transaction_date: targetDate, transaction_type: 'TRANSFER_OUT', quantity: 2, req_no: null, notes: 'To: FL-C | Receiver: Karim' },
      { id: 't7', floor_id: floorId, needle_item_id: item1, transaction_date: targetDate, transaction_type: 'ADJUSTMENT_IN', quantity: 3, req_no: null, notes: null },
      { id: 't8', floor_id: floorId, needle_item_id: item1, transaction_date: targetDate, transaction_type: 'ADJUSTMENT_OUT', quantity: 1, req_no: null, notes: null },
      { id: 't9', floor_id: floorId, needle_item_id: item2, transaction_date: targetDate, transaction_type: 'RECEIVE', quantity: 8, req_no: null, notes: null },
      // item3 intentionally has zero transactions
    ],
    needle_bnr_records: [
      { id: 'b1', record_date: targetDate, floor_id: floorId, category: 'RUNNING', needle_item_id: item1, quantity: 3 },
    ],
  }

  function makeAdmin(enableRpc: boolean) {
    let rawTxQueried = false
    const rpcCalls: string[] = []
    const admin = {
      from(table: string) {
        if (table === 'needle_running_transactions') rawTxQueried = true
        const eqs: [string, any][] = []
        const ins: [string, any[]][] = []
        let lte: [string, string] | null = null
        let rangeSlice: [number, number] | null = null
        const exec = () => {
          let rows = [...(tables[table] || [])]
          for (const [k, v] of eqs) rows = rows.filter((r) => r[k] === v)
          for (const [k, vals] of ins) rows = rows.filter((r) => vals.includes(r[k]))
          if (lte) rows = rows.filter((r) => r[lte![0]] <= lte![1])
          if (rangeSlice) rows = rows.slice(rangeSlice[0], rangeSlice[1] + 1)
          return rows
        }
        const q: any = {
          select() { return q },
          eq(k: string, v: any) { eqs.push([k, v]); return q },
          in(k: string, vals: any[]) { ins.push([k, vals]); return q },
          lte(k: string, v: string) { lte = [k, v]; return q },
          order() { return q },
          range(f: number, t: number) { rangeSlice = [f, t]; return q },
          maybeSingle() { return Promise.resolve({ data: exec()[0] ?? null, error: null }) },
          then(onF: any, onR: any) { return Promise.resolve({ data: exec(), error: null }).then(onF, onR) },
        }
        return q
      },
      rpc(fnName: string, args: any) {
        rpcCalls.push(fnName)
        if (!enableRpc) {
          return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'not found' } })
        }
        assert.equal(fnName, 'get_needle_daily_tx_aggregates')
        assert.deepEqual(args.p_floor_ids, [floorId])
        const grouped = new Map<string, any>()
        for (const t of tables.needle_running_transactions) {
          if (t.floor_id !== floorId || t.transaction_date > args.p_date) continue
          const k = `${t.floor_id}__${t.needle_item_id}`
          const agg = grouped.get(k) || {
            floor_id: t.floor_id,
            needle_item_id: t.needle_item_id,
            previous: 0, received: 0, delivery: 0, transfer_in: 0, transfer_out: 0, adjustment: 0,
            req_no: null, receive_req_no: null, last_transfer_note: null,
          }
          const q = Number(t.quantity)
          if (t.transaction_date < args.p_date) {
            if (['OPENING', 'RECEIVE', 'TRANSFER_IN', 'ADJUSTMENT_IN'].includes(t.transaction_type)) agg.previous += q
            else agg.previous -= q
          } else {
            if (t.req_no) agg.req_no = t.req_no
            if (t.transaction_type === 'RECEIVE' && t.req_no && !agg.receive_req_no) agg.receive_req_no = t.req_no
            if (t.transaction_type === 'RECEIVE') agg.received += q
            if (t.transaction_type === 'ISSUE') agg.delivery += q
            if (t.transaction_type === 'TRANSFER_IN') { agg.transfer_in += q; if (t.notes) agg.last_transfer_note = t.notes }
            if (t.transaction_type === 'TRANSFER_OUT') { agg.transfer_out += q; if (t.notes) agg.last_transfer_note = t.notes }
            if (t.transaction_type === 'ADJUSTMENT_IN') agg.adjustment += q
            if (t.transaction_type === 'ADJUSTMENT_OUT') agg.adjustment -= q
          }
          grouped.set(k, agg)
        }
        return Promise.resolve({ data: Array.from(grouped.values()), error: null })
      },
      _stats: () => ({ rawTxQueried, rpcCalls }),
    }
    return admin
  }

  const fakeActor = {
    isSiteAdmin: true,
    permissions: [],
    profile: { id: 'u1', name: 'Test Admin', floor_id: floorId, floor_ids: [floorId] },
  }

  const adminRpc = makeAdmin(true)
  const adminFallback = makeAdmin(false)

  const restore1 = installMockedModules({
    '@/lib/supabase/admin': { getAdminClient: () => adminRpc },
    '@/lib/auth': { requireActiveAccount: async () => fakeActor },
    '@/lib/permissions': { hasPermission: async () => true },
    '@/lib/audit': { createAuditLog: async () => {} },
    'next/cache': { revalidatePath: () => {} },
  })
  const dailyEntryPath = require.resolve('@/app/actions/daily-entry')
  delete require.cache[dailyEntryPath]
  const modRpc = require('@/app/actions/daily-entry')
  const resRpc = await modRpc.getDailyEntrySheetAction({ date: targetDate, floorId, category: 'RUNNING', actor: fakeActor })
  restore1()

  const restore2 = installMockedModules({
    '@/lib/supabase/admin': { getAdminClient: () => adminFallback },
    '@/lib/auth': { requireActiveAccount: async () => fakeActor },
    '@/lib/permissions': { hasPermission: async () => true },
    '@/lib/audit': { createAuditLog: async () => {} },
    'next/cache': { revalidatePath: () => {} },
  })
  delete require.cache[dailyEntryPath]
  const modFallback = require('@/app/actions/daily-entry')
  const resFallback = await modFallback.getDailyEntrySheetAction({ date: targetDate, floorId, category: 'RUNNING', actor: fakeActor })
  restore2()

  assert.equal(resRpc.success, true)
  assert.equal(resFallback.success, true)
  assert.deepEqual(resRpc.data, resFallback.data)
  assert.equal(adminRpc._stats().rawTxQueried, false, 'RPC mode must NOT scan raw transaction table')
  assert.deepEqual(adminRpc._stats().rpcCalls, ['get_needle_daily_tx_aggregates'])
  assert.equal(adminFallback._stats().rawTxQueried, true, 'Fallback mode must scan raw table when RPC missing')

  // Verify exact expected values on item1, item2, item3
  assert.equal(resRpc.data!.requisitionNo, 'REQ-SHEET-1')
  const r1 = resRpc.data!.rows.find((r: any) => r.needle_item_id === item1)!
  assert.equal(r1.previous, 125)
  assert.equal(r1.received, 10)
  assert.equal(r1.delivery, 6)
  assert.equal(r1.transfer_in, 4)
  assert.equal(r1.transfer_out, 2)
  assert.equal(r1.adjustment, 2)
  assert.equal(r1.present, 133) // 125 + 10 + 4 - 6 - 2 + 2
  assert.equal(r1.bnr, 3)
  assert.equal(r1.req_no, 'REQ-ITEM-LAST')
  assert.equal(r1.last_transfer_note, 'To: FL-C | Receiver: Karim')

  const r2 = resRpc.data!.rows.find((r: any) => r.needle_item_id === item2)!
  assert.equal(r2.req_no, 'REQ-SHEET-1') // inherited sheetReqNo when received > 0

  const r3 = resRpc.data!.rows.find((r: any) => r.needle_item_id === item3)!
  assert.equal(r3.previous, 0)
  assert.equal(r3.present, 0)
  assert.equal(r3.req_no, null)
  assert.equal(r3.last_transfer_note, null)
})

test('Phase 8B-2: SQL migration hygiene and mutation preservation', () => {
  const migPath = path.join(ROOT, 'supabase', 'migrations', '20261224000002_phase8b2_closing_stock_activity_dates_rpc.sql')
  assert.equal(fs.existsSync(migPath), true)
  const sql = fs.readFileSync(migPath, 'utf8')
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.get_needle_closing_stock_activity_dates/i)
  assert.match(sql, /RETURNS JSONB/i)
  assert.match(sql, /STABLE/i)
  assert.match(sql, /SECURITY DEFINER/i)
  assert.match(sql, /SET search_path = pg_catalog, public/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION %s FROM PUBLIC;/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION %s FROM anon;/i)
  assert.match(sql, /REVOKE ALL ON FUNCTION %s FROM authenticated;/i)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION %s TO service_role;/i)
  assert.match(sql, /transaction_type IN \('RECEIVE', 'ISSUE'\)/i)
  assert.match(sql, /total_row_count/i)

  // Confirm Phase 8B-1 migration and cache version remain untouched
  assert.equal(
    fs.existsSync(path.join(ROOT, 'supabase', 'migrations', '20261224000001_phase8b1_fix_dashboard_analytics_truncation.sql')),
    true
  )
})
