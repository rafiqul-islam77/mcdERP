import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

import manifest from '@/app/manifest'

const ROOT = process.cwd()

function createMockServiceWorkerEnv(options: { origin?: string; online?: boolean } = {}) {
  const origin = options.origin ?? 'https://erp.example.com'
  let isOnline = options.online ?? true
  const listeners = new Map<string, Array<(event: any) => void>>()
  const cacheStores = new Map<string, Map<string, Response>>()
  const fetchCalls: string[] = []

  const getStore = (name: string) => {
    let s = cacheStores.get(name)
    if (!s) {
      s = new Map()
      cacheStores.set(name, s)
    }
    return s
  }

  const caches = {
    async open(name: string) {
      const store = getStore(name)
      return {
        async addAll(urls: string[]) {
          for (const u of urls) {
            const full = new URL(u, origin).toString()
            store.set(full, new Response(`precached:${u}`, { status: 200, headers: { 'Content-Type': u.endsWith('.html') ? 'text/html' : 'image/png' } }))
          }
        },
        async match(req: Request | string) {
          const key = typeof req === 'string' ? new URL(req, origin).toString() : req.url
          return store.get(key)
        },
        async put(req: Request | string, res: Response) {
          const key = typeof req === 'string' ? new URL(req, origin).toString() : req.url
          store.set(key, res)
        },
        async keys() {
          return Array.from(store.keys()).map((u) => new Request(u))
        },
        async delete(req: Request | string) {
          const key = typeof req === 'string' ? new URL(req, origin).toString() : req.url
          return store.delete(key)
        },
      }
    },
    async keys() {
      return Array.from(cacheStores.keys())
    },
    async delete(name: string) {
      return cacheStores.delete(name)
    },
  }

  const mockFetch = async (input: Request | string) => {
    const url = typeof input === 'string' ? input : input.url
    fetchCalls.push(url)
    if (!isOnline) {
      throw new TypeError('Failed to fetch')
    }
    if (url.includes('/_next/static/')) {
      return Object.assign(new Response('console.log(1)', { status: 200, headers: { 'Content-Type': 'application/javascript' } }), {})
    }
    if (url.includes('/_next/static-html-trap/')) {
      return new Response('<html>trap</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })
    }
    if (url.endsWith('.png') || url.endsWith('.webp')) {
      return new Response('img', { status: 200, headers: { 'Content-Type': 'image/png' } })
    }
    if (url.includes('/status-401')) {
      return new Response('Unauthorized', { status: 401, headers: { 'Content-Type': 'text/html' } })
    }
    return new Response('<html>live</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })
  }

  const context: any = {
    URL,
    Request,
    Response,
    Headers,
    caches,
    fetch: mockFetch,
    location: new URL(origin),
    addEventListener(type: string, fn: (event: any) => void) {
      const list = listeners.get(type) || []
      list.push(fn)
      listeners.set(type, list)
    },
    skipWaiting() {
      throw new Error('Phase 9 SW must NOT call skipWaiting()')
    },
    clients: {
      claim() {
        throw new Error('Phase 9 SW must NOT call clients.claim()')
      },
    },
  }
  context.self = context

  const swCode = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8')
  vm.runInNewContext(swCode, context, { filename: 'public/sw.js' })

  const dispatchInstall = async () => {
    const waits: Promise<any>[] = []
    for (const fn of listeners.get('install') || []) {
      fn({ waitUntil: (p: Promise<any>) => waits.push(p) })
    }
    await Promise.all(waits)
  }

  const dispatchActivate = async () => {
    const waits: Promise<any>[] = []
    for (const fn of listeners.get('activate') || []) {
      fn({ waitUntil: (p: Promise<any>) => waits.push(p) })
    }
    await Promise.all(waits)
  }

  const dispatchFetch = async (request: any): Promise<{ responded: boolean; response: Response | null }> => {
    let responsePromise: Promise<Response> | null = null
    let responded = false
    for (const fn of listeners.get('fetch') || []) {
      fn({
        request,
        respondWith(p: Promise<Response>) {
          responded = true
          responsePromise = Promise.resolve(p)
        },
      })
    }
    return {
      responded,
      response: responsePromise ? await responsePromise : null,
    }
  }

  return {
    cacheStores,
    fetchCalls,
    setOnline(v: boolean) {
      isOnline = v
    },
    dispatchInstall,
    dispatchActivate,
    dispatchFetch,
  }
}

test('Phase 9: Web App Manifest defines required identity, standalone display, and valid PNG icon files', () => {
  const m = manifest()
  assert.equal(m.name, 'GMS MCD ERP')
  assert.equal(m.short_name, 'MCD ERP')
  assert.equal(m.description, 'GMS MCD Enterprise Resource Planning System')
  assert.equal(m.display, 'standalone')
  assert.equal(m.start_url, '/')
  assert.equal(m.scope, '/')
  assert.equal(m.orientation, 'any')
  assert.equal(m.lang, 'en')
  assert.equal(m.theme_color, '#0f172a')
  assert.equal(m.background_color, '#f8fafc')

  const icons = m.icons || []
  assert.ok(icons.length >= 4)
  for (const icon of icons) {
    assert.equal(icon.type, 'image/png')
    const diskPath = path.join(ROOT, 'public', icon.src.replace(/^\//, ''))
    assert.equal(fs.existsSync(diskPath), true, `Missing icon file: ${diskPath}`)
    assert.ok(fs.statSync(diskPath).size > 1000, `Icon too small: ${diskPath}`)
  }
  assert.equal(fs.existsSync(path.join(ROOT, 'public/icons/apple-touch-icon.png')), true)
})

test('Phase 9: Service Worker precaches public offline assets and cleans ONLY outdated gms-mcd-pwa-* caches', async () => {
  const env = createMockServiceWorkerEnv()
  // Seed unrelated cache + outdated PWA cache
  env.cacheStores.set('other-app-cache-v1', new Map([['https://erp.example.com/keep', new Response('ok')]]))
  env.cacheStores.set('gms-mcd-pwa-static-v0', new Map([['https://erp.example.com/old', new Response('old')]]))

  await env.dispatchInstall()
  assert.equal(env.cacheStores.has('gms-mcd-pwa-offline-v1'), true)
  const offlineKeys = Array.from(env.cacheStores.get('gms-mcd-pwa-offline-v1')!.keys())
  assert.ok(offlineKeys.some((k) => k.endsWith('/offline.html')))
  assert.ok(offlineKeys.some((k) => k.endsWith('/logo.webp')))
  assert.ok(offlineKeys.some((k) => k.endsWith('/icons/icon-192x192.png')))

  await env.dispatchActivate()
  assert.equal(env.cacheStores.has('gms-mcd-pwa-static-v0'), false, 'Outdated PWA cache must be deleted')
  assert.equal(env.cacheStores.has('other-app-cache-v1'), true, 'Unrelated cache must NEVER be deleted')
  assert.equal(env.cacheStores.has('gms-mcd-pwa-offline-v1'), true)
})

test('Phase 9: Service Worker strictly excludes Supabase, APIs, Server Actions, RSC/Flight, POST, auth headers, manifest, and sw.js', async () => {
  const env = createMockServiceWorkerEnv()
  await env.dispatchInstall()

  const excludedRequests = [
    new Request('https://xyz.supabase.co/rest/v1/needle_running_transactions', { method: 'GET' }),
    new Request('https://xyz.supabase.co/auth/v1/user', { method: 'GET' }),
    new Request('https://erp.example.com/api/auth/heartbeat', { method: 'GET' }),
    new Request('https://erp.example.com/api/digital-display', { method: 'GET' }),
    new Request('https://erp.example.com/api/reports/stock-excel', { method: 'GET' }),
    new Request('https://erp.example.com/dashboard', { method: 'POST' }),
    new Request('https://erp.example.com/dashboard', { method: 'GET', headers: { 'next-action': 'abc123' } }),
    new Request('https://erp.example.com/dashboard', { method: 'GET', headers: { rsc: '1' } }),
    new Request('https://erp.example.com/dashboard?_rsc=12345', { method: 'GET' }),
    new Request('https://erp.example.com/dashboard', { method: 'GET', headers: { 'next-router-prefetch': '1' } }),
    new Request('https://erp.example.com/dashboard', { method: 'GET', headers: { authorization: 'Bearer secret' } }),
    new Request('https://erp.example.com/manifest.webmanifest', { method: 'GET' }),
    new Request('https://erp.example.com/sw.js', { method: 'GET' }),
  ]

  for (const req of excludedRequests) {
    const res = await env.dispatchFetch(req)
    assert.equal(res.responded, false, `Must NOT intercept ${req.method} ${req.url}`)
  }
})

test('Phase 9: Navigation returns live responses (incl 401), never caches protected HTML, and serves offline.html only on network failure', async () => {
  const env = createMockServiceWorkerEnv({ online: true })
  await env.dispatchInstall()

  // Online navigation passes straight through and is NOT cached
  const navOk = await env.dispatchFetch({
    url: 'https://erp.example.com/dashboard',
    method: 'GET',
    mode: 'navigate',
    headers: new Headers(),
  })
  assert.equal(navOk.responded, true)
  assert.equal(navOk.response?.status, 200)
  const staticStore = env.cacheStores.get('gms-mcd-pwa-static-v1')
  assert.equal(staticStore?.size ?? 0, 0, 'Protected HTML must NEVER be cached')

  // Legitimate 401 passes straight through (NOT replaced by offline.html)
  const nav401 = await env.dispatchFetch({
    url: 'https://erp.example.com/status-401',
    method: 'GET',
    mode: 'navigate',
    headers: new Headers(),
  })
  assert.equal(nav401.responded, true)
  assert.equal(nav401.response?.status, 401)

  // Genuine network failure returns public offline.html
  env.setOnline(false)
  const navOffline = await env.dispatchFetch({
    url: 'https://erp.example.com/dashboard',
    method: 'GET',
    mode: 'navigate',
    headers: new Headers(),
  })
  assert.equal(navOffline.responded, true)
  const body = await navOffline.response!.text()
  assert.match(body, /offline\.html/)
})

test('Phase 9: Middleware excludes manifest, sw.js, and offline.html while preserving protected route auth', () => {
  const mwSrc = fs.readFileSync(path.join(ROOT, 'src/middleware.ts'), 'utf8')
  assert.equal(mwSrc.includes('manifest\\\\.webmanifest'), true)
  assert.equal(mwSrc.includes('sw\\\\.js'), true)
  assert.equal(mwSrc.includes('offline\\\\.html'), true)
  assert.match(mwSrc, /supabase\.auth\.getUser\(\)/)

  // Verify IndexedDB databases & Dashboard cache version remain untouched
  const offlineDb = fs.readFileSync(path.join(ROOT, 'src/lib/offline/daily-entry-db.ts'), 'utf8')
  const analyticsDb = fs.readFileSync(path.join(ROOT, 'src/lib/offline/phase3-cache-db.ts'), 'utf8')
  assert.match(offlineDb, /mcd_erp_daily_entry_v1/)
  assert.match(analyticsDb, /mcd_erp_analytics_cache_v1/)
  assert.match(analyticsDb, /DASHBOARD_CACHE_SCHEMA_VERSION = 2/)

  // Verify sw.js executable code contains zero Background Sync / IndexedDB / clients.claim,
  // and skipWaiting() is ONLY invoked inside the validated Phase 15 SKIP_WAITING message handler
  const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8')
  const swCodeOnly = swSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.doesNotMatch(swCodeOnly, /indexedDB|sync\.register|periodicSync|clients\.claim\(/i)
  const skipWaitingMatches = swCodeOnly.match(/skipWaiting\(/g) ?? []
  assert.equal(skipWaitingMatches.length, 1, 'skipWaiting() must appear only once in validated message handler')
  assert.match(swCodeOnly, /if\s*\(data\.type\s*===\s*'SKIP_WAITING'\s*&&\s*data\.approved\s*===\s*true\)\s*\{\s*void self\.skipWaiting\(\)/)

  // Verify offline.html contains no user data placeholders and has manual retry
  const offHtml = fs.readFileSync(path.join(ROOT, 'public/offline.html'), 'utf8')
  assert.match(offHtml, /GMS MCD ERP/)
  assert.match(offHtml, /You are currently offline\./)
  assert.match(offHtml, /window\.location\.reload\(\)/)
})
