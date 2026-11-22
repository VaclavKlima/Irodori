import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { composeRetouch } from '../src/main/processing/retouch'
import { SRGB_TO_2020 } from '../src/shared/hdr'
import {
  maskCanonicalPoint,
  maskOutputSize,
  prepareMaskOutputPoint,
  type MaskGeometry,
} from '../src/shared/mask-geometry'
import {
  createHdrRetouchMapping,
  encodeHdrRetouchContext,
  HDR_RETOUCH_KNEE,
  HDR_RETOUCH_RENDER_VERSION,
  RETOUCH_COLOR_MATCH_VERSION,
  RETOUCH_EDGE_COLOR_MATCH_MAX_ANCHORS,
  retouchPixelIdentity,
  retouchContextLinearSrgb,
  validateHdrRetouchMapping,
  validateRetouchColorMatch,
  type RetouchColorMatch,
} from '../src/shared/retouch-render'
import { cropAdmission } from './crop-frame.helpers'

const geometry: MaskGeometry = {
  version: 1,
  sourceWidth: 211,
  sourceHeight: 167,
  canonicalWidth: 167,
  canonicalHeight: 211,
  flip: 7,
  correction: {
    width: 201,
    height: 149,
    left: 5,
    top: 9,
    distortion: Array.from({ length: 4096 }, (_, i) => Math.fround(0.84 + 0.1 * (i / 4095) ** 2)),
  },
}

test('HDR Retouch context caps the reconstructable scene range and maps corrected pixel centers', () => {
  expect(createHdrRetouchMapping(1024).peak).toBe(32)
  expect(createHdrRetouchMapping(0.125).peak).toBe(1)
  expect(() => validateHdrRetouchMapping({ ...createHdrRetouchMapping(4), peak: 33 })).toThrow(
    'Unsupported HDR Retouch mapping',
  )
  const color = retouchContextLinearSrgb(8, 8, 8)
  const mapping = createHdrRetouchMapping(8)
  expect(encodeHdrRetouchContext(color, mapping)).toEqual([255, 255, 255])
  expect(encodeHdrRetouchContext([0, 0, 0], mapping)).toEqual([0, 0, 0])
  const inverse = prepareMaskOutputPoint(geometry)
  for (const point of [
    { x: 12.5, y: 35.5 },
    { x: 148.5, y: 200.5 },
    { x: 90.5, y: 126.5 },
  ]) {
    const projected = inverse(maskCanonicalPoint(point, geometry))
    expect(projected?.x).toBeCloseTo(point.x, 10)
    expect(projected?.y).toBeCloseTo(point.y, 10)
  }
})

test('Dawn pulls canonical RAW repair coverage into the corrected grid and blends bounded Rec.2020', async () => {
  const { width, height } = maskOutputSize(geometry),
    bounds = { x: 101, y: 115, size: 38 },
    mapping = createHdrRetouchMapping(8),
    data = new Float32Array(width * height * 4)
  for (let start = 0; start < data.length; start += 4) data.set([-0, 1.5, -0.015625, 1], start)
  const original = data.slice()
  const coverage = Buffer.alloc(bounds.size ** 2)
  for (let y = 4; y < bounds.size - 4; y++)
    for (let x = 4; x < bounds.size - 4; x++) {
      if (x >= 14 && x < 21 && y >= 14 && y < 23) continue
      coverage[y * bounds.size + x] = x === 4 || y === 4 ? 127 : 255
    }
  const patchSize = bounds.size * 2
  const patch = await sharp({
    create: { width: patchSize, height: patchSize, channels: 3, background: '#ff8000' },
  })
    .png()
    .toBuffer()
  const directory = test.info().outputPath('source')
  await mkdir(directory, { recursive: true })
  const sha = (value: Buffer) => createHash('sha256').update(value).digest('hex')
  const patchPath = join(directory, 'patch.png')
  const coveragePath = join(directory, 'coverage.r8')
  await Promise.all([writeFile(patchPath, patch), writeFile(coveragePath, coverage)])
  await composeRetouch(
    { width, height, data, maskGeometry: geometry },
    [
      {
        bounds,
        hdr: mapping,
        patch: { path: patchPath, sha256: sha(patch) },
        coverage: { path: coveragePath, sha256: sha(coverage) },
      },
    ],
    cropAdmission(),
    new AbortController().signal,
    'scene-linear-rec2020',
  )
  const patchColor = [8, 8 * ((128 / 255 + 0.055) / 1.055) ** 2.4, 0],
    expected = [0, 1, 2].map((row) =>
      SRGB_TO_2020.slice(row * 3, row * 3 + 3).reduce(
        (sum, coefficient, channel) => sum + coefficient * patchColor[channel],
        0,
      ),
    )
  const words = new Uint32Array(data.buffer),
    originalWords = new Uint32Array(original.buffer)
  const maskAt = (x: number, y: number) =>
    x >= 0 && x < bounds.size && y >= 0 && y < bounds.size ? coverage[y * bounds.size + x] / 255 : 0
  let maxError = 0,
    zero = 0,
    partial = 0,
    full = 0,
    protectedPixels = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const point = maskCanonicalPoint({ x: x + 0.5, y: y + 0.5 }, geometry),
        localX = point.x * geometry.canonicalWidth - bounds.x - 0.5,
        localY = point.y * geometry.canonicalHeight - bounds.y - 0.5,
        ix = Math.floor(localX),
        iy = Math.floor(localY),
        fx = localX - ix,
        fy = localY - iy,
        weight =
          (maskAt(ix, iy) * (1 - fx) + maskAt(ix + 1, iy) * fx) * (1 - fy) +
          (maskAt(ix, iy + 1) * (1 - fx) + maskAt(ix + 1, iy + 1) * fx) * fy,
        offset = (y * width + x) * 4
      if (weight === 0) {
        zero++
        if (localX > 15 && localX < 19 && localY > 15 && localY < 21) protectedPixels++
        if (
          words[offset] !== originalWords[offset] ||
          words[offset + 1] !== originalWords[offset + 1] ||
          words[offset + 2] !== originalWords[offset + 2]
        )
          throw new Error('A zero-coverage RAW pixel changed.')
      } else {
        if (weight > 0.999999) full++
        else partial++
        for (let channel = 0; channel < 3; channel++)
          maxError = Math.max(
            maxError,
            Math.abs(
              data[offset + channel] -
                (original[offset + channel] * (1 - weight) + expected[channel] * weight),
            ),
          )
      }
      if (words[offset + 3] !== originalWords[offset + 3]) throw new Error('RAW alpha changed.')
    }
  expect(zero).toBeGreaterThan(width * height * 0.85)
  expect(protectedPixels).toBeGreaterThan(12)
  expect(full).toBeGreaterThan(300)
  expect(partial).toBeGreaterThan(60)
  expect(maxError).toBeLessThan(0.0003)
})

test('Dawn matches supported RAW patch colors before coverage and leaves protected bits exact', async () => {
  const width = 53,
    height = 48,
    bounds = { x: 2, y: 2, size: 41 },
    mapping = createHdrRetouchMapping(2),
    data = new Float32Array(width * height * 4),
    coverage = Buffer.alloc(bounds.size ** 2),
    patchRgb = Buffer.alloc(bounds.size ** 2 * 3),
    supportedColor = [146, 173, 214],
    unsupportedColor = [0, 140, 22]
  for (let i = 0; i < data.length; i += 4) data.set([-0, 1.5, -0.015625, 0.8125], i)
  for (let y = 0; y < bounds.size; y++)
    for (let x = 0; x < bounds.size; x++)
      patchRgb.set(x < 26 ? supportedColor : unsupportedColor, (y * bounds.size + x) * 3)
  const samples = [
    { x: 3, y: 18, coverage: 255, supported: true },
    { x: 8, y: 18, coverage: 128, supported: true },
    { x: 22, y: 18, coverage: 128, supported: true },
    { x: 24, y: 18, coverage: 255, supported: true },
    { x: 30, y: 18, coverage: 255, supported: false },
  ]
  for (const p of samples) coverage[p.y * bounds.size + p.x] = p.coverage
  const scene = (rgb: number[]) => {
    const linear = rgb.map((value) => {
      const code = value / 255
      return code <= 0.04045 ? code / 12.92 : ((code + 0.055) / 1.055) ** 2.4
    })
    const peak = Math.max(...linear)
    const scale =
      (HDR_RETOUCH_KNEE * Math.expm1(peak * Math.log1p(mapping.peak / HDR_RETOUCH_KNEE))) / peak
    return [0, 1, 2].map((channel) =>
      SRGB_TO_2020.slice(channel * 3, channel * 3 + 3).reduce(
        (sum, coefficient, inputChannel) => sum + coefficient * linear[inputChannel] * scale,
        0,
      ),
    )
  }
  const [red, green, blue] = scene(supportedColor),
    sum = red + green + blue,
    color = [
      Math.log2(0.2627 * red + 0.678 * green + 0.0593 * blue),
      red / sum,
      blue / sum,
    ] as const,
    anchors = [
      { x: 0.12, y: 0.45, gain: [0.6, 0.7, 0.55], color, radius: [0.4, 0.03, 0.04] },
      { x: 0.55, y: 0.45, gain: [0.75, 0.9, 0.7], color, radius: [0.4, 0.03, 0.04] },
    ] as const,
    colorMatch: RetouchColorMatch = { version: RETOUCH_COLOR_MATCH_VERSION, anchors },
    edgeRadius = [0.08, 0.02, 0.02] as const,
    edgeAnchors = [
      { x: 0.09, y: 0.45, gain: [1.3, 1.1, 0.9], color, radius: edgeRadius, spatialRadius: 0.22 },
      { x: 0.37, y: 0.45, gain: [0.9, 1.2, 1.15], color, radius: edgeRadius, spatialRadius: 0.22 },
      { x: 0.75, y: 0.45, gain: [1.1, 1.1, 0.87], color, radius: edgeRadius, spatialRadius: 0.1 },
    ] as const,
    edgeMatch: RetouchColorMatch = { ...colorMatch, edgeAnchors },
    directory = test.info().outputPath('match'),
    patchPath = join(directory, 'patch.png'),
    coveragePath = join(directory, 'coverage.r8'),
    original = data.slice()
  await mkdir(directory, { recursive: true })
  const patch = await sharp(patchRgb, {
    raw: { width: bounds.size, height: bounds.size, channels: 3 },
  })
    .png()
    .toBuffer()
  const sha = (value: Buffer) => createHash('sha256').update(value).digest('hex')
  await Promise.all([writeFile(patchPath, patch), writeFile(coveragePath, coverage)])
  const repair = {
    bounds,
    hdr: mapping,
    patch: { path: patchPath, sha256: sha(patch) },
    coverage: { path: coveragePath, sha256: sha(coverage) },
  }
  const legacyIdentity = retouchPixelIdentity([repair])
  expect(legacyIdentity).toEqual([
    HDR_RETOUCH_RENDER_VERSION,
    [[bounds.x, bounds.y, bounds.size, repair.patch.sha256, repair.coverage.sha256, mapping.peak]],
  ])
  const baseIdentity = retouchPixelIdentity([{ ...repair, colorMatch }])
  const edgeIdentity = retouchPixelIdentity([{ ...repair, colorMatch: edgeMatch }])
  expect(baseIdentity).not.toEqual(legacyIdentity)
  expect(edgeIdentity).not.toEqual(baseIdentity)
  expect(() => validateRetouchColorMatch(edgeMatch)).not.toThrow()
  for (const invalid of [
    [],
    Array(RETOUCH_EDGE_COLOR_MATCH_MAX_ANCHORS + 1).fill(edgeAnchors[0]),
    [{ ...edgeAnchors[0], spatialRadius: 0 }],
    [{ ...edgeAnchors[0], spatialRadius: 0.5 }],
    [{ ...edgeAnchors[0], gain: [0.7, 1.6, 1.3] }],
  ])
    expect(() => validateRetouchColorMatch({ ...edgeMatch, edgeAnchors: invalid })).toThrow(
      'Invalid Retouch surrounding color match.',
    )
  await composeRetouch(
    { width, height, data },
    [{ ...repair, colorMatch }],
    cropAdmission(),
    new AbortController().signal,
    'scene-linear-rec2020',
  )
  const edgeData = original.slice()
  await composeRetouch(
    { width, height, data: edgeData },
    [{ ...repair, colorMatch: edgeMatch }],
    cropAdmission(),
    new AbortController().signal,
    'scene-linear-rec2020',
  )
  for (const sample of samples) {
    const slot = ((bounds.y + sample.y) * width + bounds.x + sample.x) * 4,
      weight = sample.coverage / 255,
      encoded = sample.supported ? supportedColor : unsupportedColor,
      source = scene(encoded),
      positionX = (sample.x + 0.5) / bounds.size,
      positionY = (sample.y + 0.5) / bounds.size,
      weights = anchors.map(
        ({ x, y }) => 1 / (1 + 16 * ((positionX - x) ** 2 + (positionY - y) ** 2)),
      ),
      total = weights[0] + weights[1],
      edgeWeights = edgeAnchors.map(({ x, y, spatialRadius }) => {
        if (!sample.supported) return 0
        const distance = Math.hypot(positionX - x, positionY - y) / spatialRadius
        const t = Math.min(1, Math.max(0, (distance - 0.35) / 0.65))
        return 1 - t * t * (3 - 2 * t)
      }),
      edgeStrength = Math.max(...edgeWeights),
      edgeTotal = edgeWeights.reduce((sum, weight) => sum + weight, 0)
    for (let channel = 0; channel < 3; channel++) {
      const gain = sample.supported
        ? (weights[0] * anchors[0].gain[channel] + weights[1] * anchors[1].gain[channel]) / total
        : 1
      const expected = original[slot + channel] * (1 - weight) + source[channel] * gain * weight
      expect(data[slot + channel]).toBeCloseTo(expected, 5)
      if (!edgeTotal) {
        expect(edgeData[slot + channel]).toBe(data[slot + channel])
        continue
      }
      const edgeGain =
        edgeAnchors.reduce((sum, anchor, i) => sum + edgeWeights[i] * anchor.gain[channel], 0) /
        edgeTotal
      const corrected = source[channel] * gain * (1 + edgeStrength * (edgeGain - 1))
      const edgeExpected = original[slot + channel] * (1 - weight) + corrected * weight
      expect(edgeData[slot + channel]).toBeCloseTo(edgeExpected, 5)
    }
  }
  const words = new Uint32Array(data.buffer),
    edgeWords = new Uint32Array(edgeData.buffer),
    originalWords = new Uint32Array(original.buffer)
  for (const sample of samples) {
    const slot = ((bounds.y + sample.y) * width + bounds.x + sample.x) * 4
    words.set(originalWords.subarray(slot, slot + 3), slot)
    edgeWords.set(originalWords.subarray(slot, slot + 3), slot)
  }
  expect(words).toEqual(originalWords)
  expect(edgeWords).toEqual(originalWords)
})
