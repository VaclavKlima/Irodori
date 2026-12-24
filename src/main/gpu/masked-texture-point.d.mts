import type { AdjustmentParameters, DisplayTransform } from '../../shared/adjustments'
import type { DetailAdmission } from '../../shared/detail-resources'
import type { PreparedMaskCoverage } from '../../shared/masks'
export interface OrderedPrefix {
  data: Float32Array<ArrayBuffer>
  union: Float32Array<ArrayBuffer>
}
export interface TexturePointJob {
  width: number
  height: number
  domain: 'raster' | 'scene-linear' | 'authored-hdr'
  data: Float32Array<ArrayBuffer>
  adjustments: AdjustmentParameters
  maskParameters: AdjustmentParameters
  transform?: DisplayTransform
  whiteBalance?: readonly number[]
  admission: DetailAdmission
  timings?: Record<string, number>
  groupFitRoots?: boolean
  retainFitAtlas?: boolean
  edgeCache?: Map<string, PreparedMaskCoverage>
}
export interface TexturePointResult {
  data: Float32Array<ArrayBuffer>
  memory: { gpuBytes: number; ramBytes: number }
  adapter: string
  backend: 'gpu'
  cpuFeatureFallback: false
}
export type PointPrograms = Map<
  string,
  {
    shader: string
    entry: string
    layoutEntries: GPUBindGroupLayoutEntry[]
  }
>
export function warmPointPrograms(device: GPUDevice, programs: PointPrograms): Promise<void>
export function createOrderedPointGpu(
  borrowed?: { device: GPUDevice; adapter: string },
  programs?: PointPrograms,
): Promise<{
  adapter: string
  readonly retainedFit: { ramBytes: number; vramBytes: number }
  composeFit(
    job: TexturePointJob,
    level: number,
    signal: AbortSignal,
    destination: GPUTexture,
  ): Promise<void>
  compose(
    job: TexturePointJob,
    signal: AbortSignal,
    checkpoint?: { index: number; saved?: OrderedPrefix },
    field?: { index: number; data?: Float32Array<ArrayBuffer> },
  ): Promise<{
    data?: Float32Array<ArrayBuffer>
    union?: Float32Array<ArrayBuffer>
    saved?: OrderedPrefix
    reconstructed?: Float32Array<ArrayBuffer>
    memory: TexturePointResult['memory']
    textureJobs: number
    evaluatedAnchors: number
    fieldMs: number
  }>
  global(job: TexturePointJob, signal: AbortSignal): Promise<TexturePointResult>
  legacy(job: TexturePointJob, signal: AbortSignal): Promise<TexturePointResult>
  root(
    job: TexturePointJob & {
      previous: Float32Array<ArrayBuffer>
      candidate: Float32Array<ArrayBuffer>
      maskIndex: number
    },
    signal: AbortSignal,
  ): Promise<TexturePointResult & { coverage: Float32Array<ArrayBuffer> }>
  union(
    job: TexturePointJob & { coverages: Float32Array<ArrayBuffer>[] },
    signal: AbortSignal,
  ): Promise<Omit<TexturePointResult, 'data'> & { coverage: Float32Array<ArrayBuffer> }>
  select(
    job: TexturePointJob & {
      legacy: Uint32Array<ArrayBuffer>
      candidate: Uint32Array<ArrayBuffer>
      coverage: Float32Array<ArrayBuffer>
      alpha: Float32Array<ArrayBuffer>
      wordsPerPixel: number
    },
    signal: AbortSignal,
  ): Promise<
    Omit<TexturePointResult, 'data'> & {
      data: Uint32Array<ArrayBuffer>
      legacyPixels: number
      selectedPixels: number
    }
  >
  close(): Promise<void>
}>
