import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleMinus,
  Eye,
  Folder,
  FolderX,
  Info,
  LockKeyhole,
  Minus,
  Plus,
  Search,
  ShieldCheck,
} from 'lucide-react'
import type { FolderLocation, FolderRemoval, FolderStatistics } from '../../../shared/contracts'
import type { usePhotoFolders } from '../hooks/usePhotoFolders'
import { CollectionRefresh } from '../collections/controller'
import { Button } from './ui/Controls'
import { folderLabel, sourceStatusLabel } from './photo-source-status'
import { SettingsConfirmation } from './SettingsConfirmation'
import styles from './FolderSettings.module.css'

export interface FolderSettingsProps {
  folders: ReturnType<typeof usePhotoFolders>
  folderId?: string
  beforeChange: () => Promise<void>
  onOpened: (id?: string) => Promise<void>
}

type Props = FolderSettingsProps & {
  section: 'folders' | 'statistics'
  onFolders: () => void
  busy: boolean
  onBusy: (busy: boolean) => void
}
type Row = FolderLocation & FolderStatistics['byFolder'][string]
const number = new Intl.NumberFormat()
const count = (value: number, label: string) =>
  `${number.format(value)} ${label}${value === 1 ? '' : 's'}`
const status = (folder: FolderLocation) => sourceStatusLabel(folder.availability) || 'Online'
const sizeFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
function size(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let i = 0
  while (bytes >= 1000 && i < units.length - 1) {
    bytes /= 1000
    i++
  }
  return `${sizeFormat.format(bytes)} ${units[i]}`
}

function Statistics({
  rows,
  formats,
  onSelect,
}: {
  rows: Row[]
  formats: FolderStatistics['formats']
  onSelect: (id: string) => void
}) {
  const sorted = [...rows].sort((a, b) => b.originalBytes - a.originalBytes)
  const largest = sorted[0]?.originalBytes || 1
  const totals = [
    ['Photos in Library', number.format(rows.reduce((sum, f) => sum + f.photos, 0))],
    ['Indexed originals', size(rows.reduce((sum, f) => sum + f.originalBytes, 0))],
    [
      'Offline photos',
      number.format(
        rows.reduce((sum, f) => sum + (f.availability === 'offline' ? f.photos : f.offline), 0),
      ),
    ],
  ]
  return (
    <>
      <header className={styles.heading}>
        <div>
          <h2>Statistics</h2>
          <p>All folders in your Library on this device.</p>
        </div>
      </header>
      <div className={styles.scroll}>
        <dl className={styles.totals}>
          {totals.map(([title, value]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {formats.length > 0 && (
          <>
            <h3>Photos by format</h3>
            <div className={styles.bar} aria-hidden="true">
              {formats.map((item) => (
                <span key={item.format} style={{ flex: item.count }} />
              ))}
            </div>
            <div className={styles.legend}>
              {formats.map((item) => (
                <span key={item.format}>
                  {item.format} <b>{number.format(item.count)}</b>
                </span>
              ))}
            </div>
          </>
        )}
        {rows.length ? (
          <>
            <div className={styles.byFolder}>
              <h3>Originals by folder</h3>
              <span>Largest first</span>
            </div>
            {sorted.map((row) => (
              <button
                key={row.id}
                className={styles.statRow}
                onClick={() => onSelect(row.id)}
                title={row.path}
              >
                <span>
                  {folderLabel(row)}
                  {row.availability === 'offline' && (
                    <span className={styles.offline}> · Offline</span>
                  )}
                </span>
                <span className={styles.track}>
                  <span style={{ width: `${(row.originalBytes / largest) * 100}%` }} />
                </span>
                <span>{count(row.photos, 'photo')}</span>
                <span>{size(row.originalBytes)}</span>
                <ChevronRight size={14} />
              </button>
            ))}
          </>
        ) : (
          <p className={styles.empty}>No folders in this Library.</p>
        )}
      </div>
      <div className={styles.note}>
        <Info size={15} />
        Sizes include the last known sizes of offline originals, not merge results or preview
        caches.
      </div>
    </>
  )
}

function FolderRow({
  folder,
  expanded,
  busy,
  onToggle,
  onLocate,
  onWatch,
  onRemove,
}: {
  folder: Row
  expanded: boolean
  busy: boolean
  onToggle: () => void
  onLocate: () => void
  onWatch: (value: boolean) => void
  onRemove: () => void
}) {
  const offline = folder.availability === 'offline'
  const Mark = offline
    ? CircleMinus
    : folder.availability === 'read-only'
      ? LockKeyhole
      : CircleCheck
  const Icon = offline ? FolderX : Folder
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (expanded) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [expanded])
  return (
    <div className={styles.entry} ref={ref} data-expanded={expanded}>
      <button
        className={`${styles.grid} ${styles.row}`}
        aria-expanded={expanded}
        aria-label={`${folderLabel(folder)}, ${folder.path}, ${status(folder)}, ${count(folder.photos, 'photo')}, ${size(folder.originalBytes)}${folder.watching ? ', watched' : ''}`}
        onClick={onToggle}
      >
        <span className={styles.name}>
          <Icon size={19} strokeWidth={1.5} />
          <span>
            <span className={styles.title}>
              <b>{folder.name}</b>
              {folder.previous && <span className={styles.badge}>Previous folder</span>}
              {folder.watching && (
                <span title="Watching for new photos">
                  <Eye size={15} />
                </span>
              )}
            </span>
            {!expanded && (
              <span className={styles.path} title={folder.path}>
                {folder.path}
              </span>
            )}
          </span>
        </span>
        <span className={styles.status} data-state={folder.availability}>
          <Mark size={14} />
          {status(folder)}
        </span>
        <span>{number.format(folder.photos)}</span>
        <span
          title={offline ? 'Last known size of indexed originals' : 'Size of indexed originals'}
        >
          {size(folder.originalBytes)}
          {offline && <span className={styles.lastKnown}>Last known</span>}
        </span>
        <ChevronDown size={16} className={styles.chevron} />
      </button>
      {expanded && (
        <div className={styles.detail}>
          <div
            className={styles.fullPath}
            data-selectable-text
            tabIndex={0}
            aria-label="Folder path"
          >
            {folder.path}
          </div>
          {folder.previous ? (
            <p>
              This entry refers to the previous folder. Other folders at this path won’t be
              affected.
            </p>
          ) : offline ? (
            <p>
              Reconnect the drive to use these photos again. If the folder moved, locate it instead.
              {folder.watching && ' Watching is paused until the folder reconnects.'}
            </p>
          ) : folder.availability === 'read-only' ? (
            <p>You can browse and export these photos. Editing requires write access.</p>
          ) : (
            <p>Check for new photos on launch and every two minutes while Irodori is running.</p>
          )}
          <div className={styles.actions}>
            {offline && (
              <Button disabled={busy} leadingIcon={Search} onClick={onLocate}>
                {folder.previous ? 'Locate previous folder…' : 'Locate Folder…'}
              </Button>
            )}
            {(!offline || folder.watching) && (
              <label className={styles.watch}>
                <input
                  type="checkbox"
                  role="switch"
                  checked={folder.watching}
                  disabled={busy}
                  onChange={(e) => onWatch(e.target.checked)}
                />
                Watch for new photos
              </label>
            )}
            <Button
              className={styles.remove}
              variant="quiet"
              leadingIcon={Minus}
              disabled={busy}
              onClick={onRemove}
            >
              Remove from Library…
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function FolderSettings({
  folders,
  folderId,
  beforeChange,
  onOpened,
  section,
  onFolders,
  busy,
  onBusy,
}: Props) {
  const [selected, setSelected] = useState(folderId)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [target, setTarget] = useState<FolderRemoval | null>(null)
  const [stats, setStats] = useState<FolderStatistics>()
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [reader] = useState(
    () =>
      new CollectionRefresh(async () => {
        try {
          setStats(await window.irodori.getFolderStatistics())
          setLoadError('')
        } catch (error) {
          setLoadError(String(error))
        }
      }),
  )
  useEffect(() => {
    reader.resume()
    // Coalesce bursts of new photos during import. Never aggregate on the idle folder poll.
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = window.irodori.onLibraryEvent((event) => {
      if (event.libraryChanged && !timer)
        timer = setTimeout(() => {
          timer = undefined
          void reader.request()
        }, 250)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
      reader.close()
    }
  }, [reader])
  useEffect(() => {
    void reader.request()
  }, [reader, folders.folders])

  function reveal(id?: string) {
    setQuery('')
    setFilter('all')
    setSelected(id)
    onFolders()
    requestAnimationFrame(() => {
      const row = list.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')
      if (row) row.focus({ preventScroll: true })
      else search.current?.focus()
    })
  }
  async function run(label: string, work: () => Promise<void>) {
    if (busy) return
    onBusy(true)
    setError('')
    setMessage(label)
    try {
      await work()
    } catch (error) {
      setError(String(error))
    } finally {
      onBusy(false)
      setMessage('')
    }
  }
  async function openFolder() {
    await beforeChange()
    const opened = await folders.open('folder')
    if (!opened) return
    await onOpened(opened.folderId)
    reveal(opened.folderId)
  }
  async function remove(confirmed: FolderRemoval) {
    await beforeChange()
    await window.irodori.removePhotoFolder(confirmed.folder.id, confirmed.token)
    setSelected(undefined)
    await folders.reload()
    search.current?.focus()
  }
  const rows = folders.folders.map((f) => ({
    ...f,
    ...(stats?.byFolder[f.id] ?? { photos: 0, originalBytes: 0, offline: 0 }),
  }))
  const term = query.trim().toLowerCase()
  const visible = rows.filter(
    (f) =>
      (filter === 'all' || (filter === 'watched' ? f.watching : f.availability === filter)) &&
      `${folderLabel(f)} ${f.path}`.toLowerCase().includes(term),
  )
  const offline = rows.filter((f) => f.availability === 'offline').length
  const current =
    target?.folder.previous && rows.find((f) => !f.previous && f.path === target.folder.path)

  if (loadError)
    return (
      <div className={styles.empty}>
        <p role="alert">{loadError}</p>
        <Button onClick={() => void reader.request()}>Retry</Button>
      </div>
    )
  if (!stats) return <p role="status">Loading folder statistics…</p>
  if (section === 'statistics')
    return (
      <section className={styles.page} aria-label="Statistics">
        <Statistics rows={rows} formats={stats.formats} onSelect={reveal} />
      </section>
    )
  return (
    <section className={styles.page} aria-label="Folders" aria-busy={busy}>
      <header className={styles.heading}>
        <div>
          <h2>Folders</h2>
          <p>
            {count(rows.length, 'folder')} ·{' '}
            {count(
              rows.reduce((a, f) => a + f.photos, 0),
              'photo',
            )}
            {offline > 0 && ` · ${count(offline, 'offline folder')}`}
          </p>
        </div>
        <Button
          variant="primary"
          leadingIcon={Plus}
          disabled={busy || folders.opening}
          onClick={() => void run('Opening folder…', openFolder)}
        >
          Open Folder…
        </Button>
      </header>
      <div className={styles.tools}>
        <label>
          <Search size={16} />
          <input
            ref={search}
            type="search"
            aria-label="Find a folder"
            placeholder="Find a folder by name or path"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter folders"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">All folders</option>
          <option value="offline">Offline</option>
          <option value="online">Online</option>
          <option value="read-only">Read-only</option>
          <option value="watched">Watched</option>
        </select>
      </div>
      <div className={`${styles.grid} ${styles.labels}`} aria-hidden="true">
        <span>Folder</span>
        <span>Status</span>
        <span>Photos</span>
        <span>Original size</span>
      </div>
      <div className={styles.scroll} ref={list}>
        {visible.map((folder) => (
          <FolderRow
            key={folder.id}
            folder={folder}
            expanded={selected === folder.id}
            busy={busy}
            onToggle={() => setSelected(selected === folder.id ? undefined : folder.id)}
            onLocate={() =>
              void run('Locating folder…', async () => {
                await beforeChange()
                await folders.locate(folder.id)
                reveal(folder.id)
              })
            }
            onWatch={(value) =>
              void run('Updating watch…', async () => {
                await folders.setWatching(folder.id, value)
              })
            }
            onRemove={() =>
              void run('Checking folder…', async () => {
                await beforeChange()
                setTarget(await window.irodori.prepareFolderRemoval(folder.id))
              })
            }
          />
        ))}
        {!visible.length && (
          <div className={styles.empty}>
            <Folder size={24} />
            {rows.length ? (
              <>
                <h3>No folders match</h3>
                <Button onClick={() => reveal()}>Clear filters</Button>
              </>
            ) : (
              <>
                <h3>Your Library has no folders</h3>
                <p>Open a folder to add its photos without copying them.</p>
              </>
            )}
          </div>
        )}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.note} role="status">
        <ShieldCheck size={15} />
        {message ||
          'Removing a folder from this Library never deletes files or saved edits on disk.'}
      </div>
      {target && (
        <SettingsConfirmation
          title={`Remove “${folderLabel(target.folder)}” from Library?`}
          action="Remove from Library"
          onCancel={() => setTarget(null)}
          onConfirm={() => {
            setTarget(null)
            void run('Removing folder from Library…', () => remove(target))
          }}
        >
          <div className={styles.target}>
            <strong>
              {folderLabel(target.folder)} · {status(target.folder)}
            </strong>
            <div data-selectable-text tabIndex={0} aria-label="Folder path">
              {target.folder.path}
            </div>
          </div>
          {target.folder.availability === 'offline' && !target.folder.previous && (
            <p>
              If the drive is only disconnected, choose Cancel. The folder will reconnect
              automatically when it returns to the same location.
            </p>
          )}
          <p>
            This removes the folder entry
            {target.count ? ` and ${count(target.count, 'photo')}` : ''} from Irodori on this device
            {target.folder.watching ? ' and stops watching this folder' : ''}.
          </p>
          {current && (
            <p>
              The current <strong>{current.name}</strong> folder and its{' '}
              {count(current.photos, 'photo')} will stay in your Library.
            </p>
          )}
          <p>
            <strong>No files, saved edits or merge results will be deleted from disk.</strong>
          </p>
          {target.folder.previous && (
            <p>
              To restore this entry later, you’ll need the original folder and its settings file.
            </p>
          )}
        </SettingsConfirmation>
      )}
    </section>
  )
}
