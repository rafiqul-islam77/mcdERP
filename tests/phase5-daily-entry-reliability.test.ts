import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  buildDailyEntryCellPayloadHash,
  buildTransferCreatePayloadHash,
  buildTransferEditPayloadHash,
  buildTransferDeletePayloadHash,
} from '../src/lib/daily-entry/operation-payload'
import {
  classifySyncError,
  computeRetryDelayMs,
  isOperationDueForAutoRetry,
  runWithSyncScopeLock,
} from '../src/lib/offline/sync-reliability'

const ROOT = process.cwd()

function createWindowStorageEnv() {
  const map = new Map<string, string>()
  const prevWindow = (globalThis as { window?: unknown }).window
  ;(globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v)
      },
      removeItem: (k: string) => {
        map.delete(k)
      },
    },
  }
  return {
    map,
    restore: () => {
      ;(globalThis as { window?: unknown }).window = prevWindow
    },
  }
}

test('Canonical payload hashes stay deterministic and detect any field change', () => {
  const h1 = buildDailyEntryCellPayloadHash({
    category: 'RUNNING',
    floorId: 'floor-1',
    date: '2026-12-16',
    needleItemId: 'item-1',
    field: 'received',
    value: 25,
    reqNo: ' REQ-01 ',
  })
  const h2 = buildDailyEntryCellPayloadHash({
    category: 'running',
    floorId: 'floor-1',
    date: '2026-12-16',
    needleItemId: 'item-1',
    field: 'received',
    value: 25,
    reqNo: 'REQ-01',
  })
  assert.equal(h1, h2)

  const hModified = buildDailyEntryCellPayloadHash({
    category: 'RUNNING',
    floorId: 'floor-1',
    date: '2026-12-16',
    needleItemId: 'item-1',
    field: 'received',
    value: 26,
    reqNo: 'REQ-01',
  })
  assert.notEqual(h1, hModified)

  const tc1 = buildTransferCreatePayloadHash({
    category: 'RUNNING',
    fromFloorId: 'f1',
    toFloorId: 'f2',
    needleItemId: 'i1',
    quantity: 10,
    date: '2026-12-16',
    receiverName: 'Rahim',
    reqNo: 'REQ-T1',
  })
  const te1 = buildTransferEditPayloadHash({
    category: 'RUNNING',
    transferId: 'tx-1',
    newToFloorId: 'f3',
    newQuantity: 12,
    newReceiverName: 'Karim',
    newReqNo: 'REQ-T2',
  })
  const td1 = buildTransferDeletePayloadHash({
    category: 'RUNNING',
    transferId: 'tx-1',
  })
  assert.ok(tc1.includes('f1:f2'))
  assert.ok(te1.includes('tx-1:f3'))
  assert.equal(td1, 'RUNNING:tx-1')
})

test('Sync error classification separates auth, permission, validation, conflict, rate_limit, uncertain network, and server errors with bounded backoff', () => {
  const auth = classifySyncError('401 Authentication required: session expired')
  assert.equal(auth.kind, 'auth')
  assert.equal(auth.retryable, false)
  assert.equal(computeRetryDelayMs(1, auth.kind), null)

  const perm = classifySyncError('Unauthorized: You do not have permission for IDLE category.')
  assert.equal(perm.kind, 'permission')
  assert.equal(perm.retryable, false)
  assert.equal(computeRetryDelayMs(1, perm.kind), null)

  const val = classifySyncError('OPERATION_ID_PAYLOAD_MISMATCH: Operation ID reused')
  assert.equal(val.kind, 'validation')
  assert.equal(val.retryable, false)

  const conflict = classifySyncError('Delivery quantity (50) exceeds available stock (20).', {
    isConflict: true,
  })
  assert.equal(conflict.kind, 'conflict')
  assert.equal(conflict.statusForQueue, 'conflict')

  const net = classifySyncError(new Error('Failed to fetch'), { isNetworkException: true })
  assert.equal(net.kind, 'uncertain')
  assert.equal(net.statusForQueue, 'uncertain')
  assert.equal(net.retryable, true)

  const delay1 = computeRetryDelayMs(1, 'uncertain', 0)
  const delay4 = computeRetryDelayMs(4, 'uncertain', 0)
  const delayCap = computeRetryDelayMs(25, 'uncertain', 1)
  assert.equal(delay1, 5_000)
  assert.equal(delay4, 40_000)
  assert.equal(delayCap, 300_000)

  const rateDelay = computeRetryDelayMs(1, 'rate_limit', 0)
  assert.equal(rateDelay, 15_000)

  // Recoverable operations remain eligible indefinitely once backoff window elapses
  const now = 1_700_000_000_000
  assert.equal(
    isOperationDueForAutoRetry(
      { status: 'uncertain', failure_kind: 'uncertain', next_retry_at: now + 5_000 },
      now
    ),
    false
  )
  assert.equal(
    isOperationDueForAutoRetry(
      { status: 'uncertain', failure_kind: 'uncertain', next_retry_at: now - 1 },
      now
    ),
    true
  )
  assert.equal(
    isOperationDueForAutoRetry({ status: 'failed', failure_kind: 'permission', next_retry_at: null }, now),
    false
  )
})

test('Multi-tab sync scope lock prevents concurrent duplicate upload and auto-recovers expired stale leases without blocking other users', async () => {
  const { map, restore } = createWindowStorageEnv()
  try {
    let overlap = false

    // Simulate active lease held by Tab 1 on userA:sheet1
    map.set(
      'mcd_erp_sync_lease_userA:sheet1',
      JSON.stringify({ ownerToken: 'tab-1', expiresAt: Date.now() + 30_000 })
    )
    const tab2Ran = await runWithSyncScopeLock('userA:sheet1', async () => {
      overlap = true
    })
    assert.equal(tab2Ran, false)
    assert.equal(overlap, false)

    // Different user's lock runs independently without being blocked
    let userBRan = false
    const userBResult = await runWithSyncScopeLock('userB:sheet1', async () => {
      userBRan = true
    })
    assert.equal(userBResult, true)
    assert.equal(userBRan, true)

    // Expired lease from a crashed tab does NOT permanently block recovery
    map.set(
      'mcd_erp_sync_lease_userA:sheet1',
      JSON.stringify({ ownerToken: 'crashed-tab', expiresAt: Date.now() - 1_000 })
    )
    let recovered = false
    const recoveredRun = await runWithSyncScopeLock('userA:sheet1', async () => {
      recovered = true
    })
    assert.equal(recoveredRun, true)
    assert.equal(recovered, true)
    assert.equal(map.has('mcd_erp_sync_lease_userA:sheet1'), false)
  } finally {
    restore()
  }
})

test('Phase 5 structural, migration, fail-closed transfer, receipt lookup, and Phase 1-4 preservation verification', () => {
  const migrationPath = path.join(
    ROOT,
    'supabase/migrations/20261216000001_phase5_durable_op_receipts_atomic_daily_entry.sql'
  )
  assert.equal(fs.existsSync(migrationPath), true)
  const migrationSql = fs.readFileSync(migrationPath, 'utf8')
  assert.equal(migrationSql.includes('CREATE TABLE IF NOT EXISTS public.needle_operation_receipts'), true)
  assert.equal(migrationSql.includes('CREATE OR REPLACE FUNCTION public.upsert_daily_entry_cell_atomic'), true)
  assert.equal(migrationSql.includes('CREATE OR REPLACE FUNCTION public.transfer_needle_stock_atomic'), true)
  assert.equal(migrationSql.includes('OPERATION_ID_PAYLOAD_MISMATCH'), true)
  assert.equal(migrationSql.includes('pg_advisory_xact_lock'), true)
  assert.equal(migrationSql.includes('GRANT EXECUTE ON FUNCTION %s TO service_role'), true)

  // Unsafe multi-query compensating fallbacks must be completely removed from transfer actions
  const dailyEntrySrc = fs.readFileSync(path.join(ROOT, 'src/app/actions/daily-entry.ts'), 'utf8')
  const floorTransferSrc = fs.readFileSync(path.join(ROOT, 'src/app/actions/floor-transfers.ts'), 'utf8')
  assert.equal(/checkDailyEntryOperationStatusAction/.test(dailyEntrySrc), true)
  assert.equal(/upsert_daily_entry_cell_atomic/.test(dailyEntrySrc), true)
  assert.equal(/insert\(.*TRANSFER_OUT.*\)[\s\S]*delete\(\)\.eq\('id',\s*outRow\.id\)/.test(dailyEntrySrc), false)
  assert.equal(/Fallback chronological validation/.test(floorTransferSrc), false)

  // Client shell verifies uncertain receipts, locks multi-tab upload, coalesces reloads, and avoids false req_no toast
  const shellSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/needle/daily-entry/daily-entry-shell.tsx'),
    'utf8'
  )
  assert.equal(/checkDailyEntryOperationStatusAction/.test(shellSrc), true)
  assert.equal(/runWithSyncScopeLock/.test(shellSrc), true)
  assert.equal(/scheduleCoalescedReload/.test(shellSrc), true)
  assert.equal(/inFlightSheetLoadRef/.test(shellSrc), true)

  // Daily Entry IDB schema version remains untouched (v5) and drafts survive failed/uncertain states
  const idbSrc = fs.readFileSync(path.join(ROOT, 'src/lib/offline/daily-entry-db.ts'), 'utf8')
  assert.equal(idbSrc.includes("const DB_VERSION = 5"), true)
  assert.equal(/p\.status === 'uncertain'/.test(idbSrc), true)
  assert.equal(/p\.status === 'failed'/.test(idbSrc), true)

  // Phase 2-4 preservation spot checks
  const sidebarSrc = fs.readFileSync(path.join(ROOT, 'src/components/layout/sidebar.tsx'), 'utf8')
  assert.equal(/prefetch=\{false\}/.test(sidebarSrc), true)
  assert.equal(
    fs.existsSync(path.join(ROOT, 'src/components/dashboard/use-dashboard-realtime.ts')),
    false
  )
})

function loadTsCjs(relPath: string, deps: Record<string, unknown>) {
  const ts = require('typescript')
  const vm = require('node:vm')
  const source = fs.readFileSync(path.join(ROOT, relPath), 'utf8')
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText
  const mod = { exports: {} as Record<string, any> }
  vm.runInNewContext(transpiled, {
    module: mod,
    exports: mod.exports,
    console: { log() {}, warn() {}, error() {} },
    require: (name: string) => deps[name] || require(name),
    Buffer,
    process,
  })
  return mod.exports
}

test('Server Actions integration: durable receipt recovery, payload-mismatch rejection, partial batch survival, and fail-closed transfers', async () => {
  const receipts: Array<Record<string, any>> = []
  const txs: Array<Record<string, any>> = []
  const sheets = [{ id: 'sheet-1', entry_date: '2026-12-16', floor_id: 'f1', category: 'RUNNING', req_no: null }]
  const bnr: Array<Record<string, any>> = []
  const floors = [
    { id: 'f1', name: 'A Floor', code: 'A', active: true },
    { id: 'f2', name: 'B Floor', code: 'B', active: true },
  ]

  const storeMap: Record<string, Array<Record<string, any>>> = {
    needle_operation_receipts: receipts,
    needle_running_transactions: txs,
    needle_daily_sheets: sheets,
    needle_bnr_records: bnr,
    floors,
    normal_needle_items: [{ id: 'n1', item_code: 'SN-1', needle_type: 'DB', size_dia: '9', brand: 'ORG', active: true }],
    normal_needle_floor_assignments: [{ needle_item_id: 'n1', floor_id: 'f1', entry_type: 'running' }],
  }

  let transferRpcMode: 'atomic' | 'missing' = 'atomic'

  const makeQuery = (table: string) => {
    const filters: Array<{ op: string; col: string; val: any }> = []
    let op: string = 'select'
    let payload: any = null
    let single = false

    const q: any = {
      select: () => q,
      insert: (d: any) => {
        op = 'insert'
        payload = d
        return q
      },
      update: (d: any) => {
        op = 'update'
        payload = d
        return q
      },
      upsert: (d: any) => {
        op = 'upsert'
        payload = d
        return q
      },
      delete: () => {
        op = 'delete'
        return q
      },
      eq: (col: string, val: any) => {
        filters.push({ op: 'eq', col, val })
        return q
      },
      in: (col: string, vals: any[]) => {
        filters.push({ op: 'in', col, val: vals })
        return q
      },
      lte: (col: string, val: any) => {
        filters.push({ op: 'lte', col, val })
        return q
      },
      lt: (col: string, val: any) => {
        filters.push({ op: 'lt', col, val })
        return q
      },
      is: (col: string, val: any) => {
        filters.push({ op: 'eq', col, val })
        return q
      },
      order: () => q,
      range: () => q,
      limit: () => q,
      single: () => {
        single = true
        return q
      },
      maybeSingle: () => {
        single = true
        return q
      },
      then: (resolve: any, reject: any) => {
        const store = storeMap[table] || []
        const matches = store.filter((r) =>
          filters.every((f) =>
            f.op === 'eq'
              ? r[f.col] === f.val
              : f.op === 'in'
                ? f.val.includes(r[f.col])
                : f.op === 'lte'
                  ? r[f.col] <= f.val
                  : r[f.col] < f.val
          )
        )
        let out: any = matches
        if (op === 'insert') {
          const item = { id: `row-${store.length + 1}`, ...payload }
          store.push(item)
          out = single ? item : [item]
        } else if (op === 'update') {
          matches.forEach((m) => Object.assign(m, payload))
          out = single ? matches[0] || null : matches
        } else if (op === 'delete') {
          storeMap[table] = store.filter((r) => !matches.includes(r))
          out = matches
        } else if (single) {
          out = matches[0] || null
        }
        return Promise.resolve({ data: out, error: null }).then(resolve, reject)
      },
    }
    return q
  }

  const admin = {
    from: makeQuery,
    async rpc(fnName: string, params: Record<string, any>) {
      if (fnName === 'upsert_daily_entry_cell_atomic') {
        return { data: null, error: { code: '42883', message: 'test compatibility path' } }
      }
      if (fnName === 'transfer_needle_stock_atomic') {
        if (transferRpcMode === 'missing') {
          return { data: null, error: { code: '42883', message: 'function missing' } }
        }
        const existing = receipts.find((r) => r.operation_id === params.p_operation_id)
        if (existing) {
          if (existing.payload_hash !== params.p_payload_hash) {
            return { data: null, error: { code: 'P0001', message: 'OPERATION_ID_PAYLOAD_MISMATCH' } }
          }
          return { data: { ...existing.result_json, idempotent: true }, error: null }
        }
        const res = {
          success: true,
          idempotent: false,
          transfer_out_id: 'tr-out-1',
          transfer_in_id: 'tr-in-1',
          transfer_group_id: 'grp-1',
          remaining_stock: 40,
        }
        if (params.p_operation_id) {
          receipts.push({
            operation_id: params.p_operation_id,
            actor_user_id: params.p_actor_id,
            payload_hash: params.p_payload_hash,
            status: 'COMMITTED',
            result_json: res,
          })
        }
        return { data: res, error: null }
      }
      return { data: null, error: { code: '42883', message: 'missing' } }
    },
  }

  const actions = loadTsCjs('src/app/actions/daily-entry.ts', {
    '@/lib/supabase/admin': { getAdminClient: () => admin },
    '@/lib/auth': {
      requireActiveAccount: async () => ({
        isSiteAdmin: false,
        profile: { id: 'actor-1', floor_id: 'f1', floor_ids: ['f1', 'f2'] },
      }),
    },
    '@/lib/permissions': { hasPermission: async () => true },
    '@/lib/audit': { createAuditLog: async () => {} },
    '@/lib/supabase/pagination': {
      fetchAllRowsPaginated: async (fn: any) => (await fn()).data || [],
    },
    '@/lib/date/dhaka': {
      getDhakaTodayStr: () => '2026-12-16',
      shiftIsoDate: (d: string) => d,
    },
    'next/cache': { revalidatePath: () => {} },
  })

  // 1. Ambiguous commit: op commits RECEIVE=30 with op-id-1
  const op1Id = '11111111-1111-4111-8111-111111111111'
  const opBadDvld = '22222222-2222-4222-8222-222222222222'
  const batch1 = await actions.batchSyncDailyEntryAction({
    date: '2026-12-16',
    floorId: 'f1',
    category: 'RUNNING',
    operations: [
      { id: 'q1', client_operation_id: op1Id, needle_item_id: 'n1', field: 'received', value: 30, req_no: 'REQ-9' },
      { id: 'q2', client_operation_id: opBadDvld, needle_item_id: 'n1', field: 'delivery', value: 999 },
    ],
  })
  assert.equal(batch1.success, true)
  // Partial failure: q1 succeeded, q2 conflicted (never false success for q2)
  assert.equal(batch1.data.results[0].success, true)
  assert.equal(batch1.data.results[1].success, false)
  assert.equal(batch1.data.results[1].isConflict, true)

  // Even after transaction row is later deleted (e.g. set to 0), durable receipt keeps op1Id committed
  storeMap.needle_running_transactions.length = 0
  const checkRes = await actions.checkDailyEntryOperationStatusAction({
    date: '2026-12-16',
    floorId: 'f1',
    category: 'RUNNING',
    operationIds: [op1Id, opBadDvld],
  })
  assert.equal(checkRes.success, true)
  assert.equal(checkRes.data.committedOperationIds.length, 1)
  assert.equal(checkRes.data.committedOperationIds[0], op1Id)

  // Reusing op1Id with a DIFFERENT quantity (99 vs 30) is rejected with payload mismatch
  const mismatchBatch = await actions.batchSyncDailyEntryAction({
    date: '2026-12-16',
    floorId: 'f1',
    category: 'RUNNING',
    operations: [
      { id: 'q-mismatch', client_operation_id: op1Id, needle_item_id: 'n1', field: 'received', value: 99, req_no: 'REQ-9' },
    ],
  })
  assert.equal(mismatchBatch.data.results[0].success, false)
  assert.match(mismatchBatch.data.results[0].error, /OPERATION_ID_PAYLOAD_MISMATCH/)

  // 2. Transfer fail-closed on missing atomic RPC vs idempotent retry when atomic RPC is active
  transferRpcMode = 'missing'
  const failClosed = await actions.transferFloorStockAction({
    date: '2026-12-16',
    fromFloorId: 'f1',
    toFloorId: 'f2',
    category: 'RUNNING',
    needleItemId: 'n1',
    quantity: 5,
    receiverName: 'Ali',
    operationId: '33333333-3333-4333-8333-333333333333',
  })
  assert.equal(failClosed.success, false)
  assert.equal(storeMap.needle_running_transactions.length, 0, 'No partial TRANSFER_OUT allowed when RPC is unavailable')

  transferRpcMode = 'atomic'
  const tOp = '44444444-4444-4444-8444-444444444444'
  const t1 = await actions.transferFloorStockAction({
    date: '2026-12-16',
    fromFloorId: 'f1',
    toFloorId: 'f2',
    category: 'RUNNING',
    needleItemId: 'n1',
    quantity: 5,
    receiverName: 'Ali',
    operationId: tOp,
  })
  const t2 = await actions.transferFloorStockAction({
    date: '2026-12-16',
    fromFloorId: 'f1',
    toFloorId: 'f2',
    category: 'RUNNING',
    needleItemId: 'n1',
    quantity: 5,
    receiverName: 'Ali',
    operationId: tOp,
  })
  const tMismatch = await actions.transferFloorStockAction({
    date: '2026-12-16',
    fromFloorId: 'f1',
    toFloorId: 'f2',
    category: 'RUNNING',
    needleItemId: 'n1',
    quantity: 99,
    receiverName: 'Ali',
    operationId: tOp,
  })
  assert.equal(t1.success, true)
  assert.equal(t1.data.idempotent, false)
  assert.equal(t2.success, true)
  assert.equal(t2.data.idempotent, true)
  assert.equal(tMismatch.success, false)
  assert.match(tMismatch.error, /OPERATION_ID_PAYLOAD_MISMATCH/)
})
