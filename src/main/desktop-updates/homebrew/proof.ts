import { createHash, verify } from 'node:crypto'
import { join } from 'node:path'
import { APP_NAME } from '../../../shared/app-identity.ts'
import {
  compareStableVersions,
  desktopAsset,
  desktopFeedLifetime,
  type DesktopBuild,
} from '../discovery/releases.ts'
import { brewBundleId, brewTrial, trialVersions } from './layout.ts'
import { checkBrewArchive } from './download.ts'
import type { Discovery } from '../install.ts'
import { desktopPublicKey, type DesktopUpdateConfig } from '../discovery/source.ts'

export const brewTap = 'irodoriapp/irodori'
export const brewToken = 'irodori'
export const brewApp = 'Irodori.app'
export const brewAppDirectory = 'Irodori (Homebrew)'
// A manual ZIP with signed discovery still lacks the managed startup handoff.
export const lastPreEnrollment = '0.3.16'
const [tapOwner, tapName] = brewTap.split('/')
export const tapDirectory = join('Library/Taps', tapOwner, `homebrew-${tapName}`)

export function codeRequirement(version: string, cdhash: string) {
  return [
    `-R=identifier "${brewBundleId}"`,
    `cdhash H"${cdhash}"`,
    `info[CFBundleVersion] = "${version}"`,
    `info[CFBundleShortVersionString] = "${version}"`,
    `info[CFBundleExecutable] = "${APP_NAME}"`,
    'info[LSMinimumSystemVersion] = "26.0"',
  ].join(' and ')
}

export const supervisorFiles = ['node', 'owner.mjs', 'irodori-brew'] as const
export type SupervisorPins = Record<(typeof supervisorFiles)[number], string>

export function checkSupervisorPins(pins: SupervisorPins) {
  if (
    !pins ||
    Object.keys(pins).length !== supervisorFiles.length ||
    supervisorFiles.some(
      (name) => typeof pins[name] !== 'string' || !/^[a-f0-9]{64}$/.test(pins[name]),
    )
  )
    throw Error('Expected the independently reviewed private supervisor pins.')
}

// The offline trial signs real identities but has its own bundle ID and
// transport. Neither a real editor nor the release tap may consume those.
export function eligibleBrewVersion(version: string) {
  return (
    compareStableVersions(version, lastPreEnrollment) > 0 &&
    trialVersions.includes(version) === brewTrial
  )
}

export function enrollmentKey(encoded: string, discovery: DesktopUpdateConfig | null) {
  if (!discovery || discovery.publicKeys.includes(encoded))
    throw new Error('Homebrew enrollment needs a key independent of desktop discovery.')
  return desktopPublicKey(encoded)
}

// Immutable release identity, not an offer, a machine-specific receipt or consent.
// The signed text includes the entire permitted Ruby recipe. Never evaluate tap code.
export function brewIdentity(version: string, sha256: string, cdhash: string) {
  if (
    compareStableVersions(version, lastPreEnrollment) <= 0 ||
    typeof sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(sha256) ||
    typeof cdhash !== 'string' ||
    !/^[a-f0-9]{40}$/.test(cdhash)
  )
    throw new Error('Invalid Homebrew release identity.')
  const cask = `cask "${brewToken}" do
  version "${version}"
  sha256 "${sha256}"
  url "${desktopAsset(version, 'darwin').url}"
  name "Irodori"
  desc "Personal photo editing"
  homepage "https://github.com/IrodoriApp/Irodori"
  depends_on arch: :arm64
  depends_on macos: :tahoe
  app "${brewApp}"
end
`
  const payload = Buffer.from(
    JSON.stringify({ schema: 'irodori-brew-enrollment-v1', tap: brewTap, sha256, cdhash, cask }),
  )
  return { version, sha256, cask, cdhash, payload }
}

export function verifyBrewIdentity(bytes: Buffer, version: string, key: string) {
  const payload = bytes.subarray(64)
  if (
    bytes.length <= 64 ||
    bytes.length > 4096 ||
    !verify(null, payload, desktopPublicKey(key), bytes.subarray(0, 64))
  )
    throw new Error('Invalid Homebrew enrollment signature.')
  const { sha256, cdhash } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload))
  const identity = brewIdentity(version, sha256, cdhash)
  if (!identity.payload.equals(payload)) throw new Error('Mismatched Homebrew release identity.')
  return identity
}

// Detached authorization for one transition. The two immutable identities
// alone are not an upgrade path. The digest covers *all* signed discovery
// bytes (including every migration warning), not just the chosen ZIP.
export function brewUpgradePayload(
  discovery: Discovery,
  build: DesktopBuild,
  from: ReturnType<typeof brewIdentity>,
  to: ReturnType<typeof brewIdentity>,
  now: number,
) {
  checkBrewArchive(build)
  const { installed, digest, revision, issuedAt, expiresAt } = discovery
  if (
    installed !== from.version ||
    to.version !== build.version ||
    to.sha256 !== build.sha256 ||
    compareStableVersions(installed, build.upgradeFrom) < 0 ||
    compareStableVersions(installed, to.version) >= 0 ||
    !/^[a-f0-9]{64}$/.test(digest) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !Number.isSafeInteger(now) ||
    !Number.isSafeInteger(issuedAt) ||
    !Number.isSafeInteger(expiresAt) ||
    issuedAt < 1 ||
    issuedAt > now ||
    now >= expiresAt ||
    expiresAt - issuedAt > desktopFeedLifetime
  )
    throw new Error('Unqualified Homebrew upgrade.')
  const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  return Buffer.from(
    JSON.stringify({
      schema: 'irodori-brew-upgrade-v1',
      digest,
      revision,
      issuedAt,
      expiresAt,
      from: hash(from.payload),
      to: hash(to.payload),
      upgradeFrom: build.upgradeFrom,
      size: build.size,
    }),
  )
}
