// Private release qualification only. A v1 build describes bytes, not permission
// to install them. Keep the network transfer outside the offline Homebrew prefix.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { link, lstat, mkdtemp, readFile, realpath, rm, statfs, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  desktopAsset,
  verifyDesktopArchive,
  verifyDesktopFeed,
  type DesktopBuild,
} from '../../src/main/desktop-releases.ts'
import {
  desktopUpdateSource,
  type DesktopUpdateConfig,
} from '../../src/main/desktop-update-source.ts'

// GitHub's temporary asset URLs carry credentials. Follow exactly one hop for
// this repository, and never surface the Location or a transport exception.
const redirect =
  /^https:\/\/release-assets\.githubusercontent\.com\/github-production-release-asset\/1373470999\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\?[^#\s]+)?$/

async function archiveResponse(url: string, signal: AbortSignal, request: typeof fetch) {
  const options: RequestInit = {
    signal,
    redirect: 'manual',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    headers: { Accept: 'application/octet-stream', 'Accept-Encoding': 'identity' },
  }
  const first = await request(url, options)
  if (first.status !== 302) return first
  await first.body?.cancel()
  const location = first.headers.get('location')
  if (first.redirected || !location || !redirect.test(location))
    throw new Error('Unexpected GitHub release redirect.')
  return request(location, options)
}

async function* archiveBytes(
  build: DesktopBuild,
  signal: AbortSignal,
  progress: (received: number) => void,
  request: typeof fetch,
) {
  const response = await archiveResponse(build.url, signal, request).catch(() => {
    signal.throwIfAborted()
    throw new Error('Could not fetch the GitHub release archive.')
  })
  const reader = response.body?.getReader()
  try {
    if (
      !reader ||
      response.status !== 200 ||
      response.redirected ||
      response.headers.has('content-range') ||
      (response.headers.get('content-encoding') ?? 'identity') !== 'identity' ||
      response.headers.get('content-length') !== String(build.size)
    )
      throw new Error('Invalid GitHub release response.')
    let received = 0
    let reported = 0
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read().catch(() => {
        signal.throwIfAborted()
        throw new Error('Interrupted GitHub release transfer.')
      })
      if (done) break
      received += value.byteLength
      if (received > build.size) throw new Error('Oversized GitHub release archive.')
      yield value
      if (received === build.size || received - reported >= 1024 ** 2) {
        progress(received)
        reported = received
      }
    }
    if (received !== build.size) throw new Error('Incomplete GitHub release archive.')
  } finally {
    void reader?.cancel().catch(() => undefined)
  }
}

function checkArchive(build: DesktopBuild) {
  if (
    build.platform !== 'darwin' ||
    build.arch !== 'arm64' ||
    build.packageType !== 'zip' ||
    build.installation !== 'manual' ||
    build.requirements.minimumMacOS !== '26.0' ||
    build.url !== desktopAsset(build.version, 'darwin').url ||
    !Number.isSafeInteger(build.size) ||
    build.size <= 0 ||
    build.size > 1536 * 1024 ** 2 ||
    !/^[0-9a-f]{64}$/.test(build.sha256)
  )
    throw new Error('Expected a pinned Apple Silicon release ZIP.')
}

/** Qualify an explicit transport sample, not the next version to install. */
export function verifyBrewBuild(bytes: Uint8Array, config: DesktopUpdateConfig, version: string) {
  const { keys, minimumRevision } = desktopUpdateSource(config)
  const { builds } = verifyDesktopFeed(bytes, keys, minimumRevision)
  const build = builds.find((b) => b.platform === 'darwin' && b.version === version)
  assert.ok(build, 'No matching Apple Silicon ZIP.')
  checkArchive(build)
  return build
}

/** Call with a verified build and a fresh, private Homebrew downloads directory. */
export async function stageBrewDownload(
  build: DesktopBuild,
  downloads: string,
  cancel: AbortSignal,
  progress: (received: number) => void,
  request = fetch,
) {
  checkArchive(build)
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(10 * 60_000)])
  signal.throwIfAborted()
  const dir = await lstat(downloads)
  if (
    !dir.isDirectory() ||
    dir.mode & 0o077 ||
    dir.uid !== process.getuid!() ||
    (await realpath(downloads)) !== downloads
  )
    throw new Error('Expected a private downloads directory.')
  const space = await statfs(downloads)
  if (space.bavail * space.bsize < build.size + 128 * 1024 ** 2)
    throw new Error('Not enough space to stage the release archive.')

  // Homebrew 7.0.18 keys downloads by the original URL, not the CDN URL.
  // Publish without clobbering an existing entry, only after rereading the file.
  const key = createHash('sha256').update(build.url).digest('hex')
  const cached = join(downloads, `${key}--${basename(build.url)}`)
  const stage = await mkdtemp(join(downloads, '.transfer-'))
  try {
    const partial = join(stage, 'download')
    await writeFile(partial, archiveBytes(build, signal, progress, request), {
      flag: 'wx',
      mode: 0o600,
      signal,
    })
    await verifyDesktopArchive(partial, build)
    signal.throwIfAborted()
    await link(partial, cached)
    return cached
  } finally {
    await rm(stage, { recursive: true })
  }
}

// Explicit maintainer action, never invoked by discovery or by an installed app.
// Exercise the real cache contract without installing or opening a release.
if (import.meta.main) {
  const [, , feed, config, version] = process.argv
  assert.ok(
    feed && config && version && process.argv.length === 5,
    'Usage: node scripts/release/mac-brew-download.ts FEED PUBLIC_CONFIG.json VERSION',
  )
  assert.ok(process.platform === 'darwin' && process.arch === 'arm64')
  assert.ok(process.getuid!() !== 0 && process.getuid!() === process.geteuid!())
  const bytes = await readFile(feed)
  const trust = JSON.parse(await readFile(config, 'utf8'))
  const build = verifyBrewBuild(bytes, trust, version)
  const scratch = await realpath(process.env.DELTA_SCRATCH_DIR!)
  const dir = await lstat(scratch)
  assert.ok(dir.isDirectory() && dir.uid === process.getuid!() && !(dir.mode & 0o022))
  const space = await statfs(scratch)
  assert.ok(space.bavail * space.bsize >= build.size + 1024 ** 3)
  const root = await mkdtemp(join(scratch, 'brew-download-'))
  const probe = (action: 'prepare' | 'fetch') =>
    execFileSync(
      '/opt/homebrew/bin/python3.12',
      ['-IB', join(import.meta.dirname, 'mac-brew-probe.py'), action],
      {
        cwd: root,
        env: { DELTA_SCRATCH_DIR: scratch, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
        input: JSON.stringify(build),
        stdio: ['pipe', 'inherit', 'inherit'],
      },
    )
  try {
    probe('prepare')
    const downloads = join(root, 'cache/downloads')
    const start = performance.now()
    await stageBrewDownload(build, downloads, new AbortController().signal, () => {})
    console.log(`Verified ${build.size} bytes in ${Math.round(performance.now() - start)} ms.`)
    verifyBrewBuild(bytes, trust, version)
    probe('fetch')
  } finally {
    await rm(root, { recursive: true })
  }
}
