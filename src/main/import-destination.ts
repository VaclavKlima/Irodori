import { link, lstat, unlink } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { hashImportSource } from './import-source-records'
import { copyImportExclusive } from './import-partial'
import { syncDirectory } from './merge/store'

export function matchesImportName(original: string, candidate: string): boolean {
  if (original === candidate) return true
  const ext = extname(original)
  const stem = original.slice(0, original.length - ext.length)
  if (!candidate.startsWith(stem + ' (') || !candidate.endsWith(')' + ext)) return false
  const suffix = candidate.slice(stem.length + 2, candidate.length - ext.length - 1)
  return /^[1-9][0-9]*$/.test(suffix) && Number(suffix) >= 2
}

/** Publish with exclusive creation on both Unix volumes and removable filesystems. */
export async function publishImportFile(
  directory: string,
  filename: string,
  staged: string,
  hash: string,
  signal: AbortSignal,
) {
  if (filename !== basename(filename) || !filename) throw new Error('Invalid import filename.')
  const ext = extname(filename),
    stem = filename.slice(0, filename.length - ext.length)
  for (let index = 1; index < 100000; index++) {
    signal.throwIfAborted()
    const path = join(directory, index === 1 ? filename : `${stem} (${index})${ext}`)
    try {
      try {
        await link(staged, path)
      } catch (error) {
        if (
          !['ENOTSUP', 'ENOSYS', 'EOPNOTSUPP', 'EPERM', 'EACCES', 'EXDEV'].includes(
            (error as NodeJS.ErrnoException).code ?? '',
          )
        )
          throw error
        await copyImportExclusive(staged, path, hash, signal)
      }
      if ((await hashImportSource(path, new AbortController().signal)) !== hash)
        throw new Error('The destination copy did not match the source hash.')
      await unlink(staged)
      await syncDirectory(directory)
      return { path, duplicate: false }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const info = await lstat(path)
      if (
        info.isFile() &&
        !info.isSymbolicLink() &&
        (await hashImportSource(path, signal)) === hash
      )
        return { path, duplicate: true }
    }
  }
  throw new Error('Too many filename conflicts in the destination.')
}
