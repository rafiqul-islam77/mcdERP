/**
 * Natural ascending comparator for Employee IDs (e.g., ADMIN-001, EMP-002, MCD-1094, 001).
 * Preserves original Employee ID strings (including leading zeros) in display while
 * ordering numeric segments numerically and text segments case-insensitively.
 */
export function compareEmployeeIds(a: string, b: string): number {
  const cleanA = String(a ?? '').trim()
  const cleanB = String(b ?? '').trim()

  if (cleanA === cleanB) return 0

  const chunksA = cleanA.match(/\d+|\D+/g) || []
  const chunksB = cleanB.match(/\d+|\D+/g) || []
  const minLen = Math.min(chunksA.length, chunksB.length)

  for (let i = 0; i < minLen; i++) {
    const partA = chunksA[i]
    const partB = chunksB[i]

    const isNumA = /^\d+$/.test(partA)
    const isNumB = /^\d+$/.test(partB)

    if (isNumA && isNumB) {
      const numA = BigInt(partA)
      const numB = BigInt(partB)
      if (numA !== numB) {
        return numA < numB ? -1 : 1
      }
      // Deterministic tie-breaker when numeric values match (e.g. "01" vs "001")
      if (partA.length !== partB.length) {
        return partA.length - partB.length
      }
      continue
    }

    const lowerA = partA.toLowerCase()
    const lowerB = partB.toLowerCase()
    if (lowerA !== lowerB) {
      return lowerA < lowerB ? -1 : 1
    }

    if (partA !== partB) {
      return partA < partB ? -1 : 1
    }
  }

  if (chunksA.length !== chunksB.length) {
    return chunksA.length - chunksB.length
  }

  return cleanA < cleanB ? -1 : 1
}

/**
 * Returns a new array sorted ascending by `employee_id` using natural sorting,
 * without mutating the input array or modifying Employee ID formatting.
 */
export function sortEmployeesByEmployeeId<T extends { employee_id: string; id?: string }>(
  employees: readonly T[]
): T[] {
  return [...employees].sort((a, b) => {
    const cmp = compareEmployeeIds(a.employee_id, b.employee_id)
    if (cmp !== 0) return cmp
    if (a.id && b.id && a.id !== b.id) {
      return a.id < b.id ? -1 : 1
    }
    return 0
  })
}
