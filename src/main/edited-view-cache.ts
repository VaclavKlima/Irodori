import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { editedViewBytes, MAX_EDITED_VIEW_BYTES, type EditedViewRef } from '../shared/edited-view'

const filename = /^([a-f0-9]{64})-([a-f0-9]{64})-([a-f0-9]{64})\.rgba16$/
const digest = (ref: EditedViewRef, bytes: Uint8Array) =>
  createHash('sha256')
    .update(`${ref.photoId}:${ref.key}:${ref.width}:${ref.height}:`)
    .update(bytes)
    .digest('hex')

/** FullPreviews serializes disk operations, including removal and shutdown. No
 * working-file leases: a read returns a fully verified, independently owned copy. */
export class EditedViewCache {
  private entries = new Map<string, { path: string; hash: string; bytes: number }>()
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
      if (!size || size > MAX_EDITED_VIEW_BYTES || size % 8) {
        await rm(path, { force: true })
        continue
      }
      records.push({ id: `${match[1]}-${match[2]}`, path, hash: match[3], bytes: size, mtimeMs })
    }
    for (const item of records.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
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
  async trim(limit: number) {
    for (const id of this.entries.keys()) {
      if (this.bytes <= limit) break
      await this.remove(id)
    }
  }
  async get(ref: EditedViewRef): Promise<Uint8Array | null> {
    const size = editedViewBytes(ref)
    const id = `${ref.photoId}-${ref.key}`
    const entry = this.entries.get(id)
    if (!entry || entry.bytes !== size) return null
    try {
      const handle = await open(entry.path, constants.O_RDONLY | constants.O_NOFOLLOW)
      try {
        const info = await handle.stat()
        if (!info.isFile() || info.size !== size) throw new Error('Invalid edited preview file.')
        const pixels = Buffer.alloc(size)
        let offset = 0
        while (offset < size) {
          const { bytesRead } = await handle.read(pixels, offset, size - offset, offset)
          if (!bytesRead) throw new Error('Incomplete edited preview.')
          offset += bytesRead
        }
        if (digest(ref, pixels) !== entry.hash) throw new Error('Edited preview checksum mismatch.')
        this.entries.delete(id)
        this.entries.set(id, entry)
        return pixels
      } finally {
        await handle.close()
      }
    } catch {
      await this.remove(id)
      return null
    }
  }
  async put(ref: EditedViewRef, pixels: Uint8Array, available: number) {
    const size = editedViewBytes(ref)
    if (!(pixels instanceof Uint8Array) || pixels.byteLength !== size)
      throw new Error('Invalid edited preview pixels.')
    const id = `${ref.photoId}-${ref.key}`
    const limit = Math.min(available, this.budget)
    if (this.entries.has(id) || size > limit) return
    await this.trim(limit - size)
    await mkdir(this.directory, { recursive: true })
    if (!(await lstat(this.directory)).isDirectory()) return
    const hash = digest(ref, pixels)
    const path = join(this.directory, `${id}-${hash}.rgba16`)
    const temp = join(this.directory, `.tmp-${randomUUID()}`)
    try {
      await writeFile(temp, pixels, { flag: 'wx', mode: 0o600 })
      await rename(temp, path)
      this.entries.set(id, { path, hash, bytes: size })
      this.bytes += size
    } finally {
      await rm(temp, { force: true })
    }
  }
}
