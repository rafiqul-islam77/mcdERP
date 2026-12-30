import ExcelJS from 'exceljs'
import { formatFloorDisplayName } from '@/lib/reports/report-utils'
import type { FloorMetaEntry } from '@/lib/reports/shared-analytics-data'
import type { DailyEntryCategory } from '@/types'
import normalSeed from '@/lib/data/normal-needle-seed.json'
import idleSeed from '@/lib/data/idle-needle-seed.json'

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
}

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' },
}

const CAMPUS_1_IDENTIFIERS = new Set([
  'A',
  'B',
  'C',
  'D',
  'E',
  'J',
  'K',
  'L',
  'M',
  'SAMPLE',
  'EMB',
])

const normalSeedPriceMap = new Map<string, number | null>()
for (const item of normalSeed as any[]) {
  if (item?.item_code) {
    normalSeedPriceMap.set(item.item_code, item.unit_price_usd ?? null)
  }
}

const idleSeedPriceMap = new Map<string, number | null>()
for (const item of idleSeed as any[]) {
  if (item?.item_code) {
    idleSeedPriceMap.set(item.item_code, item.unit_price_usd ?? null)
  }
}

/**
 * Exact report-level Campus mapping based on normalized Floor code/name identity.
 * Prevents unsafe partial-string matching (e.g. "A" never matches "ADMIN" or "AT").
 */
export function resolveCampusName(
  floorName?: string | null,
  floorCode?: string | null
): 'CAMPUS-1' | 'CAMPUS-2' {
  const candidates: string[] = []

  if (floorCode) {
    const normCode = floorCode
      .replace(/(_NEW|_RUNNING|_IDLE|_N|_R)$/i, '')
      .trim()
      .toUpperCase()
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
    candidates.push(normCode)
    if (normCode.startsWith('FL ')) {
      candidates.push(normCode.slice(3).trim())
    }
    const codeWithoutFloor = normCode.replace(/\s+FLOOR$/i, '').trim()
    candidates.push(codeWithoutFloor)
  }

  if (floorName) {
    const normName = floorName
      .replace(/(_NEW|_RUNNING|_IDLE|_N|_R)$/i, '')
      .replace(/\([^)]*\)\s*$/g, '')
      .trim()
      .toUpperCase()
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
    candidates.push(normName)
    if (normName.startsWith('FL ')) {
      candidates.push(normName.slice(3).trim())
    }
    const nameWithoutFloor = normName.replace(/\s+FLOOR$/i, '').trim()
    candidates.push(nameWithoutFloor)
  }

  for (const token of candidates) {
    if (token && CAMPUS_1_IDENTIFIERS.has(token)) {
      return 'CAMPUS-1'
    }
  }

  return 'CAMPUS-2'
}

/**
 * Pure UTC ISO-8601 week number calculation from a YYYY-MM-DD date string.
 * Avoids host/browser timezone drift.
 */
export function getIsoWeekNumber(isoDate: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((isoDate || '').trim())
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  // Set to nearest Thursday: current date + 4 - current day number (Sunday = 7)
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  return Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

export interface DataEntryRawTransaction {
  id: string
  floor_id: string
  needle_item_id: string
  transaction_date: string
  transaction_type: string
  quantity: number | string
  req_no?: string | null
  notes?: string | null
  transfer_group_id?: string | null
}

export interface DataEntryRawBnrRecord {
  id: string
  floor_id: string
  needle_item_id: string
  record_date: string
  category: string
  quantity: number | string
}

export interface DataEntryExcelRow {
  date: string
  week: number | null
  campusName: 'CAMPUS-1' | 'CAMPUS-2'
  floorNameAndLocation: string
  category: string
  unit: string
  type: string
  needleType: string
  unitPriceUsd: number | null
  requisitionNo: string
  itemCode: string
  received: number | null
  issue: number | null
  bnr: number | null
  transferQty: number | null
}

export interface BuildDataEntryRowsInput {
  date: string
  authorizedFloorIds: string[]
  floorMetaMap: Map<string, FloorMetaEntry>
  normalItemsMap: Map<string, any>
  idleItemsMap: Map<string, any>
  newTransactions: DataEntryRawTransaction[]
  runningTransactions: DataEntryRawTransaction[]
  idleTransactions: DataEntryRawTransaction[]
  bnrRecords: DataEntryRawBnrRecord[]
}

export interface BuildDataEntryRowsResult {
  sewingRows: DataEntryExcelRow[]
  idleRows: DataEntryExcelRow[]
}

function resolveItemPrice(
  item: any | undefined,
  category: DailyEntryCategory
): number | null {
  if (item && item.unit_price_usd !== null && item.unit_price_usd !== undefined) {
    const parsed = Number(item.unit_price_usd)
    if (Number.isFinite(parsed)) return parsed
  }
  const code = item?.item_code
  if (!code) return null
  return category === 'IDLE'
    ? idleSeedPriceMap.get(code) ?? null
    : normalSeedPriceMap.get(code) ?? null
}

function formatNeedleType(item: any | undefined): string {
  if (!item) return ''
  const parts: string[] = []
  if (item.needle_type) parts.push(String(item.needle_type).trim())
  if (item.size_dia) parts.push(String(item.size_dia).trim())
  return parts.join(' ').trim()
}

function isSampleFloor(floorName?: string | null, floorCode?: string | null): boolean {
  const candidates: string[] = []

  if (floorCode) {
    const normCode = floorCode
      .replace(/(_NEW|_RUNNING|_IDLE|_N|_R)$/i, '')
      .trim()
      .toUpperCase()
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
    candidates.push(normCode)
    if (normCode.startsWith('FL ')) candidates.push(normCode.slice(3).trim())
    candidates.push(normCode.replace(/\s+FLOOR$/i, '').trim())
  }

  if (floorName) {
    const normName = floorName
      .replace(/(_NEW|_RUNNING|_IDLE|_N|_R)$/i, '')
      .replace(/\([^)]*\)\s*$/g, '')
      .trim()
      .toUpperCase()
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
    candidates.push(normName)
    if (normName.startsWith('FL ')) candidates.push(normName.slice(3).trim())
    candidates.push(normName.replace(/\s+FLOOR$/i, '').trim())
  }

  return candidates.includes('SAMPLE')
}

export function formatDataEntryFloorDisplay(floorMeta: FloorMetaEntry | undefined): string {
  const floorName = floorMeta?.floorName || 'Unknown Floor'
  const rawLocation = floorMeta?.locationName
  const isSample = isSampleFloor(floorMeta?.floorName, floorMeta?.floorCode)
  const locationName =
    rawLocation && isSample
      ? rawLocation.replace(/\s*\(Sample\)\s*$/i, '').trim()
      : rawLocation

  const display = formatFloorDisplayName(floorName, locationName)
  return isSample ? display.replace(/\s*\(Sample\)\s*\)$/i, ')').trim() : display
}

function mapTransactionToRow(params: {
  tx: DataEntryRawTransaction
  sourceCategory: DailyEntryCategory
  floorMeta: FloorMetaEntry | undefined
  item: any | undefined
}): DataEntryExcelRow | null {
  const { tx, sourceCategory, floorMeta, item } = params
  const txType = (tx.transaction_type || '').toUpperCase()
  const qty = Number(tx.quantity)
  if (!Number.isFinite(qty) || qty === 0) return null

  const txDate = typeof tx.transaction_date === 'string' ? tx.transaction_date.slice(0, 10) : ''
  const week = getIsoWeekNumber(txDate)
  const campusName = resolveCampusName(floorMeta?.floorName, floorMeta?.floorCode)
  const floorNameAndLocation = formatDataEntryFloorDisplay(floorMeta)

  let category = sourceCategory as string
  let type = ''
  let received: number | null = null
  let issue: number | null = null
  const bnr: number | null = null
  const transferQty: number | null = null

  if (txType === 'RECEIVE') {
    category = sourceCategory
    type = 'RCVD'
    received = qty
  } else if (txType === 'ISSUE') {
    category = sourceCategory
    type = 'DLVD'
    issue = qty
  } else if (txType === 'TRANSFER_OUT') {
    // Source Floor of Floor-to-Floor Transfer: DLVD / ISSUE (column P left blank)
    category = 'FLOOR TO FLOOR TRANSFER'
    type = 'DLVD'
    issue = qty
  } else if (txType === 'TRANSFER_IN') {
    // Destination Floor of Floor-to-Floor Transfer: RCVD / RECEIVED (column P left blank)
    category = 'FLOOR TO FLOOR TRANSFER'
    type = 'RCVD'
    received = qty
  } else {
    // Exclude non-operational ledger rows (e.g. OPENING) from Data Entry report
    return null
  }

  return {
    date: txDate,
    week,
    campusName,
    floorNameAndLocation,
    category,
    unit: 'PCS',
    type,
    needleType: formatNeedleType(item),
    unitPriceUsd: resolveItemPrice(item, sourceCategory),
    requisitionNo: tx.req_no ? String(tx.req_no).trim() : '',
    itemCode: item?.item_code ? String(item.item_code).trim() : '',
    received,
    issue,
    bnr,
    transferQty,
  }
}

function mapBnrToRow(params: {
  record: DataEntryRawBnrRecord
  category: DailyEntryCategory
  floorMeta: FloorMetaEntry | undefined
  item: any | undefined
}): DataEntryExcelRow | null {
  const { record, category, floorMeta, item } = params
  if (category !== 'NEW' && category !== 'RUNNING') return null

  const qty = Number(record.quantity)
  if (!Number.isFinite(qty) || qty === 0) return null

  const txDate = typeof record.record_date === 'string' ? record.record_date.slice(0, 10) : ''
  const week = getIsoWeekNumber(txDate)
  const campusName = resolveCampusName(floorMeta?.floorName, floorMeta?.floorCode)
  const floorNameAndLocation = formatDataEntryFloorDisplay(floorMeta)

  return {
    date: txDate,
    week,
    campusName,
    floorNameAndLocation,
    category: category === 'NEW' ? 'LOST BROKEN NEEDLE' : 'R LOST BROKEN NEEDLE',
    unit: 'PCS',
    type: 'B DLVD',
    needleType: formatNeedleType(item),
    unitPriceUsd: resolveItemPrice(item, category),
    requisitionNo: '',
    itemCode: item?.item_code ? String(item.item_code).trim() : '',
    received: null,
    issue: null,
    bnr: qty,
    transferQty: null,
  }
}

/**
 * Pure mapper converting authoritative transaction and BNR rows into Data Entry
 * Excel rows for both SEWING NEEDLE DATA INPUT and IDLE NEEDLE worksheets.
 */
export function buildDataEntryRows(input: BuildDataEntryRowsInput): BuildDataEntryRowsResult {
  const allowedFloorSet = new Set(input.authorizedFloorIds)
  const floorOrderMap = new Map<string, number>()
  for (const [fid, meta] of input.floorMetaMap.entries()) {
    floorOrderMap.set(fid, meta.sortOrder ?? 0)
  }

  const seenTxKeys = new Set<string>()
  const sewingEntries: Array<{ sortFloor: number; floorId: string; row: DataEntryExcelRow }> = []
  const idleEntries: Array<{ sortFloor: number; floorId: string; row: DataEntryExcelRow }> = []

  const processTxList = (
    list: DataEntryRawTransaction[],
    category: DailyEntryCategory,
    itemsMap: Map<string, any>,
    target: Array<{ sortFloor: number; floorId: string; row: DataEntryExcelRow }>
  ) => {
    for (const tx of list) {
      if (!allowedFloorSet.has(tx.floor_id)) continue
      const txDate = typeof tx.transaction_date === 'string' ? tx.transaction_date.slice(0, 10) : ''
      if (txDate !== input.date) continue

      const dedupeKey = `${category}__${tx.id}`
      if (seenTxKeys.has(dedupeKey)) continue
      seenTxKeys.add(dedupeKey)

      const row = mapTransactionToRow({
        tx,
        sourceCategory: category,
        floorMeta: input.floorMetaMap.get(tx.floor_id),
        item: itemsMap.get(tx.needle_item_id),
      })
      if (row) {
        target.push({
          sortFloor: floorOrderMap.get(tx.floor_id) ?? 0,
          floorId: tx.floor_id,
          row,
        })
      }
    }
  }

  processTxList(input.newTransactions, 'NEW', input.normalItemsMap, sewingEntries)
  processTxList(input.runningTransactions, 'RUNNING', input.normalItemsMap, sewingEntries)
  processTxList(input.idleTransactions, 'IDLE', input.idleItemsMap, idleEntries)

  const seenBnrKeys = new Set<string>()
  for (const rec of input.bnrRecords) {
    if (!allowedFloorSet.has(rec.floor_id)) continue
    const recDate = typeof rec.record_date === 'string' ? rec.record_date.slice(0, 10) : ''
    if (recDate !== input.date) continue

    const cat = (rec.category || '').toUpperCase() as DailyEntryCategory
    if (cat !== 'NEW' && cat !== 'RUNNING') continue

    const dedupeKey = `BNR__${rec.id}`
    if (seenBnrKeys.has(dedupeKey)) continue
    seenBnrKeys.add(dedupeKey)

    const row = mapBnrToRow({
      record: rec,
      category: cat,
      floorMeta: input.floorMetaMap.get(rec.floor_id),
      item: input.normalItemsMap.get(rec.needle_item_id),
    })
    if (row) {
      sewingEntries.push({
        sortFloor: floorOrderMap.get(rec.floor_id) ?? 0,
        floorId: rec.floor_id,
        row,
      })
    }
  }

  const sortEntries = (
    entries: Array<{ sortFloor: number; floorId: string; row: DataEntryExcelRow }>
  ) =>
    entries
      .sort((a, b) => {
        if (a.sortFloor !== b.sortFloor) return a.sortFloor - b.sortFloor
        const floorCmp = a.row.floorNameAndLocation.localeCompare(b.row.floorNameAndLocation)
        if (floorCmp !== 0) return floorCmp
        const catCmp = a.row.category.localeCompare(b.row.category)
        if (catCmp !== 0) return catCmp
        const codeCmp = a.row.itemCode.localeCompare(b.row.itemCode)
        if (codeCmp !== 0) return codeCmp
        return a.row.type.localeCompare(b.row.type)
      })
      .map((e) => e.row)

  return {
    sewingRows: sortEntries(sewingEntries),
    idleRows: sortEntries(idleEntries),
  }
}

const DATA_ENTRY_COLUMNS: Array<{ header: string; key: string; width: number }> = [
  { header: 'DATE', key: 'date', width: 14 },
  { header: 'WEEK', key: 'week', width: 8 },
  { header: 'CAMPUS NAME', key: 'campusName', width: 14 },
  { header: 'FLOOR NAME & LOCATION', key: 'floorNameAndLocation', width: 30 },
  { header: 'CATEGORY', key: 'category', width: 26 },
  { header: 'UNIT', key: 'unit', width: 8 },
  { header: 'TYPE', key: 'type', width: 10 },
  { header: '(NAME OF NEEDLE TYPE)', key: 'needleType', width: 24 },
  { header: '(PRICE(USD))', key: 'unitPriceUsd', width: 14 },
  { header: 'Requisition No', key: 'requisitionNo', width: 18 },
  { header: 'ITEM CODE', key: 'itemCode', width: 14 },
  { header: '', key: 'blank', width: 4 },
  { header: 'RECEIVED', key: 'received', width: 12 },
  { header: 'ISSUE', key: 'issue', width: 12 },
  { header: 'Missing Broken Needle (BNR)', key: 'bnr', width: 24 },
  { header: 'FLOOR TO FLOOR TRANSFER(QTY)', key: 'transferQty', width: 28 },
]

function populateWorksheet(ws: ExcelJS.Worksheet, rows: DataEntryExcelRow[]) {
  ws.columns = DATA_ENTRY_COLUMNS.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }))

  ws.autoFilter = 'A1:P1'

  const headerRow = ws.getRow(1)
  headerRow.height = 24
  for (let c = 1; c <= 16; c++) {
    const cell = headerRow.getCell(c)
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } }
    cell.fill = HEADER_FILL
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = BORDER_THIN
  }

  let rowIdx = 2
  for (const row of rows) {
    const r = ws.getRow(rowIdx)
    r.height = 18

    r.getCell(1).value = row.date || ''
    r.getCell(1).alignment = { horizontal: 'center' }

    if (row.week !== null) {
      r.getCell(2).value = row.week
      r.getCell(2).numFmt = '0'
    }
    r.getCell(2).alignment = { horizontal: 'center' }

    r.getCell(3).value = row.campusName
    r.getCell(3).alignment = { horizontal: 'center' }

    r.getCell(4).value = row.floorNameAndLocation
    r.getCell(4).alignment = { horizontal: 'left' }

    r.getCell(5).value = row.category
    r.getCell(5).alignment = { horizontal: 'left' }

    r.getCell(6).value = row.unit
    r.getCell(6).alignment = { horizontal: 'center' }

    r.getCell(7).value = row.type
    r.getCell(7).alignment = { horizontal: 'center' }

    r.getCell(8).value = row.needleType
    r.getCell(8).alignment = { horizontal: 'left' }

    if (row.unitPriceUsd !== null) {
      r.getCell(9).value = row.unitPriceUsd
      r.getCell(9).numFmt = '0.0000'
    }
    r.getCell(9).alignment = { horizontal: 'right' }

    r.getCell(10).value = row.requisitionNo || ''
    r.getCell(10).alignment = { horizontal: 'left' }

    r.getCell(11).value = row.itemCode
    r.getCell(11).alignment = { horizontal: 'left' }

    // Column L must remain blank
    r.getCell(12).value = null

    if (row.received !== null) {
      r.getCell(13).value = row.received
      r.getCell(13).numFmt = '#,##0'
    }
    r.getCell(13).alignment = { horizontal: 'right' }

    if (row.issue !== null) {
      r.getCell(14).value = row.issue
      r.getCell(14).numFmt = '#,##0'
    }
    r.getCell(14).alignment = { horizontal: 'right' }

    if (row.bnr !== null) {
      r.getCell(15).value = row.bnr
      r.getCell(15).numFmt = '#,##0'
    }
    r.getCell(15).alignment = { horizontal: 'right' }

    if (row.transferQty !== null) {
      r.getCell(16).value = row.transferQty
      r.getCell(16).numFmt = '#,##0'
    }
    r.getCell(16).alignment = { horizontal: 'right' }

    for (let c = 1; c <= 16; c++) {
      const cell = r.getCell(c)
      cell.font = { name: 'Calibri', size: 10 }
      cell.border = BORDER_THIN
    }

    rowIdx++
  }
}

/**
 * Generates the Data Entry Excel workbook with two worksheets:
 * 1. SEWING NEEDLE DATA INPUT (NEW, RUNNING, BNR, Floor-to-Floor Transfer)
 * 2. IDLE NEEDLE (IDLE Needle transactions only)
 */
export async function generateDataEntryWorkbook(input: {
  sewingRows: DataEntryExcelRow[]
  idleRows: DataEntryExcelRow[]
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'GMS MCD ERP'
  workbook.lastModifiedBy = 'GMS MCD ERP'
  workbook.created = new Date()
  workbook.modified = new Date()

  const wsSewing = workbook.addWorksheet('SEWING NEEDLE DATA INPUT', {
    views: [{ state: 'frozen', ySplit: 1 }],
  })
  populateWorksheet(wsSewing, input.sewingRows)

  const wsIdle = workbook.addWorksheet('IDLE NEEDLE', {
    views: [{ state: 'frozen', ySplit: 1 }],
  })
  populateWorksheet(wsIdle, input.idleRows)

  const buffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(buffer)
}
