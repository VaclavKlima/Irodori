import type { SeamProbe } from './crop-contract'
import { fitSdrSeamMatch, linearByByte } from './sdr-seam-match'
import sharp from 'sharp'
import { SRGB_TO_2020, type RGB } from '../../shared/hdr'
import { retouchLimits } from '../../shared/retouch'
import {
  HDR_RETOUCH_KNEE,
  RETOUCH_COLOR_MATCH_MAX_ANCHORS,
  RETOUCH_COLOR_MATCH_VERSION,
  RETOUCH_EDGE_COLOR_MATCH_MAX_ANCHORS,
  hdrRetouchLogRange,
  validateHdrRetouchMapping,
  type HdrRetouchMapping,
  type RetouchColorMatch,
  type RetouchAnchorColorMatch,
  type RetouchEdgeColorMatchAnchor,
} from '../../shared/retouch-render'

interface ColorMatchInput {
  probes?: SeamProbe[]
  contextPng: Uint8Array
  candidatePng: Uint8Array
  coverage: Uint8Array
  target: Uint8Array
  protect: Uint8Array
  nativeSide: number
  hdr?: HdrRetouchMapping
}

interface Sample {
  x: number
  y: number
  reference: RGB
  candidate: RGB
  color: RGB
  logGain: RGB
}

interface Samples {
  training: Sample[]
  heldOut: Sample[]
}

type Anchor = RetouchAnchorColorMatch['anchors'][number]
const fittingEdge = 128
const boundaryFittingEdge = 384
const channels = [0, 1, 2] as const
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const lumaWeights = (hdr: boolean): RGB =>
  hdr ? [0.2627, 0.678, 0.0593] : [0.2126, 0.7152, 0.0722]
const luma = (rgb: RGB, weights: RGB) =>
  rgb[0] * weights[0] + rgb[1] * weights[1] + rgb[2] * weights[2]

function colorFeature(rgb: RGB, weights: RGB): RGB {
  const sum = Math.max(0.000001, rgb[0] + rgb[1] + rgb[2])
  return [Math.log2(Math.max(0.000001, luma(rgb, weights))), rgb[0] / sum, rgb[2] / sum]
}

async function decodePng(bytes: Uint8Array, maximum: number) {
  if (!bytes.byteLength || bytes.byteLength > retouchLimits.candidateBytes)
    throw new Error('Invalid Retouch color-match image size.')
  const decoder = sharp(bytes, {
    limitInputPixels: maximum * maximum,
    failOn: 'warning',
  })
  const { format, width, height, pages } = await decoder.metadata()
  if (format !== 'png' || !width || width !== height || width > maximum || (pages ?? 1) !== 1)
    throw new Error('The Retouch color match requires a square PNG.')
  const data = await decoder.toColourspace('srgb').ensureAlpha().raw().toBuffer()
  return { data, width }
}

/** Sample the same normalized crop in both images. Discard clipped or transparent evidence. */
function sampleColors(
  { data, width }: Awaited<ReturnType<typeof decodePng>>,
  side: number,
  hdr?: HdrRetouchMapping,
) {
  const result: (RGB | undefined)[] = Array(side * side)
  const logRange = hdr ? hdrRetouchLogRange(hdr) : 0
  const pitch = width / side
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const offset = (Math.floor((y + 0.5) * pitch) * width + Math.floor((x + 0.5) * pitch)) * 4
      if (
        data[offset + 3] !== 255 ||
        channels.some((channel) => data[offset + channel] <= 2 || data[offset + channel] >= 253)
      )
        continue
      const red = linearByByte[data[offset]],
        green = linearByByte[data[offset + 1]],
        blue = linearByByte[data[offset + 2]]
      if (!hdr) {
        result[y * side + x] = [red, green, blue]
        continue
      }
      const peak = Math.max(red, green, blue)
      const scale = Math.min(hdr.peak, HDR_RETOUCH_KNEE * Math.expm1(peak * logRange)) / peak
      result[y * side + x] = [
        scale * (SRGB_TO_2020[0] * red + SRGB_TO_2020[1] * green + SRGB_TO_2020[2] * blue),
        scale * (SRGB_TO_2020[3] * red + SRGB_TO_2020[4] * green + SRGB_TO_2020[5] * blue),
        scale * (SRGB_TO_2020[6] * red + SRGB_TO_2020[7] * green + SRGB_TO_2020[8] * blue),
      ]
    }
  }
  return result
}

function excludedPixels(input: ColorMatchInput, side: number) {
  const { nativeSide, coverage, target, protect } = input
  const excluded = new Uint8Array(side * side)
  const interior = new Uint8Array(side * side).fill(1)
  const distances = new Uint8Array(side * side).fill(255)
  let hasRepair = false
  const grid = Uint16Array.from({ length: nativeSide }, (_, offset) =>
    Math.floor(((offset + 0.5) * side) / nativeSide),
  )
  for (let y = 0; y < nativeSide; y++) {
    for (let x = 0; x < nativeSide; x++) {
      const native = y * nativeSide + x
      const match = grid[y] * side + grid[x]
      if (coverage[native] || target[native]) {
        distances[match] = 0
        excluded[match] = 1
        hasRepair ||= Boolean(coverage[native])
      }
      if (protect[native]) excluded[match] = 1
      if (coverage[native] < 200 || target[native] < 200 || protect[native]) interior[match] = 0
    }
  }
  if (!hasRepair) return
  // A two-pass Manhattan distance transform keeps sampling in a bounded exterior ring.
  for (let i = 0; i < distances.length; i++) {
    if (i % side) distances[i] = Math.min(distances[i], 1 + distances[i - 1])
    if (i >= side) distances[i] = Math.min(distances[i], 1 + distances[i - side])
  }
  for (let i = distances.length - 1; i >= 0; i--) {
    if (i % side !== side - 1) distances[i] = Math.min(distances[i], 1 + distances[i + 1])
    if (i + side < distances.length) distances[i] = Math.min(distances[i], 1 + distances[i + side])
  }
  return { excluded, distances, interior }
}

function matchedSample(
  reference: RGB,
  candidate: RGB,
  x: number,
  y: number,
  weights: RGB,
  maximumGain: number,
): Sample | undefined {
  const logGain = channels.map((channel) =>
    Math.log2(reference[channel] / candidate[channel]),
  ) as RGB
  if (logGain.some((gain) => !Number.isFinite(gain) || Math.abs(gain) > maximumGain)) return
  return { x, y, reference, candidate, color: colorFeature(candidate, weights), logGain }
}

function recordSample(samples: Samples, sample: Sample, x: number, y: number, block = 3) {
  // Hold out spatial blocks instead of adjacent individual samples.
  const held = (Math.floor(x / block) + 2 * Math.floor(y / block)) % 5 === 0
  ;(held ? samples.heldOut : samples.training).push(sample)
}

function sameSurface(center: RGB, other: RGB | undefined, tolerance: number) {
  return (
    !!other && channels.every((channel) => Math.abs(other[channel] - center[channel]) <= tolerance)
  )
}

function collectSamples(
  masks: NonNullable<ReturnType<typeof excludedPixels>>,
  side: number,
  references: (RGB | undefined)[],
  candidates: (RGB | undefined)[],
  weights: RGB,
) {
  const samples: Samples = { training: [], heldOut: [] }
  const { excluded, distances } = masks
  const radius = Math.max(4, Math.ceil(side * 0.09))
  for (let y = 1; y < side - 1; y++) {
    for (let x = 1; x < side - 1; x++) {
      const i = y * side + x
      if (excluded[i] || distances[i] < 2 || distances[i] > radius) continue
      const reference = references[i],
        candidate = candidates[i]
      if (!reference || !candidate) continue
      const nearby = [i - 1, i + 1, i - side, i + side]
      const referenceLuma = luma(reference, weights)
      const candidateLuma = luma(candidate, weights)
      if (referenceLuma < 0.025 || candidateLuma < 0.025) continue
      const stable = (samples: (RGB | undefined)[], center: RGB, brightness: number) =>
        nearby.every(
          (neighbor) =>
            !excluded[neighbor] && sameSurface(center, samples[neighbor], brightness * 0.12),
        )
      if (
        !stable(references, reference, referenceLuma) ||
        !stable(candidates, candidate, candidateLuma)
      )
        continue
      const sample = matchedSample(
        reference,
        candidate,
        (x + 0.5) / side,
        (y + 0.5) / side,
        weights,
        1.2,
      )
      if (sample) recordSample(samples, sample, x, y)
    }
  }
  return samples
}

function collectBoundarySamples(
  { interior, excluded, distances }: NonNullable<ReturnType<typeof excludedPixels>>,
  side: number,
  references: (RGB | undefined)[],
  candidates: (RGB | undefined)[],
  weights: RGB,
) {
  const samples: Samples[] = Array.from({ length: 4 }, () => ({ training: [], heldOut: [] }))
  const block = Math.max(3, Math.round((3 * side) / fittingEdge))
  const directions = [
    { normal: -1, tangent: side },
    { normal: 1, tangent: side },
    { normal: -side, tangent: 1 },
    { normal: side, tangent: 1 },
  ]
  const steps = [2, 3, 4]
  for (let y = 1; y < side - 1; y++) {
    for (let x = 1; x < side - 1; x++) {
      const i = y * side + x
      const candidate = candidates[i]
      if (!interior[i] || !candidate) continue
      const candidateLuma = luma(candidate, weights)
      if (candidateLuma < 0.025) continue
      const rooms = [x, side - 1 - x, y, side - 1 - y]
      for (let direction = 0; direction < directions.length; direction++) {
        const { normal, tangent } = directions[direction]
        const room = rooms[direction]
        if (interior[i + normal] || room < 4) continue
        const alongCandidate = [i - tangent, i + tangent].map((j) => (interior[j] ? j : j - normal))
        if (
          ![i - normal, ...alongCandidate].every(
            (j) => interior[j] && sameSurface(candidate, candidates[j], candidateLuma * 0.065),
          )
        )
          continue
        const step = steps.find((distance) => {
          const point = i + distance * normal
          return distance + 2 <= room && !excluded[point] && distances[point] >= 2
        })
        if (!step) continue
        const outside = i + step * normal
        const near = references[outside]
        const next = references[outside + normal]
        const far = references[outside + 2 * normal]
        if (!near || !next || !far) continue
        const referenceLuma = luma(near, weights)
        if (referenceLuma < 0.025) continue
        const tolerance = referenceLuma * 0.055
        // Follow the outline by one cell when a tangent brushes the selected area.
        const alongReference = [outside - tangent, outside + tangent].map((j) =>
          excluded[j] ? j + normal : j,
        )
        if (
          ![outside + normal, outside + 2 * normal, ...alongReference].every(
            (j) => !excluded[j] && sameSurface(near, references[j], tolerance),
          )
        )
          continue
        // Estimate the clean surface over a short stable run outside the mask. Averaging
        // avoids amplifying quantization from the disclosed 8-bit context at the boundary.
        const reference = channels.map((c) => (near[c] + next[c] + far[c]) / 3) as RGB
        const sample = matchedSample(
          reference,
          candidate,
          (x + 0.5) / side,
          (y + 0.5) / side,
          weights,
          0.8,
        )
        if (!sample) continue
        recordSample(samples[direction], sample, x, y, block)
        break
      }
    }
  }
  return samples
}

function quantile(values: number[], fraction: number) {
  values.sort((a, b) => a - b)
  return values[Math.floor((values.length - 1) * fraction)]
}

function fitAnchor(
  local: Sample[],
  minimumInliers: number,
  minimumRadius: RGB,
  minimumSamples = minimumInliers + 8,
): Anchor | undefined {
  if (local.length < minimumSamples) return
  const median = channels.map((channel) =>
    quantile(
      local.map((p) => p.logGain[channel]),
      0.5,
    ),
  )
  const inliers = local.filter((p) =>
    channels.every((channel) => Math.abs(p.logGain[channel] - median[channel]) <= 0.19),
  )
  if (inliers.length < minimumInliers || inliers.length < local.length * 0.55) return
  const x = quantile(
    inliers.map((p) => p.x),
    0.5,
  )
  const y = quantile(
    inliers.map((p) => p.y),
    0.5,
  )
  const gain = channels.map(
    (channel) =>
      2 **
      quantile(
        inliers.map((p) => p.logGain[channel]),
        0.5,
      ),
  ) as RGB
  const color = channels.map((channel) =>
    quantile(
      inliers.map((p) => p.color[channel]),
      0.5,
    ),
  ) as RGB
  const maximumRadius = [1.15, 0.11, 0.14]
  const radius = channels.map((channel) =>
    clamp(
      1.8 *
        quantile(
          inliers.map((p) => Math.abs(p.color[channel] - color[channel])),
          0.85,
        ),
      minimumRadius[channel],
      maximumRadius[channel],
    ),
  ) as RGB
  return { x, y, gain, color, radius }
}

function fitAnchors(training: Sample[]) {
  const anchors: Anchor[] = []
  for (const y of [1 / 6, 0.5, 5 / 6]) {
    for (const x of [1 / 6, 0.5, 5 / 6]) {
      const local = training.filter(
        (sample) => Math.abs(sample.x - x) <= 0.25 && Math.abs(sample.y - y) <= 0.25,
      )
      const anchor = fitAnchor(local, 28, [0.65, 0.045, 0.065])
      if (anchor && !anchors.some((p) => Math.hypot(p.x - anchor.x, p.y - anchor.y) < 0.03))
        anchors.push(anchor)
    }
  }
  return anchors
}

function fitBoundaryAnchors(samples: Samples[]) {
  // Learn independently along each edge. Partition by sample count so a narrow supported
  // strip doesn't vanish into the wider crop-wide cells used for the exterior fit.
  const sides = samples
    .map(({ training }, direction) => {
      const axis = direction < 2 ? 'y' : 'x'
      return [...training].sort((a, b) => a[axis] - b[axis])
    })
    .filter((side) => side.length >= 24)
  if (!sides.length) return []
  const limit = Math.min(3, Math.floor(RETOUCH_COLOR_MATCH_MAX_ANCHORS / sides.length))
  return sides.flatMap((side) => {
    const segments = Math.min(limit, Math.floor(side.length / 24))
    return Array.from({ length: segments }, (_, segment) => {
      const start = Math.floor((segment * side.length) / segments)
      const end = Math.floor(((segment + 1) * side.length) / segments)
      return fitAnchor(side.slice(start, end), 16, [0.35, 0.024, 0.039])
    }).filter((anchor) => anchor !== undefined)
  })
}

function smoothstep(minimum: number, maximum: number, value: number) {
  const t = clamp((value - minimum) / (maximum - minimum), 0, 1)
  return t * t * (3 - 2 * t)
}

function matchColor(
  sample: Sample,
  anchors: readonly (Anchor | RetouchEdgeColorMatchAnchor)[],
  maximum: number,
) {
  const gain: RGB = [0, 0, 0]
  let totalWeight = 0,
    strength = 0
  let edge = false
  for (const anchor of anchors) {
    const distance = Math.max(
      ...channels.map((c) => Math.abs(sample.color[c] - anchor.color[c]) / anchor.radius[c]),
    )
    const spatialDistance = (sample.x - anchor.x) ** 2 + (sample.y - anchor.y) ** 2
    const colorWeight = 1 - smoothstep(0.55, 1, distance)
    const spatialRadius = 'spatialRadius' in anchor ? anchor.spatialRadius : 0
    edge = spatialRadius > 0
    const support = edge
      ? colorWeight * (1 - smoothstep(0.35, 1, Math.sqrt(spatialDistance) / spatialRadius))
      : colorWeight
    const weight = edge ? support : support / (1 + 16 * spatialDistance)
    totalWeight += weight
    strength = Math.max(strength, support)
    for (const channel of channels) gain[channel] += weight * anchor.gain[channel]
  }
  if (!totalWeight) return { rgb: sample.candidate, strength: 0 }
  const rgb = channels.map((channel) => {
    const candidate = sample.candidate[channel]
    const adjusted = (candidate * gain[channel]) / totalWeight
    return edge
      ? clamp(candidate + strength * (adjusted - candidate), 0, maximum)
      : candidate + strength * (clamp(adjusted, 0, maximum) - candidate)
  }) as RGB
  return { rgb, strength }
}

function colorError(reference: RGB, rgb: RGB) {
  return channels.reduce<number>(
    (error, c) => error + Math.abs(Math.log2(reference[c] / Math.max(0.000001, rgb[c]))),
    0,
  )
}

function measuredError(sample: Sample, anchors: Anchor[], maximum: number) {
  const { rgb, strength } = matchColor(sample, anchors, maximum)
  const error = colorError(sample.reference, rgb)
  return { error, strength }
}

function verifyFit(heldOut: Sample[], anchors: Anchor[], maximum: number, exterior?: Anchor[]) {
  if (!anchors.length || heldOut.length < 24) return false
  let baselineError = 0,
    fittedError = 0,
    supported = 0,
    worsened = 0
  for (const sample of heldOut) {
    const { error: after, strength } = measuredError(sample, anchors, maximum)
    if (strength < 0.5 && !exterior) continue
    if (strength >= 0.5) supported++
    const before = exterior
      ? measuredError(sample, exterior, maximum).error
      : sample.logGain.reduce((sum, gain) => sum + Math.abs(gain), 0)
    baselineError += before
    fittedError += after
    if (after > before + (exterior ? 0.09 : 0.18)) worsened++
  }
  return (
    supported >= 24 &&
    supported >= heldOut.length * (exterior ? 0.7 : 0.35) &&
    baselineError / ((exterior ? heldOut.length : supported) * 3) >= (exterior ? 0.025 : 0.045) &&
    fittedError <= baselineError * 0.8 &&
    worsened <= (exterior ? heldOut.length : supported) * 0.15
  )
}

function fitEdgeResiduals(boundary: Samples[], side: number, base: Anchor[], maximum: number) {
  const residual = (sample: Sample): Sample => {
    const candidate = matchColor(sample, base, maximum).rgb
    const logGain = channels.map((c) => Math.log2(sample.reference[c] / candidate[c])) as RGB
    // Use the original candidate color feature for both passes, as in the compositor.
    return { ...sample, candidate, logGain }
  }
  const heldOut = boundary.flatMap(({ heldOut }) => heldOut.map(residual))
  const anchors: RetouchEdgeColorMatchAnchor[] = []
  const grid = 24
  const trainingRadius = 0.055
  const block = Math.max(3, Math.round((3 * side) / fittingEdge))
  const groups = new Map<number, Sample[]>()
  // Keep normal directions separate while proposing a fit. Neighboring sides can have
  // different errors. Validation still checks every qualified nearby sample.
  for (const [direction, { training }] of boundary.entries()) {
    for (const sample of training.map(residual)) {
      const col = Math.floor(sample.x * grid)
      const row = Math.floor(sample.y * grid)
      for (let y = Math.max(0, row - 1); y <= Math.min(grid - 1, row + 1); y++) {
        for (let x = Math.max(0, col - 1); x <= Math.min(grid - 1, col + 1); x++) {
          if (Math.hypot(sample.x - (x + 0.5) / grid, sample.y - (y + 0.5) / grid) > trainingRadius)
            continue
          const key = x + grid * (y + grid * direction)
          const group = groups.get(key)
          if (group) group.push(sample)
          else groups.set(key, [sample])
        }
      }
    }
  }
  const ranked = [...groups.values()]
    .map((group) => {
      const anchor = fitAnchor(group, 5, [0.27, 0.02, 0.03], 6)
      if (!anchor) return
      const gain = anchor.gain.map((value) => clamp(value, 2 ** -0.3, 2 ** 0.3)) as RGB
      return {
        anchor: { ...anchor, gain },
        score: Math.max(...gain.map((value) => Math.abs(Math.log2(value)))),
      }
    })
    .filter((entry) => entry !== undefined)
    .filter(({ score }) => score >= 0.04)
    .sort((a, b) => b.score - a.score)
  const improves = (edge: RetouchEdgeColorMatchAnchor) => {
    const corrected = [...anchors, edge]
    const supportedBlocks = new Set<number>()
    let supported = 0,
      before = 0,
      after = 0,
      worse = 0
    for (const sample of heldOut) {
      if (Math.hypot(sample.x - edge.x, sample.y - edge.y) >= edge.spatialRadius) continue
      const local = matchColor(sample, [edge], maximum)
      if (local.strength < 0.15) continue
      const baseline = colorError(sample.reference, matchColor(sample, anchors, maximum).rgb)
      const fitted = colorError(sample.reference, matchColor(sample, corrected, maximum).rgb)
      if (local.strength >= 0.25) {
        supported++
        supportedBlocks.add(
          Math.floor((sample.x * side) / block) + side * Math.floor((sample.y * side) / block),
        )
      }
      before += baseline
      after += fitted
      if (fitted > baseline + 0.06) worse++
    }
    // A sparse edge may provide one held-out block. Require more support and a
    // stronger improvement when there is no second block to confirm the fit.
    return (
      worse <= supported * 0.15 &&
      (supportedBlocks.size >= 2
        ? supported >= 4 && after < before * 0.8
        : supported >= 6 && after < before * 0.6)
    )
  }
  for (const { anchor } of ranked) {
    if (anchors.length === RETOUCH_EDGE_COLOR_MATCH_MAX_ANCHORS) break
    if (anchors.some((other) => Math.hypot(anchor.x - other.x, anchor.y - other.y) < 0.03)) continue
    // Tighten support when a wider fit would also move a nearby, already matched edge.
    const edge = [0.1, 0.075].map((spatialRadius) => ({ ...anchor, spatialRadius })).find(improves)
    if (edge) anchors.push(edge)
  }
  return anchors
}

function fitNativeSeam(
  probes: SeamProbe[],
  candidate: Awaited<ReturnType<typeof decodePng>>,
  peak: number,
  hdr?: HdrRetouchMapping,
): RetouchColorMatch | undefined {
  const samples: Samples = { training: [], heldOut: [] }
  const weights = lumaWeights(!!hdr)
  const logRange = hdr ? hdrRetouchLogRange(hdr) : 0
  for (const { x, y, reference } of probes) {
    const pixel =
      (Math.floor(y * candidate.width) * candidate.width + Math.floor(x * candidate.width)) * 4
    const rgb = channels.map((c) => linearByByte[candidate.data[pixel + c]]) as RGB
    if (rgb.some((value) => value === 0 || value === 1)) continue
    const maximum = Math.max(...rgb)
    const scale = hdr ? (HDR_RETOUCH_KNEE * Math.expm1(maximum * logRange)) / maximum : 1
    const linear = hdr
      ? (channels.map(
          (c) =>
            scale * channels.reduce<number>((sum, j) => sum + SRGB_TO_2020[c * 3 + j] * rgb[j], 0),
        ) as RGB)
      : rgb
    const sample = matchedSample(reference, linear, x, y, weights, 0.8)
    if (sample) recordSample(samples, sample, x * fittingEdge, y * fittingEdge)
  }
  const anchors = fitAnchors(samples.training)
  if (verifyFit(samples.heldOut, anchors, peak)) {
    const edgeAnchors = fitEdgeResiduals([samples], fittingEdge, anchors, peak)
    return {
      version: RETOUCH_COLOR_MATCH_VERSION,
      anchors,
      ...(edgeAnchors.length ? { edgeAnchors } : {}),
    }
  }
  const edgeAnchors = fitEdgeResiduals([samples], fittingEdge, [], peak)
  if (!edgeAnchors.length) return
  // The existing GPU recipe requires a base anchor. Identity leaves only the local offsets.
  return {
    version: RETOUCH_COLOR_MATCH_VERSION,
    anchors: [{ x: 0.5, y: 0.5, gain: [1, 1, 1], color: [0, 1 / 3, 1 / 3], radius: [1, 0.1, 0.1] }],
    edgeAnchors,
  }
}

/** Estimate a reviewable correction from unchanged, locally smooth context outside the repair. */
export async function fitRetouchColorMatch(
  input: ColorMatchInput,
): Promise<RetouchColorMatch | undefined> {
  const { nativeSide, coverage, target, protect, contextPng, candidatePng, hdr } = input
  if (
    !Number.isSafeInteger(nativeSide) ||
    nativeSide < 1 ||
    nativeSide > retouchLimits.nativeContextSide ||
    [coverage, target, protect].some((mask) => mask.byteLength !== nativeSide * nativeSide)
  )
    throw new Error('Invalid Retouch color-match coverage.')
  if (hdr) validateHdrRetouchMapping(hdr)
  const [reference, candidate] = await Promise.all([
    decodePng(contextPng, retouchLimits.contextSide),
    decodePng(candidatePng, retouchLimits.candidateSide),
  ])
  if (
    reference.width !== Math.min(nativeSide, retouchLimits.contextSide) ||
    candidate.width < reference.width
  )
    throw new Error('The Retouch color match does not share the disclosed crop.')
  const texturedSeam = () => {
    if (hdr) return
    const masks = excludedPixels(input, reference.width)
    if (masks) return fitSdrSeamMatch(reference, candidate, masks, nativeSide, input.probes)
  }
  if (input.probes)
    return fitNativeSeam(input.probes, candidate, hdr?.peak ?? 1, hdr) ?? texturedSeam()
  const side = Math.min(fittingEdge, reference.width)
  if (side < 24) return
  const masks = excludedPixels(input, side)
  if (!masks) return
  const weights = lumaWeights(!!hdr)
  const references = sampleColors(reference, side, hdr)
  const candidates = sampleColors(candidate, side, hdr)
  const exterior = collectSamples(masks, side, references, candidates, weights)
  const peak = hdr?.peak ?? 1
  const exteriorFit = exterior.training.length >= 96 ? fitAnchors(exterior.training) : []
  const exteriorAnchors = verifyFit(exterior.heldOut, exteriorFit, peak) ? exteriorFit : []
  const boundarySide = Math.min(boundaryFittingEdge, reference.width)
  // Sample the seam more finely than the broad exterior. A repair perimeter can be
  // narrow and irregular at the exterior fit's lower resolution.
  const sameGrid = boundarySide === side
  const boundaryMasks = sameGrid ? masks : excludedPixels(input, boundarySide)
  if (!boundaryMasks) return
  const boundary = collectBoundarySamples(
    boundaryMasks,
    boundarySide,
    sameGrid ? references : sampleColors(reference, boundarySide, hdr),
    sameGrid ? candidates : sampleColors(candidate, boundarySide, hdr),
    weights,
  )
  const boundaryAnchors = fitBoundaryAnchors(boundary)
  const boundaryHeldOut = boundary.flatMap(({ heldOut }) => heldOut)
  const anchors = verifyFit(boundaryHeldOut, boundaryAnchors, peak, exteriorAnchors)
    ? boundaryAnchors
    : exteriorAnchors
  if (!anchors.length) return texturedSeam()
  const edgeAnchors = fitEdgeResiduals(boundary, boundarySide, anchors, peak)
  return {
    version: RETOUCH_COLOR_MATCH_VERSION,
    anchors,
    ...(edgeAnchors.length ? { edgeAnchors } : {}),
  }
}
