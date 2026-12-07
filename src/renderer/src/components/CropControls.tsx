import { useState } from 'react'
import { Crop, RotateCcw, RotateCw } from 'lucide-react'
import type { CropController } from '../hooks/useCrop'
import { quarterTurnedSize, type CropSettings, type CropSize } from '../../../shared/crop'
import { AdjustmentInput } from './AdjustmentInput'
import styles from './CropControls.module.css'

const ratios = [
  ['1:1', 1],
  ['4:3', 4 / 3],
  ['3:2', 3 / 2],
  ['16:9', 16 / 9],
] as const
const closeRatio = (a: number | null, b: number) => a !== null && Math.abs(a - b) <= 1e-12 * b

export function CropControls({
  crop,
  settings,
  source,
  textureActive = false,
}: {
  crop: CropController
  settings?: CropSettings
  source?: CropSize
  textureActive?: boolean
}) {
  const [custom, setCustom] = useState(false)
  const draft = crop.draft,
    context = crop.context,
    value = draft ?? settings,
    nativeSize = context?.source ?? source,
    turned = nativeSize && value ? quarterTurnedSize(nativeSize, value.quarterTurns) : null,
    originalRatio = turned ? turned.width / turned.height : 1,
    disabled = !crop.active || crop.pending || crop.stale,
    aspectValue =
      !value || value.aspectRatio === null
        ? 'free'
        : custom
          ? 'custom'
          : closeRatio(value.aspectRatio, originalRatio)
            ? 'original'
            : (ratios.find(([, ratio]) => closeRatio(value.aspectRatio, ratio))?.[0] ?? 'custom')
  return (
    <div className={styles.tool}>
      {value && (
        <>
          <label className={styles.aspect}>
            Aspect ratio
            <select
              value={aspectValue}
              disabled={disabled}
              onChange={(event) => {
                const next = event.currentTarget.value
                setCustom(next === 'custom')
                crop.aspect(
                  next === 'free'
                    ? null
                    : next === 'original'
                      ? originalRatio
                      : next === 'custom'
                        ? (value.aspectRatio ?? 3 / 2)
                        : ratios.find(([label]) => label === next)![1],
                )
              }}
            >
              <option value="free">Free</option>
              <option value="original">Original</option>
              {ratios.map(([label]) => (
                <option key={label} value={label}>
                  {label}
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
          </label>
          {aspectValue === 'custom' && (
            <AdjustmentInput
              label="Custom ratio"
              value={value.aspectRatio!}
              min={0.000001}
              max={32768}
              step={0.000001}
              precision={6}
              unit=":1"
              resetKey={crop.epoch}
              disabled={disabled}
              onChange={(value) => crop.aspect(value, true)}
              onCommit={crop.commitGesture}
              onCancel={crop.cancelGesture}
            />
          )}
          <div className={styles.actions} role="group" aria-label="Rotate crop">
            <button
              type="button"
              aria-label="Rotate crop counterclockwise"
              disabled={disabled}
              onClick={() => crop.rotate(-1)}
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              aria-label="Rotate crop clockwise"
              disabled={disabled}
              onClick={() => crop.rotate(1)}
            >
              <RotateCw size={13} />
            </button>
            <span>{value.quarterTurns * 90}°</span>
          </div>
          <AdjustmentInput
            label="Straighten"
            value={value.angle}
            min={-45}
            max={45}
            step={0.01}
            precision={2}
            unit="°"
            resetKey={crop.epoch}
            disabled={disabled}
            onChange={(value) => crop.field('angle', value)}
            onCommit={crop.commitGesture}
            onCancel={crop.cancelGesture}
          />
        </>
      )}
      <button
        type="button"
        disabled={!crop.supported || crop.pending}
        aria-pressed={crop.active}
        onClick={() => (crop.active ? crop.cancel() : void crop.start())}
      >
        <Crop size={13} aria-hidden="true" /> Crop and straighten
      </button>
      {crop.active && draft && context && turned && (
        <div className={styles.controls}>
          <p id="crop-instructions">
            Drag the frame or its corners. Arrow keys move a focused handle; Shift moves ten pixels.
            Apply accepts the shown framing.
          </p>
          {(['centerX', 'centerY', 'width', 'height'] as const).map((key) => {
            const horizontal = key === 'centerX' || key === 'width',
              size = horizontal ? turned.width : turned.height,
              position = key === 'centerX' || key === 'centerY'
            return (
              <AdjustmentInput
                key={key}
                label={
                  {
                    centerX: 'Crop center X',
                    centerY: 'Crop center Y',
                    width: 'Crop width',
                    height: 'Crop height',
                  }[key]
                }
                value={draft[key] * size}
                min={position ? 0.5 : 1}
                max={position ? size - 0.5 : size}
                step={0.01}
                precision={2}
                unit="px"
                resetKey={crop.epoch}
                disabled={disabled}
                onChange={(value) => crop.field(key, value)}
                onCommit={crop.commitGesture}
                onCancel={crop.cancelGesture}
              />
            )
          })}
          <p role="status">
            {crop.pending
              ? 'Applying crop…'
              : `${crop.geometry!.width} × ${crop.geometry!.height} pixels`}
          </p>
          <p>
            Angle, size and aspect changes fit the frame inside the photo. Originals remain
            preserved.
          </p>
          <div className={styles.actions}>
            <button type="button" disabled={disabled} onClick={crop.reset}>
              Reset crop
            </button>
            <button
              type="button"
              disabled={disabled || (!!crop.error && !crop.retryable)}
              onClick={() => void crop.apply()}
            >
              {crop.retryable ? 'Retry crop' : 'Apply crop'}
            </button>
            <button type="button" onClick={crop.applying ? crop.cancelPreparation : crop.cancel}>
              Cancel crop
            </button>
          </div>
        </div>
      )}
      {crop.error && (
        <p className={styles.error} role="alert">
          {crop.error}
        </p>
      )}
      {!crop.active && crop.pending && <p role="status">Preparing crop…</p>}
      {crop.active && textureActive && (
        <p className={styles.hint}>Texture preview resumes after applying crop.</p>
      )}
    </div>
  )
}
