import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { EditedViewRef, FitViewport, InteractiveFit } from '../../../shared/edited-view'
import type { DisplayTarget } from '../../../shared/hdr'
import {
  diskViewRef,
  restoredHistogram,
  saveEditedView,
  type EditedView,
} from '../preview/edited-view'
import { hdrDevice, configureHdrCanvas, observeHdrDeviceLoss } from '../preview/hdr-device'
import { presentationBlit } from '../preview/hdr-pipelines'
import { beginFitLookup, matchingFit, matchingFitSource } from '../preview/fit-lookup'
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
  editableFit?: true
}

export interface DisplayedView {
  input: ViewRequest
  slot: number
  scope?: string
  editable?: boolean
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
  commit?: FitViewport & { photoId: string; baseRevision: number },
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
  // Keep the last confirmed pixels, never a partial input, underneath a
  // local commit. Its replacement still needs its own revision and fence.
  const holdPoint =
    commit &&
    last?.editable &&
    last.input.revision === commit.baseRevision &&
    last.input.view.photoId === commit.photoId &&
    last.input.target.generation === commit.target.generation &&
    last.input.view.dpr === commit.dpr &&
    last.input.view.viewport.width === commit.viewport.width &&
    last.input.view.viewport.height === commit.viewport.height &&
    (!input || input.revision === commit.baseRevision + 1)
  const holdEye =
    eye && input && last && scope && last.scope === scope && last.input.revision < input.revision
  const held = !native && (holdPoint || holdEye) ? last : undefined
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
  const editable = !!(input?.editableFit && current?.editable)
  if ((scope || editable) && input?.confirmed && source) {
    if (
      last?.input.view.key !== input.view.key ||
      last.input.revision !== input.revision ||
      last.input.requestId !== input.requestId ||
      last.editable !== editable ||
      last.scope !== scope ||
      last.source !== source
    )
      setLast({ input, scope, slot, source, editable })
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
  const { view, target, revision, confirmed, requestId, sourceSha256, editableFit } = input ?? {}
  const key = view?.key
  const sdr = view?.sdrPaintKey
  const candidate = useMemo(() => ({ key, revision, sdr }), [key, revision, sdr])
  // An anticipated eye change may probe a known cache key, but it may not
  // publish or persist a worker offer until the actual edit is confirmed.
  const activeToken = useRef(confirmed ? requestId : undefined)
  const inbox = useRef<ReturnType<typeof beginFitLookup> | null>(null)
  useLayoutEffect(() => {
    activeToken.current = confirmed ? requestId : undefined
    inbox.current?.revalidate()
  }, [confirmed, requestId])
  const [shown, setShown] = useState<{
    request: typeof candidate
    source: 'gpu' | 'disk' | 'interactive-fit' | 'fit-cache'
    token?: string
    editable?: boolean
    histogram?: InteractiveFit['histogram']
  }>()
  // macOS may lower EDR headroom well after the app has switched to
  // SDR. That cannot change the fenced SDR output or Rec.2020 bins.
  // Renew only this live presentation, never a pending offer or cache key.
  const request =
    confirmed &&
    sdr &&
    shown?.request.sdr === sdr &&
    shown.request.revision === revision &&
    shown.token === requestId &&
    shown.source === 'interactive-fit' &&
    shown.histogram
      ? shown.request
      : candidate
  useLayoutEffect(() => {
    const surface = canvas.current
    if (
      surface &&
      request !== candidate &&
      target &&
      surface.dataset.targetGeneration !== String(target.generation)
    ) {
      surface.dataset.targetGeneration = String(target.generation)
    }
  }, [request, candidate, target])
  useLayoutEffect(() => {
    const surface = canvas.current
    if (!surface || !view || !target || revision === undefined) return
    let active = true
    let context: GPUCanvasContext | null = null
    let owner: ReturnType<typeof editedViewOwners.register> | undefined
    let stopObserving: (() => void) | undefined
    let ramLimit: number | undefined
    let cached = false
    // getContext returns the same object to successive effects on this slot.
    // Only the active effect may unconfigure it, never a retired fence.
    const detach = () => {
      context?.unconfigure()
      context = null
    }
    const expected = () => ({
      photoId: view.photoId,
      sourceSha256,
      requestId: activeToken.current,
      revision,
      viewport: view.viewport,
      dpr: view.dpr,
      target,
    })
    const matches = (offer: InteractiveFit) =>
      active && matchingFit(offer, expected(), window.devicePixelRatio || 1)
    // Subscribe before even device acquisition. The worker has admitted the
    // viewport transfer, including its bridge copies. Charge the one retained
    // plane immediately, and re-admit the upload against the live policy.
    const lookup =
      view.fit && !replay
        ? beginFitLookup(
            window.irodori.onInteractiveFit,
            matches,
            (bytes) => {
              if (ramLimit !== undefined && liveRendererImageBytes().ramBytes + bytes > ramLimit)
                return
              return editedViewOwners.register(() => ({ ramBytes: bytes, vramBytes: 0 })).release
            },
            (source) =>
              active && matchingFitSource(source, expected(), window.devicePixelRatio || 1),
          )
        : null
    inbox.current = lookup
    if (lookup) fitLookupRef.current = lookup.progress
    const retire = () => {
      if (!active) return
      active = false
      stopObserving?.()
      lookup?.close(false)
      inbox.current = null
      if (fitLookupRef.current === lookup?.progress) fitLookupRef.current = null
      detach()
      owner?.retire(work)
      owner = undefined
    }
    const restore = async () => {
      const { width, height, key } = view
      const bytes = width * height * 8
      const device = await hdrDevice()
      if (!active || Math.max(width, height) > device.limits.maxTextureDimension2D) return
      stopObserving = observeHdrDeviceLoss(device, () => {
        if (!active) return
        retire()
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
      ramLimit = policy.ram.effectiveBytes
      const lease = view.scaled ? null : presentationCache.acquireEdited(device, key)
      if (replay && !lease) return
      let upload: GPUTexture | undefined
      let uploadPending = false
      let diskKey: string | undefined
      let fit: InteractiveFit | undefined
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
          if (view.scaled && saved && !saved.provisional) return
          if (saved && !saved.provisional) diskKey = ref.key
          cachedFit = !!saved?.provisional
          let pixels = saved?.pixels
          histogram = restoredHistogram(saved?.bins, target)
          if (active && !pixels) {
            owner.release()
            owner = undefined
            fit = await lookup?.miss()
            if (!fit || !matches(fit)) return
            owner = reserve()
            if (!owner) return
            pixels = fit.pixels
            histogram = fit.histogram
            if (!fit.redisplay) pending = { ref, pixels }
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
          uploadPending = true
        }
        const blit = await presentationBlit(device)
        if (!active || (fit && !matches(fit))) return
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
        uploadPending = false
        if (!active) return
        if (fit && !matches(fit)) {
          detach()
          return
        }
        // Transfer the already fenced texture, but never displace a completed
        // native owner to cache a navigation hit.
        if (
          diskKey &&
          upload &&
          !presentationCache.hasEdited(key) &&
          presentationCache.bytes + bytes <= presentationCache.budget &&
          presentationCache.retain(
            device,
            { key: diskKey, width, height, byteLength: bytes, editedView: { ...view, histogram } },
            {
              surface: upload,
              width,
              height,
              serial: 1,
              quality: 'normal',
              completed: true,
              transient: false,
            },
          )
        )
          upload = undefined
        reservation.ramBytes = 0
        reservation.vramBytes = bytes * 2
        const token = fit?.requestId
        const source = lease ? 'gpu' : token ? 'interactive-fit' : cachedFit ? 'fit-cache' : 'disk'
        Object.assign(surface.dataset, {
          cache: source,
          scaled: String(view.scaled),
          photoId: view.photoId,
          revision: String(revision),
          targetGeneration: String(target.generation),
          fencedAt: String(performance.now()),
        })
        setShown({ request, source, token, histogram, editable: fit?.editable })
        if (!token && lookup && editableFit) {
          cached = true
          lookup.hit((id) => {
            if (active && activeToken.current === id)
              setShown((old) =>
                old?.request === request ? { ...old, editable: true, token: id } : old,
              )
          })
        } else lookup?.close(!token)
        if (pending) {
          // The verified pixels are already owned. Preserve them on departure
          // even when the much slower native request is cancelled.
          void saveEditedView(pending.ref, pending.pixels, histogram, true).catch(() => undefined)
        }
      } catch (error) {
        if (active) detach()
        throw error
      } finally {
        if (uploadPending) await device.queue.onSubmittedWorkDone().catch(() => undefined)
        upload?.destroy()
        lease?.release()
        if (!context) {
          owner?.release()
          owner = undefined
        }
      }
    }
    const work = restore()
      .catch(() => undefined)
      .finally(() => {
        if (!cached) lookup?.close(false)
      })
    return retire
    // The key includes physical geometry and every display property used by the
    // blit. A new native model object for the same Fit must not blank this view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, sourceSha256, fitLookupRef, replay, editableFit])
  return {
    canvas,
    shown:
      confirmed && key && shown?.request === request && (!shown.token || shown.token === requestId)
        ? shown
        : undefined,
  }
}
