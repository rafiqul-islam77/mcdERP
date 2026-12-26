import ExcelJS from 'exceljs'
import type { DailyReportData } from '@/types'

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

const TOTAL_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' },
}

export interface TypeWiseReportRow {
  needle_item_id: string
  item_code: string
  needle_type: string
  size_dia: string
  brand: string
  unit: string
  received: number
  issue: number
  currentStock: number
}

export interface TypeWiseAggregationResult {
  sewingRows: TypeWiseReportRow[]
  idleRows: TypeWiseReportRow[]
}

/**
 * Pure aggregator that consolidates authoritative DailyReportData rows by
 * unique master item ID (needle_item_id):
 * - Sheet 1 (sewingRows): NEW + RUNNING combined
 * - Sheet 2 (idleRows): IDLE only
 * - RECEIVED = received + transfer_in
 * - ISSUE = delivery + transfer_out (BNR excluded)
 * - CURRENT STOCK = sum of authoritative present balances
 */
export function aggregateTypeWiseRows(reports: DailyReportData[]): TypeWiseAggregationResult {
  const sewingMap = new Map<string, TypeWiseReportRow>()
  const idleMap = new Map<string, TypeWiseReportRow>()

  for (const report of reports) {
    const targetMap = report.category === 'IDLE' ? idleMap : sewingMap

    for (const row of report.rows) {
      const key = row.needle_item_id
      let entry = targetMap.get(key)
      if (!entry) {
        entry = {
          needle_item_id: row.needle_item_id,
          item_code: row.item_code || '',
          needle_type: row.needle_type || '',
          size_dia: row.size_dia || '',
          brand: row.brand || '',
          unit: 'PCS',
          received: 0,
          issue: 0,
          currentStock: 0,
        }
        targetMap.set(key, entry)
      }

      const received = (Number(row.received) || 0) + (Number(row.transfer_in) || 0)
      const issue = (Number(row.delivery) || 0) + (Number(row.transfer_out) || 0)
      const present = Number(row.present) || 0

      entry.received += received
      entry.issue += issue
      entry.currentStock += present
    }
  }

  const sortByCode = (a: TypeWiseReportRow, b: TypeWiseReportRow) =>
    a.item_code.localeCompare(b.item_code, undefined, { numeric: true, sensitivity: 'base' })

  const hasMovement = (row: TypeWiseReportRow) => row.received > 0 || row.issue > 0

  return {
    sewingRows: Array.from(sewingMap.values()).filter(hasMovement).sort(sortByCode),
    idleRows: Array.from(idleMap.values()).filter(hasMovement).sort(sortByCode),
  }
}

const COLUMNS: Array<{ header: string; key: string; width: number }> = [
  { header: 'ITEM CODE', key: 'item_code', width: 14 },
  { header: 'NEEDLE TYPE', key: 'needle_type', width: 24 },
  { header: 'SIZE/DIA', key: 'size_dia', width: 12 },
  { header: 'BRAND', key: 'brand', width: 16 },
  { header: 'UNIT', key: 'unit', width: 8 },
  { header: 'RECEIVED', key: 'received', width: 14 },
  { header: 'ISSUE', key: 'issue', width: 14 },
  { header: 'CURRENT STOCK', key: 'currentStock', width: 16 },
]

function buildSheet(
  ws: ExcelJS.Worksheet,
  sheetTitle: string,
  date: string,
  rows: TypeWiseReportRow[]
) {
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  }

  ws.columns = COLUMNS.map((c) => ({ key: c.key, width: c.width }))

  // Row 1: Report Title
  ws.mergeCells('A1:H1')
  const titleCell = ws.getCell('A1')
  titleCell.value = sheetTitle
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F172A' } }
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getRow(1).height = 26

  // Row 2: Selected Report Date
  ws.mergeCells('A2:H2')
  const dateCell = ws.getCell('A2')
  dateCell.value = `Report Date: ${date}`
  dateCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } }
  dateCell.alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getRow(2).height = 18

  // Row 3: Exact 8 Column Headers
  const headerRow = ws.getRow(3)
  headerRow.height = 24
  for (let c = 1; c <= 8; c++) {
    const cell = headerRow.getCell(c)
    cell.value = COLUMNS[c - 1].header
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } }
    cell.fill = HEADER_FILL
    cell.alignment = { horizontal: 'center', vertical: 'middle' }
    cell.border = BORDER_THIN
  }

  ws.autoFilter = 'A3:H3'

  let currentRow = 4
  let totalReceived = 0
  let totalIssue = 0
  let totalCurrentStock = 0

  for (const row of rows) {
    const r = ws.getRow(currentRow)
    r.height = 18

    r.getCell(1).value = row.item_code
    r.getCell(1).alignment = { horizontal: 'left' }

    r.getCell(2).value = row.needle_type
    r.getCell(2).alignment = { horizontal: 'left' }

    r.getCell(3).value = row.size_dia
    r.getCell(3).alignment = { horizontal: 'center' }

    r.getCell(4).value = row.brand
    r.getCell(4).alignment = { horizontal: 'left' }

    r.getCell(5).value = row.unit
    r.getCell(5).alignment = { horizontal: 'center' }

    const cRec = r.getCell(6)
    cRec.value = row.received
    cRec.numFmt = '#,##0'
    cRec.alignment = { horizontal: 'right' }

    const cIss = r.getCell(7)
    cIss.value = row.issue
    cIss.numFmt = '#,##0'
    cIss.alignment = { horizontal: 'right' }

    const cCur = r.getCell(8)
    cCur.value = row.currentStock
    cCur.numFmt = '#,##0'
    cCur.alignment = { horizontal: 'right' }

    for (let c = 1; c <= 8; c++) {
      const cell = r.getCell(c)
      cell.font = { name: 'Calibri', size: 10 }
      cell.border = BORDER_THIN
    }

    totalReceived += row.received
    totalIssue += row.issue
    totalCurrentStock += row.currentStock
    currentRow++
  }

  // Grand Total row when rows exist
  if (rows.length > 0) {
    const totRow = ws.getRow(currentRow)
    totRow.height = 20
    totRow.getCell(1).value = 'TOTAL'
    totRow.getCell(1).alignment = { horizontal: 'left' }

    totRow.getCell(6).value = totalReceived
    totRow.getCell(6).numFmt = '#,##0'
    totRow.getCell(6).alignment = { horizontal: 'right' }

    totRow.getCell(7).value = totalIssue
    totRow.getCell(7).numFmt = '#,##0'
    totRow.getCell(7).alignment = { horizontal: 'right' }

    totRow.getCell(8).value = totalCurrentStock
    totRow.getCell(8).numFmt = '#,##0'
    totRow.getCell(8).alignment = { horizontal: 'right' }

    for (let c = 1; c <= 8; c++) {
      const cell = totRow.getCell(c)
      cell.fill = TOTAL_FILL
      cell.font = { name: 'Calibri', size: 10, bold: true }
      cell.border = BORDER_THIN
    }
  }
}

/**
 * Generate the Type Wise Report workbook containing:
 * 1. TYPE WISE REPORT (NEW + RUNNING consolidated)
 * 2. IDLE NEEDLE (IDLE only)
 */
export async function generateTypeWiseReportWorkbook(input: {
  date: string
  reports: DailyReportData[]
}): Promise<Buffer> {
  const { sewingRows, idleRows } = aggregateTypeWiseRows(input.reports)

  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'GMS MCD ERP'
  workbook.lastModifiedBy = 'GMS MCD ERP'
  workbook.created = new Date()
  workbook.modified = new Date()

  const wsMain = workbook.addWorksheet('TYPE WISE REPORT', {
    views: [{ state: 'frozen', ySplit: 3 }],
  })
  buildSheet(wsMain, 'TYPE WISE REPORT', input.date, sewingRows)

  const wsIdle = workbook.addWorksheet('IDLE NEEDLE', {
    views: [{ state: 'frozen', ySplit: 3 }],
  })
  buildSheet(wsIdle, 'IDLE NEEDLE', input.date, idleRows)

  const buffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(buffer)
}
