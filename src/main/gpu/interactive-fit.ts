import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { neutralAdjustments, srgbTransform } from '../../shared/adjustments'
import { cropGeometry, mapCropAffine, type CropAffine, type CropGeometry } from '../../shared/crop'
import { detailFrameMemoryPlan } from '../../shared/detail-resources'
import { fitViewportBytes } from '../../shared/edited-view'
import { hdrAdjustmentMatrix, hdrWhiteBalance } from '../../shared/hdr'
import {
  HDR_FIRST_SURFACE_VERSION,
  hdrFirstSurfaceImage,
  hdrFirstSurfaceMipLevel,
  hdrFirstSurfaceOrientation,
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
import { activeNativeMaskEdges } from '../mask-edges/native'
import { mapMaskCoverage, maskCoverageNodes } from '../../shared/masks-gpu'
import { verifiedMaskBaseBytes } from '../mask-store'
import type { HdrPreparationTimings, HdrRawPreparation } from '../preview-types'
import { detailWorkingFrame } from '../processing/detail-frame'
import { displayEditedMip } from './hdr-first-surface'
import { createOrderedPointGpu } from './masked-texture-point.mjs'
import type { FirstSurfaceBorrow } from './raw-renderer'
import { createSpatialDetailGpu } from './spatial-detail'

// Average native samples on the same aligned power-of-two grid as the HDR mip
// chain. Crop is defined in oriented pixel edges; the loan precedes decoder flip.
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
  borrow: FirstSurfaceBorrow,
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
    device.queue.writeBuffer(input, 0, params)
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: borrow.texture.createView() },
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

/** A transient display pass, not an alternative source or a lower-quality retry.
 * The native pipeline resumes with the unmodified corrected RAW texture. */
export async function renderInteractiveFit(
  borrow: FirstSurfaceBorrow,
  options: ProcessingOptions,
  native: MaskGeometry,
  preparation: HdrRawPreparation,
  signal: AbortSignal,
  timings: HdrPreparationTimings,
) {
  signal.throwIfAborted()
  const fit = options.interactiveFit
  if (!fit || !options.workingOnly || options.depthBlur || options.retouch?.length) return
  const { device } = borrow
  const { policy, rendererReservation } = preparation
  const crop = cropGeometry(hdrFirstSurfaceImage(borrow, borrow.flip), fit.crop)
  const level = hdrFirstSurfaceMipLevel(crop, fit.viewport)
  const width = crop.width >> level,
    height = crop.height >> level
  const plane = width * height * 16
  if (level < 1 || level > 4 || width < 16 || height < 16 || plane > 32 * 1024 ** 2) return
  const step = 2 ** level
  const geometry = fitMaskGeometry(native, crop, level)
  const adjustments = options.adjustments ?? neutralAdjustments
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
  const size = fitViewportBytes(fit)
  // Full RAW loan plus reduced readback, Detail, point/Texture copies, mask
  // metadata/codec workspace and the eventual viewport transfer. Sub-stages
  // additionally enforce their own frozen allocations against this reservation.
  const ram =
    borrow.baseEstimatedRamBytes +
    plane * 8 +
    size * 4 +
    Buffer.byteLength(JSON.stringify(roots)) * 4 +
    128 * 1024 ** 2
  const vram = borrow.baseEstimatedGpuBytes + plane * 2 + 48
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
  if (!detailFrameMemoryPlan({ width, height }, admission, true, plane).gpuAccepted) return
  const scopes = ['out-of-memory', 'internal', 'validation'] as const
  for (const filter of scopes) device.pushErrorScope(filter)
  let texture: GPUTexture | undefined
  let result: Awaited<ReturnType<typeof displayEditedMip>>
  let error: GPUError | undefined
  try {
    const start = performance.now()
    const sample = await sampleCrop(borrow, crop, level, signal)
    const sampled = performance.now()
    timings.workerFitSampleMs = sampled - start
    const detail = await detailWorkingFrame(
      sample,
      {
        noiseReduction: fit.noiseReduction,
        detailSharpening: {
          ...fit.detailSharpening,
          radius: Math.max(0.5, Math.round((fit.detailSharpening.radius * 10) / step) / 10),
        },
        primaries: 'rec2020',
        backend: 'gpu',
        admission,
      },
      signal,
      () => createSpatialDetailGpu(() => ({ mergeDevice: async () => borrow, close: () => {} })),
    )
    const filtered = performance.now()
    timings.workerFitDetailMs = filtered - sampled
    const whiteBalance = hdrWhiteBalance(options.metadata.whiteBalance)
    let data = detail.frame.data
    if (roots.length) {
      const localMasks = await fitMasks(roots, native, geometry, step, signal)
      const edges = activeNativeMaskEdges({ localMasks })
      if (
        edges.length &&
        !maskEdgeMemoryPlan(geometry.canonicalWidth, geometry.canonicalHeight, edges, admission)
          .accepted
      )
        return
      const point = await createOrderedPointGpu(borrow)
      try {
        const job = {
          width,
          height,
          data,
          domain: 'scene-linear' as const,
          admission,
          adjustments,
          maskParameters: { ...adjustments, localMasks, maskGeometry: geometry },
          whiteBalance: hdrAdjustmentMatrix(adjustments, whiteBalance) ?? undefined,
        }
        data = roots.some((m) => m.texture)
          ? await point.composeFit(job, level, signal)
          : (await point.legacy(job, signal)).data
      } finally {
        await point.close()
      }
    }
    const composed = performance.now()
    timings.workerFitMasksMs = composed - filtered
    signal.throwIfAborted()
    texture = device.createTexture({
      size: [width, height],
      format: 'rgba32float',
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    })
    device.queue.writeTexture({ texture }, data, { bytesPerRow: width * 16 }, [width, height])
    const image = { width: crop.width, height: crop.height }
    result = await displayEditedMip(
      {
        ...borrow,
        ...image,
        texture,
        flip: 0,
        baseEstimatedRamBytes: ram,
        baseEstimatedGpuBytes: vram,
      },
      {
        ...preparation,
        version: HDR_FIRST_SURFACE_VERSION,
        generation: 1,
        settingsRevision: options.revision,
        image,
        viewport: fit.viewport,
        dpr: fit.dpr,
        target: fit.target,
        view: { fit: true, x: 0, y: 0, scale: 1 },
        comparison: 'after',
        split: 0.5,
        hdrRanges: false,
        kernel: 'linear64',
        // Ordered composition already includes the global point pass and WB.
        parameters: roots.length ? neutralAdjustments : adjustments,
        whiteBalance: roots.length ? undefined : whiteBalance,
        sourceIdentity: { orientation: hdrFirstSurfaceOrientation(image, 0, level) },
      },
      signal,
    )
    timings.workerFitDisplayMs = performance.now() - composed
  } finally {
    texture?.destroy()
    const errors = await Promise.all(scopes.map(() => device.popErrorScope()))
    error = errors.find((e) => e !== null)
  }
  if (error) throw new Error(error.message)
  return result
}
