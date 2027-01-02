import { expect, test } from '@playwright/test'
import { generateKeyPairSync, hash } from 'node:crypto'
import { mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { desktopHistory } from '../scripts/release/desktop-highlights'
import { datedFeed, feedRequest } from '../scripts/release/desktop-inventory'
import { checkPublishedAssets, retainArchives } from '../scripts/release/mac-release-downloads'
import { pilotFeed, verifyPilotFeed } from '../scripts/release/mac-release-history'
import { readReleasePolicy } from '../scripts/release/mac-release-policy'
import { desktopAsset } from '../src/main/desktop-updates/discovery/releases'
import { build, config, linux, signed } from './desktop-updates.helpers'

const now = 1_800_000_000_000
const version = '0.3.17'
const text = `## 0.3.17 — Mac pilot
- Install a registered editor.
## 0.3.16 — Shared release
- Compare before exporting.
## 0.3.9 — New format
- Review the catalog.
- **Before upgrading:** This upgrades the catalog.
## 0.3.0 — Folders
- Browse local photos.
`
const history = desktopHistory(text, '0.3.16')
const builds = [build('0.3.16'), build('0.3.16', linux)].map((item) => ({
  ...item,
  sha256: hash('sha256', item.platform),
  size: item.platform.length,
}))
const prior = datedFeed({ revision: 4, history, builds }, now - 1000, 3)
const zip = basename(desktopAsset(version, 'darwin').url)
const sha256 = hash('sha256', 'editor')
let root: string
const prepare = (wire = signed(prior), notes = text, target = version) =>
  pilotFeed(root, wire, root, target, sha256, notes, now)

test.beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'mac-release-history-')))
  await writeFile(join(root, 'desktop.json'), JSON.stringify(config))
  await writeFile(join(root, 'desktop.der'), Buffer.from(config.publicKeys[0], 'base64'))
  for (const name of ['enrollment.der', 'setup.der']) {
    const { publicKey } = generateKeyPairSync('ed25519')
    await writeFile(join(root, name), publicKey.export({ format: 'der', type: 'spki' }))
  }
  for (const build of builds) await writeFile(join(root, basename(build.url)), build.platform)
  await writeFile(join(root, zip), 'editor')
})
test.afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

test('one new Mac request keeps signed Mac and Linux records and accepts a separately dated reply', async () => {
  const { feed, inventory, request } = await prepare()
  expect(feed.revision).toBe(5)
  expect(feed.builds.slice(0, -1)).toEqual(builds)
  expect(feed.builds.at(-1)).toEqual({
    version,
    platform: 'darwin',
    requirements: { minimumMacOS: '26.0' },
    upgradeFrom: '0.3.0',
    sha256,
    ...desktopAsset(version, 'darwin'),
    installation: 'manual',
    size: 6,
  })
  expect(JSON.parse(inventory.toString())).toEqual({
    revision: 5,
    qualified: feed.builds.map(({ version, platform, requirements, upgradeFrom, sha256 }) => ({
      version,
      platform,
      requirements,
      upgradeFrom,
      sha256,
    })),
  })
  const reply = datedFeed(feed, now + 1000, 5)
  const { keys } = await readReleasePolicy(root)
  expect(verifyPilotFeed(signed(reply), request, keys, 5, now + 1001)).toEqual(reply)
  expect(request).toEqual(feedRequest(feed))
})

test('rejects a stale or unauthenticated receipt, changed notes, duplicate versions and synthetic releases', async () => {
  const forged = signed(prior)
  forged[0] ^= 1
  await expect(prepare(forged)).rejects.toThrow(/signature/)
  await expect(prepare(signed({ ...prior, revision: 2 }))).rejects.toThrow(/revision/)
  await expect(prepare(signed({ ...prior, expiresAt: now }))).rejects.toThrow(/validity/)
  await expect(prepare(undefined, text.replace('Shared release', 'Rewritten'))).rejects.toThrow(
    /history/,
  )
  await expect(prepare(undefined, text, '0.3.16')).rejects.toThrow(/newer/)
  await expect(prepare(undefined, text, '0.251.1')).rejects.toThrow(/newer/)
})

test('rehashes retained and new archives and refuses links', async () => {
  const old = join(root, basename(builds[1].url))
  await writeFile(old, 'other')
  await expect(prepare()).rejects.toThrow(/digest/)
  await writeFile(old, 'linux')
  await writeFile(join(root, zip), 'edited')
  await expect(prepare()).rejects.toThrow(/digest/)
  await rm(join(root, zip))
  await writeFile(join(root, 'other'), 'editor')
  await symlink('other', join(root, zip))
  await expect(prepare()).rejects.toThrow()
})

test('a valid signature alone cannot replace the reviewed revision, notes or archive set', async () => {
  const { feed, request } = await prepare()
  const { keys } = await readReleasePolicy(root)
  const check = (wire: Buffer) => verifyPilotFeed(wire, request, keys, 4, now)
  for (const changed of [
    { ...feed, revision: 6 },
    { ...feed, builds: feed.builds.slice(1) },
    { ...feed, history: feed.history.map((item) => ({ ...item, title: 'Other' })) },
  ])
    expect(() => check(signed(changed))).toThrow(/reviewed request/)
  const tampered = signed(feed)
  tampered[0] ^= 1
  expect(() => check(tampered)).toThrow(/signature/)
})

const base = 'https://github.com/IrodoriApp/Irodori/releases/download/v'
const cdn =
  'https://release-assets.githubusercontent.com/github-production-release-asset/1373470999/12345678-9abc-def0-1234-56789abcdef0?temporary=private'
const redirect = (location = cdn) => new Response(null, { status: 302, headers: { location } })
const response = (bytes: string, size = bytes.length) =>
  new Response(bytes, { headers: { 'Content-Length': String(size) } })
const assets = [
  zip,
  zip + '.sha256',
  'Irodori-0.3.17-linux-x64-sources.tar.zst',
  'ffmpeg-2b68d2ba.tar.gz',
  'SHA256SUMS',
].map((name) => ({ name, size: name.length, sha256: hash('sha256', name) }))

test('anonymous publication check streams only the five approved assets from the release', async () => {
  const urls: string[] = []
  await checkPublishedAssets(version, assets, async (url, options) => {
    expect(options).toMatchObject({ redirect: 'manual', credentials: 'omit', cache: 'no-store' })
    if (url === cdn) return response(basename(urls.at(-1)!))
    urls.push(String(url))
    return redirect()
  })
  expect(urls.sort()).toEqual(assets.map(({ name }) => base + version + '/' + name).sort())
  for (const changed of [
    assets.slice(1),
    [...assets, assets[0]],
    [...assets.slice(1), assets[1]],
    [...assets.slice(1), { ...assets[0], name: '../other' }],
    [...assets.slice(1), { ...assets[0], sha256: 'invalid' }],
  ])
    await expect(
      checkPublishedAssets(version, changed, async () => {
        urls.push('unexpected')
        return response('unexpected')
      }),
    ).rejects.toThrow()
  expect(urls).toHaveLength(5)
})

test('publication rejects changed content and untrusted redirects without exposing URLs', async () => {
  const check = (request: typeof fetch) => checkPublishedAssets(version, assets, request)
  await expect(
    check(async (url) => response('x'.repeat(basename(String(url)).length))),
  ).rejects.toThrow(/digest mismatch/)
  await expect(check(async () => response('x'))).rejects.toThrow(/Invalid GitHub/)
  await expect(check(async () => redirect(cdn.replace('1373470999', '123')))).rejects.toThrow(
    /^Could not fetch the GitHub release archive\.$/,
  )
  await expect(
    check(async (url) => {
      if (url === cdn) throw new Error(cdn)
      return redirect()
    }),
  ).rejects.toThrow(/^Could not fetch the GitHub release archive\.$/)
})

test('retained signed archives use current owner URLs and recheck existing files without overwrites', async () => {
  const names = builds.map((build) => basename(build.url))
  for (const name of names) await rm(join(root, name))
  const urls: string[] = []
  const retain = () =>
    retainArchives(root, prior, async (url) => {
      urls.push(String(url))
      return response(builds[urls.length - 1].platform)
    })
  await retain()
  await retain()
  expect(urls).toEqual(names.map((name) => base + '0.3.16/' + name))
  await prepare()
  const path = join(root, names[1])
  await writeFile(path, 'other')
  await expect(retain()).rejects.toThrow(/digest mismatch/)
  expect(await readFile(path, 'utf8')).toBe('other')
  await rm(path)
  await symlink('missing', path)
  await expect(retain()).rejects.toThrow()
  expect(urls).toHaveLength(2)
})

test('incomplete or corrupt transfers leave no partial archive and a racing file survives', async () => {
  const path = join(root, basename(builds[0].url))
  await rm(path)
  const before = await readdir(root)
  for (const bytes of ['darwi', 'darwin!', 'forged']) {
    await expect(retainArchives(root, prior, async () => response(bytes, 6))).rejects.toThrow(
      /Incomplete|Oversized|digest mismatch/,
    )
    expect(await readdir(root)).toEqual(before)
  }
  await expect(
    retainArchives(root, prior, async () => {
      await writeFile(path, 'winner')
      return response('darwin')
    }),
  ).rejects.toThrow(/EEXIST/)
  expect(await readFile(path, 'utf8')).toBe('winner')
})

test('a replaced partial file cannot be promoted or removed even with identical bytes', async () => {
  const path = join(root, basename(builds[0].url))
  await rm(path)
  const before = new Set(await readdir(root))
  let replacement = ''
  await expect(
    retainArchives(root, prior, async () => {
      replacement = join(
        root,
        (await readdir(root)).find((name) => !before.has(name))!,
      )
      await rm(replacement)
      await writeFile(replacement, 'darwin', { flag: 'wx' })
      return response('darwin')
    }),
  ).rejects.toThrow()
  await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await readFile(replacement, 'utf8')).toBe('darwin')
})
