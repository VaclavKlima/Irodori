import type { CropSize } from './crop'
import { RESOURCE_MIB as MIB } from './resource-policy'

export const RASTER_FLOAT_MIP_BYTES_PER_PIXEL = (16 * 4) / 3

/** Float32 RGBA candidate, R32UI coverage and the scratch levels used to reduce coverage. */
export function rasterOverlayBytes(width: number, height: number) {
  let w = width,
    h = height,
    pixels = 0,
    scratch = 0,
    levels = 0
  while (true) {
    pixels += w * h
    levels++
    if (w === 1 && h === 1) break
    w = Math.max(1, Math.floor(w / 2))
    h = Math.max(1, Math.floor(h / 2))
    scratch += w * h * 4
  }
  return {
    levels,
    active: pixels * 20 + 4096,
    pending: pixels * 20 + scratch + 8192,
    ram: width * Math.min(64, height) * 48 + 2 * MIB,
  }
}

/** The physical display surface, source textures (including mips) and overlapping auxiliaries. */
export function rasterPreviewGpuBytes(
  viewport: CropSize | undefined,
  sourceBytes: number,
  auxiliaryBytes: number,
  surfaceBytesPerPixel = 8,
) {
  const surface = Math.max(
    16 * MIB,
    viewport ? viewport.width * viewport.height * surfaceBytesPerPixel : 0,
  )
  return Math.ceil(sourceBytes) + surface + auxiliaryBytes
}

export function requireRasterPreviewBudget(
  image: CropSize,
  requiredBytes: number,
  maskedTexture: boolean,
  budgetBytes: number,
  reservedBytes: number,
) {
  if (![requiredBytes, budgetBytes, reservedBytes].every((n) => Number.isSafeInteger(n) && n >= 0))
    throw new Error('Invalid raster preview memory accounting.')
  const remaining = Math.max(0, budgetBytes - reservedBytes)
  if (requiredBytes <= remaining) return
  const subject = maskedTexture ? 'preview with masked Texture' : 'preview'
  throw new Error(
    `The ${image.width} × ${image.height} ${subject} needs ${Math.ceil(requiredBytes / MIB)} MiB; ${Math.floor(remaining / MIB)} MiB remains of the ${Math.floor(budgetBytes / MIB)} MiB GPU memory budget. Choose a smaller working size or review Memory settings and retry.`,
  )
}

/** Reserve the settled editor surface as well as textures needed before the first draw. */
export function validateRasterWorkingSize(
  image: CropSize,
  viewport: CropSize | undefined,
  maskBytes: number,
  maskedTexture: boolean,
  budgetBytes: number,
  reservedBytes: number,
) {
  const required = rasterPreviewGpuBytes(
    viewport,
    // The full RGBA8 display bitmap stays pinned across the handoff to the editable GPU frame.
    // At upload time the cache inventory already owns it; a proposed size has no such lease yet.
    image.width * image.height * (RASTER_FLOAT_MIP_BYTES_PER_PIXEL + 4),
    MIB + // Curves, creative parameters and the sampled histogram.
      maskBytes +
      (maskedTexture ? rasterOverlayBytes(image.width, image.height).pending : 0),
  )
  requireRasterPreviewBudget(image, required, maskedTexture, budgetBytes, reservedBytes)
}
