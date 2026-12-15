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
      const withExt = fs.existsSync(resolved + '.ts')
        ? rel + '.ts'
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

function createValidPngBytes(width = 350, height = 450) {
  const buf = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0)
  buf.writeUInt32BE(13, 8)
  buf.write('IHDR', 12, 4, 'ascii')
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  buf[24] = 8
  buf[25] = 6
  return new Uint8Array(buf)
}

function createValidWebpVp8xBytes(width = 128, height = 128) {
  const buf = Buffer.alloc(32)
  buf.write('RIFF', 0, 4, 'ascii')
  buf.writeUInt32LE(24, 4)
  buf.write('WEBP', 8, 4, 'ascii')
  buf.write('VP8X', 12, 4, 'ascii')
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

function createDualImageBackend({
  initialProfiles = [],
  failRemoveOnPaths = new Set(),
  failDbOnCommit = false,
} = {}) {
  const db = {
    profiles: initialProfiles.map((p) => ({ ...p })),
    audit_logs: [],
    user_access_tokens: [],
  }
  const bucketObjects = new Map()
  const revalidatedPaths = []
  let updatedBucketLimit = 1048576

  const applyFilters = (rows, filters) =>
    rows.filter((row) =>
      filters.every((f) => {
        if (f.op === 'eq') return row[f.col] === f.val
        if (f.op === 'is') return f.val === null ? row[f.col] == null : row[f.col] === f.val
        return true
      })
    )

  const makeQuery = (table) => {
    const state = { action: 'select', payload: null, filters: [], maybeSingle: false }
    const execute = async () => {
      const store = db[table]
      if (!store) return { data: null, error: { code: '42P01', message: 'Missing table' } }
      if (state.action === 'select') {
        const matched = applyFilters(store, state.filters).map((r) => ({ ...r }))
        if (state.maybeSingle) return { data: matched[0] || null, error: null }
        return { data: matched, error: null }
      }
      if (state.action === 'insert') {
        const rows = Array.isArray(state.payload) ? state.payload : [state.payload]
        for (const r of rows) store.push({ ...r })
        return { data: rows[0], error: null }
      }
      if (state.action === 'update') {
        if (failDbOnCommit) {
          return { data: null, error: { message: 'Simulated database commit failure' } }
        }
        const matched = applyFilters(store, state.filters)
        for (const row of matched) Object.assign(row, state.payload)
        return { data: matched[0] ? { ...matched[0] } : null, error: null }
      }
      return { data: [], error: null }
    }
    const q = {
      select() { return q },
      insert(p) { state.action = 'insert'; state.payload = p; return q },
      update(p) { state.action = 'update'; state.payload = p; return q },
      eq(col, val) { state.filters.push({ op: 'eq', col, val }); return q },
      is(col, val) { state.filters.push({ op: 'is', col, val }); return q },
      maybeSingle() { state.maybeSingle = true; return execute() },
      then(res, rej) { return execute().then(res, rej) },
    }
    return q
  }

  const admin = {
    from: makeQuery,
    auth: { admin: { async updateUserById() { return { data: {}, error: null } } } },
    storage: {
      async getBucket() {
        return { data: { file_size_limit: updatedBucketLimit }, error: null }
      },
      async updateBucket(_id, opts) {
        updatedBucketLimit = opts.fileSizeLimit
        return { data: {}, error: null }
      },
      from() {
        return {
          async createSignedUploadUrl(objPath) {
            return {
              data: {
                path: objPath,
                token: `tok-${objPath}`,
                signedUrl: `https://storage.local/upload/${objPath}?token=tok-${objPath}`,
              },
              error: null,
            }
          },
          async upload(objPath, bytes, options) {
            bucketObjects.set(objPath, {
              bytes: new Uint8Array(bytes),
              contentType: options?.contentType || 'application/octet-stream',
              created_at: new Date().toISOString(),
            })
            return { data: { path: objPath }, error: null }
          },
          async download(objPath) {
            const item = bucketObjects.get(objPath)
            if (!item) return { data: null, error: { message: 'Not found' } }
            return { data: new Blob([item.bytes], { type: item.contentType }), error: null }
          },
          async list(folder) {
            const list = []
            for (const [k, v] of bucketObjects.entries()) {
              if (k.startsWith(`${folder}/`)) {
                list.push({
                  name: k.slice(folder.length + 1),
                  created_at: v.created_at,
                  updated_at: v.created_at,
                })
              }
            }
            return { data: list, error: null }
          },
          async remove(paths) {
            for (const p of paths) {
              if (failRemoveOnPaths.has(p)) {
                return { data: null, error: { message: `Simulated delete error on ${p}` } }
              }
            }
            for (const p of paths) bucketObjects.delete(p)
            return { data: paths, error: null }
          },
        }
      },
    },
  }

  return {
    db,
    bucketObjects,
    revalidatedPaths,
    admin,
    getBucketLimit: () => updatedBucketLimit,
  }
}

const EMP_ID = '22222222-2222-4222-8222-222222222222'
const validation = loadTsModule('src/lib/profile-picture/validation.ts')

function loadRoute(backend, opts = {}) {
  class MockNextResponse extends Response {
    static json(body, init = {}) {
      return new Response(JSON.stringify(body), {
        status: init.status || 200,
        headers: { 'Content-Type': 'application/json', ...(init.headers || {}) },
      })
    }
  }
  const actor = {
    id: opts.actorId || EMP_ID,
    isSiteAdmin: Boolean(opts.isSiteAdmin),
    permissions: opts.permissions || ['profile.view'],
    profile: {
      id: opts.actorId || EMP_ID,
      employee_id: 'MCD-0100',
      name: 'Emp',
      account_state: 'active',
      deleted_at: null,
    },
  }
  return loadTsModule('src/app/api/employees/[id]/avatar/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    'next/cache': { revalidatePath: (p) => backend.revalidatedPaths.push(p) },
    '@/lib/auth': { getActiveApiActor: async () => actor },
    '@/lib/permissions': { hasPermission: async (_uid, k) => actor.isSiteAdmin || actor.permissions.includes(k) },
    '@/lib/permissions/keys': loadTsModule('src/lib/permissions/keys.ts'),
    '@/lib/supabase/admin': { getAdminClient: () => backend.admin },
    '@/lib/audit': { createAuditLog: async (entry) => backend.db.audit_logs.push(entry) },
    '@/lib/profile-picture/validation': validation,
  })
}

test('Validation & Crop Geometry: enforces 20 MB limit, 50 KB 128x128 thumbnail rules, and full-res crop preservation', () => {
  // Valid 128x128 WebP thumbnail <= 50 KB
  const validThumb = createValidWebpVp8xBytes(128, 128)
  assert.equal(
    validation.inspectAndValidateImageBuffer(validThumb, 'image/webp', {
      maxBytes: validation.MAX_THUMBNAIL_BYTES,
      exactWidth: 128,
      exactHeight: 128,
    }).valid,
    true
  )

  // Reject wrong thumbnail resolution (e.g. 256x256)
  const badResThumb = createValidWebpVp8xBytes(256, 256)
  assert.equal(
    validation.inspectAndValidateImageBuffer(badResThumb, 'image/webp', {
      maxBytes: validation.MAX_THUMBNAIL_BYTES,
      exactWidth: 128,
      exactHeight: 128,
    }).valid,
    false
  )

  // Reject thumbnail > 50 KB
  const hugeThumb = validation.validateThumbnailFileMetadata({
    name: 't.webp',
    type: 'image/webp',
    size: 50 * 1024 + 1,
  })
  assert.equal(hugeThumb.valid, false)

  // Crop boxes preserve native full resolution on high-res portrait without fixed 525x675 downscale
  const boxes = validation.computePortraitCropBoxes({
    naturalWidth: 3500,
    naturalHeight: 4500,
    cropFrameWidth: 245,
    cropFrameHeight: 315,
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
  })
  assert.equal(boxes.outputWidth, 3500)
  assert.equal(boxes.outputHeight, 4500)
  assert.equal(boxes.thumbSize, 3500)
})

test('Signed direct upload lifecycle: prepare (20 MB), commit dual files, replace cleanup, abort, and failure recovery', async () => {
  const backend = createDualImageBackend({
    initialProfiles: [
      {
        id: EMP_ID,
        employee_id: 'MCD-0100',
        name: 'Test Employee',
        avatar_path: null,
        avatar_thumbnail_path: null,
        deleted_at: null,
        account_state: 'active',
        updated_at: '2026-12-14T00:00:00.000Z',
      },
    ],
  })
  const route = loadRoute(backend)

  // 1. Prepare 18 MB original + 18 KB thumbnail -> succeeds & syncs bucket cap to 20 MB
  const prepRes = await route.POST(
    new Request('http://localhost/api/employees/x/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'prepare',
        original: { name: 'highres.png', type: 'image/png', size: 18 * 1024 * 1024 },
        thumbnail: { name: 'thumb.webp', type: 'image/webp', size: 18 * 1024 },
      }),
    }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(prepRes.status, 200)
  const prepJson = await prepRes.json()
  assert.equal(backend.getBucketLimit(), 20 * 1024 * 1024)
  const orig1 = prepJson.data.originalPath
  const thumb1 = prepJson.data.thumbnailPath
  assert.match(orig1, new RegExp(`^${EMP_ID}/original-.*\\.png$`))
  assert.match(thumb1, new RegExp(`^${EMP_ID}/thumbnail-.*\\.webp$`))

  // Simulate direct-to-storage upload of both files
  await backend.admin.storage.from().upload(orig1, createValidPngBytes(2800, 3600), { contentType: 'image/png' })
  await backend.admin.storage.from().upload(thumb1, createValidWebpVp8xBytes(128, 128), { contentType: 'image/webp' })

  // 2. Commit verifies & stores both references cleanly
  const commitRes = await route.POST(
    new Request('http://localhost/api/employees/x/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'commit', originalPath: orig1, thumbnailPath: thumb1 }),
    }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(commitRes.status, 200)
  assert.equal(backend.db.profiles[0].avatar_path, orig1)
  assert.equal(backend.db.profiles[0].avatar_thumbnail_path, thumb1)

  // 3. GET serves distinct original vs thumbnail variants cleanly
  const getOrig = await route.GET(
    { nextUrl: new URL(`http://localhost/api/employees/${EMP_ID}/avatar?v=${orig1.split('/').pop()}`) },
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  const getThumb = await route.GET(
    {
      nextUrl: new URL(
        `http://localhost/api/employees/${EMP_ID}/avatar?variant=thumbnail&v=${thumb1.split('/').pop()}`
      ),
    },
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(getOrig.status, 200)
  assert.equal(getOrig.headers.get('Content-Type'), 'image/png')
  assert.equal(getThumb.status, 200)
  assert.equal(getThumb.headers.get('Content-Type'), 'image/webp')

  // 4. Reject > 20 MB on prepare (413)
  const tooBigRes = await route.POST(
    new Request('http://localhost/api/employees/x/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'prepare',
        original: { name: 'giant.png', type: 'image/png', size: 20 * 1024 * 1024 + 10 },
        thumbnail: { name: 'thumb.webp', type: 'image/webp', size: 12 * 1024 },
      }),
    }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(tooBigRes.status, 413)

  // 5. Replacement fails on invalid thumbnail -> cleans BOTH bad staged objects & preserves orig1 + thumb1!
  const badOrig = `${EMP_ID}/original-bad.png`
  const badThumb = `${EMP_ID}/thumbnail-bad.webp`
  await backend.admin.storage.from().upload(badOrig, createValidPngBytes(1400, 1800), { contentType: 'image/png' })
  await backend.admin.storage.from().upload(badThumb, createValidWebpVp8xBytes(64, 64), { contentType: 'image/webp' })

  const badCommitRes = await route.POST(
    new Request('http://localhost/api/employees/x/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'commit', originalPath: badOrig, thumbnailPath: badThumb }),
    }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(badCommitRes.status, 400)
  assert.equal(backend.bucketObjects.has(badOrig), false)
  assert.equal(backend.bucketObjects.has(badThumb), false)
  assert.equal(backend.bucketObjects.has(orig1), true)
  assert.equal(backend.bucketObjects.has(thumb1), true)

  // 6. Successful replacement saves new pair AND removes BOTH old original and old thumbnail
  const orig2 = `${EMP_ID}/original-v2.png`
  const thumb2 = `${EMP_ID}/thumbnail-v2.webp`
  await backend.admin.storage.from().upload(orig2, createValidPngBytes(2100, 2700), { contentType: 'image/png' })
  await backend.admin.storage.from().upload(thumb2, createValidWebpVp8xBytes(128, 128), { contentType: 'image/webp' })

  const commit2Res = await route.POST(
    new Request('http://localhost/api/employees/x/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'commit', originalPath: orig2, thumbnailPath: thumb2 }),
    }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(commit2Res.status, 200)
  assert.equal(backend.db.profiles[0].avatar_path, orig2)
  assert.equal(backend.db.profiles[0].avatar_thumbnail_path, thumb2)
  assert.equal(backend.bucketObjects.has(orig1), false)
  assert.equal(backend.bucketObjects.has(thumb1), false)
  assert.equal(backend.bucketObjects.has(orig2), true)
  assert.equal(backend.bucketObjects.has(thumb2), true)

  // 7. Abort preserves committed files while deleting failed staging object
  const abortedPath = `${EMP_ID}/original-aborted.png`
  await backend.admin.storage.from().upload(abortedPath, createValidPngBytes(), { contentType: 'image/png' })
  const abortRes = await route.POST(
    new Request('http://localhost/api/employees/x/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'abort', paths: [abortedPath, orig2, thumb2] }),
    }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(abortRes.status, 200)
  assert.equal(backend.bucketObjects.has(abortedPath), false)
  assert.equal(backend.bucketObjects.has(orig2), true)
  assert.equal(backend.bucketObjects.has(thumb2), true)

  // 8. DELETE removes BOTH original & thumbnail & clears DB
  const delRes = await route.DELETE(
    new Request('http://localhost/api/employees/x/avatar', { method: 'DELETE' }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(delRes.status, 200)
  assert.equal(backend.db.profiles[0].avatar_path, null)
  assert.equal(backend.db.profiles[0].avatar_thumbnail_path, null)
  assert.equal(backend.bucketObjects.has(orig2), false)
  assert.equal(backend.bucketObjects.has(thumb2), false)
})

test('DB commit failure, legacy fallback (no high-res header download), controlled backfill, and storage cleanup error logging', async () => {
  // 1. DB commit failure cleans staging objects & preserves previous picture pair
  const dbFailBackend = createDualImageBackend({
    initialProfiles: [
      {
        id: EMP_ID,
        employee_id: 'MCD-0100',
        name: 'Emp',
        avatar_path: `${EMP_ID}/original-old.png`,
        avatar_thumbnail_path: `${EMP_ID}/thumbnail-old.webp`,
        deleted_at: null,
        account_state: 'active',
        updated_at: '2026-12-14T00:00:00.000Z',
      },
    ],
    failDbOnCommit: true,
  })
  const origOld = `${EMP_ID}/original-old.png`
  const thumbOld = `${EMP_ID}/thumbnail-old.webp`
  const origNew = `${EMP_ID}/original-new.png`
  const thumbNew = `${EMP_ID}/thumbnail-new.webp`
  await dbFailBackend.admin.storage.from().upload(origOld, createValidPngBytes(), { contentType: 'image/png' })
  await dbFailBackend.admin.storage.from().upload(thumbOld, createValidWebpVp8xBytes(128, 128), { contentType: 'image/webp' })
  await dbFailBackend.admin.storage.from().upload(origNew, createValidPngBytes(), { contentType: 'image/png' })
  await dbFailBackend.admin.storage.from().upload(thumbNew, createValidWebpVp8xBytes(128, 128), { contentType: 'image/webp' })

  const dbFailRoute = loadRoute(dbFailBackend)
  const failCommitRes = await dbFailRoute.POST(
    new Request('http://localhost/api/employees/x/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'commit', originalPath: origNew, thumbnailPath: thumbNew }),
    }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(failCommitRes.status, 500)
  assert.equal(dbFailBackend.bucketObjects.has(origNew), false)
  assert.equal(dbFailBackend.bucketObjects.has(thumbNew), false)
  assert.equal(dbFailBackend.bucketObjects.has(origOld), true)
  assert.equal(dbFailBackend.bucketObjects.has(thumbOld), true)

  // 2. Legacy employee with avatar_path only -> thumbnail endpoint MUST return 404 (never original high-res),
  //    then controlled backfill generates & commits ONLY thumbnail once
  const legacyOrig = `${EMP_ID}/legacy-portrait.png`
  const legacyBackend = createDualImageBackend({
    initialProfiles: [
      {
        id: EMP_ID,
        employee_id: 'MCD-0100',
        name: 'Legacy Emp',
        avatar_path: legacyOrig,
        avatar_thumbnail_path: null,
        deleted_at: null,
        account_state: 'active',
        updated_at: '2026-12-14T00:00:00.000Z',
      },
    ],
    failRemoveOnPaths: new Set([`${EMP_ID}/stub-fail.png`]),
  })
  await legacyBackend.admin.storage.from().upload(legacyOrig, createValidPngBytes(1400, 1800), { contentType: 'image/png' })

  const legacyRoute = loadRoute(legacyBackend)
  const missingThumbGet = await legacyRoute.GET(
    { nextUrl: new URL(`http://localhost/api/employees/${EMP_ID}/avatar?variant=thumbnail`) },
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(missingThumbGet.status, 404)

  const backfilledThumb = `${EMP_ID}/thumbnail-backfill.webp`
  await legacyBackend.admin.storage.from().upload(backfilledThumb, createValidWebpVp8xBytes(128, 128), { contentType: 'image/webp' })

  const backfillCommit = await legacyRoute.POST(
    new Request('http://localhost/api/employees/x/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'commit-thumbnail',
        expectedAvatarPath: legacyOrig,
        thumbnailPath: backfilledThumb,
      }),
    }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(backfillCommit.status, 200)
  assert.equal(legacyBackend.db.profiles[0].avatar_path, legacyOrig)
  assert.equal(legacyBackend.db.profiles[0].avatar_thumbnail_path, backfilledThumb)

  // Duplicate backfill execution safely rejects with 409 without touching DB
  const dupBackfill = await legacyRoute.POST(
    new Request('http://localhost/api/employees/x/avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'commit-thumbnail',
        expectedAvatarPath: legacyOrig,
        thumbnailPath: backfilledThumb,
      }),
    }),
    { params: Promise.resolve({ id: EMP_ID }) }
  )
  assert.equal(dupBackfill.status, 409)

  // 3. Storage deletion failure is logged via audit trail (not silently ignored)
  const cleanupMod = loadTsModule('src/lib/profile-picture/storage-cleanup.ts', {
    '@/lib/profile-picture/validation': validation,
  })
  const auditLogs = []
  const cleanupRes = await cleanupMod.cleanupEmployeeAvatarObjects({
    admin: legacyBackend.admin,
    userId: EMP_ID,
    explicitPaths: [`${EMP_ID}/stub-fail.png`],
    keepPaths: [legacyOrig, backfilledThumb],
    actorUserId: EMP_ID,
    auditLogger: async (entry) => auditLogs.push(entry),
  })
  assert.equal(cleanupRes.failed.length, 1)
  assert.equal(auditLogs.length, 1)
  assert.equal(auditLogs[0].metadata.cleanup_status, 'failed_retry_pending')
})

test('Organogram and Header image source isolation', () => {
  const organogramHierarchySrc = fs.readFileSync(
    path.join(__dirname, '..', 'src/lib/organogram/hierarchy.ts'),
    'utf8'
  )
  const organogramServerSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src/lib/organogram/server.ts'),
    'utf8'
  )
  const headerSrc = fs.readFileSync(
    path.join(__dirname, '..', 'src/components/layout/header.tsx'),
    'utf8'
  )

  // Organogram uses high-resolution buildAvatarUrl and NEVER loads header thumbnails
  assert.equal(organogramHierarchySrc.includes('buildAvatarUrl('), true)
  assert.equal(organogramHierarchySrc.includes('buildAvatarThumbnailUrl'), false)
  assert.equal(organogramServerSrc.includes('avatar_thumbnail_path'), false)

  // Header uses buildAvatarThumbnailUrl and NEVER references buildAvatarUrl
  assert.equal(headerSrc.includes('buildAvatarThumbnailUrl('), true)
  assert.equal(headerSrc.includes('buildAvatarUrl('), false)
})
