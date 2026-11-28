import { createReadStream, constants } from 'node:fs'
import { open, lstat, readFile, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { durableJson, syncDirectory } from './merge/store'
import { identity, sameFile } from './export/files'
import type { FileIdentity } from './export/types'
import { hashImportSource } from './import-source-records'

interface PartialRecord {
  filename: string
  staged: string
  identity: FileIdentity
  hash: string
}
const journalName = 'publishing.json'

/** Filesystems without hard links use an exclusive destination and retain ownership proof until synced. */
export async function copyImportExclusive(
  staged: string,
  path: string,
  hash: string,
  signal: AbortSignal,
) {
  const out = await open(path, 'wx', 0o600),
    candidate = dirname(staged)
  try {
    const record: PartialRecord = {
      filename: basename(path),
      staged: basename(staged),
      identity: identity(await out.stat()),
      hash,
    }
    await durableJson(join(candidate, journalName), record)
    await syncDirectory(candidate)
    for await (const chunk of createReadStream(staged, { signal })) await out.writeFile(chunk)
    await out.sync()
  } finally {
    await out.close()
  }
}

export async function recoverImportPartial(directory: string, candidate: string) {
  const journal = join(candidate, journalName)
  let record: PartialRecord
  try {
    record = JSON.parse(await readFile(journal, 'utf8')) as PartialRecord
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  if (
    !record.filename ||
    basename(record.filename) !== record.filename ||
    !/^original\.[a-z0-9]+$/.test(record.staged) ||
    !/^[a-f0-9]{64}$/.test(record.hash)
  )
    throw new Error('Invalid import publication record.')
  const path = join(directory, record.filename),
    staged = join(candidate, record.staged)
  const target = await lstat(path).catch(() => undefined)
  if (!target || !target.isFile() || !sameFile(target, record.identity)) return
  if ((await hashImportSource(path, new AbortController().signal)) === record.hash) return
  // Preserve external replacements or modifications. Only remove a prefix of our verified staged copy.
  const src = await open(staged, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    if (target.size > (await src.stat()).size) return
    let offset = 0
    for await (const chunk of createReadStream(path)) {
      const bytes = Buffer.allocUnsafe(chunk.length)
      const read = await src.read(bytes, 0, bytes.length, offset)
      if (read.bytesRead !== chunk.length || !bytes.equals(chunk)) return
      offset += chunk.length
    }
    const current = await lstat(path)
    if (
      sameFile(current, record.identity) &&
      current.size === target.size &&
      current.ctimeMs === target.ctimeMs
    )
      await unlink(path)
  } finally {
    await src.close()
  }
}
