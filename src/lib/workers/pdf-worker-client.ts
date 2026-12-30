'use client'

import {
  clearUpdateBlocker,
  registerUpdateBlocker,
} from '@/lib/pwa/update-management/update-safety'
import {
  advancePdfWorkerEpoch,
  createWorkerRequestId,
  getPdfWorkerEpoch,
  isValidWorkerResponse,
} from './worker-protocol'
import {
  WorkerCancelledError,
  type PdfGenerationResult,
  type PdfWorkerTaskPayloadMap,
  type PdfWorkerTaskType,
  type WorkerRequest,
  type WorkerResponse,
} from './types'

interface PendingRequestEntry {
  epoch: number
  resolve: (buffer: ArrayBuffer) => void
  reject: (err: Error) => void
  cleanupAbort?: () => void
}

let activeWorker: Worker | null = null
const pendingRequests = new Map<string, PendingRequestEntry>()

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

const PDF_EXPORT_BLOCKER_ID = 'pdf-worker-export'

function syncPdfUpdateBlocker(): void {
  if (pendingRequests.size > 0) {
    registerUpdateBlocker(PDF_EXPORT_BLOCKER_ID, 'A PDF export is currently being generated.')
  } else {
    clearUpdateBlocker(PDF_EXPORT_BLOCKER_ID)
  }
}

function rejectAllPending(reason: Error): void {
  for (const [id, entry] of pendingRequests.entries()) {
    entry.cleanupAbort?.()
    pendingRequests.delete(id)
    entry.reject(reason)
  }
  syncPdfUpdateBlocker()
}

function disposeWorkerInstance(): void {
  if (!activeWorker) return
  try {
    activeWorker.onmessage = null
    activeWorker.onerror = null
    activeWorker.onmessageerror = null
    activeWorker.terminate()
  } catch {
    // Ignore termination errors
  } finally {
    activeWorker = null
  }
}

function ensureWorker(): Worker {
  if (activeWorker) return activeWorker

  if (typeof Worker === 'undefined') {
    throw new Error('Web Workers are not supported in this browser.')
  }

  const worker = new Worker(
    new URL('./workers/pdf.worker.ts', import.meta.url),
    { type: 'module' }
  )

  worker.onmessage = (event: MessageEvent<unknown>) => {
    const data = event.data
    if (!isValidWorkerResponse(data)) {
      return
    }
    const response: WorkerResponse = data
    const entry = pendingRequests.get(response.requestId)
    if (!entry) {
      // Stale or already-cancelled response — ignore safely
      return
    }

    pendingRequests.delete(response.requestId)
    syncPdfUpdateBlocker()
    entry.cleanupAbort?.()

    if (entry.epoch !== getPdfWorkerEpoch()) {
      entry.reject(new WorkerCancelledError('Session changed during PDF generation.'))
      return
    }

    if (response.success && response.result instanceof ArrayBuffer) {
      entry.resolve(response.result)
    } else {
      entry.reject(new Error(response.error || 'PDF worker failed to generate document.'))
    }
  }

  worker.onerror = (event: ErrorEvent) => {
    const msg = event?.message || 'PDF worker failed to load or crashed.'
    disposeWorkerInstance()
    rejectAllPending(new Error(msg))
  }

  worker.onmessageerror = () => {
    disposeWorkerInstance()
    rejectAllPending(new Error('Failed to deserialize PDF worker response.'))
  }

  activeWorker = worker
  return worker
}

export interface RunPdfTaskOptions {
  signal?: AbortSignal
  /** Test seam allowing controlled Worker creation injection without altering production behavior. */
  customWorkerFactory?: () => Worker
  /** Force skipping Worker execution (used for testing fallback parity). */
  disableWorker?: boolean
}

function runOnWorker<TType extends PdfWorkerTaskType>(
  taskType: TType,
  payload: PdfWorkerTaskPayloadMap[TType],
  epoch: number,
  options?: RunPdfTaskOptions
): Promise<ArrayBuffer> {
  if (options?.signal?.aborted) {
    return Promise.reject(new WorkerCancelledError())
  }

  let worker: Worker
  if (options?.customWorkerFactory) {
    worker = options.customWorkerFactory()
    activeWorker = worker
    worker.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data
      if (!isValidWorkerResponse(data)) return
      const entry = pendingRequests.get(data.requestId)
      if (!entry) return
      pendingRequests.delete(data.requestId)
      syncPdfUpdateBlocker()
      entry.cleanupAbort?.()
      if (entry.epoch !== getPdfWorkerEpoch()) {
        entry.reject(new WorkerCancelledError('Session changed during PDF generation.'))
        return
      }
      if (data.success && data.result instanceof ArrayBuffer) {
        entry.resolve(data.result)
      } else {
        entry.reject(new Error(data.error || 'PDF worker failed to generate document.'))
      }
    }
    worker.onerror = () => {
      disposeWorkerInstance()
      rejectAllPending(new Error('Custom PDF worker failed.'))
    }
  } else {
    worker = ensureWorker()
  }

  const requestId = createWorkerRequestId()
  const request: WorkerRequest<TType> = {
    requestId,
    taskType,
    payload,
  }

  return new Promise<ArrayBuffer>((resolve, reject) => {
    const onAbort = () => {
      const existing = pendingRequests.get(requestId)
      if (!existing) return
      pendingRequests.delete(requestId)
      syncPdfUpdateBlocker()
      existing.cleanupAbort?.()
      reject(new WorkerCancelledError())
      // Terminate worker immediately only when no other requests remain active
      if (pendingRequests.size === 0) {
        disposeWorkerInstance()
      }
    }

    let cleanupAbort: (() => void) | undefined
    if (options?.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true })
      cleanupAbort = () => {
        options.signal?.removeEventListener('abort', onAbort)
      }
    }

    pendingRequests.set(requestId, {
      epoch,
      resolve,
      reject,
      cleanupAbort,
    })
    syncPdfUpdateBlocker()

    try {
      worker.postMessage(request)
    } catch (err) {
      pendingRequests.delete(requestId)
      syncPdfUpdateBlocker()
      cleanupAbort?.()
      reject(err instanceof Error ? err : new Error('Failed to post task to PDF worker.'))
    }
  })
}

/**
 * Generates an official GMS MCD ERP PDF off the main thread using a lazily
 * initialized Dedicated Web Worker. Falls back cleanly to the identical
 * main-thread generator if Web Workers are unsupported, blocked by CSP, or
 * fail to load offline — guaranteeing zero lost exports and exact output parity.
 */
export async function generatePdfWithWorker<TType extends PdfWorkerTaskType>(
  taskType: TType,
  payload: PdfWorkerTaskPayloadMap[TType],
  options?: RunPdfTaskOptions
): Promise<PdfGenerationResult> {
  const start = nowMs()
  const epoch = getPdfWorkerEpoch()

  if (options?.signal?.aborted) {
    throw new WorkerCancelledError()
  }

  if (!options?.disableWorker && (typeof Worker !== 'undefined' || options?.customWorkerFactory)) {
    try {
      const buffer = await runOnWorker(taskType, payload, epoch, options)
      if (epoch !== getPdfWorkerEpoch() || options?.signal?.aborted) {
        throw new WorkerCancelledError()
      }
      return {
        buffer,
        engine: 'worker',
        durationMs: +(nowMs() - start).toFixed(2),
      }
    } catch (err) {
      if (err instanceof WorkerCancelledError || options?.signal?.aborted || epoch !== getPdfWorkerEpoch()) {
        throw new WorkerCancelledError()
      }
      // Single deterministic fallback to identical main-thread generator (no retry loop)
      disposeWorkerInstance()
      const reason = err instanceof Error ? err.message : 'Worker execution failed.'
      const { executePdfTask } = await import('./pdf-worker-fallback')
      const buffer = executePdfTask(taskType, payload)
      if (epoch !== getPdfWorkerEpoch() || options?.signal?.aborted) {
        throw new WorkerCancelledError()
      }
      return {
        buffer,
        engine: 'main-thread-fallback',
        durationMs: +(nowMs() - start).toFixed(2),
        fallbackReason: reason,
      }
    }
  }

  const { executePdfTask } = await import('./pdf-worker-fallback')
  const buffer = executePdfTask(taskType, payload)
  if (epoch !== getPdfWorkerEpoch() || options?.signal?.aborted) {
    throw new WorkerCancelledError()
  }
  return {
    buffer,
    engine: 'main-thread-fallback',
    durationMs: +(nowMs() - start).toFixed(2),
    fallbackReason: options?.disableWorker
      ? 'Worker disabled by option.'
      : 'Web Workers are not supported in this browser.',
  }
}

/**
 * Cancels all in-flight PDF Worker tasks, advances the session epoch so stale
 * results cannot surface in a new session, and terminates the Worker to free RAM.
 * Safe to call on logout, account switch, or component unmount.
 */
export function cancelAndTerminatePdfWorker(): void {
  advancePdfWorkerEpoch()
  rejectAllPending(new WorkerCancelledError('PDF generation cancelled.'))
  disposeWorkerInstance()
}

export function getPendingPdfWorkerTaskCount(): number {
  return pendingRequests.size
}

export function pdfArrayBufferToBlob(buffer: ArrayBuffer): Blob {
  return new Blob([buffer], { type: 'application/pdf' })
}
