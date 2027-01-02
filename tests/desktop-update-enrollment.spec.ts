import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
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
import { tmpdir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { BrewEnrollment, checkPrefix } from '../src/main/desktop-updates/homebrew/enrollment'
import { managedBrewPrefix } from '../src/main/desktop-updates/homebrew/layout'
import { verifyBrewRuntime } from '../src/main/desktop-updates/homebrew/runtime'
import {
  brewIdentity,
  enrollmentKey,
  verifyBrewIdentity,
} from '../src/main/desktop-updates/homebrew/proof'
import { verifyDesktopFeed } from '../src/main/desktop-updates/discovery/releases'
import {
  archive,
  der,
  dir,
  key,
  privateKey,
  publicKey,
  seal,
  version,
  withBrewCopy,
  type BrewFixture,
} from './desktop-update-brew.helpers'
import { config, feed, signed } from './desktop-updates.helpers'

const fixture = (run: (f: BrewFixture) => Promise<void>) => withBrewCopy(root, run)
let root: string
test.beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'irodori-registration-'))
})
test.afterEach(() => rmSync(root, { force: true, recursive: true }))

test('the managed checkout follows the system account even with shell overrides', () => {
  const home = userInfo().homedir
  const result = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { brewLayout } from './src/main/desktop-updates/homebrew/layout.ts'
       console.log(JSON.stringify(brewLayout()))`,
    ],
    { env: { HOME: root, HOMEBREW_PREFIX: root, HOMEBREW_REPOSITORY: root }, encoding: 'utf8' },
  )
  expect(JSON.parse(result)).toEqual({ home, prefix: join(home, '.irodori-updates/homebrew') })
  expect(managedBrewPrefix(join(root, 'IrodoriTrial'))).toBe(
    join(root, 'IrodoriTrial/.irodori-updates/homebrew'),
  )
  expect(readdirSync(root)).toEqual([])
})

test('both private runtime directories must be canonical and owner-only before inspection', async () => {
  const prefix = managedBrewPrefix(root)
  const parent = dirname(prefix)
  for (const path of ['bin', 'Caskroom', 'var/homebrew']) dir(join(prefix, path))
  writeFileSync(join(prefix, 'bin/brew'), 'never run', { mode: 0o700 })
  const original = await checkPrefix(prefix)
  let inventories = 0
  const refuse = async () => {
    await expect(checkPrefix(prefix)).rejects.toThrow()
    await expect(
      verifyBrewRuntime(prefix, () => {
        inventories++
        return ''
      }),
    ).rejects.toThrow()
    expect(inventories).toBe(0)
  }
  for (const path of [prefix, parent]) {
    for (const mode of [0o750, 0o770, 0o1700]) {
      chmodSync(path, mode)
      await refuse()
    }
    chmodSync(path, 0o700)
    renameSync(path, join(root, 'moved'))
    symlinkSync(join(root, 'moved'), path)
    await refuse()
    unlinkSync(path)
    renameSync(join(root, 'moved'), path)
  }
  expect(await checkPrefix(prefix)).toBe(original)
  chmodSync(join(prefix, 'Caskroom'), 0o770)
  await expect(checkPrefix(prefix)).rejects.toThrow()
})

test('the offline signer stages only a fixed recipe and an independent enrollment proof', () => {
  const pin = join(root, 'public.der')
  const discovery = join(root, 'public.json')
  const destination = join(root, 'out')
  const cdhash = 'f7'.repeat(20)
  writeFileSync(pin, der)
  writeFileSync(discovery, JSON.stringify(config))
  const stage = () =>
    execFileSync(
      process.execPath,
      [
        'scripts/release/mac-brew-enrollment.ts',
        discovery,
        pin,
        version,
        archive,
        cdhash,
        destination,
      ],
      { input: privateKey.export({ type: 'pkcs8', format: 'pem' }), stdio: 'pipe' },
    )
  stage()
  expect(readdirSync(destination, { recursive: true }).sort()).toEqual([
    'Casks',
    'Casks/irodori.rb',
    'Identities',
    'Identities/1.2.3.signed',
  ])
  const proof = readFileSync(join(destination, 'Identities/1.2.3.signed'))
  const result = verifyBrewIdentity(proof, version, key)
  expect(result.cdhash).toBe(cdhash)
  expect(result.cask).toBe(readFileSync(join(destination, 'Casks/irodori.rb'), 'utf8'))
  expect(result.cask).toContain(
    'url "https://github.com/IrodoriApp/Irodori/releases/download/v1.2.3/Irodori-1.2.3-macos-arm64.zip"',
  )
  expect(result.cask).toContain(`sha256 "${archive}"`)
  expect(result.cask).toContain('app "Irodori.app"')
  expect(stage).toThrow(/EEXIST/)
  expect(() => verifyDesktopFeed(proof, [publicKey], 1)).toThrow()
  expect(() => verifyBrewIdentity(signed(feed()), version, config.publicKeys[0])).toThrow()
  expect(() => enrollmentKey(config.publicKeys[0], config)).toThrow(/independent/)
  expect(() => enrollmentKey(key, null)).toThrow(/independent/)
  expect(() => verifyBrewIdentity(proof, version, config.publicKeys[0])).toThrow(/signature/)
  expect(() => verifyBrewIdentity(proof, '1.2.4', key)).toThrow(/Mismatched/)
  expect(() =>
    verifyBrewIdentity(seal(Buffer.concat([result.payload, Buffer.from(' ')])), version, key),
  ).toThrow()
  for (const v of [
    '0.3.11',
    '0.3.13',
    '0.3.14',
    '0.3.15',
    '0.3.16',
    '1.2.3-beta',
    '../1.2.3',
    '1.2.3\n',
  ])
    expect(() => brewIdentity(v, archive, cdhash)).toThrow()
  expect(() => brewIdentity(version, 'not a digest', cdhash)).toThrow()
  expect(() => brewIdentity(version, archive, 'invalid')).toThrow()
})

test.describe('Apple Silicon installation evidence', () => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon only.')
  const current = () => true
  const confirm = async () => true

  test('moving the same receipt and tap to a replacement checkout invalidates registration', async () => {
    await fixture(async ({ registration, copy, marker }) => {
      await registration.review(confirm, current)
      const saved = readFileSync(marker)
      const original = join(root, 'original')
      renameSync(copy.prefix, original)
      dir(copy.prefix)
      for (const entry of readdirSync(original))
        renameSync(join(original, entry), join(copy.prefix, entry))
      await expect(registration.registered()).rejects.toThrow()
      expect(readFileSync(marker)).toEqual(saved)
    })
  })

  test('only explicit review binds this copy; an authenticated tap refresh is not an upgrade', async () => {
    await fixture(async ({ registration, copy, marker, profile, publish, receipt }) => {
      const original = readFileSync(receipt)
      expect(await registration.needsRegistration()).toBe(true)
      expect(await registration.registered()).toBe(false)
      expect(await registration.review(async () => false, current)).toBeUndefined()
      let open = true
      await registration.review(
        async () => {
          open = false
          return true
        },
        () => open,
      )
      expect(readdirSync(profile)).toEqual([])
      const enrolled = await registration.review(async (registered) => {
        expect(registered).toBe(false)
        return true
      }, current)
      expect(enrolled).toBe(true)
      expect(lstatSync(marker).mode & 0o777).toBe(0o600)
      expect(readFileSync(marker, 'utf8')).not.toContain(root)
      publish('1.2.4', 'f7'.repeat(20))
      const reopened = new BrewEnrollment(copy)
      expect(await reopened.registered()).toBe(true)
      const forgotten = await reopened.review(async (registered) => {
        expect(registered).toBe(true)
        return true
      }, current)
      expect(forgotten).toBe(false)
      expect(readdirSync(profile)).toEqual([])
      expect(readFileSync(receipt)).toEqual(original)
    })
  })

  test('manual copies, other processes, isolated profiles, stale versions and untrusted pins fail closed', async () => {
    await fixture(async ({ copy, marker, registration, publish }) => {
      for (const change of [
        { executable: join(copy.home, 'Applications/Irodori.app/Contents/MacOS/Irodori') },
        { pid: process.pid },
        { profile: root },
        { version: '0.3.11' },
        { key: config.publicKeys[0] },
      ])
        await expect(
          new BrewEnrollment({ ...copy, ...change }).review(confirm, current),
        ).rejects.toThrow()
      publish(version, 'ee'.repeat(20))
      await expect(registration.review(confirm, current)).rejects.toThrow()
      expect(existsSync(marker)).toBe(false)
    })
  })

  test('a receipt must identify one requested, versioned app from our exact tap and destination', async () => {
    await fixture(async ({ tab, registration, receipt, settings, marker }) => {
      for (const change of [
        { homebrew_version: '6.9.9' },
        { homebrew_version: '8.0.0' },
        { installed_on_request: false },
        { arch: 'x86_64' },
        { loaded_from_api: true },
        { uninstall_flight_blocks: true },
        { uninstall_artifacts: [...tab.uninstall_artifacts, { app: ['Other.app'] }] },
        { runtime_dependencies: { formula: [{}] } },
        ...[
          { version: '1.2.4' },
          { tap: 'third/party' },
          { path: root },
          { tap_git_head: null },
        ].map((patch) => ({ source: { ...tab.source, ...patch } })),
      ]) {
        writeFileSync(receipt, JSON.stringify({ ...tab, ...change }))
        await expect(registration.review(confirm, current)).rejects.toThrow()
      }
      writeFileSync(receipt, JSON.stringify(tab))
      writeFileSync(settings, JSON.stringify({ explicit: { appdir: '/Applications' } }))
      await expect(registration.review(confirm, current)).rejects.toThrow()
      expect(existsSync(marker)).toBe(false)
    })
  })

  test('a change to the signed recipe during review invalidates the action', async () => {
    await fixture(async ({ registration, publish, marker }) => {
      await expect(
        registration.review(async () => {
          publish('1.2.4', 'b2'.repeat(20))
          return true
        }, current),
      ).rejects.toThrow()
      expect(existsSync(marker)).toBe(false)
      publish('1.2.2')
      await expect(registration.review(confirm, current)).rejects.toThrow()
      expect(existsSync(marker)).toBe(false)
    })
  })

  test('unexpected links, residue, a pinned cask and unsigned Ruby changes stop before confirmation', async () => {
    await fixture(async ({ registration, link, room, receipt, pins, recipe, saved, bundle }) => {
      let prompts = 0
      const refuse = () =>
        expect(
          registration.review(async () => {
            prompts++
            return true
          }, current),
        ).rejects.toThrow()
      const alias = join(root, 'alias')
      symlinkSync(bundle, alias)
      unlinkSync(link)
      symlinkSync(alias, link)
      await refuse()
      unlinkSync(link)
      symlinkSync(bundle, link)
      for (const path of [join(room, '1.2.2'), join(saved, 'irodori.rb'), join(pins, 'irodori')]) {
        symlinkSync(room, path)
        await refuse()
        unlinkSync(path)
      }
      const linked = join(root, 'other')
      linkSync(receipt, linked)
      await refuse()
      unlinkSync(linked)
      chmodSync(receipt, 0o666)
      await refuse()
      chmodSync(receipt, 0o600)
      writeFileSync(recipe, readFileSync(recipe, 'utf8') + '# changed\n')
      await refuse()
      expect(prompts).toBe(0)
    })
  })

  test('a receipt swapped during or after consent cannot transfer ownership', async () => {
    await fixture(async ({ registration, receipt, marker }) => {
      const replace = () => {
        copyFileSync(receipt, join(root, 'new'))
        renameSync(join(root, 'new'), receipt)
      }
      await expect(
        registration.review(async () => {
          replace()
          return true
        }, current),
      ).rejects.toThrow()
      expect(existsSync(marker)).toBe(false)
      await registration.review(confirm, current)
      const saved = readFileSync(marker)
      replace()
      await expect(registration.registered()).rejects.toThrow()
      await expect(registration.review(confirm, current)).rejects.toThrow()
      expect(readFileSync(marker)).toEqual(saved)
    })
  })

  test('a registration never follows a profile change or overwrites unknown state', async () => {
    await fixture(async ({ registration, marker, profile }) => {
      await registration.review(confirm, current)
      const saved = readFileSync(marker)
      const old = join(root, 'old-profile')
      renameSync(profile, old)
      dir(profile)
      writeFileSync(marker, saved, { mode: 0o600 })
      await expect(registration.registered()).rejects.toThrow()
      unlinkSync(marker)
      symlinkSync(join(old, 'homebrew-enrollment.json'), marker)
      await expect(registration.review(confirm, current)).rejects.toThrow()
      expect(readFileSync(marker)).toEqual(saved)
      unlinkSync(marker)
      writeFileSync(marker, 'unrelated', { mode: 0o600 })
      await expect(registration.review(confirm, current)).rejects.toThrow()
      expect(readFileSync(marker, 'utf8')).toBe('unrelated')
    })
  })
})
