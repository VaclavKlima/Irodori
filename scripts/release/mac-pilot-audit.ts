// Inspect the wrapper's output without launching it or authorizing its enrollment.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  desktopAsset,
  highlightsFile,
  maxDesktopFeedBytes,
  verifyDesktopArchive,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import { desktopFeedEndpoint } from '../../src/main/desktop-updates/discovery/source.ts'
import { maxBrewArchiveBytes } from '../../src/main/desktop-updates/homebrew/download.ts'
import {
  brewFile,
  brewFileIdentity,
  supervisorEnvironment,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import {
  brewApp,
  brewIdentity,
  checkSupervisorPins,
  codeRequirement,
  eligibleBrewVersion,
  type SupervisorPins,
} from '../../src/main/desktop-updates/homebrew/proof.ts'
import { skyModelCredit } from '../../src/shared/sky-model-license.ts'
import { desktopHistory } from './desktop-highlights.ts'
import { bytes, inventory } from './mac-brew-review.ts'
import { readReleasePolicy } from './mac-release-policy.ts'

async function checkPolicy(app: string, version: string, trust: string, changelog: string) {
  const {
    trust: { config: discovery, enrollment: key },
  } = await readReleasePolicy(trust)
  const pins = JSON.parse((await bytes(join(trust, 'pins.json'))).toString())
  const hashes: SupervisorPins = pins.hashes
  checkSupervisorPins(hashes)
  assert.deepEqual(pins, { key, hashes }, 'Expected the reviewed pilot supervisor.')
  const resources = join(app, 'Contents/Resources')
  const main = join(resources, 'app/out/main')
  const admission = await bytes(join(main, 'homebrew-admission.json'), 1024)
  assert.equal(
    admission.toString(),
    JSON.stringify({ protocol: 1, key, hashes, discovery }),
    'Wrong pilot admission policy.',
  )
  const entry = await bytes(join(main, 'index.js'), 8 * 1024 ** 2)
  assert(
    !entry.includes('verify-irodori-setup') && !(await readdir(main)).includes('setup-bridge.json'),
    'Unexpected Setup bridge.',
  )
  for (const pin of [
    'homebrew-supervisor',
    desktopFeedEndpoint,
    key,
    ...discovery.publicKeys,
    ...Object.values(hashes),
  ])
    assert(entry.includes(pin), 'Missing compiled pilot policy.')
  const notice = await bytes(join(resources, 'READ-ME-FIRST.md'), maxDesktopFeedBytes)
  assert(
    notice.toString().startsWith(`# Irodori ${version} · Mac update pilot\n`),
    'Missing pilot notice.',
  )
  const history = desktopHistory(changelog, version)
  const notes = await bytes(join(resources, 'app', highlightsFile), maxDesktopFeedBytes)
  assert.equal(
    notes.toString(),
    JSON.stringify({ schema: 1, notice: skyModelCredit, history }),
    'Changed release notes.',
  )
}

export async function auditPilot(
  download: string,
  version: string,
  trust: string,
  changelog: string,
) {
  assert(eligibleBrewVersion(version), 'Expected a managed release version.')
  const name = basename(desktopAsset(version, 'darwin').url)
  const archive = join(download, name)
  const checksum = (await bytes(archive + '.sha256', 256)).toString()
  const sha256 = checksum.slice(0, 64)
  assert(
    /^[a-f0-9]{64}$/.test(sha256) && checksum === `${sha256}  ${name}\n`,
    'Invalid pilot checksum file.',
  )
  const before = await brewFile(archive, maxBrewArchiveBytes)
  const size = Number(before.size)
  const checked = await verifyDesktopArchive(archive, { sha256, size })
  const app = join(download, 'unpacked', brewApp)
  const tree = inventory(archive, '--zip')
  assert.equal(inventory(app), tree, 'Pilot ZIP and extracted bundle differ.')

  const options = { env: supervisorEnvironment, timeout: 120_000 }
  const seal = spawnSync('/usr/bin/codesign', ['-d', '--verbose=3', '--arch', 'arm64', app], {
    ...options,
    encoding: 'utf8',
  })
  assert(seal.status === 0, 'Could not inspect the pilot code signature.')
  const cdhash = /^CDHash=([a-f0-9]{40})$/m.exec(seal.stderr)?.[1]
  assert(cdhash, 'Missing arm64 CDHash.')
  execFileSync(
    '/usr/bin/codesign',
    ['--verify', '--deep', '--strict', '--arch', 'arm64', codeRequirement(version, cdhash), app],
    options,
  )
  await checkPolicy(app, version, trust, changelog)
  for (const info of [before, await brewFile(archive, size)])
    assert(
      brewFileIdentity(info) === brewFileIdentity(checked) && info.ctimeNs === checked.ctimeNs,
      'Pilot ZIP changed during inspection.',
    )
  const { payload } = brewIdentity(version, sha256, cdhash)
  const enrollmentPayloadSha256 = createHash('sha256').update(payload).digest('hex')
  return { sha256, size, cdhash, inventory: tree, enrollmentPayloadSha256 }
}
