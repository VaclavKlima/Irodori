import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import {
  history,
  prepareDistribution,
  prior,
  target,
  version,
} from './desktop-update-distribution.helpers'
import { desktopUpdateBuild } from '../scripts/release/desktop-update-build'
import { existingVersion, inspectFirstInstall } from '../scripts/release/mac-brew-first-install'
import { publishedManagedReminder } from '../scripts/release/mac-brew-published'
import { inventory } from '../scripts/release/mac-brew-review'
import { requestSetupApproval, setupCatalog } from '../scripts/release/mac-brew-setup'
import { brewFeedName, desktopFeedEndpoint } from '../src/main/desktop-updates/discovery/source'
import { manualBrewCandidate } from '../src/main/desktop-updates/homebrew/enrollment'
import { brewFeed, verifyBrewRefresh } from '../src/main/desktop-updates/homebrew/feed'
import { managedBrewPrefix, trialVersions } from '../src/main/desktop-updates/homebrew/layout'
import {
  brewIdentity,
  eligibleBrewVersion,
  supervisorFiles,
  tapDirectory,
} from '../src/main/desktop-updates/homebrew/proof'
import { verifyBrewRuntime } from '../src/main/desktop-updates/homebrew/runtime'
import { brewRuntimePins, rubyVersion } from '../src/main/desktop-updates/homebrew/runtime-pins'
import { verifySetupDownload } from '../src/main/desktop-updates/setup/verify'
import {
  catalogLifetime,
  readSetupTrust,
  setupArchiveName,
  setupPayload,
} from '../src/main/desktop-updates/setup/proof'
import { skyModelCredit } from '../src/shared/sky-model-license'
import { DesktopUpdateStore } from '../src/main/desktop-updates/store'
import { DesktopUpdates } from '../src/main/desktop-updates/coordinator'
import { der, dir, key, privateKey, seal } from './desktop-update-brew.helpers'
import { config, feed, signed } from './desktop-updates.helpers'

const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex')
let root: string
test.beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'irodori-dist-'))
})
test.afterEach(() => rmSync(root, { force: true, recursive: true }))

test('real enrollment excludes the manual releases and the offline trial channel', () => {
  for (const v of ['0.3.11', '0.3.13', '0.3.14', '0.3.15', '0.3.16', ...trialVersions])
    expect(eligibleBrewVersion(v)).toBe(false)
  expect(eligibleBrewVersion(version)).toBe(true)
})

test('setup requires a complete response for the current review, with every warning visible', async () => {
  const home = join(root, 'home')
  dir(join(home, 'Library/Application Support'))
  const listing = { ...feed(), builds: [target], history }
  const plan = await inspectFirstInstall(
    home,
    '27.0',
    listing,
    target,
    sha(signed(listing)),
    '0.3.8',
  )
  const request = () => {
    const input = new PassThrough()
    const output = new PassThrough()
    const approved = requestSetupApproval(plan, input, output)
    const prompt = JSON.parse(output.read().toString())
    expect(prompt).toMatchObject({
      version,
      current: '0.3.8',
      cask: plan.cask,
      runtime: {
        prefix: join(home, '.irodori-updates/homebrew'),
        brewVersion: brewRuntimePins.brewVersion,
        rubyVersion,
      },
      destination: plan.destination,
      notice: skyModelCredit,
      warnings: plan.changes.flatMap((note) =>
        note.migrationWarning ? [note.migrationWarning] : [],
      ),
    })
    expect(prompt.warnings).toHaveLength(1)
    return { input, approved, answer: `install ${prompt.challenge}` }
  }
  const first = request()
  first.input.end()
  expect(await first.approved).toBe(false)
  for (const value of ['install\n', 'cancel\n', first.answer + '\n']) {
    const { input, approved } = request()
    input.end(value)
    expect(await approved).toBe(false)
  }
  const partial = request()
  partial.input.end(partial.answer)
  expect(await partial.approved).toBe(false)
  const current = request()
  current.input.write(current.answer)
  current.input.end('\n')
  expect(await current.approved).toBe(true)
  expect(readdirSync(join(home, 'Library/Application Support'))).toEqual([])
  expect(readdirSync(home)).toEqual(['Library'])
  await expect(setupCatalog(root, Buffer.alloc(0), '28.0')).rejects.toThrow(/no reviewed/)
})

test('the manual path cannot bypass a supervisor or an interrupted transaction', async () => {
  const profile = join(root, 'Library/Application Support/Irodori')
  const exe = join(root, 'Applications/Irodori.app/Contents/MacOS/Irodori')
  dir(profile)
  dir(dirname(exe))
  writeFileSync(exe, 'not executable')
  expect(await manualBrewCandidate(root, exe, profile)).toBe(true)
  expect(await manualBrewCandidate(root, exe, root)).toBe(false)
  expect(
    await manualBrewCandidate(
      root,
      join(root, 'Applications/Irodori (Homebrew)/Irodori.app/Contents/MacOS/Irodori'),
      profile,
    ),
  ).toBe(false)
  for (const name of [
    'homebrew-enrollment.json',
    'homebrew-install.lock',
    'homebrew-supervisor',
    'homebrew-cache',
  ]) {
    symlinkSync('missing', join(profile, name))
    expect(await manualBrewCandidate(root, exe, profile)).toBe(false)
    unlinkSync(join(profile, name))
  }
  unlinkSync(exe)
  symlinkSync(process.execPath, exe)
  expect(await manualBrewCandidate(root, exe, profile)).toBe(false)
})

test('first-install planning is read-only and respects version, OS, migration, collisions and saved trust', async () => {
  const home = join(root, 'home')
  const prefix = managedBrewPrefix(home)
  const profile = join(home, 'Library/Application Support/Irodori')
  dir(dirname(profile))
  const listing = { ...feed(), builds: [target], history }
  const digest = sha(signed(listing))
  const inspect = (current = '0.3.14', os = '26.0') =>
    inspectFirstInstall(home, os, listing, target, digest, current)
  expect(await existingVersion(home)).toBe('new')
  const plan = await inspect('new')
  expect(plan.cask).toBe('irodoriapp/irodori/irodori')
  expect(plan.tap).toBe(join(prefix, tapDirectory))
  expect(plan.runtime.prefix).toBe(prefix)
  expect(existsSync(dirname(prefix))).toBe(false)
  dir(dirname(prefix))
  await expect(inspect('new')).rejects.toThrow(/Occupied/)
  expect(readdirSync(dirname(prefix))).toEqual([])
  rmSync(dirname(prefix), { recursive: true })
  expect(plan.destination).toBe(join(home, 'Applications/Irodori (Homebrew)/Irodori.app'))
  expect(plan.changes).toEqual([])
  expect((await inspect('0.3.8')).changes.filter((entry) => entry.migrationWarning)).toHaveLength(1)
  await expect(inspect('0.3.14', '25.9')).rejects.toThrow()
  await expect(inspect(version)).rejects.toThrow(/forward/)
  await expect(inspect('0.2.0')).rejects.toThrow(/forward/)
  expect(existsSync(profile)).toBe(false)
  dir(profile)
  await expect(existingVersion(home)).rejects.toThrow(/Cannot identify/)
  await expect(inspect('new')).rejects.toThrow(/existing installation/)
  for (const path of [
    dirname(prefix),
    dirname(plan.destination),
    plan.supervisor,
    join(profile, 'SingletonLock'),
    join(profile, 'homebrew-install.lock'),
  ]) {
    dir(dirname(path))
    symlinkSync('missing', path)
    await expect(inspect()).rejects.toThrow(/Occupied/)
    unlinkSync(path)
  }
  const store = new DesktopUpdateStore(profile)
  await store.save({ lastLaunch: '0.3.8' })
  expect(await existingVersion(home)).toBe('0.3.8')
  expect((await inspect('0.3.14')).changes[0].migrationWarning).toContain('Before upgrading')
  const narrow = { ...target, upgradeFrom: '0.3.14' }
  await expect(
    inspectFirstInstall(home, '27.0', { ...listing, builds: [narrow] }, narrow, digest, '0.3.14'),
  ).rejects.toThrow(/forward/)
  await store.save({
    lastLaunch: '0.3.14',
    automatic: false,
    trusted: { revision: listing.revision, digest, expiresAt: listing.expiresAt },
  })
  const original = readFileSync(join(profile, 'desktop-updates.json'))
  expect((await inspect()).current).toBe('0.3.14')
  await expect(inspect('0.3.13')).rejects.toThrow(/Newer profile/)
  await expect(
    inspectFirstInstall(home, '27.0', listing, target, 'ff'.repeat(32), '0.3.14'),
  ).rejects.toThrow(/changed revision/)
  expect(readdirSync(profile)).toEqual(['desktop-updates.json'])
  expect(readFileSync(join(profile, 'desktop-updates.json'))).toEqual(original)
})

test.describe('offline Apple Silicon distribution', () => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon only.')

  test('only shared and isolated trial builds may embed a supervisor, always with discovery', async () => {
    const desktop = join(root, 'desktop.json')
    const enrollment = join(root, 'enrollment.der')
    const supervisor = join(root, 'pins.json')
    writeFileSync(desktop, JSON.stringify(config))
    writeFileSync(enrollment, der)
    writeFileSync(
      join(root, 'setup.der'),
      generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }),
    )
    const hashes = Object.fromEntries(supervisorFiles.map((name) => [name, 'ab'.repeat(32)]))
    writeFileSync(supervisor, JSON.stringify({ key, hashes }))
    const manual = { IRODORI_DESKTOP_UPDATE_CONFIG: desktop }
    const bridge = { IRODORI_PRIVATE_SETUP_BRIDGE: root }
    const pins = {
      ...manual,
      IRODORI_HOMEBREW_PUBLIC_KEY: enrollment,
      IRODORI_PRIVATE_BREW_SUPERVISOR: supervisor,
    }
    const shared = { ...pins, IRODORI_PRIVATE_BREW_SHARED: '1' }
    const trial = { ...pins, IRODORI_PRIVATE_BREW_TRIAL_VERSION: trialVersions[0] }
    expect(await desktopUpdateBuild({})).toEqual({
      config: null,
      admission: null,
      setupTrust: null,
    })
    expect(await desktopUpdateBuild(manual)).toEqual({ config, admission: null, setupTrust: null })
    expect(await desktopUpdateBuild(bridge)).toMatchObject({
      config: null,
      admission: null,
      setupTrust: { enrollment: key },
    })
    const admission = { protocol: 1, discovery: config, key, hashes }
    expect((await desktopUpdateBuild(shared)).admission).toEqual(admission)
    for (const env of [
      pins,
      trial,
      { ...manual, ...bridge },
      { ...manual, IRODORI_HOMEBREW_PUBLIC_KEY: enrollment },
    ])
      await expect(desktopUpdateBuild(env)).rejects.toThrow()
    writeFileSync(supervisor, JSON.stringify({ key, hashes, trial: true }))
    expect((await desktopUpdateBuild(trial)).admission).toEqual({ ...admission, trial: true })
    for (const env of [pins, shared, { ...trial, IRODORI_PRIVATE_BREW_SHARED: '1' }])
      await expect(desktopUpdateBuild(env)).rejects.toThrow()
  })

  test('runtime inventory counts the entire tree across directories and rejects overflow', () => {
    const prefix = join(root, 'prefix')
    const library = join(prefix, 'Library/Homebrew')
    dir(join(prefix, 'bin'))
    writeFileSync(join(prefix, 'bin/brew'), '')
    // The wrapper, Homebrew and its two subdirectories also count toward the limit.
    for (const name of ['lib', 'vendor']) {
      const path = join(library, name)
      dir(path)
      for (let i = 0; i < 4094; i++) writeFileSync(join(path, String(i).padStart(4, '0')), '')
    }
    const measure = () => inventory(prefix, '--runtime', rubyVersion)
    const full = measure()
    expect(full).toMatch(/^8192:[a-f0-9]{64}$/)
    // The last file in sorted order must still contribute to the digest.
    writeFileSync(join(library, 'vendor/4093'), 'changed')
    expect(measure()).not.toBe(full)
    writeFileSync(join(library, 'vendor/extra'), '')
    expect(measure).toThrow(/Oversized Homebrew runtime\./)
  })

  test('runtime inventory covers ignored libraries, link targets and modes without executing brew', async () => {
    const prefix = join(root, 'prefix')
    const library = join(prefix, 'Library/Homebrew')
    const vendor = join(library, 'vendor/portable-ruby')
    const ruby = join(vendor, rubyVersion)
    const wrapper = join(prefix, 'bin/brew')
    const script = join(library, 'brew.sh')
    const gem = join(ruby, 'lib/gem.rb')
    const current = join(vendor, 'current')
    for (const path of [dirname(wrapper), dirname(gem), join(ruby, 'bin')]) dir(path)
    writeFileSync(wrapper, '#!/bin/sh\nexit 1\n', { mode: 0o700 })
    writeFileSync(script, 'original')
    writeFileSync(gem, 'original')
    writeFileSync(join(ruby, 'bin/ruby'), 'inert', { mode: 0o700 })
    symlinkSync(rubyVersion, current)
    const measure = () => inventory(prefix, '--runtime', rubyVersion)
    const original = measure()
    // Older unselected bottles and unrelated packages are not runtime inputs.
    dir(join(vendor, '3.4.5'))
    writeFileSync(join(prefix, 'bin/unrelated'), 'untouched')
    expect(measure()).toBe(original)
    for (const file of [script, gem]) {
      writeFileSync(file, 'modified')
      expect(measure()).not.toBe(original)
      writeFileSync(file, 'original')
    }
    chmodSync(script, 0o700)
    expect(measure()).not.toBe(original)
    chmodSync(script, 0o600)
    const extra = join(ruby, 'lib/extra.rb')
    writeFileSync(extra, '')
    expect(measure()).not.toBe(original)
    unlinkSync(extra)
    linkSync(gem, extra)
    expect(measure).toThrow(/Unsupported Homebrew runtime entry/)
    unlinkSync(extra)
    chmodSync(gem, 0o666)
    expect(measure).toThrow(/Unsafe Homebrew runtime/)
    chmodSync(gem, 0o600)
    unlinkSync(current)
    symlinkSync('3.4.5', current)
    expect(measure).toThrow(/Unexpected portable Ruby selection/)
    unlinkSync(current)
    symlinkSync(rubyVersion, current)
    expect(measure()).toBe(original)
    await expect(verifyBrewRuntime(prefix, inventory)).rejects.toThrow(/Unrecognized Homebrew/)
    const tool = join(prefix, 'opt/git/bin/git')
    dir(dirname(tool))
    writeFileSync(tool, 'unreviewed')
    await expect(verifyBrewRuntime(prefix, inventory)).rejects.toThrow(/Unsupported Homebrew/)
  })

  const prepare = () => prepareDistribution(root)

  test('review → sign → stage → reverify preserves exact public bytes and refuses substitutions', () => {
    const f = prepare()
    const hash = f.review()
    expect(() => f.sign('ab'.repeat(32))).toThrow(/Review changed/)
    expect(() => f.sign(hash, generateKeyPairSync('ed25519').privateKey)).toThrow(
      /First-install proof/,
    )
    expect(existsSync(join(f.input, 'first-install.signed'))).toBe(false)
    f.sign(hash)
    expect(() => f.sign(hash)).toThrow(/EEXIST/)
    f.stage()
    expect(() => f.stage()).toThrow(/EEXIST/)
    expect(f.verify()).toContain(`Verified ${version}`)
    const proof = readFileSync(join(f.staged, 'first-install/first-install.signed'))
    expect(JSON.parse(proof.subarray(64).toString()).runtime).toEqual(brewRuntimePins)
    expect(readFileSync(join(f.staged, 'pages/updates/desktop-v1.signed'))).toEqual(
      readFileSync(f.feedPath),
    )
    expect(readdirSync(join(f.staged, 'homebrew-irodori')).sort()).toEqual([
      '.gitattributes',
      'Casks',
      'Identities',
    ])
    expect(readdirSync(join(f.staged, 'first-install/supervisor')).sort()).toEqual([
      'irodori-brew',
      'node',
      'offline.curlrc',
      'owner.lock',
      'owner.mjs',
    ])
    for (const name of [
      'homebrew-irodori/Casks/irodori.rb',
      'first-install/first-install.signed',
      'pages/index.html',
      'pages/updates/desktop-v1.signed',
      'pages/updates/homebrew-v1.json',
      'first-install/supervisor/owner.mjs',
      'first-install/supervisor/offline.curlrc',
    ]) {
      const path = join(f.staged, name)
      const original = readFileSync(path)
      const bad = Buffer.from(original)
      bad[0] ^= 1
      writeFileSync(path, bad)
      expect(f.verify).toThrow()
      writeFileSync(path, original)
    }
    writeFileSync(join(f.staged, 'homebrew-irodori/other.rb'), 'unexpected')
    expect(f.verify).toThrow(/Unexpected staging contents/)
  })

  test('only the exact authenticated Pages pair permits a managed renewal reminder', async () => {
    const f = prepare()
    f.listing.expiresAt += 86400_000
    const desktop = signed(f.listing)
    writeFileSync(f.feedPath, desktop)
    f.sign(f.review())
    f.stage()
    const path = join(f.staged, 'pages/updates', brewFeedName)
    const refresh = readFileSync(path)
    const endpoint = new URL(brewFeedName, desktopFeedEndpoint).href
    const requests: string[] = []
    const verify = (served: Buffer, companion: Buffer, expected = desktop) =>
      publishedManagedReminder(
        expected,
        config,
        f.input,
        f.trust,
        f.staged,
        async (url, options) => {
          expect(options).toMatchObject({
            redirect: 'error',
            credentials: 'omit',
            cache: 'no-store',
          })
          requests.push(String(url))
          return new Response(new Uint8Array(url === endpoint ? companion : served))
        },
      )
    expect(await verify(desktop, refresh)).toMatchObject({
      digest: sha(desktop),
      revision: f.listing.revision,
    })
    expect(requests.sort()).toEqual([desktopFeedEndpoint, endpoint].sort())
    const next = signed({ ...f.listing, revision: f.listing.revision + 1 })
    const changed = Buffer.concat([refresh, Buffer.from('\n')])
    await expect(verify(next, refresh)).rejects.toThrow(/approved feed/)
    await expect(verify(desktop, changed)).rejects.toThrow(/approved Homebrew feed/)
    requests.length = 0
    await expect(verify(next, refresh, next)).rejects.toThrow(/staged release differs/)
    writeFileSync(path, changed)
    await expect(verify(desktop, changed)).rejects.toThrow(/Changed Homebrew refresh/)
    expect(requests).toEqual([])
  })

  test('Setup signature binds the final archive to an independent, current release review', () => {
    const f = prepare()
    const review = f.review()
    const setup = generateKeyPairSync('ed25519')
    const pin = join(f.trust, 'setup.der')
    const publicKey = setup.publicKey.export({ type: 'spki', format: 'der' })
    const directory = join(root, 'download')
    dir(directory)
    const archive = join(directory, setupArchiveName(version))
    const proof = archive + '.signed'
    const macOS = execFileSync('/usr/bin/sw_vers', ['-productVersion'], { encoding: 'utf8' }).split(
      '.',
    )[0]
    // The verifier treats the bytes as opaque; it must not unpack or run them.
    const data = Buffer.from('inert setup archive')
    writeFileSync(archive, data)
    const record = {
      version,
      macOS,
      review,
      revision: f.listing.revision,
      issuedAt: f.listing.issuedAt,
      expiresAt: f.listing.issuedAt + catalogLifetime,
      size: data.length,
      sha256: sha(data),
    }
    const payload = setupPayload(record)
    writeFileSync(archive + '.review', payload)
    const args = [f.trust, directory, version, review]
    const issue = (approval = sha(payload), signer = setup.privateKey) =>
      f.cli('mac-brew-setup-signature', ['sign', ...args, approval], signer)
    const verify = (params = args) => f.cli('mac-brew-setup-signature', ['verify', ...params])
    for (const reused of [der, Buffer.from(config.publicKeys[0], 'base64')]) {
      writeFileSync(pin, reused)
      expect(() => issue()).toThrow(/separate Setup key/)
    }
    writeFileSync(pin, publicKey)
    expect(() => issue('ab'.repeat(32))).toThrow(/Setup review changed/)
    expect(() => issue(sha(payload), privateKey)).toThrow(/Wrong Setup signer/)
    expect(existsSync(proof)).toBe(false)
    expect(issue()).toContain('Signed Setup')
    expect(() => issue()).toThrow(/EEXIST/)
    unlinkSync(archive + '.review')
    expect(verify()).toContain(`Verified Setup ${version}`)
    const tap = join(root, 'setup-tap')
    const stage = (dest = tap, digest = sha(payload)) =>
      f.cli('mac-brew-setup-signature', ['stage-cask', ...args, digest, dest])
    expect(() => stage(tap, 'aa'.repeat(32))).toThrow(/Setup review changed/)
    expect(() => stage(join(f.trust, 'tap'))).toThrow(/separately/)
    expect(() => stage(join(directory, 'tap'))).toThrow(/separately/)
    expect(existsSync(tap)).toBe(false)
    expect(() => verify([directory, directory, version, review])).toThrow(/separate trust/)
    expect(() => verify([f.trust, directory, trialVersions[0], review])).toThrow(/managed release/)
    expect(() => verify([f.trust, directory, version, 'cd'.repeat(32)])).toThrow(/first-install/)
    writeFileSync(archive, Buffer.alloc(data.length))
    expect(() => verify()).toThrow(/digest mismatch/)
    expect(() => stage()).toThrow(/digest mismatch/)
    writeFileSync(archive, data)
    const original = readFileSync(proof)
    writeFileSync(proof, seal(payload))
    expect(() => verify()).toThrow(/Invalid Setup signature/)
    expect(() => stage()).toThrow(/Invalid Setup signature/)
    for (const patch of [
      { schema: 'irodori-brew-first-install-v1' },
      { extra: 'unexpected' },
      { revision: config.minimumRevision - 1 },
      { expiresAt: Date.now() - 1 },
      { expiresAt: record.expiresAt + 1 },
      { version: prior },
      { macOS: macOS === '27' ? '26' : '27' },
    ]) {
      const bad = Buffer.from(JSON.stringify({ ...JSON.parse(payload.toString()), ...patch }))
      writeFileSync(proof, Buffer.concat([sign(null, bad, setup.privateKey), bad]))
      expect(() => verify()).toThrow()
      expect(() => stage(tap, sha(bad))).toThrow()
    }
    expect(existsSync(tap)).toBe(false)
    writeFileSync(proof, original)
    expect(verify()).toContain('Verified Setup')
    const url = `https://github.com/IrodoriApp/Irodori/releases/download/setup-${version}-macos-${macOS}-${record.sha256}/${basename(archive)}`
    expect(stage()).toContain(url)
    expect(readdirSync(tap)).toEqual(['Casks'])
    expect(readdirSync(join(tap, 'Casks'))).toEqual(['irodori-setup.rb'])
    const cask = readFileSync(join(tap, 'Casks/irodori-setup.rb'), 'utf8')
    expect(cask).toContain(`url "${url}"`)
    expect(cask).toContain(original.toString('base64'))
    expect(cask).toContain(publicKey.toString('base64'))
    expect(cask).toContain(`version "${version},${record.issuedAt}"`)
    const os = macOS === '27' ? 'golden_gate' : 'tahoe'
    expect(cask).toContain(`depends_on macos: :${os}`)
    expect(cask).toContain(`depends_on maximum_macos: :${os}`)
    expect(cask).toContain('app "Irodori Setup.app"')
    expect(cask).not.toMatch(/Irodori\.app|postflight|preflight|installer |sudo|zap |system /)
    expect(() => stage()).toThrow(/EEXIST/)
    expect(readdirSync(directory).sort()).toEqual([basename(archive), basename(proof)])
  })

  function bridgeFixture() {
    const f = prepare()
    const review = f.review()
    f.sign(review)
    f.stage()
    const setup = generateKeyPairSync('ed25519')
    writeFileSync(
      join(f.trust, 'setup.der'),
      setup.publicKey.export({ type: 'spki', format: 'der' }),
    )
    const app = join(root, 'Irodori Setup.app')
    const media = join(app, 'Contents/Resources/media')
    dir(join(media, 'trust'))
    for (const name of ['desktop.json', 'enrollment.der', 'pins.json'])
      copyFileSync(join(f.trust, name), join(media, 'trust', name))
    const distribution = join(media, 'distribution')
    renameSync(f.staged, distribution)
    const folder = join(root, 'download')
    dir(folder)
    const path = join(folder, setupArchiveName(version))
    const issue = (expected = review) => {
      if (existsSync(path)) unlinkSync(path)
      execFileSync('/usr/bin/ditto', [
        '--norsrc',
        '--noextattr',
        '--noacl',
        '-ck',
        '--keepParent',
        app,
        path,
      ])
      const data = readFileSync(path)
      const payload = setupPayload({
        version,
        macOS: '27',
        review: expected,
        revision: f.listing.revision,
        issuedAt: f.listing.issuedAt,
        expiresAt: f.listing.issuedAt + catalogLifetime,
        size: data.length,
        sha256: sha(data),
      })
      writeFileSync(
        `${path}.signed`,
        Buffer.concat([sign(null, payload, setup.privateKey), payload]),
      )
    }
    issue()
    return { ...f, distribution, path, issue }
  }

  test('a manual editor verifies Setup offline, preserves opt-out and never adopts the download', async () => {
    const f = bridgeFixture()
    const trust = await readSetupTrust(f.trust)
    const appPath = join(root, 'editor')
    const profile = join(root, 'profile')
    dir(appPath)
    dir(profile)
    writeFileSync(
      join(appPath, 'release-highlights.json'),
      JSON.stringify({ schema: 1, history: history.slice(0, -1), notice: skyModelCredit }),
    )
    const stored = new DesktopUpdateStore(profile)
    await stored.save({ automatic: false, lastLaunch: prior })
    const service = new DesktopUpdates({
      version: prior,
      appPath,
      profile,
      config: null,
      changed: () => {},
      openExternal: async () => {
        throw Error('No browser expected.')
      },
    })
    const mark = '0081;6b27b7d4;;12345678-9abc-4def-8123-456789abcdef'
    execFileSync('/usr/bin/xattr', ['-w', 'com.apple.quarantine', mark, f.path])
    const original = readFileSync(f.path)
    const verify = () =>
      verifySetupDownload(f.path, trust, prior, '27.2.1', AbortSignal.timeout(5000))
    try {
      expect((await service.start()).view.status).toBe('unavailable')
      const result = await verify()
      expect(result.version).toBe(version)
      expect(result.changes).toEqual(history.slice(-1))
      const recheck = await service.acceptSetup(result)
      await recheck()
      await stored.open()
      expect(stored.current).toMatchObject({
        automatic: false,
        lastLaunch: prior,
        trusted: { revision: f.listing.revision, digest: sha(readFileSync(f.feedPath)) },
      })
      expect(service.managed).toBe(false)
      expect(readdirSync(profile)).toEqual(['desktop-updates.json'])
      expect(readFileSync(f.path)).toEqual(original)
      expect(readdirSync(dirname(f.path)).sort()).toEqual([
        basename(f.path),
        basename(f.path) + '.signed',
      ])
      expect(
        execFileSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', f.path], {
          encoding: 'utf8',
        }).trim(),
      ).toBe(mark)
      for (const patch of [{ revision: f.listing.revision - 1 }, { digest: 'cd'.repeat(32) }]) {
        await expect(
          service.acceptSetup({ ...result, discovery: { ...result.discovery, ...patch } }),
        ).rejects.toThrow(/superseded/)
      }
      await stored.save({ lastLaunch: version })
      await expect(recheck()).rejects.toThrow(/settings changed/)
      await expect(service.acceptSetup(result)).rejects.toThrow(/settings changed/)
      renameSync(f.path, f.path + '.held')
      writeFileSync(f.path, original)
      await expect(result.check()).rejects.toThrow(/changed/)
      const replacement = await verify()
      unlinkSync(f.path + '.signed')
      await expect(replacement.check()).rejects.toThrow()
      await expect(verify()).rejects.toThrow()
    } finally {
      await service.stop()
    }
  })

  test('a signed outer ZIP cannot substitute release metadata, policy or first-install approval', async () => {
    const f = bridgeFixture()
    const trust = await readSetupTrust(f.trust)
    const verify = (installed = prior, os = '27.2.1', signal = AbortSignal.timeout(5000)) =>
      verifySetupDownload(f.path, trust, installed, os, signal)
    await expect(verify(prior, '26.4')).rejects.toThrow(/different macOS/)
    await expect(verify(version)).rejects.toThrow(/compatible forward/)
    await expect(verify('0.2.1')).rejects.toThrow(/compatible forward/)
    await expect(verify(prior, '27.2.1', AbortSignal.abort())).rejects.toThrow()
    const migration = await verify('0.3.8')
    expect(migration.changes.filter((c) => c.migrationWarning)).toHaveLength(1)
    const first = join(f.distribution, 'first-install/first-install.signed')
    const listing = join(f.distribution, 'pages/updates/desktop-v1.signed')
    const evidence = join(f.distribution, 'pages/updates/homebrew-v1.json')
    const embedded = join(dirname(f.distribution), 'trust')
    for (const file of [
      listing,
      evidence,
      first,
      join(embedded, 'desktop.json'),
      join(embedded, 'enrollment.der'),
      join(embedded, 'pins.json'),
    ]) {
      const original = readFileSync(file)
      writeFileSync(file, Buffer.alloc(original.length))
      f.issue()
      await expect(verify()).rejects.toThrow()
      writeFileSync(file, original)
    }
    f.issue('ef'.repeat(32))
    await expect(verify()).rejects.toThrow()
    f.issue()
    const different = generateKeyPairSync('ed25519')
      .publicKey.export({ type: 'spki', format: 'der' })
      .toString('base64')
    for (const patch of [
      { enrollment: different },
      { publisher: different },
      { config: { ...config, publicKeys: [different] } },
      { config: { ...config, minimumRevision: 4 } },
      { config: { ...config, minimumRevision: 6 } },
    ]) {
      await expect(
        verifySetupDownload(
          f.path,
          { ...trust, ...patch },
          prior,
          '27.2.1',
          AbortSignal.timeout(5000),
        ),
      ).rejects.toThrow()
    }
    expect((await verify()).version).toBe(version)
  })

  test('only reviewed transitions survive and a refresh invalidates the old signature', () => {
    const f = prepare()
    const from = brewIdentity(prior, 'ab'.repeat(32), 'df'.repeat(20))
    writeFileSync(join(f.tap, `Identities/${prior}.signed`), seal(from.payload))
    const pair = `Upgrades/${prior}-${version}.sig`
    expect(f.review).toThrow(/Missing upgrade authorization from 1\.2\.3/)
    dir(join(f.tap, 'Upgrades'))
    f.cli(
      'mac-brew-upgrade',
      [
        join(f.trust, 'desktop.json'),
        join(f.trust, 'enrollment.der'),
        f.feedPath,
        f.tap,
        f.input,
        prior,
        version,
        join(f.tap, pair),
      ],
      privateKey,
    )
    f.sign(f.review())
    f.stage()
    f.verify()
    expect(readFileSync(join(f.staged, 'homebrew-irodori', pair))).toEqual(
      readFileSync(join(f.tap, pair)),
    )
    const { revision, issuedAt, expiresAt } = f.listing
    const discovery = {
      installed: prior,
      revision,
      issuedAt,
      expiresAt,
      digest: sha(readFileSync(f.feedPath)),
    }
    const wire = readFileSync(join(f.staged, 'pages/updates/homebrew-v1.json'))
    const { hashes } = JSON.parse(readFileSync(join(f.trust, 'pins.json'), 'utf8'))
    const verify = (data = wire, pins = hashes, patch = {}) =>
      verifyBrewRefresh(data, f.listing.builds[0], { ...discovery, ...patch }, from, key, pins)
    expect(verify().target.cask).toBe(readFileSync(f.cask, 'utf8'))
    // Even a correctly signed refresh cannot change the approved runtime.
    const proof = readFileSync(join(f.staged, 'first-install/first-install.signed'))
    const record = JSON.parse(proof.subarray(64).toString())
    record.runtime.inventory = `5751:${'ff'.repeat(32)}`
    const files = new Map(
      Object.keys(record.files).map((name) => [name, readFileSync(join(f.tap, name))]),
    )
    const changed = brewFeed(seal(Buffer.from(JSON.stringify(record))), version, files)
    expect(() => verify(changed)).toThrow(/Invalid Homebrew refresh/)
    expect(() => verify(wire, { ...hashes, node: 'ff'.repeat(32) })).toThrow()
    expect(() => verify(wire, hashes, { revision: revision + 1 })).toThrow()
    expect(() => verify(wire, hashes, { digest: 'ff'.repeat(32) })).toThrow()
    for (const field of ['proof', 'identity', 'upgrades', 'extra']) {
      const changed = JSON.parse(wire.toString())
      changed[field] = field === 'upgrades' ? {} : Buffer.alloc(80).toString('base64')
      expect(() => verify(Buffer.from(JSON.stringify(changed)))).toThrow()
    }
    writeFileSync(f.feedPath, signed({ ...f.listing, revision: f.listing.revision + 1 }))
    expect(f.review).toThrow(/stale upgrade authorization/)
  })

  test('changed or expired inputs never produce a handoff', () => {
    const f = prepare()
    const hash = f.review()
    f.sign(hash)
    writeFileSync(f.feedPath, signed({ ...f.listing, expiresAt: Date.now() - 1 }))
    expect(f.stage).toThrow(/Stale/)
    writeFileSync(f.feedPath, signed({ ...f.listing, revision: f.listing.revision + 1 }))
    expect(f.stage).toThrow(/First-install proof/)
    writeFileSync(f.feedPath, signed(f.listing))
    const corrupted = Buffer.from(f.zip)
    corrupted[0] ^= 1
    writeFileSync(f.archive, corrupted)
    expect(f.stage).toThrow(/digest mismatch/)
    writeFileSync(f.archive, f.zip)
    writeFileSync(f.cask, 'unexpected Ruby')
    expect(f.stage).toThrow(/Unexpected cask/)
    writeFileSync(join(f.trust, 'enrollment.der'), Buffer.from(config.publicKeys[0], 'base64'))
    expect(f.stage).toThrow(/independent/)
    expect(existsSync(f.staged)).toBe(false)
  })
})
