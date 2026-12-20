import { validateTarget, type DisplayTarget } from './hdr'

/** A disposable, display-only half-float canvas. Never a source for processing or analysis. */
export interface EditedViewRef {
  photoId: string
  key: string
  width: number
  height: number
}

export const MAX_EDITED_VIEW_BYTES = 48 * 1024 ** 2

/** A cold-open display hint. The main process supplies the entire edit recipe. */
export interface FitViewport {
  viewport: { width: number; height: number }
  dpr: number
  target: DisplayTarget
}

/** Not an EditedViewRef: a reduced spatial pass must never enter either exact cache. */
export interface InteractiveFit extends FitViewport {
  photoId: string
  sourceSha256: string
  requestId: string
  revision: number
  pixels: Uint8Array<ArrayBuffer>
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

export function validateFitViewport(fit: FitViewport) {
  validateTarget(fit.target)
  if (!fitViewportBytes(fit)) throw new Error('Invalid interactive Fit extent.')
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
