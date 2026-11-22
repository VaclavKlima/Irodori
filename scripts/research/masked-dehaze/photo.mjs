// One frozen RAW photograph, with production coverage and SDR proof rendering.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { PreviewProcess } from '../../../src/main/preview-process.ts'
import { prepareNativeRawExecutable } from '../../../src/main/native-raw-executable.ts'
import { validateWorkingAsset, workingSourceIdentity } from '../../../src/main/working-assets.ts'
import { createPointGpu } from '../../../src/main/gpu/point-renderer.ts'
import { RawGpuRenderer } from '../../../src/main/gpu/raw-renderer.ts'
import { observeResourceHardware } from '../../../src/main/resource-settings.ts'
import { neutralAdjustments } from '../../../src/shared/adjustments.ts'
import { hdrAdjustmentMatrix } from '../../../src/shared/hdr.ts'
import { noLensSettings } from '../../../src/shared/lens.ts'
import { localMasksWgsl, packLocalMasks } from '../../../src/shared/masks-gpu.ts'
import { neutralMaskColor, neutralMaskEdge, neutralMaskLight } from '../../../src/shared/masks.ts'
import {
  DEFAULT_RESOURCE_SETTINGS,
  resolveResourcePolicy,
} from '../../../src/shared/resource-policy.ts'

const frozenPath = 'assets/tests/references/masked-dehaze/photo-cases.json'
const frozenHash = '315464aecab91f7e3f9e29a29281aa809c91f35d468b40c54d34c085409ec391'
const rgbShifts = [0, 8, 16]
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const bytesOf = (data) => new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
const writeJson = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + '\n')

function check(condition, message) {
  if (!condition) throw new Error(`Masked Dehaze photo: ${message}`)
}

async function verifyTracked(path, expectedHash, expectedSize) {
  const exec = promisify(execFile)
  await exec('git', ['ls-files', '--error-unmatch', '--', path])
  await exec('git', ['diff', '--quiet', 'HEAD', '--', path])
  const hash = createHash('sha256')
  for await (const part of createReadStream(path)) hash.update(part)
  const bytes = (await stat(path)).size
  check(
    hash.digest('hex') === expectedHash && (expectedSize === undefined || bytes === expectedSize),
    `tracked original or notice differs: ${path}`,
  )
}

function rootMask(gradient, contrast) {
  return {
    id: 'masked-dehaze-fog-dogs-background',
    name: 'Frozen photographic review mask',
    enabled: true,
    inverted: false,
    head: null,
    gradient,
    strokes: [],
    operands: [],
    resultStrokes: [],
    edge: { ...neutralMaskEdge },
    light: { ...neutralMaskLight, contrast },
    color: { ...neutralMaskColor },
    texture: 0,
  }
}

async function prepareSource(entry, directory, signal) {
  await verifyTracked(entry.path, entry.sha256, entry.bytes)
  await verifyTracked(entry.notice, entry.noticeSha256)
  await mkdir(directory)
  const path = resolve(entry.path)
  const processor = new PreviewProcess(resolve('out/main/preview-worker.js'), 240_000, 30_000, () =>
    prepareNativeRawExecutable(resolve('out/main')),
  )
  try {
    const metadata = await processor.inspect(path, signal)
    check(metadata.hdrEligible, 'the frozen Sony source is no longer eligible for HDR processing')
    const options = {
      metadata,
      settings: { ...noLensSettings },
      revision: 0,
      processing: 'hdr-v1',
      adjustments: structuredClone(neutralAdjustments),
      prepareLinear: true,
    }
    const frame = await processor.renderFull(path, directory, signal, options)
    check(
      frame.width === entry.width &&
        frame.height === entry.height &&
        frame.format === 'rgba8-srgb' &&
        frame.byteLength === entry.width * entry.height * 4 &&
        frame.sha256 === entry.neutralSdrSha256 &&
        frame.linear?.hdr?.source?.colorSpace === 'rec2020' &&
        frame.linear.hdr.source.transfer === 'linear' &&
        frame.linear.hdr.source.orientation === 'applied-once' &&
        !frame.linear.hdr.source.display &&
        frame.linear.sha256 === entry.workingSha256 &&
        frame.diagnostics?.proofBackend === 'gpu' &&
        frame.diagnostics.proofCpuStrips === 0,
      'prepared source or original GPU SDR proof differs from the frozen Mac source',
    )
    const asset = {
      ...frame.linear,
      path: join(directory, 'linear.f32'),
      width: frame.width,
      height: frame.height,
    }
    await validateWorkingAsset(asset, signal)
    const dataBytes = await readFile(asset.path)
    const neutral = await readFile(join(directory, 'full.rgba'))
    check(
      digest(dataBytes) === asset.sha256 &&
        dataBytes.byteOffset % 4 === 0 &&
        neutral.byteLength === frame.byteLength &&
        digest(neutral) === frame.sha256,
      'source or proof bytes no longer match their receipt',
    )
    return {
      asset,
      data: new Float32Array(dataBytes.buffer, dataBytes.byteOffset, dataBytes.byteLength / 4),
      neutral,
      diagnostics: frame.diagnostics,
      sourceIdentity: workingSourceIdentity(entry.sha256, options, true),
    }
  } finally {
    await processor.close(true)
  }
}

/** Dispatch the same authored analytic coverage program used by the production point proof. */
async function renderCoverage(parameters, width, height, admission, signal) {
  const renderer = new RawGpuRenderer()
  const buffers = []
  let device
  let openScopes = 0
  const readErrors = async () => {
    const errors = []
    while (openScopes > 0) {
      openScopes--
      const error = await device.popErrorScope()
      if (error) errors.push(error.message)
    }
    return errors
  }
  try {
    signal.throwIfAborted()
    const selected = await renderer.mergeDevice()
    const { adapter } = selected
    device = selected.device
    const packed = packLocalMasks(parameters, { width, height }, true)
    const count = width * height
    const bytes = count * 4
    const gpuBytes = packed.byteLength + bytes * 2
    check(
      bytes <= device.limits.maxBufferSize &&
        bytes <= device.limits.maxStorageBufferBindingSize &&
        gpuBytes + admission.reservation.vramBytes <= admission.policy.vram.effectiveBytes &&
        packed.byteLength + bytes * 3 + admission.reservation.ramBytes <=
          admission.policy.ram.effectiveBytes,
      'Automatic resource policy or actual adapter limits refuse native coverage',
    )
    for (const filter of ['internal', 'out-of-memory', 'validation']) {
      device.pushErrorScope(filter)
      openScopes++
    }
    const usage = globalThis.GPUBufferUsage
    const create = (size, flags) => {
      const buffer = device.createBuffer({ size, usage: flags })
      buffers.push(buffer)
      return buffer
    }
    const mask = create(packed.byteLength, usage.STORAGE | usage.COPY_DST)
    const coverage = create(bytes, usage.STORAGE | usage.COPY_SRC)
    const readback = create(bytes, usage.MAP_READ | usage.COPY_DST)
    device.queue.writeBuffer(mask, 0, packed)
    const shader = device.createShaderModule({
      code: `${localMasksWgsl(0)}
@group(0) @binding(1) var<storage,read_write> covered:array<f32>;
@compute @workgroup_size(64) fn coverage(@builtin(global_invocation_id) gid:vec3u) {
  let i=gid.x+gid.y*16384u;
  if(i>=${count}u){return;}
  let pixel=vec2f(f32(i%${width}u)+.5,f32(i/${width}u)+.5);
  covered[i]=maskCoverage(0u,maskCanonical(pixel));
}
`,
    })
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: shader, entryPoint: 'coverage' },
    })
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: mask } },
        { binding: 1, resource: { buffer: coverage } },
      ],
    })
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(256, Math.ceil(count / 16384))
    pass.end()
    encoder.copyBufferToBuffer(coverage, 0, readback, 0, bytes)
    device.queue.submit([encoder.finish()])
    await device.queue.onSubmittedWorkDone()
    const errors = await readErrors()
    check(errors.length === 0, `shared coverage dispatch failed: ${errors.join('; ')}`)
    signal.throwIfAborted()
    await readback.mapAsync(globalThis.GPUMapMode.READ)
    try {
      const data = new Float32Array(readback.getMappedRange()).slice()
      return { data, adapter, gpuBytes, sha256: digest(bytesOf(data)) }
    } finally {
      readback.unmap()
    }
  } finally {
    try {
      if (openScopes) await readErrors()
    } finally {
      for (const buffer of buffers) buffer.destroy()
      await renderer.close()
    }
  }
}

async function productionSdr(data, asset, adjustments, admission, signal) {
  const { width, height } = asset
  const converter = await createPointGpu(
    width * 64,
    adjustments,
    hdrAdjustmentMatrix(adjustments, asset.hdr.whiteBalance) ?? undefined,
    false,
    true,
    64,
    0,
    admission.policy.vram.effectiveBytes - admission.reservation.vramBytes,
    { domain: 'scene-linear', preserveAlpha: true, signal, edgeAdmission: admission },
  )
  try {
    const result = Buffer.alloc(width * height * 4)
    for (let top = 0; top < height; top += 64) {
      signal.throwIfAborted()
      const start = top * width * 4
      const samples = data.subarray(start, start + width * 64 * 4)
      const rendered = await converter.render(samples, top * width)
      rendered.data.copy(result, start)
    }
    return { data: result, adapter: converter.adapter }
  } finally {
    await converter.close()
  }
}

function validateCoverage(coverage, width, regions, sign) {
  let uncovered = 0
  let full = 0
  for (const value of coverage) {
    check(Number.isFinite(value) && value >= 0 && value <= 1, 'invalid mask coverage')
    if (value === 0) uncovered++
    if (value === 1) full++
  }
  const regionsWithCoverage = regions.map(({ name, left, top, width: regionWidth, height }) => {
    let min = 1
    let max = 0
    let partial = 0
    for (let y = top; y < top + height; y++) {
      for (let x = left; x < left + regionWidth; x++) {
        const value = coverage[y * width + x]
        min = Math.min(min, value)
        max = Math.max(max, value)
        if (value > 0 && value < 1) partial++
      }
    }
    return { name, min, max, partial }
  })
  const [branches, fog, transition, fur, rock, rockTransition] = regionsWithCoverage
  const intended =
    sign === 'positive'
      ? branches.min === 1 &&
        fog.min === 1 &&
        transition.min === 0 &&
        transition.partial > 0 &&
        rock.max === 0
      : rock.min === 1 &&
        rockTransition.min === 0 &&
        rockTransition.partial > 0 &&
        branches.max === 0 &&
        fog.max === 0
  check(
    full > 0 && uncovered > 0 && fur.max === 0 && intended,
    `${sign} source crops disagree with the intended full/transition/protected mask coverage: ${JSON.stringify(regionsWithCoverage)}`,
  )
  return {
    uncovered,
    full,
    partial: coverage.length - uncovered - full,
    regions: regionsWithCoverage,
  }
}

function inspectCandidate(source, result, coverage, amount) {
  check(
    result instanceof Float32Array && result.length === source.length,
    'invalid candidate output grid',
  )
  const from = new Uint32Array(source.buffer, source.byteOffset, source.length)
  const to = new Uint32Array(result.buffer, result.byteOffset, result.length)
  let changed = 0
  for (let pixel = 0; pixel < coverage.length; pixel++) {
    const at = pixel * 4
    check(to[at + 3] === from[at + 3], 'candidate changed alpha')
    for (let channel = at; channel < at + 3; channel++) {
      check(Number.isFinite(result[channel]), 'candidate contains nonfinite RGB')
      if (to[channel] === from[channel]) continue
      check(
        coverage[pixel] > 0 && source[at + 3] > 0,
        'candidate changed a protected working pixel',
      )
      changed++
    }
  }
  check(
    amount === 0 ? changed === 0 : changed > 0,
    'unexpected neutral/effect working-pixel bypass',
  )
  return { changedWorkingRgbChannels: changed, workingSha256: digest(bytesOf(result)) }
}

function compareProof(neutral, output, coverage) {
  const reference = new Uint32Array(neutral.buffer, neutral.byteOffset, neutral.byteLength / 4)
  const rendered = new Uint32Array(output.buffer, output.byteOffset, output.byteLength / 4)
  let changedInCoverage = 0
  let changedOutside = 0
  let maxOutsideRgbDelta = 0
  let newlyClippedChannels = 0
  for (let pixel = 0; pixel < coverage.length; pixel++) {
    const from = reference[pixel]
    const to = rendered[pixel]
    check(from >>> 24 === to >>> 24, 'rendered alpha changed')
    if (from === to) continue
    if (coverage[pixel] > 0) changedInCoverage++
    else changedOutside++
    for (const shift of rgbShifts) {
      const first = (from >>> shift) & 255
      const current = (to >>> shift) & 255
      if (coverage[pixel] === 0)
        maxOutsideRgbDelta = Math.max(maxOutsideRgbDelta, Math.abs(current - first))
      else if (first > 0 && first < 255 && (current === 0 || current === 255))
        newlyClippedChannels++
    }
  }
  return { changedInCoverage, changedOutside, maxOutsideRgbDelta, newlyClippedChannels }
}

async function photoProofs(directory, pixels, width, height, regions) {
  await mkdir(directory)
  const raw = { width, height, channels: 4 }
  const overview = join(directory, 'fit.png')
  await sharp(pixels, { raw })
    .resize({ width: 1100, height: 800, fit: 'inside', withoutEnlargement: true })
    .png()
    .toFile(overview)
  const crops = []
  for (const { name, ...region } of regions) {
    const path = join(directory, `${name}-native.png`)
    await sharp(pixels, { raw }).extract(region).png().toFile(path)
    crops.push({ name, path, ...region, sha256: digest(await readFile(path)) })
  }
  return { overview, overviewSha256: digest(await readFile(overview)), crops }
}

const label = (name, amount) =>
  `${name}-${amount < 0 ? 'negative' : 'positive'}-${Math.abs(amount)}`
const signOf = (amount) => (amount < 0 ? 'negative' : 'positive')

/** The runner bundles this module for the pinned Node runtime before calling it. */
export async function runPhoto({ output, createGpu, signal }) {
  signal ??= new AbortController().signal
  const directory = join(output, 'fog-dogs')
  await mkdir(directory)
  const manifest = await readFile(frozenPath)
  check(digest(manifest) === frozenHash, 'the prospective photo case changed after freezing')
  const entry = JSON.parse(manifest)
  await writeFile(join(directory, 'photo-case.json'), manifest, { flag: 'wx' })
  const { source, masks, regions, variants } = entry
  check(
    regions.every(
      ({ left, top, width, height }) =>
        [left, top, width, height].every(Number.isSafeInteger) &&
        left >= 0 &&
        top >= 0 &&
        width > 0 &&
        height > 0 &&
        left + width <= source.width &&
        top + height <= source.height,
    ),
    'a frozen review crop exceeds the native frame',
  )
  const hardware = await observeResourceHardware()
  const policy = resolveResourcePolicy(
    DEFAULT_RESOURCE_SETTINGS,
    {
      ram: hardware.ram,
      gpu: { status: 'unknown', reason: 'adapter-unverified' },
    },
    0,
  )
  const { asset, data, neutral, diagnostics, sourceIdentity } = await prepareSource(
    source,
    join(directory, 'source'),
    signal,
  )
  const { width, height } = asset
  const assetGeometry = asset.hdr.maskGeometry
  const baseline = { ...neutralAdjustments, maskGeometry: assetGeometry }
  const adjustment = (sign, contrast = 0) => ({
    ...baseline,
    localMasks: [rootMask(masks[sign], contrast)],
  })
  const covered = {}
  const coverageReport = {}
  let coverageBytes = 0
  for (const sign of ['positive', 'negative']) {
    const { data: coverage, ...details } = await renderCoverage(
      adjustment(sign),
      width,
      height,
      {
        policy,
        reservation: {
          ramBytes: data.byteLength + neutral.byteLength + coverageBytes,
          vramBytes: 0,
        },
      },
      signal,
    )
    covered[sign] = coverage
    coverageBytes += coverage.byteLength
    coverageReport[sign] = { ...details, ...validateCoverage(coverage, width, regions, sign) }
  }
  const activeAdmission = {
    policy,
    reservation: { ramBytes: neutral.byteLength + coverageBytes, vramBytes: 0 },
  }
  const report = {
    status: 'running',
    manifest: { path: frozenPath, sha256: frozenHash },
    source: {
      ...source,
      sourceIdentity,
      preparedPath: asset.path,
      diagnostics,
      runtime: process.version,
    },
    hardware,
    admission: activeAdmission,
    coverage: coverageReport,
    variants: [],
  }
  const save = () => writeJson(join(directory, 'photo.json'), report)
  const saveProof = async (kind, amount, pixels, metrics = {}) => {
    const proofName = kind === 'neutral' ? kind : label(kind, amount)
    const proofs = await photoProofs(join(directory, proofName), pixels, width, height, regions)
    const result = {
      kind,
      amount,
      ...(kind === 'neutral' ? {} : { mask: signOf(amount) }),
      proofSha256: digest(pixels),
      ...metrics,
      ...proofs,
    }
    report.variants.push(result)
    await save()
    return result
  }
  try {
    const neutralProof = await saveProof('neutral', 0, neutral)
    check(
      neutralProof.overviewSha256 === source.neutralOverviewSha256,
      'neutral viewing proof changed since crop selection',
    )
    for (const amount of variants.contrast) {
      const sign = signOf(amount)
      const rendered = await productionSdr(
        data,
        asset,
        adjustment(sign, amount),
        activeAdmission,
        signal,
      )
      const metrics = compareProof(neutral, rendered.data, covered[sign])
      check(
        metrics.changedInCoverage > 0,
        `masked Contrast ${amount} did not change covered output`,
      )
      await saveProof('contrast', amount, rendered.data, { ...metrics, adapter: rendered.adapter })
    }
    const gpu = await createGpu()
    try {
      const prepared = await gpu.prepare(
        { data, width, height, primaries: 'rec2020', admission: activeAdmission },
        signal,
      )
      try {
        report.preparation = {
          ...prepared.diagnostics,
          airlight: prepared.airlight,
        }
        await save()
        const neutralCoverage = covered.positive
        inspectCandidate(
          data,
          await prepared.apply({ amount: 0, coverage: neutralCoverage }, signal),
          neutralCoverage,
          0,
        )
        for (const amount of variants.dehaze) {
          const coverage = covered[signOf(amount)]
          const started = performance.now()
          const candidate = await prepared.apply({ amount, coverage }, signal)
          const applyMs = performance.now() - started
          const working = inspectCandidate(data, candidate, coverage, amount)
          const rendered = await productionSdr(candidate, asset, baseline, activeAdmission, signal)
          const metrics = compareProof(neutral, rendered.data, coverage)
          check(
            metrics.changedOutside === 0 && metrics.changedInCoverage > 0,
            `Dehaze ${amount} failed protected/changed proof pixel gates`,
          )
          await saveProof('dehaze', amount, rendered.data, {
            ...working,
            ...metrics,
            adapter: rendered.adapter,
            applyMs,
          })
        }
      } finally {
        await prepared.close()
      }
    } finally {
      await gpu.close()
    }
    await verifyTracked(source.path, source.sha256, source.bytes)
    check(
      digest(await readFile(frozenPath)) === frozenHash,
      'the photo manifest changed during execution',
    )
    report.status = 'ready-for-photographic-review'
  } catch (error) {
    report.status = 'failed'
    report.error = String(error.stack ?? error)
    throw error
  } finally {
    await save()
  }
  return report
}
