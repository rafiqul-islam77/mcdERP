export const ORGANOGRAM_CARD_GAP_PX = 12
export const ORGANOGRAM_SENIOR_CARD_WIDTH_PX = 276
export const ORGANOGRAM_GROUP_CARD_WIDTH_PX = 198
export const ORGANOGRAM_GROUP_PADDING_X_PX = 32

/**
 * Dynamically calculates horizontal card columns per row for a multi-employee role group
 * based on available canvas width, sibling branch count, and employee count.
 * Targets 4 to 6 cards per row on desktop screens so groups expand horizontally first.
 */
export function computeOrganogramColumns(params: {
  employeeCount: number
  siblingCount: number
  viewportWidth: number
  cardWidth?: number
  gapPx?: number
}): number {
  const {
    employeeCount,
    siblingCount,
    viewportWidth,
    cardWidth = ORGANOGRAM_GROUP_CARD_WIDTH_PX,
    gapPx = ORGANOGRAM_CARD_GAP_PX,
  } = params

  if (employeeCount <= 1) return 1

  const usableBranchWidth = Math.max(
    cardWidth + ORGANOGRAM_GROUP_PADDING_X_PX,
    (viewportWidth - 48) / Math.max(1, siblingCount)
  )
  const innerWidth = Math.max(cardWidth, usableBranchWidth - ORGANOGRAM_GROUP_PADDING_X_PX)
  const fittingCols = Math.floor((innerWidth + gapPx) / (cardWidth + gapPx))

  // Prefer 4 to 6 cards per row on sufficiently wide desktop viewports
  const desktopCap = viewportWidth >= 1320 ? 6 : viewportWidth >= 1060 ? 5 : 4
  const maxCols = Math.max(1, Math.min(desktopCap, fittingCols))

  if (employeeCount <= maxCols) return employeeCount

  // Keep rows visually balanced while still preferring 4-6 columns on desktop
  if (maxCols >= 4 && employeeCount <= maxCols * 2) {
    const balanced = Math.ceil(employeeCount / 2)
    return Math.max(4, Math.min(maxCols, balanced))
  }

  return maxCols
}

/**
 * Splits a flat array of items into horizontal rows.
 */
export function chunkEmployeesIntoRows<T>(employees: T[], columnsPerRow: number): T[][] {
  if (employees.length === 0) return []
  const cols = Math.max(1, Math.floor(columnsPerRow))
  const rows: T[][] = []
  for (let i = 0; i < employees.length; i += cols) {
    rows.push(employees.slice(i, i + cols))
  }
  return rows
}
