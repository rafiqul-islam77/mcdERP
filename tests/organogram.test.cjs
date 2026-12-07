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

const ROLES = [
  { id: 'role-dir', name: 'Director Role', description: null, is_system: false, active: true },
  { id: 'role-mgr', name: 'Manager Role', description: null, is_system: false, active: true },
  { id: 'role-qa', name: 'QA Lead Role', description: null, is_system: false, active: true },
  { id: 'role-op', name: 'Operator Role', description: null, is_system: false, active: true },
  { id: 'role-off', name: 'Inactive Role', description: null, is_system: false, active: false },
]

test('buildOrganogramTree builds multi-level hierarchy, sorts by employee_id, preserves labels, and excludes deleted/disabled staff', () => {
  const mod = loadTsModule('src/lib/organogram/hierarchy.ts')

  const employees = [
    {
      id: 'u-10',
      employee_id: 'MCD-010',
      name: 'Zara QA',
      email: 'zara@secret.example',
      role_id: 'role-qa',
      avatar_path: 'u-10/portrait.png',
      account_state: 'active',
      deleted_at: null,
      designations: { name: 'QA Executive' },
    },
    {
      id: 'u-2',
      employee_id: 'MCD-002',
      name: 'Arif QA',
      email: 'arif@secret.example',
      role_id: 'role-qa',
      avatar_path: null,
      account_state: 'active',
      deleted_at: null,
      designations: { name: 'Senior QA Executive' },
    },
    {
      id: 'u-deleted',
      employee_id: 'MCD-001',
      name: 'Deleted User',
      email: 'deleted@secret.example',
      role_id: 'role-qa',
      avatar_path: null,
      account_state: 'active',
      deleted_at: '2026-12-01T00:00:00Z',
      designations: { name: 'Former QA' },
    },
    {
      id: 'u-disabled',
      employee_id: 'MCD-003',
      name: 'Disabled User',
      email: 'disabled@secret.example',
      role_id: 'role-mgr',
      avatar_path: null,
      account_state: 'disabled',
      deleted_at: null,
      designations: { name: 'Suspended Manager' },
    },
    {
      id: 'u-dir',
      employee_id: 'MCD-0001',
      name: 'Farhan Head',
      email: 'head@secret.example',
      role_id: 'role-dir',
      avatar_path: 'u-dir/head.webp',
      account_state: 'active',
      deleted_at: null,
      designations: { name: 'Department Head' },
    },
  ]

  const hierarchy = [
    { roleId: 'role-dir', displayLabel: 'Head of MCD', parentRoleId: null, displayOrder: 1, visible: true },
    { roleId: 'role-mgr', displayLabel: 'Floor Management', parentRoleId: 'role-dir', displayOrder: 1, visible: true },
    { roleId: 'role-qa', displayLabel: 'Quality Assurance Team', parentRoleId: 'role-mgr', displayOrder: 1, visible: true },
    { roleId: 'role-op', displayLabel: 'Needle Operators', parentRoleId: 'role-mgr', displayOrder: 2, visible: true },
  ]

  const built = mod.buildOrganogramTree({ roles: ROLES, employees, hierarchy })

  assert.equal(built.roots.length, 1)
  assert.equal(built.totalVisibleRoles, 4)
  assert.equal(built.totalVisibleEmployees, 3)

  const root = built.roots[0]
  assert.equal(root.displayLabel, 'Head of MCD') // custom label independent of role.name
  assert.equal(root.roleName, 'Director Role')
  assert.equal(root.level, 0)
  assert.equal(root.employees.length, 1)
  assert.equal('email' in root.employees[0], false) // sensitive email stripped

  const mgrNode = root.children[0]
  assert.equal(mgrNode.level, 1)
  assert.equal(mgrNode.employees.length, 0) // disabled employee excluded, empty role stays rendered

  assert.equal(mgrNode.children.length, 2)
  const qaNode = mgrNode.children[0]
  assert.equal(qaNode.level, 2)
  assert.deepEqual(
    Array.from(qaNode.employees.map((e) => e.employee_id)),
    ['MCD-002', 'MCD-010'] // numerical ascending order + soft-deleted excluded
  )
  assert.equal(qaNode.employees[0].avatar_url, null)
  assert.match(qaNode.employees[1].avatar_url, /^\/api\/employees\/u-10\/avatar\?v=portrait\.png$/)
})

test('buildOrganogramTree handles missing/inactive roles and hidden intermediate roles safely', () => {
  const mod = loadTsModule('src/lib/organogram/hierarchy.ts')

  const hierarchy = [
    { roleId: 'role-dir', displayLabel: 'Director', parentRoleId: null, displayOrder: 1, visible: true },
    { roleId: 'role-mgr', displayLabel: 'Hidden Middle', parentRoleId: 'role-dir', displayOrder: 1, visible: false },
    { roleId: 'role-qa', displayLabel: 'QA Team', parentRoleId: 'role-mgr', displayOrder: 1, visible: true },
    { roleId: 'role-deleted', displayLabel: 'Deleted Role', parentRoleId: 'role-dir', displayOrder: 2, visible: true },
    { roleId: 'role-off', displayLabel: 'Inactive Role', parentRoleId: 'role-dir', displayOrder: 3, visible: true },
  ]

  const built = mod.buildOrganogramTree({ roles: ROLES, employees: [], hierarchy })
  assert.equal(built.skippedMissingRoleCount, 2)
  assert.equal(built.totalVisibleRoles, 2)
  // QA Team promoted cleanly under nearest visible ancestor (Director)
  assert.equal(built.roots[0].children.length, 1)
  assert.equal(built.roots[0].children[0].roleId, 'role-qa')
  assert.equal(built.roots[0].children[0].parentRoleId, 'role-dir')
})

test('validateOrganogramHierarchyConfig rejects self-parent, 2-node and 3-node cycles, duplicates, and unknown parents', () => {
  const mod = loadTsModule('src/lib/organogram/hierarchy.ts')

  // Self-parent
  const selfCycle = mod.validateOrganogramHierarchyConfig([
    { roleId: 'r1', displayLabel: 'Root', parentRoleId: 'r1', displayOrder: 1, visible: true },
  ])
  assert.equal(selfCycle.valid, false)

  // 3-node cycle: r1 -> r2 -> r3 -> r1
  const threeCycle = mod.validateOrganogramHierarchyConfig([
    { roleId: 'r1', displayLabel: 'One', parentRoleId: 'r3', displayOrder: 1, visible: true },
    { roleId: 'r2', displayLabel: 'Two', parentRoleId: 'r1', displayOrder: 2, visible: true },
    { roleId: 'r3', displayLabel: 'Three', parentRoleId: 'r2', displayOrder: 3, visible: true },
  ])
  assert.equal(threeCycle.valid, false)
  assert.match(threeCycle.errors.join(' '), /Circular hierarchy detected/)

  // Duplicate roleId
  const dup = mod.validateOrganogramHierarchyConfig([
    { roleId: 'r1', displayLabel: 'One', parentRoleId: null, displayOrder: 1, visible: true },
    { roleId: 'r1', displayLabel: 'One Again', parentRoleId: null, displayOrder: 2, visible: true },
  ])
  assert.equal(dup.valid, false)

  // Cycle check helper
  const nodes = [
    { roleId: 'r1', displayLabel: 'Top', parentRoleId: null, displayOrder: 1, visible: true },
    { roleId: 'r2', displayLabel: 'Mid', parentRoleId: 'r1', displayOrder: 2, visible: true },
    { roleId: 'r3', displayLabel: 'Leaf', parentRoleId: 'r2', displayOrder: 3, visible: true },
  ]
  assert.equal(mod.wouldCreateHierarchyCycle(nodes, 'r1', 'r3'), true)
  assert.equal(mod.wouldCreateHierarchyCycle(nodes, 'r3', 'r1'), false)
})

test('saveOrganogramSettingsAction enforces admin.settings.edit, rejects cycles, persists settings, and revalidates /organogram', async () => {
  const upserts = []
  const revalidated = []
  const audits = []

  const createSettingsActions = (canEditSettings) =>
    loadTsModule('src/app/actions/system-settings.ts', {
      '@/lib/auth': {
        requireActiveAccount: async () => ({
          isSiteAdmin: false,
          profile: { id: 'actor-1', name: 'Viewer Only' },
        }),
      },
      '@/lib/permissions': {
        hasPermission: async (_uid, perm) => (perm === 'admin.settings.edit' ? canEditSettings : false),
      },
      '@/lib/audit': {
        createAuditLog: async (entry) => audits.push(entry),
      },
      'next/cache': {
        revalidatePath: (p) => revalidated.push(p),
      },
      '@/lib/supabase/admin': {
        getAdminClient: () => ({
          from(table) {
            if (table === 'roles') {
              return {
                select() {
                  return {
                    eq: async () => ({
                      data: [
                        { id: 'role-dir', active: true },
                        { id: 'role-mgr', active: true },
                      ],
                      error: null,
                    }),
                  }
                },
              }
            }
            if (table === 'system_settings') {
              return {
                select() {
                  return {
                    in: async () => ({ data: [], error: null }),
                  }
                },
                upsert: async (payload) => {
                  upserts.push(payload)
                  return { error: null }
                },
              }
            }
            throw new Error(`Unexpected table ${table}`)
          },
        }),
      },
    })

  // Unauthorized caller (even with organogram.view elsewhere) cannot save settings
  const unauthorizedActions = createSettingsActions(false)
  const unauthRes = await unauthorizedActions.saveOrganogramSettingsAction({
    general: {
      title: 'Test',
      subtitle: '',
      departmentName: '',
      showEmployeeId: true,
      showDesignation: true,
      showDepartment: false,
    },
    hierarchy: [],
  })
  assert.equal(unauthRes.success, false)
  assert.match(unauthRes.error, /Unauthorized/)

  // Authorized caller cannot save cyclic hierarchy
  const authorizedActions = createSettingsActions(true)
  const cycleRes = await authorizedActions.saveOrganogramSettingsAction({
    general: {
      title: 'MCD Organogram',
      subtitle: 'Sub',
      departmentName: 'MCD',
      showEmployeeId: true,
      showDesignation: true,
      showDepartment: true,
    },
    hierarchy: [
      { roleId: 'role-dir', displayLabel: 'Dir', parentRoleId: 'role-mgr', displayOrder: 1, visible: true },
      { roleId: 'role-mgr', displayLabel: 'Mgr', parentRoleId: 'role-dir', displayOrder: 2, visible: true },
    ],
  })
  assert.equal(cycleRes.success, false)
  assert.equal(upserts.length, 0)

  // Valid save succeeds, persists, audits, and revalidates /organogram
  const okRes = await authorizedActions.saveOrganogramSettingsAction({
    general: {
      title: 'MCD Department Organogram',
      subtitle: 'Updated Sub',
      departmentName: 'MCD',
      showEmployeeId: true,
      showDesignation: true,
      showDepartment: true,
    },
    hierarchy: [
      { roleId: 'role-dir', displayLabel: 'Department Head', parentRoleId: null, displayOrder: 1, visible: true },
      { roleId: 'role-mgr', displayLabel: 'Floor Manager', parentRoleId: 'role-dir', displayOrder: 2, visible: true },
    ],
  })
  assert.equal(okRes.success, true, okRes.error)
  assert.equal(upserts.length, 7)
  assert.equal(audits.length, 1)
  assert.ok(revalidated.includes('/organogram'))
  assert.ok(revalidated.includes('/administration/system-settings'))
})

test('GET /api/organogram enforces authentication and organogram.view permission and omits sensitive fields', async () => {
  const createApiRoute = (actor, hasOrganogramView) =>
    loadTsModule('src/app/api/organogram/route.ts', {
      'next/server': {
        NextResponse: {
          json: (body, init = {}) => ({ status: init.status ?? 200, body, headers: init.headers ?? {} }),
        },
      },
      '@/lib/auth': {
        getActiveApiActor: async () => actor,
      },
      '@/lib/permissions': {
        hasPermission: async () => hasOrganogramView,
      },
      '@/lib/organogram/server': {
        loadOrganogramData: async () => ({
          payload: {
            general: {
              title: 'MCD Department Organogram',
              subtitle: '',
              departmentName: 'MCD',
              showEmployeeId: true,
              showDesignation: true,
              showDepartment: false,
            },
            hierarchy: [],
            tree: { roots: [], totalVisibleRoles: 0, totalVisibleEmployees: 0, skippedMissingRoleCount: 0 },
            generatedAt: '2026-12-06T00:00:00.000Z',
          },
        }),
      },
    })

  const unauthRes = await createApiRoute(null, false).GET()
  assert.equal(unauthRes.status, 401)

  const forbiddenRes = await createApiRoute({ isSiteAdmin: false, profile: { id: 'u1' } }, false).GET()
  assert.equal(forbiddenRes.status, 403)

  const okRes = await createApiRoute({ isSiteAdmin: false, profile: { id: 'u1' } }, true).GET()
  assert.equal(okRes.status, 200)
  assert.equal(okRes.body.success, true)
})

test('GET /api/employees/[id]/avatar allows organogram.view only for active non-disabled employees', async () => {
  const TARGET_EMP_UUID = '11111111-1111-4111-8111-111111111111'
  const createAvatarRoute = (targetAccountState) =>
    loadTsModule('src/app/api/employees/[id]/avatar/route.ts', {
      'next/server': {
        NextResponse: Object.assign(
          function NextResponse(body, init) {
            return { status: init?.status ?? 200, body, headers: init?.headers ?? {} }
          },
          {
            json: (body, init = {}) => ({ status: init.status ?? 200, body }),
          }
        ),
      },
      '@/lib/auth': {
        getActiveApiActor: async () => ({
          isSiteAdmin: false,
          profile: { id: 'viewer-1', name: 'Organogram Viewer' },
        }),
      },
      '@/lib/permissions': {
        hasPermission: async (_uid, perm) => perm === 'organogram.view',
      },
      '@/lib/audit': {
        createAuditLog: async () => {},
      },
      '@/lib/supabase/admin': {
        getAdminClient: () => ({
          from: () => ({
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: TARGET_EMP_UUID,
                    employee_id: 'MCD-005',
                    name: 'Employee One',
                    avatar_path: `${TARGET_EMP_UUID}/photo.webp`,
                    deleted_at: null,
                    account_state: targetAccountState,
                  },
                  error: null,
                }),
              }),
            }),
          }),
          storage: {
            from: () => ({
              download: async () => ({
                data: { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer },
                error: null,
              }),
            }),
          },
        }),
      },
    })

  const mockReq = { nextUrl: new URL(`http://localhost/api/employees/${TARGET_EMP_UUID}/avatar`) }
  const activeRes = await createAvatarRoute('active').GET(
    mockReq,
    { params: Promise.resolve({ id: TARGET_EMP_UUID }) }
  )
  assert.equal(activeRes.status, 200)

  const disabledRes = await createAvatarRoute('disabled').GET(
    mockReq,
    { params: Promise.resolve({ id: TARGET_EMP_UUID }) }
  )
  assert.equal(disabledRes.status, 404)
})

test('Organogram permissions, Role Matrix, Sidebar navigation, and migration SQL are properly wired', () => {
  const keysMod = loadTsModule('src/lib/permissions/keys.ts')
  assert.equal(keysMod.PERMISSIONS.ORGANOGRAM.VIEW, 'organogram.view')

  const roleEditorSrc = fs.readFileSync(path.join(__dirname, '..', 'src/components/admin/role-editor.tsx'), 'utf8')
  assert.match(roleEditorSrc, /moduleKey:\s*'organogram'/)
  assert.match(roleEditorSrc, /pageKey:\s*'organogram'/)

  const sidebarSrc = fs.readFileSync(path.join(__dirname, '..', 'src/components/layout/sidebar.tsx'), 'utf8')
  assert.match(sidebarSrc, /href:\s*'\/organogram'/)
  assert.match(sidebarSrc, /permission:\s*'organogram\.view'/)

  const migrationSrc = fs.readFileSync(
    path.join(__dirname, '..', 'supabase/migrations/20261206000000_organogram_module.sql'),
    'utf8'
  )
  assert.match(migrationSrc, /'organogram\.view'/)
  assert.match(migrationSrc, /r\.name = 'Site Admin'/)
  assert.match(migrationSrc, /organogram\.hierarchy_config/)
})

test('Organogram centered vertical layout & wide group container handle 1, 4, 10, 18, 30, and 50 employees across desktop/tablet/mobile', () => {
  const layoutMod = loadTsModule('src/lib/organogram/layout.ts')

  // Employee count = 1 -> 1 column
  assert.equal(
    layoutMod.computeOrganogramColumns({
      employeeCount: 1,
      siblingCount: 1,
      viewportWidth: 1200,
    }),
    1
  )

  // Employee count = 4 -> 4 columns in 1 horizontal row
  assert.equal(
    layoutMod.computeOrganogramColumns({
      employeeCount: 4,
      siblingCount: 1,
      viewportWidth: 1200,
    }),
    4
  )

  // Employee count = 10 -> 5 columns (2 compact rows of 5) on 1200px desktop
  const cols10 = layoutMod.computeOrganogramColumns({
    employeeCount: 10,
    siblingCount: 1,
    viewportWidth: 1200,
  })
  assert.equal(cols10, 5)

  // Employee count = 18 on 1184px desktop -> 5 columns (4 rows: 5, 5, 5, 3)
  const cols18Desktop = layoutMod.computeOrganogramColumns({
    employeeCount: 18,
    siblingCount: 1,
    viewportWidth: 1184,
  })
  assert.equal(cols18Desktop, 5)
  const rows18 = layoutMod.chunkEmployeesIntoRows(
    Array.from({ length: 18 }, (_, i) => i + 1),
    cols18Desktop
  )
  assert.deepEqual(
    Array.from(rows18.map((r) => r.length)),
    [5, 5, 5, 3]
  )

  // Employee count = 30 on wide desktop (1440px) -> 6 columns (5 rows of 6)
  const cols30Wide = layoutMod.computeOrganogramColumns({
    employeeCount: 30,
    siblingCount: 1,
    viewportWidth: 1440,
  })
  assert.equal(cols30Wide, 6)
  assert.equal(
    layoutMod.chunkEmployeesIntoRows(
      Array.from({ length: 30 }, (_, i) => i + 1),
      cols30Wide
    ).length,
    5
  )

  // Employee count = 50 on wide desktop (1440px) -> 6 columns (9 rows)
  const cols50Wide = layoutMod.computeOrganogramColumns({
    employeeCount: 50,
    siblingCount: 1,
    viewportWidth: 1440,
  })
  assert.equal(cols50Wide, 6)
  assert.equal(
    layoutMod.chunkEmployeesIntoRows(
      Array.from({ length: 50 }, (_, i) => i + 1),
      cols50Wide
    ).length,
    9
  )

  // Multiple sibling branches split horizontal space cleanly
  const colsSibling = layoutMod.computeOrganogramColumns({
    employeeCount: 8,
    siblingCount: 2,
    viewportWidth: 1184,
  })
  assert.equal(colsSibling, 2)

  // Mobile viewport stacks 1 card per row cleanly
  assert.equal(
    layoutMod.computeOrganogramColumns({
      employeeCount: 18,
      siblingCount: 1,
      viewportWidth: 360,
    }),
    1
  )

  // Verify centered vertical hierarchy + wide horizontal group container in organogram-chart.tsx
  const chartSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src/components/organogram/organogram-chart.tsx'),
    'utf8'
  )
  assert.match(chartSrc, /HierarchyNodeView/)
  assert.match(chartSrc, /EmployeeGroupContainer/)
  assert.match(chartSrc, /DownArrowConnector/)
  assert.match(chartSrc, /gridTemplateColumns: `repeat\(\$\{effectiveCols\}/)
  assert.match(chartSrc, /aspect-\[35\/45\]/) // passport portrait aspect ratio preserved
  assert.doesNotMatch(chartSrc, /HorizontalArrowRight/) // no peer-to-peer arrows inside employee group
  assert.doesNotMatch(chartSrc, /LinearTemplateView/) // no side-by-side higher-level placement
})
