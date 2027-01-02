// Shared by the editor, detached owner and the offline release verifier.
// Keep this module usable directly from Node without Electron or a bundler.
import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { checkSupervisorPins, supervisorFiles, type SupervisorPins } from './proof.ts'

function requireMatch(condition: unknown): asserts condition {
  if (!condition) throw Error('Could not confirm ownership of this Homebrew file.')
}

export function brewFileIdentity(info: BigIntStats) {
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`
}

export const brewLock = (profile: string) => join(profile, 'homebrew-install.lock')
export const brewCache = (profile: string) => join(profile, 'homebrew-cache')
export const supervisorRoot = (profile: string) => join(profile, 'homebrew-supervisor')
export const supervisorEnvironment = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LC_ALL: 'C' }

export async function privateDirectory(path: string) {
  const info = await lstat(path, { bigint: true })
  requireMatch(
    info.isDirectory() &&
      info.uid === BigInt(process.getuid!()) &&
      (info.mode & 0o7777n) === 0o700n &&
      (await realpath(path)) === path,
  )
  return brewFileIdentity(info)
}

export async function brewFile(path: string, limit: number, privateFile = false) {
  const before = await lstat(path, { bigint: true })
  requireMatch(
    before.isFile() &&
      before.nlink === 1n &&
      before.uid === BigInt(process.getuid!()) &&
      !(before.mode & (privateFile ? 0o077n : 0o022n)) &&
      before.size > 0n &&
      before.size <= BigInt(limit) &&
      (await realpath(path)) === path,
  )
  return before
}

export async function readBrewFile(path: string, limit = 16_384, privateFile = false) {
  const before = await brewFile(path, limit, privateFile)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const same = (info: BigIntStats) =>
      brewFileIdentity(info) === brewFileIdentity(before) && info.ctimeNs === before.ctimeNs
    requireMatch(same(await file.stat({ bigint: true })))
    const bytes = Buffer.alloc(Number(before.size) + 1)
    const { bytesRead } = await file.read(bytes)
    requireMatch(bytesRead === bytes.length - 1 && same(await lstat(path, { bigint: true })))
    return { bytes: bytes.subarray(0, bytesRead), id: brewFileIdentity(before) }
  } finally {
    await file.close()
  }
}

export async function verifySupervisor(root: string, pins: SupervisorPins) {
  checkSupervisorPins(pins)
  await privateDirectory(root)
  for (const name of supervisorFiles) {
    const path = join(root, name)
    const before = await brewFile(path, 256 * 1024 ** 2, true)
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const digest = createHash('sha256')
      const opened = await file.stat({ bigint: true })
      if (
        brewFileIdentity(before) !== brewFileIdentity(opened) ||
        (before.mode & 0o7777n) !== (name === 'owner.mjs' ? 0o600n : 0o700n)
      )
        throw Error('Unexpected supervisor file.')
      for await (const chunk of file.createReadStream({
        autoClose: false,
        end: Number(before.size),
      }))
        digest.update(chunk)
      const after = await brewFile(path, 256 * 1024 ** 2, true)
      if (
        brewFileIdentity(before) !== brewFileIdentity(after) ||
        before.ctimeNs !== after.ctimeNs ||
        digest.digest('hex') !== pins[name]
      )
        throw Error('Homebrew supervisor did not match this build.')
    } finally {
      await file.close()
    }
  }
}
