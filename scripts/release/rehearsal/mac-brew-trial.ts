// Build only. No profile, tap, cask installation, launch or publication here.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { build } from 'esbuild'
import {
  desktopAsset,
  highlightsFile,
  verifyDesktopArchive,
  verifyDesktopFeed,
  type DesktopBuild,
  type DesktopFeed,
} from '../../../src/main/desktop-updates/discovery/releases.ts'
import {
  trialBaseVersion,
  trialVersions,
} from '../../../src/main/desktop-updates/homebrew/layout.ts'
import { catalogLifetime } from '../../../src/main/desktop-updates/setup/proof.ts'
import {
  brewFeedName,
  desktopUpdateSource,
} from '../../../src/main/desktop-updates/discovery/source.ts'
import { legacySkyModelNotice, skyModelCredit } from '../../../src/shared/sky-model-license.ts'
import { trialHistory } from '../desktop-highlights.ts'
import { catalog, hashedInputs, rubyDigest } from './mac-brew-trial-inputs.ts'

const tools = 'scripts/release'
const cache = resolve('artifacts/desktop-distribution-inputs')
const run = (cmd: string, args: string[], input?: string | Buffer) =>
  execFileSync(cmd, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] }).trim()
const key = () => generateKeyPairSync('ed25519')
const der = (k: KeyObject) => k.export({ type: 'spki', format: 'der' }) as Buffer
const pem = (k: KeyObject) => k.export({ type: 'pkcs8', format: 'pem' })

function runtime(inputs: string) {
  const download = (name: string, url: string, ...args: string[]) =>
    run('/usr/bin/curl', [
      '-q',
      '-fsSL',
      '--proto',
      '=https',
      '--proto-redir',
      '=https',
      '--max-time',
      '90',
      '--max-redirs',
      '3',
      '--max-filesize',
      '40000000',
      '-o',
      join(inputs, name),
      ...args,
      url,
    ])
  download(catalog, `https://formulae.brew.sh/api/internal/${catalog}`, '--compressed')
  // Homebrew's documented anonymous public bottle request, no credentials.
  download(
    'ruby.tar.gz',
    `https://ghcr.io/v2/homebrew/core/portable-ruby/blobs/sha256:${rubyDigest}`,
    '-H',
    'Authorization: Bearer QQ==',
  )
  assert.equal(
    createHash('sha256')
      .update(readFileSync(join(inputs, 'ruby.tar.gz')))
      .digest('hex'),
    rubyDigest,
  )
}

async function prepare(work: string, home: string) {
  const inputs = join(home, 'inputs')
  const supervisor = join(work, 'supervisor')
  const trust = join(work, 'trust')
  mkdirSync(home, { mode: 0o700 })
  for (const dir of [
    inputs,
    trust,
    join(home, 'Photos'),
    join(home, 'Library/Application Support'),
  ])
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  for (const file of ['photos/alpine-lake.jpg', 'sony-zv1.ARW', 'photos/CREDITS.md', 'README.md']) {
    const source = join('tests/fixtures', file)
    assert.equal(run('git', ['hash-object', source]), run('git', ['rev-parse', `HEAD:${source}`]))
    copyFileSync(source, join(home, file.endsWith('.md') ? 'inputs' : 'Photos', basename(file)))
  }
  runtime(inputs)
  const inventory = join(home, 'mac-brew-inventory.py')
  copyFileSync(`${tools}/mac-brew-inventory.py`, inventory)
  // Compile all four release entry points for the isolated identity.
  // The unbundled release tools must continue to reject all trial versions.
  const publisher = join(work, 'mac-brew-distribution.mjs')
  const packager = join(work, 'mac-brew-setup-package.mjs')
  copyFileSync(`${tools}/mac-brew-inventory.py`, join(work, 'mac-brew-inventory.py'))
  await build({
    entryPoints: ['distribution', 'setup-package', 'enrollment', 'upgrade'].map(
      (name) => `${tools}/mac-brew-${name}.ts`,
    ),
    outdir: work,
    outExtension: { '.js': '.mjs' },
    define: { __IRODORI_BREW_TRIAL__: 'true' },
    // The isolated publisher only receives disposable keys on stdin.
    external: ['esbuild', './mac-release-vault.ts'],
    platform: 'node',
    bundle: true,
    format: 'esm',
    target: 'node24',
  })
  const hashes: Record<string, string> = {}
  for (const name of hashedInputs)
    hashes[name] = createHash('sha256')
      .update(readFileSync(join(home, name)))
      .digest('hex')
  const discovery = key()
  const enrollment = key()
  const config = join(trust, 'desktop.json')
  const pin = join(trust, 'enrollment.der')
  const pins = join(supervisor, 'pins.json')
  const publicConfig = {
    minimumRevision: 1,
    installation: 'manual' as const,
    publicKeys: [der(discovery.publicKey).toString('base64')],
  }
  const { keys } = desktopUpdateSource(publicConfig)
  writeFileSync(config, JSON.stringify(publicConfig), { flag: 'wx' })
  writeFileSync(pin, der(enrollment.publicKey), { flag: 'wx' })
  run(process.execPath, [`${tools}/mac-brew-supervisor.ts`, config, pin, supervisor, '--trial'])
  const policy = JSON.parse(readFileSync(pins, 'utf8'))
  assert.equal(policy.trial, true)
  copyFileSync(pins, join(trust, 'pins.json'))
  const changelog = readFileSync('CHANGELOG.md', 'utf8')
  const env = {
    ...process.env,
    IRODORI_DESKTOP_UPDATE_CONFIG: config,
    IRODORI_HOMEBREW_PUBLIC_KEY: pin,
    IRODORI_PRIVATE_BREW_SUPERVISOR: pins,
    npm_config_offline: 'true',
    CARGO_NET_OFFLINE: 'true',
  }
  for (const [index, version] of trialVersions.entries()) {
    console.log(`Building private editor ${version}…`)
    const buildRoot = join(work, `build-${version}`)
    const dist = join(buildRoot, 'Irodori-darwin-arm64')
    const wrapped = join(work, `wrapped-${version}`)
    // Let the normal packager stage the version, identity and cumulative
    // highlights before signing. Never modify a sealed app or the checkout.
    execFileSync('npm', ['run', 'package:desktop', '--', '--mac-candidate', buildRoot], {
      env: { ...env, IRODORI_PRIVATE_BREW_TRIAL_VERSION: version },
      stdio: ['ignore', 'ignore', 'inherit'],
    })
    const reject = spawnSync(
      'python3.12',
      ['-B', `${tools}/package-macos.py`, dist, cache, join(work, 'public')],
      { encoding: 'utf8' },
    )
    assert.equal(reject.status, 1)
    assert.match(reject.stderr, /Expected the matching Irodori package/)
    assert(!existsSync(join(work, 'public')))
    run('python3.12', [
      '-B',
      join(import.meta.dirname, 'mac-brew-trial-package.py'),
      dist,
      cache,
      wrapped,
      version,
      pins,
      config,
    ])
    const app = join(wrapped, 'unpacked/Irodori.app')
    const module = join(app, 'Contents/Resources/app')
    const history = trialHistory(changelog, version)
    assert.deepEqual(JSON.parse(readFileSync(join(module, highlightsFile), 'utf8')), {
      schema: 1,
      notice: skyModelCredit,
      history,
    })
    const main = readFileSync(join(module, 'out/main/index.js'), 'utf8')
    for (const value of [
      'IrodoriTrial',
      brewFeedName,
      policy.key,
      ...Object.values(policy.hashes),
      ...publicConfig.publicKeys,
    ])
      assert(main.includes(value), `Missing compiled trial input: ${value}`)
    assert.equal(run(join(module, 'out/main/heic/irodori-heic'), ['probe']), 'heic-system-v1')
    assert.equal(
      JSON.parse(
        run(join(module, 'out/main/native-cpu-render/darwin-arm64/irodori-cpu-render'), [
          '--capabilities',
        ]),
      ).version,
      'native-cpu-capabilities-v1',
    )
    const display = spawnSync('/usr/bin/codesign', ['-d', '--verbose=3', '--arch', 'arm64', app], {
      encoding: 'utf8',
    })
    assert.equal(display.status, 0)
    const cdhash = /^CDHash=([a-f0-9]{40})$/m.exec(display.stderr)?.[1]
    assert(cdhash)
    hashes[version] = run('/usr/bin/python3', ['-IB', inventory, app])
    const asset = desktopAsset(version, 'darwin')
    const name = basename(asset.url)
    const archive = join(wrapped, name)
    chmodSync(archive, 0o600)
    const sha256 = readFileSync(join(wrapped, `${name}.sha256`), 'utf8').slice(0, 64)
    const source = trialVersions[index - 1]
    const release: DesktopBuild = {
      ...asset,
      version,
      platform: 'darwin',
      installation: 'manual',
      requirements: { minimumMacOS: '26.0' },
      size: statSync(archive).size,
      sha256,
      upgradeFrom: source ?? trialBaseVersion,
    }
    await verifyDesktopArchive(archive, release)
    const tap = join(inputs, version)
    run(
      process.execPath,
      [join(work, 'mac-brew-enrollment.mjs'), config, pin, version, sha256, cdhash, tap],
      pem(enrollment.privateKey),
    )
    const issuedAt = Date.now()
    const feed: DesktopFeed = {
      schema: 'irodori-desktop-v1',
      revision: index + 1,
      issuedAt,
      expiresAt: issuedAt + 7 * 86400_000,
      notice: legacySkyModelNotice,
      history,
      builds: [release],
    }
    const payload = Buffer.from(JSON.stringify(feed))
    const bytes = Buffer.concat([sign(null, payload, discovery.privateKey), payload])
    verifyDesktopFeed(bytes, keys, feed.revision)
    const path = join(wrapped, 'desktop-v1.signed')
    writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 })
    if (source) {
      const prior = `Identities/${source}.signed`
      copyFileSync(join(inputs, source, prior), join(tap, prior))
      mkdirSync(join(tap, 'Upgrades'))
      run(
        process.execPath,
        [
          join(work, 'mac-brew-upgrade.mjs'),
          config,
          pin,
          path,
          tap,
          wrapped,
          source,
          version,
          join(tap, 'Upgrades', `${source}-${version}.sig`),
        ],
        pem(enrollment.privateKey),
      )
    }
    cpSync(tap, join(wrapped, 'tap'), { recursive: true })
    cpSync(supervisor, join(wrapped, 'kit'), { recursive: true })
    chmodSync(join(wrapped, 'kit'), 0o700)
    const stage = join(work, `stage-${version}`)
    const publish = (action: string, args: string[], input?: string | Buffer) =>
      run(process.execPath, [publisher, action, trust, wrapped, version, ...args], input)
    const report = publish('review', [])
    const hash = /^Review SHA-256: ([a-f0-9]{64})$/m.exec(report)?.[1]
    assert(hash)
    const record = JSON.parse(report.split('\nReview SHA-256:')[0])
    assert.equal(record.version, version)
    assert.equal(record.sha256, sha256)
    assert.equal(record.cdhash, cdhash)
    assert.equal(record.inventory, hashes[version])
    assert.deepEqual(record.supervisor, policy)
    assert.deepEqual(record.config, publicConfig)
    assert.equal(record.discovery.digest, createHash('sha256').update(bytes).digest('hex'))
    publish('sign', [hash], pem(enrollment.privateKey))
    publish('stage', [stage])
    console.log(publish('verify', [stage]))
    if (!source) {
      copyFileSync(join(inputs, catalog), join(wrapped, catalog))
      renameSync(join(inputs, 'ruby.tar.gz'), join(wrapped, 'ruby.tar.gz'))
      const { metadata } = JSON.parse(
        JSON.parse(readFileSync(join(inputs, catalog), 'utf8')).payload,
      )
      console.log(
        `Setup catalog expires ${new Date(metadata.generated_at * 1000 + catalogLifetime).toISOString()}`,
      )
      const setup = join(work, 'setup')
      console.log(run(process.execPath, [packager, trust, wrapped, version, stage, hash, setup]))
      renameSync(join(setup, 'unpacked/Irodori Setup.app'), join(home, 'Irodori Setup.app'))
      hashes['brew.pack'] = createHash('sha256')
        .update(
          readFileSync(join(home, 'Irodori Setup.app/Contents/Resources/media/runtime/brew.pack')),
        )
        .digest('hex')
      rmSync(setup, { recursive: true })
    } else {
      const pages = join(stage, 'pages/updates')
      copyFileSync(join(pages, 'desktop-v1.signed'), join(inputs, `${version}.signed`))
      copyFileSync(join(pages, brewFeedName), join(inputs, `${version}.json`))
      renameSync(archive, join(inputs, name))
    }
    console.log(`Revision ${feed.revision} expires ${new Date(feed.expiresAt).toISOString()}`)
    console.log(JSON.stringify({ version, size: release.size, sha256, cdhash }))
    rmSync(stage, { recursive: true })
    rmSync(buildRoot, { recursive: true })
    rmSync(wrapped, { recursive: true })
  }
  await build({
    entryPoints: [join(import.meta.dirname, 'mac-brew-trial-operator.ts')],
    outfile: join(home, 'operator.mjs'),
    define: {
      __IRODORI_BREW_TRIAL__: 'true',
      __TRIAL_PINS__: JSON.stringify(policy),
      __TRIAL_CONFIG__: JSON.stringify(publicConfig),
      __TRIAL_HASHES__: JSON.stringify(hashes),
    },
    platform: 'node',
    bundle: true,
    format: 'esm',
    target: 'node24',
  })
  const node = join(home, 'Irodori Setup.app/Contents/Resources/node')
  console.log(run(node, [join(home, 'operator.mjs'), 'check']))
  for (const file of [
    publisher,
    packager,
    join(work, 'mac-brew-enrollment.mjs'),
    join(work, 'mac-brew-upgrade.mjs'),
    join(work, 'mac-brew-inventory.py'),
  ])
    rmSync(file)
  for (const dir of [supervisor, trust]) rmSync(dir, { recursive: true })
}

assert(process.platform === 'darwin' && process.arch === 'arm64' && process.getuid!() > 0)
assert.equal(process.argv.length, 2, 'Usage: node scripts/release/rehearsal/mac-brew-trial.ts')
assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).version, trialBaseVersion)
assert(!existsSync('artifacts/verification/.invocation-lock'))
const space = statfsSync(cache)
assert(space.bavail * space.bsize >= 12 * 1024 ** 3, 'Need 12 GiB free.')
const work = mkdtempSync(resolve('artifacts/brew-trial-'))
const home = join(work, 'IrodoriTrial')
const archive = join(work, 'IrodoriTrial.tar')
console.log(`Trial staging: ${work}`)
try {
  await prepare(work, home)
  run('/usr/bin/tar', ['--no-mac-metadata', '-cf', archive, '-C', work, 'IrodoriTrial'])
  chmodSync(archive, 0o600)
  console.log(run('/usr/bin/shasum', ['-a', '256', archive]))
  rmSync(home, { recursive: true })
  for (const version of trialVersions) rmSync(join(work, `wrapped-${version}.md`))
  console.log('Private handoff only. No editor launched or installed. Never publish this archive.')
} catch (error) {
  rmSync(work, { recursive: true })
  throw error
}
