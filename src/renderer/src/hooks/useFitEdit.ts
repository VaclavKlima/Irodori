import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { AdjustmentParameters } from '../../../shared/adjustments'
import {
  fitBacking,
  fitCanvasGpuBytes,
  sameFitDisplay,
  type FitEdit,
  type FitEditIntent,
  type FitSourceReady,
  type FitViewport,
  type InteractiveFit,
} from '../../../shared/edited-view'
import type { EditGestureCommit } from '../preview/edit-gesture'
import { matchingFit } from '../preview/fit-lookup'
import { configureHdrCanvas, hdrDevice, observeHdrDeviceLoss } from '../preview/hdr-device'
import { presentationBlit } from '../preview/hdr-pipelines'
import { editedViewOwners, liveRendererImageBytes } from '../preview/hdr-preview-resources'

interface Painted {
  slot: number
  source: FitSourceReady
  edit: FitEdit
  sha256?: string
  histogram: InteractiveFit['histogram']
}

/** One replaceable edit behind one GPU-complete frame. A distinct surface
 * leaves the accepted Fit untouched for Escape and can never be persisted. */
export function useFitEdit(
  live: FitSourceReady | undefined,
  gesture: AdjustmentParameters | undefined,
  input: FitEditIntent | undefined,
  commit: EditGestureCommit | null | undefined,
  handoff: FitViewport | undefined,
) {
  const first = useRef<HTMLCanvasElement>(null)
  const second = useRef<HTMLCanvasElement>(null)
  const submit = useRef<((edit: FitEdit) => void) | undefined>(undefined)
  const [paint, setPaint] = useState<Painted>()
  const [failed, setFailed] = useState<string>()
  // The write may finish before even the first GPU response. Preserve the
  // gesture's owner, not a stale picture, across that one local transition.
  const intent = commit?.fit ?? input
  const source =
    live ??
    (commit?.fit && handoff
      ? {
          ...handoff,
          requestId: commit.fit.requestId,
          sourceSha256: commit.fit.sourceSha256,
          photoId: commit.photoId,
          revision: commit.baseRevision,
        }
      : undefined)
  const key =
    source &&
    JSON.stringify([
      source.requestId,
      source.photoId,
      source.sourceSha256,
      source.revision,
      source.viewport.width,
      source.viewport.height,
      source.dpr,
      source.target,
    ])
  const serial =
    source &&
    intent &&
    intent.requestId === source.requestId &&
    intent.sourceSha256 === source.sourceSha256 &&
    intent.revision === source.revision &&
    intent.generation === source.target.generation &&
    intent.dpr === source.dpr &&
    intent.viewport.width === source.viewport.width &&
    intent.viewport.height === source.viewport.height
      ? intent.serial
      : undefined
  const desired = commit?.parameters ?? gesture
  const exposureEv = desired?.exposureEv
  const whiteBalance = desired?.whiteBalance
  const wbKey = JSON.stringify(whiteBalance)
  const active = !!key && !!desired && !!serial && failed !== key
  const finalSerial = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    finalSerial.current = commit ? serial : undefined
  }, [commit, serial])
  useLayoutEffect(() => {
    if (!active || !source || !first.current || !second.current) return
    const surfaces = [first.current, second.current]
    const contexts: GPUCanvasContext[] = []
    let staging = 0
    void window.irodori.fitGesture(source.requestId, true).catch(() => undefined)
    let retired = false
    let next: FitEdit | undefined
    let work: Promise<void> | undefined
    let release: ReturnType<typeof editedViewOwners.register> | undefined
    let off: (() => void) | undefined
    const fail = () => {
      next = undefined
      if (!retired) setFailed(key)
      retired = true
    }
    const run = async () => {
      const backing = fitBacking(source)
      if (!backing) return fail()
      const { width, height } = backing
      const bytes = width * height * 8
      const device = await hdrDevice()
      const blit = await presentationBlit(device)
      if (retired) return
      if (!release) {
        const policy = await window.irodori.getResourcePolicy(null)
        if (retired) return
        const used = liveRendererImageBytes()
        const vramBytes = fitCanvasGpuBytes(bytes)
        if (
          used.ramBytes + 4 * bytes > policy.ram.effectiveBytes ||
          used.vramBytes + vramBytes > policy.vram.effectiveBytes
        )
          return fail()
        release = editedViewOwners.register(() => ({ ramBytes: 4 * bytes, vramBytes }))
        off = observeHdrDeviceLoss(device, fail)
      }
      while (next && !retired) {
        const edit = next
        next = undefined
        const offer = await window.irodori.editFit(source.requestId, edit)
        if (retired) return
        // A late intermediate response must not overwrite the last
        // visible draft while its replacement is waiting for the worker.
        if (finalSerial.current !== undefined && edit.serial !== finalSerial.current) continue
        // A commit can reject the older conversion while its exact final
        // value is still in our single pending slot.
        if (!offer && next) continue
        if (
          !offer ||
          !offer.histogram ||
          !matchingFit(offer, source, window.devicePixelRatio || 1) ||
          offer.edit?.serial !== edit.serial ||
          offer.edit.revision !== edit.revision ||
          offer.edit.exposureEv !== edit.exposureEv ||
          JSON.stringify(offer.edit.whiteBalance) !== JSON.stringify(edit.whiteBalance)
        )
          return fail()
        // A queue fence can outlive pointer-up. Never let a submission
        // mutate the displayed canvas until its graph can be published too.
        if (!contexts[staging]) {
          const surface = surfaces[staging]
          surface.width = width
          surface.height = height
          const acquired = surface.getContext('webgpu')
          if (!acquired) return fail()
          contexts[staging] = acquired
          configureHdrCanvas(acquired, device, source.target)
        }
        const texture = device.createTexture({
          size: [width, height],
          format: 'rgba16float',
          usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
        })
        try {
          device.queue.writeTexture({ texture }, offer.pixels, { bytesPerRow: width * 8 }, [
            width,
            height,
          ])
          const encoder = device.createCommandEncoder()
          const pass = encoder.beginRenderPass({
            colorAttachments: [
              {
                view: contexts[staging].getCurrentTexture().createView(),
                loadOp: 'clear',
                storeOp: 'store',
              },
            ],
          })
          pass.setPipeline(blit)
          pass.setBindGroup(
            0,
            device.createBindGroup({
              layout: blit.getBindGroupLayout(0),
              entries: [{ binding: 0, resource: texture.createView() }],
            }),
          )
          pass.draw(3)
          pass.end()
          device.queue.submit([encoder.finish()])
          await device.queue.onSubmittedWorkDone()
          if (retired || !matchingFit(offer, source, window.devicePixelRatio || 1)) return
          if (finalSerial.current !== undefined && edit.serial !== finalSerial.current) continue
          // Commit visibility and the histogram layout effects before the
          // next queued conversion can reuse the previous front buffer.
          flushSync(() =>
            setPaint({
              slot: staging,
              source,
              edit,
              histogram: offer.histogram,
              sha256: offer.sha256,
            }),
          )
          staging = 1 - staging
        } finally {
          texture.destroy()
        }
      }
    }
    const drain = () => {
      if (work || retired || !next) return
      work = run()
        .catch(fail)
        .finally(() => {
          work = undefined
          drain()
        })
    }
    submit.current = (edit) => {
      next = edit
      drain()
    }
    return () => {
      retired = true
      void window.irodori.fitGesture(source.requestId, false).catch(() => undefined)
      submit.current = undefined
      off?.()
      for (const context of contexts) context.unconfigure()
      release?.retire(work ?? Promise.resolve())
      setPaint(undefined)
    }
    // The full validated selection identity, not React object churn, owns this queue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active])
  useLayoutEffect(() => {
    if (active && source && serial && exposureEv !== undefined)
      submit.current?.({
        serial,
        revision: source.revision,
        exposureEv,
        whiteBalance,
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active, serial, exposureEv, wbKey])
  const shown =
    active &&
    paint &&
    paint.source.requestId === source?.requestId &&
    paint.source.photoId === source.photoId &&
    paint.source.sourceSha256 === source.sourceSha256 &&
    paint.source.revision === source.revision &&
    sameFitDisplay(paint.source, source) &&
    // Keep an already painted draft during release, never an intermediate
    // reply arriving after release. Only the exact final serial can replace it.
    (!commit ||
      (serial !== undefined && paint.edit.serial < serial) ||
      (paint.edit.serial === serial &&
        paint.edit.exposureEv === exposureEv &&
        JSON.stringify(paint.edit.whiteBalance) === wbKey))
      ? paint
      : undefined
  return { canvases: [first, second], shown, available: !!live && failed !== key }
}
