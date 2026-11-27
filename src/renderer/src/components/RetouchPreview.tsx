import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FullPreview } from '../../../shared/contracts'
import { neutralAdjustments } from '../../../shared/adjustments'
import {
  neutralMaskColor,
  neutralMaskEdge,
  neutralMaskLight,
  type MaskStroke,
} from '../../../shared/masks'
import type { RetouchBounds } from '../../../shared/retouch'
import type { RetouchArea, RetouchController } from '../hooks/useRetouch'
import { loadFrame, type FrameLease } from '../preview/frame-cache'
import type { PresentedPreviewGeometry } from '../preview/geometry'
import { inspectionGeometryMatches } from '../preview/inspection-geometry'
import { MaskOverlayPresenter, type RegionalMaskOverlay } from '../preview/mask-overlay'
import styles from './PhotoPreview.module.css'

const tints = {
  target: [0.96, 0.3, 0.16],
  protect: [0.23, 0.83, 0.67],
} as const

function Coverage({
  area,
  strokes,
  coverage,
  geometry,
  report,
}: {
  area: RetouchArea
  strokes: MaskStroke[]
  coverage?: { url: string; bounds: RetouchBounds }
  geometry: PresentedPreviewGeometry
  report: (message: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const presenter = useRef<MaskOverlayPresenter | null>(null)
  const onFailure = useRef(report)
  const [loaded, setLoaded] = useState<{ url: string; region: RegionalMaskOverlay }>()
  const bounds = coverage?.bounds
  const url = coverage?.url
  useLayoutEffect(() => {
    onFailure.current = report
  }, [report])
  useEffect(() => {
    if (!url || !bounds) return
    let bitmap: ImageBitmap | undefined
    let cancelled = false
    void (async () => {
      try {
        const source = new Image()
        source.src = url
        await source.decode()
        if (cancelled) return
        bitmap = await createImageBitmap(source, {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        })
        if (cancelled) {
          bitmap.close()
          return
        }
        if (bitmap.width !== bounds.size || bitmap.height !== bounds.size)
          throw new Error('Repair coverage does not match its approved region.')
        setLoaded({ url, region: { image: bitmap, ...bounds } })
      } catch (cause) {
        if (!cancelled) onFailure.current(cause instanceof Error ? cause.message : String(cause))
      }
    })()
    return () => {
      cancelled = true
      bitmap?.close()
    }
  }, [url, bounds])
  useLayoutEffect(() => {
    const node = canvas.current
    if (!node) return
    const ready = loaded?.url === url ? loaded?.region : undefined
    if (!strokes.length && !ready) {
      presenter.current?.clear()
      return
    }
    try {
      presenter.current ??= new MaskOverlayPresenter(
        node,
        (reason) => onFailure.current(reason),
        undefined,
        tints[area],
      )
      presenter.current.draw(
        geometry.image,
        geometry.viewport,
        geometry.view,
        {
          ...neutralAdjustments,
          maskGeometry: geometry.maskGeometry,
          localMasks: [
            {
              id: area,
              name: area,
              enabled: true,
              inverted: false,
              head: null,
              edge: neutralMaskEdge,
              light: neutralMaskLight,
              color: neutralMaskColor,
              strokes,
            },
          ],
        },
        area,
        area,
        ready,
      )
    } catch (cause) {
      onFailure.current(cause instanceof Error ? cause.message : String(cause))
    }
  }, [area, geometry, loaded, strokes, url])
  useEffect(() => () => presenter.current?.dispose(), [])
  return (
    <canvas
      ref={canvas}
      className={styles.overlay}
      aria-hidden="true"
      data-testid={`retouch-${area}-overlay`}
    />
  )
}

function Candidate({
  frame,
  geometry,
  visible,
  presented,
}: {
  frame: FullPreview
  geometry: PresentedPreviewGeometry
  visible: boolean
  presented: RetouchController['recordPresentation']
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [loaded, setLoaded] = useState<{ requestId: string; bitmap: ImageBitmap }>()
  useEffect(() => {
    const controller = new AbortController()
    let lease: FrameLease | undefined
    void loadFrame(frame, controller.signal, false)
      .then((result) => {
        if (controller.signal.aborted) result.release()
        else {
          lease = result
          setLoaded({ requestId: frame.requestId, bitmap: result.bitmap })
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          presented(frame.requestId, cause instanceof Error ? cause.message : String(cause))
      })
    return () => {
      controller.abort()
      lease?.release()
    }
  }, [frame, presented])
  const matching =
    frame.width === geometry.image.width &&
    frame.height === geometry.image.height &&
    inspectionGeometryMatches(frame.maskGeometry, geometry.maskGeometry)
  useLayoutEffect(() => {
    if (!visible || !canvas.current || loaded?.requestId !== frame.requestId) return
    if (!matching) {
      presented(frame.requestId, 'The repair preview does not match the photograph framing.')
      return
    }
    const target = canvas.current
    // This canvas only blits the verified SDR bitmap. A readback-backed surface also
    // allows presentation to confirm the opaque frame on Wayland.
    const context = target.getContext('2d', { willReadFrequently: true })
    if (!context) {
      presented(frame.requestId, 'The repair preview could not be displayed.')
      return
    }
    const dpr = window.devicePixelRatio || 1
    const { width, height } = geometry.viewport
    const { x, y, scale } = geometry.view
    const rasterWidth = Math.max(1, Math.round(width * dpr)),
      rasterHeight = Math.max(1, Math.round(height * dpr))
    if (target.width !== rasterWidth) target.width = rasterWidth
    if (target.height !== rasterHeight) target.height = rasterHeight
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, width, height)
    context.imageSmoothingEnabled = Math.abs(scale - 1) > 1e-6
    context.drawImage(
      loaded.bitmap,
      width / 2 + x - (frame.width * scale) / 2,
      height / 2 + y - (frame.height * scale) / 2,
      frame.width * scale,
      frame.height * scale,
    )
    const left = (width - frame.width * scale) / 2 + x,
      top = (height - frame.height * scale) / 2 + y
    const sampleX = Math.floor(
      ((Math.max(0, left) + Math.min(width, left + frame.width * scale)) * dpr) / 2,
    )
    const sampleY = Math.floor(
      ((Math.max(0, top) + Math.min(height, top + frame.height * scale)) * dpr) / 2,
    )
    const shown = context.getImageData(sampleX, sampleY, 1, 1).data[3] !== 0
    const notification = requestAnimationFrame(() =>
      presented(
        frame.requestId,
        shown ? undefined : 'The repair bitmap could not be presented. Retry preview.',
      ),
    )
    return () => cancelAnimationFrame(notification)
  }, [frame, geometry, loaded, matching, presented, visible])
  return (
    <canvas
      ref={canvas}
      className={styles.overlay}
      role="img"
      aria-label="Retouch candidate"
      data-testid="retouch-candidate"
      data-frame-sha256={frame.sha256}
      hidden={!visible || !matching || loaded?.requestId !== frame.requestId}
    />
  )
}

export function RetouchPreview({
  retouch,
  geometry,
  selecting,
}: {
  retouch: RetouchController
  geometry: PresentedPreviewGeometry
  selecting: boolean
}) {
  const { session, area, stroke } = retouch
  const draft = session?.draft
  const preparation = session?.preparation
  const coverage = useMemo(() => {
    if (!draft) return []
    return (['target', 'protect'] as const).map((key) => {
      const value = draft[key]
      const initial = preparation?.input[key]
      const base =
        preparation && initial?.source === value.source
          ? {
              url:
                key === 'target' ? preparation.response.targetPng : preparation.response.protectPng,
              bounds: preparation.response.bounds,
            }
          : undefined
      const strokes = value.strokes.slice(base ? (initial?.strokes.length ?? 0) : 0)
      if (area === key && stroke) strokes.push(stroke)
      return { key, base, strokes }
    })
  }, [draft, preparation, area, stroke])
  if (!session || !geometry.maskGeometry) return null
  return (
    <>
      {session.display && (
        <Candidate
          frame={session.display.frame}
          geometry={geometry}
          visible={session.display.candidate && !retouch.sdrReviewBlocked}
          presented={retouch.recordPresentation}
        />
      )}
      {(!session.display || !!retouch.brushMode) &&
        !selecting &&
        coverage.map(({ key, base, strokes }) => (
          <Coverage
            key={key}
            area={key}
            strokes={strokes}
            coverage={base}
            geometry={geometry}
            report={retouch.brush.setError}
          />
        ))}
    </>
  )
}
