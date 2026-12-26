import { whiteBalanceMatrix, identityMatrix } from '../../shared/white-balance'
import { SRGB_TO_2020 } from '../../shared/hdr'
import {
  neutralAdjustments,
  type AdjustmentParameters,
  type WorkingFrame,
} from '../../shared/adjustments'
// AHD Lab conversion adapted from LibRaw 0.22.1 under CDDL-1.0. See third_party/libraw.
import { lensShader } from './lens-shader'
import type { CorrectionPlan } from '../processing/lens-correction'
import { ahdShader, ahdDisplayShader } from './ahd-shader'
import { creativeColorActive, prepareCreativeColor } from '../../shared/creative-color'
import { packCreativeColor, CREATIVE_COLOR_PARAMETER_BYTES } from '../../shared/creative-color-gpu'
import { displayCurve, displayTransform, type RawSource } from './raw-source'
import { frameByteLength } from '../../shared/preview-frame'
import { mergePrepareShader } from './merge-prepare-shader'
import { mergePreparationParameters } from './merge-parameters'
import { sensorBlendParameters } from './sensor-blend'
import { copyHdrReadbackStrip, readbackRing } from './hdr-readback'
import { HDR_CACHE_MAX_TILES } from '../../renderer/src/preview/hdr-render-cache'
import {
  validateManagedImageBytes,
  type ResourcePolicySnapshot,
  type ManagedImageBytes,
} from '../../shared/resource-policy'

export interface GpuResourceAdmission {
  readonly policy: ResourcePolicySnapshot
  readonly rendererReservation: ManagedImageBytes
  readonly baseEstimatedRamBytes: number
}
export class GpuResourceBudgetError extends Error {
  constructor() {
    super('RAW preparation exceeds the frozen managed image budgets.')
    this.name = 'GpuResourceBudgetError'
  }
}

export const GPU_RENDER_ID = 'bayer-ahd-srgb-gpu-2'

// Keep the admission model tied to the actual normalized RAW allocations.
// The two float textures can overlap; the demosaic buffers, correction
// bindings and mapped readback ring cannot all be live at once.
const rawUniformBytes = 288
const histogramBytes = 3 * 8192 * 4
const lensUniformBytes = 80
const labCurveEntries = 65536
const floatPitch = (width: number) => Math.ceil((width * 16) / 256) * 256
function normalizedRawPeak(
  source: RawSource,
  correction: CorrectionPlan,
  stripePixels: number,
  captureOnly: boolean,
) {
  const linear = floatPitch(source.width) * source.height
  const bindings = rawUniformBytes + histogramBytes + 4 + 4
  const demosaic =
    linear +
    bindings +
    Math.ceil(source.pixels.byteLength / 4) * 4 +
    stripePixels * 80 +
    labCurveEntries * 4
  const pitch = floatPitch(correction.width)
  // The lens uniform and LUT survive until cleanup. The corrected-texture
  // fence precedes capture; the consumer admits its own retained resources
  // on top of this peak and the renderer's frozen reservation.
  const corrected =
    linear + pitch * correction.height + lensUniformBytes + correction.lut.byteLength
  const readback = captureOnly
    ? 0
    : pitch * Math.min(64, correction.height) * (correction.height > 64 ? 2 : 1)
  return Math.max(demosaic, corrected + Math.max(bindings, readback))
}

export interface GpuFrame {
  mergeReduced?: Float32Array
  gpuBytes?: number
  hdrPrepared?: boolean
  working?: WorkingFrame
  data: Buffer
  width: number
  height: number
  adapter: string
  timings: Record<string, number> & {
    /** Children of displayReadbackMs, observed on this worker's performance clock. */
    hdrReadbackMapMs?: number
    hdrOrientationCopyMs?: number
  }
}
export interface GpuMergePreparation {
  gains: number[]
  reviewWidth: number
  reviewHeight: number
  checkpoint: () => Promise<void>
  /** Simultaneously live camera-evidence buffers share the renderer's allocation bound. */
  reservedBytes?: number
  /** Internal admitted logical ownership, including attempts that later recover on CPU. */
  observeGpuBytes?: (bytes: number) => void
  // The buffer is borrowed until the returned promise settles; retained data must be copied.
  strip: (top: number, bytes: Buffer) => Promise<void>
}
export interface GpuCameraConsumer {
  reservedBytes: number
  checkpoint: () => Promise<void>
  consume: (linear: GPUTexture, device: GPUDevice) => Promise<void>
}

/** The corrected texture is borrowed until capture settles; never destroy it. */
export interface FirstSurfaceBorrow {
  readonly device: GPUDevice
  readonly texture: GPUTexture
  readonly width: number
  readonly height: number
  readonly flip: number
  readonly baseEstimatedGpuBytes: number
  readonly adapterTextureArrayLayers: number
  readonly baseEstimatedRamBytes: number
  readonly adapter: string
  readonly correctedFenceSinceRenderStartMs: number
  readonly correctedCheckedSinceRenderStartMs: number
}
export interface FirstSurfaceConsumer {
  readonly signal: AbortSignal
  readonly baseEstimatedRamBytes: number
  /** An off-screen Fit without Depth never consumes a full-size CPU plane. */
  readonly captureOnly?: boolean
  readonly capture: (borrow: FirstSurfaceBorrow) => Promise<void>
}
function firstSurfaceErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) return String(error.message)
  return String(error)
}
/** An optional surface consumer failed or was cancelled; the GPU is still usable. */
export class FirstSurfaceConsumerError extends Error {
  constructor(cause: unknown) {
    super(firstSurfaceErrorMessage(cause), { cause })
    this.name = 'FirstSurfaceConsumerError'
  }
}
/** A real validation, device, allocation or produced-pixel failure in GPU work. */
export class FirstSurfaceGpuError extends Error {
  constructor(cause: unknown) {
    super(firstSurfaceErrorMessage(cause), { cause })
    this.name = 'FirstSurfaceGpuError'
  }
}
export function isFirstSurfaceInterruption(error: unknown): error is FirstSurfaceConsumerError {
  return error instanceof FirstSurfaceConsumerError
}

/** Native Dawn only lives in the bundled Node worker, never Electron's address space. */
export class RawGpuRenderer {
  private gpu?: GPU
  private device?: GPUDevice
  private initializing?: Promise<GPUDevice>
  private deviceGeneration = 0
  private unavailable?: string
  private pipelines = new Map<string, GPUComputePipeline>()
  private creativeDisplay?: Promise<GPUComputePipeline>
  private linear?: GPUTexture
  private cameraSource?: RawSource
  private adapter = ''
  private adapterTextureArrayLayers = 0
  private histogram?: Uint32Array
  private correctedMode = false

  get failure(): string | undefined {
    return this.unavailable
  }

  private initialize(): Promise<GPUDevice> {
    if (this.initializing) return this.initializing
    const pending = this.initializeDevice()
      .catch((error) => {
        this.close()
        throw error
      })
      .finally(() => {
        if (this.initializing === pending) this.initializing = undefined
      })
    this.initializing = pending
    return pending
  }

  private async initializeDevice(): Promise<GPUDevice> {
    if (this.unavailable !== undefined) throw new Error(this.unavailable)
    if (this.device) return this.device
    const generation = this.deviceGeneration
    const current = () => {
      if (generation !== this.deviceGeneration) throw new Error('GPU initialization cancelled.')
    }
    const { create, globals } = await import('webgpu')
    current()
    Object.assign(globalThis, globals)
    this.gpu = create([])
    const adapter = await this.gpu.requestAdapter({ powerPreference: 'high-performance' })
    current()
    if (
      !adapter ||
      adapter.info.isFallbackAdapter ||
      /llvmpipe|swiftshader|software/i.test(adapter.info.device)
    )
      throw new Error('No hardware GPU adapter is available.')
    this.adapter = `${adapter.info.vendor} ${adapter.info.device} (${adapter.info.description})`
    const device = await adapter.requestDevice({
      requiredFeatures:
        process.env.IRODORI_MERGE_GPU_TIMESTAMPS === '1' && adapter.features.has('timestamp-query')
          ? ['timestamp-query']
          : [],
      requiredLimits: {
        maxTextureArrayLayers: Math.min(HDR_CACHE_MAX_TILES, adapter.limits.maxTextureArrayLayers),
        maxBufferSize: Math.min(1024 ** 3, adapter.limits.maxBufferSize),
        maxStorageBufferBindingSize: Math.min(
          1024 ** 3,
          adapter.limits.maxStorageBufferBindingSize,
        ),
      },
    })
    if (generation !== this.deviceGeneration) {
      device.destroy()
      throw new Error('GPU initialization cancelled.')
    }
    this.device = device
    this.adapterTextureArrayLayers = adapter.limits.maxTextureArrayLayers
    void device.lost.then((info) => {
      if (this.device !== device) return
      this.unavailable ||= `GPU device lost: ${info.message}`
      this.close()
    })
    return device
  }

  /** Device borrowers (Depth, proof, masks) don't need a demosaicer.
   * Publish a set only after every requested program has compiled. */
  private async prepareRaw(device: GPUDevice, display: boolean, correct: boolean) {
    const names = ['interpolateGreen', 'interpolateColor', 'buildHomogeneity', 'combine']
    if (display) names.push('display')
    if (correct) names.push('correct')
    const missing = names.filter((name) => !this.pipelines.has(name))
    if (!missing.length) return
    let ahd: GPUShaderModule | undefined
    const programs = await Promise.all(
      missing.map((entryPoint) => {
        const module =
          entryPoint === 'correct'
            ? device.createShaderModule({ code: lensShader, label: 'Irodori lens correction' })
            : (ahd ??= device.createShaderModule({ code: ahdShader, label: 'Irodori AHD' }))
        return device.createComputePipelineAsync({
          layout: 'auto',
          compute: { module, entryPoint },
          label: entryPoint,
        })
      }),
    )
    if (device !== this.device) throw new Error('GPU initialization cancelled.')
    missing.forEach((name, i) => this.pipelines.set(name, programs[i]))
  }

  async mergeDevice(): Promise<{ device: GPUDevice; adapter: string }> {
    const device = await this.initialize()
    return { device, adapter: this.adapter }
  }

  private creativeDisplayPipeline(device: GPUDevice): Promise<GPUComputePipeline> {
    if (this.creativeDisplay) return this.creativeDisplay
    const pending = Promise.resolve().then(async () => {
      const pipeline = await device.createComputePipelineAsync({
        label: 'Irodori legacy RAW creative display',
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code: ahdDisplayShader(true) }),
          entryPoint: 'display',
        },
      })
      if (this.device !== device) throw new Error('GPU creative display initialization cancelled.')
      return pipeline
    })
    this.creativeDisplay = pending
    void pending.catch(() => {
      if (this.creativeDisplay === pending) this.creativeDisplay = undefined
    })
    return pending
  }

  releaseFrame(): void {
    this.linear?.destroy()
    this.linear = undefined
    this.cameraSource = undefined
  }
  close(): void {
    this.deviceGeneration++
    this.releaseFrame()
    const device = this.device
    this.device = undefined
    this.adapterTextureArrayLayers = 0
    this.pipelines.clear()
    this.creativeDisplay = undefined
    device?.destroy()
    this.gpu = undefined
  }

  async render(
    source: RawSource,
    correction?: CorrectionPlan,
    inputAdjustments: AdjustmentParameters = neutralAdjustments,
    exportLinear = false,
    cameraOnly = false,
    merge?: GpuMergePreparation,
    consumer?: GpuCameraConsumer,
    firstSurface?: FirstSurfaceConsumer,
    admission?: GpuResourceAdmission,
  ): Promise<GpuFrame> {
    const adjustments = structuredClone(inputAdjustments),
      colour = prepareCreativeColor(adjustments),
      creative = !source.normalization && !consumer && !cameraOnly && creativeColorActive(colour),
      colourBytes = creative ? CREATIVE_COLOR_PARAMETER_BYTES : 0
    const checkFirstSurface = () => {
      if (firstSurface?.signal.aborted)
        throw new FirstSurfaceConsumerError(firstSurface.signal.reason)
    }
    checkFirstSurface()
    if (
      firstSurface &&
      (!Number.isSafeInteger(firstSurface.baseEstimatedRamBytes) ||
        firstSurface.baseEstimatedRamBytes < 0)
    )
      throw new FirstSurfaceConsumerError(
        new Error('Invalid first surface native RAM reservation.'),
      )
    const start = performance.now()
    const device = await this.initialize()
      .then(async (device) => {
        await this.prepareRaw(device, !source.normalization && !creative, !!correction)
        return device
      })
      .catch((error) => {
        this.unavailable ||=
          (error instanceof Error ? error.message : String(error)).trim() ||
          'GPU initialization failed.'
        this.close()
        throw error
      })
    checkFirstSurface()
    const timings: GpuFrame['timings'] = { initializeMs: performance.now() - start }
    let displayPipeline = this.pipelines.get('display')!
    if (creative) {
      const preparing = performance.now()
      displayPipeline = await this.creativeDisplayPipeline(device)
      checkFirstSurface()
      timings.creativeDisplayPrepareMs = performance.now() - preparing
    }
    const { width, height } = source
    const bytes = frameByteLength(width, height)
    const rows = consumer ? 128 : 256,
      stripePixels = width * (rows + 12)
    const mergeReservedBytes = merge?.reservedBytes ?? 0
    if (!Number.isSafeInteger(mergeReservedBytes) || mergeReservedBytes < 0)
      throw new Error('Invalid merge preparation GPU reservation.')
    const nativeMergeBytes =
      merge && correction && source.normalization?.sourceSaturation
        ? width * height * 20 +
          correction.width * correction.height * 16 +
          Math.ceil(source.pixels.byteLength / 4) * 4 +
          // The complete reduced readback is live beside the linear texture;
          // native image readback uses a separate, later 256-row staging buffer.
          Math.max(
            Math.ceil(((source.flip & 4 ? correction.height : correction.width) * 16) / 256) *
              256 *
              256,
            merge.reviewWidth * merge.reviewHeight * 32,
          ) +
          merge.reviewWidth * merge.reviewHeight * 32 +
          288 +
          144 +
          correction.lut.byteLength +
          mergeReservedBytes
        : 0
    const normalized =
      source.normalization && correction && exportLinear && !cameraOnly && !merge && !consumer
    const estimatedBytes = normalized
      ? normalizedRawPeak(source, correction, stripePixels, !!firstSurface?.captureOnly)
      : Math.max(
          (consumer
            ? bytes * 4 +
              source.pixels.byteLength +
              stripePixels * 80 +
              623072 +
              consumer.reservedBytes
            : Math.max(
                bytes * 6 + source.pixels.byteLength + stripePixels * 80,
                correction ? bytes * 9 + source.pixels.byteLength : 0,
                exportLinear ? bytes * 12 + height * 256 : 0,
              )) + mergeReservedBytes,
          nativeMergeBytes,
        ) + colourBytes
    if (
      !Number.isSafeInteger(estimatedBytes) ||
      estimatedBytes > 1024 ** 3 ||
      Math.max(bytes * 4, Math.ceil(source.pixels.byteLength / 4) * 4, stripePixels * 32) >
        device.limits.maxBufferSize ||
      Math.max(width, height, correction?.width ?? 0, correction?.height ?? 0) >
        device.limits.maxTextureDimension2D ||
      Math.max(
        bytes,
        Math.ceil(source.pixels.byteLength / 4) * 4,
        stripePixels * 32,
        labCurveEntries * 4,
        correction?.lut.byteLength ?? 0,
      ) > device.limits.maxStorageBufferBindingSize
    )
      throw new Error('This photo exceeds the GPU processing memory limit.')
    merge?.observeGpuBytes?.(estimatedBytes)
    if (admission) {
      validateManagedImageBytes(admission.rendererReservation)
      const ramBytes =
          admission.rendererReservation.ramBytes +
          admission.baseEstimatedRamBytes +
          colourBytes * 3,
        vramBytes = admission.rendererReservation.vramBytes + estimatedBytes
      if (
        !Number.isSafeInteger(ramBytes) ||
        ramBytes < 0 ||
        !Number.isSafeInteger(vramBytes) ||
        vramBytes < 0 ||
        ramBytes > admission.policy.ram.effectiveBytes ||
        vramBytes > admission.policy.vram.effectiveBytes
      )
        throw new GpuResourceBudgetError()
    }
    const reuse =
      this.cameraSource === source && !!this.linear && this.correctedMode === !!correction
    if (!reuse) this.releaseFrame()
    const resources: GPUBuffer[] = []
    let corrected: GPUTexture | undefined
    let openScopes = 0
    const pushScopes = () => {
      device.pushErrorScope('validation')
      device.pushErrorScope('out-of-memory')
      openScopes += 2
    }
    const popScopes = async () => {
      let failure: unknown
      while (openScopes) {
        openScopes--
        try {
          const error = await device.popErrorScope()
          if (error) failure ??= error
        } catch (error) {
          failure ??= error
        }
      }
      if (failure) throw new FirstSurfaceGpuError(failure)
    }
    const drain = async () => {
      // Includes queued writes and copies, not only explicit command submissions.
      try {
        await device.queue.onSubmittedWorkDone()
      } catch (error) {
        throw new FirstSurfaceGpuError(error)
      } finally {
        for (const resource of resources) if (resource.mapState === 'mapped') resource.unmap()
      }
    }
    const cleanup = async () => {
      // Cancellation/failure still owns every submitted write/read until its fence.
      try {
        await drain()
      } catch (error) {
        this.unavailable ||= firstSurfaceErrorMessage(error).trim() || 'GPU processing failed.'
        this.close()
        throw error
      } finally {
        corrected?.destroy()
        for (const resource of resources) resource.destroy()
      }
    }
    const makeBuffer = (size: number, usage: number, data?: ArrayBufferView<ArrayBuffer>) => {
      const buffer = device.createBuffer({ size: Math.ceil(size / 4) * 4, usage })
      resources.push(buffer)
      if (data) device.queue.writeBuffer(buffer, 0, data)
      return buffer
    }
    pushScopes()
    try {
      const upload = performance.now()
      const storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
      const uniform = makeBuffer(rawUniformBytes, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
      const colourBuffer = creative
        ? makeBuffer(colourBytes, storage, packCreativeColor(colour!))
        : undefined
      const raw = makeBuffer(source.pixels.byteLength, storage, source.pixels)
      const green = makeBuffer(stripePixels * 8, storage)
      const rgb = makeBuffer(stripePixels * 32, storage)
      const lab = makeBuffer(stripePixels * 32, storage)
      const homo = makeBuffer(stripePixels * 8, storage)
      const histogram = makeBuffer(histogramBytes, storage | GPUBufferUsage.COPY_SRC)
      // Normalized sources skip SDR display; keep one u32 for its unused runtime-array bindings.
      const output = makeBuffer(
        consumer || source.normalization ? 4 : bytes,
        storage | GPUBufferUsage.COPY_SRC,
      )
      const curve = makeBuffer(source.normalization ? 4 : 65536 * 4, storage)
      const cbrt = new Float32Array(labCurveEntries)
      for (let i = 0; i < cbrt.length; i++) {
        const r = Math.fround(i / 65535)
        cbrt[i] =
          r > Math.fround(0.008856)
            ? Math.pow(r, Math.fround(1 / 3))
            : Math.fround(Math.fround(Math.fround(7.787) * r) + Math.fround(16 / 116))
      }
      const labCurve = makeBuffer(cbrt.byteLength, storage, cbrt)
      const linear =
        this.linear ??
        device.createTexture({
          size: [width, height],
          format: 'rgba32float',
          usage:
            GPUTextureUsage.STORAGE_BINDING |
            GPUTextureUsage.TEXTURE_BINDING |
            GPUTextureUsage.COPY_SRC,
        })
      this.linear = linear
      const bindings: GPUBindingResource[] = [uniform, raw, green, rgb, lab, homo].map(
        (buffer) => ({ buffer }),
      )
      bindings.push(
        linear.createView(),
        { buffer: histogram },
        { buffer: output },
        { buffer: curve },
        { buffer: labCurve },
        linear.createView(),
      )
      if (colourBuffer) bindings.push({ buffer: colourBuffer })
      const names: [string, number[]][] = [
        ['interpolateGreen', [0, 1, 2]],
        ['interpolateColor', [0, 1, 2, 3, 4, 10]],
        ['buildHomogeneity', [0, 4, 5]],
        ['combine', [0, 1, 3, 5, 6, 7]],
      ]
      if (!source.normalization) names.push(['display', [0, 8, 9, 11, ...(creative ? [12] : [])]])
      const groups = new Map(
        names.map(([name, indices]) => [
          name,
          device.createBindGroup({
            layout: (name === 'display'
              ? displayPipeline
              : this.pipelines.get(name)!
            ).getBindGroupLayout(0),
            entries: indices.map((binding) => ({ binding, resource: bindings[binding] })),
          }),
        ]),
      )
      const params = new ArrayBuffer(rawUniformBytes)
      const ints = new Uint32Array(params),
        floats = new Float32Array(params)
      ints.set([width, height, source.rawWidth, source.flip, source.left, source.top, 0, rows])
      floats.set(source.black, 8)
      floats.set(source.scale, 12)
      floats.set(source.matrix, 16)
      const xyz = [
        0.412453, 0.35758, 0.180423, 0.212671, 0.71516, 0.072169, 0.019334, 0.119193, 0.950227,
      ]
      const d65 = [0.950456, 1, 1.088754]
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 3; c++) {
          let sum = 0
          for (let k = 0; k < 3; k++)
            sum = Math.fround(
              sum + Math.fround((xyz[r * 3 + k] * source.matrix[k * 4 + c]) / d65[r]),
            )
          floats[28 + r * 4 + c] = sum
        }
      floats[31] = correction || cameraOnly || merge || consumer ? 1 : 0
      floats[35] = source.normalization?.restoreGain ?? 1
      floats[39] = Number(!!source.normalization)
      // Reference demosaics, merge preparation and camera consumers remain unclipped.
      const blend =
        correction && !cameraOnly && !merge && !consumer
          ? sensorBlendParameters(source.normalization)
          : null
      if (blend) {
        floats.set([...blend.saturation, blend.clip, ...blend.white, 1], 60)
      }
      floats[40] = adjustments.exposureEv
      floats[41] = adjustments.contrast
      floats[43] = adjustments.highlights
      floats[44] = adjustments.shadows
      floats[45] = adjustments.whites
      floats[46] = adjustments.blacks
      floats[68] = adjustments.saturation
      floats[69] = adjustments.vibrance
      const wb = whiteBalanceMatrix(adjustments.whiteBalance, source.whiteBalance)
      floats[47] = Number(!!wb)
      for (let r = 0; r < 3; r++)
        floats.set((wb ?? identityMatrix).slice(r * 3, r * 3 + 3), 48 + r * 4)
      const dispatch = (encoder: GPUCommandEncoder, name: string, dispatchRows: number) => {
        const pass = encoder.beginComputePass({ label: name })
        pass.setPipeline(name === 'display' ? displayPipeline : this.pipelines.get(name)!)
        pass.setBindGroup(0, groups.get(name)!)
        pass.dispatchWorkgroups(Math.ceil(width / 16), Math.ceil(dispatchRows / 16))
        pass.end()
      }
      timings.uploadMs = performance.now() - upload
      const processing = performance.now()
      device.queue.writeBuffer(uniform, 0, params)
      for (let top = 0; !reuse && top < height; top += rows) {
        checkFirstSurface()
        if (consumer) await consumer.checkpoint()
        const count = Math.min(rows, height - top)
        ints[6] = top
        ints[7] = count
        device.queue.writeBuffer(uniform, 0, params)
        const encoder = device.createCommandEncoder()
        for (const name of ['interpolateGreen', 'interpolateColor', 'buildHomogeneity'])
          dispatch(encoder, name, count + 12)
        dispatch(encoder, 'combine', count)
        device.queue.submit([encoder.finish()])
      }
      const readBuffer = async (buffer: GPUBuffer, length: number) => {
        const staging = makeBuffer(length, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ)
        const encoder = device.createCommandEncoder()
        encoder.copyBufferToBuffer(buffer, 0, staging, 0, length)
        device.queue.submit([encoder.finish()])
        await staging.mapAsync(GPUMapMode.READ)
        const copy = staging.getMappedRange().slice(0)
        staging.unmap()
        staging.destroy()
        return copy
      }
      this.cameraSource = source
      this.correctedMode = !!correction
      if (consumer) {
        await device.queue.onSubmittedWorkDone()
        // The consumer reserves its live allocations in the shared 1 GiB budget.
        for (const resource of resources) resource.destroy()
        await consumer.checkpoint()
        await consumer.consume(linear, device)
        await device.queue.onSubmittedWorkDone()
        await popScopes()
        timings.processingMs = performance.now() - processing
        this.releaseFrame()
        return {
          data: Buffer.alloc(0),
          width,
          height,
          adapter: this.adapter,
          timings,
          gpuBytes: estimatedBytes,
        }
      }
      if (merge && correction && source.normalization?.sourceSaturation) {
        await device.queue.onSubmittedWorkDone()
        for (const resource of [green, rgb, lab, homo, labCurve, output, curve, histogram])
          resource.destroy()
        const nativeWidth = source.flip & 4 ? correction.height : correction.width,
          nativeHeight = source.flip & 4 ? correction.width : correction.height
        const prepared = device.createTexture({
          size: [nativeWidth, nativeHeight],
          format: 'rgba32float',
          usage:
            GPUTextureUsage.STORAGE_BINDING |
            GPUTextureUsage.TEXTURE_BINDING |
            GPUTextureUsage.COPY_SRC,
        })
        try {
          if (!this.pipelines.has('merge-prepare')) {
            const module = device.createShaderModule({ code: mergePrepareShader })
            const errors = (await module.getCompilationInfo()).messages.filter(
              (m) => m.type === 'error',
            )
            if (errors.length) throw new Error(errors.map((m) => m.message).join('\n'))
            for (const name of ['saturation', 'prepare', 'reduce'])
              this.pipelines.set(
                `merge-${name}`,
                await device.createComputePipelineAsync({
                  layout: 'auto',
                  compute: { module, entryPoint: name },
                }),
              )
          }
          const parameters = mergePreparationParameters(
            source,
            correction,
            merge.gains,
            merge.reviewWidth,
            merge.reviewHeight,
          )
          const uniform = makeBuffer(
              144,
              GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
              new Uint8Array(parameters),
            ),
            saturation = makeBuffer(width * height * 4, storage),
            lut = makeBuffer(correction.lut.byteLength, storage, correction.lut),
            reduced = makeBuffer(
              merge.reviewWidth * merge.reviewHeight * 32,
              storage | GPUBufferUsage.COPY_SRC,
            )
          const bindings: Record<number, GPUBindingResource> = {
            0: { buffer: uniform },
            1: { buffer: raw },
            2: { buffer: saturation },
            3: linear.createView(),
            4: prepared.createView(),
            5: { buffer: lut },
            6: prepared.createView(),
            7: { buffer: reduced },
          }
          for (const [name, indices, w, h] of [
            ['saturation', [0, 1, 2], width, height],
            ['prepare', [0, 2, 3, 4, 5], nativeWidth, nativeHeight],
            ['reduce', [0, 6, 7], merge.reviewWidth, merge.reviewHeight],
          ] as const) {
            const pipeline = this.pipelines.get(`merge-${name}`)!,
              group = device.createBindGroup({
                layout: pipeline.getBindGroupLayout(0),
                entries: indices.map((binding) => ({ binding, resource: bindings[binding] })),
              }),
              encoder = device.createCommandEncoder(),
              pass = encoder.beginComputePass()
            pass.setPipeline(pipeline)
            pass.setBindGroup(0, group)
            pass.dispatchWorkgroups(
              Math.ceil(w / (name === 'reduce' ? 8 : 16)),
              Math.ceil(h / (name === 'reduce' ? 8 : 16)),
            )
            pass.end()
            device.queue.submit([encoder.finish()])
          }
          const mergeReduced = new Float32Array(await readBuffer(reduced, reduced.size))
          this.releaseFrame()
          const rowBytes = Math.ceil((nativeWidth * 16) / 256) * 256
          const staging = makeBuffer(
            rowBytes * 256,
            GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          )
          const bytes = Buffer.allocUnsafe(nativeWidth * 256 * 16)
          for (let top = 0; top < nativeHeight; top += 256) {
            await merge.checkpoint()
            const count = Math.min(256, nativeHeight - top),
              encoder = device.createCommandEncoder()
            encoder.copyTextureToBuffer(
              { texture: prepared, origin: [0, top] },
              { buffer: staging, bytesPerRow: rowBytes },
              [nativeWidth, count],
            )
            device.queue.submit([encoder.finish()])
            await staging.mapAsync(GPUMapMode.READ)
            const mapped = Buffer.from(staging.getMappedRange())
            for (let row = 0; row < count; row++)
              mapped.copy(
                bytes,
                row * nativeWidth * 16,
                row * rowBytes,
                row * rowBytes + nativeWidth * 16,
              )
            await merge.strip(top, bytes.subarray(0, nativeWidth * count * 16))
            staging.unmap()
          }
          await popScopes()
          timings.processingMs = performance.now() - processing
          return {
            data: Buffer.alloc(0),
            width: nativeWidth,
            height: nativeHeight,
            adapter: this.adapter,
            timings,
            mergeReduced,
            gpuBytes: Math.max(
              estimatedBytes,
              width * height * 20 +
                nativeWidth * nativeHeight * 16 +
                raw.size +
                rowBytes * 256 +
                reduced.size +
                uniform.size +
                lut.size +
                mergeReservedBytes,
            ),
          }
        } finally {
          prepared.destroy()
        }
      }
      if (cameraOnly) {
        await device.queue.onSubmittedWorkDone()
        for (const resource of resources) resource.destroy()
        if (width * height * 16 + source.pixels.byteLength > 384 * 1024 ** 2)
          throw new Error('This RAW exceeds the retained CPU memory limit.')
        const pixels = new Float32Array(width * height * 4)
        const rowBytes = Math.ceil((width * 16) / 256) * 256
        for (let y = 0; y < height; y += 64) {
          const count = Math.min(64, height - y)
          const staging = makeBuffer(
            rowBytes * count,
            GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          )
          const copy = device.createCommandEncoder()
          copy.copyTextureToBuffer(
            { texture: linear, origin: [0, y] },
            { buffer: staging, bytesPerRow: rowBytes },
            [width, count],
          )
          device.queue.submit([copy.finish()])
          await staging.mapAsync(GPUMapMode.READ)
          const values = new Float32Array(staging.getMappedRange())
          for (let row = 0; row < count; row++)
            pixels.set(
              values.subarray((row * rowBytes) / 4, (row * rowBytes) / 4 + width * 4),
              (y + row) * width * 4,
            )
          staging.unmap()
          staging.destroy()
        }
        this.releaseFrame()
        await popScopes()
        return {
          data: Buffer.alloc(0),
          width,
          height,
          adapter: this.adapter,
          timings,
          working: {
            data: pixels,
            width,
            height,
            transform: { white: 1, threshold: 0.0031308, offset: 0.055, quantize: false },
          },
        }
      }
      if (source.normalization) source.normalization.referenceWhite = 1
      if (correction) {
        const correctionStart = performance.now()
        // Demosaic resources are no longer needed before allocating the second float texture.
        await device.queue.onSubmittedWorkDone()
        for (const resource of [raw, green, rgb, lab, homo, labCurve]) resource.destroy()
        this.cameraSource = source
        corrected = device.createTexture({
          size: [correction.width, correction.height],
          format: 'rgba32float',
          usage:
            GPUTextureUsage.STORAGE_BINDING |
            GPUTextureUsage.TEXTURE_BINDING |
            GPUTextureUsage.COPY_SRC,
        })
        const lensParams = new ArrayBuffer(lensUniformBytes)
        new Uint32Array(lensParams).set([
          width,
          height,
          correction.width,
          correction.height,
          correction.left,
          correction.top,
          Number(!!source.normalization),
          0,
        ])
        new Float32Array(lensParams).set(source.matrix, 8)
        if (source.normalization) {
          const gain = source.normalization.restoreGain / source.normalization.referenceWhite
          const matrix = [0, 1, 2].flatMap((r) =>
            [0, 1, 2, 3].map(
              (c) =>
                (SRGB_TO_2020[r * 3] * source.matrix[c] +
                  SRGB_TO_2020[r * 3 + 1] * source.matrix[4 + c] +
                  SRGB_TO_2020[r * 3 + 2] * source.matrix[8 + c]) *
                gain,
            ),
          )
          new Float32Array(lensParams).set(matrix, 8)
        }
        const lensUniform = makeBuffer(
          lensUniformBytes,
          GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
          new Uint8Array(lensParams),
        )
        const lut = makeBuffer(correction.lut.byteLength, storage, correction.lut)
        device.queue.writeBuffer(histogram, 0, new Uint32Array(3 * 8192))
        const pipeline = this.pipelines.get('correct')!
        const group = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: lensUniform } },
            { binding: 1, resource: linear.createView() },
            { binding: 2, resource: corrected.createView() },
            { binding: 3, resource: { buffer: lut } },
            { binding: 4, resource: { buffer: histogram } },
          ],
        })
        const encoder = device.createCommandEncoder(),
          pass = encoder.beginComputePass()
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, group)
        pass.dispatchWorkgroups(Math.ceil(correction.width / 16), Math.ceil(correction.height / 16))
        pass.end()
        device.queue.submit([encoder.finish()])
        ints[0] = correction.width
        ints[1] = correction.height
        device.queue.writeBuffer(uniform, 0, params)
        if (!source.normalization)
          groups.set(
            'display',
            device.createBindGroup({
              layout: displayPipeline.getBindGroupLayout(0),
              entries: [
                { binding: 0, resource: { buffer: uniform } },
                { binding: 8, resource: { buffer: output } },
                { binding: 9, resource: { buffer: curve } },
                { binding: 11, resource: corrected.createView() },
                ...(colourBuffer ? [{ binding: 12, resource: { buffer: colourBuffer } }] : []),
              ],
            }),
          )
        await device.queue.onSubmittedWorkDone()
        timings.correctionMs = performance.now() - correctionStart
        if (
          firstSurface &&
          source.normalization &&
          exportLinear &&
          !cameraOnly &&
          !merge &&
          !consumer
        ) {
          const correctedFenceSinceRenderStartMs = performance.now() - start
          // Do not expose corrected pixels until the original work's error scopes pass.
          await popScopes()
          checkFirstSurface()
          const capturing = performance.now()
          try {
            await firstSurface.capture({
              device,
              texture: corrected,
              width: correction.width,
              height: correction.height,
              flip: source.flip,
              baseEstimatedGpuBytes: estimatedBytes,
              adapterTextureArrayLayers: this.adapterTextureArrayLayers,
              baseEstimatedRamBytes: firstSurface.baseEstimatedRamBytes,
              adapter: this.adapter,
              correctedFenceSinceRenderStartMs,
              correctedCheckedSinceRenderStartMs: performance.now() - start,
            })
          } catch (error) {
            if (error instanceof FirstSurfaceGpuError || error instanceof FirstSurfaceConsumerError)
              throw error
            throw new FirstSurfaceConsumerError(error)
          }
          timings.firstSurfaceCaptureMs = performance.now() - capturing
          checkFirstSurface()
          if (firstSurface.captureOnly) {
            return {
              data: Buffer.alloc(0),
              width: source.flip & 4 ? correction.height : correction.width,
              height: source.flip & 4 ? correction.width : correction.height,
              adapter: this.adapter,
              timings,
            }
          }
          pushScopes()
        }
      }
      const outWidth = correction?.width ?? width,
        outHeight = correction?.height ?? height
      const histogramData = source.normalization
        ? new Uint32Array(0)
        : reuse && !correction && this.histogram
          ? this.histogram
          : new Uint32Array(await readBuffer(histogram, 3 * 8192 * 4))
      this.histogram = histogramData
      timings.reusedLinear = Number(reuse)
      timings.processingMs = performance.now() - processing
      const display = performance.now()
      let data = Buffer.alloc(0)
      if (!source.normalization) {
        floats[42] = displayTransform(histogramData, outWidth * outHeight).white
        device.queue.writeBuffer(uniform, 0, params)
        device.queue.writeBuffer(curve, 0, displayCurve(histogramData, outWidth * outHeight))
        const encoder = device.createCommandEncoder()
        dispatch(encoder, 'display', height)
        device.queue.submit([encoder.finish()])
        data = Buffer.from(await readBuffer(output, outWidth * outHeight * 4))
      }
      let working: WorkingFrame | undefined
      if (exportLinear) {
        for (const resource of [output, curve, histogram, uniform]) resource.destroy()
        const rowBytes = floatPitch(outWidth)
        if (source.normalization) {
          const orientedWidth = source.flip & 4 ? outHeight : outWidth
          const pixels = new Float32Array(outWidth * outHeight * 4)
          timings.hdrReadbackMapMs = 0
          let orientationMs = 0
          // Both simultaneous mapped slots are charged by normalizedRawPeak.
          const slots = Array.from({ length: outHeight > 64 ? 2 : 1 }, () =>
            makeBuffer(
              rowBytes * Math.min(64, outHeight),
              GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
            ),
          )
          const reading = performance.now()
          await readbackRing(outHeight, 2, (slot, top, count) => {
            checkFirstSurface()
            const staging = slots[slot]
            const copy = device.createCommandEncoder()
            copy.copyTextureToBuffer(
              { texture: corrected ?? linear, origin: [0, top] },
              { buffer: staging, bytesPerRow: rowBytes },
              [outWidth, count],
            )
            device.queue.submit([copy.finish()])
            return {
              ready: staging.mapAsync(GPUMapMode.READ, 0, count * rowBytes),
              copy() {
                checkFirstSurface()
                const values = new Float32Array(staging.getMappedRange(0, count * rowBytes))
                const orienting = performance.now()
                copyHdrReadbackStrip(
                  values,
                  pixels,
                  outWidth,
                  outHeight,
                  rowBytes,
                  top,
                  count,
                  source.flip,
                )
                orientationMs += performance.now() - orienting
              },
              release() {
                staging.unmap()
              },
            }
          })
          timings.hdrOrientationCopyMs = orientationMs
          timings.hdrReadbackMapMs = performance.now() - reading - orientationMs
          working = {
            data: pixels,
            width: orientedWidth,
            height: source.flip & 4 ? outWidth : outHeight,
            transform: { white: 1, threshold: 0.0031308, offset: 0.055, quantize: false },
          }
        } else {
          const staging = makeBuffer(
            rowBytes * outHeight,
            GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
          )
          const copy = device.createCommandEncoder()
          copy.copyTextureToBuffer(
            { texture: corrected ?? linear },
            { buffer: staging, bytesPerRow: rowBytes },
            [outWidth, outHeight],
          )
          device.queue.submit([copy.finish()])
          await staging.mapAsync(GPUMapMode.READ)
          const sourcePixels = new Float32Array(staging.getMappedRange())
          const orientedWidth = source.flip & 4 ? outHeight : outWidth
          const pixels = new Float32Array(outWidth * outHeight * 4)
          for (let y = 0; y < outHeight; y++)
            for (let x = 0; x < outWidth; x++) {
              let dx = source.flip & 1 ? outWidth - 1 - x : x,
                dy = source.flip & 2 ? outHeight - 1 - y : y
              if (source.flip & 4) [dx, dy] = [dy, dx]
              const from = (y * rowBytes) / 4 + x * 4,
                to = (dy * orientedWidth + dx) * 4
              for (let c = 0; c < 4; c++) pixels[to + c] = sourcePixels[from + c]
            }
          staging.unmap()
          staging.destroy()
          working = {
            data: pixels,
            width: orientedWidth,
            height: source.flip & 4 ? outWidth : outHeight,
            transform: {
              ...displayTransform(histogramData, outWidth * outHeight),
              whiteBalance: source.whiteBalance,
            },
          }
        }
      }
      timings.displayReadbackMs = performance.now() - display
      await popScopes()
      return {
        hdrPrepared: !!source.normalization && !!correction,
        working,
        data,
        width: source.flip & 4 ? outHeight : outWidth,
        height: source.flip & 4 ? outWidth : outHeight,
        adapter: this.adapter,
        timings,
      }
    } catch (error) {
      let drainFailure: unknown
      try {
        await drain()
      } catch (failure) {
        drainFailure = failure
      }
      let scopedFailure: unknown
      try {
        await popScopes()
      } catch (failure) {
        scopedFailure = failure
      }
      const failure = scopedFailure ?? drainFailure ?? error
      const gpuFault =
        scopedFailure !== undefined ||
        drainFailure !== undefined ||
        failure instanceof FirstSurfaceGpuError ||
        this.unavailable !== undefined
      if (!gpuFault && (isFirstSurfaceInterruption(failure) || firstSurface?.signal.aborted)) {
        this.releaseFrame()
        throw isFirstSurfaceInterruption(failure)
          ? failure
          : new FirstSurfaceConsumerError(firstSurface?.signal.reason ?? failure)
      }
      this.releaseFrame()
      // Actual GPU faults retain the existing CPU-recovery behavior.
      this.unavailable ||= firstSurfaceErrorMessage(failure).trim() || 'GPU processing failed.'
      this.close()
      throw failure
    } finally {
      await cleanup()
    }
  }
}
