import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AdjustmentParameters } from '../../../shared/adjustments'
import { maskEdgePixelIdentity } from '../../../shared/mask-edges'
import { maskCoverageNodes } from '../../../shared/masks-gpu'
import {
  hasMaskAdjustments,
  maskHasEdges,
  validatePreparedMaskCoverage,
  type PreparedMaskCoverage,
  type MaskMutation,
  type ResolvedMask,
} from '../../../shared/masks'
import {
  preparedPreviewMasks,
  previewValues,
  withPreviewValues,
} from '../preview/preview-adjustments'

interface Options {
  photoId: string | undefined
  revision: number | undefined
  /** An authoritative refresh must revalidate even if a source changed at the same revision. */
  confirmation: object | undefined
  enabled: boolean
  parameters: AdjustmentParameters
  selectedId: string | null
  overlayVisible: boolean
  mutation?: MaskMutation
}
interface Completed {
  identity: string
  confirmation: object | undefined
  coverages: Record<string, PreparedMaskCoverage>
  rangeBases: Record<string, PreparedMaskCoverage>
}

// Coverage needs the source geometry. Let the Editor enqueue its own source
// request first so a geometry-only read can't consume a cold RAW miss without
// the viewport. Wait for submission, not for rendering or editing readiness.
function sourceSubmission(photoId: string | undefined) {
  let submitted!: () => void
  const pending = new Promise<void>((resolve) => {
    submitted = resolve
  })
  return { photoId, pending, submitted }
}

/** Main prepares committed coverage and validated geometry drafts without publishing draft history. */
export function useMaskEdgeCoverage({
  photoId,
  revision,
  confirmation,
  enabled,
  parameters,
  selectedId,
  overlayVisible,
  mutation,
}: Options) {
  const { identity, requiredIds } = useMemo(() => {
    const requiredById = new Map<string, ResolvedMask>()
    const numeric = previewValues(parameters.localMasks)
    for (const root of parameters.localMasks ?? []) {
      // A zero crossing must not retire the plane the next input needs.
      if (
        root.enabled &&
        (hasMaskAdjustments(root) ||
          (numeric &&
            numeric.base[numeric.index].id === root.id &&
            hasMaskAdjustments(numeric.base[numeric.index])))
      )
        for (const node of maskCoverageNodes(root))
          if (maskHasEdges(node) || node.range) requiredById.set(node.id, node)
      if (overlayVisible && selectedId) {
        const selected = maskCoverageNodes(root, true).find((node) => node.id === selectedId)
        if (selected)
          for (const node of maskCoverageNodes(selected))
            if (maskHasEdges(node) || node.range) requiredById.set(node.id, node)
      }
    }
    return {
      identity: JSON.stringify([
        photoId,
        revision,
        mutation,
        [...requiredById.values()].map((mask) => [mask.id, maskEdgePixelIdentity(mask)]).sort(),
      ]),
      requiredIds: [...requiredById.keys()],
    }
  }, [parameters.localMasks, photoId, revision, mutation, selectedId, overlayVisible])
  const request = useRef({ identity, requiredIds, photoId, revision, confirmation, mutation })
  useLayoutEffect(() => {
    request.current = { identity, requiredIds, photoId, revision, confirmation, mutation }
  })
  const [completed, setCompleted] = useState<Completed | null>(null)
  const [failure, setFailure] = useState<{
    identity: string
    confirmation: object | undefined
    message: string
  } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retirement = useRef<Promise<unknown>>(Promise.resolve())
  const source = useMemo(() => sourceSubmission(photoId), [photoId])
  useEffect(() => {
    const { photoId } = source
    if (!enabled || !photoId || revision === undefined || !request.current.requiredIds.length)
      return
    const current = request.current
    const requestId = crypto.randomUUID()
    let active = true
    const work = async () => {
      // Electron invokes can otherwise let an old cancellation overtake a new request.
      await Promise.all([retirement.current, source.pending])
      if (!active) return
      const response = await window.irodori.prepareMaskCoverage({
        photoId,
        revision,
        maskIds: current.requiredIds,
        requestId,
        ...(current.mutation ? { mutation: current.mutation } : {}),
      })
      if (!active) return
      if (response.photoId !== photoId || response.revision !== revision)
        throw new Error('Prepared mask edges belong to an older photograph or revision.')
      if (
        current.requiredIds.some(
          (id) =>
            !Object.hasOwn(response.coverages, id) && !Object.hasOwn(response.rangeBases ?? {}, id),
        )
      )
        throw new Error('Prepared mask edges are incomplete. Retry GPU.')
      for (const coverage of Object.values(response.coverages))
        validatePreparedMaskCoverage(coverage)
      for (const coverage of Object.values(response.rangeBases ?? {}))
        validatePreparedMaskCoverage(coverage)
      setCompleted({
        identity,
        confirmation,
        coverages: response.coverages,
        rangeBases: response.rangeBases ?? {},
      })
    }
    void work().catch((error) => {
      if (active) setFailure({ identity, confirmation, message: String(error) })
    })
    return () => {
      active = false
      retirement.current = window.irodori
        .cancelMaskCoverage(photoId, requestId)
        .catch(() => undefined)
    }
  }, [enabled, revision, identity, confirmation, attempt, source])
  const current =
    requiredIds.length &&
    enabled &&
    completed?.identity === identity &&
    completed.confirmation === confirmation
      ? completed
      : null
  const ready = !requiredIds.length || !!current
  const error =
    !ready && failure?.identity === identity && failure.confirmation === confirmation
      ? failure.message
      : ''
  const numeric = previewValues(parameters.localMasks)
  const base = numeric?.base ?? parameters.localMasks
  const planes = useMemo(() => preparedPreviewMasks(base, current), [base, current])
  const localMasks = useMemo(() => {
    if (!numeric || !planes) return planes
    const root = parameters.localMasks![numeric.index]
    return withPreviewValues(planes, root.id, root)
  }, [planes, numeric, parameters.localMasks])
  const prepared = useMemo<AdjustmentParameters>(
    () => ({ ...parameters, localMasks }),
    [parameters, localMasks],
  )
  const retry = useCallback(() => {
    setFailure(null)
    setAttempt((value) => value + 1)
  }, [])
  return {
    onSourceRequested: source.submitted,
    parameters: prepared,
    ready,
    pending: !!requiredIds.length && enabled && !ready && !error,
    error,
    retry,
  }
}
