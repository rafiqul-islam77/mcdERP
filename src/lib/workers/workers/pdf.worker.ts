/// <reference lib="webworker" />

import { executePdfTask } from '../pdf-worker-fallback'
import { isValidWorkerRequest } from '../worker-protocol'
import type { WorkerResponse } from '../types'

/**
 * Dedicated Web Worker for CPU-intensive client-side jsPDF rendering.
 *
 * Security & Scope Boundaries:
 * - Zero Supabase clients, auth tokens, cookies, or network requests.
 * - Zero IndexedDB access or transaction synchronization logic.
 * - Pure vector PDF generation returning a transferable ArrayBuffer (zero-copy).
 */
self.onmessage = (event: MessageEvent<unknown>) => {
  const data = event.data

  if (!isValidWorkerRequest(data)) {
    const reqId =
      data &&
      typeof data === 'object' &&
      typeof (data as { requestId?: unknown }).requestId === 'string'
        ? (data as { requestId: string }).requestId
        : 'invalid'

    const invalidResponse: WorkerResponse = {
      requestId: reqId,
      success: false,
      error: 'Invalid PDF worker request payload.',
    }
    self.postMessage(invalidResponse)
    return
  }

  try {
    const buffer = executePdfTask(data.taskType, data.payload)
    const response: WorkerResponse = {
      requestId: data.requestId,
      success: true,
      result: buffer,
    }
    // Transfer ownership of the ArrayBuffer to avoid cloning multi-MB PDFs
    self.postMessage(response, [buffer])
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'PDF worker rendering failed.'
    const response: WorkerResponse = {
      requestId: data.requestId,
      success: false,
      error: message,
    }
    self.postMessage(response)
  }
}
