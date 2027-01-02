import { createHash, KeyObject, verify } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import type { ReleaseNote } from '../../../shared/desktop-updates.ts'
import { legacySkyModelNotice } from '../../../shared/sky-model-license.ts'

export interface DesktopRelease extends ReleaseNote {
  catalogVersion: number
  settingsVersion: number
}

export type DesktopTarget =
  | { platform: 'darwin'; requirements: { minimumMacOS: string } }
  | {
      platform: 'linux'
      requirements: {
        distribution: 'bazzite'
        minimumGlibc: string
        minimumGlibcxx: string
        minimumCxxabi: string
      }
    }

export type QualifiedArchive = DesktopTarget & {
  version: string
  upgradeFrom: string
  sha256: string
}

export type DesktopBuild = QualifiedArchive &
  ReturnType<typeof desktopAsset> & {
    size: number
    installation: 'manual'
  }

export interface DesktopFeed {
  schema: 'irodori-desktop-v1'
  revision: number
  issuedAt: number
  expiresAt: number
  notice: typeof legacySkyModelNotice
  history: DesktopRelease[]
  builds: DesktopBuild[]
}

export const maxDesktopFeedBytes = 256 * 1024
export const desktopFeedLifetime = 30 * 24 * 60 * 60 * 1000
export const highlightsFile = 'release-highlights.json'

const positive = (n: number) => Number.isSafeInteger(n) && n > 0
const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const floor = (value: string) =>
  text(value) && /^[1-9]\d{0,8}(?:\.(?:0|[1-9]\d{0,8})){1,2}$/.test(value)

// An unknown constraint (for example a new runtime or upgrade restriction) is
// not safe to silently ignore on older clients.
function exactFields(value: object, fields: string[]) {
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  )
}

function stableParts(version: string) {
  if (!text(version) || !/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(version))
    throw new Error('Expected a stable desktop version.')
  return version.split('.').map(Number)
}

export function compareStableVersions(left: string, right: string) {
  const [a, b, c] = stableParts(left)
  const [x, y, z] = stableParts(right)
  return a - x || b - y || c - z
}

/** Only these records already appeared in signed revision 4. The signer
 * checks every prior entry byte for byte, including both GitHub URLs. */
export function desktopAsset(version: string, platform: QualifiedArchive['platform']) {
  const historical =
    version === '0.3.15' || version === '0.3.16' || (version === '0.3.14' && platform === 'darwin')
  return releaseAsset(version, platform, historical ? 'VaclavKlima' : 'IrodoriApp')
}

// Use the canonical address even for an authenticated historical record.
// The old address now adds a 301 before the one permitted CDN redirect.
export function currentDesktopAsset(version: string, platform: QualifiedArchive['platform']) {
  return releaseAsset(version, platform, 'IrodoriApp')
}

function releaseAsset(
  version: string,
  platform: QualifiedArchive['platform'],
  owner: 'VaclavKlima' | 'IrodoriApp',
) {
  stableParts(version)
  if (platform !== 'darwin' && platform !== 'linux')
    throw new Error('Unsupported desktop platform.')
  const mac = platform === 'darwin'
  const arch = mac ? 'arm64' : 'x64'
  const packageType = mac ? 'zip' : 'tar.zst'
  const name = `Irodori-${version}-${mac ? 'macos' : 'linux'}-${arch}.${packageType}`
  const releases = `https://github.com/${owner}/Irodori/releases`
  return {
    arch,
    packageType,
    url: `${releases}/download/v${version}/${name}`,
    releaseUrl: `${releases}/tag/v${version}`,
  } as const
}

// History is independent of which platforms shipped at each version. Keep even a
// migration with no remaining download; a later app still performs that migration.
export function validateDesktopHistory(history: DesktopRelease[]) {
  if (!Array.isArray(history) || history[0]?.version !== '0.3.0')
    throw new Error('Missing folder-based desktop history.')
  for (const [index, release] of history.entries()) {
    const prior = history[index - 1]
    if (
      !exactFields(release, [
        'version',
        'title',
        'highlight',
        'catalogVersion',
        'settingsVersion',
        'migrationWarning',
      ]) ||
      !text(release.title) ||
      !text(release.highlight) ||
      !positive(release.catalogVersion) ||
      !positive(release.settingsVersion) ||
      (prior &&
        (compareStableVersions(prior.version, release.version) >= 0 ||
          release.catalogVersion < prior.catalogVersion ||
          release.settingsVersion < prior.settingsVersion))
    )
      throw new Error('Invalid desktop release history.')
    const changed =
      prior &&
      (release.catalogVersion !== prior.catalogVersion ||
        release.settingsVersion !== prior.settingsVersion)
    if (changed ? !text(release.migrationWarning) : release.migrationWarning !== null)
      throw new Error('Desktop migration warning does not match the storage change.')
  }
}

/** For a supported upgrade, use every note (and every non-null warning) in (from, to]. */
export function desktopChanges(history: DesktopRelease[], from: string, to: string) {
  const start = history.findIndex((entry) => entry.version === from)
  const end = history.findIndex((entry) => entry.version === to)
  if (start < 0 || end <= start) throw new Error('Unknown or non-forward desktop upgrade.')
  return history.slice(start + 1, end + 1)
}

function validRuntime({ platform, requirements }: DesktopTarget) {
  if (platform === 'darwin')
    return exactFields(requirements, ['minimumMacOS']) && floor(requirements.minimumMacOS)
  return (
    exactFields(requirements, [
      'distribution',
      'minimumGlibc',
      'minimumGlibcxx',
      'minimumCxxabi',
    ]) &&
    requirements.distribution === 'bazzite' &&
    floor(requirements.minimumGlibc) &&
    floor(requirements.minimumGlibcxx) &&
    floor(requirements.minimumCxxabi)
  )
}

export function validateDesktopFeed(feed: DesktopFeed, minimumRevision: number, now: number) {
  if (
    !exactFields(feed, [
      'schema',
      'revision',
      'issuedAt',
      'expiresAt',
      'notice',
      'history',
      'builds',
    ]) ||
    feed.schema !== 'irodori-desktop-v1' ||
    feed.notice !== legacySkyModelNotice ||
    !Array.isArray(feed.builds) ||
    !feed.builds.length
  )
    throw new Error('Invalid desktop feed.')
  if (
    !positive(minimumRevision) ||
    !positive(feed.revision) ||
    feed.revision < minimumRevision ||
    !positive(now) ||
    !positive(feed.issuedAt) ||
    !positive(feed.expiresAt) ||
    feed.issuedAt > now ||
    feed.expiresAt <= now ||
    feed.expiresAt - feed.issuedAt > desktopFeedLifetime
  )
    throw new Error('Stale or invalid desktop feed revision or validity period.')
  validateDesktopHistory(feed.history)
  const versions = new Set(feed.history.map((entry) => entry.version))
  const assets = new Set<string>()
  for (const build of feed.builds) {
    const asset = desktopAsset(build.version, build.platform)
    if (
      !exactFields(build, [
        'version',
        'platform',
        'arch',
        'packageType',
        'installation',
        'requirements',
        'upgradeFrom',
        'url',
        'releaseUrl',
        'size',
        'sha256',
      ]) ||
      !versions.has(build.version) ||
      !versions.has(build.upgradeFrom) ||
      compareStableVersions(build.upgradeFrom, build.version) >= 0 ||
      build.installation !== 'manual' ||
      build.arch !== asset.arch ||
      build.packageType !== asset.packageType ||
      build.url !== asset.url ||
      build.releaseUrl !== asset.releaseUrl ||
      assets.has(build.url) ||
      !positive(build.size) ||
      !text(build.sha256) ||
      !/^[0-9a-f]{64}$/.test(build.sha256) ||
      !validRuntime(build)
    )
      throw new Error('Invalid or duplicate desktop build.')
    assets.add(build.url)
  }
}

/** The first 64 bytes are the Ed25519 signature over all remaining bytes.
 * The caller supplies only bundled public keys and its trusted revision floor.
 * Do not decode, act on or persist the payload before verification succeeds.
 */
export function verifyDesktopFeed(
  bytes: Uint8Array,
  trustedKeys: readonly KeyObject[],
  minimumRevision: number,
  now = Date.now(),
): DesktopFeed {
  if (bytes.length <= 64 || bytes.length > maxDesktopFeedBytes)
    throw new Error('Invalid signed desktop feed size.')
  const payload = bytes.subarray(64)
  if (
    !trustedKeys.length ||
    trustedKeys.some(
      (key) =>
        !(key instanceof KeyObject) || key.type !== 'public' || key.asymmetricKeyType !== 'ed25519',
    ) ||
    !trustedKeys.some((key) => verify(null, payload, key, bytes.subarray(0, 64)))
  )
    throw new Error('Invalid desktop feed signature or trust keys.')
  const feed: DesktopFeed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload))
  validateDesktopFeed(feed, minimumRevision, now)
  return feed
}

/** The expected identity must come from a trusted review or a verified signature. */
export async function verifyDesktopArchive(
  path: string,
  expected: Pick<DesktopBuild, 'size' | 'sha256'>,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat({ bigint: true })
    if (!info.isFile() || info.size !== BigInt(expected.size))
      throw new Error('Desktop archive size mismatch.')
    const hash = createHash('sha256')
    let size = 0
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      signal?.throwIfAborted()
      size += chunk.length
      if (size > expected.size) throw new Error('Desktop archive size mismatch.')
      hash.update(chunk)
    }
    const finished = await file.stat({ bigint: true })
    if (
      size !== expected.size ||
      finished.size !== info.size ||
      finished.ctimeNs !== info.ctimeNs ||
      hash.digest('hex') !== expected.sha256
    )
      throw new Error('Desktop archive digest mismatch.')
    return info
  } finally {
    await file.close()
  }
}
