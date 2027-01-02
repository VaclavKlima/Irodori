// The operator supplies the independently retained last signed receipt. The
// owner signer also checks it against its own revision and release ledger.
import assert from 'node:assert/strict'
import { basename, join } from 'node:path'
import {
  compareStableVersions,
  desktopAsset,
  verifyDesktopArchive,
  verifyDesktopFeed,
  type DesktopBuild,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import { checkBrewArchive } from '../../src/main/desktop-updates/homebrew/download.ts'
import {
  brewFile,
  brewFileIdentity,
  privateDirectory,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { eligibleBrewVersion } from '../../src/main/desktop-updates/homebrew/proof.ts'
import { desktopHistory, requireReleaseHistory } from './desktop-highlights.ts'
import { datedFeed, feedRequest } from './desktop-inventory.ts'
import { readReleasePolicy, type releasePolicy } from './mac-release-policy.ts'

const archiveLimit = 2 ** 31 - 1

export async function pilotFeed(
  input: string,
  prior: Buffer,
  trust: string,
  version: string,
  sha256: string,
  changelog: string,
  now = Date.now(),
) {
  const { keys, minimumRevision } = await readReleasePolicy(trust)
  const previous = verifyDesktopFeed(prior, keys, minimumRevision, now)
  assert(
    eligibleBrewVersion(version) &&
      compareStableVersions(version, previous.history.at(-1)!.version) > 0,
    'Expected a newer Mac pilot version.',
  )
  const history = desktopHistory(changelog, version)
  assert.deepEqual(history.slice(0, -1), previous.history, 'The signed release history changed.')
  const directory = await privateDirectory(input)
  const asset = desktopAsset(version, 'darwin')
  const target: DesktopBuild = {
    version,
    platform: 'darwin',
    requirements: { minimumMacOS: '26.0' },
    upgradeFrom: '0.3.0',
    sha256,
    ...asset,
    installation: 'manual',
    size: Number((await brewFile(join(input, basename(asset.url)), archiveLimit)).size),
  }
  checkBrewArchive(target)
  const revision = previous.revision + 1
  const builds = [...previous.builds, target]
  const feed = datedFeed({ revision, builds, history }, now, minimumRevision)
  for (const build of builds) {
    const path = join(input, basename(build.url))
    const before = await brewFile(path, archiveLimit)
    const checked = await verifyDesktopArchive(path, build)
    for (const info of [before, await brewFile(path, archiveLimit)])
      assert(
        brewFileIdentity(info) === brewFileIdentity(checked) && info.ctimeNs === checked.ctimeNs,
      )
  }
  assert.equal(await privateDirectory(input), directory)
  const qualified = builds.map(({ version, platform, requirements, upgradeFrom, sha256 }) => ({
    version,
    platform,
    requirements,
    upgradeFrom,
    sha256,
  }))
  const inventory = Buffer.from(JSON.stringify({ revision, qualified }, null, 2) + '\n')
  return { feed, request: feedRequest(feed), inventory }
}

export function verifyPilotFeed(
  wire: Buffer,
  request: Buffer,
  keys: ReturnType<typeof releasePolicy>['keys'],
  floor: number,
  now = Date.now(),
) {
  const feed = verifyDesktopFeed(wire, keys, floor, now)
  requireReleaseHistory(feed.history)
  assert(feedRequest(feed).equals(request), 'The signed feed does not match the reviewed request.')
  return feed
}
