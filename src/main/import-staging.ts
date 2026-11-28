import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rm, unlink, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { sameFile, identity } from './export/files'
import { recoverImportPartial } from './import-partial'
import { durableJson, syncDirectory } from './merge/store'
import type { FileIdentity } from './export/types'

interface StagingRecord {
  session: string
  directory: string
  token: string
  identity: FileIdentity
}
const journalDir = (root: string) => join(root, 'import-journals')
const sessionName = (session: string) => `.irodori-import-${session}`
const journalPath = (root: string, session: string) => join(journalDir(root), session + '.json')

async function check(record: StagingRecord) {
  const path = join(record.directory, sessionName(record.session))
  if (
    (await realpath(path)) !== path ||
    !sameFile(record.identity, await lstat(path)) ||
    (await readFile(join(path, '.owner'), 'utf8')) !== record.token
  )
    throw new Error('The import destination disconnected or changed.')
  return path
}

export async function createImportStaging(root: string, directory: string, session: string) {
  const path = join(directory, sessionName(session))
  await mkdir(journalDir(root), { recursive: true })
  await mkdir(path, { mode: 0o700 })
  const token = randomUUID()
  const record: StagingRecord = { directory, token, session, identity: identity(await lstat(path)) }
  await writeFile(join(path, '.owner'), token, { flag: 'wx', mode: 0o600 })
  await durableJson(journalPath(root, session), record)
  await syncDirectory(journalDir(root))
  return { path, validate: () => check(record), finish: () => finish(root, record) }
}
async function finish(root: string, record: StagingRecord) {
  const path = await check(record)
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.isDirectory() && /^[a-f0-9-]{36}$/.test(entry.name))
      await recoverImportPartial(record.directory, join(path, entry.name))
  }
  await rm(path, { recursive: true })
  await syncDirectory(record.directory)
  await unlink(journalPath(root, record.session))
}
export async function recoverImportStaging(root: string, active?: string) {
  await mkdir(journalDir(root), { recursive: true })
  for (const file of await readdir(journalDir(root))) {
    if (!/^[a-f0-9-]{36}\.json$/.test(file) || file === active + '.json') continue
    const record = JSON.parse(await readFile(join(journalDir(root), file), 'utf8')) as StagingRecord
    if (file !== record.session + '.json' || basename(record.session) !== record.session)
      throw new Error('Invalid import recovery record.')
    try {
      await finish(root, record)
    } catch (error) {
      // An offline or replaced volume retains its journal until its owned staging directory returns.
      if (
        (error as NodeJS.ErrnoException).code !== 'ENOENT' &&
        !String(error).includes('disconnected or changed')
      )
        throw error
    }
  }
}
