import type { DailyEntryCategory } from '@/types'

function normalizeReq(reqNo?: string | null): string {
  return (reqNo ?? '').trim()
}

function normalizeNum(value: number): string {
  const n = Number(value)
  return Number.isFinite(n) ? String(n) : 'NaN'
}

/**
 * Produces the canonical deterministic payload signature matching PostgreSQL
 * `upsert_daily_entry_cell_atomic` so operation_id reuse with a different
 * payload is detected authoritatively on both client-compatible and DB layers.
 */
export function buildDailyEntryCellPayloadHash(params: {
  category: DailyEntryCategory | string
  floorId: string
  date: string
  needleItemId: string
  field: 'received' | 'delivery' | 'bnr'
  value: number
  reqNo?: string | null
}): string {
  return [
    String(params.category).toUpperCase(),
    params.floorId,
    params.date,
    params.needleItemId,
    params.field,
    normalizeNum(params.value),
    params.field === 'received' ? normalizeReq(params.reqNo) : '',
  ].join(':')
}

export function buildTransferCreatePayloadHash(params: {
  category: DailyEntryCategory | string
  fromFloorId: string
  toFloorId: string
  needleItemId: string
  quantity: number
  date: string
  receiverName: string
  reqNo?: string | null
}): string {
  return [
    String(params.category).toUpperCase(),
    params.fromFloorId,
    params.toFloorId,
    params.needleItemId,
    normalizeNum(params.quantity),
    params.date,
    params.receiverName.trim(),
    normalizeReq(params.reqNo),
  ].join(':')
}

export function buildTransferEditPayloadHash(params: {
  category: DailyEntryCategory | string
  transferId: string
  newToFloorId: string
  newQuantity: number
  newReceiverName: string
  newReqNo?: string | null
}): string {
  return [
    String(params.category).toUpperCase(),
    params.transferId,
    params.newToFloorId,
    normalizeNum(params.newQuantity),
    params.newReceiverName.trim(),
    normalizeReq(params.newReqNo),
  ].join(':')
}

export function buildTransferDeletePayloadHash(params: {
  category: DailyEntryCategory | string
  transferId: string
}): string {
  return [String(params.category).toUpperCase(), params.transferId].join(':')
}
