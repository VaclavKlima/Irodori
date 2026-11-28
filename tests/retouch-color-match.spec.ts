import { expect, test } from '@playwright/test'
import sharp from 'sharp'
import { fitRetouchColorMatch } from '../src/main/retouch/color-match'
import {
  createHdrRetouchMapping,
  encodeHdrRetouchContext,
  validateRetouchColorMatch,
  type HdrRetouchMapping,
  type RetouchAnchorColorMatch,
} from '../src/shared/retouch-render'
import type { RGB } from '../src/shared/hdr'

const linear = (byte: number) =>
  Math.round(255 * (byte <= 0.0031308 ? byte * 12.92 : 1.055 * byte ** (1 / 2.4) - 0.055))

function contextPng(side: number, pixel: (x: number, y: number) => RGB, hdr?: HdrRetouchMapping) {
  const bytes = Buffer.alloc(side * side * 3)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const rgb = pixel((x + 0.5) / side, (y + 0.5) / side)
      bytes.set(hdr ? encodeHdrRetouchContext(rgb, hdr) : rgb.map(linear), (y * side + x) * 3)
    }
  }
  return sharp(bytes, { raw: { width: side, height: side, channels: 3 } })
    .png()
    .toBuffer()
}

function masks(side: number) {
  const coverage = new Uint8Array(side * side),
    target = new Uint8Array(coverage.length),
    protect = new Uint8Array(coverage.length)
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = y * side + x,
        u = (x + 0.5) / side,
        v = (y + 0.5) / side
      if (u > 0.22 && u < 0.78 && v > 0.24 && v < 0.76) target[i] = 255
      if (u < 0.17) protect[i] = 255
      coverage[i] = protect[i] ? 0 : target[i]
    }
  }
  return { coverage, target, protect, nativeSide: side }
}

const scene = (x: number, y: number): RGB => [
  0.16 + x * 0.045 + y * 0.05,
  0.25 + x * 0.025 + y * 0.04,
  0.38 + x * 0.03 + y * 0.075,
]

function assertAnchorMatch(value: unknown): asserts value is RetouchAnchorColorMatch {
  validateRetouchColorMatch(value)
  expect(value.version).toBe('retouch-color-match-v1')
}

function correctedRgb(match: RetouchAnchorColorMatch, pixel: RGB, x: number, y: number): RGB {
  const [red, green, blue] = pixel
  const sum = red + green + blue
  const color = [Math.log2(red * 0.2126 + green * 0.7152 + blue * 0.0722), red / sum, blue / sum]
  const apply = (input: RGB, anchors: RetouchAnchorColorMatch['anchors'], edge = false): RGB => {
    const weights = anchors.map((anchor) => {
      const distance = Math.max(
        ...color.map(
          (value, channel) => Math.abs(value - anchor.color[channel]) / anchor.radius[channel],
        ),
      )
      const spatial = Math.hypot(x - anchor.x, y - anchor.y)
      const chromatic = 1 - smooth((distance - 0.55) / 0.45)
      if ('spatialRadius' in anchor && typeof anchor.spatialRadius === 'number') {
        const support = chromatic * (1 - smooth((spatial / anchor.spatialRadius - 0.35) / 0.65))
        return { support, weight: support }
      }
      return { support: chromatic, weight: chromatic / (1 + 16 * spatial ** 2) }
    })
    const total = weights.reduce((sum, { weight }) => sum + weight, 0)
    if (!total) return input
    const strength = Math.max(...weights.map(({ support }) => support))
    return input.map((value, channel) => {
      const gain =
        anchors.reduce((sum, anchor, i) => sum + anchor.gain[channel] * weights[i].weight, 0) /
        total
      return edge
        ? Math.min(1, value * (1 + (gain - 1) * strength))
        : value + (Math.min(1, value * gain) - value) * strength
    }) as RGB
  }
  return apply(apply(pixel, match.anchors), match.edgeAnchors ?? [], true)
}

function smooth(value: number) {
  const t = Math.min(1, Math.max(0, value))
  return t * t * (3 - 2 * t)
}

test('reduces color seams along both sides of a wide repair whose generated sky drifts inside the guide', async () => {
  const side = 256
  const repaired = (x: number, y: number) => x > 0.1 && x < 0.9 && y > 0.31 && y < 0.69
  const target = Uint8Array.from({ length: side * side }, (_, i) =>
    repaired(((i % side) + 0.5) / side, (Math.floor(i / side) + 0.5) / side) ? 255 : 0,
  )
  const input = (x: number, y: number): RGB => (repaired(x, y) ? [0.72, 0.47, 0.34] : scene(x, y))
  const generated = (x: number, y: number): RGB => {
    const [r, g, b] = scene(x, y)
    if (!repaired(x, y)) return [r, g, b]
    return [r * (1.25 - 0.26 * x), g * (1.12 + 0.06 * x), b * (1.07 + 0.22 * x)]
  }
  const [context, candidate] = await Promise.all([
    contextPng(side, input),
    contextPng(side, generated),
  ])
  const match = await fitRetouchColorMatch({
    nativeSide: side,
    target,
    coverage: target,
    protect: new Uint8Array(side * side),
    contextPng: context,
    candidatePng: candidate,
  })
  assertAnchorMatch(match)
  for (const [x, y] of [
    [0.12, 0.46],
    [0.88, 0.46],
    [0.12, 0.58],
    [0.88, 0.58],
  ]) {
    const original = scene(x, y)
    const pixel = generated(x, y)
    const corrected = correctedRgb(match, pixel, x, y)
    const averageError = (values: RGB) =>
      values.reduce(
        (total, value, channel) => total + Math.abs(Math.log2(value / original[channel])),
        0,
      ) / 3
    expect(averageError(corrected)).toBeLessThan(averageError(pixel) * 0.5)
  }
})

test('corrects opposite residuals along a repair edge and limits the change to supported neighborhoods', async () => {
  const side = 384
  const repaired = (x: number, y: number) => x > 0.2 && x < 0.78 && y > 0.22 && y < 0.73
  const target = Uint8Array.from({ length: side * side }, (_, i) =>
    repaired(((i % side) + 0.5) / side, (Math.floor(i / side) + 0.5) / side) ? 255 : 0,
  )
  const clean = (x: number, y: number): RGB => [
    0.16 + 0.04 * x + 0.022 * y,
    0.24 + 0.05 * x + 0.04 * y,
    0.38 + 0.035 * x + 0.071 * y,
  ]
  const gains = [1.16, 1.19, 1.1]
  const cornerDrift = [0.11, 0.14, 0.096]
  const lowerDrift = [0.1, 0.13, 0.09]
  const generated = (x: number, y: number): RGB => {
    const left = repaired(x, y) ? 1 - smooth((x - 0.2) / 0.13) : 0
    const corner = left * (1 - smooth((y - 0.22) / 0.16))
    const lower = left * (1 - smooth(Math.abs(y - 0.59) / 0.12))
    return clean(x, y).map(
      (value, c) => value * (gains[c] - cornerDrift[c] * corner + lowerDrift[c] * lower),
    ) as RGB
  }
  const [contextPngBytes, candidatePng] = await Promise.all([
    contextPng(side, (x, y) => (repaired(x, y) ? [0.75, 0.51, 0.25] : clean(x, y))),
    contextPng(side, generated),
  ])
  const match = await fitRetouchColorMatch({
    nativeSide: side,
    target,
    coverage: target,
    protect: new Uint8Array(target.length),
    contextPng: contextPngBytes,
    candidatePng,
  })
  assertAnchorMatch(match)
  const broad = { version: match.version, anchors: match.anchors }
  expect(match.edgeAnchors?.some(({ gain }) => gain[1] > 1.04)).toBe(true)
  expect(match.edgeAnchors?.some(({ gain }) => gain[1] < 0.96)).toBe(true)
  for (const [x, y] of [
    [0.204, 0.244],
    [0.203, 0.59],
  ]) {
    const original = clean(x, y)
    const candidate = generated(x, y)
    const error = (rgb: RGB) =>
      rgb.reduce((sum, value, c) => sum + Math.abs(value - original[c]), 0)
    expect(error(correctedRgb(match, candidate, x, y))).toBeLessThan(
      error(correctedRgb(broad, candidate, x, y)) * 0.35,
    )
  }
  expect(correctedRgb(match, generated(0.77, 0.223), 0.77, 0.223)).toEqual(
    correctedRgb(broad, generated(0.77, 0.223), 0.77, 0.223),
  )
})

test('matches local clean color and exposure without learning from the repair or protected area', async () => {
  const side = 192
  const [context, candidate, dirtyContext] = await Promise.all([
    contextPng(side, scene),
    contextPng(256, (x, y) => {
      const [red, green, blue] = scene(x, y)
      return [red * 1.4, green * 1.15, blue * 1.35]
    }),
    contextPng(side, (x, y) => {
      if (x < 0.16 || (x > 0.25 && x < 0.75 && y > 0.27 && y < 0.73)) return [0.61, 0.2, 0.06]
      return scene(x, y)
    }),
  ])
  const draft = { ...masks(side), candidatePng: candidate, contextPng: context }
  const match = await fitRetouchColorMatch(draft)
  assertAnchorMatch(match)
  expect(match.anchors.length).toBeGreaterThan(2)
  for (const { gain } of match.anchors) {
    expect(gain[0]).toBeCloseTo(1 / 1.4, 1)
    expect(gain[1]).toBeCloseTo(1 / 1.15, 1)
    expect(gain[2]).toBeCloseTo(1 / 1.35, 1)
  }
  expect(await fitRetouchColorMatch({ ...draft, contextPng: dirtyContext })).toEqual(match)
})

test('fits a scaled opaque RAW context in scene-linear HDR', async () => {
  const hdr = createHdrRetouchMapping(2.5)
  const side = 1024
  const nativeSide = 1536
  const [before, after] = await Promise.all([
    contextPng(side, scene, hdr),
    contextPng(1088, (x, y) => scene(x, y).map((channel) => channel * 1.28) as RGB, hdr),
  ])
  const match = await fitRetouchColorMatch({
    ...masks(nativeSide),
    contextPng: before,
    candidatePng: after,
    hdr,
  })
  assertAnchorMatch(match)
  for (const anchor of match.anchors) {
    for (const gain of anchor.gain) expect(gain).toBeCloseTo(1 / 1.28, 1)
  }
})

test('declines identity, clipped or unmatched texture, and a crop without usable surroundings', async () => {
  const side = 96
  const [context, shiftedTexture, clipped] = await Promise.all([
    contextPng(side, scene),
    contextPng(side, (x, y) =>
      (Math.floor(x * side) + Math.floor(y * side)) % 2 ? [0.07, 0.13, 0.21] : [0.42, 0.56, 0.72],
    ),
    contextPng(side, () => [0.4, 0.5, 1]),
  ])
  const draft = { ...masks(side), contextPng: context }
  expect(await fitRetouchColorMatch({ ...draft, candidatePng: context })).toBeUndefined()
  expect(await fitRetouchColorMatch({ ...draft, candidatePng: shiftedTexture })).toBeUndefined()
  expect(await fitRetouchColorMatch({ ...draft, candidatePng: clipped })).toBeUndefined()
  expect(
    await fitRetouchColorMatch({
      ...draft,
      candidatePng: shiftedTexture,
      target: new Uint8Array(side * side).fill(255),
    }),
  ).toBeUndefined()
})

test('rejects masks and images that do not share the disclosed geometry', async () => {
  const context = await contextPng(48, scene)
  const smaller = await contextPng(32, scene)
  const draft = { ...masks(48), contextPng: context, candidatePng: context }
  await expect(fitRetouchColorMatch({ ...draft, protect: new Uint8Array(1) })).rejects.toThrow(
    'Invalid Retouch color-match coverage.',
  )
  await expect(fitRetouchColorMatch({ ...draft, candidatePng: smaller })).rejects.toThrow(
    'The Retouch color match does not share the disclosed crop.',
  )
})

test('native seam evidence supports dark pixels and shifts confined to the feather', async () => {
  const side = 256
  const context = await contextPng(side, () => [0.008, 0.013, 0.022])
  for (const reference of [
    [0.008, 0.013, 0.022],
    [0.16, 0.25, 0.38],
  ] as RGB[]) {
    const candidate = await contextPng(side, (x) =>
      x < 0.27 ? (reference.map((value) => value * 1.28) as RGB) : reference,
    )
    const probes = Array.from({ length: 140 }, (_, i) => ({
      x: 0.25,
      y: (i + 55.5) / side,
      reference,
    }))
    const fit = await fitRetouchColorMatch({
      ...masks(side),
      contextPng: context,
      candidatePng: candidate,
      probes,
    })
    assertAnchorMatch(fit)
    expect(fit.anchors.some(({ gain }) => gain[1] < 0.85)).toBe(true)
  }
})

test('uses aligned dark texture around a scaled repair and excludes target and Protect from the SDR fit', async () => {
  const side = 1024,
    native = 1536
  const { coverage, target, protect } = masks(native)
  const picture = async (variant: 'source' | 'shifted' | 'marked') => {
    const data = Buffer.alloc(side * side * 3)
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const u = (x + 0.5) / side,
          v = (y + 0.5) / side
        const waves = Math.sin(x / 11 + y / 27) + Math.cos(y / 16) + 0.4 * Math.sin(x / 2)
        const red = 70 + 13 * waves,
          green = 28 + 6 * waves
        const slot = Math.floor(v * native) * native + Math.floor(u * native)
        data.set(
          variant === 'marked' && (target[slot] || protect[slot])
            ? [220, 10, 200]
            : variant === 'shifted'
              ? [red * 1.35 + 15 * u, green * 1.25 + 7, 2]
              : [red, green, 1],
          3 * (y * side + x),
        )
      }
    return sharp(data, { raw: { width: side, height: side, channels: 3 } })
      .png()
      .toBuffer()
  }
  const [contextPng, candidatePng, marked] = await Promise.all([
    picture('source'),
    picture('shifted'),
    picture('marked'),
  ])
  const job = { nativeSide: native, coverage, target, protect, contextPng, candidatePng }
  const match = await fitRetouchColorMatch(job)
  validateRetouchColorMatch(match)
  expect(match.version).toBe('retouch-sdr-seam-v1')
  expect(await fitRetouchColorMatch({ ...job, contextPng: marked })).toEqual(match)
  expect(await fitRetouchColorMatch({ ...job, contextPng: candidatePng })).toBeUndefined()
  expect(await fitRetouchColorMatch({ ...job, probes: [] })).toBeUndefined()
})
