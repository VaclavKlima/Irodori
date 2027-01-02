// Read-only until the baseline. Only native Setup can provision Homebrew
// or install the editor. This operator cannot enroll, launch or upgrade.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, statfsSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import {
  desktopAsset,
  maxDesktopFeedBytes,
  verifyDesktopArchive,
  verifyDesktopFeed,
} from '../../../src/main/desktop-updates/discovery/releases'
import {
  brewFile,
  inspectInstalledBrewCopy,
  readBrewFile,
} from '../../../src/main/desktop-updates/homebrew/enrollment'
import { verifyBrewRefresh } from '../../../src/main/desktop-updates/homebrew/feed'
import {
  supervisorEnvironment,
  supervisorRoot,
  verifyAdmissionProtocol,
  verifySupervisor,
  type SupervisorPins,
} from '../../../src/main/desktop-updates/homebrew/channel'
import {
  brewCache,
  brewLock,
  brewQuarantine,
  privateDirectory,
} from '../../../src/main/desktop-updates/homebrew/installer'
import {
  brewLayout,
  managedBrewPrefix,
  trialVersions,
} from '../../../src/main/desktop-updates/homebrew/layout'
import {
  brewApp,
  brewAppDirectory,
  brewToken,
  enrollmentKey,
  tapDirectory,
  verifyBrewIdentity,
} from '../../../src/main/desktop-updates/homebrew/proof'
import { trialRequest } from '../../../src/main/desktop-updates/homebrew/trial'
import { maxBrewArchiveBytes } from '../../../src/main/desktop-updates/homebrew/download'
import {
  desktopUpdateSource,
  fetchBrewFeed,
  fetchDesktopFeed,
  type DesktopUpdateConfig,
} from '../../../src/main/desktop-updates/discovery/source'
import { DesktopUpdateStore } from '../../../src/main/desktop-updates/store'
import { editorEvidence } from '../../../tests/desktop-update-data.helpers'
import { firstInstallPreflight } from '../mac-brew-first-install'
import { inventory, review } from '../mac-brew-review'
import { setupCatalog } from '../mac-brew-setup'
import { inspectRuntimeMedia } from '../mac-brew-runtime-media'
import { catalog, hashedInputs } from './mac-brew-trial-inputs'

declare const __TRIAL_PINS__: { key: string; hashes: SupervisorPins; trial: true }
declare const __TRIAL_CONFIG__: DesktopUpdateConfig
declare const __TRIAL_HASHES__: Record<string, string>

const home = import.meta.dirname
const prefix = managedBrewPrefix(home)
const profile = join(home, 'Library/Application Support/Irodori')
const root = supervisorRoot(profile)
const inputs = join(home, 'inputs')
const setup = join(home, 'Irodori Setup.app')
const resources = join(setup, 'Contents/Resources')
const media = join(resources, 'media')
const cache = brewCache(profile)
const apps = join(home, 'Applications', brewAppDirectory)
const bundle = join(apps, brewApp)
const tap = join(prefix, tapDirectory)
const recipe = `Casks/${brewToken}.rb`
const { key, hashes } = __TRIAL_PINS__
enrollmentKey(key, __TRIAL_CONFIG__)
const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const archive = (v: string) => join(inputs, basename(desktopAsset(v, 'darwin').url))
const absent = (path: string) =>
  assert(!lstatSync(path, { throwIfNoEntry: false }), `Occupied: ${path}`)
const env = {
  ...supervisorEnvironment,
  HOME: home,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_ALLOW_PROTOCOL: '',
  GIT_TERMINAL_PROMPT: '0',
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_EDITOR: 'true',
}
function run(cmd: string, args: string[]) {
  return execFileSync(cmd, args, {
    cwd: home,
    env,
    encoding: 'utf8',
    timeout: 120_000,
  }).trim()
}
const git = (dir: string, ...args: string[]) => run('/usr/bin/git', ['-C', dir, ...args])
const identity = (v: string) =>
  verifyBrewIdentity(readFileSync(join(inputs, v, `Identities/${v}.signed`)), v, key)

async function check() {
  assert.equal(process.platform, 'darwin')
  assert.equal(process.arch, 'arm64')
  assert.equal(process.execPath, join(resources, 'node'))
  assert.equal(basename(home), 'IrodoriTrial')
  assert.equal(run('/usr/sbin/spctl', ['--status']), 'assessments enabled')
  assert.match(run('/usr/bin/sw_vers', ['-productVersion']), /^27\./)
  for (const dir of [home, inputs, join(home, 'Photos')]) await privateDirectory(dir)
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--arch', 'arm64', setup])
  for (const name of hashedInputs) {
    const { bytes } = await readBrewFile(join(home, name), 40_000_000)
    assert.equal(digest(bytes), __TRIAL_HASHES__[name], name)
  }
  const catalogKey = await inspectRuntimeMedia(
    join(media, 'runtime'),
    __TRIAL_HASHES__['brew.pack'],
  )
  const catalogFile = await setupCatalog(
    media,
    catalogKey,
    run('/usr/bin/sw_vers', ['-productVersion']),
  )
  assert.equal(digest(catalogFile.data), __TRIAL_HASHES__[`inputs/${catalog}`])
  const first = await review(
    join(media, 'trust'),
    media,
    trialVersions[0],
    join(media, 'distribution'),
  )
  assert.deepEqual(first.record.supervisor, __TRIAL_PINS__)
  assert.deepEqual(first.record.config, __TRIAL_CONFIG__)
  assert.equal(first.record.inventory, __TRIAL_HASHES__[trialVersions[0]])
  const { keys, minimumRevision } = desktopUpdateSource(__TRIAL_CONFIG__)
  for (const [index, version] of trialVersions.entries()) {
    const to = identity(version)
    assert.equal(readFileSync(join(inputs, version, recipe), 'utf8'), to.cask)
    const installed = trialVersions[index - 1]
    if (!installed) {
      assert.equal(first.record.sha256, to.sha256)
      assert.equal(first.record.cdhash, to.cdhash)
      assert.equal(first.record.discovery.revision, 1)
      continue
    }
    const request = trialRequest(home, installed)
    const bytes = await fetchDesktopFeed(AbortSignal.timeout(10_000), request)
    const feed = verifyDesktopFeed(bytes, keys, minimumRevision)
    assert.equal(feed.revision, index + 1)
    assert.equal(feed.builds.length, 1)
    const [build] = feed.builds
    const { revision, issuedAt, expiresAt } = feed
    const refresh = verifyBrewRefresh(
      await fetchBrewFeed(AbortSignal.timeout(10_000), request),
      build,
      { installed, revision, issuedAt, expiresAt, digest: digest(bytes) },
      identity(installed),
      key,
      hashes,
    )
    assert.deepEqual(refresh.target, to)
    assert.deepEqual(refresh.config, __TRIAL_CONFIG__)
    assert.equal(refresh.inventory, __TRIAL_HASHES__[version])
    await brewFile(archive(version), maxBrewArchiveBytes, true)
    await verifyDesktopArchive(archive(version), build)
    console.log(`Verified ${installed} → ${version}, expires ${new Date(expiresAt).toISOString()}`)
  }
  return first
}

function checkFreshHome() {
  for (const path of [
    dirname(prefix),
    join(home, 'Applications'),
    profile,
    join(home, 'baseline.json'),
  ])
    absent(path)
  assert.deepEqual(readdirSync(join(home, 'Photos')).sort(), ['alpine-lake.jpg', 'sony-zv1.ARW'])
  const free = statfsSync(home)
  assert(free.bsize * free.bavail > 10 * 1024 ** 3, 'Need 10 GiB free after unpacking.')
}

async function inspect(version: string) {
  await privateDirectory(profile)
  await verifySupervisor(root, hashes)
  const installed = await inspectInstalledBrewCopy({ home, prefix, key, version })
  assert.deepEqual(installed.release, identity(version))
  assert.deepEqual(installed.target, installed.release)
  assert.equal(git(tap, 'remote'), '')
  await brewQuarantine(bundle)
  const admission = await verifyAdmissionProtocol(root, bundle, key)
  assert.deepEqual(admission.discovery, __TRIAL_CONFIG__)
  const tree = inventory(bundle, '--installed')
  assert.equal(tree, __TRIAL_HASHES__[version])
  console.log(`Verified installed ${version}, receipt, seal, quarantine and inventory ${tree}`)
}

async function completed(index: number) {
  const version = trialVersions[index]
  absent(brewLock(profile))
  for (const name of [
    'transaction',
    'transaction.completed',
    'transaction.next',
    'data.guard',
    'cask.running',
    'previous.app',
    'previous.receipt',
    'cleanup-0',
    'cleanup-1',
    'admission.sock',
  ])
    absent(join(root, name))
  absent(join(cache, 'downloads'))
  assert.deepEqual(readdirSync(join(cache, 'Cask')), [])
  const state = new DesktopUpdateStore(profile)
  await state.open()
  assert.equal(state.current.lastLaunch, version)
  const registration = await readBrewFile(join(profile, 'homebrew-enrollment.json'), 512, true)
  assert.equal(JSON.parse(registration.bytes.toString()).version, version)
  if (index > 0) {
    const trusted = state.current.trusted
    const feedHash = (v: string) => digest(readFileSync(join(inputs, `${v}.signed`)))
    const received = await fetchBrewFeed(
      AbortSignal.timeout(10_000),
      trialRequest(home, trialVersions[index - 1]),
    )
    const published = await readBrewFile(
      join(tap, 'Upgrades', `${feedHash(version)}.json`),
      maxDesktopFeedBytes,
      true,
    )
    assert(published.bytes.equals(received))
    // The next check can already have advanced discovery, never the recipe.
    assert(
      trusted &&
        trialVersions
          .slice(index, index + 2)
          .some(
            (v, offset) =>
              trusted.revision === index + offset + 1 && trusted.digest === feedHash(v),
          ),
    )
  }
  await inspect(version)
}

process.umask(0o077)
const action = process.argv[2]
assert.equal(process.argv.length, 3)
assert(['check', 'before-install', 'installed', 'baseline', 'next', 'report'].includes(action))
if (action !== 'check') assert.equal(brewLayout().home, home)
const first = await check()
if (action === 'before-install') {
  checkFreshHome()
  const plan = await firstInstallPreflight(
    first.feed,
    first.build,
    first.record.discovery.digest,
    'new',
  )
  console.log(
    `Ready for native Setup: ${plan.version} → ${plan.destination}. No runtime, profile, tap or installation.`,
  )
}
if (action === 'installed') {
  absent(join(profile, 'SingletonLock'))
  absent(join(profile, 'homebrew-enrollment.json'))
  absent(join(profile, 'desktop-updates.json'))
  absent(brewLock(profile))
  absent(join(cache, 'downloads'))
  assert.deepEqual(readdirSync(join(tap, 'Upgrades')), [])
  await inspect(trialVersions[0])
  console.log(`Setup complete. Not registered or launched: ${bundle}`)
}
if (action === 'next') {
  await readBrewFile(join(home, 'baseline.json'), 4096, true)
  await completed(1)
  console.log('First automatic refresh verified. No recipe was staged by this check.')
}
if (action === 'baseline' || action === 'report') {
  await completed(action === 'baseline' ? 0 : 2)
  absent(join(profile, 'SingletonLock'))
  const record = join(home, 'baseline.json')
  const evidence = editorEvidence(profile, join(home, 'Photos'))
  assert.equal(evidence.mode, 'editor')
  assert.equal(evidence.active, 'sony-zv1.ARW')
  assert.deepEqual(evidence.selected, [evidence.active])
  assert.equal(evidence.preview, 'sdr')
  assert.equal(evidence.checkpoints, 1)
  assert(
    Number(evidence.snapshots[1]) >= 3 &&
      Number(evidence.cursors[1]) < Number(evidence.snapshots[1]) - 1,
  )
  if (action === 'baseline') writeFileSync(record, JSON.stringify(evidence), { flag: 'wx' })
  else
    assert.deepEqual(
      evidence,
      JSON.parse((await readBrewFile(record, 4096, true)).bytes.toString()),
    )
  console.log(action, evidence)
}
