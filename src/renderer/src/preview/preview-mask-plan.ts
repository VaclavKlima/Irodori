import type { AdjustmentParameters } from '../../../shared/adjustments'
import { pointOnlyMaskAdjustments } from '../../../shared/masked-texture'
import { hasLocalMasks, maskBaseAtlasPlan, packLocalMasks } from '../../../shared/masks-gpu'
import type { Size } from './geometry'
import { snapshotPreviewGeometry, snapshotPreviewMasks } from './preview-adjustments'

type Atlas = ReturnType<typeof maskBaseAtlasPlan>
export const emptyMaskAtlas = maskBaseAtlasPlan({})

export interface PreviewMaskPlan {
  readonly atlas: Atlas
  readonly packed: Float32Array<ArrayBuffer>
}

/** One validated point-mask layout per presenter. Neither global controls nor
 * the viewport affect it. A new plane, even under the same authored pixel key,
 * must pass the shared PNG and source-grid checks before it can replace it. */
export class PreviewMaskPlans {
  private current?: {
    masks: NonNullable<AdjustmentParameters['localMasks']>
    geometry: AdjustmentParameters['maskGeometry']
    width: number
    height: number
    plan: PreviewMaskPlan
  }
  get packedBytes() {
    return this.current?.plan.packed.byteLength ?? 0
  }

  prepare(parameters: AdjustmentParameters, image: Size): PreviewMaskPlan | undefined {
    if (!parameters.localMasks?.length) return
    const masks = snapshotPreviewMasks(parameters.localMasks)
    const geometry = snapshotPreviewGeometry(parameters.maskGeometry)
    const { width, height } = image
    const prior = this.current
    if (
      prior?.masks === masks &&
      prior.geometry === geometry &&
      prior.width === width &&
      prior.height === height
    )
      return prior.plan

    const point = pointOnlyMaskAdjustments({ localMasks: masks, maskGeometry: geometry })
    if (!hasLocalMasks(point)) return
    const packed = packLocalMasks(point, image)
    const atlas = maskBaseAtlasPlan(point)
    // Both GPU owners check the actual PNG strings before a same-key hit.
    // A changed program or Light draft need not invalidate identical layers.
    const plan = { packed, atlas }
    this.current = { masks, geometry, width, height, plan }
    return plan
  }

  clear() {
    this.current = undefined
  }
}
