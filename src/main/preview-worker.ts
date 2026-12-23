import { write } from 'node:fs'
import { promisify } from 'node:util'
import { PreviewEngine } from './preview-engine'
import { isFirstSurfaceInterruption, RawGpuRenderer } from './gpu/raw-renderer'
import {
  publishInteractiveFit,
  renderDetailFit,
  renderMaskFit,
  redisplayFit,
  releaseFit,
  enableFitRedisplay,
} from './gpu/interactive-fit'
import { prepareSavedFit, scanHdr, sampleHdrPixel } from './processing/hdr-processing'
import { scanSdrDiagnostics } from './processing/sdr-diagnostics'
import { sampleNeutralWhiteBalance } from './processing/white-balance-picker'
import { sampleCurveTone } from './processing/curve-tone'
import { prepareCropWorkingAsset } from './processing/crop-preparation'
import { prepareCropPreview } from './processing/crop-preview'
import {
  prepareDetailWorkingAsset,
  type DetailPreparationResult,
} from './processing/detail-preparation'
import { prepareDetailPreview } from './processing/detail-preview'
import {
  DepthParentIntegrityError,
  isPreviewCancellation,
  type FullPreviewResult,
  type PreviewWorkerRequest,
  type PreviewWorkerResponse,
} from './preview-types'
import { NativeRawSourceClient } from './native-raw-source'
import { decodeOutputProof } from './export/proof-decode'
import {
  prepareMaskStack,
  rasterProofSpare,
  retainedMaskBytes,
  type MaskPreviewScratch,
  type MaskStackPreparationResult,
} from './processing/mask-stack-preparation'

function send(message: PreviewWorkerResponse) {
  if (!process.connected) return
  if ('jobId' in message && message.jobId) {
    process.send?.(message, (error) => {
      if (error) void close()
    })
  } else process.send?.(message)
}

async function offerFit(
  output: string,
  render: (ready: (lease: string) => Promise<void>) => ReturnType<typeof renderDetailFit>,
  signal: AbortSignal,
  jobId?: string,
) {
  signal.throwIfAborted()
  let retained = false
  const result = await render(async (lease) => {
    signal.throwIfAborted()
    retained = true
    send({
      type: 'first-surface',
      jobId,
      progress: { status: 'fit-source', lease, editable: true },
    })
  })
  if (result)
    await publishInteractiveFit(
      output,
      result,
      async (progress) => {
        retained = progress.status === 'interactive-fit' && !!progress.lease
        send({ type: 'first-surface', jobId, progress })
      },
      signal,
    )
  return retained
}

const gpu = new RawGpuRenderer()
enableFitRedisplay()
const engine = new PreviewEngine(undefined, undefined, gpu)
let maskScratch: (MaskPreviewScratch & { sourceKey: string }) | undefined
function releaseMaskScratch() {
  if (!maskScratch) return
  maskScratch = undefined
  if (!closing) send({ type: 'mask-scratch', ramBytes: 0 })
}
const nativeRaw = new NativeRawSourceClient((message) => {
  if (!process.connected || !process.send) throw new Error('Preview parent disconnected.')
  process.send(message, (error) => {
    if (error) nativeRaw.close()
  })
})
let closing = false
const writePipe = promisify(write)
async function writeFit(pixels: Uint8Array) {
  // The inherited descriptor is blocking. Lend the immutable plane to
  // libuv rather than servicing socket backpressure on the same thread
  // that is decoding, hashing and submitting native preview work.
  let offset = 0
  while (offset < pixels.byteLength) {
    const { bytesWritten } = await writePipe(4, pixels, offset, pixels.byteLength - offset, null)
    if (!bytesWritten) throw new Error('Incomplete edit frame transfer.')
    offset += bytesWritten
  }
}
let detailWork:
  | {
      jobId?: string
      controller: AbortController
      pending: Promise<
        DetailPreparationResult | FullPreviewResult | MaskStackPreparationResult | void
      >
    }
  | undefined
async function close() {
  if (closing) return
  closing = true
  await releaseFit()
  const ownedDetail = detailWork
  if (ownedDetail) {
    ownedDetail.controller.abort()
    await ownedDetail.pending.catch(() => undefined)
  }
  releaseMaskScratch()
  nativeRaw.close()
  await engine.close()
  process.exit(0)
}
process.on('disconnect', () => {
  void close()
})
process.on('SIGTERM', () => {
  void close()
})
process.on('message', async (data: PreviewWorkerRequest, handle) => {
  if (data.type === 'release-fit') {
    await releaseFit(data.lease)
    if (!closing) send({ type: 'released-fit', lease: data.lease })
    return
  }
  if (data.type === 'retarget-fit') {
    const progress = await redisplayFit(data.lease, data.fit, data.output).catch(() => undefined)
    if (progress?.status === 'interactive-fit' && progress.pixels) {
      const { pixels } = progress
      try {
        await writeFit(pixels)
        if (!closing)
          send({
            type: 'retargeted-fit',
            id: data.id,
            progress: { ...progress, pixels: { byteLength: pixels.byteLength } },
          })
      } catch {
        // Never feed an incomplete plane to a subsequent conversion.
        await close()
      }
      return
    }
    if (!closing) send({ type: 'retargeted-fit', id: data.id, progress })
    return
  }
  if (data.type === 'cancel-mask-stack' || data.type === 'cancel-saved-fit') {
    // A result may already be in flight. Only the original job sends a terminal response.
    if (data.jobId && detailWork?.jobId === data.jobId) detailWork.controller.abort()
    return
  }
  if (data.type === 'close') {
    await close()
    return
  }
  // The raster proof immediately following a Texture job consumes this
  // same stack. Keep just the field, charging it to the proof's own frozen
  // admission. Other jobs and other parents still drop all scratch.
  let proof = data.type === 'prepared-full' ? data.frame?.preparedMaskStack : undefined
  let spare = 0
  if (proof && maskScratch?.field && data.type === 'prepared-full' && data.options?.adjustments) {
    try {
      if (maskScratch.sourceKey === proof.stack.parent.identity && proof.stack.domain === 'raster')
        spare = rasterProofSpare(
          proof.stack.parent.asset,
          data.options.adjustments,
          proof.admission,
        )
    } catch {
      // This is a retention decision only. A malformed request must still
      // take the ordinary worker validation and terminal-error path below.
    }
  }
  if (proof && maskScratch?.field && spare >= maskScratch.field.data.byteLength) {
    maskScratch = {
      sourceKey: maskScratch.sourceKey,
      parent: maskScratch.parent,
      field: maskScratch.field,
    }
    const ramBytes = retainedMaskBytes(maskScratch)
    const { admission } = proof
    proof = {
      ...proof,
      admission: {
        ...admission,
        reservation: {
          ...admission.reservation,
          ramBytes: admission.reservation.ramBytes + ramBytes,
        },
      },
    }
    send({ type: 'mask-scratch', ramBytes })
  } else if (data.type !== 'mask-stack-working') releaseMaskScratch()
  if (
    data.type === 'raw-source-stream' ||
    data.type === 'raw-source-exit' ||
    data.type === 'raw-source-declined'
  ) {
    try {
      nativeRaw.accept(data, handle)
    } catch (error) {
      send({ type: 'error', error: String(error) })
    }
    return
  }
  if (data.type === 'release') {
    engine.releaseFrame()
    return
  }
  try {
    if (data.type === 'saved-fit') {
      if (closing || detailWork || !data.jobId || !data.nativeRaw || !data.options)
        throw new Error('Missing saved Fit preparation.')
      engine.releaseFrame()
      const { jobId } = data
      const controller = new AbortController()
      const pending = prepareSavedFit(
        data.path,
        data.output,
        data.options,
        gpu,
        async (progress) => send({ type: 'first-surface', jobId, progress }),
        () => nativeRaw.prepare(data.nativeRaw),
        data.nativeRaw,
        controller.signal,
      )
      const owned = { controller, pending, jobId }
      detailWork = owned
      try {
        await pending
        if (!closing) send({ type: 'result', jobId, result: { savedFitComplete: true } })
      } catch (error) {
        if (closing) return
        const cause = isFirstSurfaceInterruption(error) ? error.cause : error
        if (gpu.failure || !isPreviewCancellation(controller.signal, cause)) throw error
        send({ type: 'saved-fit-cancelled', jobId })
      } finally {
        if (detailWork === owned) detailWork = undefined
      }
      return
    }
    if (data.type === 'output-proof') {
      if (closing || !data.frame?.outputProof)
        throw new Error('Missing output preview decode request.')
      const result = await decodeOutputProof(data.path, data.output, data.frame.outputProof)
      if (!closing) send({ type: 'result', result })
      return
    }
    if (data.type === 'prepared-full') {
      if (closing || detailWork) throw new Error('The prepared worker is unavailable or busy.')
      if (!data.options || !data.frame?.preparedBackend)
        throw new Error('Missing prepared preview request.')
      const controller = new AbortController(),
        pending = engine.renderPreparedFull(
          data.output,
          data.options,
          data.frame.preparedBackend,
          proof,
          controller.signal,
        ),
        owned = { controller, pending }
      detailWork = owned
      try {
        const result = await pending
        if (!closing) send({ type: 'result', result })
      } finally {
        if (detailWork === owned) detailWork = undefined
      }
      return
    }
    if (data.type === 'detail-preview') {
      if (closing || detailWork) throw new Error('The detail worker is unavailable or busy.')
      if (!data.frame?.detailPreview) throw new Error('Missing detail preview request.')
      engine.releaseFrame()
      const job = data.frame.detailPreview
      const controller = new AbortController(),
        pending = (async () => {
          if (job.options.interactiveFit)
            await offerFit(
              data.output,
              (ready) => renderDetailFit(gpu, job, controller.signal, ready),
              controller.signal,
            )
          return prepareDetailPreview(data.output, job, controller.signal, (options, backend) =>
            engine.renderPreparedFull(data.output, options, backend),
          )
        })(),
        owned = { controller, pending }
      detailWork = owned
      try {
        const result = await pending
        if (!closing) send({ type: 'result', result })
      } finally {
        if (detailWork === owned) detailWork = undefined
      }
      return
    }
    if (data.type === 'mask-stack-working') {
      if (closing || detailWork) throw new Error('The Texture worker is unavailable or busy.')
      if (!data.jobId || !data.frame?.maskStack)
        throw new Error('Missing Texture preparation request.')
      engine.releaseFrame()
      const job = data.frame.maskStack
      if (maskScratch?.sourceKey !== job.parent.identity) releaseMaskScratch()
      const scratch = (maskScratch ??= { sourceKey: job.parent.identity })
      const controller = new AbortController()
      const prepare = async (): Promise<MaskStackPreparationResult> => {
        if (job.interactiveFit?.fitOnly) {
          const reservation = job.admission.reservation
          await offerFit(
            data.output,
            (ready) =>
              renderMaskFit(
                gpu,
                job,
                undefined,
                {
                  policy: job.admission.policy,
                  reservation: {
                    ...reservation,
                    ramBytes: reservation.ramBytes + retainedMaskBytes(scratch),
                  },
                },
                controller.signal,
                scratch.fit,
                true,
                ready,
              ),
            controller.signal,
            data.jobId,
          )
          return { skipped: true, textureJobs: 0 }
        }
        return prepareMaskStack(
          data.output,
          job,
          controller.signal,
          scratch,
          (readParent, admission, session, retainDisplay) =>
            offerFit(
              data.output,
              (ready) =>
                renderMaskFit(
                  gpu,
                  job,
                  readParent,
                  admission,
                  controller.signal,
                  session,
                  retainDisplay,
                  ready,
                ),
              controller.signal,
              data.jobId,
            ),
          () => gpu.mergeDevice(),
        )
      }
      const pending = prepare().finally(() => {
          if (!closing) send({ type: 'mask-scratch', ramBytes: retainedMaskBytes(scratch) })
        }),
        owned = { controller, pending, jobId: data.jobId }
      detailWork = owned
      try {
        const result = await pending
        if (!closing) send({ type: 'result', jobId: data.jobId, result })
      } catch (error) {
        if (closing) return
        // The shared display pass wraps its caller's cancellation, unlike
        // the native path. Only that exact reason permits worker reuse.
        const cause = isFirstSurfaceInterruption(error) ? error.cause : error
        if (!isPreviewCancellation(controller.signal, cause)) throw error
        send({ type: 'mask-stack-cancelled', jobId: data.jobId })
      } finally {
        if (detailWork === owned) detailWork = undefined
      }
      return
    }
    if (data.type === 'detail-working') {
      if (closing || detailWork) throw new Error('The detail worker is unavailable or busy.')
      if (!data.frame?.detail) throw new Error('Missing detail preparation request.')
      engine.releaseFrame()
      const controller = new AbortController(),
        pending = prepareDetailWorkingAsset(
          data.path,
          data.frame.detail,
          data.output,
          controller.signal,
        ),
        owned = { controller, pending }
      detailWork = owned
      try {
        const result = await pending
        if (!closing) send({ type: 'result', result })
      } finally {
        if (detailWork === owned) detailWork = undefined
      }
      return
    }
    if (data.type === 'crop-preview') {
      if (!data.frame?.cropPreview) throw new Error('Missing crop preview request.')
      engine.releaseFrame()
      if (closing || detailWork) throw new Error('The crop preview worker is unavailable or busy.')
      const controller = new AbortController()
      const pending = prepareCropPreview(
        data.output,
        data.frame.cropPreview,
        controller.signal,
        (options) => engine.renderPreparedFull(data.output, options),
      )
      const owner = { controller, pending }
      detailWork = owner
      try {
        const result = await pending
        if (!closing) send({ type: 'result', result })
      } finally {
        if (detailWork === owner) detailWork = undefined
      }
      return
    }
    if (data.type === 'crop-working') {
      if (!data.frame?.crop) throw new Error('Missing crop preparation request.')
      engine.releaseFrame()
      const result = await prepareCropWorkingAsset(
        data.path,
        data.frame.crop,
        data.output,
        new AbortController().signal,
      )
      send({ type: 'result', result })
      return
    }
    if (data.type === 'statistics' && data.frame?.sdrDiagnostics) {
      const { mask, ...statistics } = await scanSdrDiagnostics(
        data.path,
        data.frame,
        data.frame.sdrDiagnostics,
      )
      send({
        type: 'result',
        result: { ...statistics, mask: Buffer.from(mask).toString('base64') },
      })
      return
    }
    const result =
      data.type === 'curve-tone'
        ? await sampleCurveTone(data.path, data.frame!.curveTone!)
        : data.type === 'warmup'
          ? await engine.prewarmHdr(data.kernel ?? 'linear64')
          : data.type === 'white-balance-sample'
            ? await sampleNeutralWhiteBalance(data.path, data.frame!.whiteBalance!)
            : data.type === 'pixel'
              ? await sampleHdrPixel(data.path, data.pixel!)
              : data.type === 'statistics'
                ? data.frame?.hdr
                  ? await scanHdr(data.path, data.frame.hdr)
                  : await engine.statistics(data.path, data.frame!)
                : data.type === 'thumbnail' || data.type === 'thumbnail-fallback'
                  ? await engine.thumbnail(
                      data.path,
                      data.output,
                      data.type === 'thumbnail-fallback',
                    )
                  : data.type === 'capture-metadata' || data.type === 'capture-metadata-session'
                    ? await engine.inspectCapture(
                        data.path,
                        data.type === 'capture-metadata-session',
                      )
                    : data.type === 'metadata'
                      ? await engine.inspect(data.path)
                      : data.type === 'full'
                        ? await engine.renderFull(
                            data.path,
                            data.output,
                            (stage) => send({ type: 'stage', stage }),
                            data.options,
                            async (progress) => send({ type: 'first-surface', progress }),
                            data.nativeRaw ? () => nativeRaw.prepare(data.nativeRaw!) : undefined,
                            data.nativeRaw,
                          )
                        : await engine.process(
                            data.path,
                            data.output,
                            data.importMode,
                            data.importSeed,
                          )
    send({ type: 'result', result })
  } catch (error) {
    send({
      type: 'error',
      jobId:
        data.type === 'mask-stack-working' || data.type === 'saved-fit' ? data.jobId : undefined,
      damagedDepthParent: error instanceof DepthParentIntegrityError ? error.parentKey : undefined,
      missingDepthParent: error instanceof DepthParentIntegrityError && error.missing,
      error: error instanceof Error ? error.message : String(error),
    })
  }
})
