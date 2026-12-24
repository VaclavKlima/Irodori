import type { ImageStatistics } from '../shared/statistics'
import type { InspectionBounds } from '../shared/inspection'
import type { CurveTone, CurveToneRequest } from '../shared/curve-tone'
import type { ClippingCoverageResult } from './clipping-coverage/types'

/** Callable release with an atomic reduction after temporary preview files are removed. */
export interface PreviewDiskReservation {
  (): void
  shrink(bytes: number): void
}

export interface CurveToneJob {
  width: number
  height: number
  linear: import('../shared/contracts').LinearAsset
  adjustments: import('../shared/adjustments').AdjustmentParameters
  sample: CurveToneRequest
}
import type { HdrStatistics, HdrAnalysisDomain } from '../shared/hdr-statistics'
import type { HdrWorkingAsset, DisplayTarget } from '../shared/hdr'
import type { HdrPixel } from '../shared/hdr-pixel'
import type {
  WhiteBalanceSample,
  SampledWhiteBalanceProposal,
} from '../shared/white-balance-picker'
export interface WhiteBalanceSampleJob {
  asset: HdrWorkingAsset
  sample: WhiteBalanceSample
}
export interface PreviewAnalysisFrame {
  outputProof?: import('./export/proof-decode').OutputProofDecodeJob
  curveTone?: CurveToneJob
  width: number
  height: number
  sha256: string
  hdr?: HdrStatisticsJob
  sdrDiagnostics?: SdrDiagnosticsJob
  whiteBalance?: WhiteBalanceSampleJob
  crop?: import('./processing/crop-preparation').CropPreparationJob
  cropPreview?: import('./processing/crop-preview').CropPreviewJob
  detail?: import('./processing/detail-preparation').DetailPreparationJob
  detailPreview?: import('./processing/detail-preview').DetailPreviewJob
  maskStack?: import('./processing/mask-stack-preparation').MaskStackPreparationJob
  preparedBackend?: 'cpu' | 'gpu' | 'auto'
  preparedMaskStack?: import('./processing/prepared-mask-stack').PreparedMaskStackRequest
}
export interface SdrDiagnosticsJob {
  bounds: InspectionBounds
  size: { width: number; height: number }
  coverage?: ClippingCoverageResult
}

export interface HdrStatisticsJob {
  bounds?: InspectionBounds
  coverage?: ClippingCoverageResult
  asset: HdrWorkingAsset
  adjustments: AdjustmentParameters
  domain: HdrAnalysisDomain
  target: DisplayTarget
}
export interface HdrPixelJob extends HdrStatisticsJob {
  x: number
  y: number
}
import type { AdjustmentParameters } from '../shared/adjustments'
import type { LensSettings, ProcessingMetadata, ProcessingOptions } from '../shared/lens'
import type { PhotoMetadata, Photo, LinearAsset } from '../shared/contracts'

/** Main-owned admission snapshot for an actual HDR RAW source miss. */
export interface HdrRawPreparation {
  readonly originalSha256: string
  readonly parentWorkingKey: string
  readonly policy: import('../shared/resource-policy').ResourcePolicySnapshot
  readonly rendererReservation: { readonly ramBytes: number; readonly vramBytes: number }
}
export interface NativeRawWorkerContext extends HdrRawPreparation {
  /** Main-generated capability for one source request in the current full worker job. */
  readonly nonce: string
}
export interface NativeRawDiagnostics {
  readonly validationMs: number
  readonly sourceBytes: number
  readonly peakRamBytes: number
  readonly peakGpuBytes: number
  readonly childMs: number
  readonly armedMs: number
}
export type NativeRawWorkerRequest =
  | { readonly type: 'raw-source-request'; readonly nonce: string }
  | { readonly type: 'raw-source-reader-ready'; readonly nonce: string }
export type NativeRawMainMessage =
  | { readonly type: 'raw-source-stream'; readonly nonce: string }
  | {
      readonly type: 'raw-source-exit'
      readonly nonce: string
      readonly code: number | null
      readonly signal: string | null
      /** Failure-only privileged diagnostics; never include native stderr in renderer errors. */
      readonly stderr?: string
      readonly diagnostics: NativeRawDiagnostics
    }
  | {
      readonly type: 'raw-source-declined'
      readonly nonce: string
      readonly reason: 'unavailable' | 'memory-limit'
      readonly message: string
    }

export interface HdrFirstSurfaceArtifact {
  readonly identity: import('../shared/hdr-first-surface').HdrFirstSurfaceIdentity
  readonly width: number
  readonly height: number
  readonly byteLength: number
  readonly sha256: string
  readonly programHashes: Readonly<Record<string, string>>
  readonly timings: Record<string, number>
}
export type HdrFirstSurfaceProgress =
  | { readonly status: 'ready'; readonly artifact: HdrFirstSurfaceArtifact }
  | { readonly status: 'fit-source'; readonly lease: string; readonly editable: true }
  | {
      readonly status: 'interactive-fit'
      readonly sha256: string
      readonly lease?: string
      readonly editable?: boolean
      readonly histogram?: import('../shared/rgb-histogram').RgbHistogram
      readonly timings?: Record<string, number>
      /** Only the reply to a single live edit may carry a transient plane. */
      readonly pixels?: Uint8Array<ArrayBuffer>
    }
  | { readonly status: 'declined'; readonly reason: string }

export type PreviewStage = 'unpack' | 'gpu' | 'cpu' | 'cache'
/** Upper bound for an optional live display re-conversion, including
 * the original reduced texture, staging, window and bridge copies. */
export const FIT_REDISPLAY_RESERVE = { ramBytes: 768 * 1024 ** 2, vramBytes: 512 * 1024 ** 2 }

// Only isolated foreground tests vary these choices. None changes the
// working grid, rendering precision, masks, admissions or native output.
const trial =
  process.env.IRODORI_TEST_UI_MODE === 'foreground' ? process.env.IRODORI_FIT_VARIANT : undefined
const composition = process.platform === 'darwin' ? (trial ?? 'combined') : undefined
export const FIT_EDIT_POLICY = {
  reuse: process.platform === 'darwin' && trial !== 'neither' && trial !== 'memory',
  memory: process.platform === 'darwin' && trial !== 'neither' && trial !== 'reuse',
  prewarm: trial !== 'lazy',
  maskReuse: composition === 'packet' || composition === 'atlas' || composition === 'combined',
  atlas: composition === 'atlas' || composition === 'combined',
  grouped: composition === 'grouped' || composition === 'combined',
  diagnostics: !!trial,
}

/** Leave space for the full-size parent, native point pass and coverage
 * atlas before keeping an optional display lease. This only governs
 * retention; the worker still checks each allocation against its policy. */
export function textureFitsWithDisplay(
  { width, height }: { width: number; height: number },
  { policy, reservation }: import('../shared/detail-resources').DetailAdmission,
) {
  const count = width * height
  // 3 parent planes + union/readback, then 8 point planes + union/readback.
  // Allow for the bounded atlas, packet and codec work even on a small crop.
  return (
    reservation.ramBytes + count * (11 * 16 + 24) + 768 * 1024 ** 2 <= policy.ram.effectiveBytes &&
    reservation.vramBytes + count * 128 + 512 * 1024 ** 2 <= policy.vram.effectiveBytes
  )
}
export class DepthParentIntegrityError extends Error {
  constructor(
    readonly parentKey: string,
    message: string,
    readonly missing = false,
  ) {
    super(message)
  }
}
export interface PreviewWarmResult {
  readonly status: 'ready' | 'unavailable' | 'skipped'
  readonly kernel: import('../renderer/src/preview/hdr-shader').HdrCacheKernelKind
  readonly elapsedMs: number
  readonly timings: import('../shared/preview-diagnostics').PreviewWarmTimings
  readonly reason?: string
}

/** throwIfAborted throws the reason; Node file reads wrap it in an AbortError. */
export function isPreviewCancellation(signal: AbortSignal, error: unknown): boolean {
  return (
    signal.aborted &&
    (error === signal.reason ||
      (error instanceof Error && error.name === 'AbortError' && error.cause === signal.reason))
  )
}

export type PreviewWorkerRequest =
  | { type: 'close' }
  | {
      type: 'retarget-fit'
      lease: string
      fit: import('../shared/edited-view').FitDisplay
      output?: string
      id: string
    }
  | { type: 'release-fit'; lease: string }
  | { type: 'release' }
  | { type: 'cancel-mask-stack'; jobId: string }
  | { type: 'cancel-saved-fit'; jobId: string }
  | {
      type: 'saved-fit'
      jobId: string
      path: string
      output: string
      options: ProcessingOptions
      nativeRaw: NativeRawWorkerContext
    }
  | {
      type: 'mask-stack-working'
      jobId: string
      path: string
      output: string
      frame: PreviewAnalysisFrame
    }
  | NativeRawMainMessage
  | {
      type:
        | 'process'
        | 'thumbnail'
        | 'thumbnail-fallback'
        | 'full'
        | 'metadata'
        | 'capture-metadata'
        | 'capture-metadata-session'
        | 'statistics'
        | 'pixel'
        | 'white-balance-sample'
        | 'curve-tone'
        | 'crop-working'
        | 'crop-preview'
        | 'detail-working'
        | 'detail-preview'
        | 'prepared-full'
        | 'output-proof'
        | 'warmup'
      path: string
      output: string
      options?: ProcessingOptions
      frame?: PreviewAnalysisFrame
      pixel?: HdrPixelJob
      importMode?: 'embedded' | 'fallback'
      importSeed?: PreviewResult
      kernel?: import('../renderer/src/preview/hdr-shader').HdrCacheKernelKind
      nativeRaw?: NativeRawWorkerContext
    }
// The JSON control channel carries only a length. The bytes travel over
// the worker's private pipe and are joined to this reply in PreviewProcess.
type FitProgress = Extract<HdrFirstSurfaceProgress, { status: 'interactive-fit' }>
export type FitReceipt =
  | Exclude<HdrFirstSurfaceProgress, FitProgress>
  | (Omit<FitProgress, 'pixels'> & { readonly pixels?: { readonly byteLength: number } })
export type PreviewWorkerResponse =
  | NativeRawWorkerRequest
  | { type: 'retargeted-fit'; id: string; progress?: FitReceipt }
  | { type: 'released-fit'; lease: string }
  | { type: 'mask-scratch'; ramBytes: number }
  | { type: 'stage'; stage: PreviewStage }
  | { type: 'first-surface'; jobId?: string; progress: HdrFirstSurfaceProgress }
  /** A terminal response from the job after cleanup, never from the cancel handler. */
  | { type: 'mask-stack-cancelled' | 'saved-fit-cancelled'; jobId: string }
  | {
      type: 'result'
      jobId?: string
      result:
        | PreviewResult
        | ThumbnailResult
        | FullPreviewResult
        | ProcessingMetadata
        | ImageStatistics
        | (ImageStatistics & { mask: string })
        | HdrStatistics
        | HdrPixel
        | SampledWhiteBalanceProposal
        | CurveTone
        | import('./processing/crop-preparation').CropPreparationResult
        | import('./processing/detail-preparation').DetailPreparationResult
        | import('./processing/mask-stack-preparation').MaskStackPreparationResult
        | PreviewWarmResult
        | { savedFitComplete: true }
        | import('./export/proof-decode').OutputProofDecoded
        | import('../shared/capture-sequence').CaptureMetadata
    }
  | {
      type: 'error'
      jobId?: string
      error: string
      damagedDepthParent?: string
      missingDepthParent?: boolean
    }

export interface PreviewResult {
  needsFallback?: boolean
  preparation?: { timings: Record<string, number>; cpuMicros: number; rssBytes: number }
  captureMetadata?: import('../shared/capture-sequence').CaptureMetadata
  processing?: ProcessingMetadata
  metadata: PhotoMetadata
  source: Photo['previewSource']
}

export interface PreviewProcessor {
  createWorker?(): PreviewProcessor
  prepare?(
    path: string,
    output: string,
    signal: AbortSignal,
    fallback: boolean,
    seed?: PreviewResult,
  ): Promise<PreviewResult>
  process(path: string, output: string, signal: AbortSignal): Promise<PreviewResult>
  close(): Promise<void>
}

export interface CaptureMetadataProcessor {
  inspectCapture(
    path: string,
    signal: AbortSignal,
  ): Promise<import('../shared/capture-sequence').CaptureMetadata>
  inspectCaptures?(
    paths: string[],
    signal: AbortSignal,
    beforeRead?: (index: number) => Promise<void>,
  ): Promise<import('../shared/capture-sequence').CaptureMetadata[]>
  close(): Promise<void>
}

export type ThumbnailResult =
  | { state: 'ready'; source: Photo['previewSource']; heic?: ProcessingMetadata['heic'] }
  | { state: 'needs-fallback' }

export interface ThumbnailProcessor {
  thumbnail(
    path: string,
    output: string,
    signal: AbortSignal,
    fallback?: boolean,
  ): Promise<ThumbnailResult>
  close(): Promise<void>
}

/** Elapsed worker-process clocks, including CPU scheduling and GPU waits, never GPU timestamps.
 * workerPreparationMs encloses the preparation stages. workerGpuTotalMs encloses GPU stages;
 * workerGpuProcessingMs includes workerGpuCorrectionMs, and workerGpuReadbackMs includes its
 * map and orientation-copy children. Parent and child durations must not be added together.
 */
export interface HdrPreparationTimings {
  workerDepthParentMs?: number
  workerDepthMs?: number
  workerDepthStandalone?: number
  workerDepthCompilations?: number
  workerInteractiveFitMs?: number
  workerFitSampleMs?: number
  workerFitDetailMs?: number
  workerFitMasksMs?: number
  workerFitDisplayMs?: number
  workerNativeRawSourceMs?: number
  workerNativeRawValidateMs?: number
  workerNativeRawReceiveMs?: number
  workerPreparationMs?: number
  workerDecoderOpenMs?: number
  workerUnpackMs?: number
  workerSensorSourceMs?: number
  workerCorrectionPlanMs?: number
  workerGpuTotalMs?: number
  workerGpuInitializeMs?: number
  workerGpuUploadMs?: number
  workerGpuProcessingMs?: number
  workerGpuCorrectionMs?: number
  workerGpuReadbackMs?: number
  workerGpuReadbackMapMs?: number
  workerGpuOrientationCopyMs?: number
  workerCpuFallbackMs?: number
  workerDecoderCloseMs?: number
  workerGpuReleaseMs?: number
  workerHighlightBlendMs?: number
  workerCpuGeometryMs?: number
  workerNativeOpenMs?: number
  workerNativeWriteMs?: number
  workerNativeWholeHashMs?: number
  workerNativeStripHashMs?: number
  workerNativeCloseMs?: number
}

export interface FullPreviewResult {
  maskStackFiles?: import('./processing/mask-stack-presentation').PreparedMaskFiles
  /** Completed rendition only; these pixels must never reenter an unconsumed source cache. */
  preparedMaskStack?: {
    key: string
    consumed: typeof import('./processing/prepared-mask-stack').PREPARED_MASK_STACK_CONSUMED
    parentSha256: string
  }
  maskGeometry?: import('../shared/mask-geometry').MaskGeometry
  preparedProofVersion?: typeof import('../shared/preview-frame').PREPARED_PROOF_VERSION
  detail?: import('./processing/detail-preview').DetailPreviewIdentity
  crop?: import('../shared/crop').CropGeometry
  firstSurface?: HdrFirstSurfaceArtifact
  firstSurfaceDecline?: string
  statistics?: ImageStatistics
  adjustments?: AdjustmentParameters
  linear?: LinearAsset
  settingsRevision?: number
  appliedCorrections?: LensSettings
  width: number
  height: number
  format: 'rgba8-srgb' | 'hdr-working'
  byteLength: number
  sha256: string
  renderId: string
  placeholderBytes: number
  diagnostics?: {
    sourceBackend?: 'wasm-libraw' | 'native-rust-rows'
    clock?: 'worker-performance'
    backend: 'cpu' | 'gpu'
    /** Actual completed proof conversions, independently of source preparation. */
    proofBackend?: 'cpu' | 'gpu' | 'mixed'
    proofGpuStrips?: number
    proofCpuStrips?: number
    adapter?: string
    fallback?: string
    timings: Record<string, number> & HdrPreparationTimings
  }
}

export interface FullPreviewProcessor {
  readonly retainedMaskBytes?: number
  renderSavedFit?(
    path: string,
    output: string,
    signal: AbortSignal,
    options: ProcessingOptions,
    publish: (progress: HdrFirstSurfaceProgress) => Promise<void>,
    preparation: HdrRawPreparation,
  ): Promise<void>
  redisplayFit?(
    lease: string,
    fit: import('../shared/edited-view').FitDisplay,
    output?: string,
  ): Promise<HdrFirstSurfaceProgress | undefined>
  releaseFit?(lease: string): Promise<void>
  prepareMaskStack?(
    output: string,
    job: import('./processing/mask-stack-preparation').MaskStackPreparationJob,
    signal: AbortSignal,
    onFirstSurface?: (progress: HdrFirstSurfaceProgress) => Promise<void>,
  ): Promise<import('./processing/mask-stack-preparation').MaskStackPreparationResult>
  renderPreparedFull?(
    output: string,
    options: ProcessingOptions,
    signal: AbortSignal,
    backend: 'cpu' | 'gpu' | 'auto',
    preparedMaskStack?: import('./processing/prepared-mask-stack').PreparedMaskStackRequest,
  ): Promise<FullPreviewResult>
  prepareDetailPreview?(
    path: string,
    output: string,
    job: import('./processing/detail-preview').DetailPreviewJob,
    signal: AbortSignal,
    onFirstSurface?: (progress: HdrFirstSurfaceProgress) => Promise<void>,
  ): Promise<FullPreviewResult>
  prepareDetail?(
    path: string,
    output: string,
    job: import('./processing/detail-preparation').DetailPreparationJob,
    signal: AbortSignal,
  ): Promise<import('./processing/detail-preparation').DetailPreparationResult>
  prepareCropPreview?(
    path: string,
    output: string,
    job: import('./processing/crop-preview').CropPreviewJob,
    signal: AbortSignal,
  ): Promise<FullPreviewResult>
  prepareCrop?(
    path: string,
    output: string,
    job: import('./processing/crop-preparation').CropPreparationJob,
    signal: AbortSignal,
  ): Promise<import('./processing/crop-preparation').CropPreparationResult>
  prewarmHdr?(
    kernel: import('../renderer/src/preview/hdr-shader').HdrCacheKernelKind,
  ): Promise<PreviewWarmResult>
  hdrPixel?(path: string, job: HdrPixelJob, signal: AbortSignal): Promise<HdrPixel>
  curveTone?(path: string, job: CurveToneJob, signal: AbortSignal): Promise<CurveTone>
  whiteBalanceSample?(
    path: string,
    job: WhiteBalanceSampleJob,
    signal: AbortSignal,
  ): Promise<SampledWhiteBalanceProposal>
  hdrStatistics?(path: string, job: HdrStatisticsJob, signal: AbortSignal): Promise<HdrStatistics>
  sdrDiagnostics?(
    path: string,
    frame: { width: number; height: number; sha256: string },
    job: SdrDiagnosticsJob,
    signal: AbortSignal,
  ): Promise<ImageStatistics & { mask: Uint8Array }>
  statistics?(
    path: string,
    frame: { width: number; height: number; sha256: string },
    signal: AbortSignal,
  ): Promise<ImageStatistics>
  renderFull(
    path: string,
    output: string,
    signal: AbortSignal,
    options?: ProcessingOptions,
    onFirstSurface?: (progress: HdrFirstSurfaceProgress) => Promise<void>,
    preparation?: HdrRawPreparation,
  ): Promise<FullPreviewResult>
  close(): Promise<void>
  releaseFrame?(): void
}
