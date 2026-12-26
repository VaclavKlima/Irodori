import {
  adjustmentPixelKey,
  type AdjustmentParameters,
  type WorkingFrame,
} from '../../../shared/adjustments'
import { creativeColorActive, prepareCreativeColor } from '../../../shared/creative-color'
import {
  CREATIVE_COLOR_PARAMETER_BYTES,
  packCreativeColor,
} from '../../../shared/creative-color-gpu'
import { rasterAdjustmentShader } from '../../../shared/raster-adjustments-shader'
import { hasLocalMasks, localMasksGlslFor, MASK_GPU_TEXTURE_WIDTH } from '../../../shared/masks-gpu'
import { WebGlMaskBaseAtlas } from './mask-base-assets'
import {
  previewValues,
  snapshotPresentationParameters,
  snapshotPreviewGeometry,
} from './preview-adjustments'
import {
  emptyMaskAtlas,
  maskValueWrites,
  PreviewMaskPlans,
  type PreviewMaskPlan,
} from './preview-mask-plan'
import { preparedToneCurves, type CompiledToneCurves } from '../../../shared/tone-curves'
import { packToneCurves, TONE_CURVE_PARAMETER_BYTES } from '../../../shared/tone-curves-gpu'
import { neutralColorMixer } from '../../../shared/color-mixer'
import { identityMatrix, whiteBalanceMatrix } from '../../../shared/white-balance'
import { reclaimIdlePresentationBitmaps, retainPresentationBitmap } from './frame-cache'
import type { PresentedPreviewGeometry, Size, View } from './geometry'
import { imageResourceOwners } from './image-resource-owners'
import { liveRendererImageBytes } from './hdr-preview-resources'
import { rasterGl, type RasterPresentationBudget } from './raster-presentation-budget'
import { drawPixelGrid, pixelGridGlsl } from './pixel-grid'
import { imageStatistics, type ImageStatistics } from '../../../shared/statistics'
import { reduceHdrMask } from '../../../shared/hdr-statistics'
import { pointOnlyMaskAdjustments } from '../../../shared/masked-texture'
import { PreparedRasterOverlay } from './prepared-raster-overlay'
import { rasterDraftPlan, RasterTextureDraft } from './raster-texture-draft'
import { HdrEditQueue } from './hdr-edit-queue'
import {
  rasterOverlayBytes,
  rasterPreviewGpuBytes,
  RASTER_FLOAT_MIP_BYTES_PER_PIXEL,
  requireRasterPreviewBudget,
} from '../../../shared/raster-preview-resources'
type ClippingMask = ReturnType<typeof reduceHdrMask>
type ComparisonMode = 'after' | 'before' | 'split'
interface DraftOwner {
  photoId: string
  revision: number
  target: number
  epoch: number
}

const vertex = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0, 1); }`
const fragment = `#version 300 es
precision highp float;
${rasterAdjustmentShader('glsl')}
uniform highp sampler2D pixels;
uniform vec2 viewport, imageSize, pan;
uniform float scale, dpr, exposureEv, contrast, highlights, shadows, whites, blacks;
uniform vec2 colorIntensity;
uniform bool working, quantize, customWb;
uniform mat3 whiteBalance;
uniform int comparison;
uniform float split;
uniform vec3 transform;
out vec4 color;
vec2 sampleDx,sampleDy;
vec4 sampleImage(vec2 p) {
  if (scale >= 1.0) return texelFetch(pixels, clamp(ivec2(floor(p)), ivec2(0), ivec2(imageSize)-1), 0);
  return textureGrad(pixels, p / imageSize, sampleDx, sampleDy);
}
void main() {
  vec2 css = vec2(gl_FragCoord.x / dpr, viewport.y - gl_FragCoord.y / dpr);
  vec2 source = (css - viewport * 0.5 - pan) / scale + imageSize * 0.5;
  sampleDx=dFdx(source/imageSize);sampleDy=dFdy(source/imageSize);
  if (any(lessThan(source, vec2(0))) || any(greaterThanEqual(source, imageSize))) { color = vec4(0); return; }
  color = sampleImage(source);
  if (working) {
    bool before = comparison == 1 || (comparison == 2 && css.x < viewport.x * split);
    vec3 inputRgb = (!before && customWb) ? whiteBalance * color.rgb : color.rgb;
    vec3 rgb = before ? max(vec3(0),color.rgb) : rasterAdjusted(inputRgb,vec4(exposureEv,contrast,highlights,shadows),vec2(whites,blacks),colorIntensity,transform.x);
    if (quantize) rgb = floor(rgb * 65535.0) / 65535.0;
    rgb = clamp(rgb / transform.x, vec3(0), vec3(1));
    rgb = mix(pow(rgb, vec3(1.0/2.4)) * (1.0+transform.z) - transform.z, rgb * 12.92, lessThan(rgb, vec3(transform.y)));
    color.rgb = quantize ? min(vec3(255), floor(rgb * 65536.0 / 256.0)) / 255.0 : floor(rgb * 255.0 + 0.5) / 255.0;
  }
  ${pixelGridGlsl}
}`

/** The ordinary program stays unchanged until a separate spatial baseline is supplied. */
function comparisonFragment(source: string) {
  return source
    .replace(
      'uniform highp sampler2D pixels;',
      'uniform highp sampler2D pixels;\nuniform highp sampler2D beforePixels;',
    )
    .replace(
      'void main() {\n  vec2 css',
      `vec4 sampleBefore(vec2 p) {
  if (scale >= 1.0) return texelFetch(beforePixels, clamp(ivec2(floor(p)), ivec2(0), ivec2(imageSize)-1), 0);
  return textureGrad(beforePixels, p / imageSize, sampleDx, sampleDy);
}
void main() {\n  vec2 css`,
    )
    .replace(
      '  color = sampleImage(source);',
      `  bool spatialBefore = comparison == 1 || (comparison == 2 && css.x < viewport.x * split);
  color = spatialBefore ? sampleBefore(source) : sampleImage(source);`,
    )
}

function glCompletion(gl: WebGL2RenderingContext): Promise<void> {
  if (gl.isContextLost()) return Promise.resolve()
  return new Promise((resolve) => {
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (!fence) {
      gl.finish()
      resolve()
      return
    }
    gl.flush()
    const poll = () => {
      if (gl.isContextLost() || gl.clientWaitSync(fence, 0, 0) !== gl.TIMEOUT_EXPIRED) {
        gl.deleteSync(fence)
        resolve()
      } else setTimeout(poll, 1)
    }
    poll()
  })
}

export class PreviewPresenter {
  private comparisonReadOnly = false
  private comparisonValidatedKey = ''
  setReadOnlyComparison() {
    this.comparisonReadOnly = true
  }
  get comparisonReservation() {
    return this.imageBytes()
  }
  /** A retained presenter competes with the next ordered proof. Leave
   * room for native inputs, prefix, output, staging and browser copies;
   * the worker still enforces the actual job-specific admission. */
  canRetainOverlay() {
    const policy = this.budget?.policy
    const bytes = this.working?.data.byteLength
    if (
      !policy ||
      !bytes ||
      !this.preparedOverlay ||
      this.preparedPending ||
      this.disposed ||
      this.comparison.mode !== 'after' ||
      !this.view?.view.fit
    )
      return false
    const used = liveRendererImageBytes()
    return (
      policy.ram.effectiveBytes - used.ramBytes >= bytes * 16 &&
      policy.vram.effectiveBytes - used.vramBytes >= bytes * 6
    )
  }
  private readonly imageOwner?: ReturnType<typeof imageResourceOwners.register>
  private imageBytes() {
    const working =
        (this.working?.data.byteLength ?? 0) + (this.beforeSource?.data.byteLength ?? 0),
      buffers = new Set(
        [this.working, this.beforeSource].flatMap((frame) => (frame ? [frame.data.buffer] : [])),
      ),
      storage = [...buffers].reduce((bytes, buffer) => bytes + buffer.byteLength, 0),
      bitmap = (this.bitmap?.width ?? 0) * (this.bitmap?.height ?? 0) * 4,
      canvas = this.canvas.width * this.canvas.height * 32,
      sourceGpu = Math.max(
        Math.ceil((working * 4) / 3) + bitmap * 2,
        this.uploadedSourceGpuBytes +
          Math.ceil(((this.beforeSource?.data.byteLength ?? 0) * 4) / 3),
      )
    return {
      ramBytes:
        storage * 3 +
        bitmap * 2 +
        canvas +
        this.creativeBytes * 3 +
        (this.localMaskBytes + this.draftMaskBytes) * 3 +
        this.draftMaskReservation.ramBytes +
        this.localMaskBaseReservation.ramBytes +
        this.histogramBytes * 2 +
        this.preparedRamBytes +
        this.clippingReservation.ramBytes,
      vramBytes:
        sourceGpu +
        canvas +
        this.creativeBytes +
        this.localMaskBytes +
        this.localMaskBaseReservation.vramBytes +
        this.histogramBytes +
        this.clippingReservation.vramBytes +
        this.optionalGpuBytes +
        this.preparedGpuBytes +
        this.retiringBeforeBytes,
    }
  }
  private gl: WebGL2RenderingContext | null = null
  private preparedOverlay?: PreparedRasterOverlay
  private draftProgramSource?: string
  private draft?: RasterTextureDraft
  private draftBytes = 0
  // The confirmed packet can still be sampled by later clipping strips.
  private draftMaskAtlas?: WebGlMaskBaseAtlas
  private draftMaskTexture?: WebGLTexture
  private draftMaskUploaded?: PreviewMaskPlan
  private draftMaskReservation = { ramBytes: 0, vramBytes: 0 }
  private draftMaskBytes = 0
  private draftDrain?: Promise<void>
  private get optionalGpuBytes() {
    return this.draftBytes + this.draftMaskBytes + this.draftMaskReservation.vramBytes
  }
  private draftGesture?: string
  private pendingTexture?: () => void
  private releasedDraft = false
  private draftDeclined = false
  private readonly drafts = new HdrEditQueue<() => void>()
  private preparedController?: AbortController
  private preparedWork?: Promise<void>
  private preparedGpuBytes = 0
  private preparedRamBytes = 0
  private preparedPending = false
  private preparedFailedFrame?: WorkingFrame
  private context: CanvasRenderingContext2D | null = null
  private program?: WebGLProgram
  private creativeProgram?: WebGLProgram
  private creativePending?: {
    program: WebGLProgram
    shaders: WebGLShader[]
    timer?: ReturnType<typeof setTimeout>
  }
  private creativeFailed = false
  private creativeBytes = 0
  private localMaskBytes = 0
  private localMaskTexture?: WebGLTexture
  private readonly localMaskPlans = new PreviewMaskPlans()
  private localMaskUploaded?: PreviewMaskPlan
  private localMaskBaseKey = ''
  private localMaskBaseAtlas?: WebGlMaskBaseAtlas
  private localMaskBaseReservation = { ramBytes: 0, vramBytes: 0 }
  private localMaskQuery?: WebGLQuery
  private localMaskQueryTimer?: ReturnType<typeof setTimeout>
  private histogramTarget?: WebGLTexture
  private histogramFramebuffer?: WebGLFramebuffer
  private histogramReadback?: WebGLBuffer
  private histogramQuery?: WebGLQuery
  private histogramBytes = 0
  private histogramStorageBytes = 0
  private histogramBusy = false
  private histogramQueued = false
  private histogramPublished = ''
  private histogramWork?: Promise<void>
  private clippingTarget?: WebGLTexture
  private clippingFramebuffer?: WebGLFramebuffer
  private clippingReadback?: WebGLBuffer
  private clippingQuery?: WebGLQuery
  private clippingReservation = { ramBytes: 0, vramBytes: 0 }
  private clippingEnabled = false
  private clippingContext?: string
  private clippingBusy = false
  private clippingQueued = false
  private clippingPublished = ''
  private clippingRequested = ''
  private clippingWork?: Promise<void>
  private uploadedCurves?: CompiledToneCurves
  // A queued smaller frame must keep the old uploaded source charged until replacement.
  private uploadedSourceGpuBytes = 0
  private uploadedRaster?: WeakRef<Float32Array>
  private texture?: WebGLTexture
  private beforeTexture?: WebGLTexture
  private beforeSource?: WorkingFrame
  private comparisonRequired = false
  private retiringBeforeBytes = 0
  private spatialProgram?: WebGLProgram
  private bitmap?: ImageBitmap
  private releaseBorrowedBitmap?: () => void
  private comparison: { mode: ComparisonMode; split: number } = { mode: 'after', split: 0.5 }
  private working?: WorkingFrame
  private view?: {
    image: Size
    viewport: Size
    view: View
    parameters: AdjustmentParameters
    clippingContext?: string
  }
  private completedGeometry?: PresentedPreviewGeometry
  get presentedGeometry(): PresentedPreviewGeometry | undefined {
    return this.completedGeometry
  }
  whenDisposed: Promise<void> = Promise.resolve()
  private disposed = false
  constructor(
    private canvas: HTMLCanvasElement,
    private readonly budget: RasterPresentationBudget | null,
    private lost: (reason: string) => void,
    private presented: () => void = () => {},
    private statistics: (result?: ImageStatistics) => void = () => {},
    private statisticsPending: (pending: boolean) => void = () => {},
    private statisticsFailed: (reason?: string) => void = () => {},
    private activity?: () => () => void,
    private clipping: (result?: ClippingMask, context?: string) => void = () => {},
    private clippingFailed: (reason?: string, context?: string) => void = () => {},
  ) {
    try {
      if (budget) this.gl = rasterGl(canvas)
      const gl = this.gl
      if (gl) {
        if (
          !gl.getExtension('OES_texture_float_linear') ||
          !gl.getExtension('EXT_color_buffer_float')
        ) {
          this.dispose()
          throw new Error('Floating-point filtering unavailable.')
        }
        const program = gl.createProgram()!
        for (const [type, source] of [
          [gl.VERTEX_SHADER, vertex],
          [gl.FRAGMENT_SHADER, fragment],
        ] as const) {
          const shader = gl.createShader(type)!
          gl.shaderSource(shader, source)
          gl.compileShader(shader)
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
            throw new Error(gl.getShaderInfoLog(shader) ?? 'Preview shader failed.')
          gl.attachShader(program, shader)
          gl.deleteShader(shader)
        }
        gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS))
          throw new Error('Preview program failed.')
        this.program = program
        this.texture = gl.createTexture()!
        gl.bindTexture(gl.TEXTURE_2D, this.texture)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        canvas.addEventListener('webglcontextlost', this.contextLost)
        canvas.dataset.backend = 'webgl2'
      } else {
        if (budget) throw new Error('WebGL2 raster presentation is unavailable.')
        this.context = canvas.getContext('2d', { colorSpace: 'srgb' })
        if (!this.context) throw new Error('Preview canvas unavailable.')
        canvas.dataset.backend = 'canvas2d'
      }
      this.imageOwner = imageResourceOwners.register(() => this.imageBytes(), budget?.editorAdapter)
      if (budget?.policy) canvas.dataset.resourcePolicy = JSON.stringify(budget.policy)
    } catch (error) {
      this.dispose()
      throw error
    }
  }
  private contextLost = (event: Event) => {
    event.preventDefault()
    this.lost((event as WebGLContextEvent).statusMessage || 'WebGL raster context was lost.')
  }
  /** Compile only on the first creative edit; poll without stalling when supported. */
  private prepareCreativeProgram(): WebGLProgram | undefined {
    if (this.creativeProgram || this.creativeFailed) return this.creativeProgram
    if (this.creativePending) return undefined
    const gl = this.gl!,
      program = gl.createProgram(),
      shaders: WebGLShader[] = []
    if (!program) {
      this.creativeFailed = true
      this.lost('GPU program allocation failed.')
      return undefined
    }
    const pending = {
      program,
      shaders,
      timer: undefined as ReturnType<typeof setTimeout> | undefined,
    }
    this.creativePending = pending
    this.creativeBytes = CREATIVE_COLOR_PARAMETER_BYTES + TONE_CURVE_PARAMETER_BYTES
    this.canvas.dataset.colorProgram = 'pending'
    const fail = (
      reason = gl.getProgramInfoLog(program) || 'Creative-color GPU program failed.',
    ) => {
      this.clearCreativePreparation()
      this.creativeFailed = true
      this.canvas.dataset.colorProgram = 'failed'
      this.lost(reason)
    }
    try {
      if (this.working)
        this.checkSize(
          this.working.width,
          this.working.height,
          ((16 * 4) / 3) * (this.beforeSource ? 2 : 1),
        )
      const source = (this.beforeTexture ? comparisonFragment(fragment) : fragment)
        .replace('precision highp float;', 'precision highp float;precision highp int;')
        .replace(
          rasterAdjustmentShader('glsl'),
          rasterAdjustmentShader('glsl', true, 12, true) + localMasksGlslFor(true),
        )
        .replace(
          'uniform vec2 colorIntensity;',
          'uniform vec2 colorIntensity;uniform bool localMasksActive,maskValidation,histogramPass,clippingPass;uniform vec2 histogramSize;uniform float histogramCount;uniform uint clippingOffset;',
        )
        .replace(
          'void main() {\n  vec2 css',
          'void main() {\n  bool maskInvalid=false;\n  vec2 css',
        )
        .replace(
          '{ color = vec4(0); return; }',
          '{ if(maskValidation)discard; color = vec4(0); return; }',
        )
        .replace(
          '    if (quantize) rgb',
          '    if (!before && localMasksActive) { rgb=applyLocalMasks(rgb,source,transform.x);maskInvalid=!localMaskFinite(rgb);if(maskInvalid)rgb=vec3(0.); }\n    if (quantize) rgb',
        )
        .replace(
          'vec2 source = (css - viewport * 0.5 - pan) / scale + imageSize * 0.5;\n  sampleDx=dFdx(source/imageSize);sampleDy=dFdy(source/imageSize);',
          `vec2 source = (css - viewport * 0.5 - pan) / scale + imageSize * 0.5;
  sampleDx=dFdx(source/imageSize);sampleDy=dFdy(source/imageSize);
  if(histogramPass){
    uint sampleIndex=uint(gl_FragCoord.y)*uint(histogramSize.x)+uint(gl_FragCoord.x);
    uint count=uint(histogramCount), imageWidth=uint(imageSize.x), total=imageWidth*uint(imageSize.y);
    if(sampleIndex>=count){if(maskValidation)discard;color=vec4(0.);return;}
    uint pixelIndex=clippingOffset+sampleIndex;
    if(!clippingPass){
      uint quotient=total/count, remainder=total%count, product=sampleIndex*remainder;
      pixelIndex=sampleIndex*quotient+quotient/2u+product/count+
        (2u*(product%count)+(quotient%2u)*count+remainder)/(2u*count);
    }
    source=vec2(float(pixelIndex%imageWidth)+.5,float(pixelIndex/imageWidth)+.5);
  }`,
        )
        .replace('if (scale >= 1.0)', 'if (histogramPass || scale >= 1.0)')
        .replace(
          'bool before = comparison == 1 || (comparison == 2 && css.x < viewport.x * split);',
          'bool before = !histogramPass && (comparison == 1 || (comparison == 2 && css.x < viewport.x * split));',
        )
        .replace(
          'bool spatialBefore = comparison == 1 || (comparison == 2 && css.x < viewport.x * split);',
          'bool spatialBefore = !histogramPass && (comparison == 1 || (comparison == 2 && css.x < viewport.x * split));',
        )
        .replace(
          pixelGridGlsl,
          'if(maskValidation&&!maskInvalid)discard;\nif(histogramPass)return;\n' + pixelGridGlsl,
        )
      if (this.working?.preparedMasks) this.draftProgramSource = source
      for (const [kind, code] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, source],
      ] as const) {
        const shader = gl.createShader(kind)
        if (!shader) throw new Error('Creative preview shader unavailable.')
        shaders.push(shader)
        gl.shaderSource(shader, code)
        gl.compileShader(shader)
        gl.attachShader(program, shader)
      }
      gl.linkProgram(program)
      const parallel = gl.getExtension('KHR_parallel_shader_compile')
      const poll = (redraw: boolean) => {
        if (this.disposed || this.creativePending !== pending) return
        if (gl.isContextLost()) {
          fail()
          return
        }
        if (parallel && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
          pending.timer = setTimeout(() => poll(true), 16)
          return
        }
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          fail()
          return
        }
        for (const shader of shaders) gl.deleteShader(shader)
        this.creativePending = undefined
        this.creativeProgram = program
        this.uploadedCurves = undefined
        this.canvas.dataset.colorProgram = 'ready'
        if (redraw) this.redrawLatest()
      }
      poll(false)
    } catch (error) {
      fail(String(error))
    }
    return this.creativeProgram
  }
  private clearCreativePreparation() {
    const pending = this.creativePending
    if (!pending) return
    if (pending.timer !== undefined) clearTimeout(pending.timer)
    for (const shader of pending.shaders) this.gl?.deleteShader(shader)
    this.gl?.deleteProgram(pending.program)
    this.creativePending = undefined
  }
  setBitmap(bitmap: ImageBitmap) {
    if (this.working) return
    if (this.bitmap !== bitmap) {
      const release = retainPresentationBitmap(bitmap)

      this.releaseBorrowedBitmap?.()
      this.releaseBorrowedBitmap = release
    }
    this.bitmap = bitmap
    const gl = this.gl
    if (gl) {
      this.checkSize(bitmap.width, bitmap.height, (4 * 4) / 3)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.texture!)
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
      gl.generateMipmap(gl.TEXTURE_2D)
      this.uploadedSourceGpuBytes = Math.ceil((bitmap.width * bitmap.height * 16) / 3)
    }
  }
  private discardDraft() {
    this.endTextureDraft()
    if (!this.draft && !this.draftMaskAtlas) return
    const bytes = {
      ramBytes: this.draftMaskBytes * 3 + this.draftMaskReservation.ramBytes,
      vramBytes: this.optionalGpuBytes,
    }
    this.draftMaskAtlas?.dispose()
    const drain = Promise.all([glCompletion(this.gl!), this.draftMaskAtlas?.whenDisposed]).then(
      () => {
        if (this.draftDrain === drain) this.draftDrain = undefined
      },
    )
    this.draftDrain = drain
    imageResourceOwners.register(() => bytes).retire(drain)
    if (this.draftMaskTexture) this.gl!.deleteTexture(this.draftMaskTexture)
    this.draftMaskAtlas = undefined
    this.draftMaskTexture = undefined
    this.draftMaskUploaded = undefined
    this.draftMaskBytes = 0
    this.draftMaskReservation = { ramBytes: 0, vramBytes: 0 }
    this.draft?.dispose()
    this.draft = undefined
    this.draftBytes = 0
  }
  private checkSize(width: number, height: number, bytes: number, viewport: Size = this.canvas) {
    const gl = this.gl!
    const edge = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    if (width > edge || height > edge)
      throw new Error(
        `The ${width} × ${height} preview exceeds this GPU's ${edge}-pixel texture limit.`,
      )
    let required = rasterPreviewGpuBytes(
      viewport,
      Math.max(
        width * height * bytes,
        this.uploadedSourceGpuBytes +
          Math.ceil(((this.beforeSource?.data.byteLength ?? 0) * 4) / 3),
      ),
      this.creativeBytes +
        this.localMaskBytes +
        this.localMaskBaseReservation.vramBytes +
        this.histogramBytes +
        this.clippingReservation.vramBytes +
        this.optionalGpuBytes +
        this.preparedGpuBytes +
        this.retiringBeforeBytes,
    )
    const budget = this.budget!
    let reserved = budget.reservedSlot ? 0 : liveRendererImageBytes(this.imageOwner).vramBytes
    if (this.draft && required > budget.gpuBytes - reserved) {
      required -= this.optionalGpuBytes
      this.discardDraft()
    }
    const shortfall = required - (budget.gpuBytes - reserved)
    if (shortfall > 0 && required <= budget.gpuBytes)
      reserved -= reclaimIdlePresentationBitmaps(shortfall)
    requireRasterPreviewBudget(
      { width, height },
      required,
      !!this.working?.preparedMasks,
      budget.gpuBytes,
      reserved,
    )
  }
  setWorking(frame: WorkingFrame) {
    if (!this.gl) throw new Error('Floating-point GPU raster presentation is unavailable.')
    if (this.working === frame) return
    this.discardDraft()
    this.draftDeclined = false
    this.completedGeometry = undefined
    this.histogramPublished = ''
    if (this.histogramBusy) this.histogramQueued = true
    this.clippingPublished = ''
    this.clippingRequested = ''
    delete this.canvas.dataset.clippingMaskSha256
    delete this.canvas.dataset.clippingInputKey
    if (this.clippingBusy) this.clippingQueued = true
    if (this.working) {
      if (this.beforeSource) {
        this.comparisonRequired = true
        this.replaceComparisonSource()
      }
      this.releaseBorrowedBitmap?.()
      this.releaseBorrowedBitmap = undefined
      this.bitmap = undefined
    }
    this.working = frame
    if (frame.preparedMasks || this.preparedOverlay || this.preparedPending) {
      this.loadPreparedOverlay(frame, () => this.uploadWorking(frame))
    } else {
      this.uploadWorking(frame)
      this.canvas.dataset.editing = 'ready'
    }
  }

  private uploadWorking(frame: WorkingFrame) {
    const gl = this.gl
    if (gl) {
      this.checkSize(frame.width, frame.height, RASTER_FLOAT_MIP_BYTES_PER_PIXEL)
      if (
        frame.preparedMasks &&
        frame.sourceSha256 === frame.preparedMasks.parentSha256 &&
        this.uploadedRaster?.deref() === frame.data
      )
        return
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.texture!)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        frame.width,
        frame.height,
        0,
        gl.RGBA,
        gl.FLOAT,
        frame.data,
      )
      gl.generateMipmap(gl.TEXTURE_2D)
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Preview texture upload failed.')
      this.uploadedRaster = new WeakRef(frame.data)
      this.uploadedSourceGpuBytes = Math.ceil((frame.data.byteLength * 4) / 3)
    }
  }

  private loadPreparedOverlay(frame: WorkingFrame, upload: () => void) {
    this.preparedController?.abort()
    const previous = this.preparedWork?.catch(() => undefined),
      retiring = this.preparedOverlay
    this.preparedOverlay = undefined
    this.preparedFailedFrame = undefined
    this.preparedPending = true
    this.canvas.dataset.editing = 'loading'
    const controller = new AbortController()
    this.preparedController = controller
    const work = (async () => {
      await previous
      const reuse =
        frame.preparedMasks &&
        retiring &&
        retiring.width === frame.width &&
        retiring.height === frame.height &&
        retiring.descriptor.parentSha256 === frame.sourceSha256
          ? retiring
          : undefined
      if (!reuse) {
        await retiring?.dispose()
        this.preparedGpuBytes = 0
        this.preparedRamBytes = 0
      }
      if (this.disposed || this.working !== frame || controller.signal.aborted) return
      upload()
      if (frame.preparedMasks) {
        const memory = rasterOverlayBytes(frame.width, frame.height)
        this.preparedGpuBytes = memory.pending
        this.preparedRamBytes = memory.ram
        this.checkSize(frame.width, frame.height, ((16 * 4) / 3) * (this.beforeSource ? 2 : 1))
        this.canvas.dataset.preparedMaskState = 'loading'
        const overlay = await PreparedRasterOverlay.create(
          this.gl!,
          frame,
          controller.signal,
          reuse,
        )
        if (this.disposed || this.working !== frame || controller.signal.aborted) {
          await overlay.dispose()
          return
        }
        this.preparedOverlay = overlay
        this.preparedGpuBytes = overlay.bytes
        this.preparedRamBytes = JSON.stringify(overlay.descriptor).length * 2 + 4096
        this.canvas.dataset.preparedMaskKey = overlay.descriptor.key
        this.canvas.dataset.preparedMaskState = 'ready'
      } else {
        delete this.canvas.dataset.preparedMaskKey
        delete this.canvas.dataset.preparedMaskState
      }
      this.preparedPending = false
      this.canvas.dataset.editing = 'ready'
      this.redrawLatest()
    })()
      .finally(() => retiring?.dispose())
      .catch((error: unknown) => {
        if (this.disposed || this.working !== frame || controller.signal.aborted) return
        this.preparedGpuBytes = 0
        this.preparedRamBytes = 0
        this.preparedPending = false
        this.preparedFailedFrame = frame
        this.canvas.dataset.preparedMaskState = 'failed'
        this.lost(String(error))
      })
    this.preparedWork = work
  }

  /** The supplied baseline has already passed the main comparison identity and float checks. */
  setComparisonSource(frame: WorkingFrame | null, required = true) {
    // Exact source aliasing needs neither a second upload nor a worker clone.
    if (frame === this.working) {
      frame = null
      required = false
    }
    if (
      frame &&
      (!this.working ||
        frame.hdr ||
        this.working.hdr ||
        frame.width !== this.working.width ||
        frame.height !== this.working.height ||
        frame.data.byteLength !== frame.width * frame.height * 16 ||
        JSON.stringify(frame.transform) !== JSON.stringify(this.working.transform))
    )
      throw new Error('The raster comparison source does not match its edited frame.')
    const changed = this.beforeSource !== (frame ?? undefined)
    if (!changed && this.comparisonRequired === required) return
    const gl = this.gl
    if (gl && frame && changed)
      this.checkSize(frame.width, frame.height, ((16 * 4) / 3) * (this.beforeSource ? 3 : 2))
    this.comparisonRequired = required
    if (changed) {
      try {
        this.replaceComparisonSource(frame ?? undefined)
      } catch (error) {
        if (this.comparison.mode !== 'after') {
          this.canvas.dataset.comparisonLoading = 'true'
          this.canvas.style.visibility = 'hidden'
        }
        throw error
      }
    }
    this.redrawLatest()
  }
  private replaceComparisonSource(frame?: WorkingFrame) {
    const gl = this.gl
    if (this.beforeTexture && gl) {
      const old = this.beforeTexture,
        bytes = Math.ceil((this.beforeSource!.data.byteLength * 4) / 3)
      this.retiringBeforeBytes += bytes
      gl.deleteTexture(old)
      void glCompletion(gl).finally(() => {
        this.retiringBeforeBytes -= bytes
      })
    }
    this.beforeTexture = undefined
    this.beforeSource = frame

    this.clearCreativePreparation()
    if (this.creativeProgram) gl?.deleteProgram(this.creativeProgram)
    this.creativeProgram = undefined
    this.uploadedCurves = undefined
    this.creativeBytes = 0
    this.creativeFailed = false
    if (this.spatialProgram) gl?.deleteProgram(this.spatialProgram)
    this.spatialProgram = undefined
    if (gl && frame) {
      const texture = gl.createTexture()
      if (!texture) throw new Error('The raster comparison texture is unavailable.')
      this.beforeTexture = texture
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        frame.width,
        frame.height,
        0,
        gl.RGBA,
        gl.FLOAT,
        frame.data,
      )
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.texture!)
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Raster comparison texture upload failed.')
      const program = gl.createProgram()!
      for (const [kind, code] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, comparisonFragment(fragment)],
      ] as const) {
        const shader = gl.createShader(kind)!
        gl.shaderSource(shader, code)
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          gl.deleteShader(shader)
          gl.deleteProgram(program)
          throw new Error('Raster comparison program failed.')
        }
        gl.attachShader(program, shader)
        gl.deleteShader(shader)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program)
        throw new Error('Raster comparison program failed.')
      }
      this.spatialProgram = program
    }
  }
  setComparison(mode: ComparisonMode, split: number) {
    this.comparison = { mode, split }
  }
  setClippingEnabled(enabled: boolean, context?: string) {
    const changedContext = context !== this.clippingContext
    if (enabled === this.clippingEnabled && !changedContext) return
    const previousContext = this.clippingContext
    this.clippingEnabled = enabled
    this.clippingContext = context
    this.clippingPublished = ''
    this.clippingRequested = ''
    delete this.canvas.dataset.clippingMaskSha256
    delete this.canvas.dataset.clippingInputKey
    this.clipping(undefined, previousContext)
    this.clippingFailed(undefined, previousContext)
    // A context change precedes the caller's matching draw. Repainting the
    // retained view here would bind old pixels/settings to the new context.
    if (enabled && !changedContext) this.redrawLatest()
  }
  private redrawLatest() {
    if (this.draftGesture) return
    const latest = this.view
    if (latest && latest.clippingContext === this.clippingContext)
      this.draw(latest.image, latest.viewport, latest.view, latest.parameters)
  }
  /** Texture-only photos keep the ordinary photograph shader. Analysis alone uses
   * the existing native-sample program plus the same prepared overlay. */
  private prepareTextureAnalysis(
    image: Size,
    viewport: Size,
    view: View,
    parameters: AdjustmentParameters,
  ): WebGLProgram | undefined {
    const gl = this.gl!,
      program = this.prepareCreativeProgram()
    if (!program) {
      this.statisticsPending(true)
      return
    }
    const plan = emptyMaskAtlas
    this.localMaskBaseAtlas ??= new WebGlMaskBaseAtlas(gl)
    this.localMaskBaseReservation = {
      ramBytes: plan.decodeBytes + plan.uploadBytes,
      vramBytes: Math.max(plan.bytes, this.localMaskBaseAtlas.bytes) + plan.uploadBytes,
    }
    if (!this.localMaskBaseAtlas.ready(plan, () => this.redrawLatest(), this.lost)) return
    const location = (name: string) => gl.getUniformLocation(program, name)
    gl.useProgram(program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture!)
    gl.uniform1i(location('pixels'), 0)
    gl.uniform1i(location('localMaskData'), 0)
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.localMaskBaseAtlas.texture!)
    gl.uniform1i(location('localMaskBaseAtlas'), 3)
    gl.uniform1i(location('localMasksActive'), 0)
    if (this.beforeTexture) {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.beforeTexture)
      gl.uniform1i(location('beforePixels'), 1)
    }
    const colour =
      prepareCreativeColor(parameters) ??
      prepareCreativeColor({ ...parameters, colorMixer: neutralColorMixer })!
    gl.uniform4fv(location('creativeColorData[0]'), packCreativeColor(colour))
    const curves = preparedToneCurves(parameters.curves)
    gl.uniform4fv(location('toneCurveData[0]'), packToneCurves(curves))
    this.uploadedCurves = curves
    gl.uniform2f(location('viewport'), viewport.width, viewport.height)
    gl.uniform2f(location('imageSize'), image.width, image.height)
    gl.uniform2f(location('pan'), view.x, view.y)
    gl.uniform1f(location('scale'), view.scale)
    gl.uniform1f(location('dpr'), window.devicePixelRatio || 1)
    gl.uniform1f(location('exposureEv'), parameters.exposureEv)
    gl.uniform1f(location('contrast'), parameters.contrast)
    gl.uniform1f(location('highlights'), parameters.highlights)
    gl.uniform1f(location('shadows'), parameters.shadows)
    gl.uniform1f(location('whites'), parameters.whites)
    gl.uniform1f(location('blacks'), parameters.blacks)
    gl.uniform2f(location('colorIntensity'), parameters.saturation, parameters.vibrance)
    const wb = whiteBalanceMatrix(parameters.whiteBalance, this.working?.transform.whiteBalance),
      matrix = wb ?? identityMatrix
    gl.uniformMatrix3fv(
      location('whiteBalance'),
      false,
      [0, 3, 6, 1, 4, 7, 2, 5, 8].map((i) => matrix[i]),
    )
    gl.uniform1i(location('customWb'), Number(!!wb))
    gl.uniform1i(location('comparison'), 0)
    gl.uniform1f(location('split'), this.comparison.split)
    gl.uniform1i(location('working'), 1)
    const transform = this.working!.transform
    gl.uniform3f(location('transform'), transform.white, transform.threshold, transform.offset)
    gl.uniform1i(location('quantize'), Number(transform.quantize))
    gl.uniform1i(location('maskValidation'), 0)
    gl.uniform1i(location('histogramPass'), 0)
    gl.uniform1i(location('clippingPass'), 0)
    return program
  }
  private uploadMaskData(plan: PreviewMaskPlan) {
    const gl = this.gl!
    const packed = plan.packed
    const height = Math.ceil(packed.length / 4 / MASK_GPU_TEXTURE_WIDTH)
    if (height > gl.getParameter(gl.MAX_TEXTURE_SIZE))
      throw new Error('Local mask geometry exceeds GPU texture limits.')
    const data = new Float32Array(height * MASK_GPU_TEXTURE_WIDTH * 4)
    data.set(packed)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      MASK_GPU_TEXTURE_WIDTH,
      height,
      0,
      gl.RGBA,
      gl.FLOAT,
      data,
    )
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  }
  /** Called after the real mask upload, canvas, histogram and clipping
   * reservations. Optional feedback cannot cause any of those to fail. */
  private prepareDraft(image: Size, parameters: AdjustmentParameters) {
    const gl = this.gl!
    if (
      this.draft ||
      this.draftDrain ||
      this.draftDeclined ||
      !this.draftProgramSource ||
      !this.preparedOverlay ||
      this.budget?.editorAdapter === undefined ||
      !this.view?.view.fit ||
      this.comparison.mode !== 'after' ||
      !parameters.localMasks ||
      !this.histogramBytes
    )
      return
    const plan = rasterDraftPlan(image, parameters.localMasks)
    if (!plan) return
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)
      throw new Error('GPU raster presentation failed.')
    try {
      const reserved = liveRendererImageBytes(this.imageOwner).vramBytes
      // Analysis on a Texture-only image uses an empty point atlas. Allow
      // for its ordered descriptors and real coverage before preparing GL.
      const packet = this.localMaskPlans.prepare(parameters, image, true)!
      const packetBytes =
        Math.ceil(packet.packed.byteLength / (16 * MASK_GPU_TEXTURE_WIDTH)) *
        16 *
        MASK_GPU_TEXTURE_WIDTH
      const shared = this.localMaskBaseAtlas?.has(packet.atlas)
      const extra = packetBytes + (shared ? 0 : packet.atlas.bytes + packet.atlas.uploadBytes)
      const required = Math.max(
        this.imageBytes().vramBytes,
        rasterPreviewGpuBytes(
          this.canvas,
          this.uploadedSourceGpuBytes,
          this.creativeBytes +
            this.localMaskBytes +
            this.histogramBytes +
            this.localMaskBaseReservation.vramBytes +
            this.clippingReservation.vramBytes +
            this.preparedGpuBytes +
            this.retiringBeforeBytes,
        ),
      )
      if (required + extra + plan.bytes + reserved > this.budget.gpuBytes) return
      this.draft = new RasterTextureDraft(gl, this.draftProgramSource, plan)
      this.draftBytes = plan.bytes
      this.draftMaskBytes = packetBytes
      // Prime the private packet outside the first input. Global controls
      // reuse it unchanged; numeric edits patch only their changed vectors.
      this.draftMaskTexture = gl.createTexture() ?? undefined
      if (!this.draftMaskTexture) throw new Error('Texture draft packet allocation failed.')
      gl.activeTexture(gl.TEXTURE2)
      try {
        gl.bindTexture(gl.TEXTURE_2D, this.draftMaskTexture)
        this.uploadMaskData(packet)
        if (gl.getError() !== gl.NO_ERROR) throw new Error('Texture draft packet upload failed.')
        this.draftMaskUploaded = packet
      } finally {
        gl.bindTexture(gl.TEXTURE_2D, this.localMaskTexture ?? null)
      }
      if (!shared)
        this.draftMaskReservation = {
          ramBytes: packet.atlas.decodeBytes + packet.atlas.uploadBytes,
          vramBytes: packet.atlas.bytes + packet.atlas.uploadBytes,
        }
    } catch (error) {
      this.discardDraft()
      if (gl.isContextLost()) throw error
      this.draftDeclined = true
      this.canvas.dataset.textureDraftError = String(error)
    }
  }
  /** One in-flight GL submission. Inputs arriving before its fence replace
   * only the pending request, never the pixels of a newer gesture. */
  drawTextureDraft(parameters: AdjustmentParameters, owner: DraftOwner) {
    const base = this.view
    const numeric = previewValues(parameters.localMasks)
    if (
      !this.draft ||
      !base ||
      !base.view.fit ||
      this.comparison.mode !== 'after' ||
      !this.preparedOverlay ||
      this.preparedPending ||
      this.disposed ||
      this.releasedDraft ||
      base.parameters.localMasks !== (numeric?.base ?? parameters.localMasks)
    )
      return
    const snapshot = snapshotPresentationParameters({
      ...parameters,
      maskGeometry: base.parameters.maskGeometry,
    })
    const local = numeric && snapshot.localMasks![numeric.index]
    if (local && (!local.enabled || (local.texture && !numeric.base[numeric.index].texture))) return
    const gesture = (this.draftGesture ??= crypto.randomUUID())
    const draft = this.draft
    const captured = { ...owner }
    const draw = () => {
      if (
        this.pendingTexture !== draw ||
        this.view !== base ||
        draft !== this.draft ||
        gesture !== this.draftGesture ||
        this.disposed ||
        this.comparison.mode !== 'after'
      )
        return
      try {
        this.render(base.image, base.viewport, base.view, snapshot, { draft, owner: captured })
      } catch (error) {
        if (this.gl?.isContextLost()) {
          this.lost(String(error))
          return
        }
        this.canvas.dataset.textureDraftError = String(error)
        this.draftDeclined = true
        this.discardDraft()
        this.redrawLatest()
      }
    }
    this.pendingTexture = draw
    this.drafts.request(draw, 'interactive')
    this.submitDraft()
  }
  /** Pointer-up may beat the first fence. Submit at most one final snapshot
   * in order on the same GL queue, before React detaches the canvas. No old
   * completion is then able to draw on the handoff or a new presenter. */
  commitTextureDraft() {
    if (!this.draftGesture || this.disposed || this.releasedDraft) return
    this.drafts.invalidate()
    this.releasedDraft = true
    this.pendingTexture?.()
  }
  private submitDraft() {
    const next = this.drafts.take()
    if (!next) return
    const gl = this.gl
    if (!gl || this.disposed) {
      this.drafts.finish(next)
      return
    }
    try {
      next.value()
    } catch (error) {
      this.endTextureDraft()
      this.lost(String(error))
    } finally {
      // Queue completion alone does not mean the browser has composited the
      // buffer. Give a completed draw one paint opportunity before reuse.
      void glCompletion(gl).then(() => {
        if (this.disposed) return
        requestAnimationFrame(() =>
          setTimeout(() => {
            this.drafts.finish(next)
            if (!this.disposed && this.drafts.hasPending) this.submitDraft()
          }, 0),
        )
      })
    }
  }
  endTextureDraft() {
    if (!this.draftGesture) return
    this.releasedDraft = false
    this.pendingTexture = undefined
    this.draftGesture = undefined
    this.drafts.invalidate()
    delete this.canvas.dataset.textureDraft
  }
  draw(image: Size, viewport: Size, view: View, input: AdjustmentParameters) {
    if (this.disposed) return
    this.endTextureDraft()
    if (
      this.gl &&
      !this.preparedOverlay &&
      this.comparison.mode === 'after' &&
      view.fit &&
      this.canvas.dataset.gesturing === 'true' &&
      previewValues(input.localMasks)
    ) {
      const frame = this.working
      const parameters = snapshotPresentationParameters(input)
      this.drafts.request(() => {
        if (this.working === frame && this.canvas.dataset.gesturing === 'true')
          this.render(image, viewport, view, parameters)
      }, 'interactive')
      this.submitDraft()
      return
    }
    this.drafts.invalidate()
    this.render(image, viewport, view, input)
  }
  private draftSerial = 0
  private render(
    image: Size,
    viewport: Size,
    view: View,
    input: AdjustmentParameters,
    feedback?: { draft: RasterTextureDraft; owner: DraftOwner },
  ) {
    if (this.disposed || !viewport.width || !viewport.height) return
    const draft = feedback?.draft
    const parameters = snapshotPresentationParameters(input)
    if (!draft)
      this.view = { image, viewport, view, parameters, clippingContext: this.clippingContext }
    if (
      this.preparedPending ||
      (this.preparedFailedFrame && this.preparedFailedFrame === this.working)
    )
      return
    if (
      !draft &&
      this.preparedOverlay &&
      this.preparedOverlay.descriptor.pointKey !== adjustmentPixelKey(parameters)
    ) {
      this.canvas.dataset.preparedMaskState = 'stale'
      return
    }
    const waiting =
      this.comparison.mode !== 'after' &&
      (this.comparisonRequired || !!this.beforeSource) &&
      (!this.beforeSource || !this.beforeTexture || !this.spatialProgram)
    this.canvas.dataset.comparisonLoading = String(waiting)
    const sourceWaiting = !this.bitmap && (!this.gl || !this.working)
    this.canvas.style.visibility = waiting || sourceWaiting ? 'hidden' : ''
    if (waiting || sourceWaiting) return
    const curves = preparedToneCurves(parameters.curves)
    const maskPlan =
      this.gl && this.working && this.comparison.mode !== 'before'
        ? this.localMaskPlans.prepare(parameters, image, !!draft)
        : undefined
    const masks = !!maskPlan
    if (!draft) this.localMaskBaseKey = maskPlan?.atlas.key ?? ''
    const gl = this.gl,
      colour =
        prepareCreativeColor(parameters) ??
        prepareCreativeColor({ ...parameters, colorMixer: neutralColorMixer })!,
      creative =
        gl &&
        this.working &&
        this.comparison.mode !== 'before' &&
        (creativeColorActive(colour) || !curves.identity || masks),
      program =
        draft?.program ??
        (creative ? this.prepareCreativeProgram() : (this.spatialProgram ?? this.program))
    if (creative && !program) {
      this.view = {
        image: { ...image },
        viewport: { ...viewport },
        view: { ...view },
        parameters,
        clippingContext: this.clippingContext,
      }
      return
    }
    const dpr = window.devicePixelRatio || 1
    let atlas: WebGlMaskBaseAtlas | undefined
    if (gl && creative) {
      const plan = maskPlan?.atlas ?? emptyMaskAtlas
      atlas =
        draft && !this.localMaskBaseAtlas?.has(plan)
          ? (this.draftMaskAtlas ??= new WebGlMaskBaseAtlas(gl))
          : (this.localMaskBaseAtlas ??= new WebGlMaskBaseAtlas(gl))
      if (!draft)
        this.localMaskBaseReservation = {
          ramBytes: plan.decodeBytes + plan.uploadBytes,
          vramBytes: Math.max(plan.bytes, atlas.bytes) + plan.uploadBytes,
        }
      if (atlas === this.draftMaskAtlas)
        this.draftMaskReservation = {
          ramBytes: plan.decodeBytes + plan.uploadBytes,
          vramBytes: Math.max(plan.bytes, atlas.bytes) + plan.uploadBytes,
        }
      this.checkSize(image.width, image.height, ((16 * 4) / 3) * (this.beforeSource ? 2 : 1))
      if (draft && draft !== this.draft) return
      const ready = atlas.ready(
        plan,
        () => {
          const latest = this.view
          if (latest && !this.disposed) {
            try {
              if (draft) {
                if (this.draft === draft) this.pendingTexture?.()
              } else this.redrawLatest()
            } catch (error) {
              this.lost(String(error))
            }
          }
        },
        draft
          ? (reason) => {
              if (this.disposed || draft !== this.draft) return
              this.canvas.dataset.textureDraftError = reason
              this.draftDeclined = true
              this.discardDraft()
              this.redrawLatest()
            }
          : this.lost,
      )
      if (!draft) this.canvas.dataset.localMasksLoading = String(!ready)
      if (!ready) {
        // A numeric gesture can activate an atlas for the first time.
        // Keep the already painted Fit, never an unmasked interim draw.
        const held =
          this.completedGeometry?.view.fit &&
          view.fit &&
          this.comparison.mode === 'after' &&
          (draft || previewValues(parameters.localMasks))
        if (!held) this.canvas.style.visibility = 'hidden'
        return
      }
    }
    const width = Math.max(1, Math.round(viewport.width * dpr)),
      height = Math.max(1, Math.round(viewport.height * dpr))
    if (gl && (this.canvas.width !== width || this.canvas.height !== height))
      this.checkSize(
        image.width,
        image.height,
        this.working ? RASTER_FLOAT_MIP_BYTES_PER_PIXEL : 16 / 3,
        { width, height },
      )
    if (this.draftDrain && (this.canvas.width !== width || this.canvas.height !== height)) {
      const waiting = this.view
      void this.draftDrain
        .then(() => {
          if (!this.disposed && waiting === this.view) this.redrawLatest()
        })
        .catch((error) => this.lost(String(error)))
      return
    }
    if (this.canvas.width !== width) this.canvas.width = width
    if (this.canvas.height !== height) this.canvas.height = height
    if (gl && program) {
      if (draft && draft !== this.draft) return
      gl.viewport(0, 0, width, height)
      gl.useProgram(program)
      const location = (name: string) => gl.getUniformLocation(program, name)
      if (creative) {
        gl.uniform1i(location('histogramPass'), 0)
        gl.uniform1i(location('clippingPass'), 0)
        gl.uniform1i(location('localMasksActive'), Number(masks))
        gl.activeTexture(gl.TEXTURE3)
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, atlas!.texture!)
        gl.uniform1i(location('localMaskBaseAtlas'), 3)
        if (maskPlan) {
          gl.activeTexture(gl.TEXTURE2)
          const texture = draft
            ? (this.draftMaskTexture ??= gl.createTexture() ?? undefined)
            : (this.localMaskTexture ??= gl.createTexture() ?? undefined)
          if (!texture) throw new Error('Local mask GPU texture allocation failed.')
          gl.bindTexture(gl.TEXTURE_2D, texture)
          const uploaded = draft ? this.draftMaskUploaded : this.localMaskUploaded
          if (uploaded !== maskPlan) {
            const writes = maskValueWrites(uploaded, maskPlan)
            if (writes) {
              for (const { offset, data } of writes) {
                const texel = offset / 4
                gl.texSubImage2D(
                  gl.TEXTURE_2D,
                  0,
                  texel % MASK_GPU_TEXTURE_WIDTH,
                  Math.floor(texel / MASK_GPU_TEXTURE_WIDTH),
                  1,
                  1,
                  gl.RGBA,
                  gl.FLOAT,
                  data,
                )
              }
            } else {
              const packetBytes =
                Math.ceil(maskPlan.packed.byteLength / (16 * MASK_GPU_TEXTURE_WIDTH)) *
                16 *
                MASK_GPU_TEXTURE_WIDTH
              if (draft) this.draftMaskBytes = packetBytes
              else this.localMaskBytes = packetBytes
              this.checkSize(
                image.width,
                image.height,
                ((16 * 4) / 3) * (this.beforeSource ? 2 : 1),
              )
              if (draft && draft !== this.draft) return
              this.uploadMaskData(maskPlan)
            }
            if (draft) this.draftMaskUploaded = maskPlan
            else this.localMaskUploaded = maskPlan
          }
          gl.uniform1i(location('localMaskData'), 2)
        }
      }
      if (creative) gl.uniform4fv(location('creativeColorData[0]'), packCreativeColor(colour!))
      // Uniform values belong to the linked program, not the GL context.
      // A draft neither inherits nor invalidates the canonical curve upload.
      if (creative && (draft || this.uploadedCurves !== curves)) {
        gl.uniform4fv(location('toneCurveData[0]'), packToneCurves(curves))
        if (!draft) this.uploadedCurves = curves
      }
      const bindPresentation = (activeProgram: WebGLProgram, mode: ComparisonMode) => {
        gl.useProgram(activeProgram)
        const location = (name: string) => gl.getUniformLocation(activeProgram, name)
        if (this.beforeTexture) {
          gl.activeTexture(gl.TEXTURE1)
          gl.bindTexture(gl.TEXTURE_2D, this.beforeTexture)
          gl.uniform1i(location('beforePixels'), 1)
          gl.texParameteri(
            gl.TEXTURE_2D,
            gl.TEXTURE_MAG_FILTER,
            view.scale < 1 ? gl.LINEAR : gl.NEAREST,
          )
        }
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, this.texture!)
        gl.uniform1i(location('pixels'), 0)
        gl.uniform2f(location('viewport'), viewport.width, viewport.height)
        gl.uniform2f(location('imageSize'), image.width, image.height)
        gl.uniform2f(location('pan'), view.x, view.y)
        gl.uniform1f(location('scale'), view.scale)
        gl.uniform1f(location('dpr'), dpr)
        gl.uniform1f(location('exposureEv'), parameters.exposureEv)
        gl.uniform1f(location('contrast'), parameters.contrast)
        gl.uniform1f(location('highlights'), parameters.highlights)
        gl.uniform1f(location('shadows'), parameters.shadows)
        gl.uniform1f(location('whites'), parameters.whites)
        gl.uniform1f(location('blacks'), parameters.blacks)
        gl.uniform2f(location('colorIntensity'), parameters.saturation, parameters.vibrance)
        const wb = whiteBalanceMatrix(parameters.whiteBalance, this.working?.transform.whiteBalance)
        const matrix = wb ?? identityMatrix
        gl.uniformMatrix3fv(
          location('whiteBalance'),
          false,
          [0, 3, 6, 1, 4, 7, 2, 5, 8].map((i) => matrix[i]),
        )
        gl.uniform1i(location('customWb'), Number(!!wb))
        gl.uniform1i(location('comparison'), mode === 'before' ? 1 : mode === 'split' ? 2 : 0)
        gl.uniform1f(location('split'), this.comparison.split)
        gl.uniform1i(location('working'), Number(!!this.working))
        if (this.working) {
          const t = this.working.transform
          gl.uniform3f(location('transform'), t.white, t.threshold, t.offset)
          gl.uniform1i(location('quantize'), Number(t.quantize))
        }
        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_MAG_FILTER,
          view.scale < 1 ? gl.LINEAR : gl.NEAREST,
        )
      }
      bindPresentation(program, this.comparison.mode)
      if (draft && draft !== this.draft) return
      draft?.prepare(image, parameters)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (!draft && this.preparedOverlay && this.working)
        this.preparedOverlay.draw(image, viewport, view, this.working.transform, this.comparison)
      if (creative && this.comparison.mode === 'split') {
        // Full Before and split Before share the same program, source and sampling.
        // A creative shader's Before branch can produce different filtered pixels.
        const beforeProgram = this.spatialProgram ?? this.program
        if (!beforeProgram) throw new Error('Raster comparison program unavailable.')
        const enabled = gl.isEnabled(gl.SCISSOR_TEST),
          box = gl.getParameter(gl.SCISSOR_BOX) as Int32Array,
          active = gl.getParameter(gl.ACTIVE_TEXTURE) as number,
          columns = Math.max(
            0,
            Math.min(width, Math.ceil(viewport.width * dpr * this.comparison.split - 0.5)),
          ),
          left = enabled ? Math.max(0, box[0]) : 0,
          bottom = enabled ? Math.max(0, box[1]) : 0,
          right = enabled ? Math.min(columns, box[0] + box[2]) : columns,
          top = enabled ? Math.min(height, box[1] + box[3]) : height
        try {
          gl.enable(gl.SCISSOR_TEST)
          gl.scissor(left, bottom, Math.max(0, right - left), Math.max(0, top - bottom))
          bindPresentation(beforeProgram, 'before')
          gl.drawArrays(gl.TRIANGLES, 0, 3)
        } finally {
          gl.scissor(box[0], box[1], box[2], box[3])
          if (!enabled) gl.disable(gl.SCISSOR_TEST)
          gl.useProgram(program)
          gl.activeTexture(active)
        }
      }
      const comparisonValidationKey = JSON.stringify([
        adjustmentPixelKey(parameters),
        image,
        viewport,
        view,
      ])
      if (
        masks &&
        creative &&
        !this.localMaskQuery &&
        (!this.comparisonReadOnly || this.comparisonValidatedKey !== comparisonValidationKey)
      ) {
        const query = gl.createQuery()
        if (!query) throw new Error('Local adjustment validation query allocation failed.')
        const validationKey = JSON.stringify([
            adjustmentPixelKey(parameters),
            image,
            viewport,
            view,
          ]),
          validatedSource = this.working
        this.localMaskQuery = query
        gl.uniform1i(location('maskValidation'), 1)
        gl.colorMask(false, false, false, false)
        gl.beginQuery(gl.ANY_SAMPLES_PASSED, query)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.endQuery(gl.ANY_SAMPLES_PASSED)
        gl.colorMask(true, true, true, true)
        gl.uniform1i(location('maskValidation'), 0)
        const poll = () => {
          this.localMaskQueryTimer = undefined
          if (this.disposed || gl.isContextLost() || this.localMaskQuery !== query) return
          if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
            this.localMaskQueryTimer = setTimeout(poll, 1)
            return
          }
          const invalid = Boolean(gl.getQueryParameter(query, gl.QUERY_RESULT))
          gl.deleteQuery(query)
          this.localMaskQuery = undefined
          const latest = this.view,
            currentKey =
              latest &&
              JSON.stringify([
                adjustmentPixelKey(latest.parameters),
                latest.image,
                latest.viewport,
                latest.view,
              ])
          if (
            this.working === validatedSource &&
            (draft || currentKey === validationKey) &&
            invalid
          )
            this.lost(
              'Local adjustment processing produced non-finite pixels. Reduce the local adjustments.',
            )
          else if (this.comparisonReadOnly && latest && currentKey === validationKey) {
            this.comparisonValidatedKey = validationKey
            this.redrawLatest()
          } else if (latest && (this.working !== validatedSource || currentKey !== validationKey))
            this.redrawLatest()
        }
        this.localMaskQueryTimer = setTimeout(poll, 1)
      }
      // Drafts never advance normal receipts, geometry, analysis or the
      // prepared overlay. The original drawing buffer can stay for handoff.
      if (feedback) {
        this.pendingTexture = undefined
        const numeric = previewValues(parameters.localMasks)
        const local = numeric && parameters.localMasks![numeric.index]
        this.canvas.dataset.textureDraft = JSON.stringify({
          ...feedback.owner,
          gesture: this.draftGesture,
          serial: ++this.draftSerial,
          exposure: parameters.exposureEv,
          local: local && {
            id: local.id,
            Exposure: local.light.exposureEv,
            Saturation: local.color.saturation,
            Texture: local.texture ?? 0,
          },
          recipe: adjustmentPixelKey({
            ...parameters,
            localMasks: undefined,
            maskGeometry: undefined,
          }),
          dpr,
          width,
          height,
          stack: this.preparedOverlay!.descriptor.key,
        })
        return
      }
      if (
        !this.comparisonReadOnly &&
        (masks || this.preparedOverlay) &&
        this.comparison.mode !== 'before'
      ) {
        const analysisProgram = creative
          ? program
          : this.prepareTextureAnalysis(image, viewport, view, pointOnlyMaskAdjustments(parameters))
        if (!analysisProgram) return
        try {
          this.requestHistogram(image, parameters, analysisProgram)
        } catch (error) {
          this.statisticsPending(false)
          this.statisticsFailed(String(error))
        }
        if (this.clippingEnabled) {
          if (!curves.identity) {
            this.clipping(undefined, this.clippingContext)
            this.clippingFailed(
              'Clipping overlays with active curves require a qualified GPU mask path. The photograph and histogram remain available.',
              this.clippingContext,
            )
          } else {
            try {
              this.requestClipping(image, parameters, analysisProgram)
            } catch (error) {
              this.clipping(undefined, this.clippingContext)
              this.clippingFailed(String(error), this.clippingContext)
            }
          }
        }
        gl.useProgram(program)
        this.prepareDraft(image, parameters)
      } else {
        this.histogramQueued = false
        this.histogramPublished = ''
        this.statisticsFailed(undefined)
        this.clippingQueued = false
        this.clippingPublished = ''
        this.clippingRequested = ''
        this.clippingFailed(undefined, this.clippingContext)
      }
    } else if (this.context && this.bitmap) {
      const context = this.context
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, viewport.width, viewport.height)
      context.imageSmoothingEnabled = view.scale < 1
      const left = (viewport.width - image.width * view.scale) / 2 + view.x
      const top = (viewport.height - image.height * view.scale) / 2 + view.y
      context.drawImage(this.bitmap, left, top, image.width * view.scale, image.height * view.scale)
      drawPixelGrid(context, image, viewport, view)
    }
    if (this.comparisonReadOnly && this.localMaskQuery) return
    this.canvas.dataset.whiteBalance = JSON.stringify(
      parameters.whiteBalance ?? { mode: 'as-shot' },
    )
    this.canvas.dataset.comparison = this.comparison.mode
    this.canvas.dataset.highlights = String(parameters.highlights)
    this.canvas.dataset.shadows = String(parameters.shadows)
    this.canvas.dataset.whites = String(parameters.whites)
    this.canvas.dataset.blacks = String(parameters.blacks)
    this.canvas.dataset.saturation = String(parameters.saturation)
    this.canvas.dataset.vibrance = String(parameters.vibrance)
    this.canvas.dataset.colorMixer = JSON.stringify(parameters.colorMixer ?? null)
    this.canvas.dataset.colorGrading = JSON.stringify(parameters.colorGrading ?? null)
    this.canvas.dataset.curves = JSON.stringify(parameters.curves ?? null)

    this.canvas.dataset.contrast = String(parameters.contrast)
    this.canvas.dataset.exposure = String(parameters.exposureEv)
    const serial = Number(this.canvas.dataset.presentationSerial ?? 0) + 1
    this.completedGeometry = Object.freeze({
      image: Object.freeze({ ...image }),
      viewport: Object.freeze({ ...viewport }),
      view: Object.freeze({ ...view }),
      maskGeometry: snapshotPreviewGeometry(parameters.maskGeometry),
      sourceIdentity: this.working?.identity,
      serial,
    })
    this.canvas.dataset.presentationSerial = String(serial)
    this.canvas.dataset.presentedView = JSON.stringify(view)
    this.presented()
  }
  private histogramKey(image: Size, parameters: AdjustmentParameters) {
    return `${this.working?.identity ?? ''}:${image.width}:${image.height}:${this.localMaskBaseKey}:${adjustmentPixelKey(parameters)}`
  }
  /** GPU point processing samples the complete photograph; only bounded byte binning runs on CPU. */
  private requestHistogram(image: Size, parameters: AdjustmentParameters, program: WebGLProgram) {
    const source = this.working,
      gl = this.gl
    if (!source || !gl) return
    const key = this.histogramKey(image, parameters)
    const current = () => {
      const latest = this.view
      return (
        !this.disposed &&
        this.working === source &&
        !!latest &&
        this.comparison.mode !== 'before' &&
        hasLocalMasks(latest.parameters) &&
        key === this.histogramKey(latest.image, latest.parameters)
      )
    }
    if (key === this.histogramPublished) return
    if (this.histogramBusy) {
      this.histogramQueued = true
      return
    }
    const count = Math.min(image.width * image.height, 65536),
      width = Math.min(256, count),
      height = Math.ceil(count / width),
      bytes = width * height * 4
    this.histogramBytes = bytes * 3
    this.checkSize(image.width, image.height, ((16 * 4) / 3) * (this.beforeSource ? 2 : 1))
    this.histogramTarget ??= gl.createTexture() ?? undefined
    this.histogramFramebuffer ??= gl.createFramebuffer() ?? undefined
    this.histogramReadback ??= gl.createBuffer() ?? undefined
    if (!this.histogramTarget || !this.histogramFramebuffer || !this.histogramReadback)
      throw new Error('GPU histogram allocation failed.')
    this.histogramBusy = true
    this.histogramQueued = false
    this.statisticsPending(true)
    this.statisticsFailed(undefined)
    this.canvas.dataset.analysisPending = 'true'
    const release = this.activity?.()
    const dither = gl.isEnabled(gl.DITHER)
    const query = gl.createQuery()
    if (!query) {
      release?.()
      this.histogramBusy = false
      this.statisticsPending(false)
      this.statisticsFailed('GPU histogram validation query allocation failed.')
      this.canvas.dataset.analysisPending = 'false'
      return
    }
    this.histogramQuery = query
    try {
      gl.activeTexture(gl.TEXTURE3)
      gl.bindTexture(gl.TEXTURE_2D, this.histogramTarget)
      // The fixed 256-wide row layout is determined by the byte count.
      // histogramBusy keeps this pair alive through fence and readback.
      if (this.histogramStorageBytes !== bytes) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.histogramFramebuffer)
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        gl.TEXTURE_2D,
        this.histogramTarget,
        0,
      )
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('GPU histogram framebuffer is unavailable.')
      gl.disable(gl.DITHER)
      gl.viewport(0, 0, width, height)
      gl.uniform1i(gl.getUniformLocation(program, 'histogramPass'), 1)
      gl.uniform2f(gl.getUniformLocation(program, 'histogramSize'), width, height)
      gl.uniform1f(gl.getUniformLocation(program, 'histogramCount'), count)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.uniform1i(gl.getUniformLocation(program, 'maskValidation'), 1)
      gl.colorMask(false, false, false, false)
      gl.beginQuery(gl.ANY_SAMPLES_PASSED, query)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.endQuery(gl.ANY_SAMPLES_PASSED)
      gl.colorMask(true, true, true, true)
      gl.uniform1i(gl.getUniformLocation(program, 'maskValidation'), 0)
      if (this.preparedOverlay && this.working && this.view)
        this.preparedOverlay.draw(
          image,
          this.view.viewport,
          this.view.view,
          this.working.transform,
          this.comparison,
          { width, height, count },
        )
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.histogramReadback)
      if (this.histogramStorageBytes !== bytes)
        gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0)
      if (gl.getError() !== gl.NO_ERROR) throw new Error('GPU histogram submission failed.')
      this.histogramStorageBytes = bytes
    } catch (error) {
      this.histogramStorageBytes = 0
      this.histogramBusy = false
      gl.deleteQuery(query)
      this.histogramQuery = undefined
      release?.()
      this.statistics(undefined)
      this.statisticsPending(false)
      this.statisticsFailed(String(error))
      this.canvas.dataset.analysisPending = 'false'
      return
    } finally {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, this.canvas.width, this.canvas.height)
      gl.uniform1i(gl.getUniformLocation(program, 'histogramPass'), 0)
      gl.uniform1i(gl.getUniformLocation(program, 'maskValidation'), 0)
      gl.colorMask(true, true, true, true)
      if (dither) gl.enable(gl.DITHER)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.texture!)
    }
    const work = (async () => {
      try {
        await glCompletion(gl)
        if (this.disposed || gl.isContextLost()) return
        if (gl.getQueryParameter(query, gl.QUERY_RESULT))
          throw new Error(
            'Local adjustment processing produced non-finite histogram samples. Reduce the local adjustments.',
          )
        const data = new Uint8Array(bytes)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.histogramReadback!)
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data)
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
        if (gl.getError() !== gl.NO_ERROR) throw new Error('GPU histogram readback failed.')
        if (current()) {
          this.histogramPublished = key
          this.statistics(imageStatistics(data))
          this.statisticsFailed(undefined)
          this.canvas.dataset.histogramSamples = String(count)
        }
      } catch (error) {
        if (current()) {
          this.statistics(undefined)
          this.statisticsFailed(String(error))
        }
      } finally {
        gl.deleteQuery(query)
        if (this.histogramQuery === query) this.histogramQuery = undefined
        release?.()
        this.histogramBusy = false
        if (!this.disposed) {
          this.statisticsPending(false)
          this.canvas.dataset.analysisPending = 'false'
          if (this.histogramQueued) this.redrawLatest()
        }
      }
    })()
    this.histogramWork = work
  }
  /** Evaluate every native pixel with the existing raster program, then classify
   * only its encoded SDR bytes. OR reduction retains isolated events at Fit. */
  private requestClipping(image: Size, parameters: AdjustmentParameters, program: WebGLProgram) {
    const source = this.working,
      gl = this.gl
    if (!source || !gl || !this.clippingEnabled) return
    const context = this.clippingContext,
      key = JSON.stringify([context, this.histogramKey(image, parameters)])
    const current = () => {
      const latest = this.view
      return (
        !this.disposed &&
        !gl.isContextLost() &&
        this.clippingEnabled &&
        this.clippingContext === context &&
        this.working === source &&
        this.creativeProgram === program &&
        !!latest &&
        this.comparison.mode !== 'before' &&
        hasLocalMasks(latest.parameters) &&
        preparedToneCurves(latest.parameters.curves).identity &&
        key === JSON.stringify([context, this.histogramKey(latest.image, latest.parameters)])
      )
    }
    if (key !== this.clippingRequested) {
      this.clippingRequested = key
      this.clipping(undefined, context)
      this.clippingFailed(undefined, context)
    }
    if (key === this.clippingPublished) return
    if (this.clippingBusy) {
      this.clippingQueued = true
      return
    }
    const pixels = image.width * image.height,
      stripBytes = image.width * Math.min(64, image.height) * 4
    const retained = this.clippingReservation
    this.clippingReservation = {
      ramBytes: Math.max(retained.ramBytes, pixels * 6 + stripBytes * 2),
      vramBytes: Math.max(retained.vramBytes, stripBytes * 2),
    }
    try {
      this.checkSize(image.width, image.height, ((16 * 4) / 3) * (this.beforeSource ? 2 : 1))
    } catch (error) {
      // A declined clipping allocation must not charge nonexistent buffers and
      // prevent the independently admitted histogram from continuing.
      this.clippingReservation = retained
      throw error
    }
    this.clippingTarget ??= gl.createTexture() ?? undefined
    this.clippingFramebuffer ??= gl.createFramebuffer() ?? undefined
    this.clippingReadback ??= gl.createBuffer() ?? undefined
    if (!this.clippingTarget || !this.clippingFramebuffer || !this.clippingReadback)
      throw new Error('GPU clipping allocation failed.')
    this.clippingBusy = true
    this.clippingQueued = false
    this.canvas.dataset.clippingPending = 'true'
    const release = this.activity?.()
    const work = (async () => {
      try {
        const mask = new Uint8Array(pixels),
          data = new Uint8Array(stripBytes)
        for (let row = 0; row < image.height; row += 64) {
          if (!current()) return
          const rows = Math.min(64, image.height - row),
            count = image.width * rows,
            bytes = count * 4,
            dither = gl.isEnabled(gl.DITHER),
            query = gl.createQuery()
          if (!query) throw new Error('GPU clipping validation query allocation failed.')
          this.clippingQuery = query
          try {
            gl.useProgram(program)
            // A draft or asynchronous atlas upload can change bindings
            // between strips. Analysis samples only the confirmed packet.
            gl.activeTexture(gl.TEXTURE0)
            gl.bindTexture(gl.TEXTURE_2D, this.texture!)
            gl.activeTexture(gl.TEXTURE2)
            gl.bindTexture(gl.TEXTURE_2D, this.localMaskTexture ?? null)
            gl.activeTexture(gl.TEXTURE3)
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.localMaskBaseAtlas!.texture!)
            gl.bindTexture(gl.TEXTURE_2D, this.clippingTarget!)
            gl.texImage2D(
              gl.TEXTURE_2D,
              0,
              gl.RGBA8,
              image.width,
              rows,
              0,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              null,
            )
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
            gl.bindFramebuffer(gl.FRAMEBUFFER, this.clippingFramebuffer!)
            gl.framebufferTexture2D(
              gl.FRAMEBUFFER,
              gl.COLOR_ATTACHMENT0,
              gl.TEXTURE_2D,
              this.clippingTarget!,
              0,
            )
            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
              throw new Error('GPU clipping framebuffer is unavailable.')
            gl.disable(gl.DITHER)
            gl.viewport(0, 0, image.width, rows)
            gl.uniform1i(gl.getUniformLocation(program, 'histogramPass'), 1)
            gl.uniform1i(gl.getUniformLocation(program, 'clippingPass'), 1)
            gl.uniform1ui(gl.getUniformLocation(program, 'clippingOffset'), row * image.width)
            gl.uniform2f(gl.getUniformLocation(program, 'histogramSize'), image.width, rows)
            gl.uniform1f(gl.getUniformLocation(program, 'histogramCount'), count)
            gl.drawArrays(gl.TRIANGLES, 0, 3)
            gl.uniform1i(gl.getUniformLocation(program, 'maskValidation'), 1)
            gl.colorMask(false, false, false, false)
            gl.beginQuery(gl.ANY_SAMPLES_PASSED, query)
            gl.drawArrays(gl.TRIANGLES, 0, 3)
            gl.endQuery(gl.ANY_SAMPLES_PASSED)
            gl.colorMask(true, true, true, true)
            gl.uniform1i(gl.getUniformLocation(program, 'maskValidation'), 0)
            if (this.preparedOverlay && this.working && this.view)
              this.preparedOverlay.draw(
                image,
                this.view.viewport,
                this.view.view,
                this.working.transform,
                this.comparison,
                { width: image.width, height: rows, count, offset: row * image.width },
              )
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.clippingReadback!)
            gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ)
            gl.readPixels(0, 0, image.width, rows, gl.RGBA, gl.UNSIGNED_BYTE, 0)
            if (gl.getError() !== gl.NO_ERROR) throw new Error('GPU clipping submission failed.')
          } catch (error) {
            gl.deleteQuery(query)
            if (this.clippingQuery === query) this.clippingQuery = undefined
            throw error
          } finally {
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
            gl.bindFramebuffer(gl.FRAMEBUFFER, null)
            gl.viewport(0, 0, this.canvas.width, this.canvas.height)
            gl.uniform1i(gl.getUniformLocation(program, 'histogramPass'), 0)
            gl.uniform1i(gl.getUniformLocation(program, 'clippingPass'), 0)
            gl.uniform1i(gl.getUniformLocation(program, 'maskValidation'), 0)
            gl.colorMask(true, true, true, true)
            if (dither) gl.enable(gl.DITHER)
            gl.activeTexture(gl.TEXTURE0)
            gl.bindTexture(gl.TEXTURE_2D, this.texture!)
          }
          try {
            await glCompletion(gl)
            if (!current()) return
            if (gl.getQueryParameter(query, gl.QUERY_RESULT))
              throw new Error(
                'Local adjustment processing produced non-finite clipping pixels. Reduce the local adjustments.',
              )
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.clippingReadback!)
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data.subarray(0, bytes))
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null)
            if (gl.getError() !== gl.NO_ERROR) throw new Error('GPU clipping readback failed.')
            for (let pixel = 0; pixel < count; pixel++) {
              const at = pixel * 4
              if (!data[at + 3]) continue
              mask[row * image.width + pixel] =
                Number(data[at] === 0 && data[at + 1] === 0 && data[at + 2] === 0) |
                (Number(data[at] === 255 || data[at + 1] === 255 || data[at + 2] === 255) << 1)
            }
          } finally {
            gl.deleteQuery(query)
            if (this.clippingQuery === query) this.clippingQuery = undefined
          }
        }
        const digest = await crypto.subtle.digest('SHA-256', mask)
        if (current()) {
          this.clippingPublished = key
          this.canvas.dataset.clippingMaskSha256 = Array.from(new Uint8Array(digest), (value) =>
            value.toString(16).padStart(2, '0'),
          ).join('')
          this.canvas.dataset.clippingInputKey = key
          this.clipping(reduceHdrMask(mask, image.width, image.height), context)
          this.clippingFailed(undefined, context)
          this.canvas.dataset.clippingPixels = String(pixels)
        }
      } catch (error) {
        if (current()) {
          this.clipping(undefined, context)
          this.clippingFailed(String(error), context)
        }
      } finally {
        release?.()
        this.clippingBusy = false
        if (!this.disposed) {
          this.canvas.dataset.clippingPending = 'false'
          if (this.clippingQueued) this.redrawLatest()
        }
      }
    })()
    this.clippingWork = work
  }
  dispose() {
    if (this.disposed) return
    if (!this.releasedDraft) this.endTextureDraft()
    this.drafts.invalidate()
    this.localMaskBaseAtlas?.dispose()
    this.draftMaskAtlas?.dispose()
    const gl = this.gl,
      drained = Promise.all([
        gl ? glCompletion(gl) : Promise.resolve(),
        this.histogramWork ?? Promise.resolve(),
        this.clippingWork ?? Promise.resolve(),
        this.localMaskBaseAtlas?.whenDisposed ?? Promise.resolve(),
        this.draftMaskAtlas?.whenDisposed,
        this.draftDrain,
        this.preparedWork?.catch(() => undefined) ?? Promise.resolve(),
        this.preparedOverlay?.dispose() ?? Promise.resolve(),
      ]).then(() => undefined)
    this.whenDisposed = drained
    this.imageOwner?.retire(drained)
    void drained.then(() => {
      this.uploadedSourceGpuBytes = 0
    })
    this.disposed = true
    this.draft?.dispose()
    this.draft = undefined
    this.localMaskPlans.clear()
    this.localMaskUploaded = undefined
    this.preparedController?.abort()
    this.clearCreativePreparation()
    if (this.localMaskQueryTimer !== undefined) clearTimeout(this.localMaskQueryTimer)
    if (this.localMaskQuery) gl?.deleteQuery(this.localMaskQuery)
    this.canvas.removeEventListener('webglcontextlost', this.contextLost)
    this.releaseBorrowedBitmap?.()
    if (this.texture) this.gl?.deleteTexture(this.texture)
    if (this.beforeTexture) this.gl?.deleteTexture(this.beforeTexture)
    if (this.localMaskTexture) this.gl?.deleteTexture(this.localMaskTexture)
    if (this.draftMaskTexture) this.gl?.deleteTexture(this.draftMaskTexture)
    if (this.histogramTarget) this.gl?.deleteTexture(this.histogramTarget)
    if (this.histogramFramebuffer) this.gl?.deleteFramebuffer(this.histogramFramebuffer)
    if (this.histogramReadback) this.gl?.deleteBuffer(this.histogramReadback)
    if (this.histogramQuery) this.gl?.deleteQuery(this.histogramQuery)
    if (this.clippingTarget) this.gl?.deleteTexture(this.clippingTarget)
    if (this.clippingFramebuffer) this.gl?.deleteFramebuffer(this.clippingFramebuffer)
    if (this.clippingReadback) this.gl?.deleteBuffer(this.clippingReadback)
    if (this.clippingQuery) this.gl?.deleteQuery(this.clippingQuery)
    if (this.spatialProgram) this.gl?.deleteProgram(this.spatialProgram)
    if (this.program) this.gl?.deleteProgram(this.program)
    if (this.creativeProgram) this.gl?.deleteProgram(this.creativeProgram)
    this.working = undefined
    this.beforeSource = undefined
  }
}
