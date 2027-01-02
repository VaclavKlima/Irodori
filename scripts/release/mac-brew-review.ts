// Shared by the offline publisher and private installer. Never run tap code,
// Homebrew, the downloaded app or anything from the supervisor kit here.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, verify } from 'node:crypto'
import { lstat, readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { skyModelCredit } from '../../src/shared/sky-model-license.ts'
import { brewFeed } from '../../src/main/desktop-updates/homebrew/feed.ts'
import {
  compareStableVersions,
  highlightsFile,
  maxDesktopFeedBytes,
  verifyDesktopArchive,
  verifyDesktopFeed,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import {
  brewFile,
  readBrewFile,
  verifySupervisor,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { brewTrial, trialVersions } from '../../src/main/desktop-updates/homebrew/layout.ts'
import {
  brewApp,
  brewTap,
  brewToken,
  brewUpgradePayload,
  checkSupervisorPins,
  codeRequirement,
  eligibleBrewVersion,
  enrollmentKey,
  supervisorFiles,
  verifyBrewIdentity,
} from '../../src/main/desktop-updates/homebrew/proof.ts'
import {
  brewRuntimePins,
  offlineCurl,
} from '../../src/main/desktop-updates/homebrew/runtime-pins.ts'
import { checkBrewArchive } from '../../src/main/desktop-updates/homebrew/download.ts'
import {
  brewFeedName,
  desktopUpdateSource,
  type DesktopUpdateConfig,
} from '../../src/main/desktop-updates/discovery/source.ts'
import { desktopHistory, trialHistory } from './desktop-highlights.ts'
import { pageFiles } from './desktop-pages.ts'

const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
export const bytes = async (path: string, limit = 4096) => (await readBrewFile(path, limit)).bytes
const json = async (path: string, limit?: number) =>
  JSON.parse((await bytes(path, limit)).toString())
const recipe = `Casks/${brewToken}.rb`
export const proofName = 'first-install.signed'
const feedName = 'desktop-v1.signed'
export const attributes =
  'Casks/*.rb text eol=lf\nIdentities/*.signed binary\nUpgrades/*.sig binary\n'
async function checkEmpty(path: string) {
  const file = await lstat(path)
  assert(
    file.isFile() &&
      file.uid === process.getuid!() &&
      file.size === 0 &&
      file.nlink === 1 &&
      (file.mode & 0o7777) === 0o600,
  )
}

export async function contents(root: string, expected: readonly string[]) {
  const entries = await readdir(root, { withFileTypes: true })
  assert(
    entries.every((entry) => entry.isFile() || entry.isDirectory()),
    'Unexpected link or special file.',
  )
  assert.deepEqual(
    entries.map((entry) => entry.name).sort(),
    [...expected].sort(),
    'Unexpected staging contents.',
  )
}

const run = (tool: string, ...args: string[]) =>
  execFileSync(tool, args, {
    encoding: 'utf8',
    stdio: 'pipe',
    env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LC_ALL: 'C' },
    timeout: 120_000,
    maxBuffer: 16384,
  }).trim()

export function inventory(path: string, ...args: string[]) {
  const result = run(
    '/usr/bin/python3',
    '-IB',
    join(import.meta.dirname, 'mac-brew-inventory.py'),
    path,
    ...args,
  )
  assert.match(result, /^[1-9]\d{0,4}:[a-f0-9]{64}$/)
  return result
}

export async function review(
  trust: string,
  input: string,
  version: string,
  staged?: string,
  releaseChangelog?: string,
) {
  assert(eligibleBrewVersion(version), 'Not a managed release version.')
  const config: DesktopUpdateConfig = await json(join(trust, 'desktop.json'))
  const { keys, minimumRevision } = desktopUpdateSource(config)
  const key = (await bytes(join(trust, 'enrollment.der'), 44)).toString('base64')
  const signer = enrollmentKey(key, config)
  const pins = await json(join(trust, 'pins.json'))
  assert.deepEqual(
    Object.keys(pins).sort(),
    brewTrial ? ['hashes', 'key', 'trial'] : ['hashes', 'key'],
  )
  assert.equal(pins.trial, brewTrial ? true : undefined, 'Wrong supervisor channel.')
  assert.equal(pins.key, key)
  checkSupervisorPins(pins.hashes)
  const wire = await bytes(
    staged ? join(staged, 'pages/updates', feedName) : join(input, feedName),
    maxDesktopFeedBytes,
  )
  const feed = verifyDesktopFeed(wire, keys, minimumRevision)
  const { revision, issuedAt, expiresAt, history, builds } = feed
  const synthetic = history.filter((entry) => trialVersions.includes(entry.version))
  assert.deepEqual(
    synthetic.map((entry) => entry.version),
    brewTrial ? trialVersions.slice(0, trialVersions.indexOf(version) + 1) : [],
    'Wrong trial history for this channel.',
  )
  if (brewTrial) assert.equal(history.at(-1)?.version, version)
  const build = builds.find((b) => b.platform === 'darwin' && b.version === version)
  assert(build, 'Missing Apple Silicon ZIP.')
  checkBrewArchive(build)
  assert(
    !builds.some((b) => b.platform === 'darwin' && compareStableVersions(b.version, version) > 0),
    'The tap must point to the newest Mac build.',
  )
  const tap = staged ? join(staged, 'homebrew-irodori') : join(input, 'tap')
  const files = new Map<string, Buffer>()
  const identities = new Map<string, ReturnType<typeof verifyBrewIdentity>>()
  for (const name of (await readdir(join(tap, 'Identities'))).sort()) {
    const v = name.replace(/\.signed$/, '')
    assert(
      name === `${v}.signed` && eligibleBrewVersion(v) && compareStableVersions(v, version) <= 0,
    )
    assert(
      history.some((entry) => entry.version === v),
      'Unknown release identity.',
    )
    const path = `Identities/${name}`
    const proof = await bytes(join(tap, path))
    const identity = verifyBrewIdentity(proof, v, key)
    const listed = builds.find((b) => b.platform === 'darwin' && b.version === v)
    if (listed) assert.equal(listed.sha256, identity.sha256, 'ZIP and identity disagree.')
    identities.set(v, identity)
    files.set(path, proof)
  }
  const target = identities.get(version)
  assert(target, 'Missing signed target identity.')
  assert.deepEqual(await readdir(join(tap, 'Casks')), [`${brewToken}.rb`])
  const cask = await bytes(join(tap, recipe))
  assert(cask.equals(Buffer.from(target.cask)), 'Unexpected cask bytes.')
  files.set(recipe, cask)
  const discovery = { revision, issuedAt, expiresAt, digest: digest(wire) }
  const upgrades = await readdir(join(tap, 'Upgrades')).catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return []
  })
  for (const name of upgrades.sort()) {
    const installed = name.split('-')[0]
    const from = identities.get(installed)
    assert(from && name === `${installed}-${version}.sig`, 'Unexpected upgrade authorization.')
    const payload = brewUpgradePayload({ ...discovery, installed }, build, from, target, Date.now())
    const path = `Upgrades/${name}`
    const signature = await bytes(join(tap, path), 64)
    assert(verify(null, payload, signer, signature), 'Invalid or stale upgrade authorization.')
    files.set(path, signature)
  }
  // Every retained managed identity inside the advertised source range
  // needs its own signature, including users who skipped an intermediate ZIP.
  for (const from of identities.keys()) {
    if (from === version || compareStableVersions(from, build.upgradeFrom) < 0) continue
    assert(
      files.has(`Upgrades/${from}-${version}.sig`),
      `Missing upgrade authorization from ${from}.`,
    )
  }
  const kit = staged ? join(staged, 'first-install/supervisor') : join(input, 'kit')
  if (staged) {
    await contents(staged, ['first-install', 'homebrew-irodori', 'pages'])
    await contents(join(staged, 'pages'), [...Object.keys(pageFiles), 'updates'])
    for (const [name, text] of Object.entries(pageFiles)) {
      const path = join(staged, 'pages', name)
      if (text) assert((await bytes(path)).equals(Buffer.from(text)), 'Changed Pages content.')
      else await checkEmpty(path)
    }
    await contents(join(staged, 'pages/updates'), [feedName, brewFeedName])
    await contents(tap, [
      '.gitattributes',
      'Casks',
      'Identities',
      ...(upgrades.length ? ['Upgrades'] : []),
    ])
    assert.equal((await bytes(join(tap, '.gitattributes'))).toString(), attributes)
    await contents(join(staged, 'first-install'), ['supervisor', proofName])
    await contents(kit, [...supervisorFiles, 'offline.curlrc', 'owner.lock'])
    const curl = await readBrewFile(join(kit, 'offline.curlrc'), 64, true)
    assert(curl.bytes.equals(Buffer.from(offlineCurl)), 'Unexpected supervisor curl policy.')
    await checkEmpty(join(kit, 'owner.lock'))
  }
  await verifySupervisor(kit, pins.hashes)
  for (const file of ['node', 'irodori-brew'])
    run('/usr/bin/codesign', '--verify', '--strict', '--arch', 'arm64', join(kit, file))
  const archive = join(input, basename(build.url))
  const file = await verifyDesktopArchive(archive, build)
  const tree = inventory(archive, '--zip')
  const checked = await brewFile(archive, build.size)
  assert(
    file.dev === checked.dev && file.ino === checked.ino && file.ctimeNs === checked.ctimeNs,
    'Archive changed during inspection.',
  )
  if (!staged) {
    // Compare the audited extraction with *these* ZIP bytes, not just an
    // unrelated signed app beside it. Never extract a downloaded ZIP here.
    const bundle = join(input, 'unpacked', brewApp)
    run(
      '/usr/bin/codesign',
      '--verify',
      '--deep',
      '--strict',
      '--arch',
      'arm64',
      codeRequirement(version, target.cdhash),
      bundle,
    )
    assert.equal(inventory(bundle), tree, 'ZIP and extracted bundle differ.')
    const module = join(bundle, 'Contents/Resources/app')
    assert.deepEqual(
      await json(join(module, 'out/main/homebrew-admission.json'), 1024),
      { protocol: 1, ...pins, discovery: config },
      'Wrong supervisor or discovery policy.',
    )
    const changelog = releaseChangelog ?? (await readFile('CHANGELOG.md', 'utf8'))
    const highlights = brewTrial ? trialHistory : desktopHistory
    assert.deepEqual(history, highlights(changelog, history.at(-1)!.version))
    assert.deepEqual(await json(join(module, highlightsFile), maxDesktopFeedBytes), {
      schema: 1,
      notice: skyModelCredit,
      history: highlights(changelog, version),
    })
    for (const other of builds)
      if (other !== build) await verifyDesktopArchive(join(input, basename(other.url)), other)
  }
  const record = {
    schema: 'irodori-brew-first-install-v1',
    tap: brewTap,
    version,
    discovery,
    config,
    url: build.url,
    sha256: build.sha256,
    size: build.size,
    cdhash: target.cdhash,
    inventory: tree,
    supervisor: pins,
    runtime: brewRuntimePins,
    files: Object.fromEntries([...files].map(([path, data]) => [path, digest(data)])),
  }
  const payload = Buffer.from(JSON.stringify(record))
  assert(payload.length <= maxDesktopFeedBytes - 64)
  assert(Date.now() < expiresAt, 'Expired during review.')
  const result = { payload, signer, files, wire, kit, record, feed, build, archive }
  let refresh: Buffer | undefined
  if (staged) {
    const proof = await bytes(join(staged, 'first-install', proofName), maxDesktopFeedBytes)
    authenticate(result, proof)
    refresh = await bytes(join(staged, 'pages/updates', brewFeedName), maxDesktopFeedBytes)
    assert(refresh.equals(brewFeed(proof, version, files)), 'Changed Homebrew refresh evidence.')
  }
  return { ...result, refresh }
}

export type Review = Awaited<ReturnType<typeof review>>

export function authenticate(
  { signer, payload }: { signer: ReturnType<typeof enrollmentKey>; payload: Buffer },
  proof: Buffer,
) {
  assert(
    proof.subarray(64).equals(payload) && verify(null, payload, signer, proof.subarray(0, 64)),
    'First-install proof does not match this review.',
  )
}
