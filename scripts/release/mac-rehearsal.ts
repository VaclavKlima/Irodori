// Local, manual-install rehearsal only. Never enroll, launch, publish or
// sign with a release key. Keep the two original package entry points.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import {
  desktopAsset,
  desktopChanges,
  highlightsFile,
  type DesktopFeed,
} from '../../src/main/desktop-releases.ts'
import { desktopHistory } from './desktop-highlights.ts'

const legacy = '0.3.6'
const commit = '0fc68e084287d501ee4464acf6178f3636190015'
const tools = 'scripts/release'
const cache = resolve('artifacts/desktop-distribution-inputs')
const dist = 'Irodori-darwin-arm64'

// Build only the pinned tag's own sources and lockfile, without copying any
// checkout files or passing the candidate's discovery configuration to npm.
function buildLegacy(root: string) {
  const project = join(root, legacy)
  const archive = join(root, 'source.tar')
  const run = (command: string, args: string[], cwd = process.cwd()) =>
    execFileSync(command, args, {
      cwd,
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', npm_config_offline: 'true' },
      stdio: ['ignore', 'pipe', 'inherit'],
      encoding: 'utf8',
    })
  assert.equal(run('git', ['rev-parse', `refs/tags/v${legacy}^{commit}`]).trim(), commit)
  mkdirSync(project)
  run('git', [
    'archive',
    '--format=tar',
    `--output=${archive}`,
    commit,
    '--',
    'src',
    'scripts',
    'assets/app',
    'third_party',
    'vendor',
    'native',
    'tests/fixtures/aces-reference.json',
    'package.json',
    'package-lock.json',
    'CHANGELOG.md',
    'LICENSE',
    'NOTICE',
    'electron.vite.config.ts',
    'tsconfig.json',
    'tsconfig.node.json',
    'tsconfig.web.json',
  ])
  run('/usr/bin/tar', ['-xf', archive], project)
  rmSync(archive)
  run(
    'npm',
    ['ci', '--include=optional', '--offline', '--no-audit', '--no-fund', '--no-progress'],
    project,
  )
  for (const script of ['setup:electron', 'build:cpu-native', 'package:desktop'])
    run('npm', ['run', script], project)
  return join(project, 'dist', dist, 'Irodori.app')
}

function checkPackage(app: string, version: string) {
  const module = join(app, 'Contents/Resources/app')
  const pkg = JSON.parse(readFileSync(join(module, 'package.json'), 'utf8'))
  assert.equal(pkg.version, version)
  assert.equal(pkg.main, 'out/main/index.js')
  assert.ok(existsSync(join(app, 'Contents/MacOS/Irodori')))
  return module
}

function prepare(root: string) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const history = desktopHistory(readFileSync('CHANGELOG.md', 'utf8'), version)
  const changes = desktopChanges(history, legacy, version)
  const key = generateKeyPairSync('ed25519')
  const der = join(root, 'test.der')
  const config = join(root, 'test.json')
  const wrapped = join(root, 'wrapped')
  const site = join(root, 'pages')
  const feed = join(root, 'desktop-v1.signed')
  const inventory = join(wrapped, 'inventory.json')
  const build = join(root, 'build')
  const cli = (...args: string[]) =>
    execFileSync(process.execPath, [`${tools}/desktop-feed.ts`, ...args], {
      encoding: 'utf8',
      input:
        args[0] === 'sign' ? key.privateKey.export({ type: 'pkcs8', format: 'pem' }) : undefined,
    })
  writeFileSync(der, key.publicKey.export({ type: 'spki', format: 'der' }), { flag: 'wx' })
  cli('config', '7', der, config)
  console.log('Building a manual candidate with a disposable discovery pin…')
  execFileSync('npm', ['run', 'package:desktop', '--', '--mac-candidate', build], {
    env: { ...process.env, npm_config_offline: 'true', IRODORI_DESKTOP_UPDATE_CONFIG: config },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  execFileSync(
    'python3.12',
    ['-B', `${tools}/package-macos.py`, join(build, dist), cache, wrapped],
    {
      stdio: 'inherit',
    },
  )
  const app = join(wrapped, 'unpacked/Irodori.app')
  const module = checkPackage(app, version)
  const main = readFileSync(join(module, 'out/main/index.js'), 'utf8')
  assert.ok(main.includes(key.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')))
  const floor = execFileSync(
    '/usr/bin/plutil',
    ['-extract', 'LSMinimumSystemVersion', 'raw', '-o', '-', join(app, 'Contents/Info.plist')],
    { encoding: 'utf8' },
  ).trim()
  const filename = basename(desktopAsset(version, 'darwin').url)
  const checksum = readFileSync(join(wrapped, `${filename}.sha256`), 'utf8')
  const sha256 = checksum.slice(0, 64)
  assert.equal(checksum, `${sha256}  ${filename}\n`)
  // Synthetic inventory for this run, not an assertion of public qualification.
  const archive = {
    version,
    platform: 'darwin',
    upgradeFrom: legacy,
    requirements: { minimumMacOS: floor },
    sha256,
  }
  writeFileSync(inventory, JSON.stringify({ revision: 7, qualified: [archive] }), { flag: 'wx' })
  cli('sign', inventory, der, feed)
  cli('stage-pages', feed, config, wrapped, site)
  const staged = join(site, 'updates/desktop-v1.signed')
  assert.ok(readFileSync(staged).equals(readFileSync(feed)))
  const verified: DesktopFeed = JSON.parse(cli('verify', staged, config, wrapped))
  assert.deepEqual(verified.history, history)
  assert.deepEqual(JSON.parse(readFileSync(join(module, highlightsFile), 'utf8')), {
    schema: 1,
    notice: verified.notice,
    history,
  })
  rmSync(build, { recursive: true })
  console.log('Building the unmodified legacy editor…')
  checkPackage(buildLegacy(root), legacy)
  console.log(
    JSON.stringify({
      legacy,
      version,
      floor,
      sha256,
      size: verified.builds[0].size,
      warnings: changes.filter((change) => change.migrationWarning).map((change) => change.version),
    }),
  )
  console.log(`Rehearsal only. No app launched. Never publish these files: ${root}`)
  console.log(`IRODORI_PACKAGED_EXECUTABLE=${join(app, 'Contents/MacOS/Irodori')}`)
}

assert.ok(process.platform === 'darwin' && process.arch === 'arm64' && process.getuid!() !== 0)
assert.equal(process.argv.length, 2, 'Usage: node scripts/release/mac-rehearsal.ts')
assert.equal(process.env.IRODORI_DESKTOP_UPDATE_CONFIG, undefined)
assert.equal(realpathSync(cache), cache)
assert.ok(!existsSync('artifacts/verification/.invocation-lock'), 'Finish verification first.')
const space = statfsSync(cache)
assert.ok(space.bavail * space.bsize >= 14 * 1024 ** 3, 'Need 14 GiB free.')
const root = mkdtempSync(resolve('artifacts/mac-rehearsal-'))
try {
  prepare(root)
} catch (error) {
  rmSync(root, { recursive: true })
  throw error
}
