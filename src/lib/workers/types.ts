import type { DailyReportData, MonthlyReportData } from '@/types'
import type { MultiReportPdfOptions } from '@/lib/reports/pdf-multi-generator'
import type { MultiReportMonthlyPdfOptions } from '@/lib/reports/pdf-monthly-generator'

export type PdfWorkerTaskType =
  | 'pdf:daily-single'
  | 'pdf:monthly-single'
  | 'pdf:daily-multi'
  | 'pdf:monthly-multi'

export interface PdfWorkerTaskPayloadMap {
  'pdf:daily-single': {
    report: DailyReportData
  }
  'pdf:monthly-single': {
    report: MonthlyReportData
  }
  'pdf:daily-multi': {
    reports: DailyReportData[]
    options?: MultiReportPdfOptions
  }
  'pdf:monthly-multi': {
    reports: MonthlyReportData[]
    options?: MultiReportMonthlyPdfOptions
  }
}

export interface WorkerRequest<
  TType extends PdfWorkerTaskType = PdfWorkerTaskType,
> {
  requestId: string
  taskType: TType
  payload: PdfWorkerTaskPayloadMap[TType]
}

export interface WorkerResponse {
  requestId: string
  success: boolean
  result?: ArrayBuffer
  error?: string
}

export interface PdfGenerationResult {
  buffer: ArrayBuffer
  engine: 'worker' | 'main-thread-fallback'
  durationMs: number
  fallbackReason?: string
}

export class WorkerCancelledError extends Error {
  constructor(message = 'PDF generation cancelled.') {
    super(message)
    this.name = 'WorkerCancelledError'
  }
}

export function isWorkerCancelledError(err: unknown): boolean {
  return err instanceof WorkerCancelledError
}
