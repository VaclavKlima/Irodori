// Maintainer CLI. Requests describe a commit, never a command to execute.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import {
  desktopAsset,
  verifyDesktopArchive,
  type DesktopTarget,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import {
  brewFile,
  privateDirectory,
  readBrewFile,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { hashFile } from '../../src/main/export/files.ts'
import {
  cleanSource,
  git,
  present,
  stageDirectory,
  releaseNotes,
} from './desktop-release-workspace.ts'
import { buildCandidate } from './desktop-release-build.ts'
import { privateQueue, releaseRepository } from './desktop-release-queue.ts'

type Platform = DesktopTarget['platform']
const labels = { darwin: 'macOS arm64', linux: 'Bazzite x86-64' }
const usage = `Release preparation only. No signing or publication.
  npm run release -- [mac|linux|both]
  npm run release:status
  npm run release:resume
  npm run release:resume -- build SOURCE_CACHE
  npm run release:resume -- stage REVIEWED_SHA256
  npm run release:resume -- import RETURN_DIRECTORY REVIEWED_SHA256
Private GitHub exchange (requires IRODORI_RELEASE_QUEUE):
  npm run release:status -- queue
  npm run release:resume -- queue|send
  npm run release:resume -- fetch REVIEWED_LINUX_SHA256`

const encode = (value: unknown) => Buffer.from(JSON.stringify(value, null, 2) + '\n')
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const hex = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

// Reconstruct from Git objects, not a possibly newer working copy or release page.
function prepare(commit: string, selection: string) {
  assert(typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit), 'Invalid release commit.')
  assert(['mac', 'linux', 'both'].includes(selection), usage)
  const targets: Platform[] =
    selection === 'both' ? ['darwin', 'linux'] : [selection === 'mac' ? 'darwin' : 'linux']
  const source = (file: string) => git('cat-file', 'blob', `${commit}:${file}`)
  const pkg = JSON.parse(source('package.json'))
  const lock = JSON.parse(source('package-lock.json'))
  const version: string = pkg.version
  assert(
    pkg.name === 'irodori' && lock.version === version && lock.packages[''].version === version,
    'The release package and lockfile must agree.',
  )
  const changelog = source('CHANGELOG.md')
  const tag = `refs/tags/v${version}`
  if (git('tag', '--list', `v${version}`).trim())
    assert(git('rev-parse', `${tag}^{commit}`).trim() === commit, 'Existing tag points elsewhere.')
  const notes = releaseNotes(changelog, version)
  const request = encode({
    schema: 'irodori-release-request-v1',
    repository: releaseRepository,
    commit,
    version,
    selection,
    notesSha256: digest(notes),
  })
  return { version, commit, targets, request, requestSha256: digest(request), notes }
}

type Plan = ReturnType<typeof prepare>
const archiveName = (plan: Plan, platform: Platform) =>
  basename(desktopAsset(plan.version, platform).url)

async function start(root: string, selection: string) {
  const commit = git('rev-parse', '--verify', 'HEAD').trim()
  cleanSource(commit)
  const plan = prepare(commit, selection)
  assert(
    !root.startsWith(process.cwd() + '/') || root.startsWith(resolve('artifacts') + '/'),
    'Keep release sessions outside the checkout or under artifacts/.',
  )
  if (!process.env.IRODORI_RELEASE_DIR) await mkdir(dirname(root), { recursive: true, mode: 0o700 })
  await stageDirectory(root, async (dir) => {
    await writeFile(join(dir, 'request.json'), plan.request, { flag: 'wx', flush: true })
    await writeFile(join(dir, 'release-notes.md'), plan.notes, { flag: 'wx', flush: true })
  })
  return plan
}

async function load(root: string) {
  await privateDirectory(root)
  const { bytes } = await readBrewFile(join(root, 'request.json'), 1024, true)
  const { commit, selection } = JSON.parse(bytes.toString())
  const plan = prepare(commit, selection)
  assert(plan.request.equals(bytes), 'Request does not match the pinned source.')
  const notes = await readBrewFile(join(root, 'release-notes.md'), 256 * 1024, true)
  assert(plan.notes.equals(notes.bytes), 'Release notes changed.')
  return plan
}

function receipt(plan: Plan, platform: Platform, size: number, sha256: string) {
  assert(plan.targets.includes(platform), 'Platform not requested.')
  assert(Number.isSafeInteger(size) && size > 0 && size < 2 ** 31, 'Invalid release asset size.')
  assert(hex(sha256), 'Expected an independently reviewed lowercase SHA-256.')
  return {
    schema: 'irodori-release-candidate-v1',
    requestSha256: plan.requestSha256,
    platform,
    archive: archiveName(plan, platform),
    size,
    sha256,
  }
}

// A build retains the re-extracted application for qualification. Only a
// staged handoff is portable; it must contain exactly the receipt and archive.
async function candidate(dir: string, plan: Plan, verify: boolean, built = false) {
  await privateDirectory(dir)
  const { bytes } = await readBrewFile(join(dir, 'candidate.json'), 1024)
  const { platform, size, sha256 } = JSON.parse(bytes.toString())
  const record = receipt(plan, platform, size, sha256)
  assert(encode(record).equals(bytes), 'Candidate belongs to a different request or was edited.')
  if (!built) {
    const files = await readdir(dir)
    assert(files.length === 2 && files.includes(record.archive), 'Incomplete or mixed handoff.')
  }
  const path = join(dir, built ? 'download' : '.', record.archive)
  const info = await brewFile(path, record.size)
  assert(Number(info.size) === record.size, 'Candidate size changed.')
  if (verify) await verifyDesktopArchive(path, record)
  return { record, path }
}

type Candidate = ReturnType<typeof receipt>

function host(plan: Plan) {
  const platform = process.platform
  assert(
    (platform === 'darwin' && process.arch === 'arm64') ||
      (platform === 'linux' && process.arch === 'x64'),
    'Use an Apple Silicon or Linux x86-64 build host.',
  )
  assert(plan.targets.includes(platform), 'This host was not requested.')
  return platform
}

async function accept(
  root: string,
  plan: Plan,
  record: Candidate,
  transfer: (path: string) => Promise<void>,
) {
  const dest = join(root, record.platform)
  if (await present(dest)) {
    const { record: saved } = await candidate(dest, plan, true)
    assert(encode(saved).equals(encode(record)), 'Conflicting candidate. Nothing replaced.')
    return
  }
  await stageDirectory(dest, async (dir) => {
    const path = join(dir, record.archive)
    await transfer(path)
    await writeFile(join(dir, 'candidate.json'), encode(record), { flag: 'wx', flush: true })
    await candidate(dir, plan, true)
    cleanSource(plan.commit)
  })
}

async function build(root: string, plan: Plan, cache: string) {
  const platform = host(plan)
  assert(!(await present(join(root, platform))), 'A candidate is already staged.')
  const name = archiveName(plan, platform)
  await stageDirectory(join(root, `build-${platform}`), async (dir) => {
    await buildCandidate(dir, platform, name, resolve(cache))
    const path = join(dir, 'download', name)
    const file = await brewFile(path, 2 ** 31 - 1)
    const record = receipt(plan, platform, Number(file.size), await hashFile(path))
    await writeFile(join(dir, 'candidate.json'), encode(record), { flag: 'wx', flush: true })
    cleanSource(plan.commit)
  })
}

async function report(root: string, plan: Plan, verify: boolean) {
  console.log(`Irodori ${plan.version} · ${plan.commit}\nSession: ${root}`)
  console.log(`Request SHA-256: ${plan.requestSha256}`)
  for (const platform of plan.targets) {
    const staged = await present(join(root, platform))
    const dir = join(root, staged ? platform : `build-${platform}`)
    if (!staged && !(await present(dir))) {
      console.log(`${labels[platform]}: pending · ${archiveName(plan, platform)}`)
      continue
    }
    const { record, path } = await candidate(dir, plan, verify, !staged)
    assert(record.platform === platform, 'Candidate in wrong platform folder.')
    const state = staged ? 'staged' : 'built, needs qualification'
    console.log(`${labels[platform]}: ${state}${verify ? ', bytes verified' : ''} · ${path}`)
    console.log(`  SHA-256: ${record.sha256}`)
  }
  console.log('Private candidates only. Qualification, signing and publication are separate.')
}

async function main() {
  process.umask(0o077)
  const [action, ...args] = process.argv.slice(2)
  if (args[0] === '--help') return console.log(usage)
  const root = resolve(process.env.IRODORI_RELEASE_DIR || 'artifacts/release')
  if (action === 'start' && args.length <= 1) {
    const plan = await start(root, args[0] ?? 'both')
    return report(root, plan, false)
  }
  if (action === 'status' && args.length === 1 && args[0] === 'queue')
    return privateQueue(root).list()
  assert(action === 'resume' || (action === 'status' && !args.length), usage)
  if (!(await present(root))) {
    if (action === 'status') return console.log('No release session. Start with npm run release.')
    throw Error('No release session to resume.')
  }
  const plan = await load(root)
  if (action === 'status') return report(root, plan, false)
  cleanSource(plan.commit)
  const [step, input, sha] = args
  if (!args.length) return report(root, plan, true)
  assert(args.every(Boolean), usage)
  if (step === 'build' && args.length === 2) {
    await build(root, plan, input)
  } else if ((step === 'stage' && args.length === 2) || (step === 'import' && args.length === 3)) {
    const platform = step === 'stage' ? host(plan) : undefined
    const dir = platform ? join(root, `build-${platform}`) : resolve(input)
    const { record, path } = await candidate(dir, plan, false, !!platform)
    assert(!platform || record.platform === platform, 'Wrong host build.')
    assert(
      record.sha256 === (platform ? input : sha),
      'Digest differs from the independent review.',
    )
    if (await present(join(root, record.platform))) await verifyDesktopArchive(path, record)
    await accept(root, plan, record, (dest) => copyFile(path, dest, constants.COPYFILE_EXCL))
  } else if (step === 'queue' && args.length === 1) {
    assert(plan.targets.includes('linux'), 'No Linux build requested.')
    await privateQueue(root).enqueue(plan)
  } else if (step === 'send' && args.length === 1) {
    const dir = join(root, 'linux')
    const { record: item } = await candidate(dir, plan, true)
    assert(item.platform === 'linux', 'Expected a Linux candidate.')
    await privateQueue(root).send(plan, dir, item)
  } else if (step === 'fetch' && args.length === 2) {
    assert(plan.targets.includes('linux') && hex(input), usage)
    const queue = privateQueue(root)
    const file = await queue.result(plan, archiveName(plan, 'linux'), input)
    await accept(root, plan, receipt(plan, 'linux', file.size, input), file.download)
  } else throw Error(usage)
  await report(root, plan, false)
}

await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Release preparation failed.')
  process.exitCode = 1
})
