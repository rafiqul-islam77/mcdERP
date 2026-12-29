/*
 * GMS MCD ERP — Phase 9 Minimal Service Worker Foundation
 *
 * Security & Reliability Boundaries:
 * - Dedicated cache namespaces (`gms-mcd-pwa-*`); never touches IndexedDB or other storage.
 * - Caches ONLY explicitly approved public static assets and `/offline.html`.
 * - NEVER caches authenticated HTML, Next.js RSC/Flight payloads, Server Actions,
 *   API routes, Supabase REST/Auth/RPC/Realtime traffic, reports, or exports.
 * - NO Background Sync API, NO mutation replay, NO automatic reload, NO skipWaiting(),
 *   NO disruptive clients.claim(), and NO background heartbeat/polling.
 */

const CACHE_PREFIX = 'gms-mcd-pwa-'
const STATIC_CACHE_NAME = 'gms-mcd-pwa-static-v1'
const OFFLINE_CACHE_NAME = 'gms-mcd-pwa-offline-v1'
const MAX_STATIC_CACHE_ENTRIES = 200
const OFFLINE_FALLBACK_URL = '/offline.html'

const PRECACHE_PUBLIC_ASSETS = [
  OFFLINE_FALLBACK_URL,
  '/logo.webp',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon-maskable-192x192.png',
  '/icons/icon-maskable-512x512.png',
  '/icons/apple-touch-icon.png',
]

function isExcludedPath(url) {
  const path = url.pathname
  if (path.startsWith('/api/')) return true
  if (path === '/manifest.webmanifest' || path === '/sw.js') return true
  if (url.searchParams.has('_rsc')) return true
  return false
}

function hasExcludedHeaders(request) {
  const headers = request.headers
  if (headers.has('authorization')) return true
  if (headers.has('range')) return true
  if (headers.has('next-action')) return true
  if (headers.has('rsc')) return true
  if (headers.has('next-router-state-tree')) return true
  if (headers.has('next-router-prefetch')) return true
  return false
}

function isApprovedImmutableStatic(url) {
  return url.pathname.startsWith('/_next/static/')
}

function isApprovedPublicBrandAsset(url) {
  const path = url.pathname
  if (path === '/logo.webp' || path === '/favicon.ico') return true
  if (path.startsWith('/icons/') && path.endsWith('.png')) return true
  return false
}

function isCacheableStaticResponse(response, isBrandImage) {
  if (!response || response.status !== 200 || response.type !== 'basic') {
    return false
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('text/html') || contentType.includes('text/x-component')) {
    return false
  }
  if (isBrandImage && !contentType.startsWith('image/')) {
    return false
  }
  return true
}

async function trimCacheEntries(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName)
    const keys = await cache.keys()
    if (keys.length <= maxEntries) return
    const excess = keys.length - maxEntries
    for (let i = 0; i < excess; i++) {
      await cache.delete(keys[i])
    }
  } catch {
    // Non-fatal cache housekeeping failure
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(OFFLINE_CACHE_NAME)
        await cache.addAll(PRECACHE_PUBLIC_ASSETS)
      } catch {
        // Keep installation non-destructive if an optional asset fails to precache
      }
    })()
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cacheNames = await caches.keys()
        await Promise.all(
          cacheNames
            .filter(
              (name) =>
                name.startsWith(CACHE_PREFIX) &&
                name !== STATIC_CACHE_NAME &&
                name !== OFFLINE_CACHE_NAME
            )
            .map((name) => caches.delete(name))
        )
      } catch {
        // Never disrupt active sessions on cache cleanup error
      }
    })()
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event

  // Never intercept non-GET requests (mutations, Server Actions, POST auth, etc.)
  if (request.method !== 'GET') return

  let url
  try {
    url = new URL(request.url)
  } catch {
    return
  }

  // Never intercept cross-origin requests (all Supabase REST/Auth/RPC/Realtime traffic)
  if (url.origin !== self.location.origin) return

  // Never intercept APIs, RSC/Flight, Server Actions, auth/range headers, manifest, or sw.js
  if (isExcludedPath(url) || hasExcludedHeaders(request)) return

  // 1. Public offline fallback for full-page navigations (NO caching of protected HTML)
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request)
        } catch {
          const offlineCache = await caches.open(OFFLINE_CACHE_NAME)
          const fallback = await offlineCache.match(OFFLINE_FALLBACK_URL)
          if (fallback) return fallback
          return new Response(
            '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Offline | GMS MCD ERP</title></head><body><h1>You are currently offline.</h1><p>Reconnect to continue using GMS MCD ERP.</p></body></html>',
            {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'text/html; charset=utf-8' },
            }
          )
        }
      })()
    )
    return
  }

  // 2. Approved immutable Next.js static bundles (`/_next/static/*`)
  if (isApprovedImmutableStatic(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE_NAME)
        const cached = await cache.match(request)
        if (cached) return cached

        const networkResponse = await fetch(request)
        if (isCacheableStaticResponse(networkResponse, false)) {
          await cache.put(request, networkResponse.clone())
          void trimCacheEntries(STATIC_CACHE_NAME, MAX_STATIC_CACHE_ENTRIES)
        }
        return networkResponse
      })()
    )
    return
  }

  // 3. Approved public brand icons & logo (`/icons/*.png`, `/logo.webp`, `/favicon.ico`)
  if (isApprovedPublicBrandAsset(url)) {
    event.respondWith(
      (async () => {
        const offlineCache = await caches.open(OFFLINE_CACHE_NAME)
        const precached = await offlineCache.match(request)
        if (precached) return precached

        const staticCache = await caches.open(STATIC_CACHE_NAME)
        const cached = await staticCache.match(request)
        if (cached) return cached

        const networkResponse = await fetch(request)
        if (isCacheableStaticResponse(networkResponse, true)) {
          await staticCache.put(request, networkResponse.clone())
          void trimCacheEntries(STATIC_CACHE_NAME, MAX_STATIC_CACHE_ENTRIES)
        }
        return networkResponse
      })()
    )
  }
})

/*
 * Phase 15 — Controlled Service Worker Update Protocol
 * - Never calls skipWaiting() during install or activate.
 * - Activates a waiting Service Worker ONLY after explicit approved message
 *   from the update manager (`type: 'SKIP_WAITING'` and `approved: true`).
 * - Exposes only non-sensitive metadata (`GET_SW_VERSION`, `GET_CLIENT_COUNT`)
 *   to support same-origin multi-tab update safety coordination.
 */
self.addEventListener('message', (event) => {
  const data = event.data
  if (!data || typeof data !== 'object') return

  if (data.type === 'SKIP_WAITING' && data.approved === true) {
    void self.skipWaiting()
    return
  }

  const replyPort = event.ports && event.ports[0]
  if (!replyPort) return

  if (data.type === 'GET_SW_VERSION') {
    let version = 'default'
    try {
      const parsed = new URL(self.location.href)
      version = parsed.searchParams.get('v') || 'default'
    } catch {
      version = 'default'
    }
    replyPort.postMessage({ type: 'SW_VERSION', version })
    return
  }

  if (data.type === 'GET_CLIENT_COUNT') {
    event.waitUntil(
      (async () => {
        try {
          const clientsList = await self.clients.matchAll({
            type: 'window',
            includeUncontrolled: true,
          })
          replyPort.postMessage({
            type: 'CLIENT_COUNT',
            count: clientsList.length,
          })
        } catch {
          replyPort.postMessage({
            type: 'CLIENT_COUNT',
            count: null,
          })
        }
      })()
    )
  }
})
