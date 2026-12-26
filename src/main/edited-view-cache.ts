import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  EDITED_HISTOGRAM_BYTES,
  editedHistogramCount,
  editedViewBytes,
  MAX_EDITED_VIEW_BYTES,
  type EditedViewRef,
  type StoredEditedView,
} from '../shared/edited-view'

const filename = /^([a-f0-9]{64})-([a-f0-9]{64})-([a-f0-9]{64})\.(rgba16|fit16)$/
const digest = (
  ref: EditedViewRef,
  bytes: Uint8Array,
  provisional: boolean,
  bins?: Uint32Array,
) => {
  const hash = createHash('sha256')
    .update(provisional ? 'navigation-fit-v1:' : '')
    .update(`${ref.photoId}:${ref.key}:${ref.width}:${ref.height}:`)
    .update(bytes)
  if (bins) hash.update(bins)
  return hash.digest('hex')
}

/** FullPreviews serializes disk operations, including removal and shutdown. No
 * working-file leases: a read returns a fully verified, independently owned copy. */
export class EditedViewCache {
  private entries = new Map<
    string,
    { path: string; hash: string; bytes: number; provisional: boolean }
  >()
  bytes = 0
  constructor(
    private directory: string,
    private budget: number,
  ) {}

  async open(available: (photoId: string) => boolean) {
    if (!(await lstat(this.directory).catch(() => undefined))?.isDirectory()) return
    const records = []
    for (const file of await readdir(this.directory, { withFileTypes: true })) {
      if (!file.isFile()) continue
      const path = join(this.directory, file.name)
      const match = filename.exec(file.name)
      if (!match && !file.name.startsWith('.tmp-')) continue
      if (!match || !available(match[1])) {
        await rm(path, { force: true })
        continue
      }
      const { size, mtimeMs } = await lstat(path)
      if (!size || size > MAX_EDITED_VIEW_BYTES + EDITED_HISTOGRAM_BYTES || size % 8) {
        await rm(path, { force: true })
        continue
      }
      records.push({
        id: `${match[1]}-${match[2]}`,
        path,
        hash: match[3],
        bytes: size,
        mtimeMs,
        provisional: match[4] === 'fit16',
      })
    }
    for (const item of records.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (item.provisional && this.entries.get(item.id)?.provisional === false) {
        await rm(item.path, { force: true })
        continue
      }
      if (this.entries.has(item.id)) await this.remove(item.id)
      this.entries.set(item.id, item)
      this.bytes += item.bytes
    }
    await this.trim(this.budget)
  }
  private async remove(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    await rm(entry.path, { force: true })
    this.entries.delete(id)
    this.bytes -= entry.bytes
  }
  async forget(photoId: string) {
    for (const id of this.entries.keys()) if (id.startsWith(photoId + '-')) await this.remove(id)
  }
  async trim(limit: number, incomingPhoto?: string) {
    if (this.bytes <= limit) return
    // Keep a useful browsing set: evict spare revisions/eye states before
    // evicting the only view of another photo. Both passes are oldest first.
    const newest = new Map<string, string>()
    for (const id of this.entries.keys()) newest.set(id.slice(0, 64), id)
    // The incoming view will be the newest for this photo even if there
    // was only one previous version when the cache filled up.
    if (incomingPhoto) newest.delete(incomingPhoto)
    for (const id of this.entries.keys()) {
      if (this.bytes <= limit) return
      if (newest.get(id.slice(0, 64)) !== id) await this.remove(id)
    }
    for (const id of this.entries.keys()) {
      if (this.bytes <= limit) break
      await this.remove(id)
    }
  }
  /** Does not open, promote or authenticate the body. Only a speculative
   * caller can stop here; foreground display always goes through get(). */
  has(ref: EditedViewRef) {
    return this.entries.has(`${ref.photoId}-${ref.key}`)
  }
  isProvisional(ref: EditedViewRef) {
    const size = editedViewBytes(ref)
    const entry = this.entries.get(`${ref.photoId}-${ref.key}`)
    return (
      !!entry?.provisional &&
      (entry.bytes === size || entry.bytes === size + EDITED_HISTOGRAM_BYTES)
    )
  }
  async get(ref: EditedViewRef, exactOnly = false): Promise<StoredEditedView | null> {
    const pixelBytes = editedViewBytes(ref)
    const id = `${ref.photoId}-${ref.key}`
    const entry = this.entries.get(id)
    if (
      !entry ||
      (exactOnly && entry.provisional) ||
      (entry.bytes !== pixelBytes && entry.bytes !== pixelBytes + EDITED_HISTOGRAM_BYTES)
    )
      return null
    const size = entry.bytes
    try {
      const handle = await open(entry.path, constants.O_RDONLY | constants.O_NOFOLLOW)
      try {
        const info = await handle.stat()
        if (!info.isFile() || info.size !== size) throw new Error('Invalid edited preview file.')
        const body = Buffer.alloc(size)
        let offset = 0
        while (offset < size) {
          const { bytesRead } = await handle.read(body, offset, size - offset, offset)
          if (!bytesRead) throw new Error('Incomplete edited preview.')
          offset += bytesRead
        }
        if (digest(ref, body, entry.provisional) !== entry.hash)
          throw new Error('Edited preview checksum mismatch.')
        const pixels = body.subarray(0, pixelBytes)
        // Old pixel-only entries are still valid. The optional fixed-size
        // trailer shares the pixels' hash, atomic publication and LRU charge.
        const bins =
          size === pixelBytes ? undefined : new Uint32Array(body.buffer.slice(pixelBytes))
        if (bins) editedHistogramCount(bins)
        this.entries.delete(id)
        this.entries.set(id, entry)
        return { pixels, bins, ...(entry.provisional ? { provisional: true as const } : {}) }
      } finally {
        await handle.close()
      }
    } catch {
      await this.remove(id)
      return null
    }
  }
  async put(
    ref: EditedViewRef,
    pixels: Uint8Array,
    available: number,
    bins?: Uint32Array,
    provisional = false,
  ) {
    const pixelBytes = editedViewBytes(ref)
    if (!(pixels instanceof Uint8Array) || pixels.byteLength !== pixelBytes)
      throw new Error('Invalid edited preview pixels.')
    if (bins !== undefined) editedHistogramCount(bins)
    const size = pixelBytes + (bins?.byteLength ?? 0)
    const id = `${ref.photoId}-${ref.key}`
    const limit = Math.min(available, this.budget)
    const previous = this.entries.get(id)
    if (
      size > limit ||
      (previous && (provisional || (!previous.provisional && previous.bytes >= size)))
    )
      return
    // Include the temporary file in admission. Keep the old frame until
    // publication when it fits, but don't evict a neighbour just to upgrade.
    if (previous && this.bytes + size > limit) await this.remove(id)
    await this.trim(limit - size, ref.photoId)
    await mkdir(this.directory, { recursive: true })
    if (!(await lstat(this.directory)).isDirectory()) return
    const hash = digest(ref, pixels, provisional, bins)
    const path = join(this.directory, `${id}-${hash}.${provisional ? 'fit16' : 'rgba16'}`)
    const temp = join(this.directory, `.tmp-${randomUUID()}`)
    try {
      const handle = await open(temp, 'wx', 0o600)
      try {
        await handle.writeFile(pixels)
        if (bins)
          await handle.writeFile(new Uint8Array(bins.buffer, bins.byteOffset, bins.byteLength))
      } finally {
        await handle.close()
      }
      await rename(temp, path)
      await this.remove(id)
      this.entries.set(id, { path, hash, bytes: size, provisional })
      this.bytes += size
    } finally {
      await rm(temp, { force: true })
    }
  }
}
