import { fromHalf } from './export-reference'

// ITU-R BT.2100 PQ ICtCp and BT.2124 ΔE_ITP. The ISO JPEG decoder returns
// linear Rec.2020 relative to SDR white; one unit is 203 cd/m² for this comparison.
// One ΔE_ITP is a potential just-noticeable difference, not a display measurement.
const referenceWhite = 203
const half = Float64Array.from({ length: 65536 }, (_, i) =>
  (i & 0x7c00) === 0x7c00 ? NaN : fromHalf(i),
)

function pq(relative: number) {
  const y = ((relative * referenceWhite) / 10000) ** (2610 / 16384)
  return ((3424 / 4096 + (2413 / 128) * y) / (1 + (2392 / 128) * y)) ** (2523 / 32)
}

/**
 * Compare the complete decoded images, not the JPEG bytes or gain-map codes.
 * Report both single-pixel errors and the largest *directional mean* error
 * in a JPEG-sized block: rounding noise can cancel, a local color cast cannot.
 */
export function compareHdrAppearance(
  a: Uint16Array,
  b: Uint16Array,
  width: number,
  height: number,
  stride: number,
  referenceStride = stride,
) {
  if (
    ![width, height, stride, referenceStride].every(Number.isSafeInteger) ||
    width < 1 ||
    height < 1 ||
    stride < width ||
    referenceStride < width ||
    a.length !== stride * height * 4 ||
    b.length !== referenceStride * height * 4
  )
    throw new Error('Invalid comparison frame geometry.')

  const histogram: number[] = []
  let total = 0,
    changed = 0,
    aboveOne = 0,
    absoluteLuminance = 0,
    maxLuminance = 0
  let peak = { value: 0, x: 0, y: 0 },
    worstBlock = { value: 0, x: 0, y: 0 }
  for (let top = 0; top < height; top += 8)
    for (let left = 0; left < width; left += 8) {
      let sumI = 0,
        sumT = 0,
        sumP = 0
      const endX = Math.min(left + 8, width),
        endY = Math.min(top + 8, height)
      for (let y = top; y < endY; y++)
        for (let x = left; x < endX; x++) {
          const i = 4 * (y * stride + x)
          const j = 4 * (y * referenceStride + x)
          if (a[i + 3] !== 0x3c00 || b[j + 3] !== 0x3c00) throw new Error('Expected opaque HDR.')
          const r = half[a[i]],
            g = half[a[i + 1]],
            blue = half[a[i + 2]]
          const R = half[b[j]],
            G = half[b[j + 1]],
            B = half[b[j + 2]]
          if (!(Math.min(r, g, blue, R, G, B) >= 0))
            throw new Error('Expected finite, nonnegative linear Rec.2020.')
          if (r === R && g === G && blue === B) {
            histogram[0] = (histogram[0] ?? 0) + 1
            continue
          }
          changed++
          const luminance =
            referenceWhite * Math.abs(0.2627 * (r - R) + 0.678 * (g - G) + 0.0593 * (blue - B))
          absoluteLuminance += luminance
          maxLuminance = Math.max(maxLuminance, luminance)
          const l =
            pq((1688 * r + 2146 * g + 262 * blue) / 4096) -
            pq((1688 * R + 2146 * G + 262 * B) / 4096)
          const m =
            pq((683 * r + 2951 * g + 462 * blue) / 4096) - pq((683 * R + 2951 * G + 462 * B) / 4096)
          const s =
            pq((99 * r + 309 * g + 3688 * blue) / 4096) - pq((99 * R + 309 * G + 3688 * B) / 4096)
          const dI = (720 * (l + m)) / 2
          const dT = (360 * (6610 * l - 13613 * m + 7003 * s)) / 4096
          const dP = (720 * (17933 * l - 17390 * m - 543 * s)) / 4096
          const distance = Math.hypot(dI, dT, dP)
          sumI += dI
          sumT += dT
          sumP += dP
          total += distance
          if (distance > 1) aboveOne++
          if (distance > peak.value) peak = { value: distance, x, y }
          const bin = Math.ceil(100 * distance)
          histogram[bin] = (histogram[bin] ?? 0) + 1
        }
      const block = Math.hypot(sumI, sumT, sumP) / ((endX - left) * (endY - top))
      if (block > worstBlock.value) worstBlock = { value: block, x: left, y: top }
    }

  const pixels = width * height
  function percentile(fraction: number) {
    let remaining = Math.ceil(fraction * pixels)
    for (let bin = 0; bin < histogram.length; bin++) {
      remaining -= histogram[bin] ?? 0
      if (remaining <= 0) return bin / 100 // Upper edge, rounded up to 0.01 ΔE_ITP.
    }
    throw new Error('Missing comparison pixels.')
  }
  return {
    pixels,
    changed,
    aboveOne,
    mean: total / pixels,
    p95: percentile(0.95),
    p99: percentile(0.99),
    p999: percentile(0.999),
    peak,
    worstBlock,
    meanAbsLuminanceNits: absoluteLuminance / pixels,
    maxAbsLuminanceNits: maxLuminance,
  }
}

type Appearance = ReturnType<typeof compareHdrAppearance>

// Both inputs are errors against the SAME uncompressed rendition. Two lossy
// encoders can be equally faithful while placing rounding noise in different pixels.
export function requireComparableFidelity(native: Appearance, reference: Appearance) {
  const checks: [string, number, number, number][] = [
    ['mean', native.mean, reference.mean, 0.25],
    ['99th percentile', native.p99, reference.p99, 1],
    ['99.9th percentile', native.p999, reference.p999, 1],
    ['worst pixel', native.peak.value, reference.peak.value, 1],
    ['worst 8×8 color bias', native.worstBlock.value, reference.worstBlock.value, 1],
  ]
  for (const [name, measured, baseline, margin] of checks) {
    if (!(measured <= baseline + margin))
      throw new Error(
        `Q100 ${name} error: ${measured} ΔE_ITP exceeds reference ${baseline} + ${margin}.`,
      )
  }
}
