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
      const resolved = path.resolve(path.dirname(fullPath), reqPath)
      const rel = path.relative(path.join(__dirname, '..'), resolved)
      const withExt = fs.existsSync(resolved + '.ts') ? rel + '.ts' : path.join(rel, 'index.ts')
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
    DataView,
    File: globalThis.File,
    Blob: globalThis.Blob,
    FormData: globalThis.FormData,
    Request: globalThis.Request,
    Response: globalThis.Response,
    URL: globalThis.URL,
    process,
    crypto: require('node:crypto'),
  })

  return module.exports
}

// ─── Minimal valid binary image payloads for backend validation tests ──────────

function createValidPngBytes(width = 350, height = 450) {
  const buf = Buffer.alloc(33)
  // PNG signature
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0)
  buf.writeUInt32BE(13, 8)
  buf.write('IHDR', 12, 'ascii')
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  buf[24] = 8 // bit depth
  buf[25] = 2 // color type
  return new Uint8Array(buf)
}

function createValidJpegBytes(width = 350, height = 450) {
  return new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, // APP0
    0xff, 0xc0, 0x00, 0x0b, 0x08, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff, 0x01, 0x11, 0x00, // SOF0
    0xff, 0xd9, // EOI
  ])
}

function createValidWebpVp8xBytes(width = 350, height = 450) {
  const buf = Buffer.alloc(30)
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(22, 4)
  buf.write('WEBP', 8, 'ascii')
  buf.write('VP8X', 12, 'ascii')
  buf.writeUInt32LE(10, 16)
  const wMinus1 = width - 1
  const hMinus1 = height - 1
  buf[24] = wMinus1 & 0xff
  buf[25] = (wMinus1 >> 8) & 0xff
  buf[26] = (wMinus1 >> 16) & 0xff
  buf[27] = hMinus1 & 0xff
  buf[28] = (hMinus1 >> 8) & 0xff
  buf[29] = (hMinus1 >> 16) & 0xff
  return new Uint8Array(buf)
}

// ─── Stateful Mock Supabase & Storage Harness ─────────────────────────────────

function createMockBackend({
  initialProfiles = [],
  initialTokens = [],
  initialSheets = [],
  initialTransactions = [],
  initialAuditLogs = [],
} = {}) {
  const db = {
    profiles: initialProfiles.map((p) => ({ ...p })),
    user_access_tokens: initialTokens.map((t) => ({ ...t })),
    needle_daily_sheets: initialSheets.map((s) => ({ ...s })),
    needle_running_transactions: initialTransactions.map((t) => ({ ...t })),
    audit_logs: initialAuditLogs.map((a) => ({ ...a })),
  }

  const storageBuckets = {
    'employee-avatars': new Map(),
  }

  const authUpdates = []
  const revalidatedPaths = []

  const applyFilters = (rows, filters) =>
    rows.filter((row) =>
      filters.every((f) => {
        if (f.op === 'eq') return row[f.col] === f.val
        if (f.op === 'is') return f.val === null ? row[f.col] == null : row[f.col] === f.val
        if (f.op === 'gt') return row[f.col] > f.val
        return true
      })
    )

  const makeQuery = (tableName) => {
    const state = {
      action: 'select',
      payload: null,
      filters: [],
      single: false,
      maybeSingle: false,
    }

    const execute = async () => {
      const store = db[tableName]
      if (!store) return { data: null, error: { code: '42P01', message: `Missing table ${tableName}` } }

      if (state.action === 'select') {
        const matched = applyFilters(store, state.filters).map((r) => ({ ...r }))
        if (state.single) {
          return matched.length > 0
            ? { data: matched[0], error: null }
            : { data: null, error: { code: 'PGRST116', message: 'No rows' } }
        }
        if (state.maybeSingle) {
          return { data: matched[0] || null, error: null }
        }
        return { data: matched, error: null }
      }

      if (state.action === 'insert') {
        const rows = Array.isArray(state.payload) ? state.payload : [state.payload]
        const inserted = rows.map((r, i) => {
          const rec = { id: r.id || `${tableName}-${store.length + i + 1}`, ...r }
          store.push(rec)
          return { ...rec }
        })
        return { data: state.single || state.maybeSingle ? inserted[0] : inserted, error: null }
      }

      if (state.action === 'update') {
        const targets = applyFilters(store, state.filters)
        for (const t of targets) {
          Object.assign(t, state.payload)
        }
        if (state.maybeSingle) {
          return { data: targets[0] ? { ...targets[0] } : null, error: null }
        }
        return { data: targets.map((t) => ({ ...t })), error: null }
      }

      return { data: [], error: null }
    }

    const q = {
      select() { return q },
      insert(payload) { state.action = 'insert'; state.payload = payload; return q },
      update(payload) { state.action = 'update'; state.payload = payload; return q },
      eq(col, val) { state.filters.push({ op: 'eq', col, val }); return q },
      is(col, val) { state.filters.push({ op: 'is', col, val }); return q },
      gt(col, val) { state.filters.push({ op: 'gt', col, val }); return q },
      order() { return q },
      limit() { return q },
      single() { state.single = true; return execute() },
      maybeSingle() { state.maybeSingle = true; return execute() },
      then(resolve, reject) { return execute().then(resolve, reject) },
    }
    return q
  }

  const admin = {
    from: makeQuery,
    auth: {
      admin: {
        async updateUserById(uid, attrs) {
          authUpdates.push({ uid, attrs })
          return { data: { user: { id: uid } }, error: null }
        },
      },
    },
    storage: {
      from(bucketName) {
        const bucket = storageBuckets[bucketName]
        return {
          async upload(objectPath, bytes, options) {
            if (!bucket) return { data: null, error: { message: 'Missing bucket' } }
            bucket.set(objectPath, {
              bytes: new Uint8Array(bytes),
              contentType: options?.contentType || 'application/octet-stream',
            })
            return { data: { path: objectPath }, error: null }
          },
          async download(objectPath) {
            const entry = bucket?.get(objectPath)
            if (!entry) return { data: null, error: { message: 'Object not found' } }
            return { data: new Blob([entry.bytes], { type: entry.contentType }), error: null }
          },
          async remove(paths) {
            for (const p of paths) bucket?.delete(p)
            return { data: paths, error: null }
          },
        }
      },
    },
  }

  return { db, storageBuckets, authUpdates, revalidatedPaths, admin }
}

// ─── 1. Employee ID Natural Sorting Tests ──────────────────────────────────────

const sortLib = loadTsModule('src/lib/employees/sort.ts')

test('Employee ID sorting: natural ascending order preserves leading zeros and sorts prefixes & numbers properly', () => {
  const input = [
    { id: 'z1', employee_id: 'MCD-3599', name: 'Zara', created_at: '2026-11-20' },
    { id: 'a1', employee_id: 'MCD-1094', name: 'Anis', created_at: '2026-11-25' },
    { id: 'k1', employee_id: 'EMP-010', name: 'Kamal', created_at: '2026-11-01' },
    { id: 'b1', employee_id: 'ADMIN-001', name: 'Admin', created_at: '2026-11-10' },
    { id: 'e2', employee_id: 'EMP-002', name: 'Babul', created_at: '2026-11-15' },
    { id: 'e1', employee_id: 'EMP-001', name: 'Nadia', created_at: '2026-11-18' },
    { id: 'm9', employee_id: 'MCD-9', name: 'Rana', created_at: '2026-11-22' },
    { id: 'n2', employee_id: '002', name: 'NumTwo', created_at: '2026-11-12' },
    { id: 'n1', employee_id: '0010', name: 'NumTen', created_at: '2026-11-11' },
  ]

  const sorted = sortLib.sortEmployeesByEmployeeId(input)
  assert.deepEqual(
    Array.from(sorted, (r) => r.employee_id),
    [
      '002',
      '0010',
      'ADMIN-001',
      'EMP-001',
      'EMP-002',
      'EMP-010',
      'MCD-9',
      'MCD-1094',
      'MCD-3599',
    ]
  )
  // Leading zeros preserved untouched
  assert.equal(sorted[0].employee_id, '002')
  assert.equal(sorted[1].employee_id, '0010')
  assert.equal(sorted[2].employee_id, 'ADMIN-001')
  assert.equal(sorted[3].employee_id, 'EMP-001')
})

test('Employee ID sorting: applied before pagination across filtered and paginated pages', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    id: `uuid-${20 - i}`,
    employee_id: `EMP-${String(20 - i).padStart(3, '0')}`,
    name: `User ${20 - i}`,
  }))

  const sorted = sortLib.sortEmployeesByEmployeeId(rows)
  const page1 = sorted.slice(0, 15)
  const page2 = sorted.slice(15, 30)

  assert.equal(page1[0].employee_id, 'EMP-001')
  assert.equal(page1[14].employee_id, 'EMP-015')
  assert.equal(page2[0].employee_id, 'EMP-016')
  assert.equal(page2[4].employee_id, 'EMP-020')
})

// ─── 2. Employee Delete & Historical Integrity Tests ──────────────────────────

const ADMIN_ID = '11111111-1111-4111-8111-111111111111'
const TARGET_EMP_ID = '22222222-2222-4222-8222-222222222222'
const OTHER_SYS_ADMIN_ID = '33333333-3333-4333-8333-333333333333'

function buildEmployeeActions({
  actorId = ADMIN_ID,
  isSiteAdmin = true,
  permissions = ['admin.users.delete'],
  backend,
}) {
  const revokedUsers = []
  const actor = {
    id: actorId,
    isSiteAdmin,
    permissions,
    profile: { id: actorId, employee_id: 'ADMIN-001', name: 'Admin' },
  }

  const actions = loadTsModule('src/app/actions/employees.ts', {
    '@/lib/supabase/admin': { getAdminClient: () => backend.admin },
    '@/lib/auth': { requireActiveAccount: async () => actor },
    '@/lib/permissions': {
      requirePermission: async (_uid, key) => {
        if (!isSiteAdmin && !permissions.includes(key)) throw new Error('Unauthorized')
      },
      hasPermission: async (_uid, key) => isSiteAdmin || permissions.includes(key),
    },
    '@/lib/permissions/keys': loadTsModule('src/lib/permissions/keys.ts'),
    '@/lib/tokens': {
      createToken: async () => ({ tokenPlaintext: 'AAAA-BBBB', tokenId: 'tok-1' }),
      revealToken: async () => 'AAAA-BBBB',
      revokeUserTokens: async (uid) => {
        revokedUsers.push(uid)
        for (const t of backend.db.user_access_tokens) {
          if (t.user_id === uid && t.status === 'active') t.status = 'revoked'
        }
      },
    },
    '@/lib/audit': {
      createAuditLog: async (entry) => {
        backend.db.audit_logs.push({
          event_type: entry.eventType,
          actor_user_id: entry.actorUserId || null,
          target_user_id: entry.targetUserId || null,
          entity_type: entry.entityType || null,
          entity_id: entry.entityId || null,
          old_data: entry.oldData || null,
          new_data: entry.newData || null,
          metadata: entry.metadata || null,
        })
      },
    },
    '@/lib/validation/schemas': loadTsModule('src/lib/validation/schemas.ts', { zod: require('zod') }),
    '@/lib/profile-picture/validation': loadTsModule('src/lib/profile-picture/validation.ts'),
    'next/cache': {
      revalidatePath: (p) => backend.revalidatedPaths.push(p),
    },
  })

  return { actions, revokedUsers }
}

test('Employee Delete: authorized admin soft-deletes employee, bans auth, revokes tokens, cleans avatar, and preserves historical data', async () => {
  const backend = createMockBackend({
    initialProfiles: [
      {
        id: ADMIN_ID,
        employee_id: 'ADMIN-001',
        name: 'Site Admin',
        email: 'admin@example.com',
        role_id: 'role-admin',
        account_state: 'active',
        deleted_at: null,
        roles: { id: 'role-admin', name: 'Site Admin', is_system: true },
      },
      {
        id: TARGET_EMP_ID,
        employee_id: 'MCD-1094',
        name: 'Md. Jahid Hassan',
        email: 'mcd-1094@employees.invalid',
        role_id: 'role-op',
        account_state: 'active',
        avatar_path: `${TARGET_EMP_ID}/portrait.jpg`,
        avatar_thumbnail_path: `${TARGET_EMP_ID}/thumbnail-1.webp`,
        deleted_at: null,
        roles: { id: 'role-op', name: 'Floor Operator', is_system: false },
      },
    ],
    initialTokens: [
      { id: 'tok-active', user_id: TARGET_EMP_ID, status: 'active' },
    ],
    initialSheets: [
      { id: 'sheet-1', entry_date: '2026-11-10', floor_id: 'fl-c', category: 'RUNNING', created_by: TARGET_EMP_ID },
    ],
    initialTransactions: [
      { id: 'tx-1', transaction_date: '2026-11-10', floor_id: 'fl-c', transaction_type: 'RECEIVE', quantity: 50, created_by: TARGET_EMP_ID },
    ],
    initialAuditLogs: [
      { id: 'aud-1', actor_user_id: TARGET_EMP_ID, event_type: 'NEEDLE_DAILY_RECEIVE_SAVED' },
    ],
  })
  backend.storageBuckets['employee-avatars'].set(`${TARGET_EMP_ID}/portrait.jpg`, {
    bytes: createValidJpegBytes(),
    contentType: 'image/jpeg',
  })
  backend.storageBuckets['employee-avatars'].set(`${TARGET_EMP_ID}/thumbnail-1.webp`, {
    bytes: createValidWebpVp8xBytes(128, 128),
    contentType: 'image/webp',
  })

  const { actions, revokedUsers } = buildEmployeeActions({ backend })
  const res = await actions.deleteEmployeeAction(TARGET_EMP_ID)

  assert.equal(res.success, true)

  // Profile soft-deleted (row retained for FK integrity, disabled, avatar cleared)
  const deletedRow = backend.db.profiles.find((p) => p.id === TARGET_EMP_ID)
  assert.ok(deletedRow)
  assert.ok(deletedRow.deleted_at)
  assert.equal(deletedRow.deleted_by, ADMIN_ID)
  assert.equal(deletedRow.account_state, 'disabled')
  assert.equal(deletedRow.avatar_path, null)
  assert.equal(deletedRow.avatar_thumbnail_path, null)

  // Tokens revoked & Auth user banned + password randomized
  assert.deepEqual(revokedUsers, [TARGET_EMP_ID])
  assert.equal(backend.db.user_access_tokens[0].status, 'revoked')
  assert.equal(backend.authUpdates.length, 1)
  assert.equal(backend.authUpdates[0].uid, TARGET_EMP_ID)
  assert.equal(backend.authUpdates[0].attrs.ban_duration, '876000h')
  assert.ok(backend.authUpdates[0].attrs.password)

  // Stored original & thumbnail removed from bucket
  assert.equal(backend.storageBuckets['employee-avatars'].has(`${TARGET_EMP_ID}/portrait.jpg`), false)
  assert.equal(backend.storageBuckets['employee-avatars'].has(`${TARGET_EMP_ID}/thumbnail-1.webp`), false)

  // Historical sheets, needle transactions, and audit logs remain intact and still reference TARGET_EMP_ID
  assert.equal(backend.db.needle_daily_sheets[0].created_by, TARGET_EMP_ID)
  assert.equal(backend.db.needle_running_transactions[0].created_by, TARGET_EMP_ID)
  assert.equal(backend.db.needle_running_transactions[0].quantity, 50)
  assert.equal(backend.db.audit_logs[0].actor_user_id, TARGET_EMP_ID)
  assert.ok(
    backend.db.audit_logs.some(
      (l) => l.event_type === 'USER_DELETED' && l.target_user_id === TARGET_EMP_ID
    )
  )
})

test('Employee Delete: blocks unauthorized users, self-deletion, and protected system accounts', async () => {
  const backend = createMockBackend({
    initialProfiles: [
      {
        id: ADMIN_ID,
        employee_id: 'ADMIN-001',
        name: 'Primary Admin',
        email: 'admin@example.com',
        role_id: 'role-admin',
        account_state: 'active',
        deleted_at: null,
        roles: { id: 'role-admin', name: 'Site Admin', is_system: true },
      },
      {
        id: OTHER_SYS_ADMIN_ID,
        employee_id: 'ADMIN-002',
        name: 'Secondary System Admin',
        email: 'admin2@example.com',
        role_id: 'role-admin',
        account_state: 'active',
        deleted_at: null,
        roles: { id: 'role-admin', name: 'Site Admin', is_system: true },
      },
      {
        id: TARGET_EMP_ID,
        employee_id: 'MCD-1094',
        name: 'Operator',
        email: 'op@example.com',
        role_id: 'role-op',
        account_state: 'active',
        deleted_at: null,
        roles: { id: 'role-op', name: 'Floor Operator', is_system: false },
      },
    ],
  })

  // 1. Unauthorized non-admin user
  const unauth = buildEmployeeActions({
    actorId: TARGET_EMP_ID,
    isSiteAdmin: false,
    permissions: ['admin.users.view', 'admin.users.edit'],
    backend,
  })
  const unauthRes = await unauth.actions.deleteEmployeeAction(TARGET_EMP_ID)
  assert.equal(unauthRes.success, false)
  assert.match(unauthRes.error, /Unauthorized/)

  // 2. Self-deletion attempt
  const adminSetup = buildEmployeeActions({ actorId: ADMIN_ID, isSiteAdmin: true, backend })
  const selfRes = await adminSetup.actions.deleteEmployeeAction(ADMIN_ID)
  assert.equal(selfRes.success, false)
  assert.match(selfRes.error, /cannot delete your own/i)

  // 3. Protected system account deletion attempt
  const sysRes = await adminSetup.actions.deleteEmployeeAction(OTHER_SYS_ADMIN_ID)
  assert.equal(sysRes.success, false)
  assert.match(sysRes.error, /Protected system accounts/i)

  // Ensure none of the rows were modified
  assert.equal(backend.db.profiles.every((p) => p.deleted_at === null), true)
})

test('Deleted Employee Auth Prevention: deleted account cannot sign in, activate, or recover password', async () => {
  const schemas = loadTsModule('src/lib/validation/schemas.ts', { zod: require('zod') })
  const auditLogs = []
  let signInCalled = false

  const authActions = loadTsModule('src/app/actions/auth.ts', {
    '@/lib/supabase/server': {
      createClient: async () => ({
        auth: {
          signInWithPassword: async () => {
            signInCalled = true
            return { data: { user: null }, error: { message: 'nope' } }
          },
        },
      }),
    },
    '@/lib/supabase/admin': {
      getAdminClient: () => ({
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: TARGET_EMP_ID, account_state: 'disabled', deleted_at: '2026-11-25T10:00:00Z' },
              }),
            }),
          }),
        }),
      }),
    },
    '@/lib/auth': {
      resolveEmployeeId: async () => ({
        id: TARGET_EMP_ID,
        email: 'mcd-1094@employees.invalid',
        accountState: 'disabled',
        isDeleted: true,
      }),
      updateLastLogin: async () => {},
    },
    '@/lib/tokens': {
      verifyToken: async () => ({ valid: true, tokenId: 'tok-1' }),
      consumeToken: async () => {},
      revokeUserTokens: async () => {},
    },
    '@/lib/audit': {
      createAuditLog: async (e) => auditLogs.push(e),
    },
    '@/lib/validation/schemas': schemas,
    'next/navigation': { redirect: () => {} },
  })

  const loginFields = new FormData()
  loginFields.set('employeeId', 'MCD-1094')
  loginFields.set('password', 'ValidPassword123')
  const loginRes = await authActions.loginAction(null, loginFields)
  assert.equal(loginRes.success, false)
  assert.match(loginRes.error, /deleted/i)
  assert.equal(signInCalled, false)
  assert.equal(auditLogs[0].metadata.reason, 'account_deleted')

  const tokenFields = new FormData()
  tokenFields.set('employeeId', 'MCD-1094')
  tokenFields.set('token', 'ABCD-EFGH')
  const actRes = await authActions.verifyActivationTokenAction(tokenFields)
  assert.equal(actRes.success, false)
  assert.match(actRes.error, /deleted/i)

  const recRes = await authActions.verifyRecoveryTokenAction(tokenFields)
  assert.equal(recRes.success, false)
  assert.match(recRes.error, /deleted/i)

  const pwdFields = new FormData()
  pwdFields.set('password', 'NewPassword123')
  pwdFields.set('confirmPassword', 'NewPassword123')
  const completeActRes = await authActions.completeActivationAction(TARGET_EMP_ID, 'tok-1', pwdFields)
  assert.equal(completeActRes.success, false)
  assert.match(completeActRes.error, /deleted/i)
})

// ─── 3. Profile Picture Validation & API Route Tests ──────────────────────────

const avatarValidation = loadTsModule('src/lib/profile-picture/validation.ts')

test('Profile Picture Validation: accepts valid JPG/PNG/WebP <= 20 MB and rejects > 20 MB, invalid types, and spoofed files', () => {
  // Valid formats <= 20 MB
  assert.equal(avatarValidation.inspectAndValidateImageBuffer(createValidPngBytes(350, 450), 'image/png').valid, true)
  assert.equal(avatarValidation.inspectAndValidateImageBuffer(createValidJpegBytes(350, 450), 'image/jpeg').valid, true)
  assert.equal(avatarValidation.inspectAndValidateImageBuffer(createValidWebpVp8xBytes(350, 450), 'image/webp').valid, true)

  // Metadata size check: exact 20 MB accepted, 20 MB + 1 byte rejected
  assert.equal(avatarValidation.validateAvatarFileMetadata({ name: 'a.jpg', type: 'image/jpeg', size: 20 * 1024 * 1024 }).valid, true)
  const tooBigMeta = avatarValidation.validateAvatarFileMetadata({ name: 'a.jpg', type: 'image/jpeg', size: 20 * 1024 * 1024 + 1 })
  assert.equal(tooBigMeta.valid, false)
  assert.match(tooBigMeta.error, /20 MB/)

  // Oversized buffer rejected by binary validator too
  const oversizedBuf = new Uint8Array(20 * 1024 * 1024 + 1)
  assert.equal(avatarValidation.inspectAndValidateImageBuffer(oversizedBuf, 'image/png').valid, false)

  // Invalid format rejected
  const badExt = avatarValidation.validateAvatarFileMetadata({ name: 'doc.pdf', type: 'application/pdf', size: 1024 })
  assert.equal(badExt.valid, false)

  // Spoofed plain text masquerading as JPEG rejected
  const spoofed = new Uint8Array(Buffer.from('not really a jpeg image at all'))
  const spoofCheck = avatarValidation.inspectAndValidateImageBuffer(spoofed, 'image/jpeg')
  assert.equal(spoofCheck.valid, false)

  // PNG bytes claiming to be JPEG rejected
  const mismatchCheck = avatarValidation.inspectAndValidateImageBuffer(createValidPngBytes(), 'image/jpeg')
  assert.equal(mismatchCheck.valid, false)
})

function buildAvatarRoute({ actorId = TARGET_EMP_ID, isSiteAdmin = false, permissions = ['profile.view'], backend }) {
  const actor = {
    id: actorId,
    isSiteAdmin,
    permissions,
    profile: { id: actorId, employee_id: 'MCD-1094', name: 'Operator', account_state: 'active', deleted_at: null },
  }

  class MockNextResponse extends Response {
    static json(body, init = {}) {
      return new Response(JSON.stringify(body), {
        status: init.status || 200,
        headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
      })
    }
  }

  return loadTsModule('src/app/api/employees/[id]/avatar/route.ts', {
    'next/server': {
      NextResponse: MockNextResponse,
    },
    'next/cache': {
      revalidatePath: (p) => backend.revalidatedPaths.push(p),
    },
    '@/lib/auth': {
      getActiveApiActor: async () => (actorId ? actor : null),
    },
    '@/lib/permissions': {
      hasPermission: async (_uid, key) => isSiteAdmin || permissions.includes(key),
    },
    '@/lib/permissions/keys': loadTsModule('src/lib/permissions/keys.ts'),
    '@/lib/supabase/admin': {
      getAdminClient: () => backend.admin,
    },
    '@/lib/audit': {
      createAuditLog: async (entry) =>
        backend.db.audit_logs.push({
          event_type: entry.eventType,
          actor_user_id: entry.actorUserId || null,
          target_user_id: entry.targetUserId || null,
          metadata: entry.metadata || null,
        }),
    },
    '@/lib/profile-picture/validation': avatarValidation,
  })
}

test('Profile Picture API: upload, replace (removes obsolete image), GET persistence, remove, and authorization enforcement', async () => {
  const backend = createMockBackend({
    initialProfiles: [
      { id: TARGET_EMP_ID, employee_id: 'MCD-1094', name: 'Operator A', avatar_path: null, deleted_at: null },
      { id: ADMIN_ID, employee_id: 'ADMIN-001', name: 'Site Admin', avatar_path: null, deleted_at: null },
    ],
  })

  // 1. Self upload succeeds
  const selfRoute = buildAvatarRoute({ actorId: TARGET_EMP_ID, isSiteAdmin: false, permissions: ['profile.view'], backend })
  const uploadForm1 = new FormData()
  uploadForm1.set('file', new File([createValidPngBytes(350, 450)], 'portrait.png', { type: 'image/png' }))
  const postRes1 = await selfRoute.POST(
    new Request('http://localhost/api/employees/x/avatar', { method: 'POST', body: uploadForm1 }),
    { params: Promise.resolve({ id: TARGET_EMP_ID }) }
  )
  assert.equal(postRes1.status, 200)
  const json1 = await postRes1.json()
  assert.equal(json1.success, true)
  const firstPath = json1.data.avatarPath
  assert.ok(firstPath.startsWith(`${TARGET_EMP_ID}/`))
  assert.equal(backend.storageBuckets['employee-avatars'].has(firstPath), true)
  assert.equal(backend.db.profiles[0].avatar_path, firstPath)

  // 2. GET persists across refreshes / devices and sets security + immutable cache headers
  const fileName1 = firstPath.split('/').pop()
  const getRes = await selfRoute.GET(
    { nextUrl: new URL(`http://localhost/api/employees/${TARGET_EMP_ID}/avatar?v=${fileName1}`) },
    { params: Promise.resolve({ id: TARGET_EMP_ID }) }
  )
  assert.equal(getRes.status, 200)
  assert.equal(getRes.headers.get('Content-Type'), 'image/png')
  assert.equal(getRes.headers.get('X-Content-Type-Options'), 'nosniff')
  assert.match(getRes.headers.get('Cache-Control'), /immutable/)

  // 3. Replace removes obsolete image safely
  const uploadForm2 = new FormData()
  uploadForm2.set('file', new File([createValidJpegBytes(350, 450)], 'new.jpg', { type: 'image/jpeg' }))
  const postRes2 = await selfRoute.POST(
    new Request('http://localhost/api/employees/x/avatar', { method: 'POST', body: uploadForm2 }),
    { params: Promise.resolve({ id: TARGET_EMP_ID }) }
  )
  assert.equal(postRes2.status, 200)
  const json2 = await postRes2.json()
  const secondPath = json2.data.avatarPath
  assert.notEqual(secondPath, firstPath)
  assert.equal(backend.storageBuckets['employee-avatars'].has(firstPath), false)
  assert.equal(backend.storageBuckets['employee-avatars'].has(secondPath), true)

  // 4. Non-admin employee CANNOT modify another employee's picture (403)
  const forbiddenForm = new FormData()
  forbiddenForm.set('file', new File([createValidPngBytes()], 'hack.png', { type: 'image/png' }))
  const forbiddenRes = await selfRoute.POST(
    new Request('http://localhost/api/employees/x/avatar', { method: 'POST', body: forbiddenForm }),
    { params: Promise.resolve({ id: ADMIN_ID }) }
  )
  assert.equal(forbiddenRes.status, 403)

  // 5. Authorized admin WITH admin.users.edit can remove another employee's picture
  const adminRoute = buildAvatarRoute({
    actorId: ADMIN_ID,
    isSiteAdmin: false,
    permissions: ['admin.users.view', 'admin.users.edit'],
    backend,
  })
  const delRes = await adminRoute.DELETE(
    new Request('http://localhost/api/employees/x/avatar', { method: 'DELETE' }),
    { params: Promise.resolve({ id: TARGET_EMP_ID }) }
  )
  assert.equal(delRes.status, 200)
  assert.equal(backend.db.profiles[0].avatar_path, null)
  assert.equal(backend.storageBuckets['employee-avatars'].has(secondPath), false)

  // 6. Unauthenticated request rejected (401)
  const unauthRoute = buildAvatarRoute({ actorId: null, backend })
  const unauthGet = await unauthRoute.GET(
    { nextUrl: new URL(`http://localhost/api/employees/${TARGET_EMP_ID}/avatar`) },
    { params: Promise.resolve({ id: TARGET_EMP_ID }) }
  )
  assert.equal(unauthGet.status, 401)
})

// ─── 4. UI Isolation & Component Contracts ────────────────────────────────────

test('UI Isolation: profile pictures are NOT loaded on unrelated pages and delete modal displays Name + Employee ID', () => {
  const headerSrc = fs.readFileSync(path.join(__dirname, '..', 'src/components/layout/header.tsx'), 'utf8')
  const sidebarSrc = fs.readFileSync(path.join(__dirname, '..', 'src/components/layout/sidebar.tsx'), 'utf8')
  const tableSrc = fs.readFileSync(path.join(__dirname, '..', 'src/components/admin/employee-table.tsx'), 'utf8')
  const profileSrc = fs.readFileSync(path.join(__dirname, '..', 'src/app/(protected)/profile/_components/profile-client.tsx'), 'utf8')
  const detailSrc = fs.readFileSync(path.join(__dirname, '..', 'src/app/(protected)/administration/employees/[id]/_components/employee-detail-client.tsx'), 'utf8')

  assert.equal(headerSrc.includes('ProfilePictureManager'), false)
  assert.equal(sidebarSrc.includes('ProfilePictureManager'), false)
  assert.equal(sidebarSrc.includes('/avatar'), false)
  assert.equal(tableSrc.includes('ProfilePictureManager'), false)
  assert.equal(tableSrc.includes('/avatar'), false)

  assert.equal(profileSrc.includes('ProfilePictureManager'), true)
  assert.equal(detailSrc.includes('ProfilePictureManager'), true)

  // Confirm delete dialog displays both employee name and employee ID
  assert.equal(tableSrc.includes('deleteModalEmployee.name'), true)
  assert.equal(tableSrc.includes('deleteModalEmployee.employee_id'), true)
  assert.equal(tableSrc.includes('sortEmployeesByEmployeeId'), true)
})

test('Header Avatar: displays logged-in thumbnail only with circular fit, fallback, and live update sync', () => {
  const headerSrc = fs.readFileSync(path.join(__dirname, '..', 'src/components/layout/header.tsx'), 'utf8')
  const managerSrc = fs.readFileSync(path.join(__dirname, '..', 'src/components/profile/profile-picture-manager.tsx'), 'utf8')

  // Uses lightweight thumbnail URL & user.profile.avatar_thumbnail_path ONLY (never original high-res)
  assert.equal(headerSrc.includes('user.profile.avatar_thumbnail_path'), true)
  assert.equal(headerSrc.includes('buildAvatarThumbnailUrl(user.id, thumbnailPath)'), true)
  assert.equal(headerSrc.includes('buildAvatarUrl('), false)
  assert.equal(
    avatarValidation.buildAvatarThumbnailUrl(TARGET_EMP_ID, `${TARGET_EMP_ID}/thumbnail-1.webp`),
    `/api/employees/${TARGET_EMP_ID}/avatar?variant=thumbnail&v=thumbnail-1.webp`
  )
  assert.equal(avatarValidation.buildAvatarThumbnailUrl(TARGET_EMP_ID, null), null)

  // Preserves circular w-8 h-8 avatar, object-cover fitting, and letter fallback on null or onError
  assert.equal(headerSrc.includes('w-8 h-8 rounded-full'), true)
  assert.equal(headerSrc.includes('object-cover'), true)
  assert.equal(headerSrc.includes('onError={() => setImgLoadFailed(true)}'), true)
  assert.equal(headerSrc.includes('user.profile.name.charAt(0).toUpperCase()'), true)

  // Live update event synchronization between ProfilePictureManager and Header
  assert.equal(headerSrc.includes('EMPLOYEE_AVATAR_UPDATED_EVENT'), true)
  assert.equal(managerSrc.includes('EMPLOYEE_AVATAR_UPDATED_EVENT'), true)
})
