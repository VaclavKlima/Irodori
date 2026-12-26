import type { AgentApi } from './agent'
import type { AdjustmentParameters, DisplayTransform } from './adjustments'
import type { DesktopUpdateApi } from './desktop-updates'
import type { EditFlushScope, EditHistory, EditPatch, EditState } from './edits'
import type { DisplayCapabilities, DisplayTarget, HdrWorkingAsset } from './hdr'
import type { PreviewPreference } from './hdr-display'
import type { HdrPhotoPixel } from './hdr-pixel'
import type { HdrAnalysisRequest, HdrPhotoStatistics } from './hdr-statistics'
import type { CorrectionKind, LensSettings, LensState } from './lens'
import type { PhotoStatistics } from './statistics'
import type { PhotoWhiteBalanceProposal, WhiteBalanceSample } from './white-balance-picker'
export interface AppInfo {
  version: string
  platform: 'linux' | 'darwin' | 'win32'
}

export interface ForegroundActivity {
  activityId: string
  sequence: number
  active: boolean
  photoId?: string
  reviewId?: string
}

export interface IrodoriApi extends NativeHdrMaskBridge, AgentApi, DesktopUpdateApi {
  getResourceSettings(): Promise<import('./resource-policy').ResourceSettingsView>
  setResourceSettings(
    value: import('./resource-policy').ResourceSettings,
  ): Promise<import('./resource-policy').ResourceSettingsView>
  getResourcePolicy(
    adapter: import('./resource-policy').ResourceAdapterIdentity | null,
  ): Promise<import('./resource-policy').ResourcePolicySnapshot>
  onImageResourceQuery(
    listener: (
      scope: 'all' | 'replace-editor-raster',
    ) => import('./resource-policy').RendererImageInventory,
  ): () => void
  getExportCapabilities(): Promise<import('./export').ExportCapabilities>
  getExportPreferences(): Promise<import('./export').ExportPreferences>
  chooseExportDestination(): Promise<import('./export').ExportDestination | null>
  prepareExport(ids: string[]): Promise<import('./export').ExportPreparation>
  disposeExportPreparation(id: string): Promise<void>
  requestOutputProof(
    request: import('./export-proof').OutputProofRequest,
  ): Promise<import('./export-proof').OutputProof>
  cancelOutputProof(token: string): Promise<void>
  releaseOutputProof(id: string): Promise<void>
  startExport(request: import('./export').ExportStart): Promise<string>
  getExportResults(id: string, offset?: number): Promise<import('./export').ExportResults>
  showExportFolder(id: string): Promise<void>
  getPhotoActionsContext(
    photoId: string | null,
    selectedIds: string[],
  ): Promise<import('./photo-actions').PhotoActionsContext>
  getBrowseSummary(
    query: import('./browse').BrowseQuery,
    selectedIds?: string[],
  ): Promise<import('./browse').BrowseSummary>
  getBrowseChunk(
    query: import('./browse').BrowseQuery,
    offset?: number,
    expectedRevision?: number,
  ): Promise<import('./browse').BrowseChunk>
  locateBrowsePhoto(
    query: import('./browse').BrowseQuery,
    photoId: string,
    expectedRevision?: number,
  ): Promise<import('./browse').BrowseLocation | null>
  getBrowseRange(
    query: import('./browse').BrowseQuery,
    fromId: string,
    toId: string,
  ): Promise<PhotoReference[]>
  getBrowseSection(query: import('./browse').BrowseQuery, key: string): Promise<PhotoReference[]>
  openDepthBlur(
    photoId: string,
    revision: number,
    draftId: string,
  ): Promise<import('./depth-blur').DepthDraft>
  editDepthBlur(
    target: import('./depth-blur').DepthTarget,
    action: import('./depth-blur').DepthAction,
  ): Promise<import('./depth-blur').DepthReply>
  getDepthBlurSurface(
    target: import('./depth-blur').DepthTarget,
    knownBase?: string,
  ): Promise<import('./depth-blur').DepthSurfaceSnapshot>
  requestDepthBlurOverlayPhoto(
    target: import('./depth-blur').DepthTarget,
    token: string,
    reservation: import('./resource-policy').ManagedImageBytes,
  ): Promise<FullPreview>
  requestDepthBlurFrame(
    target: import('./depth-blur').DepthTarget,
    token: string,
    rendition: 'sdr' | 'hdr' | 'draft-source',
    reservation?: import('./resource-policy').ManagedImageBytes,
  ): Promise<DisplayPreview>
  releaseDepthBlur(photoId: string, draftId: string): Promise<void>
  getRetouchStatus(photoId: string, revision: number): Promise<import('./retouch').RetouchStatus>
  setRetouchEnabled(enabled: boolean): Promise<void>
  prepareRetouch(
    request: import('./retouch').PrepareRetouchRequest,
  ): Promise<import('./retouch').PreparedRetouch>
  generateRetouch(id: string): Promise<import('./retouch').RetouchGenerationResult>
  setRetouchColorMatch(
    id: string,
    choice: import('./retouch').RetouchColorMatchChoice,
  ): Promise<Pick<import('./retouch').PreparedRetouch, 'colorMatched' | 'nativeColorMatched'>>
  cancelRetouch(id: string, scope?: 'generation' | 'draft'): Promise<void>
  refineRetouchTexture(id: string): Promise<import('./retouch').TextureRefinementResult>
  discardRetouchTexture(id: string): Promise<void>
  previewRetouch(
    id: string,
    requestId: string,
    variant?: import('./retouch').RetouchPreviewVariant,
  ): Promise<FullPreview>
  applyRetouch(id: string, requestId: string): Promise<import('./edits').EditState>
  updateRetouch(
    request: import('./retouch').UpdateRetouchRequest,
  ): Promise<import('./edits').EditState>
  onRetouchProgress(handler: (progress: import('./retouch').RetouchProgress) => void): () => void
  onRetouchProposal(handler: (proposal: import('./retouch').RetouchProposal) => void): () => void
  setRetouchPhoto(photoId: string | null): Promise<void>
  reportForegroundActivity(activity: ForegroundActivity): Promise<void>
  listStacks(): Promise<import('./stacks').StackOverview>
  getPhotoStack(photoId: string): Promise<import('./stacks').StackSummary | null>
  getStackMembers(stackId: string, offset?: number): Promise<import('./stacks').StackMembers>
  getStackSnapshot(
    stackId: string,
    expectedRevision: number,
  ): Promise<import('./stacks').StackSnapshot>
  groupPhotos(
    ids: string[],
    coverId: string,
    expectedRevision: number,
  ): Promise<import('./stacks').StackSummary>
  ungroupStack(stackId: string, expectedRevision: number): Promise<void>
  removeFromStack(
    photoId: string,
    expectedRevision: number,
  ): Promise<import('./stacks').StackSummary | null>
  setStackCover(
    stackId: string,
    photoId: string,
    expectedRevision: number,
  ): Promise<import('./stacks').StackSummary>
  setStackExpanded(
    stackId: string,
    expanded: boolean,
    expectedRevision: number,
  ): Promise<import('./stacks').StackSummary>
  listGallery(offset?: number, selectedIds?: string[]): Promise<import('./stacks').GalleryRead>
  locateGalleryPhoto(
    photoId: string,
    direction?: -1 | 0 | 1,
    revision?: import('./stacks').GalleryRevision,
    folderId?: string,
  ): Promise<import('./stacks').GalleryLocation | null>
  getGalleryRange(fromId: string, toId: string, folderId?: string): Promise<PhotoReference[]>
  groupCaptureSequences(): Promise<string>
  getActiveMergeReview(): Promise<import('./merge').MergeReview | null>
  getMergeDiagnostics(id: string, revision: number): Promise<import('./merge').MergeDiagnostics>
  createMergeReview(
    ids: string[],
    mode: import('./merge').MergeMode,
  ): Promise<import('./merge').MergeReview>
  updateMergeReview(
    id: string,
    revision: number,
    settings: import('./merge').MergeSettings,
  ): Promise<import('./merge').MergeReview>
  requestMergePreview(id: string, revision: number): Promise<import('./merge').MergePreview>
  chooseMergeDestination(reviewId: string): Promise<{ token: string; label: string } | null>
  startMerge(id: string, revision: number, destinationToken?: string): Promise<string>
  disposeMergeReview(id: string): Promise<void>
  getMergeProvenance(
    photoId: string,
  ): Promise<{ manifest: import('./merge').MergeBundleManifest; reproducible: boolean }>

  getPreviewDiagnostics(): Promise<import('./preview-diagnostics').PreviewDiagnostics>
  getPreviewContext(
    photoId: string,
    expectedRevision: number,
  ): Promise<import('./inspection').PreviewContext>
  reportPreviewPresentation(
    value: import('./preview-diagnostics').PreviewPresentation,
  ): Promise<void>
  getDisplayState(): Promise<DisplayTarget>
  refreshPreviewDisplay(): Promise<DisplayTarget>
  setPreviewPreference(preference: PreviewPreference): Promise<DisplayTarget>
  reportDisplayCapabilities(capabilities: DisplayCapabilities): Promise<DisplayTarget>
  onDisplayState(listener: (state: DisplayTarget) => void): () => void
  onDisplayRefresh(listener: () => void): () => void
  onWindowBlur(listener: () => void): () => void
  onFlushEdits(listener: (scope: EditFlushScope) => Promise<void>): () => void
  getPhotoStatistics(photoId: string, expectedRevision: number): Promise<PhotoStatistics>
  getPhotoStatistics(
    photoId: string,
    expectedRevision: number,
    request: HdrAnalysisRequest,
  ): Promise<HdrPhotoStatistics>
  getEdits(photoId: string): Promise<EditState>
  getEditRecipe(
    photoId: string,
  ): Promise<
    Pick<
      EditState,
      'photoId' | 'revision' | 'settings' | 'heic' | 'hdrJpeg' | 'whiteBalanceProfile'
    >
  >
  getEditCapabilities(): Promise<import('./edits').EditCapabilities>
  getEditingGuidance(
    request: import('./agent-guidance').EditingGuidanceRequest,
  ): Promise<import('./agent-guidance').EditingGuidance>
  getPhotoPresentationContext(
    request: import('./agent-presentation').AgentPresentationRequest,
  ): Promise<import('./agent-presentation').AgentPresentationContext>
  getPhotoDiagnostics(
    requestId: string,
    request: import('./photo-diagnostics').PhotoDiagnosticsRequest,
  ): Promise<import('./photo-diagnostics').PhotoDiagnosticsResult>
  cancelPhotoDiagnostics(requestId: string): Promise<void>
  getMaskPreview(
    request: import('./mask-preview').MaskPreviewRequest,
  ): Promise<import('./mask-preview').MaskPreviewResult>
  sampleCurveTone(
    photoId: string,
    expectedRevision: number,
    request: import('./curve-tone').CurveToneRequest,
  ): Promise<import('./curve-tone').PhotoCurveTone>
  getCropContext(
    photoId: string,
    expectedRevision: number,
  ): Promise<import('./crop').PhotoCropContext>
  proposeWhiteBalance(
    photoId: string,
    expectedRevision: number,
    sample: WhiteBalanceSample,
  ): Promise<PhotoWhiteBalanceProposal>
  getPhotoPixel(
    photoId: string,
    expectedRevision: number,
    x: number,
    y: number,
    request: HdrAnalysisRequest,
  ): Promise<HdrPhotoPixel>
  getEditClipboard(): Promise<import('./edit-transfer').EditClipboard | null>
  listEditCheckpoints(
    photoId: string,
    query?: import('./edit-checkpoints').EditCheckpointQuery,
  ): Promise<import('./edit-checkpoints').EditCheckpointPage>
  getEditCheckpoint(
    photoId: string,
    checkpointId: string,
  ): Promise<import('./edit-checkpoints').EditCheckpoint>
  createEditCheckpoint(
    request: import('./edit-checkpoints').CreateEditCheckpointRequest,
  ): Promise<import('./edit-checkpoints').EditCheckpoint>
  renameEditCheckpoint(
    request: import('./edit-checkpoints').RenameEditCheckpointRequest,
  ): Promise<import('./edit-checkpoints').EditCheckpoint>
  deleteEditCheckpoint(
    request: import('./edit-checkpoints').EditCheckpointRevisionRequest,
  ): Promise<void>
  restoreEditCheckpoint(
    request: import('./edit-checkpoints').RestoreEditCheckpointRequest,
  ): Promise<EditState>
  prepareEditComparison(
    request: import('./edit-comparisons').PrepareEditComparisonRequest,
  ): Promise<import('./edit-comparisons').EditComparisonSession>
  requestEditComparisonFrame(
    photoId: string,
    sessionId: string,
    member: 'a' | 'b',
    requestId: string,
    rendition: 'sdr' | 'hdr',
    rendererReservation?: import('./resource-policy').ManagedImageBytes,
  ): Promise<DisplayPreview>
  getEditComparisonPreview(
    photoId: string,
    sessionId: string,
    inspection: Omit<import('./inspection').InspectionOptions, 'comparison'>,
  ): Promise<import('./edit-comparisons').EditComparisonInspectionResult>
  disposeEditComparison(photoId: string, sessionId: string): Promise<void>
  listPresets(query?: import('./presets').PresetQuery): Promise<import('./presets').PresetPage>
  getPreset(id: string): Promise<import('./presets').EditingPreset>
  createPreset(
    request: import('./presets').CreatePresetRequest,
  ): Promise<import('./presets').EditingPreset>
  updatePreset(
    request: import('./presets').UpdatePresetRequest,
  ): Promise<import('./presets').EditingPreset>
  deletePreset(request: import('./presets').PresetRevisionRequest): Promise<void>
  preparePresetApplication(
    request: import('./presets').PresetApplicationRequest,
  ): Promise<import('./edit-transfer').PresetApplicationPreparation>
  startPresetApplication(id: string): Promise<string>
  disposePresetPreparation(id: string): Promise<void>
  copyEdits(photoId: string): Promise<import('./edit-transfer').EditClipboard>
  preparePasteEdits(
    request: import('./edit-transfer').PasteEditsRequest,
  ): Promise<import('./edit-transfer').EditPastePreparation>
  disposePastePreparation(id: string): Promise<void>
  startPasteEdits(preparationId: string): Promise<string>
  getEditApplicationResults(
    id: string,
    offset?: number,
  ): Promise<import('./edit-transfer').EditApplicationPage>
  getObjectSelectionContext(
    photoId: string,
    expectedRevision: number,
  ): Promise<import('./object-selection').ObjectSelectionContext>
  createObjectSelection(
    request: import('./object-selection').ObjectSelectionRequest,
  ): Promise<import('./object-selection').ObjectSelectionProposal>
  acceptObjectSelection(
    request: import('./object-selection').AcceptObjectSelection,
  ): Promise<EditState>
  cancelObjectSelection(photoId: string): Promise<void>
  prepareMaskCoverage(
    request: import('./mask-edges').MaskCoverageRequest,
  ): Promise<import('./mask-edges').MaskCoverageResult>
  cancelMaskCoverage(photoId: string, requestId?: string): Promise<void>
  getMaskContext(
    photoId: string,
    expectedRevision: number,
  ): Promise<import('./mask-geometry').PhotoMaskContext>
  sampleMaskRange(
    request: import('./mask-range-sampling').MaskRangeSampleRequest,
  ): Promise<import('./mask-range-sampling').MaskRangeSampleResult>
  mutateMasks(
    photoId: string,
    expectedRevision: number,
    mutation: import('./masks').MaskMutation,
  ): Promise<EditState>
  cancelUpscaling(photoId: string, token: string): Promise<void>
  updateEdits(
    photoId: string,
    patch: EditPatch,
    expectedRevision: number,
    token?: string,
    fit?: import('./edited-view').FitEditIntent,
  ): Promise<EditState>
  getEditHistory(photoId: string): Promise<EditHistory>
  undoEdit(photoId: string, expectedRevision: number): Promise<EditState>
  redoEdit(photoId: string, expectedRevision: number): Promise<EditState>
  getLensSettings(photoId: string): Promise<LensState>
  updateLensSettings(photoId: string, kind: CorrectionKind, enabled: boolean): Promise<LensState>
  getCollectionPolicy(): Promise<import('./collections').CollectionPolicy>
  getWorkspaceState(): Promise<import('./workspace').WorkspaceSnapshot>
  saveWorkspaceState(change: import('./workspace').WorkspaceChange): Promise<number>
  onFlushWorkspace(listener: () => Promise<void>): () => void
  getGallerySummary(
    selectedIds?: string[],
    folderId?: string,
  ): Promise<import('./stacks').GallerySummary>
  getGalleryChunk(
    offset: number,
    revision: import('./stacks').GalleryRevision,
  ): Promise<import('./stacks').GalleryChunk>
  getReviewSummary(sessionId: string): Promise<ImportReviewSummary>
  getReviewChunk(
    sessionId: string,
    offset: number,
    orderingRevision: number,
  ): Promise<ImportReviewChunk>
  locateReviewCandidate(
    sessionId: string,
    candidateId: string,
    orderingRevision: number,
  ): Promise<ImportReviewLocation | null>
  getAppInfo(): Promise<AppInfo>
  getPerformanceSample(): Promise<import('./status-bar').PerformanceSample | null>
  getEditSaveStatus(): Promise<import('./status-bar').EditSaveStatus>
  dismissEditSaveFailure(attempt: number): Promise<void>
  listPhotos(offset?: number): Promise<PhotoPage>
  getEditedView(
    ref: import('./edited-view').EditedViewRef,
    exactOnly?: boolean,
  ): Promise<import('./edited-view').EditedViewLookup | null>
  saveEditedView(
    ref: import('./edited-view').EditedViewRef,
    pixels: Uint8Array,
    bins?: Uint32Array,
    provisional?: true,
  ): Promise<void>
  prepareIdleView(
    parent: string,
    photoId: string,
    revision: number,
    token: string,
    reservation: import('./resource-policy').ManagedImageBytes,
    toggle?: string,
  ): Promise<HdrPreview | null>
  requestHdrPreview(
    photoId: string,
    requestId: string,
    regenerate?: boolean,
    mode?: 'sdr' | 'hdr',
    firstSurface?: import('./hdr-first-surface').HdrFirstSurfaceRequest,
    rendererReservation?: import('./resource-policy').ManagedImageBytes,
    fit?: import('./edited-view').FitViewport,
  ): Promise<HdrPreview | null>
  onInteractiveFit(
    listener: (offer: import('./edited-view').InteractiveFit) => void,
    sourceReady?: (source: import('./edited-view').FitSourceReady) => void,
  ): () => void
  updateFitViewport(
    requestId: string,
    extent: Pick<import('./edited-view').FitViewport, 'viewport' | 'dpr'>,
  ): Promise<void>
  fitGesture(requestId: string, active: boolean): Promise<void>
  editFit(
    requestId: string,
    edit: import('./edited-view').FitEdit,
  ): Promise<import('./edited-view').InteractiveFit | null>
  onHdrFirstSurface(
    listener: (offer: import('./hdr-first-surface').HdrFirstSurfaceOffer) => void,
  ): () => void
  releaseHdrFirstSurface(requestId: string, surfaceId: string): Promise<void>
  requestEditingPreview(
    photoId: string,
    requestId: string,
    parentRequestId: string,
  ): Promise<FullPreview>
  requestComparisonPreview(
    after: import('./prepared-comparison').PreparedPreviewSourceRef,
    requestId: string,
    expectedRevision: number,
  ): Promise<DisplayPreview>
  requestCropPreview(
    photoId: string,
    requestId: string,
    expectedRevision: number,
  ): Promise<DisplayPreview>
  requestFullPreview(photoId: string, requestId: string, regenerate?: boolean): Promise<FullPreview>
  requestCachedFullPreview(photoId: string, requestId: string): Promise<FullPreview | null>
  releaseFullPreview(requestId: string): Promise<void>
  deletePhotos(ids: string[]): Promise<string | null>
  listTasks(): Promise<BackgroundTask[]>
  cancelTask(id: string): Promise<void>
  dismissTask(id: string): Promise<void>
  getTaskErrors(id: string, offset?: number): Promise<TaskErrorPage>
  openPhotoSources(
    kind: 'files' | 'folder',
    recursive: boolean,
  ): Promise<{ folderId?: string } | null>
  listPhotoFolders(): Promise<FolderLocation[]>
  getFolderStatistics(): Promise<FolderStatistics>
  prepareFolderRemoval(folderId: string): Promise<FolderRemoval>
  removePhotoFolder(folderId: string, token: string): Promise<void>
  refreshPhotoFolders(availabilityOnly?: boolean): Promise<FolderLocation[] | null>
  locatePhotoFolder(folderId: string): Promise<boolean>
  setFolderWatching(folderId: string, watching: boolean): Promise<void>
  chooseImportDestination(sessionId: string): Promise<boolean>
  chooseSource(kind: 'files' | 'folder', recursive: boolean): Promise<string | null>
  listImportDevices(): Promise<import('./import-devices').ImportDevice[]>
  chooseDevice(
    deviceId: string,
    searchEntireDevice: boolean,
    onlyMissing?: boolean,
    verificationMode?: ImportVerificationMode,
  ): Promise<string>
  requestReviewThumbnails(
    sessionId: string,
    request: string[] | ReviewThumbnailRequest,
  ): Promise<void>
  getReview(sessionId: string, offset?: number): Promise<ImportReview>
  selectCandidates(sessionId: string, ids: string[] | null, selected: boolean): Promise<void>
  setImportOnlyMissing(sessionId: string, enabled: boolean): Promise<void>
  setImportVerificationMode(sessionId: string, mode: ImportVerificationMode): Promise<void>
  importSelected(sessionId: string): Promise<void>
  cancelImport(sessionId: string): Promise<void>
  disposeImport(sessionId: string): Promise<void>
  onLibraryEvent(listener: (event: LibraryEvent) => void): () => void
}

export interface PhotoMetadata {
  captureDateOrigin?: import('./browse').CaptureDateOrigin
  width: number
  height: number
  camera?: string
  lens?: string
  capturedAt?: string
  aperture?: string
  shutter?: string
  iso?: string
  focalLength?: string
}

export interface FolderLocation {
  id: string
  name: string
  path: string
  availability: 'online' | 'offline' | 'read-only'
  watching: boolean
  previous: boolean
}

export interface FolderStatistics {
  byFolder: Record<string, { photos: number; originalBytes: number; offline: number }>
  formats: { format: string; count: number }[]
}

export interface FolderRemoval {
  folder: FolderLocation
  count: number
  token: string
}

export interface Photo extends PhotoMetadata {
  sourceSha256?: string
  folderId?: string
  sourceStatus?: 'online' | 'offline' | 'changed' | 'read-only'
  assetKind?: 'original' | 'derived'
  id: string
  filename: string
  format: string
  bytes: number
  importedAt: string
  thumbnailUrl: string
  previewUrl: string
  previewSource: 'image' | 'embedded' | 'decoded'
}

export interface LinearAsset {
  preparedMasks?: import('./hdr').PreparedMaskPresentation
  maskGeometry?: import('./mask-geometry').MaskGeometry
  hdr?: HdrWorkingAsset
  url?: string
  byteLength: number
  sha256: string
  transform: DisplayTransform
}
export interface HdrPreview extends Omit<FullPreview, 'format'> {
  firstSurfacePolicy?: import('./resource-policy').ResourcePolicySnapshot
  firstSurfaceLineage?: { parentWorkingKey: string; workingSha256: string }
  firstSurfaceDecline?: string
  format: 'hdr-working'
  linear: LinearAsset & { hdr: HdrWorkingAsset; url: string }
}
export type DisplayPreview = FullPreview | HdrPreview

export interface FullPreview {
  /** The selected prepared RAW can reopen its pre-point parent for Fit edits. */
  editableTextureFit?: true
  preparedMaskStack?: {
    readonly key: string
    readonly consumed: 'global-and-local-point-v1'
    readonly parentSha256: string
  }
  maskGeometry?: import('./mask-geometry').MaskGeometry
  /** This prepared source contains spatial edits; Before needs its original lineage. */
  requiresUnfilteredComparison?: true
  workingSource?: import('./prepared-comparison').PreparedPreviewSourceRef
  comparisonOf?: import('./prepared-comparison').PreparedComparisonIdentity
  /** A revision-checked uncropped source leased for transient framing. */
  sourceSpace?: 'uncropped'
  crop?: import('./crop').CropGeometry
  sourceRef?: import('./prepared-source').PreparedHdrSourceRef
  adjustments?: AdjustmentParameters
  linear?: LinearAsset
  settingsRevision?: number
  appliedCorrections?: LensSettings
  photoId: string
  requestId: string
  url: string
  width: number
  height: number
  format: 'rgba8-srgb'
  byteLength: number
  sha256: string
  renderId: string
  placeholderUrl?: string
}

export type PhotoReference = Pick<Photo, 'id' | 'filename'>

export interface PhotoPage {
  photos: Photo[]
  total: number
}

export interface BackgroundTask {
  editApplication?: {
    applied: number
    unchanged: number
    conflict: number
    unavailable: number
    failed: number
  }
  exportWorkerProgress?: import('./export').ExportWorkerProgressSnapshot
  mergeMeasurements?: import('./merge').MergeMeasurements
  kind: 'open' | 'import' | 'delete' | 'merge' | 'capture-grouping' | 'export' | 'edit-application'
  export?: {
    exported: number
    skipped: number
    failed: number
    cancelled: number
    destinationId: string
    destinationLabel: string
  }
  phase?: string
  resultPhotoId?: string
  id: string
  title: string
  status: 'running' | 'cancelling' | 'completed' | 'cancelled' | 'failed'
  detail?: string
  progress?: { completed: number; total: number; unit: 'bytes' | 'items' }
  items?: { completed: number; total: number; label: string }
  errorCount: number
  outcomes?: { processed: number; imported: number; duplicates: number; failed: number }
  transfer?: {
    copied: number
    prepared: number
    bytes: number
    totalBytes: number
    bytesPerSecond: number
  }
  waitingReason?:
    'foreground' | 'library-operation' | 'export' | 'pipeline-capacity' | 'raw-fallback'
  skippedAfterDeletion?: number
  unprocessed?: number
  importMeasurements?: {
    copyActiveMs: number
    preparationMs: number
    firstPublicationMs?: number
    stagingPeakBytes: number
    inFlightPeak: number
  }
  finishedAt?: number
}

export interface TaskErrorPage {
  errors: { filename: string; message: string }[]
  total: number
}

export type CandidateStatus =
  'unchecked' | 'processing' | 'ready' | 'duplicate' | 'error' | 'imported' | 'skipped'
export interface ImportCandidate {
  id: string
  filename: string
  relativePath: string
  bytes: number
  status: CandidateStatus
  selected: boolean
  alreadyImported?: boolean
  thumbnailUrl?: string
  thumbnailState: 'idle' | 'loading' | 'ready' | 'error'
  heic?: import('./lens').HeicMetadata
  thumbnailMessage?: string
  message?: string
}

export type ImportVerificationMode = 'camera-fast' | 'full'

export interface ImportReview {
  destinationFolderId?: string
  destination?: string
  sessionId: string
  source: string
  sourceError?: string
  checkingPrevious?: string
  onlyMissing?: boolean
  verificationMode?: ImportVerificationMode
  verificationPending?: boolean
  alreadyImported: number
  alreadyImportedBytes: number
  phase: 'scanning' | 'review' | 'importing' | 'complete' | 'cancelled'
  candidates: ImportCandidate[]
  total: number
  selected: number
  selectedBytes: number
  totalBytes: number
  orderingRevision: number
  contentRevision: number
  selectionRevision: number
  ready: number
  unchecked: number
  duplicates: number
  errors: number
  imported: number
  skipped: number
  firstImportedId?: string
}

export type ImportReviewSummary = Omit<ImportReview, 'candidates'>
export interface ImportReviewChunk {
  sessionId: string
  offset: number
  orderingRevision: number
  contentRevision: number
  selectionRevision: number
  candidates: ImportCandidate[]
}
export interface ImportReviewLocation {
  orderingRevision: number
  index: number
  candidate: ImportCandidate
}
export interface ReviewThumbnailRequest {
  generation: number
  visible: string[]
  lookahead: string[]
}

export interface LibraryEvent {
  editSaveStatus?: import('./status-bar').EditSaveStatus
  depthDraft?: { photoId: string; draft: import('./depth-blur').DepthDraft | null }
  editCheckpointsChanged?: { photoId: string }
  presetsChanged?: boolean
  editsChanged?: { photoId: string; revision: number; followAgent?: boolean }
  lensChanged?: { photoId: string; revision: number }
  geometryChanged?: { photoId: string; revision: number }
  sourceChanged?: { photoId: string; revision: number; rasterOverlayOnly?: true }
  sessionId?: string
  libraryChanged?: boolean
  tasksChanged?: boolean
  folderDiscoveryMessage?: string
  firstImportedId?: string
  removedFolderId?: string
  deletedIds?: string[]
  replacementId?: string
}

export { COLLECTION_CHUNK_SIZE } from './collections'

import type { NativeHdrMaskBridge } from './native-hdr-mask'
