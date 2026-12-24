import { exportResizeGpuAllocation, requireExportAllocation } from '../shared/export-resources'
import { isUpscaled } from '../shared/upscaling'
import { editedRecipe } from '../shared/edited-recipe'
import type { FitEditIntent } from '../shared/edited-view'
import { DepthBlurService } from './depth-blur/service'
import { activeDepth, type DepthEdit } from '../shared/depth-blur'
import { readDepthBase } from './depth-blur/store'
import { installPortableBindings } from './catalog/portable-edits'
import { installRetouchSchema, RetouchAssets, type RetouchAsset } from './retouch/store'
import { RetouchService } from './retouch/service'
import { inspectConsoleRetouch } from './agent/retouch-inspection'
import type { CodexRetouchProvider } from './retouch/provider'
import { validateRetouchStack } from '../shared/retouch-validation'
import type {
  RetouchBounds,
  RetouchProgress,
  RetouchProposal,
  RetouchRepair,
} from '../shared/retouch'
import type { RetouchRenderRepair } from '../shared/retouch-render'
import { ObjectSelectionService, selectedMaskStack } from './object-selection/service'
import { MaskEdgeService } from './mask-edges/service'
import { MaskRangeService } from './mask-ranges/service'
import type { MaskRangeSampleRequest } from '../shared/mask-range-sampling'
import type { MaskCoverageRequest } from '../shared/mask-edges'
import type { ObjectSelectionRequest, AcceptObjectSelection } from '../shared/object-selection'
import { MaskContentStore, prepareMaskMutation } from './mask-store'
import {
  resolveMasks,
  validateMaskMutation,
  type MaskDescriptor,
  type MaskMutation,
  type MaskStrokeChunk,
  type MaskBaseContent,
  coverageNodes,
} from '../shared/masks'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, type Stats } from 'node:fs'
import { cp, lstat, mkdir, open, readdir, realpath, rename, rm, stat } from 'node:fs/promises'
import { cpus, totalmem } from 'node:os'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  FolderRegistrationConflict,
  FolderSources,
  directoryIdentity,
  fileWitness,
  folderAccess,
  referencedPath,
  type RegisteredFolder,
  type ResolveFolderConflict,
} from './folder-sources'
import {
  PORTABLE_SETTINGS_FILE,
  PortableFolderMismatch,
  inspectPortableFolder,
  newPortablePhotoId,
  type PortableBinding,
} from './portable-folder'
import { createImportStaging, recoverImportStaging } from './import-staging'
import { FolderDiscovery, resolveWatchedFolder } from './folder-discovery'
import { recoverImportPartial } from './import-partial'
import { matchesImportName, publishImportFile } from './import-destination'
import { LibraryAdmission } from './library-admission'
import { closeServices } from './shutdown'
import { snapshotAdjustments, srgbTransform } from '../shared/adjustments'
import { DEFAULT_BROWSE_QUERY, validatedCaptureDate, type BrowseQuery } from '../shared/browse'
import { CAPTURE_METADATA_VERSION } from '../shared/capture-sequence'
import { CollectionChangedError, collectionPolicy } from '../shared/collections'
import {
  COLLECTION_CHUNK_SIZE,
  type BackgroundTask,
  type ForegroundActivity,
  type FolderLocation,
  type FolderRemoval,
  type ImportCandidate,
  type ImportReview,
  type ImportReviewChunk,
  type ImportReviewSummary,
  type LibraryEvent,
  type Photo,
  type PhotoPage,
  type ReviewThumbnailRequest,
  type TaskErrorPage,
} from '../shared/contracts'
import { isUncropped } from '../shared/crop'
import {
  SETTINGS_VERSION,
  editCapabilities,
  mergeEditPatch,
  validatePatch,
  type EditFlushScope,
  type EditHistory,
  type EditPatch,
  type EditState,
  type EditSettings,
} from '../shared/edits'
import {
  editCheckpointName,
  exactCheckpointFields,
  validateCheckpointPhotoId,
  validateCheckpointRevision,
  validateEditComparisonSource,
  type CreateEditCheckpointRequest,
  type EditCheckpointQuery,
  type EditCheckpointRevisionRequest,
  type RenameEditCheckpointRequest,
  type RestoreEditCheckpointRequest,
  type EditComparisonSource,
  type FrozenEditComparisonSource,
} from '../shared/edit-checkpoints'
import {
  EXPORT_CODEC_VERSION,
  EXPORT_RENDERING_VERSION,
  exportResizeCapabilities,
  validateExportPhotoIds,
} from '../shared/export'
import { outputSharpeningCapabilities } from '../shared/output-sharpening'
import { HEIC_CODEC_VERSION } from '../shared/photo-formats'
import { verifyHeicCodec } from './processing/heic-codec'
import { SDR_TARGET, validateHdrSource, type DisplayTarget } from '../shared/hdr'
import type { HdrPhotoPixel } from '../shared/hdr-pixel'
import type { HdrAnalysisRequest, HdrPhotoStatistics } from '../shared/hdr-statistics'
import {
  PROCESSING_METADATA_VERSION,
  authoredGainMap,
  automaticLensSettings,
  correctionKinds,
  type CorrectionKind,
  type LensState,
  type ProcessingOptions,
} from '../shared/lens'
import {
  MERGE_VERSION,
  mergeRecomputationReason,
  validateMergeVersion,
  type MergeBundleManifest,
  type MergeManifest,
  type MergeMeasurements,
  type MergeMode,
  type MergeSettings,
  type MergeSource,
} from '../shared/merge'
import type { GalleryRevision } from '../shared/stacks'
import type { PhotoStatistics } from '../shared/statistics'
import {
  validateWhiteBalanceSample,
  type PhotoWhiteBalanceProposal,
  type WhiteBalanceSample,
} from '../shared/white-balance-picker'
import { whiteBalanceMatrix } from '../shared/white-balance'
import type { WorkspaceChange } from '../shared/workspace'
import { BrowseStore } from './browse'
import {
  CameraRecognition,
  cameraMetadataMatches,
  cameraSourceKey,
  sampleCameraOriginal,
  type CameraSourceKey,
} from './camera-recognition'
import type { CatalogCommand, CatalogOperation, CatalogOutput } from './catalog/contracts'
import { CatalogMutations } from './catalog/domain'
import {
  CATALOG_VERSION,
  migrateEditingHistory,
  supportsEditingSettings,
} from './catalog/editing-migration'
import { CatalogWriter, CatalogWriterFailure } from './catalog/writer'
import { copyOriginal } from './copy-original'
import { DeviceDirectoryVisibility } from './device-directory-visibility'
import {
  EditApplicationReadStore,
  EditApplicationStore,
  type ApplicationCommit,
} from './edit-application-store'
import { EditTransfers } from './edit-transfer'
import { EditSaveFeedback } from './edit-save-feedback'
import { PresetReadStore } from './preset-store'
import { EditCheckpointReadStore } from './edit-checkpoint-store'
import { EditComparisons } from './edit-comparisons'
import { Presets } from './presets'
import {
  exactPresetFields,
  validatePresetRevision,
  type PresetQuery,
  type CreatePresetRequest,
  type UpdatePresetRequest,
  type PresetRevisionRequest,
  type PresetApplicationRequest,
} from '../shared/presets'
import { verifyExportEncoder } from './export/encoder'
import { identity, sameFile } from './export/files'
import { ExportJobs } from './export/jobs'
import { AgentPhotoPreviews } from './agent/photo-previews'
import { isLiveAgentCall } from './agent/request-gate'
import { MaskPreviews, type MaskPreviewOwner } from './agent/mask-previews'
import { MaskDiagnosticCoverage } from './agent/mask-diagnostic-coverage'
import { PhotoDiagnostics } from './agent/photo-diagnostics'
import type { PhotoDiagnosticsRequest } from '../shared/photo-diagnostics'
import { readAgentPresentationContext } from './agent/presentation-context'
import type { AgentPresentationRequest } from '../shared/agent-presentation'
import type { MaskPreviewRequest } from '../shared/mask-preview'
import { getEditingGuidance } from '../shared/agent-guidance'
import { inspectionHdrCapability, type InspectionBounds } from '../shared/inspection'
import { OutputProofs } from './export/proofs'
import type { ExportSource } from './export/types'
import { ExportProcess } from './export/process'
import { ExportReadStore, ExportStore } from './export/store'
import { ForegroundActivities } from './foreground-activity'
import { FullPreviews } from './full-previews'
import {
  DeviceUnavailableError,
  assertDevicePathContained,
  pathWithin,
  type DeviceSource,
} from './import-devices'
import {
  preparationWorkers,
  runImportPipeline,
  type ImportPipelineOptions,
} from './import-pipeline'
import {
  ImportSourceRecords,
  hashImportSource,
  importSourceKey,
  inspectImportSource,
  sameImportSourceWitness,
  type ImportSourceWitness,
} from './import-source-records'
import { MergeReviews } from './merge/reviews'
import {
  durableJson,
  pendingMasterPath,
  readPortableMaster,
  recoverMerges,
  syncDirectory,
  verifyMaster,
} from './merge/store'
import {
  PhotoActionsStore,
  actionAvailability,
  originalMergeApplicable,
  sourceBlocker,
} from './photo-actions'
import { PreviewProcess } from './preview-process'
import type {
  CaptureMetadataProcessor,
  FullPreviewProcessor,
  PreviewProcessor,
} from './preview-types'
import { isPhotoFilename } from './processing/formats'
import { ReviewThumbnails, type ReviewThumbnailState } from './review-thumbnails'
import { StackStore } from './stacks'
import { WorkScheduler } from './work-scheduler'
import { WorkspaceStore } from './workspace'

const hashPattern = /^[a-f0-9]{64}$/
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))
const reviewNameOrder = new Intl.Collator('en', { numeric: true })

interface Candidate extends ImportCandidate {
  path: string
  identity?: Pick<Stats, 'dev' | 'ino' | 'size' | 'mtimeMs' | 'ctimeMs'>
  cacheDir?: string
  sourceRecord?: { key: string; witness: ImportSourceWitness; reusable: boolean }
  cameraKey?: CameraSourceKey
  sourceWitness?: ImportSourceWitness
  recognitionRejected?: boolean
  sourcePhotoId?: string
  recognitionHint?: string
  verifiedHash?: string
  checkingSource?: boolean
  copiedHash?: string
}

interface Session {
  id: string
  source: string
  destination?: RegisteredFolder
  phase: ImportReview['phase']
  candidates: Candidate[]
  candidatesById: Map<string, Candidate>
  counts: ReviewCounts
  counted: Map<string, ReviewCounts>
  membershipRevision?: string
  orderedCandidates?: Candidate[]
  skipped: number
  abort: AbortController
  task: Promise<void>
  firstImportedId?: string
  selectionRevision: number
  orderingRevision: number
  contentRevision: number
  thumbnailGeneration: number
  defaultSelected: boolean
  thumbnails: Pick<ReviewThumbnails, 'request' | 'cancel'>
  sourceError?: string
  device?: { source: DeviceSource; validate: (force?: boolean) => Promise<void> }
  onlyMissing?: boolean
  accepting?: boolean
  checkingPrevious?: string
  verificationMode?: import('../shared/contracts').ImportVerificationMode
  verificationAbort: AbortController
  verificationGeneration: number
  verificationCursor: number
  verificationTask: Promise<void>
  verificationPending: boolean
}

type ReviewCounts = Pick<
  ImportReview,
  | 'selected'
  | 'selectedBytes'
  | 'totalBytes'
  | 'alreadyImported'
  | 'alreadyImportedBytes'
  | 'unchecked'
  | 'ready'
  | 'duplicates'
  | 'errors'
  | 'imported'
>
const emptyReviewCounts = (): ReviewCounts => ({
  selected: 0,
  selectedBytes: 0,
  totalBytes: 0,
  alreadyImported: 0,
  alreadyImportedBytes: 0,
  unchecked: 0,
  ready: 0,
  duplicates: 0,
  errors: 0,
  imported: 0,
})

export class PhotoLibrary {
  readonly scheduler = new WorkScheduler()
  readonly editSaves = new EditSaveFeedback(
    (id) => this.find(id)?.filename ?? id,
    (editSaveStatus) => {
      if (!this.closed) this.emit({ editSaveStatus })
    },
  )
  private activities = new ForegroundActivities(this.scheduler)
  private importSuppression = new Map<string, Set<string>>()
  readonly fullPreviews: FullPreviews
  retouch?: RetouchService
  private retouchAssets!: RetouchAssets
  readonly merges: MergeReviews
  editTransfers!: EditTransfers
  private presets!: Presets
  private checkpointStore!: EditCheckpointReadStore
  private checkpointRemovals = new Set<string>()
  depthBlur!: DepthBlurService
  agentPreviews!: AgentPhotoPreviews
  editComparisons!: EditComparisons
  maskPreviews!: MaskPreviews
  private photoDiagnostics!: PhotoDiagnostics
  private diagnosticCoverage!: MaskDiagnosticCoverage
  outputProofs!: OutputProofs
  exports!: ExportJobs
  private db!: DatabaseSync
  private folderSources!: FolderSources
  private discoveryProcessor?: PreviewProcessor
  readonly folderDiscovery = new FolderDiscovery({
    sources: () => this.folderSources,
    available: () =>
      !this.closed &&
      !this.admission.tasksPaused &&
      !this.hasActiveTask() &&
      !this.replacingSession &&
      this.session?.phase !== 'scanning' &&
      !this.recoveryReason(),
    add: (folder, path, witness, signal) => this.openFolderOriginal(folder, path, signal, witness),
    completed: (folder, added) => {
      const id = randomUUID()
      const name = basename(folder.directory) || folder.directory
      const title = `Added ${added} photo${added === 1 ? '' : 's'} from ${name}`
      this.tasks.set(id, {
        snapshot: {
          id,
          kind: 'open',
          title,
          status: 'completed',
          errorCount: 0,
          finishedAt: Date.now(),
        },
        errors: [],
      })
      this.emit({ tasksChanged: true, folderDiscoveryMessage: title })
    },
  })
  private catalog?: CatalogWriter
  private stacks!: StackStore
  private browse!: BrowseStore
  private workspace!: WorkspaceStore
  readonly collectionResources = collectionPolicy(totalmem(), cpus().length)
  private importSources!: ImportSourceRecords
  private cameraRecognition!: CameraRecognition
  private lensTail: Promise<unknown> = Promise.resolve()
  private metadataTail: Promise<unknown> = Promise.resolve()
  private captureTail: Promise<unknown> = Promise.resolve()
  private retainedUnsupportedMerges = new Map<string, string>()
  private session?: Session
  private closed = false
  private admission = new LibraryAdmission()
  private closing?: Promise<void>
  private draining?: Promise<void>
  private replacingSession = false
  private notification?: ReturnType<typeof setTimeout>
  private tasks = new Map<
    string,
    {
      snapshot: BackgroundTask
      errors: TaskErrorPage['errors']
      importCapacity?: boolean
      abort?: AbortController
      work?: Promise<void>
    }
  >()

  constructor(
    readonly root: string,
    private processor: PreviewProcessor,
    private emit: (event: LibraryEvent) => void,
    private transfer: typeof copyOriginal = copyOriginal,
    private profileDirectory?: string,
    private metadataProcessor: Pick<PreviewProcess, 'inspect' | 'close'> = new PreviewProcess(),
    mergeWorkerPath?: string,
    private mergeBoundary?: (
      boundary: 'staged' | 'journaled' | 'published' | 'committed',
    ) => Promise<void>,
    private captureProcessor: CaptureMetadataProcessor = new PreviewProcess(),
    private reviewThumbnailFactory: (
      onState: (id: string, state: ReviewThumbnailState) => void,
    ) => Pick<ReviewThumbnails, 'request' | 'cancel'> = (onState) => new ReviewThumbnails(onState),
    private directoryVisibility: Pick<
      DeviceDirectoryVisibility,
      'hiddenEntries' | 'close'
    > = new DeviceDirectoryVisibility(),
    private importOptions: ImportPipelineOptions = {},
    private inspectSource = inspectImportSource,
    private hashSource = hashImportSource,
    private sampleSource = sampleCameraOriginal,
    private exportRenderer?: Pick<ExportProcess, 'render'>,
    fullPreviewProcessor: FullPreviewProcessor = new PreviewProcess(),
    private createCatalogWriter: (databasePath: string) => CatalogWriter = (path) =>
      new CatalogWriter(path),
  ) {
    this.merges = new MergeReviews(
      root,
      async (id, signal) => (await this.inspectMergeSources([id], signal))[0],
      mergeWorkerPath,
      this.scheduler,
      () => this.changed(),
      (ids, signal) => this.inspectMergeSources(ids, signal),
    )
    this.fullPreviews = new FullPreviews(
      join(root, 'cache', 'previews'),
      (id) => {
        if (this.closed) return
        const photo = this.find(id)
        return photo ? this.sourcePath(photo) : undefined
      },
      fullPreviewProcessor,
      undefined,
      (id, signal) => this.processingOptions(id, signal),
      undefined,
      this.scheduler,
      (id) => {
        if (this.closed || !this.find(id)) return
        this.assertRecovered(true)
        return {
          revision: this.readEdits(id).revision,
          sourceSha256: this.folderSources.get(id)?.sourceHash ?? id,
        }
      },
    )
    this.fullPreviews.configureMaskRanges(async (id, options, masks, signal, force) => {
      const source = await this.exportSource(id)
      return this.maskRanges.prepareMasks({ ...source, processing: options }, masks, signal, force)
    })
    const renderer = this.exportRenderer ?? new ExportProcess()
    this.exportRenderer = {
      render: async (job, signal, onProgress) => {
        const masks = job.source.processing.adjustments?.localMasks
        if (!masks?.some((root) => coverageNodes(root).some((node) => node.range)))
          return renderer.render(job, signal, onProgress)
        const frozen = structuredClone(job)
        frozen.source.processing.adjustments!.localMasks = await this.maskRanges.prepareMasks(
          frozen.source,
          masks,
          signal,
        )
        return renderer.render(frozen, signal, onProgress)
      },
    }
    this.scheduler.onChange(() => {
      this.merges.worker.pause(this.scheduler.interactiveRequestPending)
      let changed = false
      for (const task of this.tasks.values()) {
        if (task.snapshot.kind === 'import' && task.snapshot.status === 'running') {
          const waitingReason =
            this.scheduler.preparationWaitingReason ??
            (task.importCapacity ? 'pipeline-capacity' : undefined)
          if (task.snapshot.waitingReason !== waitingReason) {
            task.snapshot.waitingReason = waitingReason
            changed = true
          }
          if (task.snapshot.waitingReason && task.snapshot.transfer)
            task.snapshot.transfer.bytesPerSecond = 0
        }
      }
      if (changed) this.changed()
    })
  }

  private inspectCapture(path: string, signal: AbortSignal) {
    const work = this.captureTail.then(() => {
      signal.throwIfAborted()
      return this.captureProcessor.inspectCapture(path, signal)
    })
    this.captureTail = work.catch(() => undefined)
    return work
  }

  private async inspectMergeSources(ids: string[], signal: AbortSignal) {
    const inputs: { source: MergeSource; path: string }[] = []
    for (const id of ids) {
      signal.throwIfAborted()
      await this.scheduler.checkpoint(signal)
      const photo = this.find(id)
      if (
        !photo ||
        photo.assetKind === 'derived' ||
        extname(photo.filename).toLowerCase() !== '.arw'
      )
        throw new Error('Merge requires original Sony RAW photographs.')
      const path = this.sourcePath(photo)
      let metadata = (await this.processingOptions(id, signal)).metadata
      if (!metadata.capture) {
        const work = this.metadataTail.then(() => this.metadataProcessor.inspect(path, signal))
        this.metadataTail = work.catch(() => undefined)
        metadata = await work
      }
      signal.throwIfAborted()
      if (!metadata.capture)
        throw new Error(`${photo.filename}: numeric exposure metadata is unavailable.`)
      inputs.push({ path, source: { photo, metadata, capture: metadata.capture, relativeEv: 0 } })
    }
    const beforeRead = async (index: number) => {
      signal.throwIfAborted()
      await this.scheduler.checkpoint(signal)
      const input = inputs[index],
        current = this.find(input.source.photo.id)
      if (
        this.closed ||
        !current ||
        current.assetKind === 'derived' ||
        current.filename !== input.source.photo.filename ||
        this.sourcePath(current) !== input.path
      )
        throw new Error('This photo is unavailable.')
    }
    const work = this.captureTail.then(async () => {
      signal.throwIfAborted()
      if (this.captureProcessor.inspectCaptures)
        return this.captureProcessor.inspectCaptures(
          inputs.map((input) => input.path),
          signal,
          beforeRead,
        )
      const results = []
      for (let index = 0; index < inputs.length; index++) {
        await beforeRead(index)
        results.push(await this.captureProcessor.inspectCapture(inputs[index].path, signal))
      }
      return results
    })
    this.captureTail = work.catch(() => undefined)
    const captures = await work
    signal.throwIfAborted()
    if (captures.length !== inputs.length) throw new Error('Invalid merge capture metadata.')
    for (let index = 0; index < inputs.length; index++)
      inputs[index].source.captureMetadata = captures[index]
    return inputs
  }

  private closeCaptureProcessor() {
    const work = this.captureTail.then(() => this.captureProcessor.close())
    this.captureTail = work.catch(() => undefined)
    return work
  }

  reportForegroundActivity(value: ForegroundActivity): void {
    if (this.closed) return
    const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
    if (
      !value ||
      !uuid.test(value.activityId) ||
      !Number.isSafeInteger(value.sequence) ||
      value.sequence < 0 ||
      typeof value.active !== 'boolean' ||
      Object.keys(value).some(
        (k) => !['activityId', 'sequence', 'active', 'photoId', 'reviewId'].includes(k),
      ) ||
      !!value.photoId === !!value.reviewId ||
      (value.photoId && !hashPattern.test(value.photoId)) ||
      (value.reviewId && !uuid.test(value.reviewId))
    )
      throw new Error('Invalid foreground activity.')
    if (
      value.active &&
      ((value.photoId && !this.find(value.photoId)) ||
        (value.reviewId && this.merges.active()?.id !== value.reviewId))
    )
      return
    this.activities.report(value)
  }
  releaseForegroundActivities(): void {
    this.activities.clear()
  }

  async open(): Promise<void> {
    await mkdir(this.root, { recursive: true })
    this.db = new DatabaseSync(join(this.root, 'catalog.sqlite'))
    const version = this.db.prepare('PRAGMA user_version').get() as { user_version: number }
    const fresh =
      version.user_version === 0 &&
      !this.db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' LIMIT 1").get()
    if (!fresh && ![32, 33, CATALOG_VERSION].includes(version.user_version))
      throw new Error(
        version.user_version > CATALOG_VERSION
          ? 'This library requires a newer version of Irodori.'
          : 'This managed library belongs to an earlier version. Open a photo folder in the new library.',
      )
    if (
      fresh &&
      existsSync(join(this.root, 'originals')) &&
      (await readdir(join(this.root, 'originals'))).length
    )
      throw new Error(
        'This unversioned library contains managed originals. Its files were preserved; restore its catalog or reimport originals into a fresh library.',
      )
    // Check persisted contracts before WAL, schema/history writes or recovery cleanup.
    if (!fresh) {
      if (
        this.db
          .prepare(
            "SELECT 1 FROM photos WHERE processing_identity IS NULL OR processing_identity NOT IN ('hdr-v1', 'display-referred-v1') LIMIT 1",
          )
          .get()
      )
        throw new Error(
          'This library has an unsupported processing identity. Its files were preserved.',
        )
      for (const row of this.db.prepare('SELECT data FROM edits').all() as { data: string }[]) {
        const history = JSON.parse(row.data)
        if (
          !history ||
          !Array.isArray(history.snapshots) ||
          !history.snapshots.length ||
          [
            history.settings,
            ...history.snapshots.map((snapshot: { settings: unknown }) => snapshot?.settings),
          ].some(
            (settings) =>
              !supportsEditingSettings(settings, version.user_version) ||
              (version.user_version === CATALOG_VERSION && settings.version !== SETTINGS_VERSION),
          )
        )
          throw new Error('This edit history format is unsupported. Its files were preserved.')
      }
      new MaskContentStore(this.db).validateExisting(
        version.user_version >= 23,
        version.user_version >= 24,
      )
      new ExportReadStore(this.db).preferences()
      new EditApplicationReadStore(this.db).validateExisting()
      new PresetReadStore(this.db).validateExisting()
      new EditCheckpointReadStore(this.db).validateExisting()
    }
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;')
    await mkdir(join(this.root, 'originals'), { recursive: true })
    // Fresh schema setup and current-history initialization precede runtime ownership.
    const bootstrap = new CatalogMutations(this.db)
    this.folderSources = new FolderSources(this.db)
    this.stacks = new StackStore(this.db)
    this.browse = new BrowseStore(this.db)
    this.workspace = new WorkspaceStore(this.db, this.browse)
    this.importSources = new ImportSourceRecords(this.db)
    this.cameraRecognition = new CameraRecognition(this.db)
    this.db.exec('BEGIN')
    try {
      if (fresh) {
        this.db.exec(
          'CREATE TABLE photos (id TEXT PRIMARY KEY, imported_at TEXT NOT NULL, photo TEXT NOT NULL, processing_identity TEXT NOT NULL); CREATE TABLE removals (id TEXT PRIMARY KEY, staged TEXT NOT NULL); CREATE TABLE processing (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TRIGGER remove_processing AFTER DELETE ON photos BEGIN DELETE FROM processing WHERE id = old.id; END; CREATE TABLE edits (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TRIGGER remove_edits AFTER DELETE ON photos BEGIN DELETE FROM edits WHERE id = old.id; END; CREATE TABLE merge_publications (id TEXT PRIMARY KEY, manifest_sha256 TEXT NOT NULL, destination TEXT NOT NULL, filename TEXT NOT NULL); CREATE TABLE derived_assets (id TEXT PRIMARY KEY, manifest TEXT NOT NULL); CREATE TRIGGER remove_derived AFTER DELETE ON photos BEGIN DELETE FROM derived_assets WHERE id = old.id; END;',
        )
        this.stacks.initialize()
        this.importSources.initialize()
        this.cameraRecognition.initialize()
        this.browse.initialize()
        this.workspace.initialize()
        new ExportReadStore(this.db).initialize()
      } else {
        if (version.user_version < CATALOG_VERSION) migrateEditingHistory(this.db)
        this.cameraRecognition.prepare()
      }
      this.folderSources.initialize()
      installPortableBindings(this.db)
      installRetouchSchema(this.db)
      new MaskContentStore(this.db).initialize()
      new EditApplicationReadStore(this.db).initialize()
      new PresetReadStore(this.db).initialize()
      new EditCheckpointReadStore(this.db).initialize()
      for (const row of this.db.prepare('SELECT id, data FROM processing').all() as {
        id: string
        data: string
      }[]) {
        const data = JSON.parse(row.data) as ProcessingOptions
        bootstrap.seedEdits(row.id, data, new Date().toISOString())
      }
      if (fresh || version.user_version < CATALOG_VERSION)
        this.db.exec(`PRAGMA user_version = ${CATALOG_VERSION}`)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    // No runtime path may write through this connection, including an accidental lazy read.
    this.db.exec('PRAGMA query_only = ON;')
    this.catalog = this.createCatalogWriter(join(this.root, 'catalog.sqlite'))
    await this.catalog.open()
    await rm(join(this.root, 'cache', 'retouch-render'), { recursive: true, force: true })
    this.retouchAssets = new RetouchAssets(this.db, join(this.root, 'cache', 'retouch-render'))
    this.checkpointStore = new EditCheckpointReadStore(this.db)
    this.presets = new Presets(
      new PresetReadStore(this.db),
      { command: (command) => this.write(command) },
      async (id) => {
        await this.flushEditorEdits({ kind: 'photos', photoIds: [id] })
        const options = await this.processingOptions(id)
        if (!this.find(id) || this.closed) throw new Error('This photo is unavailable.')
        return { settings: this.readEdits(id).settings, metadata: options.metadata }
      },
      () => this.emit({ presetsChanged: true }),
    )
    this.editTransfers = new EditTransfers(
      new EditApplicationStore(this.db, this.catalog),
      this.scheduler,
      async (id) => {
        const options = await this.processingOptions(id),
          photo = this.find(id)
        if (!photo || this.closed) throw new Error('This photo is unavailable.')
        return { photo, state: this.editState(this.readEdits(id)), metadata: options.metadata }
      },
      (id, patch, revision, application) =>
        this.updateConfirmedEdits(id, patch, revision, application),
      (photoIds) => this.flushEditorEdits({ kind: 'photos', photoIds }),
      () => this.changed(),
    )
    await this.refreshSavedFolderEdits()
    await this.editTransfers.recover()

    const retained = await recoverMerges(this.db, async (manifest, directory) => {
      await this.registerPortableMaster(directory, manifest)
      await this.write({ operation: 'merge.finish', payload: { id: manifest.photo.id } })
    })
    this.retainedUnsupportedMerges = new Map(
      retained.map((entry) => [entry.id, entry.manifestSha256]),
    )
    for (const entry of retained) {
      const id = randomUUID()
      this.tasks.set(id, {
        snapshot: {
          id,
          kind: 'merge',
          title: 'Merged photo needs attention',
          status: 'failed',
          phase: 'Publication retained',
          detail: entry.filename,
          errorCount: 1,
          finishedAt: Date.now(),
        },
        errors: [
          {
            filename: entry.filename,
            message: `${entry.reason} Its bundle and publication journal were retained.`,
          },
        ],
      })
    }
    this.exports = new ExportJobs(
      new ExportStore(this.db, this.catalog),
      this.root,
      this.scheduler,
      (id) => this.exportSource(id),
      (source) => {
        const photo = this.find(source.photo.id)
        const processing = this.readProcessing(source.photo.id)
        return (
          !!photo &&
          photo.filename === source.photo.filename &&
          JSON.stringify(processing) === JSON.stringify(source.processing)
        )
      },
      () => this.changed(),
      this.exportRenderer,
      undefined,
      (source, signal, rendition) =>
        this.fullPreviews.acquireWorkingAsset(
          source.photo.id,
          source.processing,
          signal,
          rendition,
        ),
      async (signal) => {
        if (!this.cropAdmission) throw new Error('Crop export resource admission is unavailable.')
        return this.cropAdmission(signal)
      },
    )
    await rm(join(this.root, 'cache', 'output-proofs'), { recursive: true, force: true })
    this.outputProofs = new OutputProofs(
      this.root,
      this.exports,
      this.scheduler,
      (source, signal, rendition) =>
        this.fullPreviews.acquireWorkingAsset(
          source.photo.id,
          source.processing,
          signal,
          rendition,
        ),
      async (signal) => {
        if (!this.cropAdmission)
          throw new Error('Output preview resource admission is unavailable.')
        return this.cropAdmission(signal)
      },
      (bytes) => this.fullPreviews.reserveOutputProofBytes(bytes),
      this.exportRenderer,
    )
    this.agentPreviews = new AgentPhotoPreviews(
      this.root,
      (id) => this.exportSource(id),
      async (id) => (await this.getEdits(id)).revision,
      (source, signal, rendition) =>
        this.fullPreviews.acquireWorkingAsset(
          source.photo.id,
          source.processing,
          signal,
          rendition,
        ),
      async (signal) => {
        if (!this.cropAdmission) throw new Error('Photo preview resource admission is unavailable.')
        return this.cropAdmission(signal)
      },
      this.scheduler,
      this.exportRenderer,
    )
    const depthRoot = join(this.root, 'cache', 'depth-drafts')
    await rm(depthRoot, { recursive: true, force: true })
    this.depthBlur = new DepthBlurService(depthRoot, {
      source: (id) => this.exportSource(id),
      state: (id) => this.getEdits(id),
      saved: (id, base) => readDepthBase(this.db, id, base).toString('base64'),
      commit: (id, revision, edit, words, signal) =>
        this.commitDepth(id, revision, edit, words, signal),
      admission: (signal) => {
        if (!this.cropAdmission) throw new Error('Depth Blur resource admission is unavailable.')
        return this.cropAdmission(signal)
      },
      frames: this.fullPreviews,
      previews: this.agentPreviews,
      show: (photoId, draft) => this.emit({ depthDraft: { photoId, draft } }),
    })
    await rm(join(this.root, 'cache', 'agent-previews'), { recursive: true, force: true })
    await rm(join(this.root, 'cache', 'object-selection'), { recursive: true, force: true })
    this.editComparisons = new EditComparisons({
      resolve: (photoId, sources) => this.resolveEditComparisonSources(photoId, sources),
      assert: (sources) => this.assertEditComparisonSources(sources),
      source: (frozen) => this.frozenEditComparisonSource(frozen),
      previews: this.fullPreviews,
      inspection: this.agentPreviews,
    })
    await rm(join(this.root, 'cache', 'mask-edges'), { recursive: true, force: true })
    await rm(join(this.root, 'cache', 'mask-ranges'), { recursive: true, force: true })
    this.maskRanges = new MaskRangeService(this.root, {
      source: (id) => this.exportSource(id),
      context: (id, revision) => this.getMaskContext(id, revision),
      edits: (id) => this.getEdits(id),
      admission: (signal) => {
        if (!this.cropAdmission) throw new Error('Range mask resource admission is unavailable.')
        return this.cropAdmission(signal)
      },
      reserve: (bytes) => this.fullPreviews.reserveRangeCoverageBytes(bytes),
    })
    this.maskEdges = new MaskEdgeService(this.root, {
      context: (id, revision) => this.getMaskContext(id, revision),
      edits: (id) => this.getEdits(id),
      source: async (id) => {
        const source = await this.exportSource(id)
        return source
      },
      prepareRanges: (source, masks, signal) =>
        this.maskRanges.prepareMasks(
          source as import('./export/types').ExportSource,
          masks,
          signal,
          true,
        ),
      masks: (state, mutation?: MaskMutation) => {
        if (!mutation) return this.resolvedMasks(state.photoId, state.settings.maskStack)
        const { stack, chunks } = prepareMaskMutation(state.settings.maskStack, mutation)
        // Preview-only geometry uses owned immutable content without publishing it.
        return resolveMasks(
          stack,
          [...this.maskContent(state.photoId, state.settings.maskStack), ...chunks],
          this.maskBases(state.photoId, stack),
        )
      },
      admission: (signal) => {
        if (!this.cropAdmission) throw new Error('Mask edge resource admission is unavailable.')
        return this.cropAdmission(signal)
      },
      reserve: (bytes) => this.fullPreviews.reserveOutputProofBytes(bytes),
    })
    await rm(join(this.root, 'cache', 'mask-previews'), { recursive: true, force: true })
    const maskPreviewOwner: MaskPreviewOwner = {
      source: (id) => this.exportSource(id),
      edits: (id) => this.getEdits(id),
      masks: (state) => this.resolvedMasks(state.photoId, state.settings.maskStack),
      context: (id, revision, signal) => this.agentPreviews.context(id, revision, signal),
      prepareCoverage: (request, signal) => this.maskEdges.prepare(request, signal),
      photo: (id, revision, inspection, signal) =>
        this.agentPreviews.inspect(id, revision, inspection, signal),
      admission: (signal) => {
        if (!this.cropAdmission) throw new Error('Mask preview resource admission is unavailable.')
        return this.cropAdmission(signal)
      },
      reserve: (bytes) => this.fullPreviews.reserveOutputProofBytes(bytes),
    }
    this.maskPreviews = new MaskPreviews(this.root, maskPreviewOwner)
    const diagnosticsRoot = join(this.root, 'cache', 'photo-diagnostics')
    await rm(diagnosticsRoot, { recursive: true, force: true })
    this.diagnosticCoverage = new MaskDiagnosticCoverage(diagnosticsRoot, maskPreviewOwner)
    this.photoDiagnostics = new PhotoDiagnostics(this.root, {
      context: (id, revision, signal) => this.agentPreviews.context(id, revision, signal),
      presentation: (id, revision) =>
        this.getPhotoPresentationContext({ photoId: id, expectedRevision: revision }),
      getDisplayTarget: () => this.displayTarget?.(),
      hdrMap: (id, revision, target, bounds, size, signal, coverage) =>
        this.fullPreviews.diagnosticHdrMask(id, revision, target, bounds, size, signal, coverage),
      hdrStatistics: (id, revision, target, bounds, signal, coverage) =>
        this.fullPreviews.hdrStatisticsRegion(id, revision, target, bounds, signal, coverage),
      sdrStatistics: (id, revision, bounds, size, signal, coverage) =>
        this.fullPreviews.sdrDiagnosticsRegion(id, revision, bounds, size, signal, coverage),
      maskSelection: (id, revision, maskId, context, signal) =>
        this.diagnosticCoverage.prepare(id, revision, maskId, context, signal),
      photo: (id, revision, inspection, signal) =>
        this.agentPreviews.inspect(id, revision, inspection, signal),
      admission: (signal) => {
        if (!this.cropAdmission)
          throw new Error('Photo diagnostics resource admission is unavailable.')
        return this.cropAdmission(signal)
      },
      reserve: (bytes) => this.fullPreviews.reserveOutputProofBytes(bytes),
    })
    this.objectSelections = new ObjectSelectionService(this.root, {
      source: (id) => this.exportSource(id),
      context: (id, revision) => this.getMaskContext(id, revision),
      edits: (id) => this.getEdits(id),
      prepareCoverage: (mask, context, signal) =>
        this.maskEdges.prepareProposal(mask, context, signal),
      admission: (signal) => {
        if (!this.cropAdmission)
          throw new Error('Object selection resource admission is unavailable.')
        return this.cropAdmission(signal)
      },
      commit: (request, base, maskId) => this.commitObjectSelection(request, base, maskId),
    })
    await this.exports.recover()
    await rm(join(this.root, 'merge-reviews'), { recursive: true, force: true })
    // Only application-owned, unpublished files are recovered here.
    await rm(join(this.root, 'staging'), { recursive: true, force: true })
    await mkdir(join(this.root, 'staging'), { recursive: true })
    await recoverImportStaging(this.root)
    await this.fullPreviews.open()
  }

  private write<K extends CatalogOperation>(command: CatalogCommand<K>): Promise<CatalogOutput<K>> {
    if (!this.catalog) return Promise.reject(new Error('Catalog writer is not open.'))
    return this.catalog.command(command)
  }

  /** A second profile may have edited this folder while this application was closed. */
  private async refreshSavedFolderEdits(): Promise<void> {
    const observed = this.db.prepare(
      'SELECT generation,revision_token,read_only FROM portable_bindings WHERE local_id=?',
    )
    for (const folder of this.folderSources.folders()) {
      if (folder.displaced || !folder.portableId) continue
      let file: ReturnType<typeof inspectPortableFolder>
      try {
        file = inspectPortableFolder(folder.directory, false, undefined, true, folder.portableId)
      } catch {
        file = null
      }
      const matches = file?.folderId === folder.portableId
      const entries = new Map(
        (matches ? file!.photos : []).map((record) => [record.photoId, record]),
      )
      for (const entry of this.folderSources.entries(folder.id)) {
        const photo = this.find(entry.photoId)
        if (!photo) continue
        let status = this.folderSources.status(entry)
        const saved = entries.get(entry.portablePhotoId),
          local = observed.get(entry.photoId)
        if (
          status !== 'offline' &&
          (!matches ||
            (local?.generation && !saved) ||
            (saved && (saved.filename !== entry.filename || saved.sourceHash !== entry.sourceHash)))
        )
          status = 'changed'
        if (
          (status === 'online' || status === 'read-only') &&
          saved &&
          file &&
          (!local ||
            saved.revisionToken !== local.revision_token ||
            file.readOnly !== Boolean(local.read_only))
        ) {
          try {
            await this.write({
              operation: 'portable.bind',
              payload: {
                localPhotoId: entry.photoId,
                binding: {
                  directory: folder.directory,
                  folderId: folder.portableId,
                  photoId: saved.photoId,
                  filename: saved.filename,
                  sourceHash: saved.sourceHash,
                },
                readOnly: file.readOnly,
              },
            })
          } catch (error) {
            if (error instanceof CatalogWriterFailure) throw error
            status = 'changed'
          }
        }
        if (status !== photo.sourceStatus)
          await this.write({
            operation: 'folder.status',
            payload: { photoId: entry.photoId, status },
          })
      }
    }
  }

  private async ensureFolder(
    directory: string,
    reconnect = false,
    replacement?: FolderRegistrationConflict,
  ): Promise<RegisteredFolder> {
    const path = await realpath(directory)
    const info = await lstat(path)
    if (!info.isDirectory()) throw new Error('Choose a photo folder.')
    if (this.privateFolder(path))
      throw new Error('Choose a folder outside the application library.')
    let existing = this.folderSources.atDirectory(path)
    const changed = 'The folder changed while you were choosing. Choose the folder again.'
    if (
      replacement &&
      (replacement.directory !== path ||
        replacement.previousId !== existing?.id ||
        replacement.directoryIdentity !== directoryIdentity(info))
    )
      throw new Error(changed)
    const access = folderAccess(path)
    if (access === 'offline') throw new Error('The photo folder is unavailable.')
    let contents: ReturnType<typeof inspectPortableFolder>
    try {
      contents = inspectPortableFolder(
        path,
        access === 'online',
        null,
        access === 'online',
        replacement ? replacement.foundSettingsId : existing?.portableId || undefined,
      )
    } catch (error) {
      if (!(error instanceof PortableFolderMismatch) || !existing) throw error
      if (replacement) throw new Error(changed, { cause: error })
      throw new FolderRegistrationConflict(
        path,
        directoryIdentity(info),
        existing.id,
        error.foundId,
      )
    }
    if (reconnect && !existing && contents) {
      const matches = this.folderSources.folders().filter((f) => f.portableId === contents.folderId)
      if (
        matches.length === 1 &&
        (matches[0].displaced || !existsSync(join(matches[0].directory, PORTABLE_SETTINGS_FILE)))
      ) {
        await this.locateFolder(matches[0].id, path)
        existing = this.folderSources.atDirectory(path)
      }
    }
    const folder = {
      id: existing && !replacement ? existing.id : newPortablePhotoId(),
      directory: path,
      portableId: contents?.folderId ?? '',
      readOnly: access === 'read-only' || !contents || contents.readOnly,
    }
    if (replacement || !existing || folder.portableId !== existing.portableId)
      await this.write({
        operation: 'folder.register',
        payload: { ...folder, replaces: replacement?.previousId },
      })
    if (replacement) this.changed(undefined, true)
    return folder
  }

  private async pickedFolder(
    directory: string,
    reconnect: boolean,
    confirm: ResolveFolderConflict | undefined,
    validate: (path: string) => void,
  ): Promise<RegisteredFolder | null> {
    const path = await realpath(directory)
    validate(path)
    try {
      return await this.ensureFolder(path, reconnect)
    } catch (conflict) {
      if (!(conflict instanceof FolderRegistrationConflict) || !confirm) throw conflict
      const choice = await confirm(conflict)
      if (!choice) return null
      return this.scheduler.mutate(async () => {
        if (choice === 'open-as-new') {
          validate(path)
          return this.ensureFolder(path, false, conflict)
        }
        const located = await realpath(choice.locate)
        validate(located)
        if (this.folderSources.atDirectory(path)?.id !== conflict.previousId)
          throw new Error('The previous folder changed. Choose the folder again.')
        await this.locateFolder(conflict.previousId, located)
        return this.ensureFolder(located)
      })
    }
  }
  private privateFolder(path: string): boolean {
    return [this.root, join(dirname(this.root), 'library'), this.profileDirectory].some(
      (root) => root && (path === root || path.startsWith(root + sep)),
    )
  }
  private sourcePath(photo: Photo): string {
    const source = this.folderSources.get(photo.id)
    if (!source) throw new Error('This photograph has no folder registration.')
    const status = this.folderSources.status(source)
    if (status === 'offline')
      throw new Error('The source photograph is offline. Reconnect its folder.')
    if (
      source.portableFolderId &&
      inspectPortableFolder(source.directory, false, null)?.folderId !== source.portableFolderId
    )
      throw new Error('This folder identity changed. Locate the original folder.')
    if (status === 'changed')
      throw new Error('The source photograph changed. Refresh its folder before using it.')
    return referencedPath(source)
  }

  private async folderRegistration(
    photo: Photo,
    folder: RegisteredFolder,
    sourceHash: string,
    portablePhotoId: string,
    sourceBinding?: PortableBinding,
  ) {
    const source = {
      photoId: photo.id,
      folderId: folder.id,
      portablePhotoId,
      filename: photo.filename,
      sourceHash,
      derived: photo.assetKind === 'derived',
    }
    const path = referencedPath({ ...source, directory: folder.directory })
    if ((await realpath(path)) !== path)
      throw new Error('The photo path changed before publication.')
    return {
      folderSource: { ...source, witness: fileWitness(await lstat(path)) },
      portable: {
        localPhotoId: photo.id,
        binding: {
          directory: folder.directory,
          folderId: folder.portableId,
          filename: photo.filename,
          photoId: portablePhotoId,
          sourceHash,
        },
        source: sourceBinding,
        readOnly: folder.readOnly,
      },
    }
  }

  private async registerFolderPhoto(
    photo: Photo,
    folder: RegisteredFolder,
    sourceHash: string,
    portablePhotoId: string,
    sourceBinding?: PortableBinding,
  ) {
    const payload = await this.folderRegistration(
      photo,
      folder,
      sourceHash,
      portablePhotoId,
      sourceBinding,
    )
    await this.write({ operation: 'folder.bind', payload })
  }

  listFolders(): FolderLocation[] {
    return this.folderSources.folders().map((folder) => this.folderSources.location(folder))
  }
  agentFolderSnapshot(folderId: string) {
    const folder = this.folderSources.folder(folderId)
    if (!folder) throw new Error('The selected photo folder is no longer available.')
    // Read only the catalog. Opening every original here would stall prompt submission
    // and make one offline file prevent working on the rest of the folder.
    const photos = this.stacks.folderRange(folderId)
    const revisions = new Map(
      (
        this.db
          .prepare(
            `SELECT photo_id, json_extract(edits.data, '$.revision') AS revision
             FROM folder_sources LEFT JOIN edits ON edits.id = photo_id WHERE folder_id = ?`,
          )
          .all(folderId) as { photo_id: string; revision: number | null }[]
      ).map(({ photo_id, revision }) => [photo_id, revision ?? 0]),
    )
    return {
      name: basename(folder.directory) || 'Root',
      photos: photos.map(({ id, filename }) => {
        const revision = revisions.get(id)
        if (revision === undefined) throw new Error('The folder changed. Submit the request again.')
        return { photoId: id, filename, revision }
      }),
    }
  }
  getFolderStatistics() {
    return this.folderSources.statistics()
  }
  prepareFolderRemoval(id: string): FolderRemoval {
    const { folder, ids, token } = this.folderSources.removal(id)
    return { folder: this.folderSources.location(folder), count: ids.length, token }
  }
  async removeFolder(id: string, token: string): Promise<void> {
    if (typeof token !== 'string' || !hashPattern.test(token))
      throw new Error('Confirm the folder removal first.')
    this.assertFolderRemovable(id)
    const { ids } = this.folderSources.removal(id, token)
    const task = this.startRemoval(ids, { id, token })!
    await task.work
    if (task.snapshot.status !== 'completed')
      throw new Error(task.errors[0]?.message ?? task.snapshot.title)
  }
  private assertFolderRemovable(id: string) {
    if (
      this.session?.destination?.id === id &&
      (this.session.accepting || this.session.phase === 'importing')
    )
      throw new Error('Finish or cancel the import into this folder before removing it.')
    if (
      [...this.tasks.values()].some(
        ({ snapshot }) =>
          (snapshot.kind === 'open' || snapshot.kind === 'merge') &&
          (snapshot.status === 'running' || snapshot.status === 'cancelling'),
      )
    )
      throw new Error('Finish opening or merging photos before removing a folder.')
  }
  async setFolderWatching(id: string, watching: boolean): Promise<void> {
    this.admission.assertTask()
    if (typeof id !== 'string' || typeof watching !== 'boolean')
      throw new Error('Invalid folder watch.')
    await this.admission.run(() =>
      this.scheduler.mutate(async () => {
        const folder = this.folderSources.folder(id)
        if (!folder) throw new Error('Unknown photo folder.')
        if (watching === (folder.watchIdentity !== null)) return
        let identity: string | null = null
        let excluded: string[] = []
        if (watching) {
          if (folder.displaced || folderAccess(folder.directory) === 'offline')
            throw new Error('Reconnect the folder before watching it.')
          identity = directoryIdentity(await lstat(folder.directory))
          const portable = inspectPortableFolder(folder.directory, false)
          if ((portable?.folderId ?? '') !== folder.portableId)
            throw new Error('Folder identity changed. Reopen or locate the original folder.')
          // Older indexes did not record removals. Do not silently restore photos whose
          // portable edits already existed outside local membership when watching began.
          const known = this.folderSources.ignoredForDiscovery(id)
          excluded = (portable?.photos ?? [])
            .map((p) => p.filename)
            .filter((name) => !known.has(name))
        }
        await this.write({ operation: 'folder.watch', payload: { id, identity, excluded } })
      }),
    )
    this.folderDiscovery.watchChanged(id, watching)
  }
  folderPhotoIds(folderId: string): string[] {
    return this.folderSources.entries(folderId).map((e) => e.photoId)
  }
  private observedFolders = new Map<string, string>()
  private folderRefresh?: Promise<void>
  async refreshFolders(availabilityOnly = false): Promise<void> {
    if (this.folderRefresh) await this.folderRefresh
    return this.admission.run(async () => {
      const work = this.refreshFolderSources(availabilityOnly)
      this.folderRefresh = work
      try {
        await work
      } finally {
        if (this.folderRefresh === work) this.folderRefresh = undefined
      }
    })
  }
  private async refreshFolderSources(availabilityOnly: boolean) {
    if (!availabilityOnly) await recoverImportStaging(this.root, this.session?.id)
    let changed = false
    for (const folder of this.folderSources.folders()) {
      if (folder.displaced) continue
      const { availability } = this.folderSources.location(folder)
      const dir = await lstat(folder.directory).catch(() => undefined)
      const signature = JSON.stringify([availability, dir?.dev, dir?.ino])
      if (availabilityOnly && signature === this.observedFolders.get(folder.id)) continue
      this.observedFolders.set(folder.id, signature)
      for (const source of this.folderSources.entries(folder.id)) {
        const photo = this.find(source.photoId)
        if (!photo) continue
        let status =
          availability === 'offline' ? ('offline' as const) : this.folderSources.status(source)
        if (status === 'changed') {
          const path = referencedPath(source)
          if ((await realpath(path).catch(() => undefined)) === path) {
            const before = await lstat(path).catch(() => undefined)
            if (
              before?.isFile() &&
              (await this.hashSource(path, new AbortController().signal).catch(() => undefined)) ===
                source.sourceHash
            ) {
              await this.write({
                operation: 'folder.source',
                payload: { ...source, witness: fileWitness(before) },
              })
              status = this.folderSources.status({ ...source, witness: fileWitness(before) })
            }
          }
        }
        if (status === 'online' && photo.sourceStatus === 'read-only') {
          const writable = await this.ensureFolder(folder.directory)
          if (writable.id !== folder.id) continue
          const portable = inspectPortableFolder(folder.directory, false, source.filename)
            ?.photos[0]
          if (portable && portable.sourceHash !== source.sourceHash) status = 'changed'
          else
            await this.registerFolderPhoto(
              photo,
              writable,
              source.sourceHash,
              portable?.photoId ?? source.portablePhotoId,
            )
        }
        if (status === photo.sourceStatus) continue
        await this.write({ operation: 'folder.status', payload: { photoId: photo.id, status } })
        changed = true
      }
    }
    if (changed) this.changed(undefined, true)
  }
  async locateFolder(id: string, directory: string): Promise<void> {
    return this.admission.run(async () => {
      const folder = this.folderSources.folder(id)
      if (!folder) throw new Error('Unknown folder.')
      const path = await realpath(directory)
      if (this.privateFolder(path))
        throw new Error('Choose a folder outside the application library.')
      const contents = inspectPortableFolder(path, false, null)
      if (!contents || contents.folderId !== folder.portableId)
        throw new Error('The selected folder does not contain the matching Irodori settings.')
      const existing = this.folderSources.atDirectory(path)
      if (existing && existing.id !== id) throw new Error('This folder is already open separately.')
      const target = { ...folder, directory: path, readOnly: contents.readOnly }
      const rows: import('./catalog/contracts').CatalogOperations['folder.locate']['input']['rows'] =
        []
      for (const entry of this.folderSources.entries(id)) {
        const photo = this.find(entry.photoId)!
        const source = referencedPath({ ...entry, directory: path })
        const info = await lstat(source).catch(() => undefined)
        if (!info) {
          rows.push({ photoId: photo.id, status: 'offline' })
          continue
        }
        if (
          !info.isFile() ||
          (await realpath(source)) !== source ||
          (await this.hashSource(source, new AbortController().signal)) !== entry.sourceHash
        ) {
          rows.push({ photoId: photo.id, status: 'changed' })
          continue
        }
        const registration = await this.folderRegistration(
          photo,
          target,
          entry.sourceHash,
          entry.portablePhotoId,
        )
        if (fileWitness(info) !== registration.folderSource.witness)
          throw new Error('A photograph changed during relocation.')
        rows.push({
          photoId: photo.id,
          status: target.readOnly ? 'read-only' : 'online',
          registration,
        })
      }
      await this.write({
        operation: 'folder.locate',
        payload: {
          folder: target,
          previousDirectory: folder.directory,
          wasDisplaced: folder.displaced,
          rows,
        },
      })
      this.changed(undefined, true)
    })
  }
  async setImportDestination(
    id: string,
    directory: string,
    confirm?: ResolveFolderConflict,
  ): Promise<boolean> {
    const session = this.getSession(id)
    const validate = (path: string) => {
      if (
        session !== this.session ||
        session.accepting ||
        !['review', 'scanning'].includes(session.phase)
      )
        throw new Error('Import review is no longer selectable.')
      if (session.device?.source.roots.some((root) => pathWithin(root.path, path)))
        throw new Error('Choose an import destination outside the source device.')
      if (folderAccess(path) === 'read-only')
        throw new Error('The import destination is read-only.')
    }
    return this.admission.run(async () => {
      const folder = await this.pickedFolder(directory, false, confirm, validate)
      if (!folder) return false
      validate(folder.directory)
      if (folder.readOnly) throw new Error('The import destination is read-only.')
      session.destination = folder
      if (session.device) this.startVerification(session, true)
      this.changed(session)
      return true
    })
  }
  private knownDestination(folderId: string, filename: string, hash: string) {
    return this.folderSources
      .byHash(folderId, hash)
      .find(
        (e) =>
          matchesImportName(filename, e.filename) &&
          ['online', 'read-only'].includes(this.folderSources.status(e)),
      )
  }

  async openPaths(
    paths: string[],
    recursive = false,
    confirm?: ResolveFolderConflict,
  ): Promise<{ folderId?: string } | null> {
    this.admission.assertTask()
    if (this.hasActiveTask(false))
      throw new Error('Finish or cancel the current library operation first.')
    const abort = new AbortController()
    const signal = abort.signal
    const task = {
      snapshot: {
        id: randomUUID(),
        kind: 'open',
        title: 'Opening photographs',
        status: 'running',
        errorCount: 0,
      } as BackgroundTask,
      abort,
      errors: [] as TaskErrorPage['errors'],
      work: Promise.resolve(),
    }
    this.tasks.set(task.snapshot.id, task)
    this.changed()
    const openedFolders = new Set<string>()
    task.work = this.admission
      .run(async () => {
        let opened = 0
        const visited = new Set<string>()

        const visit = async (path: string, explicit: boolean): Promise<void> => {
          signal.throwIfAborted()
          if (visited.has(path) || this.privateFolder(path)) return
          visited.add(path)
          const info = await lstat(path)
          if (info.isSymbolicLink()) return
          if (info.isDirectory()) {
            if (path.endsWith('.irodori')) {
              await this.openPortableMaster(path)
              opened++
              return
            }
            if (!explicit && !recursive) return
            // An explicitly opened folder can be watched before its first screenshot arrives.
            if (explicit) {
              const folder = await this.pickedFolder(path, true, confirm, () =>
                signal.throwIfAborted(),
              )
              if (!folder) {
                abort.abort()
                throw signal.reason
              }
              path = folder.directory
              openedFolders.add(folder.id)
            }
            for (const entry of await readdir(path, { withFileTypes: true })) {
              if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
              const child = join(path, entry.name)
              try {
                await visit(child, false)
              } catch (error) {
                signal.throwIfAborted()
                task.errors.push({ filename: entry.name, message: errorMessage(error) })
                task.snapshot.errorCount = task.errors.length
              }
            }
            return
          }
          if (!info.isFile() || !isPhotoFilename(path)) return
          task.snapshot.detail = `${opened} opened · ${basename(path)}`
          this.changed()
          const directory = await realpath(dirname(path))
          const f = await this.ensureFolder(directory, true)
          await this.openFolderOriginal(f, join(directory, basename(path)), signal)
          openedFolders.add(f.id)
          opened++
        }
        for (const path of paths) {
          if (this.privateFolder(await realpath(path)))
            throw new Error('Choose a folder outside the application library.')
          await visit(resolve(path), true)
        }
        await this.refreshFolders()
        this.changed(undefined, true)
        if (task.errors.length)
          throw new Error(
            task.errors
              .slice(0, 8)
              .map((e) => e.filename + ': ' + e.message)
              .join('\n'),
          )
        task.snapshot.title = `Opened ${opened} photograph${opened === 1 ? '' : 's'}`
        task.snapshot.status = 'completed'
      })
      .catch((error) => {
        task.snapshot.status = signal.aborted ? 'cancelled' : 'failed'
        task.snapshot.title = signal.aborted ? 'Opening cancelled' : 'Opening finished with errors'
        if (!signal.aborted) {
          if (!task.errors.length)
            task.errors.push({ filename: 'Open', message: errorMessage(error) })
          task.snapshot.errorCount = task.errors.length
          throw error
        }
      })
      .finally(() => {
        task.snapshot.finishedAt = Date.now()
        task.snapshot.detail = undefined
        this.changed(undefined, true)
      })
    await task.work
    if (signal.aborted) return null
    return !recursive && openedFolders.size === 1 ? { folderId: [...openedFolders][0] } : {}
  }

  /** Manual open can restore membership. Discovery can only publish a still-new, stable original. */
  private async openFolderOriginal(
    folder: RegisteredFolder,
    path: string,
    signal: AbortSignal,
    discoveryWitness?: string,
  ): Promise<boolean> {
    const name = basename(path)
    const stat = await lstat(path)
    const before = fileWitness(stat)
    if (discoveryWitness && before !== discoveryWitness) return false
    if (!stat.isFile() || (await realpath(path)) !== path)
      throw new Error('Photo path changed during opening.')
    const cache = join(this.root, 'staging', `open-${randomUUID()}`)
    let staged = false
    const prepare = async (abort: AbortSignal) => {
      const hash = await this.hashSource(path, abort)
      if (before !== fileWitness(await lstat(path)))
        throw new Error('Photo changed during opening.')
      const existing = this.folderSources.byName(folder.id, name)
      if (existing && discoveryWitness) return
      if (existing && existing.sourceHash !== hash)
        throw new Error('Original bytes differ from the registered photograph.')
      const known = inspectPortableFolder(folder.directory, false, name)?.photos[0]
      if (known && known.sourceHash !== hash)
        throw new Error('Original bytes differ from the photograph in the folder settings.')
      if (existing) {
        await this.registerFolderPhoto(
          this.find(existing.photoId)!,
          folder,
          hash,
          existing.portablePhotoId,
        )
        return
      }
      await mkdir(cache, { recursive: true })
      staged = true
      const processor = discoveryWitness
        ? (this.discoveryProcessor ??= this.processor.createWorker?.() ?? this.processor)
        : this.processor
      return { hash, preview: await processor.process(path, cache, abort) }
    }
    try {
      const prepared = discoveryWitness
        ? await this.scheduler.background(prepare, signal, true)
        : await prepare(signal)
      if (!prepared) return false
      return await this.scheduler.mutate(async () => {
        if (discoveryWitness) {
          this.assertRecovered()
          const current = this.folderSources.folder(folder.id)
          const watched = current?.directory === folder.directory && resolveWatchedFolder(current)
          if (
            !watched ||
            this.folderSources.excludedFromDiscovery(folder.id, name) ||
            this.folderSources.byName(folder.id, name)
          )
            return false
          folder = watched
        }
        signal.throwIfAborted()
        await this.publishFolderOriginal(
          folder,
          path,
          prepared.hash,
          cache,
          prepared.preview,
          signal,
          { expectedWitness: before },
        )
        return true
      }, signal)
    } finally {
      if (staged) await rm(cache, { recursive: true, force: true })
    }
  }

  private async publishFolderOriginal(
    folder: RegisteredFolder,
    path: string,
    hash: string,
    cache: string,
    preview: import('./preview-types').PreviewResult,
    signal: AbortSignal,
    {
      sourceBinding,
      importFilename,
      expectedWitness,
    }: {
      sourceBinding?: PortableBinding
      importFilename?: string
      expectedWitness?: string
    } = {},
  ): Promise<Photo> {
    const filename = basename(path)
    const existing = this.folderSources.byName(folder.id, filename)
    if (existing) {
      if (existing.sourceHash !== hash) throw new Error('The registered photograph has changed.')
      return this.find(existing.photoId)!
    }
    const known = inspectPortableFolder(folder.directory, false, filename)?.photos.find(
      (p) => p.filename === filename,
    )
    if (known && known.sourceHash !== hash)
      throw new Error('This filename has saved edits for different original bytes.')
    const id = newPortablePhotoId()
    const info = await lstat(path)
    if (
      (expectedWitness && fileWitness(info) !== expectedWitness) ||
      (await realpath(path)) !== path
    )
      throw new Error('Photo changed during opening.')
    const processing = preview.processing ?? (await this.metadataProcessor.inspect(path, signal))
    const photo: Photo = {
      ...preview.metadata,
      id,
      folderId: folder.id,
      sourceSha256: hash,
      ...(importFilename ? { importFilename } : {}),
      sourceStatus: folder.readOnly ? 'read-only' : 'online',
      filename,
      format: extname(filename).slice(1).toUpperCase(),
      bytes: info.size,
      importedAt: new Date().toISOString(),
      thumbnailUrl: `irodori-photo://library/${id}/thumb`,
      previewUrl: `irodori-photo://library/${id}/preview`,
      previewSource: preview.source,
    }
    const previews = join(this.root, 'cache', 'browsing', id)
    const portablePhotoId = known?.photoId ?? newPortablePhotoId()
    const folderSource = {
      photoId: id,
      folderId: folder.id,
      portablePhotoId,
      filename,
      sourceHash: hash,
      witness: fileWitness(info),
      derived: false,
    }
    await mkdir(previews, { recursive: true })
    try {
      for (const name of ['thumb.jpg', 'preview.jpg'])
        if (existsSync(join(cache, name))) await cp(join(cache, name), join(previews, name))
      if (
        fileWitness(await lstat(path)) !== folderSource.witness ||
        (await realpath(path)) !== path
      )
        throw new Error('Original changed before registration.')
      if (expectedWitness) signal.throwIfAborted()
      await this.write({
        operation: 'original.publish',
        payload: {
          photo,
          folderSource,
          portable: {
            localPhotoId: id,
            binding: {
              directory: folder.directory,
              folderId: folder.portableId,
              photoId: portablePhotoId,
              filename,
              sourceHash: hash,
            },
            readOnly: folder.readOnly,
            source: known ? undefined : sourceBinding,
          },
          processingIdentity:
            processing.hdrEligible || authoredGainMap(processing)?.state === 'supported'
              ? 'hdr-v1'
              : 'display-referred-v1',
          metadata: processing,
          capture: preview.captureMetadata,
          createdAt: photo.importedAt,
        },
      })
    } catch (error) {
      if (!this.find(id)) await rm(previews, { recursive: true, force: true })
      throw error
    }
    this.changed(undefined, true)
    return photo
  }

  private find(id: string): Photo | undefined {
    const row = this.db.prepare('SELECT photo FROM photos WHERE id = ?').get(id) as
      { photo: string } | undefined
    return row ? (JSON.parse(row.photo) as Photo) : undefined
  }

  private processingRecord(id: string): ProcessingOptions | undefined {
    const row = this.db.prepare('SELECT data FROM processing WHERE id = ?').get(id) as
      { data: string } | undefined
    if (!row) return undefined
    const data = JSON.parse(row.data) as ProcessingOptions
    if (data.metadata.mergeMaster) validateMergeVersion(data.metadata.mergeMaster.recipe?.version)
    return data
  }

  private readProcessing(
    id: string,
    frozenSettings?: EditSettings,
    frozenRevision?: number,
  ): ProcessingOptions | undefined {
    const data = this.processingRecord(id)
    if (!data) return undefined
    const edits = frozenSettings
      ? { settings: frozenSettings, revision: frozenRevision! }
      : this.readEdits(id)
    return {
      ...data,
      sourceSha256: this.folderSources.get(id)?.sourceHash ?? id,
      workingAsset: data.metadata.mergeMaster
        ? {
            path: this.sourcePath(this.find(id)!),
            width: data.metadata.mergeMaster.asset.width,
            height: data.metadata.mergeMaster.asset.height,
            byteLength: data.metadata.mergeMaster.asset.byteLength,
            sha256: data.metadata.mergeMaster.asset.sha256,
            transform: srgbTransform,
            hdr: data.metadata.mergeMaster.asset,
          }
        : undefined,
      ...(activeDepth(edits.settings.depthBlur)
        ? {
            depthBlur: {
              edit: edits.settings.depthBlur!,
              words: readDepthBase(this.db, id, edits.settings.depthBlur!.base).toString('base64'),
            },
          }
        : {}),
      ...(edits.settings.retouch?.some((repair) => repair.enabled)
        ? {
            retouch: this.retouchAssets.references(id, edits.settings.retouch),
          }
        : {}),
      processing: edits.settings.processing,
      crop: edits.settings.crop,
      upscaling: edits.settings.upscaling,
      noiseReduction: edits.settings.noiseReduction,
      detailSharpening: edits.settings.detailSharpening,
      settings: edits.settings.lens,
      adjustments: {
        ...snapshotAdjustments(edits.settings),
        localMasks: this.resolvedMasks(id, edits.settings.maskStack),
      },
      revision: edits.revision,
    }
  }

  private reusableProcessing(
    id: string,
    data: ProcessingOptions | undefined,
  ): ProcessingOptions | undefined {
    const photo = this.find(id)
    if (!photo) return undefined
    if (photo.assetKind === 'derived') {
      if (!data?.metadata.mergeMaster) throw new Error('The merged working source is unavailable.')
      // A validated master has no original container to inspect when metadata versions change.
      return data
    }
    return data?.metadata.version === PROCESSING_METADATA_VERSION ? data : undefined
  }

  private async exportSource(
    id: string,
    frozenSettings?: EditSettings,
    frozenRevision?: number,
  ): Promise<ExportSource> {
    const current = await this.processingOptions(id)
    if (frozenSettings) await this.retouchAssets.ensure(id, frozenSettings.retouch)
    const processing = frozenSettings
      ? this.readProcessing(id, frozenSettings, frozenRevision)!
      : current
    const photo = this.find(id)
    if (!photo) throw new Error('This photograph is unavailable.')
    const path = this.sourcePath(photo)
    const info = await lstat(path)
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('The photo source is unavailable.')
    return {
      photo,
      path,
      identity: identity(info),
      processing,
      hdr: !!(processing.metadata.hdrEligible || processing.metadata.mergeMaster),
    }
  }

  private async prepareProcessingAssets(
    id: string,
    options: ProcessingOptions,
    signal: AbortSignal,
  ) {
    if (options.retouch?.length)
      await this.retouchAssets.ensure(id, this.readEdits(id).settings.retouch)
    signal.throwIfAborted()
    return options
  }

  private async processingOptions(
    id: string,
    signal = new AbortController().signal,
  ): Promise<ProcessingOptions> {
    signal.throwIfAborted()
    this.assertRecovered(true)
    if (typeof id !== 'string' || !hashPattern.test(id) || this.closed || !this.find(id))
      throw new Error('This photo is unavailable.')
    // Cached catalog reads need no original-file access or foreground admission.
    const existing = this.readProcessing(id)
    const cached = this.reusableProcessing(id, existing)
    if (cached) return this.prepareProcessingAssets(id, cached, signal)
    return this.scheduler.run('interactive', () => this.loadProcessingOptions(id, signal), signal)
  }
  private async loadProcessingOptions(
    id: string,
    signal = new AbortController().signal,
  ): Promise<ProcessingOptions> {
    this.assertRecovered()
    if (typeof id !== 'string' || !hashPattern.test(id) || this.closed || !this.find(id))
      throw new Error('This photo is unavailable.')
    const existing = this.readProcessing(id)
    const cached = this.reusableProcessing(id, existing)
    if (cached) return this.prepareProcessingAssets(id, cached, signal)
    const work = this.metadataTail.then(async () => {
      signal.throwIfAborted()
      const existing = this.readProcessing(id)
      const cached = this.reusableProcessing(id, existing)
      if (cached) return this.prepareProcessingAssets(id, cached, signal)
      const photo = this.find(id)
      if (!photo || this.closed) throw new Error('This photo is unavailable.')
      const path = this.sourcePath(photo)
      const metadata = await this.metadataProcessor.inspect(path, signal)
      signal.throwIfAborted()
      if (this.closed || !this.find(id)) throw new Error('This photo is unavailable.')
      const data: ProcessingOptions = {
        metadata,
        settings: existing?.settings ?? { ...automaticLensSettings },
        revision: existing?.revision ?? 0,
      }
      await this.scheduler.mutate(async () => {
        this.assertRecovered()
        if (!this.find(id)) throw new Error('This photo is unavailable.')
        await this.write({
          operation: 'processing.publish',
          payload: {
            id,
            data,
            createdAt: new Date().toISOString(),
          },
        })
        this.changed(undefined, true)
      }, signal)
      return this.prepareProcessingAssets(id, this.readProcessing(id)!, signal)
    })
    this.metadataTail = work.catch(() => undefined)
    return work
  }

  async getLensSettings(id: string): Promise<LensState> {
    const data = await this.processingOptions(id)
    return {
      photoId: id,
      revision: data.revision,
      settings: data.settings,
      profile: data.metadata.lensProfile,
      fixed: !!data.metadata.mergeMaster,
    }
  }

  private readEdits(id: string): EditHistory {
    const row = this.db.prepare('SELECT data FROM edits WHERE id = ?').get(id) as
      { data: string } | undefined
    if (row) {
      const history = JSON.parse(row.data) as EditHistory
      if (
        history.settings.version !== SETTINGS_VERSION ||
        history.snapshots.some((snapshot) => snapshot.settings.version !== SETTINGS_VERSION)
      )
        throw new Error('These edits require a newer version of Irodori.')
      return history
    }
    throw new Error('This photo has no confirmed edit history.')
  }

  async getEditHistory(id: string): Promise<EditHistory> {
    this.assertRecovered(true)
    if (typeof id !== 'string' || !hashPattern.test(id) || this.closed || !this.find(id))
      throw new Error('This photo is unavailable.')
    // History and revision checks need metadata, not decoded bases, Depth
    // words or retouch buffers. Only a stale record needs source inspection.
    if (!this.reusableProcessing(id, this.processingRecord(id))) await this.processingOptions(id)
    if (this.closed || !this.find(id)) throw new Error('This photo is unavailable.')
    return this.readEdits(id)
  }

  private checkpointAvailable(photoId: string) {
    validateCheckpointPhotoId(photoId)
    this.assertRecovered(true)
    if (this.closed || this.checkpointRemovals.has(photoId) || !this.find(photoId))
      throw new Error('This photograph is unavailable for saved versions.')
  }

  private checkpointProcessingAvailable(photoId: string, settings: EditSettings) {
    const row = this.db
      .prepare('SELECT processing_identity FROM photos WHERE id = ?')
      .get(photoId) as { processing_identity: string } | undefined
    if (!row || row.processing_identity !== settings.processing)
      throw new Error(
        'The saved version uses an earlier source processing identity. Its settings were preserved; choose a version matching the current source.',
      )
  }

  async listEditCheckpoints(photoId: string, query?: EditCheckpointQuery) {
    this.checkpointAvailable(photoId)
    return this.checkpointStore.list(photoId, query)
  }

  async getEditCheckpoint(photoId: string, checkpointId: string) {
    this.checkpointAvailable(photoId)
    return this.checkpointStore.get(photoId, checkpointId)
  }

  createEditCheckpoint(request: CreateEditCheckpointRequest) {
    request = structuredClone(request)
    return this.admission.run(async () => {
      if (!exactCheckpointFields(request, ['photoId', 'name', 'expectedRevision']))
        throw new Error('Invalid new saved version request.')
      validateCheckpointRevision(request.expectedRevision, 0)
      const name = editCheckpointName(request.name)
      this.checkpointAvailable(request.photoId)
      await this.flushEditorEdits({ kind: 'photos', photoIds: [request.photoId] })
      await this.processingOptions(request.photoId)
      const checkpoint = await this.scheduler.mutate(() => {
        this.checkpointAvailable(request.photoId)
        return this.write({
          operation: 'checkpoint.create',
          payload: {
            ...request,
            name,
            id: randomUUID(),
            createdAt: new Date().toISOString(),
          },
        })
      })
      if (!this.closed) this.emit({ editCheckpointsChanged: { photoId: request.photoId } })
      return checkpoint
    })
  }

  renameEditCheckpoint(request: RenameEditCheckpointRequest) {
    request = structuredClone(request)
    return this.admission.run(async () => {
      if (
        !exactCheckpointFields(request, [
          'photoId',
          'checkpointId',
          'expectedCheckpointRevision',
          'name',
        ])
      )
        throw new Error('Invalid saved version rename.')
      const name = editCheckpointName(request.name)
      const checkpoint = await this.scheduler.mutate(() => {
        this.checkpointAvailable(request.photoId)
        return this.write({
          operation: 'checkpoint.rename',
          payload: {
            ...request,
            name,
            updatedAt: new Date().toISOString(),
          },
        })
      })
      if (!this.closed) this.emit({ editCheckpointsChanged: { photoId: request.photoId } })
      return checkpoint
    })
  }

  deleteEditCheckpoint(request: EditCheckpointRevisionRequest) {
    request = structuredClone(request)
    return this.admission.run(async () => {
      if (
        !exactCheckpointFields(request, ['photoId', 'checkpointId', 'expectedCheckpointRevision'])
      )
        throw new Error('Invalid saved version deletion.')
      await this.scheduler.mutate(() => {
        this.checkpointAvailable(request.photoId)
        return this.write({ operation: 'checkpoint.delete', payload: request })
      })
      if (!this.closed) this.emit({ editCheckpointsChanged: { photoId: request.photoId } })
    })
  }

  restoreEditCheckpoint(request: RestoreEditCheckpointRequest): Promise<EditState> {
    request = structuredClone(request)
    return this.admission.run(async () => {
      if (
        !exactCheckpointFields(request, [
          'photoId',
          'checkpointId',
          'expectedCheckpointRevision',
          'expectedRevision',
        ])
      )
        throw new Error('Invalid saved version restoration.')
      validateCheckpointRevision(request.expectedRevision, 0)
      this.checkpointAvailable(request.photoId)
      await this.flushEditorEdits({ kind: 'photos', photoIds: [request.photoId] })
      await this.processingOptions(request.photoId)
      const checkpoint = this.checkpointStore.expected(request)
      this.checkpointProcessingAvailable(request.photoId, checkpoint.settings)
      const history = this.readEdits(request.photoId)
      if (history.revision !== request.expectedRevision)
        throw new Error('Edit conflict: reload the confirmed settings and try again.')
      const settings = structuredClone(checkpoint.settings)
      const unchanged = JSON.stringify(settings) === JSON.stringify(history.settings)
      if (!unchanged) {
        await this.prepareWorkingSizeEdit(
          request.photoId,
          request.expectedRevision,
          history.settings,
          settings,
        )
        if (
          !isUpscaled(settings.upscaling) &&
          (JSON.stringify(settings.crop) !== JSON.stringify(history.settings.crop) ||
            JSON.stringify(settings.lens) !== JSON.stringify(history.settings.lens))
        )
          await this.fullPreviews.validateCropEdit(
            request.photoId,
            request.expectedRevision,
            settings.crop,
            settings.lens,
          )
        const resolved = this.resolvedMasks(request.photoId, settings.maskStack)
        if (JSON.stringify(settings.maskStack) !== JSON.stringify(history.settings.maskStack))
          await this.fullPreviews.validateMaskEdit(
            request.photoId,
            request.expectedRevision,
            resolved,
            { crop: settings.crop, lens: settings.lens, upscaling: settings.upscaling },
          )
        history.settings = settings
        history.snapshots = history.snapshots.slice(0, history.cursor + 1)
        history.snapshots.push({ settings, createdAt: new Date().toISOString() })
        history.cursor++
      }
      return this.scheduler.run('interactive', () =>
        this.scheduler.mutate(async () => {
          this.checkpointAvailable(request.photoId)
          this.checkpointStore.expected(request)
          if (unchanged) {
            const current = this.readEdits(request.photoId)
            if (current.revision !== request.expectedRevision)
              throw new Error('Edit conflict: reload the confirmed settings and try again.')
            return this.editState(current)
          }
          return this.publishEdit(
            history,
            request.expectedRevision,
            undefined,
            undefined,
            undefined,
            request,
          )
        }),
      )
    })
  }

  private comparisonFileIdentity(source: ExportSource) {
    return createHash('sha256')
      .update(
        JSON.stringify({
          photoId: source.photo.id,
          file: source.identity,
          metadata: source.processing.metadata,
          workingAsset: source.processing.workingAsset,
        }),
      )
      .digest('hex')
  }

  async resolveEditComparisonSources(
    photoId: string,
    sources: readonly [EditComparisonSource, EditComparisonSource],
  ): Promise<[FrozenEditComparisonSource, FrozenEditComparisonSource]> {
    this.checkpointAvailable(photoId)
    if (!Array.isArray(sources) || sources.length !== 2)
      throw new Error('Choose two explicit comparison sources.')
    sources.forEach(validateEditComparisonSource)
    const source = await this.exportSource(photoId)
    const history = this.readEdits(photoId),
      sourceIdentity = this.comparisonFileIdentity(source)
    const frozen = sources.map((reference) => {
      const checkpoint =
        reference.kind === 'checkpoint'
          ? this.checkpointStore.expected({ photoId, ...reference })
          : undefined
      if (reference.kind === 'current' && history.revision !== reference.expectedRevision)
        throw new Error('The Current comparison revision changed. Refresh the sources.')
      const settings = structuredClone(checkpoint?.settings ?? history.settings)
      this.checkpointProcessingAvailable(photoId, settings)
      this.resolvedMasks(photoId, settings.maskStack)
      return {
        photoId,
        source: structuredClone(reference),
        settings,
        capturedFromRevision: checkpoint?.capturedFromRevision ?? history.revision,
        label: checkpoint?.name ?? 'Current',
        sourceIdentity,
        identity: createHash('sha256')
          .update(JSON.stringify({ photoId, reference, settings, sourceIdentity }))
          .digest('hex'),
      }
    }) as [FrozenEditComparisonSource, FrozenEditComparisonSource]
    await this.assertEditComparisonSources(frozen)
    return frozen
  }

  async assertEditComparisonSources(sources: readonly FrozenEditComparisonSource[]): Promise<void> {
    const observed = new Map<FrozenEditComparisonSource, ExportSource>()
    for (const frozen of sources) {
      this.checkpointAvailable(frozen.photoId)
      this.checkpointProcessingAvailable(frozen.photoId, frozen.settings)
      const source = await this.exportSource(
        frozen.photoId,
        frozen.settings,
        frozen.capturedFromRevision,
      )
      if (this.comparisonFileIdentity(source) !== frozen.sourceIdentity)
        throw new Error('The managed comparison source changed. Refresh the sources.')
      observed.set(frozen, source)
    }
    // No asynchronous work follows the final catalog checks for either member.
    for (const frozen of sources) {
      this.checkpointAvailable(frozen.photoId)
      this.checkpointProcessingAvailable(frozen.photoId, frozen.settings)
      const processing = this.readProcessing(
        frozen.photoId,
        frozen.settings,
        frozen.capturedFromRevision,
      )
      if (
        !processing ||
        this.comparisonFileIdentity({ ...observed.get(frozen)!, processing }) !==
          frozen.sourceIdentity
      )
        throw new Error('The managed comparison source metadata changed. Refresh the sources.')
      const reference = frozen.source
      if (reference.kind === 'checkpoint') {
        const checkpoint = this.checkpointStore.expected({ photoId: frozen.photoId, ...reference })
        if (JSON.stringify(checkpoint.settings) !== JSON.stringify(frozen.settings))
          throw new Error('The saved comparison version changed. Refresh the sources.')
      } else if (this.readEdits(frozen.photoId).revision !== reference.expectedRevision)
        throw new Error('The Current comparison revision changed. Refresh the sources.')
    }
  }

  async frozenEditComparisonSource(frozen: FrozenEditComparisonSource): Promise<ExportSource> {
    await this.assertEditComparisonSources([frozen])
    const source = await this.exportSource(
      frozen.photoId,
      frozen.settings,
      frozen.capturedFromRevision,
    )
    if (this.comparisonFileIdentity(source) !== frozen.sourceIdentity)
      throw new Error('The managed comparison source changed. Refresh the sources.')
    return source
  }

  displayTarget?: () => DisplayTarget
  cropAdmission?: (signal: AbortSignal) => Promise<import('../shared/crop-resources').CropAdmission>
  flushEditorEdits: (scope: EditFlushScope) => Promise<void> = async () => {}
  getPhotoStatistics(id: string, expectedRevision: number): Promise<PhotoStatistics>
  getPhotoStatistics(
    id: string,
    expectedRevision: number,
    request: HdrAnalysisRequest,
  ): Promise<HdrPhotoStatistics>
  getPhotoStatistics(
    id: string,
    expectedRevision: number,
    request?: HdrAnalysisRequest,
  ): Promise<PhotoStatistics | HdrPhotoStatistics>
  async getPhotoStatistics(
    id: string,
    expectedRevision: number,
    request?: HdrAnalysisRequest,
  ): Promise<PhotoStatistics | HdrPhotoStatistics> {
    if (request === undefined) return this.fullPreviews.statistics(id, expectedRevision)
    return this.withHdrTarget(id, request, (target) =>
      this.fullPreviews.hdrStatistics(id, expectedRevision, request.domain, target),
    )
  }

  async proposeWhiteBalance(
    id: string,
    expectedRevision: number,
    sample: WhiteBalanceSample,
  ): Promise<PhotoWhiteBalanceProposal> {
    validateWhiteBalanceSample(sample)
    const snapshot = { ...sample }
    const state = await this.getEdits(id)
    if (!Number.isSafeInteger(expectedRevision) || state.revision !== expectedRevision)
      throw new Error('White-balance sample revision conflict. Reload the confirmed settings.')
    if (!state.whiteBalanceProfile || state.referenceWhiteBalance || authoredGainMap(state))
      throw new Error(
        'Neutral white-balance picking requires a supported single RAW capture with verified source limits.',
      )
    return this.fullPreviews.proposeWhiteBalance(id, expectedRevision, snapshot)
  }

  getCropContext(id: string, expectedRevision: number) {
    return this.fullPreviews.getCropContext(id, expectedRevision)
  }

  sampleCurveTone(
    id: string,
    expectedRevision: number,
    sample: import('../shared/curve-tone').CurveToneRequest,
  ) {
    return this.fullPreviews.sampleCurveTone(id, expectedRevision, sample)
  }

  getPhotoPixel(
    id: string,
    expectedRevision: number,
    x: number,
    y: number,
    request: HdrAnalysisRequest,
  ): Promise<HdrPhotoPixel> {
    return this.withHdrTarget(id, request, (target) =>
      this.fullPreviews.hdrPixel(id, expectedRevision, x, y, request.domain, target),
    )
  }

  private async withHdrTarget<T>(
    id: string,
    request: HdrAnalysisRequest,
    work: (target: DisplayTarget) => Promise<T>,
  ): Promise<T> {
    if (
      !request ||
      !['working-hdr', 'content-hdr', 'output'].includes(request.domain) ||
      Object.keys(request).some((key) => !['domain', 'target', 'targetGeneration'].includes(key)) ||
      (request.target !== undefined && !['sdr', 'current'].includes(request.target)) ||
      (request.targetGeneration !== undefined &&
        (!Number.isSafeInteger(request.targetGeneration) || request.targetGeneration < 0))
    )
      throw new Error('Invalid HDR analysis request.')
    const current =
      request.domain !== 'working-hdr' &&
      (request.target === 'current' || (request.domain === 'output' && request.target !== 'sdr'))
    let target = current ? this.displayTarget?.() : SDR_TARGET
    if (!target || (current && request.targetGeneration !== target.generation))
      throw new Error('Display target generation conflict.')
    if (
      current &&
      target.presentation?.photoId === id &&
      target.presentation.stage === 'presented' &&
      target.presentation.backend === 'canvas2d-hdr-sdr'
    )
      target = { ...target, mode: 'sdr', colorSpace: 'srgb', peak: 1 }
    const result = await work(target)
    if (
      current &&
      (this.displayTarget?.().generation !== target.generation ||
        this.displayTarget?.().presentation?.backend !== target.presentation?.backend)
    )
      throw new Error('Display target generation conflict.')
    return result
  }

  objectSelections!: ObjectSelectionService
  maskEdges!: MaskEdgeService
  maskRanges!: MaskRangeService

  async getEdits(id: string): Promise<EditState> {
    return this.editState(await this.getEditHistory(id))
  }

  async getEditRecipe(id: string) {
    const { photoId, revision, settings } = await this.getEditHistory(id)
    const metadata = this.processingRecord(photoId)?.metadata
    return {
      photoId,
      revision,
      settings,
      heic: metadata?.heic,
      hdrJpeg: metadata?.hdrJpeg,
      whiteBalanceProfile: metadata?.whiteBalance,
    }
  }

  maskContent(photoId: string, stack: readonly MaskDescriptor[]): MaskStrokeChunk[] {
    return new MaskContentStore(this.db).content(photoId, stack)
  }
  maskBases(photoId: string, stack: readonly MaskDescriptor[]): MaskBaseContent[] {
    return new MaskContentStore(this.db).bases(photoId, stack)
  }
  resolvedMasks(photoId: string, stack: readonly MaskDescriptor[]) {
    return new MaskContentStore(this.db).snapshot(photoId, stack).resolved
  }

  private editState(history: EditHistory): EditState {
    const { photoId, revision, settings, canUndo, canRedo } = history
    const metadata = this.processingRecord(photoId)?.metadata
    const { chunks, bases } = new MaskContentStore(this.db).snapshot(photoId, settings.maskStack)
    return {
      photoId,
      revision,
      settings,
      canUndo,
      canRedo,
      maskContent: chunks,
      maskBases: bases,
      hdrEligible: metadata?.hdrEligible,
      heic: metadata?.heic,
      hdrJpeg: metadata?.hdrJpeg,
      whiteBalanceProfile: metadata?.whiteBalance,
      referenceWhiteBalance: !!metadata?.mergeMaster,
    }
  }

  private async publishEdit(
    history: EditHistory,
    expectedRevision: number,
    change?: { application?: ApplicationCommit; fit?: FitEditIntent },
    maskChunks?: MaskStrokeChunk[],
    maskBases?: MaskBaseContent[],
    checkpointRestore?: EditCheckpointRevisionRequest,
    retouchAsset?: RetouchAsset,
    depthBase?: Uint8Array,
  ): Promise<EditState> {
    const application = change?.application
    const write = () => {
      this.assertRecovered()
      return this.write({
        operation: 'edits.commit',
        payload: {
          history,
          expectedRevision,
          application,
          maskChunks,
          maskBases,
          checkpointRestore,
          retouchAsset,
          depthBase,
        },
      })
    }
    // Batch applications already retain per-photo outcomes in Background tasks.
    const confirmed = application
      ? await write()
      : await this.editSaves.observe(history.photoId, write)
    this.retouch?.invalidate(confirmed.history.photoId)
    if (!this.closed) {
      const { photoId, revision, settings } = confirmed.history
      this.fullPreviews.settingsChanged(
        photoId,
        change?.fit
          ? {
              revision,
              exposureEv: settings.exposureEv,
              whiteBalance: settings.whiteBalance,
              intent: change.fit,
            }
          : undefined,
      )
      if (process.platform === 'darwin' && settings.processing === 'hdr-v1')
        this.fullPreviews.queueSavedFit(photoId, revision, () => {
          const photo = this.find(photoId)
          if (!photo || photo.previewSource === 'image') return
          const metadata = this.processingRecord(photoId)?.metadata
          if (!metadata?.hdrEligible || authoredGainMap(metadata)) return
          return editedRecipe(photo, {
            photoId,
            settings,
            whiteBalanceProfile: metadata.whiteBalance,
          })
        })
    }
    if (!this.closed)
      this.emit({
        editsChanged: {
          photoId: confirmed.history.photoId,
          revision: confirmed.history.revision,
          ...(isLiveAgentCall() && { followAgent: true }),
        },
        lensChanged: confirmed.lensChanged
          ? { photoId: confirmed.history.photoId, revision: confirmed.history.revision }
          : undefined,
        geometryChanged: confirmed.geometryChanged
          ? { photoId: confirmed.history.photoId, revision: confirmed.history.revision }
          : undefined,
        sourceChanged: confirmed.sourceChanged
          ? {
              photoId: confirmed.history.photoId,
              revision: confirmed.history.revision,
              ...(confirmed.rasterOverlayOnly && { rasterOverlayOnly: true as const }),
            }
          : undefined,
      })
    return this.editState(confirmed.history)
  }

  async installRetouch(
    provider: Pick<CodexRetouchProvider, 'generate'> &
      Partial<Pick<CodexRetouchProvider, 'refine'>>,
    qualified: boolean,
    progress: (event: RetouchProgress) => void,
    announce: (event: RetouchProposal) => void,
  ) {
    const service = new RetouchService(
      join(this.root, 'retouch'),
      {
        assets: this.retouchAssets,
        edits: (id) => this.getEdits(id),
        source: (id) => this.exportSource(id),
        geometry: (id, revision) => this.getMaskContext(id, revision),
        mask: (id, maskId, state) => {
          const mask = this.resolvedMasks(id, state.settings.maskStack).find(
            (item) => item.id === maskId,
          )
          if (!mask) throw new Error('The adjustment mask is unavailable.')
          return mask
        },
        object: (id, revision, proposal) =>
          this.objectSelections.copyForRetouch(id, revision, proposal),
        coverage: (mask, context, signal) => this.maskEdges.prepareProposal(mask, context, signal),
        acquire: (id, revision, token, signal, repairs) =>
          this.fullPreviews.acquireRetouchSource(id, revision, token, signal, repairs),
        preview: (id, revision, token, repairs, signal) =>
          this.fullPreviews.requestRetouch(id, revision, token, repairs, signal),
        release: (token) => this.fullPreviews.release(token),
        commit: (id, revision, repairs, asset, signal) =>
          this.commitRetouch(id, revision, repairs, asset, signal),
      },
      provider,
      qualified,
      progress,
      announce,
    )
    await service.open()
    this.retouch = service
  }

  async inspectRetouchDraft(
    id: string,
    revision: number,
    repairs: RetouchRenderRepair[],
    bounds: RetouchBounds,
    region: InspectionBounds | undefined,
    signal: AbortSignal,
  ) {
    const validate = async () => {
      signal.throwIfAborted()
      if ((await this.getEdits(id)).revision !== revision)
        throw new Error('Retouch revision changed. Prepare the repair again.')
      signal.throwIfAborted()
    }
    await validate()
    const source = await this.exportSource(id)
    if (source.processing.revision !== revision)
      throw new Error('Retouch revision changed. Prepare the repair again.')
    return inspectConsoleRetouch(
      this.agentPreviews,
      source,
      repairs,
      bounds,
      region,
      signal,
      validate,
    )
  }

  private commitDepth(
    id: string,
    revision: number,
    edit: DepthEdit,
    pixels: Uint8Array,
    signal: AbortSignal,
  ) {
    return this.admission.run(() =>
      this.scheduler.run(
        'interactive',
        () =>
          this.scheduler.mutate(async () => {
            signal.throwIfAborted()
            const history = this.readEdits(id)
            if (history.revision !== revision)
              throw new Error('Depth Blur revision changed. Reopen the map.')
            if (JSON.stringify(history.settings.depthBlur) === JSON.stringify(edit))
              return this.editState(history)
            history.settings = { ...history.settings, depthBlur: edit }
            history.snapshots = history.snapshots.slice(0, history.cursor + 1)
            history.snapshots.push({
              settings: history.settings,
              createdAt: new Date().toISOString(),
            })
            history.cursor++
            return this.publishEdit(
              history,
              revision,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              pixels,
            )
          }, signal),
        signal,
      ),
    )
  }

  private commitRetouch(
    id: string,
    revision: number,
    repairs: RetouchRepair[],
    asset?: RetouchAsset,
    signal?: AbortSignal,
  ) {
    validateRetouchStack(repairs)
    return this.admission.run(() =>
      this.scheduler.run(
        'interactive',
        () =>
          this.scheduler.mutate(async () => {
            signal?.throwIfAborted()
            if (this.closed || !this.find(id)) throw new Error('This photograph is unavailable.')
            const history = this.readEdits(id)
            if (history.revision !== revision) throw new Error('Retouch revision changed.')
            history.settings = { ...history.settings, retouch: repairs }
            history.snapshots = history.snapshots.slice(0, history.cursor + 1)
            history.snapshots.push({
              settings: history.settings,
              createdAt: new Date().toISOString(),
            })
            history.cursor++
            return this.publishEdit(
              history,
              revision,
              undefined,
              undefined,
              undefined,
              undefined,
              asset,
            )
          }, signal),
        signal,
      ),
    )
  }

  getEditCapabilities() {
    return structuredClone(editCapabilities)
  }

  getEditClipboard() {
    return this.editTransfers.getClipboard()
  }
  listPresets(query?: PresetQuery) {
    return this.presets.store.list(query)
  }
  getPreset(id: string) {
    return this.presets.store.get(id)
  }
  createPreset(request: CreatePresetRequest) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return this.admission.run(() => this.presets.create(request))
  }
  updatePreset(request: UpdatePresetRequest) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return this.admission.run(() => this.presets.update(request))
  }
  deletePreset(request: PresetRevisionRequest) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return this.admission.run(() => this.presets.delete(request))
  }
  preparePresetApplication(request: PresetApplicationRequest) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return this.admission.run(() => {
      if (!exactPresetFields(request, ['presetId', 'expectedPresetRevision', 'photoIds']))
        throw new Error('Invalid preset application request.')
      validatePresetRevision(request.expectedPresetRevision)
      const preset = this.getPreset(request.presetId)
      if (preset.revision !== request.expectedPresetRevision)
        throw new Error('Preset revision conflict. Refresh the preset before trying again.')
      return this.editTransfers.preparePreset(preset, request.photoIds)
    })
  }
  startPresetApplication(id: string) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return this.admission.run(() => this.editTransfers.start(id, 'preset'))
  }
  copyEdits(id: string) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return this.admission.run(() => this.editTransfers.copy(id))
  }
  preparePasteEdits(request: import('../shared/edit-transfer').PasteEditsRequest) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return this.admission.run(() => this.editTransfers.prepare(request))
  }
  startPasteEdits(id: string) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return this.admission.run(() => this.editTransfers.start(id))
  }

  getMaskContext(id: string, expectedRevision: number) {
    return this.fullPreviews.getMaskContext(id, expectedRevision)
  }

  getEditingGuidance(request: unknown) {
    return getEditingGuidance(request)
  }

  getPhotoPresentationContext(request: AgentPresentationRequest) {
    return readAgentPresentationContext(request, {
      currentRevision: async (id) => (await this.getEdits(id)).revision,
      readDisplayTarget: () => this.displayTarget?.(),
      readPreviewDiagnostics: () => this.fullPreviews.getDiagnostics(),
      inspectionHdr: inspectionHdrCapability,
    })
  }

  getPhotoDiagnostics(
    request: PhotoDiagnosticsRequest,
    signal: AbortSignal,
    imageMode: 'composite' | 'overlay' = 'composite',
  ) {
    return this.admission.run(() => this.photoDiagnostics.get(request, signal, imageMode))
  }

  getMaskPreview(request: MaskPreviewRequest, signal?: AbortSignal) {
    return this.admission.run(() => this.maskPreviews.get(request, signal))
  }

  sampleMaskRange(request: MaskRangeSampleRequest, signal?: AbortSignal) {
    return this.admission.run(() => this.maskRanges.sample(request, signal))
  }

  getObjectSelectionContext(id: string, expectedRevision: number) {
    return this.objectSelections.context(id, expectedRevision)
  }
  createObjectSelection(request: ObjectSelectionRequest, signal?: AbortSignal) {
    return this.admission.run(() => this.objectSelections.create(request, signal))
  }
  acceptObjectSelection(request: AcceptObjectSelection) {
    return this.admission.run(() => this.objectSelections.accept(request))
  }
  cancelObjectSelection(id: string) {
    return this.objectSelections.cancel(id)
  }
  prepareMaskCoverage(request: MaskCoverageRequest) {
    return this.admission.run(() => this.maskEdges.prepare(request))
  }
  cancelMaskCoverage(id: string, requestId?: string) {
    return this.maskEdges.cancel(id, requestId)
  }
  private async commitObjectSelection(
    request: ObjectSelectionRequest,
    base: MaskBaseContent,
    maskId: string,
  ): Promise<EditState> {
    const id = request.photoId
    const history = this.readEdits(id)
    if (history.revision !== request.expectedRevision)
      throw new Error('Edits changed. Generate the object selection again.')
    const stack = selectedMaskStack(history.settings.maskStack, request, base, maskId)
    const bases = [
      ...this.maskBases(id, history.settings.maskStack).filter(
        (existing) => existing.hash !== base.hash,
      ),
      base,
    ]
    const resolved = resolveMasks(stack, this.maskContent(id, history.settings.maskStack), bases)
    await this.fullPreviews.validateMaskEdit(id, request.expectedRevision, resolved)
    history.settings = { ...history.settings, maskStack: stack }
    history.snapshots = history.snapshots.slice(0, history.cursor + 1)
    history.snapshots.push({ settings: history.settings, createdAt: new Date().toISOString() })
    history.cursor++
    return this.scheduler.run('interactive', () =>
      this.scheduler.mutate(async () => {
        if (this.closed || !this.find(id)) throw new Error('This photograph is unavailable.')
        return this.publishEdit(history, request.expectedRevision, undefined, undefined, [base])
      }),
    )
  }

  mutateMasks(id: string, expectedRevision: number, mutation: MaskMutation): Promise<EditState> {
    validateMaskMutation(mutation)
    mutation = structuredClone(mutation)
    return this.admission.run(async () => {
      await this.processingOptions(id)
      if (this.closed || !this.find(id)) throw new Error('This photo is unavailable.')
      const history = this.readEdits(id)
      if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        history.revision !== expectedRevision
      )
        throw new Error('Edit conflict: reload the confirmed settings and try again.')
      const { stack, chunks } = prepareMaskMutation(history.settings.maskStack, mutation)
      const resolved = resolveMasks(
        stack,
        [...this.maskContent(id, history.settings.maskStack), ...chunks],
        this.maskBases(id, stack),
      )
      if (JSON.stringify(stack) === JSON.stringify(history.settings.maskStack))
        return this.editState(history)
      // Labels have no processing cost. All other edits admit the complete tree,
      // including operator/order/enabled changes without new immutable content.
      const labelsOnly = mutation.operations.every(
        (op) =>
          (op.kind === 'update' || op.kind === 'component-update') &&
          Object.keys(op).every((key) => ['kind', 'id', 'componentId', 'name'].includes(key)),
      )
      // Disabling only a spatial amount must remain possible after a GPU/resource failure.
      const textureResetOnly = mutation.operations.every(
        (op) =>
          op.kind === 'update' &&
          op.texture === 0 &&
          (!op.componentId || op.componentId === op.id) &&
          Object.keys(op).every((key) => ['kind', 'id', 'componentId', 'texture'].includes(key)),
      )
      if (!labelsOnly && !textureResetOnly)
        await this.fullPreviews.validateMaskEdit(id, expectedRevision, resolved)
      history.settings = { ...history.settings, maskStack: stack }
      history.snapshots = history.snapshots.slice(0, history.cursor + 1)
      history.snapshots.push({ settings: history.settings, createdAt: new Date().toISOString() })
      history.cursor++
      return this.scheduler.run('interactive', () =>
        this.scheduler.mutate(async () => {
          if (!this.find(id)) throw new Error('This photo is unavailable.')
          return this.publishEdit(history, expectedRevision, undefined, chunks)
        }),
      )
    })
  }

  private upscaleRequests = new Map<string, { photoId: string; controller: AbortController }>()

  cancelUpscaling(photoId: string, token: string): void {
    const request = this.upscaleRequests.get(token)
    if (request?.photoId === photoId) request.controller.abort(new Error('Upscaling cancelled.'))
  }

  updateEdits(
    id: string,
    patch: EditPatch,
    expectedRevision: number,
    token?: string,
    fit?: FitEditIntent,
  ): Promise<EditState> {
    if (token === undefined)
      return this.admission.run(() =>
        this.updateConfirmedEdits(id, patch, expectedRevision, undefined, undefined, fit),
      )
    if (
      typeof token !== 'string' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(token) ||
      this.upscaleRequests.has(token) ||
      (!patch?.upscaling && !patch?.crop)
    )
      throw new Error('Invalid working size preparation.')
    const controller = new AbortController()
    this.upscaleRequests.set(token, { photoId: id, controller })
    return this.admission
      .run(() =>
        this.updateConfirmedEdits(id, patch, expectedRevision, undefined, controller.signal),
      )
      .finally(() => this.upscaleRequests.delete(token))
  }

  private async prepareWorkingSizeEdit(
    id: string,
    revision: number,
    before: EditSettings,
    next: EditSettings,
    signal?: AbortSignal,
  ) {
    if (
      !isUpscaled(next.upscaling) ||
      (JSON.stringify(before.upscaling) === JSON.stringify(next.upscaling) &&
        JSON.stringify(before.crop) === JSON.stringify(next.crop) &&
        JSON.stringify(before.lens) === JSON.stringify(next.lens))
    )
      return
    signal?.throwIfAborted()
    const { native, working: size } = await this.fullPreviews.validateWorkingGeometry(
      id,
      revision,
      this.resolvedMasks(id, next.maskStack),
      next,
      signal,
    )
    if (!this.cropAdmission) throw new Error('Working image resource admission is unavailable.')
    const admission = await this.cropAdmission(signal ?? new AbortController().signal)
    requireExportAllocation(
      exportResizeGpuAllocation(native.width, native.height, size.width, size.height, 4, admission),
      'Upscaling',
    )
    const options = this.readProcessing(id, next, revision)!
    const renditions: ('hdr' | 'sdr')[] =
      options.processing === 'hdr-v1'
        ? authoredGainMap(options.metadata)
          ? ['hdr', 'sdr']
          : ['hdr']
        : ['sdr']
    for (const rendition of renditions) {
      signal?.throwIfAborted()
      const token = randomUUID()
      try {
        const preview = await this.fullPreviews.requestFrozen(
          id,
          token,
          options,
          rendition,
          undefined,
          signal,
        )
        if (preview.width !== size.width || preview.height !== size.height)
          throw new Error('Prepared working dimensions changed. Retry Upscaling.')
      } finally {
        await this.fullPreviews.release(token)
      }
    }
    signal?.throwIfAborted()
    if (this.readEdits(id).revision !== revision)
      throw new Error('Edit conflict: reload the confirmed settings and try again.')
  }

  private async updateConfirmedEdits(
    id: string,
    patch: EditPatch,
    expectedRevision: number,
    application?: ApplicationCommit,
    signal?: AbortSignal,
    fit?: FitEditIntent,
  ): Promise<EditState> {
    patch = structuredClone(patch)
    validatePatch(patch)
    if (patch.lens && this.find(id)?.assetKind === 'derived')
      throw new Error('Lens corrections are fixed in merged masters.')
    await this.processingOptions(id)
    if (this.closed || !this.find(id)) throw new Error('This photo is unavailable.')
    const data = this.readProcessing(id)!
    const history = this.readEdits(id)
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 ||
      history.revision !== expectedRevision
    )
      throw new Error('Edit conflict: reload the confirmed settings and try again.')
    for (const kind of correctionKinds)
      if (patch.lens?.[kind] !== undefined && !data.metadata.lensProfile[kind])
        throw new Error('This correction is unavailable.')
    if (patch.whiteBalance?.mode === 'custom')
      whiteBalanceMatrix(patch.whiteBalance, data.metadata.whiteBalance)
    const settings = mergeEditPatch(history.settings, patch)
    if (JSON.stringify(settings) === JSON.stringify(history.settings)) {
      if (application)
        await this.scheduler.mutate(() =>
          this.write({
            operation: 'edit-application.result',
            payload: {
              commit: application,
              result: { outcome: 'unchanged', resultingRevision: history.revision },
            },
          }),
        )
      return this.editState(history)
    }
    await this.prepareWorkingSizeEdit(id, expectedRevision, history.settings, settings, signal)
    if (
      !isUpscaled(settings.upscaling) &&
      (patch.crop ||
        (patch.lens && (settings.crop.aspectRatio !== null || !isUncropped(settings.crop))))
    )
      await this.fullPreviews.validateCropEdit(id, expectedRevision, settings.crop, settings.lens)
    history.settings = settings
    history.snapshots = history.snapshots.slice(0, history.cursor + 1)
    history.snapshots.push({ settings, createdAt: new Date().toISOString() })
    history.cursor++
    return this.scheduler.run('interactive', () =>
      this.scheduler.mutate(async () => {
        signal?.throwIfAborted()
        if (!this.find(id)) throw new Error('This photo is unavailable.')
        const pointOnly =
          !application &&
          Object.keys(patch).every((key) => key === 'exposureEv' || key === 'whiteBalance')
        return this.publishEdit(history, expectedRevision, {
          application,
          fit: pointOnly ? fit : undefined,
        })
      }),
    )
  }

  async undoEdit(id: string, expectedRevision: number): Promise<EditState> {
    return this.admission.run(() => this.moveEdit(id, expectedRevision, -1))
  }
  async redoEdit(id: string, expectedRevision: number): Promise<EditState> {
    return this.admission.run(() => this.moveEdit(id, expectedRevision, 1))
  }
  private async moveEdit(
    id: string,
    expectedRevision: number,
    direction: -1 | 1,
  ): Promise<EditState> {
    await this.processingOptions(id)
    if (this.closed || !this.find(id)) throw new Error('This photo is unavailable.')
    const history = this.readEdits(id)
    const cursor = history.cursor + direction
    if (cursor < 0 || cursor >= history.snapshots.length)
      throw new Error('No edit history in that direction.')
    await this.prepareWorkingSizeEdit(
      id,
      expectedRevision,
      history.settings,
      history.snapshots[cursor].settings,
    )
    history.cursor = cursor
    history.settings = history.snapshots[cursor].settings
    return this.scheduler.run('interactive', () =>
      this.scheduler.mutate(async () => {
        if (!this.find(id)) throw new Error('This photo is unavailable.')
        return this.publishEdit(history, expectedRevision)
      }),
    )
  }

  async updateLensSettings(id: string, kind: CorrectionKind, enabled: boolean): Promise<LensState> {
    return this.admission.run(() => this.queueLensSettings(id, kind, enabled))
  }
  private async queueLensSettings(
    id: string,
    kind: CorrectionKind,
    enabled: boolean,
  ): Promise<LensState> {
    if (!correctionKinds.includes(kind) || typeof enabled !== 'boolean')
      throw new Error('Invalid lens correction setting.')
    const work = this.lensTail.then(async () => {
      const state = await this.getEdits(id)
      await this.updateEdits(id, { lens: { [kind]: enabled } }, state.revision)
      return this.getLensSettings(id)
    })
    this.lensTail = work.catch(() => undefined)
    return work
  }

  getWorkspaceState() {
    return this.workspace.read()
  }
  async getExportCapabilities() {
    const heicError = await verifyHeicCodec().then(() => undefined, errorMessage)
    const unavailable = await verifyExportEncoder().then(
      () => undefined,
      (error) => errorMessage(error),
    )
    return {
      format: 'jpeg' as const,
      formats: heicError ? (['jpeg'] as const) : (['jpeg', 'heic'] as const),
      heic: {
        codec: HEIC_CODEC_VERSION,
        hdr: 'iso-21496-1' as const,
        available: !heicError,
        reason: heicError,
      },
      hdr: 'iso-21496-1' as const,
      codec: EXPORT_CODEC_VERSION,
      rendering: EXPORT_RENDERING_VERSION,
      resize: structuredClone(exportResizeCapabilities),
      outputSharpening: structuredClone(outputSharpeningCapabilities),
      hdrAvailable: !unavailable,
      hdrUnavailableReason: unavailable,
    }
  }
  getExportPreferences() {
    return this.exports.store.publicPreferences()
  }
  requestOutputProof(request: import('../shared/export-proof').OutputProofRequest) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return this.outputProofs.request('dialog', request)
  }
  getOutputProofOverview(
    request: import('../shared/export-proof').OutputProofRequest,
    signal?: AbortSignal,
  ) {
    this.admission.assertTask()
    this.assertRecovered(true)
    return request.inspection === undefined
      ? this.outputProofs.overview(request, signal)
      : this.outputProofs.inspect(request, request.inspection, signal)
  }
  async prepareExport(ids: string[]) {
    this.admission.assertTask()
    return this.admission.run(() => this.prepareAcceptedExport(ids))
  }
  private async prepareAcceptedExport(ids: string[]) {
    this.assertRecovered(true)
    const photoIds = validateExportPhotoIds(ids)
    await this.flushEditorEdits({ kind: 'photos', photoIds })
    return this.exports.prepare(photoIds)
  }
  async startExport(request: import('../shared/export').ExportStart) {
    this.admission.assertTask()
    return this.admission.run(() => this.startAcceptedExport(request))
  }
  private async startAcceptedExport(request: import('../shared/export').ExportStart) {
    this.assertRecovered(true)
    const snapshot = structuredClone(request)
    const photoIds = this.exports.preparedPhotoIds(snapshot)
    await this.flushEditorEdits({ kind: 'photos', photoIds })
    return this.exports.start(snapshot)
  }
  saveWorkspaceState(change: WorkspaceChange) {
    if (this.closed) throw new Error('This library is closed.')
    return this.admission.run(
      () => this.write({ operation: 'workspace.save', payload: change }),
      true,
    )
  }
  getCollectionPolicy() {
    return this.collectionResources
  }
  getGallerySummary(selectedIds: string[] = [], folderId?: string) {
    return this.stacks.gallerySummary(selectedIds, undefined, folderId)
  }
  getGalleryChunk(offset: number, revision: GalleryRevision) {
    return this.stacks.galleryChunk(offset, revision)
  }

  list(offset = 0): PhotoPage {
    this.validateOffset(offset)
    const rows = this.db
      .prepare('SELECT photo FROM photos ORDER BY imported_at DESC, rowid DESC LIMIT ? OFFSET ?')
      .all(COLLECTION_CHUNK_SIZE, offset) as { photo: string }[]
    const count = this.db.prepare('SELECT COUNT(*) AS total FROM photos').get() as { total: number }
    return { photos: rows.map((row) => JSON.parse(row.photo) as Photo), total: count.total }
  }

  getBrowseSummary(query: BrowseQuery, selectedIds: string[] = []) {
    return this.browse.summary(query, selectedIds)
  }
  getPhotoActionsContext(photoId: string | null, selectedIds: string[]) {
    const context = new PhotoActionsStore(this.db).read(photoId, selectedIds)
    const recovery = this.recoveryReason()
    const organization = this.libraryOperationReason('organization') ?? recovery
    const foreground =
      this.libraryOperationReason('foreground') ?? (!this.scheduler.mutating ? recovery : undefined)
    const merge = foreground ?? this.merges.unavailableReason()
    const trash = (ids: string[]) =>
      this.libraryOperationReason('foreground', true) ??
      foreground ??
      (this.exports?.leased(ids)
        ? 'Finish or cancel the export before removing its source photographs.'
        : this.merges.leased(ids)
          ? 'Close the merge review or cancel its task before removing source photographs.'
          : undefined)
    const { photo, selection, group } = context
    const focused = photo ? [photo] : []
    const selected = selection.map((p) => p.id)
    const groupIds = group?.photos.map((p) => p.id) ?? []
    const canPaste = !!this.getEditClipboard()
    const pasteBlocker =
      recovery ??
      (this.editTransfers?.hasActive()
        ? 'Finish or cancel the current edit application first.'
        : undefined)
    context.availability = {
      'photo-copy-edits': actionAvailability(!!photo, recovery),
      'photo-paste-edits': actionAvailability(
        !!photo && canPaste,
        pasteBlocker ?? sourceBlocker(focused, true),
      ),
      'selection-paste-edits': actionAvailability(
        selection.length > 0 && canPaste,
        pasteBlocker ?? sourceBlocker(selection, true),
      ),
      'photo-export': actionAvailability(!!photo, recovery ?? sourceBlocker(focused)),
      'selection-export': actionAvailability(
        selection.length > 0,
        recovery ?? sourceBlocker(selection),
      ),
      'photo-cover': actionAvailability(!!group && photo?.id !== group.stack.coverId, organization),
      'photo-remove': actionAvailability(!!group, organization),
      'selection-hdr': actionAvailability(
        originalMergeApplicable(selection),
        merge ?? sourceBlocker(selection),
      ),
      'selection-noise': actionAvailability(
        originalMergeApplicable(selection),
        merge ?? sourceBlocker(selection),
      ),
      'selection-group': actionAvailability(
        selection.length >= 2 && selection.every((p) => !p.groupId),
        organization,
      ),
      'group-select': actionAvailability(!!group && !context.equivalent.groupSelection),
      'group-hdr': actionAvailability(
        originalMergeApplicable(group?.originals ?? []),
        merge ?? sourceBlocker(group?.originals ?? []),
      ),
      'group-noise': actionAvailability(
        originalMergeApplicable(group?.originals ?? []),
        merge ?? sourceBlocker(group?.originals ?? []),
      ),
      'group-ungroup': actionAvailability(!!group, organization),
      'library-scan': actionAvailability(context.originalArwCount >= 2, organization),
      'photo-trash': actionAvailability(!!photo, trash(photo ? [photo.id] : [])),
      'selection-trash': actionAvailability(selection.length > 0, trash(selected)),
      'group-trash': actionAvailability(!!group, trash(groupIds)),
    }
    return context
  }
  getBrowseChunk(query: BrowseQuery, offset = 0, expectedRevision?: number) {
    return this.browse.chunk(query, offset, expectedRevision)
  }
  locateBrowsePhoto(query: BrowseQuery, id: string, expectedRevision?: number) {
    return this.browse.locate(query, id, expectedRevision)
  }
  getBrowseRange(query: BrowseQuery, fromId: string, toId: string) {
    return this.browse.range(query, fromId, toId)
  }
  getBrowseSection(query: BrowseQuery, key: string) {
    return this.browse.section(query, key)
  }

  listStacks() {
    return this.stacks.overview()
  }
  getPhotoStack(id: string) {
    return this.stacks.forPhoto(id)
  }
  getStackMembers(id: string, offset = 0) {
    return this.stacks.members(id, offset)
  }
  getStackSnapshot(id: string, revision: number) {
    return this.stacks.snapshot(id, revision)
  }
  listGallery(offset = 0, selectedIds: string[] = []) {
    return this.stacks.gallery(offset, selectedIds)
  }
  locateGalleryPhoto(
    id: string,
    direction: -1 | 0 | 1 = 0,
    revision?: GalleryRevision,
    folderId = revision?.folderId,
  ) {
    if (typeof id !== 'string' || !hashPattern.test(id) || ![-1, 0, 1].includes(direction))
      throw new Error('Invalid photo navigation.')
    if (!this.find(id)) return null
    return this.stacks.locate(id, direction, revision, folderId)
  }
  getGalleryRange(from: string, to: string, folderId?: string) {
    return this.stacks.range(from, to, folderId)
  }
  private mutateStack<T>(work: () => Promise<T>): Promise<T> {
    this.admission.assertTask()
    return this.admission.run(() => this.mutateAcceptedStack(work))
  }
  private async mutateAcceptedStack<T>(work: () => Promise<T>): Promise<T> {
    const reason = this.libraryOperationReason('organization')
    if (reason) throw new Error(reason)
    this.assertRecovered()
    return this.scheduler.run('operation', () =>
      this.scheduler.mutate(async () => {
        const current = this.libraryOperationReason('organization')
        if (current) throw new Error(current)
        this.assertRecovered()
        const result = await work()
        this.changed(undefined, true)
        return result
      }),
    )
  }
  groupPhotos(ids: string[], coverId: string, revision: number) {
    return this.mutateStack(() =>
      this.write({ operation: 'stack.group', payload: { ids, coverId, revision } }),
    )
  }
  ungroupStack(id: string, revision: number) {
    return this.mutateStack(() =>
      this.write({ operation: 'stack.ungroup', payload: { id, revision } }),
    )
  }
  removeFromStack(id: string, revision: number) {
    return this.mutateStack(() =>
      this.write({ operation: 'stack.remove', payload: { photoId: id, revision } }),
    )
  }
  setStackCover(id: string, photoId: string, revision: number) {
    return this.mutateStack(() =>
      this.write({ operation: 'stack.cover', payload: { id, photoId, revision } }),
    )
  }
  async setStackExpanded(id: string, expanded: boolean, revision: number) {
    return this.admission.run(() => this.expandAcceptedStack(id, expanded, revision))
  }
  private async expandAcceptedStack(id: string, expanded: boolean, revision: number) {
    // Expansion is safe while a task imports or inspects originals; membership stays fixed.
    if (this.closed) throw new Error('This library is closed.')
    this.assertRecovered()
    const result = await this.write({
      operation: 'stack.expanded',
      payload: { id, expanded, revision },
    })
    this.changed(undefined, true)
    return result
  }

  groupCaptureSequences(): string {
    this.admission.assertTask()
    const reason = this.libraryOperationReason('organization')
    if (reason) throw new Error(reason)
    this.assertRecovered()
    const photos = (
      this.db
        .prepare(
          "SELECT photo FROM photos WHERE COALESCE(json_extract(photo, '$.assetKind'), 'original') != 'derived' ORDER BY imported_at, rowid",
        )
        .all() as { photo: string }[]
    ).map((r) => JSON.parse(r.photo) as Photo)
    const id = randomUUID()
    const task = {
      snapshot: {
        id,
        kind: 'capture-grouping',
        title: 'Grouping capture sequences',
        status: 'running',
        progress: { completed: 0, total: photos.length, unit: 'items' },
        items: { completed: 0, total: photos.length, label: 'photos inspected' },
        errorCount: 0,
      } as BackgroundTask,
      errors: [] as TaskErrorPage['errors'],
      abort: new AbortController(),
      work: Promise.resolve(),
    }
    this.tasks.set(id, task)
    this.changed()
    task.work = (async () => {
      try {
        for (const photo of photos) {
          task.abort.signal.throwIfAborted()
          task.snapshot.detail = photo.filename
          this.changed()
          try {
            if (this.stacks.capture(photo.id)?.version !== CAPTURE_METADATA_VERSION) {
              const path = this.sourcePath(photo)
              const metadata = await this.inspectCapture(path, task.abort.signal)
              task.abort.signal.throwIfAborted()
              await this.write({
                operation: 'capture.publish',
                payload: { photoId: photo.id, metadata },
              })
            }
          } catch (error) {
            if (task.abort.signal.aborted) throw error
            task.errors.push({ filename: photo.filename, message: errorMessage(error) })
          }
          task.snapshot.progress!.completed++
          task.snapshot.items!.completed++
          task.snapshot.errorCount = task.errors.length
          this.changed()
          // Yield even for cached metadata so cancellation can interrupt a long scan.
          await new Promise<void>((resolve) => setImmediate(resolve))
        }
        task.abort.signal.throwIfAborted()
        const count = await this.write({ operation: 'capture.reconcile', payload: {} })
        task.snapshot.detail = `${count} ${count === 1 ? 'stack' : 'stacks'} created or extended`
      } catch (error) {
        if (!task.abort.signal.aborted)
          task.errors.push({ filename: 'Library', message: errorMessage(error) })
      } finally {
        await this.closeCaptureProcessor()
        task.snapshot.status = task.abort.signal.aborted
          ? 'cancelled'
          : task.errors.length
            ? 'failed'
            : 'completed'
        task.snapshot.title = task.abort.signal.aborted
          ? 'Capture grouping cancelled'
          : task.errors.length
            ? 'Capture grouping finished with errors'
            : 'Capture grouping complete'
        task.snapshot.errorCount = task.errors.length
        task.snapshot.finishedAt = Date.now()
        this.changed(undefined, true)
      }
    })()
    return id
  }

  listTasks(): BackgroundTask[] {
    return [...this.tasks.values()]
      .map((task) => structuredClone(task.snapshot))
      .concat(this.exports?.list() ?? [], this.editTransfers?.list() ?? [])
  }

  deletePhotos(ids: string[]): string | null {
    return this.startRemoval(ids)?.snapshot.id ?? null
  }

  /** Unlike a selection, a registration and all its members must disappear together. */
  private async forgetFolder(
    folder: { id: string; token: string },
    ids: string[],
    signal: AbortSignal,
  ) {
    await this.scheduler.mutate(async () => {
      this.assertRecovered()
      this.assertFolderRemovable(folder.id)
      this.folderSources.removal(folder.id, folder.token)
      const blocked: string[] = []
      let removed = false
      try {
        for (const id of ids) {
          signal.throwIfAborted()
          blocked.push(id)
          await this.fullPreviews.beginRemoval(id)
        }
        signal.throwIfAborted()
        if (this.exports?.leased(ids) || this.merges.leased(ids))
          throw new Error('Finish the export or merge before removing this folder.')
        await this.write({ operation: 'folder.remove', payload: folder })
        removed = true
        this.observedFolders.delete(folder.id)
        this.folderDiscovery.watchChanged(folder.id, false)
        if (!this.closed) {
          const replacementId = this.db
            .prepare('SELECT id FROM photos ORDER BY imported_at DESC,rowid DESC LIMIT 1')
            .get()?.id as string | undefined
          this.emit({
            libraryChanged: true,
            removedFolderId: folder.id,
            deletedIds: ids,
            replacementId,
          })
        }
      } finally {
        for (const id of blocked) this.fullPreviews.endRemoval(id, removed)
      }
    }, signal)
  }

  private startRemoval(ids: string[], folder?: { id: string; token: string }) {
    this.admission.assertTask()
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !hashPattern.test(id)))
      throw new Error('Invalid photo selection.')
    const reason = this.libraryOperationReason('foreground', true)
    if (reason) throw new Error(reason)
    this.assertRecovered(true)
    if (this.exports?.leased(ids))
      throw new Error('Finish or cancel the export before removing its source photographs.')
    if (this.merges.leased(ids))
      throw new Error(
        'Close the merge review or cancel its task before removing source photographs.',
      )
    const photos = folder
      ? []
      : [...new Set(ids)]
          .map((id) => this.find(id))
          .filter((photo): photo is Photo => Boolean(photo))
    if (!photos.length && !folder) return null
    const targets = folder ? ids : photos.map((p) => p.id)
    const id = randomUUID()
    const task = {
      snapshot: {
        id,
        kind: 'delete',
        title: folder ? 'Removing folder from Library' : 'Removing photos from Library',
        status: 'running',
        progress: { completed: 0, total: folder ? 1 : photos.length, unit: 'items' },
        items: {
          completed: 0,
          total: folder ? 1 : photos.length,
          label: folder ? 'folder removed from Library' : 'photos removed from Library',
        },
        errorCount: 0,
      } as BackgroundTask,
      errors: [] as TaskErrorPage['errors'],
      abort: new AbortController(),
      work: Promise.resolve(),
    }
    this.tasks.set(id, task)
    this.changed()
    for (const id of targets) this.checkpointRemovals.add(id)
    task.work = Promise.all(
      targets.flatMap((id) => [
        this.editComparisons.remove(id),
        this.retouch?.beginRemoval(id),
        this.depthBlur.remove(id),
        this.objectSelections.beginRemoval(id),
        this.maskPreviews.beginRemoval(id),
        this.photoDiagnostics.beginRemoval(id),
        this.maskEdges.beginRemoval(id),
        this.maskRanges.beginRemoval(id),
      ]),
    )
      .then(() =>
        this.scheduler.run(
          'operation',
          async () => {
            try {
              if (this.session && this.session.phase !== 'importing')
                await this.dispose(this.session.id)
              if (folder) {
                await this.forgetFolder(folder, targets, task.abort.signal)
                task.snapshot.items!.completed = task.snapshot.progress!.completed = 1
                return
              }
              for (const photo of photos) {
                if (task.abort.signal.aborted) break
                task.snapshot.detail = photo.filename
                this.changed()
                let attempted = false
                try {
                  await this.scheduler.checkpoint(task.abort.signal)
                  await this.scheduler.mutate(async () => {
                    attempted = true
                    this.assertRecovered()
                    if (this.exports?.leased([photo.id]))
                      throw new Error(
                        'Finish or cancel the export before removing its source photographs.',
                      )
                    if (this.merges.leased([photo.id]))
                      throw new Error('Close the merge review before removing source photographs.')
                    if (!this.find(photo.id)) return
                    const stack = this.getPhotoStack(photo.id)
                    const cover = stack?.coverId
                    const survivor = stack
                      ? this.getStackMembers(stack.id).photos.find((p) => p.id !== photo.id)?.id
                      : undefined
                    const neighbor =
                      this.locateGalleryPhoto(photo.id, 1) ?? this.locateGalleryPhoto(photo.id, -1)
                    let replacementId = cover && cover !== photo.id ? cover : neighbor?.photo.id
                    await this.fullPreviews.beginRemoval(photo.id)
                    try {
                      const source = this.folderSources.get(photo.id)
                      await this.write({ operation: 'removal.finish', payload: { id: photo.id } })
                      if (source)
                        for (const hashes of this.importSuppression.values())
                          hashes.add(JSON.stringify([source.filename, source.sourceHash]))
                      // A surviving promoted cover occupies the deleted cover's gallery position.
                      replacementId =
                        this.listStacks().stacks.find((s) => s.id === stack?.id)?.coverId ??
                        survivor ??
                        replacementId
                    } finally {
                      await this.fullPreviews.endRemoval(photo.id, !this.find(photo.id))
                    }
                    task.snapshot.items!.completed++
                    if (!this.closed)
                      this.emit({ libraryChanged: true, deletedIds: [photo.id], replacementId })
                  }, task.abort.signal)
                } catch (error) {
                  if (!task.abort.signal.aborted)
                    task.errors.push({ filename: photo.filename, message: errorMessage(error) })
                }
                if (attempted) task.snapshot.progress!.completed++
                task.snapshot.errorCount = task.errors.length
                this.changed()
              }
            } catch (error) {
              task.errors.push({ filename: 'Library', message: errorMessage(error) })
            } finally {
              task.snapshot.status =
                task.abort.signal.aborted && !(folder && task.snapshot.items!.completed)
                  ? 'cancelled'
                  : task.errors.length
                    ? 'failed'
                    : 'completed'
              task.snapshot.title =
                task.snapshot.status === 'cancelled'
                  ? 'Removal cancelled'
                  : task.errors.length
                    ? 'Removal finished with errors'
                    : 'Removed from Library'
              task.snapshot.errorCount = task.errors.length
              task.snapshot.detail = undefined
              task.snapshot.finishedAt = Date.now()
              this.changed(undefined, true)
            }
          },
          task.abort.signal,
        ),
      )
      .catch((error) => {
        if (!task.abort.signal.aborted)
          task.errors.push({ filename: 'Library', message: errorMessage(error) })
        if (!task.snapshot.finishedAt) {
          task.snapshot.status = task.abort.signal.aborted ? 'cancelled' : 'failed'
          task.snapshot.title = task.abort.signal.aborted ? 'Removal cancelled' : 'Removal failed'
          task.snapshot.errorCount = task.errors.length
          task.snapshot.finishedAt = Date.now()
          this.changed()
        }
      })
      .finally(async () => {
        for (const id of targets) {
          this.checkpointRemovals.delete(id)
          this.objectSelections.endRemoval(id)
          this.retouch?.endRemoval(id)
          if (!this.find(id))
            await Promise.all([
              this.retouchAssets.removePhoto(id),
              rm(join(this.root, 'cache', 'browsing', id), { recursive: true, force: true }),
            ]).catch(() => undefined)
          this.maskPreviews.endRemoval(id)
          this.photoDiagnostics.endRemoval(id)
          this.maskEdges.endRemoval(id)
          this.maskRanges.endRemoval(id)
        }
      })
    return task
  }

  private hasCaptureTask(): boolean {
    return [...this.tasks.values()].some(
      ({ snapshot }) =>
        snapshot.kind === 'capture-grouping' && ['running', 'cancelling'].includes(snapshot.status),
    )
  }
  private libraryOperationReason(
    kind: 'organization' | 'foreground',
    replacing = kind === 'organization',
  ): string | undefined {
    if (
      this.closed ||
      (replacing && this.replacingSession) ||
      this.session?.phase === 'scanning' ||
      (kind === 'organization' ? this.hasActiveTask(false) : this.hasCaptureTask())
    )
      return 'Finish or cancel the current library operation first.'
    return undefined
  }

  hasActiveTask(includeExports = true): boolean {
    return (
      (includeExports && !!this.exports?.hasActive()) ||
      !!this.editTransfers?.hasActive() ||
      !!this.session?.accepting ||
      [...this.tasks.values()].some(({ snapshot }) =>
        ['running', 'cancelling'].includes(snapshot.status),
      )
    )
  }

  taskErrors(id: string, offset = 0): TaskErrorPage {
    this.validateOffset(offset)
    if (this.editTransfers?.has(id)) return this.editTransfers.store.errors(id, offset)
    if (this.exports?.has(id)) return this.exports.errors(id, offset)
    const task = this.tasks.get(id)
    if (!task) throw new Error('This task has been dismissed.')
    return {
      errors: task.errors
        .slice(offset, offset + COLLECTION_CHUNK_SIZE)
        .map((error) => ({ ...error })),
      total: task.errors.length,
    }
  }

  async cancelTask(id: string): Promise<void> {
    if (this.editTransfers?.has(id)) return this.editTransfers.cancel(id)
    if (this.exports?.has(id)) return this.exports.cancel(id)
    const task = this.tasks.get(id)
    if (!task) throw new Error('This task has been dismissed.')
    if (!['running', 'cancelling'].includes(task.snapshot.status)) return
    task.snapshot.status = 'cancelling'
    task.snapshot.title =
      task.snapshot.kind === 'open'
        ? 'Cancelling opening…'
        : task.snapshot.kind === 'delete'
          ? 'Cancelling removal…'
          : task.snapshot.kind === 'merge'
            ? 'Cancelling merge…'
            : task.snapshot.kind === 'capture-grouping'
              ? 'Cancelling capture grouping…'
              : 'Cancelling import…'
    this.changed()
    if (task.abort) {
      task.abort.abort()
      await task.work
    } else await this.cancel(id)
  }

  async dismissTask(id: string): Promise<void> {
    if (this.editTransfers?.has(id)) {
      await this.editTransfers.store.dismiss(id)
      if (!this.closed) this.emit({ tasksChanged: true })
      return
    }
    if (this.exports?.has(id)) return this.exports.dismiss(id)
    const task = this.tasks.get(id)
    if (!task) return
    if (['running', 'cancelling'].includes(task.snapshot.status))
      throw new Error('Cancel the task before dismissing it.')
    this.tasks.delete(id)
    if (!this.closed) this.emit({ tasksChanged: true })
  }

  private recoveryReason(): string | undefined {
    if (this.catalog?.failure)
      return 'Catalog writes are unavailable. Restart Irodori before changing this library.'
    if (this.db.prepare('SELECT 1 FROM removals LIMIT 1').get())
      return 'An interrupted deletion needs recovery. Restart Irodori before changing the library.'
    for (const row of this.db
      .prepare('SELECT id, manifest_sha256 FROM merge_publications')
      .all() as {
      id: string
      manifest_sha256: string
    }[]) {
      if (this.retainedUnsupportedMerges.get(row.id) !== row.manifest_sha256)
        return 'An interrupted merge publication needs recovery. Restart Irodori before changing the library.'
    }
    return undefined
  }
  private assertRecovered(admission = false): void {
    if (this.catalog?.failure)
      throw new Error(
        'Catalog writes are unavailable. Restart Irodori before changing this library.',
      )
    if (admission && this.scheduler.mutating) return
    const reason = this.recoveryReason()
    if (reason) throw new Error(reason)
  }

  private validateOffset(offset: number): void {
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid collection offset.')
  }

  private getSession(id: string): Session {
    if (!this.session || this.session.id !== id) throw new Error('This import session has expired.')
    return this.session
  }

  private changed(session?: Session, libraryChanged = false): void {
    if (this.closed) return
    if (session) session.contentRevision++
    if (libraryChanged)
      this.emit({
        sessionId: session?.id,
        libraryChanged: true,
        firstImportedId: session?.firstImportedId,
      })
    if (this.notification) return
    this.notification = setTimeout(() => {
      this.notification = undefined
      if (!this.closed) this.emit({ sessionId: this.session?.id, tasksChanged: true })
    }, 80)
  }

  async scan(
    paths: string[],
    recursive: boolean,
    device?: Session['device'],
    onlyMissing = true,
    verificationMode: import('../shared/contracts').ImportVerificationMode = 'camera-fast',
  ): Promise<string> {
    this.admission.assertTask()
    return this.admission.run(() =>
      this.scanAccepted(paths, recursive, device, onlyMissing, verificationMode),
    )
  }
  private async scanAccepted(
    paths: string[],
    recursive: boolean,
    device: Session['device'],
    onlyMissing: boolean,
    verificationMode: import('../shared/contracts').ImportVerificationMode,
  ): Promise<string> {
    if (typeof onlyMissing !== 'boolean') throw new Error('Invalid missing-photo option.')
    if (!['camera-fast', 'full'].includes(verificationMode))
      throw new Error('Invalid verification mode.')
    if (
      this.closed ||
      this.replacingSession ||
      this.hasActiveTask(false) ||
      this.session?.phase === 'importing'
    )
      throw new Error('Finish or cancel the current import before choosing another source.')
    this.assertRecovered()
    this.replacingSession = true
    try {
      if (this.session) await this.dispose(this.session.id)
      const session: Session = {
        id: randomUUID(),
        source:
          device?.source.displayName ??
          (paths.length === 1 ? basename(paths[0]) : `${paths.length} selected files`),
        phase: 'scanning',
        candidates: [],
        candidatesById: new Map(),
        counts: emptyReviewCounts(),
        counted: new Map(),
        skipped: 0,
        defaultSelected: true,
        selectionRevision: 0,
        orderingRevision: 0,
        contentRevision: 0,
        thumbnailGeneration: 0,
        abort: new AbortController(),
        task: Promise.resolve(),
        device,
        onlyMissing: device ? onlyMissing : undefined,
        verificationMode: device ? verificationMode : undefined,
        verificationAbort: new AbortController(),
        verificationGeneration: 0,
        verificationCursor: 0,
        verificationTask: Promise.resolve(),
        verificationPending: false,
        thumbnails: this.reviewThumbnailFactory((id, value) => {
          if (
            this.session !== session ||
            !['scanning', 'review'].includes(session.phase) ||
            session.abort.signal.aborted
          )
            return
          const candidate = session.candidatesById.get(id)
          if (!candidate) return
          candidate.thumbnailState = value.state
          candidate.heic = value.heic
          candidate.thumbnailMessage = value.error
          if (value.state === 'ready')
            candidate.thumbnailUrl = `irodori-photo://review/${session.id}/${id}/thumb`
          this.changed(session)
        }),
      }
      this.session = session
      session.task = this.scanFiles(session, paths, recursive)
        .catch((error) => {
          if (!session.abort.signal.aborted) {
            if (error instanceof DeviceUnavailableError) this.invalidateDevice(session, error)
            else this.addError(session, session.source, error)
          }
        })
        .finally(async () => {
          // Policy changes replace the current verification without delaying their acknowledgement.
          let current: Promise<void>
          do {
            current = session.verificationTask
            await current
          } while (current !== session.verificationTask)
          session.phase = session.abort.signal.aborted ? 'cancelled' : 'review'
          this.changed(session)
        })
      return session.id
    } finally {
      this.replacingSession = false
    }
  }

  private invalidateDevice(session: Session, error: unknown): void {
    session.sourceError ??= errorMessage(error)
    session.abort.abort()
    session.verificationAbort.abort()
    void session.thumbnails.cancel()
    this.changed(session)
  }

  async validateDeviceReview(revalidate?: (source: DeviceSource) => Promise<void>): Promise<void> {
    const session = this.session
    if (!session?.device || session.sourceError || !['scanning', 'review'].includes(session.phase))
      return
    try {
      if (revalidate) await revalidate(session.device.source)
      else await session.device.validate()
    } catch (error) {
      if (error instanceof DeviceUnavailableError) {
        if (this.session === session) this.invalidateDevice(session, error)
      } else throw error
    }
  }

  requestReviewThumbnails(id: string, request: string[] | ReviewThumbnailRequest): void {
    if (!this.session || this.session.id !== id) return
    const s = this.session
    const value = Array.isArray(request)
      ? { generation: s.thumbnailGeneration + 1, visible: request, lookahead: [] }
      : request
    if (
      !value ||
      !Number.isSafeInteger(value.generation) ||
      value.generation < 0 ||
      ![value.visible, value.lookahead].every(
        (ids) => Array.isArray(ids) && ids.every((v) => typeof v === 'string'),
      ) ||
      value.visible.length > 10000 ||
      value.lookahead.length > this.collectionResources.records ||
      Object.keys(value).some((k) => !['generation', 'visible', 'lookahead'].includes(k))
    )
      throw new Error('Invalid thumbnail selection.')
    if (value.generation <= s.thumbnailGeneration) return
    s.thumbnailGeneration = value.generation
    if (
      !['scanning', 'review'].includes(s.phase) ||
      s.sourceError ||
      s.abort.signal.aborted ||
      s.accepting
    )
      return
    this.refreshAlreadyImported(s)
    const visible = new Set(value.visible)
    const inputs = [...new Set([...value.visible, ...value.lookahead])].flatMap((id) => {
      const c = s.candidatesById.get(id)
      if (!c) throw new Error('This photo is unavailable in the review.')
      if (c.sourcePhotoId || c.checkingSource) return []
      c.cacheDir ??= join(this.root, 'staging', s.id, c.id)
      return [{ id: c.id, path: c.path, output: c.cacheDir, priority: visible.has(id) ? 0 : 1 }]
    })
    s.thumbnails.request(inputs)
  }

  private addError(session: Session, path: string, error: unknown): void {
    this.addCandidate(session, {
      id: randomUUID(),
      path,
      filename: basename(path),
      relativePath: basename(path),
      bytes: 0,
      status: 'error',
      selected: false,
      thumbnailState: 'idle',
      message: errorMessage(error),
    })
    this.changed(session)
  }

  private addCandidate(s: Session, c: Candidate): void {
    s.orderingRevision++
    s.candidates.push(c)
    s.candidatesById.set(c.id, c)
    this.countCandidate(s, c)
  }

  private countCandidate(s: Session, c: Candidate): void {
    const next = emptyReviewCounts()
    const eligible = ['unchecked', 'ready'].includes(c.status)
    if (eligible) next.totalBytes = c.bytes
    if (eligible && c.selected && !(s.onlyMissing && c.alreadyImported)) {
      next.selected = 1
      next.selectedBytes = c.bytes
    }
    if (c.alreadyImported) {
      next.alreadyImported = 1
      next.alreadyImportedBytes = c.bytes
    }
    const status = {
      unchecked: 'unchecked',
      ready: 'ready',
      duplicate: 'duplicates',
      error: 'errors',
      imported: 'imported',
    } as const
    if (c.status in status) next[status[c.status as keyof typeof status]] = 1
    const old = s.counted.get(c.id) ?? emptyReviewCounts()
    for (const key of Object.keys(next) as (keyof ReviewCounts)[])
      s.counts[key] += next[key] - old[key]
    s.counted.set(c.id, next)
  }

  private async scanFiles(session: Session, paths: string[], recursive: boolean): Promise<void> {
    const visited = new Set<string>()
    const managedRoot = await realpath(this.root)
    if (session.device) await session.device.validate(true)
    const visit = async (path: string, base: string, explicit: boolean): Promise<void> => {
      if (session.abort.signal.aborted) return
      try {
        const info = await lstat(path)
        if (info.isSymbolicLink()) {
          session.skipped++
          return
        }
        const canonical = await realpath(path)
        if (
          canonical === managedRoot ||
          canonical.startsWith(managedRoot + sep) ||
          visited.has(canonical)
        )
          return
        if (session.device) {
          assertDevicePathContained(session.device.source, canonical)
          const root = session.device.source.roots.find(
            (r) => pathWithin(r.path, canonical) && String(info.dev) === r.filesystemDevice,
          )
          if (!root || String(info.dev) !== root.filesystemDevice) {
            session.skipped++
            return
          }
        }
        visited.add(canonical)
        if (info.isDirectory()) {
          const hidden = session.device
            ? await this.directoryVisibility.hiddenEntries(canonical, session.abort.signal)
            : new Set<string>()
          for (const entry of await readdir(canonical, { withFileTypes: true })) {
            if (session.abort.signal.aborted) break
            if (
              entry.isSymbolicLink() ||
              (session.device &&
                (entry.name.startsWith('.') ||
                  hidden.has(entry.name) ||
                  (entry.isDirectory() &&
                    /^(?:\$recycle\.bin|recycler|recycled|system volume information|lost\+found|\$extend)$/i.test(
                      entry.name,
                    ))))
            ) {
              session.skipped++
              continue
            }
            if (entry.isDirectory() && !recursive) continue
            const child = join(canonical, entry.name)
            if (
              session.device &&
              session.device.source.roots.some((r) => r.nestedMounts.includes(child))
            ) {
              session.skipped++
              continue
            }
            await visit(child, base, false)
          }
          return
        }
        if (!info.isFile()) {
          session.skipped++
          return
        }
        if (!isPhotoFilename(canonical)) {
          if (explicit)
            this.addError(
              session,
              path,
              'Unsupported format. Choose JPEG, PNG, TIFF, HEIC/HEIF, or Sony ARW.',
            )
          else session.skipped++
          return
        }
        const inspection = session.device ? await this.inspectSource(canonical) : undefined
        const sourceKey =
          session.device && inspection
            ? importSourceKey(session.device.source, canonical)
            : undefined
        const sourceRecord =
          sourceKey && inspection
            ? { key: sourceKey, witness: inspection.witness, reusable: inspection.reusable }
            : undefined
        const candidate: Candidate = {
          id: randomUUID(),
          filename: basename(path),
          relativePath: relative(base, path) || basename(path),
          path: canonical,
          bytes: info.size,
          identity: {
            dev: info.dev,
            ino: info.ino,
            size: info.size,
            mtimeMs: info.mtimeMs,
            ctimeMs: info.ctimeMs,
          },
          status: 'unchecked',
          selected: session.defaultSelected,
          sourceRecord,
          cameraKey: session.device ? cameraSourceKey(session.device.source, canonical) : undefined,
          sourceWitness: inspection?.witness,
          checkingSource: !!session.device,
          thumbnailState: 'idle',
        }
        this.addCandidate(session, candidate)
        if (session.device) this.startVerification(session)
        this.changed(session)
      } catch (error) {
        if (error instanceof DeviceUnavailableError) throw error
        if (!session.abort.signal.aborted) this.addError(session, path, error)
      }
    }
    for (const path of paths)
      await visit(
        resolve(path),
        (await stat(path).catch(() => undefined))?.isDirectory()
          ? resolve(path)
          : resolve(path, '..'),
        true,
      )
    if (session.device && !session.abort.signal.aborted) await session.device.validate(true)
  }

  private async validateSource(s: Session, c: Candidate, force = false): Promise<void> {
    s.abort.signal.throwIfAborted()
    if (s.sourceError) throw new DeviceUnavailableError()
    if (s.device) {
      await s.device.validate(force)
      assertDevicePathContained(s.device.source, c.path)
    }
    const current = await lstat(c.path)
    const canonical = await realpath(c.path)
    if (
      !c.identity ||
      !current.isFile() ||
      current.isSymbolicLink() ||
      canonical !== c.path ||
      current.dev !== c.identity.dev ||
      current.ino !== c.identity.ino ||
      current.size !== c.identity.size ||
      current.mtimeMs !== c.identity.mtimeMs ||
      current.ctimeMs !== c.identity.ctimeMs
    )
      throw new Error(
        'The source changed after review. Choose it again to review the updated photo.',
      )
    if (c.sourceRecord) {
      const inspection = await this.inspectSource(c.path)
      if (
        (c.sourceRecord.reusable && !inspection.reusable) ||
        !sameImportSourceWitness(inspection.witness, c.sourceRecord.witness)
      )
        throw new Error(
          'The source changed after review. Choose it again to review the updated photo.',
        )
    }
    s.abort.signal.throwIfAborted()
  }

  private sourceReadControl(s: Session, c: Candidate, signal: AbortSignal) {
    return {
      chunk: <T>(work: () => Promise<T>) =>
        this.scheduler.background(async (_signal, paused) => {
          if (paused) await this.validateSource(s, c, true)
          signal.throwIfAborted()
          return work()
        }, signal),
    }
  }

  private hashPreviousSource(s: Session, c: Candidate, signal = s.abort.signal): Promise<string> {
    return this.hashSource(c.path, signal, this.sourceReadControl(s, c, signal))
  }

  private markRecognized(s: Session, c: Candidate, id?: string): void {
    const photo = id ? this.liveCameraOriginal(id) : undefined
    if (c.sourcePhotoId && !photo && c.thumbnailUrl?.startsWith('irodori-photo://library/')) {
      c.thumbnailUrl = undefined
      c.thumbnailState = 'idle'
    }
    c.alreadyImported = !!photo
    c.sourcePhotoId = photo?.id
    if (photo) c.recognitionHint = photo.id
    if (photo && ['scanning', 'review'].includes(s.phase)) {
      c.thumbnailUrl = photo.thumbnailUrl
      c.thumbnailState = 'ready'
    }
    this.countCandidate(s, c)
  }

  private liveCameraOriginal(id: string): Photo | undefined {
    if (!this.cameraRecognition.live(id)) return
    const photo = this.find(id)
    const folder = this.session?.destination
    const source = this.folderSources.get(id)
    if (!photo || !source || source.folderId !== folder?.id) return
    return ['online', 'read-only'].includes(this.folderSources.status(source)) ? photo : undefined
  }

  private async recognize(s: Session, c: Candidate, signal: AbortSignal): Promise<void> {
    const witness = c.sourceWitness
    if (!s.destination || !witness || c.status === 'error' || c.recognitionRejected) return
    const binding = c.cameraKey && this.cameraRecognition.binding(c.cameraKey)
    // A changed observation must go through the ordinary copy/hash path, even if samples agree.
    if (binding && !cameraMetadataMatches(binding, witness)) return
    const boundId =
      binding && this.liveCameraOriginal(binding.photoId) ? binding.photoId : undefined
    if (s.verificationMode === 'camera-fast' && boundId) {
      this.markRecognized(s, c, boundId)
      return
    }
    const legacy =
      s.verificationMode === 'full'
        ? ((c.sourceRecord &&
            this.importSources.find(c.sourceRecord.key, c.sourceRecord.witness)) ??
          (c.recognitionHint && this.liveCameraOriginal(c.recognitionHint)
            ? c.recognitionHint
            : undefined))
        : undefined
    const pool =
      s.verificationMode === 'camera-fast'
        ? this.cameraRecognition.candidates(c.filename, c.bytes, s.destination.id)
        : []
    if (!boundId && !legacy && !pool.length) return
    s.checkingPrevious = c.filename
    this.changed(s)
    await this.validateSource(s, c)
    signal.throwIfAborted()
    if (s.verificationMode === 'full') {
      const hash = await this.hashPreviousSource(s, c, signal)
      await this.validateSource(s, c)
      signal.throwIfAborted()
      const match = s.destination && this.knownDestination(s.destination.id, c.filename, hash)
      if (match && this.liveCameraOriginal(match.photoId)) {
        c.verifiedHash = hash
        if (c.cameraKey)
          await this.write({
            operation: 'camera.record',
            payload: { key: c.cameraKey, witness, photoId: match.photoId, proof: 'full' },
          })
        this.markRecognized(s, c, match.photoId)
      } else c.recognitionRejected = true
      return
    }
    // All unbound Fast candidates use the complete bounded pool, including legacy hints.
    const card = await this.sampleSource(c.path, signal, this.sourceReadControl(s, c, signal))
    const matches: string[] = []
    for (const original of pool) {
      signal.throwIfAborted()
      let digest = this.cameraRecognition.sample(original.id)
      if (!digest) {
        try {
          const photo = this.liveCameraOriginal(original.id)
          if (!photo) continue
          const path = this.sourcePath(photo)
          digest = (await this.sampleSource(path, signal, this.sourceReadControl(s, c, signal)))
            .digest
          signal.throwIfAborted()
          await this.write({
            operation: 'camera.sample',
            payload: { photoId: original.id, digest },
          })
        } catch (error) {
          signal.throwIfAborted()
          if (error instanceof DeviceUnavailableError) throw error
          continue
        }
      }
      if (digest === card.digest && this.liveCameraOriginal(original.id)) matches.push(original.id)
    }
    await this.validateSource(s, c)
    signal.throwIfAborted()
    if (matches.length === 1) {
      if (c.cameraKey)
        await this.write({
          operation: 'camera.record',
          payload: { key: c.cameraKey, witness, photoId: matches[0], proof: 'sample' },
        })
      this.markRecognized(s, c, matches[0])
    }
  }

  private startVerification(s: Session, restart = false): void {
    if (restart) {
      s.verificationAbort.abort()
      s.verificationAbort = new AbortController()
      s.verificationGeneration++
      s.verificationCursor = 0
      for (const c of s.candidates) {
        c.verifiedHash = undefined
        c.checkingSource = !!c.sourceWitness
        this.markRecognized(s, c)
      }
    } else if (s.verificationPending) return
    const generation = s.verificationGeneration
    const signal = AbortSignal.any([s.abort.signal, s.verificationAbort.signal])
    const previous = s.verificationTask
    s.verificationPending = true
    s.verificationTask = (async () => {
      await previous
      while (s.verificationCursor < s.candidates.length) {
        signal.throwIfAborted()
        const c = s.candidates[s.verificationCursor]
        try {
          await this.recognize(s, c, signal)
        } catch (error) {
          signal.throwIfAborted()
          if (error instanceof DeviceUnavailableError) throw error
          c.status = 'error'
          c.selected = false
          c.message = errorMessage(error)
        }
        signal.throwIfAborted()
        s.verificationCursor++
        c.checkingSource = false
        this.countCandidate(s, c)
        this.changed(s)
      }
    })()
      .catch((error) => {
        if (!signal.aborted && generation === s.verificationGeneration) {
          if (error instanceof DeviceUnavailableError) this.invalidateDevice(s, error)
          else this.addError(s, s.source, error)
        }
      })
      .finally(() => {
        if (generation !== s.verificationGeneration) return
        s.verificationPending = false
        s.checkingPrevious = undefined
        if (!signal.aborted && s.verificationCursor < s.candidates.length) this.startVerification(s)
        this.changed(s)
      })
    this.changed(s)
  }

  setImportVerificationMode(
    id: string,
    mode: import('../shared/contracts').ImportVerificationMode,
  ): void {
    const s = this.getSession(id)
    if (!['camera-fast', 'full'].includes(mode)) throw new Error('Invalid verification mode.')
    if (
      !s.device ||
      this.closed ||
      this.replacingSession ||
      s.accepting ||
      s.abort.signal.aborted ||
      s.sourceError ||
      !['scanning', 'review'].includes(s.phase)
    )
      throw new Error('This review is no longer selectable.')
    if (s.verificationMode === mode) return
    s.verificationMode = mode
    s.selectionRevision++
    this.startVerification(s, true)
  }

  private refreshAlreadyImported(s: Session, force = false): void {
    const revision = this.cameraRecognition.revision()
    if (!force && s.membershipRevision === revision) return
    s.membershipRevision = revision
    for (const c of s.candidates) {
      if (!c.sourcePhotoId) continue
      const binding = c.cameraKey && this.cameraRecognition.binding(c.cameraKey)
      const matchingBinding =
        !c.cameraKey ||
        s.verificationMode === 'full' ||
        (binding?.photoId === c.sourcePhotoId &&
          !!c.sourceWitness &&
          cameraMetadataMatches(binding, c.sourceWitness))
      if (!matchingBinding || !this.liveCameraOriginal(c.sourcePhotoId)) this.markRecognized(s, c)
    }
  }

  private selectedCandidates(s: Session): Candidate[] {
    return s.candidates.filter(
      (c) =>
        c.selected &&
        ['unchecked', 'ready'].includes(c.status) &&
        !(s.onlyMissing && c.alreadyImported),
    )
  }

  private orderedReview(s: Session) {
    if (s.orderedCandidates?.length !== s.candidates.length) {
      s.orderedCandidates = [...s.candidates].sort((a, b) => {
        const aTime = a.identity?.mtimeMs ?? -Infinity,
          bTime = b.identity?.mtimeMs ?? -Infinity
        if (aTime !== bTime) return aTime > bTime ? -1 : 1
        return reviewNameOrder.compare(a.relativePath, b.relativePath) || a.id.localeCompare(b.id)
      })
    }
    return s.orderedCandidates
  }
  reviewSummary(id: string): ImportReviewSummary {
    const s = this.getSession(id)
    this.refreshAlreadyImported(s)
    return {
      sessionId: id,
      source: s.source,
      destination: s.destination?.directory,
      destinationFolderId: s.destination?.id,
      sourceError: s.sourceError,
      checkingPrevious: s.checkingPrevious,
      onlyMissing: s.onlyMissing,
      verificationMode: s.verificationMode,
      verificationPending: s.verificationPending,
      ...s.counts,
      phase: s.phase,
      total: s.candidates.length,
      orderingRevision: s.orderingRevision,
      contentRevision: s.contentRevision,
      selectionRevision: s.selectionRevision,
      skipped: s.skipped,
      firstImportedId: s.firstImportedId,
    }
  }
  private candidate(c: Candidate, s: Session): ImportCandidate {
    const {
      id,
      filename,
      relativePath,
      bytes,
      status,
      selected,
      alreadyImported,
      thumbnailUrl,
      thumbnailState,
      thumbnailMessage,
      heic,
      message,
    } = c
    return {
      id,
      filename,
      relativePath,
      bytes,
      status,
      selected: selected && !(s.onlyMissing && alreadyImported),
      alreadyImported,
      thumbnailUrl,
      thumbnailState,
      thumbnailMessage,
      heic,
      message,
    }
  }
  reviewChunk(id: string, offset: number, orderingRevision: number): ImportReviewChunk {
    this.validateOffset(offset)
    const s = this.getSession(id)
    this.refreshAlreadyImported(s)
    if (!Number.isSafeInteger(orderingRevision) || s.orderingRevision !== orderingRevision)
      throw new CollectionChangedError()
    return {
      sessionId: id,
      offset,
      orderingRevision,
      contentRevision: s.contentRevision,
      selectionRevision: s.selectionRevision,
      candidates: this.orderedReview(s)
        .slice(offset, offset + COLLECTION_CHUNK_SIZE)
        .map((c) => this.candidate(c, s)),
    }
  }
  locateReviewCandidate(id: string, candidateId: string, orderingRevision: number) {
    const s = this.getSession(id)
    if (!Number.isSafeInteger(orderingRevision) || orderingRevision !== s.orderingRevision)
      throw new CollectionChangedError()
    const index = this.orderedReview(s).findIndex((c) => c.id === candidateId)
    return index < 0
      ? null
      : { orderingRevision, index, candidate: this.candidate(this.orderedReview(s)[index], s) }
  }
  review(id: string, offset = 0): ImportReview {
    const summary = this.reviewSummary(id)
    return {
      ...summary,
      candidates: this.reviewChunk(id, offset, summary.orderingRevision).candidates,
    }
  }

  select(id: string, ids: string[] | null, selected: boolean): void {
    const s = this.getSession(id)
    if (
      this.replacingSession ||
      s.accepting ||
      s.abort.signal.aborted ||
      !['scanning', 'review'].includes(s.phase) ||
      s.sourceError
    )
      throw new Error('This review is no longer selectable.')
    if (
      typeof selected !== 'boolean' ||
      (ids !== null && (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')))
    )
      throw new Error('Invalid photo selection.')
    this.refreshAlreadyImported(s)
    s.selectionRevision++
    if (ids === null) s.defaultSelected = selected
    const chosen = ids === null ? s.candidates : ids.flatMap((id) => s.candidatesById.get(id) ?? [])
    for (const c of chosen)
      if (['unchecked', 'ready'].includes(c.status) && !(s.onlyMissing && c.alreadyImported)) {
        c.selected = selected
        this.countCandidate(s, c)
      }
    this.changed(s)
  }

  setImportOnlyMissing(id: string, enabled: boolean): void {
    const s = this.getSession(id)
    if (typeof enabled !== 'boolean') throw new Error('Invalid missing-photo option.')
    if (!s.device) throw new Error('Missing-photo selection is available for device imports.')
    if (
      this.closed ||
      this.replacingSession ||
      s.accepting ||
      s.abort.signal.aborted ||
      s.sourceError ||
      !['scanning', 'review'].includes(s.phase)
    )
      throw new Error('This review is no longer selectable.')
    this.refreshAlreadyImported(s)
    s.onlyMissing = enabled
    for (const c of s.candidates) this.countCandidate(s, c)
    s.selectionRevision++
    this.changed(s)
  }

  importSelected(id: string): void | Promise<void> {
    this.admission.assertTask()
    if (this.closed || this.replacingSession || this.hasActiveTask(false))
      throw new Error('Finish or cancel the current library operation first.')
    this.assertRecovered()
    const s = this.getSession(id)
    if (!s.destination) throw new Error('Choose an import destination folder.')
    this.refreshAlreadyImported(s, true)
    if (
      s.phase !== 'review' ||
      s.verificationPending ||
      s.accepting ||
      s.abort.signal.aborted ||
      s.sourceError ||
      !this.selectedCandidates(s).length
    )
      throw new Error('Select at least one photo after scanning finishes.')
    const skipped = s.onlyMissing ? s.candidates.filter((c) => c.selected && c.alreadyImported) : []
    if (!s.device && !skipped.length) return this.acceptImport(s)
    s.accepting = true
    const acceptance = (async () => {
      try {
        if (s.device) await s.device.validate(true)
        s.abort.signal.throwIfAborted()
        for (const c of skipped) {
          await this.validateSource(s, c)
          if (s.verificationMode === 'full') {
            const hash = await this.hashPreviousSource(s, c)
            await this.validateSource(s, c)
            if (hash !== c.verifiedHash)
              throw new Error(
                'The source changed after review. Choose it again to review the updated photo.',
              )
            if (c.cameraKey && c.sourceWitness)
              await this.write({
                operation: 'camera.record',
                payload: {
                  key: c.cameraKey,
                  witness: c.sourceWitness,
                  photoId: c.sourcePhotoId!,
                  proof: 'full',
                },
              })
          }
        }
        s.abort.signal.throwIfAborted()
        this.assertRecovered()
        this.refreshAlreadyImported(s, true)
        this.acceptImport(s)
      } catch (error) {
        if (error instanceof DeviceUnavailableError && this.session === s)
          this.invalidateDevice(s, error)
        throw error
      } finally {
        s.accepting = false
      }
    })()
    // Cancellation and shutdown await validation; IPC receives its original failure.
    s.task = acceptance.catch(() => undefined)
    return acceptance
  }

  private acceptImport(s: Session): void {
    const id = s.id
    const selected = this.selectedCandidates(s)
    if (!selected.length) throw new Error('Select at least one photo after scanning finishes.')
    const task = {
      importCapacity: false,
      snapshot: {
        id,
        kind: 'import',
        waitingReason: this.scheduler.preparationWaitingReason,
        title: 'Importing photos',
        status: 'running' as BackgroundTask['status'],
        progress: {
          completed: 0,
          total: selected.length,
          unit: 'items' as const,
        },
        transfer: {
          copied: 0,
          prepared: 0,
          bytes: 0,
          totalBytes: selected.reduce((sum, c) => sum + c.bytes, 0),
          bytesPerSecond: 0,
        },
        skippedAfterDeletion: 0,
        importMeasurements: {
          copyActiveMs: 0,
          preparationMs: 0,
          stagingPeakBytes: 0,
          inFlightPeak: 0,
        },
        items: { completed: 0, total: selected.length, label: 'photos imported' },
        errorCount: 0,
        outcomes: { processed: 0, imported: 0, duplicates: 0, failed: 0 },
      } as BackgroundTask,
      errors: [] as TaskErrorPage['errors'],
      abort: s.abort,
      work: Promise.resolve(),
    }
    this.tasks.set(id, task)
    this.importSuppression.set(id, new Set())
    s.phase = 'importing'
    this.changed(s)
    task.work = s.task = (async () => {
      try {
        await s.thumbnails.cancel()
        await this.commit(s, selected)
        if (!s.abort.signal.aborted && !task.errors.length)
          await this.scheduler.mutate(async () => {
            this.assertRecovered()
            await this.write({ operation: 'capture.reconcile', payload: {} })
          }, s.abort.signal)
      } catch (error) {
        if (!s.abort.signal.aborted)
          task.errors.push({ filename: s.source, message: errorMessage(error) })
      } finally {
        // Result summaries outlive preview staging and the review session.
        try {
          await rm(join(this.root, 'staging', id), { recursive: true, force: true })
        } catch (error) {
          task.errors.push({
            filename: s.source,
            message: `Could not clean temporary files: ${errorMessage(error)}`,
          })
        }
        s.phase = s.abort.signal.aborted ? 'cancelled' : 'complete'
        task.snapshot.status = s.abort.signal.aborted
          ? 'cancelled'
          : task.errors.length
            ? 'failed'
            : 'completed'
        task.snapshot.title = s.abort.signal.aborted
          ? 'Import cancelled'
          : task.errors.length
            ? 'Import finished with errors'
            : 'Import complete'
        task.snapshot.errorCount = task.errors.length
        task.snapshot.detail = undefined
        task.snapshot.waitingReason = undefined
        task.snapshot.transfer!.bytesPerSecond = 0
        task.snapshot.finishedAt = Date.now()
        this.importSuppression.delete(id)
        this.changed(s, true)
      }
    })()
  }

  private async commit(s: Session, selected: Candidate[]): Promise<void> {
    const task = this.tasks.get(s.id)!
    const signal = s.abort.signal
    const suppressed = this.importSuppression.get(s.id)!
    const started = performance.now()
    const measurements = task.snapshot.importMeasurements!
    const transfer = task.snapshot.transfer!
    const processors = [this.processor]
    const count = this.importOptions.workers ?? preparationWorkers()
    if (this.processor.createWorker)
      while (processors.length < count) processors.push(this.processor.createWorker())
    const destination = s.destination
    if (!destination) throw new Error('Choose an import destination folder.')
    if (
      (await realpath(destination.directory)) !== destination.directory ||
      (await this.ensureFolder(destination.directory)).id !== destination.id
    )
      throw new Error('Import destination changed.')
    const staging = await createImportStaging(this.root, destination.directory, s.id)
    const stagingFor = (c: Candidate) => join(staging.path, c.id)
    const known = (hash: string, candidate: Candidate) => {
      if (suppressed.has(JSON.stringify([candidate.filename, hash]))) return 'deleted' as const
      if (
        candidate.copiedHash === hash &&
        candidate.sourcePhotoId &&
        this.liveCameraOriginal(candidate.sourcePhotoId)
      )
        return 'duplicate' as const
    }
    let activeCopyBytes = 0
    try {
      task.snapshot.unprocessed = await runImportPipeline(
        selected,
        processors,
        this.scheduler,
        signal,
        {
          key: (hash, candidate) => JSON.stringify([candidate.filename, hash]),
          known,
          copy: async (c) => {
            await this.validateSource(s, c, true)
            const directory = stagingFor(c)
            await staging.validate()
            await mkdir(directory)
            task.snapshot.detail = c.filename
            this.changed(s)
            const path = join(directory, `original${extname(c.path).toLowerCase()}`)
            let copied = 0
            const hash = await this.transfer(
              c.path,
              path,
              signal,
              (bytes) => {
                const increment = Math.min(bytes, c.bytes - copied)
                copied += increment
                transfer.bytes += increment
                activeCopyBytes += bytes
                this.changed(s)
              },
              {
                checkpoint: () => this.scheduler.preparationCheckpoint(signal),
                resumed: () => this.validateSource(s, c, true),
                chunk: (work) =>
                  this.scheduler.background(async (_signal, paused) => {
                    if (paused) await this.validateSource(s, c, true)
                    return work()
                  }, signal),
                active: (ms) => {
                  measurements.copyActiveMs += ms
                  transfer.bytesPerSecond = measurements.copyActiveMs
                    ? (activeCopyBytes / measurements.copyActiveMs) * 1000
                    : 0
                },
              },
            )
            await this.validateSource(s, c)
            signal.throwIfAborted()
            if (!hashPattern.test(hash))
              throw new Error('The copied photo has an invalid content hash.')
            transfer.copied++
            if ((await hashImportSource(path, signal)) !== hash)
              throw new Error('The staged copy differs from the source.')
            c.copiedHash = hash
            const match = this.knownDestination(destination.id, c.filename, hash)
            c.sourcePhotoId =
              match && (await hashImportSource(referencedPath(match), signal)) === hash
                ? match.photoId
                : undefined
            return { hash, path, directory }
          },
          prepare: async (processor, staged, abort, fallback, seed) => {
            const at = performance.now()
            try {
              const prepared = processor.prepare
                ? await processor.prepare(staged.path, staged.directory, abort, fallback, seed)
                : await processor.process(staged.path, staged.directory, abort)
              if (!prepared.needsFallback) transfer.prepared++
              return prepared
            } catch (error) {
              // process() cancellation waits for exit before generated assets are removed.
              for (const name of ['embedded.jpg', 'preview.jpg', 'thumb.jpg'])
                await rm(join(staged.directory, name), { force: true })
              throw error
            } finally {
              measurements.preparationMs += performance.now() - at
            }
          },
          publish: async (c, staged, preview) =>
            this.scheduler.mutate(async () => {
              this.assertRecovered()
              signal.throwIfAborted()
              const existing = known(staged.hash, c)
              if (existing) return existing
              await staging.validate()
              const sourceSettings = inspectPortableFolder(dirname(c.path), false, basename(c.path))
              const record = sourceSettings?.photos.find((p) => p.filename === basename(c.path))
              if (record && record.sourceHash !== staged.hash)
                throw new Error('The source settings refer to different original bytes.')
              const source =
                sourceSettings && record
                  ? {
                      directory: dirname(c.path),
                      folderId: sourceSettings.folderId,
                      photoId: record.photoId,
                      sourceHash: staged.hash,
                      filename: record.filename,
                    }
                  : undefined
              const published = await publishImportFile(
                destination.directory,
                c.filename,
                staged.path,
                staged.hash,
                signal,
              )
              const photo = await this.publishFolderOriginal(
                destination,
                published.path,
                staged.hash,
                staged.directory,
                preview,
                signal,
                { sourceBinding: source, importFilename: c.filename },
              )
              c.sourcePhotoId = photo.id
              c.thumbnailUrl = photo.thumbnailUrl
              s.firstImportedId ??= photo.id
              if (published.duplicate) return 'duplicate'
              task.snapshot.items!.completed++
              task.snapshot.outcomes!.imported++
              c.thumbnailUrl = photo.thumbnailUrl
              s.firstImportedId ??= photo.id
              measurements.firstPublicationMs ??= performance.now() - started
              this.changed(s, true)
              return 'imported'
            }, signal),
          clean: async (c) => {
            await staging.validate()
            await recoverImportPartial(destination.directory, stagingFor(c))
            await rm(stagingFor(c), { recursive: true, force: true })
          },
          resolved: async (c, outcome, error) => {
            c.selected = false
            if (outcome === 'imported') c.status = 'imported'
            else if (outcome === 'duplicate') {
              c.status = 'duplicate'
              c.message = 'Already imported'
              task.snapshot.outcomes!.duplicates++
            } else if (outcome === 'deleted') {
              c.status = 'skipped'
              c.message = 'Skipped after deletion'
              task.snapshot.skippedAfterDeletion!++
            } else {
              c.status = 'error'
              c.message = errorMessage(error)
              task.snapshot.outcomes!.failed++
              task.errors.push({ filename: c.filename, message: c.message })
              task.snapshot.errorCount = task.errors.length
            }
            task.snapshot.outcomes!.processed++
            this.countCandidate(s, c)
            task.snapshot.progress!.completed = task.snapshot.outcomes!.processed
            this.changed(s)
            const localId =
              c.sourcePhotoId ??
              (c.copiedHash &&
                this.knownDestination(destination.id, c.filename, c.copiedHash)?.photoId)
            if ((outcome === 'imported' || outcome === 'duplicate') && c.sourceRecord && localId)
              await this.write({
                operation: 'source.record',
                payload: {
                  key: c.sourceRecord.key,
                  witness: c.sourceRecord.witness,
                  photoId: localId,
                },
              })
            if (
              (outcome === 'imported' || outcome === 'duplicate') &&
              c.cameraKey &&
              c.sourceWitness &&
              localId
            )
              await this.write({
                operation: 'camera.record',
                payload: {
                  key: c.cameraKey,
                  witness: c.sourceWitness,
                  photoId: localId,
                  proof: 'full',
                },
              })
          },
          sourceStopped: (error) => {
            if (!(error instanceof DeviceUnavailableError)) return false
            s.sourceError ??= errorMessage(error)
            return true
          },
          progress: (state) => {
            measurements.stagingPeakBytes = Math.max(
              measurements.stagingPeakBytes,
              state.stagedBytes,
            )
            measurements.inFlightPeak = Math.max(measurements.inFlightPeak, state.inFlight)
            task.importCapacity = state.capacity
            task.snapshot.waitingReason =
              this.scheduler.preparationWaitingReason ??
              (state.capacity ? 'pipeline-capacity' : undefined)
            this.changed(s)
          },
        },
        this.importOptions,
      )
    } finally {
      await staging.finish().catch(() => undefined)
      await Promise.all(processors.map((p) => p.close()))
    }
  }

  async cancel(id: string): Promise<void> {
    const accepted = this.tasks.get(id)
    if (accepted?.snapshot.kind === 'import' && accepted.abort && this.session?.id !== id) {
      accepted.abort.abort()
      await accepted.work
      return
    }
    const s = this.getSession(id)
    const task = this.tasks.get(id)
    if (task && task.snapshot.status === 'running') {
      task.snapshot.status = 'cancelling'
      task.snapshot.title = 'Cancelling import…'
      this.changed(s)
    }
    s.abort.abort()
    s.verificationAbort.abort()
    await Promise.all([s.task, s.verificationTask, s.thumbnails.cancel()])
    s.phase = 'cancelled'
    this.changed(s)
  }

  async dispose(id: string): Promise<void> {
    // Closing accepted review UI does not own or cancel the background task.
    if (this.session?.id === id && this.session.phase === 'importing') {
      this.session = undefined
      return
    }
    await this.cancel(id)
    await rm(join(this.root, 'staging', id), { recursive: true, force: true })
    this.session = undefined
  }

  imagePath(url: string): string | undefined {
    if (this.closed) return
    const parsed = new URL(url)
    if (
      parsed.protocol !== 'irodori-photo:' ||
      parsed.search ||
      parsed.hash ||
      parsed.port ||
      parsed.username ||
      parsed.password
    )
      return
    const parts = parsed.pathname.slice(1).split('/')
    if (parsed.hostname === 'merge') return this.merges.imagePath(parts)
    if (parsed.hostname === 'library' && parts.length === 2) {
      const [id, kind] = parts
      if (hashPattern.test(id) && ['thumb', 'preview'].includes(kind) && this.find(id)) {
        return join(this.root, 'cache', 'browsing', id, `${kind}.jpg`)
      }
    }
    if (
      parsed.hostname === 'review' &&
      parts.length === 3 &&
      this.session?.id === parts[0] &&
      parts[2] === 'thumb'
    ) {
      const candidate = this.session.candidatesById.get(parts[1])
      if (candidate?.cacheDir && candidate.thumbnailState === 'ready')
        return join(candidate.cacheDir, 'thumb.jpg')
    }
  }

  getActiveMergeReview() {
    return this.merges.active()
  }
  getMergeDiagnostics(id: string, revision: number) {
    return this.merges.diagnostics(id, revision)
  }
  async createMergeReview(ids: string[], mode: MergeMode) {
    this.admission.assertTask()
    return this.admission.run(() => this.createAcceptedMergeReview(ids, mode))
  }
  private async createAcceptedMergeReview(ids: string[], mode: MergeMode) {
    const reason = this.libraryOperationReason('foreground')
    if (reason) throw new Error(reason)
    this.assertRecovered(true)
    return this.merges.create(ids, mode)
  }
  updateMergeReview(id: string, revision: number, settings: MergeSettings) {
    return this.merges.update(id, revision, settings)
  }
  requestMergePreview(id: string, revision: number) {
    return this.merges.preview(id, revision)
  }
  disposeMergeReview(id: string) {
    return this.merges.dispose(id)
  }
  async getMergeProvenance(id: string) {
    const row = this.db.prepare('SELECT manifest FROM derived_assets WHERE id = ?').get(id) as
      { manifest: string } | undefined
    if (!row) throw new Error('This photo is not a merged asset.')
    const manifest = JSON.parse(row.manifest) as MergeBundleManifest
    const available = manifest.recipe.sources.map((source) => {
      const location = manifest.sourceLocations?.[source.id]
      if (location) {
        const candidates = this.folderSources.byPortableSource(
          location.folderId,
          location.photoId,
          location.sha256,
        )
        const usable = candidates.filter((entry) =>
          ['online', 'read-only'].includes(this.folderSources.status(entry)),
        )
        return usable.length > 0
      }
      const original = this.find(source.id)
      try {
        return !!original && existsSync(this.sourcePath(original))
      } catch {
        return false
      }
    })
    let supportedSource = true
    try {
      validateHdrSource(manifest.asset.source)
    } catch {
      supportedSource = false
    }
    return {
      manifest,
      reproducible:
        manifest.version === MERGE_VERSION &&
        !mergeRecomputationReason(manifest.recipe) &&
        supportedSource &&
        available.every(Boolean),
    }
  }
  private async openPortableMaster(path: string): Promise<void> {
    const manifest = JSON.parse((await readPortableMaster(path)).toString()) as MergeManifest
    if (!hashPattern.test(manifest.photo?.id) || manifest.photo.filename !== basename(path))
      throw new Error('The master filename or identity differs from its manifest.')
    await verifyMaster(path, manifest)
    await this.registerPortableMaster(dirname(path), manifest, true)
  }

  private async registerPortableMaster(
    directory: string,
    manifest: MergeManifest,
    reconnect = false,
  ) {
    const folder = await this.ensureFolder(directory, reconnect)
    const filename = manifest.photo.filename
    const known = this.folderSources.byName(folder.id, filename)
    const saved = inspectPortableFolder(directory, false, filename)?.photos[0]
    if (
      (known && known.sourceHash !== manifest.asset.sha256) ||
      (saved && saved.sourceHash !== manifest.asset.sha256)
    )
      throw new Error('The merge master differs from the result saved in this folder.')
    const existing = this.find(manifest.photo.id)
    const id =
      known?.photoId ??
      (existing && existing.folderId !== folder.id ? newPortablePhotoId() : manifest.photo.id)
    const photo: Photo = {
      ...manifest.photo,
      id,
      folderId: folder.id,
      sourceSha256: manifest.asset.sha256,
      sourceStatus: folder.readOnly ? 'read-only' : 'online',
      thumbnailUrl: `irodori-photo://library/${id}/thumb`,
      previewUrl: `irodori-photo://library/${id}/preview`,
    }
    const cache = join(this.root, 'cache', 'browsing', id)
    await mkdir(cache, { recursive: true })
    for (const name of ['thumb.jpg', 'preview.jpg'])
      await cp(join(directory, filename, name), join(cache, name))
    const registration = await this.folderRegistration(
      photo,
      folder,
      manifest.asset.sha256,
      saved?.photoId ?? manifest.photo.id,
    )
    if (this.find(id)) await this.write({ operation: 'folder.bind', payload: registration })
    else
      await this.write({
        operation: 'merge.publish',
        payload: { manifest: { ...manifest, photo }, createdAt: photo.importedAt, ...registration },
      })
    return photo
  }

  startMerge(reviewId: string, revision: number, destination?: string): string {
    this.admission.assertTask()
    if (this.closed || this.hasCaptureTask() || this.session?.phase === 'scanning')
      throw new Error('Finish the current library operation first.')
    this.assertRecovered(true)
    const accepted = this.merges.accept(reviewId, revision),
      id = randomUUID()
    const task = {
      snapshot: {
        id,
        kind: 'merge',
        title: 'Merging photographs',
        status: 'running',
        phase: 'Publishing reviewed master',
        errorCount: 0,
        progress: { completed: 0, total: 3, unit: 'items' },
      } as BackgroundTask,
      errors: [] as TaskErrorPage['errors'],
      abort: new AbortController(),
      work: Promise.resolve(),
    }
    this.tasks.set(id, task)
    this.changed()
    task.work = (async () => {
      let pendingDirectory: { path: string; identity: Stats } | undefined
      let journaled = false
      const acceptedAt = performance.now()
      let publication: MergeMeasurements['publication']
      const timed = async <T>(
        field: 'copyingMs' | 'fileSyncMs' | 'manifestMs' | 'directorySyncMs' | 'renameMs',
        work: () => Promise<T>,
      ): Promise<T> => {
        const started = performance.now()
        try {
          return await work()
        } finally {
          if (publication) publication[field] += performance.now() - started
        }
      }
      const verification = () => ({
        readingMs: 0,
        hashingMs: 0,
        pixelValidationMs: 0,
        metadataMs: 0,
        closingMs: 0,
      })
      try {
        await this.scheduler.run(
          'operation',
          async () => {
            const admittedAt = performance.now()
            const { review } = accepted
            const reference = review.sources.find(
              (s) => s.photo.id === review.settings.referenceId,
            )!
            const folder = await this.ensureFolder(
              destination ?? dirname(this.sourcePath(reference.photo)),
            )
            if (folder.readOnly) throw new Error('Choose a writable folder for the merged photo.')
            const { result, output } = await accepted.render(task.abort.signal)
            task.snapshot.title = 'Publishing merged photo'
            const publicationStart = performance.now()
            publication = {
              clock: 'main-performance',
              runtimeMs: 0,
              operationQueueMs: admittedAt - acceptedAt,
              reviewHandoffMs: publicationStart - admittedAt,
              sourceVerification: verification(),
              destinationVerification: verification(),
              copyingMs: 0,
              fileSyncMs: 0,
              manifestMs: 0,
              directorySyncMs: 0,
              mutationQueueMs: 0,
              journalMs: 0,
              renameMs: 0,
              catalogCommitMs: 0,
              cleanupMs: 0,
            }
            const measurements = structuredClone(result.measurements)
            measurements.publication = publication
            task.snapshot.mergeMeasurements = measurements
            task.snapshot.phase = 'Verifying master'
            task.snapshot.detail = undefined
            this.changed()
            const photoId = newPortablePhotoId(),
              directory = pendingMasterPath(folder.directory, photoId)
            const referenceDate =
              [
                reference.captureMetadata?.preciseTime,
                reference.captureMetadata?.dateTimeOriginal,
                reference.metadata.capturedAt,
                reference.photo.capturedAt,
              ]
                .map(validatedCaptureDate)
                .find((date) => date !== null) ??
              this.browse.locate(DEFAULT_BROWSE_QUERY, reference.photo.id)?.photo.captureDate
            const photo: Photo = {
              id: photoId,
              assetKind: 'derived',
              filename: `${basename(reference.photo.filename, extname(reference.photo.filename))}-${review.settings.mode === 'hdr' ? 'HDR' : 'Stack'}-${photoId.slice(0, 12)}.irodori`,
              format: 'IRODORI HDR',
              bytes: result.asset.byteLength,
              width: result.asset.width,
              height: result.asset.height,
              importedAt: new Date().toISOString(),
              thumbnailUrl: `irodori-photo://library/${photoId}/thumb`,
              previewUrl: `irodori-photo://library/${photoId}/preview`,
              previewSource: 'decoded',
              camera: reference.photo.camera,
              lens: reference.photo.lens,
              capturedAt: referenceDate ?? undefined,
              captureDateOrigin: {
                kind: 'merge-reference',
                photoId: reference.photo.id,
                filename: reference.photo.filename,
              },
            }
            const metadata = {
              ...reference.metadata,
              capturedAt: photo.capturedAt,
              capture: undefined,
              mergeMaster: undefined,
            }
            const sourceLocations: NonNullable<MergeManifest['sourceLocations']> = {}
            for (const source of review.sources) {
              const entry = this.folderSources.get(source.photo.id)
              if (entry)
                sourceLocations[source.photo.id] = {
                  folderId: entry.portableFolderId,
                  photoId: entry.portablePhotoId,
                  sha256: entry.sourceHash,
                }
            }
            const manifest: MergeManifest = {
              sourceLocations,
              version: MERGE_VERSION,
              photo,
              metadata,
              asset: result.asset,
              recipe: result.recipe,
            }
            await verifyMaster(output, manifest, publication.sourceVerification)
            task.abort.signal.throwIfAborted()
            // Cleanup ownership begins only after this job creates its own directory.
            if ((await this.ensureFolder(folder.directory)).portableId !== folder.portableId)
              throw new Error('The merge destination changed during review.')
            await mkdir(directory)
            pendingDirectory = { path: directory, identity: await lstat(directory) }
            let copiedBytes = 0
            for (const name of ['linear.f32', 'motion.mask', 'thumb.jpg', 'preview.jpg']) {
              task.abort.signal.throwIfAborted()
              await timed('copyingMs', async () => {
                await cp(join(output, name), join(directory, name), {
                  errorOnExist: true,
                  force: false,
                })
                copiedBytes += (await stat(join(directory, name))).size
              })
              await timed('fileSyncMs', async () => {
                const file = await open(join(directory, name), 'r+')
                try {
                  await file.sync()
                } finally {
                  await file.close()
                }
              })
            }
            await timed('manifestMs', () => durableJson(join(directory, 'manifest.json'), manifest))
            await verifyMaster(directory, manifest, publication.destinationVerification)
            await timed('directorySyncMs', () => syncDirectory(directory))
            await timed('directorySyncMs', () => syncDirectory(folder.directory))
            await this.mergeBoundary?.('staged')
            task.abort.signal.throwIfAborted()
            const mutationQueuedAt = performance.now()
            let mutationAdmitted = false
            await this.scheduler
              .mutate(async () => {
                mutationAdmitted = true
                publication!.mutationQueueMs = performance.now() - mutationQueuedAt
                this.assertRecovered()
                if (
                  (await this.ensureFolder(folder.directory)).portableId !== folder.portableId ||
                  !sameFile(await lstat(directory), pendingDirectory!.identity)
                )
                  throw new Error('The merge destination changed before publication.')
                const journalStart = performance.now()
                // Once journaled, finish publication even when cancellation arrives.
                try {
                  await this.write({
                    operation: 'merge.journal',
                    payload: {
                      id: photoId,
                      destination: folder.directory,
                      filename: photo.filename,
                      manifestSha256: createHash('sha256')
                        .update(JSON.stringify(manifest))
                        .digest('hex'),
                    },
                  })
                } catch (error) {
                  // Lost ACK must not turn a durable publication journal into disposable staging.
                  if (error instanceof CatalogWriterFailure) {
                    // Unknown comes first: an unavailable read connection cannot prove absence.
                    journaled = true
                    try {
                      journaled = !!this.db
                        .prepare('SELECT 1 FROM merge_publications WHERE id = ?')
                        .get(photoId)
                    } catch (readback) {
                      throw new AggregateError(
                        [error, readback],
                        'Merge journal acknowledgement and readback failed; publication bytes were retained.',
                        { cause: readback },
                      )
                    }
                  }
                  throw error
                } finally {
                  publication!.journalMs = performance.now() - journalStart
                }
                journaled = true
                await this.mergeBoundary?.('journaled')
                task.snapshot.phase = 'Publishing master'
                task.snapshot.progress!.completed = 2
                this.changed()
                await timed('renameMs', () =>
                  rename(directory, join(folder.directory, photo.filename)),
                )
                await timed('directorySyncMs', () => syncDirectory(folder.directory))
                await this.mergeBoundary?.('published')
                const commitStart = performance.now()
                try {
                  await this.registerPortableMaster(folder.directory, manifest)
                  await this.write({ operation: 'merge.finish', payload: { id: photoId } })
                } finally {
                  publication!.catalogCommitMs = performance.now() - commitStart
                }
                await this.mergeBoundary?.('committed')
              }, task.abort.signal)
              .finally(() => {
                if (!mutationAdmitted)
                  publication!.mutationQueueMs = performance.now() - mutationQueuedAt
              })
            measurements.stages.publication = performance.now() - publicationStart
            measurements.runtimeMs += measurements.stages.publication
            measurements.disk.readBytes +=
              copiedBytes +
              (result.asset.byteLength +
                result.recipe.maskDimensions.width * result.recipe.maskDimensions.height) *
                2
            measurements.disk.writtenBytes +=
              copiedBytes + Buffer.byteLength(JSON.stringify(manifest))
            task.snapshot.mergeMeasurements = measurements
            task.snapshot.resultPhotoId = photoId
            task.snapshot.progress!.completed = 3
            task.snapshot.status = 'completed'
            task.snapshot.title = 'Merged photo ready'
          },
          task.abort.signal,
        )
      } catch (error) {
        task.snapshot.status = task.abort.signal.aborted ? 'cancelled' : 'failed'
        task.snapshot.title = task.abort.signal.aborted ? 'Merge cancelled' : 'Merge failed'
        if (!task.abort.signal.aborted) {
          task.errors.push({ filename: 'Merge', message: errorMessage(error) })
          task.snapshot.errorCount = 1
        }
      } finally {
        const cleanupStart = performance.now()
        try {
          if (pendingDirectory && !journaled) {
            const current = await lstat(pendingDirectory.path).catch(() => undefined)
            if (current?.isDirectory() && sameFile(current, pendingDirectory.identity))
              await rm(pendingDirectory.path, { recursive: true, force: true })
          }
          await this.merges.dispose(reviewId, true)
        } finally {
          if (publication) {
            publication.cleanupMs = performance.now() - cleanupStart
            publication.runtimeMs = performance.now() - acceptedAt
          }
        }
        task.snapshot.finishedAt = Date.now()
        this.changed(undefined, true)
      }
    })()
    return id
  }

  close(): Promise<void> {
    return (this.closing ??= this.performClose())
  }

  pauseTaskAdmission(paused: boolean): void {
    this.admission.tasksPaused = paused
  }

  stopAdmission(): void {
    void this.folderDiscovery.stop()
    for (const task of this.tasks.values()) if (task.snapshot.kind === 'open') task.abort?.abort()
    this.admission.seal()
    this.editTransfers?.stopAdmission()
    this.merges.stopAdmission()
  }

  drainAcceptedWork(): Promise<void> {
    return (this.draining ??= this.performDrain())
  }

  private async performDrain(): Promise<void> {
    this.stopAdmission()
    this.activities.clear()
    if (this.notification) clearTimeout(this.notification)
    try {
      await closeServices([
        () => this.folderDiscovery.stop(),
        () => this.retouch?.close(),
        () => this.editComparisons?.close(),
        () => this.maskPreviews?.close(),
        () => this.photoDiagnostics?.close(),
        () => this.diagnosticCoverage?.close(),
        () => this.maskEdges?.close(),
        () => this.depthBlur?.close(),
        () => this.objectSelections?.close(),
        () => this.outputProofs?.close(),
        () => this.admission.drain(),
        async () => {
          for (const task of this.tasks.values())
            if (['running', 'cancelling'].includes(task.snapshot.status)) task.abort?.abort()
          await closeServices([
            ...[...this.tasks]
              .filter(([, task]) => ['running', 'cancelling'].includes(task.snapshot.status))
              .map(
                ([id]) =>
                  () =>
                    this.cancelTask(id),
              ),
            () => (this.session ? this.dispose(this.session.id) : undefined),
            () => this.editTransfers?.close(),
            () => this.exports?.close(),
          ])
        },
      ])
    } finally {
      this.closed = true
      if (this.notification) clearTimeout(this.notification)
    }
  }

  private async performClose(): Promise<void> {
    // Continue every service cleanup even if a publisher or task-drain step failed.
    await closeServices([
      () => this.drainAcceptedWork(),
      () => this.closeCaptureProcessor(),
      () => this.metadataTail.then(() => undefined),
      () => this.metadataProcessor.close(),
      () => this.directoryVisibility.close(),
      () => this.agentPreviews?.close(),
      () => this.fullPreviews.close(),
      () => this.maskRanges?.close(),
      () => this.merges.close(),
      () => this.scheduler.close(),
      () =>
        this.discoveryProcessor !== this.processor ? this.discoveryProcessor?.close() : undefined,
      () => this.processor.close(),
      async () => {
        await this.catalog?.close()
        if (this.catalog?.failure) throw this.catalog.failure
      },
      () => this.db?.close(),
    ])
  }
}
