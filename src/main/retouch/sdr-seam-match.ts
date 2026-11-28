import type { RGB } from '../../shared/hdr'
import {
  RETOUCH_SDR_SEAM_VERSION,
  RETOUCH_SEAM_GRID_LIMIT,
  RETOUCH_SEAM_OFFSET_LIMIT,
  type RetouchSdrSeamMatch,
} from '../../shared/retouch-render'
import type { SeamProbe } from './crop-contract'

type Image = { data: Uint8Array; width: number }
type Sample = { x: number; y: number; original: RGB; generated: RGB }
type Observations = Map<number, Sample[]>
const channels = [0, 1, 2] as const
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
export const linearByByte = Float64Array.from({ length: 256 }, (_, i) => {
  const s = i / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
})
const toByte = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

// Use the same pixel centers and linear-light interpolation as the patch compositor.
function candidateColor(image: Image, x: number, y: number): RGB | undefined {
  const { width, data } = image
  const u = clamp(x * width - 0.5, 0, width - 1)
  const v = clamp(y * width - 0.5, 0, width - 1)
  const left = Math.floor(u),
    top = Math.floor(v)
  const rgb: RGB = [0, 0, 0]
  for (let dy = 0; dy <= 1; dy++) {
    for (let dx = 0; dx <= 1; dx++) {
      const weight = (dx ? u - left : 1 - (u - left)) * (dy ? v - top : 1 - (v - top))
      if (!weight) continue
      const i = (Math.min(top + dy, width - 1) * width + Math.min(left + dx, width - 1)) * 4
      if (data[i + 3] !== 255) return
      for (const c of channels) rgb[c] += weight * linearByByte[data[i + c]]
    }
  }
  return rgb.map(toByte) as RGB
}

function interpolate(values: Float32Array, side: number, x: number, y: number, c: number) {
  const u = clamp(x * side - 0.5, 0, side - 1),
    v = clamp(y * side - 0.5, 0, side - 1)
  const left = Math.floor(u),
    right = Math.min(left + 1, side - 1)
  const top = Math.floor(v),
    bottom = Math.min(top + 1, side - 1)
  const dx = u - left,
    dy = v - top
  const row = (y: number) =>
    values[(y * side + left) * 3 + c] * (1 - dx) + values[(y * side + right) * 3 + c] * dx
  return row(top) * (1 - dy) + row(bottom) * dy
}

/** Interpolate measured boundary offsets through the repair on a bounded grid. A
 * coarse solution initializes each level, then harmonic relaxation keeps measured
 * cells fixed. Distant regions without any local evidence settle toward zero. */
function extendOffsets(values: Float32Array, fixed: Uint8Array, side: number) {
  if (side === 1) return
  const half = side / 2
  const coarse = new Float32Array(3 * half * half),
    counts = new Uint8Array(half * half)
  for (let i = 0; i < fixed.length; i++) {
    if (!fixed[i]) continue
    const j = Math.floor(Math.floor(i / side) / 2) * half + Math.floor((i % side) / 2)
    counts[j]++
    for (const c of channels) coarse[3 * j + c] += values[3 * i + c]
  }
  for (let j = 0; j < counts.length; j++) {
    if (counts[j]) for (const c of channels) coarse[3 * j + c] /= counts[j]
    else if (half === 4) counts[j] = 1
  }
  extendOffsets(coarse, counts, half)
  for (let i = 0; i < fixed.length; i++) {
    if (fixed[i]) continue
    const x = ((i % side) + 0.5) / side,
      y = (Math.floor(i / side) + 0.5) / side
    for (const c of channels) values[i * 3 + c] = interpolate(coarse, half, x, y, c)
  }
  for (let pass = 0; pass < 8; pass++) {
    for (let y = 0; y < side; y++) {
      for (let x = (pass + y) % 2; x < side; x += 2) {
        const i = y * side + x
        if (fixed[i]) continue
        const left = x ? i - 1 : i,
          right = x + 1 < side ? i + 1 : i
        const up = y ? i - side : i,
          down = y + 1 < side ? i + side : i
        for (const c of channels)
          values[3 * i + c] =
            (values[3 * left + c] +
              values[3 * right + c] +
              values[3 * up + c] +
              values[3 * down + c]) /
            4
      }
    }
  }
}

const brightness = ([r, g, b]: RGB) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const percentile = (sorted: number[], fraction: number) =>
  sorted[Math.floor((sorted.length - 1) * fraction)]

/** Require corresponding light and dark detail across several neighborhoods. A
 * smooth field alone can appear to fit the edges of an unrelated or solid fill. */
function textureContrast(training: Observations, side: number) {
  const neighborhoods = new Map<number, Sample[]>()
  for (const [i, samples] of training) {
    const k = Math.floor((i % side) / 8) + side * Math.floor(i / (side * 8))
    const group = neighborhoods.get(k)
    if (group) group.push(...samples)
    else neighborhoods.set(k, [...samples])
  }
  const ratios: number[] = []
  let measurable = 0
  for (const group of neighborhoods.values()) {
    if (group.length < 6) continue
    const original = group.map((s) => brightness(s.original)),
      generated = group.map((s) => brightness(s.generated))
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
    const a = mean(original),
      b = mean(generated)
    let covariance = 0,
      sourceVariance = 0,
      candidateVariance = 0
    for (let i = 0; i < group.length; i++) {
      const u = original[i] - a,
        v = generated[i] - b
      covariance += u * v
      sourceVariance += u * u
      candidateVariance += v * v
    }
    original.sort((a, b) => a - b)
    generated.sort((a, b) => a - b)
    const inputRange = percentile(original, 0.85) - percentile(original, 0.15)
    const generatedRange = percentile(generated, 0.85) - percentile(generated, 0.15)
    if (Math.max(inputRange, generatedRange) < 5) continue
    measurable++
    if (generatedRange >= 5 && covariance > 0.5 * Math.sqrt(sourceVariance * candidateVariance))
      ratios.push(inputRange / generatedRange)
  }
  if (ratios.length < 3 || ratios.length < measurable * 0.5) return
  const ratio = percentile(
    ratios.sort((a, b) => a - b),
    0.5,
  )
  return ratio < 0.95 ? Math.max(0.5, ratio) : 1
}

function offsetGrid(cells: Observations, side: number, contrast: number) {
  const grid = new Float32Array(side * side * 3),
    fixed = new Uint8Array(side * side)
  for (const [i, samples] of cells) {
    fixed[i] = 1
    for (const c of channels) {
      const deltas = samples
        .map((s) => s.original[c] - contrast * s.generated[c])
        .sort((a, b) => a - b)
      const mid = Math.floor(deltas.length / 2)
      grid[3 * i + c] = clamp(
        (deltas[mid] + deltas[(deltas.length - 1) >> 1]) / 2,
        -RETOUCH_SEAM_OFFSET_LIMIT,
        RETOUCH_SEAM_OFFSET_LIMIT,
      )
    }
  }
  extendOffsets(grid, fixed, side)
  // Validate exactly the offsets that will be replayed from the saved byte grid.
  for (let i = 0; i < grid.length; i++)
    grid[i] =
      (Math.round((grid[i] * 127) / RETOUCH_SEAM_OFFSET_LIMIT) * RETOUCH_SEAM_OFFSET_LIMIT) / 127
  return grid
}

function validatedError(grid: Float32Array, side: number, held: Observations, contrast: number) {
  let before = 0,
    after = 0,
    worse = 0
  const blocks = new Set<number>()
  for (const [index, samples] of held) {
    let original = 0,
      corrected = 0
    for (const sample of samples) {
      for (const c of channels) {
        original += Math.abs(sample.original[c] - sample.generated[c])
        const adjusted =
          sample.generated[c] * contrast + interpolate(grid, side, sample.x, sample.y, c)
        corrected += Math.abs(sample.original[c] - clamp(adjusted, 0, 255))
      }
    }
    original /= 3 * samples.length
    corrected /= 3 * samples.length
    before += original
    after += corrected
    if (corrected > original + 3) worse++
    blocks.add(Math.floor((index % side) / 2) + side * Math.floor(index / (2 * side)))
  }
  return blocks.size >= 6 &&
    before >= held.size * 3 &&
    after <= before * 0.8 &&
    worse <= held.size * 0.15
    ? after
    : Infinity
}

export function fitSdrSeamMatch(
  reference: Image,
  candidate: Image,
  masks: { excluded: Uint8Array; distances: Uint8Array },
  nativeSide: number,
  probes?: SeamProbe[],
): RetouchSdrSeamMatch | undefined {
  const { width } = reference
  const side = clamp(2 ** Math.ceil(Math.log2(width / 6)), 2, RETOUCH_SEAM_GRID_LIMIT)
  const training: Observations = new Map(),
    held: Observations = new Map()
  const sample = (x: number, y: number, rgb: RGB) => {
    const generated = candidateColor(candidate, x, y)
    if (!generated || [rgb, generated].some((v) => Math.max(...v) < 8 || Math.max(...v) >= 253))
      return
    const col = Math.floor(x * side),
      row = Math.floor(y * side),
      index = row * side + col
    const cells = (Math.floor(col / 2) + 2 * Math.floor(row / 2)) % 5 === 0 ? held : training
    const observation = { x, y, original: rgb, generated }
    const group = cells.get(index)
    if (group) group.push(observation)
    else cells.set(index, [observation])
  }
  if (probes) {
    for (const { x, y, reference: rgb } of probes) sample(x, y, rgb.map(toByte) as RGB)
  } else {
    const stride = Math.max(1, Math.ceil(width / (side * 5)))
    // A reduced context uses Lanczos3. Keep its source footprint clear of target and Protect.
    const guard = nativeSide > width ? 3 : 0
    for (let y = guard; y < width - guard; y += stride) {
      for (let x = guard + (Math.floor(y / stride) % stride); x < width - guard; x += stride) {
        const i = y * width + x,
          distance = masks.distances[i]
        if (masks.excluded[i] || distance <= guard || distance > guard + 5) continue
        let clean = true
        for (let dy = -guard; clean && dy <= guard; dy++) {
          const start = i + dy * width - guard
          for (let dx = 0; dx <= 2 * guard; dx++) if (masks.excluded[start + dx]) clean = false
        }
        if (clean && reference.data[i * 4 + 3] === 255)
          sample(
            (x + 0.5) / width,
            (y + 0.5) / width,
            channels.map((c) => reference.data[i * 4 + c]) as RGB,
          )
      }
    }
  }
  if (training.size < 32 || held.size < 16) return
  const texture = textureContrast(training, side)
  if (texture === undefined) return
  let contrast = 1
  let grid = offsetGrid(training, side, contrast)
  const baseline = validatedError(grid, side, held, contrast)
  if (texture < 1) {
    const adjusted = offsetGrid(training, side, texture)
    if (validatedError(adjusted, side, held, texture) < baseline * 0.97) {
      contrast = texture
      grid = adjusted
    }
  }
  if (contrast === 1 && !Number.isFinite(baseline)) return
  let left = side,
    top = side,
    right = -1,
    bottom = -1
  for (let i = 0; i < masks.distances.length; i++) {
    if (masks.distances[i] !== 0) continue
    const x = Math.floor(((i % width) * side) / width),
      y = Math.floor((Math.floor(i / width) * side) / width)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  if (right < left) return
  left = Math.max(0, left - 1)
  top = Math.max(0, top - 1)
  right = Math.min(side - 1, right + 1)
  bottom = Math.min(side - 1, bottom + 1)
  const w = right - left + 1,
    h = bottom - top + 1,
    bytes = Buffer.alloc(w * h * 3)
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++)
      for (const c of channels)
        bytes[(row * w + col) * 3 + c] =
          128 +
          Math.round(
            (grid[((row + top) * side + col + left) * 3 + c] * 127) / RETOUCH_SEAM_OFFSET_LIMIT,
          )
  return {
    version: RETOUCH_SDR_SEAM_VERSION,
    contrast,
    side,
    bounds: [left, top, w, h],
    offsets: bytes.toString('base64'),
  }
}
