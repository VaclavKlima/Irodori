import { isUpscaled } from '../../../shared/upscaling'
import { DepthBlurPreview } from './DepthBlurPreview'
import type { DepthController } from '../hooks/useDepthBlur'
import { ChevronLeft, ChevronRight, ChevronsLeftRight, FileImage, Layers, Scan } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { flushSync } from 'react-dom'
import type { AdjustmentParameters } from '../../../shared/adjustments'
import {
  neutralAdjustments,
  sameAdjustments,
  snapshotAdjustments,
} from '../../../shared/adjustments'
import type { Photo } from '../../../shared/contracts'
import type { DepthDraft } from '../../../shared/depth-blur'
import { mapCropAffine } from '../../../shared/crop'
import { spatialControlsActive } from '../../../shared/detail-controls'
import type { EditorPreviewPolicy } from '../../../shared/editor-preview-policy'
import type { EditState } from '../../../shared/edits'
import type { DisplayTarget } from '../../../shared/hdr'
import {
  HDR_FIRST_SURFACE_VERSION,
  hdrFirstSurfaceRequestKey,
  type HdrFirstSurfaceOffer,
  type HdrFirstSurfaceRequest,
} from '../../../shared/hdr-first-surface'
import { whiteBalanceSampleArea } from '../../../shared/white-balance-picker'
import type { PreviewViewState } from '../../../shared/workspace'
import layout from '../App.module.css'
import { useComparisonPreview } from '../hooks/useComparisonPreview'
import type { CropController } from '../hooks/useCrop'
import { useForegroundActivity } from '../hooks/useForegroundActivity'
import { useFullPreview } from '../hooks/useFullPreview'
import { useEditedView, type DisplayedView } from '../hooks/useEditedView'
import { useFitEdit } from '../hooks/useFitEdit'
import { usePreviewLookahead } from '../hooks/usePreviewLookahead'
import { editedRecipe, editedView } from '../preview/edited-view'
import {
  previewValues,
  snapshotPreviewAdjustments,
  snapshotPreviewGeometry,
  snapshotPreviewMasks,
} from '../preview/preview-adjustments'
import { fitBacking, type FitEditIntent } from '../../../shared/edited-view'
import { useHdrAnalysis } from '../hooks/useHdrAnalysis'
import { usePanDrag } from '../hooks/usePanDrag'
import { usePreviewAnalysis, type ClippingMask } from '../hooks/usePreviewAnalysis'
import { usePreviewFrame } from '../hooks/usePreviewFrame'
import type { PreviewTools } from '../hooks/usePreviewTools'
import { usePreviewWheel } from '../hooks/usePreviewWheel'
import type { WhiteBalancePickerController } from '../hooks/useWhiteBalancePicker'
import type { ToneCurvesController } from '../hooks/useToneCurves'
import type { MasksController } from '../hooks/useMasks'
import type { RetouchController } from '../hooks/useRetouch'
import { RetouchComparison } from './Retouch'
import { RetouchPreview } from './RetouchPreview'
import { hasMaskedTexture, pointOnlyMaskAdjustments } from '../../../shared/masked-texture'
import { maskCanonicalPoint } from '../../../shared/mask-geometry'
import { MaskOverlayPresenter } from '../preview/mask-overlay'
import { useWorkingPreview } from '../hooks/useWorkingPreview'
import type { EditGestureCommit } from '../preview/edit-gesture'
import {
  constrain,
  INITIAL_VIEW,
  minimumScale,
  normalizedSourcePoint,
  replaceDimensions,
  restoreView,
  savedView,
  stepScale,
  ZOOM_STOPS,
  zoomAt,
  type PresentedPreviewGeometry,
  type Size,
  type View,
} from '../preview/geometry'
import { HdrPresenter } from '../preview/hdr-presenter'
import { imageResourceOwners } from '../preview/image-resource-owners'
import { clippingOverlayPixels } from '../preview/clipping-overlay'
import {
  confirmedAdjustments,
  confirmedGestureCommit,
  texturePreviewParameters,
} from '../preview/confirmed-adjustments'
import type { ReserveNativeMask } from '../preview/native-mask-relay'
import { maskPixelTarget } from '../preview/native-mask-reservation'
import { PreviewPresenter } from '../preview/presenter'
import { rasterPresentationBudget } from '../preview/raster-presentation-budget'
import { CropOverlay } from './CropOverlay'
import { GradientOverlay } from './GradientOverlay'
import styles from './PhotoPreview.module.css'
import { ProgressSpinner } from './ProgressSpinner'
import { IconButton } from './ui/Controls'
import { InspectionRegion } from './InspectionRegion'
import { DiagnosticOverlay } from './DiagnosticOverlay'
import type { InspectionRegionController } from '../hooks/useInspectionRegion'
import type { EditorDiagnosticsController } from '../hooks/useEditorDiagnostics'
import type { ObjectSelectionController } from '../hooks/useObjectSelection'
import { ObjectSelectionOverlay } from './ObjectSelection'
import { inspectionGeometryMatches } from '../preview/inspection-geometry'
import type { EditComparisonSession } from '../../../shared/edit-comparisons'
import { EditComparisonPreview } from './EditComparisonPreview'
import { selectionScreenPoint } from '../preview/object-selection-geometry'
import { neutralMaskColor, neutralMaskLight } from '../../../shared/masks'
import { maskCoverageNodes, maskTreeHasEdges } from '../../../shared/masks-gpu'

function retainBitmapCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return
  const bytes = canvas.width * canvas.height * 4
  return imageResourceOwners.register(() => ({ ramBytes: bytes, vramBytes: bytes })).release
}

interface Model {
  loaded: boolean
  image: Size
  viewport: Size
  view: View
}
interface HdrPublication {
  owner?: string
  target?: string
  sdrOutput?: string
  revision: number
  after: boolean
}
function sdrOutput(target: DisplayTarget) {
  if (target.mode !== 'sdr' || !target.capabilities?.hardware) return
  return JSON.stringify([
    target.outputVersion,
    target.requested,
    target.colorSpace,
    target.compositorMode,
    target.sdrCompatibility,
    target.capabilities.monitor,
    target.capabilities.adapter,
  ])
}
function rasterFitKey(viewport: Size, generation: number) {
  return JSON.stringify([viewport.width, viewport.height, window.devicePixelRatio || 1, generation])
}
interface Props {
  comparison?: EditComparisonSession | null
  onEndComparison?: () => void
  previewPolicy: EditorPreviewPolicy
  authoredHdr?: boolean
  suspended?: boolean
  initialView?: PreviewViewState | null
  onViewChange?: (view: PreviewViewState) => void
  displayTarget: DisplayTarget
  tools: PreviewTools
  gesturing: boolean
  fitIntent?: FitEditIntent
  editingEpoch?: number
  adjustments: AdjustmentParameters
  confirmedEdits?: EditState | null
  gestureCommit?: EditGestureCommit | null
  onEditingReady: (photoId: string | null) => void
  onPresentationFailure: () => void
  photo: Photo | null
  adjacent?: Photo
  group?: { index: number; count: number }
  total: number
  position: number
  onNavigate: (direction: -1 | 1) => Promise<void>
  onOpenFolder: () => void
  onImport: () => void
  onContextMenu: (photo: Photo, element: HTMLElement, x: number, y: number) => void
  whiteBalancePicker?: WhiteBalancePickerController
  toneCurves?: ToneCurvesController
  crop?: CropController
  masks?: MasksController
  retouch?: RetouchController
  depth?: DepthController
  inspection?: InspectionRegionController
  diagnostics?: Pick<EditorDiagnosticsController, 'scope' | 'result' | 'overlay'>
  objectSelection?: ObjectSelectionController
  maskEdgeCoverage?: {
    ready: boolean
    pending: boolean
    error: string
    retry: () => void
    onSourceRequested: () => void
  }
}

function maskCursorStyle(
  geometry: PresentedPreviewGeometry,
  viewport: Size,
  point: { x: number; y: number },
  size: number,
) {
  const { image, view } = geometry,
    scaleX = viewport.width / geometry.viewport.width,
    scaleY = viewport.height / geometry.viewport.height,
    diameter =
      (size / 100) *
      Math.min(
        geometry.maskGeometry?.canonicalWidth ?? image.width,
        geometry.maskGeometry?.canonicalHeight ?? image.height,
      ) *
      view.scale
  return {
    left:
      (geometry.viewport.width / 2 + view.x + (point.x - image.width / 2) * view.scale) * scaleX,
    top:
      (geometry.viewport.height / 2 + view.y + (point.y - image.height / 2) * view.scale) * scaleY,
    width: diameter * scaleX,
    height: diameter * scaleY,
  }
}

// The parent keys this component by photo ID so every new photograph starts in Fit.
export function PhotoPreview(props: Props) {
  const [lastView, setLastView] = useState<PreviewViewState | null>(props.initialView ?? null)
  const onViewChange = props.onViewChange
  const rememberView = useCallback(
    (view: PreviewViewState) => {
      setLastView((previous) =>
        JSON.stringify(previous) === JSON.stringify(view) ? previous : view,
      )
      onViewChange?.(view)
    },
    [onViewChange],
  )
  const onEndComparison = props.onEndComparison
  const endComparison = useCallback(() => {
    const origin = document.activeElement
    const restorePreview =
      origin instanceof HTMLElement && !!origin.closest('[data-testid="edit-comparison-preview"]')
    onEndComparison?.()
    if (restorePreview)
      requestAnimationFrame(() => {
        // Explicit Close/Escape may unmount its focused control. Never replace a
        // newer focus choice in Console, the Versions panel or another dialog.
        if (document.activeElement !== document.body) return
        const canvas = document.querySelector<HTMLElement>('[data-testid="main-preview"]')
        if (canvas && !canvas.closest('[hidden], [inert]')) canvas.focus({ preventScroll: true })
      })
  }, [onEndComparison])
  return (
    <>
      <div
        style={{ display: props.comparison ? 'none' : 'contents' }}
        inert={Boolean(props.comparison)}
      >
        <CurrentPhotoPreview
          {...props}
          suspended={props.suspended || Boolean(props.comparison)}
          onViewChange={rememberView}
        />
      </div>
      {props.comparison && (
        <EditComparisonPreview
          key={props.comparison.id}
          session={props.comparison}
          filename={props.photo?.filename}
          initialView={lastView}
          displayTarget={props.displayTarget}
          previewPolicy={props.previewPolicy}
          suspended={props.suspended}
          onEnd={endComparison}
        />
      )}
    </>
  )
}

function CurrentPhotoPreview({
  previewPolicy,
  authoredHdr = false,
  suspended = false,
  initialView = null,
  onViewChange,
  displayTarget,
  photo,
  adjacent,
  adjustments: providedAdjustments,
  confirmedEdits = null,
  gestureCommit: localGestureCommit = null,
  tools,
  gesturing,
  fitIntent,
  editingEpoch = 0,
  onEditingReady,
  onPresentationFailure,
  group,
  total,
  position,
  onNavigate,
  onOpenFolder,
  onImport,
  onContextMenu,
  whiteBalancePicker,
  toneCurves,
  crop,
  masks,
  retouch,
  depth,
  inspection,
  diagnostics,
  objectSelection,
  maskEdgeCoverage,
}: Props) {
  const cropping = !!crop?.active
  const brush = retouch?.active
    ? retouch.brush
    : masks && {
        active: masks.active,
        drawing: masks.drawing,
        resetKey: masks.resetKey,
        size: masks.workspace.size,
        beginStroke: masks.beginStroke,
        appendStroke: masks.appendStroke,
        endStroke: masks.endStroke,
        cancel: masks.cancel,
        setError: masks.setError,
      }
  const brushSize = brush?.size
  const recoveryView = useRef(initialView)
  const currentTarget = useRef(displayTarget)
  useLayoutEffect(() => {
    currentTarget.current = displayTarget
  }, [displayTarget])
  const overlay = useRef<HTMLCanvasElement>(null)
  const maskOverlay = useRef<HTMLCanvasElement>(null)
  const maskOverlayOwner = useRef<MaskOverlayPresenter | null>(null)
  const maskOverlayFailure = useRef<(message: string) => void>(() => {})
  const maskOverlayReady = useRef<() => void>(() => {})
  const maskPresentationRef = useRef<PresentedPreviewGeometry | undefined>(undefined)
  const redrawMaskCoverage = useRef<() => void>(() => {})
  const [maskPresentation, setMaskPresentation] = useState<PresentedPreviewGeometry>()
  const brushPointer = useRef<number | null>(null)
  const keyboardStroke = useRef(false)
  const brushCursorElement = useRef<HTMLDivElement>(null)
  const [brushCursor, setBrushCursor] = useState<{ x: number; y: number } | null>(null)
  const brushOutput = useRef({ x: 0, y: 0 })
  const [brushPath, setBrushPath] = useState<{ x: number; y: number }[]>([])
  const [split, setSplit] = useState(0.5)
  const divider = useRef<HTMLDivElement>(null)
  const dividerDrag = useRef<{ pointerId: number; offsetX: number } | null>(null)
  const [maskState, setMaskState] = useState<{ key: string; value: ClippingMask }>()
  const viewport = useRef<HTMLDivElement>(null)
  const curvePointer = useRef<number | null>(null)
  useEffect(() => {
    const element = viewport.current
    return () => {
      const id = curvePointer.current
      curvePointer.current = null
      if (id !== null && element?.hasPointerCapture(id)) element.releasePointerCapture(id)
    }
  }, [toneCurves?.active, toneCurves?.resetKey])
  const image = useRef<HTMLCanvasElement>(null)
  const retainedSurface = useRef<HTMLCanvasElement>(null)
  const presenter = useRef<PreviewPresenter | HdrPresenter | null>(null)
  const publishMaskPresentation = useCallback((owner: PreviewPresenter | HdrPresenter) => {
    if (presenter.current !== owner) return
    const geometry = owner.presentedGeometry
    if (!geometry) return
    maskPresentationRef.current = geometry
    redrawMaskCoverage.current()
    setMaskPresentation(geometry)
  }, [])
  const readMaskPresentation = useCallback(() => {
    const geometry = maskPresentationRef.current
    return geometry && presenter.current?.presentedGeometry === geometry ? geometry : undefined
  }, [])
  const registerGradientGeometry = masks?.setGradientGeometry
  useEffect(() => {
    registerGradientGeometry?.(maskPresentation?.maskGeometry)
  }, [registerGradientGeometry, maskPresentation?.maskGeometry, masks?.resetKey])
  const hdrRetirement = useRef<Promise<void>>(Promise.resolve())
  const failPresentation = useRef<((reason: string) => void) | undefined>(undefined)
  const firstSurfacePolicyOwner = useRef<HdrPresenter | null>(null)
  const retiringEye = useRef<DisplayedView>(undefined)
  const [retainedFrame, setRetained] = useState<{
    sourceSpace: string
    revision: number
    comparison: string
    binding: string
    hdrOwner?: string
    targetGeneration?: string
    eye?: DisplayedView
  } | null>(null)
  const [geometryRevision, setGeometryRevision] = useState(0)
  const invalidatedBy = useRef(0)
  const restoreCanvasFocus = useRef(false)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      // The photo-keyed owner and its recovery canvas are both being discarded.
      // Same-photo canvas replacements leave this owner mounted.
      mounted.current = false
    }
  }, [])
  const attachCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    if (!canvas) {
      maskPresentationRef.current = undefined
      maskOverlayOwner.current?.clear()
      setMaskPresentation(undefined)
      setBrushCursor(null)
      restoreCanvasFocus.current ||= document.activeElement === image.current
      const previous = image.current,
        surface = retainedSurface.current
      // Geometry/source changes cannot reuse the old recovery canvas. Avoid
      // synchronously converting a full Retina frame that will be rejected below.
      if (
        mounted.current &&
        surface &&
        previous?.dataset.editing === 'ready' &&
        (retiringEye.current ||
          Number(previous.dataset.frameGeometryRevision ?? 0) >= invalidatedBy.current)
      ) {
        const identity = {
          sourceSpace: previous.dataset.frameSourceSpace ?? 'confirmed',
          revision: Number(previous.dataset.frameGeometryRevision ?? -1),
          comparison: previous.dataset.comparison ?? 'after',
          binding: previous.dataset.spatialComparisonBinding ?? 'single',
          hdrOwner: previous.dataset.hdrPresentationOwner,
          targetGeneration: previous.dataset.targetGeneration,
        }
        try {
          if (previous.dataset.backend === 'webgpu-hdr') {
            // Materialize owned completed CPU half pixels before clearing the old ref.
            // Device loss may already have done this before React replaces the canvas.
            const activePresenter = presenter.current
            const recovered =
              activePresenter instanceof HdrPresenter
                ? activePresenter.recoverCompletedFrame(surface)
                : surface.dataset.presentationSerial === previous.dataset.presentationSerial
            if (recovered) setRetained({ ...identity, eye: retiringEye.current })
          } else {
            const scale = Math.min(1, 1024 / Math.max(previous.width, previous.height))
            surface.width = Math.max(1, Math.round(previous.width * scale))
            surface.height = Math.max(1, Math.round(previous.height * scale))
            surface.getContext('2d')!.drawImage(previous, 0, 0, surface.width, surface.height)
            setRetained(identity)
          }
        } catch {
          /* Keep first-render loading explicit if a lost device cannot be copied. */
        }
      }
      // A queued frame can run before passive effect cleanup. Retire the detached
      // canvas's owner before a new working source can reach its old presenter.
      const detachedPresenter = presenter.current
      if (detachedPresenter) {
        if (presenter.current === detachedPresenter) presenter.current = null
        detachedPresenter.dispose()
        hdrRetirement.current = detachedPresenter.whenDisposed
        void hdrRetirement.current.catch(() => undefined)
      }
    }
    image.current = canvas
    if (canvas && restoreCanvasFocus.current) {
      canvas.focus({ preventScroll: true })
      restoreCanvasFocus.current = document.activeElement !== canvas
    }
  }, [])
  const [model, setModel] = useState<Model>({
    loaded: false,
    image: { width: photo?.width ?? 0, height: photo?.height ?? 0 },
    viewport: { width: 0, height: 0 },
    view: INITIAL_VIEW,
  })
  const current = useRef(model)
  useEffect(() => {
    const element = viewport.current
    return () => {
      const id = brushPointer.current
      brushPointer.current = null
      keyboardStroke.current = false
      if (id !== null && element?.hasPointerCapture(id)) element.releasePointerCapture(id)
    }
  }, [brush?.active, brush?.resetKey])

  useEffect(() => {
    if (brush?.drawing) return
    const id = brushPointer.current
    brushPointer.current = null
    keyboardStroke.current = false
    if (id !== null && viewport.current?.hasPointerCapture(id))
      viewport.current.releasePointerCapture(id)
  }, [brush?.drawing])
  const framingView = useRef<{ image: Size; view: View } | null>(null)
  const [hdrAttempt, setHdrAttempt] = useState(0)
  const [presenterGeneration, setPresenterGeneration] = useState(0)
  const [hdrFailure, setHdrFailure] = useState<{
    owner: string
    capabilityGeneration: number
    reason: string
  } | null>(null)
  const [authoredHdrDemand, setAuthoredHdrDemand] = useState<{
    monitor: string
    headroomStops: number
  } | null>(null)
  const monitorIdentity = displayTarget.capabilities?.monitor
    ? JSON.stringify(displayTarget.capabilities.monitor)
    : null
  const headroomStops = displayTarget.capabilities?.headroomStops
  const compositorSdr = displayTarget.compositorMode === 'sdr'
  const gpuCapabilityFailure = [
    'device-lost',
    'adapter-unavailable',
    'canvas-unsupported',
  ].includes(displayTarget.capabilities?.failure ?? '')
  const holdAuthoredHdrSource = Boolean(
    authoredHdr &&
    authoredHdrDemand &&
    authoredHdrDemand.monitor === monitorIdentity &&
    authoredHdrDemand.headroomStops > 0 &&
    typeof headroomStops === 'number' &&
    headroomStops > 0 &&
    !compositorSdr &&
    displayTarget.requested !== 'sdr' &&
    gpuCapabilityFailure,
  )
  useEffect(() => {
    if (
      !authoredHdrDemand ||
      (authoredHdr &&
        displayTarget.requested !== 'sdr' &&
        !compositorSdr &&
        monitorIdentity === authoredHdrDemand.monitor &&
        !(
          displayTarget.capabilities?.hardware &&
          displayTarget.capabilities.extended &&
          (displayTarget.compositorMode === 'unknown' ||
            !(typeof headroomStops === 'number' && headroomStops > 0))
        ))
    )
      return
    // A real display/source choice releases the interrupted HDR demand.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAuthoredHdrDemand(null)
  }, [authoredHdrDemand, authoredHdr, displayTarget, monitorIdentity, headroomStops, compositorSdr])
  const firstSurfaceRequest = useMemo<HdrFirstSurfaceRequest | undefined>(() => {
    if (
      !photo ||
      (hdrFailure && hdrFailure.capabilityGeneration === displayTarget.generation) ||
      suspended ||
      gesturing ||
      cropping ||
      (confirmedEdits &&
        (isUpscaled(confirmedEdits.settings.upscaling) ||
          spatialControlsActive(confirmedEdits.settings)))
    )
      return undefined
    // An optional display surface requires confirmed edits; original-source preparation does not.
    if (
      !confirmedEdits ||
      confirmedEdits.photoId !== photo.id ||
      confirmedEdits.settings.processing !== 'hdr-v1' ||
      model.viewport.width <= 0 ||
      model.viewport.height <= 0
    )
      return undefined
    if (!sameAdjustments(providedAdjustments, confirmedEdits.settings)) return undefined
    return {
      version: HDR_FIRST_SURFACE_VERSION,
      generation: editingEpoch + 1,
      settingsRevision: confirmedEdits.revision,
      parameters: snapshotAdjustments(confirmedEdits.settings),
      target: displayTarget,
      viewport: model.viewport,
      dpr: window.devicePixelRatio || 1,
      view: model.view,
      comparison: tools.mode,
      split,
      hdrRanges: tools.hdrRanges,
      kernel: 'linear64',
      // The hook captures live existing owners after earlier presenters drain.
      rendererReservation: { ramBytes: 0, vramBytes: 0 },
    }
  }, [
    photo,
    hdrFailure,
    suspended,
    gesturing,
    confirmedEdits,
    providedAdjustments,
    editingEpoch,
    displayTarget,
    model.viewport,
    model.view,
    tools.mode,
    split,
    tools.hdrRanges,
    cropping,
  ])
  const firstSurfaceKey = firstSurfaceRequest ? hdrFirstSurfaceRequestKey(firstSurfaceRequest) : ''
  const draft = suspended ? null : depth?.draft
  const [displayedDepth, setDisplayedDepth] = useState<DepthDraft | null>(null)
  if (displayedDepth && displayedDepth.draftId !== draft?.draftId) setDisplayedDepth(null)
  // Keep the presented Photo request and its canvas alive until the depth layer covers it.
  const depthPhoto =
    draft?.view === 'photo' && depth?.view === 'photo'
      ? draft
      : draft && displayedDepth?.draftId === draft.draftId && displayedDepth.view === 'photo'
        ? displayedDepth
        : undefined
  const dpr = window.devicePixelRatio || 1
  // A scale-only move need not resize the CSS viewport or change output
  // primaries. Re-arm the resolution query at the new density.
  const [, setDensity] = useState(dpr)
  useLayoutEffect(() => {
    const density = matchMedia(`(resolution: ${dpr}dppx)`)
    const changed = () => setDensity(window.devicePixelRatio || 1)
    window.addEventListener('resize', changed)
    density.addEventListener('change', changed)
    return () => {
      window.removeEventListener('resize', changed)
      density.removeEventListener('change', changed)
    }
  }, [dpr])
  const fitViewport =
    previewPolicy.presentationCache &&
    !suspended &&
    !gesturing &&
    !cropping &&
    !depthPhoto &&
    (!initialView || initialView.fit || model.loaded) &&
    model.view.fit &&
    tools.mode === 'after' &&
    !tools.hdrRanges &&
    fitBacking({ viewport: model.viewport, dpr })
      ? { viewport: model.viewport, dpr, target: displayTarget }
      : undefined
  const ordinaryRaster =
    !!photo &&
    confirmedEdits?.photoId === photo.id &&
    confirmedEdits.settings.processing === 'display-referred-v1'
  // On restore the provisional startup display generation can change just
  // after the one-shot Fit request. Let the first probe settle, but never
  // block source work on a permission prompt or a stalled display driver.
  const [probeExpired, setProbeExpired] = useState(false)
  const waitingForDisplay =
    initialView?.fit &&
    previewPolicy.presentationCache &&
    !ordinaryRaster &&
    !displayTarget.capabilities?.adapter &&
    !displayTarget.capabilities?.failure &&
    !probeExpired
  useEffect(() => {
    if (!waitingForDisplay) return
    const timer = setTimeout(() => setProbeExpired(true), 250)
    return () => clearTimeout(timer)
  }, [waitingForDisplay])
  const retainRaster = useCallback(() => {
    const owner = presenter.current
    return owner instanceof PreviewPresenter && owner.canRetainOverlay()
  }, [])
  const full = useFullPreview(
    photo?.id,
    !suspended && !waitingForDisplay,
    holdAuthoredHdrSource ? 'hdr' : displayTarget.mode,
    firstSurfaceRequest,
    ordinaryRaster,
    cropping ? crop?.context?.revision : undefined,
    photo?.sourceSha256,
    depthPhoto,
    fitViewport,
    retainRaster,
    !!photo && photo.previewSource !== 'image' && !authoredHdr,
    previewPolicy.editableFit,
  )
  const onSourceRequested = maskEdgeCoverage?.onSourceRequested
  useEffect(() => {
    if (full.requestId) onSourceRequested?.()
  }, [full.requestId, onSourceRequested])
  const rasterGestureActive =
    ordinaryRaster &&
    model.view.fit &&
    tools.mode === 'after' &&
    gesturing &&
    (!masks?.gesturing || !!previewValues(providedAdjustments.localMasks))
  const { parameters: adjustments, ready: textureParametersReady } = useMemo(
    () =>
      full.preview?.sourceSpace !== 'uncropped' &&
      full.preview?.adjustments &&
      hasMaskedTexture(full.preview.adjustments)
        ? texturePreviewParameters(
            full.preview.adjustments,
            providedAdjustments,
            full.preview.maskGeometry,
            rasterGestureActive,
          )
        : {
            parameters: {
              ...(full.preview?.sourceSpace === 'uncropped'
                ? pointOnlyMaskAdjustments(providedAdjustments)
                : providedAdjustments),
              maskGeometry: full.preview?.maskGeometry,
            },
            ready: true,
          },
    [providedAdjustments, full.preview, rasterGestureActive],
  )
  // Don't detach a second set of encoded planes for a draw which the
  // ordered Texture guard cannot submit. Before still owns its full context.
  const drawableMasks =
    textureParametersReady || tools.mode === 'before' ? adjustments.localMasks : undefined
  const drawMasks = useMemo(
    () => drawableMasks && snapshotPreviewMasks(drawableMasks),
    [drawableMasks],
  )
  const drawGeometry = useMemo(
    () => snapshotPreviewGeometry(adjustments.maskGeometry),
    [adjustments.maskGeometry],
  )
  const drawAdjustments = useMemo(
    () =>
      snapshotPreviewAdjustments({
        ...adjustments,
        localMasks: drawMasks,
        maskGeometry: drawGeometry,
      }),
    [adjustments, drawMasks, drawGeometry],
  )
  const diagnosticAdjustments = useMemo(
    () => snapshotAdjustments({ ...adjustments, localMasks: undefined, maskGeometry: undefined }),
    [adjustments],
  )
  const confirmedParameters = useMemo(
    () => confirmedAdjustments(confirmedEdits, photo?.id, full.preview ?? undefined),
    [confirmedEdits, photo?.id, full.preview],
  )
  const recipe = useMemo(
    () =>
      previewPolicy.presentationCache &&
      !suspended &&
      !cropping &&
      !depthPhoto &&
      (!gesturing || tools.fitSource !== undefined)
        ? editedRecipe(photo, confirmedEdits)
        : undefined,
    [
      previewPolicy.presentationCache,
      suspended,
      cropping,
      depthPhoto,
      gesturing,
      tools.fitSource,
      photo,
      confirmedEdits,
    ],
  )
  const gestureConfirmation = useMemo(
    () =>
      confirmedEdits && confirmedParameters
        ? {
            revision: confirmedEdits.revision,
            settings: confirmedParameters,
            recipe: full.preview?.settingsRevision === confirmedEdits.revision ? recipe : undefined,
          }
        : null,
    [confirmedEdits, confirmedParameters, recipe, full.preview?.settingsRevision],
  )
  const presentationState = previewPolicy.presentationCache ? gestureConfirmation : null
  const gestureCommit = useMemo(
    () =>
      previewPolicy.interactivePrecision === 'f32'
        ? confirmedGestureCommit(localGestureCommit, photo?.id, full.preview ?? undefined)
        : null,
    [previewPolicy.interactivePrecision, localGestureCommit, photo?.id, full.preview],
  )
  const { isFirstSurfaceCurrent } = full
  const { begin: beginActivity, pulse: pulseActivity } = useForegroundActivity(
    photo?.id,
    undefined,
    !suspended,
  )
  const [displayedUrl, setDisplayedUrl] = useState('')
  const [rasterFrame, setRasterFrame] = useState<{
    key: string
    url?: string
    texture?: string
    fitAfter?: string
  } | null>(null)
  const [loadedPlaceholder, setLoadedPlaceholder] = useState('')
  const [readyHdrOwner, setPresentedOwner] = useState<HdrPublication>()
  const presentedRevision = readyHdrOwner?.revision
  const [analysisPresentationSerial, setAnalysisPresentationSerial] = useState(0)
  const [rasterHistogramError, setRasterHistogramError] = useState<string | undefined>()
  const [rasterClippingFailure, setRasterClippingFailure] = useState<{
    key: string
    message: string
  }>()
  const maskPublication = useRef<string | undefined>(undefined)
  const hdrLoaded = useCallback(() => {
    const presentedOwner = presenter.current
    if (presentedOwner) publishMaskPresentation(presentedOwner)
    const data = image.current?.dataset
    setPresentedOwner({
      owner: data?.hdrPresentationOwner,
      target: data?.targetGeneration,
      sdrOutput:
        String(currentTarget.current.generation) === data?.targetGeneration
          ? sdrOutput(currentTarget.current)
          : undefined,
      revision: Number(data?.presentedSettingsRevision),
      after: data?.comparison === 'after' && data.hdrRanges === 'false',
    })
    const target = currentTarget.current,
      caps = target.capabilities
    if (
      authoredHdr &&
      target.mode === 'hdr' &&
      target.requested !== 'sdr' &&
      caps?.monitor &&
      typeof caps.headroomStops === 'number' &&
      caps.headroomStops > 0
    ) {
      const monitor = JSON.stringify(caps.monitor),
        headroomStops = caps.headroomStops
      setAuthoredHdrDemand((previous) =>
        previous?.monitor === monitor && previous.headroomStops === headroomStops
          ? previous
          : { monitor, headroomStops },
      )
    }
    const owner = presenter.current
    const key = owner instanceof HdrPresenter ? owner.maskPublicationKey : undefined
    // Overlay state also causes same-pixel redraws. Only a different actual
    // normal publication retries analysis after presentation preemption.
    if (key !== undefined && key !== maskPublication.current) {
      maskPublication.current = key
      setAnalysisPresentationSerial((value) => value + 1)
    }
  }, [authoredHdr, publishMaskPresentation])
  const [cachedOwner, setCachedOwner] = useState<HdrPublication>()
  const [firstSurfaceFenced, setFirstSurfaceReady] = useState(false)
  const [firstSurfacePainted, setFirstSurfacePainted] = useState(false)
  const firstSurfaceId = useRef('')
  const selectedAt = useRef(0)
  const firstPresentedMs = useRef<number | undefined>(undefined)
  const firstUsefulMs = useRef<number | undefined>(undefined)
  const nativeEditingReadyMs = useRef<number | undefined>(undefined)
  const firstSurfacePresented = useCallback(
    (offer: HdrFirstSurfaceOffer, phase: 'fenced' | 'painted' | 'invalidated') => {
      if (phase === 'invalidated') {
        if (firstSurfaceId.current === offer.surfaceId) {
          firstSurfaceId.current = ''
          setFirstSurfaceReady(false)
          setFirstSurfacePainted(false)
        }
        return
      }
      if (!isFirstSurfaceCurrent(offer)) return
      if (phase === 'fenced') {
        const activePresenter = presenter.current,
          canvas = image.current,
          previous = current.current
        if (
          !(activePresenter instanceof HdrPresenter) ||
          !canvas ||
          canvas.dataset.firstSurfaceId !== offer.surfaceId
        )
          return
        if (
          canvas.dataset.previewRequestId !== offer.requestId ||
          previous.viewport.width !== offer.identity.viewport.width ||
          previous.viewport.height !== offer.identity.viewport.height ||
          (window.devicePixelRatio || 1) !== offer.identity.dpr
        ) {
          activePresenter.invalidateFirstSurface()
          return
        }
        // This callback runs after the real asynchronous GPU fence, outside React
        // lifecycle work. Commit authoritative geometry before any visible paint;
        // the presenter starts its two real paint observations only after return.
        canvas.style.visibility = 'hidden'
        canvas.dataset.frameSourceSpace = 'confirmed'
        canvas.dataset.frameGeometryRevision = String(offer.identity.settingsRevision)
        flushSync(() => {
          const next = {
            ...previous,
            image: { ...offer.identity.image },
            view: { ...offer.identity.view },
          }
          current.current = next
          setModel(next)
          firstSurfaceId.current = offer.surfaceId
          setFirstSurfaceReady(true)
        })
        // A synchronous commit may also flush a pending selection or target update.
        if (
          presenter.current === activePresenter &&
          image.current === canvas &&
          !isFirstSurfaceCurrent(offer)
        )
          activePresenter.invalidateFirstSurface()
      } else if (firstSurfaceId.current === offer.surfaceId) {
        firstUsefulMs.current ??= performance.now() - selectedAt.current
        setFirstSurfacePainted(true)
      }
    },
    [isFirstSurfaceCurrent],
  )
  useEffect(() => {
    selectedAt.current = performance.now()
    firstPresentedMs.current = undefined
    firstUsefulMs.current = undefined
    nativeEditingReadyMs.current = undefined
  }, [photo?.id, suspended])
  const cachedPresented = useCallback(
    (presented: boolean) => {
      if (presented) {
        firstUsefulMs.current ??= performance.now() - selectedAt.current
        const owner = presenter.current
        if (owner) publishMaskPresentation(owner)
      }
      const data = image.current?.dataset
      setCachedOwner(
        presented
          ? {
              owner: data?.hdrPresentationOwner,
              revision: Number(data?.cachedSettingsRevision),
              target: data?.cachedTargetGeneration,
              after: true,
            }
          : undefined,
      )
    },
    [publishMaskPresentation],
  )
  const sourceReady = Boolean(
    full.preview && (displayedUrl === full.preview.url || full.preview.linear?.hdr),
  )
  const live = useWorkingPreview(
    full.preview,
    sourceReady && !suspended,
    !!depthPhoto,
    full.retainedRasterRevision,
  )
  const { generation } = live
  const working = live.working
  const { mode, hdrRanges, analyze, update } = tools
  const cancelRangeMask = masks?.cancel
  const rangeTransient = masks?.rangePicking || masks?.rangeCreating
  const rangeAfterSeen = useRef(false)
  useEffect(() => {
    if (!rangeTransient) rangeAfterSeen.current = false
    else if (mode === 'after') rangeAfterSeen.current = true
    else if (rangeAfterSeen.current) cancelRangeMask?.()
  }, [mode, rangeTransient, cancelRangeMask])
  const comparisonRequired =
    !!full.preview?.requiresUnfilteredComparison && mode !== 'after' && !cropping
  const comparison = useComparisonPreview(
    full.preview,
    comparisonRequired && !suspended && sourceReady,
  )
  const comparisonAlias =
    !!comparison.preview?.linear &&
    comparison.preview.linear.sha256 === full.preview?.workingSource?.workingSha256 &&
    JSON.stringify(comparison.preview.linear.transform) ===
      JSON.stringify(full.preview?.linear?.transform)
  const comparisonLive = useWorkingPreview(
    comparison.preview,
    comparisonRequired && !suspended && !comparisonAlias,
  )
  const verifiedBefore =
    comparison.preview?.linear &&
    comparisonLive.working?.identity ===
      `${comparison.preview.linear.url}:${comparison.preview.linear.sha256}`
      ? comparisonLive.working
      : null
  const beforeWorking = comparisonAlias ? working : verifiedBefore
  const comparisonReady = !comparisonRequired || (!!working && !!beforeWorking)
  const comparisonError = comparisonRequired
    ? comparison.error || (!comparisonAlias && comparisonLive.error) || ''
    : ''
  const comparisonBinding = comparisonRequired
    ? JSON.stringify([
        full.preview?.workingSource?.workingSha256,
        comparison.preview?.linear?.sha256 ?? 'pending',
      ])
    : 'single'
  const analysisWorking = mode === 'before' && comparisonRequired ? beforeWorking : working
  const editingSurface = !!working
  const firstSurface =
    full.firstSurface && full.isFirstSurfaceCurrent(full.firstSurface) ? full.firstSurface : null
  const hdrSurface = !!(firstSurface || full.preview?.linear?.hdr || working?.hdr)
  // Rendered raster revisions do not replace the already uploaded working source.
  const hdrOwnerKey = !(hdrSurface || working?.hdr)
    ? 'raster'
    : full.preview?.requiresUnfilteredComparison
      ? JSON.stringify([full.preview.workingSource, full.preview.linear?.sha256])
      : (firstSurface?.identity.parentWorkingKey ??
        (full.preview?.format === 'hdr-working'
          ? full.preview.firstSurfaceLineage?.parentWorkingKey
          : undefined) ??
        full.preview?.linear?.sha256 ??
        working?.hdr?.sha256 ??
        'pending')
  const presenterRoute = hdrSurface ? 'hdr' : editingSurface ? 'raster-edit' : 'raster-preview'
  const hdrPresentationOwner = JSON.stringify([hdrOwnerKey, generation, hdrAttempt])
  const canvasKey = `${hdrPresentationOwner}-${presenterRoute}`
  // A replaced canvas must never inherit its predecessor's ready flag, even
  // for the render before passive teardown. Keep the matching Fit visible.
  const nativeDrawn = hdrSurface && readyHdrOwner?.owner === hdrPresentationOwner
  const cachedDrawn = hdrSurface && cachedOwner?.owner === hdrPresentationOwner
  const rasterReady =
    rasterFrame?.key === canvasKey &&
    (presenterRoute === 'raster-preview'
      ? rasterFrame.url === full.preview?.url
      : rasterFrame.texture === full.preview?.preparedMaskStack?.key)
  const retryOwner = useRef(hdrPresentationOwner)
  useLayoutEffect(() => {
    retryOwner.current = hdrPresentationOwner
  }, [hdrPresentationOwner])
  const gpuError = hdrFailure?.owner === hdrPresentationOwner ? hdrFailure.reason : ''
  const requestedView = useMemo(
    () =>
      recipe && mode === 'after' && !hdrRanges && (!initialView || initialView.fit || model.loaded)
        ? editedView(recipe, model.viewport, model.view, displayTarget, dpr)
        : undefined,
    [
      recipe,
      mode,
      hdrRanges,
      initialView,
      model.loaded,
      model.viewport,
      model.view,
      displayTarget,
      dpr,
    ],
  )
  const eyeRequest = masks?.eyeRequest
  const pendingView = useMemo(() => {
    if (
      !eyeRequest ||
      !photo ||
      suspended ||
      cropping ||
      depthPhoto ||
      mode !== 'after' ||
      hdrRanges ||
      !previewPolicy.presentationCache ||
      gpuError ||
      full.error
    )
      return
    const next = editedRecipe(photo, { ...eyeRequest, photoId: photo.id })
    return next && editedView(next, model.viewport, model.view, displayTarget, dpr)
  }, [
    eyeRequest,
    photo,
    suspended,
    cropping,
    depthPhoto,
    mode,
    hdrRanges,
    previewPolicy.presentationCache,
    gpuError,
    full.error,
    model.viewport,
    model.view,
    displayTarget,
    dpr,
  ])
  // Only mask eyes may carry a previous view across a revision. Use the same
  // source, recipe, Fit and target identity as the cache, ignoring just root
  // visibility. This key is never used to look up or authorize new pixels.
  const allowEye =
    !!fitViewport &&
    !draft &&
    !gpuCapabilityFailure &&
    !gpuError &&
    !full.error &&
    !live.error &&
    !maskEdgeCoverage?.error &&
    !masks?.error
  const eyeScope = useMemo(() => {
    if (!allowEye || !photo) return
    const state = eyeRequest ? { ...eyeRequest, photoId: photo.id } : confirmedEdits
    if (!state?.settings.maskStack.length) return
    const base = editedRecipe(photo, {
      ...state,
      settings: {
        ...state.settings,
        maskStack: state.settings.maskStack.map((mask) => ({ ...mask, enabled: true })),
      },
    })
    return base && editedView(base, model.viewport, model.view, displayTarget, dpr)?.key
  }, [allowEye, eyeRequest, photo, confirmedEdits, model.view, model.viewport, displayTarget, dpr])
  // The intent disappears after the edit reply, well before its pixels arrive.
  // Keep it only for the exact revision and recipe that were requested.
  const [lastEye, setLastEye] = useState<{ key: string; revision: number }>()
  const eye =
    eyeScope &&
    pendingView &&
    eyeRequest &&
    geometryRevision <= eyeRequest.revision &&
    (!confirmedEdits || confirmedEdits.revision === eyeRequest.revision - 1)
      ? { key: pendingView.key, revision: eyeRequest.revision }
      : eyeScope &&
          lastEye &&
          confirmedEdits?.revision === lastEye.revision &&
          requestedView?.key === lastEye.key
        ? lastEye
        : undefined
  if (eye?.key !== lastEye?.key || eye?.revision !== lastEye?.revision) setLastEye(eye)
  const confirmedEye =
    !!eye && confirmedEdits?.revision === eye.revision && requestedView?.key === eye.key

  // A GPU cache restore and the native upload can finish while a slider
  // already owns the linear Fit. Neither draw of its base revision can
  // disable that control mid-drag or replace the accepted draft on release.
  const point = fitIntent ?? localGestureCommit?.fit
  const preparedPoint =
    previewPolicy.editableFit &&
    nativeDrawn &&
    readyHdrOwner.after &&
    readyHdrOwner.target === String(displayTarget.generation) &&
    full.preview?.editableTextureFit &&
    full.preview.requestId === full.requestId &&
    full.preview.photoId === photo?.id &&
    full.preview.settingsRevision === presentedRevision &&
    confirmedEdits?.revision === presentedRevision &&
    !suspended &&
    !cropping &&
    !draft &&
    !eye &&
    !gpuError &&
    !full.error &&
    !maskEdgeCoverage?.error &&
    !masks?.gesturing &&
    mode === 'after' &&
    !hdrRanges &&
    model.view.fit &&
    maskPresentation?.view.fit &&
    maskPresentation.viewport.width === model.viewport.width &&
    maskPresentation.viewport.height === model.viewport.height
  const pointBase =
    point &&
    point.sourceSha256 === (photo?.sourceSha256 ?? photo?.id) &&
    point.generation === displayTarget.generation &&
    point.dpr === dpr &&
    point.viewport.width === model.viewport.width &&
    point.viewport.height === model.viewport.height &&
    (point.requestId === full.requestId || localGestureCommit?.fit === point)
      ? point.revision
      : undefined
  const hdrReady =
    nativeDrawn &&
    (presentedRevision !== pointBase || preparedPoint) &&
    (!eye || (confirmedEye && presentedRevision === eye.revision))
  const cachedDisplayReady =
    cachedDrawn &&
    cachedOwner.revision !== pointBase &&
    (!eye || (confirmedEye && cachedOwner.revision === eye.revision))
  const firstSurfaceReady =
    firstSurfaceFenced &&
    (!eye || (confirmedEye && firstSurface?.identity.settingsRevision === eye.revision))
  useEffect(() => {
    if (!hdrReady) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRetained(null)
  }, [hdrReady])
  const earlyRequest =
    !gpuError &&
    !full.error &&
    !maskEdgeCoverage?.error &&
    !firstSurfaceReady &&
    !cachedDisplayReady &&
    // Point-only masks may reuse a healthy working source. Its readiness does
    // not mean the presenter has drawn this revision's new coverage yet.
    !(
      hdrReady &&
      working?.hdr &&
      sourceReady &&
      (!confirmedEdits?.settings.maskStack.length || presentedRevision === confirmedEdits.revision)
    )
      ? requestedView
      : undefined
  const publication = hdrReady ? readyHdrOwner : cachedDisplayReady ? cachedOwner : undefined
  const nativeFit = Boolean(
    eyeScope &&
    requestedView?.fit &&
    publication?.after &&
    publication.revision === confirmedEdits?.revision &&
    publication.target === String(displayTarget.generation) &&
    maskPresentation?.view.fit &&
    maskPresentation.viewport.width === model.viewport.width &&
    maskPresentation.viewport.height === model.viewport.height,
  )
  const confirmedView = eye && !confirmedEye ? undefined : nativeFit ? requestedView : earlyRequest
  const lookup = confirmedView ?? pendingView
  const lookupRevision = confirmedView ? confirmedEdits?.revision : eyeRequest?.revision
  const pointViewport =
    !hdrReady &&
    !firstSurfaceReady &&
    !cachedDisplayReady &&
    !gpuError &&
    !full.error &&
    !suspended &&
    !cropping &&
    !draft &&
    !eye &&
    mode === 'after' &&
    !hdrRanges &&
    model.view.fit
      ? { target: displayTarget, viewport: model.viewport, dpr }
      : undefined
  const {
    canvases,
    front,
    shown: editedFrame,
    held,
  } = useEditedView(
    lookup && lookupRevision !== undefined
      ? {
          view: lookup,
          target: displayTarget,
          revision: lookupRevision,
          confirmed: !!confirmedView,
          requestId: full.requestId,
          sourceSha256: photo?.sourceSha256 ?? photo?.id,
          editableFit: previewPolicy.editableFit,
        }
      : undefined,
    full.fitLookup,
    eyeScope,
    !!eye,
    nativeFit ? (hdrReady ? 'native' : 'cached') : undefined,
    pointViewport && localGestureCommit
      ? {
          ...pointViewport,
          photoId: localGestureCommit.photoId,
          baseRevision: localGestureCommit.baseRevision,
        }
      : undefined,
  )
  const editableFit =
    (preparedPoint ||
      (editedFrame?.editable &&
        editedFrame.token === full.requestId &&
        confirmedView?.fit &&
        !held &&
        !hdrReady)) &&
    confirmedEdits &&
    photo &&
    !eye &&
    !draft
      ? {
          photoId: photo.id,
          requestId: full.requestId,
          sourceSha256: photo.sourceSha256 ?? photo.id,
          revision: confirmedEdits.revision,
          target: displayTarget,
          viewport: model.viewport,
          dpr,
        }
      : undefined
  const {
    canvases: editCanvases,
    shown: fitPaint,
    available: fitAvailable,
  } = useFitEdit(
    editableFit,
    gesturing && !masks?.gesturing ? providedAdjustments : undefined,
    fitIntent,
    localGestureCommit,
    !editedFrame || editableFit || held ? pointViewport : undefined,
  )
  const early = fitPaint ? 'interactive-fit' : editedFrame?.source
  const earlyVisible = early !== undefined
  const fitRequestId = fitAvailable ? editableFit?.requestId : undefined
  const fitRevision = editableFit?.revision
  const fitSourceSha = editableFit?.sourceSha256
  const interruptedFit =
    !!fitIntent && !localGestureCommit && !fitAvailable && !hdrReady && gesturing
  useLayoutEffect(() => {
    // A pressure revocation or a lost draft device must not strand an
    // accepted input when its disabled range stops receiving pointer-up.
    if (interruptedFit) onPresentationFailure()
  }, [interruptedFit, onPresentationFailure])
  useLayoutEffect(() => {
    if (!fitRequestId || !fitSourceSha || fitRevision === undefined) return
    update({
      fitSource: {
        requestId: fitRequestId,
        sourceSha256: fitSourceSha,
        revision: fitRevision,
        generation: displayTarget.generation,
        viewport: { width: model.viewport.width, height: model.viewport.height },
        dpr,
      },
    })
    return () => update({ fitSource: undefined })
  }, [
    fitRequestId,
    fitRevision,
    fitSourceSha,
    displayTarget.generation,
    model.viewport.width,
    model.viewport.height,
    dpr,
    update,
  ])
  const holdingMain =
    held?.source === 'native' &&
    !earlyVisible &&
    ((nativeDrawn && presentedRevision === held.input.revision) ||
      (cachedDrawn && cachedOwner.revision === held.input.revision))
  useLayoutEffect(() => {
    // On a slow or refused cache blit, the outgoing native owner still has its
    // completed recovery plane. Do not recover an unrelated source change.
    retiringEye.current = holdingMain && nativeDrawn ? held : undefined
  }, [held, holdingMain, nativeDrawn])
  useLayoutEffect(() => {
    const data = image.current?.dataset
    // Until the edit event the old native revision is still confirmed. After
    // it, a point-only eye can reuse that owner but is not yet a new draw.
    if (
      eye?.revision !== undefined &&
      !hdrReady &&
      nativeDrawn &&
      confirmedEdits?.revision !== readyHdrOwner.revision &&
      data?.editing === 'ready'
    )
      image.current?.setAttribute('data-editing', 'updating')
  }, [eye?.revision, hdrReady, nativeDrawn, confirmedEdits?.revision, readyHdrOwner])
  // The graph follows the fenced pixels, not an offer in transit. Keep it
  // during native upload/readback until analyze() publishes the new graph.
  const previewGraph = useRef(false)
  // The headroom ramp can cross native handoff while the first native
  // histogram is still running. The Rec.2020 content bins are independent
  // of SDR headroom, just like the already fenced After surface.
  const graphView = held?.input.view ?? requestedView
  const graphKey = graphView?.sdrPaintKey ?? graphView?.key
  const graphRevision = held?.input.revision ?? confirmedEdits?.revision
  useLayoutEffect(() => {
    return () => {
      if (previewGraph.current) update({ previewHistogram: undefined })
      previewGraph.current = false
    }
  }, [graphKey, graphRevision, update])
  useLayoutEffect(() => {
    if (!held) return
    const data = image.current?.dataset
    const graph =
      held.source === 'native' &&
      data?.analysisKey &&
      data.presentedSettingsRevision === String(held.input.revision) &&
      data.analysisKey === data.displayedAnalysisKey &&
      tools.analysis &&
      'domain' in tools.analysis &&
      tools.analysis.editSerial === Number(data.analysisSerial)
        ? tools.analysis.rgbHistogram
        : undefined
    // A previous graph is preview-only, never current native statistics.
    if (graph) previewGraph.current = true
    update({ analysis: undefined, ...(graph && { previewHistogram: graph }) })
    // Capture once with the outgoing canvas, not after its owner is retired.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, update])
  const earlyHistogram = fitPaint?.histogram ?? editedFrame?.histogram
  useLayoutEffect(() => {
    if (!earlyHistogram) {
      if (
        previewGraph.current &&
        tools.fitEditSerial !== undefined &&
        hdrReady &&
        !held &&
        !localGestureCommit
      ) {
        previewGraph.current = false
        update({ previewHistogram: undefined, fitEditSerial: undefined })
      }
      return
    }
    previewGraph.current = true
    update({ previewHistogram: earlyHistogram, fitEditSerial: fitPaint?.edit.serial })
  }, [
    earlyHistogram,
    fitPaint?.edit.serial,
    graphKey,
    graphRevision,
    hdrReady,
    held,
    localGestureCommit,
    tools.fitEditSerial,
    update,
  ])
  useEffect(() => {
    if (!earlyVisible || held) return
    const handle = requestAnimationFrame(() => {
      firstUsefulMs.current ??= performance.now() - selectedAt.current
    })
    return () => cancelAnimationFrame(handle)
  }, [earlyVisible, held])
  const retained =
    !!retainedFrame &&
    !retainedFrame.eye &&
    retainedFrame.hdrOwner === (hdrSurface ? hdrPresentationOwner : undefined) &&
    (!hdrSurface || retainedFrame.targetGeneration === String(displayTarget.generation)) &&
    retainedFrame.sourceSpace === (cropping ? 'framing' : 'confirmed') &&
    retainedFrame.revision >= geometryRevision &&
    retainedFrame.comparison === mode &&
    retainedFrame.binding === comparisonBinding
  const retryGpu = useCallback(() => {
    restoreCanvasFocus.current = true
    onEditingReady(null)
    // Reuse the existing display probe; keep the user's current preference and actual target.
    void window.irodori.setPreviewPreference(currentTarget.current.requested).then(
      () => {
        if (!mounted.current || retryOwner.current !== hdrPresentationOwner) return
        setHdrFailure(null)
        setHdrAttempt((value) => value + 1)
      },
      (error) => {
        if (!mounted.current || retryOwner.current !== hdrPresentationOwner) return
        setHdrFailure((previous) =>
          previous?.owner === hdrPresentationOwner
            ? {
                ...previous,
                reason: `GPU capability refresh failed: ${String(error)}`.slice(0, 512),
              }
            : previous,
        )
      },
    )
  }, [onEditingReady, hdrPresentationOwner])
  useEffect(() => {
    if (
      hdrFailure?.owner !== hdrPresentationOwner ||
      hdrFailure.capabilityGeneration === displayTarget.generation ||
      !displayTarget.capabilities?.hardware ||
      !displayTarget.capabilities.extended
    )
      return
    // Only a failed owner restarts after a fresh capability probe; healthy owners use setTarget.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHdrFailure(null)
    setHdrAttempt((value) => value + 1)
  }, [
    hdrFailure,
    hdrPresentationOwner,
    displayTarget.generation,
    displayTarget.capabilities?.hardware,
    displayTarget.capabilities?.extended,
  ])
  const analysisPending = useCallback(
    (pending: boolean) => update({ analysisPending: pending }),
    [update],
  )
  const actualTarget = displayTarget
  const hdrOverlay = hdrRanges
    ? 0
    : tools.domain === 'working-hdr'
      ? tools.hdrOverlay & 4
      : tools.hdrOverlay
  const shadows = tools.shadows || tools.hover === 'shadows'
  const maskTargetKey = JSON.stringify(maskPixelTarget(actualTarget))
  // The graph and clipping follow the authored controls and prepared plane
  // identities; PNG validation belongs to the coverage and atlas owners.
  const localKey = useMemo(
    () =>
      JSON.stringify([drawMasks, drawGeometry], (key, value) =>
        key === 'pngBase64' ? undefined : value,
      ),
    [drawMasks, drawGeometry],
  )
  const adjustmentKey = useMemo(
    () => JSON.stringify(diagnosticAdjustments) + '\n' + localKey,
    [diagnosticAdjustments, localKey],
  )
  const maskSourceKey = useMemo(
    () =>
      JSON.stringify([analysisWorking?.identity, mode === 'before', maskTargetKey, tools.domain]) +
      '\n' +
      (mode === 'before' ? JSON.stringify(neutralAdjustments) : adjustmentKey),
    [analysisWorking?.identity, mode, adjustmentKey, maskTargetKey, tools.domain],
  )
  const setMask = useCallback(
    (value?: ClippingMask) => {
      setMaskState(value ? { key: maskSourceKey, value } : undefined)
    },
    [maskSourceKey],
  )
  const rasterMaskKey = useRef(maskSourceKey)
  useEffect(() => {
    rasterMaskKey.current = maskSourceKey
  }, [maskSourceKey])
  const rasterClippingError =
    rasterClippingFailure?.key === maskSourceKey ? rasterClippingFailure.message : undefined
  const mask = maskState?.key === maskSourceKey ? maskState.value : undefined
  const highlights = tools.highlights || tools.hover === 'highlights'
  const sdrAnalysisError = usePreviewAnalysis(
    analysisWorking?.hdr ||
      suspended ||
      cropping ||
      (mode !== 'before' && (maskEdgeCoverage?.ready === false || !textureParametersReady))
      ? null
      : analysisWorking,
    `${photo?.id}-${analysisWorking?.identity ?? 'pending'}-${generation}`,
    mode === 'before' ? neutralAdjustments : adjustments,
    shadows || highlights,
    gesturing,
    analyze,
    setMask,
    beginActivity,
  )
  const reserveNativeMask = useCallback<ReserveNativeMask>((frame, cancel, drained, parameters) => {
    const owner = presenter.current
    return owner instanceof HdrPresenter
      ? owner.reserveMask(frame, cancel, drained, parameters)
      : undefined
  }, [])
  const nativeMaskContext = useMemo(
    () => ({
      confirmed: confirmedEdits,
      comparison: mode === 'before' ? ('before' as const) : ('after' as const),
      comparisonOf:
        mode === 'before' && comparisonRequired && !comparisonAlias
          ? working?.sourceRef
          : undefined,
      reserve: reserveNativeMask,
      presentationSerial: analysisPresentationSerial,
    }),
    [
      confirmedEdits,
      mode,
      reserveNativeMask,
      analysisPresentationSerial,
      comparisonRequired,
      comparisonAlias,
      working?.sourceRef,
    ],
  )
  const { statisticsError: analysisError, maskError } = useHdrAnalysis(
    hdrReady &&
      !suspended &&
      !cropping &&
      (mode === 'before' || (maskEdgeCoverage?.ready !== false && textureParametersReady))
      ? analysisWorking
      : null,
    mode === 'before' ? neutralAdjustments : adjustments,
    actualTarget,
    'content-hdr',
    !!hdrOverlay,
    analyze,
    setMask,
    gesturing,
    false,
    beginActivity,
    nativeMaskContext,
  )
  useEffect(() => {
    if (gesturing && mode === 'before') update({ mode: 'after' })
  }, [gesturing, mode, update])
  const histogramError =
    gpuError ||
    full.error ||
    live.error ||
    comparisonError ||
    (working?.hdr ? analysisError : rasterHistogramError || sdrAnalysisError)
  useEffect(
    () =>
      update({
        analysisError: histogramError,
        clippingError: working?.hdr ? maskError : rasterClippingError,
      }),
    [histogramError, maskError, rasterClippingError, working?.hdr, update],
  )
  const previewShown = earlyVisible || firstSurfaceReady || cachedDisplayReady
  const hdrTools = !!working?.hdr || previewShown
  // The native presentation report follows the canvas handoff by two paints.
  // Don't briefly relabel a visible, already fenced view as "Loading".
  const previewTargetGeneration =
    !suspended &&
    !gpuError &&
    !full.error &&
    (previewShown ||
      (hdrReady &&
        (readyHdrOwner.target === String(displayTarget.generation) ||
          (readyHdrOwner.sdrOutput &&
            readyHdrOwner.after &&
            !hdrRanges &&
            mode === 'after' &&
            readyHdrOwner.sdrOutput === sdrOutput(displayTarget)))))
      ? displayTarget.generation
      : undefined
  useLayoutEffect(
    () => update({ hdr: hdrTools, previewTargetGeneration }),
    [hdrTools, previewTargetGeneration, update],
  )
  useEffect(() => {
    const preview = full.preview
    if ((!preview && !firstSurface) || suspended) return
    const ready =
      !gpuError &&
      (working?.hdr
        ? hdrReady && readyHdrOwner.target === String(displayTarget.generation)
        : rasterReady && !!displayedUrl)
    let cancelled = false
    const report = () => {
      if (cancelled) return
      if (ready) firstPresentedMs.current ??= performance.now() - selectedAt.current
      if (ready) firstUsefulMs.current ??= firstPresentedMs.current
      if (ready && editingSurface)
        nativeEditingReadyMs.current ??= performance.now() - selectedAt.current
      void window.irodori.reportPreviewPresentation({
        photoId: preview?.photoId ?? firstSurface!.photoId,
        requestId: preview?.requestId,
        revision: preview
          ? (preview.settingsRevision ?? 0)
          : firstSurface!.identity.settingsRevision,
        targetGeneration: displayTarget.generation,
        backend: hdrSurface ? 'webgpu-hdr' : 'legacy',
        mode: hdrSurface ? displayTarget.mode : 'sdr',
        stage: gpuError ? 'failed' : ready ? 'presented' : 'loading',
        reason: gpuError || (hdrSurface ? displayTarget.reason : 'Legacy SDR processing.'),
        timings:
          ready || cachedDisplayReady || firstSurfacePainted
            ? {
                ...JSON.parse(image.current?.dataset.loadTimings ?? '{}'),
                firstUsefulMs: firstUsefulMs.current!,
                ...(ready ? { selectionToPresentedMs: firstPresentedMs.current! } : {}),
                ...(ready && editingSurface
                  ? { nativeEditingReadyMs: nativeEditingReadyMs.current! }
                  : {}),
                cachedPresentation: Number(cachedDisplayReady),
                firstSurfacePresentation: Number(firstSurfacePainted),
                uploadMs: Number(image.current?.dataset.uploadMs ?? 0),
              }
            : {},
      })
    }
    if (ready) requestAnimationFrame(() => requestAnimationFrame(report))
    else report()
    return () => {
      cancelled = true
    }
  }, [
    suspended,
    full.preview,
    firstSurface,
    firstSurfacePainted,
    hdrSurface,
    editingSurface,
    working?.hdr,
    rasterReady,
    hdrReady,
    readyHdrOwner?.target,
    cachedDisplayReady,
    displayedUrl,
    gpuError,
    displayTarget.generation,
    displayTarget.mode,
    displayTarget.reason,
  ])
  const placeholderView = constrain(model.view, full.placeholder ?? model.image, model.viewport)
  const bindWorkingSource = useCallback(
    (owner: PreviewPresenter | HdrPresenter) => {
      if (working) {
        if (owner instanceof HdrPresenter) {
          if (firstSurfacePolicyOwner.current !== owner) {
            // Freeze once, at the first bind. A later source reply (e.g. a
            // capability refresh during Retry GPU) cannot replace a live
            // presenter's independently admitted resource policy.
            if (full.preview?.format === 'hdr-working' && full.preview.firstSurfacePolicy)
              owner.setFirstSurfacePolicy(full.preview.firstSurfacePolicy)
            firstSurfacePolicyOwner.current = owner
          }
          owner.setWorking(
            working,
            full.preview?.format === 'hdr-working' ? full.preview.firstSurfaceLineage : undefined,
          )
        } else owner.setWorking(working)
      }
      owner.setComparisonSource(
        comparisonRequired && !comparisonAlias && working ? beforeWorking : null,
        comparisonRequired && !comparisonAlias,
      )
    },
    [working, full.preview, beforeWorking, comparisonRequired, comparisonAlias],
  )
  function draw(model: Model) {
    // A reversal can pass exactly through the original value. The
    // transient Fit still owns the gesture; redrawing the baked parent
    // for that one input would invalidate its geometry and edit queue.
    if (preparedPoint && fitIntent && gesturing) return
    if (mode !== 'before' && (maskEdgeCoverage?.ready === false || !textureParametersReady)) return
    pulseActivity()
    const started = performance.now()
    presenter.current?.setComparison(mode, split)
    if (presenter.current) {
      try {
        bindWorkingSource(presenter.current)
        if (!presenter.current.presentedGeometry && maskPresentationRef.current) {
          maskPresentationRef.current = undefined
          maskOverlayOwner.current?.clear()
          setMaskPresentation(undefined)
          setBrushCursor(null)
          if (brushPointer.current !== null || keyboardStroke.current) {
            const pointer = brushPointer.current
            brushPointer.current = null
            keyboardStroke.current = false
            masks?.cancel()
            if (pointer !== null && viewport.current?.hasPointerCapture(pointer))
              viewport.current.releasePointerCapture(pointer)
          }
        }
      } catch (error) {
        failPresentation.current?.(String(error))
        return
      }
    }
    if (image.current) image.current.dataset.spatialComparisonBinding = comparisonBinding
    if (presenter.current instanceof HdrPresenter) {
      presenter.current.setHdrRanges(hdrRanges)
      if (previewPolicy.presentationCache) presenter.current.setPresentationState(presentationState)
      presenter.current.setEditing(gesturing, editingEpoch, gestureCommit, gestureConfirmation)
    }
    if (previewPolicy.presentationCache && working?.hdr && !presentationState) return
    if (presenter.current instanceof PreviewPresenter)
      presenter.current.setClippingEnabled(shadows || highlights, maskSourceKey)
    presenter.current?.draw(model.image, model.viewport, model.view, drawAdjustments)
    performance.measure('irodori.preview.presentation', {
      start: started,
      detail: {
        ...diagnosticAdjustments,
        scale: model.view.scale,
      },
    })
  }

  function drawOverlay(model: Model) {
    const canvas = overlay.current,
      context = canvas?.getContext('2d')
    if (!canvas || !context) return
    const canvasWidth = Math.max(1, Math.round(model.viewport.width)),
      canvasHeight = Math.max(1, Math.round(model.viewport.height))
    if (canvas.width !== canvasWidth) canvas.width = canvasWidth
    if (canvas.height !== canvasHeight) canvas.height = canvasHeight
    context.clearRect(0, 0, canvas.width, canvas.height)
    if (gpuError) return
    if (!comparisonReady || !analysisWorking || !mask || !working) return
    const pixels = clippingOverlayPixels({
      levels: mask.levels,
      image: model.image,
      viewport: model.viewport,
      view: model.view,
      hdr: !!working.hdr,
      hdrOverlay,
      highlights,
      shadows,
      split: mode === 'split' ? split : undefined,
    })
    if (pixels)
      context.putImageData(
        new ImageData(pixels.data, pixels.width, pixels.height),
        pixels.left,
        pixels.top,
      )
  }

  const { schedule, cancel, flush } = usePreviewFrame(() => {
    if (suspended) return
    const model = current.current
    setModel(model)
    draw(model)
    drawOverlay(model)
  })
  const change = useCallback(
    (action: (model: Model) => Model, immediate = true) => {
      const next = action(current.current)
      if (next === current.current) return
      next.view = constrain(next.view, next.image, next.viewport)
      current.current = next
      if (!cropping && next.loaded && next.viewport.width > 0 && !recoveryView.current && photo?.id)
        onViewChange?.(savedView(photo.id, next.view, next.image))
      if (immediate) setModel(next)
      schedule()
    },
    [schedule, photo, onViewChange, cropping],
  )
  const ready = Boolean(
    !suspended &&
    photo &&
    model.loaded &&
    model.image.width &&
    model.viewport.width &&
    model.viewport.height &&
    (full.preview?.linear?.hdr ? hdrReady : rasterReady) &&
    comparisonReady &&
    (mode === 'before' || textureParametersReady) &&
    !gpuError &&
    !full.error,
  )
  const canShowPhoto = !suspended && !full.error && !gpuError && comparisonReady
  usePreviewLookahead({
    parent:
      ready &&
      canShowPhoto &&
      requestedView &&
      working?.hdr &&
      !masks?.drawing &&
      !masks?.rangePicking &&
      !masks?.rangeCreating &&
      !objectSelection?.active
        ? full.preview?.requestId
        : undefined,
    current: photo,
    adjacent,
    state: confirmedEdits,
    toggle: masks?.available ? (masks.selectedId ?? undefined) : undefined,
    policy: previewPolicy,
    target: displayTarget,
    viewport: model.viewport,
    view: model.view,
  })
  // The committed Texture overlay already contains the global controls.
  // Only an ordered draft can recolor this canvas. Keep its painted buffer
  // across release only for the next revision of the same upstream recipe.
  const fitAfter =
    canShowPhoto &&
    !live.error &&
    !maskEdgeCoverage?.error &&
    !cropping &&
    !draft &&
    mode === 'after' &&
    model.view.fit
      ? rasterFitKey(model.viewport, displayTarget.generation)
      : undefined
  const rasterRecipe = useMemo(() => {
    const s = confirmedEdits?.settings
    if (
      !s ||
      s.processing !== 'display-referred-v1' ||
      (!rasterFrame?.texture && !s.maskStack.some((m) => m.enabled && m.texture))
    )
      return
    return JSON.stringify([
      photo?.sourceSha256,
      s.lens,
      s.retouch,
      s.depthBlur,
      s.crop,
      s.upscaling,
      s.noiseReduction,
      s.detailSharpening,
    ])
  }, [confirmedEdits, photo?.sourceSha256, rasterFrame?.texture])
  const holdingRaster =
    !!fitAfter &&
    presenterRoute === 'raster-edit' &&
    rasterFrame?.key === canvasKey &&
    !!rasterFrame.texture &&
    (!textureParametersReady || !rasterReady || !sourceReady) &&
    rasterFrame.fitAfter === fitAfter
  // The prepared RAW overlay has already consumed the point controls.
  // Keep the authenticated native draw until the first ordered Fit arrives
  // (or throughout a refused draft). This is a hold, never feedback.
  const holdingPrepared =
    !!fitAfter &&
    previewPolicy.editableFit &&
    gesturing &&
    !masks?.gesturing &&
    !textureParametersReady &&
    !earlyVisible &&
    hdrReady &&
    readyHdrOwner.after &&
    readyHdrOwner.target === String(displayTarget.generation) &&
    !!full.preview?.preparedMaskStack &&
    full.preview.photoId === photo?.id &&
    full.preview.settingsRevision === presentedRevision &&
    confirmedEdits?.revision === presentedRevision &&
    maskPresentation?.view.fit &&
    maskPresentation.viewport.width === model.viewport.width &&
    maskPresentation.viewport.height === model.viewport.height
  const releasingTexture =
    !!masks?.committingNumeric ||
    (localGestureCommit?.phase === 'pending' &&
      localGestureCommit.photoId === confirmedEdits?.photoId &&
      localGestureCommit.baseRevision === confirmedEdits.revision &&
      sameAdjustments(localGestureCommit.parameters, providedAdjustments))
  const liveTexture =
    holdingRaster &&
    rasterReady &&
    sourceReady &&
    !textureParametersReady &&
    maskEdgeCoverage?.ready !== false &&
    (gesturing || releasingTexture) &&
    !!rasterRecipe &&
    !authoredHdr &&
    !working?.hdr &&
    !suspended
  const [rasterGesture, setRasterGesture] = useState<{
    frame: NonNullable<typeof rasterFrame>
    recipe: string
    revision: number
    expected: AdjustmentParameters
  }>()
  const matchingSuccessor =
    !!rasterGesture &&
    !!fitAfter &&
    rasterGesture.frame === rasterFrame &&
    rasterFrame.fitAfter === fitAfter &&
    geometryRevision === rasterGesture.revision + 1 &&
    (!confirmedEdits ||
      (confirmedEdits.revision === geometryRevision &&
        rasterRecipe === rasterGesture.recipe &&
        sameAdjustments(rasterGesture.expected, providedAdjustments)))
  const recoveringRaster = matchingSuccessor && rasterFrame.key !== canvasKey
  const keepingRelease = matchingSuccessor && holdingRaster
  useLayoutEffect(() => {
    const active = presenter.current
    if (!(active instanceof PreviewPresenter)) return
    // The final draw may still be awaiting its fence when the catalog
    // acknowledges the edit. A retained canvas owns this handoff too.
    // Keep its receipt until setWorking installs the matching replacement.
    if (keepingRelease) return
    if (!liveTexture || !confirmedEdits) {
      active.endTextureDraft()
      return
    }
    active.drawTextureDraft(providedAdjustments, {
      photoId: confirmedEdits.photoId,
      revision: confirmedEdits.revision,
      target: displayTarget.generation,
      epoch: editingEpoch,
    })
    if (releasingTexture) active.commitTextureDraft()
  }, [
    liveTexture,
    keepingRelease,
    releasingTexture,
    providedAdjustments,
    confirmedEdits,
    displayTarget.generation,
    editingEpoch,
    presenterGeneration,
  ])
  if (holdingRaster && confirmedEdits && releasingTexture && rasterRecipe) {
    if (rasterGesture?.frame !== rasterFrame)
      setRasterGesture({
        frame: rasterFrame,
        recipe: rasterRecipe,
        revision: confirmedEdits.revision,
        expected: providedAdjustments,
      })
  } else if (
    rasterGesture &&
    !recoveringRaster &&
    !(
      holdingRaster &&
      geometryRevision === rasterGesture.revision + 1 &&
      (!confirmedEdits || sameAdjustments(rasterGesture.expected, providedAdjustments))
    )
  )
    setRasterGesture(undefined)
  const canvasVisible =
    canShowPhoto &&
    !fitPaint &&
    ((sourceReady && ready) ||
      cachedDisplayReady ||
      firstSurfaceReady ||
      holdingMain ||
      holdingPrepared ||
      holdingRaster)
  const bitmapHandoff =
    recoveringRaster ||
    (canShowPhoto &&
      presenterRoute === 'raster-edit' &&
      mode === 'after' &&
      rasterFrame?.key === `${hdrPresentationOwner}-raster-preview` &&
      rasterFrame.url === full.preview?.url)
  const retainedVisible =
    canShowPhoto &&
    (retained || (!!held && retainedFrame?.eye === held)) &&
    !canvasVisible &&
    !bitmapHandoff &&
    !earlyVisible
  const updating =
    holdingRaster ||
    holdingPrepared ||
    recoveringRaster ||
    (!!held && (holdingMain || retainedVisible || earlyVisible))
  const depthGeometryReady =
    draft?.width === model.image.width && draft.height === model.image.height
  const depthAvailable = depthGeometryReady && !gpuError && !full.error
  const depthVisible = depthAvailable && !!displayedDepth && displayedDepth.view !== 'photo'
  const navigationReady = ready || depthVisible
  const showingFrame =
    canvasVisible || bitmapHandoff || retainedVisible || depthVisible || earlyVisible
  const placeholder = canShowPhoto && !showingFrame && mode === 'after' ? full.placeholder : null
  const hasVisiblePhoto =
    showingFrame ||
    (!!placeholder?.placeholderUrl && loadedPlaceholder === placeholder.placeholderUrl)
  useLayoutEffect(() => {
    // A replacement canvas can still be hidden when its ref attaches.
    const canvas = image.current
    if (ready && canvas && restoreCanvasFocus.current) {
      canvas.focus({ preventScroll: true })
      restoreCanvasFocus.current = document.activeElement !== canvas
    }
  }, [ready])
  const { view } = model
  const panX = model.image.width * view.scale > model.viewport.width + 0.5
  const panY = model.image.height * view.scale > model.viewport.height + 0.5

  const panBy = useCallback(
    (x: number, y: number) => {
      const before = current.current.view
      change(
        (model) => ({
          ...model,
          view: { ...model.view, x: model.view.x + x, y: model.view.y + y },
        }),
        false,
      )
      return { x: current.current.view.x - before.x, y: current.current.view.y - before.y }
    },
    [change],
  )
  const pan = usePanDrag(viewport, panBy)
  const { dragging, dragged, stop: stopPan } = pan
  const activityPhotoId = photo?.id
  useEffect(() => {
    if (!suspended && activityPhotoId && !histogramError && (!ready || dragging || gesturing))
      return beginActivity()
  }, [activityPhotoId, suspended, histogramError, ready, dragging, gesturing, beginActivity])
  const stopDrag = useCallback(() => {
    const drag = dividerDrag.current
    dividerDrag.current = null
    if (drag && divider.current?.hasPointerCapture(drag.pointerId))
      divider.current.releasePointerCapture(drag.pointerId)
    stopPan()
  }, [stopPan])
  function endDividerDrag(event: PointerEvent<HTMLDivElement>) {
    event.stopPropagation()
    if (dividerDrag.current?.pointerId === event.pointerId) stopDrag()
  }
  useLayoutEffect(() => {
    if (cropping && !framingView.current) {
      stopDrag()
      framingView.current = {
        image: { ...current.current.image },
        view: { ...current.current.view },
      }
      change((value) => ({ ...value, view: INITIAL_VIEW }))
    } else if (!cropping && framingView.current) {
      stopDrag()
      const saved = framingView.current
      framingView.current = null
      change((value) => ({
        ...value,
        view: replaceDimensions(saved.view, saved.image, value.image, value.viewport),
      }))
    }
  }, [cropping, change, stopDrag])
  usePreviewWheel(viewport, navigationReady, change, stopDrag)
  useEffect(() => {
    stopDrag()
  }, [
    stopDrag,
    adjustmentKey,
    whiteBalancePicker?.active,
    toneCurves?.active,
    cropping,
    editingEpoch,
    generation,
    displayTarget.generation,
    suspended,
    mode,
    hdrRanges,
  ])
  useEffect(() => {
    if (!navigationReady) stopDrag()
  }, [navigationReady, stopDrag])
  useEffect(
    () =>
      window.irodori.onLibraryEvent((event) => {
        const changed = event.lensChanged ?? event.geometryChanged ?? event.sourceChanged
        if (changed && changed.photoId === photo?.id) {
          stopDrag()
          invalidatedBy.current = changed.revision
          setGeometryRevision(changed.revision)
        }
      }),
    [photo?.id, stopDrag],
  )

  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    const resize = (width: number, height: number) => {
      if (suspended || width <= 0 || height <= 0) return
      if (
        current.current.viewport.width === width &&
        current.current.viewport.height === height &&
        !recoveryView.current
      ) {
        if (depth?.draft?.draftId) setModel(current.current)
        return
      }
      stopDrag()
      change(
        (model) => ({
          ...model,
          viewport: { width, height },
          ...(model.loaded && recoveryView.current
            ? {
                view: restoreView(recoveryView.current, model.image, {
                  width,
                  height,
                }),
              }
            : {}),
        }),
        !current.current.viewport.width || !!depth?.draft?.draftId,
      )
      if (current.current.loaded && recoveryView.current) {
        recoveryView.current = null
        if (!cropping && photo?.id)
          onViewChange?.(savedView(photo.id, current.current.view, current.current.image))
      }
    }
    // Establish actual layout before waiting for the observer's first rendering opportunity.
    const initial = element.getBoundingClientRect()
    resize(initial.width, initial.height)
    const observer = new ResizeObserver(([entry]) =>
      resize(entry.contentRect.width, entry.contentRect.height),
    )
    observer.observe(element)
    // A renderer-only blur (e.g. Wayland display refresh) isn't a window deactivation.
    const unsubscribe = window.irodori.onWindowBlur(stopDrag)
    return () => {
      observer.disconnect()
      unsubscribe()
    }
  }, [change, stopDrag, suspended, photo, onViewChange, cropping, depth?.draft?.draftId])

  const { preview: renderedFrame, pixels, displayFailed } = full
  useEffect(() => {
    const canvas = image.current
    if (!canvas || suspended) {
      if (previewPolicy.presentationCache && suspended) {
        // Suspension ends this presentation cycle before a later fresh edit confirmation.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPresentedOwner(undefined)
        setCachedOwner(undefined)
        setRetained(null)
      }
      return
    }
    const recoverySurface = retainedSurface.current ?? undefined
    let active = true,
      failed = false,
      activePresenter: PreviewPresenter | HdrPresenter | null = null
    const fail = (reason: string) => {
      if (
        !active ||
        failed ||
        image.current !== canvas ||
        (activePresenter && presenter.current !== activePresenter)
      )
        return
      failed = true
      // Finalize the owner's pending gesture before disabling controls suppresses pointer release.
      onPresentationFailure()
      canvas.style.visibility = 'hidden'
      canvas.dataset.editing = 'unavailable'
      canvas.dataset.presentationError = reason.slice(0, 512)
      setRasterFrame(null)
      setHdrFailure({
        owner: hdrPresentationOwner,
        capabilityGeneration: currentTarget.current.generation,
        reason: reason.slice(0, 512) || 'The GPU preview is unavailable.',
      })
      setPresentedOwner(undefined)
      setCachedOwner(undefined)
      setFirstSurfaceReady(false)
      setFirstSurfacePainted(false)
      firstSurfaceId.current = ''
      setRetained(null)
      onEditingReady(null)
      if (activePresenter) {
        activePresenter.dispose()
        hdrRetirement.current = activePresenter.whenDisposed
        void hdrRetirement.current.catch(() => undefined)
      }
      if (presenter.current === activePresenter) presenter.current = null
    }
    failPresentation.current = fail
    if (presenterRoute === 'hdr') {
      // A failed owner waits for an explicit retry, a new source or a fresh capability generation.
      if (!gpuError) {
        setPresentedOwner(undefined)
        setCachedOwner(undefined)
        setFirstSurfaceReady(false)
        setFirstSurfacePainted(false)
        void hdrRetirement.current
          .then(() => {
            if (!active || image.current !== canvas) return
            activePresenter = new HdrPresenter(
              canvas,
              currentTarget.current,
              previewPolicy,
              fail,
              () => {
                if (active && !failed && presenter.current === activePresenter) hdrLoaded()
              },
              analyze,
              recoverySurface,
              beginActivity,
              analysisPending,
              (presented) => {
                if (active && !failed) cachedPresented(presented)
              },
              (offer, phase) => {
                if (active && !failed) firstSurfacePresented(offer, phase)
              },
            )
            presenter.current = activePresenter
            setPresenterGeneration((value) => value + 1)
          })
          .catch((error) => fail(String(error)))
      }
    } else if (!gpuError) {
      setRasterFrame((previous) => (previous?.key === canvasKey ? null : previous))
      void hdrRetirement.current
        .then(async () => {
          if (!active || image.current !== canvas) return
          const budget =
            presenterRoute === 'raster-preview'
              ? null
              : await rasterPresentationBudget(canvas, 'editor')
          if (!active || image.current !== canvas) return
          activePresenter = new PreviewPresenter(
            canvas,
            budget,
            fail,
            () => {
              if (active && !failed && presenter.current === activePresenter) {
                publishMaskPresentation(activePresenter!)
                const url = canvas.dataset.src
                const texture = canvas.dataset.preparedMaskKey
                const drawn = activePresenter?.presentedGeometry
                const fitAfter =
                  texture && drawn?.view.fit && canvas.dataset.comparison === 'after'
                    ? rasterFitKey(drawn.viewport, currentTarget.current.generation)
                    : undefined
                setRasterFrame((previous) =>
                  previous?.key === canvasKey &&
                  previous.url === url &&
                  previous.texture === texture &&
                  previous.fitAfter === fitAfter
                    ? previous
                    : { key: canvasKey, url, texture, fitAfter },
                )
              }
            },
            analyze,
            analysisPending,
            setRasterHistogramError,
            beginActivity,
            (value, key) => {
              if (!active || failed || !key || (value && key !== rasterMaskKey.current)) return
              setMaskState((previous) =>
                value ? { key, value } : previous?.key === key ? undefined : previous,
              )
            },
            (message, key) => {
              if (!active || failed || !key || (message && key !== rasterMaskKey.current)) return
              setRasterClippingFailure((previous) =>
                message ? { key, message } : previous?.key === key ? undefined : previous,
              )
            },
          )
          presenter.current = activePresenter
          setPresenterGeneration((value) => value + 1)
        })
        .catch((error) => fail(String(error)))
    }
    return () => {
      active = false
      if (failPresentation.current === fail) failPresentation.current = undefined
      // Effect cleanup can precede ref detachment during a canvas replacement.
      // Keep the completed snapshot accessible to attachCanvas in either order.
      if (!failed && mounted.current && activePresenter instanceof HdrPresenter)
        activePresenter.recoverCompletedFrame(recoverySurface)
      activePresenter?.dispose()
      if (activePresenter) {
        hdrRetirement.current = activePresenter.whenDisposed
        void hdrRetirement.current.catch(() => undefined)
      }
      if (presenter.current === activePresenter) presenter.current = null
    }
  }, [
    generation,
    presenterRoute,
    canvasKey,
    hdrOwnerKey,
    hdrPresentationOwner,
    gpuError,
    displayFailed,
    suspended,
    analyze,
    beginActivity,
    analysisPending,
    cachedPresented,
    firstSurfacePresented,
    previewPolicy,
    hdrLoaded,
    publishMaskPresentation,
    onEditingReady,
    onPresentationFailure,
  ])

  useEffect(() => {
    const activePresenter = presenter.current
    if (!(activePresenter instanceof HdrPresenter)) return
    // Establish the view for startup or an early offer. Once the full source is on screen,
    // ordinary split and viewport updates already draw it through the frame owner.
    if (firstSurface || !working || !activePresenter.presentedGeometry) draw(current.current)
    if (suspended || !firstSurface || !full.isFirstSurfaceCurrent(firstSurface)) {
      activePresenter.invalidateFirstSurface()
      return
    }
    if (firstSurfacePolicyOwner.current !== activePresenter) {
      activePresenter.setFirstSurfacePolicy(firstSurface.policy)
      firstSurfacePolicyOwner.current = activePresenter
    }
    const currentOffer = () =>
      presenter.current === activePresenter &&
      full.isFirstSurfaceCurrent(firstSurface) &&
      !suspended
    void activePresenter.setFirstSurface(firstSurface, currentOffer).catch(() => {
      // An optional first surface never replaces a valid full-source result or retry.
      if (currentOffer()) activePresenter.invalidateFirstSurface()
    })
    // The current request key invalidates a received surface on every display change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    firstSurface,
    firstSurfaceKey,
    hdrOwnerKey,
    presenterRoute,
    generation,
    presenterGeneration,
    gpuError,
    suspended,
    full.isFirstSurfaceCurrent,
    change,
  ])

  useEffect(() => {
    if (
      suspended ||
      !renderedFrame ||
      (!pixels && !renderedFrame.linear?.hdr) ||
      !presenter.current
    )
      return
    try {
      if (pixels && !editingSurface) presenter.current.setBitmap(pixels)
      if (image.current) {
        image.current.dataset.frameSourceSpace =
          renderedFrame.sourceSpace === 'uncropped' ? 'framing' : 'confirmed'
        image.current.dataset.frameGeometryRevision = String(renderedFrame.settingsRevision ?? 0)
      }
      const dimensions = { width: renderedFrame.width, height: renderedFrame.height }
      // The decoded frame establishes authoritative dimensions after presentation upload.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDisplayedUrl(renderedFrame.url)
      change((model) => ({
        ...model,
        loaded: true,
        image: dimensions,
        view: recoveryView.current
          ? restoreView(recoveryView.current, dimensions, model.viewport)
          : replaceDimensions(model.view, model.image, dimensions, model.viewport),
      }))
      if (current.current.viewport.width > 0) {
        recoveryView.current = null
        if (!cropping && photo?.id)
          onViewChange?.(savedView(photo.id, current.current.view, dimensions))
      }
    } catch (error) {
      failPresentation.current?.(String(error))
    }
  }, [
    renderedFrame,
    pixels,
    change,
    displayFailed,
    generation,
    presenterGeneration,
    editingSurface,
    suspended,
    photo,
    onViewChange,
    cropping,
  ])

  useEffect(() => {
    if (suspended || gpuError) {
      onEditingReady(null)
      return
    }
    try {
      if (previewPolicy.presentationCache && presenter.current instanceof HdrPresenter)
        presenter.current.setPresentationState(presentationState)
      if (presenter.current) bindWorkingSource(presenter.current)
      onEditingReady(
        presenter.current &&
          working &&
          (working.hdr ? !previewPolicy.presentationCache || hdrReady : rasterReady)
          ? (photo?.id ?? null)
          : null,
      )
    } catch (error) {
      failPresentation.current?.(String(error))
    }
    return () => onEditingReady(null)
  }, [
    working,
    beforeWorking,
    comparisonRequired,
    comparisonAlias,
    comparisonReady,
    generation,
    presenterGeneration,
    gpuError,
    photo?.id,
    onEditingReady,
    suspended,
    presentationState,
    confirmedEdits,
    hdrReady,
    rasterReady,
    full.preview,
    hdrOwnerKey,
    previewPolicy,
    hdrLoaded,
    bindWorkingSource,
  ])

  useEffect(() => {
    // Publish ready raster pixels when their source or comparison mode changes.
    // A cached Before on the same working grid needs no upload to trigger a draw.
    // Owner creation resumes after the previous GPU owner drains.
    // Gesture views remain coalesced through the shared animation-frame callback.
    if (
      !suspended &&
      renderedFrame &&
      pixels &&
      model.loaded &&
      model.viewport.width > 0 &&
      model.viewport.height > 0 &&
      presenter.current instanceof PreviewPresenter
    )
      flush()
  }, [
    suspended,
    renderedFrame,
    pixels,
    mode,
    working,
    beforeWorking,
    comparisonReady,
    generation,
    presenterGeneration,
    model.loaded,
    model.viewport.width,
    model.viewport.height,
    flush,
  ])

  useEffect(() => {
    if (presenter.current instanceof HdrPresenter) presenter.current.setTarget(displayTarget)
  }, [displayTarget, working, presenterRoute, hdrOwnerKey, generation, presenterGeneration])

  useEffect(() => {
    if (suspended) cancel()
    // Submit HDR edits without waiting for a paint callback; viewport motion uses the shared frame callback.
    else if (presenter.current instanceof HdrPresenter) flush()
    else schedule()
  }, [
    suspended,
    cancel,
    flush,
    schedule,
    adjustments.exposureEv,
    adjustments.contrast,
    adjustments.highlights,
    adjustments.shadows,
    adjustments.whites,
    adjustments.blacks,
    adjustments.saturation,
    adjustments.vibrance,
    adjustments.colorMixer,
    adjustments.colorGrading,
    adjustments.whiteBalance,
    adjustments.localMasks,
    adjustments.maskGeometry,
    mode,
    split,
    hdrRanges,
    working,
    generation,
    presenterGeneration,
    gesturing,
    gpuError,
    editingEpoch,
    presentationState,
    gestureCommit,
    gestureConfirmation,
    mask,
    shadows,
    highlights,
    hdrOverlay,
  ])

  function fit() {
    stopDrag()
    change((model) => ({ ...model, view: INITIAL_VIEW }))
  }
  function zoom(scale: number, point = { x: 0, y: 0 }) {
    stopDrag()
    change((model) => ({
      ...model,
      view: zoomAt(model.view, scale, point, model.image, model.viewport),
    }))
  }
  function step(direction: -1 | 1) {
    zoom(
      stepScale(
        current.current.view.scale,
        direction,
        minimumScale(current.current.image, current.current.viewport),
      ),
    )
  }
  useLayoutEffect(() => {
    const render = () => {
      if (
        maskEdgeCoverage?.ready === false &&
        maskPresentationRef.current === presenter.current?.presentedGeometry
      )
        return
      const canvas = maskOverlay.current,
        geometry = readMaskPresentation(),
        context = objectSelection?.context,
        proposal =
          objectSelection?.active &&
          context &&
          geometry &&
          context.width === geometry.image.width &&
          context.height === geometry.image.height &&
          inspectionGeometryMatches(context.geometry, geometry.maskGeometry)
            ? objectSelection.proposal
            : undefined
      if (!canvas) return
      maskOverlayFailure.current = (message) =>
        objectSelection?.active
          ? objectSelection.setError(message)
          : (() => {
              masks?.setRangePreviewReady(null)
              masks?.setError(message)
            })()
      maskOverlayReady.current = () => {
        if (proposal) objectSelection?.setProposalReady(proposal.id)
        if (masks?.rangePreviewKey) masks.setRangePreviewReady(masks.rangePreviewKey)
      }
      const cursor = brushCursorElement.current
      if (cursor && geometry && brushCursor && brushSize !== undefined) {
        const style = maskCursorStyle(geometry, current.current.viewport, brushCursor, brushSize)
        cursor.style.left = `${style.left}px`
        cursor.style.top = `${style.top}px`
        cursor.style.width = `${style.width}px`
        cursor.style.height = `${style.height}px`
      }
      if (
        (!proposal && (!masks?.overlayVisible || !masks.selectedId || objectSelection?.active)) ||
        !ready ||
        maskEdgeCoverage?.ready === false ||
        suspended ||
        !geometry?.maskGeometry
      ) {
        maskOverlayOwner.current?.clear()
        return
      }
      try {
        maskOverlayOwner.current ??= new MaskOverlayPresenter(
          canvas,
          (message) => maskOverlayFailure.current(message),
          () => maskOverlayReady.current(),
        )
        maskOverlayOwner.current.draw(
          geometry.image,
          geometry.viewport,
          geometry.view,
          {
            ...adjustments,
            ...(proposal
              ? { localMasks: [{ ...proposal.mask, enabled: true }] }
              : masks?.overlayMask
                ? {
                    localMasks: [
                      (() => {
                        const root = adjustments.localMasks?.find(
                          (mask) => mask.id === masks.selectedId,
                        )
                        if (!root) return masks.overlayMask!
                        if (
                          masks.workspace.overlayScope !== 'selected-part' ||
                          masks.selectedComponentId === null
                        )
                          return root
                        if (masks.selectedComponentId === root.id)
                          return {
                            ...root,
                            operands: [],
                            resultStrokes: [],
                            inverted: false,
                            edge: { featherPx: 0, shiftPx: 0 },
                            preparedCoverage: undefined,
                          }
                        const node = maskCoverageNodes(root, true).find(
                          (node) => node.id === masks.selectedComponentId,
                        )
                        return node
                          ? {
                              ...node,
                              enabled: true,
                              light: { ...neutralMaskLight },
                              color: { ...neutralMaskColor },
                            }
                          : root
                      })(),
                    ],
                  }
                : {}),
            maskGeometry: geometry.maskGeometry,
          },
          proposal?.mask.id ?? masks!.overlayMask?.id ?? masks!.selectedId!,
          proposal?.id,
        )
      } catch (error) {
        maskOverlayFailure.current(String(error))
      }
    }
    // Presentation callbacks redraw before the browser can paint the newly
    // completed photograph; mask drafts reuse that same committed geometry.
    redrawMaskCoverage.current = render
    render()
  }, [
    masks,
    objectSelection,
    ready,
    suspended,
    adjustments,
    readMaskPresentation,
    brushCursor,
    brushSize,
    maskEdgeCoverage?.ready,
  ])
  useEffect(
    () => () => {
      maskOverlayOwner.current?.dispose()
      maskOverlayOwner.current = null
    },
    [],
  )
  function brushPoint(output: { x: number; y: number }) {
    brushOutput.current = output
    if (brushPointer.current !== null || keyboardStroke.current)
      setBrushPath((points) => (points.length < 4096 ? [...points, output] : points))
    const geometry = readMaskPresentation()?.maskGeometry
    if (!geometry) {
      brush?.setError(
        'Mask geometry is unavailable. Wait for the full photograph to finish preparing.',
      )
      return null
    }
    return maskCanonicalPoint(output, geometry)
  }
  function pointerBrushPoint(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect(),
      geometry = readMaskPresentation()
    if (!geometry || !box.width || !box.height) return null
    const point = normalizedSourcePoint(
      {
        x: ((event.clientX - box.left) * geometry.viewport.width) / box.width,
        y: ((event.clientY - box.top) * geometry.viewport.height) / box.height,
      },
      geometry.image,
      geometry.viewport,
      geometry.view,
    )
    if (!point) return null
    const output = {
      x: point.x * geometry.image.width,
      y: point.y * geometry.image.height,
    }
    setBrushCursor(output)
    return brushPoint(output)
  }
  function keyDown(event: KeyboardEvent) {
    if (event.defaultPrevented) return
    if (
      (event.target as HTMLElement).closest(
        'select, input, textarea, [contenteditable], [role="menu"]',
      )
    )
      return
    if (
      depth?.draft?.owner === 'editor' &&
      !event.altKey &&
      (event.ctrlKey || event.metaKey) &&
      ['z', 'y'].includes(event.key.toLowerCase())
    ) {
      event.preventDefault()
      event.stopPropagation()
      const redo = event.shiftKey || event.key.toLowerCase() === 'y'
      if (redo ? depth.draft.canRedo : depth.draft.canUndo)
        void depth.act({ kind: redo ? 'redo' : 'undo' })
      return
    }
    if (photo && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
      event.preventDefault()
      stopDrag()
      const box = viewport.current!.getBoundingClientRect()
      onContextMenu(
        photo,
        image.current ?? (event.currentTarget as HTMLElement),
        box.left + 20,
        box.top + 20,
      )
      return
    }
    if (!navigationReady || event.ctrlKey || event.metaKey || event.altKey) return
    if (
      brush?.active &&
      [' ', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
    ) {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') {
        brush.cancel()
        keyboardStroke.current = false
        return
      }
      const geometry = readMaskPresentation()
      if (!geometry) return
      const position = brushCursor ?? {
        x: geometry.image.width / 2,
        y: geometry.image.height / 2,
      }
      if (event.key === ' ') {
        if (event.repeat) return
        if (keyboardStroke.current) {
          keyboardStroke.current = false
          brush.endStroke()
        } else {
          const point = brushPoint(position)
          if (point) {
            keyboardStroke.current = brush.beginStroke(point)
            setBrushPath([position])
          }
          setBrushCursor(position)
        }
      } else {
        const amount = event.shiftKey ? 10 : 1
        const next = {
          x: Math.max(
            0.5,
            Math.min(
              geometry.image.width - 0.5,
              position.x +
                (event.key === 'ArrowLeft' ? -amount : event.key === 'ArrowRight' ? amount : 0),
            ),
          ),
          y: Math.max(
            0.5,
            Math.min(
              geometry.image.height - 0.5,
              position.y +
                (event.key === 'ArrowUp' ? -amount : event.key === 'ArrowDown' ? amount : 0),
            ),
          ),
        }
        setBrushCursor(next)
        const point = brushPoint(next)
        if (point && keyboardStroke.current) brush.appendStroke(point)
      }
      return
    }

    if (
      (cropping || retouch?.active || depth?.draft) &&
      ['\\', 'y', 'j'].includes(event.key.toLowerCase())
    ) {
      event.preventDefault()
      return
    }
    if (working && event.key === '\\') update({ mode: mode === 'before' ? 'after' : 'before' })
    else if (working && event.key.toLowerCase() === 'y')
      update({ mode: mode === 'split' ? 'after' : 'split' })
    else if (working && event.key.toLowerCase() === 'j')
      update(
        working.hdr
          ? { hdrOverlay: tools.hdrOverlay & 1 ? tools.hdrOverlay & ~1 : tools.hdrOverlay | 1 }
          : {
              shadows: !(tools.shadows && tools.highlights),
              highlights: !(tools.shadows && tools.highlights),
            },
      )
    else if (event.key === '+' || event.key === '=') step(1)
    else if (event.key === '-') step(-1)
    else if (event.key === '0') fit()
    else if (event.key === '1') zoom(1)
    else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      stopDrag()
      const amount = event.shiftKey ? 120 : 40
      change((model) => ({
        ...model,
        view: {
          ...model.view,
          x:
            model.view.x +
            (event.key === 'ArrowLeft' ? amount : event.key === 'ArrowRight' ? -amount : 0),
          y:
            model.view.y +
            (event.key === 'ArrowUp' ? amount : event.key === 'ArrowDown' ? -amount : 0),
        },
      }))
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    const middle = event.button === 1 && event.pointerType === 'mouse'
    if ((!middle && (cropping || event.button !== 0)) || !event.isPrimary || !navigationReady)
      return
    event.preventDefault()
    image.current?.focus({ preventScroll: true })
    if (middle) {
      pan.reset()
      if (panX || panY) pan.start(event.nativeEvent)
      return
    }
    if (masks?.rangePicking) {
      stopDrag()
      const box = event.currentTarget.getBoundingClientRect()
      const geometry = readMaskPresentation()
      const point =
        geometry &&
        normalizedSourcePoint(
          {
            x: ((event.clientX - box.left) * geometry.viewport.width) / box.width,
            y: ((event.clientY - box.top) * geometry.viewport.height) / box.height,
          },
          geometry.image,
          geometry.viewport,
          geometry.view,
        )
      if (point && geometry?.maskGeometry)
        masks.sampleRangeAt(point, undefined, geometry.maskGeometry)
      else masks.setError('Choose a visible point inside the photograph.')
      return
    }
    if (brush?.active) {
      stopDrag()
      keyboardStroke.current = false
      const point = pointerBrushPoint(event)
      if (point && brush.beginStroke(point)) {
        setBrushPath([brushOutput.current])
        brushPointer.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      return
    }
    if (toneCurves?.active) {
      stopDrag()
      const box = event.currentTarget.getBoundingClientRect()
      const point = normalizedSourcePoint(
        { x: event.clientX - box.left, y: event.clientY - box.top },
        current.current.image,
        current.current.viewport,
        current.current.view,
        full.preview?.crop,
      )
      if (!point) {
        toneCurves.setError('Choose a visible tone inside the photograph.')
        return
      }
      if (toneCurves.beginTarget(point, event.clientY)) {
        curvePointer.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      return
    }
    if (whiteBalancePicker?.active) {
      stopDrag()
      const box = event.currentTarget.getBoundingClientRect()
      const point = normalizedSourcePoint(
        { x: event.clientX - box.left, y: event.clientY - box.top },
        current.current.image,
        current.current.viewport,
        current.current.view,
        full.preview?.crop,
      )
      if (point) whiteBalancePicker.sampleAt(point)
      return
    }
    pan.reset()
    if (!panX && !panY) return
    pan.start(event.nativeEvent)
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    if (brush?.active) {
      const point = pointerBrushPoint(event)
      if (point && brushPointer.current === event.pointerId) brush.appendStroke(point)
      if (brushPointer.current === event.pointerId) return
    }
    if (curvePointer.current === event.pointerId) {
      toneCurves?.moveTarget(event.clientY)
      return
    }
    pan.move(event.nativeEvent)
  }
  const exactPreset = ZOOM_STOPS.some((stop) => Math.abs(stop - view.scale) < 0.00001)
  const pickerArea =
    whiteBalancePicker?.active && ready
      ? whiteBalanceSampleArea(
          whiteBalancePicker.sample,
          full.preview?.crop?.source.width ?? model.image.width,
          full.preview?.crop?.source.height ?? model.image.height,
        )
      : null
  const pickerMatrix = full.preview?.crop?.sourceToOutput,
    pickerOrigin = pickerArea && pickerMatrix ? mapCropAffine(pickerMatrix, pickerArea) : pickerArea
  const zoomValue = view.fit
    ? 'fit'
    : exactPreset
      ? String(ZOOM_STOPS.find((stop) => Math.abs(stop - view.scale) < 0.00001))
      : 'custom'

  return (
    <section className={styles.preview} aria-label="Image preview" onKeyDown={keyDown}>
      <div className={layout.previewArea}>
        {retouch && <RetouchComparison retouch={retouch} />}
        <div
          ref={viewport}
          className={`${styles.viewport} ${navigationReady && (panX || panY) ? styles.pannable : ''} ${dragging ? styles.dragging : ''} ${whiteBalancePicker?.active || toneCurves?.active || brush?.active || masks?.editingGradient || masks?.creatingGradient || masks?.rangePicking || (objectSelection?.active && !objectSelection.selection) ? styles.picking : ''}`}
          data-testid="preview-viewport"
          data-mode={view.fit ? 'fit' : 'manual'}
          data-scale={view.scale}
          data-pan-x={view.x}
          data-pan-y={view.y}
          data-loading={Boolean(photo && !showingFrame && !full.error && !gpuError)}
          data-resolution={
            updating
              ? 'updating'
              : early === 'interactive-fit' || early === 'fit-cache'
                ? 'interactive-fit'
                : earlyVisible || (cachedDisplayReady && !hdrReady)
                  ? 'cached-exact'
                  : firstSurfaceReady && !hdrReady
                    ? 'first-surface'
                    : showingFrame
                      ? 'full'
                      : placeholder
                        ? 'placeholder'
                        : 'loading'
          }
          data-image-width={model.image.width}
          data-image-height={model.image.height}
          data-dragging={dragging}
          data-mask-brush={masks?.active || undefined}
          data-retouch-brush={retouch?.brush.active || undefined}
          data-range-picking={masks?.rangePicking || undefined}
          data-object-selection={objectSelection?.active || undefined}
          onPointerDownCapture={(event) => {
            if (event.button === 1) {
              pointerDown(event)
              event.stopPropagation()
            }
          }}
          onPointerDown={pointerDown}
          onAuxClick={(event) => {
            if (event.button === 1) event.preventDefault()
          }}
          onPointerMove={pointerMove}
          onPointerLeave={() => {
            if (brushPointer.current === null) setBrushCursor(null)
          }}
          onPointerUp={(event) => {
            if (brushPointer.current === event.pointerId) {
              brushPointer.current = null
              brush?.endStroke()
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId)
              return
            }
            if (curvePointer.current === event.pointerId) {
              curvePointer.current = null
              toneCurves?.endTarget(event.clientY)
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                event.currentTarget.releasePointerCapture(event.pointerId)
            } else pan.release(event.nativeEvent)
          }}
          onPointerCancel={(event) => {
            if (brushPointer.current === event.pointerId) {
              brushPointer.current = null
              brush?.cancel()
              return
            }
            if (curvePointer.current === event.pointerId) {
              curvePointer.current = null
              toneCurves?.cancelTarget(false)
            } else pan.cancel(event.nativeEvent)
          }}
          onLostPointerCapture={(event) => {
            if (brushPointer.current === event.pointerId) {
              brushPointer.current = null
              brush?.cancel()
              return
            }
            if (curvePointer.current === event.pointerId) {
              curvePointer.current = null
              toneCurves?.cancelTarget(false)
              return
            }
            pan.lostCapture()
          }}
          onDoubleClick={(event) => {
            if (
              whiteBalancePicker?.active ||
              toneCurves?.active ||
              brush?.active ||
              masks?.rangePicking ||
              masks?.rangeCreating ||
              (objectSelection?.active && !objectSelection.selection) ||
              masks?.editingGradient ||
              masks?.creatingGradient ||
              cropping
            )
              return
            if (!navigationReady || dragged.current) return
            const box = event.currentTarget.getBoundingClientRect()
            if (current.current.view.fit)
              zoom(1, {
                x: event.clientX - box.left - box.width / 2,
                y: event.clientY - box.top - box.height / 2,
              })
            else fit()
          }}
          onContextMenu={(event) => {
            if (cropping) {
              event.preventDefault()
              return
            }
            if (photo) {
              event.preventDefault()
              stopDrag()
              onContextMenu(
                photo,
                image.current ?? event.currentTarget,
                event.clientX,
                event.clientY,
              )
            }
          }}
        >
          {photo ? (
            <>
              {pickerArea && pickerOrigin && (
                <div
                  className={styles.whiteBalanceSample}
                  aria-hidden="true"
                  data-testid="white-balance-sample"
                  style={{
                    left:
                      model.viewport.width / 2 +
                      view.x +
                      (pickerOrigin.x - model.image.width / 2) * view.scale,
                    top:
                      model.viewport.height / 2 +
                      view.y +
                      (pickerOrigin.y - model.image.height / 2) * view.scale,
                    width: pickerArea.width * view.scale,
                    height: pickerArea.height * view.scale,
                    transformOrigin: '0 0',
                    transform: pickerMatrix
                      ? `matrix(${pickerMatrix[0]},${pickerMatrix[2]},${pickerMatrix[1]},${pickerMatrix[3]},0,0)`
                      : undefined,
                  }}
                />
              )}
              {bitmapHandoff && rasterFrame && (
                // Keep the already painted DOM canvas until the editable canvas submits its first draw.
                <canvas
                  key={rasterFrame.key}
                  ref={retainBitmapCanvas}
                  className={styles.canvas}
                  aria-hidden="true"
                  data-testid="bitmap-handoff"
                  style={{
                    width: model.viewport.width,
                    height: model.viewport.height,
                    pointerEvents: 'none',
                  }}
                />
              )}
              <canvas
                key={canvasKey}
                ref={attachCanvas}
                className={styles.canvas}
                role="img"
                aria-label={photo.filename}
                data-testid="main-preview"
                data-masked-texture-key={full.preview?.preparedMaskStack?.key}
                data-suspended={suspended}
                data-gesturing={gesturing}
                data-editing-epoch={editingEpoch}
                data-cached-display-ready={cachedDisplayReady}
                data-first-surface-ready={firstSurfaceReady}
                data-preview-request-id={full.requestId}
                data-source-owner-wait-started-at={full.admissionTimings?.ownerWaitStartedAt}
                data-source-owner-wait-finished-at={full.admissionTimings?.ownerWaitFinishedAt}
                data-source-admission-finished-at={full.admissionTimings?.admissionFinishedAt}
                data-source-request-started-at={full.requestStartedAt}
                data-first-surface-painted={firstSurfacePainted}
                data-presentation-error={gpuError || undefined}
                data-hdr-presentation-owner={hdrSurface ? hdrPresentationOwner : undefined}
                data-src={full.preview?.url}
                tabIndex={0}
                aria-keyshortcuts="+ - 0 1 ArrowLeft ArrowRight ArrowUp ArrowDown"
                style={{
                  width: model.viewport.width || undefined,
                  height: model.viewport.height || undefined,
                  visibility: canvasVisible ? 'visible' : 'hidden',
                }}
              />
              {canvases.map((canvas, index) => (
                <canvas
                  key={index}
                  ref={canvas}
                  className={styles.canvas}
                  aria-hidden="true"
                  data-testid={index === front ? 'edited-view' : undefined}
                  style={{
                    width: model.viewport.width || undefined,
                    height: model.viewport.height || undefined,
                    visibility: index === front && earlyVisible && !fitPaint ? 'visible' : 'hidden',
                    pointerEvents: 'none',
                  }}
                />
              ))}
              {editCanvases.map((canvas, index) => (
                <canvas
                  key={index}
                  ref={canvas}
                  data-fit-buffer={index}
                  aria-hidden="true"
                  className={styles.canvas}
                  data-fit-edit={
                    fitPaint?.slot === index
                      ? JSON.stringify({
                          photoId: fitPaint.source.photoId,
                          requestId: fitPaint.source.requestId,
                          sha256: fitPaint.sha256,
                          ...fitPaint.edit,
                        })
                      : undefined
                  }
                  data-target-generation={
                    fitPaint?.slot === index ? fitPaint.source.target.generation : undefined
                  }
                  style={{
                    width: model.viewport.width || undefined,
                    height: model.viewport.height || undefined,
                    visibility: fitPaint?.slot === index ? 'visible' : 'hidden',
                    pointerEvents: 'none',
                  }}
                />
              ))}
              <canvas
                ref={retainedSurface}
                className={styles.canvas}
                aria-hidden="true"
                data-testid="retained-preview"
                style={{
                  width: model.viewport.width || undefined,
                  height: model.viewport.height || undefined,
                  visibility: retainedVisible ? 'visible' : 'hidden',
                  pointerEvents: 'none',
                }}
              />
              <canvas
                ref={maskOverlay}
                className={styles.overlay}
                aria-hidden="true"
                data-testid="mask-coverage-overlay"
                style={{
                  visibility:
                    !gpuError &&
                    (masks?.overlayVisible || objectSelection?.proposal) &&
                    !earlyVisible &&
                    ready &&
                    maskPresentation?.maskGeometry
                      ? 'visible'
                      : 'hidden',
                }}
              />
              {masks &&
                ready &&
                maskPresentation?.maskGeometry &&
                !cropping &&
                !objectSelection?.active &&
                !inspection?.active &&
                !suspended &&
                mode !== 'before' && (
                  <GradientOverlay
                    masks={masks}
                    geometry={maskPresentation}
                    viewport={model.viewport}
                    readGeometry={readMaskPresentation}
                  />
                )}
              {masks?.strokeDraft &&
                masks.selected &&
                maskTreeHasEdges(masks.selected) &&
                maskPresentation && (
                  <svg
                    className={styles.overlay}
                    aria-hidden="true"
                    data-testid="mask-stroke-feedback"
                    viewBox={`0 0 ${model.viewport.width} ${model.viewport.height}`}
                  >
                    <polyline
                      points={brushPath
                        .map((point) => {
                          const p = selectionScreenPoint(point, maskPresentation, model.viewport)
                          return `${p.x},${p.y}`
                        })
                        .join(' ')}
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2"
                      strokeDasharray="3 3"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
              {depth && draft && (
                <DepthBlurPreview
                  key={draft.draftId}
                  depth={depth}
                  displayed={displayedDepth?.view ?? 'photo'}
                  onPresent={setDisplayedDepth}
                  available={depthAvailable}
                  parameters={providedAdjustments}
                  state={confirmedEdits}
                  target={displayTarget}
                  main={image}
                  allowDraft={
                    canShowPhoto &&
                    mode === 'after' &&
                    maskEdgeCoverage?.ready !== false &&
                    !authoredHdr &&
                    !hdrRanges &&
                    !isUpscaled(confirmedEdits?.settings.upscaling)
                  }
                  photoReady={
                    ready && canvasVisible && editingSurface && displayedUrl === full.preview?.url
                  }
                  viewport={model.viewport}
                  view={view}
                />
              )}
              {retouch?.active && ready && !gpuError && maskPresentation && (
                <RetouchPreview
                  retouch={retouch}
                  geometry={maskPresentation}
                  selecting={!!objectSelection?.active}
                />
              )}
              {brush?.active && brushCursor && ready && maskPresentation?.maskGeometry && (
                <div
                  ref={brushCursorElement}
                  className={styles.brushCursor}
                  aria-hidden="true"
                  style={maskCursorStyle(maskPresentation, model.viewport, brushCursor, brush.size)}
                />
              )}
              <canvas
                ref={overlay}
                className={styles.overlay}
                aria-hidden="true"
                data-testid="clipping-overlay"
                style={{
                  visibility: gpuError || updating || (eye && !hdrReady) ? 'hidden' : undefined,
                }}
              />
              {ready &&
                !gpuError &&
                !cropping &&
                !suspended &&
                mode === 'after' &&
                maskPresentation &&
                diagnostics?.overlay &&
                diagnostics.result?.photoId === photo.id &&
                diagnostics.result.revision === confirmedEdits?.revision &&
                diagnostics.result.target.generation === displayTarget.generation && (
                  <DiagnosticOverlay
                    result={diagnostics.result}
                    label={diagnostics.overlay}
                    geometry={maskPresentation}
                    viewport={model.viewport}
                  />
                )}
              {crop &&
                cropping &&
                ready &&
                full.preview?.sourceSpace === 'uncropped' &&
                crop.context &&
                full.preview.settingsRevision === crop.context.revision &&
                model.image.width === crop.context.source.width &&
                model.image.height === crop.context.source.height && (
                  <CropOverlay crop={crop} viewport={model.viewport} view={model.view} />
                )}
              {inspection?.active &&
                ready &&
                !cropping &&
                !brush?.active &&
                !masks?.rangePicking &&
                !masks?.rangeCreating &&
                !objectSelection?.active &&
                !whiteBalancePicker?.active &&
                !toneCurves?.active && (
                  <InspectionRegion
                    inspection={inspection}
                    diagnostics={diagnostics?.scope === 'region'}
                    geometry={maskPresentation}
                    viewport={model.viewport}
                    onLocate={(region) => {
                      stopDrag()
                      change((value) => ({
                        ...value,
                        view: {
                          fit: false,
                          scale: 1,
                          x: value.image.width / 2 - region.x - region.width / 2,
                          y: value.image.height / 2 - region.y - region.height / 2,
                        },
                      }))
                    }}
                  />
                )}
              {objectSelection?.active &&
                !objectSelection.selection &&
                ready &&
                !cropping &&
                !brush?.active &&
                !masks?.rangePicking &&
                !masks?.rangeCreating &&
                !whiteBalancePicker?.active &&
                !toneCurves?.active &&
                !inspection?.active && (
                  <ObjectSelectionOverlay
                    selection={objectSelection}
                    geometry={maskPresentation}
                    viewport={model.viewport}
                    readGeometry={readMaskPresentation}
                  />
                )}
              {working && mode !== 'after' && <span className={styles.beforeLabel}>Before</span>}
              {ready && mode === 'split' && (
                <>
                  <span className={styles.afterLabel}>After</span>
                  <div
                    ref={divider}
                    className={styles.divider}
                    style={{ left: `${split * 100}%` }}
                    role="slider"
                    tabIndex={0}
                    aria-label="Before and After divider"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(split * 100)}
                    aria-orientation="horizontal"
                    title="Drag to compare. Use the arrow keys for fine adjustments."
                    onPointerDown={(event) => {
                      if (
                        !navigationReady ||
                        !event.isPrimary ||
                        event.button !== 0 ||
                        dividerDrag.current
                      )
                        return
                      event.stopPropagation()
                      event.preventDefault()
                      stopPan()
                      event.currentTarget.focus({ preventScroll: true })
                      const grip = event.currentTarget.getBoundingClientRect()
                      dividerDrag.current = {
                        pointerId: event.pointerId,
                        offsetX: event.clientX - (grip.left + grip.width / 2),
                      }
                      event.currentTarget.setPointerCapture(event.pointerId)
                    }}
                    onPointerMove={(event) => {
                      event.stopPropagation()
                      const drag = dividerDrag.current
                      if (
                        drag?.pointerId !== event.pointerId ||
                        !event.currentTarget.hasPointerCapture(event.pointerId)
                      )
                        return
                      const box = viewport.current!.getBoundingClientRect()
                      setSplit(
                        Math.max(
                          0,
                          Math.min(1, (event.clientX - drag.offsetX - box.left) / box.width),
                        ),
                      )
                    }}
                    onPointerUp={endDividerDrag}
                    onPointerCancel={endDividerDrag}
                    onLostPointerCapture={endDividerDrag}
                    onDoubleClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => {
                      event.stopPropagation()
                      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                        event.preventDefault()
                        const key = event.key
                        stopPan()
                        setSplit((previous) =>
                          key === 'Home'
                            ? 0
                            : key === 'End'
                              ? 1
                              : Math.max(
                                  0,
                                  Math.min(1, previous + (key === 'ArrowLeft' ? -0.01 : 0.01)),
                                ),
                        )
                      }
                    }}
                  >
                    <ChevronsLeftRight size={18} aria-hidden="true" />
                  </div>
                </>
              )}
              {placeholder?.placeholderUrl && (
                <img
                  key={placeholder.placeholderUrl}
                  className={`${styles.image} ${styles.placeholder}`}
                  src={placeholder.placeholderUrl}
                  onLoad={(event) => setLoadedPlaceholder(event.currentTarget.src)}
                  alt=""
                  aria-hidden="true"
                  data-testid="preview-placeholder"
                  style={{
                    width: placeholder.width,
                    height: placeholder.height,
                    transform: `translate(-50%, -50%) translate(${placeholderView.x}px, ${placeholderView.y}px) scale(${placeholderView.scale})`,
                  }}
                />
              )}
              {(!!gpuError ||
                !!maskEdgeCoverage?.error ||
                !!full.error ||
                (comparisonRequired && !comparisonReady) ||
                !hasVisiblePhoto) && (
                <div
                  className={`${styles.message} ${!gpuError && !full.error && !maskEdgeCoverage?.error && !comparisonRequired ? styles.loadingMessage : ''}`}
                  role={
                    gpuError || maskEdgeCoverage?.error || full.error || comparisonError
                      ? 'alert'
                      : 'status'
                  }
                  data-testid={gpuError ? 'preview-gpu-error' : undefined}
                >
                  {maskEdgeCoverage?.error ? (
                    <>
                      <span>Mask edge processing unavailable</span>
                      <span>{maskEdgeCoverage.error}</span>
                      <button onClick={maskEdgeCoverage.retry}>Retry GPU</button>
                    </>
                  ) : gpuError || full.error || comparisonError ? (
                    <>
                      <span>
                        {gpuError
                          ? 'GPU preview unavailable'
                          : comparisonError
                            ? 'Could not load this comparison.'
                            : 'Could not load this preview.'}
                      </span>
                      <span className={styles.errorDetail}>
                        {gpuError || comparisonError || full.error}
                      </span>
                      {gpuError && <button onClick={retryGpu}>Retry GPU</button>}
                    </>
                  ) : (
                    <>
                      <ProgressSpinner />
                      <span>
                        {comparisonRequired && !comparisonReady
                          ? 'Preparing comparison…'
                          : 'Loading preview…'}
                      </span>
                    </>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className={layout.emptyLibrary} data-testid="empty-library">
              <FileImage size={38} strokeWidth={1} />
              <h1>Open your photographs</h1>
              <p>Open a folder to edit in place, or import photos to another folder.</p>
              <button className={layout.primaryButton} onClick={onOpenFolder}>
                Open Folder
              </button>
              <button className={layout.secondaryButton} onClick={onImport}>
                Import your first photos
              </button>
              <span>JPEG · PNG · TIFF · HEIC/HEIF · Sony ARW</span>
            </div>
          )}
        </div>
      </div>
      <div className={layout.canvasToolbar} data-testid="preview-footer">
        <div className={layout.photoPagination} data-testid="group-navigation">
          <Layers size={13} aria-hidden="true" />
          <span
            className={styles.navigationLabel}
            title={
              group
                ? `Photo group / ${group.index + 1} of ${group.count}`
                : `All photographs / ${photo ? position + 1 : 0} of ${total}`
            }
          >
            {group
              ? `Photo group / ${group.index + 1} of ${group.count}`
              : `All photographs / ${photo ? position + 1 : 0} of ${total}`}
          </span>
          <button
            className={layout.iconButton}
            aria-label="Previous photo"
            disabled={!photo || position <= 0}
            onClick={() => void onNavigate(-1)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className={layout.iconButton}
            aria-label="Next photo"
            disabled={!photo || position + 1 >= total}
            onClick={() => void onNavigate(1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className={styles.viewControls} data-testid="preview-view-controls">
          {photo && (
            <span className={styles.dimensions}>
              {model.image.width} × {model.image.height}
            </span>
          )}
          <div
            className={styles.zoomControls}
            data-testid="zoom-controls"
            title="100% shows one full-resolution image pixel per CSS pixel. Higher zoom enlarges it."
          >
            <select
              aria-label="Preview zoom"
              disabled={!navigationReady}
              value={zoomValue}
              onChange={(event) => {
                if (event.target.value === 'fit') fit()
                else zoom(Number(event.target.value))
              }}
            >
              <option value="fit">Fit</option>
              {!exactPreset && !view.fit && (
                <option value="custom">{Math.round(view.scale * 100)}%</option>
              )}
              {ZOOM_STOPS.map((scale) => (
                <option key={scale} value={scale}>
                  {scale * 100}%
                </option>
              ))}
            </select>
            {inspection && (
              <IconButton
                icon={Scan}
                label="Inspect region"
                className={styles.inspectButton}
                aria-pressed={inspection.active}
                disabled={!ready || cropping || inspection.loading || retouch?.active}
                onClick={() => (inspection.active ? inspection.close() : void inspection.start())}
              />
            )}
          </div>
          {photo && (
            <span
              className={styles.resolution}
              data-testid="preview-resolution"
              role="status"
              aria-description={
                gpuError || full.error || live.error || comparisonError || undefined
              }
              title={
                gpuError ||
                full.error ||
                live.error ||
                comparisonError ||
                (sourceReady
                  ? `${model.image.width} × ${model.image.height} · ${working?.hdr ? 'Rec.2020 linear working data' : 'sRGB'} · Original preserved`
                  : 'Loading the full-resolution image.')
              }
            >
              {maskEdgeCoverage?.error ? (
                <span>Mask edges unavailable</span>
              ) : gpuError ? (
                <span>Preview unavailable</span>
              ) : full.error ? (
                <>
                  <span>Full resolution unavailable</span>
                  <button onClick={full.retry} aria-description={full.error}>
                    Retry
                  </button>
                </>
              ) : comparisonError ? (
                <>
                  <span>Comparison unavailable</span>
                  <button
                    onClick={() => {
                      comparison.retry()
                      comparisonLive.retry()
                    }}
                    aria-description={comparisonError}
                  >
                    Retry comparison
                  </button>
                  <button onClick={() => update({ mode: 'after' })}>Show After</button>
                </>
              ) : comparisonRequired && !comparisonReady ? (
                <>
                  <span>Preparing comparison…</span>
                  <button onClick={() => update({ mode: 'after' })}>Show After</button>
                </>
              ) : updating ? (
                <span>Updating mask…</span>
              ) : (earlyVisible && early !== 'interactive-fit') ||
                (cachedDisplayReady && !hdrReady) ? (
                <span>Cached · Loading detail…</span>
              ) : earlyVisible || (!hdrReady && firstSurfaceReady) ? (
                <span>Loading full detail…</span>
              ) : maskEdgeCoverage?.pending && ready ? (
                <span role="status" data-testid="mask-edge-pending">
                  Updating mask…
                </span>
              ) : sourceReady ? (
                live.error ? (
                  <>
                    <span>Live preview unavailable</span>
                    <button onClick={live.retry} aria-description={live.error}>
                      Retry live preview
                    </button>
                  </>
                ) : working && ready && showingFrame ? (
                  'Full resolution'
                ) : full.preview?.linear?.hdr ? (
                  <span>Loading full resolution…</span>
                ) : (
                  'Preparing live preview…'
                )
              ) : (
                <>
                  <ProgressSpinner />
                  <span>Loading full resolution…</span>
                </>
              )}
            </span>
          )}
        </div>
      </div>
    </section>
  )
}
