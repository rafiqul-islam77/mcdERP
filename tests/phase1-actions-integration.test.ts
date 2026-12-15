import test from 'node:test'
import assert from 'node:assert/strict'
import Module from 'node:module'
import path from 'node:path'

// Minimal mock registry for exercising Server Actions & Route Handlers under Node tsx
type QueryCall = {
  table: string
  op: string
  filters: Array<{ col: string; val: unknown }>
}

type MockBehavior = {
  failWriteTables?: Set<string>
  failSheetReqNo?: boolean
  actorIsActive?: boolean
  actorPermissions?: string[]
  actorFloorIds?: string[]
  actorIsSiteAdmin?: boolean
}

function createMockSupabaseChain(
  table: string,
  calls: QueryCall[],
  behavior: MockBehavior,
  pendingOp = 'select'
) {
  const call: QueryCall = { table, op: pendingOp, filters: [] }
  calls.push(call)

  const resolveResponse = () => {
    if (behavior.failWriteTables?.has(table) && ['insert', 'update', 'upsert', 'delete'].includes(call.op)) {
      return {
        data: null,
        error: { message: `Simulated write failure on ${table}`, code: '42501' },
      }
    }
    if (
      behavior.failSheetReqNo &&
      table === 'needle_daily_sheets' &&
      ['insert', 'update'].includes(call.op)
    ) {
      return {
        data: null,
        error: { message: 'column needle_daily_sheets.req_no does not exist', code: '42703' },
      }
    }

    if (table === 'floors') {
      return {
        data: [{ id: 'floor-1', code: 'FL-1', name: 'Floor 1', active: true, sort_order: 1 }],
        error: null,
      }
    }
    if (table === 'normal_needle_items') {
      return {
        data: [
          { id: 'item-n1', item_code: 'N-01', needle_type: 'DBx1', size_dia: '14', brand: 'Organ', active: true },
        ],
        error: null,
      }
    }
    if (table === 'idle_needle_items') {
      return {
        data: [
          { id: 'item-i1', item_code: 'I-01', needle_type: 'DPx5', size_dia: '16', brand: 'Groz', active: true },
        ],
        error: null,
      }
    }
    if (table === 'normal_needle_floor_assignments') {
      return {
        data: [{ id: 'na-1', floor_id: 'floor-1', needle_item_id: 'item-n1', entry_type: 'running' }],
        error: null,
      }
    }
    if (table === 'idle_needle_floor_assignments') {
      return {
        data: [{ id: 'ia-1', floor_id: 'floor-1', needle_item_id: 'item-i1' }],
        error: null,
      }
    }
    if (table === 'needle_daily_sheets') {
      return {
        data:
          call.op === 'select'
            ? [{ id: 'sheet-1', status: 'draft', entry_date: '2026-12-15', floor_id: 'floor-1', category: 'RUNNING', req_no: 'REQ-01', updated_at: '2026-12-15T00:00:00Z' }]
            : [{ id: 'sheet-1' }],
        error: null,
      }
    }
    if (table === 'needle_bnr_records' || table.startsWith('needle_')) {
      return {
        data: call.op === 'select' ? [] : [{ id: `${table}-1` }],
        error: null,
      }
    }
    if (table === 'system_settings') {
      return { data: [], error: null }
    }
    return { data: [], error: null }
  }

  const builder: any = {
    select: (_cols?: string) => builder,
    insert: (_payload: unknown) => {
      call.op = 'insert'
      return builder
    },
    update: (_payload: unknown) => {
      call.op = 'update'
      return builder
    },
    upsert: (_payload: unknown) => {
      call.op = 'upsert'
      return builder
    },
    delete: () => {
      call.op = 'delete'
      return builder
    },
    eq: (col: string, val: unknown) => {
      call.filters.push({ col, val })
      return builder
    },
    in: () => builder,
    is: () => builder,
    lt: () => builder,
    lte: () => builder,
    gte: () => builder,
    order: () => builder,
    limit: () => builder,
    range: async () => resolveResponse(),
    single: async () => {
      const res = resolveResponse()
      return {
        data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
        error: res.error,
      }
    },
    maybeSingle: async () => {
      const res = resolveResponse()
      return {
        data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
        error: res.error,
      }
    },
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
      Promise.resolve(resolveResponse()).then(onFulfilled, onRejected),
  }

  return builder
}

function withMockedModules(behavior: MockBehavior, calls: QueryCall[]) {
  const originalLoad = (Module as any)._load
  const rootDir = process.cwd()

  const activeActor = {
    user: { id: 'user-1', email: 'op@example.com' },
    profile: {
      id: 'user-1',
      name: 'Operator One',
      floor_id: behavior.actorFloorIds?.[0] ?? 'floor-1',
      floor_ids: behavior.actorFloorIds ?? ['floor-1'],
      account_state: behavior.actorIsActive === false ? 'disabled' : 'active',
      deleted_at: null,
      roles: { id: 'role-1', name: behavior.actorIsSiteAdmin ? 'Site Admin' : 'Operator', is_system: Boolean(behavior.actorIsSiteAdmin), active: true },
    },
    permissions: behavior.actorPermissions ?? ['needle.daily_entry.view'],
    isSiteAdmin: Boolean(behavior.actorIsSiteAdmin),
  }

  ;(Module as any)._load = function patchedLoad(request: string, parent: unknown, isMain: boolean) {
    if (request === 'next/cache') {
      return { revalidatePath: () => {} }
    }
    if (request === '@/lib/supabase/admin' || request.endsWith('/lib/supabase/admin')) {
      return {
        getAdminClient: () => ({
          from: (table: string) => createMockSupabaseChain(table, calls, behavior),
          rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'missing' } }),
        }),
      }
    }
    if (request === '@/lib/auth' || request.endsWith('/lib/auth')) {
      return {
        requireActiveAccount: async () => {
          if (behavior.actorIsActive === false) {
            throw new Error('NEXT_REDIRECT:/login?error=disabled')
          }
          return activeActor
        },
        getActiveApiActor: async () => (behavior.actorIsActive === false ? null : activeActor),
      }
    }
    if (request === '@/lib/permissions' || request.endsWith('/lib/permissions')) {
      return {
        hasPermission: async (_id: string, key: string) => activeActor.permissions.includes(key),
      }
    }
    if (request === '@/lib/audit' || request.endsWith('/lib/audit')) {
      return {
        createAuditLog: async () => {},
      }
    }
    return originalLoad.call(this, request, parent, isMain)
  }

  const clearCachedActionModules = () => {
    for (const key of Object.keys(require.cache)) {
      if (
        key.startsWith(path.join(rootDir, 'src', 'app')) ||
        key.startsWith(path.join(rootDir, 'src', 'lib', 'reports'))
      ) {
        delete require.cache[key]
      }
    }
  }

  return () => {
    ;(Module as any)._load = originalLoad
    clearCachedActionModules()
  }
}

test('ERROR-001 & RBAC-002: mutations fail closed on DB error and block unauthorized category access', async () => {
  const calls: QueryCall[] = []
  const behavior: MockBehavior = {
    failWriteTables: new Set(['needle_running_transactions', 'needle_bnr_records']),
    failSheetReqNo: true,
    actorIsActive: true,
    actorPermissions: ['needle.daily_entry.view'], // RUNNING only
    actorFloorIds: ['floor-1'],
  }

  const restore = withMockedModules(behavior, calls)
  try {
    // Force fresh require under patched loader
    delete require.cache[require.resolve('../src/app/actions/daily-entry')]
    const dailyEntry = require('../src/app/actions/daily-entry') as typeof import('../src/app/actions/daily-entry')

    // 1. saveDailyEntryCellAction must return { success: false } when DB rejects write
    const saveRes = await dailyEntry.saveDailyEntryCellAction({
      date: '2026-12-15',
      floorId: 'floor-1',
      category: 'RUNNING',
      needleItemId: 'item-n1',
      field: 'received',
      value: 25,
      reqNo: 'REQ-100',
    })
    assert.equal(saveRes.success, false)

    // 2. batchSyncDailyEntryAction must report op failure instead of confirming failed DB ops
    const batchRes = await dailyEntry.batchSyncDailyEntryAction({
      date: '2026-12-15',
      floorId: 'floor-1',
      category: 'RUNNING',
      operations: [
        {
          id: 'op-1',
          client_operation_id: 'cid-1',
          needle_item_id: 'item-n1',
          field: 'bnr',
          value: 5,
        },
        {
          id: 'op-2',
          client_operation_id: 'cid-2',
          needle_item_id: 'item-n1',
          field: 'received',
          value: 10,
        },
      ],
    })
    assert.equal(batchRes.success, true)
    assert.equal(batchRes.data?.results.length, 2)
    assert.equal(batchRes.data?.results[0].success, false)
    assert.equal(batchRes.data?.results[1].success, false)

    // 3. updateSheetRequisitionNoAction rejects unauthorized category (RBAC-002)
    const unauthSheetReq = await dailyEntry.updateSheetRequisitionNoAction({
      date: '2026-12-15',
      floorId: 'floor-1',
      category: 'IDLE',
      reqNo: 'REQ-999',
    })
    assert.equal(unauthSheetReq.success, false)
    assert.match(unauthSheetReq.error || '', /Unauthorized/)

    // 4. updateSheetRequisitionNoAction fails closed when needle_daily_sheets.req_no fails 42703 (ERROR-001)
    const failSheetReq = await dailyEntry.updateSheetRequisitionNoAction({
      date: '2026-12-15',
      floorId: 'floor-1',
      category: 'RUNNING',
      reqNo: 'REQ-999',
    })
    assert.equal(failSheetReq.success, false)

    // 5. updateRowRequisitionNoAction rejects unauthorized category (RBAC-002)
    const unauthRowReq = await dailyEntry.updateRowRequisitionNoAction({
      date: '2026-12-15',
      floorId: 'floor-1',
      category: 'NEW',
      needleItemId: 'item-n1',
      reqNo: 'REQ-999',
    })
    assert.equal(unauthRowReq.success, false)
    assert.match(unauthRowReq.error || '', /Unauthorized/)
  } finally {
    restore()
  }
})

test('SUSP-004: getOfflineStockHistorySyncAction uses valid assignment tables without invalid active filter', async () => {
  const calls: QueryCall[] = []
  const behavior: MockBehavior = {
    actorIsActive: true,
    actorIsSiteAdmin: true,
    actorFloorIds: ['floor-1'],
  }

  const restore = withMockedModules(behavior, calls)
  try {
    delete require.cache[require.resolve('../src/app/actions/daily-entry')]
    const dailyEntry = require('../src/app/actions/daily-entry') as typeof import('../src/app/actions/daily-entry')

    const res = await dailyEntry.getOfflineStockHistorySyncAction({
      floorIds: ['floor-1'],
      categories: ['RUNNING', 'NEW', 'IDLE'],
    })
    assert.equal(res.success, true)

    const queriedTables = calls.map((c) => c.table)
    assert.equal(queriedTables.includes('normal_needle_floor_assignments'), true)
    assert.equal(queriedTables.includes('idle_needle_floor_assignments'), true)
    assert.equal(queriedTables.includes('needle_floor_assignments'), false)
    assert.equal(queriedTables.includes('needle_idle_floor_assignments'), false)

    const assignmentActiveFilters = calls.filter(
      (c) =>
        (c.table === 'normal_needle_floor_assignments' || c.table === 'idle_needle_floor_assignments') &&
        c.filters.some((f) => f.col === 'active')
    )
    assert.equal(assignmentActiveFilters.length, 0)
  } finally {
    restore()
  }
})

test('AUTH-004, RBAC-002 & PRIV-001: API report routes and report services reject disabled users & unauthorized categories', async () => {
  const calls: QueryCall[] = []
  const behavior: MockBehavior = {
    actorIsActive: false,
    actorPermissions: [],
  }

  const restore = withMockedModules(behavior, calls)
  try {
    // 1. PRIV-001: getDailyReportData & getBatchMonthlyReportData do NOT spoof isSiteAdmin: true
    delete require.cache[require.resolve('../src/lib/reports/daily-report-service')]
    delete require.cache[require.resolve('../src/lib/reports/monthly-report-service')]
    const dailySvc = require('../src/lib/reports/daily-report-service') as typeof import('../src/lib/reports/daily-report-service')
    const monthlySvc = require('../src/lib/reports/monthly-report-service') as typeof import('../src/lib/reports/monthly-report-service')

    await assert.rejects(
      () =>
        dailySvc.getDailyReportData({
          date: '2026-12-15',
          floorId: 'floor-1',
          category: 'RUNNING',
        }),
      /NEXT_REDIRECT/
    )
    await assert.rejects(
      () =>
        monthlySvc.getBatchMonthlyReportData({
          month: '2026-12',
          floorIds: ['floor-1'],
          categories: ['RUNNING'],
        }),
      /NEXT_REDIRECT/
    )

    // 2. AUTH-004: Disabled user receives 401 from /api/reports/regular-daily-stock-excel
    delete require.cache[require.resolve('../src/app/api/reports/regular-daily-stock-excel/route')]
    const routeDaily = require('../src/app/api/reports/regular-daily-stock-excel/route') as typeof import('../src/app/api/reports/regular-daily-stock-excel/route')
    const { NextRequest } = require('next/server') as typeof import('next/server')

    const unauthRes = await routeDaily.GET(
      new NextRequest('http://localhost/api/reports/regular-daily-stock-excel?categories=RUNNING')
    )
    assert.equal(unauthRes.status, 401)

    // 3. RBAC-002: Active user with RUNNING permission ONLY receives 403 when querying ?categories=IDLE
    behavior.actorIsActive = true
    behavior.actorPermissions = ['report_studio.regular.view', 'needle.daily_report.view']
    const forbiddenCatRes = await routeDaily.GET(
      new NextRequest('http://localhost/api/reports/regular-daily-stock-excel?categories=IDLE')
    )
    assert.equal(forbiddenCatRes.status, 403)
  } finally {
    restore()
  }
})
