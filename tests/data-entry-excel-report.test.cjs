const assert = require('node:assert/strict')
const { test } = require('node:test')
const ExcelJS = require('exceljs')

const {
  resolveCampusName,
  formatDataEntryFloorDisplay,
  getIsoWeekNumber,
  buildDataEntryRows,
  generateDataEntryWorkbook,
} = require('../src/lib/reports/excel-data-entry.ts')

test('resolveCampusName: exact floor identity matching (no partial collisions)', () => {
  // CAMPUS-1 floors
  for (const name of [
    'A Floor',
    'B Floor',
    'C Floor',
    'D Floor',
    'E Floor',
    'J Floor',
    'K Floor',
    'L Floor',
    'M Floor',
    'Sample Floor',
    'EMB Floor',
    'A Floor (Building 02)',
  ]) {
    assert.equal(resolveCampusName(name, null), 'CAMPUS-1', `Expected ${name} -> CAMPUS-1`)
  }

  for (const code of ['A', 'B', 'FL-A', 'FL-E', 'FL-J', 'FL-M', 'FL-SAMPLE', 'FL-EMB', 'EMB']) {
    assert.equal(resolveCampusName('Other', code), 'CAMPUS-1', `Expected code ${code} -> CAMPUS-1`)
  }

  // CAMPUS-2 floors (including potential prefix collisions like ADMIN, AT, etc.)
  for (const name of ['F Floor', 'G Floor', 'H Floor', 'I Floor', 'Training Centre', 'Admin Floor', 'AT Floor']) {
    assert.equal(resolveCampusName(name, null), 'CAMPUS-2', `Expected ${name} -> CAMPUS-2`)
  }
  assert.equal(resolveCampusName('ADMIN', 'ADMIN'), 'CAMPUS-2')
  assert.equal(resolveCampusName('AT', 'FL-AT'), 'CAMPUS-2')
})

test('getIsoWeekNumber: pure UTC calendar ISO week', () => {
  assert.equal(getIsoWeekNumber('2026-01-01'), 1)
  assert.equal(getIsoWeekNumber('2026-12-23'), 52)
})

function makeFixtures() {
  const floorMetaMap = new Map([
    ['fA', { floorName: 'A Floor', floorCode: 'FL-A', locationName: 'Building 02', sortOrder: 1 }],
    ['fB', { floorName: 'B Floor', floorCode: 'FL-B', locationName: 'Building 02', sortOrder: 2 }],
    ['fF', { floorName: 'F Floor', floorCode: 'FL-F', locationName: 'Building 01', sortOrder: 3 }],
    ['fI', { floorName: 'I Floor', floorCode: 'FL-I', locationName: 'Building 01', sortOrder: 4 }],
  ])

  const normalItemsMap = new Map([
    ['n1', { id: 'n1', item_code: 'SN-013', needle_type: 'DB X 1', size_dia: '8', unit_price_usd: 0.0663 }],
  ])

  const idleItemsMap = new Map([
    ['i1', { id: 'i1', item_code: 'IN-001', needle_type: 'DC X 1', size_dia: '9', unit_price_usd: 0.12 }],
  ])

  const date = '2026-12-23'

  const newTransactions = [
    { id: 't-new-r', floor_id: 'fA', needle_item_id: 'n1', transaction_date: date, transaction_type: 'RECEIVE', quantity: 100, req_no: 'REQ-100' },
    { id: 't-new-i', floor_id: 'fA', needle_item_id: 'n1', transaction_date: date, transaction_type: 'ISSUE', quantity: 25, req_no: null },
  ]

  const runningTransactions = [
    { id: 't-run-r', floor_id: 'fA', needle_item_id: 'n1', transaction_date: date, transaction_type: 'RECEIVE', quantity: 200, req_no: 'REQ-200' },
    { id: 't-run-i', floor_id: 'fA', needle_item_id: 'n1', transaction_date: date, transaction_type: 'ISSUE', quantity: 30, req_no: null },
    // Transfer 1: CAMPUS-1 (A) -> CAMPUS-1 (B), qty 50
    { id: 't-tr1-out', floor_id: 'fA', needle_item_id: 'n1', transaction_date: date, transaction_type: 'TRANSFER_OUT', quantity: 50, transfer_group_id: 'tg-1' },
    { id: 't-tr1-in', floor_id: 'fB', needle_item_id: 'n1', transaction_date: date, transaction_type: 'TRANSFER_IN', quantity: 50, transfer_group_id: 'tg-1' },
    // Duplicate ledger id guard test
    { id: 't-tr1-out', floor_id: 'fA', needle_item_id: 'n1', transaction_date: date, transaction_type: 'TRANSFER_OUT', quantity: 50, transfer_group_id: 'tg-1' },
    // Transfer 2: CAMPUS-2 (F) -> CAMPUS-1 (A), qty 100
    { id: 't-tr2-out', floor_id: 'fF', needle_item_id: 'n1', transaction_date: date, transaction_type: 'TRANSFER_OUT', quantity: 100, transfer_group_id: 'tg-2' },
    { id: 't-tr2-in', floor_id: 'fA', needle_item_id: 'n1', transaction_date: date, transaction_type: 'TRANSFER_IN', quantity: 100, transfer_group_id: 'tg-2' },
    // Wrong date (must be excluded)
    { id: 't-old', floor_id: 'fA', needle_item_id: 'n1', transaction_date: '2026-12-22', transaction_type: 'RECEIVE', quantity: 999 },
  ]

  const idleTransactions = [
    { id: 't-idle-r', floor_id: 'fI', needle_item_id: 'i1', transaction_date: date, transaction_type: 'RECEIVE', quantity: 15, req_no: 'REQ-IDLE' },
    { id: 't-idle-i', floor_id: 'fI', needle_item_id: 'i1', transaction_date: date, transaction_type: 'ISSUE', quantity: 4 },
  ]

  const bnrRecords = [
    { id: 'b-new', floor_id: 'fA', needle_item_id: 'n1', record_date: date, category: 'NEW', quantity: 5 },
    { id: 'b-run', floor_id: 'fA', needle_item_id: 'n1', record_date: date, category: 'RUNNING', quantity: 3 },
  ]

  return { date, floorMetaMap, normalItemsMap, idleItemsMap, newTransactions, runningTransactions, idleTransactions, bnrRecords }
}

test('buildDataEntryRows: all categories, TYPE, quantities, BNR, directional transfers, IDLE separation', () => {
  const f = makeFixtures()

  const { sewingRows, idleRows } = buildDataEntryRows({
    ...f,
    authorizedFloorIds: ['fA', 'fB', 'fF', 'fI'],
  })

  // IDLE separated cleanly
  assert.equal(idleRows.length, 2)
  assert.equal(idleRows[0].campusName, 'CAMPUS-2')
  assert.equal(idleRows[0].itemCode, 'IN-001')

  // Expected sewing rows: 2 NEW + 2 RUNNING + 2 BNR + 4 transfer sides (deduped) = 10
  assert.equal(sewingRows.length, 10)

  const find = (pred) => sewingRows.find(pred)

  // NEW Receive
  const newR = find((r) => r.category === 'NEW' && r.type === 'RCVD')
  assert.equal(newR.received, 100)
  assert.equal(newR.issue, null)
  assert.equal(newR.bnr, null)
  assert.equal(newR.transferQty, null)
  assert.equal(newR.requisitionNo, 'REQ-100')

  // NEW Issue
  const newI = find((r) => r.category === 'NEW' && r.type === 'DLVD')
  assert.equal(newI.received, null)
  assert.equal(newI.issue, 25)
  assert.equal(newI.bnr, null)
  assert.equal(newI.transferQty, null)

  // RUNNING BNR -> R LOST BROKEN NEEDLE
  const runBnr = find((r) => r.category === 'R LOST BROKEN NEEDLE')
  assert.equal(runBnr.type, 'B DLVD')
  assert.equal(runBnr.bnr, 3)
  assert.equal(runBnr.received, null)
  assert.equal(runBnr.issue, null)
  assert.equal(runBnr.transferQty, null)

  // NEW BNR -> LOST BROKEN NEEDLE
  const newBnr = find((r) => r.category === 'LOST BROKEN NEEDLE')
  assert.equal(newBnr.type, 'B DLVD')
  assert.equal(newBnr.bnr, 5)

  // Transfer 1: A -> B (50)
  const tr1Out = find((r) => r.floorNameAndLocation.startsWith('A Floor') && r.category === 'FLOOR TO FLOOR TRANSFER' && r.type === 'DLVD')
  assert.equal(tr1Out.campusName, 'CAMPUS-1')
  assert.equal(tr1Out.issue, 50)
  assert.equal(tr1Out.received, null)
  assert.equal(tr1Out.transferQty, null)

  const tr1In = find((r) => r.floorNameAndLocation.startsWith('B Floor') && r.category === 'FLOOR TO FLOOR TRANSFER' && r.type === 'RCVD')
  assert.equal(tr1In.campusName, 'CAMPUS-1')
  assert.equal(tr1In.received, 50)
  assert.equal(tr1In.issue, null)
  assert.equal(tr1In.transferQty, null)

  // Transfer 2: F (CAMPUS-2) -> A (CAMPUS-1) (100)
  const tr2Out = find((r) => r.floorNameAndLocation.startsWith('F Floor') && r.category === 'FLOOR TO FLOOR TRANSFER' && r.type === 'DLVD')
  assert.equal(tr2Out.campusName, 'CAMPUS-2')
  assert.equal(tr2Out.issue, 100)
  assert.equal(tr2Out.received, null)
  assert.equal(tr2Out.transferQty, null)

  const tr2In = find((r) => r.floorNameAndLocation.startsWith('A Floor') && r.category === 'FLOOR TO FLOOR TRANSFER' && r.type === 'RCVD')
  assert.equal(tr2In.campusName, 'CAMPUS-1')
  assert.equal(tr2In.received, 100)
  assert.equal(tr2In.issue, null)
  assert.equal(tr2In.transferQty, null)
})

test('buildDataEntryRows: floor selection filters transfer sides strictly', () => {
  const f = makeFixtures()

  // Only destination floor B selected -> only B RCVD 50
  const onlyB = buildDataEntryRows({ ...f, authorizedFloorIds: ['fB'] })
  assert.equal(onlyB.sewingRows.length, 1)
  assert.equal(onlyB.sewingRows[0].category, 'FLOOR TO FLOOR TRANSFER')
  assert.equal(onlyB.sewingRows[0].type, 'RCVD')
  assert.equal(onlyB.sewingRows[0].received, 50)
  assert.equal(onlyB.idleRows.length, 0)

  // Only source floor F selected -> only F DLVD 100
  const onlyF = buildDataEntryRows({ ...f, authorizedFloorIds: ['fF'] })
  assert.equal(onlyF.sewingRows.length, 1)
  assert.equal(onlyF.sewingRows[0].campusName, 'CAMPUS-2')
  assert.equal(onlyF.sewingRows[0].type, 'DLVD')
  assert.equal(onlyF.sewingRows[0].issue, 100)
})

test('generateDataEntryWorkbook: exact 2 worksheets, exact A:P headers, blank column L', async () => {
  const f = makeFixtures()
  const { sewingRows, idleRows } = buildDataEntryRows({
    ...f,
    authorizedFloorIds: ['fA', 'fB', 'fF', 'fI'],
  })

  const buffer = await generateDataEntryWorkbook({ sewingRows, idleRows })
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)

  assert.equal(wb.worksheets.length, 2)
  assert.equal(wb.worksheets[0].name, 'SEWING NEEDLE DATA INPUT')
  assert.equal(wb.worksheets[1].name, 'IDLE NEEDLE')

  const expectedHeaders = [
    'DATE',
    'WEEK',
    'CAMPUS NAME',
    'FLOOR NAME & LOCATION',
    'CATEGORY',
    'UNIT',
    'TYPE',
    '(NAME OF NEEDLE TYPE)',
    '(PRICE(USD))',
    'Requisition No',
    'ITEM CODE',
    '',
    'RECEIVED',
    'ISSUE',
    'Missing Broken Needle (BNR)',
    'FLOOR TO FLOOR TRANSFER(QTY)',
  ]

  const ws = wb.worksheets[0]
  for (let c = 1; c <= 16; c++) {
    assert.equal(ws.getRow(1).getCell(c).value || '', expectedHeaders[c - 1], `Col ${c} header mismatch`)
  }
  // Verify column L stays blank on data rows
  for (let r = 2; r <= ws.rowCount; r++) {
    assert.equal(ws.getRow(r).getCell(12).value ?? null, null, `Row ${r} col L must be blank`)
  }
})

test('formatDataEntryFloorDisplay: strips (Sample) suffix only for Sample Floor', async () => {
  assert.equal(
    formatDataEntryFloorDisplay({
      floorName: 'Sample Floor',
      floorCode: 'FL-SAMPLE',
      locationName: 'Building 03 (Sample)',
      sortOrder: 1,
    }),
    'Sample Floor (Building 03)'
  )
  assert.equal(
    formatDataEntryFloorDisplay({
      floorName: 'Sample Floor',
      floorCode: 'FL-SAMPLE',
      locationName: 'Building 03',
      sortOrder: 1,
    }),
    'Sample Floor (Building 03)'
  )
  // Other floors must remain completely untouched
  assert.equal(
    formatDataEntryFloorDisplay({
      floorName: 'A Floor',
      floorCode: 'FL-A',
      locationName: 'Building 03 (Sample)',
      sortOrder: 1,
    }),
    'A Floor (Building 03 (Sample))'
  )

  // Verify Sample Floor renders correctly in both Excel worksheets (tx + BNR + IDLE)
  const date = '2026-12-30'
  const floorMetaMap = new Map([
    ['fS', { floorName: 'Sample Floor', floorCode: 'FL-SAMPLE', locationName: 'Building 03 (Sample)', sortOrder: 1 }],
  ])
  const normalItemsMap = new Map([
    ['n1', { id: 'n1', item_code: 'SN-013', needle_type: 'DB X 1', size_dia: '8', unit_price_usd: 0.0663 }],
  ])
  const idleItemsMap = new Map([
    ['i1', { id: 'i1', item_code: 'IN-001', needle_type: 'DC X 1', size_dia: '9', unit_price_usd: 0.12 }],
  ])
  const { sewingRows, idleRows } = buildDataEntryRows({
    date,
    authorizedFloorIds: ['fS'],
    floorMetaMap,
    normalItemsMap,
    idleItemsMap,
    newTransactions: [
      { id: 't1', floor_id: 'fS', needle_item_id: 'n1', transaction_date: date, transaction_type: 'RECEIVE', quantity: 10 },
    ],
    runningTransactions: [
      { id: 't2', floor_id: 'fS', needle_item_id: 'n1', transaction_date: date, transaction_type: 'TRANSFER_OUT', quantity: 5 },
    ],
    idleTransactions: [
      { id: 't3', floor_id: 'fS', needle_item_id: 'i1', transaction_date: date, transaction_type: 'RECEIVE', quantity: 4 },
    ],
    bnrRecords: [
      { id: 'b1', floor_id: 'fS', needle_item_id: 'n1', record_date: date, category: 'RUNNING', quantity: 1 },
    ],
  })

  const buffer = await generateDataEntryWorkbook({ sewingRows, idleRows })
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)

  for (const ws of wb.worksheets) {
    for (let r = 2; r <= ws.rowCount; r++) {
      assert.equal(ws.getRow(r).getCell(4).value, 'Sample Floor (Building 03)')
    }
  }
})
