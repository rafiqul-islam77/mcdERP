import { NextRequest, NextResponse } from 'next/server'
import { getActiveApiActor } from '@/lib/auth'
import { getDailyReportAction, getAllFloorsDailyReportAction } from '@/app/actions/reports'
import { generatePresentBalanceWorkbook } from '@/lib/reports/excel-present-balance'
import { canExportDailyCategory } from '@/lib/permissions/report-export'
import { getDhakaTodayStr } from '@/lib/date/dhaka'
import type { DailyEntryCategory, DailyReportData } from '@/types'

export async function GET(request: NextRequest) {
  const user = await getActiveApiActor()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { searchParams } = new URL(request.url)
  const date = searchParams.get('date') || getDhakaTodayStr()
  const floorId = searchParams.get('floorId') || 'all'
  const rawCategory = (searchParams.get('category')?.toUpperCase() || 'RUNNING')
  if (rawCategory !== 'RUNNING' && rawCategory !== 'NEW' && rawCategory !== 'IDLE') {
    return NextResponse.json({ error: 'Invalid category parameter' }, { status: 400 })
  }
  const category = rawCategory as DailyEntryCategory

  // Check category-scoped export permissions (AUTH-004 / RBAC-002)
  if (!canExportDailyCategory(user, category)) {
    return NextResponse.json({ error: 'Forbidden: Present balance export permission denied' }, { status: 403 })
  }

  let reports: DailyReportData[] = []
  let filename = `Daily Stock - All Floors - ${date}.xlsx`

  if (floorId === 'all') {
    const res = await getAllFloorsDailyReportAction({ date, category })
    if (!res.success || !res.data) {
      return NextResponse.json({ error: res.error || 'Failed to generate report' }, { status: 500 })
    }
    reports = res.data
  } else {
    const res = await getDailyReportAction({ date, floorId, category })
    if (!res.success || !res.data) {
      return NextResponse.json({ error: res.error || 'Failed to generate report' }, { status: 500 })
    }
    reports = [res.data]
    const cleanFloor = (res.data.floorCode || res.data.floorName).replace(/[/\\?*:[\]<>|"]/g, '-').trim()
    filename = `Daily Stock - ${cleanFloor} - ${category} - ${date}.xlsx`
  }

  if (reports.length === 0) {
    return NextResponse.json({ error: 'No data available for export' }, { status: 404 })
  }

  const buffer = await generatePresentBalanceWorkbook(reports)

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
