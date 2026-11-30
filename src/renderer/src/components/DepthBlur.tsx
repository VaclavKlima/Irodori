import { useRef, useState } from 'react'
import type { DepthController } from '../hooks/useDepthBlur'
import { depthViews, type DepthControls, type DepthStroke } from '../../../shared/depth-blur'
import { AdjustmentInput } from './AdjustmentInput'
import styles from './DepthBlur.module.css'

/** Keep a numeric gesture local until the shared input commits it. */
function DepthNumber({
  label,
  value,
  min = 0,
  max = 100,
  change,
  disabled,
}: {
  label: string
  value: number
  min?: number
  max?: number
  change: (n: number) => void
  disabled: boolean
}) {
  const [pending, setPending] = useState<number | null>(null),
    latest = useRef<number | null>(null)
  const clear = () => {
    latest.current = null
    setPending(null)
  }
  return (
    <AdjustmentInput
      label={label}
      value={pending ?? value}
      min={min}
      max={max}
      step={1}
      precision={0}
      disabled={disabled}
      onChange={(v) => {
        latest.current = v
        setPending(v)
      }}
      onCommit={() => {
        if (latest.current !== null) change(latest.current)
        clear()
      }}
      onCancel={clear}
    />
  )
}
export function DepthBlur({
  depth,
  available,
  saved,
}: {
  depth: DepthController
  available: boolean
  saved: boolean
}) {
  const { draft, busy, error, brush } = depth
  const locked = busy || draft?.owner === 'console'
  const change = (patch: Partial<DepthControls>) => {
    if (draft) void depth.act({ kind: 'controls', controls: { ...draft.controls, ...patch } })
  }
  return (
    <section className={styles.panel} aria-label="Depth Blur">
      <h2>Depth Blur</h2>
      {!draft ? (
        <>
          <button disabled={!available || busy} onClick={() => void depth.start()}>
            {busy
              ? 'Generating depth…'
              : saved
                ? 'Edit depth map'
                : error
                  ? 'Retry GPU'
                  : 'Generate depth map'}
          </button>
          {busy && <button onClick={depth.cancelOpening}>Cancel</button>}
        </>
      ) : (
        <>
          <div className={styles.choices} role="group" aria-label="Depth view">
            {depthViews.map((v) => (
              <button
                key={v}
                disabled={locked}
                aria-pressed={v === draft.view}
                onClick={() => void depth.act({ kind: 'show', view: v })}
              >
                {v[0].toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>
          <div
            className={styles.legend}
            aria-label={`Protected depth ${draft.controls.far} to ${draft.controls.near}`}
          >
            <i style={{ left: draft.controls.far + '%' }} />
            <i style={{ left: draft.controls.near + '%' }} />
          </div>
          <div className={styles.labels}>
            <span>Far · 0</span>
            <span>
              In focus {draft.controls.far}–{draft.controls.near}
            </span>
            <span>Near · 100</span>
          </div>
          <button
            disabled={locked}
            aria-pressed={depth.tool === 'focus'}
            onClick={() => depth.setTool(depth.tool === 'focus' ? 'brush' : 'focus')}
          >
            Click to focus
          </button>
          <DepthNumber
            label="Focus range · far"
            value={draft.controls.far}
            max={Math.floor(draft.controls.near)}
            disabled={locked}
            change={(far) => change({ far })}
          />
          <DepthNumber
            label="Focus range · near"
            value={draft.controls.near}
            min={Math.ceil(draft.controls.far)}
            disabled={locked}
            change={(near) => change({ near })}
          />
          <DepthNumber
            label="Foreground blur"
            value={draft.controls.foreground}
            disabled={locked}
            change={(foreground) => change({ foreground })}
          />
          <DepthNumber
            label="Background blur"
            value={draft.controls.background}
            disabled={locked}
            change={(background) => change({ background })}
          />
          <label>
            Blur style
            <select
              value={draft.controls.style}
              disabled={locked}
              onChange={(e) => change({ style: e.target.value as DepthControls['style'] })}
            >
              <option value="soft">Soft</option>
              <option value="round">Round bokeh</option>
              <option value="six-blade">Six-blade bokeh</option>
              <option value="motion">Directional motion</option>
            </select>
          </label>
          {draft.controls.style === 'motion' && (
            <DepthNumber
              label="Motion angle"
              min={-180}
              max={180}
              value={draft.controls.angle}
              disabled={locked}
              change={(angle) => change({ angle })}
            />
          )}
          {draft.view !== 'photo' && (
            <>
              <h3>Depth brush</h3>
              <label>
                Brush mode
                <select
                  disabled={locked}
                  value={brush.mode}
                  onChange={(e) => {
                    depth.setBrush({ ...brush, mode: e.target.value as DepthStroke['mode'] })
                    depth.setTool(
                      e.target.value === 'sampled' && depth.sample === null ? 'sample' : 'brush',
                    )
                  }}
                >
                  <option value="add">Add depth (+)</option>
                  <option value="subtract">Subtract depth (−)</option>
                  <option value="sampled">Paint sampled depth</option>
                  <option value="restore">Restore generated depth</option>
                </select>
              </label>
              <button
                disabled={locked}
                aria-pressed={depth.tool === 'sample'}
                onClick={() => depth.setTool('sample')}
              >
                {depth.sample === null
                  ? 'Sample depth'
                  : `Sample depth · ${depth.sample.toFixed(1)}`}
              </button>
              {(['size', 'feather', 'strength'] as const).map((k) => (
                <DepthNumber
                  key={k}
                  label={k === 'size' ? 'Size (px)' : k === 'feather' ? 'Feather' : 'Strength'}
                  min={k === 'size' ? 1 : 0}
                  max={k === 'size' ? 2048 : 100}
                  value={brush[k]}
                  disabled={locked}
                  change={(v) => depth.setBrush({ ...brush, [k]: v })}
                />
              ))}
            </>
          )}
          <div className={styles.choices}>
            <button
              disabled={locked || !draft.canUndo}
              onClick={() => void depth.act({ kind: 'undo' })}
            >
              Undo stroke
            </button>
            <button
              disabled={locked || !draft.canRedo}
              onClick={() => void depth.act({ kind: 'redo' })}
            >
              Redo stroke
            </button>
          </div>
          {draft.owner === 'console' ? (
            <p>Console is editing this depth map.</p>
          ) : (
            <div className={styles.choices}>
              <button disabled={busy} onClick={() => void depth.act({ kind: 'cancel' })}>
                Cancel
              </button>
              <button
                className={styles.apply}
                disabled={busy}
                onClick={() => void depth.act({ kind: 'apply' })}
              >
                Apply
              </button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
