import { createHash, createPrivateKey, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  compareStableVersions,
  desktopAsset,
  desktopFeedLifetime,
  validateDesktopFeed,
  verifyDesktopArchive,
  verifyDesktopFeed,
  type DesktopBuild,
  type DesktopFeed,
  type QualifiedArchive,
} from '../../src/main/desktop-releases.ts'
import {
  desktopUpdateSource,
  type DesktopUpdateConfig,
} from '../../src/main/desktop-update-source.ts'
import { skyModelNotice } from '../../src/shared/sky-model-license.ts'
import { desktopHistory } from './desktop-highlights.ts'

// Rebuild the entire supported inventory, not a diff against an untrusted public
// feed. Only the maintainer's reviewed pins qualify files for signing.
async function prepareFeed(inventory: string): Promise<DesktopFeed> {
  const { revision, qualified }: { revision: number; qualified: QualifiedArchive[] } = JSON.parse(
    await readFile(inventory, 'utf8'),
  )
  if (!Array.isArray(qualified) || !qualified.length) throw new Error('Empty desktop inventory.')
  const builds: DesktopBuild[] = []
  for (const archive of qualified) {
    const asset = desktopAsset(archive.version, archive.platform)
    if (
      Object.keys(archive).some(
        (key) => !['version', 'platform', 'upgradeFrom', 'requirements', 'sha256'].includes(key),
      )
    )
      throw new Error('Unexpected qualification field.')
    const path = join(dirname(inventory), basename(asset.url))
    const build: DesktopBuild = {
      ...archive,
      ...asset,
      installation: 'manual',
      size: (await stat(path)).size,
    }
    await verifyDesktopArchive(path, build)
    builds.push(build)
  }
  builds.sort(
    (a, b) => compareStableVersions(a.version, b.version) || a.platform.localeCompare(b.platform),
  )
  const issuedAt = Date.now()
  const feed: DesktopFeed = {
    schema: 'irodori-desktop-v1',
    revision,
    issuedAt,
    expiresAt: issuedAt + desktopFeedLifetime,
    notice: skyModelNotice,
    history: desktopHistory(await readFile('CHANGELOG.md', 'utf8'), builds.at(-1)!.version),
    builds,
  }
  validateDesktopFeed(feed, 1, issuedAt)
  return feed
}

// The archive directory also contains private qualification inputs. Never publish
// that tree or re-read the feed from its source after verifying its signature.
async function stagePages(root: string, bytes: Uint8Array) {
  await mkdir(root)
  await mkdir(join(root, 'updates'))
  await writeFile(join(root, '.nojekyll'), '')
  await writeFile(join(root, '.gitattributes'), 'updates/desktop-v1.signed binary\n')
  await writeFile(
    join(root, 'index.html'),
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>Irodori updates</title>' +
      '<a href="https://github.com/VaclavKlima/Irodori#install-irodori">Download and install Irodori</a></html>\n',
  )
  await writeFile(join(root, 'updates', 'desktop-v1.signed'), bytes, { flag: 'wx' })
}

// Validate the exact public bytes using the same rules as the app. A DER
// decoder alone can accept trailing data that must never enter a build.
async function publicConfig(revision: number, paths: string[]): Promise<DesktopUpdateConfig> {
  const publicKeys = await Promise.all(paths.map((path) => readFile(path, 'base64')))
  return { minimumRevision: revision, publicKeys, installation: 'manual' }
}

const [action, input, keyPath, destination, ...extra] = process.argv.slice(2)
if (
  !input ||
  !keyPath ||
  !destination ||
  !['config', 'sign', 'verify', 'stage-pages'].includes(action) ||
  (action === 'config'
    ? !destination.endsWith('.json') || extra.length > 3
    : extra.length !== (action === 'stage-pages' ? 1 : 0))
)
  throw new Error(
    'Usage: node scripts/release/desktop-feed.ts config MIN_REVISION PUBLIC.der NEW_CONFIG.json [OTHER_PUBLIC.der ...]\n' +
      '       node scripts/release/desktop-feed.ts sign INVENTORY PUBLIC.der NEW_FEED < PRIVATE.pem\n' +
      '       node scripts/release/desktop-feed.ts verify FEED PUBLIC.der|CONFIG.json ARCHIVE_DIRECTORY\n' +
      '       node scripts/release/desktop-feed.ts stage-pages FEED PUBLIC.der|CONFIG.json ARCHIVE_DIRECTORY NEW_PAGES_ROOT',
  )

if (action === 'config') {
  if (!/^[1-9]\d*$/.test(input)) throw new Error('Expected a positive revision floor.')
  const config = await publicConfig(Number(input), [keyPath, ...extra])
  desktopUpdateSource(config)
  await writeFile(destination, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' })
  for (const encoded of config.publicKeys)
    console.log(
      `Public SPKI SHA-256: ${createHash('sha256').update(encoded, 'base64').digest('hex')}`,
    )
} else if (action === 'sign') {
  const { keys } = desktopUpdateSource(await publicConfig(1, [keyPath]))
  const feed = await prepareFeed(input)
  const payload = Buffer.from(JSON.stringify(feed))
  // Read only from stdin. Never put private key material in the inventory, command line or package.
  const privateKey = createPrivateKey(readFileSync(0))
  if (privateKey.asymmetricKeyType !== 'ed25519')
    throw new Error('Expected an Ed25519 signing key.')
  const bytes = Buffer.concat([sign(null, payload, privateKey), payload])
  verifyDesktopFeed(bytes, keys, feed.revision)
  await writeFile(destination, bytes, { flag: 'wx' })
  console.log(`Signed desktop revision ${feed.revision} with ${feed.builds.length} builds.`)
} else {
  const config = keyPath.endsWith('.json')
    ? JSON.parse(await readFile(keyPath, 'utf8'))
    : await publicConfig(1, [keyPath])
  const { keys, minimumRevision } = desktopUpdateSource(config)
  const bytes = await readFile(input)
  const feed = verifyDesktopFeed(bytes, keys, minimumRevision)
  for (const build of feed.builds)
    await verifyDesktopArchive(join(destination, basename(build.url)), build)
  if (action === 'stage-pages') {
    await stagePages(extra[0], bytes)
    console.log(`Staged desktop revision ${feed.revision} for GitHub Pages. Nothing was published.`)
  } else console.log(JSON.stringify(feed, null, 2))
}
