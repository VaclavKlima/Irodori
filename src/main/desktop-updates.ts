import { createHash } from 'node:crypto'
import {
  canUpdateNow,
  type InstallProgress,
  type UpdateAction,
  type UpdateLink,
  type UpdateView,
} from '../shared/desktop-updates'
import type { UpdateHandoff, UpdateInstaller, VerifiedInstall } from './desktop-update-install'
import { skyModelNotice } from '../shared/sky-model-license'
import {
  compareStableVersions,
  desktopChanges,
  verifyDesktopFeed,
  type DesktopBuild,
  type DesktopRelease,
} from './desktop-releases'
import { desktopRuntime, selectDesktopUpdate } from './desktop-update-runtime'
import {
  desktopUpdateSource,
  fetchDesktopFeed,
  type DesktopUpdateConfig,
} from './desktop-update-source'
import { bundledHistory, DesktopUpdateStore } from './desktop-update-store'

const hour = 60 * 60 * 1000
const downloadIntentLifetime = 10 * 60_000
const restartLifetime = 120_000
const unavailable = 'Update checks are not configured for this build.'
const storageFailure = 'Update settings could not be read or saved. Checks are disabled.'
const invalidFeed = 'Could not verify the release list. Check the date and time or try again later.'

export interface DesktopUpdateOptions {
  version: string
  appPath: string | null
  profile: string
  config: DesktopUpdateConfig | null
  changed: (snapshot: UpdateView) => void
  openExternal: (url: string) => Promise<void>
  runtime?: typeof desktopRuntime
  request?: typeof fetch
  installer?: UpdateInstaller
  now?: () => number
}

interface Check {
  controller: AbortController
  manual: boolean
}

// Only this in-memory operation can carry consent across a transfer. Never
// reconstruct it from a ready package, saved settings or a progress event.
interface Operation {
  step: Exclude<UpdateAction, 'cancel' | 'keep-editing'>
  cancel: AbortController
  done: Promise<void>
}

export class DesktopUpdates {
  private readonly options: DesktopUpdateOptions
  private readonly store: DesktopUpdateStore
  private readonly now: () => number
  private history: DesktopRelease[] = []
  private source?: ReturnType<typeof desktopUpdateSource>
  private opening?: Promise<boolean>
  private stopped = false
  private timer?: ReturnType<typeof setTimeout>
  private checking?: Check
  private preferenceWrites = 0
  private active?: {
    build: DesktopBuild
    issuedAt: number
    expiresAt: number
    install?: VerifiedInstall
  }
  private operation?: Operation
  private view: UpdateView = {
    status: 'unavailable',
    message: unavailable,
    automatic: null,
    skipped: null,
    offer: null,
    notes: [],
    notice: skyModelNotice,
  }

  constructor(options: DesktopUpdateOptions) {
    this.options = options
    this.store = new DesktopUpdateStore(options.profile)
    this.now = options.now ?? Date.now
  }

  async start(checkWorkspace?: () => Promise<void>) {
    const first = !this.opening
    this.opening ??= this.open(checkWorkspace)
    const upgraded = await this.opening
    this.expire()
    return { view: this.view, showNotes: first && upgraded }
  }

  private async open(checkWorkspace?: () => Promise<void>) {
    const { appPath, version, config, installer } = this.options
    if (!appPath) return false
    // The editor is already usable. Failure here cannot authorize rollback,
    // force it to quit, or advance the durable What's New marker. The opening
    // promise also prevents a reload from retrying this receipt.
    if (installer?.healthy) {
      try {
        if (!checkWorkspace) throw new Error('No restored editor.')
        await checkWorkspace()
        if (this.stopped) return false
        await installer.healthy()
      } catch {
        this.view.message =
          'Update could not be confirmed. Save your work. Manual recovery is required.'
        return false
      }
    }
    try {
      this.history = await bundledHistory(appPath, version)
      this.view.notes = this.history.slice(-1)
    } catch {
      this.view.message = 'Bundled release notes are missing or invalid. Checks are disabled.'
      return false
    }

    let upgraded = false
    try {
      await this.store.open()
      const { lastLaunch, notesFrom, skipped } = this.store.current
      const forward = !lastLaunch || compareStableVersions(version, lastLaunch) > 0
      const from = forward ? lastLaunch : lastLaunch === version ? notesFrom : null
      if (from && this.history.some((entry) => entry.version === from)) {
        this.view.notes = desktopChanges(this.history, from, version)
        upgraded = forward
      }
      if (this.stopped) return false
      // Only a restored, mounted workspace reaches start(). A downgrade never
      // rewinds the successful launch or makes a later relaunch look like an upgrade.
      if (forward)
        await this.store.save({
          lastLaunch: version,
          notesFrom: from,
          skipped: skipped && compareStableVersions(skipped, version) > 0 ? skipped : null,
        })
    } catch {
      this.view.message = storageFailure
      return false
    }
    this.view.automatic = this.store.current.automatic
    this.view.skipped = this.store.current.skipped
    if (config) {
      try {
        this.source = desktopUpdateSource(config)
        this.view.status = 'idle'
        this.view.message = ''
        this.schedule()
      } catch {
        this.view.message = unavailable
      }
    }
    return upgraded
  }

  private update(status: UpdateView['status'], message = '', offer: UpdateView['offer'] = null) {
    if (!offer) {
      this.operation?.cancel.abort()
      this.active = undefined
    }
    this.view = { ...this.view, status, message, offer, skipped: this.store.current.skipped }
    if (!this.stopped) this.options.changed(this.view)
  }

  private disable() {
    this.source = undefined
    this.checking?.controller.abort()
    clearTimeout(this.timer)
    this.view = { ...this.view, automatic: null }
    this.update('unavailable', storageFailure)
  }

  private expire() {
    if (!this.active) return
    const now = this.now()
    if (!Number.isSafeInteger(now) || now < this.active.issuedAt || now >= this.active.expiresAt)
      this.update('failed', invalidFeed)
  }

  resume() {
    this.interruptRestart()
    this.expire()
    this.schedule()
  }

  private get automaticEnabled() {
    return this.store.current.automatic && !this.preferenceWrites
  }

  private schedule() {
    clearTimeout(this.timer)
    if (!this.source || this.stopped || this.checking) return
    const { checkedAt, trusted } = this.store.current
    const phase = this.view.offer?.install?.phase
    const automatic = this.automaticEnabled && !this.operation && (!phase || phase === 'available')
    if (!automatic && !this.active) return
    const now = this.now()
    // At most daily normally. Try before expiry, no more than hourly even for
    // very short feed lifetimes. Persist attempts, including offline failures.
    const daily = checkedAt + 24 * hour
    const due = trusted
      ? Math.min(daily, Math.max(checkedAt + hour, trusted.expiresAt - hour))
      : daily
    const automaticDelay = automatic ? Math.max(8000, Math.min(24 * hour, due - now)) : Infinity
    const expires = this.active ? this.active.expiresAt - now : Infinity
    this.timer = setTimeout(
      () => {
        this.expire()
        if (automatic && this.now() >= due) void this.check(false)
        else this.schedule()
      },
      Math.max(0, Math.min(automaticDelay, expires, 24 * hour)),
    )
    this.timer.unref()
  }

  async setAutomatic(enabled: boolean) {
    if (this.stopped || this.view.automatic === null || typeof enabled !== 'boolean')
      throw new Error('Automatic update checks are unavailable.')
    // Pause automatic admission immediately, including across resume and queued
    // writes. Expiry and explicit manual checks remain independent.
    this.preferenceWrites++
    this.schedule()
    if (!enabled && !this.checking?.manual) this.checking?.controller.abort()
    try {
      await this.store.save({ automatic: enabled })
      this.view = { ...this.view, automatic: enabled }
      this.update(this.view.status, this.view.message, this.view.offer)
    } catch {
      // The atomic write left the previous preference intact. Report this attempt
      // without replacing the last check result or losing an existing offer.
      if (!this.stopped)
        this.options.changed({
          ...this.view,
          status: this.source ? 'failed' : 'unavailable',
          message: 'Could not save automatic checks. The previous setting is still active.',
        })
    } finally {
      this.preferenceWrites--
      this.schedule()
    }
  }

  async check(manual = true) {
    if (this.stopped || !this.source || this.operation || (!manual && !this.automaticEnabled))
      return
    if (this.checking) {
      if (manual) this.checking.manual = true
      return
    }
    clearTimeout(this.timer)
    const check: Check = { controller: new AbortController(), manual }
    this.checking = check
    this.update('checking', 'Checking for updates…')
    const signal = AbortSignal.any([check.controller.signal, AbortSignal.timeout(15_000)])
    let failure = storageFailure
    try {
      await this.store.save({ checkedAt: this.now() })
      signal.throwIfAborted()
      failure = 'Could not confirm compatibility with this system.'
      const runtime = await (this.options.runtime ?? desktopRuntime)(signal)
      if (!runtime) throw new Error(failure)
      signal.throwIfAborted()
      failure = 'Could not reach the release service. Check your connection and try again.'
      const bytes = await fetchDesktopFeed(signal, this.options.request)
      signal.throwIfAborted()
      failure = invalidFeed
      const { trusted } = this.store.current
      const feed = verifyDesktopFeed(
        bytes,
        this.source.keys,
        Math.max(this.source.minimumRevision, trusted?.revision ?? 0),
        this.now(),
      )
      const digest = createHash('sha256').update(bytes).digest('hex')
      if (feed.revision === trusted?.revision && digest !== trusted.digest)
        throw new Error('Changed desktop revision.')
      const installed = this.options.version
      const record = feed.history.find((entry) => entry.version === installed)
      const local = this.history.at(-1)!
      if (
        record &&
        (record.catalogVersion !== local.catalogVersion ||
          record.settingsVersion !== local.settingsVersion)
      )
        throw new Error('Inconsistent release history.')
      const build = selectDesktopUpdate(feed, installed, runtime, this.source.installation)
      const restore = check.manual && build?.version === this.store.current.skipped
      failure = storageFailure
      await this.store.save({
        trusted: { revision: feed.revision, digest, expiresAt: feed.expiresAt },
        ...(restore ? { skipped: null } : {}),
      })
      signal.throwIfAborted()
      failure = invalidFeed
      if (!build || build.version === this.store.current.skipped) {
        this.update('current', 'No other compatible update is available.')
        return
      }
      let install: VerifiedInstall | undefined
      if (this.options.installer) {
        // v1 is never authority to install. A separate local signed proof
        // must match these exact bytes, including skipped migration warnings.
        install = await this.options.installer.inspect(build, digest).catch(() => undefined)
        signal.throwIfAborted()
        if (this.stopped) return
        if (install && (install.expiresAt > feed.expiresAt || install.issuedAt < feed.issuedAt))
          install = undefined
      }
      this.active = {
        build,
        issuedAt: Math.max(feed.issuedAt, install?.issuedAt ?? 0),
        expiresAt: Math.min(feed.expiresAt, install?.expiresAt ?? feed.expiresAt),
        install,
      }
      this.update('available', `Irodori ${build.version} is available.`, {
        id: digest,
        version: build.version,
        size: build.size,
        filename: new URL(build.url).pathname.split('/').at(-1)!,
        sha256: build.sha256,
        packageType: build.packageType,
        changes: desktopChanges(feed.history, installed, build.version),
        ...(install && { install: { phase: install.ready ? 'ready' : 'available' } as const }),
      })
      this.expire()
    } catch {
      if (this.stopped || !this.source) return
      if (check.controller.signal.aborted) this.update('idle')
      else if (signal.aborted) this.update('failed', 'The update check timed out. Try again later.')
      else if (failure === storageFailure) this.disable()
      else this.update('failed', failure)
    } finally {
      this.checking = undefined
      this.schedule()
    }
  }

  private requireOffer(id: string) {
    this.expire()
    if (this.stopped || !this.active || id !== this.view.offer?.id)
      throw new Error('This update is no longer available.')
    return this.active.build
  }

  async dismiss(id: string, choice: 'later' | 'skip') {
    const build = this.requireOffer(id)
    if (
      this.operation ||
      (this.view.offer?.install && this.view.offer.install.phase !== 'available')
    )
      throw new Error('Review the pending update first.')
    if (choice !== 'later' && choice !== 'skip') throw new Error('Invalid update choice.')
    this.update('later', 'Reminder postponed until the next check.')
    if (choice === 'skip') {
      try {
        await this.store.save({ skipped: build.version })
        if (this.view.status === 'later') this.update('idle')
      } catch {
        this.disable()
      }
    }
    this.schedule()
  }

  openLink(id: string, link: UpdateLink) {
    const build = this.requireOffer(id)
    if (this.active?.install) throw new Error('Review the managed update instead.')
    if (link !== 'release' && link !== 'download') throw new Error('Invalid update link.')
    return this.options.openExternal(link === 'release' ? build.releaseUrl : build.url)
  }

  get managed() {
    return !!this.options.installer
  }

  interruptRestart() {
    const operation = this.operation
    if (!operation) return
    if (operation.step === 'restart') operation.cancel.abort()
    if (operation.step !== 'update-now') return
    operation.step = 'download'
    const offer = this.view.offer
    if (offer?.install?.restartAfterDownload)
      this.update('available', this.view.message, {
        ...offer,
        install: { ...offer.install, restartAfterDownload: false },
      })
  }

  async act(id: string, action: UpdateAction, handoff: UpdateHandoff) {
    const build = this.requireOffer(id)
    const install = this.active?.install
    const offer = this.view.offer!
    const phase = offer.install?.phase
    if (!install || !phase) throw new Error('Manual installation only.')
    if (action === 'keep-editing') {
      this.interruptRestart()
      return
    }
    if (
      action === 'cancel' &&
      (this.operation?.step === 'download' || this.operation?.step === 'update-now')
    ) {
      this.operation.cancel.abort()
      return this.operation.done
    }
    if (
      this.operation ||
      !(
        (action === 'download' && phase === 'available') ||
        (action === 'update-now' && canUpdateNow(offer)) ||
        (action === 'discard' && (phase === 'ready' || phase === 'unsaved')) ||
        (action === 'restart' && phase === 'ready') ||
        (action === 'retry-save' && phase === 'unsaved')
      )
    )
      throw new Error('This action is not available.')

    const started = this.now()
    const cancel = new AbortController()
    const within = (since: number, limit: number) => {
      const elapsed = this.now() - since
      return elapsed >= 0 && elapsed <= limit
    }
    const current = () => {
      this.expire()
      return !this.stopped && !cancel.signal.aborted && this.active?.install === install
    }
    const show = (progress: InstallProgress, message: string) => {
      if (!this.stopped && this.active?.install === install)
        this.update('available', progress.error ?? message, { ...offer, install: progress })
    }
    const ready = (error?: string) => show({ phase: 'ready', error }, 'Update ready.')
    const available = (error?: string) =>
      show({ phase: 'available', error }, `Irodori ${build.version} is available.`)
    const download = async () => {
      const progress = (received: number) => {
        if (!current()) return
        if (operation.step === 'update-now' && !handoff.idle()) this.interruptRestart()
        const intent = operation.step === 'update-now' ? { restartAfterDownload: true } : {}
        if (received === build.size) show({ phase: 'verifying', ...intent }, 'Verifying update…')
        else show({ phase: 'downloading', received, ...intent }, 'Downloading update…')
      }
      // Disarm a slow download without turning a valid ZIP into a failed one.
      const deadline =
        operation.step === 'update-now'
          ? setTimeout(() => this.interruptRestart(), downloadIntentLifetime)
          : undefined
      try {
        progress(0)
        return await install.download(cancel.signal, progress)
      } finally {
        clearTimeout(deadline)
      }
    }
    const run = async () => {
      if (!current()) return
      try {
        if (action === 'download' || action === 'update-now') {
          if (action === 'update-now' && !handoff.idle())
            return available('Finish active work before updating.')
          if (!(await download())) return available()
          if (
            !current() ||
            operation.step !== 'update-now' ||
            !within(started, downloadIntentLifetime)
          )
            return ready()
          // The same attempt now owns the strict restart. Shutdown drains
          // this service, so stop() must no longer join the transfer.
          operation.step = 'restart'
        }
        if (action === 'discard') {
          show({ phase: 'discarding' }, 'Discarding download…')
          await install.discard()
          available()
        } else if (action === 'retry-save') {
          show({ phase: 'saving' }, 'Retrying save…')
          if (await handoff.retrySave()) ready()
          else show({ phase: 'unsaved', error: 'Saving could not be confirmed.' }, '')
        } else {
          // Start the final clock only after a still-authorized transfer.
          const restartStarted = action === 'update-now' ? this.now() : started
          // Stopping discovery is part of an authorized drain. Keep checking
          // the original offer and intent even after stop(), up to the receipt.
          const authorized = () => {
            this.expire()
            return (
              !cancel.signal.aborted &&
              this.active?.install === install &&
              within(restartStarted, restartLifetime)
            )
          }
          const idle = () => !this.stopped && authorized() && handoff.idle()
          if (!idle()) return ready('Finish active work before restarting.')
          show({ phase: 'restarting' }, 'Checking the update before restart…')
          const outcome = await install.restart(idle, (drained) => {
            if (!idle()) return Promise.resolve('kept-open')
            return handoff.shutdown(async () => {
              if (!authorized()) throw new Error('Update consent interrupted.')
              await drained()
            }, authorized)
          })
          if (outcome === 'kept-open' && !authorized()) ready()
          else if (outcome === 'kept-open')
            show(
              {
                phase: 'unsaved',
                error: 'Restart paused. Check that your edits and workspace are saved.',
              },
              '',
            )
        }
      } catch {
        if (operation.step === 'restart' && cancel.signal.aborted) ready()
        else if (operation.step === 'download' || operation.step === 'update-now')
          available('Could not download or verify the update. Check free space and try again.')
        else if (action === 'retry-save')
          show({ phase: 'unsaved', error: 'Saving could not be confirmed.' }, '')
        else ready('Could not complete the request. Keep editing or check for updates again.')
      }
    }
    const done = Promise.resolve()
      .then(run)
      .finally(() => {
        this.operation = undefined
        this.expire()
        this.schedule()
      })
    const operation: Operation = { step: action, cancel, done }
    this.operation = operation
    this.schedule()
    return done
  }

  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    this.checking?.controller.abort()
    // Never join the restart operation here: requestUpdate itself drains
    // these services before it can return the final receipt to the helper.
    const operation = this.operation
    if (operation?.step === 'download' || operation?.step === 'update-now') operation.cancel.abort()
    return Promise.all([
      this.store.drain(),
      operation?.step === 'restart' ? undefined : operation?.done,
    ]).then(() => {})
  }
}
