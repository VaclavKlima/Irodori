// Upgrade a reviewed kit in place. Keep all key material, the
// existing owner settings and the authenticated signing history in place.
import assert from 'node:assert/strict'
import { constants } from 'node:fs'
import { chmod, copyFile, mkdir, readdir, rename, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { brewFile, privateDirectory } from '../../src/main/desktop-updates/homebrew/files.ts'
import { syncFile } from '../../src/main/export/files.ts'
import { kitDigest, kitName, launcher, legacyKitDigest, reviewLauncher } from './mac-feed-kit.ts'
import { previousFeed, signerOwner } from './mac-feed-signer.ts'
import { readReleasePolicy } from './mac-release-policy.ts'

export async function upgradeSigner(
  home: string,
  staged: string,
  original: string,
  replacement: string,
) {
  const kit = join(home, kitName)
  const root = join(home, '.irodori-signing')
  const records = join(root, 'feed-signer')
  const trust = join(home, 'Irodori Feed Trust')
  const owner = await signerOwner(root)
  assert(owner.kit === original && original !== replacement)
  await privateDirectory(kit)
  // The original picker kit had only one launcher. Never omit Review.command
  // from the fingerprint when it is present, even on a failed verification.
  const directReview = (await readdir(kit)).includes(reviewLauncher)
  const installedDigest = async (directory: string) => {
    await privateDirectory(directory)
    const entries = await readdir(directory)
    assert(!entries.includes('pending-review'), 'Resolve the pending review before upgrading.')
    assert(entries.includes(reviewLauncher) === directReview)
    return directReview ? kitDigest(directory) : legacyKitDigest(directory)
  }
  assert((await installedDigest(kit)) === original && (await kitDigest(staged)) === replacement)
  // A Mac that signed 0.3.15 may already have the picker-only backup.
  const backup = join(home, kitName + '.backup' + (directReview ? '-' + original : ''))
  const incoming = join(backup, 'incoming')
  const saved = join(backup, kitName)
  await privateDirectory(trust)
  const pins = await readReleasePolicy(trust)
  assert(
    pins.policy === owner.policy &&
      (await readReleasePolicy(join(root, 'trust'))).policy === owner.policy,
  )
  const previous = await previousFeed(records, pins)
  const revision = previous?.feed.revision ?? pins.minimumRevision - 1
  const files = (await readdir(records)).sort()
  const reservations = revision - pins.minimumRevision + 1
  assert(
    files.length === 2 + reservations &&
      files.every(
        (name) =>
          ['owner.json', 'latest.json'].includes(name) ||
          (/^reserved-[1-9]\d*$/.test(name) &&
            Number(name.slice(9)) >= pins.minimumRevision &&
            Number(name.slice(9)) <= revision),
      ),
    'Unexpected or pending signing records.',
  )
  const unchanged = async () => {
    assert(isDeepStrictEqual(await signerOwner(root), owner))
    assert(isDeepStrictEqual((await readdir(records)).sort(), files))
    assert(isDeepStrictEqual(await previousFeed(records, pins), previous))
  }

  // Exclusive backup creation doubles as the upgrade lock. Never move a
  // checkout directory or its extra files into the trusted installation.
  await mkdir(backup, { mode: 0o700 })
  await privateDirectory(backup)
  await mkdir(incoming, { mode: 0o700 })
  for (const name of [
    launcher,
    reviewLauncher,
    'node',
    'review',
    'signer.mjs',
    'LICENSE',
    'NOTICE',
    'Node-LICENSE',
  ]) {
    const source = join(staged, name)
    const target = join(incoming, name)
    await brewFile(source, 256 * 1024 ** 2, true)
    await copyFile(source, target, constants.COPYFILE_EXCL)
    await chmod(target, [launcher, reviewLauncher, 'node', 'review'].includes(name) ? 0o700 : 0o600)
    await syncFile(target)
  }
  await syncFile(incoming)
  assert((await kitDigest(incoming)) === replacement && (await installedDigest(kit)) === original)
  const next = join(records, 'owner.next')
  const updated = { ...owner, kit: replacement }
  await unchanged()
  await rename(kit, saved)
  let installed = false
  try {
    await rename(incoming, kit)
    installed = true
    assert((await installedDigest(saved)) === original && (await kitDigest(kit)) === replacement)
    await syncFile(backup)
    await syncFile(home)
    await unchanged()
    await writeFile(next, JSON.stringify(updated), { mode: 0o600, flag: 'wx', flush: true })
    assert(isDeepStrictEqual(await signerOwner(root), owner))
    await rename(next, join(records, 'owner.json'))
  } catch (error) {
    if (installed) await rename(kit, incoming)
    await rename(saved, kit)
    throw error
  }
  await syncFile(records)
  assert(isDeepStrictEqual(await signerOwner(root), updated))
  assert(isDeepStrictEqual(await previousFeed(records, pins), previous))
  return { backup: saved, revision, kit: replacement }
}

if (import.meta.main) {
  const [staged, original, replacement] = process.argv.slice(2)
  assert(
    process.platform === 'darwin' &&
      process.arch === 'arm64' &&
      process.argv.length === 5 &&
      !process.env.NODE_OPTIONS &&
      !process.execArgv.length,
    'Usage: node scripts/release/mac-feed-upgrade.ts NEW_KIT OLD_SHA256 NEW_SHA256',
  )
  process.umask(0o077)
  try {
    console.log(
      'Upgraded signer. No signature or publication.',
      await upgradeSigner(userInfo().homedir, staged, original, replacement),
    )
  } catch {
    console.error(
      'Signer upgrade stopped. Preserve the current kit, any backup and the existing owner records for inspection. Do not initialize again.',
    )
    process.exitCode = 1
  }
}
