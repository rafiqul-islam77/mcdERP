export const BANGLADESH_TIMEZONE = 'Asia/Dhaka'

const DHAKA_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/**
 * Computes exact Bangladesh (Asia/Dhaka) business date, month, and year cleanly
 * independent of the host/server/browser OS timezone.
 */
export function getDhakaBusinessDateParts(referenceDate: Date = new Date()): {
  date: string
  year: number
  month: number
  day: number
  monthString: string
  monthLabel: string
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: BANGLADESH_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })

  const parts = formatter.formatToParts(referenceDate)
  const year = Number(parts.find((p) => p.type === 'year')?.value || referenceDate.getUTCFullYear())
  const month = Number(parts.find((p) => p.type === 'month')?.value || referenceDate.getUTCMonth() + 1)
  const day = Number(parts.find((p) => p.type === 'day')?.value || referenceDate.getUTCDate())

  const monthStr = String(month).padStart(2, '0')
  const dayStr = String(day).padStart(2, '0')

  return {
    date: `${year}-${monthStr}-${dayStr}`,
    year,
    month,
    day,
    monthString: `${year}-${monthStr}`,
    monthLabel: `${DHAKA_MONTH_NAMES[Math.max(0, Math.min(11, month - 1))]} ${year}`,
  }
}

/**
 * Returns today's business date string (YYYY-MM-DD) in Asia/Dhaka.
 */
export function getDhakaTodayStr(referenceDate: Date = new Date()): string {
  return getDhakaBusinessDateParts(referenceDate).date
}

/**
 * Returns the current business month string (YYYY-MM) in Asia/Dhaka.
 */
export function getDhakaMonthStr(referenceDate: Date = new Date()): string {
  return getDhakaBusinessDateParts(referenceDate).monthString
}

/**
 * Pure calendar date shift on YYYY-MM-DD strings without local timezone drift.
 */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!match) {
    const base = getDhakaBusinessDateParts()
    return shiftIsoDate(base.date, deltaDays)
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const utcDate = new Date(Date.UTC(year, month - 1, day + deltaDays))
  const y = utcDate.getUTCFullYear()
  const m = String(utcDate.getUTCMonth() + 1).padStart(2, '0')
  const d = String(utcDate.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
