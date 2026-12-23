import { NextRequest, NextResponse } from 'next/server'
import { getActiveApiActor } from '@/lib/auth'
import { getAuthorizedContextAction } from '@/app/actions/daily-entry'
import { getBatchDailyReportData } from '@/lib/reports/daily-report-service'
import { canExportDailyCategory } from '@/lib/permissions/report-export'
import { getDhakaTodayStr } from '@/lib/date/dhaka'
import { generateTypeWiseReportWorkbook } from '@/lib/reports/excel-type-wise-report'
import type { DailyEntryCategory, Floor } from '@/types'

export async function GET(request: NextRequest) {
  const user = await getActiveApiActor()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const hasPerm =
    user.isSiteAdmin ||
    user.permissions.includes('report_studio.regular.view') ||
    user.permissions.includes('daily_report.export_present_excel') ||
    user.permissions.includes('daily_report.export_stock_excel') ||
    user.permissions.includes('needle.daily_report.export_present_excel') ||
    user.permissions.includes('broken.daily_report.export_present_excel') ||
    user.permissions.includes('idle.daily_report.export_present_excel') ||
    user.permissions.includes('needle.daily_report.export') ||
    user.permissions.includes('broken.daily_report.export') ||
    user.permissions.includes('idle.daily_report.export')

  if (!hasPerm) {
    return NextResponse.json(
      { error: 'Forbidden: Type Wise report export permission denied' },
      { status: 403 }
    )
  }

  const { searchParams } = new URL(request.url)
  const date = searchParams.get('date') || getDhakaTodayStr()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'Invalid date format (expected YYYY-MM-DD)' }, { status: 400 })
  }

  const floorIdsParam = searchParams.get('floorIds') || 'all'

  const contextRes = await getAuthorizedContextAction(user, { includeAllActiveFloors: false })
  if (!contextRes.success || !contextRes.data) {
    return NextResponse.json(
      { error: contextRes.error || 'Failed to load authorized floors.' },
      { status: 500 }
    )
  }

  const allAuthFloors: Floor[] = contextRes.data.floors
  let targetFloors: Floor[] = allAuthFloors

  if (floorIdsParam !== 'all') {
    const requestedIds = new Set(
      floorIdsParam
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean)
    )
    targetFloors = allAuthFloors.filter((f) => requestedIds.has(f.id))
  }

  if (targetFloors.length === 0) {
    return NextResponse.json({ error: 'No authorized floors selected' }, { status: 400 })
  }

  const allCategories: DailyEntryCategory[] = ['NEW', 'RUNNING', 'IDLE']
  const permittedCategories = allCategories.filter((c) =>
    canExportDailyCategory(user, c, { allowStudio: true, includeStockExcel: true })
  )
  if (permittedCategories.length === 0) {
    return NextResponse.json(
      { error: 'Forbidden: No permitted categories for Type Wise export' },
      { status: 403 }
    )
  }

  const targetFloorIds = targetFloors.map((f) => f.id)
  const batchRes = await getBatchDailyReportData({
    date,
    floorIds: targetFloorIds,
    categories: permittedCategories,
    actor: user,
    includeReportSettings: false,
  })

  if (!batchRes.success || !batchRes.data) {
    return NextResponse.json(
      { error: batchRes.error || 'Failed to fetch report data' },
      { status: 500 }
    )
  }

  const buffer = await generateTypeWiseReportWorkbook({
    date,
    reports: batchRes.data,
  })

  const filename = `Type Wise Report - ${date}.xlsx`

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
      'Content-Length': buffer.byteLength.toString(),
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  })
}
