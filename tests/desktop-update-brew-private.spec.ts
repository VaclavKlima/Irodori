// Explicit Apple Silicon rehearsal. The host checkout and cache supply only
// tagged objects, the pinned bottle and a signed catalog. All writes are local
// to the verification tools directory and a fresh disposable APFS root.
import { expect, test } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { generateKeyPairSync, hash } from 'node:crypto'
import { once } from 'node:events'
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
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
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { inventory } from '../scripts/release/mac-brew-review'
import {
  buildRuntimeMedia,
  homebrewKeyDigest,
  inspectRuntimeMedia,
  packBrew,
  provisionRuntimeMedia,
} from '../scripts/release/mac-brew-runtime-media'
import {
  initializeTap,
  installManagedCopy,
  setupCatalog,
  type SetupPlan,
} from '../scripts/release/mac-brew-setup'
import { candidate } from '../scripts/release/rehearsal/mac-brew-trial-inputs'
import { brewFeedName, desktopFeedEndpoint } from '../src/main/desktop-updates/discovery/source'
import { DetachedBrewOwner, verifySupervisor } from '../src/main/desktop-updates/homebrew/channel'
import { inspectInstalledBrewCopy } from '../src/main/desktop-updates/homebrew/enrollment'
import {
  brewCache,
  brewLock,
  supervisorEnvironment,
  supervisorRoot,
} from '../src/main/desktop-updates/homebrew/files'
import { brewArchiveFilename } from '../src/main/desktop-updates/homebrew/download'
import { BrewInstaller } from '../src/main/desktop-updates/homebrew/installer'
import { managedBrewPrefix } from '../src/main/desktop-updates/homebrew/layout'
import {
  brewIdentity,
  brewTap,
  brewToken,
  tapDirectory,
} from '../src/main/desktop-updates/homebrew/proof'
import { prepareBrew, verifyBrewRuntime } from '../src/main/desktop-updates/homebrew/runtime'
import { brewRuntimePins, offlineCurl } from '../src/main/desktop-updates/homebrew/runtime-pins'
import { DesktopUpdateStore } from '../src/main/desktop-updates/store'
import { setupArchiveName } from '../src/main/desktop-updates/setup/proof'
import {
  dir,
  key,
  signedBundle,
  signedRefresh,
  version,
  withBrewCopy,
  type BrewFixture,
} from './desktop-update-brew.helpers'
import { buildSupervisor, stageSupervisor } from './desktop-update-supervisor.helpers'
import { prepareDistribution } from './desktop-update-distribution.helpers'
import { build, config } from './desktop-updates.helpers'

const next = '1.2.4'
const cache = process.env.IRODORI_BREW_INPUTS ?? join(homedir(), 'Library/Caches/Homebrew')
const bottle = join(
  cache,
  `portable-ruby-${brewRuntimePins.rubyVersion}.arm64_big_sur.bottle.tar.gz`,
)
const write = (file: string, value: string | Buffer) =>
  writeFileSync(file, value, { flag: 'wx', mode: 0o600 })

function noticeNames() {
  return [
    'Homebrew-LICENSE.txt',
    'Ruby-COPYING',
    ...readdirSync('assets/app/licenses/mac-setup').filter((name) => !name.startsWith('.')),
  ].sort()
}

// Reset only the second disposable installation. Keep its extra tag and
// objects out of the installation used by the detached owner.
async function installations(root: string) {
  const inputs = join(root, 'inputs')
  const other = join(root, 'other')
  const shared = join(root, 'shared')
  const prefix = join(root, 'prefix')
  dir(other)
  const expected = await buildRuntimeMedia(inputs, bottle)
  packBrew(other, candidate)
  await provisionRuntimeMedia(inputs, prefix, inventory, expected)
  await provisionRuntimeMedia(inputs, shared, inventory, expected)
  await expect(provisionRuntimeMedia(inputs, prefix, inventory, expected)).rejects.toMatchObject({
    code: 'EEXIST',
  })
  const git = (args: string[], input?: Buffer) =>
    execFileSync('/usr/bin/git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: shared,
      input,
      timeout: 30_000,
      env: {
        ...supervisorEnvironment,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_ALLOW_PROTOCOL: '',
      },
    })
  git(['index-pack', '--stdin'], readFileSync(join(other, 'brew.pack')))
  appendFileSync(join(shared, '.git/shallow'), `${candidate.brewCommit}\n`)
  git(['update-ref', `refs/tags/${candidate.brewVersion}`, candidate.brewCommit])
  return {
    metadata: join(shared, '.git'),
    change: () => git(['reset', '--hard', candidate.brewCommit]),
    async check() {
      expect(inventory(shared, '--runtime', brewRuntimePins.rubyVersion)).toBe(candidate.inventory)
      expect(existsSync(join(shared, tapDirectory))).toBe(false)
      expect(readdirSync(join(shared, 'Caskroom'))).toEqual([])
      await verifyBrewRuntime(prefix, inventory)
    },
  }
}

async function prepare(root: string, f: BrewFixture, tools: string) {
  const { kit, pins } = stageSupervisor(f, tools)
  const events = () => readFileSync(join(kit, 'events'), 'utf8').trim().split('\n')
  write(join(kit, 'events'), '')
  write(join(kit, 'interrupt'), '')
  write(join(kit, 'case.json'), JSON.stringify({ key, pid: f.copy.pid }))
  const trust = join(kit, 'xdg/homebrew')
  dir(trust)
  write(join(trust, 'trust.json'), JSON.stringify({ trustedcasks: [`${brewTap}/${brewToken}`] }))
  write(join(kit, 'offline.curlrc'), offlineCurl)
  const catalog = await setupCatalog(
    join(cache, 'api/internal'),
    readFileSync(join(f.copy.prefix, 'Library/Homebrew/api/homebrew-1.pem')),
    execFileSync('/usr/bin/sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim(),
  )
  const api = join(brewCache(f.profile), 'api/internal')
  dir(api)
  write(join(api, catalog.name), catalog.data)
  dir(join(f.tap, 'Upgrades'))
  initializeTap(f.tap, version)

  // The starting receipt and live non-GUI editor are local fixtures. Homebrew
  // itself must create the target app, quarantine records and new receipt.
  const bundle = join(root, 'new/Irodori.app')
  const main = join(bundle, 'Contents/Resources/app/out/main')
  dir(main)
  write(
    join(main, 'homebrew-admission.json'),
    JSON.stringify({ protocol: 1, key, hashes: pins, discovery: config }),
  )
  const cdhash = signedBundle(bundle, next)
  const archive = join(root, 'update.zip')
  execFileSync('/usr/bin/zip', ['-qr', archive, 'Irodori.app'], {
    cwd: dirname(bundle),
    env: supervisorEnvironment,
  })
  const zip = readFileSync(archive)
  const target = {
    ...build(next, { platform: 'darwin', requirements: { minimumMacOS: '26.0' } }),
    sha256: hash('sha256', zip),
    size: zip.length,
    upgradeFrom: version,
  }
  const to = brewIdentity(next, target.sha256, cdhash)
  const trusted = { digest: 'ae'.repeat(32), revision: 9, expiresAt: Date.now() + 600_000 }
  const discovery = { ...trusted, installed: version, issuedAt: Date.now() - 1000 }
  const measured = inventory(archive, '--zip')
  const refresh = signedRefresh(f, discovery, target, to, pins, measured)
  await new DesktopUpdateStore(f.profile).save({ lastLaunch: version, trusted })
  await f.registration.review(
    async () => true,
    () => true,
  )
  const owner = new DetachedBrewOwner(kit, () => verifySupervisor(kit, pins))
  const installer = new BrewInstaller(f.registration, owner, pins, async (url) => {
    if (url === new URL(brewFeedName, desktopFeedEndpoint).href) return new Response(refresh)
    expect(url).toBe(target.url)
    return new Response(zip, { headers: { 'Content-Length': String(zip.length) } })
  })
  const offer = await installer.inspect(target, discovery)
  expect(readFileSync(f.recipe, 'utf8')).toBe(f.source.cask)
  await offer
    .download(AbortSignal.timeout(90_000), () => {})
    .catch((error) => {
      throw Error(events().join(', '), { cause: error })
    })
  expect(offer.ready).toBe(true)
  expect(readFileSync(f.recipe, 'utf8')).toBe(to.cask)
  return { kit, events, offer, measured }
}

test('Setup rechecks its complete runtime media before writing to the account', async () => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon only.')
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'irodori-setup-'))
  const media = join(root, 'Setup media')
  const prefix = join(root, 'prefix')
  try {
    const wrongBottle = join(root, 'wrong.tar.gz')
    write(wrongBottle, 'unverified')
    await expect(buildRuntimeMedia(media, wrongBottle)).rejects.toThrow('Unexpected portable Ruby')
    expect(existsSync(media)).toBe(false)
    const digest = await buildRuntimeMedia(media, bottle)
    const provision = () => provisionRuntimeMedia(media, prefix, inventory, digest)
    chmodSync(media, 0o755)
    for (const name of readdirSync(media)) chmodSync(join(media, name), 0o644)
    const key = await inspectRuntimeMedia(media, digest)
    expect(hash('sha256', key)).toBe(homebrewKeyDigest)
    expect(readdirSync(media).sort()).toEqual(
      ['homebrew-1.pem', 'ruby.tar.gz', 'brew.pack', ...noticeNames()].sort(),
    )
    expect(readFileSync(join(media, 'Ruby-LEGAL')).length).toBeGreaterThan(16_384)
    await expect(inspectRuntimeMedia(media, '00'.repeat(32))).rejects.toThrow(
      'Unexpected Homebrew pack',
    )
    for (const [name, reason] of [
      ['homebrew-1.pem', 'Unexpected Homebrew catalog key'],
      ...noticeNames().map((name) => [name, 'Unexpected runtime notice']),
      ['brew.pack', 'Unexpected Homebrew pack'],
      ['ruby.tar.gz', 'Unexpected portable Ruby bottle'],
    ]) {
      const path = join(media, name)
      const original = join(root, name)
      renameSync(path, original)
      await expect(provision()).rejects.toThrow('Unexpected staging contents')
      write(path, 'different')
      await expect(provision()).rejects.toThrow(reason)
      unlinkSync(path)
      symlinkSync(original, path)
      await expect(provision()).rejects.toThrow('Unexpected link')
      unlinkSync(path)
      renameSync(original, path)
    }
    chmodSync(media, 0o775)
    await expect(provision()).rejects.toThrow('Unsafe runtime media directory')
    chmodSync(media, 0o755)
    write(join(media, 'extra'), 'unexpected')
    await expect(provision()).rejects.toThrow('Unexpected staging contents')
    expect(existsSync(prefix)).toBe(false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// A disposable stand-in for the user's Homebrew. Keep its trust, Caskroom
// and downloads separate from the editor's runtime and the real account.
async function deliverSetup(
  root: string,
  output: string,
  catalog: string,
  stage: (tap: string) => void,
) {
  const home = join(root, 'external')
  const prefix = join(home, 'brew')
  const apps = join(home, 'Applications')
  const profile = join(home, 'Library/Application Support/Irodori')
  const supervisor = supervisorRoot(profile)
  const downloads = brewCache(profile)
  const xdg = join(home, 'xdg')
  for (const path of [
    apps,
    join(supervisor, 'xdg/homebrew'),
    join(xdg, 'homebrew'),
    join(downloads, 'downloads'),
    join(downloads, 'api/internal'),
    join(downloads, 'Cask'),
  ])
    dir(path)
  const runtime = join(output, 'unpacked/Irodori Setup.app/Contents/Resources/media/runtime')
  const pack = hash('sha256', readFileSync(join(runtime, 'brew.pack')))
  await provisionRuntimeMedia(runtime, prefix, inventory, pack)
  copyFileSync(join(cache, 'api/internal', catalog), join(downloads, 'api/internal', catalog))
  write(join(supervisor, 'offline.curlrc'), offlineCurl)
  write(
    join(supervisor, 'xdg/homebrew/trust.json'),
    JSON.stringify({ trustedcasks: [`${brewTap}/${brewToken}`] }),
  )
  const { env } = await prepareBrew(home, prefix, downloads, AbortSignal.timeout(60_000), inventory)
  const tap = join(prefix, 'Library/Taps/irodori-pilot/homebrew-apps')
  const item = 'irodori-pilot/apps/irodori-setup'
  dir(dirname(tap))
  stage(tap)
  const file = join(tap, 'Casks/irodori-setup.rb')
  const recipe = readFileSync(file, 'utf8')
  const url = /^ {2}url "([^"]+)"$/m.exec(recipe)![1]
  const cached = join(downloads, 'downloads', brewArchiveFilename(url))
  copyFileSync(join(output, setupArchiveName(next)), cached)
  dir(join(tap, 'Identities'))
  initializeTap(tap, next)
  // Use only the temporary offline tools. The external user starts with
  // no tap trust and grants it by naming the single Setup cask.
  const brew = (...args: string[]) =>
    execFileSync(join(prefix, 'bin/brew'), args, {
      cwd: home,
      env: { ...env, XDG_CONFIG_HOME: xdg },
      timeout: 90_000,
      stdio: 'pipe',
    })
  const install = () => brew('install', '--cask', `--appdir=${apps}`, item)
  writeFileSync(
    file,
    recipe.replace(
      /proof = "(.)([^"]+)"/,
      (_, first, rest) => `proof = "${first === 'A' ? 'B' : 'A'}${rest}"`,
    ),
  )
  expect(install).toThrow(/Invalid Irodori Setup approval/)
  writeFileSync(file, recipe.replace('Time.now.to_r', 'Time.now.to_r + 8 * 86400'))
  expect(install).toThrow(/disabled/)
  expect(readdirSync(apps)).toEqual([])
  writeFileSync(file, recipe)
  install()
  expect(JSON.parse(readFileSync(join(xdg, 'homebrew/trust.json'), 'utf8'))).toEqual({
    trustedcasks: [item],
  })
  expect(readdirSync(apps)).toEqual(['Irodori Setup.app'])
  const app = join(apps, 'Irodori Setup.app')
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', app])
  execFileSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', app])
  return {
    media: join(app, 'Contents/Resources/media'),
    pack,
    remove() {
      brew('uninstall', '--cask', item)
      expect(readdirSync(apps)).toEqual([])
      expect(readdirSync(join(prefix, 'Caskroom'))).toEqual([])
    },
  }
}

test('ordinary Setup arrives by cask and installs only after approval into an isolated home', async () => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon only.')
  test.setTimeout(240_000)
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'irodori-first-'))
  try {
    const f = prepareDistribution(root)
    const digest = f.review()
    f.sign(digest)
    f.stage()
    const output = join(root, 'Setup package')
    const os = execFileSync('/usr/bin/sw_vers', ['-productVersion'], { encoding: 'utf8' })
    const tag = os.startsWith('27.') ? 'golden_gate' : 'tahoe'
    const catalog = `packages.arm64_${tag}.jws.json`
    copyFileSync(join(cache, 'api/internal', catalog), join(f.input, catalog))
    copyFileSync(bottle, join(f.input, 'ruby.tar.gz'))
    execFileSync(
      process.execPath,
      [
        'scripts/release/mac-brew-setup-package.ts',
        f.trust,
        f.input,
        next,
        f.staged,
        digest,
        output,
      ],
      { stdio: 'pipe', timeout: 120_000 },
    )
    const signing = generateKeyPairSync('ed25519')
    write(join(f.trust, 'setup.der'), signing.publicKey.export({ type: 'spki', format: 'der' }))
    const approval = hash('sha256', readFileSync(join(output, setupArchiveName(next) + '.review')))
    const args = [f.trust, output, next, digest]
    f.cli('mac-brew-setup-signature', ['sign', ...args, approval], signing.privateKey)
    expect(f.cli('mac-brew-setup-signature', ['verify', ...args])).toContain('Verified Setup')

    // Exercise the real worker with the extracted media and a temporary
    // destination. Never start the native entry that selects the logged-in user.
    const { media, pack, remove } = await deliverSetup(root, output, catalog, (tap) =>
      f.cli('mac-brew-setup-signature', ['stage-cask', ...args, approval, tap]),
    )
    const home = join(root, 'home')
    const prefix = managedBrewPrefix(home)
    const profile = join(home, 'Library/Application Support/Irodori')
    dir(dirname(profile))
    const install = (approve: (plan: SetupPlan) => Promise<boolean>) =>
      installManagedCopy(media, next, { home, prefix }, approve, digest, pack)
    expect(
      await install(async (plan) => {
        expect(plan.runtime.prefix).toBe(prefix)
        expect(plan.current).toBe('new')
        return false
      }),
    ).toBe(false)
    expect(readdirSync(home)).toEqual(['Library'])
    expect(existsSync(profile)).toBe(false)
    await expect(
      install(async () => {
        symlinkSync('missing', dirname(prefix))
        return true
      }),
    ).rejects.toThrow('Occupied')
    unlinkSync(dirname(prefix))
    expect(existsSync(profile)).toBe(false)
    expect(await install(async () => true)).toBe(true)
    await expect(install(async () => true)).rejects.toThrow()

    // A second user removed the manual app. The existing profile still
    // determines the upgrade path and retains its update preferences.
    const previous = join(root, 'previous')
    const priorProfile = join(previous, 'Library/Application Support/Irodori')
    dir(priorProfile)
    await new DesktopUpdateStore(priorProfile).save({ lastLaunch: '0.3.15', automatic: false })
    const settings = join(priorProfile, 'desktop-updates.json')
    const before = readFileSync(settings)
    expect(
      await installManagedCopy(
        media,
        next,
        { home: previous, prefix: managedBrewPrefix(previous) },
        async (plan) => {
          expect(plan.current).toBe('0.3.15')
          return true
        },
        digest,
        pack,
      ),
    ).toBe(true)
    const notices = noticeNames().map((name) => ({
      name,
      digest: hash('sha256', readFileSync(join(media, 'runtime', name))),
    }))
    remove()
    for (const runtime of [prefix, managedBrewPrefix(previous)]) {
      const directory = join(runtime, 'share/irodori-notices')
      expect(readdirSync(directory).sort()).toEqual(noticeNames())
      for (const notice of notices)
        expect(hash('sha256', readFileSync(join(directory, notice.name)))).toBe(notice.digest)
    }
    expect(readFileSync(settings)).toEqual(before)
    await verifyBrewRuntime(prefix, inventory)
    const installed = await inspectInstalledBrewCopy({ home, prefix, key, version: next })
    expect(installed.release.sha256).toBe(hash('sha256', f.zip))
    for (const path of [
      brewLock(profile),
      join(profile, 'homebrew-enrollment.json'),
      join(profile, 'desktop-updates.json'),
      join(brewCache(profile), 'downloads'),
    ])
      expect(existsSync(path)).toBe(false)
  } finally {
    rmSync(root, { force: true, recursive: true })
  }
})

test('a private cask switch survives a separate runtime reset and resumes a split restore', async () => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon only.')
  test.setTimeout(300_000)
  const tools = await buildSupervisor('desktop-update-brew-private')
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'irodori-supervisor-'))
  try {
    const shared = await installations(root)
    await withBrewCopy(
      root,
      async (f) => {
        const original = readFileSync(f.receipt)
        const before = inventory(f.bundle)
        const { kit, events, offer, measured } = await prepare(root, f, tools)
        const journal = join(kit, 'transaction')
        const phase = () => JSON.parse(readFileSync(journal, 'utf8').split('\n')[2]).phase
        const receipt = () => JSON.parse(readFileSync(f.receipt, 'utf8')).source.version
        const recover = () =>
          spawnSync(join(kit, 'node'), ['owner.mjs', '--recover'], {
            cwd: kit,
            timeout: 30_000,
            env: supervisorEnvironment,
          }).status

        // A matching commit and code inventory alone cannot distinguish
        // a private checkout from one backed by somebody else's Git state.
        const metadata = join(f.copy.prefix, '.git')
        const saved = join(root, 'saved.git')
        renameSync(metadata, saved)
        write(metadata, `gitdir: ${shared.metadata}\n`)
        let askedToClose = false
        try {
          await expect(verifyBrewRuntime(f.copy.prefix, inventory)).rejects.toThrow(
            /Unsupported Homebrew/,
          )
          await expect(
            offer.restart(
              () => true,
              async () => {
                askedToClose = true
                return 'kept-open'
              },
              Date.now() + 90_000,
            ),
          ).rejects.toThrow()
          expect(askedToClose).toBe(false)
          expect(existsSync(brewLock(f.profile)) || existsSync(journal)).toBe(false)
          expect(await f.registration.registered()).toBe(true)
        } finally {
          unlinkSync(metadata)
          renameSync(saved, metadata)
        }
        const start = events().length
        await offer.restart(
          () => true,
          async (drained) => {
            await drained(() => true)
            const closed = once(f.child, 'close')
            f.child.stdin.end()
            await closed
            return 'closing'
          },
          Date.now() + 90_000,
        )
        const observed = (event: string) =>
          expect
            .poll(
              () =>
                events()
                  .slice(start)
                  .some((e) => e === event || e.startsWith('stopped:')),
              {
                timeout: 190_000,
                intervals: [20, 50, 100],
              },
            )
            .toBe(true)
        await observed('upgrade')
        expect(events(), events().join(', ')).toContain('upgrade')
        shared.change()
        const overlapping = existsSync(join(kit, 'cask.running')) && events().at(-1) === 'upgrade'
        await observed('interrupted')
        await expect.poll(() => events().at(-1)).toMatch(/^stopped:/)
        expect(events(), events().join(', ')).toContain('interrupted')
        expect(overlapping).toBe(true)
        await shared.check()
        expect(phase()).toHaveProperty('Switching')
        expect(receipt()).toBe(next)
        expect(inventory(f.bundle, '--installed')).toBe(measured)
        expect(existsSync(join(kit, 'cask.running'))).toBe(false)
        expect(readFileSync(join(kit, 'previous.receipt/.metadata/INSTALL_RECEIPT.json'))).toEqual(
          original,
        )

        const parent = dirname(f.room)
        const mode = lstatSync(parent).mode & 0o777
        try {
          expect(recover()).toBe(1)
          expect(phase()).toHaveProperty('Restoring')
          expect(inventory(f.bundle)).toBe(before)
          expect(receipt()).toBe(next)
          expect(existsSync(brewLock(f.profile))).toBe(true)
          expect(existsSync(join(kit, 'data.guard'))).toBe(false)
        } finally {
          chmodSync(parent, mode)
        }
        expect(recover(), events().join(', ')).toBe(0)
        expect(readFileSync(f.receipt)).toEqual(original)
        expect(inventory(f.bundle)).toBe(before)
        expect((await inspectInstalledBrewCopy(f.copy)).release).toEqual(f.source)
        expect(JSON.parse(readFileSync(f.marker, 'utf8')).version).toBe(version)
        for (const name of ['upgrade', 'fetch', 'denied'])
          expect(events().filter((e) => e === name)).toHaveLength(1)
        for (const path of [
          brewLock(f.profile),
          join(brewCache(f.profile), 'downloads'),
          ...[
            'transaction',
            'transaction.completed',
            'previous.app',
            'previous.receipt',
            'data.guard',
            'cask.running',
          ].map((file) => join(kit, file)),
        ])
          expect(lstatSync(path, { throwIfNoEntry: false }), path).toBeUndefined()
      },
      'provisioned',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
