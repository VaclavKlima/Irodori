import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { EditedViewRef, InteractiveFit } from '../../../shared/edited-view'
import type { DisplayTarget } from '../../../shared/hdr'
import {
  diskViewRef,
  restoredHistogram,
  saveEditedView,
  type EditedView,
} from '../preview/edited-view'
import { hdrDevice, configureHdrCanvas, observeHdrDeviceLoss } from '../preview/hdr-device'
import { presentationBlit } from '../preview/hdr-pipelines'
import {
  editedViewOwners,
  liveRendererImageBytes,
  presentationCache,
} from '../preview/hdr-preview-resources'

interface ViewRequest {
  view: EditedView
  target: DisplayTarget
  revision: number
  confirmed: boolean
  requestId: string
  sourceSha256: string | undefined
}

export interface DisplayedView {
  input: ViewRequest
  slot: number
  scope: string
  source: 'native' | 'gpu' | 'disk' | 'interactive-fit' | 'fit-cache'
}

/** Leave the last confirmed Fit on its own canvas while the other slot draws.
 * A native presenter retires on a Texture change; re-blit its completed GPU
 * cache entry, never re-read the canvas or keep the source presenter alive. */
export function useEditedView(
  input: ViewRequest | undefined,
  fitLookupRef: RefObject<Promise<boolean> | null>,
  scope: string | undefined,
  eye: boolean,
  main: 'native' | 'cached' | undefined,
) {
  const [last, setLast] = useState<DisplayedView>()
  // The main presenter can restore the same cache entry before native upload.
  // Don't discard an already visible GPU blit just to recreate it on reversal.
  const native =
    !!main &&
    !(
      main === 'cached' &&
      last?.source === 'gpu' &&
      last.input.view.key === input?.view.key &&
      last.input.revision === input.revision
    )
  const held =
    eye && input && !native && last && last.scope === scope && last.input.revision < input.revision
      ? last
      : undefined
  const slot = held ? 1 - held.slot : (last?.slot ?? 0)
  const lookup = native ? undefined : input
  const first = useEditedCanvas(
    slot === 0 ? lookup : held?.input,
    fitLookupRef,
    held?.slot === 0 && held.source === 'native',
  )
  const second = useEditedCanvas(
    slot === 1 ? lookup : held?.input,
    fitLookupRef,
    held?.slot === 1 && held.source === 'native',
  )
  const current = slot === 0 ? first.shown : second.shown
  const source = native ? 'native' : current?.source
  if (scope && input?.confirmed && source) {
    if (
      last?.input.view.key !== input.view.key ||
      last.input.revision !== input.revision ||
      last.input.requestId !== input.requestId ||
      last.source !== source
    )
      setLast({ input, scope, slot, source })
  } else if (last && !held) setLast(undefined)

  const front = current || !held ? slot : held.slot
  return {
    canvases: [first.canvas, second.canvas],
    front,
    shown: front === 0 ? first.shown : second.shown,
    held,
  }
}

/** Present a confirmed, display-only view while the new native owner is still
 * preparing. It never grants editing readiness or supplies an analysis source. */
function useEditedCanvas(
  input: ViewRequest | undefined,
  fitLookupRef: RefObject<Promise<boolean> | null>,
  replay: boolean,
) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { view, target, revision, confirmed, requestId, sourceSha256 } = input ?? {}
  const key = view?.key
  const request = useMemo(() => ({ key, revision }), [key, revision])
  // An anticipated eye change may probe a known cache key, but it may not
  // publish or persist a worker offer until the actual edit is confirmed.
  const activeToken = useRef(confirmed ? requestId : undefined)
  useLayoutEffect(() => {
    activeToken.current = confirmed ? requestId : undefined
  }, [confirmed, requestId])
  const [shown, setShown] = useState<{
    request: typeof request
    source: 'gpu' | 'disk' | 'interactive-fit' | 'fit-cache'
    token?: string
    histogram?: InteractiveFit['histogram']
  }>()
  useLayoutEffect(() => {
    const surface = canvas.current
    if (!surface || !view || !target || revision === undefined) return
    // The source request can skip optional Fit work only for this lookup.
    // A slow cache must not hold up native preparation.
    let finishLookup!: (hit: boolean) => void
    const lookup = new Promise<boolean>((resolve) => {
      finishLookup = resolve
    })
    if (view.fit && !replay) fitLookupRef.current = lookup
    const deadline = view.fit && !replay ? setTimeout(() => finishLookup(false), 120) : undefined
    let active = true
    let context: GPUCanvasContext | null = null
    let owner: ReturnType<typeof editedViewOwners.register> | undefined
    let cancelWait: (() => void) | undefined
    let stopObserving: (() => void) | undefined
    // Only subscribe on a miss. An approximate pass must not race or replace
    // an exact frame, and waiting for it must not reserve a canvas.
    const waitForFit = () =>
      new Promise<InteractiveFit | undefined>((resolve) => {
        const unsubscribe = window.irodori.onInteractiveFit((offer) => {
          if (
            !active ||
            offer.requestId !== activeToken.current ||
            offer.photoId !== view.photoId ||
            offer.sourceSha256 !== sourceSha256 ||
            offer.revision !== revision ||
            offer.target.generation !== target.generation ||
            offer.target.mode !== target.mode ||
            offer.target.peak !== target.peak ||
            offer.target.colorSpace !== target.colorSpace ||
            offer.target.outputVersion !== target.outputVersion ||
            offer.target.headroom !== target.headroom ||
            offer.dpr !== view.dpr ||
            offer.dpr !== (window.devicePixelRatio || 1) ||
            offer.viewport.width !== view.viewport.width ||
            offer.viewport.height !== view.viewport.height
          )
            return
          unsubscribe()
          cancelWait = undefined
          resolve(offer)
        })
        cancelWait = () => {
          unsubscribe()
          resolve(undefined)
        }
      })
    const restore = async () => {
      const { width, height, key } = view
      const bytes = width * height * 8
      const device = await hdrDevice()
      if (!active || Math.max(width, height) > device.limits.maxTextureDimension2D) return
      stopObserving = observeHdrDeviceLoss(device, () => {
        active = false
        cancelWait?.()
        finishLookup(false)
        setShown(undefined)
      })
      const { vendor, architecture, description, device: name } = device.adapterInfo
      const policy = await window.irodori.getResourcePolicy({
        vendor,
        architecture,
        description,
        device: name,
      })
      if (!active) return
      const lease = presentationCache.acquireEdited(device, key)
      if (replay && !lease) return
      let upload: GPUTexture | undefined
      let token: string | undefined
      let histogram = lease?.identity.editedView?.histogram
      let cachedFit = false
      let pending: { ref: EditedViewRef; pixels: Uint8Array<ArrayBuffer> } | undefined
      try {
        const reservation = { ramBytes: lease ? 0 : bytes * 4, vramBytes: bytes * (lease ? 2 : 3) }
        const reserve = () => {
          const used = liveRendererImageBytes()
          if (
            used.ramBytes + reservation.ramBytes > policy.ram.effectiveBytes ||
            used.vramBytes + reservation.vramBytes > policy.vram.effectiveBytes
          )
            return
          return editedViewOwners.register(() => reservation)
        }
        owner = reserve()
        if (!owner) return
        if (!lease) {
          if (!view.fit) return
          const ref = await diskViewRef(view)
          if (!active) return
          const saved = await window.irodori.getEditedView(ref)
          cachedFit = !!saved?.provisional
          let pixels = saved?.pixels
          histogram = restoredHistogram(saved?.bins, target)
          if (active && !pixels) {
            owner.release()
            owner = undefined
            finishLookup(false)
            const fit = await waitForFit()
            if (!active || !fit || fit.requestId !== activeToken.current) return
            owner = reserve()
            if (!owner) return
            pixels = fit.pixels
            token = fit.requestId
            histogram = fit.histogram
            pending = { ref, pixels }
          }
          if (!active || !pixels || pixels.byteLength !== bytes) return
          upload = device.createTexture({
            size: [width, height],
            format: 'rgba16float',
            usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
          })
          device.queue.writeTexture({ texture: upload }, pixels, { bytesPerRow: width * 8 }, [
            width,
            height,
          ])
        }
        const blit = await presentationBlit(device)
        if (!active || (token && token !== activeToken.current)) return
        context = surface.getContext('webgpu')
        if (!context) return
        surface.width = width
        surface.height = height
        configureHdrCanvas(context, device, target)
        const group = device.createBindGroup({
          layout: blit.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: (lease?.surface ?? upload!).createView() }],
        })
        const encoder = device.createCommandEncoder()
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            { view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' },
          ],
        })
        pass.setPipeline(blit)
        pass.setBindGroup(0, group)
        pass.draw(3)
        pass.end()
        device.queue.submit([encoder.finish()])
        await device.queue.onSubmittedWorkDone()
        if (!active || (token && token !== activeToken.current)) return
        reservation.ramBytes = 0
        reservation.vramBytes = bytes * 2
        const source = lease ? 'gpu' : token ? 'interactive-fit' : cachedFit ? 'fit-cache' : 'disk'
        finishLookup(!token)
        Object.assign(surface.dataset, {
          cache: source,
          photoId: view.photoId,
          revision: String(revision),
          targetGeneration: String(target.generation),
          fencedAt: String(performance.now()),
        })
        setShown({ request, source, token, histogram })
        if (pending) {
          // The verified pixels are already owned. Preserve them on departure
          // even when the much slower native request is cancelled.
          void saveEditedView(pending.ref, pending.pixels, histogram, true).catch(() => undefined)
        }
      } finally {
        upload?.destroy()
        lease?.release()
        if (!context) owner?.release()
      }
    }
    const work = restore()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(deadline)
        finishLookup(false)
      })
    return () => {
      active = false
      stopObserving?.()
      clearTimeout(deadline)
      finishLookup(false)
      if (fitLookupRef.current === lookup) fitLookupRef.current = null
      cancelWait?.()
      context?.unconfigure()
      owner?.retire(work)
    }
    // The key includes physical geometry and every display property used by the
    // blit. A new native model object for the same Fit must not blank this view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, sourceSha256, fitLookupRef, replay])
  return {
    canvas,
    shown:
      confirmed && key && shown?.request === request && (!shown.token || shown.token === requestId)
        ? shown
        : undefined,
  }
}
