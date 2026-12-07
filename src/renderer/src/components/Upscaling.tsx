import { useEffect, useRef, useState } from 'react'
import { Link2 } from 'lucide-react'
import type { CropSize } from '../../../shared/crop'
import { nativeUpscaling, scaledCropSize, workingSize } from '../../../shared/upscaling'
import type { EditController } from '../hooks/useEdits'
import { Button } from './ui/Controls'
import styles from './Upscaling.module.css'

type Field = 'scale' | 'width' | 'height'
const dimensions = (size: CropSize) =>
  `${size.width.toLocaleString()} × ${size.height.toLocaleString()} px`

export function Upscaling({
  active,
  disabled,
  edits,
}: {
  active: boolean
  disabled: boolean
  edits: EditController
}) {
  const state = edits.state
  const id = state?.photoId,
    revision = state?.revision
  const [context, setContext] = useState<CropSize>()
  const [draft, setDraft] = useState<{ field: Field; text: string }>()
  const [error, setError] = useState(''),
    [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => {
    if (!active || !id || revision === undefined) return
    let current = true
    void window.irodori.getCropContext(id, revision).then(
      (value) => {
        if (current) {
          setContext({ width: value.geometry.width, height: value.geometry.height })
          setError('')
        }
      },
      (reason) => {
        if (current) setError(String(reason))
      },
    )
    return () => {
      current = false
    }
  }, [active, id, revision, attempt])
  useEffect(() => () => pending.current?.abort(), [id])
  const committed = state?.settings.upscaling ?? nativeUpscaling
  const current = context ? scaledCropSize(context, committed.scale) : undefined
  const value = draft ? (draft.text.trim() ? Number(draft.text) : NaN) : committed.scale
  const scale = draft && draft.field !== 'scale' && context ? value / context[draft.field] : value
  let proposed: CropSize | undefined,
    validation = ''
  if (context) {
    try {
      if (draft && draft.field !== 'scale' && !Number.isSafeInteger(value))
        throw new Error('Enter a whole number of pixels.')
      proposed = workingSize(context, { ...nativeUpscaling, scale })
    } catch (reason) {
      validation = reason instanceof Error ? reason.message : String(reason)
    }
  }
  const apply = async (target: number) => {
    if (pending.current || !state) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      await edits.commitPatch(
        { upscaling: { ...nativeUpscaling, scale: target } },
        controller.signal,
        revision,
      )
    } catch (reason) {
      if (!controller.signal.aborted) setError(String(reason))
    } finally {
      pending.current = null
      setBusy(false)
    }
  }
  const locked = disabled || !context || edits.saving || busy
  return (
    <section className={styles.panel} aria-labelledby="upscaling-title">
      <h2 id="upscaling-title">Upscaling</h2>
      {!id ? (
        <p>Select a photograph to set its working size.</p>
      ) : (
        <>
          <p>GPU Lanczos3</p>
          <dl>
            <dt>Current</dt>
            <dd data-selectable-text>{current ? dimensions(current) : '…'}</dd>
            <dt>Proposed</dt>
            <dd data-selectable-text>{proposed ? dimensions(proposed) : '—'}</dd>
          </dl>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!locked && proposed && scale !== committed.scale) void apply(scale)
            }}
          >
            <div className={styles.fields}>
              {(['scale', 'width', 'height'] as const).map((field) => (
                <label key={field}>
                  {field === 'scale'
                    ? 'Scale (×)'
                    : field === 'width'
                      ? 'Width (px)'
                      : 'Height (px)'}
                  <input
                    type="number"
                    step={field === 'scale' ? 'any' : 1}
                    min={field === 'scale' ? 1 : context?.[field]}
                    max={32768}
                    disabled={locked}
                    value={
                      draft?.field === field
                        ? draft.text
                        : field === 'scale'
                          ? Number.isFinite(scale)
                            ? Number(scale.toFixed(7))
                            : ''
                          : (proposed?.[field] ?? '')
                    }
                    onChange={(event) => {
                      setDraft({ field, text: event.currentTarget.value })
                      setError('')
                    }}
                  />
                </label>
              ))}
            </div>
            <p className={styles.lock}>
              <Link2 size={12} aria-hidden="true" />
              Aspect ratio locked
            </p>
            <div className={styles.actions}>
              <Button
                type="submit"
                variant="primary"
                disabled={locked || !proposed || scale === committed.scale}
              >
                {error && context ? 'Retry' : 'Apply'}
              </Button>
              <Button
                disabled={busy || disabled || edits.saving || (committed.scale === 1 && !draft)}
                onClick={() => {
                  setDraft(undefined)
                  setError('')
                  if (committed.scale !== 1) void apply(1)
                }}
              >
                Reset to 1×
              </Button>
              {busy && <Button onClick={() => pending.current?.abort()}>Cancel</Button>}
            </div>
          </form>
          {busy && (
            <div role="status">
              <progress aria-label="Preparing working image" /> Preparing working image…
            </div>
          )}
          {!context && !error && <p role="status">Reading crop dimensions…</p>}
          {(validation || error) && <p role="alert">{validation || error}</p>}
          {!context && error && <Button onClick={() => setAttempt((n) => n + 1)}>Retry</Button>}
        </>
      )}
    </section>
  )
}
