/* eslint-disable no-empty-pattern -- Playwright requires destructured fixtures when only testInfo is used. */
import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { RawGpuRenderer } from '../src/main/gpu/raw-renderer'
import { librawDecoder } from '../src/main/processing/decoders/libraw'
import { resolveWhiteBalance } from '../src/main/processing/white-balance'
import {
  enableFitRedisplay,
  fitMaskGeometry,
  interactiveFitLevel,
  publishInteractiveFit,
  redisplayFit,
  releaseFit,
  renderInteractiveFit,
  renderMaskFit,
} from '../src/main/gpu/interactive-fit'
import type {
  MaskFitSession,
  MaskStackPreparationJob,
} from '../src/main/processing/mask-stack-preparation'
import { hdrFirstSurfaceMipLevel } from '../src/shared/hdr-first-surface'
import { cropGeometry, identityCrop } from '../src/shared/crop'
import { SDR_TARGET } from '../src/shared/hdr'
import { identityMaskGeometry, maskCanonicalPoint } from '../src/shared/mask-geometry'
import { automaticLensSettings, type ProcessingOptions } from '../src/shared/lens'
import { neutralDetailSharpening, neutralNoiseReduction } from '../src/shared/spatial-detail'
import { unavailableProfile } from '../src/main/processing/metadata'
import { fromHalf } from './export-reference'
import { prepareMaskEdgeCoverage } from '../src/main/mask-edges/gpu'
import { prepareNativeMaskEdges } from '../src/main/mask-edges/native'
import { neutralAdjustments, srgbTransform } from '../src/shared/adjustments'
import { workingAsset } from './export.helpers'
import { detailFrameJob } from './detail-frame.helpers'
import { MaskEdgeProcess } from '../src/main/mask-edges/process'
import { neutralMaskColor, neutralMaskLight, type ResolvedMask } from '../src/shared/masks'
import { generatedMask } from './helpers/generated-mask'
import { referenceMaskEdges } from './helpers/mask-edge-reference'

const mask = (): ResolvedMask => ({
  id: '00000000-0000-0000-0000-000000000001',
  name: 'Coverage',
  enabled: true,
  inverted: false,
  head: null,
  light: { ...neutralMaskLight },
  color: { ...neutralMaskColor },
  edge: { featherPx: 0, shiftPx: 0 },
  strokes: [],
})
const signal = () => new AbortController().signal

test('Fit publication does not turn cancellation or a failed consumer into a storage miss', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'fit-publication-'))
  const bytes = Buffer.alloc(8)
  const result = {
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    histogram: undefined,
  }
  const abort = new AbortController()
  abort.abort()
  const failure = Object.assign(new Error('consumer disconnected'), { code: 'ENOSPC' })
  let reports = 0
  const report = async () => {
    reports++
    throw failure
  }
  try {
    await expect(publishInteractiveFit(directory, result, report, abort.signal)).rejects.toBe(
      abort.signal.reason,
    )
    expect(reports).toBe(0)
    await expect(publishInteractiveFit(directory, result, report, signal())).rejects.toBe(failure)
    expect(reports).toBe(1)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('only the disposable Fit grid coarsens when a crop crosses the 32 MiB plane cap', () => {
  const image = { width: 3957, height: 2643 }
  const large = { width: 1142, height: 943 }
  expect(hdrFirstSurfaceMipLevel(image, large)).toBe(1)
  expect(interactiveFitLevel(image, large)).toBe(2)
  expect(interactiveFitLevel(image, { width: 1142, height: 647 })).toBe(2)
  expect(interactiveFitLevel({ width: 4096, height: 2048 }, { width: 1600, height: 940 })).toBe(1)
  expect(interactiveFitLevel({ width: 4098, height: 2048 }, { width: 1600, height: 940 })).toBe(2)
  expect(interactiveFitLevel(image, image)).toBeUndefined()
})

test('Fit masks follow the corrected crop through decoder flips, turns and straightening', () => {
  for (let flip = 0; flip < 8; flip++) {
    const native = {
      ...identityMaskGeometry(5504, 3672),
      flip,
      canonicalWidth: flip & 4 ? 3672 : 5504,
      canonicalHeight: flip & 4 ? 5504 : 3672,
      correction: {
        width: 5436,
        height: 3632,
        left: 34,
        top: 20,
        distortion: Array.from({ length: 4096 }, (_, i) => 1 + 0.03 * (i / 4095) ** 2),
      },
    }
    const size = flip & 4 ? { width: 3632, height: 5436 } : { width: 5436, height: 3632 }
    const crop = cropGeometry(size, {
      ...identityCrop,
      width: 0.71,
      height: 0.67,
      quarterTurns: 1,
      angle: 7,
    })
    for (const level of [1, 2, 3, 4]) {
      const reduced = fitMaskGeometry(native, crop, level)
      for (const fraction of [0.03, 0.37, 0.82]) {
        const x = reduced.crop!.width * fraction,
          y = reduced.crop!.height * (1 - fraction)
        const actual = maskCanonicalPoint({ x, y }, reduced)
        const expected = maskCanonicalPoint(
          { x: x * 2 ** level, y: y * 2 ** level },
          { ...native, crop },
        )
        expect(Math.abs(actual.x - expected.x) * reduced.canonicalWidth).toBeLessThan(1)
        expect(Math.abs(actual.y - expected.y) * reduced.canonicalHeight).toBeLessThan(1)
      }
    }
  }
})

test('cold HDR Fit projects an oriented generated mask, signed Texture and feather without modifying the source', async () => {
  const owner = new RawGpuRenderer()
  const width = 256,
    height = 192
  const native = {
    ...identityMaskGeometry(width, height),
    flip: 5,
    canonicalWidth: height,
    canonicalHeight: width,
  }
  const base = generatedMask(height, width, (x) => (x < height / 2 ? 255 : 0))
  const parent = new Float32Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const y = Math.floor(i / width)
    const l = Math.floor(y / 4) % 2 ? 0.21 : 0.18
    parent.set([l, l, l, 1], i * 4)
  }
  const { policy, reservation } = detailFrameJob().admission!
  const preparation = {
    policy,
    rendererReservation: reservation,
    originalSha256: 'a'.repeat(64),
    parentWorkingKey: 'b'.repeat(64),
  }
  const fit = {
    viewport: { width: 64, height: 48 },
    dpr: 1,
    target: { ...SDR_TARGET, mode: 'hdr' as const, peak: 4, headroom: 4 },
    crop: { ...identityCrop, quarterTurns: 1 as const },
    noiseReduction: neutralNoiseReduction,
    detailSharpening: neutralDetailSharpening,
  }
  const options: ProcessingOptions = {
    metadata: { version: 1, lensProfile: unavailableProfile },
    settings: automaticLensSettings,
    revision: 1,
    workingOnly: true,
    interactiveFit: fit,
  }
  const { device, adapter } = await owner.mergeDevice()
  const texture = device.createTexture({
    size: [width, height],
    format: 'rgba32float',
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
  })
  const borrow = {
    device,
    adapter,
    width,
    height,
    texture,
    flip: native.flip,
    baseEstimatedRamBytes: 0,
    baseEstimatedGpuBytes: parent.byteLength,
    adapterTextureArrayLayers: device.limits.maxTextureArrayLayers,
    correctedFenceSinceRenderStartMs: 0,
    correctedCheckedSinceRenderStartMs: 0,
  }
  try {
    device.queue.writeTexture({ texture }, parent, { bytesPerRow: width * 16 }, [width, height])
    const sample = async (amount: number) => {
      const root = {
        ...mask(),
        base,
        texture: amount,
        edge: { featherPx: 12, shiftPx: 4 },
        light: { ...neutralMaskLight, exposureEv: 0.8 },
      }
      const result = await renderInteractiveFit(
        borrow,
        { ...options, adjustments: { ...neutralAdjustments, localMasks: [root] } },
        native,
        preparation,
        signal(),
        {},
      )
      expect(result?.bytes.length).toBe(64 * 48 * 8)
      expect(result?.histogram).toMatchObject({
        visiblePixels: 64 * 48,
        mode: 'hdr',
        colorSpace: 'rec2020',
        targetGeneration: fit.target.generation,
      })
      for (const bins of result!.histogram!.rgb) {
        expect(bins).toHaveLength(512)
        expect(bins.reduce((sum, n) => sum + n, 0)).toBe(64 * 48)
      }
      if (amount === 0) {
        // A wider SDR canvas adds side bars and uses different display tables.
        // Neither belongs in the histogram of the same edited HDR content.
        const sdr = await renderInteractiveFit(
          borrow,
          {
            ...options,
            adjustments: { ...neutralAdjustments, localMasks: [root] },
            interactiveFit: { ...fit, target: SDR_TARGET, viewport: { width: 96, height: 48 } },
          },
          native,
          preparation,
          signal(),
          {},
        )
        expect(sdr?.histogram?.rgb).toEqual(result!.histogram!.rgb)
      }
      expect(root.base).toBe(base)
      expect(root.edge).toEqual({ featherPx: 12, shiftPx: 4 })
      return (x: number, y: number) => fromHalf(result!.bytes.readUInt16LE((y * 64 + x) * 8))
    }
    const neutral = await sample(0),
      smooth = await sample(-80),
      strong = await sample(80)
    expect(neutral(30, 8)).toBeGreaterThan(neutral(30, 40))
    const contrast = (pixel: typeof neutral) => Math.abs(pixel(30, 8) - pixel(30, 9))
    expect(contrast(strong)).toBeGreaterThan(contrast(neutral))
    expect(contrast(smooth)).toBeLessThan(contrast(neutral))
    expect(strong(30, 40)).toBe(neutral(30, 40))
    expect(smooth(30, 40)).toBe(neutral(30, 40))
    const exhausted = {
      ...preparation,
      rendererReservation: { ramBytes: policy.ram.effectiveBytes, vramBytes: 0 },
    }
    expect(
      await renderInteractiveFit(borrow, options, native, exhausted, signal(), {}),
    ).toBeUndefined()
    expect(owner.failure).toBeUndefined()
  } finally {
    texture.destroy()
    owner.close()
  }
})

test('one verified Fit input serves different mask eyes and displays without reading the full parent again', async () => {
  const gpu = new RawGpuRenderer()
  const width = 256,
    height = 192
  const pixels = new Float32Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const v = (i % 37) / 37
    pixels.set([v, 0.5 * v, 0.8 * v, 1], i * 4)
  }
  const hdr = workingAsset(Buffer.from(pixels.buffer), width, height)
  const first: ResolvedMask = {
    ...mask(),
    texture: 15,
    gradient: { kind: 'linear', start: { x: 0.1, y: 0.1 }, end: { x: 0.8, y: 0.7 } },
    edge: { featherPx: 12, shiftPx: 4 },
    light: { ...neutralMaskLight, exposureEv: 0.9 },
  }
  const second: ResolvedMask = { ...first, id: crypto.randomUUID(), inverted: true, texture: -20 }
  const admission = detailFrameJob().admission!
  const job: MaskStackPreparationJob = {
    parent: {
      identity: 'b'.repeat(64),
      asset: {
        path: resolve('parent.f32'),
        width,
        height,
        hdr,
        maskGeometry: identityMaskGeometry(width, height),
        transform: srgbTransform,
        byteLength: pixels.byteLength,
        sha256: hdr.sha256,
      },
    },
    adjustments: { ...neutralAdjustments, localMasks: [first, second] },
    domain: 'scene-linear',
    admission,
    interactiveFit: {
      viewport: { viewport: { width: 64, height: 48 }, dpr: 1, target: SDR_TARGET },
      originalSha256: 'c'.repeat(64),
      revision: 1,
    },
  }
  const session: MaskFitSession = { key: '', edges: new Map() }
  let reads = 0
  const load = async () => {
    reads++
    return pixels
  }
  try {
    const prime = { ...job, interactiveFit: { ...job.interactiveFit!, primeOnly: true as const } }
    expect(await renderMaskFit(gpu, prime, load, admission, signal(), session)).toBeUndefined()
    expect(reads).toBe(1)
    expect(session.pixels?.byteLength).toBe(64 * 48 * 16)
    expect(session.edges.size).toBe(2)
    const previous = session.pixels
    const hashes = new Set<string>()
    for (const [i, enabled] of [false, true, false, true].entries()) {
      const target =
        i < 2
          ? SDR_TARGET
          : { ...SDR_TARGET, mode: 'hdr' as const, peak: 4, headroom: 4, generation: 2 }
      const changed = {
        ...job,
        adjustments: { ...job.adjustments, localMasks: [{ ...first, enabled }, second] },
        interactiveFit: {
          ...job.interactiveFit!,
          revision: 2 + i,
          viewport: { ...job.interactiveFit!.viewport, target },
        },
      }
      const warm = await renderMaskFit(gpu, changed, load, admission, signal(), session)
      const fresh = await renderMaskFit(gpu, changed, async () => pixels, admission, signal())
      expect(warm?.sha256).toBe(fresh!.sha256)
      expect(warm?.histogram).toEqual(fresh!.histogram)
      expect(reads).toBe(1)
      expect(session.pixels).toBe(previous)
      hashes.add(warm!.sha256)
    }
    expect(hashes.size).toBe(4)
    const empty = { ...mask(), id: crypto.randomUUID(), texture: 100 }
    const without = await renderMaskFit(
      gpu,
      { ...job, adjustments: { ...neutralAdjustments, localMasks: [{ ...first, texture: 0 }] } },
      load,
      admission,
      signal(),
      session,
    )
    const withEmpty = await renderMaskFit(
      gpu,
      {
        ...job,
        adjustments: { ...neutralAdjustments, localMasks: [{ ...first, texture: 0 }, empty] },
      },
      load,
      admission,
      signal(),
      session,
    )
    expect(withEmpty?.sha256).toBe(without!.sha256)
    expect(withEmpty?.histogram).toEqual(without!.histogram)
    const changed = { ...job, parent: { ...job.parent, identity: 'd'.repeat(64) } }
    await renderMaskFit(gpu, changed, load, admission, signal(), session)
    expect(reads).toBe(2)
    expect(session.pixels).not.toBe(previous)
    const abort = new AbortController()
    abort.abort()
    await expect(
      renderMaskFit(gpu, changed, load, admission, abort.signal, session),
    ).rejects.toThrow()
    expect(reads).toBe(2)
  } finally {
    gpu.close()
  }
})

test('one, two and four independent edge submissions and cached coverage give the same pixels', async () => {
  const owner = new RawGpuRenderer()
  const width = 1536,
    height = 1024
  const localMasks = [12, 11, 13, 22, 11].map((featherPx, index) => ({
    ...mask(),
    id: crypto.randomUUID(),
    edge: { featherPx, shiftPx: 0 },
    light: { ...neutralMaskLight, contrast: 4 },
    strokes: [
      {
        mode: 'add' as const,
        radius: 0.14,
        feather: 0.7,
        points: [
          { x: 0.12 + index * 0.1, y: 0.13 },
          { x: 0.81, y: 0.75 },
        ],
      },
    ],
  }))
  const edgeAdmission = detailFrameJob().admission!
  const times: number[] = []
  try {
    const { device } = await owner.mergeDevice()
    let reference: (string | undefined)[] | undefined
    for (const concurrency of [1, 2, 4] as const) {
      const cache = new Map()
      for (const reuse of [false, true]) {
        const start = performance.now()
        const { adjustments } = await prepareNativeMaskEdges(
          device,
          { ...neutralAdjustments, localMasks },
          width,
          height,
          edgeAdmission.policy.vram.effectiveBytes,
          { edgeAdmission, concurrency, cache },
        )
        times.push(performance.now() - start)
        const hashes = adjustments.localMasks!.map((m) => m.preparedCoverage?.hash)
        expect(new Set(hashes).size).toBe(5)
        expect(cache.size).toBe(5)
        if (reuse)
          expect(adjustments.localMasks![0].preparedCoverage).toBe(cache.values().next().value)
        reference ??= hashes
        expect(hashes).toEqual(reference)
      }
    }
    test
      .info()
      .annotations.push({ type: 'edge-fresh-reuse-ms', description: JSON.stringify(times) })
    expect(owner.failure).toBeUndefined()
  } finally {
    owner.close()
  }
})

function compare(actual: Uint8Array, expected: Uint8Array) {
  expect(actual.byteLength).toBe(expected.byteLength)
  let maximum = 0
  for (let index = 0; index < actual.length; index++)
    maximum = Math.max(maximum, Math.abs(actual[index] - expected[index]))
  // Float32 GPU accumulation may cross one R8 rounding boundary; no spatial approximation is allowed.
  expect(maximum).toBeLessThanOrEqual(1)
}

test('disk morphology and Gaussian feather preserve gray brush coverage across native strip boundaries', async () => {
  const width = 35,
    height = 273
  const pixels = Uint8Array.from({ length: width * height }, (_, index) => {
    const x = index % width,
      y = Math.floor(index / width)
    return x < 7 ? 255 : x < 23 && y % 17 < 13 ? 128 : 0
  })
  const local = mask()
  local.base = generatedMask(width, height, (x, y) => pixels[y * width + x])
  local.strokes = [
    {
      mode: 'subtract',
      radius: 0.22,
      feather: 0.8,
      points: [
        { x: 0.3, y: 0.45 },
        { x: 0.7, y: 0.53 },
      ],
    },
    { mode: 'add', radius: 0.14, feather: 0.6, points: [{ x: 0.82, y: 0.48 }] },
  ]
  const owner = new RawGpuRenderer()
  try {
    const { device, adapter } = await owner.mergeDevice()
    test.info().annotations.push({ type: 'gpu-adapter', description: adapter })
    for (const inverted of [false, true])
      for (const edge of [
        { featherPx: 0, shiftPx: 3 },
        { featherPx: 0, shiftPx: -4 },
        { featherPx: 3.5, shiftPx: 2 },
        { featherPx: 7, shiftPx: 0 },
      ]) {
        local.inverted = inverted
        local.edge = edge
        compare(
          await prepareMaskEdgeCoverage(device, local, width, height, signal()),
          referenceMaskEdges(local, width, height, pixels),
        )
      }
    expect(owner.failure).toBeUndefined()
  } finally {
    owner.close()
  }
})

test('maximum disk radius is circular and replicated borders preserve full and empty masks', async () => {
  const owner = new RawGpuRenderer()
  try {
    const { device } = await owner.mergeDevice()
    const local = mask(),
      width = 41,
      height = 41
    local.base = generatedMask(width, height, (x, y) => (x === 20 && y === 20 ? 255 : 0))
    local.edge = { featherPx: 0, shiftPx: 16 }
    const disk = await prepareMaskEdgeCoverage(device, local, width, height, signal())
    expect(disk).toEqual(
      Uint8Array.from({ length: width * height }, (_, index) => {
        const x = (index % width) - 20,
          y = Math.floor(index / width) - 20
        return x * x + y * y <= 256 ? 255 : 0
      }),
    )
    for (const value of [0, 255])
      for (const inverted of [false, true]) {
        local.base = generatedMask(9, 5, () => value)
        local.inverted = inverted
        local.edge = { featherPx: 64, shiftPx: value ? -16 : 16 }
        expect(await prepareMaskEdgeCoverage(device, local, 9, 5, signal())).toEqual(
          new Uint8Array(45).fill(inverted ? 255 - value : value),
        )
      }
    local.edge = { featherPx: 0.5, shiftPx: 0 }
    local.inverted = false
    local.base = generatedMask(9, 5, (x) => (x < 4 ? 255 : 0))
    compare(
      await prepareMaskEdgeCoverage(device, local, 9, 5, signal()),
      referenceMaskEdges(
        local,
        9,
        5,
        Uint8Array.from({ length: 45 }, (_, index) => (index % 9 < 4 ? 255 : 0)),
      ),
    )
  } finally {
    owner.close()
  }
})

test('isolated GPU worker publishes a native grayscale PNG and cancellation/timeout retire ownership before retry', async () => {
  test.setTimeout(45000)
  const directory = await mkdtemp(join(tmpdir(), 'irodori-mask-edge-gpu-'))
  const options = { workerPath: resolve('out/main/mask-edge-worker.js'), timeoutMs: 120000 }
  const process = new MaskEdgeProcess(options)
  const local = mask()
  local.base = generatedMask(27, 19, (x, y) => (x > 3 && x < 20 && y > 2 ? 255 : 0))
  local.edge = { featherPx: 3, shiftPx: -1 }
  const path = join(directory, 'coverage.png')
  try {
    const controller = new AbortController()
    const pending = process.prepare(local, 27, 19, 'cancelled', path, controller.signal)
    controller.abort()
    await expect(pending).rejects.toThrow(/cancel/i)
    await expect(readFile(path)).rejects.toThrow()
    options.timeoutMs = 1
    await expect(process.prepare(local, 27, 19, 'timeout', path, signal())).rejects.toThrow(
      /timed out/,
    )
    await expect(readFile(path)).rejects.toThrow()
    options.timeoutMs = 120000
    const result = await process.prepare(local, 27, 19, 'confirmed', path, signal())
    const encoded = await readFile(path)
    expect(result).toMatchObject({
      key: 'confirmed',
      width: 27,
      height: 19,
      path,
      encodedBytes: encoded.length,
    })
    expect(result.hash).toBe(createHash('sha256').update(encoded).digest('hex'))
    expect(await sharp(encoded).metadata()).toMatchObject({
      format: 'png',
      width: 27,
      height: 19,
      channels: 1,
    })
    const decoded = await sharp(encoded)
      .toColourspace('b-w')
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(decoded.info).toMatchObject({ width: 27, height: 19, channels: 1 })
    compare(
      decoded.data,
      referenceMaskEdges(
        local,
        27,
        19,
        Uint8Array.from({ length: 27 * 19 }, (_, index) =>
          index % 27 > 3 && index % 27 < 20 && Math.floor(index / 27) > 2 ? 255 : 0,
        ),
      ),
    )
  } finally {
    await process.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('20 MP maximum edge settings keep native strips bounded and reproduce cold and warm coverage', async ({}, info) => {
  test.setTimeout(120000)
  // Numeric workload only: these dimensions match the committed Sony RAW, but no photo pixels are decoded here.
  const width = 5496,
    height = 3672,
    local = mask()
  local.strokes = [{ mode: 'add', radius: 0.2, feather: 0, points: [{ x: 0.5, y: 0.5 }] }]
  local.edge = { shiftPx: 16, featherPx: 64 }
  const owner = new RawGpuRenderer()
  try {
    const { device, adapter } = await owner.mergeDevice()
    const run = async () => {
      const buffers: number[] = [],
        textures: { format: GPUTextureFormat; size: number[] }[] = []
      const observed = new Proxy(device, {
        get(target, property) {
          if (property === 'createBuffer')
            return (descriptor: GPUBufferDescriptor) => {
              buffers.push(descriptor.size)
              return target.createBuffer(descriptor)
            }
          if (property === 'createTexture')
            return (descriptor: GPUTextureDescriptor) => {
              textures.push({
                format: descriptor.format,
                size: Array.from(descriptor.size as Iterable<number>),
              })
              return target.createTexture(descriptor)
            }
          const value = Reflect.get(target, property, target)
          return typeof value === 'function' ? value.bind(target) : value
        },
      })
      const started = performance.now()
      const bytes = await prepareMaskEdgeCoverage(observed, local, width, height, signal())
      const elapsedMs = performance.now() - started
      expect(bytes.byteLength).toBe(width * height)
      expect(bytes[0]).toBe(0)
      expect(bytes[width - 1]).toBe(0)
      expect(bytes[bytes.length - width]).toBe(0)
      expect(bytes[bytes.length - 1]).toBe(0)
      expect(bytes[Math.floor(height / 2) * width + Math.floor(width / 2)]).toBe(255)
      const boundary = Math.floor(height / 2) * width + Math.floor(width / 2 + height * 0.2 + 16)
      expect(bytes[boundary]).toBeGreaterThan(100)
      expect(bytes[boundary]).toBeLessThan(160)
      const explicitGpuBytes =
        buffers.reduce((sum, value) => sum + value, 0) +
        textures.reduce((sum, texture) => {
          expect(texture.format).toBe('r8unorm')
          return sum + texture.size.reduce((product, value) => product * value, 1)
        }, 0)
      expect(explicitGpuBytes).toBeLessThan(64 * 1024 ** 2)
      return {
        elapsedMs,
        explicitGpuBytes,
        buffers,
        textures,
        hash: createHash('sha256').update(bytes).digest('hex'),
      }
    }
    const cold = await run(),
      warm = await run()
    expect(warm.hash).toBe(cold.hash)
    expect(owner.failure).toBeUndefined()
    const path = info.outputPath('mask-edge-20mp-qualification.json')
    await writeFile(
      path,
      JSON.stringify(
        {
          width,
          height,
          edge: local.edge,
          adapter,
          cold,
          warm,
          scope:
            'Numeric canonical coverage preparation and managed readback; excludes process startup and PNG encoding. Explicit GPU allocations exclude opaque driver heaps. This is not photographic quality or physical RAM/VRAM measurement.',
        },
        null,
        2,
      ),
    )
    await info.attach('mask-edge-20mp-qualification', { path, contentType: 'application/json' })
  } finally {
    owner.close()
  }
})

test('provisional Detail applies Exposure and calibrated WB exactly once with inactive roots', async () => {
  test.skip(process.platform !== 'darwin', 'The editable linear Fit is a Mac capability.')
  const session = await librawDecoder.open('tests/fixtures/sony-zv1.ARW')
  const whiteBalance = resolveWhiteBalance(session.metadata)
  session.close()
  expect(whiteBalance).toBeDefined()
  const width = 256,
    height = 192
  const native = identityMaskGeometry(width, height)
  const owner = new RawGpuRenderer()
  const { device, adapter } = await owner.mergeDevice()
  const pixels = new Float32Array(width * height * 4)
  for (let n = 0; n < width * height; n++) {
    const level = 0.03 + 0.12 * ((n % width) / width)
    pixels.set([level, level * 0.83, 0.12, 1], n * 4)
  }
  const texture = device.createTexture({
    size: [width, height],
    format: 'rgba32float',
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
  })
  const source = {
    device,
    adapter,
    width,
    height,
    texture,
    flip: 0,
    baseEstimatedRamBytes: 0,
    baseEstimatedGpuBytes: pixels.byteLength,
    adapterTextureArrayLayers: device.limits.maxTextureArrayLayers,
    correctedFenceSinceRenderStartMs: 0,
    correctedCheckedSinceRenderStartMs: 0,
  }
  const { policy, reservation } = detailFrameJob().admission!
  const preparation = {
    policy,
    rendererReservation: reservation,
    originalSha256: 'a'.repeat(64),
    parentWorkingKey: 'b'.repeat(64),
  }
  const fit = {
    viewport: { width: 64, height: 48 },
    dpr: 1,
    target: SDR_TARGET,
    crop: identityCrop,
    noiseReduction: neutralNoiseReduction,
    detailSharpening: { ...neutralDetailSharpening, amount: 35 },
  }
  const saved = { exposureEv: 1, whiteBalance: { mode: 'custom' as const, kelvin: 4800, tint: -5 } }
  const draft = { exposureEv: 2, whiteBalance: { mode: 'custom' as const, kelvin: 6800, tint: 12 } }
  const render = async (localMasks: ResolvedMask[], values: typeof saved) => {
    const result = await renderInteractiveFit(
      source,
      {
        metadata: { version: 1, lensProfile: unavailableProfile, whiteBalance },
        settings: automaticLensSettings,
        revision: 2,
        workingOnly: true,
        interactiveFit: fit,
        adjustments: { ...neutralAdjustments, ...values, localMasks },
      },
      native,
      preparation,
      signal(),
      {},
    )
    expect(result?.editable).toBe(true)
    // The histogram samples the retained linear grid, not the smaller canvas.
    expect(result?.histogram?.visiblePixels).toBe((width / 2) * (height / 2))
    return result!
  }
  const active = {
    ...mask(),
    gradient: { kind: 'linear' as const, start: { x: 0.1, y: 0.2 }, end: { x: 0.9, y: 0.8 } },
    light: { ...neutralMaskLight, exposureEv: 0.75 },
  }
  const disabled = { ...active, id: '00000000-0000-0000-0000-000000000002', enabled: false }
  const neutral = { ...active, id: '00000000-0000-0000-0000-000000000003', light: neutralMaskLight }
  const directory = await mkdtemp(join(tmpdir(), 'fit-roots-'))
  try {
    device.queue.writeTexture({ texture }, pixels, { bytesPerRow: width * 16 }, [width, height])
    enableFitRedisplay()
    const plain = await render([], draft)
    const masked = await render([active], draft)
    expect(plain.sha256).not.toBe(masked.sha256)
    for (const [label, roots, expected] of [
      ['empty', [], plain],
      ['disabled', [disabled], plain],
      ['neutral', [neutral], plain],
      ['active', [active], masked],
      ['mixed', [disabled, active, neutral], masked],
    ] as const) {
      const original = await render([...roots], saved)
      expect(original.sha256).not.toBe(expected.sha256)
      for (const [serial, values, reference] of [
        [1, draft, expected],
        [2, saved, original],
      ] as const) {
        const output = await redisplayFit(
          original.lease!,
          { ...fit, edit: { ...values, revision: 2, serial } },
          directory,
        )
        if (output?.status !== 'interactive-fit') throw Error(`Missing ${label} Fit`)
        const file = join(directory, 'interactive-fit.rgba16')
        const bytes = await readFile(file)
        await rm(file)
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(output.sha256)
        expect.soft(output.sha256, `${label} pixels, serial ${serial}`).toBe(reference.sha256)
        expect
          .soft(output.histogram, `${label} histogram, serial ${serial}`)
          .toEqual(reference.histogram)
      }
      await releaseFit(original.lease)
      expect(await redisplayFit(original.lease!, fit, directory)).toBeUndefined()
    }
    expect(owner.failure).toBeUndefined()
  } finally {
    await releaseFit()
    texture.destroy()
    owner.close()
    await rm(directory, { recursive: true, force: true })
  }
})
