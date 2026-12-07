import type { CropSize } from './crop'

const MIB = 1024 ** 2
const RASTER_PREVIEW_GPU_BYTES = 512 * MIB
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

export function requireRasterPreviewBudget(
  image: CropSize,
  requiredBytes: number,
  maskedTexture: boolean,
) {
  if (requiredBytes <= RASTER_PREVIEW_GPU_BYTES) return
  const subject = maskedTexture ? 'preview with masked Texture' : 'preview'
  throw new Error(
    `The ${image.width} × ${image.height} ${subject} needs ${Math.ceil(requiredBytes / MIB)} MiB, above the 512 MiB GPU allocation budget. Choose a smaller working size in Upscaling.`,
  )
}

/** Reserve the settled editor surface as well as textures needed before the first draw. */
export function validateRasterWorkingSize(
  image: CropSize,
  viewport: CropSize | undefined,
  maskBytes: number,
  maskedTexture: boolean,
) {
  const surface = Math.max(16 * MIB, viewport ? viewport.width * viewport.height * 8 : 0)
  const required =
    Math.ceil(image.width * image.height * RASTER_FLOAT_MIP_BYTES_PER_PIXEL) +
    surface +
    MIB + // Curves, creative parameters and the sampled histogram.
    maskBytes +
    (maskedTexture ? rasterOverlayBytes(image.width, image.height).pending : 0)
  requireRasterPreviewBudget(image, required, maskedTexture)
}
