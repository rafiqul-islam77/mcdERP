const assert = require('node:assert/strict')
const { test } = require('node:test')
const ExcelJS = require('exceljs')

const {
  aggregateTypeWiseRows,
  generateTypeWiseReportWorkbook,
} = require('../src/lib/reports/excel-type-wise-report.ts')

function makeReport({ floorId, category, rows }) {
  return {
    date: '2026-12-23',
    floorId,
    floorName: floorId,
    floorCode: floorId,
    locationName: null,
    category,
    operatorName: 'Tester',
    sourceNote: null,
    requisitionNo: null,
    sheetStatus: 'posted',
    documentNo: 'QA/03/310',
    versionNo: '01/2026',
    rows,
    summary: { totalPrevious: 0, totalReceived: 0, totalDelivery: 0, totalPresent: 0, totalBnr: 0 },
  }
}

function makeRow({ id, code, type = 'DB X 1', size = '9', brand = 'ORGAN', received = 0, delivery = 0, transfer_in = 0, transfer_out = 0, present = 0, bnr = 0 }) {
  return {
    needle_item_id: id,
    item_code: code,
    needle_type: type,
    size_dia: size,
    brand,
    previous: 0,
    received,
    delivery,
    transfer_in,
    transfer_out,
    present,
    bnr,
    req_no: null,
    last_transfer_note: null,
    sl: 1,
    unit_price_usd: 0.1,
    custom: null,
    note: null,
  }
}

test('aggregateTypeWiseRows: consolidates NEW + RUNNING, includes transfers, excludes BNR, separates IDLE', () => {
  const reports = [
    makeReport({
      floorId: 'fA',
      category: 'NEW',
      rows: [
        makeRow({ id: 'n1', code: 'SN-013', received: 100, delivery: 20, present: 180, bnr: 5 }),
        // Different needle_item_id with same description must NOT merge
        makeRow({ id: 'n2', code: 'SN-014', received: 10, delivery: 2, present: 50 }),
      ],
    }),
    makeReport({
      floorId: 'fA',
      category: 'RUNNING',
      rows: [
        makeRow({ id: 'n1', code: 'SN-013', received: 50, delivery: 10, transfer_out: 15, present: 90, bnr: 3 }),
      ],
    }),
    makeReport({
      floorId: 'fB',
      category: 'NEW',
      rows: [
        makeRow({ id: 'n1', code: 'SN-013', received: 200, delivery: 30, transfer_in: 15, present: 270 }),
      ],
    }),
    makeReport({
      floorId: 'fB',
      category: 'RUNNING',
      rows: [
        makeRow({ id: 'n1', code: 'SN-013', received: 100, delivery: 40, present: 160 }),
      ],
    }),
    makeReport({
      floorId: 'fI',
      category: 'IDLE',
      rows: [
        makeRow({ id: 'i1', code: 'IN-001', type: 'DC X 1', size: '11', brand: 'GROZ', received: 25, delivery: 5, present: 80 }),
      ],
    }),
  ]

  const { sewingRows, idleRows } = aggregateTypeWiseRows(reports)

  assert.equal(sewingRows.length, 2, 'Expected 2 distinct sewing items (SN-013, SN-014)')
  assert.equal(idleRows.length, 1, 'Expected 1 idle item (IN-001)')

  const sn013 = sewingRows.find((r) => r.item_code === 'SN-013')
  assert.equal(sn013.received, 465) // 100 + 50 + 200 + 15(transfer_in) + 100
  assert.equal(sn013.issue, 115) // 20 + 10 + 15(transfer_out) + 30 + 40 (BNR excluded!)
  assert.equal(sn013.currentStock, 700) // 180 + 90 + 270 + 160

  const in001 = idleRows[0]
  assert.equal(in001.item_code, 'IN-001')
  assert.equal(in001.received, 25)
  assert.equal(in001.issue, 5)
  assert.equal(in001.currentStock, 80)
})

test('generateTypeWiseReportWorkbook: exact 2 sheets, exact 8 headers, empty IDLE retained, totals row', async () => {
  const reports = [
    makeReport({
      floorId: 'fA',
      category: 'NEW',
      rows: [
        makeRow({ id: 'n1', code: 'SN-013', received: 100, delivery: 20, present: 180 }),
      ],
    }),
  ]

  const buffer = await generateTypeWiseReportWorkbook({
    date: '2026-12-23',
    reports,
  })

  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)

  assert.equal(wb.worksheets.length, 2)
  assert.equal(wb.worksheets[0].name, 'TYPE WISE REPORT')
  assert.equal(wb.worksheets[1].name, 'IDLE NEEDLE')

  const expectedHeaders = [
    'ITEM CODE',
    'NEEDLE TYPE',
    'SIZE/DIA',
    'BRAND',
    'UNIT',
    'RECEIVED',
    'ISSUE',
    'CURRENT STOCK',
  ]

  for (const ws of wb.worksheets) {
    assert.equal(ws.getCell('A1').value, ws.name)
    assert.equal(ws.getCell('A2').value, 'Report Date: 2026-12-23')
    for (let c = 1; c <= 8; c++) {
      assert.equal(ws.getRow(3).getCell(c).value, expectedHeaders[c - 1])
    }
  }

  const wsMain = wb.worksheets[0]
  assert.equal(wsMain.getCell('A4').value, 'SN-013')
  assert.equal(wsMain.getCell('F4').value, 100)
  assert.equal(wsMain.getCell('G4').value, 20)
  assert.equal(wsMain.getCell('H4').value, 180)
  assert.equal(wsMain.getCell('A5').value, 'TOTAL')
  assert.equal(wsMain.getCell('F5').value, 100)
  assert.equal(wsMain.getCell('G5').value, 20)
  assert.equal(wsMain.getCell('H5').value, 180)

  // Empty IDLE sheet retains headers cleanly
  const wsIdle = wb.worksheets[1]
  assert.equal(wsIdle.rowCount, 3)
})
