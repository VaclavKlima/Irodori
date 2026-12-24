import { useDepthBlur } from './hooks/useDepthBlur'
import { useObjectSelection } from './hooks/useObjectSelection'
import { configureCollections } from './collections/controller'
import type { AgentNavigation } from '../../shared/agent'
import { APP_NAME } from '../../shared/app-identity'
import { authoredGainMap } from '../../shared/lens'
import { useWorkspaceCheckpoint } from './hooks/useWorkspaceCheckpoint'
import {
  DEFAULT_INSPECTOR_SECTIONS,
  DEFAULT_CREATIVE_COLOR_SELECTION,
  DEFAULT_MASK_WORKSPACE,
  type MaskWorkspace,
  type CreativeColorSelection,
  type InspectorSections,
  type InspectorGroup,
  type ColorTab,
  type WorkspaceState,
} from '../../shared/workspace'
import { MergeDialog } from './components/MergeDialog'
import { PasteEditsDialog } from './components/PasteEditsDialog'
import { ExportDialog } from './components/ExportDialog'
import { SettingsDialog } from './components/SettingsDialog'
import type { ResourceSettings } from '../../shared/resource-policy'
import { groupMergeUnavailable, type MergeMode } from '../../shared/merge'
import type { PhotoActionId, PhotoActionsContext } from '../../shared/photo-actions'
import { PreviewDisplayControls } from './components/PreviewDisplayControls'
import { useDisplayState } from './hooks/useDisplayState'
import { usePreviewTools } from './hooks/usePreviewTools'
import { useEdits } from './hooks/useEdits'
import { useEditCheckpoints } from './hooks/useEditCheckpoints'
import { useMasks } from './hooks/useMasks'
import { useRetouch } from './hooks/useRetouch'
import { useMaskEdgeCoverage } from './hooks/useMaskEdgeCoverage'
import { useInspectionRegion } from './hooks/useInspectionRegion'
import { useEditorDiagnostics, type DiagnosticScope } from './hooks/useEditorDiagnostics'
import { useWhiteBalancePicker } from './hooks/useWhiteBalancePicker'
import { useToneCurves } from './hooks/useToneCurves'
import { useCrop } from './hooks/useCrop'
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import {
  MoreHorizontal,
  ArrowDownToLine,
  Download,
  Images,
  Redo2,
  Settings,
  SlidersHorizontal,
  TerminalSquare,
  Undo2,
} from 'lucide-react'
import {
  type AppInfo,
  type Photo,
  type PhotoReference,
  type BackgroundTask,
} from '../../shared/contracts'
import { Library } from './components/Library'
import { AllPhotos } from './components/AllPhotos'
import type { BrowsePhoto } from '../../shared/browse'
import { Inspector } from './components/Inspector'
import {
  DEFAULT_PRESET_WORKSPACE,
  type EditingPreset,
  type PresetWorkspace,
} from '../../shared/presets'
import { Console } from './components/Console'
import { WorkspaceErrors } from './components/WorkspaceErrors'
import { OpenPhotoActions } from './components/OpenPhotoActions'
import { usePhotoFolders, type PhotoOpenMode } from './hooks/usePhotoFolders'
import { ImportDialog } from './components/ImportDialog'
import { TaskCenter } from './components/TaskCenter'
import { AboutControl, UpdateControl } from './components/DesktopUpdates'
import { useDesktopUpdates } from './hooks/useDesktopUpdates'
import {
  PerformanceControl,
  PhotoSaveControl,
  type StatusPanel,
} from './components/StatusDisclosures'
import { useLibrary } from './hooks/useLibrary'
import { DeleteDialog } from './components/DeleteDialog'
import { PhotoContextMenu, type MenuInitialFocus } from './components/PhotoContextMenu'
import { PhotoPreview } from './components/PhotoPreview'
import { selectEditorPreviewPolicy } from '../../shared/editor-preview-policy'
import styles from './App.module.css'
import { imageResourceOwners } from './preview/image-resource-owners'
import { liveRendererImageBytes } from './preview/hdr-preview-resources'
import littleJizo from '../../../assets/app/icons/generated/icon-64.png'

interface MenuState {
  x: number
  y: number
  context: PhotoActionsContext
  toolbar: boolean
  initialFocus: MenuInitialFocus
}

interface MergeHandoff {
  taskId: string
  photoId: string | null
  automatic: boolean
  opening: boolean
}

const loadResourceSettings = () => window.irodori.getResourceSettings()
const saveResourceSettings = (settings: ResourceSettings) =>
  window.irodori.setResourceSettings(settings)

const comparisonModes = [
  ['before', 'Before', 'Show before edits (\\)'],
  ['after', 'After', 'Show current edits'],
  ['split', 'Split', 'Compare before and after (Y)'],
] as const

export function App() {
  useEffect(
    () =>
      window.irodori.onImageResourceQuery((scope) => {
        // The current photograph stays live during worker preparation. Only the subsequent
        // presentation phase replaces its owner; proofs, caches and pending drains still count.
        const replacing =
          scope === 'replace-editor-raster' ? imageResourceOwners.editorRaster : undefined
        return {
          reservation: liveRendererImageBytes(replacing?.owner, scope === 'replace-editor-raster'),
          adapter: replacing?.adapter ?? null,
        }
      }),
    [],
  )
  const recovery = useWorkspaceCheckpoint()
  const { checkpoint, patch: saveWorkspace } = recovery
  const [hydrated, setHydrated] = useState(false)
  const [recoveredState, setRecoveredState] = useState<WorkspaceState | null>(null)
  const [restoringPreview, setRestoringPreview] = useState<WorkspaceState['preview']>(null)
  const clearRecoveredPreview = useCallback(() => setRestoringPreview(null), [])
  const [editorFocusId, setEditorFocusId] = useState<string | null>(null)
  const [workspace, setWorkspace] = useState<'editor' | 'library'>('editor')
  const workspaceRef = useRef(workspace)
  const [mergeHandoffPhoto, setMergeHandoffPhoto] = useState<string | null>(null)
  const mergeHandoffRef = useRef<MergeHandoff | null>(null)
  const finishMergeHandoff = useCallback((handoff: MergeHandoff) => {
    if (mergeHandoffRef.current !== handoff) return
    mergeHandoffRef.current = null
    setMergeHandoffPhoto(null)
  }, [])
  const resumeEditing = useCallback(() => {
    const handoff = mergeHandoffRef.current
    if (!handoff?.automatic) return
    handoff.automatic = false
    setMergeHandoffPhoto(null)
  }, [])
  const switchWorkspace = (next: 'editor' | 'library') => {
    resumeEditing()
    workspaceRef.current = next
    setWorkspace(next)
  }
  const [browserPhoto, setBrowserPhoto] = useState<BrowsePhoto | null>(null)
  const browserPhotoRef = useRef<BrowsePhoto | null>(null)
  const focusBrowserPhoto = useCallback((photo: BrowsePhoto | null) => {
    browserPhotoRef.current = photo
    setBrowserPhoto(photo)
  }, [])
  const [mergeTargets, setMergeTargets] = useState<{ ids: string[]; mode: MergeMode } | null>(null)
  const [pasteTargets, setPasteTargets] = useState<string[] | null>(null)
  const [presetTargets, setPresetTargets] = useState<{
    ids: string[]
    preset: EditingPreset
  } | null>(null)
  const [presetWorkspace, setPresetWorkspace] = useState<PresetWorkspace>(DEFAULT_PRESET_WORKSPACE)
  const changePresetWorkspace = useCallback(
    (presets: PresetWorkspace) => {
      setPresetWorkspace(presets)
      saveWorkspace({ presets })
    },
    [saveWorkspace],
  )
  const [exportTargets, setExportTargets] = useState<string[] | null>(null)
  const [exportFocusedId, setExportFocusedId] = useState<string | null>(null)
  const [exportProofActive, setExportProofActive] = useState(false)
  const [preparingExport, setPreparingExport] = useState(false)
  const [tasks, setTasks] = useState<BackgroundTask[]>([])
  const [statusPanel, setStatusPanel] = useState<StatusPanel>(null)
  const updates = useDesktopUpdates(hydrated, setStatusPanel)
  const tasksOpen = statusPanel === 'tasks'
  const setTasksOpen = useCallback((open: boolean) => {
    setStatusPanel((current) => (open ? 'tasks' : current === 'tasks' ? null : current))
  }, [])
  const [importOpen, setImportOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [error, setError] = useState('')
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [followAgentEdits, setFollowAgentEdits] = useState(true)
  const [consoleHeight, setConsoleHeight] = useState<number | null>(null)
  const [editorConsoleHost, setEditorConsoleHost] = useState<HTMLDivElement | null>(null)
  const [libraryConsoleHost, setLibraryConsoleHost] = useState<HTMLDivElement | null>(null)
  const [inspectorGroup, setInspectorGroup] = useState<InspectorGroup>('light')
  const [maskWorkspace, setMaskWorkspace] = useState<MaskWorkspace>(DEFAULT_MASK_WORKSPACE)
  const changeMaskWorkspace = useCallback(
    (masks: MaskWorkspace) => {
      setMaskWorkspace(masks)
      saveWorkspace({ masks })
    },
    [saveWorkspace],
  )
  const [colorTab, setColorTab] = useState<ColorTab>('basic')
  const [hoverControls, setHoverControls] = useState(false)
  const [inspectorSections, setInspectorSections] = useState<InspectorSections>({
    ...DEFAULT_INSPECTOR_SECTIONS,
  })
  const [creativeColorSelection, setCreativeColorSelection] = useState<CreativeColorSelection>({
    ...DEFAULT_CREATIVE_COLOR_SELECTION,
  })
  const changeCreativeColorSelection = useCallback(
    (creativeColor: CreativeColorSelection) => {
      setCreativeColorSelection(creativeColor)
      saveWorkspace({ creativeColor })
    },
    [saveWorkspace],
  )
  const changeInspectorSections = useCallback(
    (inspector: InspectorSections) => {
      setInspectorSections(inspector)
      saveWorkspace({ inspector })
    },
    [saveWorkspace],
  )
  const consoleToggleRef = useRef<HTMLButtonElement>(null)
  const focusConsoleToggle = useCallback(() => consoleToggleRef.current?.focus(), [])
  const importButtonRef = useRef<HTMLButtonElement>(null)
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  const editorPreviewPolicy = selectEditorPreviewPolicy(appInfo?.platform ?? null)
  const library = useLibrary(setError, clearRecoveredPreview)
  const {
    total,
    position,
    photo,
    selected,
    refresh,
    onEvent,
    select,
    navigate,
    openPhoto,
    getSelection,
    hydrate,
  } = library
  const folders = usePhotoFolders(hydrated, setError)
  const source = photo?.sourceStatus
  const writable = !source || source === 'online'
  const sourceMissing = source === 'offline' || source === 'changed'
  const previewTools = usePreviewTools(photo?.id)
  const edits = useEdits(photo?.id, workspace === 'editor', writable, previewTools.fitSource)
  const checkpoints = useEditCheckpoints(photo?.id, edits, workspace === 'editor')
  const changeFolder = async (id?: string) => {
    try {
      await edits.flush()
      await library.setFolder(id)
    } catch (error) {
      setError(String(error))
    }
  }
  const reportFolderError = (error: unknown) => setError(String(error))
  const locateFolder = (id: string) => folders.locate(id).catch(reportFolderError)
  const openSources = async (mode: PhotoOpenMode) => {
    const opened = await folders.open(mode).catch(reportFolderError)
    if (opened) await changeFolder(opened.folderId)
  }
  const flushEdits = edits.flush
  const flushPresentationFailure = useCallback(() => {
    // Save the active draft before its input is disabled; useEdits owns history and errors.
    void flushEdits().catch(() => undefined)
  }, [flushEdits])
  const displayTarget = useDisplayState()
  const [interactivePhoto, setInteractivePhoto] = useState<string | null>(null)
  const crop = useCrop(
    edits,
    photo?.id,
    workspace === 'editor' &&
      writable &&
      !checkpoints.active &&
      !!photo &&
      !mergeTargets &&
      !importOpen &&
      !settingsOpen,
    !!photo && interactivePhoto === photo.id,
    (id, crop, revision, token) => window.irodori.updateEdits(id, { crop }, revision, token),
  )
  const whiteBalancePicker = useWhiteBalancePicker(
    edits,
    photo?.id,
    workspace === 'editor' &&
      writable &&
      !checkpoints.active &&
      !!photo &&
      !crop.active &&
      !crop.pending,
    !!photo && interactivePhoto === photo.id,
  )
  const toneCurves = useToneCurves(
    edits,
    photo?.id,
    workspace === 'editor' &&
      !checkpoints.active &&
      writable &&
      inspectorGroup === 'light' &&
      !!photo &&
      !crop.active &&
      !crop.pending &&
      !whiteBalancePicker.active &&
      !mergeTargets &&
      !importOpen &&
      !settingsOpen,
    !!photo && interactivePhoto === photo.id,
    displayTarget.mode === 'hdr' && !!edits.state?.hdrEligible,
  )
  const masks = useMasks(
    edits,
    photo?.id,
    workspace === 'editor' &&
      !checkpoints.active &&
      writable &&
      inspectorGroup === 'masks' &&
      !!photo &&
      !crop.active &&
      !crop.pending &&
      !whiteBalancePicker.active &&
      !mergeTargets &&
      !exportTargets &&
      !pasteTargets &&
      !presetTargets &&
      !preparingExport &&
      !tasksOpen &&
      !importOpen &&
      !settingsOpen,
    !!photo && interactivePhoto === photo.id,
    maskWorkspace,
    changeMaskWorkspace,
  )
  const maskEdgeCoverage = useMaskEdgeCoverage({
    photoId: photo?.id,
    revision: edits.state?.revision,
    confirmation: edits.state ?? undefined,
    enabled: workspace === 'editor' && !checkpoints.active && !!photo && edits.confirmed,
    parameters: masks.adjustments,
    selectedId:
      masks.workspace.overlayScope === 'selected-part'
        ? (masks.selectedComponentId ?? masks.selectedId)
        : masks.selectedId,
    overlayVisible: masks.overlayVisible,
    mutation: masks.coverageMutation,
  })
  const startCrop = async () => {
    if (!writable || !crop.supported || crop.pending || checkpoints.active) return
    objectSelection.close()
    inspection.close()
    masks.cancel()
    whiteBalancePicker.cancel()
    toneCurves.cancelTarget()
    previewTools.update({ mode: 'after' })
    setInspectorGroup('geometry')
    saveWorkspace({ inspectorGroup: 'geometry' })
    changeInspectorSections({ ...inspectorSections, crop: true })
    await crop.start()
  }
  const inspection = useInspectionRegion(
    photo?.id,
    edits.state,
    workspace === 'editor' &&
      !checkpoints.active &&
      !!photo &&
      interactivePhoto === photo.id &&
      !crop.active &&
      !crop.pending &&
      !mergeTargets &&
      !importOpen &&
      !settingsOpen &&
      !exportProofActive,
    edits.flush,
  )
  const selectionPhotoRef = useRef(photo?.id)
  useLayoutEffect(() => {
    selectionPhotoRef.current = photo?.id
  }, [photo?.id])
  const objectToolsReady =
    writable &&
    workspace === 'editor' &&
    !checkpoints.active &&
    !!photo &&
    interactivePhoto === photo.id &&
    !crop.active &&
    !crop.pending &&
    !whiteBalancePicker.active &&
    !mergeTargets &&
    !exportTargets &&
    !pasteTargets &&
    !presetTargets &&
    !preparingExport &&
    !tasksOpen &&
    !importOpen &&
    !settingsOpen &&
    !exportProofActive
  const depth = useDepthBlur(workspace === 'editor' ? photo?.id : undefined, edits, () => {
    inspection.close()
    masks.cancel()
    whiteBalancePicker.cancel()
    toneCurves.cancelTarget()
    previewTools.update({ mode: 'after' })
    setInspectorGroup('blur')
    saveWorkspace({ inspectorGroup: 'blur' })
  })
  const retouch = useRetouch({
    photoId: photo?.id,
    edits,
    active: workspace === 'editor',
    enabled: objectToolsReady && inspectorGroup === 'retouch',
    displayMode: displayTarget.mode,
    onActivate: () => {
      objectSelection.close()
      inspection.close()
      masks.cancel()
      whiteBalancePicker.cancel()
      toneCurves.cancelTarget()
      previewTools.update({ mode: 'after' })
      setInspectorGroup('retouch')
      saveWorkspace({ inspectorGroup: 'retouch' })
    },
    onSignIn: () => {
      setConsoleOpen(true)
      void window.irodori
        .getAgentSession()
        .then(async (session) => {
          if (session.status === 'connected' && session.signInAvailable)
            await window.irodori.openAgentSignIn(session.sessionId)
          else if (session.status !== 'connecting' && session.status !== 'connected') {
            const connected = await window.irodori.connectAgent('reconnect')
            if (connected.signInAvailable) await window.irodori.openAgentSignIn(connected.sessionId)
          }
        })
        .catch((cause) => setError(String(cause)))
    },
  })
  const objectSelection = useObjectSelection({
    photoId: photo?.id,
    revision: edits.state?.revision,
    enabled: objectToolsReady && (inspectorGroup === 'masks' || inspectorGroup === 'retouch'),
    prepare: async () => {
      const id = photo?.id
      if (!id) throw new Error('Select a photograph first.')
      await edits.flush()
      const confirmed = await window.irodori.getEdits(id)
      return window.irodori.getObjectSelectionContext(id, confirmed.revision)
    },
    generate: async (request) => {
      await edits.flush()
      return window.irodori.createObjectSelection(request)
    },
    accept: async (proposal) => {
      await edits.flush()
      if (inspectorGroup === 'retouch') {
        await retouch.acceptObject(proposal.id)
        return
      }
      await edits.acceptObjectSelection(proposal)
      if (selectionPhotoRef.current === proposal.photoId)
        changeMaskWorkspace({
          ...maskWorkspace,
          photoId: proposal.photoId,
          selectedId: proposal.mask.id,
          selectedComponentId:
            proposal.target?.kind === 'new-component'
              ? proposal.target.componentId
              : proposal.target?.kind === 'replace-component'
                ? (proposal.target.componentId ?? proposal.mask.id)
                : proposal.mask.id,
          detailTab: proposal.target?.kind === 'new-component' ? 'coverage' : 'adjustments',
          brush: false,
          overlay: true,
        })
    },
    cancel: (id) => window.irodori.cancelObjectSelection(id),
    onActivate: () => {
      inspection.close()
      masks.cancel()
      whiteBalancePicker.cancel()
      toneCurves.cancelTarget()
      if (inspectorGroup === 'masks')
        changeMaskWorkspace({ ...maskWorkspace, detailTab: 'coverage', brush: false })
      previewTools.update({ mode: 'after' })
    },
  })
  const closeObjectSelection = objectSelection.close
  const closeInspection = inspection.close
  useEffect(() => {
    if (
      crop.active ||
      whiteBalancePicker.active ||
      toneCurves.active ||
      masks.active ||
      masks.creatingGradient ||
      masks.rangePicking ||
      masks.rangeCreating
    )
      closeInspection()
  }, [
    crop.active,
    whiteBalancePicker.active,
    toneCurves.active,
    masks.active,
    masks.creatingGradient,
    masks.rangePicking,
    masks.rangeCreating,
    closeInspection,
  ])
  const updateRangeComparison = previewTools.update
  useEffect(() => {
    if (masks.rangePicking || masks.rangeCreating) updateRangeComparison({ mode: 'after' })
  }, [masks.rangePicking, masks.rangeCreating, updateRangeComparison])
  const startInspection = async () => {
    objectSelection.close()
    whiteBalancePicker.cancel()
    toneCurves.cancelTarget()
    masks.cancel()
    changeMaskWorkspace({ ...maskWorkspace, brush: false })
    previewTools.update({ mode: 'after' })
    await inspection.start()
  }
  const diagnostics = useEditorDiagnostics({
    photoId: photo?.id,
    edits: edits.confirmed ? edits.state : null,
    inspection,
    display: displayTarget,
    unavailableReason:
      previewTools.mode !== 'after' ? 'Return to After for regional diagnostics.' : undefined,
    enabled:
      workspace === 'editor' &&
      !!photo &&
      interactivePhoto === photo.id &&
      previewTools.mode === 'after' &&
      !crop.active &&
      !crop.pending &&
      !checkpoints.active &&
      !edits.gesturing &&
      !edits.saving &&
      !masks.gesturing &&
      !objectSelection.active &&
      !mergeTargets &&
      !importOpen &&
      !settingsOpen &&
      !exportProofActive,
  })
  const changeDiagnosticScope = (scope: DiagnosticScope) => {
    diagnostics.select(scope)
    if (scope === 'region') void startInspection()
    else {
      if (diagnostics.scope === 'region') inspection.close()
      if (scope !== 'whole-photo') previewTools.update({ mode: 'after' })
    }
  }
  useEffect(() => {
    if (
      crop.active ||
      whiteBalancePicker.active ||
      toneCurves.active ||
      masks.active ||
      masks.creatingGradient ||
      masks.rangePicking ||
      masks.rangeCreating
    )
      closeObjectSelection()
  }, [
    crop.active,
    whiteBalancePicker.active,
    toneCurves.active,
    masks.active,
    masks.creatingGradient,
    masks.rangePicking,
    masks.rangeCreating,
    closeObjectSelection,
  ])
  const agentContextRef = useRef({
    workspace,
    folderId: library.folderId,
    photoId: photo?.id ?? null,
    browserId: browserPhoto?.id ?? null,
    crop: crop.active || crop.pending,
    retouch: !!retouch.session,
    saving: edits.saving,
    selected,
    inspection: inspection.pending,
  })
  useLayoutEffect(() => {
    agentContextRef.current = {
      workspace,
      folderId: library.folderId,
      photoId: photo?.id ?? null,
      browserId: browserPhoto?.id ?? null,
      crop: crop.active || crop.pending,
      retouch: !!retouch.session,
      saving: edits.saving,
      selected,
      inspection: inspection.pending,
    }
  })
  useEffect(
    () =>
      window.irodori.onAgentContextQuery(async () => {
        const captured = agentContextRef.current
        if (captured.crop)
          throw new Error('Apply or cancel the crop, then submit the request again.')
        await flushEdits()
        if (captured.inspection) {
          const confirmed = await window.irodori.getEdits(captured.inspection.photoId)
          const context = await window.irodori.getPreviewContext(
            captured.inspection.photoId,
            confirmed.revision,
          )
          if (context.gridIdentity !== captured.inspection.gridIdentity)
            throw new Error(
              'The inspection region is stale. Select the region again before submitting.',
            )
        }
        const selection = await getSelection()
        const current = agentContextRef.current
        if (
          captured.workspace !== current.workspace ||
          captured.folderId !== current.folderId ||
          captured.photoId !== current.photoId ||
          captured.browserId !== current.browserId ||
          captured.selected !== current.selected ||
          captured.crop !== current.crop ||
          captured.retouch !== current.retouch ||
          JSON.stringify(captured.inspection) !== JSON.stringify(current.inspection)
        )
          throw new Error('The editor changed during submission. Submit the request again.')
        return {
          workspace: captured.workspace,
          folderId: captured.folderId,
          activePhotoId: captured.workspace === 'editor' ? captured.photoId : captured.browserId,
          selectedIds: selection.map((item) => item.id),
          transient: {
            crop: captured.crop,
            saving: captured.saving,
            ...(captured.retouch ? { retouch: true as const } : {}),
          },
          ...(captured.inspection ? { inspection: structuredClone(captured.inspection) } : {}),
        }
      }),
    [getSelection, flushEdits],
  )
  const cropTool = { ...crop, start: startCrop }
  const comparisonLocked =
    crop.active ||
    checkpoints.active ||
    retouch.active ||
    (inspectorGroup === 'blur' && !!depth.draft)
  const presentationTools = comparisonLocked
    ? {
        ...previewTools,
        mode: 'after' as const,
        hdrRanges: false,
        hdrOverlay: 0,
        shadows: false,
        highlights: false,
        hover: null,
      }
    : previewTools
  const previewPresentationTools =
    diagnostics.scope === 'whole-photo'
      ? presentationTools
      : {
          ...presentationTools,
          hdrRanges: false,
          hdrOverlay: 0,
          shadows: false,
          highlights: false,
          hover: null,
        }
  const [deleteTargets, setDeleteTargets] = useState<readonly PhotoReference[] | null>(null)
  const [contextMenu, setContextMenu] = useState<MenuState | null>(null)
  const contextMenuRef = useRef<MenuState | null>(null)
  const updateMenu = useCallback((menu: MenuState | null) => {
    contextMenuRef.current = menu
    setContextMenu(menu)
  }, [])
  const availabilityGeneration = useRef(0)
  const actionsButtonRef = useRef<HTMLButtonElement>(null)
  const [loadingActions, setLoadingActions] = useState(false)
  const [toolbarLoading, setToolbarLoading] = useState(false)
  const [actionPending, setActionPending] = useState(false)
  const actionsGeneration = useRef(0)
  const activeAction = useRef<number | null>(null)
  const actionOrigin = useRef<HTMLElement | null>(null)
  const restoreFocus = useCallback(() => {
    const origin = actionOrigin.current
    if (origin?.isConnected) origin.focus()
    else if (origin?.dataset.testid === 'main-preview')
      document.querySelector<HTMLElement>('[data-testid="main-preview"]')?.focus()
    else
      document
        .querySelector<HTMLElement>(
          workspaceRef.current === 'library'
            ? '[data-testid="browse-grid"]'
            : '[data-testid="photo-library"]',
        )
        ?.focus()
  }, [])
  const closeContextMenu = useCallback(
    (restore = false) => {
      actionsGeneration.current++
      activeAction.current = null
      setLoadingActions(false)
      setToolbarLoading(false)
      setActionPending(false)
      updateMenu(null)
      if (restore) restoreFocus()
    },
    [restoreFocus, updateMenu],
  )
  const waitingForActions = loadingActions || (actionPending && !contextMenu)
  useEffect(() => {
    if (!waitingForActions) return
    const outside = () => closeContextMenu(false)
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && event.key !== 'Tab') return
      if (event.key === 'Escape') event.preventDefault()
      closeContextMenu(true)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', keydown)
    window.addEventListener('resize', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', keydown)
      window.removeEventListener('resize', outside)
    }
  }, [waitingForActions, closeContextMenu])
  useEffect(
    () => () => {
      actionsGeneration.current++
    },
    [],
  )

  const beginAction = useCallback(() => {
    if (activeAction.current !== null) return null
    const ticket = ++actionsGeneration.current
    activeAction.current = ticket
    setLoadingActions(false)
    setActionPending(true)
    return ticket
  }, [])
  const actionFailed = useCallback(
    (ticket: number, error: unknown) => {
      if (ticket !== actionsGeneration.current) return
      closeContextMenu(true)
      setError(String(error))
    },
    [closeContextMenu],
  )
  const confirmDeletion = useCallback(
    async (targets: readonly PhotoReference[], ticket: number) => {
      if (!targets.length || ticket !== actionsGeneration.current) return
      const frozen = Object.freeze(
        [...new Map(targets.map((photo) => [photo.id, photo])).values()].map(({ id, filename }) =>
          Object.freeze({ id, filename }),
        ),
      )
      const current = await window.irodori.listTasks()
      if (ticket !== actionsGeneration.current) return
      setTasks(current)
      closeContextMenu(false)
      if (
        current.some(
          (task) =>
            task.kind === 'capture-grouping' &&
            (task.status === 'running' || task.status === 'cancelling'),
        )
      ) {
        setTasksOpen(true)
        return
      }
      setTasksOpen(false)
      setDeleteTargets(frozen)
    },
    [closeContextMenu, setTasksOpen],
  )
  const requestDeletion = useCallback(
    async (requestedTargets?: readonly PhotoReference[]) => {
      const ticket = beginAction()
      if (ticket === null) return
      try {
        const selection = await getSelection()
        await confirmDeletion(requestedTargets ?? selection, ticket)
      } catch (error) {
        actionFailed(ticket, error)
      } finally {
        if (activeAction.current === ticket) {
          activeAction.current = null
          setActionPending(false)
        }
      }
    },
    [getSelection, beginAction, confirmDeletion, actionFailed],
  )
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        (event.key !== 'Delete' && event.key !== 'Backspace') ||
        event.defaultPrevented ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        document.querySelector('dialog[open]') ||
        target?.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), #agent-console',
        )
      )
        return
      event.preventDefault()
      if (!contextMenu) actionOrigin.current = document.activeElement as HTMLElement | null
      // A deletion shortcut supersedes a pending menu action and always targets selection.
      if (contextMenu && activeAction.current !== null) closeContextMenu(false)
      void requestDeletion()
    }
    document.addEventListener('keydown', keydown)
    return () => document.removeEventListener('keydown', keydown)
  }, [selected, requestDeletion, contextMenu, closeContextMenu])

  function showContextMenu(photo: Photo, element: HTMLElement, x: number, y: number) {
    closeContextMenu(false)
    const ticket = actionsGeneration.current
    actionOrigin.current = element
    setTasksOpen(false)
    setLoadingActions(true)
    setToolbarLoading(false)
    void library
      .contextSelect(photo, workspace === 'library')
      .then(async () => loadActions(ticket, x, y, await getSelection(), false, 'preferred'))
      .catch((error) => actionFailed(ticket, error))
  }

  const refreshMenu = useCallback(async () => {
    const menu = contextMenuRef.current
    if (!menu || activeAction.current !== null) return
    const generation = actionsGeneration.current
    const read = ++availabilityGeneration.current
    try {
      const context = await window.irodori.getPhotoActionsContext(
        menu.context.photo?.id ?? null,
        menu.context.selection.map((p) => p.id),
      )
      if (
        generation !== actionsGeneration.current ||
        read !== availabilityGeneration.current ||
        activeAction.current !== null ||
        !contextMenuRef.current
      )
        return
      if (!context.targetsCurrent || context.targetIdentity !== menu.context.targetIdentity)
        closeContextMenu(true)
      else updateMenu({ ...menu, context })
    } catch (error) {
      if (
        generation === actionsGeneration.current &&
        read === availabilityGeneration.current &&
        activeAction.current === null &&
        contextMenuRef.current
      ) {
        closeContextMenu(true)
        setError(String(error))
      }
    }
  }, [closeContextMenu, updateMenu])
  useEffect(
    () =>
      window.irodori.onLibraryEvent((event) => {
        if (event.libraryChanged || event.tasksChanged || event.sessionId) {
          availabilityGeneration.current++
          void refreshMenu()
        }
      }),
    [refreshMenu],
  )
  useEffect(() => {
    const menu = contextMenuRef.current
    if (!menu || activeAction.current !== null) return
    const focus = workspace === 'library' ? browserPhoto?.id : photo?.id
    if (
      (focus ?? null) !== (menu.context.photo?.id ?? null) ||
      JSON.stringify([...selected.keys()]) !==
        JSON.stringify(menu.context.selection.map((p) => p.id))
    )
      closeContextMenu(false)
  }, [selected, workspace, browserPhoto?.id, photo?.id, closeContextMenu])

  const completedMerges = useRef<Set<string> | null>(null)
  const refreshTasks = useCallback(async () => {
    try {
      const current = await window.irodori.listTasks()
      setTasks(current)
      if (!current.length) setTasksOpen(false)
      const completed = current.filter(
        (task) => task.kind === 'merge' && task.status === 'completed' && task.resultPhotoId,
      )
      const handoff = mergeHandoffRef.current
      const accepted = handoff && current.find((task) => task.id === handoff.taskId)
      if (
        handoff &&
        accepted &&
        accepted.status !== 'running' &&
        accepted.status !== 'cancelling'
      ) {
        if (
          accepted.status === 'completed' &&
          accepted.resultPhotoId &&
          handoff.automatic &&
          workspaceRef.current === 'editor'
        ) {
          if (!handoff.opening) {
            handoff.opening = true
            void openPhoto(
              accepted.resultPhotoId,
              false,
              () =>
                mergeHandoffRef.current === handoff &&
                handoff.automatic &&
                workspaceRef.current === 'editor',
            ).finally(() => finishMergeHandoff(handoff))
          }
        } else finishMergeHandoff(handoff)
      }
      if (!completedMerges.current) {
        completedMerges.current = new Set(completed.map((task) => task.id))
      } else {
        for (const task of completed) {
          if (completedMerges.current.has(task.id)) continue
          completedMerges.current.add(task.id)
          if (task.id === handoff?.taskId) continue
          if (workspaceRef.current === 'editor') void openPhoto(task.resultPhotoId!)
        }
      }
    } catch (error) {
      setError(String(error))
    }
  }, [openPhoto, finishMergeHandoff, setTasksOpen])
  const dismissTask = useCallback(
    async (id: string) => {
      await window.irodori.dismissTask(id)
      const handoff = mergeHandoffRef.current
      if (handoff?.taskId === id) finishMergeHandoff(handoff)
      await refreshTasks()
    },
    [refreshTasks, finishMergeHandoff],
  )

  useEffect(() => {
    let live = true
    void Promise.all([
      window.irodori.getWorkspaceState(),
      window.irodori.getCollectionPolicy(),
      window.irodori.getAppInfo(),
    ]).then(
      ([snapshot, policy, info]) => {
        if (!live) return
        configureCollections(policy)
        checkpoint.hydrate(snapshot)
        hydrate(snapshot)
        const state = snapshot.state
        setRecoveredState(state)
        setRestoringPreview(state?.preview ?? null)
        workspaceRef.current = state?.mode ?? 'editor'
        setWorkspace(workspaceRef.current)
        setConsoleOpen(state?.consoleOpen ?? false)
        setConsoleHeight(state?.consoleHeight ?? null)
        setInspectorGroup(state?.inspectorGroup ?? 'light')
        setMaskWorkspace(state?.masks ?? DEFAULT_MASK_WORKSPACE)
        setPresetWorkspace(state?.presets ?? DEFAULT_PRESET_WORKSPACE)
        setColorTab(state?.colorTab ?? 'basic')
        setHoverControls(state?.hoverControls ?? false)
        setInspectorSections({ ...DEFAULT_INSPECTOR_SECTIONS, ...state?.inspector })
        setCreativeColorSelection({ ...DEFAULT_CREATIVE_COLOR_SELECTION, ...state?.creativeColor })
        setEditorFocusId(state?.editorFocusId ?? null)
        focusBrowserPhoto(snapshot.libraryPhoto)
        setAppInfo(info)
        setHydrated(true)
        void refresh()
        void refreshTasks()
      },
      (error) => {
        if (live) setError(String(error))
      },
    )
    return () => {
      live = false
    }
  }, [checkpoint, hydrate, focusBrowserPhoto, refresh, refreshTasks])
  const photoBrowserCovered =
    importOpen || settingsOpen || !!deleteTargets || !!mergeTargets || !!contextMenu || tasksOpen
  const canShowAgentPhoto = useEffectEvent((id: string, move?: AgentNavigation) => {
    if (move) {
      if (move.folderId !== library.folderId) return false
      if (workspaceRef.current === 'library' && move.workspace !== 'library') return false
    } else if (
      !followAgentEdits ||
      workspaceRef.current !== 'editor' ||
      library.getActivePhoto()?.id === id
    )
      return false
    const focus = document.activeElement
    return (
      !photoBrowserCovered &&
      !actionPending &&
      !document.querySelector('dialog[open]') &&
      (!focus?.closest('input, textarea, select, [contenteditable]') ||
        !!focus.closest('#agent-console')) &&
      !checkpoints.active &&
      !crop.active &&
      !crop.pending &&
      !retouch.session &&
      !depth.draft &&
      !depth.busy &&
      !whiteBalancePicker.active &&
      !toneCurves.active &&
      !edits.gesturing &&
      !masks.busy &&
      !masks.gesturing &&
      !masks.creatingGradient &&
      !masks.rangePicking &&
      !objectSelection.active &&
      !inspection.active
    )
  })
  const confirmAgentMove = useEffectEvent((target: AgentNavigation) => {
    if (library.getActivePhoto()?.id !== target.photoId)
      throw new Error('The requested photograph is no longer available.')
    if (workspaceRef.current === 'library') switchWorkspace('editor')
  })
  useEffect(() => {
    if (!hydrated) return
    let latest = 0
    const show = async (photoId: string, move?: AgentNavigation) => {
      // Even an edit to the current photo supersedes an older, still locating destination.
      const ticket = ++latest
      const isCurrent = () => ticket === latest && canShowAgentPhoto(photoId, move)
      if (isCurrent()) {
        await flushEdits()
        if (isCurrent()) await openPhoto(photoId, true, isCurrent)
      }
      if (move) {
        if (!isCurrent())
          throw new Error(
            'Navigation interrupted. Check the original folder and finish active edits or dialogs.',
          )
        confirmAgentMove(move)
      }
    }
    const stopNavigation = window.irodori.onAgentNavigation(async (target) => {
      if (target) await show(target.photoId, target)
      else latest++
    })
    const unsubscribe = window.irodori.onLibraryEvent((event) => {
      onEvent(event)
      if (event.tasksChanged) void refreshTasks()
      if (event.editsChanged?.followAgent)
        void show(event.editsChanged.photoId).catch((error) => setError(String(error)))
    })
    return () => {
      latest++
      stopNavigation()
      unsubscribe()
    }
  }, [hydrated, onEvent, refreshTasks, flushEdits, openPhoto])
  useEffect(() => {
    if (!hydrated) return
    saveWorkspace({
      mode: workspace,
      activeId: photo?.id ?? null,
      editorFocusId,
      libraryFocusId: browserPhoto?.id ?? null,
      rangeAnchorId: library.anchor,
      consoleOpen,
      consoleHeight,
    })
    checkpoint.selection(selected.keys())
  }, [
    hydrated,
    saveWorkspace,
    checkpoint,
    workspace,
    photo?.id,
    editorFocusId,
    browserPhoto?.id,
    library.anchor,
    consoleOpen,
    consoleHeight,
    selected,
  ])
  useEffect(() => {
    if (!hydrated) return
    return window.irodori.onFlushWorkspace(async () => {
      const selection = await getSelection()
      checkpoint.selection(selection.map((p) => p.id))
      await checkpoint.flush()
    })
  }, [hydrated, getSelection, checkpoint])

  useEffect(() => {
    const timers = tasks
      .filter(
        (task) =>
          task.kind !== 'merge' &&
          task.kind !== 'export' &&
          task.kind !== 'edit-application' &&
          task.status === 'completed' &&
          task.finishedAt !== undefined,
      )
      .map((task) =>
        setTimeout(
          () => {
            void dismissTask(task.id).catch((error) => setError(String(error)))
          },
          Math.max(0, task.finishedAt! + 5000 - Date.now()),
        ),
      )
    return () => timers.forEach(clearTimeout)
  }, [tasks, dismissTask])

  async function openActions(element: HTMLElement, initialFocus: MenuInitialFocus = 'preferred') {
    closeContextMenu(false)
    const ticket = actionsGeneration.current
    actionOrigin.current = element
    setLoadingActions(true)
    setToolbarLoading(true)
    const box = element.getBoundingClientRect()
    try {
      await loadActions(ticket, box.left, box.bottom + 4, await getSelection(), true, initialFocus)
    } catch (error) {
      actionFailed(ticket, error)
    }
  }
  async function loadActions(
    ticket: number,
    x: number,
    y: number,
    targets: PhotoReference[],
    toolbar: boolean,
    initialFocus: MenuInitialFocus,
  ) {
    if (ticket !== actionsGeneration.current) return
    const focused =
      workspaceRef.current === 'library' ? browserPhotoRef.current : library.getActivePhoto()
    const ids = targets.map((p) => p.id)
    const availability = availabilityGeneration.current
    const context = await window.irodori.getPhotoActionsContext(focused?.id ?? null, ids)
    if (ticket !== actionsGeneration.current) return
    const currentFocus =
      workspaceRef.current === 'library' ? browserPhotoRef.current : library.getActivePhoto()
    if (
      !context.targetsCurrent ||
      (currentFocus?.id ?? null) !== (focused?.id ?? null) ||
      JSON.stringify(library.getSelectedIds()) !== JSON.stringify(ids)
    ) {
      closeContextMenu(true)
      return
    }
    setLoadingActions(false)
    updateMenu({ x, y, context, toolbar, initialFocus })
    if (availability !== availabilityGeneration.current) void refreshMenu()
  }
  async function stackAction(action: 'group' | 'ungroup' | 'remove' | 'cover' | 'select' | 'scan') {
    const menu = contextMenu
    if (!menu) return
    const ticket = beginAction()
    if (ticket === null) return
    try {
      const stack = menu.context.group?.stack
      if (action === 'group') {
        const ids = menu.context.selection.map((p) => p.id)
        await window.irodori.groupPhotos(
          ids,
          menu.context.photo && ids.includes(menu.context.photo.id)
            ? menu.context.photo.id
            : ids[0],
          menu.context.galleryRevision,
        )
      } else if (action === 'scan') {
        await window.irodori.groupCaptureSequences()
        await refreshTasks()
        setTasksOpen(true)
      } else if (stack) {
        if (action === 'select') {
          await library.selectStack(
            stack.id,
            stack.revision,
            () => ticket === actionsGeneration.current,
          )
        } else {
          await window.irodori.getStackSnapshot(stack.id, stack.revision)
          if (ticket !== actionsGeneration.current) return
          if (action === 'ungroup') await window.irodori.ungroupStack(stack.id, stack.revision)
          if (action === 'remove' && menu.context.photo)
            await window.irodori.removeFromStack(menu.context.photo.id, stack.revision)
          if (action === 'cover' && menu.context.photo)
            await window.irodori.setStackCover(stack.id, menu.context.photo.id, stack.revision)
        }
      }
      if (ticket !== actionsGeneration.current) return
      await refresh()
      if (ticket === actionsGeneration.current) closeContextMenu(true)
    } catch (error) {
      actionFailed(ticket, error)
    }
  }
  function openMerge(mode: MergeMode) {
    if (!contextMenu) return
    const ticket = beginAction()
    if (ticket === null) return
    setMergeTargets({ ids: contextMenu.context.selection.map((p) => p.id), mode })
    closeContextMenu(false)
  }
  async function groupAction(action: 'delete' | MergeMode) {
    const stack = contextMenu?.context.group?.stack
    if (!stack) return
    const ticket = beginAction()
    if (ticket === null) return
    try {
      if (action === 'delete') await getSelection()
      if (ticket !== actionsGeneration.current) return
      const snapshot = await window.irodori.getStackSnapshot(stack.id, stack.revision)
      if (ticket !== actionsGeneration.current) return
      if (action === 'delete') {
        await confirmDeletion(snapshot.photos, ticket)
      } else {
        const originals = snapshot.photos.filter((photo) => photo.assetKind !== 'derived')
        const unavailable = groupMergeUnavailable(originals)
        if (unavailable) throw new Error(unavailable)
        setMergeTargets({ ids: originals.map((photo) => photo.id), mode: action })
        closeContextMenu(false)
      }
    } catch (error) {
      actionFailed(ticket, error)
    }
  }
  function comparisonActions(context: PhotoActionsContext): PhotoActionsContext {
    if (!checkpoints.active) return context
    const availability = { ...context.availability }
    for (const id of ['photo-paste-edits', 'selection-paste-edits'] as const)
      if (availability[id].kind === 'applicable')
        availability[id] = {
          kind: 'blocked',
          reason: 'End version comparison to edit photographs.',
        }
    return { ...context, availability }
  }
  function dispatchPhotoAction(id: PhotoActionId) {
    const original = contextMenuRef.current?.context
    const context = original ? comparisonActions(original) : null
    if (!context || context.availability[id].kind !== 'applicable' || activeAction.current !== null)
      return
    switch (id) {
      case 'photo-copy-edits':
        if (context.photo) void requestEditTransfer('copy', context.photo.id)
        break
      case 'photo-paste-edits':
        if (context.photo) void requestEditTransfer('paste', context.photo.id)
        break
      case 'selection-paste-edits':
        void requestEditTransfer('paste')
        break
      case 'photo-export':
        if (context.photo) void requestExport([context.photo.id])
        break
      case 'selection-export':
        void requestExport()
        break
      case 'photo-cover':
        void stackAction('cover')
        break
      case 'photo-remove':
        void stackAction('remove')
        break
      case 'selection-group':
        void stackAction('group')
        break
      case 'group-select':
        void stackAction('select')
        break
      case 'group-ungroup':
        void stackAction('ungroup')
        break
      case 'library-scan':
        void stackAction('scan')
        break
      case 'selection-hdr':
        openMerge('hdr')
        break
      case 'selection-noise':
        openMerge('noise')
        break
      case 'group-hdr':
        void groupAction('hdr')
        break
      case 'group-noise':
        void groupAction('noise')
        break
      case 'group-trash':
        void groupAction('delete')
        break
      case 'photo-trash':
        if (context.photo) void requestDeletion([context.photo])
        break
      case 'selection-trash':
        void requestDeletion()
        break
    }
  }
  async function requestEditTransfer(action: 'copy' | 'paste', photoId?: string) {
    const ticket = beginAction()
    if (ticket === null) return
    try {
      const selection = await getSelection()
      if (ticket !== actionsGeneration.current) return
      if (action === 'copy' && photoId) await window.irodori.copyEdits(photoId)
      if (ticket !== actionsGeneration.current) return
      const ids = photoId ? [photoId] : selection.map((photo) => photo.id)
      closeContextMenu(action === 'copy')
      if (action === 'paste' && ids.length) setPasteTargets(ids)
    } catch (error) {
      actionFailed(ticket, error)
    }
  }
  async function requestPresetApplication(preset: EditingPreset, selection: boolean) {
    if (checkpoints.active) throw new Error('End version comparison before applying a preset.')
    if (crop.active || crop.pending)
      throw new Error('Apply or cancel the crop before applying a preset.')
    const active = library.getActivePhoto()
    const targets = await getSelection()
    await edits.flush()
    const ids = selection ? targets.map((p) => p.id) : active ? [active.id] : []
    if (ids.length) setPresetTargets({ ids, preset })
  }
  async function requestExport(ids?: string[]) {
    if (preparingExport) return
    setPreparingExport(true)
    try {
      const selection = await getSelection()
      await edits.flush()
      const focused =
        workspaceRef.current === 'library' ? browserPhotoRef.current : library.getActivePhoto()
      const targets =
        ids ?? (selection.length ? selection.map((p) => p.id) : focused ? [focused.id] : [])
      if (!targets.length) return
      const actions = await window.irodori.getPhotoActionsContext(focused?.id ?? null, targets)
      const available = actions.availability['selection-export']
      if (available.kind === 'blocked') throw new Error(available.reason)
      closeContextMenu(false)
      setExportTargets([...new Set(targets)])
      setExportFocusedId(focused?.id ?? null)
    } catch (error) {
      setError(String(error))
    } finally {
      setPreparingExport(false)
    }
  }
  async function openResult(id: string) {
    resumeEditing()
    await openPhoto(id, true)
    switchWorkspace('editor')
    setTasksOpen(false)
  }
  async function openBrowserPhoto(id: string, doubleClick = false) {
    resumeEditing()
    if (doubleClick) await library.restoreBrowserClick(id)
    await openPhoto(id, true)
    switchWorkspace('editor')
  }

  async function openImport() {
    try {
      const current = await window.irodori.listTasks()
      setTasks(current)
      if (
        current.some(
          (task) =>
            task.kind !== 'export' && (task.status === 'running' || task.status === 'cancelling'),
        )
      )
        setTasksOpen(true)
      else {
        setTasksOpen(false)
        setImportOpen(true)
      }
    } catch (error) {
      setError(String(error))
    }
  }

  function closeReview() {
    setImportOpen(false)
    importButtonRef.current?.focus()
  }

  const saveEditorAnchor = useCallback(
    (editorAnchor: WorkspaceState['editorAnchor']) => saveWorkspace({ editorAnchor }),
    [saveWorkspace],
  )
  const savePreviewView = useCallback(
    (preview: WorkspaceState['preview']) => {
      setRestoringPreview(null)
      saveWorkspace({ preview })
    },
    [saveWorkspace],
  )
  const brand = (
    <div className={styles.brand}>
      <img className={styles.brandIcon} src={littleJizo} width="32" height="32" alt="" />
      <span>{APP_NAME}</span>
    </div>
  )
  if (!hydrated)
    return (
      <div className={styles.app} role="status">
        <header className={styles.appHeader}>{brand}</header>
        {error || 'Restoring workspace…'}
      </div>
    )
  const openSettings = () => {
    closeContextMenu()
    setSettingsOpen(true)
  }
  return (
    <div
      className={styles.app}
      onKeyDownCapture={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          ['z', 'y'].includes(event.key.toLowerCase()) &&
          !(event.target as HTMLElement).closest(
            'input, textarea, select, [contenteditable], #agent-console',
          )
        )
          resumeEditing()
      }}
    >
      <header className={styles.appHeader}>
        {brand}
        <nav className={styles.workspaceMode} aria-label="Workspaces">
          <button
            aria-current={workspace === 'editor' ? 'page' : undefined}
            onClick={() => {
              closeContextMenu()
              switchWorkspace('editor')
            }}
          >
            <SlidersHorizontal size={13} />
            Editor
          </button>
          <button
            aria-current={workspace === 'library' ? 'page' : undefined}
            onClick={() => {
              closeContextMenu()
              switchWorkspace('library')
            }}
          >
            <Images size={13} />
            Library
          </button>
        </nav>
        <div className={styles.headerActions}>
          {updates?.offer && (
            <UpdateControl
              panel={statusPanel}
              setPanel={setStatusPanel}
              offer={updates.offer}
              notice={updates.notice}
              busy={
                edits.saving ||
                crop.active ||
                crop.pending ||
                !!retouch.session ||
                !!depth.draft ||
                depth.busy ||
                preparingExport ||
                tasks.some((task) => task.status === 'running' || task.status === 'cancelling')
              }
            />
          )}
          <button
            className={styles.headerButton}
            aria-label="Settings"
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onClick={openSettings}
          >
            <Settings size={14} />
          </button>
          <button
            ref={actionsButtonRef}
            aria-haspopup="menu"
            aria-expanded={!!contextMenu?.toolbar}
            aria-controls={contextMenu?.toolbar ? 'photo-actions-menu' : undefined}
            aria-busy={loadingActions && toolbarLoading}
            onClick={(event) => {
              if (contextMenu?.toolbar || (loadingActions && toolbarLoading))
                closeContextMenu(false)
              else void openActions(event.currentTarget)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                void openActions(event.currentTarget, event.key === 'ArrowUp' ? 'last' : 'first')
              }
            }}
          >
            Actions
          </button>
          <OpenPhotoActions busy={folders.opening} onOpen={openSources} />
          <button
            className={styles.headerButton}
            onClick={() => void openImport()}
            aria-label="Import photos"
            ref={importButtonRef}
          >
            <ArrowDownToLine size={14} /> Import
          </button>
          <button
            className={styles.exportButton}
            disabled={
              preparingExport ||
              !hydrated ||
              (!selected.size && !(workspace === 'editor' ? photo : browserPhoto))
            }
            aria-label="Export photo"
            onClick={(event) => {
              actionOrigin.current = event.currentTarget
              void requestExport()
            }}
          >
            <Download size={16} /> Export…
          </button>
        </div>
      </header>
      <WorkspaceErrors
        errors={[
          { label: 'Workspace', message: error, dismiss: () => setError('') },
          {
            label: 'Photo edits',
            message: workspace === 'editor' ? edits.error : '',
            dismiss: edits.dismissError,
          },
          {
            label: 'Region inspection',
            message: workspace === 'editor' ? inspection.error : '',
            dismiss: inspection.dismissError,
          },
        ]}
        returnFocus={() => actionsButtonRef.current?.focus()}
      />

      <div
        className={styles.editor}
        data-testid="workspace"
        data-console-open={consoleOpen}
        hidden={workspace !== 'editor'}
        inert={workspace !== 'editor'}
        onPointerDownCapture={(event) => {
          if (!(event.target as HTMLElement).closest('#agent-console')) resumeEditing()
        }}
        onKeyDownCapture={(event) => {
          if (
            !['Tab', 'Escape', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key) &&
            !(event.target as HTMLElement).closest('#agent-console')
          )
            resumeEditing()
        }}
        onWheelCapture={(event) => {
          if (!(event.target as HTMLElement).closest('#agent-console')) resumeEditing()
        }}
      >
        <Library
          folders={folders.folders}
          folderId={library.folderId}
          onFolderChange={changeFolder}
          visible={workspace === 'editor'}
          covered={photoBrowserCovered}
          summary={library.summary}
          galleryWindow={library.galleryWindow}
          onViewport={library.reportEditorViewport}
          focusId={editorFocusId}
          onFocus={setEditorFocusId}
          initialAnchor={recoveredState?.editorAnchor ?? null}
          onAnchor={saveEditorAnchor}
          onRefresh={refresh}
          onToggle={(photo) =>
            void library.browseSelect(photo, { search: '', grouping: 'date' }, { toggle: true })
          }
          hiddenActiveCover={library.hiddenActiveCover}
          onExpand={(stack) => {
            void window.irodori
              .setStackExpanded(stack.id, !stack.expanded, stack.revision)
              .then(() => refresh())
              .catch((error) => {
                setError(String(error))
                void refresh()
              })
          }}
          selectedIds={selected}
          activeId={photo?.id ?? null}
          reveal={library.reveal}
          onSelect={(photo, modifiers) => {
            void select(photo, modifiers)
          }}
          onContextMenu={showContextMenu}
          onShowCurrent={() => {
            if (!photo) return
            const isCurrent = () =>
              workspaceRef.current === 'editor' && library.getActivePhoto()?.id === photo.id
            void window.irodori
              .getPhotoStack(photo.id)
              .then(async (stack) => {
                if (!isCurrent()) return
                if (stack && !stack.expanded) {
                  await window.irodori.setStackExpanded(stack.id, true, stack.revision)
                  await refresh()
                }
                await openPhoto(photo.id, true, isCurrent)
              })
              .catch((error) => setError(String(error)))
          }}
        />

        <main className={styles.workspace} aria-label="Photo workspace">
          {!writable && (
            <div className={styles.sourceNotice} role="status">
              {source === 'read-only'
                ? 'This folder is read-only. Import a copy to a writable folder to edit.'
                : source === 'changed'
                  ? 'The original has changed. Restore the expected file to use its saved edits.'
                  : 'The original is unavailable. Reconnect the drive or locate its folder.'}
              {source === 'read-only' && (
                <button className={styles.headerButton} onClick={() => void openImport()}>
                  Import…
                </button>
              )}
              {source === 'offline' && photo?.folderId && (
                <button
                  className={styles.headerButton}
                  disabled={!!folders.locating}
                  onClick={() => void locateFolder(photo.folderId!)}
                >
                  {folders.locating ? 'Locating…' : 'Locate Folder…'}
                </button>
              )}
            </div>
          )}
          <div
            className={styles.previewStage}
            data-hover-controls={hoverControls}
            data-retouch-comparison={(retouch.active && retouch.textureReview) || undefined}
            data-controls-open={
              !!contextMenu ||
              !!deleteTargets ||
              !!mergeTargets ||
              !!exportTargets ||
              importOpen ||
              settingsOpen ||
              !!pasteTargets ||
              !!presetTargets ||
              tasksOpen
            }
          >
            <div className={styles.previewToolbar} hidden={!!checkpoints.comparison}>
              <span
                className={styles.filename}
                data-testid="preview-filename"
                title={photo?.filename}
              >
                {photo?.filename ?? 'No photo selected'}
              </span>
              <div className={styles.comparisonModes} role="group" aria-label="Preview comparison">
                {comparisonModes.map(([mode, label, title]) => {
                  const returningToEdit = mode === 'after' && previewTools.mode !== 'after'
                  return (
                    <button
                      key={mode}
                      type="button"
                      title={title}
                      aria-pressed={presentationTools.mode === mode}
                      disabled={
                        comparisonLocked ||
                        crop.pending ||
                        !photo ||
                        (interactivePhoto !== photo.id && !returningToEdit)
                      }
                      onClick={() => previewTools.update({ mode })}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
              <PreviewDisplayControls
                target={displayTarget}
                photoId={photo?.id}
                previewTargetGeneration={previewTools.previewTargetGeneration}
                hdr={edits.state?.settings.processing === 'hdr-v1'}
                heic={edits.state?.heic}
                hdrJpeg={edits.state?.hdrJpeg}
                onPreferenceChange={(preference) =>
                  void window.irodori
                    .setPreviewPreference(preference)
                    .catch((error) => setError(String(error)))
                }
              />
              <div className={styles.previewActions}>
                <button
                  className={styles.iconButton}
                  disabled={
                    checkpoints.active ||
                    checkpoints.busy ||
                    edits.saving ||
                    crop.active ||
                    crop.pending ||
                    !writable ||
                    !edits.state?.canUndo
                  }
                  onClick={() => void edits.history('undo')}
                  aria-label="Undo"
                  title="Undo photo edit (Ctrl/Cmd+Z)"
                >
                  <Undo2 size={16} />
                </button>
                <button
                  className={styles.iconButton}
                  disabled={
                    checkpoints.active ||
                    checkpoints.busy ||
                    edits.saving ||
                    crop.active ||
                    crop.pending ||
                    !writable ||
                    !edits.state?.canRedo
                  }
                  onClick={() => void edits.history('redo')}
                  aria-label="Redo"
                  title="Redo photo edit (Ctrl/Cmd+Shift+Z)"
                >
                  <Redo2 size={16} />
                </button>
                <button
                  className={styles.hoverToggle}
                  aria-label="Toggle hover"
                  title="Toggle hover controls"
                  aria-pressed={hoverControls}
                  onClick={() => {
                    setHoverControls(!hoverControls)
                    saveWorkspace({ hoverControls: !hoverControls })
                  }}
                >
                  Toggle hover
                </button>
                <span className={styles.toolbarDivider} />
                <button
                  className={styles.iconButton}
                  aria-label="Photo actions"
                  aria-haspopup="menu"
                  aria-expanded={
                    !!contextMenu &&
                    !contextMenu.toolbar &&
                    contextMenu.context.photo?.id === photo?.id
                  }
                  disabled={!photo}
                  onClick={(event) => {
                    if (!photo) return
                    const bounds = event.currentTarget.getBoundingClientRect()
                    showContextMenu(photo, event.currentTarget, bounds.left, bounds.bottom)
                  }}
                >
                  <MoreHorizontal size={16} />
                </button>
              </div>
            </div>

            <PhotoPreview
              retouch={retouch}
              depth={
                inspectorGroup === 'blur' &&
                workspace === 'editor' &&
                !checkpoints.active &&
                !crop.active
                  ? depth
                  : undefined
              }
              comparison={checkpoints.comparison}
              onEndComparison={checkpoints.close}
              maskEdgeCoverage={maskEdgeCoverage}
              objectSelection={objectSelection}
              inspection={{ ...inspection, start: startInspection }}
              diagnostics={diagnostics}
              masks={{ ...masks, adjustments: maskEdgeCoverage.parameters }}
              crop={cropTool}
              toneCurves={toneCurves}
              whiteBalancePicker={whiteBalancePicker}
              previewPolicy={editorPreviewPolicy}
              authoredHdr={authoredGainMap(edits.state ?? undefined)?.state === 'supported'}
              suspended={
                sourceMissing ||
                !!mergeTargets ||
                exportProofActive ||
                workspace !== 'editor' ||
                (mergeHandoffPhoto !== null && mergeHandoffPhoto === photo?.id)
              }
              displayTarget={displayTarget}
              key={photo?.id ?? 'empty'}
              photo={photo}
              adjacent={
                library.galleryWindow.controller
                  .getSnapshot()
                  .records.get(position + (library.direction ?? 1))?.photo
              }
              initialView={restoringPreview?.photoId === photo?.id ? restoringPreview : null}
              onViewChange={savePreviewView}
              adjustments={maskEdgeCoverage.parameters}
              confirmedEdits={
                edits.confirmed && edits.state?.photoId === photo?.id ? edits.state : null
              }
              tools={previewPresentationTools}
              gesturing={edits.gesturing || masks.gesturing}
              fitIntent={edits.fitIntent}
              editingEpoch={edits.epoch + masks.epoch}
              gestureCommit={
                edits.gestureCommit?.photoId === photo?.id ? edits.gestureCommit : null
              }
              onEditingReady={setInteractivePhoto}
              onPresentationFailure={flushPresentationFailure}
              group={(() => {
                const span = library.summary?.groups.find(
                  (span) => position >= span.start && position < span.start + span.count,
                )
                return span ? { index: position - span.start, count: span.count } : undefined
              })()}
              total={total}
              position={position}
              onNavigate={navigate}
              onOpenFolder={() => void openSources('folder')}
              onImport={() => void openImport()}
              onContextMenu={showContextMenu}
            />
          </div>
        </main>

        <Inspector
          checkpoints={checkpoints}
          diagnostics={diagnostics}
          onDiagnosticsScope={changeDiagnosticScope}
          objectSelection={objectSelection}
          masks={masks}
          retouch={retouch}
          depth={depth}
          presets={presetWorkspace}
          onPresetsChange={changePresetWorkspace}
          selectionCount={selected.size}
          onApplyPreset={requestPresetApplication}
          toneCurves={toneCurves}
          group={inspectorGroup}
          colorTab={colorTab}
          onGroupChange={(nextGroup) => {
            if (nextGroup === inspectorGroup) return
            objectSelection.close()
            if (nextGroup === 'masks' || nextGroup === 'retouch' || nextGroup === 'blur') {
              whiteBalancePicker.cancel()
              toneCurves.cancelTarget()
              previewTools.update({ mode: 'after' })
            }
            setInspectorGroup(nextGroup)
            saveWorkspace({ inspectorGroup: nextGroup })
          }}
          onColorTabChange={(colorTab) => {
            setColorTab(colorTab)
            saveWorkspace({ colorTab })
          }}
          crop={cropTool}
          whiteBalancePicker={whiteBalancePicker}
          sections={inspectorSections}
          onSectionsChange={changeInspectorSections}
          creativeColor={creativeColorSelection}
          onCreativeColorChange={changeCreativeColorSelection}
          suspended={workspace !== 'editor' || !writable || crop.active || crop.pending}
          tools={presentationTools}
          photo={photo}
          edits={edits}
          previewReady={
            writable &&
            workspace === 'editor' &&
            !checkpoints.active &&
            !crop.active &&
            !crop.pending &&
            !!photo &&
            interactivePhoto === photo.id
          }
        />
        <div className={styles.consoleSlot} hidden={!consoleOpen} ref={setEditorConsoleHost} />
      </div>

      <div className={styles.browserWorkspace} hidden={workspace !== 'library'}>
        <AllPhotos
          folderId={library.folderId}
          onFolderChange={changeFolder}
          onManageFolders={openSettings}
          folders={folders.folders}
          locating={folders.locating}
          onLocate={locateFolder}
          onRefreshFolders={() => void folders.refresh()}
          onSetWatching={(id, enabled) =>
            void folders.setWatching(id, enabled).catch(reportFolderError)
          }
          savingWatch={folders.savingWatch}
          active={workspace === 'library'}
          covered={photoBrowserCovered}
          initialState={recoveredState}
          onState={saveWorkspace}
          selected={selected}
          selection={{
            select: library.browseSelect,
            section: library.browseSection,
            clear: library.clearSelection,
          }}
          focusedPhoto={browserPhoto}
          onFocusPhoto={focusBrowserPhoto}
          onOpen={(id, doubleClick) => void openBrowserPhoto(id, doubleClick)}
          onContextMenu={showContextMenu}
          onOpenFolder={() => void openSources('folder')}
          onImport={() => void openImport()}
          onError={setError}
        />
        <div className={styles.consoleSlot} hidden={!consoleOpen} ref={setLibraryConsoleHost} />
      </div>

      <Console
        inspection={workspace === 'editor' ? inspection.pending : undefined}
        host={workspace === 'editor' ? editorConsoleHost : libraryConsoleHost}
        open={consoleOpen}
        followEdits={followAgentEdits}
        onFollowEditsChange={setFollowAgentEdits}
        height={consoleHeight}
        onHeightChange={setConsoleHeight}
        onClose={() => {
          setConsoleOpen(false)
          consoleToggleRef.current?.focus()
        }}
      />

      <footer className={styles.statusBar}>
        <button
          className={styles.consoleToggle}
          data-testid="console-toggle"
          ref={consoleToggleRef}
          aria-expanded={consoleOpen}
          aria-controls="agent-console"
          onClick={() => setConsoleOpen(!consoleOpen)}
        >
          <TerminalSquare size={13} /> Console
        </button>

        <div className={styles.statusLeft}>
          <span>Local library</span>
          <span className={styles.statusSeparator}>/</span>
          <span>
            {library.storedTotal.toLocaleString()}{' '}
            {library.storedTotal === 1 ? 'photograph' : 'photographs'}
          </span>
          {recovery.status && (
            <span role="status">
              {recovery.status}{' '}
              <button onClick={() => void checkpoint.retry().catch(() => {})}>Retry</button>
            </span>
          )}
          <PhotoSaveControl
            panel={statusPanel}
            setPanel={setStatusPanel}
            fallbackFocus={focusConsoleToggle}
            onError={setError}
          />
        </div>
        <div className={styles.statusRight}>
          <PerformanceControl panel={statusPanel} setPanel={setStatusPanel} />
          <TaskCenter
            onOpenResult={openResult}
            tasks={tasks}
            open={tasksOpen}
            onOpenChange={setTasksOpen}
            onCancel={window.irodori.cancelTask}
            onDismiss={dismissTask}
            getErrors={window.irodori.getTaskErrors}
          />
          {appInfo && (
            <AboutControl
              panel={statusPanel}
              setPanel={setStatusPanel}
              info={appInfo}
              updates={updates}
            />
          )}
        </div>
      </footer>
      {contextMenu && (
        <PhotoContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          context={comparisonActions(contextMenu.context)}
          toolbar={contextMenu.toolbar}
          initialFocus={contextMenu.initialFocus}
          pending={actionPending}
          onAction={dispatchPhotoAction}
          onClose={closeContextMenu}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          folders={folders}
          folderId={library.folderId}
          beforeChange={async () => {
            if (crop.active || crop.pending) throw new Error('Apply or cancel the crop first.')
            if (checkpoints.active) throw new Error('End version comparison first.')
            await getSelection()
            await edits.flush()
          }}
          onOpened={library.setFolder}
          load={loadResourceSettings}
          save={saveResourceSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {mergeTargets && (
        <MergeDialog
          ids={mergeTargets.ids}
          mode={mergeTargets.mode}
          onClose={() => {
            setMergeTargets(null)
            restoreFocus()
          }}
          onStarted={(taskId) => {
            const handoff: MergeHandoff = {
              taskId,
              photoId: photo?.id ?? null,
              automatic: workspaceRef.current === 'editor',
              opening: false,
            }
            mergeHandoffRef.current = handoff
            setMergeHandoffPhoto(handoff.automatic ? handoff.photoId : null)
            setMergeTargets(null)
            restoreFocus()
            void refreshTasks()
          }}
        />
      )}
      {pasteTargets && (
        <PasteEditsDialog
          ids={pasteTargets}
          onClose={() => {
            setPasteTargets(null)
            restoreFocus()
          }}
          onStarted={() => {
            setTasksOpen(true)
            void refreshTasks()
          }}
        />
      )}
      {presetTargets && (
        <PasteEditsDialog
          ids={presetTargets.ids}
          preset={presetTargets.preset}
          onClose={() => setPresetTargets(null)}
          onStarted={() => {
            setTasksOpen(true)
            void refreshTasks()
          }}
        />
      )}
      {exportTargets && (
        <ExportDialog
          ids={exportTargets}
          initialPhotoId={exportFocusedId}
          displayTarget={displayTarget}
          previewPolicy={editorPreviewPolicy}
          onProofActiveChange={setExportProofActive}
          onClose={() => {
            setExportTargets(null)
            restoreFocus()
          }}
          onStarted={() => {
            setExportTargets(null)
            restoreFocus()
            setTasksOpen(true)
            void refreshTasks()
          }}
        />
      )}
      {deleteTargets && (
        <DeleteDialog
          photos={deleteTargets}
          onClose={() => {
            setDeleteTargets(null)
            restoreFocus()
          }}
          onStarted={() => {
            setDeleteTargets(null)
            restoreFocus()
            void refreshTasks()
          }}
        />
      )}
      {importOpen && (
        <ImportDialog
          onClose={closeReview}
          onStarted={(destinationFolderId) => {
            closeReview()
            if (destinationFolderId) {
              void folders.reload().catch((error) => setError(String(error)))
              void changeFolder(destinationFolderId)
            }
            void refreshTasks()
          }}
        />
      )}
    </div>
  )
}
