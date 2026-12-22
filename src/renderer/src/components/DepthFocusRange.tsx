import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import type { DepthControls, DepthDraft } from '../../../shared/depth-blur'
import { AdjustmentInput } from './AdjustmentInput'
import styles from './DepthBlur.module.css'

type FocusRange = Pick<DepthControls, 'far' | 'near'>
type Boundary = keyof FocusRange
type Part = Boundary | 'range'

const keySteps: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowUp: 1,
  Home: -100,
  End: 100,
}

function moveRange({ far, near }: FocusRange, part: Part, delta: number): FocusRange {
  if (part === 'far') return { far: Math.max(0, Math.min(near, far + delta)), near }
  if (part === 'near') return { far, near: Math.max(far, Math.min(100, near + delta)) }
  const shift = Math.max(-far, Math.min(100 - near, delta))
  return { far: far + shift, near: near + shift }
}

export function DepthFocusRange({
  draft,
  busy,
  onCommit,
  onPreview,
}: {
  draft: DepthDraft
  busy: boolean
  onCommit: (range: FocusRange) => Promise<void>
  onPreview?: (range?: FocusRange) => void
}) {
  const bar = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    id: number
    part: Part
    start: FocusRange
    x: number
    width: number
  } | null>(null)
  const heldKey = useRef<string | null>(null)
  const [local, setLocal] = useState<{
    range: FocusRange
    generation: number
    submitted: boolean
  } | null>(null)
  const disabled = draft.owner !== 'editor'
  const blocked = disabled || busy
  if (local && (local.generation !== draft.generation || (blocked && !local.submitted)))
    setLocal(null)
  const range = local?.range ?? draft.controls
  const hint = useId()

  function preview(range: FocusRange) {
    onPreview?.(range)
    setLocal({ range, generation: draft.generation, submitted: false })
  }
  const stopGesture = useCallback(() => {
    const active = drag.current
    drag.current = null
    heldKey.current = null
    if (active && bar.current?.hasPointerCapture(active.id))
      bar.current.releasePointerCapture(active.id)
  }, [])
  const cancel = useCallback(() => {
    stopGesture()
    onPreview?.()
    setLocal(null)
  }, [stopGesture, onPreview])
  useLayoutEffect(stopGesture, [draft.generation, blocked, stopGesture])
  useEffect(() => {
    const unsubscribe = window.irodori.onWindowBlur(cancel)
    return () => {
      unsubscribe()
      stopGesture()
    }
  }, [cancel, stopGesture])

  function commit(next: FocusRange) {
    stopGesture()
    if (blocked || (next.far === draft.controls.far && next.near === draft.controls.near)) {
      onPreview?.()
      setLocal(null)
      return
    }
    // Keep the released position visible while the depth service acknowledges it.
    const submitted = { range: next, generation: draft.generation, submitted: true }
    setLocal(submitted)
    void onCommit(next).finally(() => setLocal((value) => (value === submitted ? null : value)))
  }
  function startDrag(event: PointerEvent<HTMLDivElement>, part: Part) {
    const track = bar.current
    if (
      blocked ||
      !track ||
      !event.isPrimary ||
      event.button !== 0 ||
      drag.current ||
      heldKey.current
    )
      return
    event.preventDefault()
    const target = part === 'range' ? track : event.currentTarget
    target.focus({ preventScroll: true })
    drag.current = {
      id: event.pointerId,
      part,
      start: range,
      x: event.clientX,
      width: track.getBoundingClientRect().width,
    }
    track.setPointerCapture(event.pointerId)
  }
  function draggedRange(event: PointerEvent) {
    const active = drag.current
    if (active?.id !== event.pointerId) return
    const steps = Math.round(((event.clientX - active.x) * 100) / active.width)
    return moveRange(active.start, active.part, steps)
  }
  function keyDown(event: KeyboardEvent, boundary: Boundary) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return
    const delta = keySteps[event.key]
    if (
      delta === undefined ||
      (event.shiftKey && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
    )
      return
    event.preventDefault()
    if (blocked || drag.current || (event.repeat && !heldKey.current)) return
    heldKey.current = event.key
    preview(moveRange(range, event.shiftKey ? 'range' : boundary, delta))
  }

  return (
    <div role="group" aria-label="Focus range" className={styles.focusRange}>
      <span className={styles.focusHeading}>Focus range</span>
      <div
        ref={bar}
        className={styles.depthBar}
        data-testid="depth-focus-bar"
        tabIndex={-1}
        aria-disabled={blocked}
        onPointerMove={(event) => {
          const next = draggedRange(event)
          if (next) preview(next)
        }}
        onPointerUp={(event) => {
          const next = draggedRange(event)
          if (next) commit(next)
        }}
        onPointerCancel={(event) => {
          if (drag.current?.id === event.pointerId) cancel()
        }}
        onLostPointerCapture={(event) => {
          if (drag.current?.id === event.pointerId) cancel()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && (drag.current || heldKey.current)) {
            event.preventDefault()
            event.stopPropagation()
            cancel()
          }
        }}
        onKeyUp={(event) => {
          if (heldKey.current === event.key) commit(range)
        }}
        onBlur={() => {
          if (heldKey.current) commit(range)
          else if (drag.current) cancel()
        }}
      >
        <div
          className={styles.interval}
          style={{ left: range.far + '%', width: range.near - range.far + '%' }}
          title="Drag to move the focus range"
          onPointerDown={(event) => startDrag(event, 'range')}
        />
        {(['far', 'near'] as const).map((side) => (
          <div
            key={side}
            className={styles.grip}
            data-boundary={side}
            style={{ left: range[side] + '%' }}
            role="slider"
            aria-label={side === 'far' ? 'Far focus boundary' : 'Near focus boundary'}
            aria-valuemin={side === 'far' ? 0 : range.far}
            aria-valuemax={side === 'far' ? range.near : 100}
            aria-valuenow={range[side]}
            aria-describedby={hint}
            aria-disabled={blocked}
            tabIndex={disabled ? -1 : 0}
            onPointerDown={(event) => startDrag(event, side)}
            onKeyDown={(event) => keyDown(event, side)}
          />
        ))}
      </div>
      <div className={styles.focusValues}>
        {(['far', 'near'] as const).map((side) => (
          <AdjustmentInput
            key={side}
            label={side === 'far' ? 'Far' : 'Near'}
            value={range[side]}
            min={side === 'far' ? 0 : range.far}
            max={side === 'far' ? range.near : 100}
            step="any"
            slider={false}
            busy={busy}
            disabled={disabled}
            resetKey={draft.generation}
            onChange={(value) => preview({ far: range.far, near: range.near, [side]: value })}
            onCommit={() => {
              if (local && !local.submitted) commit(local.range)
            }}
            onCancel={cancel}
          />
        ))}
      </div>
      <span id={hint} hidden>
        Drag inside the outline to move the range. Arrow keys move a boundary. Shift+Left or Right
        moves both. Escape cancels.
      </span>
    </div>
  )
}
