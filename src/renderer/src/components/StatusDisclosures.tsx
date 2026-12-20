import { Activity, TriangleAlert, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import type { EditSaveStatus, PerformanceSample } from '../../../shared/status-bar'
import { Button, IconButton } from './ui/Controls'
import styles from './StatusDisclosures.module.css'

export type StatusPanel = 'tasks' | 'performance' | 'about' | 'notes' | 'update' | 'saves' | null
export interface PanelOwner {
  panel: StatusPanel
  setPanel: Dispatch<SetStateAction<StatusPanel>>
}

export function Disclosure({
  id,
  label,
  trigger,
  leadingAction,
  panel,
  setPanel,
  children,
  testId,
  title = label,
}: PanelOwner & {
  id: Exclude<StatusPanel, 'tasks' | null>
  label: string
  title?: string
  trigger: ReactNode
  leadingAction?: ReactNode
  children: ReactNode
  testId?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const open = panel === id
  const hover = id === 'performance'
  const release = id === 'update' || id === 'about' || id === 'notes'
  useLayoutEffect(() => {
    if (!release || !open) return
    const consolePanel = document.getElementById('agent-console')
    if (!consolePanel) return
    const measure = () =>
      root.current?.style.setProperty('--console-height', `${consolePanel.offsetHeight}px`)
    const observer = new ResizeObserver(measure)
    observer.observe(consolePanel)
    measure()
    return () => observer.disconnect()
  }, [open, release])
  const close = useCallback(
    () => setPanel((current) => (current === id ? null : current)),
    [id, setPanel],
  )
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      // Hover must not take keyboard focus away from an editor or Console.
      if (root.current?.contains(document.activeElement)) {
        event.preventDefault()
        event.stopPropagation()
        button.current?.focus()
      }
      close()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    // Switching apps doesn't acknowledge the one-time release notes.
    const unsubscribe = id === 'notes' ? undefined : window.irodori.onWindowBlur(close)
    return () => {
      unsubscribe?.()
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open, close, id])
  return (
    <div
      ref={root}
      id={id === 'update' ? 'update-control' : undefined}
      className={styles.anchor}
      onPointerEnter={hover ? () => setPanel((current) => current ?? id) : undefined}
      onPointerLeave={
        hover
          ? () => {
              if (!root.current?.contains(document.activeElement)) close()
            }
          : undefined
      }
      onBlur={(event) => {
        if ((!release || event.relatedTarget) && !event.currentTarget.contains(event.relatedTarget))
          close()
      }}
    >
      {leadingAction}
      <Button
        ref={button}
        id={id === 'about' || id === 'notes' ? 'app-version' : undefined}
        variant="quiet"
        className={id === 'update' ? styles.update : styles.trigger}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? `status-${id}` : undefined}
        data-testid={testId}
        onFocus={hover ? () => setPanel(id) : undefined}
        onClick={() => (open && !hover ? close() : setPanel(id))}
      >
        {trigger}
      </Button>
      {open && (
        <div
          className={
            release
              ? `${styles.release} ${id === 'update' ? styles.below : ''}`
              : `${styles.position} ${id === 'saves' ? styles.alignLeft : ''}`
          }
        >
          <section id={`status-${id}`} className={styles.sheet} aria-label={title}>
            {release ? (
              <div className={styles.title}>
                <h2>{title}</h2>
                <IconButton
                  icon={X}
                  label="Close"
                  onClick={() => {
                    button.current?.focus()
                    close()
                  }}
                />
              </div>
            ) : (
              <h2>{label}</h2>
            )}
            {children}
          </section>
        </div>
      )}
    </div>
  )
}

function PerformanceReadings() {
  const [sample, setSample] = useState<PerformanceSample | null>()
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const sampleNow = async () => {
      const next = await window.irodori.getPerformanceSample().catch(() => null)
      if (!active) return
      setSample(next)
      timer = setTimeout(() => void sampleNow(), 2000)
    }
    void sampleNow()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [])
  const pending = sample === null ? 'Unavailable' : 'Measuring…'
  return (
    <>
      <dl
        className={styles.readings}
        data-selectable-text
        tabIndex={0}
        aria-label="Performance readings"
      >
        <dt>CPU</dt>
        <dd>{sample?.cpuPercent == null ? pending : `${sample.cpuPercent.toFixed(1)}%`}</dd>
        <dt>RAM (resident)</dt>
        <dd>
          {sample ? `${Math.round(sample.residentBytes / 1048576).toLocaleString()} MiB` : pending}
        </dd>
        <dt>GPU utilization</dt>
        <dd>Unavailable</dd>
        <dt>VRAM</dt>
        <dd>Unavailable</dd>
      </dl>
      <p>
        {sample ? `${sample.processCount} app processes, including workers. ` : ''}100% CPU is one
        core. Shared memory can count more than once.
      </p>
      <p>System-wide GPU readings are not attributed to Irodori.</p>
    </>
  )
}

export function PerformanceControl(owner: PanelOwner) {
  return (
    <Disclosure
      {...owner}
      id="performance"
      label="Irodori performance"
      trigger={<Activity size={14} aria-hidden="true" />}
    >
      <PerformanceReadings />
    </Disclosure>
  )
}

export function PhotoSaveControl({
  fallbackFocus,
  onError,
  ...owner
}: PanelOwner & {
  fallbackFocus: () => void
  onError: (message: string) => void
}) {
  const [status, setStatus] = useState<EditSaveStatus>({ saving: false, failures: [] })
  const root = useRef<HTMLDivElement>(null)
  const { setPanel } = owner
  useEffect(() => {
    let initial = true
    const update = (next: EditSaveStatus) => {
      if (!next.failures.length) {
        if (root.current?.contains(document.activeElement)) fallbackFocus()
        setPanel((panel) => (panel === 'saves' ? null : panel))
      }
      setStatus(next)
    }
    const unsubscribe = window.irodori.onLibraryEvent(({ editSaveStatus }) => {
      if (!editSaveStatus) return
      initial = false
      update(editSaveStatus)
    })
    void window.irodori.getEditSaveStatus().then(
      (snapshot) => {
        if (initial) update(snapshot)
      },
      (error) => {
        if (initial) onError(String(error))
      },
    )
    return () => {
      initial = false
      unsubscribe()
    }
  }, [setPanel, fallbackFocus, onError])
  if (!status.failures.length)
    return status.saving ? <span role="status">Saving edits…</span> : null
  const warning = status.failures.some((item) => item.unconfirmed)
    ? 'Edit save unconfirmed'
    : 'Edits not saved'
  return (
    <div ref={root} className={styles.warning}>
      <span role="status">
        <TriangleAlert size={12} aria-hidden="true" /> {warning}
      </span>
      <Disclosure {...owner} id="saves" label="Edit save details" trigger="Details">
        {status.failures.map((item) => (
          <div className={styles.failure} key={item.photoId}>
            <div data-selectable-text tabIndex={0} aria-label={`Save failure for ${item.filename}`}>
              <strong>{item.filename}</strong>
              <p>{item.reason}</p>
            </div>
            <Button
              onClick={() => {
                root.current?.querySelector<HTMLButtonElement>('[aria-expanded]')?.focus()
                void window.irodori
                  .dismissEditSaveFailure(item.attempt)
                  .catch((error) => onError(String(error)))
              }}
            >
              Dismiss warning
            </Button>
          </div>
        ))}
      </Disclosure>
    </div>
  )
}
