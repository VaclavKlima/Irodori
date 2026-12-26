import { isUpscaled, workingGeometry, type UpscalingSettings } from '../shared/upscaling'
import { workingGridControls, workingGridKey } from './prepared-preview-lineage'
import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
  type FileHandle,
} from 'node:fs/promises'
import { join } from 'node:path'
import { EditedViewCache } from './edited-view-cache'
import { editedView, diskViewRef, type EditedRecipe } from '../shared/edited-recipe'
import {
  editedViewBytes,
  fitBackingBytes,
  sameFitDisplay,
  validateFitViewport,
  type EditedViewRef,
  type FitDisplay,
  type FitEdit,
  type FitEditIntent,
  type FitSourceReady,
  type FitViewport,
  type InteractiveFit,
} from '../shared/edited-view'
import { hdrCacheTileSize } from '../renderer/src/preview/hdr-render-cache'
import {
  hdrCacheKernel,
  hdrMipShader,
  hdrOrientedMipShader,
  hdrShader,
  type HdrCacheKernelKind,
} from '../renderer/src/preview/hdr-shader'
import { HDR_SOURCE_MIP_POLICY } from '../renderer/src/preview/hdr-source-cache'
import {
  ADJUSTMENT_VERSION,
  adjustmentPixelKey,
  neutralAdjustments,
  sameAdjustments,
} from '../shared/adjustments'
import type { DisplayPreview, FullPreview, HdrPreview } from '../shared/contracts'
import { creativeColorActive, prepareCreativeColor } from '../shared/creative-color'
import { preparedToneCurves } from '../shared/tone-curves'
import { hasMaskedTexture, pointOnlyMaskAdjustments } from '../shared/masked-texture'
import { validatePreparedMaskStack } from './processing/prepared-mask-stack'
import {
  leasedMaskStack,
  maskStackPresentationFiles,
  validateMaskStackPresentationFiles,
  validateMaskStackPresentationBytes,
} from './processing/mask-stack-presentation'
import {
  validateCurveToneRequest,
  type CurveToneRequest,
  type PhotoCurveTone,
} from '../shared/curve-tone'
import {
  cropGeometry,
  identityCrop,
  isUncropped,
  validateCrop,
  type CropSettings,
  type CropSize,
  type PhotoCropContext,
} from '../shared/crop'
import { validateRasterWorkingSize } from '../shared/raster-preview-resources'
import type { CropAdmission } from '../shared/crop-resources'
import { detailProofMemoryPlan, type DetailAdmission } from '../shared/detail-resources'
import { validatePatch } from '../shared/edits'
import {
  HDR_ADJUSTMENT_VERSION,
  HDR_OUTPUT_VERSION,
  HDR_RAW_SOURCE_VERSION,
  HDR_SOURCE_VERSION,
  hdrSourceVersion,
  hdrAdjustmentMatrix,
  SDR_TARGET,
  validateHdrSource,
  type DisplayTarget,
} from '../shared/hdr'
import {
  HDR_FIRST_SURFACE_VERSION,
  hdrFirstSurfaceRequestKey,
  validateHdrFirstSurfaceOrientation,
  validateHdrFirstSurfaceRequest,
  type HdrFirstSurfaceOffer,
  type HdrFirstSurfacePreparation,
  type HdrFirstSurfaceRequest,
} from '../shared/hdr-first-surface'
import type { HdrPhotoPixel } from '../shared/hdr-pixel'
import { HDR_RENDERING_TABLE_HASHES } from '../shared/hdr-rendering-tables'
import type { HdrAnalysisDomain, HdrPhotoStatistics } from '../shared/hdr-statistics'
import { authoredGainMap, type LensSettings, type ProcessingOptions } from '../shared/lens'
import { retouchPixelIdentity, type RetouchRenderRepair } from '../shared/retouch-render'
import { retouchSourceKind, retouchSourceRequirement } from './retouch/eligibility'
import { NATIVE_HDR_MASK_VERSION, type NativeHdrMaskRequest } from '../shared/native-hdr-mask'
import {
  PREPARED_COMPARISON_VERSION,
  validatePreparedPreviewSourceRef,
  type PreparedPreviewSourceRef,
} from '../shared/prepared-comparison'
import type { PreparedHdrSourceRef } from '../shared/prepared-source'
import { validatePreparedHdrSourceRef } from '../shared/prepared-source'
import {
  frameByteLength,
  PREPARED_PROOF_VERSION,
  PREVIEW_ASSET_VERSION,
} from '../shared/preview-frame'
import {
  validateManagedImageBytes,
  type ManagedImageBytes,
  type ResourcePolicySnapshot,
} from '../shared/resource-policy'
import type { PhotoStatistics } from '../shared/statistics'
import type { InspectionBounds } from '../shared/inspection'
import {
  validateWhiteBalanceSample,
  type PhotoWhiteBalanceProposal,
  type WhiteBalanceSample,
} from '../shared/white-balance-picker'
import type {
  HdrMaskSourceLease,
  NativeMaskController,
  PreparedHdrSourceLease,
} from './native-mask-controller'
import type { HdrDiagnosticMask } from './native-mask-diagnostics'
import {
  DepthParentIntegrityError,
  FIT_EDIT_POLICY,
  FIT_REDISPLAY_RESERVE,
  textureFitsWithDisplay,
} from './preview-types'
import type { ClippingCoverageResult } from './clipping-coverage/types'
import {
  preparedWorkingIdentity,
  validatePreparedPreviewLineage,
  type PreparedPreviewLineage,
} from './prepared-preview-lineage'
import type {
  FullPreviewProcessor,
  FullPreviewResult,
  HdrFirstSurfaceArtifact,
  HdrFirstSurfaceProgress,
  HdrStatisticsJob,
  PreviewWarmResult,
  PreviewDiskReservation,
} from './preview-types'
import { cameraProfile, cameraProfiles } from './processing/cameras'
import {
  detailLineageKey,
  resolveDetailSettings,
  type DetailSourceLineage,
} from './processing/detail-identity'
import { rawDecoderDefinitions } from './processing/formats'
import { CROP_POLICY, LENS_RENDER_VERSION } from './processing/lens-correction'
import {
  croppedMaskGeometry,
  identityMaskGeometry,
  type MaskGeometry,
} from '../shared/mask-geometry'
import {
  hasLocalMasks,
  packLocalMasks,
  maskBaseAtlasPlan,
  mapMaskCoverage,
  maskCoverageNodes,
  maskTreeHasEdges,
} from '../shared/masks-gpu'
import type { ResolvedMask } from '../shared/masks'
import { maskHasEdges, maskCapabilities } from '../shared/masks'
import { maskEdgeMemoryPlan, maskEdgePixelIdentity } from '../shared/mask-edges'
import { spatialExecutionBackend } from './processing/spatial-backend'
import type { WorkScheduler } from './work-scheduler'
import {
  rasterSourceVersion,
  validateWorkingAsset,
  workingSourceIdentity,
  type WorkingAssetLease,
} from './working-assets'

// Cache layout version. Source and output identities separately invalidate pixel variants.
export const PREVIEW_VERSION = PREVIEW_ASSET_VERSION
const hashPattern = /^[a-f0-9]{64}$/
const tokenPattern = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
interface Entry extends FullPreviewResult, PreparedPreviewLineage {
  /** Origin of a prepared stack, not work repeated on a cache hit. */
  maskTimings?: Record<string, number>
  variant: string
  sourceKey?: string
  id: string
  revision: string
  path: string
  bytes: number
  usedAt: number
  pins: number
  invalid: boolean
}
const fitKey = ({ viewport, dpr, target }: FitViewport) =>
  `${target.generation}:${viewport.width}:${viewport.height}:${dpr}`

interface Request {
  frozenSnapshot?: boolean
  textureDisk?: PreviewDiskReservation
  id: string
  token: string
  abort: AbortController
  sourceSpace?: boolean
  unfiltered?: boolean
  geometryRead?: boolean
  entry?: Entry
  linearEntry?: Entry
  work?: Promise<DisplayPreview | null>
  first?: HdrFirstSurfacePreparation
  firstDecline?: string
  fitExtent?: Pick<FitViewport, 'viewport' | 'dpr'>
  cancelReopen?: () => void
  fitGesture?: boolean
  nativePresented?: boolean
  preparedFit?: {
    revision: number
    sourceSha256?: string
    adjustments: NonNullable<ProcessingOptions['adjustments']>
  }
  lastFitEdit?: FitEdit
  queuedFitEdit?: FitEdit
  fit?: {
    lease: string
    key: string
    sourceSha256: string
    revision: number
    editable: boolean
    refresh: (fit: FitDisplay, receive?: (offer: InteractiveFit) => void) => Promise<void>
    expiry?: ReturnType<typeof setTimeout>
  }
}
const sameFitPoint = (edit: FitEdit, point: FitEdit) =>
  edit.serial === point.serial &&
  edit.revision === point.revision &&
  edit.exposureEv === point.exposureEv &&
  JSON.stringify(edit.whiteBalance ?? { mode: 'as-shot' }) ===
    JSON.stringify(point.whiteBalance ?? { mode: 'as-shot' })

interface ComparisonOwner {
  id: string
  abort: AbortController
  after: Entry
  before?: Entry
  work?: Promise<DisplayPreview | null>
}
interface ComparisonContext {
  after: PreparedPreviewSourceRef
  expectedRevision: number
  owner: ComparisonOwner
}
interface FrozenPreviewOwner {
  id: string
  abort: AbortController
  options: ProcessingOptions
  request?: Request
  work?: Promise<DisplayPreview | null>
}
interface CropRequestOptions {
  workingOnly: boolean
  cachedOnly: boolean
  regenerate: boolean
  background: boolean
  opensDisplayBitmap: boolean
  firstSurface?: HdrFirstSurfaceRequest
  fit?: FitViewport
  rendererReservation?: ManagedImageBytes
  started: number
}
interface ProposedGeometry {
  crop: CropSettings
  lens: LensSettings
  upscaling?: UpscalingSettings
}
interface FirstSurfaceLease {
  offer: HdrFirstSurfaceOffer
  file: FileHandle
  path: string
  entry?: Entry
  pins: number
  retired: boolean
  drained: Promise<void>
  finish: () => void
}
interface FirstSurfaceConfiguration {
  policy: () => Promise<ResourcePolicySnapshot>
  target?: () => FitViewport['target']
  publish: (offer: HdrFirstSurfaceOffer) => void
  publishFit?: (offer: InteractiveFit) => void
  sourceReady?: (source: FitSourceReady) => void
}

/** One foreground consumer, with serialized disk changes and independent stream leases. */
export class FullPreviews {
  private frozenPreviews = new Map<string, FrozenPreviewOwner>()
  private comparisons = new Map<string, ComparisonOwner>()
  private comparisonDrains = new Set<Promise<DisplayPreview | null>>()
  private prewarmOutcome?: import('../shared/preview-diagnostics').PreviewDiagnostics['prewarm']
  private prewarmPromise?: Promise<PreviewWarmResult | undefined>
  private prewarmStarted = 0
  private diagnostics: import('../shared/preview-diagnostics').PreviewDiagnostics = {
    loadingStage: 'idle',
    timings: {},
  }
  getDiagnostics() {
    const prewarm = this.prewarmOutcome
    return {
      ...this.diagnostics,
      prewarm: prewarm
        ? {
            ...prewarm,
            elapsedMs:
              prewarm.status === 'pending'
                ? performance.now() - this.prewarmStarted
                : prewarm.elapsedMs,
          }
        : undefined,
    }
  }
  /** One startup hint only; process/device retirement and demand joins remain processor-owned. */
  prewarmHdr(kernel: HdrCacheKernelKind): Promise<PreviewWarmResult | undefined> {
    if (this.prewarmPromise) return this.prewarmPromise
    this.prewarmStarted = performance.now()
    this.prewarmOutcome = { status: 'pending', kernel }
    this.prewarmPromise = Promise.resolve().then(async () => {
      try {
        const result = this.closed ? undefined : await this.processor.prewarmHdr?.(kernel)
        this.prewarmOutcome = {
          status: result?.status ?? 'skipped',
          kernel,
          elapsedMs: performance.now() - this.prewarmStarted,
          workerElapsedMs: result?.elapsedMs,
          workerTimings: result?.timings,
          reason:
            result?.reason ??
            (this.closed
              ? 'Preview service closed.'
              : result
                ? undefined
                : 'Processor does not support HDR prewarm.'),
        }
        return result
      } catch (error) {
        this.prewarmOutcome = {
          status: 'unavailable',
          kernel,
          elapsedMs: performance.now() - this.prewarmStarted,
          reason: error instanceof Error ? error.message : String(error),
        }
        return undefined
      }
    })
    return this.prewarmPromise
  }
  private entries = new Map<string, Entry>()
  private background = new Set<Request>()
  private analyses = new Map<AbortController, string>()
  private whiteBalancePicking = false
  private active?: Request
  private idle?: { token: string; abort: AbortController }
  private lastExtent?: Pick<FitViewport, 'viewport' | 'dpr'>
  private savedFits = new Map<
    string,
    { revision: number; recipe: () => EditedRecipe | undefined }
  >()
  private savedTimer?: ReturnType<typeof setTimeout>
  private generating?: AbortController
  private editingParent?: { id: string; token: string }
  private cpu?: NativeMaskController
  private firstConfiguration?: FirstSurfaceConfiguration
  private redisplaying?: Promise<void>
  private retiringFit?: Promise<void>
  private finalFit?: {
    request: Request
    point: FitEdit
    done: Promise<void>
    finish: () => void
  }
  private cropAdmission?: (
    signal: AbortSignal,
    scope?: 'all' | 'replace-editor-raster',
  ) => Promise<CropAdmission>
  private rasterViewport?: () => CropSize | undefined
  private detailAdmission?: (signal: AbortSignal) => Promise<DetailAdmission>
  private firstSurfaces = new Map<string, FirstSurfaceLease>()
  private firstOwners = new Set<FirstSurfaceLease>()
  private firstPrograms = new Map<string, Readonly<Record<string, string>>>()
  installFirstSurface(configuration: FirstSurfaceConfiguration) {
    this.firstConfiguration = configuration
  }
  updateFitViewport(token: string, { viewport, dpr }: Pick<FitViewport, 'viewport' | 'dpr'>) {
    const request = this.active
    if (this.closed || !tokenPattern.test(token)) return
    const extent = { viewport: { width: viewport.width, height: viewport.height }, dpr }
    if (!fitBackingBytes(extent)) return
    const final = this.finalFit
    if (final?.request.token === token) {
      const target = this.firstConfiguration?.target?.()
      if (!target || fitKey({ ...extent, target }) !== final.request.fit?.key) final.finish()
      return
    }
    if (request?.token !== token && this.editingParent?.token !== token) return
    this.lastExtent = extent
    if (!request || request.token !== token || (!request.fitExtent && !request.preparedFit)) return
    request.fitExtent = extent
    this.displayChanged()
  }
  private acceptedPoint(request: Request, edit?: FitEdit) {
    const final = this.finalFit
    if (final?.request !== request || !edit || !sameFitPoint(edit, final.point)) return false
    const target = this.firstConfiguration?.target?.()
    return (
      !!target &&
      !!request.fitExtent &&
      request.fit?.key === fitKey({ ...request.fitExtent, target })
    )
  }

  /** There is only one deadline. A stationary pointer is not idle. The
   * worker is still revoked immediately on pressure, detach or disconnect. */
  private armFitExpiry(request: Request) {
    const fit = request.fit
    if (!fit) return
    clearTimeout(fit.expiry)
    if (request.fitGesture) return
    fit.expiry = setTimeout(() => {
      if (request === this.active && request.fit === fit && !request.fitGesture)
        void this.retireDisplayFit(request)
    }, 20_000).unref()
  }
  fitGesture(token: string, active: boolean) {
    // Ordinary preview cleanup also runs on a successful save, before
    // the final input necessarily leaves the renderer. Only the gesture
    // owner can tell us it has discarded that unsent input.
    const final = this.finalFit
    if (active === false && final?.request.token === token) {
      const { queuedFitEdit, lastFitEdit } = final.request
      if (
        !(queuedFitEdit && sameFitPoint(queuedFitEdit, final.point)) &&
        !(lastFitEdit && sameFitPoint(lastFitEdit, final.point))
      )
        final.finish()
      return
    }
    const request = this.active
    if (!request || request.token !== token || typeof active !== 'boolean' || this.closed) return
    request.fitGesture = active
    if (!active && request.nativePresented) return this.retireDisplayFit(request)
    this.armFitExpiry(request)
  }
  nativePresented(token: string) {
    const request = this.active
    if (!request || request.token !== token) return
    request.nativePresented = true
    if (!request.fitGesture) return this.retireDisplayFit(request)
  }

  /** One side-band conversion at a time. The editor keeps a single
   * replaceable input, not a second native queue or a history writer. */
  async editFit(token: string, edit: FitEdit): Promise<InteractiveFit | null> {
    const request = this.finalFit?.request.token === token ? this.finalFit.request : this.active
    if (
      !request ||
      request.token !== token ||
      this.closed ||
      !Number.isSafeInteger(edit.serial) ||
      edit.serial < 1
    )
      return null
    const { serial, revision, exposureEv, whiteBalance } = edit
    validatePatch({ exposureEv, ...(whiteBalance && { whiteBalance }) })
    // A prepared rendition has consumed its point controls. Reopen its
    // already pinned, post-Detail/crop parent on demand, never the overlay.
    // No additional work or redisplay reservation while just browsing.
    const prepared = request.preparedFit
    if (
      !request.fit &&
      prepared &&
      request.fitGesture &&
      request === this.active &&
      request.linearEntry &&
      request.fitExtent &&
      prepared.revision === revision
    ) {
      const target = this.firstConfiguration?.target?.()
      if (!target) return null
      await this.retiringFit
      if (request !== this.active || !request.fitGesture) return null
      // The first native draw can beat its two-paint report. Cancel a
      // speculative cache reopen rather than racing two worker offers.
      request.cancelReopen?.()
      await this.reopenCachedFit(
        request,
        request.linearEntry,
        prepared,
        prepared.adjustments,
        { ...request.fitExtent, target, displayed: true },
        () => {},
        true,
      )
    }
    const fit = request.fit
    if (!fit?.editable || fit.revision !== revision || this.closed) return null
    if (this.redisplaying) {
      request.queuedFitEdit = edit
      try {
        await this.redisplaying
      } finally {
        if (request.queuedFitEdit === edit) request.queuedFitEdit = undefined
      }
    }
    const target = this.firstConfiguration?.target?.()
    if (
      !target ||
      !request.fitExtent ||
      request.fit !== fit ||
      serial <= (request.lastFitEdit?.serial ?? 0) ||
      (request !== this.active && !this.acceptedPoint(request, edit)) ||
      request.abort.signal.aborted ||
      this.redisplaying
    )
      return null
    let reply: InteractiveFit | null = null
    request.lastFitEdit = edit
    this.redisplaying = fit
      .refresh(
        {
          ...request.fitExtent,
          target,
          edit: { serial, revision, exposureEv, whiteBalance },
        },
        (offer) => {
          reply = offer
        },
      )
      // An interrupted optional draft must not poison future admissions.
      // A null response makes the renderer retire this draft and its input.
      .catch(() => {
        reply = null
      })
      .finally(() => {
        this.redisplaying = undefined
        if (this.acceptedPoint(request, edit)) this.finalFit?.finish()
        this.displayChanged()
      })
    await this.redisplaying
    return reply
  }
  /** One conversion in flight and only the newest target pending. In
   * particular, changing monitor primaries doesn't enqueue a second RAW. */
  displayChanged() {
    const final = this.finalFit
    if (final && !this.acceptedPoint(final.request, final.point)) final.finish()
    const fit = this.active?.fit,
      extent = this.active?.fitExtent
    const target = this.firstConfiguration?.target?.()
    if (!fit || !extent || !target || this.closed || this.redisplaying) return
    const next = { ...extent, target }
    const key = fitKey(next)
    if (fit.key === key) return
    fit.key = key
    this.redisplaying = fit
      .refresh(next)
      .catch(() => {
        // Optional display-only work never retires the native job.
      })
      .finally(() => {
        this.redisplaying = undefined
        this.displayChanged()
      })
  }
  releaseDisplayFit(token: string) {
    if (this.finalFit?.request.token === token) this.finalFit.finish()
    const request = this.active
    if (!request || request.token !== token) return this.retiringFit
    return this.retireDisplayFit(request)
  }
  private retireDisplayFit(request: Request) {
    request.cancelReopen?.()
    if (!request.fit) return this.retiringFit
    const { expiry, lease } = request.fit
    clearTimeout(expiry)
    request.fit = undefined
    const drained = Promise.all([
      this.retiringFit,
      this.redisplaying,
      this.processor.releaseFit?.(lease),
    ]).then(() => {
      if (this.retiringFit === drained) this.retiringFit = undefined
    })
    this.retiringFit = drained
    return drained
  }
  installCpuController(controller: NativeMaskController) {
    this.cpu = controller
  }
  installCropAdmission(
    admission: (
      signal: AbortSignal,
      scope?: 'all' | 'replace-editor-raster',
    ) => Promise<CropAdmission>,
    rasterViewport?: () => CropSize | undefined,
  ) {
    this.cropAdmission = admission
    this.rasterViewport = rasterViewport
  }
  installDetailAdmission(admission: (signal: AbortSignal) => Promise<DetailAdmission>) {
    this.detailAdmission = admission
  }
  get retainedMaskBytes() {
    return this.processor.retainedMaskBytes ?? 0
  }
  get redisplayReservation() {
    return this.active?.fit || this.finalFit || this.redisplaying || this.retiringFit
      ? FIT_REDISPLAY_RESERVE
      : undefined
  }
  runCpuForeground<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
    return this.scheduler ? this.scheduler.detached(() => this.foreground(work, signal)) : work()
  }
  async acquireCpuWorkingSource(
    request: { readonly source: PreparedHdrSourceRef; readonly expectedSettingsRevision: number },
    signal: AbortSignal,
    comparisonOf?: PreparedPreviewSourceRef,
  ): Promise<PreparedHdrSourceLease> {
    const ref = request.source
    if (comparisonOf) {
      validatePreparedPreviewSourceRef(comparisonOf)
      if (comparisonOf.photoId !== ref.photoId)
        throw new Error('The comparison belongs to another photograph.')
      comparisonOf = structuredClone(comparisonOf)
    }
    const entry = this.entries.get(`${ref.photoId}-${ref.cacheId}`)
    if (
      !entry?.linear?.hdr ||
      !entry.sourceKey ||
      entry.invalid ||
      this.closed ||
      this.blocked.has(ref.photoId) ||
      entry.id !== ref.photoId ||
      entry.linear.sha256 !== ref.workingSha256
    )
      throw new Error('The prepared CPU source is unavailable.')
    // Pin the exact entry synchronously, independently of any active preview token.
    entry.pins++
    const framingOwner =
      this.active?.sourceSpace && (this.active.linearEntry === entry || this.active.entry === entry)
        ? this.active
        : undefined
    let file: Awaited<ReturnType<typeof open>> | undefined,
      released = false,
      comparisonParent: Entry | undefined
    const check = async (expectedSettingsRevision: number, activeSignal: AbortSignal) => {
      activeSignal.throwIfAborted()
      const options = await this.options?.(ref.photoId, activeSignal)
      if (comparisonOf && options) {
        const after = this.comparisonAfter(comparisonOf, options, comparisonParent)
        comparisonParent = after
        if (
          entry.width !== after.width ||
          entry.height !== after.height ||
          JSON.stringify(entry.crop ?? null) !== JSON.stringify(after.crop ?? null)
        )
          throw new Error('The CPU comparison geometry changed.')
      }
      const selected =
        options && comparisonOf
          ? { ...options, noiseReduction: undefined, detailSharpening: undefined }
          : options
      if (
        this.closed ||
        this.blocked.has(ref.photoId) ||
        entry.invalid ||
        !this.original(ref.photoId) ||
        options?.processing !== 'hdr-v1' ||
        options.revision !== expectedSettingsRevision ||
        (!(
          framingOwner &&
          this.active === framingOwner &&
          !framingOwner.abort.signal.aborted &&
          [true, false].some(
            (workingOnly) =>
              preparedWorkingIdentity(
                ref.photoId,
                framingOwner.unfiltered
                  ? { ...options, noiseReduction: undefined, detailSharpening: undefined }
                  : options,
                workingOnly,
                entry,
                true,
              ) === entry.sourceKey,
          )
        ) &&
          ![true, false].some(
            (workingOnly) =>
              preparedWorkingIdentity(ref.photoId, selected!, workingOnly, entry) ===
              entry.sourceKey,
          )) ||
        `${hdrSourceVersion(entry.linear!.hdr!.source)}-${entry.linear!.sha256}` !==
          ref.renderingIdentity
      )
        throw new Error('CPU source revision or correction identity changed.')
      activeSignal.throwIfAborted()
    }
    const release = async () => {
      if (released) return
      released = true
      try {
        await file?.close()
      } finally {
        entry.pins--
        void this.enqueue(() => this.prune()).catch(() => undefined)
      }
    }
    try {
      await check(request.expectedSettingsRevision, signal)
      const asset = structuredClone(entry.linear.hdr)
      validateHdrSource(asset.source)
      if (
        asset.width !== entry.width ||
        asset.height !== entry.height ||
        asset.byteLength !== entry.linear.byteLength ||
        asset.byteLength !== entry.width * entry.height * 16 ||
        asset.sha256 !== entry.linear.sha256 ||
        asset.byteLength > 512 * 1024 ** 2
      )
        throw new Error('The cached CPU source descriptor is invalid.')
      file = await open(join(entry.path, 'linear.f32'), constants.O_RDONLY | constants.O_NOFOLLOW)
      const info = await file.stat()
      if (!info.isFile() || info.size !== asset.byteLength)
        throw new Error('The CPU source file is incomplete.')
      await check(request.expectedSettingsRevision, signal)
      return { source: structuredClone(ref), asset, file, check, release }
    } catch (error) {
      await release()
      throw error
    }
  }
  /** Same verified entry/FD as CPU preview; a separate temporary mask lease.
   * Freeze the supplied source policy or one fresh main-owned safe-job snapshot.
   * ResourceService global generations are not compared across unrelated calls. */
  async acquireCpuMaskWorkingSource(
    request: NativeHdrMaskRequest,
    signal: AbortSignal,
    frozenPolicy?: Readonly<ResourcePolicySnapshot>,
  ): Promise<HdrMaskSourceLease> {
    if (request.comparisonOf !== undefined) {
      validatePreparedHdrSourceRef(request.comparisonOf)
      if (
        request.comparison !== 'before' ||
        request.comparisonOf.photoId !== request.source.photoId
      )
        throw new Error('Invalid native Before mask lineage.')
    }
    const after = request.comparisonOf
      ? await this.acquireCpuWorkingSource(
          {
            source: request.comparisonOf,
            expectedSettingsRevision: request.expectedSettingsRevision,
          },
          signal,
        )
      : undefined
    let lease: PreparedHdrSourceLease | undefined
    const release = async () => {
      const results = await Promise.allSettled([lease?.release(), after?.release()]),
        failures = results.flatMap((result) =>
          result.status === 'rejected' ? [result.reason] : [],
        )
      if (failures.length)
        throw new AggregateError(failures, 'Native mask source-pair release failed.')
    }
    try {
      const parent = request.comparisonOf,
        before = await this.acquireCpuWorkingSource(
          request,
          signal,
          parent
            ? {
                photoId: parent.photoId,
                cacheId: parent.cacheId,
                workingSha256: parent.workingSha256,
              }
            : undefined,
        )
      lease = before
      const check = async (revision: number, activeSignal: AbortSignal) => {
        await after?.check(revision, activeSignal)
        await before.check(revision, activeSignal)
      }
      const options = await this.options?.(request.source.photoId, signal)
      if (
        !options ||
        options.revision !== request.expectedSettingsRevision ||
        options.processing !== 'hdr-v1'
      )
        throw new Error('Native mask history is not confirmed for this exact source.')
      const parameters = request.comparison === 'before' ? neutralAdjustments : options.adjustments
      if (!parameters) throw new Error('Native mask confirmed adjustments are unavailable.')
      const masks = parameters.localMasks?.length
        ? await this.rangeMasks(request.source.photoId, options, [...parameters.localMasks], signal)
        : parameters.localMasks
      if (!frozenPolicy && !this.firstConfiguration)
        throw new Error('Native mask resource policy is unavailable.')
      const policy = structuredClone(frozenPolicy ?? (await this.firstConfiguration!.policy()))
      signal.throwIfAborted()
      await check(request.expectedSettingsRevision, signal)
      return {
        ...before,
        check,
        release,
        parameters: {
          ...structuredClone(parameters),
          localMasks: masks,
          ...(parameters.localMasks?.length
            ? {
                maskGeometry: structuredClone(
                  before.asset.maskGeometry ??
                    identityMaskGeometry(before.asset.width, before.asset.height),
                ),
              }
            : {}),
        },
        policy: Object.freeze(policy),
        // Enable strip credit only with the future real worker-drain handshake.
        replacesDrainedJsScan: false,
      }
    } catch (error) {
      await release()
      throw error
    }
  }
  private running?: Request
  private blocked = new Set<string>()
  private tail: Promise<unknown> = Promise.resolve()
  private closed = false
  private retainedPhoto?: string
  private directory: string
  private readonly editedViews: EditedViewCache
  private prepareRanges?: (
    id: string,
    options: ProcessingOptions,
    masks: ResolvedMask[],
    signal: AbortSignal,
    force?: boolean,
  ) => Promise<ResolvedMask[]>

  configureMaskRanges(prepare: NonNullable<FullPreviews['prepareRanges']>): void {
    this.prepareRanges = prepare
  }

  private async rangeMasks(
    id: string,
    options: ProcessingOptions,
    masks: ResolvedMask[],
    signal: AbortSignal,
    force = false,
  ) {
    if (!masks.some((mask) => maskCoverageNodes(mask, true).some((node) => node.range)))
      return masks
    if (!this.prepareRanges) throw new Error('Range mask GPU preparation is unavailable.')
    return this.prepareRanges(id, options, masks, signal, force)
  }

  constructor(
    private root: string,
    private original: (id: string) => string | undefined,
    private processor: FullPreviewProcessor,
    private budget = 2 * 1024 ** 3,
    private options?: (id: string, signal: AbortSignal) => Promise<ProcessingOptions>,
    private activity?: (busy: boolean) => void,
    private scheduler?: WorkScheduler,
    private fitIdentity?: (
      id: string,
    ) => Pick<ProcessingOptions, 'revision' | 'sourceSha256'> | undefined,
  ) {
    this.directory = join(root, PREVIEW_VERSION)
    this.editedViews = new EditedViewCache(join(root, 'edited-views'), Math.floor(budget / 4))
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.tail.then(work)
    this.tail = result.catch(() => undefined)
    return result
  }
  private foreground<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return this.scheduler ? this.scheduler.run('interactive', work, signal) : work()
  }

  async open(): Promise<void> {
    await mkdir(this.directory, { recursive: true })
    await this.editedViews.open((id) => !!this.original(id))
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (entry.isDirectory() && /^v\d+$/.test(entry.name) && entry.name !== PREVIEW_VERSION)
        await rm(join(this.root, entry.name), { recursive: true, force: true })
    }
    for (const folder of await readdir(this.directory, { withFileTypes: true })) {
      const path = join(this.directory, folder.name)
      if (!folder.isDirectory()) continue
      const id = folder.name.slice(0, 64)
      const revision = folder.name.slice(65)
      try {
        if (!hashPattern.test(id) || !tokenPattern.test(revision) || !this.original(id))
          throw new Error('Disposable preview')
        const metadata = JSON.parse(await readFile(join(path, 'entry.json'), 'utf8'))
        if (typeof metadata.variant !== 'string' || !metadata.variant)
          throw new Error('Unsupported preview cache entry.')
        if (metadata.maskStackFiles) {
          if (metadata.preparedMaskStack?.key !== metadata.maskStackFiles.key || metadata.linear)
            throw new Error('Invalid consumed Texture cache entry.')
          await validateMaskStackPresentationFiles(path, metadata, metadata.maskStackFiles)
          validatePreparedPreviewLineage(
            { ...metadata, preparedMaskStack: undefined },
            metadata.sourceKey,
            metadata,
          )
        } else validatePreparedPreviewLineage(metadata, metadata.sourceKey, metadata)
        const workingOnly = metadata.format === 'hdr-working'
        if (workingOnly && !metadata.linear?.hdr && !metadata.maskStackFiles)
          throw new Error('Missing HDR source descriptor.')
        const file = workingOnly
          ? { size: 0, isFile: () => true, mtimeMs: Date.now() }
          : await stat(join(path, 'full.rgba'))
        const placeholder = workingOnly
          ? { size: 0, isFile: () => true }
          : await stat(join(path, 'placeholder.png'))
        if (
          !file.isFile() ||
          file.size !== (workingOnly ? 0 : frameByteLength(metadata.width, metadata.height)) ||
          file.size !== metadata.byteLength ||
          (!workingOnly && metadata.format !== 'rgba8-srgb') ||
          !hashPattern.test(metadata.sha256) ||
          typeof metadata.renderId !== 'string' ||
          !placeholder.isFile() ||
          placeholder.size !== metadata.placeholderBytes ||
          placeholder.size > 128 * 1024 ||
          metadata.bytes !==
            file.size +
              placeholder.size +
              (metadata.linear?.byteLength ?? 0) +
              (metadata.maskStackFiles?.candidate.byteLength ?? 0) +
              (metadata.maskStackFiles?.union.byteLength ?? 0) +
              (metadata.firstSurface?.byteLength ?? 0)
        )
          throw new Error('Incomplete preview')
        if (metadata.linear) {
          const linear = await stat(join(path, 'linear.f32'))
          if (
            linear.size !== frameByteLength(metadata.width, metadata.height) * 4 ||
            linear.size !== metadata.linear.byteLength ||
            linear.size > 512 * 1024 ** 2 ||
            !hashPattern.test(metadata.linear.sha256)
          )
            throw new Error('Incomplete linear preview')
          if (metadata.linear.hdr) {
            const hdr = metadata.linear.hdr
            validateHdrSource(hdr.source)
            if (
              hdr.width !== metadata.width ||
              hdr.height !== metadata.height ||
              hdr.byteLength !== linear.size ||
              hdr.sha256 !== metadata.linear.sha256
            )
              throw new Error('Inconsistent HDR descriptor.')
          }
          if (metadata.linear.hdr || metadata.detailSource || metadata.workingGrid) {
            const digest = createHash('sha256')
            for await (const chunk of createReadStream(join(path, 'linear.f32'), {
              highWaterMark: 1024 * 1024,
            }))
              digest.update(chunk)
            if (digest.digest('hex') !== metadata.linear.sha256)
              throw new Error('Damaged prepared working asset.')
          }
        }
        if (metadata.firstSurface) {
          try {
            this.validateFirstArtifact(metadata.firstSurface)
            const firstFile = await open(
              join(path, 'first.rgba16'),
              constants.O_RDONLY | constants.O_NOFOLLOW,
            )
            try {
              await this.validateFirstFile(firstFile, metadata.firstSurface)
            } finally {
              await firstFile.close()
            }
          } catch {
            // A stale/damaged optional rendition must not discard its independently verified F32 source.
            await rm(join(path, 'first.rgba16'), { force: true })
            metadata.bytes -= metadata.firstSurface.byteLength
            delete metadata.firstSurface
            metadata.firstSurfaceDecline = 'cached-first-surface-unavailable'
            await writeFile(join(path, 'entry.json'), JSON.stringify(metadata))
          }
        }
        this.entries.set(folder.name, {
          crop: metadata.crop,
          cropSettings: metadata.cropSettings,
          workingGrid: metadata.workingGrid,
          baseSourceKey: metadata.baseSourceKey,
          detailSource: metadata.detailSource,
          detail: metadata.detail,
          preparedProofVersion: metadata.preparedProofVersion,
          preparedMaskStack: metadata.preparedMaskStack,
          maskStackFiles: metadata.maskStackFiles,
          firstSurface: metadata.firstSurface,
          firstSurfaceDecline: metadata.firstSurfaceDecline,
          diagnostics: metadata.diagnostics,
          statistics: metadata.statistics,
          sourceKey: metadata.sourceKey,
          linear: metadata.linear,
          adjustments: metadata.adjustments,
          variant: metadata.variant,
          settingsRevision: metadata.settingsRevision,
          appliedCorrections: metadata.appliedCorrections,
          id,
          revision,
          path,
          width: metadata.width,
          height: metadata.height,
          byteLength: metadata.byteLength,
          format: metadata.format,
          sha256: metadata.sha256,
          renderId: metadata.renderId,
          placeholderBytes: metadata.placeholderBytes,
          bytes: metadata.bytes,
          usedAt: file.mtimeMs,
          pins: 0,
          invalid: false,
        })
      } catch {
        await rm(path, { recursive: true, force: true })
      }
    }
    await this.prune()
  }

  async getEditedView(ref: EditedViewRef, exactOnly = false) {
    editedViewBytes(ref)
    return this.diskOperation(async () => {
      if (this.closed || this.blocked.has(ref.photoId) || !this.original(ref.photoId)) return null
      if (exactOnly && this.editedViews.isProvisional(ref))
        return { provisional: true as const, pixels: undefined, bins: undefined }
      return this.editedViews.get(ref, exactOnly)
    })
  }

  /** Coalesce batch edits by photo. Never generate an entire folder or
   * compete with the visible revision, which owns its own publication. */
  queueSavedFit(id: string, revision: number, recipe: () => EditedRecipe | undefined) {
    if (this.closed || !this.scheduler || !this.firstConfiguration || !this.lastExtent) return
    this.savedFits.delete(id)
    this.savedFits.set(id, { revision, recipe })
    if (this.savedFits.size > 8) this.savedFits.delete(this.savedFits.keys().next().value!)
    this.scheduleSavedFits()
  }

  private scheduleSavedFits() {
    // Neither the initial timer nor a retry may inherit the interactive
    // mutation's AsyncLocalStorage owner and bypass the scheduler checkpoint.
    clearTimeout(this.savedTimer)
    this.savedTimer = this.scheduler?.detached(() =>
      setTimeout(() => this.generateNextFit(), 1000).unref(),
    )
  }

  private savedFitBusy() {
    return !!(
      this.scheduler?.waitingReason ||
      this.running ||
      this.idle ||
      this.redisplayReservation
    )
  }

  private generateNextFit() {
    const scheduler = this.scheduler
    if (!scheduler || this.generating || this.closed) return
    const controller = new AbortController()
    this.generating = controller
    const run = async () => {
      while (this.savedFits.size && !this.closed && !controller.signal.aborted) {
        await scheduler.checkpoint(controller.signal)
        if (controller.signal.aborted || !this.savedFits.size || this.savedFitBusy()) return
        const [id, task] = this.savedFits.entries().next().value!
        // Keep the task in its bounded slot through every await. A newer
        // save may replace it or evict it; never put the old one back.
        let defer = false
        try {
          if (this.active?.id === id || !this.lastExtent || this.blocked.has(id)) continue
          const target = this.firstConfiguration?.target?.()
          const recipe = task.recipe()
          if (!target || !recipe) continue
          const fit = { ...this.lastExtent, target }
          const view = editedView(
            recipe,
            fit.viewport,
            { fit: true, scale: 1, x: 0, y: 0 },
            target,
            fit.dpr,
          )
          if (!view) continue
          const ref = await diskViewRef(view)
          if (this.editedViews.has(ref)) continue
          // Resolve metadata before entering the background scheduler: an
          // old catalog may itself need foreground metadata refresh.
          const options = await this.options?.(id, controller.signal)
          if (
            !options ||
            options.revision !== task.revision ||
            options.processing !== 'hdr-v1' ||
            !options.metadata.hdrEligible ||
            options.workingAsset ||
            options.retouch?.length ||
            isUpscaled(options.upscaling) ||
            authoredGainMap(options.metadata) ||
            options.adjustments?.localMasks?.some((mask) =>
              maskCoverageNodes(mask).some((node) => node.range),
            )
          )
            continue
          defer =
            (await scheduler.background(
              (signal) => this.enqueue(() => this.generateSavedFit(ref, fit, options, signal)),
              controller.signal,
              true,
            )) === 'busy'
          if (defer) return
        } finally {
          if (!defer && !controller.signal.aborted && this.savedFits.get(id) === task)
            this.savedFits.delete(id)
        }
      }
    }
    const off = scheduler.onChange(() => {
      if (scheduler.waitingReason) controller.abort()
    })
    void run()
      .catch((error: unknown) => {
        if (!controller.signal.aborted && process.env.IRODORI_PREVIEW_DIAGNOSTICS)
          console.warn('Saved Fit unavailable', error)
      })
      .finally(() => {
        off()
        this.generating = undefined
        if (!this.closed && this.savedFits.size) this.scheduleSavedFits()
      })
  }

  private async generateSavedFit(
    ref: EditedViewRef,
    fit: FitViewport,
    options: ProcessingOptions,
    signal: AbortSignal,
  ) {
    const id = ref.photoId
    const current = () => {
      const live = this.fitIdentity?.(id)
      return (
        !signal.aborted &&
        !this.closed &&
        !this.blocked.has(id) &&
        this.active?.id !== id &&
        live?.revision === options.revision &&
        live.sourceSha256 === options.sourceSha256 &&
        this.firstConfiguration?.target?.().generation === fit.target.generation &&
        !!this.original(id)
      )
    }
    if (!current() || !this.detailAdmission || !this.processor.renderSavedFit) return
    if (this.savedFitBusy()) return 'busy'
    const admission = await this.detailAdmission(signal)
    if (!current()) return
    if (this.savedFitBusy()) return 'busy'
    const detail = resolveDetailSettings(options)
    // Both temporary and destination pixels coexist during atomic save.
    // Use the ordinary LRU; the active native source remains pinned.
    const release = await this.reservePreviewDiskBytes(fitBackingBytes(fit), 'Saved Fit')
    let temp: string | undefined
    try {
      const directory = (temp = await mkdtemp(join(this.directory, '.saved-fit-')))
      if (!current()) return
      if (this.savedFitBusy()) return 'busy'
      const input: ProcessingOptions = {
        ...options,
        crop: undefined,
        noiseReduction: undefined,
        detailSharpening: undefined,
        workingOnly: true,
        prepareLinear: true,
        depthAdmission: options.depthBlur ? admission : undefined,
        interactiveFit: {
          ...fit,
          background: true,
          crop: options.crop ?? identityCrop,
          noiseReduction: detail.noiseReduction,
          detailSharpening: detail.detailSharpening,
        },
      }
      await this.processor.renderSavedFit(
        this.original(id)!,
        directory,
        signal,
        input,
        async (progress) => {
          if (progress.status !== 'interactive-fit' || !progress.histogram || !current()) return
          const pixels = await readFile(join(directory, 'interactive-fit.rgba16'), { signal })
          if (
            pixels.byteLength !== editedViewBytes(ref) ||
            createHash('sha256').update(pixels).digest('hex') !== progress.sha256
          )
            throw new Error('Damaged saved Fit.')
          const bins = new Uint32Array(progress.histogram.rgb.flat())
          // Make room for the atomic destination as well as the temporary
          // plane, without releasing either claim early.
          await this.prune(pixels.byteLength + bins.byteLength)
          await this.diskOperation(async () => {
            if (!current()) return
            await this.editedViews.put(
              ref,
              pixels,
              this.budget - this.retainedPreviewBytes() - this.externalDiskBytes,
              bins,
              true,
            )
          })
        },
        {
          policy: admission.policy,
          rendererReservation: admission.reservation,
          originalSha256: options.sourceSha256 ?? id,
          parentWorkingKey: workingSourceIdentity(id, input, true),
        },
      )
    } finally {
      try {
        this.processor.releaseFrame?.()
        if (temp) await rm(temp, { recursive: true, force: true })
      } finally {
        release()
      }
    }
  }

  async saveEditedView(
    ref: EditedViewRef,
    pixels: Uint8Array,
    bins?: Uint32Array,
    provisional?: true,
  ) {
    editedViewBytes(ref)
    if (provisional !== undefined && provisional !== true)
      throw new Error('Invalid preview quality.')
    return this.diskOperation(async () => {
      if (this.closed || this.blocked.has(ref.photoId) || !this.original(ref.photoId)) return
      await this.editedViews.put(
        ref,
        pixels,
        this.budget - this.retainedPreviewBytes() - this.externalDiskBytes,
        bins,
        provisional,
      )
    })
  }

  request(id: string, token: string, regenerate = false): Promise<FullPreview> {
    return this.prepare(id, token, regenerate, false).then((preview) => {
      if (!preview || preview.format !== 'rgba8-srgb')
        throw new Error('The full preview was not generated.')
      return preview
    })
  }

  requestEditing(id: string, token: string, parentRequestId?: string): Promise<FullPreview> {
    if (parentRequestId !== undefined) {
      if (typeof parentRequestId !== 'string' || !tokenPattern.test(parentRequestId))
        return Promise.reject(new Error('Invalid editing preview parent request token.'))
      // Admit the child synchronously before prepare can replace the foreground owner.
      if (this.editingParent?.id !== id || this.editingParent.token !== parentRequestId)
        return Promise.reject(
          new Error('Working preview request cancelled: its parent source is no longer current.'),
        )
    }
    return this.prepare(
      id,
      token,
      false,
      false,
      true,
      false,
      false,
      false,
      undefined,
      undefined,
      false,
      undefined,
      false,
      undefined,
      false,
      parentRequestId,
    ).then((preview) => {
      if (!preview?.linear || preview.format !== 'rgba8-srgb')
        throw new Error('A floating-point preview is unavailable.')
      return preview
    })
  }

  /** One speculative snapshot, under an already completed editor request. Never
   * mutate history, start a second worker, or let a stale request displace the editor. */
  async prepareIdleView(
    parent: string,
    id: string,
    revision: number,
    token: string,
    reservation: ManagedImageBytes,
    toggle?: string,
  ): Promise<HdrPreview | null> {
    validateManagedImageBytes(reservation)
    if (
      typeof id !== 'string' ||
      !hashPattern.test(id) ||
      !Number.isSafeInteger(revision) ||
      typeof token !== 'string' ||
      !tokenPattern.test(token) ||
      token === parent ||
      this.frozenPreviews.has(token) ||
      this.comparisons.has(token) ||
      this.idle ||
      this.running ||
      !this.active?.entry ||
      this.active.token !== parent ||
      this.closed ||
      this.blocked.has(id) ||
      (toggle !== undefined && this.active.id !== id)
    )
      return null
    const idle = { token, abort: new AbortController() }
    this.idle = idle
    try {
      const options = await this.options?.(id, idle.abort.signal)
      if (
        !options ||
        options.processing !== 'hdr-v1' ||
        authoredGainMap(options.metadata) ||
        options.revision !== revision ||
        this.active?.token !== parent ||
        idle.abort.signal.aborted ||
        this.running
      )
        return null
      const frozen = structuredClone(options)
      if (toggle !== undefined) {
        const mask = frozen.adjustments?.localMasks?.find((m) => m.id === toggle)
        if (!mask) return null
        mask.enabled = !mask.enabled
      }
      const frame = await this.requestFrozen(
        id,
        token,
        frozen,
        'hdr',
        reservation,
        idle.abort.signal,
      )
      if (
        frame.format !== 'hdr-working' ||
        idle.abort.signal.aborted ||
        this.active?.token !== parent
      ) {
        await this.release(token)
        return null
      }
      return frame
    } finally {
      // The speculative slot remains occupied through renderer upload.
      if (this.idle === idle && !this.frozenPreviews.has(token)) this.idle = undefined
    }
  }

  /** A main-owned immutable edit snapshot with its own independently releasable source lease. */
  async requestFrozen(
    id: string,
    token: string,
    options: ProcessingOptions,
    rendition: 'sdr' | 'hdr',
    rendererReservation?: ManagedImageBytes,
    signal?: AbortSignal,
  ): Promise<DisplayPreview> {
    return this.prepareFrozen(id, token, options, rendition, rendererReservation, signal)
  }

  async requestFrozenSdrPixels(
    id: string,
    token: string,
    options: ProcessingOptions,
    signal: AbortSignal,
    reservation?: ManagedImageBytes,
  ): Promise<FullPreview> {
    const preview = await this.prepareFrozen(id, token, options, 'sdr', reservation, signal, true)
    if (preview.format === 'rgba8-srgb') return preview
    await this.release(token)
    throw new Error('The registered SDR photograph is unavailable.')
  }

  private async prepareFrozen(
    id: string,
    token: string,
    options: ProcessingOptions,
    rendition: 'sdr' | 'hdr',
    rendererReservation?: ManagedImageBytes,
    signal?: AbortSignal,
    prepareSdrPixels = false,
  ): Promise<DisplayPreview> {
    signal?.throwIfAborted()
    if (this.frozenPreviews.has(token) || !tokenPattern.test(token))
      throw new Error('Invalid frozen preview request.')
    if (rendition !== 'sdr' && rendition !== 'hdr') throw new Error('Invalid comparison rendition.')
    if (rendererReservation) validateManagedImageBytes(rendererReservation)
    const owner: FrozenPreviewOwner = {
      id,
      abort: new AbortController(),
      options: structuredClone(options),
    }
    const abort = () => owner.abort.abort(signal?.reason)
    signal?.addEventListener('abort', abort, { once: true })
    this.frozenPreviews.set(token, owner)
    try {
      // HDR snapshots retain their native source even when the requested display is SDR.
      const work = this.prepare(
        id,
        token,
        false,
        false,
        true,
        true,
        !prepareSdrPixels &&
          options.processing === 'hdr-v1' &&
          !(rendition === 'sdr' && authoredGainMap(options.metadata)),
        rendition === 'sdr',
        undefined,
        rendererReservation,
        false,
        undefined,
        false,
        undefined,
        true,
        undefined,
        owner,
        signal,
      )
      owner.work = work
      const preview = await work
      owner.abort.signal.throwIfAborted()
      if (!preview?.linear)
        throw new Error('The full-resolution floating-point comparison source is unavailable.')
      if (rendition === 'hdr' && !preview.linear.hdr)
        throw new Error(
          'The requested HDR comparison rendition is unavailable for this SDR photograph.',
        )
      return preview
    } catch (error) {
      await this.release(token)
      throw error
    } finally {
      signal?.removeEventListener('abort', abort)
    }
  }

  private async confirmedRetouchOptions(id: string, revision: number, signal: AbortSignal) {
    signal.throwIfAborted()
    const path = this.original(id)
    if (!path) throw new Error('The Retouch photograph is unavailable.')
    const options = await this.options?.(id, signal)
    signal.throwIfAborted()
    if (!options || options.revision !== revision || this.closed || this.blocked.has(id))
      throw new Error('Retouch settings changed. Reopen the Retouch draft.')
    if (!retouchSourceKind(path, options)) throw new Error(retouchSourceRequirement)
    return options
  }

  /** Render the draft stack without publishing it as a photo edit. */
  async requestRetouch(
    id: string,
    revision: number,
    token: string,
    retouch: RetouchRenderRepair[],
    signal: AbortSignal,
  ): Promise<FullPreview> {
    const options = await this.confirmedRetouchOptions(id, revision, signal)
    // Retouch's matched review uses a display-referred SDR bitmap even on a RAW master.
    const preview = await this.prepareFrozen(
      id,
      token,
      { ...options, retouch },
      'sdr',
      undefined,
      signal,
      true,
    )
    try {
      await this.confirmedRetouchOptions(id, revision, signal)
      if (preview.format !== 'rgba8-srgb') throw new Error('Retouch requires an SDR preview.')
      return preview
    } catch (error) {
      await this.release(token)
      throw error
    }
  }

  /** Pin the native oriented pre-detail working source and its canonical lens mapping. */
  async acquireRetouchSource(
    id: string,
    revision: number,
    token: string,
    signal: AbortSignal,
    retouch?: RetouchRenderRepair[],
  ): Promise<WorkingAssetLease> {
    const options = await this.confirmedRetouchOptions(id, revision, signal)
    const sourceOptions = {
      ...options,
      retouch: retouch ?? options.retouch,
      adjustments: neutralAdjustments,
      crop: undefined,
      upscaling: undefined,
      noiseReduction: undefined,
      detailSharpening: undefined,
    }
    let lease = await this.acquireWorkingAsset(id, sourceOptions, signal)
    try {
      if (!lease) {
        await this.requestFrozen(
          id,
          token,
          sourceOptions,
          options.processing === 'hdr-v1' ? 'hdr' : 'sdr',
          undefined,
          signal,
        )
        try {
          lease = await this.acquireWorkingAsset(id, sourceOptions, signal)
        } finally {
          await this.release(token)
        }
      }
      await this.confirmedRetouchOptions(id, revision, signal)
      if (!lease) throw new Error('The native Retouch source is unavailable.')
      return {
        ...lease,
        asset: {
          ...lease.asset,
          maskGeometry: lease.asset.hdr?.maskGeometry ?? lease.asset.maskGeometry,
        },
      }
    } catch (error) {
      lease?.release()
      throw error
    }
  }

  private workingRef(entry: Entry): PreparedPreviewSourceRef | undefined {
    return entry.linear && entry.sourceKey
      ? { photoId: entry.id, cacheId: entry.revision, workingSha256: entry.linear.sha256 }
      : undefined
  }

  private comparisonAfter(
    ref: PreparedPreviewSourceRef,
    options: ProcessingOptions,
    captured?: Entry,
  ): Entry {
    const entry = captured ?? this.entries.get(`${ref.photoId}-${ref.cacheId}`)
    if (
      !entry?.linear ||
      !entry.sourceKey ||
      entry.invalid ||
      entry.linear.sha256 !== ref.workingSha256 ||
      preparedWorkingIdentity(ref.photoId, options, Boolean(entry.linear.hdr), entry) !==
        entry.sourceKey
    )
      throw new Error('The comparison source revision or processing identity changed.')
    return entry
  }

  /** An independently leased, revision-checked Before source on the same committed native grid. */
  async requestComparison(
    source: PreparedPreviewSourceRef,
    token: string,
    expectedRevision: number,
  ): Promise<DisplayPreview> {
    validatePreparedPreviewSourceRef(source)
    if (
      typeof token !== 'string' ||
      !tokenPattern.test(token) ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 ||
      this.closed ||
      this.blocked.has(source.photoId) ||
      !this.original(source.photoId) ||
      this.active?.token === token ||
      [...this.background].some((request) => request.token === token)
    )
      throw new Error('Invalid prepared comparison request.')
    if (this.comparisons.size) throw new Error('A comparison source is already in use.')
    const ref = structuredClone(source),
      after = this.entries.get(`${ref.photoId}-${ref.cacheId}`)
    if (!after?.linear || after.invalid || after.linear.sha256 !== ref.workingSha256)
      throw new Error('The prepared comparison source is unavailable.')
    after.pins++
    const owner: ComparisonOwner = { id: ref.photoId, abort: new AbortController(), after }
    this.comparisons.set(token, owner)
    try {
      const work = this.prepare(
        ref.photoId,
        token,
        false,
        false,
        true,
        true,
        Boolean(after.linear.hdr),
        false,
        undefined,
        undefined,
        false,
        undefined,
        true,
        { after: ref, expectedRevision, owner },
      )
      owner.work = work
      this.comparisonDrains.add(work)
      void work.finally(() => this.comparisonDrains.delete(work)).catch(() => undefined)
      const frame = await work
      owner.abort.signal.throwIfAborted()
      if (!frame?.workingSource || !frame.linear || frame.settingsRevision !== expectedRevision)
        throw new Error('The unfiltered comparison source is unavailable.')
      const before = this.entries.get(`${ref.photoId}-${frame.workingSource.cacheId}`)
      if (
        !before?.linear ||
        before.invalid ||
        before.width !== after.width ||
        before.height !== after.height ||
        Boolean(before.linear.hdr) !== Boolean(after.linear.hdr) ||
        JSON.stringify(before.crop ?? null) !== JSON.stringify(after.crop ?? null)
      )
        throw new Error('The comparison geometry or source domain changed.')
      before.pins++
      owner.before = before
      const options = await this.options?.(ref.photoId, owner.abort.signal)
      owner.abort.signal.throwIfAborted()
      if (!options || options.revision !== expectedRevision)
        throw new Error('The comparison settings revision changed.')
      this.comparisonAfter(ref, options)
      return {
        ...frame,
        comparisonOf: {
          version: PREPARED_COMPARISON_VERSION,
          after: ref,
          settingsRevision: expectedRevision,
        },
      }
    } catch (error) {
      if (this.comparisons.get(token) === owner) await this.release(token)
      throw error
    }
  }

  private retireComparison(token: string, reason: string): ComparisonOwner | undefined {
    const owner = this.comparisons.get(token)
    if (!owner) return
    this.comparisons.delete(token)
    owner.abort.abort(new Error(reason))
    owner.after.pins--
    if (owner.before) owner.before.pins--
    return owner
  }

  /** Read-only source lease for a crop draft; it never writes confirmed geometry. */
  async requestCropSource(
    id: string,
    token: string,
    expectedRevision: number,
  ): Promise<DisplayPreview> {
    const before = await this.confirmedCropOptions(id, expectedRevision)
    try {
      const frame = await this.prepare(
        id,
        token,
        false,
        false,
        true,
        false,
        before.processing === 'hdr-v1',
        false,
        undefined,
        undefined,
        true,
      )
      await this.confirmedCropOptions(id, expectedRevision)
      if (!frame?.linear || frame.settingsRevision !== expectedRevision)
        throw new Error('Native crop geometry is unavailable.')
      return { ...frame, sourceSpace: 'uncropped' }
    } catch (error) {
      await this.release(token)
      throw error
    }
  }

  private async confirmedCropOptions(
    id: string,
    expectedRevision: number,
  ): Promise<ProcessingOptions> {
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 ||
      !hashPattern.test(id) ||
      this.closed ||
      this.blocked.has(id) ||
      !this.original(id)
    )
      throw new Error('Invalid crop context request.')
    const options = await this.options?.(id, new AbortController().signal)
    if (
      !options ||
      options.revision !== expectedRevision ||
      this.closed ||
      this.blocked.has(id) ||
      !this.original(id)
    )
      throw new Error('Crop context revision conflict. Reload the confirmed settings.')
    return options
  }

  private async nativeCropSource(
    id: string,
    expectedRevision: number,
    sourceLens?: LensSettings,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted()
    const before = await this.confirmedCropOptions(id, expectedRevision)
    signal?.throwIfAborted()
    // Admission needs the oriented, corrected grid, not a second preview request.
    // Never use provisional catalog dimensions or an edited/derived grid here.
    if (before.processing === 'hdr-v1' && !sourceLens) {
      const key = workingSourceIdentity(id, before, true)
      for (const entry of this.entries.values()) {
        const hdr = entry.linear?.hdr
        if (
          entry.id !== id ||
          !hdr ||
          entry.invalid ||
          entry.crop ||
          entry.workingGrid ||
          entry.detailSource ||
          entry.sourceKey !== key
        )
          continue
        // A geometry admission is a real use of the corrected parent.
        // Otherwise new mask combinations evict the grid they all need,
        // forcing another RAW job before the next eye change can commit.
        entry.usedAt = Date.now()
        return {
          source: { width: hdr.width, height: hdr.height },
          maskGeometry:
            hdr.maskGeometry ??
            entry.linear?.maskGeometry ??
            identityMaskGeometry(hdr.width, hdr.height),
          options: before,
          renderingIdentity: `${hdrSourceVersion(hdr.source)}-${hdr.sha256}`,
        }
      }
    }
    const token = randomUUID(),
      frame = await this.prepare(
        id,
        token,
        false,
        false,
        true,
        true,
        before.processing === 'hdr-v1',
        false,
        undefined,
        undefined,
        true,
        sourceLens,
        true,
        undefined,
        true,
        undefined,
        undefined,
        signal,
      ),
      after = await this.confirmedCropOptions(id, expectedRevision)
    if (!frame?.linear) throw new Error('Native crop geometry is unavailable.')
    return {
      source: { width: frame.width, height: frame.height },
      maskGeometry: frame.maskGeometry ?? identityMaskGeometry(frame.width, frame.height),
      options: after,
      renderingIdentity: frame.renderId,
    }
  }

  /** Authoritative oriented/corrected native dimensions; catalog dimensions are never substituted. */
  async getCropContext(id: string, expectedRevision: number): Promise<PhotoCropContext> {
    const prepared = await this.nativeCropSource(id, expectedRevision),
      source = prepared.source,
      settings = structuredClone(prepared.options.crop ?? identityCrop)
    return {
      photoId: id,
      revision: expectedRevision,
      source,
      settings,
      geometry: cropGeometry(source, settings),
      renderingIdentity: prepared.renderingIdentity,
    }
  }

  /** Geometry-only admission precedes immutable content and history publication. */
  async validateMaskEdit(
    id: string,
    expectedRevision: number,
    masks: ResolvedMask[],
    candidate?: ProposedGeometry,
    signal = new AbortController().signal,
  ): Promise<void> {
    if (masks.length)
      await this.validateWorkingGeometry(id, expectedRevision, masks, candidate, signal)
  }

  private workingMaskResources(
    masks: readonly ResolvedMask[],
    maskGeometry: MaskGeometry,
    image: CropSize,
  ) {
    const unfiltered = masks.map((mask) =>
      mapMaskCoverage(mask, (node) => ({
        ...node,
        edge: { featherPx: 0, shiftPx: 0 },
        preparedCoverage: undefined,
      })),
    )
    const packed = packLocalMasks({ localMasks: unfiltered, maskGeometry }, image, true)
    const atlas = maskBaseAtlasPlan({ localMasks: unfiltered }, true)
    const layers = new Set(
      masks.flatMap((root) =>
        maskCoverageNodes(root).flatMap((mask) =>
          maskHasEdges(mask)
            ? [`edge:${maskEdgePixelIdentity(mask)}`]
            : mask.preparedRangeBase
              ? [mask.preparedRangeBase.hash]
              : mask.base
                ? [mask.base.hash]
                : [],
        ),
      ),
    ).size
    const atlasBytes = maskGeometry.canonicalWidth * maskGeometry.canonicalHeight * layers
    if (atlasBytes > maskCapabilities.maxBaseAtlasBytes)
      throw new Error(
        'Mask coverage exceeds the 256 MiB native atlas limit. Reset Mask edges or remove a generated mask.',
      )
    return { layers, bytes: packed.byteLength + atlasBytes + atlas.uploadBytes }
  }

  private async admitRasterPresentation(
    image: CropSize,
    maskBytes: number,
    maskedTexture: boolean,
    signal: AbortSignal,
  ) {
    if (!this.cropAdmission) throw new Error('Raster preview resource admission is unavailable.')
    const { policy, reservation } = await this.cropAdmission(signal, 'replace-editor-raster')
    signal.throwIfAborted()
    validateRasterWorkingSize(
      image,
      this.rasterViewport?.(),
      maskBytes,
      maskedTexture,
      policy.vram.effectiveBytes,
      reservation.vramBytes,
    )
  }

  async validateWorkingGeometry(
    id: string,
    expectedRevision: number,
    masks: ResolvedMask[],
    candidate?: ProposedGeometry,
    signal = new AbortController().signal,
  ) {
    const prepared = await this.nativeCropSource(id, expectedRevision, candidate?.lens, signal)
    if (candidate)
      prepared.options = {
        ...prepared.options,
        crop: structuredClone(candidate.crop),
        upscaling: candidate.upscaling ?? prepared.options.upscaling,
        settings: { ...candidate.lens },
      }
    const native = cropGeometry(prepared.source, prepared.options.crop ?? identityCrop),
      crop = workingGeometry(native, prepared.options.upscaling)
    masks = await this.rangeMasks(id, prepared.options, masks, signal, true)
    const resources = this.workingMaskResources(
      masks,
      croppedMaskGeometry(prepared.maskGeometry, crop),
      crop,
    )
    const { canonicalWidth: width, canonicalHeight: height } = prepared.maskGeometry
    if (masks.some(maskTreeHasEdges)) {
      if (!this.cropAdmission) throw new Error('Mask edge resource admission is unavailable.')
      const memory = maskEdgeMemoryPlan(width, height, masks, await this.cropAdmission(signal))
      if (!memory.accepted)
        throw new Error(
          'Mask edges exceed the current image-memory budget. Reset Mask edges or close other processing before retrying.',
        )
    }
    const maskedTexture = hasMaskedTexture({ localMasks: masks })
    if (
      (resources.layers || maskedTexture || isUpscaled(prepared.options.upscaling)) &&
      (prepared.options.processing !== 'hdr-v1' || authoredGainMap(prepared.options.metadata))
    ) {
      await this.admitRasterPresentation(crop, resources.bytes, maskedTexture, signal)
    }
    await this.confirmedCropOptions(id, expectedRevision)
    return { native, working: crop }
  }

  async getMaskContext(
    id: string,
    expectedRevision: number,
  ): Promise<import('../shared/mask-geometry').PhotoMaskContext> {
    const prepared = await this.nativeCropSource(id, expectedRevision)
    const crop = workingGeometry(
      cropGeometry(prepared.source, prepared.options.crop ?? identityCrop),
      prepared.options.upscaling,
    )
    return {
      photoId: id,
      revision: expectedRevision,
      geometry: croppedMaskGeometry(prepared.maskGeometry, crop),
      width: crop.width,
      height: crop.height,
      renderingIdentity: prepared.renderingIdentity,
    }
  }

  /** Main-only preflight uses the proposed lens variant without publishing settings or history. */
  async validateCropEdit(
    id: string,
    expectedRevision: number,
    settings: CropSettings,
    lens?: LensSettings,
    signal?: AbortSignal,
  ) {
    validateCrop(settings)
    if (lens) {
      validatePatch({ lens })
      if (Object.keys(lens).length !== 3) throw new Error('Incomplete crop lens settings.')
    }
    const crop = structuredClone(settings),
      sourceLens = lens ? { ...lens } : undefined,
      prepared = await this.nativeCropSource(id, expectedRevision, sourceLens, signal)
    return cropGeometry(prepared.source, crop)
  }

  async requestCached(id: string, token: string): Promise<FullPreview | null> {
    const preview = await this.prepare(id, token, false, true)
    return preview?.format === 'rgba8-srgb' ? preview : null
  }
  async requestHdr(
    id: string,
    token: string,
    regenerate = false,
    mode: 'sdr' | 'hdr' = 'hdr',
    firstSurface?: HdrFirstSurfaceRequest,
    rendererReservation?: ManagedImageBytes,
    fit?: FitViewport,
  ): Promise<HdrPreview | null> {
    if (mode !== 'sdr' && mode !== 'hdr') throw new Error('Invalid preview mode.')
    if (firstSurface !== undefined) validateHdrFirstSurfaceRequest(firstSurface)
    if (fit !== undefined) {
      validateFitViewport(fit)
      if (fit.target.mode !== mode) throw new Error('Interactive Fit target changed.')
      // The hint may suppress redundant output. Never inherit lease,
      // draft or background flags from a renderer.
      fit = {
        viewport: fit.viewport,
        dpr: fit.dpr,
        target: fit.target,
        ...(fit.displayed === true &&
          process.platform === 'darwin' &&
          this.firstConfiguration?.sourceReady && { displayed: true as const }),
      }
    }
    if (rendererReservation !== undefined) {
      validateManagedImageBytes(rendererReservation)
      if (
        firstSurface &&
        (firstSurface.rendererReservation.ramBytes !== rendererReservation.ramBytes ||
          firstSurface.rendererReservation.vramBytes !== rendererReservation.vramBytes)
      )
        throw new Error('HDR preparation reservations disagree.')
    }
    const preview = await this.prepare(
      id,
      token,
      regenerate,
      false,
      true,
      false,
      true,
      mode === 'sdr',
      structuredClone({ firstSurface, fit }),
      rendererReservation === undefined
        ? firstSurface === undefined
          ? undefined
          : structuredClone(firstSurface.rendererReservation)
        : structuredClone(rendererReservation),
    )
    return preview?.format === 'hdr-working' ? preview : null
  }

  private prepare(
    id: string,
    token: string,
    regenerate: boolean,
    cachedOnly: boolean,
    prepareLinear = false,
    background = false,
    workingOnly = false,
    preferPrimary = false,
    display?: { firstSurface?: HdrFirstSurfaceRequest; fit?: FitViewport },
    rendererReservation?: ManagedImageBytes,
    sourceSpace = false,
    sourceLens?: LensSettings,
    unfiltered = false,
    comparison?: ComparisonContext,
    geometryRead = false,
    editingParentRequestId?: string,
    frozen?: FrozenPreviewOwner,
    readSignal?: AbortSignal,
  ): Promise<DisplayPreview | null> {
    if (
      this.closed ||
      typeof id !== 'string' ||
      !hashPattern.test(id) ||
      typeof token !== 'string' ||
      !tokenPattern.test(token) ||
      typeof regenerate !== 'boolean'
    )
      return Promise.reject(new Error('Invalid preview request.'))
    if (this.blocked.has(id) || !this.original(id))
      return Promise.reject(new Error('This photo is unavailable.'))
    if (!background) this.idle?.abort.abort()
    if (!background && editingParentRequestId === undefined) this.editingParent = { id, token }
    if (!background) {
      if (this.finalFit && (this.finalFit.request.id !== id || regenerate)) this.finalFit.finish()
      if (this.retainedPhoto && this.retainedPhoto !== id) this.processor.releaseFrame?.()
      this.retainedPhoto = id
    }
    if (!background) {
      for (const job of this.analyses.keys())
        job.abort(new Error('Statistics interrupted by foreground preview.'))
      for (const job of this.background)
        // Same-photo masks and presentation share the serialized source owner.
        // Geometry remains revision-fenced and is cancelled by settings changes.
        if (!job.geometryRead || job.id !== id)
          job.abort.abort(new Error('Statistics interrupted by active preview.'))
      this.detach(false)
    }
    const firstSurface = display?.firstSurface
    const started = performance.now()
    if (!background) this.diagnostics = { photoId: id, loadingStage: 'preparing', timings: {} }
    const request: Request = {
      id,
      token,
      abort: frozen?.abort ?? comparison?.owner.abort ?? new AbortController(),
      sourceSpace,
      unfiltered,
      geometryRead,
      frozenSnapshot: Boolean(frozen),
      fitExtent: display?.fit && { viewport: display.fit.viewport, dpr: display.fit.dpr },
    }
    const abortRead = () => request.abort.abort(readSignal?.reason)
    if (readSignal?.aborted) abortRead()
    else readSignal?.addEventListener('abort', abortRead, { once: true })
    if (frozen) frozen.request = request
    if (background) this.background.add(request)
    else this.active = request
    const work = this.foreground(
      () =>
        this.enqueue(async () => {
          if (this.finalFit) await this.finalFit.done
          await this.retiringFit
          this.running = request
          this.activity?.(true)
          try {
            const check = () => {
              request.abort.signal.throwIfAborted()
              if (this.closed || this.blocked.has(id) || !this.original(id))
                throw new Error('This photo is unavailable.')
            }
            check()
            const resolved = frozen
              ? structuredClone(frozen.options)
              : structuredClone(await this.options?.(id, request.abort.signal))
            if (comparison) {
              if (!resolved || resolved.revision !== comparison.expectedRevision)
                throw new Error('The comparison settings revision changed.')
              const after = this.comparisonAfter(comparison.after, resolved),
                admission = await this.spatialAdmission(
                  'detail',
                  { rendererReservation },
                  request.abort.signal,
                )
              rendererReservation = admission.reservation
              if (!workingOnly) {
                const memory = detailProofMemoryPlan(after.crop?.source ?? after, admission, {
                  hdr: Boolean(after.linear?.hdr),
                  authoredHdr: Boolean(after.linear?.hdr?.source.display),
                  preferGpu: false,
                })
                if (!memory.accepted)
                  throw new Error('Comparison preview exceeds the frozen managed image budgets.')
              }
            }
            const crop = resolved?.crop,
              options = resolved
                ? {
                    ...resolved,
                    crop: undefined,
                    upscaling: sourceSpace ? undefined : resolved.upscaling,
                    depthBlur: comparison ? undefined : resolved.depthBlur,
                    retouch: comparison ? undefined : resolved.retouch,
                    noiseReduction: unfiltered ? undefined : resolved.noiseReduction,
                    detailSharpening: unfiltered ? undefined : resolved.detailSharpening,
                    adjustments:
                      comparison || (sourceSpace && unfiltered)
                        ? neutralAdjustments
                        : sourceSpace && resolved.adjustments
                          ? pointOnlyMaskAdjustments(resolved.adjustments)
                          : resolved.adjustments,
                    settings: sourceLens ? { ...sourceLens } : resolved.settings,
                  }
                : undefined
            if (
              options?.adjustments?.localMasks?.length &&
              (!workingOnly || hasMaskedTexture(options.adjustments))
            ) {
              options.adjustments = {
                ...options.adjustments,
                localMasks: await this.rangeMasks(
                  id,
                  options,
                  [...options.adjustments.localMasks],
                  request.abort.signal,
                ),
              }
            }
            if (workingOnly && options?.processing !== 'hdr-v1') return null
            if (workingOnly && preferPrimary && authoredGainMap(options?.metadata)) return null
            if (
              options &&
              (isUpscaled(options.upscaling) ||
                resolveDetailSettings(options).active ||
                hasMaskedTexture(options.adjustments ?? neutralAdjustments) ||
                (crop && !sourceSpace && !isUncropped(crop)))
            )
              return await this.prepareSpatial(
                request,
                options,
                sourceSpace ? identityCrop : (crop ?? identityCrop),
                {
                  workingOnly,
                  cachedOnly,
                  regenerate,
                  background,
                  opensDisplayBitmap: !background && !prepareLinear && !workingOnly,
                  firstSurface,
                  fit: display?.fit,
                  rendererReservation,
                  started,
                },
              )
            if (options) {
              options.prepareLinear = prepareLinear
              options.workingOnly = workingOnly
            }
            check()
            const sourceKey = options ? workingSourceIdentity(id, options, workingOnly) : undefined
            if (firstSurface && this.firstConfiguration && options && sourceKey) {
              const policy = await this.firstConfiguration.policy()
              check()
              request.first = {
                ...firstSurface,
                originalSha256: options.sourceSha256 ?? id,
                parentWorkingKey: sourceKey,
                policy,
              }
              if (hasLocalMasks(options.adjustments ?? neutralAdjustments))
                request.firstDecline = 'unsupported-first-surface-view'
              else if (
                firstSurface.settingsRevision !== options.revision ||
                !sameAdjustments(firstSurface.parameters, options.adjustments ?? neutralAdjustments)
              )
                request.firstDecline = 'settings-revision-changed'
              else if (
                !firstSurface.view.fit ||
                firstSurface.view.x !== 0 ||
                firstSurface.view.y !== 0 ||
                firstSurface.comparison !== 'after' ||
                firstSurface.hdrRanges
              )
                request.firstDecline = 'unsupported-first-surface-view'
              else if (options.depthBlur) request.firstDecline = 'unsupported-first-surface-view'
              else if (options.retouch?.length)
                request.firstDecline = 'retouch-requires-complete-working-source'
              else if (options.metadata.mergeMaster || authoredGainMap(options.metadata))
                request.firstDecline = 'unsupported-first-surface-source'
              else if (workingOnly) options.firstSurface = request.first
            } else if (firstSurface) request.firstDecline = 'first-surface-unavailable'
            let linearEntry =
              sourceKey && !regenerate
                ? [...this.entries.values()].find(
                    (entry) =>
                      entry.id === id &&
                      entry.sourceKey === sourceKey &&
                      entry.linear &&
                      !entry.invalid,
                  )
                : undefined
            if (linearEntry && options && !options.metadata.mergeMaster) {
              linearEntry.pins++
              request.linearEntry = linearEntry
              options.workingAsset = {
                path: join(linearEntry.path, 'linear.f32'),
                width: linearEntry.width,
                height: linearEntry.height,
                ...linearEntry.linear!,
              }
              options.prepareLinear = false
              if (workingOnly) delete options.workingAsset
            }
            const variant = workingOnly
              ? `working-${sourceKey}`
              : options
                ? createHash('sha256')
                    .update(
                      JSON.stringify([
                        id,
                        rasterSourceVersion(options.metadata, workingOnly),
                        options.processing ?? 'display-referred-v1',
                        options.processing === 'hdr-v1'
                          ? options.metadata.mergeMaster
                            ? HDR_SOURCE_VERSION
                            : HDR_RAW_SOURCE_VERSION
                          : null,
                        LENS_RENDER_VERSION,
                        CROP_POLICY,
                        rawDecoderDefinitions,
                        cameraProfiles,
                        options.metadata.lensProfile.identity,
                        options.metadata.whiteBalance?.identity,
                        options.settings,
                        ...retouchPixelIdentity(options.retouch),
                        ...(options.depthBlur ? [options.depthBlur.edit] : []),
                        adjustmentPixelKey(options.adjustments ?? neutralAdjustments),
                        options.processing === 'hdr-v1'
                          ? [HDR_ADJUSTMENT_VERSION, HDR_OUTPUT_VERSION]
                          : ADJUSTMENT_VERSION,
                      ]),
                    )
                    .digest('hex')
                : 'uncorrected'
            if (regenerate) {
              for (const entry of this.entries.values())
                if (
                  entry.id === id &&
                  (entry.variant === variant || (workingOnly && entry.sourceKey === sourceKey))
                )
                  entry.invalid = true
            }
            let entry: Entry | undefined = [...this.entries.values()]
              .filter((entry) => entry.id === id && entry.variant === variant && !entry.invalid)
              .sort((a, b) => b.usedAt - a.usedAt)[0]
            if (!entry && workingOnly && linearEntry?.linear?.hdr) entry = linearEntry
            if (entry) {
              try {
                if (
                  workingOnly &&
                  (await stat(join(entry.path, 'linear.f32'))).size !== entry.linear?.byteLength
                )
                  throw new Error('Incomplete HDR source.')
                const file = workingOnly ? { size: 0 } : await stat(join(entry.path, 'full.rgba'))
                const placeholder = workingOnly
                  ? { size: 0 }
                  : await stat(join(entry.path, 'placeholder.png'))
                if (
                  !workingOnly &&
                  (file.size !== entry.byteLength || placeholder.size !== entry.placeholderBytes)
                )
                  throw new Error('Incomplete preview')
              } catch {
                entry.invalid = true
                entry = undefined
              }
            }
            const cacheHit = !!entry
            if (!entry && cachedOnly) return null
            if (!entry) {
              const revision = randomUUID()
              const temporary = join(this.directory, `.tmp-${revision}`)
              const path = join(this.directory, `${id}-${revision}`)
              let published = false
              try {
                await mkdir(temporary)
                check()
                let rawPreparation: import('./preview-types').HdrRawPreparation | undefined
                if (
                  workingOnly &&
                  sourceKey &&
                  options?.processing === 'hdr-v1' &&
                  options.metadata.hdrEligible &&
                  !options.workingAsset &&
                  !options.metadata.mergeMaster &&
                  !authoredGainMap(options.metadata) &&
                  rendererReservation &&
                  this.firstConfiguration &&
                  cameraProfile(options.metadata.make ?? '', options.metadata.model ?? '')?.gpu
                ) {
                  const policy = request.first?.policy ?? (await this.firstConfiguration.policy())
                  check()
                  rawPreparation = {
                    originalSha256: options.sourceSha256 ?? id,
                    parentWorkingKey: sourceKey,
                    policy,
                    rendererReservation,
                  }
                }
                if (options?.depthBlur)
                  options.depthAdmission = await this.spatialAdmission(
                    'depth',
                    { rendererReservation },
                    request.abort.signal,
                  )
                if (options?.retouch?.length)
                  options.retouchAdmission = await this.spatialAdmission(
                    'detail',
                    { rendererReservation },
                    request.abort.signal,
                  )
                const dimensions = await this.withDepthParent(id, options, regenerate, (input) =>
                  this.processor.renderFull(
                    this.original(id)!,
                    temporary,
                    request.abort.signal,
                    input,
                    options?.firstSurface
                      ? (progress) => this.acceptFirstProgress(request, progress, temporary)
                      : undefined,
                    rawPreparation,
                  ),
                )
                check()
                const file = workingOnly ? { size: 0 } : await stat(join(temporary, 'full.rgba'))
                const placeholder = workingOnly
                  ? { size: 0 }
                  : await stat(join(temporary, 'placeholder.png'))
                if (
                  file.size !==
                    (workingOnly ? 0 : frameByteLength(dimensions.width, dimensions.height)) ||
                  file.size !== dimensions.byteLength ||
                  dimensions.format !== (workingOnly ? 'hdr-working' : 'rgba8-srgb') ||
                  !hashPattern.test(dimensions.sha256) ||
                  placeholder.size !== dimensions.placeholderBytes ||
                  placeholder.size > 128 * 1024
                )
                  throw new Error('The decoder produced an invalid preview.')
                if (workingOnly) {
                  const asset = dimensions.linear?.hdr
                  if (
                    !asset ||
                    !dimensions.linear ||
                    asset.byteLength !== frameByteLength(dimensions.width, dimensions.height) * 4 ||
                    asset.sha256 !== dimensions.linear.sha256 ||
                    !hashPattern.test(asset.sha256) ||
                    (await stat(join(temporary, 'linear.f32'))).size !== asset.byteLength
                  )
                    throw new Error('The decoder produced an invalid HDR source.')
                  validateHdrSource(asset.source)
                }
                if (
                  dimensions.firstSurface &&
                  (!this.matchesFirstArtifact(request, dimensions.firstSurface) ||
                    dimensions.firstSurface.identity.image.width !== dimensions.width ||
                    dimensions.firstSurface.identity.image.height !== dimensions.height)
                )
                  throw new Error(
                    'The first HDR surface lineage does not match the completed source.',
                  )
                await writeFile(
                  join(temporary, 'entry.json'),
                  JSON.stringify({
                    ...dimensions,
                    sourceKey,
                    variant,
                    bytes:
                      file.size +
                      placeholder.size +
                      (dimensions.linear?.byteLength ?? 0) +
                      (dimensions.firstSurface?.byteLength ?? 0),
                  }),
                )
                check()
                await rename(temporary, path)
                check()
                entry = {
                  ...dimensions,
                  sourceKey,
                  variant,
                  id,
                  revision,
                  path,
                  bytes:
                    file.size +
                    placeholder.size +
                    (dimensions.linear?.byteLength ?? 0) +
                    (dimensions.firstSurface?.byteLength ?? 0),
                  usedAt: Date.now(),
                  pins: 0,
                  invalid: false,
                }
                this.entries.set(`${id}-${revision}`, entry)
                for (const owner of this.firstOwners) {
                  if (owner.offer.requestId === request.token && !owner.entry) {
                    owner.entry = entry
                    entry.pins++
                  }
                }
                published = true
              } finally {
                if (!published) await this.retireFirstSurfaces(request.token)
                await rm(temporary, { recursive: true, force: true })
                if (!published) await rm(path, { recursive: true, force: true })
              }
            }
            if (prepareLinear && !entry.linear && !linearEntry) {
              const temporary = join(this.directory, `.tmp-${randomUUID()}`)
              entry.pins++
              try {
                await this.prune(entry.byteLength * 5 + entry.placeholderBytes)
                await mkdir(temporary)
                if (options?.depthBlur && !options.depthAdmission)
                  options.depthAdmission = await this.spatialAdmission(
                    'depth',
                    { rendererReservation },
                    request.abort.signal,
                  )
                if (options?.retouch?.length && !options.retouchAdmission)
                  options.retouchAdmission = await this.spatialAdmission(
                    'detail',
                    { rendererReservation },
                    request.abort.signal,
                  )
                const prepared = await this.processor.renderFull(
                  this.original(id)!,
                  temporary,
                  request.abort.signal,
                  options,
                )
                check()
                if (
                  !prepared.linear ||
                  prepared.width !== entry.width ||
                  prepared.height !== entry.height ||
                  prepared.linear.byteLength !== entry.byteLength * 4 ||
                  prepared.linear.byteLength > 512 * 1024 ** 2 ||
                  !hashPattern.test(prepared.linear.sha256)
                )
                  throw new Error('Invalid linear preview.')
                const linear = await stat(join(temporary, 'linear.f32'))
                if (linear.size !== prepared.linear.byteLength)
                  throw new Error('Incomplete linear preview.')
                await rename(join(temporary, 'linear.f32'), join(entry.path, 'linear.f32'))
                entry.linear = prepared.linear
                entry.bytes += prepared.linear.byteLength
                await writeFile(join(entry.path, 'entry.json'), JSON.stringify(entry))
              } finally {
                entry.pins--
                await rm(temporary, { recursive: true, force: true })
              }
            }
            if (workingOnly && request.first && !request.firstDecline && cacheHit) {
              if (!entry.firstSurface || entry.firstSurfaceDecline)
                request.firstDecline = 'cached-source-has-no-first-surface'
              else {
                const artifact = {
                  ...entry.firstSurface,
                  identity: {
                    ...entry.firstSurface.identity,
                    generation: request.first.generation,
                  },
                }
                try {
                  if (this.matchesFirstArtifact(request, artifact))
                    await this.publishFirstSurface(
                      request,
                      artifact,
                      join(entry.path, 'first.rgba16'),
                      entry,
                    )
                  else request.firstDecline = 'cached-first-surface-identity-mismatch'
                } catch {
                  request.abort.signal.throwIfAborted()
                  check()
                  request.firstDecline = 'cached-first-surface-unavailable'
                }
              }
            }
            if (workingOnly) linearEntry = entry
            else linearEntry ??= entry.linear ? entry : undefined
            check()
            entry.usedAt = Date.now()
            await utimes(
              join(entry.path, workingOnly ? 'linear.f32' : 'full.rgba'),
              new Date(),
              new Date(entry.usedAt),
            )
            check()
            entry.pins++
            request.entry = entry
            await this.prune()
            check()
            const renderId = workingOnly
              ? `${hdrSourceVersion(entry.linear!.hdr!.source)}-${entry.linear!.sha256}`
              : entry.renderId
            if (!background)
              this.diagnostics = {
                photoId: id,
                revision: options?.revision ?? 0,
                renderingIdentity: renderId,
                preparationBackend: entry.diagnostics?.backend,
                cacheHit,
                loadingStage: 'prepared',
                timings: {
                  ...entry.diagnostics?.timings,
                  preparationMs: performance.now() - started,
                },
              }
            return {
              firstSurfacePolicy: request.first?.policy,
              firstSurfaceLineage:
                entry.linear?.hdr && entry.sourceKey
                  ? { parentWorkingKey: entry.sourceKey, workingSha256: entry.linear.sha256 }
                  : undefined,
              firstSurfaceDecline: request.firstDecline ?? entry.firstSurfaceDecline,
              maskGeometry:
                linearEntry?.linear?.hdr?.maskGeometry ??
                linearEntry?.linear?.maskGeometry ??
                identityMaskGeometry(entry.width, entry.height),
              adjustments: options?.adjustments ?? entry.adjustments,
              workingSource: linearEntry ? this.workingRef(linearEntry) : undefined,
              ...(linearEntry?.detailSource || options?.depthBlur || options?.retouch?.length
                ? { requiresUnfilteredComparison: true as const }
                : {}),
              sourceRef: linearEntry?.linear?.hdr
                ? {
                    photoId: id,
                    cacheId: linearEntry.revision,
                    workingSha256: linearEntry.linear.sha256,
                    renderingIdentity: `${hdrSourceVersion(linearEntry.linear.hdr.source)}-${linearEntry.linear.sha256}`,
                  }
                : undefined,
              linear: linearEntry?.linear
                ? {
                    ...linearEntry.linear,
                    url: `irodori-photo://library/${id}/linear/${PREVIEW_VERSION}/${linearEntry.revision}`,
                  }
                : undefined,
              settingsRevision: options?.revision ?? 0,
              appliedCorrections: entry.appliedCorrections,
              photoId: id,
              requestId: token,
              format: workingOnly ? 'hdr-working' : entry.format,
              byteLength: workingOnly ? entry.linear!.byteLength : entry.byteLength,
              sha256: workingOnly ? entry.linear!.sha256 : entry.sha256,
              renderId,
              placeholderUrl: workingOnly
                ? undefined
                : `irodori-photo://library/${id}/placeholder/${PREVIEW_VERSION}/${entry.revision}`,
              width: entry.width,
              height: entry.height,
              url: `irodori-photo://library/${id}/${workingOnly ? 'linear' : 'full'}/${PREVIEW_VERSION}/${entry.revision}`,
            } as DisplayPreview
          } catch (error) {
            if (
              !background &&
              editingParentRequestId === undefined &&
              this.editingParent?.id === id &&
              this.editingParent?.token === token
            )
              this.editingParent = undefined
            if (this.active === request) {
              this.diagnostics.loadingStage = 'failed'
              this.detach(false)
            }
            throw error
          } finally {
            if (background) {
              if (!frozen) {
                if (request.entry) request.entry.pins--
                if (request.linearEntry) request.linearEntry.pins--
              }
              this.background.delete(request)
            }
            if (this.running === request) this.running = undefined
            this.activity?.(false)
          }
        }),
      request.abort.signal,
    )
    request.work = readSignal
      ? work.finally(() => {
          readSignal.removeEventListener('abort', abortRead)
          this.background.delete(request)
        })
      : work
    return request.work
  }

  private async spatialAdmission(
    stage: 'crop' | 'detail' | 'depth',
    flags: Pick<CropRequestOptions, 'rendererReservation'>,
    signal: AbortSignal,
    texture?: CropSize,
  ): Promise<DetailAdmission> {
    signal.throwIfAborted()
    const provider = stage === 'crop' ? this.cropAdmission : this.detailAdmission,
      admission = provider
        ? await provider(signal)
        : flags.rendererReservation && this.firstConfiguration
          ? {
              policy: await this.firstConfiguration.policy(),
              reservation: flags.rendererReservation,
            }
          : undefined
    signal.throwIfAborted()
    if (!admission)
      throw new Error(
        `${stage === 'crop' ? 'Crop' : stage === 'depth' ? 'Depth Blur' : 'Detail'} preview requires a current resource admission.`,
      )
    if (texture && this.redisplayReservation && !textureFitsWithDisplay(texture, admission)) {
      this.finalFit?.finish()
      const request = this.active
      if (request?.fit) await this.releaseDisplayFit(request.token)
      else await this.retiringFit
      signal.throwIfAborted()
      // Re-query the live renderer and policy. Subtracting a constant
      // here could silently uncharge allocations made while we waited.
      return this.spatialAdmission(stage, flags, signal)
    }
    return structuredClone(admission)
  }

  /** Reuse only an already resident pre-Depth linear source. Do not fork
   * the cold path or store a second full frame just to warm this cache. */
  private async withDepthParent<T extends ProcessingOptions | undefined>(
    id: string,
    options: T,
    regenerate: boolean | undefined,
    render: (input: T) => Promise<FullPreviewResult>,
  ) {
    if (
      regenerate ||
      !options?.workingOnly ||
      options.processing !== 'hdr-v1' ||
      !options.depthBlur ||
      options.workingAsset ||
      options.metadata.mergeMaster ||
      authoredGainMap(options.metadata) ||
      !options.metadata.hdrEligible
    )
      return render(options)
    const key = workingSourceIdentity(id, { ...options, depthBlur: undefined }, true)
    const parent = [...this.entries.values()].find(
      (entry) =>
        entry.id === id &&
        !entry.invalid &&
        !entry.crop &&
        !entry.detailSource &&
        !entry.workingGrid &&
        entry.sourceKey === key &&
        entry.linear?.hdr?.source.highlightBlend &&
        !entry.linear.hdr.source.display &&
        entry.linear.hdr.maskGeometry &&
        !entry.linear.hdr.maskGeometry.crop,
    )
    if (!parent?.linear) return render(options)
    parent.pins++
    try {
      const asset = {
        ...structuredClone(parent.linear),
        width: parent.width,
        height: parent.height,
        path: join(parent.path, 'linear.f32'),
      }
      const result = await render({
        ...options,
        sourceSha256: options.sourceSha256 ?? id,
        rawDepthParent: { key, asset, appliedCorrections: parent.appliedCorrections },
      })
      parent.usedAt = Date.now()
      return result
    } catch (error) {
      if (!(error instanceof DepthParentIntegrityError) || error.parentKey !== key) throw error
      // Invalidate this pinned generation by reference, not a replacement
      // under the same key. Corruption remains a visible integrity error.
      parent.invalid = true
      if (!error.missing) throw error
    } finally {
      parent.pins--
    }
    // Nothing was written before parent validation. Reuse the same frozen
    // request and cancellation signal exactly once, without another lookup.
    return render(options)
  }

  /** Runs inside the existing serialized request, with the same deletion/cancellation owner. */
  private async prepareSpatial(
    request: Request,
    options: ProcessingOptions,
    settings: CropSettings,
    flags: CropRequestOptions,
  ): Promise<DisplayPreview | null> {
    const { id, token, abort } = request,
      signal = abort.signal,
      hdrSource =
        options.processing === 'hdr-v1' &&
        (!authoredGainMap(options.metadata) || flags.workingOnly),
      upstreamKey = workingSourceIdentity(id, options, hdrSource),
      detail = resolveDetailSettings(options),
      gridControls = workingGridControls(options),
      selectedOptions = { ...options, crop: settings },
      parameters = options.adjustments ?? neutralAdjustments,
      textureActive = hasMaskedTexture(parameters),
      publish = this.firstConfiguration?.publishFit,
      supportsFit =
        publish &&
        flags.workingOnly &&
        !flags.regenerate &&
        !flags.background &&
        !gridControls &&
        !options.retouch?.length &&
        !options.metadata.mergeMaster &&
        !authoredGainMap(options.metadata) &&
        !options.workingAsset &&
        (detail.active || textureActive) &&
        !parameters.localMasks?.some((mask) => maskCoverageNodes(mask).some((node) => node.range)),
      fit = supportsFit ? flags.fit : undefined,
      check = () => {
        signal.throwIfAborted()
        if (this.closed || this.blocked.has(id) || !this.original(id))
          throw new Error('This photo is unavailable.')
      },
      recent = () =>
        [...this.entries.values()]
          .filter((entry) => entry.id === id && !entry.invalid)
          .sort((a, b) => b.usedAt - a.usedAt),
      renditionKey = (key: string) =>
        flags.workingOnly && !textureActive
          ? `working-${key}`
          : createHash('sha256')
              .update(
                JSON.stringify([
                  detail.active ? 'detail-rendition-v1' : 'cropped-rendition-v1',
                  PREPARED_PROOF_VERSION,
                  key,
                  adjustmentPixelKey(parameters),
                  ADJUSTMENT_VERSION,
                  HDR_ADJUSTMENT_VERSION,
                  HDR_OUTPUT_VERSION,
                  ...(textureActive ? ['masked-texture-app-v1', flags.workingOnly] : []),
                ]),
              )
              .digest('hex')
    check()
    if (flags.firstSurface)
      request.firstDecline = detail.active
        ? 'detail-view-requires-complete-working-source'
        : 'cropped-view-requires-complete-working-source'
    let source = recent().find(
      (entry) =>
        entry.linear &&
        entry.sourceKey &&
        preparedWorkingIdentity(id, selectedOptions, hdrSource, entry) === entry.sourceKey,
    )
    let sourceCacheHit = !!source
    if (source && flags.regenerate) {
      for (const entry of recent()) if (entry.sourceKey === source.sourceKey) entry.invalid = true
      source = undefined
      sourceCacheHit = false
    }
    if (flags.regenerate)
      for (const entry of recent())
        if (!entry.crop && entry.sourceKey === upstreamKey) entry.invalid = true
    if (source) {
      try {
        if ((await stat(join(source.path, 'linear.f32'))).size !== source.linear!.byteLength)
          throw new Error('Incomplete cropped source.')
      } catch {
        source.invalid = true
        source = undefined
        sourceCacheHit = false
      }
      check()
    }
    let needsMaskFit = sourceCacheHit
    let base: Entry | undefined
    if (!source) {
      base = recent().find(
        (entry) =>
          !entry.crop &&
          entry.linear &&
          entry.sourceKey &&
          preparedWorkingIdentity(id, selectedOptions, hdrSource, entry, true) === entry.sourceKey,
      )
      base ??= recent().find(
        (entry) =>
          !entry.crop && !entry.detailSource && entry.linear && entry.sourceKey === upstreamKey,
      )
      // Geometry reads and interrupted selections can leave only an uncropped
      // parent. Offer Fit at the first missing expensive stage, never twice.
      const cachedBase = !!base
      needsMaskFit = cachedBase && (!detail.active || !!base?.detailSource)
      const spatialFit = fit && {
        ...fit,
        crop: settings,
        noiseReduction: detail.noiseReduction,
        detailSharpening: detail.detailSharpening,
      }
      if (!base) {
        if (flags.cachedOnly) return null
        const baseOptions: ProcessingOptions = {
          ...options,
          crop: undefined,
          upscaling: undefined,
          noiseReduction: undefined,
          detailSharpening: undefined,
          firstSurface: undefined,
          prepareLinear: true,
          workingOnly: hdrSource,
        }
        if (baseOptions.depthBlur)
          baseOptions.depthAdmission = await this.spatialAdmission('depth', flags, signal)
        if (baseOptions.retouch?.length)
          baseOptions.retouchAdmission = await this.spatialAdmission('detail', flags, signal)
        let preparation: import('./preview-types').HdrRawPreparation | undefined
        if (
          hdrSource &&
          options.metadata.hdrEligible &&
          !options.workingAsset &&
          !options.metadata.mergeMaster &&
          !authoredGainMap(options.metadata) &&
          flags.rendererReservation &&
          this.firstConfiguration &&
          cameraProfile(options.metadata.make ?? '', options.metadata.model ?? '')?.gpu
        ) {
          preparation = {
            originalSha256: options.sourceSha256 ?? id,
            parentWorkingKey: upstreamKey,
            rendererReservation: flags.rendererReservation,
            policy: await this.firstConfiguration.policy(),
          }
          check()
        }
        if (preparation) baseOptions.interactiveFit = spatialFit
        base = await this.createPreparedEntry(
          request,
          upstreamKey,
          `uncropped-source-${upstreamKey}`,
          (directory) =>
            this.withDepthParent(id, baseOptions, flags.regenerate, (input) =>
              this.processor.renderFull(
                this.original(id)!,
                directory,
                signal,
                input,
                baseOptions.interactiveFit && fit && publish
                  ? (progress) =>
                      this.acceptInteractiveFit(request, directory, options, fit, progress, publish)
                  : undefined,
                preparation,
              ),
            ),
        )
        // The corrected source remains valid across a point edit. If its
        // final frame is still converting, don't start an obsolete Detail
        // job that would immediately be cancelled and take the worker down.
        if (this.finalFit?.request === request) {
          await this.finalFit.done
          check()
        }
      }
      if (!gridControls && detail.active && !base.detailSource) {
        if (flags.cachedOnly) return null
        if (!this.processor.prepareDetailPreview)
          throw new Error('The detail preview worker is unavailable.')
        const parent = base
        parent.pins++
        try {
          check()
          if (!parent.linear) throw new Error('Missing native detail source.')
          const asset = {
              ...structuredClone(parent.linear),
              width: parent.width,
              height: parent.height,
              path: join(parent.path, 'linear.f32'),
            },
            detailSource: DetailSourceLineage = {
              sourceIdentity: upstreamKey,
              asset: {
                width: asset.width,
                height: asset.height,
                sha256: asset.sha256,
                ...(asset.hdr
                  ? { source: asset.hdr.source, whiteBalance: asset.hdr.whiteBalance }
                  : { transform: asset.transform }),
              },
              noiseReduction: detail.noiseReduction,
              detailSharpening: detail.detailSharpening,
            },
            key = detailLineageKey(detailSource),
            admission = await this.spatialAdmission('detail', flags, signal),
            detailFit =
              cachedBase && asset.hdr && !asset.hdr.source.display ? spatialFit : undefined
          check()
          base = await this.createPreparedEntry(
            request,
            key,
            renditionKey(key),
            (directory) =>
              this.processor.prepareDetailPreview!(
                this.original(id)!,
                directory,
                {
                  ...admission,
                  asset,
                  sourceIdentity: upstreamKey,
                  noiseReduction: detail.noiseReduction,
                  detailSharpening: detail.detailSharpening,
                  options: {
                    ...options,
                    processing: asset.hdr ? 'hdr-v1' : 'display-referred-v1',
                    sourceSha256: options.sourceSha256 ?? id,
                    interactiveFit: detailFit,
                    noiseReduction: undefined,
                    detailSharpening: undefined,
                    crop: undefined,
                    firstSurface: undefined,
                  },
                  workingOnly: hdrSource,
                  backend: spatialExecutionBackend(process.env.IRODORI_PREVIEW_BACKEND, 'detail'),
                },
                signal,
                detailFit && fit && publish
                  ? (progress) =>
                      this.acceptInteractiveFit(request, directory, options, fit, progress, publish)
                  : undefined,
              ),
            { detailSource },
          )
          parent.usedAt = Date.now()
        } finally {
          parent.pins--
        }
      }
      base.pins++
      try {
        check()
        if (
          !base.linear ||
          (await stat(join(base.path, 'linear.f32'))).size !== base.linear.byteLength
        )
          throw new Error('Incomplete uncropped working source.')
        const baseKey = base.sourceKey!,
          geometry = cropGeometry(base, settings),
          sourceKey = workingGridKey(baseKey, geometry, gridControls)
        if (geometry.identity && !gridControls) source = base
        else {
          if (flags.cachedOnly) return null
          if (!this.processor.prepareCropPreview)
            throw new Error('The crop preview worker is unavailable.')
          const admission = await this.spatialAdmission('crop', flags, signal)
          check()
          source = await this.createPreparedEntry(
            request,
            sourceKey,
            renditionKey(sourceKey),
            (directory) =>
              this.processor.prepareCropPreview!(
                this.original(id)!,
                directory,
                {
                  ...admission,
                  asset: {
                    ...base!.linear!,
                    width: base!.width,
                    height: base!.height,
                    path: join(base!.path, 'linear.f32'),
                  },
                  settings,
                  options: gridControls
                    ? options
                    : { ...options, noiseReduction: undefined, detailSharpening: undefined },
                  workingOnly: flags.workingOnly,
                  backend: spatialExecutionBackend(process.env.IRODORI_PREVIEW_BACKEND, 'crop'),
                },
                signal,
              ).then((frame) => ({ ...frame, detail: base!.detail })),
            {
              baseSourceKey: baseKey,
              cropSettings: settings,
              detailSource: base.detailSource,
              workingGrid: gridControls,
            },
          )
        }
        base.usedAt = Date.now()
      } finally {
        base.pins--
      }
    }
    check()
    if (!source?.linear || !source.sourceKey) throw new Error('Cropped working data unavailable.')
    const sourceEntry = source,
      linear = source.linear,
      variant = renditionKey(source.sourceKey)
    const textureGeometry = sourceEntry.crop
      ? croppedMaskGeometry(
          linear.hdr?.maskGeometry ??
            linear.maskGeometry ??
            identityMaskGeometry(sourceEntry.crop.source.width, sourceEntry.crop.source.height),
          sourceEntry.crop,
        )
      : (linear.hdr?.maskGeometry ??
        linear.maskGeometry ??
        identityMaskGeometry(sourceEntry.width, sourceEntry.height))
    const texturePoint = { ...parameters, maskGeometry: textureGeometry }
    sourceEntry.pins++
    request.linearEntry = sourceEntry
    // A portable scale may have been accepted on a different device. Refuse an
    // impossible Editor surface before preparing Texture, including on a cold open.
    if (flags.opensDisplayBitmap && !hdrSource && isUpscaled(options.upscaling)) {
      const masks = this.workingMaskResources(
        parameters.localMasks ?? [],
        textureGeometry,
        sourceEntry,
      )
      await this.admitRasterPresentation(sourceEntry, masks.bytes, textureActive, signal)
      check()
    }
    let matching = recent().find(
      (entry) =>
        entry.variant === variant &&
        (!textureActive || Boolean(entry.maskStackFiles)) &&
        (flags.workingOnly || entry.format === 'rgba8-srgb'),
    )
    if (matching?.maskStackFiles) {
      try {
        if (matching.maskStackFiles.parentSha256 !== linear.sha256)
          throw new Error('Texture cache parent changed.')
        if (matching.maskStackFiles.pointKey !== adjustmentPixelKey(texturePoint))
          throw new Error('Texture cache point context changed.')
        await validateMaskStackPresentationBytes(
          matching.path,
          matching,
          matching.maskStackFiles,
          signal,
        )
      } catch {
        signal.throwIfAborted()
        matching.invalid = true
        matching = undefined
      }
    }
    let entry =
      matching ??
      (!textureActive &&
      (flags.workingOnly ||
        (sourceEntry.format === 'rgba8-srgb' &&
          sourceEntry.preparedProofVersion === PREPARED_PROOF_VERSION &&
          sameAdjustments(sourceEntry.adjustments ?? neutralAdjustments, parameters)))
        ? sourceEntry
        : undefined)
    const cacheHit = sourceCacheHit && !!entry
    let maskTimings: Record<string, number> | undefined
    if (!entry) {
      if (flags.cachedOnly) return null
      entry = await this.createPreparedEntry(
        request,
        sourceEntry.sourceKey!,
        variant,
        async (directory) => {
          const preparedOptions: ProcessingOptions = {
            ...options,
            upscaling: undefined,
            noiseReduction: undefined,
            detailSharpening: undefined,
            crop: undefined,
            firstSurface: undefined,
            prepareLinear: false,
            workingOnly: false,
            workingAsset: {
              ...linear,
              width: sourceEntry.width,
              height: sourceEntry.height,
              path: join(sourceEntry.path, 'linear.f32'),
            },
          }
          if (textureActive) {
            if (!this.processor.prepareMaskStack)
              throw new Error('The Texture processing worker is unavailable.')
            const admission = await this.spatialAdmission('detail', flags, signal, sourceEntry)
            const geometry = textureGeometry
            const point = texturePoint
            preparedOptions.adjustments = point
            preparedOptions.workingAsset = {
              ...preparedOptions.workingAsset!,
              maskGeometry: geometry,
            }
            const reservation = await this.reservePreviewDiskBytes(
              sourceEntry.width * sourceEntry.height * (flags.workingOnly ? 20 : 24) + 128 * 1024,
              'Texture preview',
              request,
            )
            request.textureDisk = reservation
            {
              // Cold preparation can seed the next mask interaction from
              // the real post-Detail parent, but must not publish twice.
              const maskFit = linear.hdr && !linear.hdr.source.display ? fit : undefined
              const job: import('./processing/mask-stack-preparation').MaskStackPreparationJob = {
                parent: { identity: sourceEntry.sourceKey!, asset: preparedOptions.workingAsset },
                adjustments: point,
                domain: linear.hdr
                  ? linear.hdr.source.display
                    ? 'authored-hdr'
                    : 'scene-linear'
                  : 'raster',
                transform: linear.transform,
                whiteBalance: linear.hdr
                  ? (hdrAdjustmentMatrix(point, linear.hdr.whiteBalance) ?? undefined)
                  : undefined,
                admission,
                interactiveFit: maskFit && {
                  viewport: maskFit,
                  originalSha256: options.sourceSha256 ?? id,
                  revision: options.revision,
                  ...(!needsMaskFit && { primeOnly: true }),
                },
              }
              const result = await this.processor.prepareMaskStack(
                directory,
                job,
                signal,
                needsMaskFit && maskFit && publish
                  ? (progress) =>
                      this.acceptInteractiveFit(
                        request,
                        directory,
                        options,
                        maskFit,
                        progress,
                        publish,
                      )
                  : undefined,
              )
              check()
              if (result.request) {
                const { stack } = result.request
                validatePreparedMaskStack(stack, job)
                if (
                  stack.candidate.path !== join(directory, 'mask-stack.f32') ||
                  stack.union.path !== join(directory, 'mask-union.f32')
                )
                  throw new Error('Texture preview files belong to a different request.')
              } else if (!result.skipped) throw new Error('Missing completed Texture stack.')
              const verifying = performance.now()
              const files = result.request
                ? await maskStackPresentationFiles(
                    result.request,
                    adjustmentPixelKey(point),
                    signal,
                  )
                : undefined
              maskTimings = { ...result.timings, maskStripProofMs: performance.now() - verifying }
              // The HDR presenter consumes the leased parent and two verified Float32
              // planes. An SDR proof is a different rendition, never an HDR prerequisite.
              if (flags.workingOnly) {
                if (!files) return null // All Texture roots had empty coverage.
                return {
                  width: sourceEntry.width,
                  height: sourceEntry.height,
                  format: 'hdr-working',
                  byteLength: 0,
                  placeholderBytes: 0,
                  sha256: files.candidate.sha256,
                  renderId: `hdr-masked-${files.key}`,
                  settingsRevision: options.revision,
                  maskStackFiles: files,
                  preparedMaskStack: {
                    key: files.key,
                    consumed: files.consumed,
                    parentSha256: files.parentSha256,
                  },
                  detail: sourceEntry.detail,
                  crop: sourceEntry.crop,
                  adjustments: parameters,
                }
              }
              if (!this.processor.renderPreparedFull)
                throw new Error('The prepared preview worker is unavailable.')
              const rendering = performance.now()
              const frame = await this.processor.renderPreparedFull(
                directory,
                preparedOptions,
                signal,
                'gpu',
                result.request,
              )
              maskTimings.maskRasterProofMs = performance.now() - rendering
              check()
              return {
                ...frame,
                maskStackFiles: files,
                detail: sourceEntry.detail,
                crop: sourceEntry.crop,
                adjustments: parameters,
                renderId: `${frame.renderId}-masked-texture-app-v1-${variant}`,
              }
            }
          }
          let backend: 'cpu' | 'gpu' | 'auto' = (process.env.IRODORI_PREVIEW_BACKEND ?? 'auto') as
            'cpu' | 'gpu' | 'auto'
          if (detail.active) {
            const admission = await this.spatialAdmission('detail', flags, signal),
              memory = detailProofMemoryPlan(sourceEntry, admission, {
                hdr: Boolean(linear.hdr),
                authoredHdr: Boolean(linear.hdr?.source.display),
                preferGpu: backend !== 'cpu',
              })
            if (!memory.accepted)
              throw new Error('Detail preview exceeds the frozen managed image budgets.')
            backend = memory.backend
            if (!this.processor.renderPreparedFull)
              throw new Error('The prepared preview worker is unavailable.')
          }
          const frame = this.processor.renderPreparedFull
            ? await this.processor.renderPreparedFull(directory, preparedOptions, signal, backend)
            : await this.processor.renderFull(
                this.original(id)!,
                directory,
                signal,
                preparedOptions,
              )
          check()
          if (
            frame.width !== sourceEntry.width ||
            frame.height !== sourceEntry.height ||
            frame.format !== 'rgba8-srgb' ||
            frame.settingsRevision !== options.revision ||
            !sameAdjustments(frame.adjustments ?? neutralAdjustments, parameters)
          )
            throw new Error('The prepared source and rendered preview disagree.')
          return {
            ...frame,
            detail: sourceEntry.detail,
            crop: sourceEntry.crop,
            renderId:
              sourceEntry.crop || sourceEntry.detailSource
                ? `${frame.renderId}-${sourceEntry.sourceKey}`
                : frame.renderId,
          }
        },
        {
          ...(sourceEntry.crop
            ? {
                baseSourceKey: sourceEntry.baseSourceKey,
                cropSettings: settings,
                workingGrid: sourceEntry.workingGrid,
              }
            : {}),
          detailSource: sourceEntry.detailSource,
        },
      )
    }
    check()
    if (
      !flags.workingOnly &&
      ((await stat(join(entry.path, 'full.rgba'))).size !== entry.byteLength ||
        (await stat(join(entry.path, 'placeholder.png'))).size !== entry.placeholderBytes)
    ) {
      entry.invalid = true
      throw new Error('Incomplete cropped display frame. Retry this preview.')
    }
    if (flags.workingOnly && !linear.hdr) throw new Error('HDR crop source unavailable.')
    entry.usedAt = sourceEntry.usedAt = Date.now()
    entry.pins++
    request.entry = entry
    await this.prune()
    check()
    const renderingIdentity = linear.hdr
        ? `${hdrSourceVersion(linear.hdr.source)}-${linear.sha256}`
        : undefined,
      renderId = flags.workingOnly
        ? `${renderingIdentity!}${entry.maskStackFiles ? `-${entry.maskStackFiles.key}` : ''}`
        : entry.renderId
    // The editing request reopens the just-prepared bitmap's stack.
    // Preserve the work that produced it, not just the subsequent hit.
    if (maskTimings && entry.maskStackFiles) entry.maskTimings = maskTimings
    if (
      process.platform === 'darwin' &&
      supportsFit &&
      entry.maskStackFiles &&
      linear.hdr &&
      !linear.hdr.source.display
    ) {
      request.preparedFit = {
        revision: options.revision,
        sourceSha256: options.sourceSha256,
        adjustments: texturePoint,
      }
    }
    if (
      process.platform === 'darwin' &&
      cacheHit &&
      fit &&
      publish &&
      linear.hdr &&
      !linear.hdr.source.display
    ) {
      this.reopenCachedFit(request, sourceEntry, options, texturePoint, fit, publish)
    }
    if (!flags.background)
      this.diagnostics = {
        photoId: id,
        revision: options.revision,
        renderingIdentity: renderId,
        preparationBackend: sourceEntry.diagnostics?.backend,
        cacheHit,
        loadingStage: 'prepared',
        timings: {
          ...sourceEntry.diagnostics?.timings,
          ...entry.maskTimings,
          preparationMs: performance.now() - flags.started,
        },
      }
    return {
      crop: sourceEntry.crop,
      maskGeometry: sourceEntry.crop
        ? croppedMaskGeometry(
            linear.hdr?.maskGeometry ??
              linear.maskGeometry ??
              identityMaskGeometry(sourceEntry.crop.source.width, sourceEntry.crop.source.height),
            sourceEntry.crop,
          )
        : (linear.hdr?.maskGeometry ??
          linear.maskGeometry ??
          identityMaskGeometry(sourceEntry.width, sourceEntry.height)),
      firstSurfaceDecline: request.firstDecline,
      adjustments: parameters,
      workingSource: this.workingRef(sourceEntry),
      ...(sourceEntry.detailSource ||
      (gridControls && detail.active) ||
      textureActive ||
      options.depthBlur ||
      options.retouch?.length
        ? { requiresUnfilteredComparison: true as const }
        : {}),
      ...(request.preparedFit && { editableTextureFit: true as const }),
      preparedMaskStack: entry.preparedMaskStack,
      settingsRevision: options.revision,
      appliedCorrections: sourceEntry.appliedCorrections,
      sourceRef: renderingIdentity
        ? {
            photoId: id,
            cacheId: sourceEntry.revision,
            workingSha256: linear.sha256,
            renderingIdentity,
          }
        : undefined,
      linear: {
        ...linear,
        ...(entry.maskStackFiles
          ? {
              preparedMasks: {
                ...entry.maskStackFiles,
                candidate: {
                  ...entry.maskStackFiles.candidate,
                  url: `irodori-photo://library/${id}/mask-stack/${PREVIEW_VERSION}/${entry.revision}`,
                },
                union: {
                  ...entry.maskStackFiles.union,
                  url: `irodori-photo://library/${id}/mask-union/${PREVIEW_VERSION}/${entry.revision}`,
                },
              },
            }
          : {}),
        ...(linear.hdr && entry.maskStackFiles
          ? {
              hdr: {
                ...linear.hdr,
                preparedMasks: {
                  ...entry.maskStackFiles,
                  candidate: {
                    ...entry.maskStackFiles.candidate,
                    url: `irodori-photo://library/${id}/mask-stack/${PREVIEW_VERSION}/${entry.revision}`,
                  },
                  union: {
                    ...entry.maskStackFiles.union,
                    url: `irodori-photo://library/${id}/mask-union/${PREVIEW_VERSION}/${entry.revision}`,
                  },
                },
              },
            }
          : {}),
        url: `irodori-photo://library/${id}/linear/${PREVIEW_VERSION}/${sourceEntry.revision}`,
      },
      photoId: id,
      requestId: token,
      width: sourceEntry.width,
      height: sourceEntry.height,
      format: flags.workingOnly ? 'hdr-working' : 'rgba8-srgb',
      byteLength: flags.workingOnly ? linear.byteLength : entry.byteLength,
      sha256: flags.workingOnly ? linear.sha256 : entry.sha256,
      renderId,
      placeholderUrl: flags.workingOnly
        ? undefined
        : `irodori-photo://library/${id}/placeholder/${PREVIEW_VERSION}/${entry.revision}`,
      url: `irodori-photo://library/${id}/${flags.workingOnly ? 'linear' : 'full'}/${PREVIEW_VERSION}/${flags.workingOnly ? sourceEntry.revision : entry.revision}`,
    } as DisplayPreview
  }

  /** Publish spatial variants into the existing cache, with path-free recoverable lineage. */
  private async createPreparedEntry(
    request: Request,
    sourceKey: string,
    variant: string,
    produce: (directory: string) => Promise<FullPreviewResult | null>,
    lineage?: PreparedPreviewLineage,
  ): Promise<Entry> {
    const revision = randomUUID(),
      temporary = join(this.directory, `.tmp-${revision}`),
      path = join(this.directory, `${request.id}-${revision}`)
    let published = false
    try {
      await mkdir(temporary)
      const frame = await produce(temporary)
      request.abort.signal.throwIfAborted()
      if (!frame) {
        if (!request.linearEntry?.linear?.hdr) throw new Error('Missing Texture bypass source.')
        return request.linearEntry
      }
      const workingOnly = frame.format === 'hdr-working',
        expected = workingOnly ? 0 : frameByteLength(frame.width, frame.height),
        file = workingOnly ? { size: 0 } : await stat(join(temporary, 'full.rgba')),
        placeholder = workingOnly ? { size: 0 } : await stat(join(temporary, 'placeholder.png'))
      if (
        !['rgba8-srgb', 'hdr-working'].includes(frame.format) ||
        frame.byteLength !== expected ||
        file.size !== expected ||
        !hashPattern.test(frame.sha256) ||
        placeholder.size !== frame.placeholderBytes ||
        placeholder.size > 128 * 1024
      )
        throw new Error('The worker produced an invalid prepared preview.')
      if (workingOnly && !frame.linear?.hdr && !frame.maskStackFiles)
        throw new Error('Missing prepared HDR working source.')
      if (frame.linear) {
        if (
          frame.linear.byteLength !== frameByteLength(frame.width, frame.height) * 4 ||
          frame.linear.byteLength > 512 * 1024 ** 2 ||
          !hashPattern.test(frame.linear.sha256) ||
          (await stat(join(temporary, 'linear.f32'))).size !== frame.linear.byteLength
        )
          throw new Error('Invalid prepared working file.')
        if (frame.linear.hdr) {
          const hdr = frame.linear.hdr
          validateHdrSource(hdr.source)
          if (
            hdr.width !== frame.width ||
            hdr.height !== frame.height ||
            hdr.byteLength !== frame.linear.byteLength ||
            hdr.sha256 !== frame.linear.sha256
          )
            throw new Error('Invalid prepared HDR descriptor.')
        }
      }
      if (frame.maskStackFiles) {
        if (frame.preparedMaskStack?.key !== frame.maskStackFiles.key || frame.linear)
          throw new Error('Invalid Texture rendition lineage.')
        await validateMaskStackPresentationFiles(temporary, frame, frame.maskStackFiles)
        validatePreparedPreviewLineage(
          { ...frame, preparedMaskStack: undefined },
          sourceKey,
          lineage ?? {},
        )
      } else validatePreparedPreviewLineage(frame, sourceKey, lineage ?? {})
      const bytes =
          file.size +
          placeholder.size +
          (frame.linear?.byteLength ?? 0) +
          (frame.maskStackFiles?.candidate.byteLength ?? 0) +
          (frame.maskStackFiles?.union.byteLength ?? 0),
        metadata = { ...frame, ...lineage, sourceKey, variant, bytes }
      await writeFile(join(temporary, 'entry.json'), JSON.stringify(metadata))
      request.abort.signal.throwIfAborted()
      await rename(temporary, path)
      request.abort.signal.throwIfAborted()
      const entry: Entry = {
        ...metadata,
        id: request.id,
        revision,
        path,
        usedAt: Date.now(),
        pins: 0,
        invalid: false,
      }
      this.entries.set(`${request.id}-${revision}`, entry)
      published = true
      return entry
    } finally {
      try {
        await rm(temporary, { recursive: true, force: true })
        if (!published) await rm(path, { recursive: true, force: true })
      } finally {
        request.textureDisk?.()
        request.textureDisk = undefined
      }
    }
  }

  statistics(id: string, expectedRevision: number): Promise<PhotoStatistics> {
    return this.foreground(() => this.analyzeStatistics(id, expectedRevision))
  }
  private async analyzeStatistics(id: string, expectedRevision: number): Promise<PhotoStatistics> {
    const check = async () => {
      const options = await this.options?.(id, new AbortController().signal)
      if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        options?.revision !== expectedRevision ||
        this.blocked.has(id) ||
        !this.original(id)
      )
        throw new Error('Statistics revision conflict or photo unavailable.')
    }
    await check()
    const preview = await this.prepare(id, randomUUID(), false, false, false, true)
    if (!preview || preview.format !== 'rgba8-srgb')
      throw new Error('Statistics frame unavailable.')
    const lease = this.acquire(new URL(preview.url))
    if (!lease) throw new Error('Statistics frame unavailable.')
    try {
      return await this.enqueue(async () => {
        await check()
        const entry = [...this.entries.values()].find(
          (entry) => entry.path + '/full.rgba' === lease.path,
        )!
        if (!entry.statistics) {
          if (!this.processor.statistics) throw new Error('Statistics processor unavailable.')
          entry.statistics = await this.processor.statistics(
            lease.path,
            preview,
            new AbortController().signal,
          )
          await writeFile(join(entry.path, 'entry.json'), JSON.stringify(entry))
        }
        await check()
        return {
          ...entry.statistics,
          photoId: id,
          revision: expectedRevision,
          renderingIdentity: preview.renderId,
        }
      })
    } finally {
      lease.release()
    }
  }

  sdrDiagnosticsRegion(
    id: string,
    expectedRevision: number,
    bounds: InspectionBounds,
    size: { width: number; height: number },
    external: AbortSignal,
    coverage?: ClippingCoverageResult,
  ): Promise<PhotoStatistics & { mask: Uint8Array }> {
    return this.foreground(async () => {
      const controller = new AbortController(),
        signal = AbortSignal.any([controller.signal, external])
      const check = async () => {
        signal.throwIfAborted()
        const options = await this.options?.(id, signal)
        signal.throwIfAborted()
        if (
          !Number.isSafeInteger(expectedRevision) ||
          expectedRevision < 0 ||
          options?.revision !== expectedRevision ||
          this.closed ||
          this.blocked.has(id) ||
          !this.original(id)
        )
          throw new Error('Statistics revision conflict or photo unavailable.')
      }
      await check()
      const preview = await this.prepare(
        id,
        randomUUID(),
        false,
        false,
        false,
        true,
        false,
        true,
        undefined,
        undefined,
        false,
        undefined,
        false,
        undefined,
        false,
        undefined,
        undefined,
        signal,
      )
      signal.throwIfAborted()
      if (preview?.format !== 'rgba8-srgb' || preview.settingsRevision !== expectedRevision)
        throw new Error('Statistics frame unavailable.')
      const lease = this.acquire(new URL(preview.url))
      if (!lease) throw new Error('Statistics frame unavailable.')
      this.analyses.set(controller, id)
      try {
        return await this.enqueue(async () => {
          await check()
          if (!this.processor.sdrDiagnostics) throw new Error('SDR diagnostics worker unavailable.')
          const result = await this.processor.sdrDiagnostics(
            lease.path,
            preview,
            { bounds, size, coverage },
            signal,
          )
          await check()
          return {
            ...result,
            photoId: id,
            revision: expectedRevision,
            renderingIdentity: preview.renderId,
          }
        })
      } finally {
        this.analyses.delete(controller)
        lease.release()
      }
    }, external)
  }

  settingsChanged(id: string, saved?: Omit<FitEdit, 'serial'> & { intent?: FitEditIntent }): void {
    this.generating?.abort()
    this.savedFits.delete(id)
    this.idle?.abort.abort()
    if (this.editingParent?.id === id) this.editingParent = undefined
    for (const [token, owner] of this.comparisons)
      if (owner.id === id) this.retireComparison(token, 'Comparison settings revision changed.')
    for (const [job, photo] of this.analyses)
      if (photo === id) job.abort(new Error('Statistics revision conflict.'))
    for (const job of this.background)
      if (job.id === id && !job.frozenSnapshot)
        job.abort.abort(new Error('Statistics revision conflict.'))
    if (this.finalFit?.request.id === id) this.finalFit.finish()
    const request = this.active
    if (request?.id !== id) return
    // Nothing supplied over IPC can change the committed recipe. Retain
    // only the original editable lease, even if dispatch is still waiting
    // for a policy reply or a previous viewport conversion.
    const intent = saved?.intent
    const target = this.firstConfiguration?.target?.()
    if (
      !intent ||
      !request.fit?.editable ||
      !request.fitExtent ||
      !target ||
      request.abort.signal.aborted ||
      intent.requestId !== request.token ||
      intent.sourceSha256 !== request.fit.sourceSha256 ||
      intent.revision !== request.fit.revision ||
      saved.revision !== intent.revision + 1 ||
      !Number.isSafeInteger(intent.serial) ||
      intent.serial < 1 ||
      intent.generation !== target.generation ||
      intent.dpr !== request.fitExtent.dpr ||
      intent.viewport?.width !== request.fitExtent.viewport.width ||
      intent.viewport.height !== request.fitExtent.viewport.height ||
      request.fit.key !== fitKey({ ...request.fitExtent, target })
    )
      return this.detach(false)

    const point: FitEdit = {
      revision: intent.revision,
      serial: intent.serial,
      exposureEv: saved.exposureEv,
      whiteBalance: saved.whiteBalance,
    }
    const last = request.lastFitEdit
    if (last && last.serial >= point.serial && (!this.redisplaying || !sameFitPoint(last, point)))
      return this.detach(false)

    // Saving is never blocked on GPU work. Move this one token out of
    // ordinary service: only the exact point just saved may finish, even
    // if it was queued behind an older input. The next native admission
    // waits for disposal, not for presentation or a renderer acknowledgment.
    this.active = undefined
    let resolve!: () => void
    const done = new Promise<void>((complete) => {
      resolve = complete
    })
    const finish = () => {
      if (this.finalFit?.request !== request) return
      clearTimeout(timer)
      this.finalFit = undefined
      this.disposeRequest(request, false)
      resolve()
    }
    const timer = setTimeout(finish, 650).unref()
    this.finalFit = { request, point, done, finish }
  }

  hdrStatistics(
    id: string,
    expectedRevision: number,
    domain: HdrAnalysisDomain,
    target: DisplayTarget,
  ): Promise<HdrPhotoStatistics> {
    return this.hdrAnalysis(id, expectedRevision, domain, target, (path, job, signal) => {
      if (!this.processor.hdrStatistics) throw new Error('HDR analysis worker unavailable.')
      return this.processor.hdrStatistics(path, job, signal)
    })
  }

  /** The native mask owner authenticates and drains its own lease before returning counts. */
  async diagnosticHdrMask(
    id: string,
    expectedRevision: number,
    target: DisplayTarget,
    bounds: InspectionBounds,
    size: { width: number; height: number },
    external: AbortSignal,
    coverage?: ClippingCoverageResult,
  ): Promise<HdrDiagnosticMask> {
    const cpu = this.cpu,
      admission = this.cropAdmission,
      controller = new AbortController(),
      signal = AbortSignal.any([controller.signal, external]),
      token = randomUUID()
    if (!cpu || !admission) throw new Error('The native HDR diagnostic mask is unavailable.')
    const check = async () => {
      signal.throwIfAborted()
      const options = await this.options?.(id, signal)
      signal.throwIfAborted()
      if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        options?.revision !== expectedRevision ||
        options.processing !== 'hdr-v1' ||
        this.closed ||
        this.blocked.has(id) ||
        !this.original(id)
      )
        throw new Error('HDR diagnostics revision conflict or photo unavailable.')
      return options
    }
    this.analyses.set(controller, id)
    try {
      const options = await check()
      const preview = await this.requestFrozen(id, token, options, 'hdr', undefined, signal)
      if (
        preview.format !== 'hdr-working' ||
        !preview.sourceRef ||
        preview.settingsRevision !== expectedRevision
      )
        throw new Error('The confirmed HDR diagnostic source is unavailable.')
      const resources = await admission(signal)
      await check()
      const presentation = target.mode === 'hdr' ? target : SDR_TARGET,
        result = await cpu.renderDiagnosticMask(
          {
            version: NATIVE_HDR_MASK_VERSION,
            requestId: randomUUID(),
            sessionId: token,
            source: preview.sourceRef,
            generation: presentation.generation,
            expectedSettingsRevision: expectedRevision,
            comparison: 'after',
            domain: presentation.mode === 'hdr' ? 'output' : 'working-hdr',
            target: presentation,
            parameters: options.adjustments ?? neutralAdjustments,
            existingOwners: resources.reservation,
          },
          bounds,
          size,
          resources.policy,
          signal,
          coverage,
        )
      await check()
      return result
    } finally {
      this.analyses.delete(controller)
      await this.release(token)
    }
  }

  hdrStatisticsRegion(
    id: string,
    expectedRevision: number,
    target: DisplayTarget,
    bounds: InspectionBounds,
    signal: AbortSignal,
    coverage?: ClippingCoverageResult,
  ): Promise<HdrPhotoStatistics> {
    if (target.mode !== 'hdr')
      return Promise.reject(new Error('HDR regional statistics require an HDR output target.'))
    return this.hdrAnalysis(
      id,
      expectedRevision,
      'output',
      target,
      (path, job, workerSignal) => {
        if (!this.processor.hdrStatistics) throw new Error('HDR analysis worker unavailable.')
        return this.processor.hdrStatistics(path, { ...job, bounds, coverage }, workerSignal)
      },
      false,
      signal,
    )
  }

  hdrPixel(
    id: string,
    expectedRevision: number,
    x: number,
    y: number,
    domain: HdrAnalysisDomain,
    target: DisplayTarget,
  ): Promise<HdrPhotoPixel> {
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x < 0 || y < 0)
      return Promise.reject(new Error('Invalid native pixel coordinates.'))
    return this.hdrAnalysis(id, expectedRevision, domain, target, (path, job, signal) => {
      if (!this.processor.hdrPixel) throw new Error('HDR pixel worker unavailable.')
      return this.processor.hdrPixel(path, { ...job, x, y }, signal)
    })
  }

  async proposeWhiteBalance(
    id: string,
    expectedRevision: number,
    sample: WhiteBalanceSample,
  ): Promise<PhotoWhiteBalanceProposal> {
    validateWhiteBalanceSample(sample)
    const snapshot = { ...sample }
    if (this.whiteBalancePicking)
      throw new Error('A white-balance sample is already being prepared. Try again.')
    this.whiteBalancePicking = true
    try {
      const result = await this.hdrAnalysis(
        id,
        expectedRevision,
        'working-hdr',
        SDR_TARGET,
        (path, job, signal) => {
          if (!this.processor.whiteBalanceSample)
            throw new Error('The white-balance sample worker is unavailable.')
          return this.processor.whiteBalanceSample(
            path,
            { asset: job.asset, sample: snapshot },
            signal,
          )
        },
        true,
      )
      return { ...result, sample: snapshot }
    } finally {
      this.whiteBalancePicking = false
    }
  }

  sampleCurveTone(
    id: string,
    expectedRevision: number,
    sample: CurveToneRequest,
  ): Promise<PhotoCurveTone> {
    validateCurveToneRequest(sample)
    const snapshot = { ...sample }
    return this.foreground(async () => {
      const controller = new AbortController()
      const check = async () => {
        controller.signal.throwIfAborted()
        const options = await this.options?.(id, controller.signal)
        if (
          !Number.isSafeInteger(expectedRevision) ||
          expectedRevision < 0 ||
          options?.revision !== expectedRevision ||
          this.closed ||
          this.blocked.has(id) ||
          !this.original(id)
        )
          throw new Error(
            'Curve sample revision conflict or photo unavailable. Reload the confirmed settings.',
          )
        return options
      }
      const options = await check()
      const preview = await this.prepare(
        id,
        randomUUID(),
        false,
        false,
        true,
        true,
        options.processing === 'hdr-v1',
        false,
        undefined,
        undefined,
        true,
      )
      if (!preview?.linear?.url)
        throw new Error(
          'The prepared curve sampling source is unavailable. Wait for the preview and try again.',
        )
      const lease = this.acquire(new URL(preview.linear.url))
      if (!lease) throw new Error('The curve sampling source is unavailable.')
      this.analyses.set(controller, id)
      try {
        return await this.enqueue(async () => {
          const confirmed = await check()
          if (!this.processor.curveTone)
            throw new Error('The curve sampling worker is unavailable.')
          const result = await this.processor.curveTone(
            lease.path,
            {
              width: preview.width,
              height: preview.height,
              linear: preview.linear!,
              adjustments: confirmed.adjustments ?? neutralAdjustments,
              sample: snapshot,
            },
            controller.signal,
          )
          await check()
          return {
            ...result,
            photoId: id,
            revision: expectedRevision,
            renderingIdentity: preview.renderId,
            channel: snapshot.channel,
          }
        })
      } finally {
        lease.release()
        this.analyses.delete(controller)
      }
    })
  }

  private hdrAnalysis<T>(
    id: string,
    expectedRevision: number,
    domain: HdrAnalysisDomain,
    target: DisplayTarget,
    work: (path: string, job: HdrStatisticsJob, signal: AbortSignal) => Promise<T>,
    sourceSpace = false,
    external?: AbortSignal,
  ): Promise<T & { photoId: string; revision: number; renderingIdentity: string }> {
    return this.foreground(
      () => this.analyzeHdr(id, expectedRevision, domain, target, work, sourceSpace, external),
      external,
    )
  }
  private async analyzeHdr<T>(
    id: string,
    expectedRevision: number,
    domain: HdrAnalysisDomain,
    target: DisplayTarget,
    work: (path: string, job: HdrStatisticsJob, signal: AbortSignal) => Promise<T>,
    sourceSpace = false,
    external?: AbortSignal,
  ): Promise<T & { photoId: string; revision: number; renderingIdentity: string }> {
    const controller = new AbortController(),
      signal = external ? AbortSignal.any([controller.signal, external]) : controller.signal
    const check = async () => {
      signal.throwIfAborted()
      const options = await this.options?.(id, signal)
      signal.throwIfAborted()
      if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        options?.revision !== expectedRevision ||
        options.processing !== 'hdr-v1' ||
        this.closed ||
        this.blocked.has(id) ||
        !this.original(id)
      )
        throw new Error('HDR analysis revision conflict or processing unavailable.')
      return options
    }
    await check()
    const preview = await this.prepare(
      id,
      randomUUID(),
      false,
      false,
      true,
      true,
      true,
      false,
      undefined,
      undefined,
      sourceSpace,
      undefined,
      sourceSpace,
      undefined,
      false,
      undefined,
      undefined,
      external ? signal : undefined,
    )
    signal.throwIfAborted()
    if (!preview?.linear?.hdr || !preview.linear.url)
      throw new Error('HDR working data unavailable.')
    if (domain === 'output' && target.mode === 'sdr' && preview.linear.hdr.source.display)
      throw new Error(
        'SDR output analysis of imported gain maps is unavailable. Use content-hdr or the SDR image histogram.',
      )
    const lease = this.acquire(new URL(preview.linear.url))
    if (!lease) throw new Error('HDR working data unavailable.')
    this.analyses.set(controller, id)
    try {
      return await this.enqueue(async () => {
        const options = await check()
        const result = await work(
          lease.path,
          {
            asset: preview.linear!.hdr!,
            adjustments: options.adjustments ?? neutralAdjustments,
            domain,
            target,
          },
          signal,
        )
        await check()
        return {
          ...result,
          photoId: id,
          revision: expectedRevision,
          renderingIdentity: preview.renderId,
        }
      })
    } finally {
      lease.release()
      this.analyses.delete(controller)
    }
  }

  private firstRequest(identity: HdrFirstSurfaceArtifact['identity']): HdrFirstSurfaceRequest {
    return {
      version: identity.version,
      generation: identity.generation,
      settingsRevision: identity.settingsRevision,
      parameters: identity.parameters,
      target: identity.target,
      viewport: identity.viewport,
      dpr: identity.dpr,
      view: identity.view,
      comparison: identity.comparison,
      split: identity.split,
      hdrRanges: identity.hdrRanges,
      kernel: identity.kernel,
      rendererReservation: { ramBytes: 0, vramBytes: 0 },
    }
  }
  private validateFirstArtifact(artifact: HdrFirstSurfaceArtifact) {
    const identity = artifact?.identity
    if (
      !identity ||
      identity.version !== HDR_FIRST_SURFACE_VERSION ||
      !hashPattern.test(identity.originalSha256) ||
      !hashPattern.test(identity.parentWorkingKey) ||
      !identity.image ||
      !Number.isSafeInteger(identity.image.width) ||
      identity.image.width < 1 ||
      !Number.isSafeInteger(identity.image.height) ||
      identity.image.height < 1 ||
      identity.image.width * identity.image.height * 16 > 512 * 1024 ** 2 ||
      !identity.sourceIdentity ||
      typeof identity.sourceIdentity !== 'object' ||
      Array.isArray(identity.sourceIdentity) ||
      identity.sourceIdentity.adjustmentVersion !== HDR_ADJUSTMENT_VERSION ||
      identity.sourceIdentity.outputVersion !== HDR_OUTPUT_VERSION ||
      identity.sourceIdentity.mipPolicy !== HDR_SOURCE_MIP_POLICY ||
      identity.sourceIdentity.arithmetic !== 'reference' ||
      identity.sourceIdentity.tileSize !==
        hdrCacheTileSize(identity.image.width, identity.image.height)
    )
      throw new Error('Invalid first HDR surface identity.')
    validateHdrFirstSurfaceRequest(this.firstRequest(identity))
    validateHdrFirstSurfaceOrientation(
      identity.sourceIdentity.orientation,
      identity.image,
      identity.viewport,
    )
    const creative = creativeColorActive(prepareCreativeColor(identity.parameters))
    const curves = !preparedToneCurves(identity.parameters.curves).identity
    const programKey = JSON.stringify([
      identity.target.mode,
      identity.target.colorSpace,
      identity.kernel,
      ...(creative ? ['creative'] : []),
      ...(curves ? ['curves'] : []),
    ])
    let hashes = this.firstPrograms.get(programKey)
    if (!hashes) {
      const digest = (value: string | Uint8Array) =>
        createHash('sha256').update(value).digest('hex')
      hashes = Object.freeze({
        mip: digest(hdrMipShader),
        orientedMip: digest(hdrOrientedMipShader),
        tiles: digest(hdrCacheKernel('reference', creative, curves).shader),
        presentation: digest(hdrShader),
        tables:
          HDR_RENDERING_TABLE_HASHES[
            identity.target.mode === 'hdr' ? 'hdr' : identity.target.colorSpace
          ],
      })
      this.firstPrograms.set(programKey, hashes)
    }
    if (
      !artifact.programHashes ||
      Object.keys(artifact.programHashes).length !== Object.keys(hashes).length ||
      Object.entries(hashes).some(([key, hash]) => artifact.programHashes[key] !== hash)
    )
      throw new Error('The first HDR surface pixel programs do not match this application.')
    const width = Math.round(identity.viewport.width * identity.dpr)
    const height = Math.round(identity.viewport.height * identity.dpr)
    const scale = Math.min(
      1,
      identity.viewport.width / identity.image.width,
      identity.viewport.height / identity.image.height,
    )
    if (
      artifact.width !== width ||
      artifact.height !== height ||
      artifact.byteLength !== width * height * 8 ||
      !hashPattern.test(artifact.sha256) ||
      !identity.view.fit ||
      identity.view.x !== 0 ||
      identity.view.y !== 0 ||
      identity.view.scale !== scale ||
      identity.comparison !== 'after' ||
      identity.hdrRanges
    )
      throw new Error('Invalid first HDR surface layout or Fit identity.')
  }
  private matchesFirstArtifact(request: Request, artifact: HdrFirstSurfaceArtifact) {
    this.validateFirstArtifact(artifact)
    const first = request.first
    return (
      !!first &&
      artifact.identity.originalSha256 === first.originalSha256 &&
      artifact.identity.parentWorkingKey === first.parentWorkingKey &&
      hdrFirstSurfaceRequestKey(this.firstRequest(artifact.identity)) ===
        hdrFirstSurfaceRequestKey({
          version: first.version,
          generation: first.generation,
          settingsRevision: first.settingsRevision,
          parameters: first.parameters,
          target: first.target,
          viewport: first.viewport,
          dpr: first.dpr,
          view: first.view,
          comparison: first.comparison,
          split: first.split,
          hdrRanges: first.hdrRanges,
          kernel: first.kernel,
          rendererReservation: first.rendererReservation,
        })
    )
  }
  private async validateFirstFile(file: FileHandle, artifact: HdrFirstSurfaceArtifact) {
    const info = await file.stat()
    if (!info.isFile() || info.size !== artifact.byteLength)
      throw new Error('Incomplete first HDR surface file.')
    const digest = createHash('sha256')
    const buffer = Buffer.allocUnsafe(Math.min(1024 ** 2, artifact.byteLength))
    let position = 0
    while (position < artifact.byteLength) {
      const { bytesRead } = await file.read(
        buffer,
        0,
        Math.min(buffer.byteLength, artifact.byteLength - position),
        position,
      )
      if (!bytesRead) throw new Error('Incomplete first HDR surface file.')
      digest.update(buffer.subarray(0, bytesRead))
      position += bytesRead
    }
    if (digest.digest('hex') !== artifact.sha256) throw new Error('Damaged first HDR surface file.')
  }
  /** A finished rendition skips every cold worker stage. Don't block the
   * native reply or delay its presentation to regenerate the display. If
   * still needed, reopen the verified post-Detail parent, never the bitmap. */
  private reopenCachedFit(
    request: Request,
    source: Entry,
    { sourceSha256, revision }: Pick<ProcessingOptions, 'sourceSha256' | 'revision'>,
    adjustments: NonNullable<ProcessingOptions['adjustments']>,
    fit: FitViewport,
    publish: (offer: InteractiveFit) => void,
    onIntent = false,
  ) {
    const admission = this.detailAdmission
    if (!admission || !this.processor.prepareMaskStack || request.fit) return
    const controller = new AbortController()
    const { signal } = controller
    const current = () =>
      !signal.aborted && this.active === request && !source.invalid && !this.closed
    const reopen = async () => {
      if (!current() || !source.linear || !source.sourceKey || !request.fitExtent) return
      source.pins++
      let temp: string | undefined
      let release: PreviewDiskReservation | undefined
      try {
        const budget = await admission(signal)
        if (!current()) return
        const latest = (): FitViewport => ({
          viewport: request.fitExtent!.viewport,
          dpr: request.fitExtent!.dpr,
          target: this.firstConfiguration?.target?.() ?? fit.target,
        })
        let viewport = latest()
        if (fit.displayed && sameFitDisplay(fit, viewport)) viewport.displayed = true
        if (!viewport.displayed) {
          temp = await mkdtemp(join(this.directory, '.reopen-fit-'))
          do {
            release?.()
            if (!current()) return
            viewport = latest()
            release = await this.reservePreviewDiskBytes(
              fitBackingBytes(viewport),
              'Reopen Fit',
              request,
            )
          } while (!sameFitDisplay(viewport, latest()))
        }
        if (!current()) return
        const directory = temp
        await this.processor.prepareMaskStack!(
          directory ?? '',
          {
            parent: {
              identity: source.sourceKey,
              asset: {
                ...source.linear,
                maskGeometry: adjustments.maskGeometry,
                width: source.width,
                height: source.height,
                path: join(source.path, 'linear.f32'),
              },
            },
            domain: 'scene-linear',
            adjustments,
            admission: budget,
            interactiveFit: {
              viewport,
              originalSha256: sourceSha256 ?? request.id,
              revision,
              fitOnly: true,
            },
          },
          signal,
          async (progress) => {
            if (current())
              await this.acceptInteractiveFit(
                request,
                directory,
                { sourceSha256, revision },
                viewport,
                progress,
                publish,
                signal,
              )
            else if ('lease' in progress && progress.lease)
              await this.processor.releaseFit?.(progress.lease)
          },
        )
      } finally {
        source.pins--
        try {
          if (temp) await rm(temp, { recursive: true, force: true })
        } finally {
          release?.()
        }
      }
    }
    // The renderer already settled the cached selection or observed edit
    // intent. Yield the native reply, but don't start another dwell timer.
    const dispatch = () => {
      if (!current()) return
      return this.enqueue(reopen)
        .catch((error) => {
          if (current() && process.env.IRODORI_PREVIEW_DIAGNOSTICS)
            console.warn('Editable Fit unavailable', error)
        })
        .finally(() => {
          if (request.cancelReopen === cancel) request.cancelReopen = undefined
        })
    }
    const timer = onIntent ? undefined : setImmediate(dispatch).unref()
    const cancel = () => {
      clearImmediate(timer)
      controller.abort()
      request.cancelReopen = undefined
    }
    request.cancelReopen = cancel
    if (onIntent) return dispatch()
  }

  /** One-shot display transfer, never an entry, source URL or persisted first surface. */
  private async acceptInteractiveFit(
    request: Request,
    directory: string | undefined,
    options: Pick<ProcessingOptions, 'revision' | 'sourceSha256'>,
    fit: FitDisplay,
    progress: HdrFirstSurfaceProgress,
    publish: (offer: InteractiveFit) => void,
    signal = request.abort.signal,
  ) {
    if (progress.status !== 'interactive-fit' && progress.status !== 'fit-source') return
    const path = directory && join(directory, 'interactive-fit.rgba16')
    const { id, token, abort } = request
    let file: FileHandle | undefined
    let adopted = false
    try {
      const expected = fitBackingBytes(fit)
      if (!expected) return
      const readStarted = performance.now()
      let pixels: Uint8Array<ArrayBuffer> | undefined
      if (progress.status === 'fit-source') {
        if (!fit.displayed || fit.edit || !progress.lease) return
      } else if (path) {
        if (progress.pixels !== undefined) return
        file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
        const info = await file.stat()
        if (!info.isFile() || info.size !== expected) return
        pixels = await file.readFile({ signal })
      } else {
        // An in-memory result is a one-shot reply to the current edit.
        // It cannot install a lease or publish an ordinary cached view.
        if (!fit.edit || progress.lease || !(progress.pixels instanceof Uint8Array)) return
        pixels = progress.pixels
      }
      if (progress.status === 'interactive-fit') {
        const hashing = performance.now()
        if (
          pixels?.byteLength !== expected ||
          createHash('sha256').update(pixels).digest('hex') !== progress.sha256
        )
          return
        if (FIT_EDIT_POLICY.diagnostics && progress.timings) {
          progress.timings.mainReadMs = path ? hashing - readStarted : 0
          progress.timings.mainHashMs = performance.now() - hashing
        }
      }
      // Publication authorizes the frozen recipe; it never consumes another
      // copy of the depth map, generated bases or resolved stroke trees.
      const current = this.fitIdentity ? this.fitIdentity(id) : await this.options?.(id, signal)
      const accepted = this.acceptedPoint(request, fit.edit)
      if (
        signal.aborted ||
        (this.active !== request && !accepted) ||
        this.closed ||
        !current ||
        current.revision !== (accepted ? options.revision + 1 : options.revision) ||
        current.sourceSha256 !== options.sourceSha256 ||
        !this.original(id) ||
        this.blocked.has(id)
      )
        return
      const { lease } = progress
      if (lease && tokenPattern.test(lease) && this.processor.redisplayFit) {
        adopted = true
        const { revision, sourceSha256 } = options
        request.fit = {
          lease,
          revision,
          sourceSha256: sourceSha256 ?? id,
          editable: !!progress.editable,
          key: fitKey(fit),
          refresh: async (current, receive = publish) => {
            const authorized = () =>
              this.active === request || !!this.acceptedPoint(request, current.edit)
            if (abort.signal.aborted || !authorized()) return
            let release: PreviewDiskReservation | undefined
            let temporary: string | undefined
            try {
              if (!current.edit || !FIT_EDIT_POLICY.memory) {
                release = await this.reservePreviewDiskBytes(
                  fitBackingBytes(current),
                  'Fit display',
                  request,
                )
                temporary = await mkdtemp(join(this.directory, '.fit-'))
              }
              abort.signal.throwIfAborted()
              if (request.fit?.lease !== lease) return
              const next = await this.processor.redisplayFit!(lease, current, temporary)
              if (
                next?.status === 'interactive-fit' &&
                authorized() &&
                request.fit?.lease === lease &&
                !abort.signal.aborted
              )
                await this.acceptInteractiveFit(
                  request,
                  temporary,
                  { revision, sourceSha256 },
                  current,
                  next,
                  receive,
                )
            } finally {
              try {
                if (temporary) await rm(temporary, { recursive: true, force: true })
              } finally {
                release?.()
              }
            }
          },
        }
        this.armFitExpiry(request)
        this.displayChanged()
      }
      const latest = this.firstConfiguration?.target?.()
      if (latest && latest.generation !== fit.target.generation) return
      if (request.fitExtent && fitKey({ ...request.fitExtent, target: fit.target }) !== fitKey(fit))
        return
      const source = {
        ...fit,
        photoId: id,
        sourceSha256: options.sourceSha256 ?? id,
        requestId: token,
        revision: options.revision,
      }
      if (progress.status === 'fit-source') {
        if (adopted) this.firstConfiguration?.sourceReady?.(source)
        return
      }
      if (!pixels) return
      publish({
        ...source,
        ...(fit.edit && { sha256: progress.sha256 }),
        ...(request.fit?.editable && { editable: true as const }),
        ...(!lease && request.fit ? { redisplay: true as const } : {}),
        pixels,
        histogram: progress.histogram,
      })
    } finally {
      try {
        if (!adopted && progress.lease) await this.processor.releaseFit?.(progress.lease)
      } finally {
        if (file && path) {
          await file.close()
          await rm(path, { force: true })
        }
      }
    }
  }
  private async acceptFirstProgress(
    request: Request,
    progress: HdrFirstSurfaceProgress,
    output: string,
  ) {
    request.abort.signal.throwIfAborted()
    if (this.active !== request || !request.first)
      throw new Error('First HDR surface request cancelled.')
    if (progress.status === 'declined') {
      if (typeof progress.reason !== 'string' || !progress.reason || progress.reason.length > 256)
        throw new Error('Invalid first HDR surface decline.')
      request.firstDecline = progress.reason
      await this.retireFirstSurfaces(request.token)
      return
    }
    if (progress.status !== 'ready') throw new Error('Invalid first HDR surface progress.')
    await this.publishFirstSurface(request, progress.artifact, join(output, 'first.rgba16'))
  }
  private async publishFirstSurface(
    request: Request,
    artifact: HdrFirstSurfaceArtifact,
    path: string,
    entry?: Entry,
  ) {
    if (!this.matchesFirstArtifact(request, artifact))
      throw new Error('The first HDR surface does not match its admitted request.')
    const check = async () => {
      request.abort.signal.throwIfAborted()
      const options = await this.options?.(request.id, request.abort.signal)
      if (
        this.active !== request ||
        this.closed ||
        this.blocked.has(request.id) ||
        !this.original(request.id) ||
        !options ||
        options.revision !== request.first!.settingsRevision ||
        !sameAdjustments(options.adjustments ?? neutralAdjustments, request.first!.parameters) ||
        workingSourceIdentity(request.id, options, true) !== request.first!.parentWorkingKey
      )
        throw new Error('First HDR surface source or revision changed.')
      request.abort.signal.throwIfAborted()
    }
    await check()
    const first = request.first!
    const canvasBytes = artifact.width * artifact.height * 32
    if (
      first.rendererReservation.ramBytes + artifact.byteLength * 4 + canvasBytes >
        first.policy.ram.effectiveBytes ||
      first.rendererReservation.vramBytes + artifact.byteLength + canvasBytes >
        first.policy.vram.effectiveBytes
    ) {
      request.firstDecline = 'memory-limit'
      return
    }
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    let published = false
    try {
      await this.validateFirstFile(file, artifact)
      await check()
      const surfaceId = randomUUID()
      const offer: HdrFirstSurfaceOffer = {
        version: HDR_FIRST_SURFACE_VERSION,
        photoId: request.id,
        requestId: request.token,
        surfaceId,
        identity: structuredClone(artifact.identity),
        policy: request.first!.policy,
        width: artifact.width,
        height: artifact.height,
        format: 'rgba16float-le',
        byteLength: artifact.byteLength,
        sha256: artifact.sha256,
        url: `irodori-photo://library/${request.id}/first/${PREVIEW_VERSION}/${surfaceId}`,
      }
      let finish!: () => void
      const drained = new Promise<void>((resolve) => {
        finish = resolve
      })
      const owner: FirstSurfaceLease = {
        offer,
        file,
        path,
        entry,
        pins: 1,
        retired: false,
        drained,
        finish,
      }
      if (entry) entry.pins++
      this.firstSurfaces.set(surfaceId, owner)
      this.firstOwners.add(owner)
      published = true
      try {
        this.firstConfiguration!.publish(offer)
      } catch (error) {
        this.retireFirstSurface(owner)
        await drained
        throw error
      }
    } finally {
      if (!published) await file.close()
    }
  }
  private closeFirstSurface(owner: FirstSurfaceLease) {
    if (!owner.retired || owner.pins !== 0) return
    owner.pins = -1
    void owner.file
      .close()
      .catch((error: unknown) => console.warn('First HDR surface close:', error))
      .finally(() => {
        if (owner.entry) owner.entry.pins--
        this.firstOwners.delete(owner)
        owner.finish()
        void this.enqueue(() => this.prune()).catch(() => undefined)
      })
  }
  private retireFirstSurface(owner: FirstSurfaceLease) {
    if (owner.retired) return
    owner.retired = true
    this.firstSurfaces.delete(owner.offer.surfaceId)
    owner.pins--
    this.closeFirstSurface(owner)
  }
  private async retireFirstSurfaces(requestId?: string) {
    const owners = [...this.firstOwners].filter(
      (owner) => requestId === undefined || owner.offer.requestId === requestId,
    )
    for (const owner of owners) this.retireFirstSurface(owner)
    await Promise.all(owners.map((owner) => owner.drained))
  }
  async releaseFirstSurface(requestId: string, surfaceId: string) {
    if (
      typeof requestId !== 'string' ||
      !tokenPattern.test(requestId) ||
      typeof surfaceId !== 'string' ||
      !tokenPattern.test(surfaceId)
    )
      throw new Error('Invalid first HDR surface release.')
    const owner =
      this.firstSurfaces.get(surfaceId) ??
      [...this.firstOwners].find((candidate) => candidate.offer.surfaceId === surfaceId)
    if (!owner || owner.offer.requestId !== requestId) return
    this.retireFirstSurface(owner)
    await owner.drained
  }

  private detach(releaseFrame = true): void {
    if (!this.active) return
    const request = this.active
    this.active = undefined
    this.disposeRequest(request, releaseFrame)
  }
  private disposeRequest(request: Request, releaseFrame: boolean) {
    this.retireDisplayFit(request)
    void this.retireFirstSurfaces(request.token)
    request.abort.abort(new Error('Preview request cancelled.'))
    if (request.entry) request.entry.pins--
    if (request.linearEntry) request.linearEntry.pins--
    if (releaseFrame) this.processor.releaseFrame?.()
  }

  async release(token?: string): Promise<void> {
    if (token === undefined) this.finalFit?.finish()
    if (!token || this.idle?.token === token || this.active?.token === token)
      this.idle?.abort.abort()
    if (!token || this.idle?.token === token) this.idle = undefined
    const frozen = (token === undefined ? [...this.frozenPreviews.keys()] : [token]).flatMap(
      (key) => {
        const owner = this.frozenPreviews.get(key)
        if (!owner) return []
        this.frozenPreviews.delete(key)
        owner.abort.abort(new Error('Frozen comparison preview released.'))
        return [owner]
      },
    )
    await Promise.all(
      frozen.map(async (owner) => {
        await owner.work?.catch(() => undefined)
        if (owner.request?.entry) owner.request.entry.pins--
        if (owner.request?.linearEntry) owner.request.linearEntry.pins--
      }),
    )
    if (token === undefined || this.editingParent?.token === token) this.editingParent = undefined
    const firstDrained = this.retireFirstSurfaces(token)
    const comparisons = (token === undefined ? [...this.comparisons.keys()] : [token])
      .map((key) => this.retireComparison(key, 'Comparison source released.'))
      .filter((owner) => owner !== undefined)
    if (token !== undefined && this.active?.token !== token) {
      await Promise.all([
        firstDrained,
        ...comparisons.map((owner) => owner.work?.catch(() => undefined)),
      ])
      if (comparisons.length) await this.enqueue(() => this.prune())
      return
    }
    this.detach(token === undefined)
    await Promise.all([
      firstDrained,
      this.retiringFit,
      ...comparisons.map((owner) => owner.work?.catch(() => undefined)),
      this.enqueue(() => this.prune()),
    ])
  }

  /** Main-only export reuse never starts a preview or consults mutable current edits. */
  async acquireWorkingAsset(
    id: string,
    options: ProcessingOptions,
    signal: AbortSignal,
    rendition: import('./working-assets').WorkingAssetRendition = 'working',
  ): Promise<WorkingAssetLease | undefined> {
    signal.throwIfAborted()
    if (
      this.closed ||
      this.blocked.has(id) ||
      !this.original(id) ||
      (rendition === 'primary' &&
        options.processing === 'hdr-v1' &&
        !authoredGainMap(options.metadata)) ||
      (options.metadata.mergeMaster && !isUpscaled(options.upscaling))
    )
      return
    const frozen = structuredClone(options),
      hdrSource = rendition === 'working' && options.processing === 'hdr-v1'
    const entry = [...this.entries.values()]
      .filter(
        (candidate) =>
          candidate.id === id &&
          candidate.sourceKey &&
          (candidate.workingGrid
            ? preparedWorkingIdentity(id, frozen, hdrSource, candidate) === candidate.sourceKey
            : !candidate.crop &&
              preparedWorkingIdentity(id, frozen, hdrSource, candidate, true) ===
                candidate.sourceKey) &&
          candidate.linear &&
          Boolean(candidate.linear.hdr) === hdrSource &&
          !candidate.invalid,
      )
      .sort((a, b) => Number(!!b.workingGrid) - Number(!!a.workingGrid) || b.usedAt - a.usedAt)[0]
    if (!entry?.linear) return
    // Pin synchronously before the first disk await, including validation itself.
    entry.pins++
    let maskOwner: Entry | undefined
    let sourceVerified = false
    let released = false
    const release = () => {
      if (released) return
      released = true
      entry.pins--
      if (maskOwner) maskOwner.pins--
      void this.enqueue(() => this.prune()).catch(() => undefined)
    }
    const asset = {
      ...structuredClone(entry.linear),
      path: join(entry.path, 'linear.f32'),
      width: entry.width,
      height: entry.height,
    }
    try {
      await validateWorkingAsset(asset, signal)
      sourceVerified = true
      signal.throwIfAborted()
      if (this.closed || this.blocked.has(id) || entry.invalid || !this.original(id)) {
        release()
        return
      }
      entry.usedAt = Date.now()
      // Only a displayed native stack on this exact unmodified working
      // grid can share the source lease. A cropped or filtered export
      // establishes its own parent in the rendition worker.
      const current =
        this.active?.preparedFit && this.active.linearEntry === entry
          ? this.active.entry
          : undefined
      let preparedMaskStack
      if (
        current?.maskStackFiles &&
        !current.invalid &&
        current.id === id &&
        asset.hdr &&
        !asset.hdr.source.display &&
        !entry.workingGrid &&
        !entry.detailSource &&
        !entry.crop &&
        (!frozen.crop || isUncropped(frozen.crop)) &&
        frozen.adjustments &&
        hasMaskedTexture(frozen.adjustments)
      ) {
        const adjustments = {
          ...frozen.adjustments,
          maskGeometry:
            asset.hdr.maskGeometry ??
            asset.maskGeometry ??
            identityMaskGeometry(asset.width, asset.height),
        }
        preparedMaskStack = leasedMaskStack(current.path, current.maskStackFiles, {
          parent: { identity: entry.sourceKey!, asset },
          adjustments,
          domain: 'scene-linear',
          whiteBalance: hdrAdjustmentMatrix(adjustments, asset.hdr.whiteBalance) ?? undefined,
        })
        if (preparedMaskStack) {
          maskOwner = current
          maskOwner.pins++
        }
      }
      return {
        identity: entry.sourceKey!,
        asset,
        preparedMaskStack,
        gridSource:
          entry.workingGrid && entry.crop
            ? {
                ...entry.crop.source,
                maskGeometry: asset.maskGeometry
                  ? { ...asset.maskGeometry, crop: undefined }
                  : undefined,
              }
            : undefined,
        detailSource: entry.detailSource ? structuredClone(entry.detailSource) : undefined,
        backend: entry.diagnostics?.backend,
        fallback: entry.diagnostics?.fallback,
        release,
      }
    } catch {
      // Failure to bind an optional rendition is not source corruption.
      if (!signal.aborted && !sourceVerified) entry.invalid = true
      release()
      signal.throwIfAborted()
      return
    }
  }

  /** Acquire synchronously before opening the stream, so eviction cannot remove its file. */
  acquire(url: URL):
    | {
        path: string
        file?: FileHandle
        contentType: string
        byteLength: number
        release: () => void
      }
    | undefined {
    if (
      this.closed ||
      url.protocol !== 'irodori-photo:' ||
      url.hostname !== 'library' ||
      url.search ||
      url.hash ||
      url.port ||
      url.username ||
      url.password
    )
      return
    const [id, kind, version, revision, extra] = url.pathname.slice(1).split('/')
    if (
      extra !== undefined ||
      !['full', 'placeholder', 'linear', 'first', 'mask-stack', 'mask-union'].includes(kind) ||
      version !== PREVIEW_VERSION ||
      !hashPattern.test(id) ||
      !tokenPattern.test(revision) ||
      this.blocked.has(id) ||
      !this.original(id)
    )
      return
    if (kind === 'first') {
      const owner = this.firstSurfaces.get(revision)
      if (!owner || owner.retired || owner.offer.photoId !== id) return
      owner.pins++
      let released = false
      return {
        path: owner.path,
        file: owner.file,
        contentType: 'application/octet-stream',
        byteLength: owner.offer.byteLength,
        release: () => {
          if (released) return
          released = true
          owner.pins--
          this.closeFirstSurface(owner)
        },
      }
    }
    const entry = this.entries.get(`${id}-${revision}`)
    if (
      !entry ||
      entry.invalid ||
      (kind === 'linear' && !entry.linear) ||
      ((kind === 'mask-stack' || kind === 'mask-union') && !entry.maskStackFiles) ||
      (entry.format === 'hdr-working' && (kind === 'full' || kind === 'placeholder'))
    )
      return
    entry.pins++
    let released = false
    return {
      path: join(
        entry.path,
        kind === 'linear'
          ? 'linear.f32'
          : kind === 'full'
            ? 'full.rgba'
            : kind === 'mask-stack'
              ? 'mask-stack.f32'
              : kind === 'mask-union'
                ? 'mask-union.f32'
                : 'placeholder.png',
      ),
      contentType: kind === 'placeholder' ? 'image/png' : 'application/octet-stream',
      byteLength:
        kind === 'linear'
          ? entry.linear!.byteLength
          : kind === 'mask-stack'
            ? entry.maskStackFiles!.candidate.byteLength
            : kind === 'mask-union'
              ? entry.maskStackFiles!.union.byteLength
              : kind === 'full'
                ? entry.byteLength
                : entry.placeholderBytes,
      release: () => {
        if (released) return
        released = true
        entry.pins--
        void this.enqueue(() => this.prune()).catch(() => undefined)
      },
    }
  }

  async beginRemoval(id: string): Promise<void> {
    this.blocked.add(id)
    if (this.finalFit?.request.id === id) this.finalFit.finish()
    await this.diskOperation(() => this.editedViews.forget(id)).catch(() => undefined)
    await Promise.all(
      [...this.frozenPreviews]
        .filter(([, owner]) => owner.id === id)
        .map(([token]) => this.release(token)),
    )
    if (this.editingParent?.id === id) this.editingParent = undefined
    const comparisons = [...this.comparisons]
      .filter(([, owner]) => owner.id === id)
      .map(([token]) => this.retireComparison(token, 'Photo removed.'))
    await this.cpu?.beforeRemoval(id)
    for (const [job, photo] of this.analyses)
      if (photo === id) job.abort(new Error('Photo removed.'))
    for (const job of this.background)
      if (job.id === id) job.abort.abort(new Error('Photo removed.'))
    if (this.active?.id === id) this.detach()
    const firstDrains = [...this.firstOwners]
      .filter((owner) => owner.offer.photoId === id)
      .map((owner) => {
        this.retireFirstSurface(owner)
        return owner.drained
      })
    await Promise.all(firstDrains)
    await Promise.all(comparisons.map((owner) => owner?.work?.catch(() => undefined)))
    // A superseded worker may still be stopping while the next photo is queued.
    const running = this.running
    if (running?.id === id) {
      running.abort.abort(new Error('Preview request cancelled.'))
      await running.work?.catch(() => undefined)
    }
  }

  endRemoval(id: string, removed: boolean): void {
    if (removed)
      for (const entry of this.entries.values()) if (entry.id === id) entry.invalid = true
    this.blocked.delete(id)
    // Release unpinned cache entries in order without waiting for a different photo's active worker.
    void this.enqueue(() => this.prune()).catch(() => undefined)
  }

  private externalDiskBytes = 0
  private diskTail: Promise<unknown> = Promise.resolve()
  private diskOperation<T>(work: () => Promise<T>): Promise<T> {
    const result = this.diskTail.then(work)
    this.diskTail = result.catch(() => undefined)
    return result
  }
  private retainedPreviewBytes(): number {
    return [...this.entries.values()].reduce((sum, entry) => sum + entry.bytes, 0)
  }
  private isPreviewProtected(entry: Entry, protectRunning: boolean): boolean {
    return Boolean(entry.pins || (protectRunning && entry.id === this.running?.id))
  }
  private storageLimitError(label: string, requested: number, protectRunning: boolean): Error {
    const protectedBytes = [...this.entries.values()]
      .filter((entry) => this.isPreviewProtected(entry, protectRunning))
      .reduce((sum, entry) => sum + entry.bytes, 0)
    const size = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(1)} MiB`
    return new Error(
      `${label} exceeds the preview storage limit. Requested: ${size(requested)}; budget: ${size(this.budget)}; protected previews: ${size(protectedBytes)}; other range/proof assets: ${size(this.externalDiskBytes)}; remaining cached previews: ${size(this.retainedPreviewBytes() - protectedBytes)}. Close unused comparisons or output previews, wait for other processing to finish, then retry.`,
    )
  }
  /** Never waits on preview processing: range preparation can already own that queue. */
  reserveRangeCoverageBytes(bytes: number): Promise<PreviewDiskReservation> {
    return this.reservePreviewDiskBytes(bytes, 'Range coverage')
  }
  /** Temporary output proofs share the existing disk budget and pinned-entry protections. */
  reserveOutputProofBytes(bytes: number): Promise<PreviewDiskReservation> {
    return this.enqueue(() => this.reservePreviewDiskBytes(bytes, 'Output preview'))
  }
  private reservePreviewDiskBytes(
    bytes: number,
    label: string,
    owner?: Request,
  ): Promise<PreviewDiskReservation> {
    return this.diskOperation(async () => {
      // The Texture build reserves after selecting and pinning its working source.
      const protectRunning = !owner || this.running !== owner
      if (!Number.isSafeInteger(bytes) || bytes < 0 || this.closed)
        throw new Error(`${label} exceeds the preview storage limit (invalid or closed request).`)
      if (bytes > this.budget) throw this.storageLimitError(label, bytes, protectRunning)
      this.externalDiskBytes += bytes
      let released = false,
        reservedBytes = bytes
      const release: PreviewDiskReservation = Object.assign(
        () => {
          if (!released) {
            released = true
            this.externalDiskBytes -= reservedBytes
          }
        },
        {
          shrink: (next: number) => {
            if (released || !Number.isSafeInteger(next) || next < 0 || next > reservedBytes)
              throw new Error('Invalid preview storage reservation reduction.')
            this.externalDiskBytes -= reservedBytes - next
            reservedBytes = next
          },
        },
      )
      try {
        await this.pruneNow(0, protectRunning)
        if (this.closed) throw new Error(`${label} is unavailable because previews are closing.`)
        // A running preview may publish another entry while disk cleanup is awaiting I/O.
        if (this.retainedPreviewBytes() + this.externalDiskBytes > this.budget) {
          release()
          throw this.storageLimitError(label, bytes, protectRunning)
        }
        return release
      } catch (error) {
        release()
        throw error
      }
    })
  }

  private prune(reservedBytes = 0): Promise<void> {
    return this.diskOperation(() => this.pruneNow(reservedBytes))
  }
  private async pruneNow(reservedBytes = 0, protectRunning = false): Promise<void> {
    // Keep small completed views in preference to idle native intermediates.
    // They never prevent a foreground or pinned native allocation.
    const total = () =>
      reservedBytes + this.externalDiskBytes + this.retainedPreviewBytes() + this.editedViews.bytes
    let bytes = total()
    const entries = [...this.entries.entries()].sort(
      ([, a], [, b]) => Number(b.invalid) - Number(a.invalid) || a.usedAt - b.usedAt,
    )
    for (const [key, entry] of entries) {
      // Preparation validates cached candidates before pinning them. Keep its photo
      // protected while an independent range admission is reclaiming other entries.
      if (
        this.isPreviewProtected(entry, protectRunning) ||
        (!entry.invalid && bytes <= this.budget)
      )
        continue
      // Cache cleanup must never turn a successful Trash operation into a reported failure.
      // Remove from lookup before awaiting unlink: a protocol request can arrive during disk I/O.
      this.entries.delete(key)
      try {
        await rm(entry.path, { recursive: true, force: true })
      } catch {
        entry.invalid = true
        this.entries.set(key, entry)
      }
      bytes = total()
    }
    if (bytes > this.budget)
      await this.editedViews.trim(this.budget - bytes + this.editedViews.bytes)
  }

  async close(): Promise<void> {
    this.editingParent = undefined
    this.finalFit?.finish()
    clearTimeout(this.savedTimer)
    this.generating?.abort()
    this.savedFits.clear()
    for (const job of this.analyses.keys()) job.abort(new Error('Preview service closed.'))
    this.closed = true
    await Promise.all([...this.frozenPreviews.keys()].map((token) => this.release(token)))
    for (const token of this.comparisons.keys())
      this.retireComparison(token, 'Preview service closed.')
    await this.cpu?.close()
    for (const job of this.background) job.abort.abort(new Error('Preview closed.'))
    this.detach()
    await Promise.allSettled(this.comparisonDrains)
    await this.tail
    await this.processor.close()
    await this.redisplaying
    await this.retiringFit
    await this.retireFirstSurfaces()
    await this.prune()
  }
}
