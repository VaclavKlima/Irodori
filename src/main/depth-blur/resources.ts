import { validateExportAdmission } from '../../shared/export-resources'
import type { CropAdmission } from '../../shared/crop-resources'
export function depthAllocation(admission: CropAdmission | undefined, ram: number, vram: number) {
  if (!admission) throw new Error('Depth Blur requires current image memory limits.')
  validateExportAdmission(admission)
  if (
    admission.reservation.ramBytes + ram > admission.policy.ram.effectiveBytes ||
    admission.reservation.vramBytes + vram > admission.policy.vram.effectiveBytes
  )
    throw new Error(
      'Depth Blur exceeds the current image memory budget. Increase the budget or close other processing and retry.',
    )
}
