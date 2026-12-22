import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AdjustmentParameters } from '../../../shared/adjustments'
import type { EditState } from '../../../shared/edits'
import type { DisplayTarget } from '../../../shared/hdr'
import type { DepthController } from './useDepthBlur'
import type { useDepthMapSurface } from './useDepthMapSurface'
import { prepareDepthPhoto } from '../preview/depth-photo-draft'
import { liveRendererImageBytes } from '../preview/hdr-preview-resources'
import { neutralDetailSharpening, neutralNoiseReduction } from '../../../shared/spatial-detail'

type Surface = NonNullable<Awaited<ReturnType<typeof prepareDepthPhoto>>>
type MapSource = ReturnType<typeof useDepthMapSurface>['source']
interface PhotoGesture {
  id: string
  source: string
  generation: number
  serial: number
  busy: boolean
  pending?: () => void
  recipe?: string
}

/** Never bind the upstream, uncropped source to a visible element. A
 * separate canvas can contain only the result of the complete Photo pass. */
export function useDepthPhotoDraft(
  depth: DepthController,
  source: MapSource,
  parameters: AdjustmentParameters,
  state: EditState | null | undefined,
  target: DisplayTarget,
  allowed: boolean,
  photoReady: boolean,
  main: React.RefObject<HTMLCanvasElement | null>,
) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const draft = depth.draft!
  const [presenter, setPresenter] = useState<Surface>()
  const [failure, setFailure] = useState('')
  const current = useRef<Surface | undefined>(undefined)
  // An accepted control edit retires the normal canvas, not the verified
  // upstream image. Keep the last displayed identity only for this surface.
  const [anchor, setAnchor] = useState<string>()
  const gesture = useRef<PhotoGesture | undefined>(undefined)
  const enabled =
    allowed &&
    draft.owner === 'editor' &&
    draft.view === 'photo' &&
    depth.view === 'photo' &&
    state?.photoId === draft.photoId &&
    state.revision === draft.expectedRevision &&
    state.settings.processing === 'hdr-v1'
  // Changing a focus boundary or aperture cannot invalidate the upstream
  // pixels, corrected depth plane or mask atlas. Drawing or undoing a stroke can.
  const mapKey = useMemo(
    () => source && JSON.stringify([source.edit.base, source.edit.strokes, source.geometry]),
    [source],
  )
  const hide = () => {
    const c = canvas.current
    if (c) {
      c.hidden = true
      delete c.dataset.depthDraft
    }
  }
  useLayoutEffect(() => {
    const c = canvas.current
    if (!enabled || !c || !source || !state) return
    const controller = new AbortController(),
      token = crypto.randomUUID()
    const { signal } = controller
    let active: Surface | undefined
    const fail = (reason: unknown) => {
      if (signal.aborted) return
      setAnchor(undefined)
      gesture.current = undefined
      hide()
      active?.close()
      active = undefined
      current.current = undefined
      setPresenter(undefined)
      setFailure(String(reason))
    }
    setFailure('')
    void (async () => {
      const frame = await window.irodori.requestDepthBlurFrame(
        draft,
        token,
        'draft-source',
        liveRendererImageBytes(),
      )
      signal.throwIfAborted()
      if (
        frame.photoId !== draft.photoId ||
        frame.settingsRevision !== draft.expectedRevision ||
        frame.requestId !== token ||
        !frame.linear?.hdr ||
        !frame.linear.url
      )
        throw new Error('Depth Photo source token, revision or linear asset is stale.')
      const surface = await prepareDepthPhoto(
        c,
        {
          asset: { ...frame.linear.hdr, url: frame.linear.url },
          map: source,
          target,
          parameters,
          noise: state.settings.noiseReduction ?? neutralNoiseReduction,
          detail: state.settings.detailSharpening ?? neutralDetailSharpening,
        },
        signal,
        () => fail('Depth Photo GPU device lost.'),
      )
      if (signal.aborted) {
        surface?.close()
        return
      }
      active = current.current = surface
      setPresenter(surface)
    })()
      .catch(fail)
      .finally(() => window.irodori.releaseFullPreview(token).catch(() => {}))
    return () => {
      controller.abort()
      current.current = undefined
      setAnchor(undefined)
      gesture.current = undefined
      hide()
      active?.close()
      setPresenter(undefined)
      void window.irodori.releaseFullPreview(token).catch(() => {})
    }
    // The generation changes on a control write. Only immutable source,
    // geometry, corrected stroke content, parameters and display own the pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    enabled,
    draft.photoId,
    draft.draftId,
    draft.expectedRevision,
    draft.gridIdentity,
    mapKey,
    state,
    parameters,
    target.generation,
  ])

  // Capture the verified *normal* drawing independently of projection setup.
  // An accepted focus edit can retire the main canvas before the upstream
  // projection's IPC reply arrives. The projection owner above revokes this
  // anchor on changes to the draft, map, recipe, geometry or display.
  useLayoutEffect(() => {
    if (!enabled || !mapKey || !photoReady || source?.generation !== draft.generation) return
    const data = main.current?.dataset
    const verified =
      data?.targetGeneration === String(target.generation) &&
      data.quality === 'normal' &&
      data.presentedSourceIdentity?.includes(`/library/${draft.photoId}/`) &&
      data.requestedSourceIdentity === data.presentedSourceIdentity &&
      data.presentedSettingsRevision === String(draft.expectedRevision)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the normal canvas is only authoritative after commit
    setAnchor(verified ? data.presentedSourceIdentity : undefined)
  }, [enabled, mapKey, source, photoReady, main, draft, parameters, state, target.generation])

  const feedback = depth.feedback
  useLayoutEffect(() => {
    const c = canvas.current
    if (!enabled || !c || !presenter || presenter !== current.current || !source || !anchor) {
      gesture.current = undefined
      hide()
      return
    }
    const identity = anchor
    const live = feedback?.generation === draft.generation ? feedback : undefined
    // Never use an old corrected map for a different stroke generation.
    // During the short surface refresh keep the last submitted photo.
    if (source.generation !== draft.generation) {
      if (gesture.current) gesture.current.pending = undefined
      return
    }
    if (!live && photoReady) {
      gesture.current = undefined
      hide()
      return
    }
    // Escape in a second gesture restores the preceding accepted controls
    // while their native render is still outstanding.
    const controls = live?.controls ?? draft.controls
    const recipe = JSON.stringify(controls)
    // The acknowledgment advances generation, not the pixels of the
    // identical, already submitted final value. Keep its gesture and
    // serial until the next live input or a verified native replacement.
    if (!live && gesture.current?.source === identity && gesture.current.recipe === recipe) return
    if (gesture.current?.generation !== draft.generation || gesture.current.source !== identity)
      gesture.current = undefined
    const owner: PhotoGesture = (gesture.current ??= {
      id: crypto.randomUUID(),
      source: identity,
      generation: draft.generation,
      serial: 0,
      busy: false,
    })
    // At most one outstanding preview plus one replaceable input. As in
    // the GL handoff, the last local value may submit immediately on release.
    owner.pending = undefined
    if (recipe === owner.recipe) return
    const present = async () => {
      if (gesture.current !== owner || current.current !== presenter) return
      owner.busy = true
      owner.recipe = recipe
      const serial = ++owner.serial
      const submitted = presenter.draw(controls)
      c.hidden = false
      c.dataset.depthDraft = JSON.stringify({
        photoId: draft.photoId,
        gesture: owner.id,
        source: identity,
        target: target.generation,
        generation: draft.generation,
        recipe,
        serial,
      })
      await submitted
      await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
      if (gesture.current !== owner || owner.serial !== serial) return
      owner.busy = false
      const next = owner.pending
      owner.pending = undefined
      next?.()
    }
    const run = () =>
      void present().catch((error) => {
        if (gesture.current !== owner || current.current !== presenter) return
        hide()
        gesture.current = undefined
        setFailure(String(error))
      })
    if (owner.busy && live && !live.released) owner.pending = run
    else run()
  }, [feedback, draft, anchor, enabled, photoReady, presenter, source, target.generation])
  return {
    canvas,
    failure,
    ready:
      enabled && !!presenter && !!anchor && !failure && source?.generation === draft.generation,
  }
}
