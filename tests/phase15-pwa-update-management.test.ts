import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

import {
  clearUpdateBlocker,
  evaluateLocalUpdateSafety,
  getActiveUpdateBlockers,
  registerUpdateBlocker,
} from '@/lib/pwa/update-management/update-safety'
import { createUpdateCoordinator } from '@/lib/pwa/update-management/update-coordination'
import { buildServiceWorkerUrl } from '@/lib/pwa/update-management/update-manager'

const ROOT = process.cwd()

function createMockDailyEntryIdb(options: {
  exists?: boolean
  failOpen?: boolean
  pendingOps?: Array<{ status: string }>
  drafts?: Array<{ cells: Record<string, unknown> }>
} = {}) {
  const exists = options.exists !== false
  const factory: any = {
    async databases() {
      return exists ? [{ name: 'mcd_erp_daily_entry_v1', version: 5 }] : []
    },
    open() {
      const req: any = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
        transaction: { abort() {} },
      }
      queueMicrotask(() => {
        if (options.failOpen) {
          req.error = new Error('DB blocked')
          req.onerror?.({ type: 'error' })
          return
        }
        const db: any = {
          objectStoreNames: {
            contains: (name: string) =>
              exists && (name === 'pending_queue' || name === 'drafts'),
          },
          close() {},
          transaction() {
            return {
              objectStore(name: string) {
                return {
                  getAll() {
                    const r: any = { result: [], onsuccess: null, onerror: null }
                    queueMicrotask(() => {
                      r.result =
                        name === 'pending_queue'
                          ? options.pendingOps ?? []
                          : options.drafts ?? []
                      r.onsuccess?.()
                    })
                    return r
                  },
                }
              },
            }
          },
        }
        req.result = db
        req.onsuccess?.({ target: req })
      })
      return req
    },
  }
  return factory as IDBFactory
}

function createFakeBroadcastBus() {
  const endpoints: Array<{ onmessage: ((ev: any) => void) | null; closed: boolean }> = []
  const factory = () => {
    const ep: any = {
      onmessage: null,
      closed: false,
      postMessage(data: any) {
        queueMicrotask(() => {
          for (const other of endpoints) {
            if (other !== ep && !other.closed) {
              other.onmessage?.({ data })
            }
          }
        })
      },
      close() {
        ep.closed = true
      },
    }
    endpoints.push(ep)
    return ep as BroadcastChannel
  }
  return { factory, endpoints }
}

test('Phase 15: buildServiceWorkerUrl generates deterministic versioned URLs for change detection', () => {
  assert.equal(buildServiceWorkerUrl('deploy-abc123'), '/sw.js?v=deploy-abc123')
  assert.equal(buildServiceWorkerUrl('deploy-abc123'), buildServiceWorkerUrl('deploy-abc123'))
  assert.notEqual(buildServiceWorkerUrl('deploy-v1'), buildServiceWorkerUrl('deploy-v2'))
})

test('Phase 15: local update safety blocks pending ops, drafts, active editors, and fails closed on storage error', async () => {
  // Clean browser without Daily Entry DB -> safe
  const cleanEmpty = await evaluateLocalUpdateSafety({
    customFactory: createMockDailyEntryIdb({ exists: false }),
  })
  assert.equal(cleanEmpty.safe, true)
  assert.equal(cleanEmpty.pendingCount, 0)
  assert.equal(cleanEmpty.draftCount, 0)

  // Pending operation -> blocked
  const withPending = await evaluateLocalUpdateSafety({
    customFactory: createMockDailyEntryIdb({ pendingOps: [{ status: 'pending' }] }),
  })
  assert.equal(withPending.safe, false)
  assert.equal(withPending.pendingCount, 1)

  // Uncertain / failed / conflict operations -> blocked
  const withUncertain = await evaluateLocalUpdateSafety({
    customFactory: createMockDailyEntryIdb({
      pendingOps: [{ status: 'uncertain' }, { status: 'failed' }, { status: 'conflict' }],
    }),
  })
  assert.equal(withUncertain.safe, false)
  assert.equal(withUncertain.pendingCount, 3)

  // Non-empty offline draft -> blocked; empty draft -> safe
  const withDraft = await evaluateLocalUpdateSafety({
    customFactory: createMockDailyEntryIdb({
      drafts: [{ cells: { 'item-1': { received: 5 } } }, { cells: {} }],
    }),
  })
  assert.equal(withDraft.safe, false)
  assert.equal(withDraft.draftCount, 1)

  // Active in-memory editor blocker -> blocked
  registerUpdateBlocker('test-editor', 'Form has unsaved edits.')
  try {
    assert.ok(getActiveUpdateBlockers().includes('Form has unsaved edits.'))
    const withEditor = await evaluateLocalUpdateSafety({
      customFactory: createMockDailyEntryIdb({ exists: false }),
    })
    assert.equal(withEditor.safe, false)
  } finally {
    clearUpdateBlocker('test-editor')
  }

  // Unavailable or failing IndexedDB -> FAIL CLOSED
  const noIdb = await evaluateLocalUpdateSafety({ customFactory: null })
  assert.equal(noIdb.safe, false)
  const failOpen = await evaluateLocalUpdateSafety({
    customFactory: createMockDailyEntryIdb({ failOpen: true }),
  })
  assert.equal(failOpen.safe, false)
})

test('Phase 15: multi-tab coordinator approves clean tabs, blocks dirty tabs, and fails closed on unresponsive tab', async () => {
  // 1. Two clean tabs -> all_safe
  const bus1 = createFakeBroadcastBus()
  const tabA1 = createUpdateCoordinator({
    senderId: 'tab-a',
    checkLocalSafety: async () => ({ safe: true, reasons: [] }),
    getTotalClientCount: async () => 2,
    pingTimeoutMs: 60,
    customChannelFactory: bus1.factory,
  })
  const tabB1 = createUpdateCoordinator({
    senderId: 'tab-b',
    checkLocalSafety: async () => ({ safe: true, reasons: [] }),
    getTotalClientCount: async () => 2,
    pingTimeoutMs: 60,
    customChannelFactory: bus1.factory,
  })
  const cleanRes = await tabA1.verifyOtherTabsSafe()
  assert.equal(cleanRes.status, 'all_safe')
  tabA1.dispose()
  tabB1.dispose()

  // 2. One clean tab + one dirty tab -> blocked
  const bus2 = createFakeBroadcastBus()
  const tabA2 = createUpdateCoordinator({
    senderId: 'tab-a',
    checkLocalSafety: async () => ({ safe: true, reasons: [] }),
    getTotalClientCount: async () => 2,
    pingTimeoutMs: 60,
    customChannelFactory: bus2.factory,
  })
  const tabB2 = createUpdateCoordinator({
    senderId: 'tab-b',
    checkLocalSafety: async () => ({ safe: false, reasons: ['Tab B has unsaved Daily Entry edits.'] }),
    getTotalClientCount: async () => 2,
    pingTimeoutMs: 60,
    customChannelFactory: bus2.factory,
  })
  const dirtyRes = await tabA2.verifyOtherTabsSafe()
  assert.equal(dirtyRes.status, 'blocked')
  assert.match(dirtyRes.reasons[0], /unsaved Daily Entry/i)
  tabA2.dispose()
  tabB2.dispose()

  // 3. Three window clients reported, only one responds -> unresponsive (FAIL CLOSED)
  const bus3 = createFakeBroadcastBus()
  const tabA3 = createUpdateCoordinator({
    senderId: 'tab-a',
    checkLocalSafety: async () => ({ safe: true, reasons: [] }),
    getTotalClientCount: async () => 3,
    pingTimeoutMs: 60,
    customChannelFactory: bus3.factory,
  })
  const tabB3 = createUpdateCoordinator({
    senderId: 'tab-b',
    checkLocalSafety: async () => ({ safe: true, reasons: [] }),
    getTotalClientCount: async () => 3,
    pingTimeoutMs: 60,
    customChannelFactory: bus3.factory,
  })
  const unrespRes = await tabA3.verifyOtherTabsSafe()
  assert.equal(unrespRes.status, 'unresponsive')
  tabA3.dispose()
  tabB3.dispose()

  // 4. Single tab -> immediate single status
  const singleTab = createUpdateCoordinator({
    senderId: 'solo',
    checkLocalSafety: async () => ({ safe: true, reasons: [] }),
    getTotalClientCount: async () => 1,
    pingTimeoutMs: 30,
    customChannelFactory: createFakeBroadcastBus().factory,
  })
  assert.equal((await singleTab.verifyOtherTabsSafe()).status, 'single')
  singleTab.dispose()
})

test('Phase 15: public/sw.js only executes skipWaiting on approved SKIP_WAITING message and replies safely to metadata queries', async () => {
  let skipWaitingCalls = 0
  const listeners = new Map<string, Array<(e: any) => void>>()
  const ctx: any = {
    URL,
    Request,
    Response,
    Headers,
    caches: {},
    fetch: async () => new Response('ok'),
    location: new URL('https://gms-mcd.vercel.app/sw.js?v=build-42'),
    skipWaiting() {
      skipWaitingCalls += 1
    },
    clients: {
      async matchAll() {
        return [{ id: 'c1' }, { id: 'c2' }]
      },
    },
    addEventListener(type: string, fn: (e: any) => void) {
      const list = listeners.get(type) || []
      list.push(fn)
      listeners.set(type, list)
    },
  }
  ctx.self = ctx
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8'), ctx)

  const msgHandler = listeners.get('message')?.[0]
  assert.ok(msgHandler, 'SW must register message listener')

  // Unapproved SKIP_WAITING ignored
  msgHandler({ data: { type: 'SKIP_WAITING' } })
  msgHandler({ data: { type: 'SKIP_WAITING', approved: false } })
  assert.equal(skipWaitingCalls, 0)

  // Approved SKIP_WAITING executes once
  msgHandler({ data: { type: 'SKIP_WAITING', approved: true } })
  assert.equal(skipWaitingCalls, 1)

  // GET_SW_VERSION returns exact ?v= identifier
  let versionReply: any = null
  msgHandler({
    data: { type: 'GET_SW_VERSION' },
    ports: [{ postMessage: (m: any) => { versionReply = m } }],
  })
  assert.deepEqual({ ...versionReply }, { type: 'SW_VERSION', version: 'build-42' })

  // GET_CLIENT_COUNT returns window count without sensitive info
  let countReply: any = null
  const waits: Promise<any>[] = []
  msgHandler({
    data: { type: 'GET_CLIENT_COUNT' },
    ports: [{ postMessage: (m: any) => { countReply = m } }],
    waitUntil: (p: Promise<any>) => waits.push(p),
  })
  await Promise.all(waits)
  assert.deepEqual({ ...countReply }, { type: 'CLIENT_COUNT', count: 2 })
})

test('Phase 15: security, Supabase, Phase 10/12/13 preservation, and Phase 11 postponement hold', () => {
  for (const rel of [
    'src/lib/pwa/update-management/types.ts',
    'src/lib/pwa/update-management/update-safety.ts',
    'src/lib/pwa/update-management/update-coordination.ts',
    'src/lib/pwa/update-management/update-manager.ts',
    'src/components/pwa/pwa-update-notification.tsx',
  ]) {
    const codeOnly = fs
      .readFileSync(path.join(ROOT, rel), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(codeOnly, /supabase|fetch\(|pending_queue\.delete|deleteDatabase/i, `Violation in ${rel}`)
  }

  const deSrc = fs.readFileSync(path.join(ROOT, 'src/lib/offline/daily-entry-db.ts'), 'utf8')
  assert.match(deSrc, /const DB_VERSION = 5/)
  const refRepo = fs.readFileSync(path.join(ROOT, 'src/lib/offline/local-data/repository.ts'), 'utf8')
  assert.match(refRepo, /clearEpoch = getReferenceCacheEpoch\(\)/)
  const pdfWorker = fs.readFileSync(path.join(ROOT, 'src/lib/workers/workers/pdf.worker.ts'), 'utf8')
  assert.match(pdfWorker, /postMessage\(response,\s*\[buffer\]\)/)
})
