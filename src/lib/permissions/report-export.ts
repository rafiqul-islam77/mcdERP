import type { CurrentUser, DailyEntryCategory } from '@/types'

type ReportUser = Pick<CurrentUser, 'isSiteAdmin' | 'permissions'>

/**
 * Checks whether the active user holds view/export permission for a specific
 * Daily Report / Daily Stock Excel category.
 */
export function canExportDailyCategory(
  user: ReportUser,
  category: DailyEntryCategory,
  options: { allowStudio?: boolean; includeStockExcel?: boolean } = {}
): boolean {
  if (user.isSiteAdmin) return true

  const perms = new Set(user.permissions)
  const allowStudio = options.allowStudio ?? false
  const includeStockExcel = options.includeStockExcel ?? false

  const hasGlobalDailyExport =
    perms.has('daily_report.export_present_excel') ||
    (includeStockExcel && perms.has('daily_report.export_stock_excel')) ||
    (allowStudio && perms.has('report_studio.regular.view'))

  switch (category) {
    case 'RUNNING': {
      const hasCatExport =
        perms.has('needle.daily_report.export_present_excel') ||
        perms.has('needle.daily_report.export') ||
        (includeStockExcel && perms.has('needle.daily_report.export_stock_excel'))
      const hasCatView = perms.has('needle.daily_report.view')
      return hasCatExport || (hasCatView && hasGlobalDailyExport)
    }
    case 'NEW': {
      const hasCatExport =
        perms.has('broken.daily_report.export_present_excel') ||
        perms.has('broken.daily_report.export') ||
        (includeStockExcel && perms.has('broken.daily_report.export_stock_excel'))
      const hasCatView = perms.has('broken.daily_report.view')
      return hasCatExport || (hasCatView && hasGlobalDailyExport)
    }
    case 'IDLE': {
      const hasCatExport =
        perms.has('idle.daily_report.export_present_excel') ||
        perms.has('idle.daily_report.export') ||
        (includeStockExcel && perms.has('idle.daily_report.export_stock_excel'))
      const hasCatView = perms.has('idle.daily_report.view')
      return hasCatExport || (hasCatView && hasGlobalDailyExport)
    }
  }
}

/**
 * Checks whether the active user holds view/export permission for a specific
 * Monthly Report / Monthly Stock Excel category.
 */
export function canExportMonthlyCategory(
  user: ReportUser,
  category: DailyEntryCategory,
  options: { allowStudio?: boolean } = {}
): boolean {
  if (user.isSiteAdmin) return true

  const perms = new Set(user.permissions)
  const allowStudio = options.allowStudio ?? false

  const hasGlobalMonthlyAccess =
    perms.has('monthly_report.view') ||
    perms.has('monthly_report.export_excel') ||
    (allowStudio && perms.has('report_studio.regular.view'))

  switch (category) {
    case 'RUNNING': {
      const hasCatExport =
        perms.has('needle.monthly_report.export_excel') ||
        perms.has('needle.monthly_report.export')
      const hasCatView = perms.has('needle.monthly_report.view')
      return hasCatExport || (hasCatView && hasGlobalMonthlyAccess)
    }
    case 'NEW': {
      const hasCatExport =
        perms.has('broken.monthly_report.export_excel') ||
        perms.has('broken.monthly_report.export')
      const hasCatView = perms.has('broken.monthly_report.view')
      return hasCatExport || (hasCatView && hasGlobalMonthlyAccess)
    }
    case 'IDLE': {
      const hasCatExport =
        perms.has('idle.monthly_report.export_excel') ||
        perms.has('idle.monthly_report.export')
      const hasCatView = perms.has('idle.monthly_report.view')
      return hasCatExport || (hasCatView && hasGlobalMonthlyAccess)
    }
  }
}
