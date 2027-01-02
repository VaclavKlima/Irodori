// One local, pre-signing Mac release. Only an exported snapshot gets a new
// version. Nothing here loads a vault, tags a commit, or uploads a draft.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import {
  compareStableVersions,
  desktopAsset,
  maxDesktopFeedBytes,
  verifyDesktopFeed,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import {
  brewFile,
  privateDirectory,
  readBrewFile,
  verifySupervisor,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import {
  brewIdentity,
  eligibleBrewVersion,
  supervisorFiles,
} from '../../src/main/desktop-updates/homebrew/proof.ts'
import { offlineCurl } from '../../src/main/desktop-updates/homebrew/runtime-pins.ts'
import { hashFile } from '../../src/main/export/files.ts'
import { acquireInvocationLock } from '../verification-runner.mjs'
import { releaseRepository } from './desktop-release-queue.ts'
import {
  cleanSource,
  git,
  present,
  releaseNotes,
  stageDirectory,
} from './desktop-release-workspace.ts'
import { desktopUpdateBuild } from './desktop-update-build.ts'
import { contents } from './mac-brew-review.ts'
import { auditPilot } from './mac-pilot-audit.ts'
import { readReleasePolicy } from './mac-release-policy.ts'

const usage = 'Usage: npm run release:mac -- VERSION [--plan]'
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n'
const digest = (data: string | Buffer) => hash('sha256', data)
const checks = ['mac-release', 'desktop-release-manager', 'desktop-update-distribution']
const guides = ['MACOS-README.md', 'LINUX-README.md', 'LINUX-SOURCES.md']

// Only the two top-level package versions, lock root, pending notes and
// versioned source references change. Never rewrite a dependency version.
export function releaseMetadata(version: string, source: (file: string) => string) {
  assert(eligibleBrewVersion(version), 'Expected a stable, non-trial Mac release after 0.3.16.')
  const pkg = JSON.parse(source('package.json'))
  const lock = JSON.parse(source('package-lock.json'))
  const previous = pkg.version
  assert(
    pkg.name === 'irodori' && lock.version === previous && lock.packages[''].version === previous,
    'The release package and lockfile must agree.',
  )
  assert(compareStableVersions(version, previous) > 0, 'Choose a newer release version.')
  const pending = source('CHANGELOG.md')
  const header = /^## Unreleased(?: — (.+))?$/m.exec(pending)
  assert(
    header && pending.indexOf('## ') === header.index,
    'Put pending release notes under Unreleased.',
  )
  const [unreleased, prior] = pending.slice(header.index + header[0].length).split(/^## /m)
  assert(prior?.startsWith(previous + ' — '), 'The release history and package version must agree.')
  const section = unreleased.trim()
  assert(section.startsWith('- '), 'Write a release highlight before preparing a version.')
  const title = header[1] ?? `Irodori ${version}`
  const changelog = pending.replace(header[0], () => `## ${version} — ${title}`)
  const notes = releaseNotes(changelog, version)
  pkg.version = lock.version = lock.packages[''].version = version
  const files = new Map([
    ['package.json', json(pkg)],
    ['package-lock.json', json(lock)],
    ['CHANGELOG.md', changelog],
  ])
  for (const guide of guides) {
    const file = 'scripts/release/' + guide
    const text = source(file)
    const updated = text.replace(/(?<=\bv|Irodori-|Irodori )\d+\.\d+\.\d+\b/g, (match) =>
      match === previous ? version : match,
    )
    assert(updated !== text, `Review the source links in ${file}.`)
    files.set(file, updated)
  }
  return { version, previous: String(previous), files, changelog, notes }
}

function planMac(version: string) {
  const commit = git('rev-parse', '--verify', 'HEAD').trim()
  cleanSource(commit)
  const metadata = releaseMetadata(version, (file) => git('cat-file', 'blob', `${commit}:${file}`))
  assert(!git('tag', '--list', `v${version}`).trim(), 'That version already has a local tag.')
  // Keep the exact delta for review and eventual application to this commit.
  let patch = ''
  for (const [file, text] of metadata.files) {
    const diff = spawnSync(
      '/usr/bin/diff',
      ['-u', '-L', 'a/' + file, '-L', 'b/' + file, file, '-'],
      {
        input: text,
        encoding: 'utf8',
      },
    )
    assert(diff.status === 1 && diff.stdout.startsWith('--- a/'), `Could not prepare ${file}.`)
    patch += diff.stdout
  }
  execFileSync('git', ['apply', '--check', '-'], { input: patch })
  return { ...metadata, commit, patch }
}

type Plan = ReturnType<typeof planMac>

function buildEnvironment(trust: string, cache: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: homedir(),
    TMPDIR: process.env.TMPDIR,
    CARGO_HOME: process.env.CARGO_HOME,
    CARGO_NET_OFFLINE: 'true',
    npm_config_offline: 'true',
    IRODORI_LINUX_SOURCE_CACHE: cache,
    IRODORI_DESKTOP_UPDATE_CONFIG: join(trust, 'desktop.json'),
    IRODORI_HOMEBREW_PUBLIC_KEY: join(trust, 'enrollment.der'),
    IRODORI_PRIVATE_BREW_SUPERVISOR: join(trust, 'pins.json'),
    IRODORI_PRIVATE_BREW_SHARED: '1',
  }
}

async function buildMac(plan: Plan, dir: string, trust: string, cache: string) {
  const work = join(dir, 'work')
  const source = join(work, 'source')
  const kit = join(dir, 'kit')
  const env = buildEnvironment(trust, cache)
  const { admission } = await desktopUpdateBuild(env)
  assert(admission)
  const run = (tool: string, ...args: string[]) =>
    execFileSync(tool, args, { cwd: source, env, stdio: 'inherit' })
  const python = (tool: string, ...args: string[]) =>
    run('python3.12', '-B', `scripts/release/${tool}.py`, ...args)
  await mkdir(source, { recursive: true })
  const unlock = await acquireInvocationLock(work)
  try {
    console.log('Preparing the release snapshot and checking the supervisor…')
    const tar = join(work, 'source.tar')
    git('archive', '--format=tar', '--output=' + tar, plan.commit)
    run('/usr/bin/tar', '-xf', tar)
    for (const [file, text] of plan.files) await writeFile(join(source, file), text)
    // APFS clones keep build output and dependency caches out of the working copy.
    for (const input of ['node_modules', 'vendor/ultrahdr/native']) {
      run('/bin/cp', '-cR', resolve(input), join(source, input))
    }
    console.log('Testing release preparation and Homebrew distribution in the snapshot…')
    const results = join(work, 'checks')
    execFileSync(
      process.execPath,
      [
        'node_modules/@playwright/test/cli.js',
        'test',
        '--project=node',
        ...checks.map((id) => 'tests/' + id + '.spec.ts'),
      ],
      {
        cwd: source,
        stdio: 'inherit',
        env: {
          PATH: env.PATH,
          HOME: env.HOME,
          TMPDIR: env.TMPDIR,
          CI: '1',
          IRODORI_VERIFICATION_DIR: results,
          IRODORI_TEST_GROUP: 'node',
        },
      },
    )
    const summary = JSON.parse(await readFile(join(results, 'node/summary.json'), 'utf8'))
    assert(
      summary.status === 'passed' &&
        !summary.skipped &&
        !summary.interrupted &&
        checks.every((id) => summary.tests.some((item: { target: string }) => item.target === id)),
      'Release tests incomplete.',
    )
    run(
      process.execPath,
      'scripts/release/mac-brew-supervisor.ts',
      join(trust, 'desktop.json'),
      join(trust, 'enrollment.der'),
      kit,
    )
    await verifySupervisor(kit, admission.hashes)
    const downloads = join(dir, 'downloads')
    console.log('Verifying pinned inputs and preparing the matching source archives…')
    python('mac-release-sources', cache, downloads)
    run('npm', 'run', 'build:cpu-native')
    const build = join(work, 'build')
    run('npm', 'run', 'package:desktop', '--', '--mac-candidate', build)
    const download = join(work, 'editor')
    python(
      'mac-brew-candidate',
      join(build, 'Irodori-darwin-arm64'),
      cache,
      download,
      join(trust, 'desktop.json'),
      join(trust, 'pins.json'),
      '--pilot',
    )
    console.log('Checking the extracted app, all ZIP entries, update policy and release notes…')
    const audit = await auditPilot(download, plan.version, trust, plan.changelog)
    const name = basename(desktopAsset(plan.version, 'darwin').url)
    for (const file of [name, name + '.sha256'])
      await rename(join(download, file), join(downloads, file))
    return { ...audit, passed: summary.passed as number }
  } finally {
    await unlock()
    await rm(work, { recursive: true, force: true })
  }
}

const put = (path: string, value: string | Buffer) =>
  writeFile(path, value, { flag: 'wx', flush: true, mode: 0o600 })
type Audit = Awaited<ReturnType<typeof buildMac>>

async function record(plan: Plan, dir: string, trust: string, audit: Audit) {
  const { version, commit, patch, notes } = plan
  const { policy } = await readReleasePolicy(trust)
  const { admission } = await desktopUpdateBuild(buildEnvironment(trust, ''))
  assert(admission)
  const kit = join(dir, 'kit')
  await privateDirectory(kit)
  await contents(kit, [...supervisorFiles, 'pins.json', 'offline.curlrc', 'owner.lock'])
  await verifySupervisor(kit, admission.hashes)
  const pins = await readBrewFile(join(kit, 'pins.json'), 4096, true)
  assert(
    pins.bytes.equals((await readBrewFile(join(trust, 'pins.json'), 4096)).bytes),
    'Supervisor pins changed.',
  )
  assert.equal(
    (await readBrewFile(join(kit, 'offline.curlrc'), 64, true)).bytes.toString(),
    offlineCurl,
  )
  assert.equal((await lstat(join(kit, 'owner.lock'))).size, 0, 'Unexpected supervisor lock.')
  assert.equal(
    audit.enrollmentPayloadSha256,
    digest(brewIdentity(version, audit.sha256, audit.cdhash).payload),
    'Enrollment identity changed.',
  )
  const downloads = join(dir, 'downloads')
  const editor = basename(desktopAsset(version, 'darwin').url)
  const names = [editor, `Irodori-${version}-linux-x64-sources.tar.zst`, 'ffmpeg-2b68d2ba.tar.gz']
  const assets = []
  for (const name of names) {
    const path = join(downloads, name)
    const size = Number((await brewFile(path, 2 ** 31 - 1)).size)
    assets.push({ name, size, sha256: await hashFile(path) })
  }
  assert(
    assets[0].sha256 === audit.sha256 && assets[0].size === audit.size,
    'The audited Mac archive changed.',
  )
  const checksums = assets.map(({ name, sha256 }) => `${sha256}  ${name}\n`).join('')
  const receipt = {
    schema: 'irodori-mac-pilot-candidate-v1',
    repository: releaseRepository,
    version,
    baseCommit: commit,
    releasePatchSha256: digest(patch),
    notesSha256: digest(notes),
    policy,
    supervisor: admission.hashes,
    audit,
    assets,
    status: 'Private candidate. Qualification, owner signing and publication are pending.',
  }
  const draft = {
    tag_name: 'v' + version,
    name: 'Irodori ' + version + ' · Mac update pilot',
    draft: true,
    prerelease: true,
    body: notes.toString(),
  }
  return { receipt, checksums, draft }
}

export async function verifyDownloads(dir: string, names: string[], checksums: string) {
  await privateDirectory(dir)
  await contents(dir, [...names, names[0] + '.sha256', 'SHA256SUMS'])
  for (const [name, value] of [
    ['SHA256SUMS', checksums],
    [names[0] + '.sha256', checksums.split('\n')[0] + '\n'],
  ]) {
    const { bytes } = await readBrewFile(join(dir, name), 4096)
    assert.equal(bytes.toString(), value, 'The download checksums changed.')
  }
}

async function prepareMac(plan: Plan, dir: string, trust: string, cache?: string) {
  const file = join(dir, 'candidate.json')
  let audit: Audit
  const existing = await present(file)
  if (existing) {
    const saved = JSON.parse((await readBrewFile(file, 16384, true)).bytes.toString())
    assert(
      saved.baseCommit === plan.commit && saved.version === plan.version,
      'Another source already prepared this version. Nothing was replaced.',
    )
    audit = saved.audit
  } else {
    assert(cache, 'Missing prepared Mac candidate.')
    audit = await buildMac(plan, dir, trust, cache)
  }
  const { receipt, checksums, draft } = await record(plan, dir, trust, audit)
  const files: [string, string | Buffer][] = [
    ['release.patch', plan.patch],
    ['github-draft.json', json(draft)],
    ['release-notes.md', plan.notes],
    ['downloads/SHA256SUMS', checksums],
    ['candidate.json', json(receipt)],
    ['candidate.sha256', digest(json(receipt)) + '  candidate.json\n'],
  ]
  for (const [name, data] of files) {
    const path = join(dir, name)
    if (!existing) await put(path, data)
    const actual = await readBrewFile(path, 1024 * 1024, true)
    assert(actual.bytes.equals(Buffer.from(data)), `Changed release file: ${name}`)
  }
  await verifyDownloads(
    join(dir, 'downloads'),
    receipt.assets.map((a) => a.name),
    checksums,
  )
  await contents(dir, [
    'kit',
    'downloads',
    'release.patch',
    'github-draft.json',
    'release-notes.md',
    'candidate.json',
    'candidate.sha256',
  ])
  if (cache) cleanSource(plan.commit)
  return { receipt, draft, sha256: digest(json(receipt)) }
}

// A later operator tool may review an earlier, independently pinned build.
// Always reconstruct its notes and versioned files from that build's source.
export async function reviewMacCandidate(root: string, version: string, expected: string) {
  assert(eligibleBrewVersion(version))
  const dir = join(root, version)
  await privateDirectory(dir)
  const saved = await readBrewFile(join(dir, 'candidate.json'), 16384, true)
  assert(digest(saved.bytes) === expected, 'Unexpected candidate fingerprint.')
  const { baseCommit: commit } = JSON.parse(saved.bytes.toString())
  assert(typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit))
  const metadata = releaseMetadata(version, (file) => git('cat-file', 'blob', `${commit}:${file}`))
  const patch = (await readBrewFile(join(dir, 'release.patch'), 1024 ** 2, true)).bytes.toString()
  const plan = { ...metadata, commit, patch }
  const { receipt, draft, sha256 } = await prepareMac(plan, dir, join(root, 'public-policy'))
  assert(sha256 === expected)
  const downloads = join(dir, 'downloads')
  const assets = [...receipt.assets]
  for (const name of [assets[0].name + '.sha256', 'SHA256SUMS']) {
    const { bytes } = await readBrewFile(join(downloads, name), 4096, true)
    assets.push({ name, size: bytes.length, sha256: digest(bytes) })
  }
  return { plan, receipt, draft, assets, downloads }
}

// The first pilot needs independently recorded pins. Once the operator has
// confirmed both live files, carry that receipt into the next local build.
export async function nextPilotReview(
  root: string,
  version: string,
  previous: string,
  candidate: string,
) {
  assert(eligibleBrewVersion(version) && compareStableVersions(version, previous) > 0)
  assert.match(candidate, /^[a-f0-9]{64}$/)
  const pilot = join(root, 'pilot')
  const old = join(pilot, previous)
  const published = join(old, 'published.signed')
  if (!(await present(published))) return
  for (const dir of [pilot, old]) await privateDirectory(dir)
  const { signer } = JSON.parse(
    (await readBrewFile(join(old, 'review.json'), 1024, true)).bytes.toString(),
  )
  assert(typeof signer === 'string' && /^[a-f0-9]{64}$/.test(signer))
  const { bytes } = await readBrewFile(published, maxDesktopFeedBytes, true)
  const { keys, minimumRevision } = await readReleasePolicy(join(root, 'public-policy'))
  const feed = verifyDesktopFeed(bytes, keys, minimumRevision)
  assert.equal(feed.history.at(-1)?.version, previous, 'Check the previous pilot receipt.')
  const next = join(pilot, version)
  const record = Buffer.from(json({ candidate, signer, previous: digest(bytes) }))
  if (!(await present(next))) {
    await stageDirectory(next, async (dir) => {
      await put(join(dir, 'review.json'), record)
      await put(join(dir, 'previous.signed'), bytes)
    })
  }
  await privateDirectory(next)
  assert((await readBrewFile(join(next, 'review.json'), 1024, true)).bytes.equals(record))
  assert(
    (await readBrewFile(join(next, 'previous.signed'), maxDesktopFeedBytes, true)).bytes.equals(
      bytes,
    ),
  )
}

async function main() {
  process.umask(0o077)
  const [version, mode, ...extra] = process.argv.slice(2)
  assert(version && (!mode || mode === '--plan') && !extra.length, usage)
  const plan = planMac(version)
  console.log(`Irodori ${version} · Mac pilot · ${plan.commit}\n${plan.notes.toString()}`)
  if (mode === '--plan') return
  assert(
    process.platform === 'darwin' && process.arch === 'arm64' && process.getuid!() !== 0,
    'Use an Apple Silicon Mac.',
  )
  const root = join(homedir(), 'Library/Application Support/Irodori Releases')
  const trust = join(root, 'public-policy')
  const cache = join(root, 'cache')
  for (const path of [root, trust]) await privateDirectory(path)
  await readReleasePolicy(trust)
  const dir = join(root, version)
  let receiptHash
  if (await present(dir)) {
    await privateDirectory(dir)
    assert(
      await present(join(dir, 'candidate.json')),
      'Incomplete candidate. Nothing was replaced.',
    )
    receiptHash = (await prepareMac(plan, dir, trust, cache)).sha256
  } else {
    await privateDirectory(cache)
    await stageDirectory(dir, async (temp) => {
      receiptHash = (await prepareMac(plan, temp, trust, cache)).sha256
    })
  }
  assert(receiptHash)
  await nextPilotReview(root, version, plan.previous, receiptHash)
  console.log(
    `Verified private Mac candidate in ${dir}\nReview record SHA-256: ${receiptHash}\nReview release.patch before tagging. Qualification, signing and publication remain pending.`,
  )
}
if (import.meta.main)
  await main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Mac release preparation failed.')
    process.exitCode = 1
  })
