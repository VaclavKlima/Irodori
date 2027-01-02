// A v1 build describes bytes, not permission to install them. Keep the
// network transfer outside the offline Homebrew transaction.
import { createHash, randomUUID } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { link, lstat, open, realpath, statfs, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  currentDesktopAsset,
  desktopAsset,
  verifyDesktopArchive,
  type DesktopBuild,
} from '../discovery/releases.ts'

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

/** The caller derives the canonical GitHub URL from a reviewed release and fixed asset name. */
export async function* releaseAssetBytes(
  url: string,
  size: number,
  signal: AbortSignal,
  request: typeof fetch,
  progress?: (received: number) => void,
) {
  const response = await archiveResponse(url, signal, request).catch(() => {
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
      response.headers.get('content-length') !== String(size)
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
      if (received > size) throw new Error('Oversized GitHub release archive.')
      yield value
      if (received === size || received - reported >= 1024 ** 2) {
        progress?.(received)
        reported = received
      }
    }
    if (received !== size) throw new Error('Incomplete GitHub release archive.')
  } finally {
    void reader?.cancel().catch(() => undefined)
  }
}

export const maxBrewArchiveBytes = 1536 * 1024 ** 2

export function checkBrewArchive(build: DesktopBuild) {
  if (
    build.platform !== 'darwin' ||
    build.arch !== 'arm64' ||
    build.packageType !== 'zip' ||
    build.installation !== 'manual' ||
    build.requirements.minimumMacOS !== '26.0' ||
    build.url !== desktopAsset(build.version, 'darwin').url ||
    !Number.isSafeInteger(build.size) ||
    build.size <= 0 ||
    build.size > maxBrewArchiveBytes ||
    !/^[0-9a-f]{64}$/.test(build.sha256)
  )
    throw new Error('Expected a pinned Apple Silicon release ZIP.')
}

// Homebrew keys downloads by the original URL, never by a temporary CDN URL.
export function brewArchiveName(build: DesktopBuild) {
  checkBrewArchive(build)
  return brewArchiveFilename(build.url)
}

export function brewArchiveFilename(url: string) {
  return `${createHash('sha256').update(url).digest('hex')}--${basename(url)}`
}

/** Call with a verified build and a fresh, private Homebrew downloads directory. */
export async function stageBrewDownload(
  build: DesktopBuild,
  downloads: string,
  cancel: AbortSignal,
  progress: (received: number) => void,
  request = fetch,
  staging?: {
    directory: string
    started(name: string, file: BigIntStats): Promise<void>
  },
) {
  const cached = join(downloads, brewArchiveName(build))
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

  // Publish without clobbering an existing entry, only after rereading the file.
  // Managed downloads start outside the slot. Even a crash while recording
  // ownership cannot leave an unidentified entry blocking future downloads.
  const name = `.transfer-${randomUUID()}`
  const partial = join(staging?.directory ?? downloads, name)
  const file = await open(partial, 'wx', 0o600)
  try {
    if (staging) await staging.started(name, await file.stat({ bigint: true }))
    signal.throwIfAborted()
    const { url } = currentDesktopAsset(build.version, build.platform)
    await file.writeFile(releaseAssetBytes(url, build.size, signal, request, progress), { signal })
    await file.sync()
    const verified = await verifyDesktopArchive(partial, build, signal)
    const current = await file.stat({ bigint: true })
    if (
      verified.dev !== current.dev ||
      verified.ino !== current.ino ||
      verified.ctimeNs !== current.ctimeNs ||
      current.nlink !== 1n
    )
      throw new Error('GitHub release archive changed during verification.')
    signal.throwIfAborted()
    await link(partial, cached)
    return { path: cached, file: verified }
  } finally {
    const original = await file.stat({ bigint: true }).finally(() => file.close())
    const current = await lstat(partial, { bigint: true })
    if (original.dev === current.dev && original.ino === current.ino) await unlink(partial)
  }
}
