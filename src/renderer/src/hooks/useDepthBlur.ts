import { useCallback, useEffect, useRef, useState } from 'react'
import {
  depthLimits,
  type DepthAction,
  type DepthControls,
  type DepthDraft,
  type DepthStroke,
  type DepthView,
} from '../../../shared/depth-blur'
import type { EditController } from './useEdits'

interface StrokeQueue {
  draftId: string
  tail: Promise<void>
  queued: number
  points: number
  failed: boolean
}

export function useDepthBlur(
  photoId: string | undefined,
  edits: EditController,
  activate: () => void,
) {
  const [draft, setDraft] = useState<DepthDraft | null>(null),
    [activity, setActivity] = useState<'opening' | 'action' | 'drawing' | null>(null),
    [error, setError] = useState('')
  const [brush, setBrush] = useState<Pick<DepthStroke, 'mode' | 'size' | 'feather' | 'strength'>>({
    mode: 'add',
    size: 16,
    feather: 50,
    strength: 10,
  })
  const [tool, setTool] = useState<'brush' | 'focus' | 'sample'>('brush'),
    [sample, setSample] = useState<number | null>(null)
  const [requestedView, setRequestedView] = useState<DepthView | null>(null)
  const switching = useRef<{ view: DepthView } | null>(null)
  const [feedback, setFeedback] = useState<{
    draftId: string
    generation: number
    controls: DepthControls
    released: boolean
  }>()
  const held = useRef<{ photoId: string; id: string } | null>(null),
    working = useRef<object | null>(null),
    draws = useRef<StrokeQueue | null>(null),
    current = useRef(draft),
    onShow = useRef(activate)
  useEffect(() => {
    onShow.current = activate
  }, [activate])
  const replace = (value: DepthDraft | null) => {
    current.current = value
    setDraft(value)
  }
  const previewControls = useCallback((patch?: Partial<DepthControls>) => {
    const base = current.current
    if (!base || base.view !== 'photo' || base.owner !== 'editor' || !patch) {
      setFeedback(undefined)
      return
    }
    setFeedback({
      draftId: base.draftId,
      generation: base.generation,
      controls: { ...base.controls, ...patch },
      released: false,
    })
  }, [])
  useEffect(() => {
    const release = () => {
      setFeedback(undefined)
      setError('')
      setTool('brush')
      setSample(null)
      switching.current = null
      setRequestedView(null)
      const owner = held.current
      held.current = null
      if (owner) void window.irodori.releaseDepthBlur(owner.photoId, owner.id).catch(() => {})
      working.current = null
      setActivity(null)
      replace(null)
    }
    const unsubscribe = window.irodori.onLibraryEvent((event) => {
      const changed = event.depthDraft
      if (changed && changed.photoId === photoId) {
        replace(changed.draft)
        if (changed.draft?.owner === 'console') onShow.current()
      }
      if (
        event.editsChanged?.photoId === photoId &&
        current.current &&
        event.editsChanged?.revision !== current.current.expectedRevision
      )
        release()
    })
    return () => {
      unsubscribe()
      release()
    }
  }, [photoId])
  const suspend = edits.suspendHistory
  useEffect(() => {
    if (draft) return suspend({ blockFlush: false })
  }, [draft?.draftId, !!draft, suspend]) // eslint-disable-line react-hooks/exhaustive-deps
  async function start() {
    if (!photoId || working.current) return
    const id: string = crypto.randomUUID()
    const owner = { photoId, id }
    held.current = owner
    working.current = owner
    setActivity('opening')
    setError('')
    try {
      await edits.flush()
      const state = await window.irodori.getEdits(photoId)
      if (held.current !== owner) return
      const result = await window.irodori.openDepthBlur(photoId, state.revision, id)
      if (held.current === owner) {
        owner.id = result.draftId
        replace(result)
      }
    } catch (e) {
      if (held.current === owner) setError(String(e))
    } finally {
      if (held.current === owner) {
        working.current = null
        setActivity(null)
      }
    }
  }
  async function send(target: DepthDraft, action: DepthAction) {
    try {
      const result = await window.irodori.editDepthBlur(target, action)
      if (current.current?.draftId !== target.draftId) return
      if (result.draft) replace(result.draft)
      else {
        replace(null)
        held.current = null
      }
      if (action.kind === 'sample' && result.depth !== undefined) {
        setSample(result.depth)
        setBrush((b) => ({ ...b, mode: 'sampled' }))
        setTool('brush')
      }
      return result
    } catch (e) {
      if (current.current?.draftId === target.draftId) setError(String(e))
    }
  }
  async function draw(target: DepthDraft, stroke: DepthStroke) {
    let queue = draws.current
    if (!working.current) {
      queue = {
        draftId: target.draftId,
        tail: Promise.resolve(),
        queued: 0,
        points: 0,
        failed: false,
      }
      draws.current = working.current = queue
      setActivity('drawing')
      setError('')
    }
    if (!queue || working.current !== queue || queue.draftId !== target.draftId || queue.failed)
      return
    if (
      queue.queued >= depthLimits.strokes ||
      queue.points + stroke.points.length > depthLimits.totalPoints
    ) {
      setError('Wait for the queued depth strokes to finish.')
      return
    }
    queue.queued++
    queue.points += stroke.points.length
    const owner = queue
    const work = queue.tail.then(async () => {
      const latest = current.current
      if (working.current !== owner || owner.failed || latest?.draftId !== owner.draftId) return
      const result = await send(latest, { kind: 'draw', stroke })
      if (!result?.draft) owner.failed = true
      return result
    })
    queue.tail = work.then(() => {})
    try {
      return await work
    } finally {
      queue.points -= stroke.points.length
      if (--queue.queued === 0) {
        if (draws.current === queue) draws.current = null
        if (working.current === queue) {
          working.current = null
          setActivity(null)
        }
      }
    }
  }
  async function act(action: DepthAction) {
    const target = current.current
    if (!target || target.owner !== 'editor') return
    if (action.kind === 'draw') return draw(target, action.stroke)
    if (working.current) return
    if (action.kind === 'controls' && target.view === 'photo')
      setFeedback((prior) =>
        prior?.draftId === target.draftId && prior.generation === target.generation
          ? { ...prior, controls: action.controls, released: true }
          : undefined,
      )
    else setFeedback(undefined)
    const operation = {}
    working.current = operation
    setActivity('action')
    setError('')
    try {
      const reply = await send(target, action)
      if (!reply?.draft) setFeedback(undefined)
      return reply
    } finally {
      if (working.current === operation) {
        working.current = null
        setActivity(null)
      }
    }
  }
  async function show(view: DepthView) {
    setFeedback(undefined)
    const target = current.current
    if (!target || target.owner !== 'editor') return
    if (switching.current) {
      switching.current.view = view
      setRequestedView(view)
      return
    }
    if (working.current || target.view === view) return
    const request = { view }
    working.current = switching.current = request
    setActivity('action')
    setRequestedView(view)
    setError('')
    try {
      // Show actions advance the draft generation. Send the latest selection with
      // the acknowledged generation even when another click arrives during IPC.
      let next: DepthDraft | undefined = target
      while (switching.current === request && next && next.view !== request.view) {
        next = (await send(next, { kind: 'show', view: request.view }))?.draft
      }
    } finally {
      if (switching.current === request) {
        switching.current = working.current = null
        setRequestedView(null)
        setActivity(null)
      }
    }
  }
  function cancelOpening() {
    const owner = held.current
    if (!owner) return
    held.current = null
    working.current = null
    setActivity(null)
    replace(null)
    void window.irodori.releaseDepthBlur(owner.photoId, owner.id).catch((e) => setError(String(e)))
  }
  return {
    draft: draft?.photoId === photoId ? draft : null,
    feedback: feedback?.draftId === draft?.draftId ? feedback : undefined,
    previewControls,
    view: requestedView ?? draft?.view,
    switching: requestedView !== null,
    show,
    busy: activity !== null,
    drawing: activity === 'drawing',
    error,
    setError,
    start,
    act,
    cancelOpening,
    brush,
    setBrush,
    tool,
    setTool,
    sample,
  }
}
export type DepthController = ReturnType<typeof useDepthBlur>
