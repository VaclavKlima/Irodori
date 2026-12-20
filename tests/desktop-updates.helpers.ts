import type { ElectronApplication } from '@playwright/test'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { desktopHistory } from '../scripts/release/desktop-highlights'
import {
  desktopAsset,
  type DesktopBuild,
  type DesktopFeed,
  type DesktopTarget,
} from '../src/main/desktop-releases'
import type { DesktopUpdateConfig } from '../src/main/desktop-update-source'
import { skyModelNotice } from '../src/shared/sky-model-license'

const changelog = readFileSync('CHANGELOG.md', 'utf8')
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
export const config: DesktopUpdateConfig = {
  minimumRevision: 3,
  publicKeys: [publicKey.export({ type: 'spki', format: 'der' }).toString('base64')],
  installation: 'manual',
}
export const mac = { platform: 'darwin', arch: 'arm64', productVersion: '27.2.1' } as const
// Fictional requirements for in-memory builds, not measurements of any real release.
export const linux = {
  platform: 'linux',
  requirements: {
    distribution: 'bazzite',
    minimumGlibc: '99.8',
    minimumGlibcxx: '99.9.4',
    minimumCxxabi: '99.9.8',
  },
} as const satisfies DesktopTarget

export function build(
  version: string,
  target: DesktopTarget = {
    platform: 'darwin',
    requirements: { minimumMacOS: '27.2' },
  },
): DesktopBuild {
  return {
    version,
    ...target,
    installation: 'manual',
    upgradeFrom: '0.3.0',
    ...desktopAsset(version, target.platform),
    sha256: 'bc'.repeat(32),
    size: 763_000_000,
  }
}

export function feed(now = Date.now()): DesktopFeed {
  return {
    schema: 'irodori-desktop-v1',
    revision: 5,
    issuedAt: now - 1_000,
    expiresAt: now + 7 * 86400_000,
    notice: skyModelNotice,
    history: desktopHistory(changelog, '0.3.10'),
    builds: [build('0.3.10'), build('0.3.10', linux), build('0.3.9'), build('0.3.8')],
  }
}

export function signed(value: DesktopFeed) {
  // Deliberately noncanonical serialization. Verify the wire bytes, not a reconstruction.
  const payload = Buffer.from(`${JSON.stringify(value, null, 2)}\n`)
  return Buffer.concat([sign(null, payload, privateKey), payload])
}

export function highlights(version: string) {
  return JSON.stringify({
    schema: 1,
    notice: skyModelNotice,
    history: desktopHistory(changelog, version),
  })
}

// Only the isolated launcher provides these controls, in the main process.
export interface FixtureMain {
  __irodoriTestUpdates: {
    signed: string | null
    links: string[]
    requests: number
    actions: string[]
    finishDownload(): void
  }
}

export const links = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as FixtureMain).__irodoriTestUpdates.links)

export const updateActions = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as FixtureMain).__irodoriTestUpdates.actions)

export const finishDownload = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as FixtureMain).__irodoriTestUpdates.finishDownload())
