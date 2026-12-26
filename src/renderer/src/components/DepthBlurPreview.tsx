import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { DepthController } from '../hooks/useDepthBlur'
import { useDepthMapSurface } from '../hooks/useDepthMapSurface'
import { useDepthPhotoDraft } from '../hooks/useDepthPhotoDraft'
import type { AdjustmentParameters } from '../../../shared/adjustments'
import type { EditState } from '../../../shared/edits'
import type { DisplayTarget } from '../../../shared/hdr'
import {
  depthLimits,
  type DepthDraft,
  type DepthPoint,
  type DepthStroke,
  type DepthView,
} from '../../../shared/depth-blur'
import { canonicalDepthStroke, depthParameters } from '../../../shared/depth-map'
import { normalizedSourcePoint, type Size, type View } from '../preview/geometry'
import styles from './DepthBlur.module.css'

type StrokeReceipt = { stroke: DepthStroke; generation?: number }
export function DepthBlurPreview({
  depth,
  displayed,
  onPresent,
  available,
  photoReady,
  parameters,
  state,
  target,
  main,
  allowDraft,
  viewport,
  view,
}: {
  depth: DepthController
  displayed: DepthView
  onPresent: (draft: DepthDraft) => void
  available: boolean
  photoReady: boolean
  parameters: AdjustmentParameters
  state: EditState | null | undefined
  target: DisplayTarget
  main: React.RefObject<HTMLCanvasElement | null>
  allowDraft: boolean
  viewport: Size
  view: View
}) {
  const d = depth.draft!
  const canvas = useRef<HTMLCanvasElement>(null)
  const { source, presenter, overlayReady, error, setError, retry } = useDepthMapSurface(
    d,
    canvas,
    depth.view,
  )
  const {
    canvas: photoCanvas,
    ready: photoDraftReady,
    failure: photoDraftError,
  } = useDepthPhotoDraft(
    depth,
    source,
    parameters,
    state,
    target,
    allowDraft && view.fit,
    photoReady,
    main,
  )
  const ox = (viewport.width - d.width * view.scale) / 2 + view.x,
    oy = (viewport.height - d.height * view.scale) / 2 + view.y
  const left = Math.max(0, ox),
    top = Math.max(0, oy)
  const width = Math.max(0, Math.min(viewport.width, ox + d.width * view.scale) - left)
  const height = Math.max(0, Math.min(viewport.height, oy + d.height * view.scale) - top)
  const x = (left - ox) / view.scale,
    y = (top - oy) / view.scale
  const nativeWidth = width / view.scale,
    nativeHeight = height / view.scale
  const active = useRef<{ pointer: number | 'keyboard'; stroke: DepthStroke } | null>(null)
  const pose = useMemo(
    () => ({ ox, oy, scale: view.scale, mode: displayed, requested: depth.view }),
    [ox, oy, view.scale, displayed, depth.view],
  )
  const [line, setLine] = useState<{ stroke: DepthStroke; pose: typeof pose } | null>(null),
    [cursor, setCursor] = useState<DepthPoint | null>(null)
  const [receipts, setReceipts] = useState<StrokeReceipt[]>([])
  const [density, setDensity] = useState(window.devicePixelRatio || 1)
  useEffect(() => {
    const resolution = window.matchMedia(`(resolution: ${density}dppx)`)
    const update = () => setDensity(window.devicePixelRatio || 1)
    resolution.addEventListener('change', update)
    window.addEventListener('resize', update)
    return () => {
      resolution.removeEventListener('change', update)
      window.removeEventListener('resize', update)
    }
  }, [density])
  const geometry = source?.geometry
  const activeLine = line?.pose === pose ? line.stroke : null
  const settings = useMemo(() => {
    if (!source || !geometry) return
    const accepted = source.edit.strokes
    const pending = receipts
      .filter(
        (r) =>
          (r.generation === undefined || r.generation > source.generation) &&
          !accepted.some((stroke) => stroke.id === r.stroke.id),
      )
      .map((r) => r.stroke)
    if (activeLine) pending.push(activeLine)
    return depthParameters(
      {
        ...source.edit,
        strokes: [...accepted, ...pending.map((s) => canonicalDepthStroke(s, geometry))],
      },
      geometry,
    )
  }, [source, geometry, receipts, activeLine])
  const confirmed = d.view === depth.view
  const canSwitch = confirmed && (displayed === d.view || source?.generation === d.generation)
  const drawView =
    canSwitch && d.view !== 'photo' && (d.view !== 'overlay' || overlayReady) ? d.view : displayed
  useLayoutEffect(() => {
    if (!available) return
    if (confirmed && d.view === 'photo' && photoReady) {
      onPresent(d)
      return
    }
    if (
      !presenter ||
      !settings ||
      drawView === 'photo' ||
      (drawView === 'overlay' && !overlayReady) ||
      !width ||
      !height ||
      error
    )
      return
    try {
      presenter.draw(settings, {
        x,
        y,
        width,
        height,
        density,
        nativeWidth,
        nativeHeight,
        photoWidth: d.width,
        photoHeight: d.height,
        overlay: drawView === 'overlay',
      })
      if (drawView !== displayed) onPresent(d)
    } catch (e) {
      setError(String(e))
    }
  }, [
    presenter,
    settings,
    d,
    confirmed,
    drawView,
    displayed,
    onPresent,
    available,
    photoReady,
    overlayReady,
    x,
    y,
    width,
    height,
    density,
    nativeWidth,
    nativeHeight,
    error,
    setError,
  ])
  const cancel = () => {
    active.current = null
    setLine(null)
  }
  useLayoutEffect(() => {
    active.current = null
  }, [pose])
  const ready =
    available &&
    confirmed &&
    displayed === d.view &&
    (displayed === 'photo'
      ? photoReady
      : !!presenter && !error && (displayed !== 'overlay' || overlayReady))
  const editable =
    ready && d.owner === 'editor' && (displayed !== 'photo' || depth.tool === 'focus')
  const blocked = depth.busy && !(depth.drawing && depth.tool === 'brush')
  const point = (position: { clientX: number; clientY: number }, rect: DOMRect) => {
    const n = normalizedSourcePoint(
      { x: position.clientX - rect.left, y: position.clientY - rect.top },
      d,
      viewport,
      view,
    )
    return n ? { x: n.x * d.width, y: n.y * d.height } : null
  }
  const extend = (points: DepthPoint[]) => {
    const path = active.current
    if (!path) return
    const saved = path.stroke.points,
      length = saved.length
    for (const p of points) {
      const last = saved.at(-1)!
      if (Math.hypot(p.x - last.x, p.y - last.y) <= 0.1) continue
      if (saved.length >= depthLimits.pointsPerStroke) {
        cancel()
        depth.setError('This stroke reached 4096 points. Draw it in shorter sections.')
        return
      }
      saved.push(p)
    }
    if (saved.length !== length) setLine({ stroke: { ...path.stroke, points: [...saved] }, pose })
  }
  const begin = (pointer: number | 'keyboard', p: DepthPoint) => {
    if (!editable || blocked || active.current) return false
    if (depth.tool !== 'brush') {
      void depth.act({ kind: depth.tool, point: p })
      return false
    }
    if (depth.brush.mode === 'sampled' && depth.sample === null) {
      depth.setTool('sample')
      return false
    }
    const stroke: DepthStroke = {
      ...depth.brush,
      id: crypto.randomUUID(),
      points: [p],
      ...(depth.brush.mode === 'sampled' ? { sampled: depth.sample! } : {}),
    }
    active.current = { pointer, stroke }
    setLine({ stroke: { ...stroke, points: [p] }, pose })
    return true
  }
  const finish = () => {
    const stroke = active.current?.stroke
    if (stroke && editable) {
      setReceipts((list) => [
        ...list.filter(
          (r) => r.generation === undefined || r.generation > (source?.generation ?? -1),
        ),
        { stroke },
      ])
      void depth.act({ kind: 'draw', stroke }).then((result) => {
        const generation = result?.draft?.generation
        setReceipts((list) =>
          generation === undefined
            ? list.filter((r) => r.stroke.id !== stroke.id)
            : list.map((r) => (r.stroke.id === stroke.id ? { stroke, generation } : r)),
        )
      })
    }
    cancel()
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!editable) return
    const rect = e.currentTarget.getBoundingClientRect(),
      last = point(e, rect)
    setCursor(last)
    if (active.current?.pointer !== e.pointerId) return
    e.stopPropagation()
    const samples = e.nativeEvent.getCoalescedEvents?.() ?? []
    const points = samples
      .map((sample) => point(sample, rect))
      .filter((p): p is DepthPoint => p !== null)
    if (last) points.push(last)
    extend(points)
  }
  return (
    <div
      className={styles.surface}
      hidden={!available}
      data-testid="depth-surface"
      data-ready={ready}
      data-photo-draft-ready={photoDraftReady}
      data-photo-draft-error={photoDraftError || undefined}
      data-depth-view={displayed}
      tabIndex={0}
      aria-label={`Depth Blur ${displayed}`}
      aria-description="On the map or overlay, use arrows to position the brush, Shift for ten pixels, Space to begin or finish a stroke, and Escape to cancel."
      onKeyDown={(e) => {
        if (
          !editable ||
          blocked ||
          e.altKey ||
          e.metaKey ||
          e.ctrlKey ||
          e.nativeEvent.isComposing ||
          !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Escape'].includes(e.key)
        )
          return
        if (e.key === 'Escape' && !active.current) return
        e.preventDefault()
        e.stopPropagation()
        const p = cursor ?? { x: x + nativeWidth / 2, y: y + nativeHeight / 2 }
        if (e.key === 'Escape') {
          cancel()
          return
        }
        if (e.key === ' ') {
          if (e.repeat) return
          if (active.current?.pointer === 'keyboard') finish()
          else {
            setCursor(p)
            begin('keyboard', p)
          }
          return
        }
        const step = e.shiftKey ? 10 : 1
        const q = {
          x: Math.max(
            x + 0.5,
            Math.min(
              x + nativeWidth - 0.5,
              p.x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
            ),
          ),
          y: Math.max(
            y + 0.5,
            Math.min(
              y + nativeHeight - 0.5,
              p.y + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0),
            ),
          ),
        }
        setCursor(q)
        if (active.current?.pointer === 'keyboard') extend([q])
      }}
      onBlur={() => {
        if (active.current?.pointer === 'keyboard') cancel()
        setCursor(null)
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        if (!ready) {
          e.stopPropagation()
          return
        }
        if (!editable) return
        e.stopPropagation()
        const p = point(e, e.currentTarget.getBoundingClientRect())
        if (!p) return
        e.currentTarget.focus({ preventScroll: true })
        setCursor(p)
        if (begin(e.pointerId, p)) e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={move}
      onPointerLeave={() => {
        if (!active.current) setCursor(null)
      }}
      onPointerUp={(e) => {
        if (active.current?.pointer !== e.pointerId) return
        move(e)
        finish()
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.releasePointerCapture(e.pointerId)
      }}
      onLostPointerCapture={(e) => {
        if (active.current?.pointer === e.pointerId) cancel()
      }}
      onPointerCancel={(e) => {
        if (active.current?.pointer === e.pointerId) cancel()
      }}
    >
      {d.view === 'photo' && depth.view === 'photo' && (
        <canvas ref={photoCanvas} hidden aria-hidden="true" style={{ left, top, width, height }} />
      )}
      <canvas
        ref={canvas}
        hidden={displayed === 'photo' || !presenter}
        role="img"
        aria-label={`Depth Blur ${displayed} preview`}
        style={{ left, top, width, height }}
      />
      {editable && cursor && (
        <svg aria-hidden="true">
          <circle
            cx={ox + cursor.x * view.scale}
            cy={oy + cursor.y * view.scale}
            r={depth.tool === 'brush' ? Math.max(1.5, (depth.brush.size * view.scale) / 2) : 4}
            stroke="white"
            strokeWidth="1"
            fill="none"
            className={styles.cursor}
          />
        </svg>
      )}
      {depth.view !== 'photo' &&
        (error ? (
          <div role="alert">
            {error} <button onClick={retry}>Retry GPU</button>
          </div>
        ) : (
          !ready && (
            <span role="status">
              {depth.view === 'overlay' ? 'Preparing overlay photograph…' : 'Preparing depth map…'}
            </span>
          )
        ))}
    </div>
  )
}
