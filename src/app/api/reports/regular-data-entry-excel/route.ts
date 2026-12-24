import { NextRequest, NextResponse } from 'next/server'
import { getActiveApiActor } from '@/lib/auth'
import { getAuthorizedContextAction } from '@/app/actions/daily-entry'
import { getAdminClient } from '@/lib/supabase/admin'
import { fetchAllRowsPaginated } from '@/lib/supabase/pagination'
import { canExportDailyCategory } from '@/lib/permissions/report-export'
import { getDhakaTodayStr } from '@/lib/date/dhaka'
import {
  getCategoryTransactionTableName,
  loadSharedNeedleReferenceData,
} from '@/lib/reports/shared-analytics-data'
import {
  buildDataEntryRows,
  generateDataEntryWorkbook,
  type DataEntryRawBnrRecord,
  type DataEntryRawTransaction,
} from '@/lib/reports/excel-data-entry'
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
    user.permissions.includes('needle.daily_report.export_present_excel') ||
    user.permissions.includes('broken.daily_report.export_present_excel') ||
    user.permissions.includes('idle.daily_report.export_present_excel') ||
    user.permissions.includes('needle.daily_report.export') ||
    user.permissions.includes('broken.daily_report.export') ||
    user.permissions.includes('idle.daily_report.export')

  if (!hasPerm) {
    return NextResponse.json(
      { error: 'Forbidden: Data Entry report export permission denied' },
      { status: 403 }
    )
  }

  const { searchParams } = new URL(request.url)
  const date = searchParams.get('date') || getDhakaTodayStr()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'Invalid date format (expected YYYY-MM-DD)' }, { status: 400 })
  }

  const floorIdsParam = searchParams.get('floorIds') || 'all'

  // Resolve authorized floors for this user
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
    canExportDailyCategory(user, c, { allowStudio: true })
  )
  if (permittedCategories.length === 0) {
    return NextResponse.json(
      { error: 'Forbidden: No permitted categories for Data Entry export' },
      { status: 403 }
    )
  }

  const targetFloorIds = targetFloors.map((f) => f.id)
  const admin = getAdminClient()

  try {
    const refData = await loadSharedNeedleReferenceData({
      admin,
      floorIds: targetFloorIds,
      categories: permittedCategories,
      includeReportSettings: false,
    })

    const fetchCategoryTx = async (category: DailyEntryCategory): Promise<DataEntryRawTransaction[]> => {
      if (!permittedCategories.includes(category)) return []
      const table = getCategoryTransactionTableName(category)
      return fetchAllRowsPaginated<DataEntryRawTransaction>(() =>
        admin
          .from(table)
          .select(
            'id, floor_id, needle_item_id, transaction_date, transaction_type, quantity, req_no, notes, transfer_group_id'
          )
          .eq('transaction_date', date)
          .in('floor_id', targetFloorIds)
          .order('id', { ascending: true })
      )
    }

    const fetchBnr = async (): Promise<DataEntryRawBnrRecord[]> => {
      const bnrCategories = permittedCategories.filter((c) => c === 'NEW' || c === 'RUNNING')
      if (bnrCategories.length === 0) return []
      try {
        return await fetchAllRowsPaginated<DataEntryRawBnrRecord>(() =>
          admin
            .from('needle_bnr_records')
            .select('id, floor_id, needle_item_id, record_date, category, quantity')
            .eq('record_date', date)
            .in('floor_id', targetFloorIds)
            .in('category', bnrCategories)
            .order('id', { ascending: true })
        )
      } catch (bnrErr: any) {
        if (
          bnrErr?.code === '42P01' ||
          bnrErr?.code === 'PGRST205' ||
          bnrErr?.message?.includes('does not exist')
        ) {
          return []
        }
        throw bnrErr
      }
    }

    const [newTransactions, runningTransactions, idleTransactions, bnrRecords] = await Promise.all([
      fetchCategoryTx('NEW'),
      fetchCategoryTx('RUNNING'),
      fetchCategoryTx('IDLE'),
      fetchBnr(),
    ])

    const { sewingRows, idleRows } = buildDataEntryRows({
      date,
      authorizedFloorIds: targetFloorIds,
      floorMetaMap: refData.floorMetaMap,
      normalItemsMap: refData.normalItemsMap,
      idleItemsMap: refData.idleItemsMap,
      newTransactions,
      runningTransactions,
      idleTransactions,
      bnrRecords,
    })

    const buffer = await generateDataEntryWorkbook({ sewingRows, idleRows })
    const filename = `Data Entry - ${date}.xlsx`

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
        'Content-Length': buffer.byteLength.toString(),
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    })
  } catch (err: any) {
    console.error('[regular-data-entry-excel] error:', err)
    return NextResponse.json(
      { error: err?.message || 'Failed to generate Data Entry Excel report' },
      { status: 500 }
    )
  }
}
