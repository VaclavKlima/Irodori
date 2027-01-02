import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, opendir, readlink, realpath, rmdir, statfs, unlink } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { promisify } from 'node:util'
import { desktopAsset, verifyDesktopArchive, type DesktopBuild } from '../discovery/releases'
import type { BrewEnrollment } from './enrollment'
import {
  brewCache,
  brewFile,
  brewFileIdentity,
  brewLock,
  privateDirectory,
  readBrewFile,
} from './files'
import { brewToken, type SupervisorPins } from './proof'
import {
  brewArchiveFilename,
  brewArchiveName,
  maxBrewArchiveBytes,
  stageBrewDownload,
} from './download'
import type { Discovery, UpdateInstaller, VerifiedInstall } from '../install'
import { syncFile } from '../../export/files'
import { settingsFiles } from '../../resource-settings'

type Authorization = Awaited<ReturnType<BrewEnrollment['authorize']>>
type Offer = Readonly<
  Authorization & {
    build: DesktopBuild
    discovery: Discovery
  }
>
export type BrewPackage = Readonly<
  Offer & {
    archive: string
    archiveId: string
  }
>

// Main never executes a cask or replaces a bundle. A single offline owner
// must verify the cached file, preserve quarantine and take the exclusive
// installation lock before shutdown. Only it can observe actual process exit.
export interface BrewInstallationOwner {
  fetch(candidate: BrewPackage, signal: AbortSignal): Promise<void>
  watch(
    candidate: BrewPackage,
    attempt: string,
    deadline: number,
  ): Promise<{
    drained(attempt: string): Promise<void>
    cancel(): Promise<void>
  }>
}

function requireMatch(condition: unknown): asserts condition {
  if (!condition) throw new Error('The pending Homebrew update could not be verified.')
}

export { brewLock, brewCache }

export interface BrewSlot {
  id: string
  archiveId: string
  directoryId: string
  receiptId: string
}

export async function identifyBrewDownload(profile: string, id: string, archiveId: string) {
  const cache = brewCache(profile)
  const downloads = join(cache, 'downloads')
  await privateDirectory(cache)
  const directoryId = await privateDirectory(downloads)
  const record = await readBrewFile(join(downloads, 'pending.json'), 8192, true)
  const slot: Pending = JSON.parse(record.bytes.toString())
  requireMatch(slot.id === id && slot.directoryId === directoryId && slot.archiveId === archiveId)
  return { id, archiveId, directoryId, receiptId: record.id }
}

// Only a journalled terminal phase can retire a cache while the install
// lock is held. Do not depend on the old build, version tip or offer lifetime.
export async function retireBrewDownload(
  profile: string,
  version: string,
  { id, archiveId, directoryId, receiptId }: BrewSlot,
) {
  const cache = brewCache(profile)
  const downloads = join(cache, 'downloads')
  const receipt = join(downloads, 'pending.json')
  await privateDirectory(cache)
  if (!(await exists(downloads))) return
  requireMatch(directoryId === (await privateDirectory(downloads)))
  const name = brewArchiveFilename(desktopAsset(version, 'darwin').url)
  for await (const entry of await opendir(downloads))
    requireMatch(entry.name === name || entry.name === 'pending.json')
  if (await exists(receipt)) {
    const record = await readBrewFile(receipt, 8192, true)
    const slot: Pending = JSON.parse(record.bytes.toString())
    requireMatch(
      record.id === receiptId &&
        slot.id === id &&
        slot.directoryId === directoryId &&
        slot.archiveId === archiveId &&
        slot.name === name,
    )
    const path = join(downloads, name)
    if (await exists(path)) {
      requireMatch(brewFileIdentity(await brewFile(path, maxBrewArchiveBytes, true)) === archiveId)
      const shortcut = await brewShortcut(cache, version, path)
      if (shortcut) await unlink(shortcut)
      requireMatch(brewFileIdentity(await brewFile(path, maxBrewArchiveBytes, true)) === archiveId)
      await unlink(path)
    }
    requireMatch(record.id === (await readBrewFile(receipt, 8192, true)).id)
    await unlink(receipt)
  }
  requireMatch((await privateDirectory(downloads)) === directoryId)
  await rmdir(downloads)
}

async function exists(path: string) {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

export { privateDirectory }

// Never let fetch repoint someone else's shortcut. On discard unlink only
// the direct relative link Homebrew created for the exact cached archive.
export async function brewShortcut(cache: string, version: string, archive?: string) {
  const casks = join(cache, 'Cask')
  if (!(await exists(casks))) return null
  await privateDirectory(casks)
  const link = join(casks, `${brewToken}--${version}.zip`)
  if (!(await exists(link))) return null
  const info = await lstat(link)
  requireMatch(
    archive &&
      info.isSymbolicLink() &&
      info.uid === process.getuid!() &&
      (await readlink(link)) === relative(casks, archive),
  )
  return link
}

export async function brewQuarantine(path: string) {
  const { stdout } = await promisify(execFile)(
    '/usr/bin/xattr',
    ['-p', 'com.apple.quarantine', path],
    {
      env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' },
      timeout: 5000,
      maxBuffer: 4096,
    },
  )
  // Homebrew 7.0.18 can leave the agent name empty. Require a real quarantine
  // flag, timestamp and event, not an arbitrary nonempty attribute.
  const mark = stdout.trim()
  const flags =
    /^([a-f0-9]{4});[a-f0-9]+;[^;\r\n]*;[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.exec(mark)
  requireMatch(flags && (parseInt(flags[1], 16) & 1) !== 0)
  return mark
}

// Reserve space for the extracted app and separate backups without assuming
// clone savings or crediting future cleanup. Limit qualification to one volume.
export async function checkBrewSpace(copy: Authorization, bytes: number) {
  const root = await lstat(copy.profile)
  for (const path of [copy.appDirectory, join(copy.prefix, 'Caskroom')])
    requireMatch((await lstat(path)).dev === root.dev)
  const disk = await statfs(copy.profile)
  requireMatch(disk.bavail * disk.bsize >= bytes + 6 * 1024 ** 3)
}

interface Pending {
  id: string
  name: string
  archiveId: string
  directoryId: string
  mark: string
  revision: number
  expiresAt: number
}

type Transfer = Omit<Pending, 'mark'> & { partial: string }

// The editor's single-instance profile owns one private downloads directory.
// Neither the user's Downloads folder nor Homebrew's normal cache is searched.
class PendingArchive {
  private readonly cache: string
  private readonly path: string
  private readonly receipt: string

  constructor(private readonly offer: Offer) {
    this.cache = brewCache(offer.profile)
    this.path = join(this.cache, 'downloads')
    this.receipt = join(this.path, 'pending.json')
  }

  // Only rename complete records into the slot. An interruption before the
  // first rename leaves at most empty/metadata files outside downloads.
  private async publish(record: Pending | Transfer, previous?: string) {
    const temporary = join(this.cache, `.receipt-${randomUUID()}`)
    const contents = JSON.stringify(record)
    await settingsFiles.writeExclusive(temporary, contents)
    const staged = await readBrewFile(temporary, 8192, true)
    try {
      requireMatch(
        staged.bytes.toString() === contents &&
          !(await exists(brewLock(this.offer.profile))) &&
          (await privateDirectory(this.path)) === record.directoryId &&
          (previous
            ? (await readBrewFile(this.receipt, 8192, true)).id === previous
            : !(await exists(this.receipt))),
      )
      await settingsFiles.rename(temporary, this.receipt)
    } catch (error) {
      if ((await readBrewFile(temporary, 8192, true)).id === staged.id) await unlink(temporary)
      throw error
    }
    await syncFile(this.path)
    const saved = await readBrewFile(this.receipt, 8192, true)
    requireMatch(saved.id === staged.id && saved.bytes.equals(staged.bytes))
    return saved.id
  }

  // Never infer ownership from a filename. A crash during link publication
  // may leave both names, but only for the same, twice-linked private inode.
  private async reclaim(transfer: Transfer, receiptId: string, published: boolean) {
    const { partial, name, directoryId, archiveId } = transfer
    requireMatch(
      typeof partial === 'string' &&
        /^\.transfer-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(partial),
    )
    const temp = join(this.cache, partial)
    const archive = join(this.path, name)
    const owned = async () => {
      requireMatch(
        !(await exists(brewLock(this.offer.profile))) &&
          (await privateDirectory(this.path)) === directoryId &&
          (await readBrewFile(this.receipt, 8192, true)).id === receiptId,
      )
    }
    await owned()
    if (await exists(temp)) {
      const info = await lstat(temp, { bigint: true })
      requireMatch(
        info.isFile() &&
          info.uid === BigInt(process.getuid!()) &&
          (info.mode & 0o777n) === 0o600n &&
          info.size <= BigInt(maxBrewArchiveBytes) &&
          info.nlink === (published ? 2n : 1n) &&
          brewFileIdentity(info) === archiveId &&
          (await realpath(temp)) === temp,
      )
      if (published)
        requireMatch(brewFileIdentity(await lstat(archive, { bigint: true })) === archiveId)
      await owned()
      requireMatch(brewFileIdentity(await lstat(temp, { bigint: true })) === archiveId)
      await unlink(temp)
    }
    if (published) await this.removeArchive(archive, directoryId, archiveId)
    await owned()
    await unlink(this.receipt)
  }

  private async existing(recover = false) {
    if (!(await exists(this.cache))) return null
    await privateDirectory(this.cache)
    if (!(await exists(this.path))) return null
    const directoryId = await privateDirectory(this.path)
    const entries = new Set<string>()
    for await (const entry of await opendir(this.path)) {
      entries.add(entry.name)
      requireMatch(entries.size <= 2)
    }
    if (!entries.size) return null
    const file = await readBrewFile(this.receipt, 8192, true)
    const pending: Pending | Transfer = JSON.parse(file.bytes.toString())
    requireMatch(
      pending.directoryId === directoryId &&
        typeof pending.name === 'string' &&
        typeof pending.archiveId === 'string' &&
        /^\d+:\d+:\d+$/.test(pending.archiveId) &&
        (entries.size === 1 || entries.has(pending.name)) &&
        entries.has('pending.json') &&
        typeof pending.id === 'string' &&
        /^[a-f0-9]{64}$/.test(pending.id) &&
        Number.isSafeInteger(pending.revision) &&
        Number.isSafeInteger(pending.expiresAt),
    )
    const version = /--Irodori-(\d+\.\d+\.\d+)-macos-arm64\.zip$/.exec(pending.name)?.[1]
    requireMatch(
      version && pending.name === brewArchiveFilename(desktopAsset(version, 'darwin').url),
    )
    if ('partial' in pending) {
      requireMatch(recover && !('mark' in pending))
      await this.reclaim(pending, file.id, entries.has(pending.name))
      return null
    }
    if (!entries.has(pending.name)) {
      // Discard unlinks the shortcut and archive before the receipt.
      requireMatch(
        recover &&
          typeof pending.mark === 'string' &&
          !(await brewShortcut(this.cache, version)) &&
          !(await exists(brewLock(this.offer.profile))) &&
          (await privateDirectory(this.path)) === directoryId &&
          (await readBrewFile(this.receipt, 8192, true)).id === file.id,
      )
      await unlink(this.receipt)
      return null
    }
    const path = join(this.path, pending.name)
    const info = await brewFile(path, maxBrewArchiveBytes, true)
    requireMatch(brewFileIdentity(info) === pending.archiveId)
    return { pending, path, receiptId: file.id }
  }

  private async removeArchive(path: string, directoryId: string, archiveId: string) {
    const version = /--Irodori-(\d+\.\d+\.\d+)-macos-arm64\.zip$/.exec(path)?.[1]
    requireMatch(version && !(await exists(brewLock(this.offer.profile))))
    await privateDirectory(this.cache)
    requireMatch(
      (await privateDirectory(this.path)) === directoryId &&
        brewFileIdentity(await brewFile(path, maxBrewArchiveBytes, true)) === archiveId,
    )
    const shortcut = await brewShortcut(this.cache, version, path)
    if (shortcut) await unlink(shortcut)
    requireMatch(
      !(await exists(brewLock(this.offer.profile))) &&
        (await privateDirectory(this.path)) === directoryId &&
        brewFileIdentity(await brewFile(path, maxBrewArchiveBytes, true)) === archiveId,
    )
    await unlink(path)
  }

  async discard(id = this.offer.id) {
    const slot = await this.existing()
    requireMatch(slot && slot.pending.id === id)
    await this.removeArchive(slot.path, slot.pending.directoryId, slot.pending.archiveId)
    requireMatch(
      (await privateDirectory(this.path)) === slot.pending.directoryId &&
        (await readBrewFile(this.receipt, 8192, true)).id === slot.receiptId,
    )
    await unlink(this.receipt)
    await rmdir(this.path)
  }

  async inspect() {
    const { id, profile, discovery } = this.offer
    requireMatch(!(await exists(brewLock(profile))))
    const slot = await this.existing(true)
    if (!slot) return false
    if (slot.pending.id !== id) {
      requireMatch(
        slot.pending.expiresAt <= Date.now() || slot.pending.revision < discovery.revision,
      )
      await this.discard(slot.pending.id)
      return false
    }
    try {
      await this.verify()
    } catch (error) {
      // Reclaim damaged bytes only if they still belong to this exact slot.
      // A replacement file or unknown entry makes discard() refuse as well.
      await this.discard()
      throw error
    }
    return true
  }

  async verify(): Promise<BrewPackage> {
    const { build, discovery, id } = this.offer
    const slot = await this.existing()
    requireMatch(
      slot &&
        slot.pending.id === id &&
        slot.pending.name === brewArchiveName(build) &&
        slot.pending.revision === discovery.revision &&
        slot.pending.expiresAt === discovery.expiresAt,
    )
    const { path, pending } = slot
    requireMatch(await brewShortcut(this.cache, build.version, path))
    const file = await verifyDesktopArchive(path, build)
    requireMatch(
      brewFileIdentity(file) === pending.archiveId &&
        (await brewQuarantine(path)) === pending.mark &&
        (await this.existing())?.receiptId === slot.receiptId,
    )
    return Object.freeze({ ...this.offer, archive: path, archiveId: pending.archiveId })
  }

  async download(
    signal: AbortSignal,
    progress: (received: number) => void,
    request: typeof fetch,
    owner: BrewInstallationOwner,
    recheck: () => Promise<void>,
    refresh: () => Promise<void>,
  ) {
    const { build, discovery } = this.offer
    requireMatch(!(await exists(brewLock(this.offer.profile))))
    await checkBrewSpace(this.offer, build.size)
    signal.throwIfAborted()
    for (const dir of [this.cache, this.path]) {
      await mkdir(dir, { mode: 0o700 }).catch((error) => {
        if (error.code !== 'EEXIST') throw error
      })
      await privateDirectory(dir)
    }
    const directoryId = await privateDirectory(this.path)
    requireMatch(!(await this.existing(true)))
    await brewShortcut(this.cache, build.version)
    const slot = {
      id: this.offer.id,
      name: brewArchiveName(build),
      directoryId,
      revision: discovery.revision,
      expiresAt: this.offer.expiresAt,
    }
    let receiptId: string | undefined
    let fetched = false
    try {
      const { path: archive, file } = await stageBrewDownload(
        build,
        this.path,
        signal,
        progress,
        request,
        {
          directory: this.cache,
          started: async (partial, info) => {
            receiptId = await this.publish({ ...slot, partial, archiveId: brewFileIdentity(info) })
          },
        },
      )
      fetched = true
      const archiveId = brewFileIdentity(file)
      signal.throwIfAborted()
      // Only after consent and an authenticated archive. A check must never
      // advance a cask visible to other Homebrew commands on the machine.
      await refresh()
      signal.throwIfAborted()
      await owner.fetch(Object.freeze({ ...this.offer, archive, archiveId }), signal)
      const mark = await brewQuarantine(archive)
      await recheck()
      requireMatch(await brewShortcut(this.cache, build.version, archive))
      const verified = await verifyDesktopArchive(archive, build, signal)
      requireMatch(
        receiptId &&
          brewFileIdentity(verified) === archiveId &&
          (await privateDirectory(this.path)) === directoryId &&
          brewFileIdentity(await brewFile(archive, build.size, true)) === archiveId,
      )
      signal.throwIfAborted()
      await this.publish({ ...slot, archiveId, mark }, receiptId)
    } catch (error) {
      if (receiptId && (await readBrewFile(this.receipt, 8192, true)).id === receiptId)
        await this.existing(true)
      if (fetched && signal.aborted) return false
      throw error
    }
    if (signal.aborted) {
      await this.discard()
      return false
    }
    return true
  }
}

/** Private integration only. Never expose a restart without an offline owner. */
export class BrewInstaller implements UpdateInstaller {
  constructor(
    private readonly enrollment: BrewEnrollment,
    private readonly owner: BrewInstallationOwner,
    private readonly refreshPins: SupervisorPins,
    private readonly request = fetch,
    readonly healthy?: () => Promise<void>,
  ) {}

  needsRegistration() {
    return this.enrollment.needsRegistration()
  }

  async inspect(
    selected: DesktopBuild,
    envelope: Discovery,
    signal = AbortSignal.timeout(15_000),
  ): Promise<VerifiedInstall> {
    const build = Object.freeze(structuredClone(selected))
    Object.freeze(build.requirements)
    const discovery = Object.freeze({ ...envelope })
    const refresh = await this.enrollment.prepareRefresh(
      build,
      discovery,
      this.refreshPins,
      signal,
      this.request,
    )
    const { copy } = refresh
    signal.throwIfAborted()
    const cache = new PendingArchive({ ...copy, build, discovery })
    let ready = await cache.inspect()
    const recheck = async () => {
      const current = await this.enrollment.authorize(build, discovery)
      requireMatch(current.id === copy.id && Date.now() < copy.expiresAt)
    }
    if (ready) await recheck()
    return {
      get ready() {
        return ready
      },
      issuedAt: discovery.issuedAt,
      expiresAt: copy.expiresAt,
      download: async (signal, progress) => {
        await refresh.check(signal)
        ready = await cache.download(signal, progress, this.request, this.owner, recheck, () =>
          refresh.publish(signal),
        )
        return ready
      },
      discard: async () => {
        await cache.discard()
        ready = false
      },
      expire: async () => {
        if (ready) await cache.discard()
      },
      restart: async (idle, shutdown, deadline) => {
        const candidate = await cache.verify()
        requireMatch(idle())
        const attempt = randomUUID()
        const watcher = await this.owner.watch(candidate, attempt, deadline)
        let sent = false
        try {
          await recheck()
          await checkBrewSpace(copy, 0)
          requireMatch(idle())
          return await shutdown(async (authorized) => {
            await recheck()
            const final = await cache.verify()
            requireMatch(authorized() && final.archiveId === candidate.archiveId)
            await watcher.drained(attempt)
            sent = true
          })
        } finally {
          // A "closing" outcome, ordinary quit, EOF or late cancellation is
          // not the receipt. Disarm the watcher unless it received this attempt.
          if (!sent) await watcher.cancel()
        }
      },
    }
  }
}
