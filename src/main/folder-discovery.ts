import type { Stats } from 'node:fs'
import { lstat, opendir } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import {
  fileWitness,
  folderAccess,
  type FolderSources,
  type IndexedFolder,
  type RegisteredFolder,
} from './folder-sources'
import { inspectPortableFolder } from './portable-folder'
import { isPhotoFilename } from './processing/formats'
import { ForegroundYield } from './work-scheduler'

const intervalMs = 2 * 60_000
export const directoryIdentity = (stat: Stats) => JSON.stringify([stat.dev, stat.ino])

/** Never follow a replacement drive or directory just because its mount path was reused. */
export async function resolveWatchedFolder(
  location: IndexedFolder,
): Promise<RegisteredFolder | undefined> {
  const { directory, portableId, watchIdentity } = location
  if (!watchIdentity || location.displaced) return
  const access = folderAccess(directory)
  if (access === 'offline') return
  if (portableId) {
    if (inspectPortableFolder(directory, false, null)?.folderId !== portableId) return
  } else if (directoryIdentity(await lstat(directory)) !== watchIdentity) return
  return { ...location, readOnly: !portableId || access === 'read-only' }
}

async function settledCandidates(directory: string, ignored: Set<string>, signal: AbortSignal) {
  const candidates = new Map<string, string>()
  for await (const entry of await opendir(directory)) {
    signal.throwIfAborted()
    if (
      !entry.isFile() ||
      entry.name.startsWith('.') ||
      ignored.has(entry.name) ||
      !isPhotoFilename(entry.name)
    )
      continue
    const path = join(directory, entry.name)
    const stat = await lstat(path).catch(() => undefined)
    if (stat?.isFile() && stat.size) candidates.set(path, fileWitness(stat))
  }
  // One settling window for the whole batch. Opening rechecks this witness before
  // hashing, after decoding, and at publication; a growing file waits for a later scan.
  if (candidates.size) await delay(1000, undefined, { signal })
  return candidates
}

interface DiscoveryOwner {
  sources(): FolderSources
  available(): boolean
  add(
    folder: RegisteredFolder,
    path: string,
    witness: string,
    signal: AbortSignal,
  ): Promise<boolean>
  completed(folder: IndexedFolder, added: number): void
}

/** One main-process scan at a time, independent of renderer visibility or the selected folder. */
export class FolderDiscovery {
  private timer?: NodeJS.Timeout
  private work?: Promise<void>
  private active?: { id: string; abort: AbortController }
  private again = false
  private stopped = false

  constructor(private owner: DiscoveryOwner) {}

  start(interval = intervalMs): void {
    if (this.timer || this.stopped) return
    this.timer = setInterval(() => void this.check(), interval).unref()
    void this.check()
  }

  watchChanged(id: string, enabled: boolean): void {
    if (!enabled && this.active?.id === id) this.active.abort.abort()
    if (enabled && this.timer) void this.check()
  }

  check(): Promise<void> {
    if (this.stopped) return Promise.resolve()
    this.again = true
    return (this.work ??= this.scan()
      .catch((error: unknown) => console.warn('Could not check watched folders:', error))
      .finally(() => {
        this.work = undefined
      }))
  }

  private async scan(): Promise<void> {
    while (this.again && !this.stopped) {
      this.again = false
      if (!this.owner.available()) return
      for (const { id } of this.owner.sources().folders(true)) {
        if (this.stopped || !this.owner.available()) return
        // A folder may have been unwatched or relocated while a previous folder was scanned.
        const current = this.owner.sources().folder(id)
        if (current?.watchIdentity) await this.scanFolder(current)
      }
    }
  }

  private async scanFolder(location: IndexedFolder): Promise<void> {
    const abort = new AbortController()
    this.active = { id: location.id, abort }
    let added = 0
    try {
      const folder = await resolveWatchedFolder(location)
      if (!folder) return
      const ignored = this.owner.sources().ignoredForDiscovery(folder.id)
      const candidates = await settledCandidates(folder.directory, ignored, abort.signal)
      for (const [path, witness] of candidates) {
        if (abort.signal.aborted || !this.owner.available()) break
        if (await this.addWhenIdle(folder, path, witness, abort.signal)) added++
      }
    } catch (error) {
      if (!abort.signal.aborted)
        console.warn('Watched folder unavailable:', location.directory, error)
    } finally {
      this.active = undefined
      if (added && !this.stopped) this.owner.completed(location, added)
    }
  }

  private async addWhenIdle(
    folder: RegisteredFolder,
    path: string,
    witness: string,
    signal: AbortSignal,
  ): Promise<boolean> {
    do {
      try {
        return await this.owner.add(folder, path, witness, signal)
      } catch (error) {
        if (error instanceof ForegroundYield) continue
        if (!signal.aborted) console.warn('Skipped a watched photograph; will retry:', path, error)
        return false
      }
    } while (!signal.aborted && this.owner.available())
    return false
  }

  stop(): Promise<void> {
    this.stopped = true
    clearInterval(this.timer)
    this.active?.abort.abort()
    return this.work ?? Promise.resolve()
  }
}
