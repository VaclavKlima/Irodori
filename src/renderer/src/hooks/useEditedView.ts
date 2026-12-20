import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { InteractiveFit } from '../../../shared/edited-view'
import type { DisplayTarget } from '../../../shared/hdr'
import { diskViewRef, type EditedView } from '../preview/edited-view'
import { hdrDevice, configureHdrCanvas } from '../preview/hdr-device'
import { presentationBlit } from '../preview/hdr-pipelines'
import {
  editedViewOwners,
  liveRendererImageBytes,
  presentationCache,
} from '../preview/hdr-preview-resources'

/** Present a confirmed, display-only view while the new native owner is still
 * preparing. It never grants editing readiness or supplies an analysis source. */
export function useEditedView(
  canvas: RefObject<HTMLCanvasElement | null>,
  view: EditedView | undefined,
  target: DisplayTarget,
  revision: number | undefined,
  confirmed: boolean,
  requestId: string,
  sourceSha256: string | undefined,
) {
  const key = view?.key
  const request = useMemo(() => ({ key, revision }), [key, revision])
  const activeToken = useRef(requestId)
  useLayoutEffect(() => {
    activeToken.current = requestId
  }, [requestId])
  const [shown, setShown] = useState<{
    request: typeof request
    source: 'gpu' | 'disk' | 'interactive-fit'
    token?: string
  }>()
  useLayoutEffect(() => {
    const surface = canvas.current
    if (!surface || !view || revision === undefined) return
    let active = true
    let context: GPUCanvasContext | null = null
    let owner: ReturnType<typeof editedViewOwners.register> | undefined
    let cancelWait: (() => void) | undefined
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
      const { vendor, architecture, description, device: name } = device.adapterInfo
      const policy = await window.irodori.getResourcePolicy({
        vendor,
        architecture,
        description,
        device: name,
      })
      if (!active) return
      const lease = presentationCache.acquireEdited(device, key)
      let upload: GPUTexture | undefined
      let token: string | undefined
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
          let pixels = await window.irodori.getEditedView(ref)
          if (active && !pixels) {
            owner.release()
            owner = undefined
            const fit = await waitForFit()
            if (!active || !fit || fit.requestId !== activeToken.current) return
            owner = reserve()
            if (!owner) return
            pixels = fit.pixels
            token = fit.requestId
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
        const source = lease ? 'gpu' : token ? 'interactive-fit' : 'disk'
        Object.assign(surface.dataset, {
          cache: source,
          photoId: view.photoId,
          revision: String(revision),
          targetGeneration: String(target.generation),
          fencedAt: String(performance.now()),
        })
        setShown({ request, source, token })
      } finally {
        upload?.destroy()
        lease?.release()
        if (!context) owner?.release()
      }
    }
    const work = restore().catch(() => undefined)
    return () => {
      active = false
      cancelWait?.()
      context?.unconfigure()
      owner?.retire(work)
    }
    // The key includes physical geometry and every display property used by the
    // blit. A new native model object for the same Fit must not blank this view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, request, sourceSha256])
  return confirmed &&
    key &&
    shown?.request === request &&
    (!shown.token || shown.token === requestId)
    ? shown.source
    : undefined
}
