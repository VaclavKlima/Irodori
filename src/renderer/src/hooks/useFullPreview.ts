import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FullPreview, DisplayPreview } from '../../../shared/contracts'
import type { DepthDraft } from '../../../shared/depth-blur'
import { sameFitDisplay, type FitViewport } from '../../../shared/edited-view'
import type { DisplayTarget } from '../../../shared/hdr'
import { cachedFrame, loadFrame, type FrameLease } from '../preview/frame-cache'
import { useForegroundActivity } from './useForegroundActivity'
import {
  hdrFirstSurfaceOfferMatches,
  type HdrFirstSurfaceOffer,
  type HdrFirstSurfaceRequest,
} from '../../../shared/hdr-first-surface'
import {
  captureHdrPreviewRetirement,
  hdrFirstSurfaceExistingOwners,
  hdrHasCompletedPhoto,
  hdrForgetCompletedPhoto,
} from '../preview/hdr-preview-resources'

interface State {
  cropRevision?: number
  depthKey?: string
  preview: DisplayPreview | null
  pixels: ImageBitmap | null
  placeholder: FullPreview | null
  error: string | null
  firstSurface: HdrFirstSurfaceOffer | null
}
const empty: State = {
  preview: null,
  pixels: null,
  placeholder: null,
  error: null,
  firstSurface: null,
}

// Give a display-only hit one browsing interval before starting a decode.
// Existing hover or focus signals edit intent just like moving into the panel.
function settleCachedSelection(signal: AbortSignal) {
  const panel = '[data-testid="adjustments-panel"]'
  if (signal.aborted || document.querySelector(`${panel}:hover,${panel}:focus-within`)) return
  return new Promise<void>((resolve) => {
    const intent = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(panel)) resume()
    }
    const resume = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', resume)
      document.removeEventListener('pointerover', intent, true)
      document.removeEventListener('pointerdown', intent, true)
      document.removeEventListener('keydown', intent, true)
      document.removeEventListener('focusin', intent, true)
      resolve()
    }
    const timer = setTimeout(resume, 300)
    signal.addEventListener('abort', resume, { once: true })
    document.addEventListener('pointerover', intent, true)
    document.addEventListener('pointerdown', intent, true)
    document.addEventListener('keydown', intent, true)
    document.addEventListener('focusin', intent, true)
  })
}

export function useFullPreview(
  photoId: string | undefined,
  enabled = true,
  mode: 'sdr' | 'hdr' = 'hdr',
  firstSurface?: HdrFirstSurfaceRequest,
  ordinaryRaster = false,
  cropRevision?: number,
  originalSha256 = photoId,
  depthDraft?: DepthDraft,
  fit?: FitViewport,
  retainRaster?: () => boolean,
  rawSource = false,
  editableFit = false,
) {
  const retainedRasterRevision = useRef<number | undefined>(undefined)
  const depthKey = depthDraft && `${depthDraft.draftId}/${depthDraft.generation}`
  const latestDepth = useRef(depthDraft)
  latestDepth.current = depthDraft
  const { begin } = useForegroundActivity(photoId, undefined, enabled)
  const latestRevision = useRef(0)
  const displayedLease = useRef<FrameLease | null>(null)
  const latestFirstSurface = useRef(firstSurface)
  latestFirstSurface.current = firstSurface
  const latestFit = useRef(fit)
  latestFit.current = fit
  const fitLookup = useRef<Promise<boolean> | null>(null)
  const dispatchedPhoto = useRef<string | undefined>(undefined)
  const activeRequest = useRef<{
    photoId: string
    requestId: string
    firstSurface?: HdrFirstSurfaceRequest
  } | null>(null)
  const isFirstSurfaceCurrent = useCallback(
    (offer: HdrFirstSurfaceOffer) => {
      const current = activeRequest.current,
        snapshot = latestFirstSurface.current
      if (!current?.firstSurface || !snapshot) return false
      try {
        return (
          hdrFirstSurfaceOfferMatches(
            offer,
            current.firstSurface,
            current.photoId,
            current.requestId,
            originalSha256,
          ) &&
          hdrFirstSurfaceOfferMatches(
            offer,
            snapshot,
            current.photoId,
            current.requestId,
            originalSha256,
          )
        )
      } catch {
        return false
      }
    },
    [originalSha256],
  )
  useEffect(
    () => () => {
      displayedLease.current?.release()
    },
    [],
  )
  const regenerateRevision = useRef(0)
  const [revision, setRevision] = useState(0)
  useEffect(
    () =>
      window.irodori.onLibraryEvent((event) => {
        if (event.editsChanged && (event.lensChanged || event.sourceChanged))
          hdrForgetCompletedPhoto(event.editsChanged.photoId)
        if (event.editsChanged && event.editsChanged.photoId === photoId) {
          latestRevision.current = event.editsChanged.revision
          setRevision(event.editsChanged.revision)
          if (event.lensChanged || event.geometryChanged || event.sourceChanged) {
            const retain = event.sourceChanged?.rasterOverlayOnly && retainRaster?.()
            retainedRasterRevision.current = retain ? event.editsChanged.revision : undefined
            if (!retain) setState(empty)
          }
        }
      }),
    [photoId, retainRaster],
  )
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<State>(empty)
  const [activeRequestIdentity, setActiveRequestIdentity] = useState<{
    id: string
    startedAt?: number
  }>({ id: '' })
  // Optional display authorization can change without restarting an admitted source job.
  const rendition = rawSource && !depthKey ? 'raw' : mode
  const sourceCycle = useMemo(
    () => ({ photoId, enabled, attempt, revision, rendition, cropRevision, depthKey }),
    [photoId, enabled, attempt, revision, rendition, cropRevision, depthKey],
  )
  const [admission, setAdmission] = useState<{
    cycle: typeof sourceCycle
    ordinaryRaster: boolean
    timings?: {
      ownerWaitStartedAt?: number
      ownerWaitFinishedAt?: number
      admissionFinishedAt: number
    }
    target?: DisplayTarget
    error?: unknown
  } | null>(null)
  useEffect(() => {
    if (!sourceCycle.photoId || !sourceCycle.enabled || admission?.cycle === sourceCycle) return
    let cancelled = false
    void (async () => {
      try {
        // Unknown/HDR sources retain the real earlier-owner barrier even without
        // an optional descriptor. Confirmed display-referred sources can prepare
        // ordinary raster pixels while an unrelated GPU owner drains.
        const ownerWaitStartedAt = ordinaryRaster ? undefined : performance.now()
        if (!ordinaryRaster) await captureHdrPreviewRetirement()
        // Renderer performance.now(): this continuation observes real earlier-owner
        // drain; its scheduling delay is included, rather than claiming GPU elapsed time.
        const ownerWaitFinishedAt = ordinaryRaster ? undefined : performance.now()
        if (cancelled) return
        const target = await window.irodori.getDisplayState()
        if (!cancelled)
          setAdmission({
            cycle: sourceCycle,
            target,
            ordinaryRaster,
            timings: {
              ownerWaitStartedAt,
              ownerWaitFinishedAt,
              admissionFinishedAt: performance.now(),
            },
          })
      } catch (error) {
        if (!cancelled) setAdmission({ cycle: sourceCycle, error, ordinaryRaster })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sourceCycle, ordinaryRaster, admission])
  useEffect(() => {
    if (!photoId || !enabled || admission?.cycle !== sourceCycle) return
    const regenerate = attempt > 0 && revision === regenerateRevision.current
    const requestId = crypto.randomUUID()
    const abort = new AbortController()
    let cancelled = false
    let frame: FrameLease | undefined
    let offered: HdrFirstSurfaceOffer | undefined
    activeRequest.current = { photoId, requestId }
    const unsubscribe = window.irodori.onHdrFirstSurface((offer) => {
      if (offer.photoId !== photoId || offer.requestId !== requestId) return
      if (cancelled || !isFirstSurfaceCurrent(offer)) {
        void window.irodori
          .releaseHdrFirstSurface(requestId, offer.surfaceId)
          .catch(() => undefined)
        return
      }
      offered = offer
      setState((previous) => ({ ...previous, firstSurface: offer }))
    })
    const releaseActivity = begin()
    void (async () => {
      const started = performance.now()
      try {
        if (admission.error) throw admission.error
        // A confirmed view lookup starts in layout, before this effect.
        // A display hit is not a scene-linear source for early edits.
        const lookup = fitLookup.current,
          initialFit = latestFit.current
        const cacheHit =
          initialFit && lookup && !regenerate && !admission.ordinaryRaster ? await lookup : false
        if (cancelled) return
        const stillDisplayed = () =>
          cacheHit &&
          lookup === fitLookup.current &&
          initialFit &&
          latestFit.current &&
          sameFitDisplay(initialFit, latestFit.current) &&
          initialFit.dpr === (window.devicePixelRatio || 1)
        const acquireLinear = editableFit && rendition === 'raw'
        // A completed source can be reopened immediately. This is only a
        // scheduling hint; dispatch still checks the current owners and view.
        if (
          stillDisplayed() &&
          acquireLinear &&
          dispatchedPhoto.current !== photoId &&
          !hdrHasCompletedPhoto(photoId)
        ) {
          await settleCachedSelection(abort.signal)
          if (cancelled) return
        }
        dispatchedPhoto.current = photoId
        // This effect runs after the admission render, so earlier confirmed edit
        // replies can commit. A held edit reply never blocks ordinary source work.
        // Freeze once: a later confirmation cannot upgrade or restart this job.
        const snapshot = latestFirstSurface.current,
          fitView = stillDisplayed()
            ? acquireLinear && latestFit.current
              ? { ...latestFit.current, displayed: true as const }
              : undefined
            : latestFit.current,
          mode =
            rendition === 'raw'
              ? (fitView?.target.mode ?? admission.target?.mode ?? 'hdr')
              : rendition,
          completedSource = hdrHasCompletedPhoto(photoId),
          rendererReservation = hdrFirstSurfaceExistingOwners(
            admission.ordinaryRaster ? undefined : photoId,
          )
        const depth = latestDepth.current
        let surfaceRequest: HdrFirstSurfaceRequest | undefined
        if (
          !depth &&
          cropRevision === undefined &&
          !admission.ordinaryRaster &&
          !completedSource &&
          snapshot &&
          admission.target &&
          snapshot.target.generation === admission.target.generation &&
          snapshot.target.outputVersion === admission.target.outputVersion &&
          snapshot.target.mode === admission.target.mode &&
          snapshot.target.colorSpace === admission.target.colorSpace &&
          snapshot.target.peak === admission.target.peak &&
          snapshot.target.headroom === admission.target.headroom &&
          snapshot.target.mode === mode
        )
          surfaceRequest = {
            ...structuredClone(snapshot),
            rendererReservation,
          }
        activeRequest.current = { photoId, requestId, firstSurface: surfaceRequest }
        // The existing state publication and bridge invocation follow in this same turn.
        setActiveRequestIdentity({ id: requestId, startedAt: performance.now() })
        let preview: DisplayPreview | null = depth
          ? await window.irodori.requestDepthBlurFrame(depth, requestId, mode, rendererReservation)
          : cropRevision !== undefined
            ? await window.irodori.requestCropPreview(photoId, requestId, cropRevision)
            : await window.irodori.requestHdrPreview(
                photoId,
                requestId,
                regenerate,
                mode,
                surfaceRequest,
                rendererReservation,
                !admission.ordinaryRaster &&
                  fitView &&
                  (rendition === 'raw' ||
                    fitView.target.generation === admission.target?.generation) &&
                  fitView?.target.mode === mode
                  ? fitView
                  : undefined,
              )
        if (cancelled) return
        if (!depth && cropRevision === undefined && !preview && !regenerate)
          preview = await window.irodori.requestCachedFullPreview(photoId, requestId)
        if (cancelled) return
        if (!depth && cropRevision === undefined && !preview)
          preview = await window.irodori.requestFullPreview(photoId, requestId, regenerate)
        if (cancelled) return
        if (
          !preview ||
          (depth && preview.settingsRevision !== depth.expectedRevision) ||
          (preview.sourceSpace === 'uncropped') !== (cropRevision !== undefined) ||
          (cropRevision !== undefined && preview.settingsRevision !== cropRevision)
        )
          throw new Error('The preview source does not match the requested framing.')
        if ((preview.settingsRevision ?? 0) < latestRevision.current) return
        if (preview.photoId !== photoId || preview.requestId !== requestId)
          throw new Error('The preview response does not match this photo.')
        if (preview.format === 'hdr-working') {
          displayedLease.current?.release()
          displayedLease.current = null
          setState((previous) => ({
            cropRevision,
            depthKey,
            preview,
            pixels: null,
            placeholder: null,
            error: null,
            firstSurface:
              !preview.firstSurfaceDecline && previous.firstSurface?.requestId === requestId
                ? previous.firstSurface
                : null,
          }))
          return
        }
        frame = cachedFrame(preview) ?? undefined
        if (!frame) {
          // The placeholder and frame share the exact rendering revision.
          setState((previous) =>
            previous.pixels &&
            previous.cropRevision === cropRevision &&
            previous.depthKey === depthKey
              ? previous
              : { ...empty, cropRevision, depthKey, placeholder: preview },
          )
          frame = await loadFrame(preview, abort.signal)
        }
        if (cancelled || (preview.settingsRevision ?? 0) < latestRevision.current) {
          frame.release()
          return
        }
        displayedLease.current?.release()
        displayedLease.current = frame
        const displayedBitmap = frame.bitmap
        setState((previous) => ({
          cropRevision,
          depthKey,
          preview,
          pixels: displayedBitmap,
          placeholder: previous.placeholder === preview ? preview : null,
          error: null,
          firstSurface: null,
        }))
        performance.measure('irodori.full-preview.load', {
          start: started,
          detail: { photoId, renderId: preview.renderId },
        })
      } catch (error) {
        // An edit can cancel main-process work before React cleans up this effect.
        // A superseded request must not replace the working preview with an error.
        if (!cancelled && revision >= latestRevision.current) {
          setState((state) => ({
            ...state,
            cropRevision,
            depthKey,
            preview: null,
            pixels: null,
            firstSurface: null,
            error: error instanceof Error ? error.message : String(error),
          }))
          void window.irodori.releaseFullPreview(requestId).catch(() => undefined)
        }
      } finally {
        releaseActivity()
      }
    })()
    return () => {
      cancelled = true
      unsubscribe()
      if (activeRequest.current?.requestId === requestId) activeRequest.current = null
      releaseActivity()
      abort.abort()
      if (frame && frame !== displayedLease.current) frame.release()
      void window.irodori.releaseFullPreview(requestId).catch(() => undefined)
      if (offered)
        void window.irodori
          .releaseHdrFirstSurface(requestId, offered.surfaceId)
          .catch(() => undefined)
    }
  }, [
    photoId,
    attempt,
    revision,
    enabled,
    begin,
    rendition,
    admission,
    sourceCycle,
    isFirstSurfaceCurrent,
    cropRevision,
    depthKey,
    editableFit,
  ])
  const width = fit?.viewport.width,
    height = fit?.viewport.height,
    density = fit?.dpr
  useEffect(() => {
    const token = activeRequestIdentity.id
    if (!token || !width || !height || !density || activeRequest.current?.requestId !== token)
      return
    void window.irodori
      .updateFitViewport(token, {
        viewport: { width, height },
        dpr: density,
      })
      .catch(() => undefined)
  }, [activeRequestIdentity.id, width, height, density])

  const retry = useCallback(() => {
    regenerateRevision.current = latestRevision.current
    setState(empty)
    setAttempt((value) => value + 1)
  }, [])
  const displayFailed = useCallback(
    () =>
      setState((state) => ({
        ...state,
        preview: null,
        pixels: null,
        firstSurface: null,
        error: 'The full-resolution image could not be displayed.',
      })),
    [],
  )
  return {
    ...(state.cropRevision === cropRevision && state.depthKey === depthKey ? state : empty),
    requestId: activeRequestIdentity.id,
    retainedRasterRevision,
    requestStartedAt: activeRequestIdentity.startedAt,
    fitLookup,
    admissionTimings: admission?.cycle === sourceCycle ? admission.timings : undefined,
    retry,
    displayFailed,
    isFirstSurfaceCurrent,
  }
}
