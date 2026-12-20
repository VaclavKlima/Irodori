/** Presentation only. URLs, keys, packager paths and verified bytes stay in main. */
export interface ReleaseNote {
  version: string
  title: string
  highlight: string
  migrationWarning: string | null
}

export type UpdateAction =
  'update-now' | 'download' | 'cancel' | 'keep-editing' | 'discard' | 'restart' | 'retry-save'
export type InstallProgress = {
  phase:
    | 'available'
    | 'downloading'
    | 'verifying'
    | 'discarding'
    | 'ready'
    | 'restarting'
    | 'unsaved'
    | 'saving'
  received?: number
  restartAfterDownload?: boolean
  error?: string
}

export interface UpdateOffer {
  id: string
  version: string
  filename: string
  size: number
  sha256: string
  packageType: 'zip' | 'tar.zst'
  changes: ReleaseNote[]
  install?: InstallProgress
}

// Never skip a migration warning, even if the destination itself has none.
export function canUpdateNow(offer: UpdateOffer) {
  return (
    offer.install?.phase === 'available' &&
    !offer.install.error &&
    !offer.changes.some((change) => change.migrationWarning)
  )
}

export interface UpdateView {
  automatic: boolean | null
  skipped: string | null
  status: 'unavailable' | 'idle' | 'checking' | 'current' | 'available' | 'later' | 'failed'
  message: string
  offer: UpdateOffer | null
  notes: ReleaseNote[]
  notice: string
}

export type UpdateLink = 'release' | 'download'

export interface DesktopUpdateApi {
  /** Called after the workspace has successfully restored, not merely on process start. */
  startDesktopUpdates(): Promise<{ view: UpdateView; showNotes: boolean }>
  onDesktopUpdates(listener: (view: UpdateView) => void): () => void
  checkForUpdates(): Promise<void>
  setAutomaticUpdates(enabled: boolean): Promise<void>
  dismissUpdate(id: string, choice: 'later' | 'skip'): Promise<void>
  openUpdateLink(id: string, link: UpdateLink): Promise<void>
  actOnUpdate(id: string, action: UpdateAction): Promise<void>
}
