import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { generatePresentBalancePDF } from '@/lib/reports/pdf-generator'
import {
  generateMonthlyBalancePDF,
  generateMonthlyMultiReportPDF,
} from '@/lib/reports/pdf-monthly-generator'
import { generateMultiReportPresentBalancePDF } from '@/lib/reports/pdf-multi-generator'
import { executePdfTask } from '@/lib/workers/pdf-worker-fallback'
import {
  cancelAndTerminatePdfWorker,
  generatePdfWithWorker,
  getPendingPdfWorkerTaskCount,
  pdfArrayBufferToBlob,
} from '@/lib/workers/pdf-worker-client'
import { isWorkerCancelledError } from '@/lib/workers/types'
import {
  advancePdfWorkerEpoch,
  createWorkerRequestId,
  getPdfWorkerEpoch,
  isValidWorkerRequest,
  isValidWorkerResponse,
} from '@/lib/workers/worker-protocol'
import type { DailyReportData, MonthlyReportData } from '@/types'

const ROOT = process.cwd()

function makeDailyReport(floorIdx: number, rowCount: number): DailyReportData {
  const rows = Array.from({ length: rowCount }, (_, i) => ({
    needle_item_id: `item-${floorIdx}-${i}`,
    item_code: `SN-${String(i + 1).padStart(3, '0')}`,
    needle_type: i % 2 === 0 ? 'DBx1' : 'DPx5',
    size_dia: i % 5 === 0 ? null : String(9 + (i % 8)),
    brand: i % 2 === 0 ? 'ORGAN' : 'GROZ',
    previous: 100 + i * 0.5,
    received: i % 3 === 0 ? 12.5 : 0,
    req_no: i % 3 === 0 ? `REQ-${100 + i}` : null,
    delivery: i % 4 === 0 ? 5.25 : 0,
    present: 100 + i * 0.5 + (i % 3 === 0 ? 12.5 : 0) - (i % 4 === 0 ? 5.25 : 0),
    bnr: i % 7 === 0 ? 1 : 0,
    custom: null,
    note: i % 5 === 0 ? 'Test note' : null,
  })) as any

  return {
    date: '2026-12-29',
    floorId: `fl-${floorIdx}`,
    floorName: `Floor ${floorIdx + 1}`,
    locationName: 'Unit A',
    category: 'RUNNING',
    documentNo: 'QA/03/310',
    versionNo: '01/2026',
    rows,
    summary: {
      totalPrevious: 500,
      totalReceived: 25,
      totalDelivery: 10.5,
      totalPresent: 514.5,
      totalBnr: 1,
      totalItems: rowCount,
    },
  } as any
}

function makeMonthlyReport(floorIdx: number, rowCount: number): MonthlyReportData {
  const rows = Array.from({ length: rowCount }, (_, i) => ({
    needle_item_id: `item-${floorIdx}-${i}`,
    item_code: `SN-${String(i + 1).padStart(3, '0')}`,
    needle_type: 'DBx1',
    size_dia: i % 4 === 0 ? null : '14',
    brand: 'ORGAN',
    previous: 100,
    received: 20,
    delivery: 10,
    present: 110,
    bnr: 1,
    note: i % 3 === 0 ? 'Monthly note' : null,
  })) as any

  return {
    month: '2026-12',
    monthLabel: 'December 2026',
    floorId: `fl-${floorIdx}`,
    floorName: `Floor ${floorIdx + 1}`,
    locationName: 'Unit A',
    category: 'RUNNING',
    documentNo: 'QA/03/310',
    versionNo: '01/2026',
    rows,
    summary: {
      totalPrevious: 100 * rowCount,
      totalReceived: 20 * rowCount,
      totalDelivery: 10 * rowCount,
      totalPresent: 110 * rowCount,
      totalBnr: rowCount,
      totalItems: rowCount,
    },
  } as any
}

function stripPdfTimestamp(buf: ArrayBuffer): string {
  // jsPDF embeds CreationDate & unique PDF ID bytes derived from clock/random;
  // normalize only those volatile header fields to assert exact content parity.
  return Buffer.from(buf)
    .toString('latin1')
    .replace(/\/CreationDate\s*\([^)]*\)/g, '/CreationDate (NORMALIZED)')
    .replace(/\/ModDate\s*\([^)]*\)/g, '/ModDate (NORMALIZED)')
    .replace(/\/ID\s*\[\s*<[0-9A-Fa-f]+>\s*<[0-9A-Fa-f]+>\s*\]/g, '/ID [NORMALIZED]')
}

function createFakeWorker(handler: (msg: any, worker: any) => void) {
  let terminated = false
  const posted: any[] = []
  const fake: any = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    postMessage(msg: any) {
      posted.push(msg)
      handler(msg, fake)
    },
    terminate() {
      terminated = true
    },
    _isTerminated: () => terminated,
    _posted: posted,
  }
  return fake as Worker & { _isTerminated: () => boolean; _posted: any[] }
}

test('Phase 12: worker protocol generates unique IDs and validates requests/responses strictly', () => {
  const id1 = createWorkerRequestId()
  const id2 = createWorkerRequestId()
  assert.notEqual(id1, id2)

  assert.equal(
    isValidWorkerRequest({
      requestId: id1,
      taskType: 'pdf:daily-single',
      payload: { report: {} },
    }),
    true
  )
  assert.equal(
    isValidWorkerRequest({
      requestId: '',
      taskType: 'pdf:daily-single',
      payload: {},
    }),
    false
  )
  assert.equal(
    isValidWorkerRequest({
      requestId: id1,
      taskType: 'sync:transactions',
      payload: {},
    }),
    false
  )

  assert.equal(
    isValidWorkerResponse({
      requestId: id1,
      success: true,
      result: new ArrayBuffer(8),
    }),
    true
  )
  assert.equal(
    isValidWorkerResponse({
      requestId: id1,
      success: true,
      result: 'not-an-arraybuffer',
    }),
    false
  )
  assert.equal(
    isValidWorkerResponse({
      requestId: id1,
      success: false,
      error: 'boom',
    }),
    true
  )
})

test('Phase 12: executePdfTask matches all 4 existing PDF generators (empty, single, fractional, null fields)', () => {
  // Empty reports
  const emptyMultiDaily = executePdfTask('pdf:daily-multi', { reports: [], options: { includeSummary: true, date: '2026-12-29' } })
  const directEmptyMultiDaily = generateMultiReportPresentBalancePDF([], { includeSummary: true, date: '2026-12-29' }).output('arraybuffer')
  assert.equal(stripPdfTimestamp(emptyMultiDaily), stripPdfTimestamp(directEmptyMultiDaily))

  // Single daily with nulls & fractional quantities
  const d1 = makeDailyReport(0, 1)
  const wDaily = executePdfTask('pdf:daily-single', { report: d1 })
  const mDaily = generatePresentBalancePDF(d1).output('arraybuffer')
  assert.equal(stripPdfTimestamp(wDaily), stripPdfTimestamp(mDaily))
  assert.equal(pdfArrayBufferToBlob(wDaily).type, 'application/pdf')

  // Multi daily
  const dMulti = [makeDailyReport(0, 15), makeDailyReport(1, 15)]
  const wDailyMulti = executePdfTask('pdf:daily-multi', { reports: dMulti, options: { includeSummary: true, date: '2026-12-29' } })
  const mDailyMulti = generateMultiReportPresentBalancePDF(dMulti, { includeSummary: true, date: '2026-12-29' }).output('arraybuffer')
  assert.equal(stripPdfTimestamp(wDailyMulti), stripPdfTimestamp(mDailyMulti))

  // Single monthly
  const m1 = makeMonthlyReport(0, 12)
  const wMonthly = executePdfTask('pdf:monthly-single', { report: m1 })
  const mMonthly = generateMonthlyBalancePDF(m1).output('arraybuffer')
  assert.equal(stripPdfTimestamp(wMonthly), stripPdfTimestamp(mMonthly))

  // Multi monthly
  const mMulti = [makeMonthlyReport(0, 10), makeMonthlyReport(1, 10)]
  const wMonthlyMulti = executePdfTask('pdf:monthly-multi', { reports: mMulti, options: { includeSummary: true, monthLabel: 'December 2026' } })
  const mMonthlyMulti = generateMonthlyMultiReportPDF(mMulti, { includeSummary: true, monthLabel: 'December 2026' }).output('arraybuffer')
  assert.equal(stripPdfTimestamp(wMonthlyMulti), stripPdfTimestamp(mMonthlyMulti))
})

test('Phase 12: worker client handles Worker success, unsupported fallback, init error, runtime error, and stale responses', async () => {
  const report = makeDailyReport(0, 5)

  // 1. Successful Worker execution
  const okWorker = createFakeWorker((msg, w) => {
    setTimeout(() => {
      const buf = executePdfTask(msg.taskType, msg.payload)
      // Inject an unrelated stale response first -> must be ignored safely
      w.onmessage?.({ data: { requestId: 'stale-other', success: true, result: new ArrayBuffer(1) } })
      w.onmessage?.({ data: { requestId: msg.requestId, success: true, result: buf } })
    }, 5)
  })
  const okRes = await generatePdfWithWorker('pdf:daily-single', { report }, { customWorkerFactory: () => okWorker })
  assert.equal(okRes.engine, 'worker')
  assert.ok(okRes.buffer.byteLength > 1000)
  assert.equal(getPendingPdfWorkerTaskCount(), 0)
  cancelAndTerminatePdfWorker()
  assert.equal(okWorker._isTerminated(), true)

  // 2. Worker initialization error falls back safely to identical main-thread output
  const initFailRes = await generatePdfWithWorker(
    'pdf:daily-single',
    { report },
    {
      customWorkerFactory: () => {
        throw new Error('CSP blocked Worker')
      },
    }
  )
  assert.equal(initFailRes.engine, 'main-thread-fallback')
  assert.match(initFailRes.fallbackReason || '', /CSP/)
  assert.equal(stripPdfTimestamp(initFailRes.buffer), stripPdfTimestamp(okRes.buffer))

  // 3. Worker runtime error falls back safely (no retry loop)
  let errWorker: ReturnType<typeof createFakeWorker> | null = null
  const errRes = await generatePdfWithWorker(
    'pdf:daily-single',
    { report },
    {
      customWorkerFactory: () => {
        errWorker = createFakeWorker((msg, w) => {
          setTimeout(() => {
            w.onmessage?.({ data: { requestId: msg.requestId, success: false, error: 'Out of memory' } })
          }, 5)
        })
        return errWorker
      },
    }
  )
  assert.equal(errRes.engine, 'main-thread-fallback')
  assert.match(errRes.fallbackReason || '', /Out of memory/)
  assert.equal(errWorker!._isTerminated(), true)

  // 4. Disabled / unsupported Worker fallback
  const disabledRes = await generatePdfWithWorker('pdf:daily-single', { report }, { disableWorker: true })
  assert.equal(disabledRes.engine, 'main-thread-fallback')
  assert.equal(stripPdfTimestamp(disabledRes.buffer), stripPdfTimestamp(okRes.buffer))
})

test('Phase 12: AbortSignal cancellation and account-switch epoch terminate Worker and reject stale results', async () => {
  const report = makeDailyReport(0, 5)

  // AbortSignal cancellation
  const ac = new AbortController()
  let abortWorker: ReturnType<typeof createFakeWorker> | null = null
  const abortPromise = generatePdfWithWorker(
    'pdf:daily-single',
    { report },
    {
      signal: ac.signal,
      customWorkerFactory: () => {
        abortWorker = createFakeWorker(() => {
          // Hold response forever
        })
        return abortWorker
      },
    }
  )
  assert.equal(getPendingPdfWorkerTaskCount(), 1)
  ac.abort()
  await assert.rejects(abortPromise, (err: unknown) => isWorkerCancelledError(err))
  assert.equal(getPendingPdfWorkerTaskCount(), 0)
  assert.equal(abortWorker!._isTerminated(), true)

  // Account switch / sign-out cancellation via cancelAndTerminatePdfWorker()
  const epochBefore = getPdfWorkerEpoch()
  let switchWorker: ReturnType<typeof createFakeWorker> | null = null
  const switchPromise = generatePdfWithWorker(
    'pdf:daily-single',
    { report },
    {
      customWorkerFactory: () => {
        switchWorker = createFakeWorker(() => {
          // Simulate slow in-flight task during sign-out
        })
        return switchWorker
      },
    }
  )
  cancelAndTerminatePdfWorker()
  assert.ok(getPdfWorkerEpoch() > epochBefore)
  await assert.rejects(switchPromise, (err: unknown) => isWorkerCancelledError(err))
  assert.equal(switchWorker!._isTerminated(), true)
  assert.equal(getPendingPdfWorkerTaskCount(), 0)

  // Epoch sanity check
  const e2 = advancePdfWorkerEpoch()
  assert.ok(e2 > epochBefore)
})

test('Phase 12: strict security, PWA, IndexedDB, Daily Entry, and Phase 11 postponement boundaries hold', () => {
  const workerSrc = fs.readFileSync(path.join(ROOT, 'src/lib/workers/workers/pdf.worker.ts'), 'utf8')
  const clientSrc = fs.readFileSync(path.join(ROOT, 'src/lib/workers/pdf-worker-client.ts'), 'utf8')
  const fallbackSrc = fs.readFileSync(path.join(ROOT, 'src/lib/workers/pdf-worker-fallback.ts'), 'utf8')

  // Zero Supabase, auth tokens, cookies, IndexedDB, or sync logic inside executable Worker module code
  for (const src of [workerSrc, clientSrc, fallbackSrc]) {
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(codeOnly, /supabase|SUPABASE_SERVICE_ROLE|indexedDB|daily-entry-db|pending_queue|fetch\(/i)
  }
  assert.match(workerSrc, /postMessage\(response,\s*\[buffer\]\)/)

  // Sidebar calls cancelAndTerminatePdfWorker() on Sign Out
  const sidebarSrc = fs.readFileSync(path.join(ROOT, 'src/components/layout/sidebar.tsx'), 'utf8')
  assert.match(sidebarSrc, /cancelAndTerminatePdfWorker\(\)/)

  // Existing Phase 9 SW & Phase 10 IndexedDB strictly untouched
  const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8')
  assert.doesNotMatch(swSrc, /pdf\.worker|lib\/workers/i)
  const dbSrc = fs.readFileSync(path.join(ROOT, 'src/lib/offline/daily-entry-db.ts'), 'utf8')
  assert.match(dbSrc, /const DB_VERSION = 5/)
  assert.doesNotMatch(dbSrc, /lib\/workers/)
  const refRepoSrc = fs.readFileSync(path.join(ROOT, 'src/lib/offline/local-data/repository.ts'), 'utf8')
  assert.match(refRepoSrc, /clearEpoch = getReferenceCacheEpoch\(\)/)
})
