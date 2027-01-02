import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, open, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  currentDesktopAsset,
  desktopAsset,
  verifyDesktopArchive,
  type DesktopFeed,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import { releaseAssetBytes } from '../../src/main/desktop-updates/homebrew/download.ts'
import {
  brewFile,
  brewFileIdentity,
  privateDirectory,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { eligibleBrewVersion } from '../../src/main/desktop-updates/homebrew/proof.ts'
import { present } from './desktop-release-workspace.ts'

const releaseTimeout = 30 * 60_000

export function pilotAssetNames(version: string) {
  assert(eligibleBrewVersion(version), 'Expected a Mac pilot version.')
  const zip = basename(currentDesktopAsset(version, 'darwin').url)
  return [
    zip,
    zip + '.sha256',
    `Irodori-${version}-linux-x64-sources.tar.zst`,
    'ffmpeg-2b68d2ba.tar.gz',
    'SHA256SUMS',
  ].sort()
}

function checkIdentity({ size, sha256 }: { size: number; sha256: string }) {
  assert(
    Number.isSafeInteger(size) && size > 0 && size < 2 ** 31 && /^[a-f0-9]{64}$/.test(sha256),
    'Invalid release asset identity.',
  )
}

// Check what a user can fetch anonymously. Never persist temporary redirect URLs.
export async function checkPublishedAssets(
  version: string,
  assets: ReadonlyArray<{ name: string; size: number; sha256: string }>,
  request = fetch,
) {
  const names = pilotAssetNames(version)
  const expected = new Map(assets.map(({ name, size, sha256 }) => [name, { size, sha256 }]))
  assert(
    assets.length === names.length && names.every((name) => expected.has(name)),
    'Unexpected publication assets.',
  )
  assets.forEach(checkIdentity)
  const base = currentDesktopAsset(version, 'darwin').url
  for (const name of names) {
    const { size, sha256 } = expected.get(name)!
    const hash = createHash('sha256')
    const signal = AbortSignal.timeout(releaseTimeout)
    for await (const chunk of releaseAssetBytes(new URL(name, base).href, size, signal, request))
      hash.update(chunk)
    assert(hash.digest('hex') === sha256, `Published digest mismatch for ${name}.`)
  }
}

/** Call only with the verified previous feed. Resolve old owner URLs under the current owner. */
export async function retainArchives(input: string, prior: DesktopFeed, request = fetch) {
  const directory = await privateDirectory(input)
  for (const build of prior.builds) {
    checkIdentity(build)
    assert(build.url === desktopAsset(build.version, build.platform).url)
    const { url } = currentDesktopAsset(build.version, build.platform)
    const path = join(input, basename(url))
    if (await present(path)) {
      await brewFile(path, build.size)
      const verified = await verifyDesktopArchive(path, build)
      const after = await brewFile(path, build.size)
      assert(
        brewFileIdentity(verified) === brewFileIdentity(after) &&
          verified.ctimeNs === after.ctimeNs,
      )
      continue
    }

    const partial = join(input, '.retaining-' + randomUUID())
    const file = await open(partial, 'wx', 0o600)
    try {
      const signal = AbortSignal.timeout(releaseTimeout)
      await file.writeFile(releaseAssetBytes(url, build.size, signal, request), { signal })
      await file.sync()
      const verified = await verifyDesktopArchive(partial, build, signal)
      const opened = await file.stat({ bigint: true })
      assert(
        brewFileIdentity(verified) === brewFileIdentity(opened) &&
          opened.nlink === 1n &&
          verified.ctimeNs === opened.ctimeNs,
      )
      assert.equal(await privateDirectory(input), directory)
      await link(partial, path)
    } finally {
      const opened = await file.stat({ bigint: true }).finally(() => file.close())
      const current = await lstat(partial, { bigint: true })
      if (brewFileIdentity(opened) === brewFileIdentity(current)) await unlink(partial)
    }
  }
  assert.equal(await privateDirectory(input), directory)
}
