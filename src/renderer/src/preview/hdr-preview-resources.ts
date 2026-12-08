// These are the existing owners moved out of HdrPresenter, not additional caches.
import type { HdrFirstSurfaceManagedBytes } from '../../../shared/hdr-first-surface'
import { presentationBitmapBytes } from './frame-cache'
import { HDR_BITMAP_RESERVATION } from './hdr-memory'
import { HdrPresentationCache } from './hdr-presentation-cache'
import { hdrSampleMemory } from './hdr-sample'
import { HdrSourceCache } from './hdr-source-cache'
import { imageResourceOwners, type ImageResourceOwner } from './image-resource-owners'

export const presentationCache = new HdrPresentationCache<GPUTexture>()
export const sourceCache = new HdrSourceCache<GPUTexture>()
/** Current cache owners plus conservative browser mirrors; presenter peaks are added separately. */
export function rendererImageResources(pinnedBitmapsOnly = false): HdrFirstSurfaceManagedBytes {
  const source = sourceCache.memory(),
    bitmapBytes = presentationBitmapBytes(pinnedBitmapsOnly)
  return {
    ramBytes:
      source.ramBytes +
      bitmapBytes +
      hdrSampleMemory((buffer) => sourceCache.ownsSampleBuffer(buffer)),
    vramBytes: source.vramBytes + presentationCache.bytes + bitmapBytes,
  }
}
/** Cache ownership is separate from the presenter being admitted (and from pending GPU drains). */
export function liveRendererImageBytes(except?: ImageResourceOwner, pinnedBitmapsOnly = false) {
  const cached = rendererImageResources(pinnedBitmapsOnly),
    live = imageResourceOwners.snapshot(except)
  return { ramBytes: cached.ramBytes + live.ramBytes, vramBytes: cached.vramBytes + live.vramBytes }
}
/** Only suppresses optional first-surface work; ordinary source validation stays authoritative. */
export function hdrHasCompletedPhoto(photoId: string): boolean {
  return sourceCache.hasCompletedPhoto(photoId)
}
export function hdrForgetCompletedPhoto(photoId: string): void {
  sourceCache.forgetPhoto(photoId)
}
// Disposed GPU presenters retain all submitted reads/receivers until drain.
export const retiredPreviewOwners = new Set<Promise<void>>()

/** Capture only earlier owners: never resample after registering this owner's drain. */
export function captureHdrPreviewRetirement(): Promise<void> {
  return Promise.all([...retiredPreviewOwners]).then(() => undefined)
}
export function retainHdrPreviewRetirement(retired: Promise<void>): void {
  retiredPreviewOwners.add(retired)
  void retired.then(
    () => retiredPreviewOwners.delete(retired),
    () => retiredPreviewOwners.delete(retired),
  )
}
/** Called after earlier presenters drain, before admitting native first-surface work. */
export function hdrFirstSurfaceExistingOwners(photoId?: string): HdrFirstSurfaceManagedBytes {
  if (photoId) sourceCache.preparePhoto(photoId)
  const source = sourceCache.memory()
  return {
    ramBytes:
      source.ramBytes +
      HDR_BITMAP_RESERVATION.ramBytes +
      hdrSampleMemory((buffer) => sourceCache.ownsSampleBuffer(buffer)),
    vramBytes: source.vramBytes + presentationCache.bytes + HDR_BITMAP_RESERVATION.vramBytes,
  }
}
