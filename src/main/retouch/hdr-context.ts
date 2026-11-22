import { open } from 'node:fs/promises'
import {
  maskOutputSize,
  prepareMaskOutputPoint,
  validateMaskGeometry,
} from '../../shared/mask-geometry'
import type { RetouchBounds } from '../../shared/retouch'
import {
  createHdrRetouchMapping,
  encodeHdrRetouchContext,
  hdrRetouchLogRange,
  retouchContextLinearSrgb,
  validateHdrRetouchMapping,
} from '../../shared/retouch-render'
import type { RetouchCropJob } from './crop-contract'

/** Sample the disclosed crop on the same oriented canonical grid that owns its coverage. */
export async function readHdrRetouchContext(
  path: string,
  { geometry, mapping: previous }: NonNullable<RetouchCropJob['hdrSource']>,
  bounds: RetouchBounds,
  side: number,
) {
  validateMaskGeometry(geometry)
  if (geometry.crop) throw new Error('Retouch requires the uncropped RAW working source.')
  const { width, height } = maskOutputSize(geometry)
  const map = prepareMaskOutputPoint(geometry)
  const samples = Math.ceil(bounds.size / side)
  const sampleCount = samples * samples
  const pitch = bounds.size / side / samples
  const batchRows = 16
  const sampleX = new Float64Array(batchRows * side * sampleCount)
  const sampleY = new Float64Array(sampleX.length)
  const canonicalX = Float64Array.from(
    { length: side * samples },
    (_, x) => (bounds.x + (x + 0.5) * pitch) / geometry.canonicalWidth,
  )
  const linear = new Float32Array(side * side * 3)
  let maximum = 0
  const file = await open(path, 'r')
  try {
    if ((await file.stat()).size !== width * height * 16)
      throw new Error('The Retouch RAW working source changed.')
    for (let first = 0; first < side; first += batchRows) {
      const length = Math.min(side - first, batchRows)
      let x0 = width,
        x1 = 0,
        y0 = height,
        y1 = 0
      // Each provider pixel averages linear samples across its canonical footprint.
      // Read only the corrected source rows needed by the current output strip.
      for (let y = 0; y < length * samples; y++) {
        for (let x = 0; x < side * samples; x++) {
          const corrected = map({
            x: canonicalX[x],
            y: (bounds.y + (first * samples + y + 0.5) * pitch) / geometry.canonicalHeight,
          })
          if (!corrected) throw new Error('The Retouch lens geometry cannot be inverted.')
          // Context outside the corrected image extends its nearest visible edge.
          const px = Math.max(0, Math.min(width - 1, corrected.x - 0.5))
          const py = Math.max(0, Math.min(height - 1, corrected.y - 0.5))
          const index = y * side * samples + x
          sampleX[index] = px
          sampleY[index] = py
          x0 = Math.min(x0, Math.floor(px))
          x1 = Math.max(x1, Math.ceil(px))
          y0 = Math.min(y0, Math.floor(py))
          y1 = Math.max(y1, Math.ceil(py))
        }
      }
      const stride = (x1 - x0 + 1) * 16
      const bytes = stride * (y1 - y0 + 1)
      if (bytes > 64 * 1024 * 1024)
        throw new Error('The corrected Retouch context strip exceeds 64 MiB.')
      const rows = Buffer.alloc(bytes)
      for (let y = y0; y <= y1; y++) {
        const { bytesRead } = await file.read(
          rows,
          (y - y0) * stride,
          stride,
          (y * width + x0) * 16,
        )
        if (bytesRead !== stride) throw new Error('The Retouch RAW working source ended early.')
      }
      for (let y = 0; y < length; y++) {
        for (let x = 0; x < side; x++) {
          let r = 0,
            g = 0,
            b = 0
          for (let dy = 0; dy < samples; dy++) {
            for (let dx = 0; dx < samples; dx++) {
              const i = (y * samples + dy) * side * samples + x * samples + dx
              const px = sampleX[i],
                py = sampleY[i]
              const left = Math.floor(px),
                top = Math.floor(py)
              const offset = (top - y0) * stride + (left - x0) * 16
              const right = Math.ceil(px) === left ? 0 : 16
              const bottom = Math.ceil(py) === top ? 0 : stride
              const fx = px - left,
                fy = py - top
              const sample = (channel: number) => {
                const index = offset + channel * 4
                const top =
                  rows.readFloatLE(index) * (1 - fx) + rows.readFloatLE(index + right) * fx
                const bottomValue =
                  rows.readFloatLE(index + bottom) * (1 - fx) +
                  rows.readFloatLE(index + bottom + right) * fx
                return top * (1 - fy) + bottomValue * fy
              }
              const alpha = sample(3)
              if (!(alpha >= 1 - 1e-6 && alpha <= 1 + 1e-6))
                throw new Error('The Retouch RAW crop contains invalid or transparent pixels.')
              r += sample(0)
              g += sample(1)
              b += sample(2)
            }
          }
          const [red, green, blue] = retouchContextLinearSrgb(
            r / sampleCount,
            g / sampleCount,
            b / sampleCount,
          )
          const index = ((first + y) * side + x) * 3
          linear[index] = red
          linear[index + 1] = green
          linear[index + 2] = blue
          maximum = Math.max(maximum, red, green, blue)
        }
      }
    }
  } finally {
    await file.close()
  }
  const mapping = previous ?? createHdrRetouchMapping(maximum)
  validateHdrRetouchMapping(mapping)
  const logRange = hdrRetouchLogRange(mapping)
  const rgb = Buffer.alloc(linear.length)
  for (let i = 0; i < rgb.length; i += 3) {
    const [red, green, blue] = encodeHdrRetouchContext(
      [linear[i], linear[i + 1], linear[i + 2]],
      mapping,
      logRange,
    )
    rgb[i] = red
    rgb[i + 1] = green
    rgb[i + 2] = blue
  }
  return { rgb, mapping }
}
