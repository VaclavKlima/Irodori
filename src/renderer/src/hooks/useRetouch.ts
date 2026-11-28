import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { FullPreview } from '../../../shared/contracts'
import type { DisplayTarget } from '../../../shared/hdr'
import { maskBrushLimits, type MaskPoint, type MaskStroke } from '../../../shared/mask-brush'
import {
  retouchLimits,
  type PrepareRetouchRequest,
  type PreparedRetouch,
  type RetouchCoverageDraft,
  type RetouchColorMatchChoice,
  type RetouchCoverageSource,
  type RetouchGenerationResult,
  type RetouchProgress,
  type RetouchProposal,
  type RetouchPreviewVariant,
  type TextureRefinementResult,
  type RetouchRepair,
  type RetouchStatus,
  type UpdateRetouchRequest,
} from '../../../shared/retouch'
import type { EditController } from './useEdits'

export type RetouchArea = 'target' | 'protect'
type Draft = Omit<PrepareRetouchRequest, 'reuseCandidateId' | 'regenerate'>
type Display = {
  id: string
  frame: FullPreview
  presented: boolean
  candidate: boolean
  variant: RetouchPreviewVariant
}
type Preparation = { input: Draft; response: PreparedRetouch }
type Operation =
  'prepare' | 'generate' | 'texture' | 'color-match' | 'preview' | 'apply' | 'update' | 'preference'

interface Session {
  draft: Draft
  preparation?: Preparation
  display?: Display
  progress?: RetouchProgress | RetouchGenerationResult
  error?: string
  texture?: TextureRefinementResult
  retryVariant?: RetouchPreviewVariant
  colorMatchError?: string
  beforeNative?: { texture?: TextureRefinementResult; variant?: RetouchPreviewVariant }
}

interface Options {
  photoId?: string
  edits: EditController
  active: boolean
  enabled: boolean
  displayMode: DisplayTarget['mode']
  onActivate: () => void
  onSignIn: () => void
}

const emptyCoverage = (): RetouchCoverageDraft => ({ strokes: [], featherPx: 0 })
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))
const releasePreview = (requestId: string) =>
  window.irodori.releaseFullPreview(requestId).catch(() => undefined)

export function useRetouch(options: Options) {
  const current = useRef(options)
  const [availability, setAvailability] = useState<{
    photoId: string
    revision: number
    status: RetouchStatus
  }>()
  const [session, setSession] = useState<Session | null>(null)
  const live = useRef<Session | null>(null)
  const epoch = useRef(0)
  const [operation, setOperation] = useState<Operation | null>(null)
  const running = useRef<Operation | null>(null)
  const cancelling = useRef<string | null>(null)
  const [error, setError] = useState('')
  const [area, setArea] = useState<RetouchArea>('target')
  const [brushMode, setBrushMode] = useState<MaskStroke['mode'] | null>(null)
  const [size, setSize] = useState(5)
  const [feather, setFeather] = useState(50)
  const [stroke, setStroke] = useState<MaskStroke | null>(null)
  const drawing = useRef<MaskStroke | null>(null)
  const revision =
    options.edits.state?.photoId === options.photoId ? options.edits.state?.revision : undefined
  const status =
    availability?.photoId === options.photoId && availability?.revision === revision
      ? availability?.status
      : undefined
  const raw = status?.source === 'sony-raw-hdr'
  const sdrReviewBlocked = raw && options.displayMode !== 'sdr'

  useLayoutEffect(() => {
    current.current = options
  })
  const publish = useCallback((next: Session | null) => {
    const previous = live.current?.display?.frame.requestId
    if (previous && previous !== next?.display?.frame.requestId) void releasePreview(previous)
    live.current = next
    setSession(next)
  }, [])
  const work = useCallback((next: Operation | null) => {
    running.current = next
    setOperation(next)
  }, [])
  const cancelStroke = useCallback(() => {
    drawing.current = null
    setStroke(null)
  }, [])
  const discard = useCallback(() => {
    epoch.current++
    cancelling.current = null
    const id = live.current?.preparation?.response.id
    if (id) void window.irodori.cancelRetouch(id).catch(() => undefined)
    publish(null)
    work(null)
    setBrushMode(null)
    cancelStroke()
  }, [publish, work, cancelStroke])
  useLayoutEffect(() => {
    const photoId = options.active ? options.photoId : undefined
    void window.irodori.setRetouchPhoto(photoId ?? null).catch(() => undefined)
    return () => {
      discard()
    }
  }, [options.photoId, options.active, discard])
  useLayoutEffect(() => {
    if (!options.enabled && drawing.current) cancelStroke()
  }, [options.enabled, cancelStroke])

  const receiveProposal = useCallback(
    (proposal: RetouchProposal) => {
      const view = current.current
      if (
        !view.active ||
        view.photoId !== proposal.photoId ||
        view.edits.state?.revision !== proposal.expectedRevision ||
        live.current ||
        running.current
      )
        return
      setArea('target')
      setBrushMode(null)
      publish({ draft: { ...proposal, protect: emptyCoverage() } })
      view.onActivate()
    },
    [publish],
  )
  useLayoutEffect(() => window.irodori.onRetouchProposal(receiveProposal), [receiveProposal])

  const refresh = useCallback(async () => {
    const view = current.current
    const photo = view.active ? view.photoId : undefined
    const confirmed = view.edits.state
    if (!photo || confirmed?.photoId !== photo) return
    const result = await window.irodori.getRetouchStatus(photo, confirmed.revision)
    const latest = current.current
    if (
      !latest.active ||
      latest.photoId !== photo ||
      latest.edits.state?.revision !== confirmed.revision
    )
      return
    setAvailability({ photoId: photo, revision: confirmed.revision, status: result })
    if (result.proposal) receiveProposal(result.proposal)
  }, [receiveProposal])
  useLayoutEffect(() => {
    const previous = live.current
    if (previous && previous.draft.expectedRevision !== revision && running.current !== 'apply') {
      discard()
      setError('The photograph changed. Start a new repair from the current edit.')
    }
    if (options.active && revision !== undefined)
      void refresh().catch((cause) => setError(errorMessage(cause)))
  }, [options.photoId, options.active, revision, discard, refresh])

  const isCurrent = useCallback((token: number, draft: Draft) => {
    const view = current.current
    return (
      token === epoch.current &&
      view.active &&
      view.photoId === draft.photoId &&
      view.edits.state?.revision === draft.expectedRevision
    )
  }, [])
  const showCandidate = useCallback(
    async (preparation: Preparation, token: number, variant: RetouchPreviewVariant = 'fill') => {
      const requestId = crypto.randomUUID()
      const { id } = preparation.response
      try {
        const frame = await window.irodori.previewRetouch(id, requestId, variant)
        if (!isCurrent(token, preparation.input) || live.current?.preparation?.response.id !== id) {
          void releasePreview(requestId)
          return
        }
        if (
          frame.requestId !== requestId ||
          frame.photoId !== preparation.input.photoId ||
          frame.settingsRevision !== preparation.input.expectedRevision
        )
          throw new Error('The repair preview does not match the current photograph.')
        publish({
          ...live.current,
          display: { id, frame, presented: false, candidate: true, variant },
          retryVariant: undefined,
          error: undefined,
        })
      } catch (cause) {
        void releasePreview(requestId)
        const value = live.current
        if (value && isCurrent(token, preparation.input))
          publish({
            ...value,
            display: undefined,
            retryVariant: variant,
            error: errorMessage(cause),
          })
      }
    },
    [isCurrent, publish],
  )
  const review = useCallback(
    async (regenerate = false, source?: RetouchCoverageSource) => {
      const value = live.current
      if (!value || running.current) return
      const draft = source
        ? { ...value.draft, [area]: { ...value.draft[area], source, strokes: [] } }
        : value.draft
      const token = ++epoch.current
      work('prepare')
      setBrushMode(null)
      cancelStroke()
      publish({ ...value, display: undefined, error: undefined })
      try {
        await current.current.edits.flush()
        if (!isCurrent(token, draft)) throw new Error('Edits changed. Start the repair again.')
        const previous = value.preparation
        const changedPrompt =
          previous?.response.hasCandidate &&
          (draft.mode !== previous.input.mode || draft.prompt !== previous.input.prompt)
        const response = await window.irodori.prepareRetouch({
          ...draft,
          ...(previous ? { reuseCandidateId: previous.response.id } : {}),
          ...(regenerate || changedPrompt ? { regenerate: true } : {}),
        })
        if (!isCurrent(token, draft)) {
          void window.irodori.cancelRetouch(response.id).catch(() => undefined)
          return
        }
        const preparation = { input: draft, response }
        publish({ draft, preparation })
        if (response.hasCandidate) {
          work('preview')
          await showCandidate(preparation, token)
        }
      } catch (cause) {
        if (isCurrent(token, draft)) {
          publish({ ...value, display: undefined, error: errorMessage(cause) })
          if (source) throw cause
        }
      } finally {
        if (token === epoch.current) work(null)
      }
    },
    [area, cancelStroke, isCurrent, publish, showCandidate, work],
  )

  const onProgress = useCallback(
    (progress: RetouchProgress) => {
      const value = live.current
      const preparation = value?.preparation
      if (
        !value ||
        !preparation ||
        preparation.response.id !== progress.id ||
        running.current !== 'generate' ||
        !isCurrent(epoch.current, value.draft)
      )
        return
      publish({ ...value, progress })
    },
    [publish, isCurrent],
  )
  useLayoutEffect(() => window.irodori.onRetouchProgress(onProgress), [onProgress])

  const start = (source?: RetouchCoverageSource, repair?: RetouchRepair) => {
    const { photoId, edits, onActivate } = current.current
    if (!photoId || !edits.state || edits.state.photoId !== photoId || running.current) return
    discard()
    setError('')
    setArea('target')
    setBrushMode(source || repair ? null : 'add')
    publish({
      draft: {
        photoId,
        expectedRevision: edits.state.revision,
        mode: repair?.mode ?? 'remove',
        prompt: repair?.prompt ?? '',
        ...(repair ? { repairId: repair.id } : {}),
        target: {
          ...emptyCoverage(),
          featherPx: repair?.targetFeatherPx ?? 0,
          ...(source ? { source } : {}),
        },
        protect: { ...emptyCoverage(), featherPx: repair?.protectFeatherPx ?? 0 },
      },
    })
    onActivate()
    if (source || repair) void review()
  }
  const changeDraft = (change: Partial<Draft>) => {
    const value = live.current
    if (!value || running.current) return
    if (value.preparation?.input === value.draft) {
      void window.irodori.discardRetouchTexture(value.preparation.response.id).catch((cause) => {
        if (live.current?.preparation === value.preparation)
          publish({ ...live.current!, error: errorMessage(cause) })
      })
    }
    publish({
      ...value,
      draft: { ...value.draft, ...change },
      texture: undefined,
      display: undefined,
      progress: undefined,
      error: undefined,
    })
  }
  const canGenerate =
    !!session?.preparation &&
    session.draft === session.preparation.input &&
    !session.preparation.response.hasCandidate &&
    options.enabled &&
    !!status?.available &&
    !!status?.enabled &&
    !sdrReviewBlocked &&
    (session.draft.mode === 'remove' || !!session.draft.prompt.trim()) &&
    !operation
  const generate = async () => {
    const value = live.current
    const preparation = value?.preparation
    if (!canGenerate || !value || !preparation || running.current) return
    const { id } = preparation.response
    const token = ++epoch.current
    cancelling.current = null
    work('generate')
    publish({ ...value, progress: { id, phase: 'connecting' }, error: undefined })
    try {
      const progress = await window.irodori.generateRetouch(id)
      if (!isCurrent(token, preparation.input)) return
      if (progress.phase !== 'ready') {
        publish({
          ...value,
          progress,
          error: progress.phase === 'failed' ? progress.message : undefined,
        })
        return
      }
      const ready = {
        ...preparation,
        response: {
          ...preparation.response,
          hasCandidate: true,
          canColorMatch: true,
          colorMatched: progress.colorMatched,
          nativeColorMatched: false,
        },
      }
      publish({ ...value, preparation: ready, progress, error: undefined })
      work('preview')
      await showCandidate(ready, token)
    } catch (cause) {
      if (isCurrent(token, preparation.input)) publish({ ...value, error: errorMessage(cause) })
    } finally {
      if (token === epoch.current) {
        cancelling.current = null
        work(null)
      }
    }
  }
  const cancelGeneration = () => {
    const id = live.current?.preparation?.response.id
    if (
      !id ||
      (running.current !== 'generate' && running.current !== 'texture') ||
      cancelling.current === id
    )
      return
    cancelling.current = id
    void window.irodori.cancelRetouch(id, 'generation').catch((cause) => {
      if (cancelling.current === id) cancelling.current = null
      const value = live.current
      if (value?.preparation?.response.id === id) publish({ ...value, error: errorMessage(cause) })
    })
  }
  const changeColorMatch = async (enabled: RetouchColorMatchChoice) => {
    const value = live.current
    const preparation = value?.preparation
    if (
      !value ||
      !preparation?.response.hasCandidate ||
      !(typeof enabled !== 'boolean'
        ? preparation.response.canNativeColorMatch
        : preparation.response.canColorMatch) ||
      preparation.input !== value.draft ||
      sdrReviewBlocked ||
      running.current
    )
      return
    const { id } = preparation.response
    const token = ++epoch.current
    setBrushMode(null)
    work('color-match')
    const review = { ...value, progress: undefined, error: undefined, colorMatchError: undefined }
    publish(review)
    try {
      const match = await window.irodori.setRetouchColorMatch(id, enabled)
      if (!isCurrent(token, value.draft)) return
      const updated = {
        ...preparation,
        response: {
          ...preparation.response,
          ...match,
        },
      }
      const restore = enabled === 'previous' ? value.beforeNative : undefined
      publish({
        ...review,
        preparation: updated,
        beforeNative:
          enabled === 'native'
            ? { texture: value.texture, variant: value.display?.variant }
            : undefined,
        texture: restore?.texture,
        display: undefined,
        error: undefined,
        colorMatchError: undefined,
      })
      work('preview')
      await showCandidate(updated, token, restore?.variant)
    } catch (cause) {
      if (isCurrent(token, value.draft))
        publish({ ...review, colorMatchError: errorMessage(cause) })
    } finally {
      if (token === epoch.current) work(null)
    }
  }
  const recordPresentation = useCallback(
    (requestId: string, failure?: string) => {
      const value = live.current
      const display = value?.display
      if (!value || !display || display.frame.requestId !== requestId) return
      if (failure) {
        if (value.error !== failure || display.presented)
          publish({ ...value, display: { ...display, presented: false }, error: failure })
        return
      }
      if (!display.presented)
        publish({ ...value, display: { ...display, presented: true }, error: undefined })
    },
    [publish],
  )
  const textureReview =
    !!status?.textureAvailable &&
    !!session?.preparation?.response.canColorMatch &&
    session.preparation.input === session.draft &&
    !!session.preparation.response.hasCandidate
  const changeVariant = async (variant: RetouchPreviewVariant) => {
    const value = live.current,
      preparation = value?.preparation
    if (
      !preparation ||
      !value ||
      value.draft !== preparation.input ||
      running.current ||
      (variant === 'refined' && !value.texture?.available)
    )
      return
    const token = ++epoch.current
    setBrushMode(null)
    work('preview')
    try {
      await showCandidate(preparation, token, variant)
    } finally {
      if (token === epoch.current) work(null)
    }
  }
  const refineTexture = async (discardOnly = false) => {
    const value = live.current,
      preparation = value?.preparation
    if (!value || !preparation || !textureReview || running.current) return
    const token = ++epoch.current
    cancelling.current = null
    setBrushMode(null)
    work('texture')
    let result: TextureRefinementResult | undefined
    try {
      if (discardOnly) await window.irodori.discardRetouchTexture(preparation.response.id)
      else result = await window.irodori.refineRetouchTexture(preparation.response.id)
    } catch (error) {
      result = {
        available: false,
        message:
          cancelling.current === preparation.response.id
            ? 'Texture analysis cancelled.'
            : errorMessage(error),
      }
    }
    if (!isCurrent(token, value.draft)) return
    publish({ ...value, texture: result, error: undefined })
    work('preview')
    try {
      await showCandidate(preparation, token, result?.available ? 'refined' : 'fill')
    } finally {
      if (token === epoch.current) {
        cancelling.current = null
        work(null)
      }
    }
  }
  const retryPreview = () => {
    const value = live.current
    if (!value?.preparation?.response.hasCandidate || running.current) return
    const token = ++epoch.current
    const preparation = value.preparation
    work('preview')
    publish({ ...value, display: undefined, error: undefined })
    void showCandidate(preparation, token, value.display?.variant ?? value.retryVariant).finally(
      () => {
        if (token === epoch.current) work(null)
      },
    )
  }
  const apply = async () => {
    const value = live.current
    const display = value?.display
    if (
      !value ||
      !display?.presented ||
      !display.candidate ||
      display.variant === 'original' ||
      sdrReviewBlocked ||
      running.current
    )
      return
    const token = ++epoch.current
    work('apply')
    try {
      await current.current.edits.commitRetouch(
        () => window.irodori.applyRetouch(display.id, display.frame.requestId),
        value.draft.expectedRevision,
      )
      if (token === epoch.current) discard()
    } catch (cause) {
      if (token === epoch.current) publish({ ...value, error: errorMessage(cause) })
    } finally {
      if (token === epoch.current) work(null)
    }
  }
  const update = async (
    repairId: string,
    patch: Omit<UpdateRetouchRequest, 'repairId' | 'photoId' | 'expectedRevision'>,
  ) => {
    if (running.current || live.current) return
    work('update')
    setError('')
    try {
      await current.current.edits.commitRetouch((photoId, expectedRevision) =>
        window.irodori.updateRetouch({ photoId, expectedRevision, repairId, ...patch }),
      )
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      work(null)
    }
  }
  const changeEnabled = async (enabled: boolean) => {
    if (running.current) return
    work('preference')
    try {
      await window.irodori.setRetouchEnabled(enabled)
      await refresh()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      work(null)
    }
  }
  const brush = {
    active:
      options.enabled && !!session && !!brushMode && !operation && !session.display?.candidate,
    drawing: !!stroke,
    resetKey: `${options.photoId ?? ''}:${revision ?? ''}:${area}`,
    size,
    beginStroke: (point: MaskPoint) => {
      const value = live.current
      if (
        !value ||
        !brushMode ||
        running.current ||
        point.x < 0 ||
        point.x > 1 ||
        point.y < 0 ||
        point.y > 1
      )
        return false
      const strokes = value.draft[area].strokes
      if (
        strokes.length >= retouchLimits.strokes ||
        strokes.reduce((count, prior) => count + prior.points.length, 0) >= retouchLimits.points
      ) {
        publish({ ...value, error: 'This repair coverage reached its brush limit.' })
        return false
      }
      const next = { mode: brushMode, radius: size / 200, feather: feather / 100, points: [point] }
      drawing.current = next
      setStroke(next)
      return true
    },
    appendStroke: (point: MaskPoint) => {
      const value = live.current
      const pending = drawing.current
      if (
        !value ||
        !pending ||
        point.x < 0 ||
        point.x > 1 ||
        point.y < 0 ||
        point.y > 1 ||
        Math.hypot(point.x - pending.points.at(-1)!.x, point.y - pending.points.at(-1)!.y) < 1e-6 ||
        pending.points.length >= maskBrushLimits.maxPoints ||
        value.draft[area].strokes.reduce((count, prior) => count + prior.points.length, 0) +
          pending.points.length >=
          retouchLimits.points
      )
        return
      pending.points.push(point)
      setStroke({ ...pending, points: [...pending.points] })
    },
    endStroke: () => {
      const pending = drawing.current
      const value = live.current
      cancelStroke()
      if (pending && value)
        changeDraft({
          [area]: { ...value.draft[area], strokes: [...value.draft[area].strokes, pending] },
        })
    },
    cancel: cancelStroke,
    setError: (message: string) => {
      const value = live.current
      if (value && value.error !== message) publish({ ...value, error: message })
    },
  }

  const active =
    options.enabled &&
    session?.draft.photoId === options.photoId &&
    session?.draft.expectedRevision === revision
  return {
    status,
    sdrReviewBlocked,
    session,
    operation,
    area,
    size,
    feather,
    brushMode,
    brush: { ...brush, active: !!active && brush.active },
    active,
    stroke,
    error: session?.error ?? error,
    repairs: options.edits.state?.settings.retouch ?? [],
    prepared:
      session && session.preparation?.input === session.draft
        ? session.preparation.response
        : undefined,
    canGenerate,
    textureReview,
    changeVariant,
    refineTexture,
    canStart: options.enabled && !!status?.available && !!status.enabled && !operation && !session,
    canUpdate: options.enabled && !operation && !session,
    start,
    discard,
    setSize,
    setFeather,
    setArea: (next: RetouchArea) => {
      cancelStroke()
      setArea(next)
    },
    setBrushMode: (mode: MaskStroke['mode'] | null) => {
      cancelStroke()
      setBrushMode(mode)
      if (mode && live.current?.display?.candidate)
        publish({ ...live.current, display: { ...live.current.display, candidate: false } })
    },
    changeDraft,
    review,
    acceptObject: (id: string) => review(false, { kind: 'object', id }),
    recordPresentation,
    retryPreview,
    generate,
    cancelGeneration,
    changeColorMatch,
    apply,
    update,
    changeEnabled,
    setCandidateShown: (candidate: boolean) => {
      const value = live.current
      if (value?.display) {
        setBrushMode(null)
        publish({ ...value, display: { ...value.display, candidate } })
      }
    },
    signIn: options.onSignIn,
  }
}

export type RetouchController = ReturnType<typeof useRetouch>
