import type { AdjustmentParameters } from '../../../shared/adjustments'
import { pointOnlyMaskAdjustments } from '../../../shared/masked-texture'
import {
  hasLocalMasks,
  maskBaseAtlasPlan,
  packLocalMasks,
  packedMaskValues,
  validateLocalMaskGain,
} from '../../../shared/masks-gpu'
import { hasMaskAdjustments } from '../../../shared/masks'
import type { Size } from './geometry'
import { previewValues, snapshotPreviewGeometry, snapshotPreviewMasks } from './preview-adjustments'

type Atlas = ReturnType<typeof maskBaseAtlasPlan>
export const emptyMaskAtlas = maskBaseAtlasPlan({})

export interface PreviewMaskPlan {
  readonly atlas: Atlas
  readonly packed: Float32Array<ArrayBuffer>
  /** Shared original packet, plus only the differing vec4s. Materialize
   * packed only for a new buffer or a non-compatible consumer. */
  readonly layout?: Float32Array<ArrayBuffer>
  readonly values?: ReadonlyMap<number, Float32Array<ArrayBuffer>>
}

function sameVector(a: Float32Array, b: Float32Array) {
  return a.every((value, i) => Object.is(value, b[i]))
}

/** Compare to the packet actually uploaded by this consumer. The display
 * and histogram can skip different inputs, including a return to neutral. */
export function maskValueWrites(previous: PreviewMaskPlan | undefined, next: PreviewMaskPlan) {
  const layout = next.layout ?? next.packed
  if (!previous || (previous.layout ?? previous.packed) !== layout) return
  const offsets = new Set([...(previous.values?.keys() ?? []), ...(next.values?.keys() ?? [])])
  const writes = []
  for (const offset of offsets) {
    const original = layout.subarray(offset, offset + 4)
    const data = next.values?.get(offset) ?? original
    if (!sameVector(data, previous.values?.get(offset) ?? original)) writes.push({ offset, data })
  }
  return writes
}

function patchPlan(
  base: PreviewMaskPlan,
  masks: NonNullable<AdjustmentParameters['localMasks']>,
  index: number,
): PreviewMaskPlan | undefined {
  const mask = masks[index]
  if (!mask.enabled) return base
  const ordinal = masks.slice(0, index).filter((root) => root.enabled).length
  const layout = base.packed
  const ranges = packedMaskValues(layout, ordinal, mask)
  if (!ranges) return
  validateLocalMaskGain({ localMasks: masks })
  const values = new Map<number, Float32Array<ArrayBuffer>>()
  for (const { offset, data } of ranges) {
    for (let i = 0; i < data.length; i += 4) {
      const vector = data.subarray(i, i + 4)
      if (!sameVector(layout.subarray(offset + i, offset + i + 4), vector))
        values.set(offset + i, vector)
    }
  }
  if (!values.size) return base
  return {
    atlas: base.atlas,
    layout,
    values,
    get packed() {
      const snapshot = layout.slice()
      for (const [offset, data] of values) snapshot.set(data, offset)
      return snapshot
    },
  }
}

/** One validated point-mask layout per presenter. Neither global controls nor
 * the viewport affect it. A new plane, even under the same authored pixel key,
 * must pass the shared PNG and source-grid checks before it can replace it. */
export class PreviewMaskPlans {
  private current?: {
    ordered: boolean
    base: NonNullable<AdjustmentParameters['localMasks']>
    masks: NonNullable<AdjustmentParameters['localMasks']>
    geometry: AdjustmentParameters['maskGeometry']
    width: number
    height: number
    plan: PreviewMaskPlan
    draft?: { masks: NonNullable<AdjustmentParameters['localMasks']>; plan: PreviewMaskPlan }
  }
  get packedBytes() {
    return this.current?.plan.packed.byteLength ?? 0
  }

  prepare(
    parameters: AdjustmentParameters,
    image: Size,
    ordered = false,
  ): PreviewMaskPlan | undefined {
    if (!parameters.localMasks?.length) return
    const masks = snapshotPreviewMasks(parameters.localMasks)
    const numeric = previewValues(masks)
    const base = numeric?.base ?? masks
    const geometry = snapshotPreviewGeometry(parameters.maskGeometry)
    const { width, height } = image
    // Both paths have identical point packets when a point root is active.
    // Only the all-neutral compatibility parent may omit the packet.
    const descriptorsOnly =
      ordered &&
      !masks.some(
        (root) => root.enabled && hasMaskAdjustments({ light: root.light, color: root.color }),
      )
    const prior = this.current
    if (
      prior &&
      prior.ordered === descriptorsOnly &&
      prior.geometry === geometry &&
      prior.width === width &&
      prior.height === height
    ) {
      if (prior.masks === masks) return prior.plan
      if (prior.draft?.masks === masks) return prior.draft.plan
      // Repacking a layout transition does not replace the identity that
      // authorized the gesture. Patch only the same root: a different root
      // could otherwise inherit numeric values from the previous layout.
      const previous = previewValues(prior.masks)
      const index = numeric?.index ?? previous?.index
      if (base === prior.base && index !== undefined && (!previous || previous.index === index)) {
        const active = (root: (typeof masks)[number]) =>
          hasMaskAdjustments({ light: root.light, color: root.color })
        if (active(masks[index]) === active(prior.masks[index])) {
          const plan = patchPlan(prior.plan, masks, index)
          if (plan) {
            prior.draft = { masks, plan }
            return plan
          }
        }
      }
    }

    const point = pointOnlyMaskAdjustments({ localMasks: masks, maskGeometry: geometry })
    // A prepared Texture-only stack needs descriptors for the display
    // draft even when every point control and the live amount are zero.
    if (!ordered && !hasLocalMasks(point)) return
    const packed = packLocalMasks(point, image)
    const atlas = maskBaseAtlasPlan(point)
    // Both GPU owners check the actual PNG strings before a same-key hit.
    // A changed program or Light draft need not invalidate identical layers.
    const plan = { packed, atlas }
    this.current = { ordered: descriptorsOnly, base, masks, geometry, width, height, plan }
    return plan
  }

  clear() {
    this.current = undefined
  }
}
