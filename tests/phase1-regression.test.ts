import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { fetchAllRowsPaginated } from '../src/lib/supabase/pagination'
import {
  getDhakaBusinessDateParts,
  getDhakaMonthStr,
  getDhakaTodayStr,
  shiftIsoDate,
} from '../src/lib/date/dhaka'
import {
  computeAvailableStockForDelivery,
  computeEntryRowStockFromTransactions,
  computePresentBalance,
} from '../src/lib/stock/calculation'
import {
  canExportDailyCategory,
  canExportMonthlyCategory,
} from '../src/lib/permissions/report-export'
import { extractNonMovingItems } from '../src/lib/dashboard/dashboard-aggregations'

const ROOT = process.cwd()

// -----------------------------------------------------------------------------
// 1. PAGINATION-001 / DATA-001
// -----------------------------------------------------------------------------

for (const totalRows of [0, 499, 500, 501, 999, 1000, 1001, 2505]) {
  test(`fetchAllRowsPaginated retrieves exact count for ${totalRows} rows`, async () => {
    const dataset = Array.from({ length: totalRows }, (_, i) => ({
      id: `row-${String(i).padStart(5, '0')}`,
      value: i,
    }))
    let callCount = 0

    const result = await fetchAllRowsPaginated<{ id: string; value: number }>(
      () => ({
        range: async (from: number, to: number) => {
          callCount += 1
          return {
            data: dataset.slice(from, to + 1),
            error: null,
          }
        },
      }),
      500
    )

    assert.equal(result.length, totalRows)
    assert.deepEqual(result, dataset)
    assert.ok(callCount >= 1)
  })
}

test('fetchAllRowsPaginated aborts and throws on mid-pagination error without returning partial rows', async () => {
  const dataset = Array.from({ length: 1200 }, (_, i) => ({ id: i }))
  let callCount = 0

  await assert.rejects(
    async () => {
      await fetchAllRowsPaginated(
        () => ({
          range: async (from: number, to: number) => {
            callCount += 1
            if (callCount === 3) {
              return { data: null, error: { message: 'Mid-page read timeout', code: '57014' } }
            }
            return { data: dataset.slice(from, to + 1), error: null }
          },
        }),
        500
      )
    },
    (err: any) => err?.message === 'Mid-page read timeout'
  )

  assert.equal(callCount, 3)
})

// -----------------------------------------------------------------------------
// 2. STOCK-001: Authoritative formula & parity (with ADJUSTMENT_IN / ADJUSTMENT_OUT)
// -----------------------------------------------------------------------------

test('computeEntryRowStockFromTransactions matches server/client/offline formula including adjustments', () => {
  const txs = [
    { transaction_date: '2026-12-01', transaction_type: 'OPENING', quantity: 100 },
    { transaction_date: '2026-12-02', transaction_type: 'ADJUSTMENT_IN', quantity: 15 },
    { transaction_date: '2026-12-03', transaction_type: 'ADJUSTMENT_OUT', quantity: 5 },
    { transaction_date: '2026-12-05', transaction_type: 'RECEIVE', quantity: 20, req_no: 'REQ-1' },
    { transaction_date: '2026-12-05', transaction_type: 'ISSUE', quantity: 10 },
    { transaction_date: '2026-12-05', transaction_type: 'TRANSFER_IN', quantity: 8, notes: 'From Floor 1' },
    { transaction_date: '2026-12-05', transaction_type: 'TRANSFER_OUT', quantity: 3 },
    { transaction_date: '2026-12-05', transaction_type: 'ADJUSTMENT_IN', quantity: 12 },
    { transaction_date: '2026-12-05', transaction_type: 'ADJUSTMENT_OUT', quantity: 4 },
  ]

  const row = computeEntryRowStockFromTransactions(txs, '2026-12-05')
  assert.equal(row.previous, 110) // 100 + 15 - 5
  assert.equal(row.received, 20)
  assert.equal(row.delivery, 10)
  assert.equal(row.transfer_in, 8)
  assert.equal(row.transfer_out, 3)
  assert.equal(row.adjustment, 8) // 12 - 4
  assert.equal(row.present, 133) // 110 + 20 + 8 - 10 - 3 + 8
  assert.equal(row.req_no, 'REQ-1')
  assert.equal(row.last_transfer_note, 'From Floor 1')

  const availableForDelivery = computeAvailableStockForDelivery({
    previous: row.previous,
    received: row.received,
    transfer_in: row.transfer_in,
    transfer_out: row.transfer_out,
    adjustment: row.adjustment,
  })
  assert.equal(availableForDelivery, 143) // 110 + 20 + 8 - 3 + 8

  assert.equal(
    computePresentBalance({
      previous: 10,
      received: 5,
      delivery: 4,
      transfer_in: 2,
      transfer_out: 1,
      adjustment: -3,
    }),
    9
  )
})

// -----------------------------------------------------------------------------
// 3. DATE-001: Asia/Dhaka business timezone boundaries & rollover
// -----------------------------------------------------------------------------

test('Asia/Dhaka timezone helper resolves midnight and cross-UTC boundaries accurately', () => {
  // 2026-05-01 23:59:59 Asia/Dhaka == 2026-05-01T17:59:59Z
  assert.equal(getDhakaTodayStr(new Date('2026-05-01T17:59:59Z')), '2026-05-01')

  // 2026-05-02 00:00:00 Asia/Dhaka == 2026-05-01T18:00:00Z
  assert.equal(getDhakaTodayStr(new Date('2026-05-01T18:00:00Z')), '2026-05-02')

  // 2026-05-02 00:15:00 Asia/Dhaka == 2026-05-01T18:15:00Z
  assert.equal(getDhakaTodayStr(new Date('2026-05-01T18:15:00Z')), '2026-05-02')

  // 2026-05-02 05:59:59 Asia/Dhaka == 2026-05-01T23:59:59Z (UTC day still May 1, Dhaka already May 2)
  assert.equal(getDhakaTodayStr(new Date('2026-05-01T23:59:59Z')), '2026-05-02')

  // 2026-05-02 06:00:00 Asia/Dhaka == 2026-05-02T00:00:00Z
  assert.equal(getDhakaTodayStr(new Date('2026-05-02T00:00:00Z')), '2026-05-02')

  // Year & month rollover at 2027-01-01 00:30:00 +06:00 == 2026-12-31T18:30:00Z
  const nyParts = getDhakaBusinessDateParts(new Date('2026-12-31T18:30:00Z'))
  assert.equal(nyParts.date, '2027-01-01')
  assert.equal(nyParts.year, 2027)
  assert.equal(nyParts.month, 1)
  assert.equal(getDhakaMonthStr(new Date('2026-12-31T18:30:00Z')), '2027-01')

  // Pure calendar shifting
  assert.equal(shiftIsoDate('2026-03-01', -1), '2026-02-28')
  assert.equal(shiftIsoDate('2024-03-01', -1), '2024-02-29')
  assert.equal(shiftIsoDate('2026-01-01', -30), '2025-12-02')
})

test('extractNonMovingItems calculates 60-day cutoff consistently in pure calendar dates', () => {
  const res = extractNonMovingItems({
    selectedDate: '2026-05-02',
    dailyReports: [
      {
        date: '2026-05-02',
        floorId: 'f1',
        floorName: 'Floor 1',
        floorCode: 'F1',
        locationName: null,
        category: 'RUNNING',
        operatorName: 'Op',
        sourceNote: 'Actual',
        requisitionNo: null,
        sheetStatus: 'draft',
        rows: [
          {
            needle_item_id: 'n1',
            item_code: 'CODE-1',
            needle_type: 'DBx1',
            size_dia: '14',
            brand: 'Organ',
            previous: 50,
            received: 0,
            delivery: 0,
            present: 50,
            bnr: 0,
            req_no: null,
            transfer_in: 0,
            transfer_out: 0,
            sl: 1,
            unit_price_usd: null,
            custom: null,
            note: null,
          },
        ],
        summary: { totalPrevious: 50, totalReceived: 0, totalDelivery: 0, totalPresent: 50, totalBnr: 0 },
        documentNo: 'QA/03/310',
        versionNo: '01/2026',
      },
    ],
    itemLastMovementMap: new Map([
      ['f1__RUNNING__n1', { lastDate: '2026-03-02', firstDate: '2026-01-01' }],
    ]),
  })

  assert.equal(res.nonMovingItems.length, 1)
  assert.equal(res.nonMovingItems[0].daysWithoutMovement, 61)
})

// -----------------------------------------------------------------------------
// 4. RBAC-002: Category export permission checks
// -----------------------------------------------------------------------------

test('canExportDailyCategory & canExportMonthlyCategory enforce category-scoped RBAC', () => {
  const runningOnlyUser = {
    isSiteAdmin: false,
    permissions: ['report_studio.regular.view', 'needle.daily_report.view', 'needle.monthly_report.view'],
  }
  assert.equal(canExportDailyCategory(runningOnlyUser, 'RUNNING', { allowStudio: true }), true)
  assert.equal(canExportDailyCategory(runningOnlyUser, 'NEW', { allowStudio: true }), false)
  assert.equal(canExportDailyCategory(runningOnlyUser, 'IDLE', { allowStudio: true }), false)

  assert.equal(canExportMonthlyCategory(runningOnlyUser, 'RUNNING', { allowStudio: true }), true)
  assert.equal(canExportMonthlyCategory(runningOnlyUser, 'NEW', { allowStudio: true }), false)
  assert.equal(canExportMonthlyCategory(runningOnlyUser, 'IDLE', { allowStudio: true }), false)

  const studioOnlyUser = {
    isSiteAdmin: false,
    permissions: ['report_studio.regular.view'],
  }
  assert.equal(canExportDailyCategory(studioOnlyUser, 'RUNNING', { allowStudio: true }), false)
  assert.equal(canExportMonthlyCategory(studioOnlyUser, 'RUNNING', { allowStudio: true }), false)

  const siteAdmin = { isSiteAdmin: true, permissions: [] }
  assert.equal(canExportDailyCategory(siteAdmin, 'IDLE', { allowStudio: false }), true)
  assert.equal(canExportMonthlyCategory(siteAdmin, 'NEW', { allowStudio: false }), true)
})

// -----------------------------------------------------------------------------
// 5. Phase 1 Structural & SQL Remediation Guards
// -----------------------------------------------------------------------------

test('Phase 1 security and schema remediation structural guarantees hold', () => {
  const dailyEntrySrc = fs.readFileSync(path.join(ROOT, 'src/app/actions/daily-entry.ts'), 'utf8')
  assert.equal(/\bneedle_floor_assignments\b/.test(dailyEntrySrc), false, 'Legacy needle_floor_assignments must not remain')
  assert.equal(/\bneedle_idle_floor_assignments\b/.test(dailyEntrySrc), false, 'Legacy needle_idle_floor_assignments must not remain')
  assert.equal(
    dailyEntrySrc.includes('updateSheetRequisitionNoAction') &&
      dailyEntrySrc.includes('updateRowRequisitionNoAction') &&
      (dailyEntrySrc.includes('canAccessCategory(actor, params.category)') ||
        dailyEntrySrc.includes('canAccessCategory(actor.profile.id, actor.isSiteAdmin, params.category)')),
    true
  )

  const dailyRepSvc = fs.readFileSync(path.join(ROOT, 'src/lib/reports/daily-report-service.ts'), 'utf8')
  const monthlyRepSvc = fs.readFileSync(path.join(ROOT, 'src/lib/reports/monthly-report-service.ts'), 'utf8')
  assert.equal(dailyRepSvc.includes('isSiteAdmin: true'), false, 'PRIV-001 daily report admin fallback must be removed')
  assert.equal(monthlyRepSvc.includes('isSiteAdmin: true'), false, 'PRIV-001 monthly report admin fallback must be removed')

  const apiReportRoutes = [
    'src/app/api/reports/regular-daily-stock-excel/route.ts',
    'src/app/api/reports/regular-monthly-stock-excel/route.ts',
    'src/app/api/reports/present-balance-excel/route.ts',
    'src/app/api/reports/regular-closing-stock-excel/route.ts',
    'src/app/api/reports/stock-excel/route.ts',
  ]
  for (const rel of apiReportRoutes) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.equal(content.includes('getCurrentUserFull'), false, `${rel} must use getActiveApiActor`)
    assert.equal(content.includes('getActiveApiActor'), true, `${rel} must call getActiveApiActor`)
  }

  const sql1c = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261215000002_phase1c_security_rls_rpc_hardening.sql'),
    'utf8'
  )
  assert.equal(sql1c.includes("v_role_is_system IS TRUE AND v_role_name = 'Site Admin'"), true)
  assert.equal(sql1c.includes('DROP POLICY IF EXISTS authenticated_write_nrt ON public.needle_running_transactions;'), true)
  assert.equal(sql1c.includes('REVOKE ALL ON FUNCTION %s FROM authenticated;'), true)
  assert.equal(sql1c.includes('GRANT EXECUTE ON FUNCTION %s TO service_role;'), true)
})
