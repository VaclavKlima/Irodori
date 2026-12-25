import { validateTarget, type DisplayTarget } from './hdr'
import type { RgbHistogram } from './rgb-histogram'

/** A disposable, display-only half-float canvas. Never a source for processing or analysis. */
export interface EditedViewRef {
  photoId: string
  key: string
  width: number
  height: number
}

export const MAX_EDITED_VIEW_BYTES = 48 * 1024 ** 2

/** Worker texture, staging, window and bridge copies for a live conversion. */
export const FIT_REDISPLAY_RESERVE = { ramBytes: 768 * 1024 ** 2, vramBytes: 512 * 1024 ** 2 }

/** One upload texture plus two swapchain backings for each of the
 * displayed and staging canvases. Both can survive a submission fence. */
export function fitCanvasGpuBytes(planeBytes: number) {
  return 5 * planeBytes
}

/** A Fit-only entry is a navigation aid, never a finished presentation.
 * The RGB bins share its quality. Target generation is live state. */
export interface StoredEditedView {
  pixels: Uint8Array<ArrayBuffer>
  bins?: Uint32Array<ArrayBuffer>
  provisional?: true
}
/** Exact-only speculation can learn of a provisional hit without a pixel transfer. */
export type EditedViewLookup =
  StoredEditedView | { provisional: true; pixels?: never; bins?: never }

export const EDITED_HISTOGRAM_BYTES = 3 * 512 * Uint32Array.BYTES_PER_ELEMENT

export function editedHistogramCount(bins: Uint32Array) {
  if (!(bins instanceof Uint32Array) || bins.byteLength !== EDITED_HISTOGRAM_BYTES)
    throw new Error('Invalid edited preview histogram size.')
  let samples = 0
  for (let channel = 0; channel < 3; channel++) {
    let total = 0
    for (let i = 0; i < 512; i++) total += bins[channel * 512 + i]
    if (total > 65536 || (channel && total !== samples))
      throw new Error('Invalid edited preview histogram counts.')
    samples = total
  }
  return samples
}

/** A display hint. The main process supplies the entire edit recipe. */
export interface FitViewport {
  viewport: { width: number; height: number }
  dpr: number
  target: DisplayTarget
  /** The matching cache view is already fenced; acquire only the edit source. */
  displayed?: true
}

/** A fenced presentation is reusable only at its original physical
 * extent and live display target, even if the cached recipe is unchanged. */
export function sameFitDisplay(a: FitViewport, b: FitViewport) {
  const { target } = b
  return (
    a.dpr === b.dpr &&
    a.viewport.width === b.viewport.width &&
    a.viewport.height === b.viewport.height &&
    a.target.generation === target.generation &&
    a.target.mode === target.mode &&
    a.target.peak === target.peak &&
    a.target.colorSpace === target.colorSpace &&
    a.target.outputVersion === target.outputVersion &&
    a.target.headroom === target.headroom &&
    a.target.requested === target.requested &&
    a.target.compositorMode === target.compositorMode &&
    !!a.target.sdrCompatibility === !!target.sdrCompatibility
  )
}

/** Only these point controls can be reapplied to the resident pre-point mip.
 * The worker owns the source, ordering, mask coverage and WB calibration. */
export interface FitEdit {
  revision: number
  serial: number
  exposureEv: number
  whiteBalance: import('./adjustments').AdjustmentParameters['whiteBalance']
}

/** A local input occurrence, not a saved setting. The write supplies the
 * photo and the authoritative parameters; this only binds its final preview. */
export interface FitEditIntent extends Pick<FitViewport, 'viewport' | 'dpr'> {
  requestId: string
  sourceSha256: string
  generation: number
  revision: number
  serial: number
}

export interface FitDisplay extends FitViewport {
  edit?: FitEdit
}

export interface FitSourceReady extends FitViewport {
  photoId: string
  sourceSha256: string
  requestId: string
  revision: number
}

/** A reduced spatial pass must never enter either exact cache. */
export interface InteractiveFit extends FitDisplay, FitSourceReady {
  /** Digest of a transient edit's complete, verified half-float plane. */
  sha256?: string
  editable?: true
  /** Transient monitor changes must not fill the browsing cache during an EDR ramp. */
  redisplay?: true
  pixels: Uint8Array<ArrayBuffer>
  /** Content samples only. Not a native analysis or an input to clipping. */
  histogram?: RgbHistogram
}

export function fitViewportBytes({ viewport, dpr }: Pick<FitViewport, 'viewport' | 'dpr'>) {
  const width = Math.round(viewport.width * dpr)
  const height = Math.round(viewport.height * dpr)
  if (
    ![viewport.width, viewport.height, dpr].every((v) => Number.isFinite(v) && v > 0) ||
    dpr > 4 ||
    ![width, height].every((v) => v > 0 && v <= 16384) ||
    width * height * 8 > MAX_EDITED_VIEW_BYTES
  )
    return 0
  return width * height * 8
}

/** Only display-only Fit may use fewer physical pixels. Keep the logical
 * viewport and monitor DPR intact for sampling, view identity and handoff. */
export function fitBacking({ viewport, dpr }: Pick<FitViewport, 'viewport' | 'dpr'>) {
  const { width, height } = viewport
  if (
    ![width, height, dpr].every((v) => Number.isFinite(v) && v > 0) ||
    dpr > 4 ||
    Math.max(width, height) * dpr > 16384
  )
    return
  const scaled = !fitViewportBytes({ viewport, dpr })
  const density = scaled
    ? Math.min(
        dpr,
        Math.sqrt(MAX_EDITED_VIEW_BYTES / (8 * width * height)) - 0.5 / Math.min(width, height),
      )
    : dpr
  if (density <= 0 || !fitViewportBytes({ viewport, dpr: density })) return
  return {
    width: Math.round(width * density),
    height: Math.round(height * density),
    scaled,
    density,
  }
}

export function fitBackingBytes(fit: Pick<FitViewport, 'viewport' | 'dpr'>) {
  const backing = fitBacking(fit)
  return backing ? backing.width * backing.height * 8 : 0
}

export function validateFitViewport(fit: FitViewport) {
  validateTarget(fit.target)
  if (!fitBacking(fit)) throw new Error('Invalid interactive Fit extent.')
}

export function editedViewBytes(ref: EditedViewRef) {
  const hash = /^[a-f0-9]{64}$/
  if (
    !ref ||
    typeof ref.photoId !== 'string' ||
    !hash.test(ref.photoId) ||
    typeof ref.key !== 'string' ||
    !hash.test(ref.key) ||
    ![ref.width, ref.height].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 16384) ||
    ref.width * ref.height * 8 > MAX_EDITED_VIEW_BYTES
  )
    throw new Error('Invalid edited preview identity or extent.')
  return ref.width * ref.height * 8
}
