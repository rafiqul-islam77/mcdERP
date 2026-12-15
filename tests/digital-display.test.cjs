const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const ts = require('typescript')

function loadTsModule(relPath, deps = {}) {
  const fullPath = path.join(__dirname, '..', relPath)
  const source = fs.readFileSync(fullPath, 'utf8')
  const module = { exports: {} }

  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText

  const customRequire = (reqPath) => {
    if (reqPath in deps) return deps[reqPath]
    if (reqPath.startsWith('@/')) {
      const target = path.join('src', reqPath.slice(2))
      const withExt = fs.existsSync(path.join(__dirname, '..', target + '.ts'))
        ? target + '.ts'
        : fs.existsSync(path.join(__dirname, '..', target + '.tsx'))
        ? target + '.tsx'
        : target + '/index.ts'
      return loadTsModule(withExt, deps)
    }
    if (reqPath.startsWith('./') || reqPath.startsWith('../')) {
      const baseDir = path.dirname(fullPath)
      const resolved = path.resolve(baseDir, reqPath)
      const rel = path.relative(path.join(__dirname, '..'), resolved)
      const withExt = fs.existsSync(resolved + '.ts')
        ? rel + '.ts'
        : fs.existsSync(resolved + '.tsx')
        ? rel + '.tsx'
        : path.join(rel, 'index.ts')
      return loadTsModule(withExt, deps)
    }
    return require(reqPath)
  }

  vm.runInNewContext(transpiled, {
    module,
    exports: module.exports,
    console: { log() {}, warn() {}, error() {} },
    require: customRequire,
    Buffer,
    Uint8Array,
    Request: globalThis.Request,
    Response: globalThis.Response,
    URL: globalThis.URL,
    process,
  })

  return module.exports
}

test('Digital Display settings defaults, parsing, validation, and Asia/Dhaka date helpers work cleanly', () => {
  const mod = loadTsModule('src/lib/digital-display/display-settings.ts')

  const defaults = mod.extractDigitalDisplaySettings([])
  assert.equal(defaults.enabled, true)
  assert.equal(defaults.screen1Duration, 30)
  assert.equal(defaults.screen2Duration, 25)
  assert.equal(defaults.screen3Duration, 25)
  assert.equal(defaults.screen4Duration, 40)
  assert.equal(defaults.refreshInterval, 60)
  assert.equal(defaults.theme, 'dark-navy')

  const invalidDur = mod.validateDigitalDisplaySettingsInput({
    ...defaults,
    screen1Duration: 2,
  })
  assert.equal(invalidDur.valid, false)

  const invalidRefresh = mod.validateDigitalDisplaySettingsInput({
    ...defaults,
    refreshInterval: 5,
  })
  assert.equal(invalidRefresh.valid, false)

  const valid = mod.validateDigitalDisplaySettingsInput({
    ...defaults,
    title: 'MCD WALL DISPLAY',
    theme: 'midnight-indigo',
    screen1Duration: 35,
    screen4Duration: 45,
    refreshInterval: 90,
  })
  assert.equal(valid.valid, true)
  assert.equal(valid.normalized.screen1Duration, 35)
  assert.equal(valid.normalized.theme, 'midnight-indigo')

  // UTC 2026-12-07T20:30:00Z is 2026-12-08 02:30 AM in Asia/Dhaka (+06:00)
  const dhaka = mod.getDhakaBusinessDateParts(new Date('2026-12-07T20:30:00.000Z'))
  assert.equal(dhaka.date, '2026-12-08')
  assert.equal(dhaka.year, 2026)
  assert.equal(dhaka.month, 12)
  assert.equal(dhaka.day, 8)
})

test('loadDigitalDisplayData reuses getDashboardDataWithReports once, deduplicates transfers, separates Normal vs Idle, and strips employee_id', async () => {
  let dashboardLoadCount = 0

  const floors = [
    { id: 'f1', code: 'A', name: 'Floor A', active: true, sort_order: 1 },
    { id: 'f2', code: 'B', name: 'Floor B', active: true, sort_order: 2 },
    { id: 'f3', code: 'C', name: 'Floor C', active: true, sort_order: 3 },
  ]

  const mockDailyReports = [
    {
      date: '2026-12-07',
      floorId: 'f1',
      floorName: 'Floor A',
      floorCode: 'A',
      category: 'RUNNING',
      rows: [
        { needle_item_id: 'n1', present: 500, bnr: 10 },
        { needle_item_id: 'n2', present: 0, bnr: 5 },
      ],
      summary: { totalPrevious: 400, totalReceived: 200, totalDelivery: 100, totalPresent: 500, totalBnr: 15 },
    },
    {
      date: '2026-12-07',
      floorId: 'f2',
      floorName: 'Floor B',
      floorCode: 'B',
      category: 'NEW',
      rows: [{ needle_item_id: 'n3', present: 300, bnr: 4 }],
      summary: { totalPrevious: 200, totalReceived: 150, totalDelivery: 50, totalPresent: 300, totalBnr: 4 },
    },
    {
      date: '2026-12-07',
      floorId: 'f1',
      floorName: 'Floor A',
      floorCode: 'A',
      category: 'IDLE',
      rows: [{ needle_item_id: 'i1', present: 0, bnr: 3 }],
      summary: { totalPrevious: 50, totalReceived: 0, totalDelivery: 50, totalPresent: 0, totalBnr: 3 },
    },
  ]

  const mockDashboard = {
    filters: { date: '2026-12-07', floorId: 'all', category: 'ALL', month: 12, year: 2026 },
    facilityKpis: { needleBoothCount: 15, manpowerCount: 18 },
    normal: {
      kpis: {
        runningStock: 500,
        newStock: 300,
        totalNormalStock: 800,
        todayReceived: 350,
        todayRunningReceived: 200,
        todayNewReceived: 150,
        todayDelivery: 150,
        todayRunningDelivery: 100,
        todayNewDelivery: 50,
        monthlyReceived: 1200,
        monthlyRunningReceived: 800,
        monthlyNewReceived: 400,
        monthlyDelivery: 950,
        monthlyRunningDelivery: 650,
        monthlyNewDelivery: 300,
      },
      dailyActivity: {
        RUNNING: {
          category: 'RUNNING',
          items: [
            { floorId: 'f1', floorName: 'Floor A', floorCode: 'A', received: 200, delivery: 100 },
            { floorId: 'f2', floorName: 'Floor B', floorCode: 'B', received: 0, delivery: 0 },
          ],
          totalReceived: 200,
          totalDelivery: 100,
        },
        NEW: {
          category: 'NEW',
          items: [
            { floorId: 'f1', floorName: 'Floor A', floorCode: 'A', received: 0, delivery: 0 },
            { floorId: 'f2', floorName: 'Floor B', floorCode: 'B', received: 150, delivery: 50 },
          ],
          totalReceived: 150,
          totalDelivery: 50,
        },
        combined: {
          category: 'NORMAL',
          items: [
            { floorId: 'f1', floorName: 'Floor A', floorCode: 'A', received: 200, delivery: 100 },
            { floorId: 'f2', floorName: 'Floor B', floorCode: 'B', received: 150, delivery: 50 },
          ],
          totalReceived: 350,
          totalDelivery: 150,
        },
      },
      monthlyActivity: { RUNNING: { items: [] }, NEW: { items: [] }, combined: { items: [] } },
      floorStock: { RUNNING: { items: [] }, NEW: { items: [] }, combined: { items: [] } },
      stockDistribution: [],
      nonMovingItems: [{ currentStock: 42 }, { currentStock: 18 }],
      nonMovingByFloor: [],
    },
    idle: {
      kpis: {
        totalIdleStock: 120,
        todayReceived: 0,
        todayDelivery: 50,
        monthlyReceived: 0,
        monthlyDelivery: 50,
        activeIdleFloorsCount: 1,
        totalAuthorizedFloorsCount: 3,
      },
      dailyActivity: { category: 'IDLE', items: [], totalReceived: 0, totalDelivery: 50 },
      monthlyActivity: { category: 'IDLE', items: [], totalReceived: 0, totalDelivery: 50 },
      floorStock: { category: 'IDLE', items: [], totalStock: 120 },
      stockDistributionByFloor: [],
      nonMovingItems: [{ currentStock: 99 }],
      nonMovingByFloor: [],
    },
    monthlyStockTrend: [],
    authorizedFloorIds: ['f1', 'f2', 'f3'],
    authorizedCategories: ['RUNNING', 'NEW', 'IDLE'],
    allAuthorizedFloors: floors,
    asOfDate: '2026-12-07',
    asOfMonth: '2026-12',
  }

  // Paired transfers: one linked transfer (qty 75) + one legacy unlinked pair (qty 25)
  const runningTransfers = [
    {
      id: 'tx-out-1',
      floor_id: 'f1',
      needle_item_id: 'n1',
      transaction_type: 'TRANSFER_OUT',
      quantity: 75,
      req_no: 'REQ-1',
      notes: 'To: Floor B | Receiver: Ali',
      created_at: '2026-12-07T04:00:00Z',
      transfer_group_id: 'grp-1',
    },
    {
      id: 'tx-in-1',
      floor_id: 'f2',
      needle_item_id: 'n1',
      transaction_type: 'TRANSFER_IN',
      quantity: 75,
      req_no: 'REQ-1',
      notes: 'From: Floor A | Receiver: Ali',
      created_at: '2026-12-07T04:00:00Z',
      transfer_group_id: 'grp-1',
    },
    {
      id: 'tx-out-2',
      floor_id: 'f2',
      needle_item_id: 'n2',
      transaction_type: 'TRANSFER_OUT',
      quantity: 25,
      req_no: 'REQ-2',
      notes: 'To: Floor C | Receiver: Karim',
      created_at: '2026-12-07T05:00:00Z',
      transfer_group_id: null,
    },
    {
      id: 'tx-in-2',
      floor_id: 'f3',
      needle_item_id: 'n2',
      transaction_type: 'TRANSFER_IN',
      quantity: 25,
      req_no: 'REQ-2',
      notes: 'From: Floor B | Receiver: Karim',
      created_at: '2026-12-07T05:00:00Z',
      transfer_group_id: null,
    },
  ]

  const mockAdmin = {
    from(table) {
      const chain = {
        _table: table,
        _selected: '*',
        _rangeCalled: false,
        select(sel) {
          this._selected = sel
          return this
        },
        in() {
          return this
        },
        eq() {
          return this
        },
        order() {
          return this
        },
        range() {
          this._rangeCalled = true
          return this
        },
        then(resolve) {
          if (table === 'system_settings') {
            return Promise.resolve({ data: [], error: null }).then(resolve)
          }
          if (table === 'floors') {
            return Promise.resolve({ data: floors, error: null }).then(resolve)
          }
          if (table === 'needle_running_transactions') {
            return Promise.resolve({ data: runningTransfers, error: null }).then(resolve)
          }
          return Promise.resolve({ data: [], error: null }).then(resolve)
        },
      }
      return chain
    },
  }

  const mod = loadTsModule('src/lib/digital-display/display-data-service.ts', {
    '@/lib/supabase/admin': { getAdminClient: () => mockAdmin },
    '@/lib/permissions': { hasPermission: async () => false },
    '@/lib/dashboard/dashboard-data-service': {
      getDashboardDataWithReports: async () => {
        dashboardLoadCount += 1
        return { dashboard: mockDashboard, dailyReports: mockDailyReports }
      },
    },
    '@/lib/reports/daily-report-service': {
      fetchAllRowsPaginated: async (buildQuery) => {
        const res = await buildQuery().range(0, 499)
        return res.data || []
      },
    },
    '@/lib/organogram/server': {
      loadOrganogramData: async () => ({
        payload: {
          general: {
            title: 'MCD Organogram',
            subtitle: '',
            departmentName: 'MCD',
            showEmployeeId: true,
            showDesignation: true,
            showDepartment: true,
          },
          hierarchy: [],
          generatedAt: '2026-12-07T06:00:00.000Z',
          tree: {
            totalVisibleRoles: 2,
            totalVisibleEmployees: 2,
            skippedMissingRoleCount: 0,
            roots: [
              {
                roleId: 'r-dept',
                roleName: 'Department Head',
                displayLabel: 'Department Head',
                parentRoleId: null,
                displayOrder: 1,
                level: 0,
                employees: [
                  {
                    id: 'emp-1',
                    employee_id: 'EMP-9999',
                    name: 'Tariqul Islam',
                    role_id: 'r-dept',
                    designation_name: 'Sr. Manager',
                    avatar_url: '/api/employees/emp-1/avatar?v=a.jpg',
                  },
                ],
                children: [
                  {
                    roleId: 'r-sec',
                    roleName: 'Section Head',
                    displayLabel: 'Section Head',
                    parentRoleId: 'r-dept',
                    displayOrder: 2,
                    level: 1,
                    employees: [
                      {
                        id: 'emp-2',
                        employee_id: 'EMP-8888',
                        name: 'Nusrat Jahan',
                        role_id: 'r-sec',
                        designation_name: 'Asst. Manager',
                        avatar_url: null,
                      },
                    ],
                    children: [],
                  },
                ],
              },
            ],
          },
        },
        roles: [],
      }),
    },
  })

  // Dedicated read-only TV display actor with ONLY digital_display.view and all floors
  const tvActor = {
    id: 'tv-user-1',
    isSiteAdmin: false,
    permissions: ['digital_display.view'],
    profile: {
      id: 'tv-user-1',
      name: 'TV Wall Display',
      floor_id: null,
      floor_ids: ['f1', 'f2', 'f3'],
    },
  }

  const statsOnlyResult = await mod.loadDigitalDisplayData(tvActor)
  assert.equal(statsOnlyResult.organogram, null)

  const result = await mod.loadDigitalDisplayData(tvActor, { includeOrganogram: true })

  // Stats + explicit organogram call loaded once each (total 2 dashboard passes across the two calls)
  assert.equal(dashboardLoadCount, 2)

  // Exact Dashboard parity
  assert.equal(result.dashboard.normal.kpis.totalNormalStock, 800)
  assert.equal(result.dashboard.idle.kpis.totalIdleStock, 120)

  // Deduplicated transfers: 75 + 25 = 100 (NOT 200!)
  assert.equal(result.transferOverview.normalTransferQty, 100)
  assert.equal(result.transferOverview.normalTransferCount, 2)

  // BNR totals strictly match DailyReportData and stay separated
  assert.equal(result.bnrOverview.totalNormalBnr, 19) // 15 + 4
  assert.equal(result.bnrOverview.runningBnr, 15)
  assert.equal(result.bnrOverview.newBnr, 4)
  assert.equal(result.bnrOverview.idleBnr, 3)

  // Stock alerts: Zero Stock & Non-Moving exact counts, Low Stock never invented
  assert.equal(result.stockAlerts.zeroStockNormalCount, 1)
  assert.equal(result.stockAlerts.zeroStockIdleCount, 1)
  assert.equal(result.stockAlerts.nonMovingNormalCount, 2)
  assert.equal(result.stockAlerts.nonMovingIdleCount, 1)
  assert.equal(result.stockAlerts.lowStockThresholdConfigured, false)
  assert.equal(result.stockAlerts.lowStockStatusLabel, 'Threshold Not Configured')

  // Top 5 delivery floors ranking
  assert.equal(result.topDeliveryFloors[0].floorId, 'f1')
  assert.equal(result.topDeliveryFloors[0].delivery, 100)
  assert.equal(result.topDeliveryFloors[1].floorId, 'f2')
  assert.equal(result.topDeliveryFloors[1].delivery, 50)

  // Organogram leadership resolution & strict employee_id omission
  assert.equal(result.organogram.departmentHeads[0].name, 'Tariqul Islam')
  assert.equal(result.organogram.sectionHeads[0].name, 'Nusrat Jahan')
  assert.equal(result.organogram.general.showEmployeeId, false)
  assert.equal('employee_id' in result.organogram.departmentHeads[0], false)
  assert.equal('employee_id' in result.organogram.roots[0].children[0].employees[0], false)
})

test('GET /api/digital-display enforces authentication (401), digital_display.view permission (403), and read-only delivery (200)', async () => {
  const buildRoute = (actor, hasDisplayPerm) =>
    loadTsModule('src/app/api/digital-display/route.ts', {
      'next/server': {
        NextResponse: {
          json: (body, init = {}) => ({
            status: init.status ?? 200,
            body,
            headers: init.headers ?? {},
          }),
        },
      },
      '@/lib/auth': {
        getActiveApiActor: async () => actor,
      },
      '@/lib/permissions': {
        hasPermission: async () => hasDisplayPerm,
      },
      '@/lib/digital-display/display-data-service': {
        loadDigitalDisplayData: async () => ({
          enabled: true,
          businessDate: '2026-12-07',
        }),
      },
    })

  const unauthRes = await buildRoute(null, false).GET()
  assert.equal(unauthRes.status, 401)

  const forbiddenRes = await buildRoute(
    { isSiteAdmin: false, profile: { id: 'u1' } },
    false
  ).GET()
  assert.equal(forbiddenRes.status, 403)

  const tvUserRes = await buildRoute(
    { isSiteAdmin: false, profile: { id: 'tv-1' } },
    true
  ).GET()
  assert.equal(tvUserRes.status, 200)
  assert.equal(tvUserRes.body.success, true)
  assert.equal(tvUserRes.headers['Cache-Control'], 'no-store')
})

test('saveDigitalDisplaySettingsAction restricts non-admins and persists valid settings with audit log', async () => {
  const upserts = []
  const audits = []
  const revalidated = []

  const buildActions = (canEdit) =>
    loadTsModule('src/app/actions/system-settings.ts', {
      '@/lib/auth': {
        requireActiveAccount: async () => ({
          isSiteAdmin: false,
          profile: { id: 'actor-1', name: 'Operator' },
        }),
      },
      '@/lib/permissions': {
        hasPermission: async (_uid, perm) =>
          perm === 'admin.settings.edit' ? canEdit : false,
      },
      '@/lib/audit': {
        createAuditLog: async (entry) => audits.push(entry),
      },
      'next/cache': {
        revalidatePath: (p) => revalidated.push(p),
      },
      '@/lib/supabase/admin': {
        getAdminClient: () => ({
          from() {
            return {
              select() {
                return { in: async () => ({ data: [], error: null }) }
              },
              upsert: async (payload) => {
                upserts.push(payload)
                return { error: null }
              },
            }
          },
        }),
      },
    })

  const unauth = await buildActions(false).saveDigitalDisplaySettingsAction({
    enabled: true,
    title: 'TV',
    theme: 'dark-navy',
    autoRotate: true,
    screen1Duration: 30,
    screen2Duration: 25,
    screen3Duration: 25,
    screen4Duration: 40,
    refreshInterval: 60,
    showStockAlerts: true,
    showOrganogram: true,
  })
  assert.equal(unauth.success, false)
  assert.match(unauth.error, /Unauthorized/)

  const ok = await buildActions(true).saveDigitalDisplaySettingsAction({
    enabled: true,
    title: 'MCD LIVE WALLBOARD',
    theme: 'dark-navy',
    autoRotate: true,
    screen1Duration: 30,
    screen2Duration: 25,
    screen3Duration: 25,
    screen4Duration: 40,
    refreshInterval: 60,
    showStockAlerts: true,
    showOrganogram: true,
  })
  assert.equal(ok.success, true)
  assert.equal(upserts.length, 11)
  assert.equal(audits.length, 1)
  assert.ok(revalidated.includes('/digital-display'))
  assert.ok(revalidated.includes('/administration/system-settings'))
})

test('Full number formatting helper preserves complete unrounded values on Display charts', () => {
  const fmt = loadTsModule('src/components/dashboard/chart-formatters.ts')
  assert.equal(fmt.formatChartQuantity(2714), '2714')
  assert.equal(fmt.formatChartQuantity(1859), '1859')
  assert.equal(fmt.formatChartQuantity(34325), '34325')
  assert.equal(fmt.formatChartQuantity(125000), '125000')
  assert.equal(fmt.formatChartDataLabel(0), '')
  assert.equal(fmt.formatChartDataLabel(1850), '1850')
})

test('GET /api/employees/[id]/avatar authorizes digital_display.view for active employee portraits only', async () => {
  const targetId = '11111111-1111-4111-8111-111111111111'

  const runAvatarGet = (permSet, accountState = 'active') => {
    const route = loadTsModule('src/app/api/employees/[id]/avatar/route.ts', {
      'next/cache': { revalidatePath() {} },
      'next/server': {
        NextResponse: Object.assign(
          function MockNextResponse(body, init = {}) {
            return {
              status: init.status ?? 200,
              body,
              headers: init.headers ?? {},
            }
          },
          {
            json: (body, init = {}) => ({
              status: init.status ?? 200,
              body,
              headers: init.headers ?? {},
            }),
          }
        ),
      },
      '@/lib/auth': {
        getActiveApiActor: async () => ({
          isSiteAdmin: false,
          profile: { id: 'tv-viewer-1', name: 'TV User' },
        }),
      },
      '@/lib/permissions': {
        hasPermission: async (_uid, perm) => permSet.has(perm),
      },
      '@/lib/audit': { createAuditLog: async () => {} },
      '@/lib/supabase/admin': {
        getAdminClient: () => ({
          from() {
            return {
              select() {
                return {
                  eq() {
                    return {
                      maybeSingle: async () => ({
                        data: {
                          id: targetId,
                          employee_id: 'EMP-001',
                          name: 'Dept Head',
                          avatar_path: `${targetId}/photo.jpg`,
                          deleted_at: null,
                          account_state: accountState,
                        },
                        error: null,
                      }),
                    }
                  },
                }
              },
            }
          },
          storage: {
            from() {
              return {
                download: async () => ({
                  data: { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer },
                  error: null,
                }),
              }
            },
          },
        }),
      },
    })

    return route.GET(
      { nextUrl: new URL(`http://localhost/api/employees/${targetId}/avatar?v=photo.jpg`) },
      { params: Promise.resolve({ id: targetId }) }
    )
  }

  const allowed = await runAvatarGet(new Set(['digital_display.view']), 'active')
  assert.equal(allowed.status, 200)

  const disabledHidden = await runAvatarGet(new Set(['digital_display.view']), 'disabled')
  assert.equal(disabledHidden.status, 404)

  const denied = await runAvatarGet(new Set(['dashboard.view']), 'active')
  assert.equal(denied.status, 403)
})
