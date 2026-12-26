import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { exportCropPolicy } from '../src/main/export/crop-policy'
import { identity } from '../src/main/export/files'
import { exportRenditions } from '../src/main/export/renditions'
import { ExportProcess } from '../src/main/export/process'
import type { ExportRenderJob } from '../src/main/export/types'
import { FullPreviews } from '../src/main/full-previews'
import { PreviewEngine } from '../src/main/preview-engine'
import { prepareCropPreview } from '../src/main/processing/crop-preview'
import { composeRetouch } from '../src/main/processing/retouch'
import { processingMetadata } from '../src/main/processing/metadata'
import { workingSourceIdentity } from '../src/main/working-assets'
import { fitCrop, identityCrop } from '../src/shared/crop'
import { defaultExportOptions } from '../src/shared/export'
import { automaticLensSettings, noLensSettings, type ProcessingOptions } from '../src/shared/lens'
import {
  createHdrRetouchMapping,
  HDR_RETOUCH_RENDER_VERSION,
  RETOUCH_SDR_SEAM_VERSION,
  retouchPixelIdentity,
  validateRetouchColorMatch,
  RETOUCH_RENDER_VERSION,
  type RetouchRenderRepair,
} from '../src/shared/retouch-render'
import { maskCanonicalPoint } from '../src/shared/mask-geometry'
import { defaultDepthControls, DEPTH_MODEL } from '../src/shared/depth-blur'
import { cropAdmission } from './crop-frame.helpers'
import { sha } from './export.helpers'

async function fixtureRepair(
  directory: string,
  name: string,
  bounds: RetouchRenderRepair['bounds'],
  color: [number, number, number],
  coverage: Buffer,
  scale = 1,
): Promise<RetouchRenderRepair> {
  const patchPath = join(directory, name + '.png'),
    coveragePath = join(directory, name + '.r8'),
    edge = bounds.size * scale,
    raw = Buffer.alloc(edge * edge * 3)
  raw.fill(Buffer.from(color))
  const patch = await sharp(raw, { raw: { width: edge, height: edge, channels: 3 } })
    .png()
    .toBuffer()
  await Promise.all([writeFile(patchPath, patch), writeFile(coveragePath, coverage)])
  return {
    bounds,
    patch: { path: patchPath, sha256: sha(patch) },
    coverage: { path: coveragePath, sha256: sha(coverage) },
  }
}

test('Retouch composites in linear sRGB and preserves zero coverage bit-for-bit across bands', async () => {
  const directory = test.info().outputPath('source')
  await mkdir(directory, { recursive: true })
  const bounds = { x: 2, y: 1, size: 67 },
    width = 73,
    height = 71,
    source = new Float32Array(width * height * 4)
  source.fill(1)
  for (let offset = 0; offset < source.length; offset += 4)
    source.set([-0, 0.125, -0.01, 1], offset)
  const original = source.slice(),
    coverage = Buffer.alloc(bounds.size ** 2),
    partial = 65 * bounds.size + 4,
    full = partial + 1
  coverage[partial] = 128
  coverage[full] = 255
  const first = await fixtureRepair(directory, 'first', bounds, [128, 255, 0], coverage, 2)
  const next = Buffer.alloc(bounds.size ** 2)
  next[full] = 64
  const second = await fixtureRepair(directory, 'second', bounds, [255, 0, 128], next)
  await composeRetouch(
    { width, height, data: source },
    [first, second],
    cropAdmission(),
    new AbortController().signal,
  )
  const firstSlot = ((bounds.y + 65) * width + bounds.x + 4) * 4,
    secondSlot = firstSlot + 4,
    s = ((128 / 255 + 0.055) / 1.055) ** 2.4,
    partialAmount = 128 / 255,
    overlapAmount = 64 / 255,
    expectedFirst = [
      s * partialAmount,
      0.125 + 0.875 * partialAmount,
      -0.01 * (1 - partialAmount),
      1,
    ],
    expectedSecond = [
      s * (1 - overlapAmount) + overlapAmount,
      1 - overlapAmount,
      s * overlapAmount,
      1,
    ]
  expectedFirst.forEach((value, index) => expect(source[firstSlot + index]).toBeCloseTo(value, 6))
  expectedSecond.forEach((value, index) => expect(source[secondSlot + index]).toBeCloseTo(value, 6))
  const actualWords = new Uint32Array(source.buffer),
    originalWords = new Uint32Array(original.buffer)
  actualWords.set(originalWords.subarray(firstSlot, secondSlot + 4), firstSlot)
  expect(actualWords).toEqual(originalWords)
})

test('Retouch places one scaled candidate on the native grid without touching zero coverage', async () => {
  const directory = test.info().outputPath('scaled-source')
  await mkdir(directory, { recursive: true })
  const bounds = { x: 5, y: 7, size: 1537 },
    width = 1549,
    height = 1551,
    providerSide = 1024,
    data = new Float32Array(width * height * 4).fill(1),
    coverage = Buffer.alloc(bounds.size ** 2),
    patchRgb = Buffer.alloc(providerSide ** 2 * 3)
  for (let y = 0; y < providerSide; y++)
    for (let x = providerSide / 2; x < providerSide; x++) patchRgb[(y * providerSide + x) * 3] = 255
  const nativeRow = 65,
    nativeCenter = Math.floor(bounds.size / 2),
    offset = (x: number) => ((bounds.y + nativeRow) * width + bounds.x + x) * 4,
    protectedPixel = offset(nativeCenter - 2)
  coverage.fill(
    255,
    nativeRow * bounds.size + nativeCenter - 1,
    nativeRow * bounds.size + nativeCenter + 2,
  )
  data.set([-0, 1.5, -0.015625, 1], protectedPixel)
  const words = new Uint32Array(data.buffer),
    original = words.slice(),
    patch = await sharp(patchRgb, {
      raw: { width: providerSide, height: providerSide, channels: 3 },
    })
      .png()
      .toBuffer(),
    patchPath = join(directory, 'scaled.png'),
    coveragePath = join(directory, 'native.r8')
  await Promise.all([writeFile(patchPath, patch), writeFile(coveragePath, coverage)])
  const repair = {
    bounds,
    patch: { path: patchPath, sha256: sha(patch) },
    coverage: { path: coveragePath, sha256: sha(coverage) },
  }
  const frame = { width, height, data }
  const render = (repair: RetouchRenderRepair) =>
    composeRetouch(frame, [repair], cropAdmission(), new AbortController().signal)
  await expect(render(repair)).rejects.toThrow('input size does not match the saved placement')
  await render({ ...repair, providerSide })
  expect(data[offset(nativeCenter - 1)]).toBe(0)
  expect(data[offset(nativeCenter)]).toBeCloseTo(0.5, 4)
  expect(data[offset(nativeCenter + 1)]).toBeCloseTo(1, 6)
  expect(data[offset(nativeCenter) + 1]).toBe(0)
  const start = offset(nativeCenter - 1),
    end = offset(nativeCenter + 2)
  for (let i = 0; i < words.length; i++) {
    if ((i < start || i >= end || i % 4 === 3) && words[i] !== original[i])
      throw new Error('Scaled Retouch changed a zero-coverage pixel or alpha.')
  }
})

test('frozen SDR export uses the same repair pixels with a cached or cold native source', async () => {
  const directory = test.info().outputPath('render')
  await mkdir(directory, { recursive: true })
  const width = 101,
    height = 81,
    path = join(directory, 'original.png'),
    pixels = Buffer.alloc(width * height * 3)
  pixels.fill(Buffer.from([30, 40, 50]))
  const original = await sharp(pixels, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer()
  await writeFile(path, original)
  const bounds = { x: 41, y: 31, size: 21 },
    repair = await fixtureRepair(
      directory,
      'saved',
      bounds,
      [245, 16, 220],
      Buffer.alloc(441, 128),
    ),
    admission = cropAdmission(),
    options: ProcessingOptions = {
      metadata: processingMetadata({}, []),
      settings: noLensSettings,
      revision: 7,
      retouch: [repair],
      retouchAdmission: admission,
      prepareLinear: true,
    },
    engine = new PreviewEngine(),
    crop = fitCrop({ width, height }, { ...identityCrop, width: 0.8, height: 0.8, angle: 9.8 })
  const renderPath = join(directory, 'preview')
  await mkdir(renderPath)
  try {
    const result = await engine.renderFull(path, renderPath, undefined, options)
    expect(result.linear).toBeDefined()
    const repairOffset = ((bounds.y + 8) * width + bounds.x + 8) * 4,
      preview = await readFile(join(renderPath, 'full.rgba'))
    expect(preview.subarray(repairOffset, repairOffset + 4)).not.toEqual(
      Buffer.from([30, 40, 50, 255]),
    )
    expect(preview.subarray(0, 4)).toEqual(Buffer.from([30, 40, 50, 255]))
    const source: ExportRenderJob['source'] = {
      path,
      photo: {
        id: sha(original),
        filename: 'original.png',
        format: 'PNG',
        bytes: original.length,
        width,
        height,
        importedAt: '',
        previewSource: 'image',
        previewUrl: '',
        thumbnailUrl: '',
      },
      processing: { ...options, crop },
      hdr: false,
      identity: identity(await lstat(path)),
    }
    const exportJob = (output: string): ExportRenderJob => ({
      source: structuredClone(source),
      directory: output,
      options: defaultExportOptions,
      hdr: false,
      retouchPolicy: RETOUCH_RENDER_VERSION,
      cropPolicy: { ...exportCropPolicy },
      cropAdmission: admission,
    })
    const cold = await exportRenditions(exportJob(directory)),
      cached = await exportRenditions({
        ...exportJob(directory),
        workingAsset: {
          identity: workingSourceIdentity(source.photo.id, source.processing, false),
          asset: { path: join(renderPath, 'linear.f32'), width, height, ...result.linear! },
        },
      }),
      baselineJob = exportJob(directory)
    baselineJob.source.processing.retouch = []
    const baseline = await exportRenditions(baselineJob)
    expect(cold.geometry).toEqual(cached.geometry)
    expect(cold.rgb).toEqual(cached.rgb)
    expect(cold.rgb.subarray(0, 3)).toEqual(baseline.rgb.subarray(0, 3))
    const center =
      (Math.floor(cold.geometry.height / 2) * cold.geometry.width +
        Math.floor(cold.geometry.width / 2)) *
      3
    expect(cold.rgb[center]).toBeGreaterThan(baseline.rgb[center] + 80)
    expect(await readFile(path)).toEqual(original)
  } finally {
    await engine.close()
  }
})

test('Retouch preview keeps the committed straightened grid and separates candidate from accepted edits', async () => {
  const directory = test.info().outputPath('previews')
  await mkdir(directory, { recursive: true })
  const width = 89,
    height = 73,
    path = join(directory, 'original.png'),
    original = await sharp({
      create: { width, height, channels: 3, background: '#294568' },
    })
      .png()
      .toBuffer()
  await writeFile(path, original)
  const id = sha(original),
    repair = await fixtureRepair(
      directory,
      'candidate',
      { x: 31, y: 26, size: 21 },
      [205, 82, 73],
      Buffer.alloc(441, 255),
    ),
    crop = fitCrop({ width, height }, { ...identityCrop, width: 0.8, height: 0.8, angle: -12 }),
    engine = new PreviewEngine(),
    abort = new AbortController()
  let options: ProcessingOptions = {
    metadata: processingMetadata({}, []),
    settings: noLensSettings,
    crop,
    revision: 5,
  }
  const previews = new FullPreviews(
    directory,
    (photoId) => (photoId === id ? path : undefined),
    {
      renderFull: (source, output, signal, selected) => {
        signal.throwIfAborted()
        return engine.renderFull(source, output, undefined, selected)
      },
      prepareCropPreview: (_source, output, job, signal) =>
        prepareCropPreview(output, job, signal, (selected) =>
          engine.renderPreparedFull(output, selected),
        ),
      close: () => engine.close(),
    },
    undefined,
    async () => structuredClone(options),
  )
  previews.installCropAdmission(async () => cropAdmission())
  previews.installDetailAdmission(async () => cropAdmission())
  await previews.open()
  try {
    const initial = await previews.requestEditing(id, randomUUID()),
      source = await previews.acquireRetouchSource(id, 5, randomUUID(), abort.signal)
    expect({ width: source.asset.width, height: source.asset.height }).toEqual({ width, height })
    source.release()
    const token = randomUUID(),
      candidate = await previews.requestRetouch(id, 5, token, [repair], abort.signal)
    expect(candidate.crop).toEqual(initial.crop)
    expect(candidate.sha256).not.toBe(initial.sha256)
    expect((await previews.requestEditing(id, randomUUID())).sha256).toBe(initial.sha256)
    await previews.release(token)
    options = { ...options, revision: 6, retouch: [repair] }
    previews.settingsChanged(id)
    const accepted = await previews.requestEditing(id, randomUUID())
    expect(accepted.sha256).toBe(candidate.sha256)
    expect(accepted.requiresUnfilteredComparison).toBe(true)
    const before = await previews.requestComparison(accepted.workingSource!, randomUUID(), 6)
    expect(before.sha256).toBe(initial.sha256)
    expect(before.crop).toEqual(candidate.crop)
    await expect(
      previews.requestRetouch(id, 5, randomUUID(), [repair], abort.signal),
    ).rejects.toThrow('Retouch settings changed')
  } finally {
    await previews.close()
  }
})

test('Sony RAW Depth reuses the authenticated Retouch parent and matches fresh preparation', async () => {
  const info = test.info()
  test.setTimeout(120000)
  const directory = info.outputPath('depth-parent')
  await mkdir(directory, { recursive: true })
  const path = resolve('tests/fixtures/sony-zv1.ARW'),
    id = sha(await readFile(path))
  const engine = new PreviewEngine()
  const admission = cropAdmission()
  const repair = await fixtureRepair(
    directory,
    'depth-candidate',
    { x: 1024, y: 1024, size: 65 },
    [28, 94, 186],
    Buffer.alloc(65 * 65, 255),
  )
  const options: ProcessingOptions = {
    metadata: await engine.inspect(path),
    processing: 'hdr-v1',
    settings: automaticLensSettings,
    revision: 1,
    sourceSha256: id,
    retouch: [{ ...repair, hdr: createHdrRetouchMapping(2) }],
  }
  const previews = new FullPreviews(
    directory,
    (key) => (key === id ? path : undefined),
    {
      renderFull: (_, output, signal, options) => {
        signal.throwIfAborted()
        return engine.renderFull(path, output, undefined, options)
      },
      close: () => engine.close(),
    },
    undefined,
    async () => structuredClone(options),
  )
  previews.installCropAdmission(async () => admission)
  previews.installDetailAdmission(async () => admission)
  await previews.open()
  const token = randomUUID()
  const rows = []
  try {
    const parent = await previews.requestHdr(id, token, false, 'hdr')
    const geometry = parent!.linear.hdr.maskGeometry!
    const words = Buffer.alloc(2)
    for (const [i, background] of [19, 32, 21].entries()) {
      options.revision = i + 2
      options.depthAdmission = admission
      options.depthBlur = {
        words: words.toString('base64'),
        edit: {
          version: 1,
          base: {
            model: DEPTH_MODEL,
            sourceHash: id,
            hash: sha(words),
            photoWidth: geometry.canonicalWidth,
            photoHeight: geometry.canonicalHeight,
            width: 1,
            height: 1,
          },
          strokes: [],
          controls: { ...defaultDepthControls, far: 37, near: 78, background },
        },
      }
      const render = async (regenerate: boolean) => {
        const request = randomUUID()
        try {
          const start = performance.now()
          const frame = await previews.requestHdr(id, request, regenerate, 'hdr')
          return {
            elapsed: performance.now() - start,
            hash: frame!.linear.sha256,
            strips: frame!.linear.hdr.strips.map((s) => s.sha256),
            timings: previews.getDiagnostics().timings,
          }
        } finally {
          await previews.release(request)
        }
      }
      const warm = await render(false)
      const fresh = await render(true)
      rows.push({ warm, fresh })
      expect(warm.hash).not.toBe(parent!.linear.sha256)
      expect(warm.hash).toBe(fresh.hash)
      expect(warm.strips).toEqual(fresh.strips)
      expect(warm.timings?.workerDepthParentMs).toBeGreaterThan(0)
      expect(fresh.timings?.workerDepthParentMs).toBeUndefined()
    }
  } finally {
    info.annotations.push({ type: 'retouch-depth', description: JSON.stringify(rows) })
    await previews.release(token)
    await previews.close()
  }
})

test('Sony RAW Retouch preserves HDR, lens and crop geometry through preview and frozen SDR/HDR export', async () => {
  test.setTimeout(65_000)
  const directory = test.info().outputPath('raw'),
    path = resolve('tests/fixtures/sony-zv1.ARW')
  await mkdir(directory, { recursive: true })
  const id = sha(await readFile(path)),
    engine = new PreviewEngine(),
    signal = new AbortController().signal,
    admission = cropAdmission()
  let options: ProcessingOptions = {
    metadata: await engine.inspect(path),
    processing: 'hdr-v1',
    settings: automaticLensSettings,
    revision: 11,
  }
  expect(options.metadata.hdrEligible).toBe(true)
  const previews = new FullPreviews(
    directory,
    (photoId) => (photoId === id ? path : undefined),
    {
      renderFull: (original, output, signal, selected) => {
        signal.throwIfAborted()
        return engine.renderFull(original, output, undefined, selected)
      },
      prepareCropPreview: (_source, output, job, signal) =>
        prepareCropPreview(output, job, signal, (selected) =>
          engine.renderPreparedFull(output, selected),
        ),
      close: () => engine.close(),
    },
    undefined,
    async () => structuredClone(options),
  )
  previews.installCropAdmission(async () => admission)
  previews.installDetailAdmission(async () => admission)
  await previews.open()
  try {
    const source = await previews.acquireRetouchSource(id, 11, randomUUID(), signal)
    const { width, height, maskGeometry, hdr } = source.asset
    expect(hdr?.source.colorSpace).toBe('rec2020')
    expect(maskGeometry?.correction).toBeDefined()
    const center = maskCanonicalPoint({ x: width / 2, y: height / 2 }, maskGeometry!),
      side = 65,
      bounds = {
        x: Math.floor(center.x * maskGeometry!.canonicalWidth) - 32,
        y: Math.floor(center.y * maskGeometry!.canonicalHeight) - 32,
        size: side,
      },
      coverage = Buffer.alloc(side ** 2, 255)
    coverage.fill(0, 0, side * 8)
    const repair = {
      ...(await fixtureRepair(directory, 'raw-candidate', bounds, [180, 221, 89], coverage)),
      hdr: createHdrRetouchMapping(2),
    }
    const crop = fitCrop(
      { width, height },
      { ...identityCrop, width: 0.16, height: 0.18, angle: 4.7 },
    )
    options = { ...options, crop }
    const candidateToken = randomUUID(),
      candidate = await previews.requestRetouch(id, 11, candidateToken, [repair], signal)
    expect(candidate.format).toBe('rgba8-srgb')
    expect(candidate.linear?.hdr?.source.colorSpace).toBe('rec2020')
    expect(candidate.crop?.source).toEqual({ width, height })
    options = { ...options, revision: 12, retouch: [repair] }
    previews.settingsChanged(id)
    const accepted = await previews.requestHdr(id, randomUUID(), false, 'hdr')
    expect(accepted?.maskGeometry).toEqual(candidate.maskGeometry)
    expect(accepted?.linear.hdr.sha256).toBe(candidate.linear?.hdr?.sha256)
    const working = await previews.acquireRetouchSource(id, 12, randomUUID(), signal)
    try {
      expect(working.asset.hdr?.sha256).not.toBe(source.asset.hdr?.sha256)
      expect(working.asset.hdr?.strips[0]).toEqual(source.asset.hdr?.strips[0])
      const worker = new ExportProcess(
        resolve('out/main/export-worker.js'),
        resolve('out/main/preview-worker.js'),
      )
      const raw = {
        path,
        photo: {
          id,
          filename: 'sony-zv1.ARW',
          format: 'RAW' as const,
          bytes: (await lstat(path)).size,
          width,
          height,
          importedAt: '',
          previewSource: 'embedded' as const,
          previewUrl: '',
          thumbnailUrl: '',
        },
        processing: { ...options },
        hdr: true,
        identity: identity(await lstat(path)),
      }
      const run = async (hdr: boolean, cached: boolean) => {
        const output = join(directory, `${hdr ? 'hdr' : 'sdr'}-${cached ? 'cached' : 'cold'}`)
        await mkdir(output)
        return worker.render(
          {
            source: raw,
            directory: output,
            options: { ...defaultExportOptions, output: hdr ? 'hdr' : 'sdr' },
            hdr,
            retouchPolicy: HDR_RETOUCH_RENDER_VERSION,
            cropPolicy: { ...exportCropPolicy },
            cropAdmission: admission,
            detailAdmission: admission,
            ...(cached
              ? {
                  workingAsset: {
                    identity: working.identity,
                    asset: working.asset,
                    backend: working.backend,
                  },
                }
              : {}),
          },
          signal,
        )
      }
      const cold = await run(false, false),
        sdr = await run(false, true),
        exported = await run(true, true)
      expect(cold.sha256).toBe(sdr.sha256)
      expect(sdr.geometry).toEqual(exported.geometry)
      expect(exported.diagnostics).toMatchObject({
        sourcePreparation: 'preview-cache',
        encoder: expect.stringMatching(/^(?!sdr$).+/),
      })
    } finally {
      working.release()
    }
    source.release()
  } finally {
    await previews.close()
  }
})

test('native texture on a scaled fill blends partial Protect once and preserves untouched words', async () => {
  const dir = test.info().outputPath('texture')
  await mkdir(dir, { recursive: true })
  const size = 1030,
    width = size + 12,
    height = size + 8,
    bounds = { x: 3, y: 2, size }
  const coverage = Buffer.alloc(size * size)
  // One column has full Protect, one partial, and the last has full effective coverage.
  for (let y = 10; y < 35; y++) {
    coverage[y * size + 18] = 128
    coverage[y * size + 19] = 255
    coverage[y * size + 20] = 255
  }
  const fill = await fixtureRepair(dir, 'fill', bounds, [255, 0, 0], coverage, 1024 / size)
  const donor = Buffer.alloc(16 * 16 * 4)
  donor.fill(Buffer.from([0, 255, 0, 255]))
  const path = join(dir, 'texture.rgba')
  await writeFile(path, donor)
  const recipe = {
    version: 1 as const,
    target: [
      [13, 7],
      [23, 7],
      [23, 38],
      [13, 38],
    ] as [number, number][],
    donor: [0, 0, 16, 16] as [number, number, number, number],
    slope: 0,
    leftBias: [0, 0, 0] as [number, number, number],
    rightBias: [0, 0, 0] as [number, number, number],
  }
  const repair = { ...fill, providerSide: 1024, texture: { path, sha256: sha(donor), recipe } }
  const data = new Float32Array(width * height * 4).fill(1),
    original = data.slice()
  const frame = { width, height, data }
  await composeRetouch(frame, [repair], cropAdmission(), new AbortController().signal)
  const at = (localX: number) => ((bounds.y + 21) * width + bounds.x + localX) * 4
  const weight = 128 / 255,
    feather = (t: number) => t * t * (3 - 2 * t)
  expect(Array.from(data.slice(at(17), at(17) + 4))).toEqual([1, 1, 1, 1])
  const alpha = feather(1.5 / 5)
  expect(data[at(18)]).toBeCloseTo(1 - alpha * weight, 6)
  expect(data[at(18) + 1]).toBeCloseTo(1 - weight + alpha * weight, 6)
  expect(data[at(18) + 2]).toBeCloseTo(1 - weight, 6)
  expect(data[at(19) + 1]).toBeCloseTo(feather(0.5 / 5), 6)
  expect(Array.from(data.slice(at(20), at(20) + 4))).toEqual([1, 0, 0, 1])
  expect(data.slice(0, width * 8)).toEqual(original.slice(0, width * 8))
  await writeFile(path, Buffer.alloc(donor.length))
  await expect(
    composeRetouch(frame, [repair], cropAdmission(), new AbortController().signal),
  ).rejects.toThrow('saved pixels')
})

test('replays a cropped SDR seam grid at pixel centers before applying coverage and Protect', async () => {
  const dir = test.info().outputPath('seam-grid')
  await mkdir(dir, { recursive: true })
  const size = 16,
    bounds = { x: 2, y: 1, size },
    width = 20,
    height = 19
  const coverage = Buffer.alloc(size * size, 255)
  coverage[6 * size + 7] = 127
  coverage[6 * size + 8] = 0
  const repair = await fixtureRepair(dir, 'seam', bounds, [100, 70, 40], coverage)
  const offsets = Buffer.from([
    128, 150, 100, 178, 150, 100, 148, 150, 100, 198, 150, 100,
  ]).toString('base64')
  const match = {
    version: RETOUCH_SDR_SEAM_VERSION,
    side: 4,
    bounds: [1, 1, 2, 2],
    contrast: 0.8,
    offsets,
  } as const
  validateRetouchColorMatch(match)
  for (const invalid of [
    { ...match, contrast: NaN },
    { ...match, bounds: [3, 1, 2, 2] },
    { ...match, side: 129 },
    { ...match, offsets: offsets.slice(4) },
    { ...match, offsets: '!' + offsets.slice(1) },
  ])
    expect(() => validateRetouchColorMatch(invalid)).toThrow()
  expect(() => validateRetouchColorMatch(match, createHdrRetouchMapping(1))).toThrow()
  expect(retouchPixelIdentity([{ ...repair, colorMatch: match }])).not.toEqual(
    retouchPixelIdentity([{ ...repair, colorMatch: { ...match, contrast: 0.7 } }]),
  )
  const data = new Float32Array(width * height * 4)
  for (let i = 0; i < data.length; i += 4) data.set([-0, 0.25, 0.5, 1], i)
  const original = new Uint32Array(data.slice().buffer)
  await composeRetouch(
    { width, height, data },
    [{ ...repair, colorMatch: match }],
    cropAdmission(),
    new AbortController().signal,
  )
  const words = new Uint32Array(data.buffer)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dx = x - bounds.x,
        dy = y - bounds.y,
        i = 4 * (y * width + x)
      const alpha =
        dx < 0 || dy < 0 || dx >= size || dy >= size ? 0 : coverage[dy * size + dx] / 255
      if (!alpha) {
        expect(Array.from(words.subarray(i, i + 4))).toEqual(
          Array.from(original.subarray(i, i + 4)),
        )
        continue
      }
      const unit = (p: number) => Math.min(1, Math.max(0, (p + 0.5) / 4 - 1.5))
      const delta = [50 * unit(dx) + 20 * unit(dy), 22, -28]
      for (const [c, code] of [100, 70, 40].entries()) {
        const s = (code * 0.8 + (delta[c] * 48) / 127) / 255
        const linear = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
        expect(data[i + c]).toBeCloseTo([0, 0.25, 0.5][c] * (1 - alpha) + linear * alpha, 5)
      }
      expect(data[i + 3]).toBe(1)
    }
})
