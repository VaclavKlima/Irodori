import { useEffect, useMemo, useRef, useState } from 'react'
import {
  sameAdjustments,
  type AdjustmentParameters,
  type WorkingFrame,
} from '../../../shared/adjustments'
import type { EditState } from '../../../shared/edits'
import { hasLocalMasks } from '../../../shared/masks-gpu'
import { SDR_TARGET, type DisplayTarget } from '../../../shared/hdr'
import type { HdrAnalysisDomain, HdrStatistics } from '../../../shared/hdr-statistics'
import { preparedToneCurves } from '../../../shared/tone-curves'
import { NATIVE_HDR_MASK_VERSION } from '../../../shared/native-hdr-mask'
import type { PreparedHdrSourceRef } from '../../../shared/prepared-source'
import { confirmedAdjustments } from '../preview/confirmed-adjustments'
import { observeHdrSample, reuseHdrContent } from '../preview/hdr-sample'
import {
  NativeMaskRelay,
  type NativeMaskDraft,
  type ReserveNativeMask,
} from '../preview/native-mask-relay'
import type { ClippingMask } from './usePreviewAnalysis'
export interface NativeMaskContext {
  readonly confirmed: EditState | null
  readonly comparison: 'before' | 'after'
  readonly comparisonOf?: PreparedHdrSourceRef
  readonly presentationSerial: number
  readonly reserve: ReserveNativeMask
}
export function useHdrAnalysis(
  frame: WorkingFrame | null,
  parameters: AdjustmentParameters,
  target: DisplayTarget,
  domain: HdrAnalysisDomain,
  masks: boolean,
  statistics: (result?: HdrStatistics) => void,
  mask: (result?: ClippingMask) => void,
  gesturing = false,
  sampleStatistics = true,
  activity?: () => () => void,
  nativeContext?: NativeMaskContext,
) {
  const masked = hasLocalMasks(parameters)
  const curvesUnsupported = !preparedToneCurves(parameters.curves).identity
  const [failure, setFailure] = useState<{
    identity: string
    message: string
    kind: 'statistics' | 'mask'
  }>()
  const [backend, setBackend] = useState<'native' | 'unavailable'>()
  const releaseActivity = useRef<(() => void) | undefined>(undefined)
  const [unavailable, setUnavailable] = useState<{
    frame: WorkingFrame
    message: string
    kind: 'statistics' | 'mask'
  }>()
  const worker = useRef<Worker | null>(null),
    relay = useRef<NativeMaskRelay | undefined>(undefined),
    generation = useRef(0),
    requestIdentity = useRef(''),
    sessionId = useRef(crypto.randomUUID())
  // The presenter computes the normal content graph. Only serialize a
  // worker request when statistics or supported clipping actually need it.
  const needsParameters = !!frame?.hdr && (sampleStatistics || (masks && !curvesUnsupported))
  const key = useMemo(
    () => (needsParameters ? JSON.stringify(parameters) : ''),
    [needsParameters, parameters],
  )
  // Display reports carry changing timings. Analysis depends on actual pixel
  // fields, so those reports cannot restart an identical full-mask job.
  const selectedTarget = useMemo<DisplayTarget>(
    () =>
      domain === 'working-hdr'
        ? SDR_TARGET
        : {
            generation: target.generation,
            requested: target.requested,
            mode: target.mode,
            colorSpace: target.colorSpace,
            peak: target.peak,
            headroom: target.headroom,
            outputVersion: target.outputVersion,
            physicalOutputVerified: false,
            reason: 'Current HDR analysis pixel target.',
          },
    [
      domain,
      target.generation,
      target.requested,
      target.mode,
      target.colorSpace,
      target.peak,
      target.headroom,
      target.outputVersion,
    ],
  )
  const confirmed = nativeContext?.confirmed
  const reserveNativeMask = nativeContext?.reserve
  const comparison = nativeContext?.comparison
  const comparisonOf = nativeContext?.comparisonOf
  const sourcePhotoId = frame?.sourceRef?.photoId
  const confirmedGeometry = parameters.maskGeometry
  // Encoded generated masks must not be cloned again for view-only renders.
  const acceptedParameters = useMemo(
    () =>
      confirmedAdjustments(
        confirmed ?? null,
        sourcePhotoId,
        sourcePhotoId ? { photoId: sourcePhotoId, maskGeometry: confirmedGeometry } : undefined,
      ),
    [confirmed, sourcePhotoId, confirmedGeometry],
  )
  const nativeEligible = !!(
    frame?.sourceRef &&
    frame.hdr &&
    confirmed &&
    confirmed.photoId === frame.sourceRef.photoId &&
    frame.sourceRef.workingSha256 === frame.hdr.sha256 &&
    (nativeContext?.comparison === 'before' ||
      (!!acceptedParameters && sameAdjustments(acceptedParameters, parameters)))
  )
  const presentationSerial = nativeContext?.presentationSerial
  const identity = useMemo(
    () =>
      JSON.stringify([
        frame?.identity,
        selectedTarget.generation,
        selectedTarget.requested,
        selectedTarget.mode,
        selectedTarget.colorSpace,
        selectedTarget.peak,
        selectedTarget.headroom,
        selectedTarget.outputVersion,
        domain,
        masks,
        backend === 'native'
          ? [nativeEligible, confirmed?.revision, comparison, comparisonOf, presentationSerial]
          : null,
      ]) +
      '\n' +
      key,
    [
      frame?.identity,
      key,
      selectedTarget,
      domain,
      masks,
      backend,
      nativeEligible,
      confirmed?.revision,
      comparison,
      comparisonOf,
      presentationSerial,
    ],
  )
  useEffect(() => {
    let current = true
    void window.irodori.getHdrMaskBackend().then(
      (value) => {
        if (current) setBackend(value)
      },
      (error) => {
        if (current)
          setFailure({
            identity: requestIdentity.current,
            message: String(error),
            kind: 'statistics',
          })
      },
    )
    return () => {
      current = false
    }
  }, [])
  useEffect(() => {
    if (masked && sampleStatistics) statistics(undefined)
    // With no consumer, don't spin up a worker and post the source sample
    // only to immediately cancel it on every global control update.
    if (!frame?.hdr || !backend || !needsParameters) return
    const instance = new Worker(new URL('../preview/hdr-analysis-worker.ts', import.meta.url), {
      type: 'module',
    })
    let closing = false,
      failed = false
    const operationGeneration = generation
    const ownedRelay =
      backend === 'native' && reserveNativeMask
        ? new NativeMaskRelay(instance, window.irodori, frame, reserveNativeMask)
        : undefined
    const unsubscribe = observeHdrSample(frame.hdr.sha256, (sample, draftSample) =>
      instance.postMessage({ sample, draftSample }),
    )
    worker.current = instance
    relay.current = ownedRelay
    instance.postMessage({ asset: frame.hdr })
    instance.onmessage = ({ data }) => {
      if (data.nativeStart) {
        ownedRelay?.start(data.nativeStart as NativeMaskDraft)
        return
      }
      if (data.nativeCancel) {
        ownedRelay?.cancel(data.nativeCancel.generation)
        return
      }
      if (data.nativeDrained) {
        void ownedRelay?.drained(data.nativeDrained.generation)
        return
      }
      if (closing || failed) return
      if (data.generation !== generation.current) return
      if (data.done || data.error) {
        releaseActivity.current?.()
        releaseActivity.current = undefined
        setUnavailable(undefined)
      }
      if (data.error || data.maskError)
        setFailure({
          identity: requestIdentity.current,
          message: data.error ?? data.maskError,
          kind: data.maskError || data.errorKind === 'mask' ? 'mask' : 'statistics',
        })
      if (data.statistics && sampleStatistics) {
        setFailure(undefined)
        statistics(
          domain === 'content-hdr'
            ? reuseHdrContent(frame.hdr!.sha256, data.parameters, data.statistics)
            : data.statistics,
        )
      }
      if (data.mask) mask(data.mask)
    }
    instance.onerror = (event) => {
      failed = true
      const kind = sampleStatistics ? ('statistics' as const) : ('mask' as const)
      if (worker.current === instance) worker.current = null
      if (!closing) {
        setUnavailable({ frame, message: event.message, kind })
        setFailure({ identity: requestIdentity.current, message: event.message, kind })
      }
      // Keep the receiver responsive until it actually reports hash/reducer
      // drain. Termination is not evidence that an underlying digest finished.
      void (ownedRelay?.workerFailed() ?? Promise.resolve()).finally(() => {
        instance.terminate()
        if (!closing) {
          releaseActivity.current?.()
          releaseActivity.current = undefined
        }
      })
    }
    return () => {
      closing = true
      unsubscribe()
      const release = releaseActivity.current
      releaseActivity.current = undefined
      if (worker.current === instance) worker.current = null
      if (relay.current === ownedRelay) relay.current = undefined
      instance.postMessage({ cancel: { generation: ++operationGeneration.current } })
      // The presenter already retains the same receiver-drain promise before
      // IPC starts. Keep this worker alive until its real hash/reducer finishes.
      void (ownedRelay?.close() ?? Promise.resolve()).finally(() => {
        instance.terminate()
        release?.()
      })
    }
  }, [
    frame,
    statistics,
    mask,
    sampleStatistics,
    domain,
    backend,
    reserveNativeMask,
    masked,
    needsParameters,
  ])
  useEffect(() => {
    if (!frame?.hdr || !backend) return
    if (!key) {
      mask(undefined)
      return
    }
    if (!worker.current) return
    const current = ++generation.current
    requestIdentity.current = identity
    mask(undefined)
    releaseActivity.current ??= activity?.()
    const nativeMask: NativeMaskDraft | undefined =
      backend === 'native' && nativeEligible && frame.sourceRef && confirmed
        ? {
            version: NATIVE_HDR_MASK_VERSION,
            requestId: crypto.randomUUID(),
            sessionId: sessionId.current,
            source: frame.sourceRef,
            ...(comparisonOf ? { comparisonOf } : {}),
            generation: current,
            expectedSettingsRevision: confirmed.revision,
            comparison: comparison!,
            parameters: JSON.parse(key),
            target: selectedTarget,
            domain,
          }
        : undefined
    worker.current?.postMessage({
      request: {
        parameters: JSON.parse(key),
        target: selectedTarget,
        domain,
        // Supported Linux never falls through to the slow JS full scan while
        // history confirmation or presenter admission is unavailable.
        masks:
          masks && !curvesUnsupported && (backend !== 'native' || (!!nativeMask && !gesturing)),
        nativeMask,
        generation: current,
        sampleCount: gesturing ? 8192 : 65536,
        sampleStatistics: sampleStatistics && !masked,
      },
    })
  }, [
    frame,
    key,
    selectedTarget,
    domain,
    masks,
    mask,
    statistics,
    gesturing,
    sampleStatistics,
    identity,
    activity,
    backend,
    nativeEligible,
    confirmed,
    comparison,
    comparisonOf,
    masked,
    curvesUnsupported,
  ])
  const workerFailure = unavailable?.frame === frame ? unavailable : undefined
  const currentFailure =
    workerFailure ?? (frame?.hdr && failure?.identity === identity ? failure : undefined)
  return {
    statisticsError:
      masked && sampleStatistics
        ? 'Sampled HDR statistics with local masks require GPU analysis.'
        : !masked && currentFailure?.kind === 'statistics'
          ? currentFailure.message
          : undefined,
    maskError:
      masks && curvesUnsupported
        ? 'Clipping overlays with active curves require a qualified GPU mask path. The photograph and histogram remain available.'
        : masks && currentFailure?.kind === 'mask'
          ? currentFailure.message
          : undefined,
  }
}
