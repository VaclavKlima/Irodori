import type { CropGeometry, CropSize } from './crop'
import { MAX_FRAME_BYTES } from './preview-frame'

/** Version 1 filters straight linear RGBA through premultiplied Lanczos3. */
export interface UpscalingSettings {
  version: 1
  method: 'lanczos3'
  scale: number
}

export const nativeUpscaling: Readonly<UpscalingSettings> = {
  version: 1,
  method: 'lanczos3',
  scale: 1,
}

export const upscalingCapabilities = {
  ...nativeUpscaling,
  methods: ['lanczos3'],
  minScale: 1,
  maxEdge: 32768,
  maxPixels: MAX_FRAME_BYTES / 16,
} as const

export function validateUpscaling(value: unknown): asserts value is UpscalingSettings {
  const v = value as UpscalingSettings
  if (
    !v ||
    Object.keys(v).sort().join(',') !== 'method,scale,version' ||
    v.version !== 1 ||
    v.method !== 'lanczos3' ||
    !Number.isFinite(v.scale) ||
    v.scale < 1 ||
    v.scale > upscalingCapabilities.maxEdge
  )
    throw new Error('Choose GPU Lanczos3 and a scale from 1× to 32768×.')
}

export function isUpscaled(settings?: UpscalingSettings): boolean {
  return settings !== undefined && settings.scale !== 1
}

/** Also used to display saved dimensions that exceed today's processing limits. */
export function scaledCropSize(crop: CropSize, scale: number): CropSize {
  return { width: Math.round(crop.width * scale), height: Math.round(crop.height * scale) }
}

export function workingSize(
  crop: CropSize,
  settings: UpscalingSettings = nativeUpscaling,
): CropSize {
  validateUpscaling(settings)
  const { width, height } = scaledCropSize(crop, settings.scale)
  if (
    ![width, height].every(
      (v) => Number.isSafeInteger(v) && v > 0 && v <= upscalingCapabilities.maxEdge,
    )
  )
    throw new Error('Working dimensions exceed the 32,768-pixel edge limit.')
  if (width * height > upscalingCapabilities.maxPixels)
    throw new Error('Working dimensions exceed the 33,554,432-pixel image limit.')
  return { width, height }
}

/** Pixel-edge maps use the independently rounded X/Y ratios, including on rotated crops. */
export function workingGeometry(crop: CropGeometry, settings?: UpscalingSettings): CropGeometry {
  if (!isUpscaled(settings)) return crop
  const { width, height } = workingSize(crop, settings)
  const x = width / crop.width,
    y = height / crop.height
  const [a, b, c, d, e, f] = crop.outputToSource,
    [g, h, i, j, k, l] = crop.sourceToOutput
  return {
    ...crop,
    width,
    height,
    identity: false,
    pixelAligned: false,
    outputToSource: [a / x, b / y, c / x, d / y, e, f],
    sourceToOutput: [g * x, h * x, i * y, j * y, k * x, l * y],
  }
}
