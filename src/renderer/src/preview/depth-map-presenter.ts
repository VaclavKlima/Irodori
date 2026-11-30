import palette from '../../../../assets/app/depth-blur/viridis.json'
import { depthMapEvaluationWgsl } from '../../../shared/depth-map'
import { depthLimits } from '../../../shared/depth-blur'
import { hdrDevice } from './hdr-device'
import { colorMipShader } from './hdr-shader'
import { submitHdrSourceMips } from './hdr-source-preparation'
import { reservePresentationBitmaps } from './frame-cache'

const shader = `
@group(0) @binding(0) var<storage,read> p:array<f32>;
@group(0) @binding(1) var<storage,read> base:array<u32>;
@group(0) @binding(2) var<storage,read> colors:array<u32>;
struct View { origin:vec2f, step:vec2f, photoSize:vec2f, overlay:f32, pad:f32 }
@group(0) @binding(3) var<uniform> view:View;
@group(0) @binding(4) var photo:texture_2d<f32>;
@group(0) @binding(5) var photoSampler:sampler;
${depthMapEvaluationWgsl}
@vertex fn vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
  let xy=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return vec4f(xy*2.-1.,0.,1.);
}
@fragment fn fragment(@builtin(position) pixel:vec4f)->@location(0) vec4f {
  let xy=view.origin+pixel.xy*view.step;
  let footprint=max(view.step.x,view.step.y);
  let depth=correctedDepth(xy,footprint);
  let color=unpack4x8unorm(colors[u32(round(clamp(depth,0.,1.)*255.))]).zyx;
  if(view.overlay==0.){return vec4f(color,1.);}
  let rgb=textureSampleLevel(photo,photoSampler,xy/view.photoSize,max(0.,log2(footprint))).rgb;
  return vec4f(mix(color,rgb,.5),1.);
}`

// Scope resource changes without fencing warm brush and pan submissions.
function watchAllocation(device: GPUDevice, report: (reason: string) => void) {
  device.pushErrorScope('out-of-memory')
  device.pushErrorScope('validation')
  return () => {
    void Promise.all([device.popErrorScope(), device.popErrorScope()])
      .then(([validation, memory]) => {
        const error = validation ?? memory
        if (error) report(error.message)
      })
      .catch((error) => report(String(error)))
  }
}

export class DepthMapPresenter {
  private settings?: GPUBuffer
  private lastSettings?: Float32Array
  private bindings?: GPUBindGroup
  private readonly base: GPUBuffer
  private readonly colors: GPUBuffer
  private readonly view: GPUBuffer
  private readonly sampler: GPUSampler
  private photo: GPUTexture
  private releasePhoto?: () => void
  private releaseSurface?: () => void
  private closed = false

  static async create(
    canvas: HTMLCanvasElement,
    words: Uint8Array<ArrayBuffer>,
    signal: AbortSignal,
    onError: (message: string) => void,
  ) {
    const device = await hdrDevice()
    signal.throwIfAborted()
    const context = canvas.getContext('webgpu')
    if (!context) throw new Error('The depth map WebGPU canvas is unavailable.')
    const format = navigator.gpu.getPreferredCanvasFormat()
    const module = device.createShaderModule({ code: shader, label: 'Depth brush presentation' })
    const [map, mip] = await Promise.all([
      device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module, entryPoint: 'vertex' },
        fragment: { module, entryPoint: 'fragment', targets: [{ format }] },
      }),
      device.createComputePipelineAsync({
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code: colorMipShader('rgba8unorm') }),
          entryPoint: 'down',
        },
      }),
    ])
    signal.throwIfAborted()
    const finish = watchAllocation(device, onError)
    try {
      context.configure({ device, format, alphaMode: 'opaque', colorSpace: 'srgb' })
      return new DepthMapPresenter(canvas, context, device, map, mip, words, onError)
    } finally {
      finish()
    }
  }

  private constructor(
    private canvas: HTMLCanvasElement,
    private context: GPUCanvasContext,
    private device: GPUDevice,
    private pipeline: GPURenderPipeline,
    private mip: GPUComputePipeline,
    words: Uint8Array<ArrayBuffer>,
    private onError: (message: string) => void,
  ) {
    const upload = (data: Uint8Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) => {
      const buffer = device.createBuffer({
        size: data.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      })
      device.queue.writeBuffer(buffer, 0, data)
      return buffer
    }
    this.base = upload(words)
    this.colors = upload(Uint32Array.from(palette, (color) => parseInt(color, 16)))
    this.view = device.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
    })
    this.photo = device.createTexture({
      size: [1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    const weak = new WeakRef(this)
    void device.lost.then((info) => {
      const owner = weak.deref()
      if (owner && !owner.closed)
        owner.onError(info.message || 'The depth map GPU device was lost.')
    })
  }

  async setPhoto(bitmap: ImageBitmap) {
    const { width, height } = bitmap
    const mipLevels = 1 + Math.floor(Math.log2(Math.max(width, height)))
    const device = this.device
    let next: GPUTexture | undefined
    try {
      device.pushErrorScope('out-of-memory')
      device.pushErrorScope('validation')
      const upload = (async () => {
        next = device.createTexture({
          size: [width, height],
          format: 'rgba8unorm',
          mipLevelCount: mipLevels,
          usage:
            GPUTextureUsage.TEXTURE_BINDING |
            GPUTextureUsage.COPY_DST |
            GPUTextureUsage.RENDER_ATTACHMENT |
            GPUTextureUsage.STORAGE_BINDING,
        })
        device.queue.copyExternalImageToTexture({ source: bitmap }, { texture: next }, [
          width,
          height,
        ])
        await submitHdrSourceMips(
          device,
          next,
          { width, height, mipLevels },
          { mip: this.mip, mipLayout: this.mip.getBindGroupLayout(0) },
        )
      })()
      // Pop before awaiting the GPU so other presenters retain their own error scopes.
      const [validation, memory] = await Promise.all([
        device.popErrorScope(),
        device.popErrorScope(),
        upload,
      ])
      if (validation || memory) throw new Error((validation ?? memory)!.message)
      if (this.closed) return
      this.photo.destroy()
      this.releasePhoto?.()
      this.photo = next!
      next = undefined
      this.releasePhoto = reservePresentationBitmaps(
        Math.ceil((width * height * 4 * 4) / 3) + mipLevels * 4,
      )
      this.bindings = undefined
    } finally {
      next?.destroy()
    }
  }

  draw(
    settings: Float32Array<ArrayBuffer>,
    display: {
      x: number
      y: number
      width: number
      height: number
      density: number
      nativeWidth: number
      nativeHeight: number
      photoWidth: number
      photoHeight: number
      overlay: boolean
    },
  ) {
    if (this.closed) return
    const device = this.device
    const density = Math.min(
      display.density,
      Math.sqrt(depthLimits.imagePixels / (display.width * display.height)),
      device.limits.maxTextureDimension2D / Math.max(display.width, display.height),
    )
    const width = Math.max(1, Math.round(display.width * density)),
      height = Math.max(1, Math.round(display.height * density))
    const reallocating =
      !this.bindings ||
      this.canvas.width !== width ||
      this.canvas.height !== height ||
      settings.byteLength > (this.settings?.size ?? 0)
    const finish = reallocating ? watchAllocation(device, this.onError) : undefined
    try {
      if (this.canvas.width !== width) this.canvas.width = width
      if (this.canvas.height !== height) this.canvas.height = height
      if (settings !== this.lastSettings) {
        if (!this.settings || this.settings.size < settings.byteLength) {
          this.settings?.destroy()
          this.settings = device.createBuffer({
            size: 2 ** Math.ceil(Math.log2(settings.byteLength)),
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
          })
          this.bindings = undefined
        }
        device.queue.writeBuffer(this.settings, 0, settings)
        this.lastSettings = settings
      }
      this.bindings ??= device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.settings! } },
          { binding: 1, resource: { buffer: this.base } },
          { binding: 2, resource: { buffer: this.colors } },
          { binding: 3, resource: { buffer: this.view } },
          { binding: 4, resource: this.photo.createView() },
          { binding: 5, resource: this.sampler },
        ],
      })
      device.queue.writeBuffer(
        this.view,
        0,
        new Float32Array([
          display.x,
          display.y,
          display.nativeWidth / width,
          display.nativeHeight / height,
          display.photoWidth,
          display.photoHeight,
          Number(display.overlay),
          0,
        ]),
      )
      const encoder = device.createCommandEncoder()
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: this.context.getCurrentTexture().createView(),
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      })
      pass.setPipeline(this.pipeline)
      pass.setBindGroup(0, this.bindings)
      pass.draw(3)
      pass.end()
      device.queue.submit([encoder.finish()])
      if (reallocating) {
        this.releaseSurface?.()
        this.releaseSurface = reservePresentationBitmaps(
          2 * width * height * 4 +
            this.base.size +
            this.settings!.size +
            this.colors.size +
            this.view.size,
        )
      }
    } finally {
      finish?.()
    }
  }

  close() {
    this.closed = true
    this.context.unconfigure()
    this.settings?.destroy()
    this.base.destroy()
    this.view.destroy()
    this.colors.destroy()
    this.photo.destroy()
    this.releasePhoto?.()
    this.releaseSurface?.()
  }
}
