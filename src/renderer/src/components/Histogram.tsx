import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Eye, RotateCw } from 'lucide-react'
import type { DiagnosticImage, PhotoDiagnosticsResult } from '../../../shared/photo-diagnostics'
import type { PreviewTools } from '../hooks/usePreviewTools'
import type { DiagnosticScope, EditorDiagnosticsController } from '../hooks/useEditorDiagnostics'
import { InspectorSection } from './InspectorSection'
import styles from './Histogram.module.css'
export function Histogram({
  tools,
  ready,
  expanded: open,
  onToggle,
  diagnostics,
  onDiagnosticsScope,
}: {
  tools: PreviewTools
  ready: boolean
  expanded: boolean
  onToggle: () => void
  diagnostics: EditorDiagnosticsController
  onDiagnosticsScope: (scope: DiagnosticScope) => void
}) {
  const clippingStatusId = useId()
  const [bin, setBin] = useState(128)
  const regional = diagnostics.scope !== 'whole-photo'
  const diagnostic = diagnostics.result?.histogram
  const preview = !regional && tools.mode === 'after' ? tools.previewHistogram : undefined
  const analysis = regional
    ? diagnostic?.status === 'available'
      ? diagnostic.value.statistics
      : undefined
    : tools.analysis
  const hdrScale = regional ? diagnostics.result?.target.mode === 'hdr' : !!preview || tools.hdr
  const hdr = !preview && analysis && 'domain' in analysis ? analysis : undefined
  const data = !hdrScale && analysis && !('domain' in analysis) ? analysis : undefined
  const descriptor = preview ?? hdr?.rgbHistogram
  const fitSerial = preview && tools.fitEditSerial
  const error = regional
    ? diagnostics.error || (diagnostic?.status === 'unavailable' ? diagnostic.reason : undefined)
    : tools.analysisError
  const pending = regional ? diagnostics.pending : !!preview || tools.analysisPending
  const channels = error ? undefined : (descriptor?.rgb ?? data?.rgb)
  const bins = channels?.[0].length ?? (hdrScale ? 512 : 256)
  const activeBin = Math.min(bin, bins - 1)
  const paths = useRef<(SVGPathElement | null)[]>([])
  const curves = useRef<number[][]>([])
  const frame = useRef(0)
  const animation = useRef<{
    from: number[][]
    target: number[][]
    started: number
    reduced: boolean
    serial?: number
  } | null>(null)
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      frame.current = 0
      animation.current = null
      const plot = paths.current[0]?.ownerSVGElement
      if (plot) plot.setAttribute('data-animating', 'false')
    },
    [],
  )
  useLayoutEffect(() => {
    const plot = paths.current[0]?.ownerSVGElement
    if (!open || !channels) {
      cancelAnimationFrame(frame.current)
      frame.current = 0
      animation.current = null
      if (plot) plot.setAttribute('data-animating', 'false')
      curves.current = []
      for (const path of paths.current) path?.removeAttribute('d')
      return
    }
    const max = Math.max(1, ...channels.flat())
    const target = channels.map((values) => values.map((count) => 96 - (count / max) * 94))
    const from =
      curves.current.length && curves.current[0].length === bins
        ? curves.current.map((v) => v.slice())
        : target
    // A fenced draft and its three channels form one presentation. Never
    // interpolate an earlier graph over a newer interactive photograph.
    if (fitSerial !== undefined) {
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }
    animation.current = {
      from,
      target,
      started: performance.now(),
      reduced: fitSerial !== undefined || matchMedia('(prefers-reduced-motion: reduce)').matches,
      serial: hdr?.editSerial,
    }
    if (plot) plot.setAttribute('data-animating', 'true')
    // Retarget the pending paint so continuous edits cannot cancel every next frame.
    if (frame.current) return
    const animate = (time: number) => {
      frame.current = 0
      const current = animation.current
      if (!current) return
      const fraction = current.reduced ? 1 : Math.min(1, (time - current.started) / 80)
      curves.current =
        fraction === 1
          ? current.target
          : current.target.map((values, c) =>
              values.map((v, i) => current.from[c][i] + (v - current.from[c][i]) * fraction),
            )
      curves.current.forEach((values, c) =>
        paths.current[c]?.setAttribute(
          'd',
          `M0,96 ${values.map((y, i) => `L${(i * 256) / values.length},${y}`).join(' ')} L255,96Z`,
        ),
      )
      const plot = paths.current[0]?.ownerSVGElement
      if (plot) {
        if (current.serial === undefined) delete plot.dataset.curveEditSerial
        else plot.dataset.curveEditSerial = String(current.serial)
      }
      if (fraction < 1) frame.current = requestAnimationFrame(animate)
      else {
        animation.current = null
        if (plot) plot.setAttribute('data-animating', 'false')
      }
    }
    // Publish a usable first curve even when a hidden surface has no idle paint.
    animate(performance.now())
  }, [channels, bins, open, hdr?.editSerial, fitSerial])
  const label = regional
    ? diagnostics.scope === 'region'
      ? 'Inspection region'
      : 'Saved mask'
    : tools.mode === 'before'
      ? 'Before'
      : 'After'
  const percent = (count: number) =>
    `${((100 * count) / (data?.visiblePixels || descriptor?.visiblePixels || 1)).toFixed(2)}%`
  const readout = channels
    ? `${descriptor?.mode === 'hdr' && activeBin >= 256 ? `+${(((activeBin - 256) * descriptor.maxStops) / 256).toFixed(2)} stops` : `Value ${activeBin}`} · R ${percent(channels[0][activeBin])} · G ${percent(channels[1][activeBin])} · B ${percent(channels[2][activeBin])}`
    : error
      ? 'Histogram unavailable'
      : 'Preparing histogram…'
  const status = error
    ? regional
      ? error
      : 'Histogram unavailable'
    : !channels
      ? regional && !pending
        ? diagnostics.waiting
        : 'Preparing histogram…'
      : preview
        ? 'Preview / Rec.2020 · HDR content'
        : pending
          ? 'Updating histogram…'
          : regional
            ? `${label} · Exact ${hdrScale ? 'HDR' : 'SDR'} · ${analysis?.visiblePixels.toLocaleString()} pixels`
            : `${label} / ${hdrScale ? 'Rec.2020 · HDR content' : 'sRGB · SDR'}`
  return (
    <InspectorSection
      id="histogram"
      title={`Histogram · ${label}`}
      heading="Histogram"
      className={styles.histogram}
      expanded={open}
      onToggle={onToggle}
      headerActions={
        <div className={styles.indicators}>
          <select
            className={styles.scope}
            aria-label="Histogram scope"
            value={diagnostics.scope}
            disabled={!ready && !regional}
            onChange={(event) => onDiagnosticsScope(event.currentTarget.value as DiagnosticScope)}
          >
            <option value="whole-photo">Whole photo</option>
            <option value="region" disabled={!ready}>
              Inspection region
            </option>
            {diagnostics.masks?.map((mask) => (
              <option key={mask.id} value={`mask:${mask.id}`} disabled={!ready}>
                {mask.name}
              </option>
            ))}
          </select>
          {regional &&
            (['clipping', 'above-white'] as const).map((kind) => {
              const label =
                kind === 'clipping' ? 'Show diagnostic clipping' : 'Show above reference white'
              const part =
                kind === 'clipping' ? diagnostics.result?.clipping : diagnostics.result?.aboveWhite
              const available = diagnostics.result?.images.some((image) => image.label === kind)
              return (
                <button
                  key={kind}
                  type="button"
                  aria-label={label}
                  aria-pressed={diagnostics.overlay === kind}
                  disabled={!available}
                  title={
                    available
                      ? label
                      : (part?.status === 'unavailable'
                          ? part.reason
                          : diagnostics.result?.imagesUnavailable) || 'Waiting for diagnostics.'
                  }
                  onClick={() => diagnostics.toggleOverlay(kind)}
                >
                  {kind === 'clipping' ? (
                    <span aria-hidden="true">▲</span>
                  ) : (
                    <Eye size={13} aria-hidden="true" />
                  )}
                </button>
              )
            })}
          {!regional && tools.hdr && (
            <>
              <button
                aria-label="Show HDR ranges"
                aria-pressed={tools.hdrRanges}
                disabled={!ready}
                title="Show HDR content brightness ranges. Red indicates content luminance above reported display headroom."
                onClick={() => tools.update({ hdrRanges: !tools.hdrRanges })}
              >
                <Eye size={13} aria-hidden="true" />
              </button>
              <button
                aria-label="Canvas channel clipping"
                aria-describedby={tools.clippingError ? clippingStatusId : undefined}
                aria-pressed={!!(tools.hdrOverlay & 1)}
                title="Canvas channel clipping"
                onClick={() => tools.update({ hdrOverlay: tools.hdrOverlay ^ 1 })}
              >
                <span aria-hidden="true">▲</span>
              </button>
            </>
          )}
          {!regional && !tools.hdr && (
            <div className={styles.indicators}>
              {(['shadows', 'highlights'] as const).map((kind) => {
                const count = data
                  ? kind === 'shadows'
                    ? data.shadowClipped
                    : data.highlightClipped
                  : 0
                return (
                  <button
                    key={kind}
                    disabled={!ready}
                    aria-describedby={tools.clippingError ? clippingStatusId : undefined}
                    aria-pressed={tools[kind]}
                    aria-label={`${kind === 'shadows' ? 'Shadow' : 'Highlight'} clipping`}
                    title={`${count} sampled pixels (${percent(count)} approximately). SDR display endpoints; not proof of lost RAW sensor data.`}
                    onPointerEnter={() => tools.update({ hover: kind })}
                    onPointerLeave={() => tools.update({ hover: null })}
                    onFocus={() => tools.update({ hover: kind })}
                    onBlur={() => tools.update({ hover: null })}
                    onClick={() => tools.update({ [kind]: !tools[kind] })}
                  >
                    <span aria-hidden="true">{kind === 'shadows' ? '◀' : '▶'}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      }
      bodyClassName={styles.content}
      bodyProps={{
        'data-edit-serial': hdr?.editSerial,
        'data-preview-samples': preview?.visiblePixels,
        'data-samples': regional ? analysis?.visiblePixels : hdr?.visiblePixels,
        'aria-busy': !!pending,
        'data-pending': !!pending,
        'data-diagnostics-selection': regional ? diagnostics.scope : undefined,
        'data-diagnostics-revision': diagnostics.result?.revision,
      }}
    >
      <figure className={styles.figure}>
        <svg
          className={styles.plot}
          data-fit-edit-serial={fitSerial}
          viewBox="0 0 256 96"
          preserveAspectRatio="none"
          role="slider"
          tabIndex={0}
          aria-label="Histogram tonal value"
          aria-valuemin={0}
          aria-valuemax={bins - 1}
          aria-valuenow={activeBin}
          aria-valuetext={readout}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            setBin(
              Math.max(
                0,
                Math.min(bins - 1, Math.floor(((event.clientX - box.left) / box.width) * bins)),
              ),
            )
          }}
          onKeyDown={(event) => {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
              event.preventDefault()
              setBin(
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? bins - 1
                    : Math.max(
                        0,
                        Math.min(bins - 1, activeBin + (event.key === 'ArrowLeft' ? -1 : 1)),
                      ),
              )
            }
          }}
        >
          {[24, 48, 72].map((y) => (
            <line key={y} x1="0" x2="256" y1={y} y2={y} stroke="#333" strokeWidth="0.5" />
          ))}
          {hdrScale && (
            <>
              <rect x="128" y="0" width="128" height="96" fill="#fff" fillOpacity="0.025" />
              <line x1="128" x2="128" y1="0" y2="96" stroke="#888" strokeWidth="0.6" />
              {[1, 2, 3, 4].map((stop) => (
                <g key={stop}>
                  <line
                    x1={128 + (stop / 4) * 128}
                    x2={128 + (stop / 4) * 128}
                    y1="0"
                    y2="96"
                    stroke="#555"
                    strokeWidth="0.4"
                  />
                  <text x={126 + (stop / 4) * 128} y="10" textAnchor="end" fill="#aaa" fontSize="8">
                    +{stop}
                  </text>
                </g>
              ))}
              {descriptor?.displayLimitStops != null && (
                <line
                  x1={128 + (Math.min(4, descriptor.displayLimitStops) / 4) * 128}
                  x2={128 + (Math.min(4, descriptor.displayLimitStops) / 4) * 128}
                  y1="12"
                  y2="96"
                  stroke="#ddd"
                  strokeDasharray="2 2"
                  strokeWidth="0.7"
                >
                  <title>Current display limit</title>
                </line>
              )}
              <text x="126" y="92" textAnchor="end" fill="#aaa" fontSize="8">
                White
              </text>
              <text x="130" y="92" fill="#aaa" fontSize="8">
                HDR
              </text>
            </>
          )}
          {[0, 1, 2].map((c) => (
            <path
              key={c}
              ref={(path) => {
                paths.current[c] = path
              }}
              fill={['#d97676', '#75b483', '#779aca'][c]}
              fillOpacity="0.3"
              stroke={['#d97676', '#75b483', '#779aca'][c]}
              strokeWidth="0.8"
            />
          ))}
          <line
            x1={(activeBin * 256) / bins}
            x2={(activeBin * 256) / bins}
            y1={0}
            y2={96}
            stroke="#aaa"
            strokeWidth="0.5"
          />
        </svg>
        <figcaption className={styles.caption}>
          <span className={styles.status} role="status" title={error}>
            {status}
          </span>
          {regional && diagnostics.error && (
            <button
              type="button"
              className={styles.retry}
              aria-label="Retry diagnostics"
              title="Retry diagnostics"
              onClick={diagnostics.retry}
            >
              <RotateCw size={11} aria-hidden="true" />
            </button>
          )}
          {regional && diagnostics.result && (
            <DiagnosticDetails result={diagnostics.result} overlay={diagnostics.overlay} />
          )}
          {!regional && tools.hdr && tools.hdrRanges && (
            <details className={styles.legendDetails}>
              <summary aria-label="HDR range legend" title="HDR range legend">
                ⓘ
              </summary>
              <div className={styles.legend} aria-label="HDR range legend">
                <span>
                  <i style={{ background: '#00ffff' }} />
                  White–+1 stop
                </span>
                <span>
                  <i style={{ background: '#0000ff' }} />
                  +1–+2 stops
                </span>
                <span>
                  <i style={{ background: '#9900ff' }} />
                  +2–+3 stops
                </span>
                <span>
                  <i style={{ background: '#ff00ff' }} />
                  Above +3 stops
                </span>
                <span className={styles.displayLimit}>
                  <i />
                  Red: above current display headroom
                </span>
              </div>
            </details>
          )}

          {!regional && tools.clippingError && (
            <span
              id={clippingStatusId}
              className={styles.clippingStatus}
              role="status"
              aria-label="Clipping overlay status"
              title={tools.clippingError}
            >
              Clipping overlay unavailable.
            </span>
          )}
        </figcaption>
      </figure>
    </InspectorSection>
  )
}

const warningColors: Record<string, string> = {
  red: '#ff0000',
  blue: '#0000ff',
  magenta: '#ff00ff',
  cyan: '#00ffff',
}

function DiagnosticDetails({
  result,
  overlay,
}: {
  result: PhotoDiagnosticsResult
  overlay?: DiagnosticImage['label']
}) {
  const { clipping, aboveWhite, sourceSaturation, target } = result
  const format = (value: number | null) => value?.toLocaleString() ?? 'Unavailable'
  const legend = result.images.find((image) => image.label === overlay)?.legend
  return (
    <details className={styles.legendDetails}>
      <summary aria-label="Diagnostic details" title="Diagnostic details">
        ⓘ
      </summary>
      <div
        className={`${styles.legend} ${styles.diagnosticLegend}`}
        aria-label="Diagnostic details"
      >
        {clipping.status === 'available' ? (
          'output' in clipping.value.counts ? (
            <span>HDR output clipping {format(clipping.value.counts.output)} pixels</span>
          ) : (
            <>
              <span>SDR highlight clipping {format(clipping.value.counts.highlights)} pixels</span>
              <span>SDR shadow clipping {format(clipping.value.counts.shadows)} pixels</span>
            </>
          )
        ) : (
          <span>{clipping.reason}</span>
        )}
        {aboveWhite.status === 'available' ? (
          <>
            <span>Above HDR reference white {format(aboveWhite.value.count)} pixels</span>
            <span>Exceeding reported headroom {format(aboveWhite.value.exceedingHeadroom)}</span>
            <span>HDR gamut limited {format(aboveWhite.value.gamutLimited)}</span>
          </>
        ) : (
          <span>{aboveWhite.reason}</span>
        )}
        {target.headroom !== null && (
          <span>Reported display headroom {target.headroom.toFixed(2)}×</span>
        )}
        {sourceSaturation.status === 'available' ? (
          <span>
            Source saturation {format(sourceSaturation.value.saturatedSites)} of{' '}
            {format(sourceSaturation.value.totalSites)} sensor sites
          </span>
        ) : (
          <span>{sourceSaturation.reason}</span>
        )}
        {legend &&
          Object.entries(legend).map(([color, warning]) => (
            <span key={color}>
              <i aria-hidden="true" style={{ background: warningColors[color] }} />
              {warning}
            </span>
          ))}
        {result.imagesUnavailable && <span>{result.imagesUnavailable}</span>}
      </div>
    </details>
  )
}
