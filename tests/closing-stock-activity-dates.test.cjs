const assert = require('node:assert/strict')
const { test } = require('node:test')
const ExcelJS = require('exceljs')

const {
  calculateAgingDays,
  generateDailyStockReportWorkbook,
} = require('../src/lib/reports/excel-stock-report.ts')
const {
  fetchClosingStockActivityDates,
} = require('../src/lib/reports/shared-analytics-data.ts')

function makeReport({ floorId, floorName, locationName, category, rows }) {
  return {
    date: '2026-12-20',
    floorId,
    floorName,
    floorCode: floorName,
    locationName,
    category,
    operatorName: 'Tester',
    sourceNote: '✅ Actual data: 2026-12-20',
    requisitionNo: null,
    sheetStatus: 'posted',
    documentNo: 'QA/03/310',
    versionNo: '01/2026',
    rows,
    summary: {
      totalPrevious: rows.reduce((s, r) => s + r.previous, 0),
      totalReceived: rows.reduce((s, r) => s + r.received, 0),
      totalDelivery: rows.reduce((s, r) => s + r.delivery, 0),
      totalPresent: rows.reduce((s, r) => s + r.present, 0),
      totalBnr: rows.reduce((s, r) => s + r.bnr, 0),
    },
  }
}

function makeRow(id, code, present, unitPrice = 0.1) {
  return {
    needle_item_id: id,
    item_code: code,
    needle_type: 'DB X 1',
    size_dia: '9',
    brand: 'ORGAN',
    previous: present,
    received: 0,
    delivery: 0,
    present,
    bnr: 0,
    req_no: null,
    transfer_in: 0,
    transfer_out: 0,
    last_transfer_note: null,
    sl: 1,
    unit_price_usd: unitPrice,
    custom: null,
    note: null,
  }
}

test('calculateAgingDays: pure calendar-day math and edge cases', () => {
  assert.equal(calculateAgingDays('2026-12-21', '2026-12-10'), 11)
  assert.equal(calculateAgingDays('2026-12-21', '2026-12-21'), 0)
  assert.equal(calculateAgingDays('2024-03-01', '2024-02-28'), 2) // leap year
  assert.equal(calculateAgingDays('2026-12-21', null), null)
  assert.equal(calculateAgingDays('2026-12-21', undefined), null)
  assert.equal(calculateAgingDays('2026-12-21', ''), null)
  assert.equal(calculateAgingDays('2026-12-21', '2026-12-25'), null) // future date never negative
})

test('fetchClosingStockActivityDates: separates floor/category/item, filters type & cutoff, paginates > 500 rows', async () => {
  const datasets = {
    needle_new_transactions: [
      { id: 'n1', floor_id: 'f1', needle_item_id: 'item-1', transaction_date: '2026-11-10', transaction_type: 'RECEIVE' },
      { id: 'n2', floor_id: 'f1', needle_item_id: 'item-1', transaction_date: '2026-12-15', transaction_type: 'RECEIVE' },
      { id: 'n3', floor_id: 'f1', needle_item_id: 'item-1', transaction_date: '2026-12-25', transaction_type: 'RECEIVE' }, // after cutoff
      { id: 'n4', floor_id: 'f1', needle_item_id: 'item-1', transaction_date: '2026-12-18', transaction_type: 'TRANSFER_IN' }, // ignored
      { id: 'n5', floor_id: 'f1', needle_item_id: 'item-1', transaction_date: '2026-12-01', transaction_type: 'ISSUE' },
      { id: 'n6', floor_id: 'f1', needle_item_id: 'item-1', transaction_date: '2026-12-10', transaction_type: 'ISSUE' },
      { id: 'n7', floor_id: 'f1', needle_item_id: 'item-1', transaction_date: '2026-12-19', transaction_type: 'ADJUSTMENT_OUT' }, // ignored
    ],
    needle_running_transactions: [
      ...Array.from({ length: 1200 }, (_, i) => ({
        id: `r-${String(i).padStart(5, '0')}`,
        floor_id: 'f1',
        needle_item_id: 'item-1',
        transaction_date: '2026-11-01',
        transaction_type: 'RECEIVE',
      })),
      // Late record past 1000-row mark
      { id: 'r-99999', floor_id: 'f1', needle_item_id: 'item-1', transaction_date: '2026-12-12', transaction_type: 'ISSUE' },
    ],
    needle_idle_transactions: [
      { id: 'i1', floor_id: 'f2', needle_item_id: 'idle-1', transaction_date: '2026-10-05', transaction_type: 'RECEIVE' },
    ],
  }

  const mockAdmin = {
    from(table) {
      let floorFilter = null
      let typeFilter = null
      let maxDate = null
      const builder = {
        select() { return builder },
        in(col, vals) {
          if (col === 'floor_id') floorFilter = new Set(vals)
          if (col === 'transaction_type') typeFilter = new Set(vals)
          return builder
        },
        lte(col, val) {
          if (col === 'transaction_date') maxDate = val
          return builder
        },
        order() { return builder },
        async range(from, to) {
          const all = (datasets[table] || []).filter((r) => {
            if (floorFilter && !floorFilter.has(r.floor_id)) return false
            if (typeFilter && !typeFilter.has(r.transaction_type)) return false
            if (maxDate && r.transaction_date > maxDate) return false
            return true
          })
          return { data: all.slice(from, to + 1), error: null }
        },
      }
      return builder
    },
  }

  const map = await fetchClosingStockActivityDates({
    cutoffDate: '2026-12-21',
    newReports: [{ floorId: 'f1' }],
    runningReports: [{ floorId: 'f1' }],
    idleReports: [{ floorId: 'f2' }],
    admin: mockAdmin,
  })

  // NEW on f1 / item-1
  assert.deepEqual(map.get('f1__NEW__item-1'), {
    lastReceiveDate: '2026-12-15',
    lastDeliveryDate: '2026-12-10',
  })

  // RUNNING on f1 / item-1 (must include paginated row past 1000)
  assert.deepEqual(map.get('f1__RUNNING__item-1'), {
    lastReceiveDate: '2026-11-01',
    lastDeliveryDate: '2026-12-12',
  })

  // IDLE on f2 / idle-1 (no ISSUE)
  assert.deepEqual(map.get('f2__IDLE__idle-1'), {
    lastReceiveDate: '2026-10-05',
    lastDeliveryDate: null,
  })
})

test('generateDailyStockReportWorkbook: appends 3 columns cleanly to both sheets without changing existing values', async () => {
  const newRep = makeReport({
    floorId: 'f1',
    floorName: 'A-FLOOR',
    locationName: 'BLDG-02',
    category: 'NEW',
    rows: [
      makeRow('n1', 'SN-001', 100, 0.25),
      makeRow('n2', 'SN-002', 50, 0.5),
    ],
  })
  const runRep = makeReport({
    floorId: 'f1',
    floorName: 'A-FLOOR',
    locationName: 'BLDG-02',
    category: 'RUNNING',
    rows: [makeRow('n1', 'SN-001', 20, 0.25)],
  })
  const idleRep = makeReport({
    floorId: 'f2',
    floorName: 'B-FLOOR',
    locationName: 'BLDG-01',
    category: 'IDLE',
    rows: [
      makeRow('i1', 'IN-001', 15, 0.1),
      makeRow('i2', 'IN-002', 5, 0.1),
    ],
  })

  const activityDates = new Map([
    ['f1__NEW__n1', { lastReceiveDate: '2026-12-15', lastDeliveryDate: '2026-12-10' }],
    ['f1__RUNNING__n1', { lastReceiveDate: '2026-12-20', lastDeliveryDate: '2026-12-21' }], // today -> aging 0
    ['f2__IDLE__i1', { lastReceiveDate: '2026-11-01', lastDeliveryDate: '2026-12-01' }],
    ['f2__IDLE__i2', { lastReceiveDate: null, lastDeliveryDate: '2026-12-25' }], // future -> aging —
  ])

  const buffer = await generateDailyStockReportWorkbook({
    date: '2026-12-20', // intentionally different from todayDate
    newReports: [newRep],
    runningReports: [runRep],
    idleReports: [idleRep],
    activityDates,
    todayDate: '2026-12-21',
  })

  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)

  // SEWING NEEDLE sheet
  const wsS = wb.getWorksheet('SEWING NEEDLE')
  assert.equal(wsS.getCell('K1').value, 'LAST RECEIVE DATE')
  assert.equal(wsS.getCell('L1').value, 'LAST DELIVERY DATE')
  assert.equal(wsS.getCell('M1').value, 'AGING (DAYS)')

  // Row 2: NEW / SN-001
  assert.equal(wsS.getCell('I2').value, 100)
  assert.equal(wsS.getCell('J2').value, 25)
  assert.equal(wsS.getCell('K2').value, '2026-12-15')
  assert.equal(wsS.getCell('L2').value, '2026-12-10')
  assert.equal(wsS.getCell('M2').value, 11) // 2026-12-21 - 2026-12-10

  // Row 3: NEW / SN-002 (missing dates)
  assert.equal(wsS.getCell('K3').value, '—')
  assert.equal(wsS.getCell('L3').value, '—')
  assert.equal(wsS.getCell('M3').value, '—')

  // Row 4: NEW Total
  assert.equal(wsS.getCell('B4').value, 'NEW Total')
  assert.equal(wsS.getCell('I4').value, 150)
  assert.equal(wsS.getCell('J4').value, 50)
  assert.equal(wsS.getCell('K4').border.thin === undefined, true)
  assert.equal(wsS.getCell('M4').fill.fgColor.argb, 'FFE2E8F0')

  // Row 5: REGULAR / SN-001 (delivered today -> aging 0)
  assert.equal(wsS.getCell('K5').value, '2026-12-20')
  assert.equal(wsS.getCell('L5').value, '2026-12-21')
  assert.equal(wsS.getCell('M5').value, 0)

  // IDLE NEEDLE sheet
  const wsI = wb.getWorksheet('IDLE NEEDLE')
  assert.equal(wsI.getCell('G1').value, 'LAST RECEIVE DATE')
  assert.equal(wsI.getCell('H1').value, 'LAST DELIVERY DATE')
  assert.equal(wsI.getCell('I1').value, 'AGING (DAYS)')

  // Row 2: IN-001
  assert.equal(wsI.getCell('F2').value, 15)
  assert.equal(wsI.getCell('G2').value, '2026-11-01')
  assert.equal(wsI.getCell('H2').value, '2026-12-01')
  assert.equal(wsI.getCell('I2').value, 20)

  // Row 3: IN-002 (future date -> never negative)
  assert.equal(wsI.getCell('G3').value, '—')
  assert.equal(wsI.getCell('H3').value, '2026-12-25')
  assert.equal(wsI.getCell('I3').value, '—')
})
