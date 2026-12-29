import type { PdfWorkerTaskType, WorkerRequest, WorkerResponse } from './types'

const VALID_TASK_TYPES = new Set<PdfWorkerTaskType>([
  'pdf:daily-single',
  'pdf:monthly-single',
  'pdf:daily-multi',
  'pdf:monthly-multi',
])

let requestCounter = 0
let pdfWorkerEpoch = 0

/**
 * Generates a unique, monotonic request identifier so concurrent Worker
 * messages never mix responses.
 */
export function createWorkerRequestId(): string {
  requestCounter += 1
  return `pdf-req-${pdfWorkerEpoch}-${requestCounter}-${Date.now()}`
}

/**
 * Tracks active session epoch so pending PDF Worker tasks started before
 * logout, account switch, or explicit cancellation cannot update a new session.
 */
export function getPdfWorkerEpoch(): number {
  return pdfWorkerEpoch
}

export function advancePdfWorkerEpoch(): number {
  pdfWorkerEpoch += 1
  return pdfWorkerEpoch
}

export function isValidWorkerRequest(value: unknown): value is WorkerRequest {
  if (!value || typeof value !== 'object') return false
  const msg = value as Record<string, unknown>
  return (
    typeof msg.requestId === 'string' &&
    msg.requestId.length > 0 &&
    typeof msg.taskType === 'string' &&
    VALID_TASK_TYPES.has(msg.taskType as PdfWorkerTaskType) &&
    msg.payload !== null &&
    typeof msg.payload === 'object'
  )
}

export function isValidWorkerResponse(value: unknown): value is WorkerResponse {
  if (!value || typeof value !== 'object') return false
  const msg = value as Record<string, unknown>
  if (typeof msg.requestId !== 'string' || msg.requestId.length === 0) {
    return false
  }
  if (typeof msg.success !== 'boolean') {
    return false
  }
  if (msg.success) {
    return msg.result instanceof ArrayBuffer
  }
  return msg.error === undefined || typeof msg.error === 'string'
}
