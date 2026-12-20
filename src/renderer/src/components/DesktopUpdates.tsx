import { ArrowDownCircle, ArrowUpCircle, ChevronDown } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { APP_NAME } from '../../../shared/app-identity'
import type { AppInfo } from '../../../shared/contracts'
import {
  canUpdateNow,
  type ReleaseNote,
  type UpdateAction,
  type UpdateLink,
  type UpdateOffer,
  type UpdateView,
} from '../../../shared/desktop-updates'
import { Disclosure, type PanelOwner } from './StatusDisclosures'
import styles from './StatusDisclosures.module.css'
import { Button } from './ui/Controls'

function Highlights({ notes }: { notes: ReleaseNote[] }) {
  return [...notes].reverse().map((entry) => (
    <p key={entry.version}>
      <strong>
        {entry.version} · {entry.title}
      </strong>
      <br />
      {entry.highlight}
    </p>
  ))
}

function Warnings({ notes }: { notes: ReleaseNote[] }) {
  return notes.map(
    (entry) =>
      entry.migrationWarning && (
        <p className={styles.migration} key={entry.version} data-migration-warning>
          <strong>{entry.version} · </strong>
          {entry.migrationWarning}
        </p>
      ),
  )
}

function formatSize(bytes: number) {
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${bytes.toLocaleString()} bytes`
}

function focusUpdateDetails() {
  document.querySelector<HTMLButtonElement>('#update-control > button[aria-expanded]')?.focus()
}

function DismissOffer({ id, onError }: { id: string; onError: (message: string) => void }) {
  const dismiss = (choice: 'skip' | 'later') => {
    void window.irodori.dismissUpdate(id, choice).catch(() => onError('Check for updates again.'))
  }
  return (
    <>
      <Button variant="quiet" onClick={() => dismiss('skip')}>
        Skip version
      </Button>
      <Button onClick={() => dismiss('later')}>Later</Button>
    </>
  )
}

function ManualUpdate({ offer, notice }: { offer: UpdateOffer; notice: string }) {
  const [instructions, setInstructions] = useState(false)
  const [error, setError] = useState('')
  const body = useRef<HTMLDivElement>(null)
  const mac = offer.packageType === 'zip'
  const visit = (link: UpdateLink) => {
    setError('')
    void window.irodori
      .openUpdateLink(offer.id, link)
      .catch(() =>
        setError('Could not open this link. Check for updates again or try another browser.'),
      )
  }
  return (
    <>
      <div className={styles.copy} ref={body} tabIndex={0} aria-label="Update details">
        <div data-selectable-text tabIndex={0} aria-label="Release highlights and requirements">
          <p>
            <strong>Manual install</strong> · {mac ? 'Apple Silicon ZIP' : 'Bazzite x86-64 tar.zst'}{' '}
            · {formatSize(offer.size)}
          </p>
          <Warnings notes={offer.changes} />
          <p>{notice}</p>
          {!instructions && <Highlights notes={offer.changes} />}
        </div>
        {instructions && (
          <>
            <p>Download the archive in your browser. In its folder, run:</p>
            <code data-selectable-text tabIndex={0} aria-label="Verification command">
              {mac ? 'shasum -a 256' : 'sha256sum'} {offer.filename}
            </code>
            <p>Stop unless the SHA-256 matches exactly:</p>
            <code data-selectable-text tabIndex={0} aria-label="Expected SHA-256">
              {offer.sha256}
            </code>
            <p>
              Finish saving and quit Irodori.{' '}
              {mac
                ? 'Expand the verified ZIP and move the entire Irodori.app to ~/Applications. Metadata verification is not Apple notarization.'
                : 'Extract the verified archive with tar and zstd into a new directory. Keep it together and run irodori there.'}
            </p>
            <div className={styles.links}>
              <Button data-update-link="release" onClick={() => visit('release')}>
                Release & sources
              </Button>
              <Button
                variant="primary"
                data-update-link="download"
                onClick={() => visit('download')}
              >
                Download in browser
              </Button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className={styles.actions}>
        <DismissOffer id={offer.id} onError={setError} />
        <Button
          variant={instructions ? 'secondary' : 'primary'}
          onClick={() => {
            setInstructions(!instructions)
            body.current?.scrollTo(0, 0)
            body.current?.focus()
          }}
        >
          {instructions ? 'View highlights' : 'View instructions'}
        </Button>
      </div>
    </>
  )
}

function ManagedUpdate({
  offer,
  notice,
  busy,
  close,
}: {
  offer: UpdateOffer
  notice: string
  busy: boolean
  close: () => void
}) {
  const { phase, received = 0, error, restartAfterDownload } = offer.install!
  const [failure, setFailure] = useState('')
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0)
  }, [phase])
  const act = (action: UpdateAction) => ({
    'data-update-action': action,
    'data-offer': offer.id,
    onClick: () => {
      setFailure('')
      void window.irodori
        .actOnUpdate(offer.id, action)
        .catch(() => setFailure('Review the current update and choose the action again.'))
    },
  })
  const transfer = phase === 'downloading' || phase === 'verifying'
  return (
    <>
      <div className={styles.copy} ref={body} tabIndex={0} aria-label="Update details">
        <div data-selectable-text tabIndex={0} aria-label="Release highlights and requirements">
          {phase === 'available' && (
            <>
              <Warnings notes={offer.changes} />
              <p>{notice}</p>
              <Highlights notes={offer.changes} />
            </>
          )}
          {phase === 'downloading' && (
            <p>
              {Math.floor((100 * received) / offer.size)}% of {formatSize(offer.size)}
              <progress max={offer.size} value={received} aria-label="Download" />
            </p>
          )}
          {phase === 'verifying' && <p>Checking the download against the signed release.</p>}
          {transfer && (
            <p role="status">
              {restartAfterDownload
                ? 'Irodori will save and restart after verification. Keep editing to postpone restart.'
                : 'Keep editing. Irodori won’t restart on its own.'}
            </p>
          )}
          {phase === 'discarding' && <p>Removing the downloaded update…</p>}
          {phase === 'saving' && <p>Retrying save…</p>}
          {phase === 'restarting' && <p>Checking the update before saving and restarting…</p>}
          {(phase === 'ready' || phase === 'unsaved') && (
            <>
              <p>
                {busy
                  ? 'Finish active work before restarting. Irodori won’t restart automatically.'
                  : `Download verified. Save your edits and install ${offer.version} now, or keep editing.`}
              </p>
              <Warnings notes={offer.changes} />
            </>
          )}
        </div>
        {(failure || error) && <p role="alert">{failure || error}</p>}
      </div>
      <div className={styles.actions}>
        {phase === 'available' ? (
          <>
            <DismissOffer id={offer.id} onError={setFailure} />
            {error ? (
              <Button variant="primary" onClick={() => void window.irodori.checkForUpdates()}>
                Try again
              </Button>
            ) : (
              <Button variant="primary" {...act('download')}>
                Download · {formatSize(offer.size)}
              </Button>
            )}
          </>
        ) : transfer ? (
          <>
            <Button variant="quiet" {...act('cancel')}>
              Cancel download
            </Button>
            <Button onClick={close}>Keep editing</Button>
          </>
        ) : phase === 'ready' || phase === 'unsaved' ? (
          <>
            <Button variant="quiet" {...act('discard')}>
              Discard download
            </Button>
            <Button onClick={close}>Later</Button>
            {phase === 'unsaved' ? (
              <Button variant="primary" disabled={busy} {...act('retry-save')}>
                Retry saving
              </Button>
            ) : (
              <Button variant="primary" disabled={busy} {...act('restart')}>
                Restart & update
              </Button>
            )}
          </>
        ) : (
          <Button disabled>Please wait…</Button>
        )}
      </div>
    </>
  )
}

export function UpdateControl({
  offer,
  notice,
  busy,
  ...owner
}: PanelOwner & { offer: UpdateOffer; notice: string; busy: boolean }) {
  const quick = canUpdateNow(offer)
  const [failure, setFailure] = useState('')
  const phase = offer.install?.phase
  const progress = phase === 'downloading' || phase === 'verifying'
  const label = progress
    ? phase === 'verifying'
      ? 'Verifying…'
      : `${Math.floor((100 * (offer.install?.received ?? 0)) / offer.size)}%`
    : phase === 'restarting'
      ? 'Restarting…'
      : phase && phase !== 'available'
        ? 'Update ready'
        : 'Update'
  const title =
    phase && phase !== 'available'
      ? {
          downloading: `Downloading ${offer.version}`,
          verifying: 'Verifying update…',
          discarding: 'Discarding download',
          ready: busy ? 'Waiting for active work' : 'Ready to restart',
          restarting: 'Preparing to restart',
          unsaved: 'Restart paused',
          saving: 'Retrying save',
        }[phase]
      : `Irodori ${offer.version} is available`
  return (
    <Disclosure
      {...owner}
      id="update"
      label={quick ? 'Update details' : progress ? `Update · ${label}` : label}
      title={title}
      leadingAction={
        quick && (
          <Button
            variant="quiet"
            className={`${styles.update} ${styles.quick}`}
            data-update-action="update-now"
            data-offer={offer.id}
            disabled={busy}
            title={
              busy
                ? 'Finish active work before updating.'
                : `Download ${offer.version} · ${formatSize(offer.size)}, save and restart`
            }
            onClick={() => {
              setFailure('')
              void window.irodori
                .actOnUpdate(offer.id, 'update-now')
                .catch(() => setFailure('Review the current update and choose the action again.'))
              focusUpdateDetails()
              owner.setPanel('update')
            }}
          >
            <ArrowUpCircle size={14} aria-hidden="true" />
            Update & restart
          </Button>
        )
      }
      trigger={
        quick ? (
          <ChevronDown size={14} aria-hidden="true" />
        ) : (
          <>
            {progress ? (
              <ArrowDownCircle size={14} aria-hidden="true" />
            ) : (
              <ArrowUpCircle size={14} aria-hidden="true" />
            )}
            {label}
          </>
        )
      }
    >
      {quick && failure && <p role="alert">{failure}</p>}
      {offer.install ? (
        <ManagedUpdate
          key={offer.id}
          offer={offer}
          notice={notice}
          busy={busy}
          close={() => {
            focusUpdateDetails()
            owner.setPanel(null)
          }}
        />
      ) : (
        <ManualUpdate key={offer.id} offer={offer} notice={notice} />
      )}
    </Disclosure>
  )
}

function About({
  info,
  updates,
  showNotes,
  reviewUpdate,
}: {
  info: AppInfo
  updates: UpdateView | null
  showNotes: () => void
  reviewUpdate: () => void
}) {
  const [error, setError] = useState('')
  const platform = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }[info.platform]
  const checking = updates?.status === 'checking'
  const pending = updates?.offer?.install && updates.offer.install.phase !== 'available'
  const request = (work: Promise<void>) => {
    setError('')
    void work.catch(() => setError('Could not contact the update service.'))
  }
  return (
    <>
      <div className={styles.copy}>
        <dl className={styles.readings}>
          <dt>Version</dt>
          <dd data-selectable-text tabIndex={0} aria-label="App version">
            {info.version}
          </dd>
          <dt>Platform</dt>
          <dd>{platform}</dd>
        </dl>
        <label>
          <input
            type="checkbox"
            checked={updates?.automatic ?? false}
            disabled={updates?.automatic == null}
            onChange={(event) => request(window.irodori.setAutomaticUpdates(event.target.checked))}
          />
          Check for updates automatically
        </label>
        {updates?.skipped && (
          <p>{updates.skipped} is skipped. Check again to restore this version.</p>
        )}
        <p role={error || updates?.status === 'failed' ? 'alert' : 'status'}>
          {error || (updates ? updates.message : 'Updates unavailable.')}
        </p>
      </div>
      <div className={styles.actions}>
        <Button variant="quiet" disabled={!updates?.notes.length} onClick={showNotes}>
          What’s new
        </Button>
        <Button
          disabled={!updates || updates.status === 'unavailable'}
          aria-disabled={checking}
          aria-busy={checking}
          onClick={() => {
            if (pending) reviewUpdate()
            else if (!checking) request(window.irodori.checkForUpdates())
          }}
        >
          {pending ? 'Review update' : 'Check for updates'}
        </Button>
      </div>
    </>
  )
}

export function AboutControl({
  info,
  updates,
  ...owner
}: PanelOwner & { info: AppInfo; updates: UpdateView | null }) {
  const notes = owner.panel === 'notes' && updates
  const show = (next: 'notes' | null) => {
    document.getElementById('app-version')?.focus()
    owner.setPanel(next)
  }
  return (
    <Disclosure
      {...owner}
      id={notes ? 'notes' : 'about'}
      label={`About ${APP_NAME}`}
      title={notes ? `What’s new in ${info.version}` : undefined}
      trigger={`v${info.version}`}
      testId="app-version"
    >
      {notes ? (
        <>
          <div
            className={styles.copy}
            data-selectable-text
            tabIndex={0}
            aria-label="Installed release highlights"
          >
            <Warnings notes={notes.notes} />
            <Highlights notes={notes.notes} />
            <p>{notes.notice}</p>
          </div>
          <div className={styles.actions}>
            <Button variant="primary" onClick={() => show(null)}>
              Done
            </Button>
          </div>
        </>
      ) : (
        <About
          info={info}
          updates={updates}
          showNotes={() => show('notes')}
          reviewUpdate={() => {
            focusUpdateDetails()
            owner.setPanel('update')
          }}
        />
      )}
    </Disclosure>
  )
}
