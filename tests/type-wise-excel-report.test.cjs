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

function makeRow({
  id,
  code,
  type = 'DB X 1',
  size = '9',
  brand = 'ORGAN',
  previous = 0,
  received = 0,
  delivery = 0,
  transfer_in = 0,
  transfer_out = 0,
  present = 0,
  bnr = 0,
}) {
  return {
    needle_item_id: id,
    item_code: code,
    needle_type: type,
    size_dia: size,
    brand,
    previous,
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

test('aggregateTypeWiseRows: includes only items with daily qualifying transactions', () => {
  const reports = [
    makeReport({
      floorId: 'fA',
      category: 'RUNNING',
      rows: [
        makeRow({ id: 'n1', code: 'N001', previous: 500, received: 100, delivery: 20, present: 580 }),
        makeRow({ id: 'n2', code: 'N002', previous: 350, present: 350 }), // stock only -> exclude
        makeRow({ id: 'n3', code: 'N003', previous: 200, delivery: 25, present: 175 }), // issue only -> include
        makeRow({ id: 'n4', code: 'N004', previous: 200, received: 50, present: 250 }), // receive only -> include
        makeRow({ id: 'n5', code: 'N005', previous: 0, present: 0 }), // zero everything -> exclude
        makeRow({ id: 'n6', code: 'N006', previous: 100, received: 10, delivery: 10, present: 100 }), // equal in/out -> include
        makeRow({ id: 'n7', code: 'N007', previous: 50, delivery: 50, present: 0 }), // zero closing stock -> include
        makeRow({ id: 'n8', code: 'N008', previous: 120, transfer_in: 15, present: 135 }), // transfer_in only -> include
        makeRow({ id: 'n9', code: 'N009', previous: 120, transfer_out: 15, present: 105 }), // transfer_out only -> include
        makeRow({ id: 'n10', code: 'N010', previous: 80, bnr: 4, present: 80 }), // BNR only -> exclude
      ],
    }),
  ]

  const { sewingRows, idleRows } = aggregateTypeWiseRows(reports)
  assert.deepEqual(
    sewingRows.map((r) => r.item_code),
    ['N001', 'N003', 'N004', 'N006', 'N007', 'N008', 'N009']
  )
  assert.equal(idleRows.length, 0)
})

test('aggregateTypeWiseRows: reproduces SN-006/SN-013/SN-019/SN-029 filter case', () => {
  const reports = [
    makeReport({
      floorId: 'fA',
      category: 'RUNNING',
      rows: [
        makeRow({ id: 'sn6', code: 'SN-006', previous: 31, present: 31 }),
        makeRow({ id: 'sn13', code: 'SN-013', previous: 1335, delivery: 152, present: 1183 }),
        makeRow({ id: 'sn19', code: 'SN-019', previous: 282, delivery: 11, present: 271 }),
        makeRow({ id: 'sn29', code: 'SN-029', previous: 50, received: 100, present: 150 }),
      ],
    }),
  ]

  const { sewingRows } = aggregateTypeWiseRows(reports)
  assert.deepEqual(
    sewingRows.map((r) => ({
      item_code: r.item_code,
      received: r.received,
      issue: r.issue,
      currentStock: r.currentStock,
    })),
    [
      { item_code: 'SN-013', received: 0, issue: 152, currentStock: 1183 },
      { item_code: 'SN-019', received: 0, issue: 11, currentStock: 271 },
      { item_code: 'SN-029', received: 100, issue: 0, currentStock: 150 },
    ]
  )
})

test('aggregateTypeWiseRows: inactive selected floors still contribute to consolidated CURRENT STOCK (order-independent)', () => {
  const reportsAB = [
    makeReport({
      floorId: 'fA',
      category: 'NEW',
      rows: [
        makeRow({ id: 'n1', code: 'N001', previous: 500, received: 100, delivery: 20, present: 580 }),
        makeRow({ id: 'n2', code: 'N002', previous: 100, present: 100 }),
      ],
    }),
    makeReport({
      floorId: 'fB',
      category: 'NEW',
      rows: [
        makeRow({ id: 'n1', code: 'N001', previous: 300, present: 300 }), // inactive on fB, stock must still sum!
        makeRow({ id: 'n2', code: 'N002', previous: 200, present: 200 }),
      ],
    }),
  ]

  const resAB = aggregateTypeWiseRows(reportsAB)
  assert.equal(resAB.sewingRows.length, 1)
  assert.deepEqual(
    {
      item_code: resAB.sewingRows[0].item_code,
      received: resAB.sewingRows[0].received,
      issue: resAB.sewingRows[0].issue,
      currentStock: resAB.sewingRows[0].currentStock,
    },
    { item_code: 'N001', received: 100, issue: 20, currentStock: 880 }
  )

  // Reverse floor order (inactive floor first, active floor second)
  const resBA = aggregateTypeWiseRows([reportsAB[1], reportsAB[0]])
  assert.deepEqual(resBA.sewingRows, resAB.sewingRows)
})

test('aggregateTypeWiseRows: IDLE filtering is completely independent from NEW/RUNNING activity', () => {
  const reports = [
    makeReport({
      floorId: 'fA',
      category: 'RUNNING',
      rows: [
        // Same needle_item_id active in RUNNING must NOT qualify an inactive IDLE item
        makeRow({ id: 'shared-1', code: 'SN-001', received: 40, delivery: 10, present: 100 }),
      ],
    }),
    makeReport({
      floorId: 'fA',
      category: 'IDLE',
      rows: [
        makeRow({ id: 'shared-1', code: 'SN-001', previous: 75, present: 75 }), // inactive in IDLE -> exclude
        makeRow({ id: 'idle-2', code: 'IN-002', previous: 60, bnr: 2, present: 60 }), // BNR-only -> exclude
        makeRow({ id: 'idle-3', code: 'IN-003', previous: 50, transfer_in: 10, present: 60 }), // transfer_in -> include
      ],
    }),
  ]

  const { sewingRows, idleRows } = aggregateTypeWiseRows(reports)
  assert.deepEqual(sewingRows.map((r) => r.item_code), ['SN-001'])
  assert.deepEqual(idleRows.map((r) => r.item_code), ['IN-003'])
  assert.equal(idleRows[0].received, 10)
  assert.equal(idleRows[0].issue, 0)
  assert.equal(idleRows[0].currentStock, 60)
})

test('aggregateTypeWiseRows: historical/previous-only activity does not qualify items', () => {
  const { aggregateDailyTransactionsInMemory } = require('../src/lib/reports/shared-analytics-data.ts')

  const txs = [
    { id: 't1', floor_id: 'fA', needle_item_id: 'n1', transaction_date: '2026-12-22', transaction_type: 'RECEIVE', quantity: 500 },
    { id: 't2', floor_id: 'fA', needle_item_id: 'n1', transaction_date: '2026-12-22', transaction_type: 'ISSUE', quantity: 100 },
    { id: 't3', floor_id: 'fA', needle_item_id: 'n2', transaction_date: '2026-12-22', transaction_type: 'RECEIVE', quantity: 300 },
    { id: 't4', floor_id: 'fA', needle_item_id: 'n2', transaction_date: '2026-12-23', transaction_type: 'ISSUE', quantity: 20 },
  ]
  const agg = aggregateDailyTransactionsInMemory(txs, '2026-12-23')
  const a1 = agg.get('fA__n1')
  const a2 = agg.get('fA__n2')

  const reports = [
    makeReport({
      floorId: 'fA',
      category: 'RUNNING',
      rows: [
        makeRow({
          id: 'n1',
          code: 'HIST-ONLY',
          previous: a1.previous,
          received: a1.received,
          delivery: a1.delivery,
          transfer_in: a1.transfer_in,
          transfer_out: a1.transfer_out,
          present: a1.previous + a1.received + a1.transfer_in - a1.delivery - a1.transfer_out + a1.adjustment,
        }),
        makeRow({
          id: 'n2',
          code: 'TODAY-ACTIVE',
          previous: a2.previous,
          received: a2.received,
          delivery: a2.delivery,
          transfer_in: a2.transfer_in,
          transfer_out: a2.transfer_out,
          present: a2.previous + a2.received + a2.transfer_in - a2.delivery - a2.transfer_out + a2.adjustment,
        }),
      ],
    }),
  ]

  const { sewingRows } = aggregateTypeWiseRows(reports)
  assert.deepEqual(sewingRows.map((r) => r.item_code), ['TODAY-ACTIVE'])
  assert.equal(sewingRows[0].issue, 20)
  assert.equal(sewingRows[0].currentStock, 280)
})

test('generateTypeWiseReportWorkbook: exact 2 sheets, exact 8 headers, empty IDLE retained, totals exclude inactive items', async () => {
  const reports = [
    makeReport({
      floorId: 'fA',
      category: 'NEW',
      rows: [
        makeRow({ id: 'n1', code: 'SN-013', received: 100, delivery: 20, present: 180 }),
        makeRow({ id: 'n2', code: 'SN-099', previous: 900, present: 900 }), // inactive -> excluded from rows and TOTAL
      ],
    }),
    makeReport({
      floorId: 'fA',
      category: 'IDLE',
      rows: [
        makeRow({ id: 'i1', code: 'IN-001', previous: 50, present: 50 }), // inactive -> empty IDLE sheet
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
  assert.equal(wsMain.rowCount, 5) // title + date + header + 1 active item + TOTAL
  assert.equal(wsMain.getCell('A4').value, 'SN-013')
  assert.equal(wsMain.getCell('F4').value, 100)
  assert.equal(wsMain.getCell('G4').value, 20)
  assert.equal(wsMain.getCell('H4').value, 180)
  assert.equal(wsMain.getCell('A5').value, 'TOTAL')
  assert.equal(wsMain.getCell('F5').value, 100)
  assert.equal(wsMain.getCell('G5').value, 20)
  assert.equal(wsMain.getCell('H5').value, 180)

  // Empty IDLE sheet retains title, date, and headers cleanly (no TOTAL row)
  const wsIdle = wb.worksheets[1]
  assert.equal(wsIdle.rowCount, 3)
})

test('generateTypeWiseReportWorkbook: both worksheets retain structure when no qualifying items exist', async () => {
  const reports = [
    makeReport({
      floorId: 'fA',
      category: 'NEW',
      rows: [makeRow({ id: 'n1', code: 'SN-001', previous: 400, present: 400 })],
    }),
    makeReport({
      floorId: 'fA',
      category: 'IDLE',
      rows: [makeRow({ id: 'i1', code: 'IN-001', previous: 200, present: 200 })],
    }),
  ]

  const buffer = await generateTypeWiseReportWorkbook({ date: '2026-12-23', reports })
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)

  assert.equal(wb.worksheets.length, 2)
  assert.equal(wb.worksheets[0].name, 'TYPE WISE REPORT')
  assert.equal(wb.worksheets[0].rowCount, 3)
  assert.equal(wb.worksheets[1].name, 'IDLE NEEDLE')
  assert.equal(wb.worksheets[1].rowCount, 3)
})

test('filterAuthorizedFloorIds: unauthorized floors do not contribute to activity or stock aggregation', () => {
  const { filterAuthorizedFloorIds } = require('../src/lib/reports/shared-analytics-data.ts')

  const actor = {
    isSiteAdmin: false,
    profile: { floor_ids: ['fA'], floor_id: 'fA' },
  }
  const authorizedIds = filterAuthorizedFloorIds(actor, ['fA', 'fB'])
  assert.deepEqual(authorizedIds, ['fA'])

  const allReports = [
    makeReport({
      floorId: 'fA',
      category: 'NEW',
      rows: [makeRow({ id: 'n1', code: 'N001', previous: 100, present: 100 })], // inactive on authorized fA
    }),
    makeReport({
      floorId: 'fB',
      category: 'NEW',
      rows: [makeRow({ id: 'n1', code: 'N001', previous: 50, received: 25, present: 75 })], // active on unauthorized fB
    }),
  ]

  const authorizedReports = allReports.filter((r) => authorizedIds.includes(r.floorId))
  const { sewingRows } = aggregateTypeWiseRows(authorizedReports)
  assert.equal(sewingRows.length, 0, 'Unauthorized floor activity must not qualify N001')
})
