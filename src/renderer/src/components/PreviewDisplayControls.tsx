import { useEffect, useRef } from 'react'
import { Info } from 'lucide-react'
import type { DisplayTarget } from '../../../shared/hdr'
import { authoredGainMap } from '../../../shared/lens'
import type { PreviewPreference } from '../../../shared/hdr-display'
import styles from './PreviewDisplayControls.module.css'

export function PreviewDisplayControls({
  onPreferenceChange,
  target,
  photoId,
  previewTargetGeneration,
  hdr,
  heic,
  hdrJpeg,
}: {
  onPreferenceChange: (preference: PreviewPreference) => void
  target: DisplayTarget
  photoId?: string
  previewTargetGeneration?: number
  hdr: boolean
  heic?: import('../../../shared/lens').ProcessingMetadata['heic']
  hdrJpeg?: import('../../../shared/lens').ProcessingMetadata['hdrJpeg']
}) {
  const details = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (details.current && !details.current.contains(event.target as Node))
        details.current.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])
  const presentation =
    target.presentation?.photoId === photoId &&
    target.presentation?.targetGeneration === target.generation
      ? target.presentation
      : undefined
  const presented = presentation?.stage === 'presented' ? presentation : undefined
  // The display mode is already known when the matching preview fences.
  // This is not a native-ready report or a claim about processing precision.
  const preview =
    !presented &&
    presentation?.stage !== 'failed' &&
    !!photoId &&
    previewTargetGeneration === target.generation
  const mode = presented?.mode ?? (preview ? target.mode : undefined)
  const gainMap = authoredGainMap({ heic, hdrJpeg })
  const fallback =
    mode === 'sdr' &&
    (presented?.backend === 'canvas2d-hdr-sdr' || ((hdr || gainMap) && target.requested === 'hdr'))
  const colorSpace = presented?.backend === 'webgpu-hdr' ? target.colorSpace : 'sRGB'
  const precision = presented?.backend === 'webgpu-hdr' ? 'Float32' : '8-bit'
  const label = fallback
    ? 'SDR fallback'
    : mode
      ? mode.toUpperCase()
      : presentation?.stage === 'failed'
        ? 'Unavailable'
        : photoId
          ? 'Loading'
          : 'SDR'
  const reason =
    gainMap?.state === 'sdr-only'
      ? gainMap.reason
      : !hdr
        ? 'Display-referred image.'
        : presentation?.reason || target.reason
  const caps = target.capabilities
  return (
    <div className={styles.container}>
      <select
        aria-label="Preview display mode"
        title="Preview display mode"
        value={target.requested}
        onChange={(event) => onPreferenceChange(event.target.value as PreviewPreference)}
      >
        {(['auto', 'sdr', 'hdr'] as const).map((preference) => {
          const name = preference === 'auto' ? 'Auto' : preference.toUpperCase()
          return (
            <option key={preference} value={preference}>
              {photoId && target.requested === preference && name !== label
                ? `${name} · ${label}`
                : name}
            </option>
          )
        })}
      </select>
      <details
        ref={details}
        className={styles.details}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && details.current?.open) {
            event.stopPropagation()
            details.current.open = false
            details.current.querySelector('summary')?.focus()
          }
        }}
      >
        <summary aria-label="Display details" aria-description={label} title="Display details">
          <Info size={15} aria-hidden="true" />
        </summary>
        <div className={styles.panel}>
          <div data-selectable-text tabIndex={0} aria-label="Display diagnostics">
            <strong>Display details</strong>
            <p>
              Requested: {target.requested.toUpperCase()} · Presented:{' '}
              {mode?.toUpperCase() ?? 'No frame yet'}
            </p>
            <p>{reason}</p>
            {heic && (
              <p>
                HEIC · {heic.bitDepth}-bit primary ·{' '}
                {heic.gainMap?.state === 'supported'
                  ? `${heic.gainMap.encoding === 'apple-heic' ? 'Apple' : 'ISO'} HDR gain map · ${heic.gainMap.headroom.toFixed(2)}× headroom`
                  : 'SDR'}
              </p>
            )}
            {hdrJpeg?.state === 'supported' && (
              <p>ISO HDR JPEG · Authored HDR and SDR renditions.</p>
            )}
            <p>
              Frame:{' '}
              {preview
                ? `${target.colorSpace} · Edited preview`
                : presented
                  ? `${colorSpace} · ${precision}`
                  : !photoId || presentation?.stage === 'failed'
                    ? 'Unavailable'
                    : 'Preparing'}
            </p>
            <p>
              Monitor: {caps?.monitor?.label ?? 'Unavailable'}
              {caps?.monitor &&
                ` · ${caps.monitor.width} × ${caps.monitor.height} · ${caps.monitor.scale}× scale`}
            </p>
            <p>
              Reported headroom:{' '}
              {caps?.headroomStops === null || caps?.headroomStops === undefined
                ? 'Unavailable'
                : `${caps.headroomStops.toFixed(3)} stops (${(2 ** caps.headroomStops).toFixed(2)}×)`}
            </p>
            <p>
              Adapter:{' '}
              {caps?.adapter
                ? [caps.adapter.vendor, caps.adapter.architecture, caps.adapter.description]
                    .filter(Boolean)
                    .join(' · ')
                : 'Unavailable'}
            </p>
            <p>
              Extended canvas: {caps?.extended ? 'Supported' : 'Unavailable'} · Permission:{' '}
              {caps?.permission ?? 'Unknown'}
            </p>
            <p>
              Renderer: {preview ? 'webgpu-hdr' : (presentation?.backend ?? 'Preparing')} · Target
              generation: {target.generation}
            </p>
            <p>Physical luminance is unverified.</p>
          </div>
        </div>
      </details>
    </div>
  )
}
