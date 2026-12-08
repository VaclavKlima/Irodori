import { useLayoutEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Pencil, ScanSearch, Trash2 } from 'lucide-react'
import { maskCapabilities } from '../../../shared/masks'
import { retouchLimits, type RetouchRepair } from '../../../shared/retouch'
import type { RetouchController } from '../hooks/useRetouch'
import type { ObjectSelectionController } from '../hooks/useObjectSelection'
import { AdjustmentInput } from './AdjustmentInput'
import { ObjectSelectionControls } from './ObjectSelection'
import { Button, IconButton } from './ui/Controls'
import styles from './Retouch.module.css'

const phaseText = {
  connecting: 'Connecting to Codex…',
  generating: 'Generating repair…',
  validating: 'Checking candidate…',
  matching: 'Matching surrounding color…',
  ready: 'Candidate ready.',
  cancelled: 'Generation cancelled. The reviewed inputs are ready to retry.',
  failed: 'Generation failed.',
}
const operationText = {
  prepare: 'Preparing repair coverage…',
  texture: 'Console is reviewing the texture…',
  'color-match': 'Updating color match…',
  preview: 'Rendering candidate…',
  apply: 'Saving repair…',
  update: 'Updating repair…',
  preference: 'Saving prototype preference…',
}

function RetouchNumber({
  onChange,
  ...props
}: {
  label: string
  unit: string
  value: number
  min: number
  max: number
  step: number
  precision: number
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState<number | null>(null)
  const pending = useRef<number | null>(null)
  return (
    <AdjustmentInput
      {...props}
      value={draft ?? props.value}
      onChange={(value) => {
        pending.current = value
        setDraft(value)
      }}
      onCommit={() => {
        if (pending.current !== null) onChange(pending.current)
        pending.current = null
        setDraft(null)
      }}
      onCancel={() => {
        pending.current = null
        setDraft(null)
      }}
    />
  )
}

function RepairRow({ repair, retouch }: { repair: RetouchRepair; retouch: RetouchController }) {
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState(repair.name)
  const rename = useRef<HTMLButtonElement>(null)
  const restoreNameFocus = () => requestAnimationFrame(() => rename.current?.focus())
  const label = repair.name
  return (
    <li className={styles.repair}>
      <IconButton
        icon={repair.enabled ? Eye : EyeOff}
        label={`${repair.enabled ? 'Hide' : 'Show'} ${label}`}
        disabled={!retouch.canUpdate}
        onClick={() => void retouch.update(repair.id, { enabled: !repair.enabled })}
      />
      {renaming ? (
        <form
          className={styles.repairName}
          onSubmit={(event) => {
            event.preventDefault()
            const next = name.trim()
            if (!next) return
            setRenaming(false)
            if (next !== repair.name) void retouch.update(repair.id, { name: next })
            restoreNameFocus()
          }}
        >
          <input
            type="text"
            aria-label={`Rename ${label}`}
            value={name}
            maxLength={retouchLimits.name}
            ref={(input) => {
              if (input && input !== document.activeElement) {
                input.focus()
                input.select()
              }
            }}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              setRenaming(false)
              restoreNameFocus()
            }}
          />
          <Button disabled={!name.trim()} type="submit">
            Save
          </Button>
        </form>
      ) : (
        <Button
          variant="quiet"
          className={styles.refine}
          title={`Refine ${label}`}
          disabled={!retouch.canUpdate}
          onClick={() => retouch.start(undefined, repair)}
        >
          {label}
        </Button>
      )}
      {!renaming && (
        <>
          <IconButton
            ref={rename}
            icon={Pencil}
            label={`Rename ${label}`}
            disabled={!retouch.canUpdate}
            onClick={() => {
              setName(repair.name)
              setRenaming(true)
            }}
          />
          <IconButton
            icon={Trash2}
            label={`Remove ${label}`}
            disabled={!retouch.canUpdate}
            onClick={() => void retouch.update(repair.id, { remove: true })}
          />
        </>
      )}
    </li>
  )
}

export function RetouchComparison({ retouch }: { retouch: RetouchController }) {
  if (!retouch.active || !retouch.textureReview) return null
  const display = retouch.session?.display
  return (
    <div className={styles.comparison} role="group" aria-label="Repair comparison">
      {(
        [
          ['original', 'Original'],
          ['fill', 'Current fill'],
          ['refined', 'Refined'],
        ] as const
      ).map(([variant, label]) => (
        <Button
          key={variant}
          aria-pressed={!!display?.candidate && display.presented && display.variant === variant}
          disabled={
            !!retouch.operation || (variant === 'refined' && !retouch.session?.texture?.available)
          }
          onClick={() => void retouch.changeVariant(variant)}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}

export function Retouch({
  retouch,
  selection,
}: {
  retouch: RetouchController
  selection?: ObjectSelectionController
}) {
  const { area, session, prepared, operation, status } = retouch
  const progress = session?.progress
  const display = session?.display
  const draft = session?.draft
  const sourceAction = useRef<HTMLButtonElement | null>(null)
  const nextAction = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const source = sourceAction.current
    const next = nextAction.current
    const focus = document.activeElement
    if (!source || !next || next.disabled || next === source || next.closest('[hidden]')) return
    if (focus !== source && focus !== document.body) {
      sourceAction.current = null
      return
    }
    next.focus()
    sourceAction.current = next
  }, [operation, prepared?.id, prepared?.hasCandidate, display?.presented])
  const hasTarget =
    !!draft &&
    (!!draft.repairId ||
      !!draft.target.source ||
      draft.target.strokes.some((stroke) => stroke.mode === 'add'))
  const hasPreviousCandidate = !!draft?.repairId || !!session?.preparation?.response.hasCandidate
  const scaled = prepared && prepared.providerSide < prepared.bounds.size ? prepared : undefined
  const busy = !!operation
  const selecting = !!selection?.active
  const rawReviewNote =
    status?.source === 'sony-raw-hdr' && (status.enabled || draft)
      ? retouch.sdrReviewBlocked
        ? 'Choose SDR in the preview toolbar to generate and review a repair.'
        : 'Review uses SDR. Apply saves the repair in the HDR edit.'
      : undefined
  const focusPhoto = () =>
    document.querySelector<HTMLElement>('[data-testid="main-preview"]')?.focus()
  const startObject = () => {
    if (!session) retouch.start()
    retouch.setBrushMode(null)
    retouch.setCandidateShown(false)
    void selection?.start()
  }
  return (
    <section className={styles.retouch} aria-label="Retouch tools">
      <h2>Retouch</h2>
      {status && (status.available || status.enabled) && !session && (
        <label className={styles.toggle}>
          <input
            type="checkbox"
            checked={status.enabled}
            disabled={busy}
            onChange={(event) => void retouch.changeEnabled(event.target.checked)}
          />
          Enable Retouch prototype
        </label>
      )}
      {!draft && rawReviewNote && <p className={styles.note}>{rawReviewNote}</p>}
      {!session && status?.available && status.source === 'sdr-raster' && (
        <p className={styles.note}>Generation requires an opaque image.</p>
      )}
      {!session && status?.reason && <p className={styles.note}>{status.reason}</p>}
      {retouch.repairs.length > 0 && (
        <ol className={styles.repairs} aria-label="Saved repairs">
          {retouch.repairs.map((repair) => (
            <RepairRow key={repair.id} repair={repair} retouch={retouch} />
          ))}
        </ol>
      )}
      {!draft && status?.enabled && status.available && (
        <div className={styles.actions}>
          <Button
            disabled={!retouch.canStart}
            onClick={() => {
              retouch.start()
              focusPhoto()
            }}
          >
            Brush
          </Button>
          <Button
            leadingIcon={ScanSearch}
            disabled={!retouch.canStart || !selection?.available}
            onClick={startObject}
          >
            Select object
          </Button>
        </div>
      )}
      {draft && (
        <>
          <div className={styles.actions} role="group" aria-label="Retouch mode">
            {(['remove', 'fill'] as const).map((mode) => (
              <Button
                key={mode}
                aria-pressed={draft.mode === mode}
                disabled={busy || selecting || !status?.enabled}
                onClick={() => retouch.changeDraft({ mode })}
              >
                {mode === 'remove' ? 'Remove' : 'Fill'}
              </Button>
            ))}
          </div>
          <label className={styles.field}>
            {draft.mode === 'fill' ? 'Fill prompt' : 'Removal instruction (optional)'}
            <textarea
              rows={2}
              maxLength={retouchLimits.prompt}
              value={draft.prompt}
              readOnly={busy || selecting || !status?.enabled}
              onChange={(event) => retouch.changeDraft({ prompt: event.target.value })}
            />
          </label>
          <div className={styles.actions} role="group" aria-label="Coverage area">
            <Button
              aria-pressed={area === 'target'}
              disabled={busy || selecting}
              onClick={() => retouch.setArea('target')}
            >
              <span className={styles.targetSwatch} aria-hidden="true" /> Repair area
            </Button>
            <Button
              aria-pressed={area === 'protect'}
              disabled={busy || selecting}
              onClick={() => retouch.setArea('protect')}
            >
              <span className={styles.protectSwatch} aria-hidden="true" /> Protect
            </Button>
          </div>
          {selecting && selection ? (
            <ObjectSelectionControls selection={selection} forRetouch />
          ) : (
            <>
              <div className={styles.actions} role="group" aria-label="Retouch coverage tools">
                {(['add', 'subtract'] as const).map((mode) => (
                  <Button
                    key={mode}
                    aria-pressed={retouch.brushMode === mode}
                    disabled={busy}
                    onClick={() => {
                      retouch.setBrushMode(retouch.brushMode === mode ? null : mode)
                      if (retouch.brushMode !== mode) focusPhoto()
                    }}
                  >
                    {mode === 'add' ? 'Paint' : 'Erase'}
                  </Button>
                ))}
                <Button
                  disabled={busy || !selection?.available || (area === 'protect' && !hasTarget)}
                  onClick={startObject}
                >
                  Select object
                </Button>
              </div>
              {retouch.brushMode && (
                <>
                  <RetouchNumber
                    label="Brush size"
                    unit="%"
                    min={0.1}
                    max={100}
                    step={0.1}
                    precision={1}
                    value={retouch.size}
                    onChange={retouch.setSize}
                  />
                  <RetouchNumber
                    label="Brush feather"
                    unit="%"
                    min={0}
                    max={100}
                    step={1}
                    precision={0}
                    value={retouch.feather}
                    onChange={retouch.setFeather}
                  />
                  <p className={styles.note}>
                    Arrow keys move the brush. Space starts or finishes a stroke. Escape cancels the
                    stroke.
                  </p>
                </>
              )}
              <RetouchNumber
                key={`${draft.photoId}:${draft.repairId ?? 'new'}:${area}`}
                label="Feather"
                unit="px"
                min={maskCapabilities.edge.featherPx.min}
                max={maskCapabilities.edge.featherPx.max}
                step={maskCapabilities.edge.featherPx.step}
                precision={1}
                value={draft[area].featherPx}
                disabled={busy}
                onChange={(featherPx) =>
                  retouch.changeDraft({ [area]: { ...draft[area], featherPx } })
                }
              />
            </>
          )}
          {prepared && !prepared.hasCandidate && (
            <div className={styles.context} role="group" aria-label="Codex inputs">
              <figure>
                <img src={prepared.contextPng} alt="Exact context crop sent to Codex" />
                <figcaption>Context crop</figcaption>
              </figure>
              <figure>
                <img
                  src={prepared.guidePng}
                  alt="Exact repair and protection guide sent to Codex"
                />
                <figcaption>Coverage guide</figcaption>
              </figure>
            </div>
          )}
          {scaled && (
            <p id="retouch-scaled-input" className={styles.note}>
              Irodori reduces the {scaled.bounds.size} × {scaled.bounds.size} px crop and guide to{' '}
              {scaled.providerSide} × {scaled.providerSide} px. It scales one patch back to the
              original size. Repaired detail may look softer at 100%.
            </p>
          )}
          {prepared && !prepared.hasCandidate && (
            <p className={styles.note}>
              Generate sends this crop and guide to Codex and uses your signed-in account’s Codex
              allowance.
            </p>
          )}
          {rawReviewNote && (
            <p className={styles.note} role={retouch.sdrReviewBlocked ? 'status' : undefined}>
              {rawReviewNote}
            </p>
          )}
          {display && !retouch.textureReview && !retouch.sdrReviewBlocked && (
            <div className={styles.actions} role="group" aria-label="Repair comparison">
              <Button
                aria-pressed={!display.candidate}
                disabled={busy}
                onClick={() => retouch.setCandidateShown(false)}
              >
                Current edit
              </Button>
              <Button
                aria-pressed={display.candidate}
                disabled={busy}
                onClick={() => retouch.setCandidateShown(true)}
              >
                Candidate
              </Button>
            </div>
          )}
          {retouch.textureReview && status?.enabled && (
            <>
              <div className={styles.actions}>
                <Button
                  disabled={busy || selecting}
                  aria-describedby="texture-allowance"
                  onClick={() => void retouch.refineTexture()}
                >
                  Refine texture
                </Button>
                {session?.texture?.available && (
                  <Button
                    disabled={busy || selecting}
                    onClick={() => void retouch.refineTexture(true)}
                  >
                    Discard refinement
                  </Button>
                )}
              </div>
              <p className={styles.note} id="texture-allowance">
                Console can inspect this whole photo at native size using your signed-in account’s
                Codex allowance.
              </p>
              {session?.texture?.message && (
                <p className={styles.note} role="status">
                  {session.texture.message}
                </p>
              )}
            </>
          )}
          {prepared?.canColorMatch && (
            <div className={styles.actions}>
              <Button
                aria-pressed={prepared.colorMatched && !prepared.nativeColorMatched}
                disabled={busy || selecting || retouch.sdrReviewBlocked}
                onClick={() =>
                  void retouch.changeColorMatch(
                    !prepared.colorMatched || !!prepared.nativeColorMatched,
                  )
                }
              >
                Match surrounding color
              </Button>
            </div>
          )}
          {prepared?.hasCandidate && prepared.canNativeColorMatch && (
            <div className={styles.actions}>
              <Button
                aria-pressed={!!prepared.nativeColorMatched}
                disabled={busy || selecting || retouch.sdrReviewBlocked}
                onClick={() =>
                  void retouch.changeColorMatch(prepared.nativeColorMatched ? 'previous' : 'native')
                }
              >
                Compare native seam match
              </Button>
            </div>
          )}
          {session?.colorMatchError ? (
            <p role="alert" className={styles.error}>
              {session.colorMatchError}
            </p>
          ) : (
            prepared?.nativeColorMatched &&
            display?.presented &&
            display.candidate && (
              <p role="status" className={styles.note}>
                Showing native seam match.
              </p>
            )
          )}
          {prepared?.colorMatched && !prepared.canColorMatch && !prepared.nativeColorMatched && (
            <p className={styles.note}>Surrounding color matched.</p>
          )}
          {prepared?.hasCandidate &&
            !prepared.colorMatched &&
            !retouch.error &&
            progress?.phase === 'ready' &&
            progress.message && (
              <p className={styles.note} role="status">
                {progress.message}
              </p>
            )}
          <div className={styles.actions}>
            {!prepared && (
              <Button
                ref={nextAction}
                variant="primary"
                disabled={!hasTarget || busy || selecting}
                onClick={(event) => {
                  sourceAction.current = event.currentTarget
                  void retouch.review()
                }}
              >
                {hasPreviousCandidate ? 'Review coverage' : 'Review inputs'}
              </Button>
            )}
            {prepared && !prepared.hasCandidate && operation !== 'generate' && (
              <Button
                ref={nextAction}
                variant="primary"
                aria-describedby={scaled ? 'retouch-scaled-input' : undefined}
                disabled={!retouch.canGenerate || selecting}
                onClick={(event) => {
                  sourceAction.current = event.currentTarget
                  void retouch.generate()
                }}
              >
                {progress?.phase === 'failed' || progress?.phase === 'cancelled'
                  ? 'Retry with Codex'
                  : 'Generate with Codex'}
              </Button>
            )}
            {prepared?.hasCandidate && retouch.error && (!display || !display.presented) && (
              <Button disabled={busy || selecting} onClick={retouch.retryPreview}>
                Retry preview
              </Button>
            )}
            {hasPreviousCandidate && (!prepared || prepared.hasCandidate) && status?.enabled && (
              <Button
                disabled={!hasTarget || busy || selecting}
                onClick={(event) => {
                  sourceAction.current = event.currentTarget
                  void retouch.review(true)
                }}
              >
                Regenerate…
              </Button>
            )}
            {prepared?.hasCandidate && (
              <Button
                ref={nextAction}
                variant="primary"
                disabled={
                  busy ||
                  selecting ||
                  retouch.sdrReviewBlocked ||
                  !display?.presented ||
                  !display.candidate ||
                  display.variant === 'original'
                }
                onClick={() => void retouch.apply()}
              >
                {draft.repairId ? 'Save refinement' : 'Apply'}
              </Button>
            )}
            {operation === 'generate' || operation === 'texture' ? (
              <Button ref={nextAction} onClick={retouch.cancelGeneration}>
                Cancel
              </Button>
            ) : (
              <Button
                variant="quiet"
                disabled={operation === 'apply' || selecting}
                onClick={retouch.discard}
              >
                Discard
              </Button>
            )}
          </div>
          {operation === 'generate' && progress && (
            <p role="status" className={styles.note}>
              {phaseText[progress.phase]}
            </p>
          )}
          {operation && operation !== 'generate' && (
            <p role="status" className={styles.note}>
              {operationText[operation]}
            </p>
          )}
          {!operation && progress?.phase === 'cancelled' && (
            <p role="status" className={styles.note}>
              {phaseText.cancelled}
            </p>
          )}
          {!busy && progress?.phase === 'failed' && progress.code === 'sign-in' && (
            <Button onClick={retouch.signIn}>Sign in to Codex</Button>
          )}
        </>
      )}
      {retouch.error && (
        <p role="alert" className={styles.error}>
          {retouch.error}
        </p>
      )}
    </section>
  )
}
