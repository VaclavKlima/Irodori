import { createHash } from 'node:crypto'
import { depthParameters } from '../../shared/depth-map'
import { depthBlurShader, depthMapShader } from '../../shared/depth-photo-wgsl'
import {
  identityMaskGeometry,
  maskOutputSize,
  validateMaskGeometry,
  type MaskGeometry,
} from '../../shared/mask-geometry'
import { activeDepth, validateDepthEdit, type DepthRender } from '../../shared/depth-blur'
import { type InspectionBounds } from '../../shared/inspection'
import type { CropAdmission } from '../../shared/crop-resources'
import { depthAllocation } from './resources'
import { RawGpuRenderer } from '../gpu/raw-renderer'

interface MapRegion {
  bounds: InspectionBounds
  width: number
  height: number
}
type LinearFrame = {
  width: number
  height: number
  data: Float32Array
  maskGeometry?: MaskGeometry
}
type Borrower = Pick<RawGpuRenderer, 'mergeDevice' | 'failure'>
// The worker serializes jobs. Device identity is also the loss/retry boundary;
// no buffers or bind groups are shared between dispatches.
const programs = new WeakMap<GPUDevice, Map<string, GPUComputePipeline>>()
async function dispatch(
  render: DepthRender,
  g: MaskGeometry,
  region: MapRegion,
  frame: LinearFrame | undefined,
  admission: CropAdmission,
  signal: AbortSignal,
  borrowed?: Borrower,
  timings?: Record<string, number>,
) {
  validateDepthEdit(render.edit)
  validateMaskGeometry(g)
  const b = render.edit.base
  if (g.canonicalWidth !== b.photoWidth || g.canonicalHeight !== b.photoHeight)
    throw new Error('The saved depth map belongs to a different source grid.')
  const words = Buffer.from(render.words, 'base64')
  if (
    words.length !== 2 * b.width * b.height ||
    createHash('sha256').update(words).digest('hex') !== b.hash
  )
    throw new Error('The generated depth pixels are damaged.')
  const { width, height, bounds } = region
  const params = depthParameters(render.edit, g, bounds.width / width, bounds.height / height)
  const halo = frame ? Math.ceil(params[26]) + 1 : 0,
    rows = Math.min(128, height),
    bandPixels = width * Math.min(height, rows + 2 * halo)
  const bandBytes =
    bandPixels * (frame ? 20 : 4) +
    width * rows * (frame ? 32 : 4) +
    params.byteLength +
    words.byteLength
  depthAllocation(admission, (frame ? 32 : 4) * width * height + bandBytes * 2, bandBytes)
  const standalone = borrowed ? undefined : new RawGpuRenderer()
  const owner = borrowed ?? standalone!
  const output = new Float32Array(width * height * (frame ? 4 : 1))
  try {
    const { device } = await owner.mergeDevice()
    let cache = programs.get(device)
    if (!cache) programs.set(device, (cache = new Map()))
    if (timings) {
      timings.workerDepthStandalone = Number(!!standalone)
      timings.workerDepthCompilations = 0
    }
    const pipeline = async (code: string, entryPoint: string) => {
      const current = cache.get(entryPoint)
      if (current) return current
      const program = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code, label: 'Depth Blur ' + entryPoint }),
          entryPoint,
        },
      })
      if (owner.failure) throw new Error(owner.failure)
      if (timings) timings.workerDepthCompilations++
      cache.set(entryPoint, program)
      return program
    }
    const map = await pipeline(depthMapShader, 'map'),
      blur = frame ? await pipeline(depthBlurShader(192), 'blur') : undefined
    const buffers: GPUBuffer[] = []
    const buffer = (size: number, usage: number) => {
      const n = Math.ceil(size / 4) * 4
      if (n > device.limits.maxStorageBufferBindingSize)
        throw new Error('Depth Blur exceeds this GPU buffer limit.')
      const v = device.createBuffer({ size: n, usage })
      buffers.push(v)
      return v
    }
    const storage = GPUBufferUsage.STORAGE,
      copy = GPUBufferUsage.COPY_DST
    let deviceError: GPUError | null = null
    device.pushErrorScope('validation')
    device.pushErrorScope('out-of-memory')
    try {
      const settings = buffer(params.byteLength, storage | copy),
        base = buffer(words.length, storage | copy)
      const packed = Buffer.alloc(Math.ceil(words.length / 4) * 4)
      words.copy(packed)
      device.queue.writeBuffer(settings, 0, params)
      device.queue.writeBuffer(base, 0, packed)
      const mapRegion = buffer(16, GPUBufferUsage.UNIFORM | copy),
        band = buffer(16, GPUBufferUsage.UNIFORM | copy)
      const depth = buffer(bandPixels * 4, storage | GPUBufferUsage.COPY_SRC)
      const source = frame ? buffer(bandPixels * 16, storage | copy) : undefined
      const result = frame ? buffer(width * rows * 16, storage | GPUBufferUsage.COPY_SRC) : depth
      const read = buffer(width * rows * (frame ? 16 : 4), GPUBufferUsage.MAP_READ | copy)
      const group = (op: GPUComputePipeline, items: GPUBuffer[]) =>
        device.createBindGroup({
          layout: op.getBindGroupLayout(0),
          entries: items.map((v, binding) => ({ binding, resource: { buffer: v } })),
        })
      const mg = group(map, [settings, base, depth, mapRegion]),
        bg = blur && source ? group(blur, [settings, source, depth, result, band]) : undefined
      for (let top = 0; top < height; top += rows) {
        signal.throwIfAborted()
        const count = Math.min(rows, height - top),
          start = Math.max(0, top - halo),
          end = Math.min(height, top + count + halo)
        device.queue.writeBuffer(
          mapRegion,
          0,
          new Float32Array([
            bounds.x,
            bounds.y + (start * bounds.height) / height,
            width,
            end - start,
          ]),
        )
        if (frame && source) {
          device.queue.writeBuffer(
            source,
            0,
            frame.data.subarray(start * width * 4, end * width * 4) as GPUAllowSharedBufferSource,
          )
          device.queue.writeBuffer(
            band,
            0,
            new Uint32Array([width, top - start, count, end - start]),
          )
        }
        const encoder = device.createCommandEncoder()
        const compute = (op: GPUComputePipeline, bindings: GPUBindGroup, h: number) => {
          const pass = encoder.beginComputePass()
          pass.setPipeline(op)
          pass.setBindGroup(0, bindings)
          pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(h / 8))
          pass.end()
        }
        compute(map, mg, end - start)
        if (blur && bg) compute(blur, bg, count)
        const bytes = width * count * (frame ? 16 : 4)
        encoder.copyBufferToBuffer(result, 0, read, 0, bytes)
        device.queue.submit([encoder.finish()])
        await read.mapAsync(GPUMapMode.READ, 0, bytes)
        output.set(new Float32Array(read.getMappedRange(0, bytes)), top * width * (frame ? 4 : 1))
        read.unmap()
        if (owner.failure) throw new Error(owner.failure)
      }
    } finally {
      const memory = await device.popErrorScope(),
        validation = await device.popErrorScope()
      for (const v of buffers) v.destroy()
      deviceError = memory ?? validation
    }
    if (deviceError) throw new Error(deviceError.message)
    signal.throwIfAborted()
    return output
  } finally {
    standalone?.close()
  }
}
/** Return a private output so an exclusive consumer can replace its input
 * without mutating it or copying the complete native frame back over it. */
export async function depthPixels<T extends Float32Array>(
  frame: LinearFrame & { data: T },
  render: DepthRender | undefined,
  admission?: CropAdmission,
  signal = new AbortController().signal,
  borrowed?: Borrower,
  timings?: Record<string, number>,
) {
  if (!activeDepth(render?.edit)) return frame.data
  const { width, height } = frame,
    geometry = frame.maskGeometry ?? identityMaskGeometry(width, height),
    size = maskOutputSize(geometry)
  if (
    size.width !== width ||
    size.height !== height ||
    frame.data.length !== 4 * width * height ||
    geometry.crop
  )
    throw new Error('Depth Blur requires the registered uncropped linear source.')
  return dispatch(
    render!,
    geometry,
    { width, height, bounds: { x: 0, y: 0, width, height } },
    frame,
    admission!,
    signal,
    borrowed,
    timings,
  )
}
export async function composeDepth(
  frame: LinearFrame,
  render: DepthRender | undefined,
  admission?: CropAdmission,
  signal = new AbortController().signal,
) {
  const out = await depthPixels(frame, render, admission, signal)
  if (out !== frame.data) frame.data.set(out)
}
export function renderDepthMap(
  render: DepthRender,
  g: MaskGeometry,
  region: MapRegion,
  admission: CropAdmission,
  signal = new AbortController().signal,
) {
  return dispatch(render, g, region, undefined, admission, signal)
}
