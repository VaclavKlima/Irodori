// The builder exports tagged objects and a pinned bottle. Setup validates
// the sealed inputs again before provisioning. Neither runs brew or Ruby.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import {
  brewFileIdentity,
  privateDirectory,
  readBrewFile,
  supervisorEnvironment,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { verifyBrewRuntime } from '../../src/main/desktop-updates/homebrew/runtime.ts'
import { brewRuntimePins } from '../../src/main/desktop-updates/homebrew/runtime-pins.ts'
import { contents } from './mac-brew-review.ts'

export const homebrewKeyDigest = 'ef2d2c9e0219d485df9f07fff7b037feadc36c93085be9ffefb1390f31a3de1d'
// The bottle omits BSDL and LEGAL referenced by COPYING. Keep the
// supplemental texts and their source index bound to the reviewed inputs.
const noticeLimit = 64 * 1024
const supplementalNotices = {
  'Bootsnap-LICENSE': '14ef0d1564ac9e8068dcd77c91cba0a9f2b922e2175df474a522bf831915c5c6',
  'ELFTools-LICENSE': 'afb11426e09da40a1ae4f8fa17ddcc6b6a52d14df04c29bc5bcd06eb8730624d',
  'JSON-BSDL': '36a9a6e7347214bbba599a412617204e65bff065dcbe5c46f5cb454c80de9eb0',
  'JSON-COPYING': 'f5eb1b2956d5f7a67b2e5722a3749bc2fe86f9c580f2e3f5a08519cf073b5864',
  'JSON-LEGAL': '52d0a020667b04369a77dd83d46305388443e119154e80beb280a5cbda7ef33b',
  'LibYAML-License': 'c40112449f254b9753045925248313e9270efa36d226b22d82d4cc6c43c57f29',
  'Mozilla-MPL-2.0': 'fab3dd6bdab226f1c08630b1dd917e11fcb4ec5e1e020e2c16f83a0a13863e85',
  'OpenSSL-LICENSE': '7d5450cb2d142651b8afa315b5f238efc805dad827d91ba367d8516bc9d49e7a',
  'Prism-LICENSE': 'b471020939ffa8ec28125e4e31c29ef56dee40aa5403640f8311374cc5b413fc',
  'Ruby-BSDL': '36a9a6e7347214bbba599a412617204e65bff065dcbe5c46f5cb454c80de9eb0',
  'Ruby-LEGAL': 'a74812486cffbdc55141a5d9f165d782cbb202660d827622ec966237d4717b99',
  'SOURCES.txt': '86f5604fe5d98c76f13a2f3642141c1f135e4b7b89fa7217ebca8d34a7ec5fa7',
  'Sorbet-LICENSE': '774055facbf2f1dfd1c48fd9c6f8818531ce19d7409386515196ea2ae48f0776',
  'Sorbet-NOTICE': '768a269e297a131cc99f8e64bc6826f6a7d4ba02655999bc9e2e860797b5815a',
  'SyntaxSuggest-LICENSE': '884a63c49510fc2f440e6fbbcbd42662f1c77ffccd25eb291f7f3d4fa0e07a17',
}
const notices = {
  ...supplementalNotices,
  'Homebrew-LICENSE.txt': 'f80329e58613ad669c0e73cb132d8060b9b2c55e339c73848068e4d1567f4627',
  'Ruby-COPYING': '4ebe48076b3ee165fbb9350aa8a9552f8043c8ed8a7edca2089133d33c1ea45f',
}
const archiveLimit = 40_000_000
const repo = '--git-dir=/opt/homebrew/.git'
type Inventory = Parameters<typeof verifyBrewRuntime>[1]

const env = {
  ...supervisorEnvironment,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_NO_LAZY_FETCH: '1',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_ALLOW_PROTOCOL: '',
  GIT_TERMINAL_PROMPT: '0',
}
const git = (args: string[], input?: string | Buffer) =>
  execFileSync(
    '/usr/bin/git',
    ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args],
    {
      env,
      input,
      timeout: 120_000,
      maxBuffer: archiveLimit,
    },
  )

function outsideHomebrew(path: string) {
  assert.equal(resolve(path), path)
  assert(!/^\/opt\/homebrew(?:\/|$)/.test(path))
}

function write(directory: string, name: string, bytes: Buffer) {
  writeFileSync(join(directory, name), bytes, { flag: 'wx', mode: 0o600 })
}

// Export just the selected commit and its trees and blobs. No history,
// repository settings, taps, working copy or locally installed Ruby travel.
export function packBrew(
  inputs: string,
  target: Pick<typeof brewRuntimePins, 'brewVersion' | 'brewCommit'> = brewRuntimePins,
) {
  const { brewVersion, brewCommit } = target
  assert(/^\d+\.\d+\.\d+$/.test(brewVersion) && /^[a-f0-9]{40}$/.test(brewCommit))
  outsideHomebrew(inputs)
  const dir = lstatSync(inputs)
  assert(dir.isDirectory() && dir.uid === process.getuid!() && (dir.mode & 0o777) === 0o700)
  assert.equal(realpathSync(inputs), inputs)
  assert.equal(realpathSync('/opt/homebrew/.git'), '/opt/homebrew/.git')
  const read = (...args: string[]) =>
    git([repo, ...args])
      .toString()
      .trim()
  assert.equal(read('rev-parse', `refs/tags/${brewVersion}^{commit}`), brewCommit)
  const objects = new Set([
    brewCommit,
    read('rev-parse', `${brewCommit}^{tree}`),
    ...read('ls-tree', '-rt', '--format=%(objectname)', brewCommit).split('\n'),
  ])
  const pack = git(
    [repo, 'pack-objects', '--stdout', '--quiet'],
    [...objects].sort().join('\n') + '\n',
  )
  write(inputs, 'brew.pack', pack)
  return hash('sha256', pack)
}

async function verifiedBottle(path: string) {
  const { bytes } = await readBrewFile(path, archiveLimit)
  assert.equal(
    hash('sha256', bytes),
    brewRuntimePins.rubyDigest,
    'Unexpected portable Ruby bottle.',
  )
  return bytes
}

async function readArchives(directory: string, packDigest: string) {
  const { bytes: pack } = await readBrewFile(join(directory, 'brew.pack'), archiveLimit)
  assert.equal(hash('sha256', pack), packDigest, 'Unexpected Homebrew pack.')
  const ruby = await verifiedBottle(join(directory, 'ruby.tar.gz'))
  return { pack, ruby }
}

export async function buildRuntimeMedia(directory: string, rubyBottlePath: string) {
  outsideHomebrew(directory)
  assert.equal(await realpath(dirname(directory)), dirname(directory))
  const ruby = await verifiedBottle(rubyBottlePath)
  mkdirSync(directory, { mode: 0o700 })
  const packDigest = packBrew(directory)
  const blob = (path: string) =>
    git([repo, 'cat-file', 'blob', `${brewRuntimePins.brewCommit}:${path}`])
  write(directory, 'ruby.tar.gz', ruby)
  write(directory, 'homebrew-1.pem', blob('Library/Homebrew/api/homebrew-1.pem'))
  write(directory, 'Homebrew-LICENSE.txt', blob('LICENSE.txt'))
  const copying = `portable-ruby/${brewRuntimePins.rubyVersion}/COPYING`
  write(
    directory,
    'Ruby-COPYING',
    execFileSync('/usr/bin/tar', ['--no-mac-metadata', '-xOzf', '-', copying], {
      env: supervisorEnvironment,
      timeout: 30_000,
      input: ruby,
      maxBuffer: 16_384,
    }),
  )
  for (const name of Object.keys(supplementalNotices)) {
    const source = resolve('assets/app/licenses/mac-setup', name)
    const { bytes } = await readBrewFile(source, noticeLimit)
    write(directory, name, bytes)
  }
  await inspectRuntimeMedia(directory, packDigest)
  return packDigest
}

// Archive expansion can leave the directory readable by other users.
// Reject writable media, redirected inputs and a changed file list.
async function mediaIdentity(directory: string) {
  const info = await lstat(directory, { bigint: true })
  assert(
    info.isDirectory() &&
      info.uid === BigInt(process.getuid!()) &&
      !(info.mode & 0o022n) &&
      (await realpath(directory)) === directory,
    'Unsafe runtime media directory.',
  )
  return `${brewFileIdentity(info)}:${info.ctimeNs}`
}

async function readRuntimeMedia(directory: string, packDigest: string) {
  const id = await mediaIdentity(directory)
  await contents(directory, ['brew.pack', 'ruby.tar.gz', 'homebrew-1.pem', ...Object.keys(notices)])
  const { bytes: key } = await readBrewFile(join(directory, 'homebrew-1.pem'), 4096)
  assert.equal(hash('sha256', key), homebrewKeyDigest, 'Unexpected Homebrew catalog key.')
  const verifiedNotices = new Map<string, Buffer>()
  for (const [name, digest] of Object.entries(notices)) {
    const { bytes } = await readBrewFile(join(directory, name), noticeLimit)
    assert.equal(hash('sha256', bytes), digest, `Unexpected runtime notice: ${name}.`)
    verifiedNotices.set(name, bytes)
  }
  const archives = await readArchives(directory, packDigest)
  assert.equal(await mediaIdentity(directory), id, 'Runtime media changed.')
  return { ...archives, key, verifiedNotices }
}

export async function inspectRuntimeMedia(directory: string, packDigest: string) {
  return (await readRuntimeMedia(directory, packDigest)).key
}

export async function provisionRuntimeMedia(
  directory: string,
  prefix: string,
  inventory: Inventory,
  packDigest: string,
) {
  assert(process.platform === 'darwin' && process.arch === 'arm64' && process.getuid!() > 0)
  outsideHomebrew(prefix)
  const parent = await privateDirectory(dirname(prefix))
  const { brewCommit, brewVersion, rubyVersion } = brewRuntimePins
  const { pack, ruby, verifiedNotices } = await readRuntimeMedia(directory, packDigest)

  assert.equal(await privateDirectory(dirname(prefix)), parent)
  mkdirSync(prefix, { mode: 0o700 })
  const created = await privateDirectory(prefix)
  git(['-C', prefix, 'init', '-q', '--template=', '--initial-branch=main'])
  const repo = ['-C', prefix, '--git-dir=.git', '--work-tree=.']
  const local = (...args: string[]) => git([...repo, ...args])
  git([...repo, 'index-pack', '--stdin'], pack)
  writeFileSync(join(prefix, '.git/shallow'), `${brewCommit}\n`, { flag: 'wx', mode: 0o600 })
  local('update-ref', `refs/tags/${brewVersion}`, brewCommit)
  local('fsck', '--full', '--no-dangling', '--no-progress')
  local('checkout', '-q', '--detach', brewCommit)
  const vendor = join(prefix, 'Library/Homebrew/vendor')
  execFileSync('/usr/bin/tar', ['--no-mac-metadata', '-xzf', '-', '-C', vendor], {
    env: supervisorEnvironment,
    input: ruby,
    timeout: 120_000,
  })
  symlinkSync(rubyVersion, join(vendor, 'portable-ruby/current'))
  for (const dir of [
    'Cellar',
    'Caskroom',
    'var/homebrew/locks',
    'etc/homebrew',
    'opt',
    'sbin',
    'lib',
    'share/man',
    'include',
    'var/homebrew/linked',
    'Library/Taps',
  ])
    mkdirSync(join(prefix, dir), { recursive: true, mode: 0o700 })
  // The user can uninstall the Setup cask after installation. Keep the
  // validated bytes with the runtime, without reopening the source files.
  const destination = join(prefix, 'share/irodori-notices')
  mkdirSync(destination, { mode: 0o700 })
  for (const [name, bytes] of verifiedNotices) write(destination, name, bytes)
  await verifyBrewRuntime(prefix, inventory)
  assert.equal(await privateDirectory(prefix), created)
}
