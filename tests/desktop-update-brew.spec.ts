import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { verifyBrewBuild } from '../scripts/release/mac-brew-download'
import { desktopHistory, trialHistory } from '../scripts/release/desktop-highlights'
import { desktopAsset } from '../src/main/desktop-updates/discovery/releases'
import { brewTrial, trialVersions } from '../src/main/desktop-updates/homebrew/layout'
import { trialRequest } from '../src/main/desktop-updates/homebrew/trial'
import { stageBrewDownload } from '../src/main/desktop-updates/homebrew/download'
import {
  brewFeedName,
  desktopFeedEndpoint,
  fetchBrewFeed,
  fetchDesktopFeed,
} from '../src/main/desktop-updates/discovery/source'
import { build, config, feed, signed } from './desktop-updates.helpers'

const sha = (bytes: string) => createHash('sha256').update(bytes).digest('hex')
const inventory = feed()
const releaseBytes = 'test ZIP'
const release = {
  ...build(inventory.builds[0].version, {
    platform: 'darwin',
    requirements: { minimumMacOS: '26.0' },
  }),
  size: releaseBytes.length,
  sha256: sha(releaseBytes),
}
const sample = signed({ ...inventory, builds: [release] })
const cdn =
  'https://release-assets.githubusercontent.com/github-production-release-asset/1373470999/12345678-9abc-def0-1234-56789abcdef0?temporary=private'
const redirect = (location = cdn) => new Response(null, { status: 302, headers: { location } })
const response = (bytes = releaseBytes, headers = {}) =>
  new Response(bytes, { headers: { 'Content-Length': String(release.size), ...headers } })

function downloadFolder() {
  const downloads = test.info().outputPath('downloads')
  mkdirSync(downloads, { mode: 0o700 })
  return realpathSync(downloads)
}

test('the historical Mac probe skips the owner redirect and keeps the original cache key', async () => {
  const version = '0.3.16'
  const original = { ...release, version, ...desktopAsset(version, 'darwin') }
  const requests: string[] = []
  const { path } = await stageBrewDownload(
    original,
    downloadFolder(),
    new AbortController().signal,
    () => {},
    async (url) => {
      requests.push(String(url))
      return requests.length === 1 ? redirect() : response()
    },
  )
  expect(requests).toEqual([
    'https://github.com/IrodoriApp/Irodori/releases/download/v0.3.16/Irodori-0.3.16-macos-arm64.zip',
    cdn,
  ])
  expect(path).toContain(sha(original.url) + '--')
})

test('trial notes and local transfers are limited to the exact next private editor', async () => {
  expect(brewTrial).toBe(false)
  const changelog = readFileSync('CHANGELOG.md', 'utf8')
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version as string
  const [first, second, last] = trialVersions
  expect(() => desktopHistory(changelog, second)).toThrow(/Missing desktop changelog/)
  expect(() => trialRequest('.', version)).toThrow(/Unknown trial/)
  const history = trialHistory(changelog, second)
  expect(history.slice(0, -2)).toEqual(desktopHistory(changelog, version))
  expect(history.slice(-2).map((entry) => entry.version)).toEqual([first, second])
  const downloads = downloadFolder()
  const home = join(downloads, '..')
  const inputs = join(home, 'inputs')
  mkdirSync(inputs, { mode: 0o700 })
  const target = {
    ...release,
    version: second,
    upgradeFrom: first,
    ...desktopAsset(second, 'darwin'),
  }
  const bytes = signed({ ...inventory, history, builds: [target] })
  const put = (name: string, value: string | Buffer) =>
    writeFileSync(join(inputs, name), value, { mode: 0o600 })
  put(`${second}.signed`, bytes)
  const request = trialRequest(home, first)
  const signal = AbortSignal.timeout(10_000)
  const listing = await fetchDesktopFeed(signal, request)
  expect(verifyBrewBuild(listing, config, second)).toEqual(target)
  const refresh = new URL(brewFeedName, desktopFeedEndpoint).href
  await expect(fetchBrewFeed(signal, request)).rejects.toThrow()
  put(`${second}.json`, 'first transition')
  put(`${last}.json`, 'second transition')
  expect((await fetchBrewFeed(signal, request)).toString()).toBe('first transition')
  expect((await fetchBrewFeed(signal, trialRequest(home, second))).toString()).toBe(
    'second transition',
  )
  await expect(request(`${refresh}?other`)).rejects.toThrow(/Unexpected trial/)
  await expect(trialRequest(home, last)(refresh)).rejects.toThrow(/Unexpected trial/)
  for (const url of [desktopAsset(last, 'darwin').url, `${target.url}?next`, 'file:///etc/hosts'])
    await expect(request(url)).rejects.toThrow(/Unexpected trial/)
  await expect(trialRequest(home, last)(target.url)).rejects.toThrow(/Unexpected trial/)
  const zip = `Irodori-${second}-macos-arm64.zip`
  const transfer = () => stageBrewDownload(target, downloads, signal, () => {}, request)
  await expect(transfer()).rejects.toThrow(/Could not fetch/)
  put(zip, 'test ZAP')
  await expect(transfer()).rejects.toThrow(/digest mismatch/)
  expect(readdirSync(downloads)).toEqual([])
  put(zip, releaseBytes)
  expect(readFileSync((await transfer()).path, 'utf8')).toBe(releaseBytes)
})

test('only an exact signed sample with the reviewed Mac floor qualifies for transfer', () => {
  const { version } = release
  expect(verifyBrewBuild(sample, config, version)).toEqual(release)
  const corrupt = Buffer.from(sample)
  corrupt[0] ^= 1
  expect(() => verifyBrewBuild(corrupt, config, version)).toThrow(/signature/)
  const newer = { ...config, minimumRevision: inventory.revision + 1 }
  expect(() => verifyBrewBuild(sample, newer, version)).toThrow(/revision/)
  expect(() => verifyBrewBuild(sample, config, release.upgradeFrom)).toThrow(/No matching/)
  const other = build(version, { platform: 'darwin', requirements: { minimumMacOS: '27.0' } })
  const otherFloor = signed({ ...inventory, builds: [other] })
  expect(() => verifyBrewBuild(otherFloor, config, version)).toThrow(/pinned Apple Silicon/)
})

test('one anonymous asset redirect stages only verified bytes keyed by the original URL', async () => {
  const downloads = downloadFolder()
  const requests: string[] = []
  const progress: number[] = []
  const { path: file } = await stageBrewDownload(
    verifyBrewBuild(sample, config, release.version),
    downloads,
    new AbortController().signal,
    (n) => progress.push(n),
    async (url, options) => {
      requests.push(String(url))
      expect(options).toMatchObject({
        credentials: 'omit',
        redirect: 'manual',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      })
      expect(options?.headers).toEqual({
        Accept: 'application/octet-stream',
        'Accept-Encoding': 'identity',
      })
      return requests.length === 1 ? redirect() : response()
    },
  )
  expect(requests).toEqual([release.url, cdn])
  expect(progress).toEqual([release.size])
  const name = `Irodori-${release.version}-macos-arm64.zip`
  expect(file).toBe(join(downloads, `${sha(release.url)}--${name}`))
  expect(readFileSync(file, 'utf8')).toBe(releaseBytes)
  expect(lstatSync(file).nlink).toBe(1)
  const original = lstatSync(file).ino
  await expect(
    stageBrewDownload(
      release,
      downloads,
      new AbortController().signal,
      () => {},
      async () => response(),
    ),
  ).rejects.toMatchObject({ code: 'EEXIST' })
  expect(lstatSync(file).ino).toBe(original)
  expect(readdirSync(downloads)).toHaveLength(1)
})

test('foreign redirects and incomplete or damaged downloads leave no cache entry', async () => {
  const downloads = downloadFolder()
  const abort = new AbortController()
  for (const [first, count] of [
    [redirect(cdn.replace('https:', 'http:')), 1],
    [redirect(cdn.replace('1373470999', '1373470998')), 1],
    [redirect(cdn.replace('.com/', '.com.example.org/')), 1],
    [redirect(cdn.replace('https://', 'https://user@')), 1],
    [redirect(cdn + '#fragment'), 1],
    [redirect(), 2],
    [new Response(releaseBytes, { status: 206 }), 1],
    [response(releaseBytes, { 'Content-Range': 'bytes 0-7/8' }), 1],
    [response(releaseBytes, { 'Content-Encoding': 'gzip' }), 1],
    [response(releaseBytes, { 'Content-Length': '1' }), 1],
    [response('short'), 1],
    [response(releaseBytes + '!'), 1],
    [response('bad ZIP!'), 1],
  ] as const) {
    let requests = 0
    await expect(
      stageBrewDownload(
        release,
        downloads,
        abort.signal,
        () => {},
        async () => {
          requests++
          return requests === 1 ? first : redirect()
        },
      ),
    ).rejects.toThrow(/GitHub release|digest mismatch/)
    expect(requests).toBe(count)
    expect(readdirSync(downloads)).toEqual([])
  }
  await expect(
    stageBrewDownload(
      release,
      downloads,
      abort.signal,
      () => abort.abort(),
      async () => response(),
    ),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(readdirSync(downloads)).toEqual([])
})

test('wrong builds and symlinked cache paths fail before any request', async () => {
  const downloads = downloadFolder()
  const { signal } = new AbortController()
  const refuse = async () => {
    throw new Error('Must not contact the server')
  }
  for (const change of [
    { url: desktopAsset(release.upgradeFrom, 'darwin').url },
    { arch: 'x64' as const },
    { size: 2 ** 31 },
    { sha256: 'unverified' },
  ]) {
    await expect(
      stageBrewDownload({ ...release, ...change }, downloads, signal, () => {}, refuse),
    ).rejects.toThrow(/pinned Apple Silicon/)
  }
  const alias = test.info().outputPath('alias')
  symlinkSync(downloads, alias, 'dir')
  mkdirSync(join(downloads, 'nested'), { mode: 0o700 })
  for (const path of [alias, join(alias, 'nested')]) {
    await expect(stageBrewDownload(release, path, signal, () => {}, refuse)).rejects.toThrow(
      /private downloads directory/,
    )
  }
})

test('publication checks the on-disk bytes even after a complete transfer', async () => {
  const downloads = downloadFolder()
  await expect(
    stageBrewDownload(
      release,
      downloads,
      new AbortController().signal,
      () => {
        const [stage] = readdirSync(downloads)
        writeFileSync(join(downloads, stage), 'bad ZIP!')
      },
      async () => response(),
    ),
  ).rejects.toThrow(/digest mismatch/)
  expect(readdirSync(downloads)).toEqual([])
})

test('a failed CDN transfer never exposes the temporary URL or leaves a partial file', async () => {
  const downloads = downloadFolder()
  await expect(
    stageBrewDownload(
      release,
      downloads,
      new AbortController().signal,
      () => {},
      async (url) => {
        if (url === release.url) return redirect()
        throw new Error(`Network error at ${url}`)
      },
    ),
  ).rejects.toThrow(/^Could not fetch the GitHub release archive\.$/)
  expect(readdirSync(downloads)).toEqual([])
})

test('cache verification refuses unsafe files, changed bytes and missing quarantine', () => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon only.')
  execFileSync('/opt/homebrew/bin/python3.12', [
    '-IB',
    '-c',
    `
import hashlib, os, runpy, tempfile
from pathlib import Path
verify = runpy.run_path("scripts/release/mac-brew-probe.py")["verify_file"]
os.umask(0o077)
with tempfile.TemporaryDirectory() as work:
    root = Path(work).resolve()
    folder = root / "real"
    folder.mkdir()
    file = folder / "data"
    file.write_bytes(b"abcd")
    entry, digest = file.lstat(), hashlib.sha256(b"abcd").hexdigest()
    verify(file, entry, 4, digest)
    def reject(path, **options):
        try:
            verify(path, entry, 4, digest, **options)
        except (AssertionError, OSError):
            return
        raise RuntimeError("Unsafe cache file accepted")
    reject(file, quarantined=True)
    (root / "alias").symlink_to(folder)
    reject(root / "alias/data")
    (root / "link").symlink_to(file)
    reject(root / "link")
    other = root / "other"
    other.write_bytes(b"abcd")
    reject(other)
    other.unlink()
    other.hardlink_to(file)
    reject(file)
    other.unlink()
    file.write_bytes(b"abce")
    reject(file)
`,
  ])
})
