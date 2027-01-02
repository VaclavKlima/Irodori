import { expect, test } from '@playwright/test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { feedRequest, prepareFeed, requestName } from '../scripts/release/desktop-inventory'
import {
  kitDigest,
  kitName,
  launcher,
  legacyKitDigest,
  reviewLauncher,
} from '../scripts/release/mac-feed-kit'
import { provisionSigner, signerOwner, signFeed } from '../scripts/release/mac-feed-signer'
import { upgradeSigner } from '../scripts/release/mac-feed-upgrade'
import { backupKeys, createKeys } from '../scripts/release/mac-release-vault'
import { account, vault, fixture } from './desktop-release-vault.helpers'
import { fixtureArchive, fixtureMac } from './desktop-release-archive.helpers'
import { highlights } from './desktop-updates.helpers'
import { legacySkyModelNotice } from '../src/shared/sky-model-license'

let home: string
test.beforeEach(() => {
  home = mkdtempSync(join(realpathSync(tmpdir()), 'signer-upgrade-'))
})
test.afterEach(() => rmSync(home, { recursive: true, force: true }))

async function setup() {
  const keys = join(home, '.irodori-signing')
  const trust = join(home, 'Irodori Feed Trust')
  const records = join(keys, 'feed-signer')
  const kit = join(home, kitName)
  const staged = join(home, 'staged')
  for (const dir of [kit, staged]) {
    mkdirSync(dir, { mode: 0o700 })
    for (const n of [
      launcher,
      'node',
      'review',
      'signer.mjs',
      'LICENSE',
      'NOTICE',
      'Node-LICENSE',
      ...(dir === staged ? [reviewLauncher] : []),
    ]) {
      writeFileSync(join(dir, n), dir + n, { mode: 0o600 })
    }
  }
  const old = await legacyKitDigest(kit)
  const next = await kitDigest(staged)
  const f = fixture()
  const policy = await createKeys(keys, f.provider, 7)
  await backupKeys(keys, f.provider, policy)
  const owner = { account, vault, policy, kit: old }
  await provisionSigner(keys, trust, owner)
  f.calls.length = 0
  return { keys, trust, records, kit, staged, old, next, owner, ...f }
}

test('upgrade preserves a signed revision, its reservation and the existing owner identity', async () => {
  test.skip(
    process.platform !== 'darwin' || process.arch !== 'arm64',
    'Synthetic ZIP uses Apple tools.',
  )
  const f = await setup()
  const item = fixtureArchive(
    home,
    '0.3.14',
    highlights('0.3.14', legacySkyModelNotice),
    fixtureMac,
  )
  const inventory = join(home, 'inventory.json')
  writeFileSync(inventory, JSON.stringify({ revision: 7, qualified: [item] }))
  const request = join(home, requestName)
  writeFileSync(request, feedRequest(await prepareFeed(inventory)), { mode: 0o600 })
  const first = await signFeed(f.keys, f.trust, request, f.provider, async () => true)
  const snapshot = () => ['latest.json', 'reserved-7'].map((n) => readFileSync(join(f.records, n)))
  const before = snapshot()
  f.calls.length = 0
  const result = await upgradeSigner(home, f.staged, f.old, f.next)
  expect(result.revision).toBe(7)
  expect(await legacyKitDigest(result.backup)).toBe(f.old)
  expect(await kitDigest(f.kit)).toBe(f.next)
  expect(await signerOwner(f.keys)).toEqual({ ...f.owner, kit: f.next })
  expect(snapshot()).toEqual(before)
  expect(f.calls).toEqual([])
  await expect(upgradeSigner(home, f.staged, f.old, f.next)).rejects.toThrow()
  // The version-aware signer must also install over the two-launcher kit
  // while keeping the original picker backup and the existing signed feed.
  writeFileSync(join(f.staged, 'signer.mjs'), 'version-aware fixture')
  const replacement = await kitDigest(f.staged)
  const launcherPath = join(f.kit, reviewLauncher)
  const original = readFileSync(launcherPath)
  writeFileSync(launcherPath, 'modified')
  await expect(upgradeSigner(home, f.staged, f.next, replacement)).rejects.toThrow()
  writeFileSync(launcherPath, original)
  const updated = await upgradeSigner(home, f.staged, f.next, replacement)
  expect(await legacyKitDigest(result.backup)).toBe(f.old)
  expect(await kitDigest(updated.backup)).toBe(f.next)
  expect(await kitDigest(f.kit)).toBe(replacement)
  expect(await signerOwner(f.keys)).toEqual({ ...f.owner, kit: replacement })
  expect(snapshot()).toEqual(before)
  expect(f.calls).toEqual([])
  const refresh = await signFeed(f.keys, f.trust, first.output, f.provider, async () => true)
  expect(refresh.revision).toBe(8)
})

test('wrong pins, unsafe copies, interrupted signing and backup collisions preserve the installed signer', async () => {
  const f = await setup()
  const run = () => upgradeSigner(home, f.staged, f.old, f.next)
  await expect(upgradeSigner(home, f.staged, f.next, f.old)).rejects.toThrow()
  await expect(upgradeSigner(home, f.staged, f.old, 'ac'.repeat(32))).rejects.toThrow()
  const alias = join(home, 'alias')
  symlinkSync(f.staged, alias)
  await expect(upgradeSigner(home, alias, f.old, f.next)).rejects.toThrow()
  const file = join(f.staged, reviewLauncher)
  chmodSync(file, 0o644)
  await expect(run()).rejects.toThrow()
  chmodSync(file, 0o600)
  for (const name of ['reserved-7', 'next.json', 'owner.next']) {
    const pending = join(f.records, name)
    writeFileSync(pending, 'pending')
    await expect(run()).rejects.toThrow(/pending signing records/)
    expect(readFileSync(pending, 'utf8')).toBe('pending')
    rmSync(pending)
  }
  const backup = join(home, kitName + '.backup')
  const pendingReview = join(f.kit, 'pending-review')
  mkdirSync(pendingReview)
  await expect(run()).rejects.toThrow(/pending review/)
  expect(existsSync(pendingReview)).toBe(true)
  rmSync(pendingReview, { recursive: true })
  expect(existsSync(backup)).toBe(false)
  mkdirSync(backup)
  await expect(run()).rejects.toThrow(/EEXIST/)
  expect(readdirSync(backup)).toEqual([])
  expect(await signerOwner(f.keys)).toEqual(f.owner)
  expect(await legacyKitDigest(f.kit)).toBe(f.old)
  expect(f.calls).toEqual([])
})
