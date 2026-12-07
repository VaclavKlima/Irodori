import { isUpscaled } from '../../shared/upscaling'
import { EXPORT_RESIZE_VERSION, exportAllowsEnlargement } from '../../shared/export'
import { validateExportAdmission } from '../../shared/export-resources'
import type { ExportRenderJob, ExportResizePolicy } from './types'

export const exportResizePolicy: Readonly<ExportResizePolicy> = Object.freeze({
  filter: EXPORT_RESIZE_VERSION,
})

/** Prior resize versions are explicitly refused; saved options/results remain readable. */
export function validateExportResizePolicy(job: ExportRenderJob): void {
  const policy = job.resizePolicy
  if (
    policy &&
    (Object.keys(policy).join(',') !== 'filter' || policy.filter !== exportResizePolicy.filter)
  )
    throw new Error('This export resize policy is unsupported. Its files were preserved.')
  if (exportAllowsEnlargement(job.options.size) || isUpscaled(job.source.processing.upscaling)) {
    if (!policy) throw new Error('Enlargement requires a frozen resize policy.')
    if (!job.resizeAdmission) throw new Error('Enlargement requires frozen resource admission.')
  }
  if (job.resizeAdmission) validateExportAdmission(job.resizeAdmission)
}
