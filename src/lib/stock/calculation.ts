export const STOCK_ADDITION_TYPES = new Set<string>([
  'OPENING',
  'RECEIVE',
  'TRANSFER_IN',
  'ADJUSTMENT_IN',
])

export const STOCK_SUBTRACTION_TYPES = new Set<string>([
  'ISSUE',
  'TRANSFER_OUT',
  'ADJUSTMENT_OUT',
])

export interface StockTransactionLike {
  transaction_date: string
  transaction_type: string
  quantity: number | string
  req_no?: string | null
  notes?: string | null
}

/**
 * Computes the authoritative signed stock balance fields for a single entry date
 * from a complete list of floor/item transactions up to `targetDate`.
 */
export function computeEntryRowStockFromTransactions(
  transactions: StockTransactionLike[],
  targetDate: string
): {
  previous: number
  received: number
  delivery: number
  transfer_in: number
  transfer_out: number
  adjustment: number
  present: number
  req_no: string | null
  last_transfer_note: string | null
} {
  let previous = 0
  let received = 0
  let delivery = 0
  let transfer_in = 0
  let transfer_out = 0
  let adjustment = 0
  let req_no: string | null = null
  let last_transfer_note: string | null = null

  for (const tx of transactions) {
    const qty = Number(tx.quantity) || 0
    if (tx.transaction_date < targetDate) {
      if (STOCK_ADDITION_TYPES.has(tx.transaction_type)) {
        previous += qty
      } else if (STOCK_SUBTRACTION_TYPES.has(tx.transaction_type)) {
        previous -= qty
      }
    } else if (tx.transaction_date === targetDate) {
      if (tx.req_no) req_no = tx.req_no
      switch (tx.transaction_type) {
        case 'RECEIVE':
          received += qty
          break
        case 'ISSUE':
          delivery += qty
          break
        case 'TRANSFER_IN':
          transfer_in += qty
          if (tx.notes) last_transfer_note = tx.notes
          break
        case 'TRANSFER_OUT':
          transfer_out += qty
          if (tx.notes) last_transfer_note = tx.notes
          break
        case 'ADJUSTMENT_IN':
          adjustment += qty
          break
        case 'ADJUSTMENT_OUT':
          adjustment -= qty
          break
      }
    }
  }

  return {
    previous,
    received,
    delivery,
    transfer_in,
    transfer_out,
    adjustment,
    present: computePresentBalance({
      previous,
      received,
      delivery,
      transfer_in,
      transfer_out,
      adjustment,
    }),
    req_no,
    last_transfer_note,
  }
}

/**
 * Authoritative Daily Present Stock formula shared across Server Actions,
 * Client optimistic recalculation, Offline IndexedDB snapshots, and Reports.
 */
export function computePresentBalance(params: {
  previous?: number
  received?: number
  delivery?: number
  transfer_in?: number
  transfer_out?: number
  adjustment?: number
}): number {
  const prev = params.previous ?? 0
  const rcvd = params.received ?? 0
  const dvld = params.delivery ?? 0
  const trfIn = params.transfer_in ?? 0
  const trfOut = params.transfer_out ?? 0
  const adj = params.adjustment ?? 0
  return prev + rcvd + trfIn - dvld - trfOut + adj
}

/**
 * Available stock allowed for Delivery entry validation.
 */
export function computeAvailableStockForDelivery(params: {
  previous?: number
  received?: number
  transfer_in?: number
  transfer_out?: number
  adjustment?: number
}): number {
  const prev = params.previous ?? 0
  const rcvd = params.received ?? 0
  const trfIn = params.transfer_in ?? 0
  const trfOut = params.transfer_out ?? 0
  const adj = params.adjustment ?? 0
  return Math.max(0, prev + rcvd + trfIn - trfOut + adj)
}
