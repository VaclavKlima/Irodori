import { ADJUSTMENT_VERSION } from './adjustments'
import type { Photo } from './contracts'
import type { EditState } from './edits'
import { fitBacking, type EditedViewRef, type FitViewport } from './edited-view'
import { HDR_ADJUSTMENT_VERSION, HDR_RAW_SOURCE_VERSION, type DisplayTarget } from './hdr'
import { authoredGainMap } from './lens'
import { MASK_RENDERING_VERSION } from './masks-gpu'
import { MASKED_TEXTURE_POLICY } from './masked-texture'
import { PREVIEW_ASSET_VERSION } from './preview-frame'
import { SPATIAL_DETAIL_VERSION } from './spatial-detail'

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

export interface EditedView extends EditedRecipe {
  width: number
  height: number
  fit: boolean
  scaled: boolean
  density: number
  viewport: FitViewport['viewport']
  dpr: number
  diskKey: string
  /** Only for an already fenced, visible SDR Fit; never a cache key. */
  sdrPaintKey?: string
  /** Filled only by a matching, completed native histogram. Not part of pixel identity. */
  histogram?: import('./rgb-histogram').RgbHistogram
}

export function editedView(
  recipe: EditedRecipe,
  viewport: FitViewport['viewport'],
  view: { fit: boolean; x: number; y: number; scale: number },
  target: DisplayTarget,
  dpr: number,
): EditedView | undefined {
  const backing = fitBacking({ viewport, dpr })
  if (
    !backing ||
    (backing.scaled && !view.fit) ||
    ![view.x, view.y, view.scale, dpr, target.peak, target.headroom ?? 0].every(Number.isFinite)
  )
    return
  // Generation is a live publication fence, not a persistent monitor ID. A
  // restart renumbers generations even with identical display characteristics.
  const identity = [
    'edited-backing-v2',
    backing.width,
    backing.height,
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
  ]
  const compatibility = target.sdrCompatibility ?? false
  const diskKey = JSON.stringify([...identity, target.headroom, compatibility])
  return {
    photoId: recipe.photoId,
    ...backing,
    viewport,
    dpr,
    fit: view.fit,
    key: `${target.generation}:${diskKey}`,
    diskKey,
    sdrPaintKey:
      view.fit && target.mode === 'sdr' && target.capabilities?.hardware
        ? JSON.stringify([...identity, compatibility])
        : undefined,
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
