import { generatePresentBalancePDF } from '@/lib/reports/pdf-generator'
import {
  generateMonthlyBalancePDF,
  generateMonthlyMultiReportPDF,
} from '@/lib/reports/pdf-monthly-generator'
import { generateMultiReportPresentBalancePDF } from '@/lib/reports/pdf-multi-generator'
import type { PdfWorkerTaskPayloadMap, PdfWorkerTaskType } from './types'

/**
 * Single authoritative PDF rendering implementation shared by both the
 * Dedicated Web Worker and the main-thread fallback. Guarantees byte-for-byte
 * output parity and zero duplicated report formatting logic.
 */
export function executePdfTask<TType extends PdfWorkerTaskType>(
  taskType: TType,
  payload: PdfWorkerTaskPayloadMap[TType]
): ArrayBuffer {
  switch (taskType) {
    case 'pdf:daily-single': {
      const p = payload as PdfWorkerTaskPayloadMap['pdf:daily-single']
      return generatePresentBalancePDF(p.report).output('arraybuffer')
    }
    case 'pdf:monthly-single': {
      const p = payload as PdfWorkerTaskPayloadMap['pdf:monthly-single']
      return generateMonthlyBalancePDF(p.report).output('arraybuffer')
    }
    case 'pdf:daily-multi': {
      const p = payload as PdfWorkerTaskPayloadMap['pdf:daily-multi']
      return generateMultiReportPresentBalancePDF(p.reports, p.options).output(
        'arraybuffer'
      )
    }
    case 'pdf:monthly-multi': {
      const p = payload as PdfWorkerTaskPayloadMap['pdf:monthly-multi']
      return generateMonthlyMultiReportPDF(p.reports, p.options).output(
        'arraybuffer'
      )
    }
    default: {
      throw new Error(`Unsupported PDF worker task: ${String(taskType)}`)
    }
  }
}
