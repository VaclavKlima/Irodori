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
      hide()
      active?.close()
      setPresenter(undefined)
      void window.irodori.releaseFullPreview(token).catch(() => {})
    }
    // The generation changes on a control write. Only immutable source,
    // geometry, corrected stroke content, parameters and display own the pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, draft.draftId, draft.gridIdentity, mapKey, state, parameters, target.generation])

  const gesture = useRef<PhotoGesture>(undefined)
  const feedback = depth.feedback
  useLayoutEffect(() => {
    const c = canvas.current
    if (!enabled || !c || !presenter || presenter !== current.current || !feedback || !source) {
      gesture.current = undefined
      hide()
      return
    }
    const accepted =
      draft.generation === feedback.generation + 1 &&
      feedback.released &&
      JSON.stringify(draft.controls) === JSON.stringify(feedback.controls)
    if (accepted && !photoReady) return
    if (
      draft.generation !== feedback.generation ||
      source.generation !== draft.generation ||
      !photoReady ||
      !main.current?.dataset.presentedSourceIdentity ||
      String(target.generation) !== main.current.dataset.targetGeneration
    ) {
      gesture.current = undefined
      hide()
      return
    }
    const identity = main.current.dataset.presentedSourceIdentity
    const owner: PhotoGesture = (gesture.current ??= {
      id: crypto.randomUUID(),
      source: identity,
      generation: draft.generation,
      serial: 0,
      busy: false,
    })
    if (owner.source !== identity || owner.generation !== draft.generation) {
      hide()
      return
    }
    const recipe = JSON.stringify(feedback.controls)
    // At most one outstanding preview plus one replaceable input. As in
    // the GL handoff, the last local value may submit immediately on release.
    owner.pending = undefined
    if (recipe === owner.recipe) return
    const present = async () => {
      if (gesture.current !== owner || current.current !== presenter) return
      owner.busy = true
      owner.recipe = recipe
      const serial = ++owner.serial
      const submitted = presenter.draw(feedback.controls)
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
    if (owner.busy && !feedback.released) owner.pending = run
    else run()
  }, [feedback, draft, main, enabled, photoReady, presenter, source, target.generation])
  return {
    canvas,
    failure,
    ready: !!presenter,
  }
}
