import { snapshotAdjustments, type AdjustmentParameters } from '../../../shared/adjustments'
import type { EditState } from '../../../shared/edits'
import type { MaskGeometry } from '../../../shared/mask-geometry'
import {
  maskHasEdges,
  resolveMasks,
  type MaskDescriptor,
  type PreparedMaskCoverage,
  type ResolvedMask,
} from '../../../shared/masks'
import { mapMaskCoverage, maskCoverageNodes } from '../../../shared/masks-gpu'

// Only our own detached trees are safe to share. A frozen array on its own
// says nothing about the caller's strokes, operands, PNGs or lens table.
const owned = new WeakSet<object>()

function freezeTree<T>(value: T): T {
  if (value && typeof value === 'object' && !owned.has(value)) {
    owned.add(value)
    Object.values(value).forEach(freezeTree)
    Object.freeze(value)
  }
  return value
}

function detached<T extends object>(value: T): T {
  return owned.has(value) ? value : freezeTree(structuredClone(value))
}

/** Snapshot just the durable mask inputs at the renderer's acceptance boundary. */
export function snapshotPreviewEditState(state: EditState): EditState {
  return {
    ...state,
    settings: { ...state.settings, maskStack: detached(state.settings.maskStack) },
    ...(state.maskContent && { maskContent: detached(state.maskContent) }),
    ...(state.maskBases && { maskBases: detached(state.maskBases) }),
  }
}

const resolutions = new WeakMap<
  readonly MaskDescriptor[],
  {
    photoId: string
    content: EditState['maskContent']
    bases: EditState['maskBases']
    masks: readonly ResolvedMask[]
  }
>()

/** Both live controls and durable confirmation read the same accepted inputs.
 * Unowned inputs retain the original independent, mutable snapshot contract. */
export function confirmedMasks(state: EditState): readonly ResolvedMask[] {
  const { maskContent: content, maskBases: bases } = state
  const stack = state.settings.maskStack
  const cached = resolutions.get(stack)
  if (
    cached &&
    cached.photoId === state.photoId &&
    cached.content === content &&
    cached.bases === bases
  )
    return cached.masks
  const masks = resolveMasks(stack, content ?? [], bases ?? [])
  if (!owned.has(stack) || (content && !owned.has(content)) || (bases && !owned.has(bases)))
    return structuredClone(masks)
  // resolveMasks constructs the tree but shares the already-owned source data.
  freezeTree(masks)
  resolutions.set(stack, { photoId: state.photoId, content, bases, masks })
  return masks
}

export function snapshotPreviewMasks(masks: readonly ResolvedMask[]): readonly ResolvedMask[] {
  return detached(masks)
}

// Only this constructor can attest that a draft changed no coverage input.
// In particular an equal hash, a matching id, or a frozen caller-owned
// array is not sufficient. Neither key nor value retains a previous draft.
const controls = new WeakMap<
  readonly ResolvedMask[],
  {
    base: readonly ResolvedMask[]
    index: number
  }
>()
export function withPreviewValues(
  roots: readonly ResolvedMask[],
  id: string,
  values: Partial<Pick<ResolvedMask, 'light' | 'color' | 'texture'>>,
): readonly ResolvedMask[] {
  const base = snapshotPreviewMasks(roots)
  const index = base.findIndex((root) => root.id === id)
  if (index < 0) return base
  const root = base[index]
  if (
    values.texture !== undefined &&
    (!Number.isInteger(values.texture) || Math.abs(values.texture) > 100)
  )
    throw new Error('Invalid local Texture amount.')
  const draft = base.slice()
  draft[index] = {
    ...root,
    light: values.light ? detached(values.light) : root.light,
    color: values.color ? detached(values.color) : root.color,
    ...(values.texture !== undefined && { texture: values.texture }),
  }
  freezeTree(draft)
  controls.set(draft, { base, index })
  return draft
}
export function previewValues(masks: AdjustmentParameters['localMasks']) {
  return masks && controls.get(masks)
}

export function snapshotPreviewGeometry(geometry: MaskGeometry | undefined) {
  return geometry && detached(geometry)
}

/** A new draft or overlay request must never inherit the previous planes. */
export function preparedPreviewMasks(
  masks: AdjustmentParameters['localMasks'],
  current: {
    coverages: Record<string, PreparedMaskCoverage>
    rangeBases: Record<string, PreparedMaskCoverage>
  } | null,
) {
  if (!masks) return
  if (
    !current &&
    !masks.some((root) =>
      maskCoverageNodes(root, true).some((node) => node.preparedCoverage || node.preparedRangeBase),
    )
  )
    return snapshotPreviewMasks(masks)
  return snapshotPreviewMasks(
    masks.map((root) =>
      mapMaskCoverage(root, (mask) => {
        const node = { ...mask }
        delete node.preparedCoverage
        delete node.preparedRangeBase
        const coverage = current?.coverages[mask.id]
        const rangeBase = current?.rangeBases[mask.id]
        if (rangeBase && mask.range) node.preparedRangeBase = rangeBase
        if (coverage && maskHasEdges(mask)) node.preparedCoverage = coverage
        return node
      }),
    ),
  )
}

/** Like snapshotAdjustments, project only processing controls, not edit history. */
export function snapshotPreviewAdjustments(source: AdjustmentParameters): AdjustmentParameters {
  const { localMasks, maskGeometry, ...controls } = source
  return freezeTree({
    ...(localMasks && { localMasks: snapshotPreviewMasks(localMasks) }),
    ...(maskGeometry && { maskGeometry: snapshotPreviewGeometry(maskGeometry) }),
    ...snapshotAdjustments(controls),
  })
}

/** Presenter callers can supply arbitrary control ordering. Keep their exact
 * pixel key, and never cache a mutable caller's graph by its object identity. */
export function snapshotPresentationParameters(source: AdjustmentParameters): AdjustmentParameters {
  if (owned.has(source)) return source
  const { localMasks, maskGeometry, ...controls } = source
  return freezeTree({
    ...structuredClone(controls),
    ...(localMasks && { localMasks: snapshotPreviewMasks(localMasks) }),
    ...(maskGeometry && { maskGeometry: snapshotPreviewGeometry(maskGeometry) }),
  })
}
