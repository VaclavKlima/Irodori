import { useLayoutEffect, useRef, useState } from 'react'
import type { AdjustmentParameters } from '../../../shared/adjustments'
import {
  fitBacking,
  type FitEdit,
  type FitViewport,
  type InteractiveFit,
} from '../../../shared/edited-view'
import type { EditGestureCommit } from '../preview/edit-gesture'
import { matchingFit } from '../preview/fit-lookup'
import { configureHdrCanvas, hdrDevice, observeHdrDeviceLoss } from '../preview/hdr-device'
import { presentationBlit } from '../preview/hdr-pipelines'
import { editedViewOwners, liveRendererImageBytes } from '../preview/hdr-preview-resources'

interface Source extends FitViewport {
  requestId: string
  photoId: string
  sourceSha256: string
  revision: number
}
interface Painted {
  source: Source
  edit: FitEdit
  histogram: InteractiveFit['histogram']
}

function sameView(a: FitViewport, b: FitViewport) {
  return (
    a.target.generation === b.target.generation &&
    a.viewport.width === b.viewport.width &&
    a.viewport.height === b.viewport.height &&
    a.dpr === b.dpr
  )
}

/** One replaceable edit behind one GPU-complete frame. A distinct surface
 * leaves the accepted Fit untouched for Escape and can never be persisted. */
export function useFitEdit(
  live: Source | undefined,
  gesture: AdjustmentParameters | undefined,
  commit: EditGestureCommit | null | undefined,
  handoff: FitViewport | undefined,
) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const submit = useRef<((edit: FitEdit) => void) | undefined>(undefined)
  const sequence = useRef(0)
  const [paint, setPaint] = useState<Painted>()
  const [failed, setFailed] = useState<string>()
  // The write may finish before even the first GPU response. Preserve the
  // gesture's owner, not a stale picture, across that one local transition.
  const [origin, setOrigin] = useState<Source>()
  const committing =
    !!origin &&
    !!handoff &&
    sameView(origin, handoff) &&
    commit?.baseRevision === origin.revision &&
    commit.photoId === origin.photoId &&
    (!live || live.requestId === origin.requestId)
  if (gesture && live) {
    if (!origin || origin.requestId !== live.requestId || !sameView(origin, live)) setOrigin(live)
  } else if (origin && !committing) setOrigin(undefined)
  const source = live ?? (committing ? origin : undefined)
  const key =
    source &&
    JSON.stringify([
      source.requestId,
      source.revision,
      source.viewport.width,
      source.viewport.height,
      source.dpr,
      source.target.generation,
    ])
  const desired = committing ? commit.parameters : gesture
  const exposureEv = desired?.exposureEv
  const whiteBalance = desired?.whiteBalance
  const wbKey = JSON.stringify(whiteBalance)
  const active = !!key && !!desired && failed !== key
  useLayoutEffect(() => {
    const surface = canvas.current
    if (!active || !source || !surface) return
    let retired = false
    let next: FitEdit | undefined
    let work: Promise<void> | undefined
    let context: GPUCanvasContext | null = null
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
      const policy = await window.irodori.getResourcePolicy(null)
      if (retired) return
      if (!release) {
        const used = liveRendererImageBytes()
        if (
          used.ramBytes + 4 * bytes > policy.ram.effectiveBytes ||
          used.vramBytes + 3 * bytes > policy.vram.effectiveBytes
        )
          return fail()
        release = editedViewOwners.register(() => ({ ramBytes: 4 * bytes, vramBytes: 3 * bytes }))
        off = observeHdrDeviceLoss(device, fail)
      }
      while (next && !retired) {
        const edit = next
        next = undefined
        const offer = await window.irodori.editFit(source.requestId, edit)
        if (retired) return
        // A commit can reject the older conversion while its exact final
        // value is still in our single pending slot.
        if (!offer && next) continue
        if (
          !offer ||
          !offer.histogram ||
          !matchingFit(offer, source, window.devicePixelRatio || 1) ||
          offer.edit?.serial !== edit.serial ||
          offer.edit.exposureEv !== edit.exposureEv ||
          JSON.stringify(offer.edit.whiteBalance) !== JSON.stringify(edit.whiteBalance)
        )
          return fail()
        if (!context) {
          surface.width = width
          surface.height = height
          context = surface.getContext('webgpu')
          if (!context) return fail()
          configureHdrCanvas(context, device, source.target)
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
                view: context.getCurrentTexture().createView(),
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
          if (!retired && source.dpr === window.devicePixelRatio)
            setPaint({ source, edit, histogram: offer.histogram })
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
      submit.current = undefined
      off?.()
      context?.unconfigure()
      release?.retire(work ?? Promise.resolve())
      setPaint(undefined)
    }
    // The full validated selection identity, not React object churn, owns this queue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active])
  useLayoutEffect(() => {
    if (active && source && exposureEv !== undefined)
      submit.current?.({
        serial: ++sequence.current,
        revision: source.revision,
        exposureEv,
        whiteBalance,
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active, exposureEv, wbKey])
  const shown =
    active &&
    paint &&
    paint.source.requestId === source?.requestId &&
    sameView(paint.source, source) &&
    (!commit ||
      (committing &&
        paint.edit.exposureEv === exposureEv &&
        JSON.stringify(paint.edit.whiteBalance) === wbKey))
      ? paint
      : undefined
  return { canvas, shown, available: !!live && failed !== key }
}
