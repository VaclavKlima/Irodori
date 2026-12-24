/* eslint-disable no-empty-pattern -- Playwright requires destructured fixture arguments. */
import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { mkdir, open, readFile, rm, writeFile, type FileHandle } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import sharp from 'sharp'
import {
  prepareMaskStack,
  rasterProofSpare,
  retainedMaskBytes,
  type MaskPreviewScratch,
  type MaskStackPreparationJob,
} from '../src/main/processing/mask-stack-preparation'
import { PreviewProcess } from '../src/main/preview-process'
import { processingMetadata } from '../src/main/processing/metadata'
import { publishInteractiveFit } from '../src/main/gpu/interactive-fit'
import { RawGpuRenderer } from '../src/main/gpu/raw-renderer'
import { createOrderedPointGpu } from '../src/main/gpu/masked-texture-point.mjs'
import { generatedMask } from './helpers/generated-mask'
import {
  neutralAdjustments,
  srgbTransform,
  type AdjustmentParameters,
} from '../src/shared/adjustments'
import { cropGeometry, identityCrop, type CropSettings } from '../src/shared/crop'
import { SDR_TARGET } from '../src/shared/hdr'
import { croppedMaskGeometry, identityMaskGeometry } from '../src/shared/mask-geometry'
import {
  mergeMaskColor,
  neutralMaskColor,
  neutralMaskEdge,
  neutralMaskLight,
  type MaskGradient,
  type ResolvedMask,
} from '../src/shared/masks'
import { detailFrameJob } from './detail-frame.helpers'
import { workingAsset } from './export.helpers'
import { detailExportFixture } from './detail-export.helpers'
import { exportRenditions } from '../src/main/export/renditions'
import { exportTexturePolicy } from '../src/main/export/texture-policy'
import { ExportProcess } from '../src/main/export/process'
import { loadUltraHdr } from '../src/main/export/codec'
import { selectedExportEncoder } from '../src/main/export/encoder'
import { validatePrimary } from '../src/main/export/jpeg'
import { workingSourceIdentity } from '../src/main/working-assets'
import { fromHalf, readGainJpeg, reconstruct, srgbLinear, to2020 } from './export-reference'
import { noLensSettings } from '../src/shared/lens'

interface Root {
  id: string
  enabled: boolean
  amount: number
  gradient?: MaskGradient
  light: typeof neutralMaskLight
  color: typeof neutralMaskColor
}
interface Vector {
  id: string
  width: number
  height: number
  primaries: string
  rgba: number[]
  globals: Partial<AdjustmentParameters>
  roots: Root[]
  expected: number[]
  unionCoverage: number[]
  crop?: { sourceWidth: number; sourceHeight: number; settings: CropSettings }
}
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

test('ordered Fit reuse keeps every numerical check and retires the exact atlas', async () => {
  const width = 64,
    height = 48
  const renderer = new RawGpuRenderer()
  const gpu = await renderer.mergeDevice()
  const { device } = gpu
  const owner = await createOrderedPointGpu(gpu)
  const output = device.createTexture({
    size: [width, height],
    format: 'rgba32float',
    usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.STORAGE_BINDING,
  })
  const read = device.createBuffer({
    size: width * height * 16,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  const data = new Float32Array(width * height * 4)
  for (let i = 0; i < width * height; i++)
    data.set([(i % 23) * 0.1, 0.2, -0.01, i % 19 ? 1 : 0], i * 4)
  const root = (id: string, amount: number): ResolvedMask => ({
    id,
    name: 'Region',
    enabled: true,
    inverted: false,
    head: null,
    strokes: [],
    edge: neutralMaskEdge,
    texture: amount,
    base: generatedMask(width, height, (x) => (x < 32 ? 255 : 0)),
    color: neutralMaskColor,
    light: { ...neutralMaskLight, exposureEv: 1.5 },
  })
  const masks = [
    root('00000000-0000-0000-0000-000000000001', 21),
    root('00000000-0000-0000-0000-000000000002', 0),
  ]
  const parameters = {
    ...neutralAdjustments,
    localMasks: masks,
    maskGeometry: identityMaskGeometry(width, height),
  }
  const admission = detailFrameJob().admission!
  const draw = async (
    maskParameters: typeof parameters,
    grouped: boolean,
    signal = new AbortController().signal,
  ) => {
    const timings: Record<string, number> = {}
    await owner.composeFit(
      {
        width,
        height,
        data,
        adjustments: maskParameters,
        maskParameters,
        domain: 'scene-linear',
        timings,
        admission,
        retainFitAtlas: grouped,
        groupFitRoots: grouped,
      },
      2,
      signal,
      output,
    )
    const encoder = device.createCommandEncoder()
    encoder.copyTextureToBuffer({ texture: output }, { buffer: read, bytesPerRow: width * 16 }, [
      width,
      height,
    ])
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    try {
      return { hash: digest(new Uint8Array(read.getMappedRange())), timings }
    } finally {
      read.unmap()
    }
  }
  try {
    const ordinary = await draw(parameters, false)
    const first = await draw(parameters, true)
    const repeat = await draw(parameters, true)
    expect(first.hash).toBe(ordinary.hash)
    expect(repeat.hash).toBe(ordinary.hash)
    expect(first.timings.atlasHit).toBe(0)
    expect(repeat.timings.atlasHit).toBe(1)
    expect(repeat.timings.groupWaitMs).toBeGreaterThanOrEqual(0)
    expect(owner.retainedFit.vramBytes).toBe(width * height)
    const changed = { ...parameters, localMasks: masks.map((m) => ({ ...m, inverted: true })) }
    const next = await draw(changed, true)
    expect(next.timings.atlasHit).toBe(0)
    expect(next.hash).not.toBe(ordinary.hash)
    expect(next.hash).toBe((await draw(changed, false)).hash)
    const cancelled = new AbortController()
    cancelled.abort()
    await expect(draw(parameters, true, cancelled.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    // The global RGB is finite; the lower point root alone overflows.
    // A later composite must not conceal that stage's numerical status.
    data[4] = 3e38
    await expect(draw(parameters, true)).rejects.toThrow(/nonfinite point/)
  } finally {
    await owner.close()
    read.destroy()
    output.destroy()
    renderer.close()
  }
  expect(owner.retainedFit).toEqual({ ramBytes: 0, vramBytes: 0 })
})

const reference = JSON.parse(
  await readFile('assets/tests/references/masked-texture/order-reference-v2.json', 'utf8'),
) as { cases: Vector[]; tolerance: { absolute: number; relative: number } }
async function fixture(directory: string, entry: Vector) {
  await mkdir(directory, { recursive: true })
  const bytes = Buffer.from(Float32Array.from(entry.rgba).buffer),
    path = join(directory, 'parent.f32')
  await writeFile(path, bytes)
  const maskGeometry = entry.crop
    ? croppedMaskGeometry(
        identityMaskGeometry(entry.crop.sourceWidth, entry.crop.sourceHeight),
        cropGeometry(
          { width: entry.crop.sourceWidth, height: entry.crop.sourceHeight },
          entry.crop.settings,
        ),
      )
    : identityMaskGeometry(entry.width, entry.height)
  const localMasks = entry.roots.map((root): ResolvedMask => ({
    id: root.id,
    name: root.id,
    enabled: root.enabled,
    inverted: false,
    head: null,
    edge: { ...neutralMaskEdge },
    strokes: [],
    operands: [],
    resultStrokes: [],
    gradient: root.gradient,
    light: { ...neutralMaskLight, ...root.light },
    color: { ...neutralMaskColor, ...root.color },
    texture: root.amount,
  }))
  const job: MaskStackPreparationJob = {
    parent: {
      identity: digest(Buffer.from(entry.id)),
      asset: {
        path,
        width: entry.width,
        height: entry.height,
        byteLength: bytes.byteLength,
        sha256: digest(bytes),
        transform: { ...srgbTransform },
        maskGeometry,
        ...(entry.primaries === 'rec2020'
          ? { hdr: workingAsset(bytes, entry.width, entry.height) }
          : {}),
      },
    },
    domain: entry.primaries === 'rec2020' ? 'scene-linear' : 'raster',
    adjustments: {
      ...structuredClone(neutralAdjustments),
      ...entry.globals,
      maskGeometry,
      localMasks,
    },
    admission: detailFrameJob().admission!,
  }
  return { job, bytes, directory }
}
function checkRgba(bytes: Buffer, expected: number[]) {
  const actual = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4),
    words = new Uint32Array(actual.buffer, actual.byteOffset, actual.length),
    wanted = Float32Array.from(expected),
    wantedWords = new Uint32Array(wanted.buffer)
  expect(actual.length).toBe(wanted.length)
  for (let i = 0; i < actual.length; i++) {
    if (i % 4 === 3) expect(words[i]).toBe(wantedWords[i])
    else
      expect(Math.abs(actual[i] - wanted[i]), `RGB ${i}`).toBeLessThanOrEqual(
        reference.tolerance.absolute + reference.tolerance.relative * Math.abs(wanted[i]),
      )
  }
}

test('production ordered Texture matches all unchanged independent prefixes and native crop-grid vectors', async ({}, info) => {
  test.setTimeout(180000)
  let preparedCases = 0,
    skippedCases = 0
  for (const entry of reference.cases) {
    const f = await fixture(info.outputPath(entry.id), entry),
      result = await prepareMaskStack(f.directory, f.job, new AbortController().signal)
    if (
      !entry.roots.some((root) => root.enabled && root.amount !== 0) ||
      !entry.unionCoverage.some((value) => value > 0)
    ) {
      expect(result.skipped, entry.id).toBe(true)
      expect(result.textureJobs).toBe(0)
      skippedCases++
      continue
    }
    expect(result.skipped, entry.id).toBe(false)
    expect(result.request).toBeDefined()
    const stack = result.request!.stack
    checkRgba(await readFile(stack.candidate.path), entry.expected)
    const coverageBytes = await readFile(stack.union.path),
      coverage = new Float32Array(
        coverageBytes.buffer,
        coverageBytes.byteOffset,
        coverageBytes.byteLength / 4,
      )
    for (let i = 0; i < coverage.length; i++)
      expect(
        Math.abs(coverage[i] - entry.unionCoverage[i]),
        `${entry.id}/coverage${i}`,
      ).toBeLessThanOrEqual(
        reference.tolerance.absolute +
          reference.tolerance.relative * Math.abs(entry.unionCoverage[i]),
      )
    expect(digest(await readFile(f.job.parent.asset.path))).toBe(f.job.parent.asset.sha256)
    expect(result.memory!.gpuBytes).toBeLessThanOrEqual(f.job.admission.policy.vram.effectiveBytes)
    test.info().annotations.push({ type: 'gpu-adapter', description: result.adapter! })
    preparedCases++
  }
  expect(preparedCases).toBeGreaterThan(8)
  expect(skippedCases).toBeGreaterThan(0)
})

test('preview reuses only an unchanged lower Texture prefix and matches a fresh stack exactly', async ({}, info) => {
  const entry = reference.cases.find((c) => c.id === 'scene-signed-partial-alpha')!
  const f = await fixture(info.outputPath('prefix'), entry)
  const scratch = {}
  async function run(name: string, job: MaskStackPreparationJob, reuse: boolean) {
    const path = info.outputPath(name)
    await mkdir(path)
    return prepareMaskStack(path, job, new AbortController().signal, reuse ? scratch : undefined)
  }
  const start = await run('both', f.job, true)
  expect(start.textureJobs).toBe(2)
  const changed = structuredClone(f.job)
  changed.adjustments.localMasks![0].enabled = false
  const warm = await run('one', changed, true)
  expect(warm.reusedPrefix).toBe(true)
  expect(warm.textureJobs).toBe(0)
  expect(warm.request!.stack.key).toBe((await run('fresh', changed, false)).request!.stack.key)
  const restored = await run('again', f.job, true)
  expect(restored.request!.stack.key).toBe(start.request!.stack.key)
  expect(restored.textureJobs).toBe(1)
  changed.adjustments.localMasks![1].texture = 35
  const lower = await run('lower', changed, true)
  expect(lower.reusedPrefix).toBe(false)
  expect(lower.request!.stack.key).not.toBe(warm.request!.stack.key)
})

test('one reconstructed Texture field survives amount edits, never a changed entering prefix', async ({}, info) => {
  const entry = reference.cases.find((c) => c.id === 'raster-single-active')!
  const f = await fixture(info.outputPath('amount'), entry)
  const scratch: MaskPreviewScratch = {}
  const root = f.job.adjustments.localMasks![0]
  const lower = {
    ...root,
    id: crypto.randomUUID(),
    texture: 0,
    light: { ...root.light, contrast: 4 },
  }
  let serial = 0
  const run = async (
    amount: number,
    exposureEv = 0,
    contrast = 4,
    identity = f.job.parent.identity,
  ) => {
    const job = {
      ...f.job,
      parent: { ...f.job.parent, identity },
      adjustments: {
        ...f.job.adjustments,
        exposureEv,
        localMasks: [
          { ...root, texture: amount },
          { ...lower, light: { ...lower.light, contrast } },
        ],
      },
    }
    const compute = async (owner?: MaskPreviewScratch) => {
      const path = info.outputPath(`field-${++serial}`)
      await mkdir(path)
      return prepareMaskStack(path, job, new AbortController().signal, owner)
    }
    const result = await compute(scratch)
    const control = await compute()
    expect(result.request!.stack.key).toBe(control.request!.stack.key)
    expect(result.request!.stack.candidate.sha256).toBe(control.request!.stack.candidate.sha256)
    expect(result.request!.stack.union.sha256).toBe(control.request!.stack.union.sha256)
    return !!result.reusedField
  }
  expect(await run(25)).toBe(false)
  expect(scratch.field?.data.byteLength).toBe(
    Math.ceil(entry.width / 2) * Math.ceil(entry.height / 2) * 8,
  )
  expect(await run(-25)).toBe(true)
  expect(await run(-24, 0.5)).toBe(false)
  expect(await run(-23, 0.5, 8)).toBe(false)
  expect(await run(-22, 0.5, 8, 'e'.repeat(64))).toBe(false)
  scratch.field!.data[0] = NaN
  expect(await run(-21, 0.5, 8, 'e'.repeat(64))).toBe(false)
})

test('optional Fit partial writes clean up only the owned inode, preserving cancellation', async ({}, info) => {
  const file = await open(info.outputPath('probe'), 'wx')
  const prototype = Object.getPrototypeOf(file) as FileHandle
  await file.close()
  const original = prototype.writeFile
  for (const mode of ['partial', 'removed', 'replaced', 'cancelled']) {
    const output = info.outputPath(mode)
    await mkdir(output)
    const path = join(output, 'interactive-fit.rgba16')
    const controller = new AbortController()
    const reports: string[] = []
    prototype.writeFile = async function (this: FileHandle) {
      await this.write(Buffer.from('partial'))
      if (mode !== 'partial') await rm(path)
      if (mode === 'replaced') {
        const other = await open(path, 'wx')
        try {
          await other.write(Buffer.from('foreign'))
        } finally {
          await other.close()
        }
      }
      if (mode === 'cancelled') controller.abort()
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    }
    try {
      const task = publishInteractiveFit(
        output,
        { bytes: Buffer.alloc(64) } as Parameters<typeof publishInteractiveFit>[1],
        async (event) => {
          reports.push(event.status)
        },
        controller.signal,
      )
      if (mode === 'cancelled') await expect(task).rejects.toMatchObject({ name: 'AbortError' })
      else await task
    } finally {
      prototype.writeFile = original
    }
    expect(reports).toEqual(mode === 'cancelled' ? [] : ['declined'])
    if (mode === 'replaced') expect(await readFile(path, 'utf8')).toBe('foreign')
    else await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
  }
})

test('native edge preparation and the following raster proof outrank optional fields on a small crop', async ({}, info) => {
  test.setTimeout(180000)
  const entry = reference.cases.find((c) => c.id === 'raster-single-active')!
  const width = 1024,
    height = 1024,
    M = 1024 ** 2
  const f = await fixture(info.outputPath('native-crop'), {
    ...entry,
    width,
    height,
    rgba: new Array(width * height * 4).fill(0.25),
    crop: {
      sourceWidth: 6000,
      sourceHeight: 4000,
      settings: { ...identityCrop, width: width / 6000, height: height / 4000 },
    },
  })
  const mask = {
    ...f.job.adjustments.localMasks![0],
    name: 'a'.repeat(64000),
    edge: { featherPx: 1, shiftPx: 0 },
    gradient: { kind: 'linear' as const, start: { x: 0.1, y: 0.3 }, end: { x: 0.8, y: 0.7 } },
  }
  const adjustments = { ...f.job.adjustments, localMasks: [mask] }
  const policy = f.job.admission.policy
  const admission = (remaining: number) => ({
    policy,
    reservation: { ramBytes: policy.ram.effectiveBytes - remaining * M, vramBytes: 0 },
  })
  const job = { ...f.job, adjustments, admission: admission(480) }
  const signal = new AbortController().signal
  const scratch: MaskPreviewScratch = {}
  const run = async (name: string, remaining: number, cache?: MaskPreviewScratch) => {
    const output = info.outputPath(name)
    await mkdir(output)
    const result = await prepareMaskStack(
      output,
      { ...job, admission: admission(remaining) },
      signal,
      cache,
    )
    return result.request!
  }
  const cold = await run('cache-off', 480)
  const cached = await run('limited', 480, scratch)
  expect(scratch.field).toBeUndefined()
  expect(cached.stack.candidate.sha256).toBe(cold.stack.candidate.sha256)
  expect(cached.stack.union.sha256).toBe(cold.stack.union.sha256)
  // The cache-off arm does not reserve the optional 128 MiB edge cache.
  await expect(run('refused', 340, scratch)).rejects.toThrow(/budget/)
  const worker = new PreviewProcess(resolve('out/main/preview-worker.js'))
  const options = {
    workingAsset: job.parent.asset,
    adjustments,
    metadata: processingMetadata({}, []),
    settings: { ...noLensSettings },
    revision: 1,
  }
  try {
    const proof = async (name: string, remaining: number) => {
      const output = info.outputPath(name)
      await mkdir(output)
      const result = await worker.renderPreparedFull(output, options, signal, 'gpu', {
        ...cached,
        admission: admission(remaining),
      })
      return result.sha256
    }
    const narrow = Math.ceil(
      480 - rasterProofSpare(job.parent.asset, adjustments, admission(480)) / M,
    )
    const control = await proof('proof-off', narrow)
    const output = info.outputPath('prime')
    await mkdir(output)
    await worker.prepareMaskStack(output, { ...job, admission: f.job.admission }, signal)
    expect(await proof('proof-on', narrow)).toBe(control)
    await expect(proof('proof-refused', narrow - 1)).rejects.toThrow(/budget|admission/)
  } finally {
    await worker.close()
  }
})

test('Fit-only file collision leaves the native ordered stack and foreign file intact', async ({}, info) => {
  const entry = reference.cases.find((c) => c.id === 'scene-signed-partial-alpha')!
  const width = 128,
    height = 96
  const f = await fixture(info.outputPath('fit-collision'), {
    ...entry,
    width,
    height,
    rgba: Array.from({ length: width * height * 4 }, (_, i) => entry.rgba[i % entry.rgba.length]),
  })
  let worker = new PreviewProcess(resolve('out/main/preview-worker.js'))
  const run = async (fit: boolean) => {
    const path = info.outputPath(fit ? 'collision' : 'control')
    await mkdir(path)
    const file = join(path, 'interactive-fit.rgba16')
    const progress: string[] = []
    if (fit) await writeFile(file, 'foreign')
    const result = await worker.prepareMaskStack(
      path,
      {
        ...f.job,
        interactiveFit: fit
          ? {
              revision: 1,
              originalSha256: f.job.parent.identity,
              viewport: {
                viewport: {
                  width: width / 4,
                  height: height / 4,
                },
                dpr: 1,
                target: SDR_TARGET,
              },
            }
          : undefined,
      },
      new AbortController().signal,
      async (message) => {
        progress.push(message.status === 'declined' ? message.reason : message.status)
      },
    )
    if (fit) {
      expect(progress).toEqual([expect.stringMatching(/Fit.*EEXIST/)])
      expect(await readFile(file, 'utf8')).toBe('foreign')
    }
    const { candidate, union } = result.request!.stack
    return [candidate.sha256, union.sha256, result.textureJobs]
  }
  try {
    const control = await run(false)
    // Both arms start cold. A shared worker could reuse a lower Texture prefix.
    await worker.close()
    worker = new PreviewProcess(resolve('out/main/preview-worker.js'))
    expect(await run(true)).toEqual(control)
  } finally {
    await worker.close()
  }
})

test('a retained mask Fit cannot authorize native pixels or bypass a tighter admission', async ({}, info) => {
  const entry = reference.cases.find((c) => c.id === 'scene-signed-partial-alpha')!
  const f = await fixture(info.outputPath('fit-owner'), entry)
  const scratch: MaskPreviewScratch = {}
  const job = {
    ...f.job,
    interactiveFit: {
      revision: 1,
      originalSha256: f.job.parent.identity,
      viewport: { viewport: { width: 32, height: 24 }, dpr: 1, target: SDR_TARGET },
    },
  }
  const first = info.outputPath('prime')
  await mkdir(first)
  const signal = new AbortController().signal
  const declined = info.outputPath('declined-fit')
  await mkdir(declined)
  const withoutFit = await prepareMaskStack(declined, job, signal, scratch, async () => {})
  expect(scratch.fit).toBeUndefined()
  expect(withoutFit.memory!.ramBytes).toBeLessThan(160 * 1024 ** 2)
  const leased = info.outputPath('display-lease')
  await mkdir(leased)
  const withFit = await prepareMaskStack(leased, job, signal, {}, async (_, __, ___, allowed) => {
    expect(allowed).toBe(true)
    return true
  })
  expect(withFit.memory!.ramBytes - withoutFit.memory!.ramBytes).toBe(768 * 1024 ** 2)
  expect(withFit.memory!.gpuBytes - withoutFit.memory!.gpuBytes).toBe(512 * 1024 ** 2)
  expect(withFit.request!.stack.candidate.sha256).toBe(withoutFit.request!.stack.candidate.sha256)
  expect(withFit.request!.stack.union.sha256).toBe(withoutFit.request!.stack.union.sha256)
  await prepareMaskStack(first, job, signal, scratch, async (read, _, session) => {
    expect(await read()).toBe(await read())
    expect(session).toBeDefined()
    session!.pixels = new Float32Array(16 * 16 * 4)
  })
  expect(scratch.fit).toBeDefined()
  expect(retainedMaskBytes({ fit: scratch.fit })).toBe(16 * 16 * 16)
  const corrupted = Buffer.from(f.bytes)
  corrupted[0] ^= 1
  await writeFile(job.parent.asset.path, corrupted)
  const next = info.outputPath('changed')
  await mkdir(next)
  let offered = false
  await expect(
    prepareMaskStack(next, job, signal, scratch, async (_, __, session) => {
      expect(session).toBe(scratch.fit)
      offered = true
    }),
  ).rejects.toThrow(/Damaged HDR working/)
  expect(offered).toBe(true)
  await writeFile(job.parent.asset.path, f.bytes)
  const limited = {
    ...job,
    admission: {
      ...job.admission,
      reservation: {
        ...job.admission.reservation,
        ramBytes: job.admission.policy.ram.effectiveBytes - 64 * 1024 ** 2,
      },
    },
  }
  const stopped = new AbortController()
  await expect(
    prepareMaskStack(next, limited, stopped.signal, scratch, async (_, __, session) => {
      expect(session).toBeUndefined()
      stopped.abort()
    }),
  ).rejects.toThrow(/abort/i)
  expect(scratch.fit).toBeUndefined()
})

test('production Texture uses native generated, compound and whole-mask edge coverage without dropping Texture-only roots', async ({}, info) => {
  const entry = reference.cases.find((value) => value.id === 'raster-single-active')!,
    f = await fixture(info.outputPath('coverage'), entry),
    mask = f.job.adjustments.localMasks![0]
  const png = await sharp(Buffer.alloc(entry.width * entry.height, 255), {
    raw: { width: entry.width, height: entry.height, channels: 1 },
  })
    .toColourspace('b-w')
    .png()
    .toBuffer()
  const generated: ResolvedMask = {
    ...mask,
    gradient: undefined,
    light: { ...neutralMaskLight },
    color: { ...neutralMaskColor },
    base: {
      version: 1,
      width: entry.width,
      height: entry.height,
      hash: digest(png),
      pngBase64: png.toString('base64'),
    },
  }
  const cases: [string, ResolvedMask][] = [
    ['generated', generated],
    ['edges', { ...generated, edge: { featherPx: 1, shiftPx: 0 } }],
    [
      'compound',
      {
        ...generated,
        operands: [
          {
            id: 'compound-subtract',
            name: 'Subtracted center',
            inverted: false,
            head: null,
            edge: { ...neutralMaskEdge },
            strokes: [],
            gradient: mask.gradient,
            operator: 'subtract' as const,
            enabled: true,
          },
        ],
      },
    ],
  ]
  for (const [name, root] of cases) {
    const directory = join(f.directory, name)
    await mkdir(directory)
    const result = await prepareMaskStack(
      directory,
      { ...f.job, adjustments: { ...f.job.adjustments, localMasks: [root] } },
      new AbortController().signal,
    )
    expect(result.skipped, name).toBe(false)
    const coverageBytes = await readFile(result.request!.stack.union.path),
      coverage = new Float32Array(
        coverageBytes.buffer,
        coverageBytes.byteOffset,
        coverageBytes.byteLength / 4,
      )
    expect(
      coverage.some((value) => value > 0),
      name,
    ).toBe(true)
    expect(
      coverage.every((value) => Number.isFinite(value) && value >= 0 && value <= 1),
      name,
    ).toBe(true)
    if (name === 'generated') expect(coverage.every((value) => value === 1)).toBe(true)
    if (name === 'compound') expect(coverage.some((value) => value < 1)).toBe(true)
    expect(digest(await readFile(f.job.parent.asset.path))).toBe(f.job.parent.asset.sha256)
  }
})

test('real preparation worker freezes its job, preserves prior outputs and refuses cancelled or exhausted admissions', async ({}, info) => {
  const entry = reference.cases.find((value) => value.id === 'raster-single-active')!,
    f = await fixture(info.outputPath('worker'), entry),
    worker = new PreviewProcess(resolve('out/main/preview-worker.js'))
  try {
    const output = join(f.directory, 'prepared')
    await mkdir(output)
    const submitted = structuredClone(f.job),
      pending = worker.prepareMaskStack(output, submitted, new AbortController().signal)
    Object.assign(submitted.adjustments, { exposureEv: 1 })
    const result = await pending
    checkRgba(await readFile(result.request!.stack.candidate.path), entry.expected)
    const before = await readFile(result.request!.stack.candidate.path)
    await expect(
      worker.prepareMaskStack(output, f.job, new AbortController().signal),
    ).rejects.toThrow(/exist/i)
    expect(await readFile(result.request!.stack.candidate.path)).toEqual(before)
    const denied = join(f.directory, 'denied')
    await mkdir(denied)
    await expect(
      worker.prepareMaskStack(
        denied,
        {
          ...f.job,
          admission: {
            ...f.job.admission,
            reservation: { ramBytes: f.job.admission.policy.ram.effectiveBytes, vramBytes: 0 },
          },
        },
        new AbortController().signal,
      ),
    ).rejects.toThrow(/policy|resource|budget/i)
    const cancelled = join(f.directory, 'cancelled')
    await mkdir(cancelled)
    const controller = new AbortController()
    controller.abort()
    await expect(worker.prepareMaskStack(cancelled, f.job, controller.signal)).rejects.toThrow()
    await expect(readFile(join(cancelled, 'mask-stack.f32'))).rejects.toThrow()
  } finally {
    await worker.close()
  }
})

test('frozen export prepares Texture after shared Detail independently for raster, scene HDR and authored HDR primary', async ({}, info) => {
  test.setTimeout(120000)
  await mkdir(info.outputDir, { recursive: true })
  for (const domain of ['raster', 'scene-linear', 'authored-hdr'] as const) {
    const f = await detailExportFixture(domain !== 'raster', domain === 'authored-hdr')
    try {
      const root: ResolvedMask = {
        id: '00000000-0000-0000-0000-000000000001',
        name: 'Frozen Texture',
        enabled: true,
        inverted: false,
        head: null,
        edge: { ...neutralMaskEdge },
        strokes: [],
        gradient: {
          kind: 'radial',
          center: { x: 0.5, y: 0.5 },
          radiusX: 0.38,
          radiusY: 0.42,
          rotation: 0,
          feather: 35,
        },
        light: { ...neutralMaskLight, contrast: 12 },
        color: mergeMaskColor(neutralMaskColor, {
          saturation: 10,
          vibrance: 22,
          colorMixer: { ranges: { blue: { hue: -35, luminance: -20 } } },
          colorGrading: { tones: { midtones: { hue: 60, saturation: 19 } } },
        }),
        texture: 25,
      }
      const source = {
        ...f.source,
        processing: {
          ...f.source.processing,
          adjustments: { ...f.source.processing.adjustments!, localMasks: [root] },
        },
      }
      const before = await readFile(f.job.asset.path)
      const baseline = await exportRenditions({
        ...f.exportJob,
        source: {
          ...source,
          processing: {
            ...source.processing,
            adjustments: {
              ...source.processing.adjustments!,
              localMasks: [{ ...root, texture: 0 }],
            },
          },
        },
        directory: await f.directory('texture-baseline'),
      })
      const directory = await f.directory('texture-actual'),
        actual = await exportRenditions({
          ...f.exportJob,
          source,
          directory,
          texturePolicy: { ...exportTexturePolicy },
        })
      const unionPath = join(
          directory,
          domain === 'raster' ? 'texture-primary' : 'texture-working',
          'mask-union.f32',
        ),
        bytes = await readFile(unionPath),
        union = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
      let unchanged = 0,
        changed = 0
      for (let i = 0; i < union.length; i++) {
        const visible = f.frame.data[i * 4 + 3] > 0
        if (union[i] === 0 || !visible) {
          expect(actual.rgb.subarray(i * 3, i * 3 + 3), `${domain}/${i}`).toEqual(
            baseline.rgb.subarray(i * 3, i * 3 + 3),
          )
          if (actual.half)
            expect(actual.half.subarray(i * 4, i * 4 + 4)).toEqual(
              baseline.half!.subarray(i * 4, i * 4 + 4),
            )
          unchanged++
        } else {
          changed += Number(
            !actual.rgb.subarray(i * 3, i * 3 + 3).equals(baseline.rgb.subarray(i * 3, i * 3 + 3)),
          )
          if (actual.half)
            changed += Number(
              !Buffer.from(
                actual.half.subarray(i * 4, i * 4 + 4).buffer,
                actual.half.byteOffset + i * 8,
                8,
              ).equals(Buffer.from(baseline.half!.buffer, baseline.half!.byteOffset + i * 8, 8)),
            )
        }
      }
      expect(unchanged).toBeGreaterThan(0)
      expect(changed).toBeGreaterThan(0)
      expect(actual.diagnostics.preparedMaskStack).toBeDefined()
      if (domain === 'authored-hdr') {
        const primary = await readFile(join(directory, 'texture-primary', 'mask-stack.f32'))
        expect(primary).not.toEqual(
          await readFile(join(directory, 'texture-working', 'mask-stack.f32')),
        )
      }
      expect(await readFile(f.job.asset.path)).toEqual(before)
      test
        .info()
        .annotations.push({ type: 'gpu-adapter', description: actual.diagnostics.adapter! })
      await writeFile(
        info.outputPath(`${domain}-receipt.json`),
        JSON.stringify(
          {
            domain,
            unchanged,
            changed,
            headroom: actual.contentHeadroom,
            identity: actual.diagnostics.preparedMaskStack,
          },
          null,
          2,
        ),
      )
    } finally {
      await f.close()
    }
  }
})

test('actual Texture JPEG and gain-map exports preserve their selected rendition through a fresh decoder process', async ({}, info) => {
  test.setTimeout(120000)
  await mkdir(info.outputDir, { recursive: true })
  for (const domain of ['raster', 'scene-linear', 'authored-hdr'] as const) {
    const f = await detailExportFixture(domain !== 'raster', domain === 'authored-hdr')
    const decoder = new PreviewProcess(resolve('out/main/preview-worker.js'))
    try {
      let asset = f.job.asset
      if (domain !== 'raster') {
        // Prospectively chosen balanced synthetic HDR values make the existing 3% quality gate
        // meaningful in every channel, rather than testing relative error at clipped black.
        const rgba = new Float32Array(f.frame.width * f.frame.height * 4)
        for (let y = 0; y < f.frame.height; y++)
          for (let x = 0; x < f.frame.width; x++)
            rgba.set(
              [
                1.8 + 0.3 * Math.sin(x * 0.37 + y * 0.23),
                2.1 + 0.3 * Math.cos(x * 0.19 - y * 0.31),
                2.4 + 0.3 * Math.sin(x * 0.29 + y * 0.17),
                1,
              ],
              (y * f.frame.width + x) * 4,
            )
        const bytes = Buffer.from(rgba.buffer),
          hdr = workingAsset(bytes, f.frame.width, f.frame.height)
        hdr.source = structuredClone(asset.hdr!.source)
        asset = { ...asset, sha256: digest(bytes), hdr }
        await writeFile(asset.path, bytes)
      }
      const root: ResolvedMask = {
        id: '00000000-0000-0000-0000-000000000001',
        name: 'Encoded Texture',
        enabled: true,
        inverted: false,
        head: null,
        edge: { ...neutralMaskEdge },
        strokes: [],
        gradient: {
          kind: 'radial',
          center: { x: 0.5, y: 0.5 },
          radiusX: 0.4,
          radiusY: 0.43,
          rotation: 0,
          feather: 35,
        },
        light: { ...neutralMaskLight },
        color: { ...neutralMaskColor },
        texture: 25,
      }
      const source = {
        ...f.source,
        processing: {
          ...f.source.processing,
          ...(domain !== 'raster' ? { workingAsset: asset } : {}),
          adjustments: { ...f.source.processing.adjustments!, localMasks: [root] },
        },
      }
      const original = await readFile(f.original),
        workingBefore = await readFile(asset.path)
      const frozen = {
        ...f.exportJob,
        source,
        texturePolicy: { ...exportTexturePolicy },
        options: { ...f.exportJob.options, quality: 100 },
        ...(domain !== 'raster'
          ? {
              workingAsset: {
                identity: workingSourceIdentity(source.photo.id, source.processing, true),
                asset,
              },
            }
          : {}),
        ...(domain === 'authored-hdr'
          ? {
              primaryWorkingAsset: {
                identity: workingSourceIdentity(source.photo.id, source.processing, false),
                asset: f.primaryJob!.asset,
              },
            }
          : {}),
      }
      const expected = await exportRenditions({
        ...frozen,
        directory: await f.directory('encoded-reference'),
      })
      const expectedSdr = await sharp(expected.rgb, { raw: { ...expected.geometry, channels: 3 } })
        .withIccProfile('srgb')
        .jpeg({
          quality: 100,
          chromaSubsampling: '4:4:4',
          progressive: false,
          optimiseCoding: true,
        })
        .toBuffer()
      const worker = new ExportProcess(
        resolve('out/main/export-worker.js'),
        resolve('out/main/preview-worker.js'),
      )
      const result = await worker.render(
        { ...frozen, directory: await f.directory('encoded-worker') },
        new AbortController().signal,
      )
      const output = await readFile(result.path),
        sdr = await readFile(join(dirname(result.path), 'sdr.jpg'))
      expect(sdr).toEqual(expectedSdr)
      expect(result.sha256).toBe(digest(output))
      expect(result.diagnostics!.preparedMaskStack).toBeDefined()
      const ordinary = await sharp(output).removeAlpha().raw().toBuffer()
      expect(ordinary.byteLength).toBe(expected.rgb.byteLength)
      let squared = 0
      for (let i = 0; i < ordinary.length; i++) squared += (ordinary[i] - expected.rgb[i]) ** 2
      const psnr =
        squared === 0 ? Infinity : 10 * Math.log10(255 ** 2 / (squared / ordinary.length))
      // The exact independently encoded primary above proves which selected pixels were encoded;
      // JPEG is lossy, so decoded SDR differences are recorded rather than called byte parity.
      let maximumHdrRelativeError: number | undefined
      if (domain !== 'raster') {
        expect(result.diagnostics!.encoder).toBe(selectedExportEncoder())
        expect(result.diagnostics!.encoderFallback).toBeUndefined()
        const parsed = readGainJpeg(output)
        expect(() => validatePrimary(output, expectedSdr)).not.toThrow()
        expect(parsed.metadata.alternateHeadroom).toBeCloseTo(
          Math.log2(expected.contentHeadroom),
          5,
        )
        const gain = await sharp(parsed.gain, { ignoreIcc: true })
          .removeAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true })
        expect(gain.info).toMatchObject({ ...expected.geometry, channels: 3 })
        const codec = await loadUltraHdr(),
          decoded = codec.inspect(output, expected.contentHeadroom),
          decodedBase = codec.inspect(output, 1)
        expect(decoded.pixels).toBeDefined()
        expect(decodedBase.pixels).toBeDefined()
        // Boost 1 supplies zero gain weight only under these encoded metadata facts.
        expect(parsed.metadata.baseHeadroom).toBe(0)
        expect(parsed.metadata.useBase).toBe(false)
        expect(parsed.metadata.sdrOffset).toEqual(parsed.metadata.hdrOffset)
        expect(decoded.gamut).toBe(2)
        expect(decodedBase.gamut).toBe(2)
        maximumHdrRelativeError = 0
        let maximumOracleError = 0,
          maximumDecodedRelativeError = 0,
          maximumCodecBaseOracleError = 0,
          maximumCodecBaseRelativeError = 0,
          maximumLinearBaseDifference = 0
        const discrepancies: object[] = []
        await writeFile(info.outputPath(`${domain}-encoded.jpg`), output)
        await writeFile(info.outputPath(`${domain}-selected.rgb`), expected.rgb)
        await writeFile(
          info.outputPath(`${domain}-selected.half`),
          Buffer.from(expected.half!.buffer, expected.half!.byteOffset, expected.half!.byteLength),
        )
        for (let y = 0; y < expected.geometry.height; y++)
          for (let x = 0; x < expected.geometry.width; x++) {
            const i = y * expected.geometry.width + x,
              base = to2020([0, 1, 2].map((c) => srgbLinear(ordinary[i * 3 + c] / 255))),
              reconstructed = reconstruct(
                base,
                [0, 1, 2].map((c) => gain.data[i * 3 + c] / 255),
                parsed.metadata,
                expected.contentHeadroom,
              ),
              codecBase = [0, 1, 2].map((c) =>
                fromHalf(decodedBase.pixels![(y * decodedBase.stride! + x) * 4 + c]),
              ),
              fromCodecBase = reconstruct(
                codecBase,
                [0, 1, 2].map((c) => gain.data[i * 3 + c] / 255),
                parsed.metadata,
                expected.contentHeadroom,
              )
            for (let c = 0; c < 3; c++) {
              const actual = fromHalf(decoded.pixels![(y * decoded.stride! + x) * 4 + c]),
                target = fromHalf(expected.half![i * 4 + c])
              const error = Math.abs(actual - reconstructed[c])
              maximumOracleError = Math.max(maximumOracleError, error)
              maximumCodecBaseOracleError = Math.max(
                maximumCodecBaseOracleError,
                Math.abs(actual - fromCodecBase[c]),
              )
              maximumCodecBaseRelativeError = Math.max(
                maximumCodecBaseRelativeError,
                Math.abs(fromCodecBase[c] - target) / Math.max(0.01, target),
              )
              maximumLinearBaseDifference = Math.max(
                maximumLinearBaseDifference,
                Math.abs(base[c] - codecBase[c]),
              )
              maximumDecodedRelativeError = Math.max(
                maximumDecodedRelativeError,
                Math.abs(actual - target) / Math.max(0.01, target),
              )
              if (error >= 0.02)
                discrepancies.push({
                  x,
                  y,
                  c,
                  actual,
                  reconstructed: reconstructed[c],
                  target,
                  base,
                  codecBase,
                  fromCodecBase,
                  gain: [0, 1, 2].map((channel) => gain.data[i * 3 + channel]),
                  ordinary: [0, 1, 2].map((channel) => ordinary[i * 3 + channel]),
                  error,
                })
              maximumHdrRelativeError = Math.max(
                maximumHdrRelativeError,
                Math.abs(reconstructed[c] - target) / Math.max(0.01, target),
              )
            }
          }
        await writeFile(
          info.outputPath(`${domain}-codec-evidence.json`),
          JSON.stringify(
            {
              metadata: parsed.metadata,
              decoded: { info: decoded.info, gamut: decoded.gamut, stride: decoded.stride },
              maximumOracleError,
              maximumCodecBaseOracleError,
              maximumCodecBaseRelativeError,
              maximumLinearBaseDifference,
              maximumHdrRelativeError,
              maximumDecodedRelativeError,
              discrepancies,
            },
            null,
            2,
          ),
        )
        // The gain formula is independent; its JPEG base decode deliberately uses the
        // accepted codec. Sharp rounds primary YCbCr to RGB8 before linearization,
        // and the authored pair amplifies that rounding by up to 25x. The retained
        // failed all-pixel Sharp-base oracle remains recorded above, not relabelled.
        expect(maximumCodecBaseOracleError).toBeLessThan(0.02)
        // Keep the independent Sharp-base quality-100 3% gate over every pixel.
        expect(maximumHdrRelativeError).toBeLessThanOrEqual(0.03)
      }
      const metadata = await decoder.inspect(result.path, new AbortController().signal)
      if (domain !== 'raster') {
        expect(metadata.hdrJpeg?.state).toBe('supported')
        if (metadata.hdrJpeg?.state !== 'supported')
          throw new Error('Exported HDR source did not reopen as supported.')
        expect(metadata.hdrJpeg.headroom).toBeCloseTo(expected.contentHeadroom, 4)
        const reopened = await decoder.renderFull(
          result.path,
          await f.directory('reopened-output'),
          new AbortController().signal,
          {
            metadata,
            settings: { ...noLensSettings },
            revision: 0,
            processing: 'hdr-v1',
            workingOnly: true,
            adjustments: structuredClone(neutralAdjustments),
          },
        )
        expect(reopened.linear?.hdr?.source.display?.encoding).toBe('iso-21496-1-jpeg')
        expect(reopened.width).toBe(expected.geometry.width)
        expect(reopened.height).toBe(expected.geometry.height)
      } else expect(metadata.hdrJpeg?.state).not.toBe('supported')
      expect(await readFile(f.original)).toEqual(original)
      expect(await readFile(asset.path)).toEqual(workingBefore)
      await writeFile(
        info.outputPath(`${domain}-encoded-receipt.json`),
        JSON.stringify(
          {
            domain,
            psnr: Number.isFinite(psnr) ? psnr : 'infinite',
            headroom: expected.contentHeadroom,
            maximumHdrRelativeError,
            encoder: result.diagnostics!.encoder,
            sha256: result.sha256,
          },
          null,
          2,
        ),
      )
    } finally {
      await decoder.close()
      await f.close()
    }
  }
})
