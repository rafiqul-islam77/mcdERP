export interface PaginatedQueryResponse<T> {
  data: T[] | null
  error: { message?: string; code?: string } | null
}

export interface RangePaginatedQuery<T> {
  range: (from: number, to: number) => PromiseLike<PaginatedQueryResponse<T>>
}

/**
 * Fetch all matching rows across PostgREST page caps cleanly.
 * Advances by the actual number of rows returned per page so a lower server
 * max_rows limit cannot truncate results or skip intermediate rows.
 *
 * Callers MUST pass a deterministic `.order('id', { ascending: true })` (or
 * equivalent unique tie-breaker) on the query builder so page boundaries remain stable.
 */
export async function fetchAllRowsPaginated<T>(
  buildQuery: () => RangePaginatedQuery<T>,
  pageSize = 500
): Promise<T[]> {
  const requestedSize = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : 500
  const effectivePageSize = Math.min(requestedSize, 500)
  const allRows: T[] = []
  let from = 0

  while (true) {
    const to = from + effectivePageSize - 1
    const { data, error } = await buildQuery().range(from, to)
    if (error) {
      throw error
    }
    if (!data || data.length === 0) {
      break
    }
    allRows.push(...data)
    from += data.length
    if (data.length < effectivePageSize) {
      break
    }
  }

  return allRows
}
