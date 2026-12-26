import { acknowledgeFlush } from './flush'
import { contextBridge, ipcRenderer } from 'electron'
import { BrowseCatalogChangedError } from '../shared/browse'
import { CollectionChangedError } from '../shared/collections'
import type { AppInfo, IrodoriApi, LibraryEvent } from '../shared/contracts'
import { canUpdateNow, type UpdateView } from '../shared/desktop-updates'
import { MergeError, type MergeFailure } from '../shared/merge'

// Require the corresponding trusted click (including keyboard activation) in
// the isolated world. A renderer call or a synthetic click is not consent.
let updateClick: {
  event: MouseEvent
  button: HTMLButtonElement
  action?: string
  id?: string
} | null = null
let updateView: UpdateView | undefined
window.addEventListener(
  'click',
  (event) => {
    const button =
      event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>(
            '#status-update button, #update-control > button[data-update-action="update-now"]',
          )
        : null
    updateClick =
      event.isTrusted && button && !button.disabled
        ? { event, button, action: button.dataset.updateAction, id: button.dataset.offer }
        : null
  },
  true,
)
window.addEventListener('click', () => {
  updateClick = null
})

// Watch only the lifetime of this trusted action. Input can start a draft
// before any edit reaches main. Never swallow events or infer consent from
// inactivity; the only additional message this observer can send is a veto.
function updateNow(id: string) {
  const watch = new AbortController()
  const interrupt = (event: Event) => {
    if (!event.isTrusted) return
    watch.abort()
    // A changed document, expired offer or finished shutdown can retire it first.
    void ipcRenderer.invoke('updates:action', id, 'keep-editing').catch(() => {})
  }
  for (const type of ['pointerdown', 'keydown', 'click', 'beforeinput', 'wheel', 'drop'])
    window.addEventListener(type, interrupt, { capture: true, passive: true, signal: watch.signal })
  return ipcRenderer.invoke('updates:action', id, 'update-now').finally(() => watch.abort())
}

async function editTransferResult<T>(response: Promise<{ result: T; error?: string }>): Promise<T> {
  const value = await response
  if (value.error) throw new Error(value.error)
  return value.result
}

async function browseResult<T>(response: Promise<{ result: T; stale?: boolean }>): Promise<T> {
  const value = await response
  if (value.stale) throw new BrowseCatalogChangedError()
  return value.result
}

async function collectionResult<T>(response: Promise<{ result: T; stale?: boolean }>): Promise<T> {
  const value = await response
  if (value.stale) throw new CollectionChangedError()
  return value.result
}
async function mergeResult<T>(response: Promise<{ result: T; error?: MergeFailure }>): Promise<T> {
  const value = await response
  if (value.error) throw new MergeError(value.error)
  return value.result
}
const api: IrodoriApi = {
  getAgentSession: () => ipcRenderer.invoke('agent:state'),
  connectAgent: (choice) => ipcRenderer.invoke('agent:connect', choice),
  chooseAgentExecutable: () => ipcRenderer.invoke('agent:choose-executable'),
  writeAgentInput: (id, data) => ipcRenderer.invoke('agent:input', id, data),
  pasteAgentInput: (id, bracketed) => ipcRenderer.invoke('agent:paste', id, bracketed),
  copyAgentSelection: async (id, text) => {
    const result = await ipcRenderer.invoke('agent:copy-selection', id, text)
    if (result.error) throw new Error(result.error)
  },
  openAgentSignInLink: (id, url) => ipcRenderer.invoke('agent:sign-in-link', id, url),
  openAgentSignIn: (id) => ipcRenderer.invoke('agent:open-sign-in', id),
  copyAgentSignInLink: (id) => ipcRenderer.invoke('agent:copy-sign-in', id),
  resizeAgent: (id, columns, rows) => ipcRenderer.invoke('agent:resize', id, columns, rows),
  interruptAgent: (id) => ipcRenderer.invoke('agent:interrupt', id),
  acknowledgeAgentOutput: (id, sequence) => ipcRenderer.invoke('agent:ack', id, sequence),
  onAgentState: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      state: import('../shared/agent').AgentSessionState,
    ) => listener(state)
    ipcRenderer.on('agent:state-changed', handler)
    return () => ipcRenderer.removeListener('agent:state-changed', handler)
  },
  onAgentOutput: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      output: import('../shared/agent').AgentOutput,
    ) => listener(output)
    ipcRenderer.on('agent:output', handler)
    return () => ipcRenderer.removeListener('agent:output', handler)
  },
  onAgentContextQuery: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, token: string) => {
      void Promise.resolve()
        .then(listener)
        .then(
          (value) => ipcRenderer.send('agent:context-reply', token, value),
          (error) => ipcRenderer.send('agent:context-reply', token, undefined, String(error)),
        )
    }
    ipcRenderer.on('agent:context-query', handler)
    return () => ipcRenderer.removeListener('agent:context-query', handler)
  },
  onAgentNavigation: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      token: string,
      target: import('../shared/agent').AgentNavigation | null,
    ) => {
      void Promise.resolve()
        .then(() => listener(target))
        .then(
          () => ipcRenderer.send('agent:navigated', token),
          (error) => ipcRenderer.send('agent:navigated', token, String(error)),
        )
    }
    ipcRenderer.on('agent:navigate', handler)
    return () => ipcRenderer.removeListener('agent:navigate', handler)
  },
  getResourceSettings: () => ipcRenderer.invoke('resources:get-settings'),
  setResourceSettings: (value) => ipcRenderer.invoke('resources:set-settings', value),
  getResourcePolicy: (adapter) => ipcRenderer.invoke('resources:get-policy', adapter),
  onImageResourceQuery: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, token: string, scope?: string) => {
      void Promise.resolve()
        .then(() => listener(scope === 'replace-editor-raster' ? scope : 'all'))
        .then(
          ({ reservation, adapter }) =>
            ipcRenderer.send('resources:image-reply', token, reservation, undefined, adapter),
          (error) => ipcRenderer.send('resources:image-reply', token, undefined, String(error)),
        )
    }
    ipcRenderer.on('resources:image-query', handler)
    return () => {
      ipcRenderer.removeListener('resources:image-query', handler)
    }
  },
  getExportCapabilities: () => ipcRenderer.invoke('export:capabilities'),
  getExportPreferences: () => ipcRenderer.invoke('export:preferences'),
  chooseExportDestination: () => ipcRenderer.invoke('export:choose-destination'),
  prepareExport: (ids) => ipcRenderer.invoke('export:prepare', ids),
  disposeExportPreparation: (id) => ipcRenderer.invoke('export:dispose', id),
  requestOutputProof: (request) => ipcRenderer.invoke('export:proof', request),
  cancelOutputProof: (token) => ipcRenderer.invoke('export:proof-cancel', token),
  releaseOutputProof: (id) => ipcRenderer.invoke('export:proof-release', id),
  startExport: (request) => ipcRenderer.invoke('export:start', request),
  getExportResults: (id, offset = 0) => ipcRenderer.invoke('export:results', id, offset),
  showExportFolder: (id) => ipcRenderer.invoke('export:show-folder', id),
  getCollectionPolicy: () => ipcRenderer.invoke('collections:policy'),
  getWorkspaceState: () => ipcRenderer.invoke('workspace:get'),
  saveWorkspaceState: (change) => ipcRenderer.invoke('workspace:save', change),
  onFlushWorkspace: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, token: string) => {
      acknowledgeFlush(listener, (error) => ipcRenderer.send('workspace:flushed', token, error))
    }
    ipcRenderer.on('workspace:flush', handler)
    return () => ipcRenderer.removeListener('workspace:flush', handler)
  },
  getGallerySummary: (ids = [], folderId) => ipcRenderer.invoke('gallery:summary', ids, folderId),
  getGalleryChunk: (offset, revision) =>
    collectionResult(ipcRenderer.invoke('gallery:chunk', offset, revision)),
  getReviewSummary: (id) => ipcRenderer.invoke('review:summary', id),
  getReviewChunk: (id, offset, revision) =>
    collectionResult(ipcRenderer.invoke('review:chunk', id, offset, revision)),
  locateReviewCandidate: (id, candidate, revision) =>
    collectionResult(ipcRenderer.invoke('review:locate', id, candidate, revision)),
  getBrowseSummary: (query, selectedIds = []) =>
    ipcRenderer.invoke('browse:summary', query, selectedIds),
  getBrowseChunk: (query, offset = 0, revision) =>
    browseResult(ipcRenderer.invoke('browse:chunk', query, offset, revision)),
  locateBrowsePhoto: (query, id, revision) =>
    browseResult(ipcRenderer.invoke('browse:locate', query, id, revision)),
  getBrowseRange: (query, from, to) => ipcRenderer.invoke('browse:range', query, from, to),
  getBrowseSection: (query, key) => ipcRenderer.invoke('browse:section', query, key),
  openDepthBlur: (photoId, revision, draftId) =>
    editTransferResult(ipcRenderer.invoke('depth:open', photoId, revision, draftId)),
  editDepthBlur: (target, action) =>
    editTransferResult(ipcRenderer.invoke('depth:edit', target, action)),
  getDepthBlurSurface: (target, knownBase) =>
    editTransferResult(ipcRenderer.invoke('depth:surface', target, knownBase)),
  requestDepthBlurOverlayPhoto: (target, token, reservation) =>
    editTransferResult(ipcRenderer.invoke('depth:overlay-photo', target, token, reservation)),
  requestDepthBlurFrame: (target, token, rendition, reservation) =>
    editTransferResult(ipcRenderer.invoke('depth:frame', target, token, rendition, reservation)),
  releaseDepthBlur: (photoId, draftId) =>
    editTransferResult(ipcRenderer.invoke('depth:release', photoId, draftId)),
  getRetouchStatus: (photoId, revision) =>
    editTransferResult(ipcRenderer.invoke('retouch:status', photoId, revision)),
  setRetouchEnabled: (enabled) => editTransferResult(ipcRenderer.invoke('retouch:enable', enabled)),
  setRetouchPhoto: (photoId) => editTransferResult(ipcRenderer.invoke('retouch:photo', photoId)),
  prepareRetouch: (request) => editTransferResult(ipcRenderer.invoke('retouch:prepare', request)),
  generateRetouch: (id) => editTransferResult(ipcRenderer.invoke('retouch:generate', id)),
  setRetouchColorMatch: (id, enabled) =>
    editTransferResult(ipcRenderer.invoke('retouch:color-match', id, enabled)),
  cancelRetouch: (id, scope) => editTransferResult(ipcRenderer.invoke('retouch:cancel', id, scope)),
  refineRetouchTexture: (id) =>
    editTransferResult(ipcRenderer.invoke('retouch:refine-texture', id)),
  discardRetouchTexture: (id) =>
    editTransferResult(ipcRenderer.invoke('retouch:discard-texture', id)),
  previewRetouch: (id, token, variant) =>
    editTransferResult(ipcRenderer.invoke('retouch:preview', id, token, variant)),
  applyRetouch: (id, token) => editTransferResult(ipcRenderer.invoke('retouch:apply', id, token)),
  updateRetouch: (request) => editTransferResult(ipcRenderer.invoke('retouch:update', request)),
  onRetouchProgress: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      progress: import('../shared/retouch').RetouchProgress,
    ) => callback(progress)
    ipcRenderer.on('retouch:progress', handler)
    return () => {
      ipcRenderer.removeListener('retouch:progress', handler)
    }
  },
  onRetouchProposal: (callback) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      proposal: import('../shared/retouch').RetouchProposal,
    ) => callback(proposal)
    ipcRenderer.on('retouch:proposal', handler)
    return () => {
      ipcRenderer.removeListener('retouch:proposal', handler)
    }
  },
  reportForegroundActivity: (activity) => ipcRenderer.invoke('foreground:activity', activity),
  getPhotoActionsContext: (id, selectedIds) =>
    ipcRenderer.invoke('photo-actions:context', id, selectedIds),
  listStacks: () => ipcRenderer.invoke('stacks:list'),
  getPhotoStack: (id) => ipcRenderer.invoke('stacks:photo', id),
  getStackMembers: (id, offset = 0) => ipcRenderer.invoke('stacks:members', id, offset),
  getStackSnapshot: (id, revision) => ipcRenderer.invoke('stacks:snapshot', id, revision),
  groupPhotos: (ids, coverId, revision) =>
    ipcRenderer.invoke('stacks:group', ids, coverId, revision),
  ungroupStack: (id, revision) => ipcRenderer.invoke('stacks:ungroup', id, revision),
  removeFromStack: (id, revision) => ipcRenderer.invoke('stacks:remove', id, revision),
  setStackCover: (id, photoId, revision) =>
    ipcRenderer.invoke('stacks:cover', id, photoId, revision),
  setStackExpanded: (id, expanded, revision) =>
    ipcRenderer.invoke('stacks:expand', id, expanded, revision),
  listGallery: (offset = 0, selectedIds = []) =>
    ipcRenderer.invoke('gallery:list', offset, selectedIds),
  locateGalleryPhoto: (id, direction = 0, revision, folderId) =>
    collectionResult(ipcRenderer.invoke('gallery:locate', id, direction, revision, folderId)),
  getGalleryRange: (from, to, folderId) => ipcRenderer.invoke('gallery:range', from, to, folderId),
  groupCaptureSequences: () => ipcRenderer.invoke('stacks:capture-scan'),
  getActiveMergeReview: () => mergeResult(ipcRenderer.invoke('merge:active')),
  getMergeDiagnostics: (id, revision) =>
    mergeResult(ipcRenderer.invoke('merge:diagnostics', id, revision)),
  createMergeReview: (ids, mode) => mergeResult(ipcRenderer.invoke('merge:create', ids, mode)),
  updateMergeReview: (id, revision, settings) =>
    mergeResult(ipcRenderer.invoke('merge:update', id, revision, settings)),
  requestMergePreview: (id, revision) =>
    mergeResult(ipcRenderer.invoke('merge:preview', id, revision)),
  chooseMergeDestination: (id) => ipcRenderer.invoke('merge:choose-destination', id),
  startMerge: (id, revision, token) =>
    mergeResult(ipcRenderer.invoke('merge:start', id, revision, token)),
  disposeMergeReview: (id) => mergeResult(ipcRenderer.invoke('merge:dispose', id)),
  getMergeProvenance: (id) => mergeResult(ipcRenderer.invoke('merge:provenance', id)),
  getPreviewDiagnostics: () => ipcRenderer.invoke('preview:diagnostics'),
  reportPreviewPresentation: (value) => ipcRenderer.invoke('preview:presentation', value),
  getDisplayState: () => ipcRenderer.invoke('display:get'),
  refreshPreviewDisplay: () => ipcRenderer.invoke('display:refresh-probe'),
  setPreviewPreference: (preference) => ipcRenderer.invoke('display:preference', preference),
  reportDisplayCapabilities: (capabilities) =>
    ipcRenderer.invoke('display:capabilities', capabilities),
  onDisplayState: (listener) => {
    const handler = (_: Electron.IpcRendererEvent, state: Parameters<typeof listener>[0]) =>
      listener(state)
    ipcRenderer.on('display:state', handler)
    return () => {
      ipcRenderer.removeListener('display:state', handler)
    }
  },
  onDisplayRefresh: (listener) => {
    const handler = () => listener()
    ipcRenderer.on('display:refresh', handler)
    return () => {
      ipcRenderer.removeListener('display:refresh', handler)
    }
  },
  onWindowBlur: (listener) => {
    const handler = () => listener()
    ipcRenderer.on('window:blur', handler)
    return () => {
      ipcRenderer.removeListener('window:blur', handler)
    }
  },
  getEditClipboard: () => ipcRenderer.invoke('edits:clipboard'),
  listEditCheckpoints: (photoId, query) =>
    editTransferResult(ipcRenderer.invoke('checkpoints:list', photoId, query)),
  getEditCheckpoint: (photoId, id) =>
    editTransferResult(ipcRenderer.invoke('checkpoints:get', photoId, id)),
  createEditCheckpoint: (request) =>
    editTransferResult(ipcRenderer.invoke('checkpoints:create', request)),
  renameEditCheckpoint: (request) =>
    editTransferResult(ipcRenderer.invoke('checkpoints:rename', request)),
  deleteEditCheckpoint: (request) =>
    editTransferResult(ipcRenderer.invoke('checkpoints:delete', request)),
  restoreEditCheckpoint: (request) =>
    editTransferResult(ipcRenderer.invoke('checkpoints:restore', request)),
  prepareEditComparison: (request) =>
    editTransferResult(ipcRenderer.invoke('edit-comparison:prepare', request)),
  requestEditComparisonFrame: (photoId, sessionId, member, requestId, rendition, reservation) =>
    editTransferResult(
      ipcRenderer.invoke(
        'edit-comparison:frame',
        photoId,
        sessionId,
        member,
        requestId,
        rendition,
        reservation,
      ),
    ),
  getEditComparisonPreview: (photoId, sessionId, inspection) =>
    editTransferResult(
      ipcRenderer.invoke('edit-comparison:inspect', photoId, sessionId, inspection),
    ),
  disposeEditComparison: (photoId, sessionId) =>
    editTransferResult(ipcRenderer.invoke('edit-comparison:dispose', photoId, sessionId)),
  listPresets: (query) => editTransferResult(ipcRenderer.invoke('presets:list', query)),
  getPreset: (id) => editTransferResult(ipcRenderer.invoke('presets:get', id)),
  createPreset: (request) => editTransferResult(ipcRenderer.invoke('presets:create', request)),
  updatePreset: (request) => editTransferResult(ipcRenderer.invoke('presets:update', request)),
  deletePreset: (request) => editTransferResult(ipcRenderer.invoke('presets:delete', request)),
  preparePresetApplication: (request) =>
    editTransferResult(ipcRenderer.invoke('presets:prepare', request)),
  startPresetApplication: (id) => editTransferResult(ipcRenderer.invoke('presets:start', id)),
  disposePresetPreparation: (id) => ipcRenderer.invoke('presets:dispose', id),
  copyEdits: (id) => editTransferResult(ipcRenderer.invoke('edits:copy', id)),
  preparePasteEdits: (request) =>
    editTransferResult(ipcRenderer.invoke('edits:paste-prepare', request)),
  disposePastePreparation: (id) => ipcRenderer.invoke('edits:paste-dispose', id),
  startPasteEdits: (id) => editTransferResult(ipcRenderer.invoke('edits:paste-start', id)),
  getEditApplicationResults: (id, offset = 0) =>
    ipcRenderer.invoke('edits:paste-results', id, offset),
  onFlushEdits: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      token: string,
      scope: import('../shared/edits').EditFlushScope,
    ) => {
      acknowledgeFlush(
        () => listener(scope),
        (error) => ipcRenderer.send('edits:flushed', token, error),
      )
    }
    ipcRenderer.on('edits:flush', handler)
    return () => {
      ipcRenderer.removeListener('edits:flush', handler)
    }
  },
  getPhotoStatistics: async (
    id: string,
    revision: number,
    request?: import('../shared/hdr-statistics').HdrAnalysisRequest,
  ) => {
    const result = await ipcRenderer.invoke('statistics:get', id, revision, request)
    if (result.error) throw new Error(result.error)
    return result.statistics
  },
  getEdits: (id) => ipcRenderer.invoke('edits:get', id),
  getEditRecipe: (id) => ipcRenderer.invoke('edits:recipe', id),
  getEditCapabilities: () => ipcRenderer.invoke('edits:capabilities'),
  getEditingGuidance: (request) => ipcRenderer.invoke('agent:guidance', request),
  getPhotoPresentationContext: async (request) => {
    const reply = await ipcRenderer.invoke('agent:presentation', request)
    if (reply.error) throw new Error(reply.error)
    return reply.result
  },
  getPhotoDiagnostics: async (requestId, request) => {
    const reply = await ipcRenderer.invoke('diagnostics:inspect', requestId, request)
    if (reply.error) throw new Error(reply.error)
    return reply.result
  },
  cancelPhotoDiagnostics: (requestId) => ipcRenderer.invoke('diagnostics:cancel', requestId),
  getMaskPreview: async (request) => {
    const reply = await ipcRenderer.invoke('masks:preview', request)
    if (reply.error) throw new Error(reply.error)
    return reply.result
  },
  sampleCurveTone: async (id, revision, sample) => {
    const result = await ipcRenderer.invoke('curves:sample', id, revision, sample)
    if (result.error) throw new Error(result.error)
    return result.sample
  },
  getCropContext: async (id, revision) => {
    const result = await ipcRenderer.invoke('crop:context', id, revision)
    if (result.error) throw new Error(result.error)
    return result.context
  },
  getPreviewContext: async (id, revision) => {
    const result = await ipcRenderer.invoke('preview:context', id, revision)
    if (result.error) throw new Error(result.error)
    return result.context
  },
  proposeWhiteBalance: async (id, revision, sample) => {
    const result = await ipcRenderer.invoke('white-balance:propose', id, revision, sample)
    if (result.error) throw new Error(result.error)
    return result.proposal
  },
  getPhotoPixel: async (id, revision, x, y, request) => {
    const result = await ipcRenderer.invoke('pixel:get', id, revision, x, y, request)
    if (result.error) throw new Error(result.error)
    return result.pixel
  },
  getObjectSelectionContext: (id, revision) =>
    editTransferResult(ipcRenderer.invoke('selection:context', id, revision)),
  createObjectSelection: (request) =>
    editTransferResult(ipcRenderer.invoke('selection:create', request)),
  acceptObjectSelection: (request) =>
    editTransferResult(ipcRenderer.invoke('selection:accept', request)),
  cancelObjectSelection: (id) => ipcRenderer.invoke('selection:cancel', id),
  prepareMaskCoverage: async (request) => {
    const reply = await ipcRenderer.invoke('masks:coverage', request)
    if (reply.error) throw new Error(reply.error)
    return reply.result
  },
  cancelMaskCoverage: (id, requestId) => ipcRenderer.invoke('masks:coverage-cancel', id, requestId),
  getMaskContext: (id, revision) => ipcRenderer.invoke('masks:context', id, revision),
  sampleMaskRange: async (request) => {
    const reply = await ipcRenderer.invoke('masks:range-sample', request)
    if (reply.error) throw new Error(reply.error)
    return reply.result
  },
  mutateMasks: (id, revision, mutation) =>
    editTransferResult(ipcRenderer.invoke('masks:mutate', id, revision, mutation)),
  cancelUpscaling: (id, token) => ipcRenderer.invoke('edits:cancel-upscaling', id, token),
  updateEdits: (id, patch, revision, token, fit) =>
    editTransferResult(ipcRenderer.invoke('edits:update', id, patch, revision, token, fit)),
  getEditHistory: (id) => ipcRenderer.invoke('edits:history', id),
  undoEdit: (id, revision) => editTransferResult(ipcRenderer.invoke('edits:undo', id, revision)),
  redoEdit: (id, revision) => editTransferResult(ipcRenderer.invoke('edits:redo', id, revision)),
  getLensSettings: (id) => ipcRenderer.invoke('lens:get', id),
  updateLensSettings: (id, kind, enabled) =>
    editTransferResult(ipcRenderer.invoke('lens:update', id, kind, enabled)),
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke('app:get-info'),
  startDesktopUpdates: async () => {
    const result = await ipcRenderer.invoke('updates:start')
    updateView = result.view
    return result
  },
  onDesktopUpdates: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, view: UpdateView) => {
      updateView = view
      listener(view)
    }
    ipcRenderer.on('updates:changed', handler)
    return () => ipcRenderer.removeListener('updates:changed', handler)
  },
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  setAutomaticUpdates: (enabled) => ipcRenderer.invoke('updates:automatic', enabled),
  dismissUpdate: (id, choice) => ipcRenderer.invoke('updates:dismiss', id, choice),
  openUpdateLink: (id, link) => {
    const click = updateClick
    updateClick = null
    if (
      !click?.event.eventPhase ||
      click.button.dataset.updateLink !== link ||
      updateView?.offer?.id !== id
    )
      return Promise.reject(new Error('Choose an update link to open it.'))
    return ipcRenderer.invoke('updates:link', id, link)
  },
  actOnUpdate: (id, action) => {
    const click = updateClick
    updateClick = null
    const offer = updateView?.offer
    if (
      !click?.event.eventPhase ||
      click.action !== action ||
      click.id !== id ||
      !offer?.install ||
      offer.id !== id ||
      !click.button.isConnected
    )
      return Promise.reject(new Error('Choose an action on the current update.'))
    if (action === 'update-now') {
      if (
        !canUpdateNow(offer) ||
        !click.button.matches('#update-control > button') ||
        !click.button.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
        click.button.textContent !== 'Update & restart'
      )
        return Promise.reject(new Error('Choose Update & restart for a routine release.'))
      return updateNow(id)
    }
    if (action === 'download' || action === 'restart') {
      const sheet = click.button.closest('#status-update')
      const warnings = sheet?.querySelectorAll<HTMLElement>('[data-migration-warning]')
      const expected = offer.changes.filter((entry) => entry.migrationWarning)
      if (
        !warnings ||
        expected.length !== warnings.length ||
        expected.some(
          (entry, i) =>
            !warnings[i].checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
            warnings[i].textContent !== `${entry.version} · ${entry.migrationWarning}`,
        )
      )
        return Promise.reject(new Error('Review the update warnings first.'))
    }
    return ipcRenderer.invoke('updates:action', id, action)
  },
  getPerformanceSample: () => ipcRenderer.invoke('app:performance-sample'),
  getEditSaveStatus: () => ipcRenderer.invoke('edits:save-status'),
  dismissEditSaveFailure: (attempt) => ipcRenderer.invoke('edits:dismiss-save-failure', attempt),
  listPhotos: (offset = 0) => ipcRenderer.invoke('library:list', offset),
  getEditedView: (ref, exactOnly) => ipcRenderer.invoke('preview:edited-view', ref, exactOnly),
  saveEditedView: (ref, pixels, bins, provisional) =>
    ipcRenderer.invoke('preview:save-edited-view', ref, pixels, bins, provisional),
  prepareIdleView: async (parent, id, revision, token, reservation, toggle) => {
    const result = await ipcRenderer.invoke(
      'preview:idle-view',
      parent,
      id,
      revision,
      token,
      reservation,
      toggle,
    )
    if (result.error) throw new Error(result.error)
    return result.preview
  },
  requestHdrPreview: async (
    id,
    token,
    regenerate = false,
    mode = 'hdr',
    firstSurface,
    rendererReservation,
    fit,
  ) => {
    const result = await ipcRenderer.invoke(
      'preview:hdr',
      id,
      token,
      regenerate,
      mode,
      firstSurface,
      rendererReservation,
      fit,
    )
    if (result.error) throw new Error(result.error)
    return result.preview
  },
  requestEditingPreview: async (id, token, parentRequestId) => {
    const result = await ipcRenderer.invoke('preview:editing', id, token, parentRequestId)
    if (result.error) throw new Error(result.error)
    return result.preview
  },
  requestComparisonPreview: async (after, token, revision) => {
    const result = await ipcRenderer.invoke('preview:comparison', after, token, revision)
    if (result.error) throw new Error(result.error)
    return result.preview
  },
  requestCropPreview: async (id, token, revision) => {
    const result = await ipcRenderer.invoke('preview:crop-source', id, token, revision)
    if (result.error) throw new Error(result.error)
    return result.preview
  },
  requestFullPreview: async (id, token, regenerate = false) => {
    const result = await ipcRenderer.invoke('preview:request', id, token, regenerate)
    if (result.error) throw new Error(result.error)
    return result.preview
  },
  releaseFullPreview: (token) => ipcRenderer.invoke('preview:release', token),
  updateFitViewport: (token, extent) => ipcRenderer.invoke('preview:fit-viewport', token, extent),
  fitGesture: (token, active) => ipcRenderer.invoke('preview:fit-gesture', token, active),
  editFit: (token, edit) => ipcRenderer.invoke('preview:edit-fit', token, edit),
  onInteractiveFit: (listener, sourceReady) => {
    const receive = (
      _event: Electron.IpcRendererEvent,
      offer: import('../shared/edited-view').InteractiveFit,
    ) => listener(offer)
    const ready = (
      _event: Electron.IpcRendererEvent,
      source: import('../shared/edited-view').FitSourceReady,
    ) => sourceReady?.(source)
    ipcRenderer.on('preview:interactive-fit', receive)
    if (sourceReady) ipcRenderer.on('preview:fit-source-ready', ready)
    return () => {
      ipcRenderer.removeListener('preview:interactive-fit', receive)
      ipcRenderer.removeListener('preview:fit-source-ready', ready)
    }
  },
  onHdrFirstSurface: (listener) => {
    const receive = (
      _event: Electron.IpcRendererEvent,
      offer: import('../shared/hdr-first-surface').HdrFirstSurfaceOffer,
    ) => listener(offer)
    ipcRenderer.on('preview:first-surface', receive)
    return () => ipcRenderer.removeListener('preview:first-surface', receive)
  },
  releaseHdrFirstSurface: (requestId, surfaceId) =>
    ipcRenderer.invoke('preview:first-surface-release', requestId, surfaceId),
  getHdrMaskBackend: () => ipcRenderer.invoke('preview:hdr-mask-backend'),
  renderHdrMask: (request) => ipcRenderer.invoke('preview:hdr-mask-render', request),
  cancelHdrMask: (sessionId, requestId) =>
    ipcRenderer.invoke('preview:hdr-mask-cancel', sessionId, requestId),
  releaseHdrMask: (sessionId, maskId) =>
    ipcRenderer.invoke('preview:hdr-mask-release', sessionId, maskId),
  requestCachedFullPreview: async (id, token) => {
    const result = await ipcRenderer.invoke('preview:cached', id, token)
    if (result.error) throw new Error(result.error)
    return result.preview
  },
  deletePhotos: (ids) => ipcRenderer.invoke('library:delete', ids),
  listTasks: () => ipcRenderer.invoke('tasks:list'),
  cancelTask: (id) => ipcRenderer.invoke('tasks:cancel', id),
  dismissTask: (id) => ipcRenderer.invoke('tasks:dismiss', id),
  getTaskErrors: (id, offset = 0) => ipcRenderer.invoke('tasks:errors', id, offset),
  listImportDevices: async () => {
    const result = await ipcRenderer.invoke('library:devices')
    if (result.error) throw new Error(result.error)
    return result.devices
  },
  chooseDevice: (id, searchEntireDevice, onlyMissing = true, verificationMode = 'camera-fast') =>
    ipcRenderer.invoke('library:device', id, searchEntireDevice, onlyMissing, verificationMode),
  requestReviewThumbnails: (id, ids) => ipcRenderer.invoke('library:thumbnails', id, ids),
  openPhotoSources: (kind, recursive) =>
    ipcRenderer.invoke('library:open-sources', kind, recursive),
  listPhotoFolders: () => ipcRenderer.invoke('library:folders'),
  getFolderStatistics: () => ipcRenderer.invoke('library:folder-statistics'),
  prepareFolderRemoval: (id) => ipcRenderer.invoke('library:prepare-folder-removal', id),
  removePhotoFolder: (id, token) => ipcRenderer.invoke('library:remove-folder', id, token),
  refreshPhotoFolders: (availabilityOnly = false) =>
    ipcRenderer.invoke('library:refresh-folders', availabilityOnly),
  locatePhotoFolder: (id) => ipcRenderer.invoke('library:locate-folder', id),
  setFolderWatching: (id, watching) => ipcRenderer.invoke('library:set-folder-watch', id, watching),
  chooseImportDestination: (id) => ipcRenderer.invoke('library:import-destination', id),
  chooseSource: (kind, recursive) => ipcRenderer.invoke('library:choose', kind, recursive),
  getReview: (id, offset = 0) => ipcRenderer.invoke('library:review', id, offset),
  selectCandidates: (id, ids, selected) => ipcRenderer.invoke('library:select', id, ids, selected),
  setImportOnlyMissing: (id, enabled) => ipcRenderer.invoke('library:only-missing', id, enabled),
  setImportVerificationMode: (id, mode) =>
    ipcRenderer.invoke('library:verification-mode', id, mode),
  importSelected: (id) => ipcRenderer.invoke('library:import', id),
  cancelImport: (id) => ipcRenderer.invoke('library:cancel', id),
  disposeImport: (id) => ipcRenderer.invoke('library:dispose', id),
  onLibraryEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, event: LibraryEvent) => listener(event)
    ipcRenderer.on('library:event', handler)
    return () => {
      ipcRenderer.removeListener('library:event', handler)
    }
  },
}

contextBridge.exposeInMainWorld('irodori', Object.freeze(api))
