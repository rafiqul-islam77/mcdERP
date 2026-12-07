const integerQuantityFormatter = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  maximumFractionDigits: 0,
})

/**
 * Formats a numeric stock or transaction quantity as a full, unrounded whole number
 * without K/M/B compact abbreviations or grouping separators.
 */
export function formatChartQuantity(value: unknown): string {
  const num = Number(value)
  if (!Number.isFinite(num)) return '0'
  return integerQuantityFormatter.format(Math.round(num))
}

/**
 * Formats positive data labels displayed on bars, lines, areas, and combination charts.
 * Returns empty string for non-positive values to avoid zero-clutter on empty bars.
 */
export function formatChartDataLabel(value: unknown): string {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return ''
  return integerQuantityFormatter.format(Math.round(num))
}

/**
 * Formats chart axis tick values as full whole numbers without K/M/B abbreviations.
 */
export function formatChartAxisTick(value: unknown): string {
  const num = Number(value)
  if (!Number.isFinite(num)) return ''
  return integerQuantityFormatter.format(Math.round(num))
}
