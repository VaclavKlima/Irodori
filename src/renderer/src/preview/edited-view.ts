import { ADJUSTMENT_VERSION } from '../../../shared/adjustments'
import type { Photo } from '../../../shared/contracts'
import type { EditState } from '../../../shared/edits'
import {
  editedHistogramCount,
  MAX_EDITED_VIEW_BYTES,
  type EditedViewRef,
} from '../../../shared/edited-view'
import { contentRgbHistogram } from '../../../shared/rgb-histogram'
import {
  HDR_ADJUSTMENT_VERSION,
  HDR_RAW_SOURCE_VERSION,
  type DisplayTarget,
} from '../../../shared/hdr'
import { authoredGainMap } from '../../../shared/lens'
import { MASK_RENDERING_VERSION } from '../../../shared/masks-gpu'
import { MASKED_TEXTURE_POLICY } from '../../../shared/masked-texture'
import { PREVIEW_ASSET_VERSION } from '../../../shared/preview-frame'
import { SPATIAL_DETAIL_VERSION } from '../../../shared/spatial-detail'
import type { Size, View } from './geometry'
import { editedViewOwners, liveRendererImageBytes } from './hdr-preview-resources'

export interface EditedRecipe {
  photoId: string
  key: string
}

/** Match the confirmed recipe before the native working URL exists. Immutable stroke
 * heads and base hashes are already in the settings; never serialize encoded planes.
 * The request still has to confirm its own revision, even on an A → B → A hit. */
export function editedRecipe(
  photo: Photo | null,
  state: Pick<
    EditState,
    'photoId' | 'settings' | 'heic' | 'hdrJpeg' | 'whiteBalanceProfile'
  > | null,
): EditedRecipe | undefined {
  if (
    !photo ||
    !state ||
    photo.id !== state.photoId ||
    state.settings.processing !== 'hdr-v1' ||
    authoredGainMap(state) ||
    photo.sourceStatus === 'offline' ||
    photo.sourceStatus === 'changed'
  )
    return
  return {
    photoId: photo.id,
    key: JSON.stringify([
      'edited-view-v1',
      PREVIEW_ASSET_VERSION,
      HDR_RAW_SOURCE_VERSION,
      SPATIAL_DETAIL_VERSION,
      ADJUSTMENT_VERSION,
      HDR_ADJUSTMENT_VERSION,
      MASK_RENDERING_VERSION,
      MASKED_TEXTURE_POLICY,
      photo.id,
      photo.sourceSha256 ?? photo.id,
      photo.importedAt,
      state.whiteBalanceProfile?.identity,
      state.settings,
    ]),
  }
}

export interface EditedView extends EditedRecipe, Size {
  fit: boolean
  viewport: Size
  dpr: number
  diskKey: string
  /** Filled only by a matching, completed native histogram. Not part of pixel identity. */
  histogram?: import('../../../shared/rgb-histogram').RgbHistogram
}

export function editedView(
  recipe: EditedRecipe,
  viewport: Size,
  view: View,
  target: DisplayTarget,
  dpr: number,
): EditedView | undefined {
  const width = Math.round(viewport.width * dpr),
    height = Math.round(viewport.height * dpr)
  if (
    ![width, height].every((n) => Number.isSafeInteger(n) && n > 0) ||
    width * height * 8 > MAX_EDITED_VIEW_BYTES ||
    ![view.x, view.y, view.scale, dpr, target.peak, target.headroom ?? 0].every(Number.isFinite)
  )
    return
  // Generation is a live publication fence, not a persistent monitor ID. A
  // restart renumbers generations even with identical display characteristics.
  const diskKey = JSON.stringify([
    recipe.key,
    viewport.width,
    viewport.height,
    dpr,
    view.fit ? 'fit' : [view.x, view.y, view.scale],
    target.outputVersion,
    target.capabilities?.monitor,
    target.capabilities?.adapter,
    target.compositorMode,
    target.requested,
    target.mode,
    target.colorSpace,
    target.peak,
    target.headroom,
    target.sdrCompatibility ?? false,
  ])
  return {
    photoId: recipe.photoId,
    width,
    height,
    viewport,
    dpr,
    fit: view.fit,
    key: `${target.generation}:${diskKey}`,
    diskKey,
  }
}

export async function diskViewRef(view: EditedView): Promise<EditedViewRef> {
  const hash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(view.diskKey)),
  )
  return {
    photoId: view.photoId,
    width: view.width,
    height: view.height,
    key: Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join(''),
  }
}

export function restoredHistogram(bins: Uint32Array | undefined, target: DisplayTarget) {
  if (!bins) return
  const histogram = contentRgbHistogram(target)
  histogram.visiblePixels = editedHistogramCount(bins)
  for (let c = 0; c < 3; c++) histogram.rgb[c] = Array.from(bins.subarray(c * 512, (c + 1) * 512))
  return histogram
}

/** Keep the IPC copies charged independently until main finishes the write.
 * A fresh Fit also owns its pixels; a native recovery plane is already charged. */
export async function saveEditedView(
  ref: EditedViewRef,
  data: Uint8Array,
  histogram: EditedView['histogram'],
  provisional?: true,
) {
  const owner = editedViewOwners.register(() => ({
    ramBytes: data.byteLength * (provisional ? 4 : 3),
    vramBytes: 0,
  }))
  try {
    const bins = histogram && new Uint32Array(histogram.rgb.flat())
    await window.irodori.saveEditedView(ref, data, bins, provisional)
  } finally {
    owner.release()
  }
}

// Coalesce repeated draws and slider commits. The supplier only lends the matching
// recovery plane for the synchronous bridge copy; it may be recycled immediately.
let saving = false
export function persistEditedView(
  view: EditedView,
  ramLimit: number,
  pixels: () => Uint8Array | undefined,
) {
  let cancelled = false
  const timer = setTimeout(() => {
    if (saving) return
    saving = true
    void diskViewRef(view)
      .then(async (ref) => {
        if (cancelled) return
        const data = pixels()
        if (!data || liveRendererImageBytes().ramBytes + data.byteLength * 3 > ramLimit) return
        await saveEditedView(ref, data, view.histogram)
      })
      .catch(() => undefined)
      .finally(() => {
        saving = false
      })
  }, 350)
  return () => {
    cancelled = true
    clearTimeout(timer)
  }
}
