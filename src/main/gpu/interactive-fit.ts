import { createHash, randomUUID } from 'node:crypto'
import { lstat, open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import {
  neutralAdjustments,
  srgbTransform,
  type AdjustmentParameters,
} from '../../shared/adjustments'
import {
  cropGeometry,
  identityCrop,
  mapCropAffine,
  type CropAffine,
  type CropGeometry,
} from '../../shared/crop'
import { detailFrameMemoryPlan, type DetailAdmission } from '../../shared/detail-resources'
import { fitBacking, type FitDisplay, type FitViewport } from '../../shared/edited-view'
import { hdrAdjustmentMatrix, hdrWhiteBalance, type HdrWorkingAsset } from '../../shared/hdr'
import {
  HDR_FIRST_SURFACE_VERSION,
  hdrFirstSurfaceImage,
  hdrFirstSurfaceMipLevel,
} from '../../shared/hdr-first-surface'
import type { ProcessingOptions } from '../../shared/lens'
import type { MaskGeometry } from '../../shared/mask-geometry'
import {
  hasMaskAdjustments,
  validateMaskGradient,
  type MaskBaseContent,
  type ResolvedMask,
} from '../../shared/masks'
import { maskEdgeMemoryPlan } from '../../shared/mask-edges'
import { activeNativeMaskEdges, prepareNativeMaskEdges } from '../mask-edges/native'
import { mapMaskCoverage, maskCoverageNodes } from '../../shared/masks-gpu'
import { verifiedMaskBaseBytes } from '../mask-store'
import { validateWorkingAsset, type WorkingAsset } from '../working-assets'
import { FIT_EDIT_POLICY, FIT_REDISPLAY_RESERVE } from '../preview-types'
import { prepareHdrPipelines } from '../../renderer/src/preview/hdr-pipelines'
import type {
  HdrFirstSurfaceProgress,
  HdrPreparationTimings,
  HdrRawPreparation,
} from '../preview-types'
import { detailWorkingFrame } from '../processing/detail-frame'
import type { DetailPreviewJob } from '../processing/detail-preview'
import type { MaskFitSession, MaskStackPreparationJob } from '../processing/mask-stack-preparation'
import { displayEditedMip } from './hdr-first-surface'
import {
  createOrderedPointGpu,
  warmPointPrograms,
  type PointPrograms,
} from './masked-texture-point.mjs'
import { type FirstSurfaceBorrow, RawGpuRenderer } from './raw-renderer'
import { createSpatialDetailGpu } from './spatial-detail'

/** CPU frames have already applied decoder orientation. The mask mapping
 * still refers to the original sensor orientation. */
export type FitSource =
  | FirstSurfaceBorrow
  | {
      readonly device: GPUDevice
      readonly adapter: string
      readonly width: number
      readonly height: number
      readonly flip: 0
      /** Defer reading a cached parent until the complete Fit pass is admitted. */
      readonly data: Float32Array<ArrayBuffer> | WorkingAsset
    }

// Average native samples on the same aligned power-of-two grid as the HDR mip
// chain. Crop uses oriented pixel edges; only the raw texture still needs the flip.
const reduce = `
struct Params { size:vec4u, matrix:vec4f, offset:vec4f }
@group(0) @binding(0) var source:texture_2d<f32>;
@group(0) @binding(1) var<uniform> p:Params;
@group(0) @binding(2) var<storage,read_write> output:array<vec4f>;
@compute @workgroup_size(8,8) fn fit(@builtin(global_invocation_id) id:vec3u) {
  if(any(id.xy>=p.size.xy)){return;}
  let step=p.size.z;let flip=p.size.w;
  let limit=vec2i(textureDimensions(source))-1;
  var sum=vec4f(0.);
  for(var y=0u;y<step;y++){
    for(var x=0u;x<step;x++){
      let out=vec2f(id.xy*step+vec2u(x,y))+.5;
      var at=vec2i(floor(vec2f(dot(p.matrix.xy,out),dot(p.matrix.zw,out))+p.offset.xy));
      if((flip&4u)!=0u){at=at.yx;}
      if((flip&1u)!=0u){at.x=limit.x-at.x;}
      if((flip&2u)!=0u){at.y=limit.y-at.y;}
      let v=textureLoad(source,clamp(at,vec2i(0),limit),0);
      sum+=vec4f(v.rgb*v.a,v.a);
    }
  }
  output[id.y*p.size.x+id.x]=vec4f(sum.rgb/max(sum.a,1e-20),sum.a/f32(step*step));
}`

async function sampleCrop(
  borrow: FitSource,
  crop: CropGeometry,
  level: number,
  signal: AbortSignal,
) {
  const { device } = borrow
  const width = crop.width >> level,
    height = crop.height >> level
  const size = width * height * 16
  const params = new ArrayBuffer(48)
  new Uint32Array(params).set([width, height, 2 ** level, borrow.flip])
  new Float32Array(params).set(crop.outputToSource, 4)
  const buffers: GPUBuffer[] = []
  let uploaded: GPUTexture | undefined
  function buffer(size: number, usage: GPUBufferUsageFlags) {
    const b = device.createBuffer({ size, usage })
    buffers.push(b)
    return b
  }
  try {
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code: reduce }), entryPoint: 'fit' },
    })
    const input = buffer(params.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
    const result = buffer(size, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC)
    const read = buffer(size, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ)
    let source: GPUTexture
    if ('data' in borrow) {
      let data: Float32Array<ArrayBuffer>
      if (borrow.data instanceof Float32Array) data = borrow.data
      else {
        data = new Float32Array(borrow.width * borrow.height * 4)
        await validateWorkingAsset(borrow.data, signal, new Uint8Array(data.buffer))
        signal.throwIfAborted()
      }
      uploaded = device.createTexture({
        size: [borrow.width, borrow.height],
        format: 'rgba32float',
        usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
      })
      device.queue.writeTexture({ texture: uploaded }, data, { bytesPerRow: borrow.width * 16 }, [
        borrow.width,
        borrow.height,
      ])
      source = uploaded
    } else source = borrow.texture
    device.queue.writeBuffer(input, 0, params)
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: source.createView() },
          { binding: 1, resource: { buffer: input } },
          { binding: 2, resource: { buffer: result } },
        ],
      }),
    )
    pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8))
    pass.end()
    encoder.copyBufferToBuffer(result, 0, read, 0, size)
    device.queue.submit([encoder.finish()])
    await read.mapAsync(GPUMapMode.READ)
    signal.throwIfAborted()
    return {
      width,
      height,
      data: new Float32Array(read.getMappedRange().slice(0)),
      transform: srgbTransform,
    }
  } finally {
    uploaded?.destroy()
    for (const b of buffers) b.destroy()
  }
}

/** Project only the disposable coverage grid. The original edit descriptors,
 * edge cache, stroke heads and native geometry remain untouched. */
export function fitMaskGeometry(
  native: MaskGeometry,
  crop: CropGeometry,
  level: number,
): MaskGeometry {
  const step = 2 ** level
  const c = native.correction
  const width = Math.round((c?.width ?? native.sourceWidth) / step)
  const height = Math.round((c?.height ?? native.sourceHeight) / step)
  const left = Math.round((c?.left ?? 0) / step)
  const top = Math.round((c?.top ?? 0) / step)
  const sourceWidth = width + 2 * left,
    sourceHeight = height + 2 * top
  const oriented = hdrFirstSurfaceImage({ width, height }, native.flip)
  const sx = oriented.width / crop.source.width,
    sy = oriented.height / crop.source.height
  const [a, b, d, e, x, y] = crop.outputToSource
  const [ia, ib, id, ie, ix, iy] = crop.sourceToOutput
  const outputToSource: CropAffine = [
    a * step * sx,
    b * step * sx,
    d * step * sy,
    e * step * sy,
    x * sx,
    y * sy,
  ]
  const w = crop.width >> level,
    h = crop.height >> level
  const corner = (x: number, y: number) => mapCropAffine(outputToSource, { x, y })
  return {
    version: 1,
    flip: native.flip,
    sourceWidth,
    sourceHeight,
    canonicalWidth: native.flip & 4 ? sourceHeight : sourceWidth,
    canonicalHeight: native.flip & 4 ? sourceWidth : sourceHeight,
    correction: c && { ...c, width, height, left, top },
    crop: {
      identity: false,
      pixelAligned: false,
      source: oriented,
      width: w,
      height: h,
      outputToSource,
      sourceToOutput: [
        ia / sx / step,
        ib / sy / step,
        id / sx / step,
        ie / sy / step,
        ix / step,
        iy / step,
      ],
      corners: [corner(0, 0), corner(w, 0), corner(w, h), corner(0, h)],
    },
  }
}

async function fitMasks(
  masks: readonly ResolvedMask[],
  native: MaskGeometry,
  geometry: MaskGeometry,
  step: number,
  signal: AbortSignal,
) {
  const bases = new Map<string, MaskBaseContent>()
  const width = geometry.canonicalWidth,
    height = geometry.canonicalHeight
  for (const mask of masks) {
    for (const { base } of maskCoverageNodes(mask, true)) {
      if (!base || bases.has(base.hash)) continue
      signal.throwIfAborted()
      if (base.width !== native.canonicalWidth || base.height !== native.canonicalHeight)
        throw new Error('Generated mask does not match the RAW source.')
      const png = await sharp(verifiedMaskBaseBytes(base), {
        limitInputPixels: base.width * base.height,
      })
        .resize(width, height, { fit: 'fill', kernel: 'linear' })
        .toColourspace('b-w')
        .png({ compressionLevel: 1 })
        .toBuffer()
      bases.set(base.hash, {
        version: 1,
        width,
        height,
        hash: createHash('sha256').update(png).digest('hex'),
        pngBase64: png.toString('base64'),
      })
    }
  }
  return masks.map((root) =>
    mapMaskCoverage(root, (node) => ({
      ...node,
      ...(node.base ? { base: bases.get(node.base.hash)! } : {}),
      edge: {
        featherPx: Math.round((node.edge.featherPx * 2) / step) / 2,
        shiftPx: Math.sign(node.edge.shiftPx) * Math.round(Math.abs(node.edge.shiftPx) / step),
      },
    })),
  )
}

/** Pick the grid before allocating. A large window can put the ordinary Fit
 * mip above the 32 MiB spatial-plane ceiling even for a modest crop. Only
 * the transient display pass may use the next coarser level in that case. */
export function interactiveFitLevel(
  image: { width: number; height: number },
  viewport: { width: number; height: number },
) {
  let level = hdrFirstSurfaceMipLevel(image, viewport)
  if (!level) return
  // A live lease can outlast the initial viewport. Start at the finest
  // reduced grid the same plane budget admits, not a thumbnail-sized mip
  // that cannot cover a later enlarged Fit.
  if (process.platform === 'darwin' && allowRedisplay) level = 1
  for (; level <= 4; level++) {
    const width = image.width >> level,
      height = image.height >> level
    if (width < 16 || height < 16) return
    if (width * height * 16 <= 32 * 1024 ** 2) return level
  }
}

type DisplayJob = Parameters<typeof displayEditedMip>[1]
type SourceReady = (lease: string) => Promise<void>
type FitResult = Pick<
  NonNullable<Awaited<ReturnType<typeof displayEditedMip>>>,
  'bytes' | 'sha256' | 'histogram'
> & {
  lease?: string
  editable?: boolean
}
interface FitLayers {
  data: Float32Array<ArrayBuffer>
  parameters: AdjustmentParameters
  whiteBalance: HdrWorkingAsset['whiteBalance']
  ordered: boolean
  edges?: MaskFitSession['edges']
}

interface FitLease {
  id: string
  gpuLimit: number
  job: DisplayJob
  device: GPUDevice
  texture: GPUTexture
  layers?: FitLayers
  controller: AbortController
  editor?: ReturnType<typeof createEditor>
  conversion?: Promise<HdrFirstSurfaceProgress | undefined>
}

// Keep draft submissions off the native Detail queue. Compiled point
// programs and reference pipelines are already cached by device.
function createEditor(programs?: PointPrograms) {
  const renderer = new RawGpuRenderer()
  const start = performance.now()
  const ready = renderer.mergeDevice().then(async (gpu) => {
    const initialized = performance.now()
    if (programs)
      await Promise.all([
        prepareHdrPipelines(gpu.device, { interactive: false }).pipelines,
        warmPointPrograms(gpu.device, programs),
      ])
    return {
      ...gpu,
      initializeMs: initialized - start,
      prewarmMs: programs ? performance.now() - initialized : 0,
    }
  })
  // An unused warm-up can fail before the first edit. Later consumers
  // must still observe the rejection, not silently choose another device.
  void ready.catch(() => renderer.close())
  return {
    renderer,
    ready,
    texture: undefined as GPUTexture | undefined,
    point: undefined as Awaited<ReturnType<typeof createOrderedPointGpu>> | undefined,
  }
}

// The lease holds only reduced data, never the full source or RAW loan.
let retained: FitLease | undefined

let fitDrain = Promise.resolve()
export function releaseFit(id?: string) {
  // Main owns the idle deadline and knows whether a gesture is still
  // active. Disconnect, replacement and cancellation still drain here.
  if (!retained || (id && id !== retained.id)) return fitDrain
  const owner = retained
  retained = undefined
  owner.controller.abort()
  fitDrain = Promise.allSettled([
    owner.device.queue.onSubmittedWorkDone(),
    owner.conversion,
    owner.editor?.ready,
  ]).then(async () => {
    owner.texture.destroy()
    owner.editor?.texture?.destroy()
    await owner.editor?.point?.close()
    owner.editor?.renderer.close()
  })
  return fitDrain
}

// Only the long-lived preview worker accepts retarget messages. Direct
// callers (including export and tests) must not retain any extra texture.
let allowRedisplay = false
export function enableFitRedisplay() {
  allowRedisplay = true
}

export async function redisplayFit(id: string, fit: FitDisplay, output?: string) {
  const owner = retained
  if (!owner || owner.id !== id || owner.conversion) return
  const conversion = convertFit(owner, fit, output)
  owner.conversion = conversion
  try {
    return await conversion
  } finally {
    owner.conversion = undefined
  }
}

async function convertFit(owner: FitLease, fit: FitDisplay, output?: string) {
  const backing = fitBacking(fit)
  if (!backing) return
  const {
    job,
    texture,
    device,
    controller: { signal },
  } = owner
  const { width, height } = texture
  const pitch = Math.ceil((width * 16) / 256) * 256
  const size = pitch * height
  const { edit } = fit
  const layers = owner.layers
  if (edit && (!layers || edit.revision !== job.settingsRevision)) return
  const policy = {
    ...job.policy,
    ram: { ...job.policy.ram, effectiveBytes: FIT_REDISPLAY_RESERVE.ramBytes },
    vram: { ...job.policy.vram, effectiveBytes: owner.gpuLimit },
  }
  // The filtered input, retained texture, padded staging, point scratch
  // and transfer all fit inside the previously charged redisplay reserve.
  const baseEstimatedRamBytes =
    size * 2 +
    (layers ? layers.data.byteLength + 16 * 1024 ** 2 : 0) +
    (layers?.edges ? 128 * 1024 ** 2 : 0)
  const baseEstimatedGpuBytes = size * 3
  const start = performance.now()
  const reusable = FIT_EDIT_POLICY.reuse && !!owner.layers
  const reused = !!owner.editor?.texture
  const editor = reusable ? (owner.editor ??= createEditor()) : createEditor()
  const { renderer } = editor
  const timings: Record<string, number> = {}
  let queue: GPUQueue | undefined
  let staging: GPUBuffer | undefined
  let uploaded: GPUTexture | undefined
  try {
    const next = await editor.ready
    const ready = performance.now()
    timings.deviceWaitMs = ready - start
    timings.initializeMs = reused ? 0 : next.initializeMs
    timings.prewarmMs = reused ? 0 : next.prewarmMs
    timings.reused = Number(reused)
    queue = next.device.queue
    signal.throwIfAborted()
    if (renderer.failure) throw new Error(renderer.failure)
    const masked = !!(edit && layers?.ordered)
    if (!masked && editor.point) {
      // Retargeting can need another full staging allocation. Release
      // optional edit resources before borrowing the display-only path.
      await editor.point.close()
      editor.point = undefined
      signal.throwIfAborted()
    }
    uploaded = editor.texture ??= next.device.createTexture({
      size: [width, height],
      format: 'rgba32float',
      usage:
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.TEXTURE_BINDING,
    })
    let parameters = job.parameters
    if (edit && layers) {
      const adjustments = {
        ...layers.parameters,
        exposureEv: edit.exposureEv,
        whiteBalance: edit.whiteBalance,
      }
      if (masked) {
        const keep = reusable && FIT_EDIT_POLICY.maskReuse
        const point = keep
          ? (editor.point ??= await createOrderedPointGpu(next))
          : await createOrderedPointGpu(next)
        let success = false
        try {
          await point.composeFit(
            {
              width,
              height,
              data: layers.data,
              edgeCache: layers.edges,
              adjustments,
              // Only EV and WB vary on this lease. Never snapshot mutable
              // globals into its geometry, texture order or atlas identity.
              maskParameters: layers.parameters,
              retainFitAtlas: keep && FIT_EDIT_POLICY.atlas,
              groupFitRoots: FIT_EDIT_POLICY.grouped,
              domain: 'scene-linear',
              timings: FIT_EDIT_POLICY.diagnostics ? timings : undefined,
              admission: {
                policy,
                reservation: { ramBytes: baseEstimatedRamBytes, vramBytes: baseEstimatedGpuBytes },
              },
              whiteBalance: hdrAdjustmentMatrix(adjustments, layers.whiteBalance) ?? undefined,
            },
            job.sourceIdentity.interactiveFitLevel,
            signal,
            uploaded,
          )
          success = true
        } finally {
          // Retain at most one packet and one atlas, inside the existing
          // redisplay reservation. A large stack can still draw uncached.
          const bytes = point.retainedFit
          if (
            !success ||
            !keep ||
            bytes.ramBytes > 16 * 1024 ** 2 ||
            bytes.vramBytes > 32 * 1024 ** 2
          ) {
            editor.point = undefined
            await point.close()
          }
        }
      } else {
        parameters = adjustments
        next.device.queue.writeTexture(
          { texture: uploaded },
          layers.data,
          { bytesPerRow: width * 16 },
          [width, height],
        )
      }
    } else {
      staging = device.createBuffer({
        size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      })
      const encoder = device.createCommandEncoder()
      encoder.copyTextureToBuffer({ texture }, { buffer: staging, bytesPerRow: pitch }, [
        width,
        height,
      ])
      device.queue.submit([encoder.finish()])
      await staging.mapAsync(GPUMapMode.READ)
      signal.throwIfAborted()
      next.device.queue.writeTexture(
        { texture: uploaded },
        new Uint8Array(staging.getMappedRange()),
        { bytesPerRow: pitch },
        [width, height],
      )
      staging.unmap()
    }
    timings.composeMs = performance.now() - ready
    const retainedMasks = editor.point?.retainedFit
    const maskRamBytes = retainedMasks?.ramBytes ?? 0
    const atlasBytes = retainedMasks?.vramBytes ?? 0
    if (FIT_EDIT_POLICY.diagnostics) Object.assign(timings, { maskRamBytes, atlasBytes })
    const result = await displayEditedMip(
      {
        device: next.device,
        texture: uploaded,
        ...job.image,
        flip: 0,
        baseEstimatedRamBytes: baseEstimatedRamBytes + maskRamBytes,
        baseEstimatedGpuBytes: baseEstimatedGpuBytes + atlasBytes,
      },
      {
        ...job,
        parameters,
        target: fit.target,
        viewport: fit.viewport,
        dpr: backing.density,
        policy,
        rendererReservation: { ramBytes: 0, vramBytes: 0 },
      },
      signal,
    )
    if (!result || renderer.failure || owner !== retained) return
    if (FIT_EDIT_POLICY.diagnostics)
      Object.assign(timings, result.timings, {
        displayRamBytes: result.peakBytes.ramBytes,
        displayGpuBytes: result.peakBytes.vramBytes,
      })
    const writing = performance.now()
    let update: HdrFirstSurfaceProgress | undefined
    if (output === undefined) {
      if (!edit || !FIT_EDIT_POLICY.memory) return
      const { bytes, sha256, histogram } = result
      if (
        bytes.byteLength !== backing.width * backing.height * 8 ||
        !(bytes.buffer instanceof ArrayBuffer)
      )
        return
      update = {
        status: 'interactive-fit',
        sha256,
        histogram,
        pixels: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      }
      timings.fileWriteMs = 0
    } else {
      await publishInteractiveFit(
        output,
        result,
        async (progress) => {
          update = progress
        },
        signal,
      )
      timings.fileWriteMs = performance.now() - writing
    }
    timings.workerMs = performance.now() - start
    return update?.status === 'interactive-fit' && FIT_EDIT_POLICY.diagnostics
      ? { ...update, timings }
      : update
  } finally {
    staging?.destroy()
    await queue?.onSubmittedWorkDone().catch(() => undefined)
    if (!reusable) {
      uploaded?.destroy()
      renderer.close()
    }
  }
}

export async function publishInteractiveFit(
  output: string,
  result: FitResult,
  report: (progress: HdrFirstSurfaceProgress) => Promise<void>,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const path = join(output, 'interactive-fit.rgba16')
  let owned
  try {
    const file = await open(path, 'wx')
    try {
      owned = await file.stat()
      await file.writeFile(result.bytes, { signal })
    } finally {
      await file.close()
    }
    signal.throwIfAborted()
  } catch (error) {
    // Never unlink the winner of an exclusive-create collision. The worker
    // owns this request directory, but only the file it actually created.
    if (result.lease) await releaseFit(result.lease)
    if (owned) {
      try {
        const current = await lstat(path)
        if (current.dev === owned.dev && current.ino === owned.ino) await rm(path)
      } catch (cleanup) {
        signal.throwIfAborted()
        if ((cleanup as NodeJS.ErrnoException).code !== 'ENOENT') throw cleanup
      }
    }
    signal.throwIfAborted()
    const code = (error as NodeJS.ErrnoException).code
    if (
      !code ||
      ![
        'EEXIST',
        'ENOSPC',
        'EDQUOT',
        'EACCES',
        'EPERM',
        'EROFS',
        'EFBIG',
        'EMFILE',
        'ENFILE',
      ].includes(code)
    )
      throw error
    await report({ status: 'declined', reason: `Optional Fit publication failed: ${code}` })
    signal.throwIfAborted()
    return
  }
  // A damaged result, lost device or failed consumer is not a storage miss.
  await report({
    status: 'interactive-fit',
    sha256: result.sha256,
    histogram: result.histogram,
    editable: result.editable,
    ...(result.lease ? { lease: result.lease } : {}),
  })
}

/** A transient display pass, not an alternative source or a lower-quality retry.
 * The native pipeline resumes with the unmodified pre-Detail parent. */
export async function renderInteractiveFit(
  borrow: FitSource,
  options: ProcessingOptions,
  native: MaskGeometry,
  preparation: HdrRawPreparation,
  signal: AbortSignal,
  timings: HdrPreparationTimings,
  sourceReady?: SourceReady,
) {
  signal.throwIfAborted()
  const fit = options.interactiveFit
  if (!fit || !options.workingOnly || options.retouch?.length) return
  // Never publish the corrected-but-unblurred RAW for an edit that requires depth.
  const postDepth = 'data' in borrow
  if (Boolean(options.depthBlur) !== postDepth) return
  return renderFit(borrow, native, preparation, signal, timings, {
    fit,
    revision: options.revision,
    adjustments: options.adjustments ?? neutralAdjustments,
    whiteBalance: hdrWhiteBalance(options.metadata.whiteBalance),
    spatial: fit,
    retainDisplay: !fit.background,
    sourceReady,
  })
}

/** A cached uncropped source is already oriented and includes saved Depth
 * Blur. Its strip-verified pixels still need the same Detail, crop and masks
 * as a fresh RAW. The ordinary native filter keeps its own streaming reader. */
export async function renderDetailFit(
  gpu: Pick<RawGpuRenderer, 'mergeDevice'>,
  job: DetailPreviewJob,
  signal: AbortSignal,
  sourceReady?: SourceReady,
) {
  const { asset, options } = job
  const { hdr, width, height } = asset
  const native = hdr?.maskGeometry ?? asset.maskGeometry
  const fit = options.interactiveFit
  if (
    !fit ||
    !job.workingOnly ||
    !hdr ||
    hdr.source.display ||
    !native ||
    native.crop ||
    !options.sourceSha256
  )
    return
  return renderFit(
    { ...(await gpu.mergeDevice()), data: asset, width, height, flip: 0 },
    native,
    {
      originalSha256: options.sourceSha256,
      parentWorkingKey: job.sourceIdentity,
      policy: job.policy,
      rendererReservation: job.reservation,
    },
    signal,
    {},
    {
      fit,
      spatial: fit,
      revision: options.revision,
      adjustments: options.adjustments ?? neutralAdjustments,
      whiteBalance: hdr.whiteBalance,
      sourceReady,
    },
  )
}

/** A prepared parent has already consumed Depth Blur, Detail and crop. Its
 * crop belongs only to mask registration, never to a second resampling. */
export async function renderMaskFit(
  gpu: Pick<RawGpuRenderer, 'mergeDevice'>,
  job: MaskStackPreparationJob,
  readParent: (() => Promise<Float32Array<ArrayBuffer>>) | undefined,
  admission: DetailAdmission,
  signal: AbortSignal,
  session?: MaskFitSession,
  retainDisplay = false,
  sourceReady?: SourceReady,
) {
  const { parent, interactiveFit: hint, adjustments } = job
  const { width, height, maskGeometry, hdr } = parent.asset
  if (!hint || !maskGeometry || !hdr || hdr.source.display || job.domain !== 'scene-linear') return
  signal.throwIfAborted()
  const level = interactiveFitLevel(parent.asset, hint.viewport.viewport)
  if (!level) return
  if (session) {
    // Display changes don't alter linear input. Neither do global edits or
    // mask toggles. All processing up to and including crop is parent-owned.
    const key = JSON.stringify([
      hint.originalSha256,
      parent.identity,
      parent.asset.sha256,
      width,
      height,
      level,
      maskGeometry,
    ])
    if (session.key !== key) {
      session.key = key
      session.pixels = undefined
      session.edges.clear()
    }
  }
  // The asset descriptor carries size and original geometry even on a hit.
  // The verified native bytes are lent only when there is no usable mip.
  // When there is no native composition to share the read, defer it until
  // renderFit has admitted the complete parent. sampleCrop authenticates it.
  const data = session?.pixels || !readParent ? parent.asset : await readParent()
  signal.throwIfAborted()
  return renderFit(
    { ...(await gpu.mergeDevice()), data, width, height, flip: 0 },
    maskGeometry,
    {
      originalSha256: hint.originalSha256,
      parentWorkingKey: parent.identity,
      policy: admission.policy,
      rendererReservation: admission.reservation,
    },
    signal,
    {},
    {
      fit: hint.viewport,
      revision: hint.revision,
      adjustments,
      whiteBalance: hdr.whiteBalance,
      session,
      primeOnly: hint.primeOnly,
      retainDisplay,
      sourceReady,
    },
  )
}

async function renderFit(
  borrow: FitSource,
  native: MaskGeometry,
  preparation: HdrRawPreparation,
  signal: AbortSignal,
  timings: HdrPreparationTimings,
  {
    fit,
    revision,
    adjustments,
    whiteBalance,
    spatial,
    session,
    primeOnly,
    retainDisplay = true,
    sourceReady,
  }: {
    fit: FitViewport
    revision: number
    adjustments: AdjustmentParameters
    whiteBalance: HdrWorkingAsset['whiteBalance']
    spatial?: ProcessingOptions['interactiveFit']
    session?: MaskFitSession
    primeOnly?: boolean
    retainDisplay?: boolean
    sourceReady?: SourceReady
  },
) {
  signal.throwIfAborted()
  const { device } = borrow
  const uploaded = 'data' in borrow
  if (
    uploaded &&
    (borrow.data.byteLength !== borrow.width * borrow.height * 16 ||
      Math.max(borrow.width, borrow.height) > device.limits.maxTextureDimension2D)
  )
    return
  const { policy, rendererReservation } = preparation
  const crop = cropGeometry(
    hdrFirstSurfaceImage(borrow, borrow.flip),
    spatial?.crop ?? identityCrop,
  )
  const level = interactiveFitLevel(crop, fit.viewport)
  if (level === undefined) return
  const width = crop.width >> level,
    height = crop.height >> level
  const plane = width * height * 16
  const step = 2 ** level
  const geometry = fitMaskGeometry(native, native.crop ?? crop, level)
  const roots = (adjustments.localMasks ?? []).filter((m) => m.enabled && hasMaskAdjustments(m))
  for (const root of roots) {
    for (const node of maskCoverageNodes(root, true)) {
      if (node.range || node.preparedCoverage || node.preparedRangeBase) return
      // A valid one-pixel native gradient may be smaller than one Fit pixel.
      // Decline the entire optional pass rather than dropping or moving the mask.
      if (node.gradient) {
        try {
          validateMaskGradient(node.gradient, geometry.canonicalWidth, geometry.canonicalHeight)
        } catch {
          return
        }
      }
    }
  }
  const backing = fitBacking(fit)
  if (!backing) return
  const size = backing.width * backing.height * 8
  // The RAW loan and the oriented frame upload are mutually exclusive. In the
  // latter case charge the owned frame and a staging copy before allocation.
  // An admitted session is already included in the caller's reservation.
  const sourceRam = session?.pixels
    ? 0
    : uploaded
      ? (borrow.data instanceof Float32Array
          ? borrow.data.buffer.byteLength
          : borrow.data.byteLength) + borrow.data.byteLength
      : borrow.baseEstimatedRamBytes
  const sourceGpu = session?.pixels
    ? 0
    : uploaded
      ? borrow.data.byteLength
      : borrow.baseEstimatedGpuBytes
  // Full parent plus reduced readback, Detail, point/Texture copies, mask
  // metadata/codec workspace and the eventual viewport transfer. Sub-stages
  // additionally enforce their own frozen allocations against this reservation.
  const ram =
    sourceRam +
    plane * 8 +
    size * 4 +
    Buffer.byteLength(JSON.stringify(roots)) * 4 +
    128 * 1024 ** 2
  const vram = sourceGpu + plane * 2 + 48
  const reservation = {
    ramBytes: rendererReservation.ramBytes + ram,
    vramBytes: rendererReservation.vramBytes + vram,
  }
  if (
    !size ||
    reservation.ramBytes + size * 8 > policy.ram.effectiveBytes ||
    reservation.vramBytes + size * 5 > policy.vram.effectiveBytes ||
    plane > device.limits.maxStorageBufferBindingSize ||
    plane > device.limits.maxBufferSize
  )
    return
  const admission = { policy, reservation }
  if (spatial && !detailFrameMemoryPlan({ width, height }, admission, true, plane).gpuAccepted)
    return
  // The projected edge cache is independent of Exposure and WB. Only
  // retain the already generated coverage when both the cold computation
  // and a later reconversion can afford its bounded encoded storage.
  const edgeCache: MaskFitSession['edges'] | undefined =
    session?.edges ??
    (process.platform === 'darwin' &&
    allowRedisplay &&
    retainDisplay &&
    roots.length &&
    reservation.ramBytes + FIT_REDISPLAY_RESERVE.ramBytes <= policy.ram.effectiveBytes &&
    size * 12 + plane * 3 + 160 * 1024 ** 2 <= FIT_REDISPLAY_RESERVE.ramBytes
      ? new Map()
      : undefined)
  const scopes = ['out-of-memory', 'internal', 'validation'] as const
  for (const filter of scopes) device.pushErrorScope(filter)
  let texture: GPUTexture | undefined
  let sampledInput: Float32Array<ArrayBuffer> | undefined
  let result: FitResult | undefined
  let displayJob: DisplayJob | undefined
  let layers: FitLayers | undefined
  let sourceLease: string | undefined
  // Warm during RAW/Detail work. When only the masks changed, even a
  // display cache hit can be immediately reversed. Keep the linear source
  // but defer creating a second device until an actual edit needs it.
  const programs: PointPrograms | undefined =
    spatial && retainDisplay && allowRedisplay && FIT_EDIT_POLICY.reuse && FIT_EDIT_POLICY.prewarm
      ? new Map()
      : undefined
  let error: GPUError | undefined
  try {
    const start = performance.now()
    const sample = session?.pixels
      ? { width, height, data: session.pixels, transform: srgbTransform }
      : await sampleCrop(borrow, crop, level, signal)
    sampledInput = sample.data
    const sampled = performance.now()
    timings.workerFitSampleMs = sampled - start
    const detail = spatial
      ? await detailWorkingFrame(
          sample,
          {
            noiseReduction: spatial.noiseReduction,
            detailSharpening: {
              ...spatial.detailSharpening,
              radius: Math.max(0.5, Math.round((spatial.detailSharpening.radius * 10) / step) / 10),
            },
            primaries: 'rec2020',
            backend: 'gpu',
            admission,
          },
          signal,
          () =>
            createSpatialDetailGpu(() => ({ mergeDevice: async () => borrow, close: () => {} })),
        )
      : undefined
    const filtered = performance.now()
    timings.workerFitDetailMs = filtered - sampled
    const data = detail?.frame.data ?? sample.data
    // The presence of saved descriptors doesn't imply a point pass. Keep
    // the same composition decision for the initial display and every draft.
    let projected: AdjustmentParameters = roots.length
      ? adjustments
      : { ...adjustments, localMasks: undefined }
    if (!primeOnly) {
      texture = device.createTexture({
        size: [width, height],
        format: 'rgba32float',
        usage:
          (roots.length ? GPUTextureUsage.STORAGE_BINDING : GPUTextureUsage.COPY_DST) |
          GPUTextureUsage.COPY_SRC |
          GPUTextureUsage.TEXTURE_BINDING,
      })
    }
    if (roots.length) {
      const localMasks = await fitMasks(roots, native, geometry, step, signal)
      const edges = activeNativeMaskEdges({ localMasks })
      if (
        edges.length &&
        !maskEdgeMemoryPlan(geometry.canonicalWidth, geometry.canonicalHeight, edges, admission)
          .accepted
      )
        return
      const maskParameters = { ...adjustments, localMasks, maskGeometry: geometry }
      projected = maskParameters
      if (primeOnly) {
        if (edges.length && session)
          await prepareNativeMaskEdges(
            device,
            maskParameters,
            geometry.canonicalWidth,
            geometry.canonicalHeight,
            Math.min(2 * 1024 ** 3, policy.vram.effectiveBytes - reservation.vramBytes),
            { signal, edgeAdmission: admission, cache: session.edges },
          )
      } else {
        const point = await createOrderedPointGpu(borrow, programs)
        try {
          const job = {
            width,
            height,
            data,
            domain: 'scene-linear' as const,
            admission,
            adjustments,
            maskParameters,
            edgeCache,
            whiteBalance: hdrAdjustmentMatrix(adjustments, whiteBalance) ?? undefined,
          }
          await point.composeFit(job, level, signal, texture!)
        } finally {
          await point.close()
        }
      }
    }
    const composed = performance.now()
    timings.workerFitMasksMs = composed - filtered
    signal.throwIfAborted()
    if (texture) {
      if (
        process.platform === 'darwin' &&
        allowRedisplay &&
        retainDisplay &&
        data.buffer.byteLength <= 32 * 1024 ** 2 &&
        Buffer.byteLength(JSON.stringify(projected)) * 4 <= 16 * 1024 ** 2
      )
        layers = {
          data,
          parameters: projected,
          whiteBalance,
          ordered: roots.length > 0,
          edges: edgeCache,
        }
      if (!roots.length)
        device.queue.writeTexture({ texture }, data, { bytesPerRow: width * 16 }, [width, height])
      const image = { width: crop.width, height: crop.height }
      displayJob = {
        originalSha256: preparation.originalSha256,
        parentWorkingKey: preparation.parentWorkingKey,
        policy,
        rendererReservation,
        version: HDR_FIRST_SURFACE_VERSION,
        generation: 1,
        settingsRevision: revision,
        image,
        viewport: fit.viewport,
        dpr: backing.density,
        target: fit.target,
        view: { fit: true, x: 0, y: 0, scale: 1 },
        comparison: 'after',
        split: 0.5,
        hdrRanges: false,
        kernel: 'linear64',
        // Ordered composition already includes the global point pass and WB.
        parameters: roots.length ? neutralAdjustments : projected,
        whiteBalance: roots.length ? undefined : whiteBalance,
        sourceIdentity: { interactiveFitLevel: level },
      }
      if (fit.displayed && sourceReady) {
        // The cached canvas and histogram are already visible. Keep the
        // reduced working texture for future monitor changes, but skip a
        // second display transform, readback, file and renderer upload.
        await device.queue.onSubmittedWorkDone()
      } else {
        result = await displayEditedMip(
          {
            device,
            ...image,
            texture,
            flip: 0,
            baseEstimatedRamBytes: ram,
            baseEstimatedGpuBytes: vram,
          },
          displayJob,
          signal,
        )
        timings.workerFitDisplayMs = performance.now() - composed
      }
    }
  } finally {
    const errors = await Promise.all(scopes.map(() => device.popErrorScope()))
    error = errors.find((e) => e !== null)
    // In a source-only reopen the upload, sample readback and point
    // scratch have already been destroyed behind the queue fence. The
    // one retained texture is covered by convertFit's three-plane reserve.
    // A borrowed RAW/Detail job can still own its full source.
    const reopened = uploaded && !spatial && fit.displayed && sourceReady
    const leaseGpu = reopened ? rendererReservation.vramBytes : reservation.vramBytes
    // On a source-only reopen the renderer still owns the native image.
    // Bound every later conversion (including its tile planner) to the
    // remaining space rather than requiring the entire optional allowance.
    const gpuLimit = reopened
      ? Math.min(FIT_REDISPLAY_RESERVE.vramBytes, policy.vram.effectiveBytes - leaseGpu)
      : FIT_REDISPLAY_RESERVE.vramBytes
    if (
      !error &&
      !signal.aborted &&
      allowRedisplay &&
      retainDisplay &&
      (result || (fit.displayed && layers && sourceReady)) &&
      displayJob &&
      texture &&
      reservation.ramBytes + FIT_REDISPLAY_RESERVE.ramBytes <= policy.ram.effectiveBytes &&
      gpuLimit >= Math.ceil((width * 16) / 256) * 256 * height * 3 &&
      leaseGpu + gpuLimit <= policy.vram.effectiveBytes
    ) {
      await releaseFit()
      if (signal.aborted) {
        texture.destroy()
        signal.throwIfAborted()
      }
      const id = randomUUID()
      retained = {
        id,
        gpuLimit,
        device,
        texture,
        job: displayJob,
        layers,
        editor: layers && programs ? createEditor(programs) : undefined,
        controller: new AbortController(),
      }
      if (result) {
        result.lease = id
        result.editable = !!layers
      } else sourceLease = id
    } else texture?.destroy()
  }
  if (error) throw new Error(error.message)
  signal.throwIfAborted()
  if (session) session.pixels = sampledInput
  if (sourceLease && sourceReady) {
    try {
      await sourceReady(sourceLease)
    } catch (error) {
      await releaseFit(sourceLease)
      throw error
    }
  }
  return result
}
