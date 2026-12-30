import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  cancelSmartPreloader,
  getSmartPreloaderState,
  isPreloadEligible,
  resetSmartPreloaderForTests,
  scheduleSmartPreload,
  setPreloaderUpdateStateReader,
} from '@/lib/performance/smart-preloader'

const ROOT = process.cwd()

test('smart-preloader: eligibility enforces offline, visibility, Save-Data, slow-network, low-memory, and Phase 15 update safeguards', () => {
  const baseline = {
    online: true,
    visible: true,
    saveData: false,
    effectiveType: '4g',
    deviceMemoryGb: 8,
    updateState: 'up_to_date',
  }

  assert.equal(isPreloadEligible(baseline), true)
  // Conservative defaults when browser APIs are unavailable
  assert.equal(
    isPreloadEligible({ ...baseline, effectiveType: null, deviceMemoryGb: null, updateState: null }),
    true
  )
  // Blocked conditions
  assert.equal(isPreloadEligible({ ...baseline, online: false }), false)
  assert.equal(isPreloadEligible({ ...baseline, visible: false }), false)
  assert.equal(isPreloadEligible({ ...baseline, saveData: true }), false)
  assert.equal(isPreloadEligible({ ...baseline, effectiveType: 'slow-2g' }), false)
  assert.equal(isPreloadEligible({ ...baseline, effectiveType: '2g' }), false)
  assert.equal(isPreloadEligible({ ...baseline, effectiveType: '3g' }), false)
  assert.equal(isPreloadEligible({ ...baseline, deviceMemoryGb: 2 }), false)
  assert.equal(isPreloadEligible({ ...baseline, deviceMemoryGb: 1 }), false)
  assert.equal(isPreloadEligible({ ...baseline, updateState: 'update_available' }), false)
  assert.equal(isPreloadEligible({ ...baseline, updateState: 'deferred_unsafe' }), false)
  assert.equal(isPreloadEligible({ ...baseline, updateState: 'activating' }), false)
  // Non-blocking update states remain eligible
  assert.equal(isPreloadEligible({ ...baseline, updateState: 'idle' }), true)
  assert.equal(isPreloadEligible({ ...baseline, updateState: 'up_to_date' }), true)
})

test('smart-preloader: priority ordering, duplicate prevention, failure non-retry, cancellation, and unsupported idle API fallback', async () => {
  const origWindow = (globalThis as any).window
  const origDoc = (globalThis as any).document
  const origNav = (globalThis as any).navigator

  const events = new Map<string, Array<() => void>>()
  const fakeWindow = {
    addEventListener: (name: string, fn: () => void) => {
      const list = events.get(name) || []
      list.push(fn)
      events.set(name, list)
    },
    // Intentionally omit requestIdleCallback to test setTimeout fallback
  }
  const fakeDoc = {
    visibilityState: 'visible',
    addEventListener: (name: string, fn: () => void) => {
      const list = events.get(name) || []
      list.push(fn)
      events.set(name, list)
    },
  }
  const fakeNav = {
    onLine: true,
    connection: { saveData: false, effectiveType: '4g' },
    deviceMemory: 8,
  }

  Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true })
  Object.defineProperty(globalThis, 'document', { value: fakeDoc, configurable: true })
  Object.defineProperty(globalThis, 'navigator', { value: fakeNav, configurable: true })

  try {
    resetSmartPreloaderForTests()
    const order: string[] = []
    let failCount = 0

    // Priority 3 scheduled first, Priority 1 scheduled last -> must run 1, 2, 3
    scheduleSmartPreload(
      [
        {
          key: 'p3-report',
          priority: 3,
          load: async () => {
            order.push('p3')
          },
        },
        {
          key: 'p1-fail-once',
          priority: 1,
          load: async () => {
            failCount += 1
            order.push('p1-fail')
            throw new Error('transient network error')
          },
        },
        {
          key: 'p2-dashboard',
          priority: 2,
          load: async () => {
            order.push('p2')
          },
        },
        // Duplicate key should be ignored
        {
          key: 'p2-dashboard',
          priority: 1,
          load: async () => {
            order.push('p2-dup')
          },
        },
      ],
      { initialDelayMs: 5 }
    )

    assert.equal(getSmartPreloaderState().queuedCount, 3)

    // Wait for sequential drains (1 + 400ms + 2 + 400ms + 3)
    await new Promise((r) => setTimeout(r, 1100))

    assert.deepEqual(order, ['p1-fail', 'p2', 'p3'])
    assert.equal(failCount, 1)
    assert.equal(getSmartPreloaderState().warmedCount, 3)

    // Re-scheduling already-warmed/failed keys must NOT retry or loop
    scheduleSmartPreload(
      [
        {
          key: 'p1-fail-once',
          priority: 1,
          load: async () => {
            failCount += 1
          },
        },
      ],
      { initialDelayMs: 5 }
    )
    await new Promise((r) => setTimeout(r, 30))
    assert.equal(failCount, 1)

    // Cancellation prevents execution on logout/navigation interruption
    let cancelledRan = false
    const cancel = scheduleSmartPreload(
      [
        {
          key: 'cancel-me',
          priority: 1,
          load: async () => {
            cancelledRan = true
          },
        },
      ],
      { initialDelayMs: 50 }
    )
    cancel()
    await new Promise((r) => setTimeout(r, 80))
    assert.equal(cancelledRan, false)

    // Phase 15 update state suppresses new preloads
    setPreloaderUpdateStateReader(() => 'update_available')
    let blockedRan = false
    scheduleSmartPreload(
      [
        {
          key: 'blocked-by-update',
          priority: 1,
          load: async () => {
            blockedRan = true
          },
        },
      ],
      { initialDelayMs: 5 }
    )
    await new Promise((r) => setTimeout(r, 40))
    assert.equal(blockedRan, false)
  } finally {
    resetSmartPreloaderForTests()
    cancelSmartPreloader()
    Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true })
    Object.defineProperty(globalThis, 'document', { value: origDoc, configurable: true })
    Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true })
  }
})

test('Post-Phase 16 static guards: no router.prefetch, no Supabase/RSC preloading, lazy PDF fallback & charts/modals, preserved protections', () => {
  const preloaderSrc = fs.readFileSync(path.join(ROOT, 'src/lib/performance/smart-preloader.ts'), 'utf8')
  const pdfClientSrc = fs.readFileSync(path.join(ROOT, 'src/lib/workers/pdf-worker-client.ts'), 'utf8')
  const dashSrc = fs.readFileSync(path.join(ROOT, 'src/components/dashboard/dashboard-client.tsx'), 'utf8')
  const deShellSrc = fs.readFileSync(path.join(ROOT, 'src/components/needle/daily-entry/daily-entry-shell.tsx'), 'utf8')
  const dailyRepSrc = fs.readFileSync(path.join(ROOT, 'src/components/reports/daily-report-client.tsx'), 'utf8')
  const monthlyRepSrc = fs.readFileSync(path.join(ROOT, 'src/components/reports/monthly-report-client.tsx'), 'utf8')
  const sidebarSrc = fs.readFileSync(path.join(ROOT, 'src/components/layout/sidebar.tsx'), 'utf8')
  const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8')

  const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

  // Smart preloader must NEVER invoke router.prefetch, fetch, Supabase, or IndexedDB
  assert.doesNotMatch(codeOnly(preloaderSrc), /router\.prefetch|supabase|fetch\(|indexedDB|daily-entry-db|_rsc/i)

  // PDF fallback must be lazily imported, never statically pulled into protected layout/reports
  assert.doesNotMatch(pdfClientSrc, /^import\s+\{[^}]*executePdfTask[^}]*\}\s+from\s+'\.\/pdf-worker-fallback'/m)
  assert.match(pdfClientSrc, /await import\('\.\/pdf-worker-fallback'\)/)

  // Dashboard keeps manual Load Dashboard and lazily imports Recharts chart modules
  assert.equal(dashSrc.includes('Load Dashboard'), true)
  assert.match(dashSrc, /import dynamic from 'next\/dynamic'/)
  assert.doesNotMatch(dashSrc, /^import\s+\{[^}]*FloorReceiveDeliveryChart[^}]*\}\s+from\s+'\.\/floor-receive-delivery-chart'/m)
  assert.doesNotMatch(dashSrc, /visibilitychange/)

  // Daily Entry lazily imports action modals & preserves update blockers / IndexedDB / sync
  assert.match(deShellSrc, /import dynamic from 'next\/dynamic'/)
  assert.match(deShellSrc, /registerUpdateBlocker/)
  assert.doesNotMatch(deShellSrc, /^import\s+\{\s*TransferDetailsModal\s*\}\s+from\s+'\.\/transfer-details-modal'/m)

  // Reports keep manual loading (no auto-generate) and lazy ExportProgressModal
  assert.match(dailyRepSrc, /import dynamic from 'next\/dynamic'/)
  assert.match(monthlyRepSrc, /import dynamic from 'next\/dynamic'/)
  assert.match(monthlyRepSrc, /useState<number \| null>\(null\)/)

  // Sidebar keeps prefetch={false} on ALL Link tags and cancels preloader on sign-out
  const linkTags = sidebarSrc.match(/<Link\b[\s\S]*?>/g) ?? []
  assert.ok(linkTags.length >= 4)
  for (const tag of linkTags) {
    assert.match(tag, /\bprefetch=\{false\}/)
  }
  assert.match(sidebarSrc, /cancelSmartPreloader\(\)/)

  // Service Worker security & Phase 15 update gating strictly intact
  assert.doesNotMatch(codeOnly(swSrc), /clients\.claim\(/)
  assert.match(codeOnly(swSrc), /if \(data\.type === 'SKIP_WAITING' && data\.approved === true\)/)

  // Route-matched loading boundaries exist for all target routes
  for (const rel of [
    'src/app/(protected)/dashboard/loading.tsx',
    'src/app/(protected)/needle/daily-entry/loading.tsx',
    'src/app/(protected)/regular-needle/daily-report/loading.tsx',
    'src/app/(protected)/new-needle/daily-report/loading.tsx',
    'src/app/(protected)/idle-needle/daily-report/loading.tsx',
    'src/app/(protected)/regular-needle/monthly-report/loading.tsx',
    'src/app/(protected)/new-needle/monthly-report/loading.tsx',
    'src/app/(protected)/idle-needle/monthly-report/loading.tsx',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing loading boundary: ${rel}`)
  }
})
