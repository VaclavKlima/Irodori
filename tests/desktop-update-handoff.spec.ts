import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID, verify } from 'node:crypto'
import { once } from 'node:events'
import {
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
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { brewIdentity, brewUpgradePayload } from '../src/main/desktop-updates/homebrew/proof'
import { brewFeedName, desktopFeedEndpoint } from '../src/main/desktop-updates/discovery/source'
import {
  BrewInstaller,
  brewQuarantine,
  checkBrewSpace,
  type BrewPackage,
} from '../src/main/desktop-updates/homebrew/installer'
import {
  brewCommand,
  OfflineBrewOwner,
  type BrewSupervisor,
} from '../src/main/desktop-updates/homebrew/owner'
import { brewArchiveName } from '../src/main/desktop-updates/homebrew/download'
import { skyModelCredit } from '../src/shared/sky-model-license'
import { DesktopUpdateStore } from '../src/main/desktop-updates/store'
import { DesktopUpdates } from '../src/main/desktop-updates/coordinator'
import { ShutdownCoordinator } from '../src/main/shutdown'
import type { UpdateAction, UpdateView } from '../src/shared/desktop-updates'
import {
  der,
  dir,
  fixturePins,
  privateKey,
  publicKey,
  seal,
  signedBundle,
  signedRefresh,
  version,
  withBrewCopy,
  type BrewFixture,
} from './desktop-update-brew.helpers'
import { build, config, feed, mac, signed } from './desktop-updates.helpers'

const next = '1.2.4'
const zip = Buffer.from('local archive fixture')
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const target = {
  ...build(next, { platform: 'darwin', requirements: { minimumMacOS: '26.0' } }),
  upgradeFrom: version,
  sha256: sha(zip),
  size: zip.length,
}
let root: string
test.beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'irodori-handoff-'))
})
test.afterEach(() => rmSync(root, { force: true, recursive: true }))

function listing() {
  const value = feed()
  const last = value.history.at(-1)!
  for (const v of [version, next])
    value.history.push({ ...last, version: v, migrationWarning: null })
  value.builds = [target]
  const bytes = signed(value)
  const { issuedAt, expiresAt, revision } = value
  const discovery = { installed: version, digest: sha(bytes), issuedAt, expiresAt, revision }
  return { bytes, discovery, value }
}

function refreshFixture(f: BrewFixture, discovery: ReturnType<typeof listing>['discovery']) {
  const to = brewIdentity(next, target.sha256, 'ef'.repeat(20))
  return { to, hashes: fixturePins, wire: signedRefresh(f, discovery, target, to) }
}

test('the offline signer binds both identities, exact discovery bytes and the local ZIP', () => {
  const { bytes, discovery } = listing()
  const from = brewIdentity(version, 'ab'.repeat(32), 'aa'.repeat(20))
  const to = brewIdentity(next, target.sha256, 'bb'.repeat(20))
  const pin = join(root, 'public.der')
  const policy = join(root, 'public.json')
  const input = join(root, 'desktop-v1.signed')
  const output = join(root, 'transition.sig')
  const cask = join(root, 'Casks/irodori.rb')
  const file = join(root, basename(target.url))
  dir(dirname(cask))
  dir(join(root, 'Identities'))
  for (const identity of [from, to])
    writeFileSync(join(root, 'Identities', `${identity.version}.signed`), seal(identity.payload))
  writeFileSync(pin, der)
  writeFileSync(policy, JSON.stringify(config))
  writeFileSync(input, bytes)
  writeFileSync(cask, to.cask)
  const stage = () =>
    execFileSync(
      process.execPath,
      [
        'scripts/release/mac-brew-upgrade.ts',
        policy,
        pin,
        input,
        root,
        root,
        version,
        next,
        output,
      ],
      { input: privateKey.export({ type: 'pkcs8', format: 'pem' }), stdio: 'pipe' },
    )
  writeFileSync(file, Buffer.alloc(zip.length))
  expect(stage).toThrow(/digest mismatch/)
  writeFileSync(file, zip)
  writeFileSync(cask, to.cask + '# changed')
  expect(stage).toThrow(/cask does not match/)
  expect(existsSync(output)).toBe(false)
  writeFileSync(cask, to.cask)
  stage()
  expect(stage).toThrow(/EEXIST/)
  const proof = readFileSync(output)
  expect(proof).toHaveLength(64)
  const payload = (patch = {}) =>
    brewUpgradePayload({ ...discovery, ...patch }, target, from, to, Date.now())
  expect(verify(null, payload(), publicKey, proof)).toBe(true)
  for (const patch of [
    { digest: '22'.repeat(32) },
    { revision: 6 },
    { expiresAt: discovery.expiresAt - 1 },
  ])
    expect(verify(null, payload(patch), publicKey, proof)).toBe(false)
  expect(() => payload({ installed: '1.2.2' })).toThrow()
  expect(() => payload({ expiresAt: Date.now() })).toThrow()
  expect(() => brewUpgradePayload(discovery, target, from, from, Date.now())).toThrow()
})

function mark(path: string) {
  // Homebrew 7.0.18 emitted an empty agent name on this Mac.
  execFileSync('/usr/bin/xattr', [
    '-w',
    'com.apple.quarantine',
    `0081;6b27b7d4;;${randomUUID()}`,
    path,
  ])
}

function prepare(f: BrewFixture) {
  const { bytes, discovery, value } = listing()
  const staged = join(root, 'new/Irodori.app')
  const to = f.publish(next, signedBundle(staged, next), target.sha256)
  const proof = join(f.tap, 'Upgrades', `${discovery.digest}.json`)
  dir(dirname(proof))
  let response = proof
  const approve = (offer = discovery) => {
    response = join(dirname(proof), `${offer.digest}.json`)
    writeFileSync(response, signedRefresh(f, offer, target, to), { mode: 0o600 })
  }
  approve()
  writeFileSync(
    join(root, 'release-highlights.json'),
    JSON.stringify({
      schema: 1,
      notice: skyModelCredit,
      history: value.history.slice(0, -1),
    }),
  )
  const cache = join(f.profile, 'homebrew-cache')
  const downloads = join(cache, 'downloads')
  const archive = join(downloads, brewArchiveName(target))
  const shortcut = join(cache, 'Cask', `irodori--${next}.zip`)
  const lock = join(f.profile, 'homebrew-install.lock')
  const events: string[] = []
  const supervisor: BrewSupervisor = {
    ...f.copy,
    async verifyBundle(path) {
      expect(path).toBe(f.bundle)
      await brewQuarantine(path)
    },
    async observeExit({ pid }, _attempt, _deadline, signal) {
      expect(pid).toBe(f.child.pid)
      events.push('watch')
      return {
        drained: async () => {},
        exited: once(f.child, 'exit', { signal }).then(([code]) => {
          expect(code).toBe(0)
          events.push('exit')
        }),
      }
    },
    async prepare(action, path) {
      const args = brewCommand(action, dirname(f.bundle))
      expect(path).toBe(cache)
      return async () => {
        const item = 'irodoriapp/irodori/irodori'
        events.push(args[0])
        if (args[0] === 'fetch') {
          expect(args).toEqual(['fetch', '--cask', item])
          expect(readFileSync(archive)).toEqual(zip)
          mark(archive)
          dir(dirname(shortcut))
          symlinkSync(relative(dirname(shortcut), archive), shortcut)
          return
        }
        expect(args).toEqual([
          'upgrade',
          '--cask',
          '--yes',
          '--no-quit',
          '--require-sha',
          `--appdir=${dirname(f.bundle)}`,
          item,
        ])
        expect(f.child.exitCode).toBe(0)
        expect(existsSync(lock)).toBe(true)
        // Simulate only Homebrew's filesystem result. No Ruby or GUI is run.
        renameSync(f.bundle, join(root, 'old.app'))
        renameSync(staged, f.bundle)
        mark(f.bundle)
        for (const parent of [f.room, join(f.room, '.metadata')])
          renameSync(join(parent, version), join(parent, next))
        writeFileSync(
          f.receipt,
          JSON.stringify({ ...f.tab, source: { ...f.tab.source, version: next } }),
        )
      }
    },
    async retain() {
      events.push('retain')
    },
    async installed() {
      events.push('verified')
      unlinkSync(lock) // Simulate the native journal owner's terminal cleanup.
    },
    async recoveryRequired() {
      events.push('recovery')
    },
  }
  const owner = new OfflineBrewOwner(supervisor)
  const installer = new BrewInstaller(f.registration, owner, fixturePins, async (url, init) => {
    if (url === new URL(brewFeedName, desktopFeedEndpoint).href)
      return new Response(readFileSync(response))
    expect(url).toBe(target.url)
    expect(init?.credentials).toBe('omit')
    events.push('transfer')
    return new Response(zip, { headers: { 'Content-Length': String(zip.length) } })
  })
  const inspect = () => installer.inspect(target, discovery)
  const trust = async (offer = discovery) => {
    const { digest, revision, expiresAt } = offer
    await new DesktopUpdateStore(f.profile).save({
      lastLaunch: version,
      trusted: { digest, revision, expiresAt },
    })
  }
  const enroll = async () => {
    await trust()
    await f.registration.review(
      async () => true,
      () => true,
    )
  }
  return {
    installer,
    owner,
    supervisor,
    inspect,
    enroll,
    events,
    discovery,
    bytes,
    proof,
    approve,
    archive,
    downloads,
    shortcut,
    lock,
    cache,
    trust,
  }
}

async function fixture(run: (f: BrewFixture, ctx: ReturnType<typeof prepare>) => Promise<void>) {
  await withBrewCopy(root, async (f) => run(f, prepare(f)))
}

test.describe('registered Apple Silicon handoff', () => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon only.')

  test('a registered check fetches only metadata; a consented verified ZIP advances the tap in place', async () => {
    await fixture(async (f, t) => {
      const { hashes, wire, to } = refreshFixture(f, t.discovery)
      const id = lstatSync(f.tap).ino
      // Start with just the first-install recipe, not a pre-positioned target.
      f.publish(version)
      unlinkSync(join(f.tap, `Identities/${next}.signed`))
      unlinkSync(t.proof)
      const requests: string[] = []
      const metadata = new URL(brewFeedName, desktopFeedEndpoint).href
      let response = wire
      const installer = new BrewInstaller(f.registration, t.owner, hashes, async (url, options) => {
        requests.push(String(url))
        expect(options?.credentials).toBe('omit')
        if (url === metadata) {
          expect(options?.redirect).toBe('error')
          return new Response(response)
        }
        expect(url).toBe(target.url)
        expect(readFileSync(f.recipe, 'utf8')).toBe(f.source.cask)
        return new Response(zip, { headers: { 'Content-Length': String(zip.length) } })
      })
      const inspect = () => installer.inspect(target, t.discovery)
      await expect(inspect()).rejects.toThrow()
      expect(requests).toEqual([])
      let view!: UpdateView
      const app = new DesktopUpdates({
        version,
        profile: f.profile,
        appPath: root,
        config,
        runtime: async () => mac,
        installer,
        request: async () => new Response(t.bytes),
        changed: (next) => {
          view = next
        },
        openExternal: async () => {
          throw Error('Unexpected browser')
        },
      })
      const review = () =>
        app.reviewRegistration(() =>
          f.registration.review(
            async () => true,
            () => true,
          ),
        )
      try {
        expect((await app.start()).view.message).toContain('Register this copy')
        expect(await review()).toBe(true)
        const registration = readFileSync(f.marker)
        expect(requests).toEqual([metadata])
        expect(view.offer?.install?.phase).toBe('available')
        expect(readFileSync(f.recipe, 'utf8')).toBe(f.source.cask)
        expect(existsSync(t.cache)).toBe(false)
        expect(t.events).toEqual([])
        await app.act(view.offer!.id, 'download', {
          idle: () => true,
          retrySave: async () => false,
          shutdown: async () => 'kept-open',
        })
        expect(requests).toEqual([metadata, target.url])
        expect(view.offer?.install?.phase).toBe('ready')
        expect(await review()).toBe(false)
        expect(t.events).toEqual(['fetch'])
        expect(lstatSync(f.tap).ino).toBe(id)
        expect(readFileSync(f.recipe, 'utf8')).toBe(to.cask)
        expect(readFileSync(f.marker)).toEqual(registration)
        expect(await f.registration.registered()).toBe(true)
        expect((await inspect()).ready).toBe(true)
        response = Buffer.from('not a signed refresh')
        await app.check()
        expect(view).toMatchObject({ status: 'failed', offer: null })
        expect(view.message).toContain('Homebrew')
        // The persisted ZIP is still bound to the registration even when
        // a failed check has removed the in-memory offer.
        await expect(review()).rejects.toThrow()
        expect(readFileSync(f.marker)).toEqual(registration)
        response = wire
        await app.check()
        expect(view.offer?.install?.phase).toBe('ready')
        expect(t.events).toEqual(['fetch'])
      } finally {
        await app.stop()
      }
    })
  })

  test('refresh cannot cross a changed marker, revision, lock, bad ZIP or replaced tap', async () => {
    await fixture(async (f, t) => {
      const { wire, hashes } = refreshFixture(f, t.discovery)
      f.publish(version)
      unlinkSync(join(f.tap, `Identities/${next}.signed`))
      unlinkSync(t.proof)
      await t.enroll()
      const request: typeof fetch = async (url) =>
        url === target.url
          ? new Response(Buffer.alloc(zip.length), {
              headers: { 'content-length': String(zip.length) },
            })
          : new Response(wire)
      const installer = new BrewInstaller(f.registration, t.owner, hashes, request)
      const offer = await installer.inspect(target, t.discovery)
      const cancel = new AbortController()
      const download = () => offer.download(cancel.signal, () => {})
      await expect(download()).rejects.toThrow(/digest mismatch/)
      writeFileSync(t.lock, 'different transaction')
      await expect(download()).rejects.toThrow()
      expect(readFileSync(t.lock, 'utf8')).toBe('different transaction')
      unlinkSync(t.lock)
      await t.trust({ ...t.discovery, revision: t.discovery.revision + 1 })
      await expect(download()).rejects.toThrow()
      await t.trust()
      await t.enroll() // Forget, then register afresh. Consent cannot cross the new marker.
      await t.enroll()
      await expect(download()).rejects.toThrow()
      expect(readFileSync(f.recipe, 'utf8')).toBe(f.source.cask)
      expect(readdirSync(join(f.tap, 'Upgrades'))).toEqual([])
      const fresh = await installer.inspect(target, t.discovery)
      renameSync(f.tap, join(root, 'saved-tap'))
      symlinkSync(join(root, 'saved-tap'), f.tap)
      await expect(fresh.download(cancel.signal, () => {})).rejects.toThrow()
      expect(t.events).toEqual([])
    })
  })

  test('a valid listing and even a registered recipe do not alone enable a transfer', async () => {
    await fixture(async (f, t) => {
      await expect(t.inspect()).rejects.toThrow()
      await t.enroll()
      const { upgrades } = JSON.parse(readFileSync(t.proof, 'utf8'))
      const pair = `Upgrades/${version}-${next}.sig`
      writeFileSync(join(f.tap, pair), Buffer.from(upgrades[pair], 'base64'))
      unlinkSync(t.proof)
      await expect(f.registration.authorize(target, t.discovery)).rejects.toThrow()
      await expect(t.inspect()).rejects.toThrow()
      writeFileSync(t.proof, Buffer.alloc(64), { mode: 0o600 })
      await expect(t.inspect()).rejects.toThrow()
      t.approve()
      await expect(
        t.installer.inspect(target, { ...t.discovery, digest: '12'.repeat(32) }),
      ).rejects.toThrow()
      const offer = await t.inspect()
      expect(offer.ready).toBe(false)
      const authorized = await f.registration.authorize(target, t.discovery)
      await expect(checkBrewSpace(authorized, Number.MAX_SAFE_INTEGER)).rejects.toThrow()
      await t.enroll() // Forget registration.
      await expect(offer.download(new AbortController().signal, () => {})).rejects.toThrow()
      expect(t.events).toEqual([])
      expect(existsSync(t.cache)).toBe(false)
    })
  })

  test('cancel, missing quarantine, retry, restore and discard own only the staged files', async () => {
    await fixture(async (_f, t) => {
      await t.enroll()
      const first = await t.inspect()
      const cancel = new AbortController()
      await expect(first.download(cancel.signal, () => cancel.abort())).rejects.toMatchObject({
        name: 'AbortError',
      })
      expect(readdirSync(t.downloads)).toEqual([])
      const prepare = t.supervisor.prepare
      t.supervisor.prepare = async () => async () => {
        dir(dirname(t.shortcut))
        symlinkSync(relative(dirname(t.shortcut), t.archive), t.shortcut)
      }
      const download = () => first.download(new AbortController().signal, () => {})
      await expect(download()).rejects.toThrow()
      expect(readdirSync(t.downloads)).toEqual([])
      expect(readdirSync(dirname(t.shortcut))).toEqual([])
      t.supervisor.prepare = prepare
      expect(await download()).toBe(true)
      const restored = await t.inspect()
      expect(restored.ready).toBe(true)
      expect(t.events).toEqual(['transfer', 'transfer', 'transfer', 'fetch'])
      const foreign = join(t.downloads, 'keep')
      writeFileSync(foreign, 'unrelated')
      await expect(restored.discard()).rejects.toThrow()
      expect(readFileSync(foreign, 'utf8')).toBe('unrelated')
      unlinkSync(foreign)
      await restored.discard()
      expect(existsSync(t.downloads)).toBe(false)
      expect(readdirSync(dirname(t.shortcut))).toEqual([])
      expect((await t.inspect()).ready).toBe(false)
    })
  })

  test('an interrupted transfer can be reclaimed before or during ZIP publication', async () => {
    await fixture(async (_f, t) => {
      await t.enroll()
      const receipt = join(t.downloads, 'pending.json')
      const held = join(root, 'held')
      const download = async () =>
        (await t.inspect()).download(new AbortController().signal, () => {
          // Keep the real inode and its pre-transfer receipt across unwinding.
          const { partial } = JSON.parse(readFileSync(receipt, 'utf8'))
          renameSync(join(t.cache, partial), held)
          writeFileSync(t.lock, 'busy')
          throw Error('interrupted')
        })
      for (const published of [false, true]) {
        await expect(download()).rejects.toThrow()
        const record = JSON.parse(readFileSync(receipt, 'utf8'))
        const partial = join(t.cache, record.partial)
        renameSync(held, partial)
        if (published) linkSync(partial, t.archive)
        await expect(t.inspect()).rejects.toThrow()
        expect(existsSync(partial)).toBe(true)
        unlinkSync(t.lock)
        if (!published) {
          renameSync(partial, held)
          writeFileSync(partial, 'replacement', { mode: 0o600 })
          await expect(t.inspect()).rejects.toThrow()
          expect(readFileSync(partial, 'utf8')).toBe('replacement')
          unlinkSync(partial)
          renameSync(held, partial)
        }
        expect((await t.inspect()).ready).toBe(false)
        expect(existsSync(partial)).toBe(false)
        expect(readdirSync(t.downloads)).toEqual([])
      }
      const foreign = join(t.downloads, '.transfer-unknown')
      dir(foreign)
      writeFileSync(join(foreign, 'download'), 'unrecognized')
      await expect(t.inspect()).rejects.toThrow()
      expect(readFileSync(join(foreign, 'download'), 'utf8')).toBe('unrecognized')
      renameSync(foreign, held)
      const retry = await t.inspect()
      expect(await retry.download(new AbortController().signal, () => {})).toBe(true)
      expect(t.events).toEqual(['transfer', 'transfer', 'transfer', 'fetch'])
    })
  })

  test('a crash after offline fetch retires only the recorded archive and shortcut', async () => {
    await fixture(async (_f, t) => {
      await t.enroll()
      const fetch = t.owner.fetch.bind(t.owner)
      t.owner.fetch = async (...args) => {
        await fetch(...args)
        writeFileSync(t.lock, 'busy')
        throw Error('interrupted before pending receipt')
      }
      const offer = await t.inspect()
      await expect(offer.download(new AbortController().signal, () => {})).rejects.toThrow()
      expect(existsSync(t.shortcut)).toBe(true)
      unlinkSync(t.lock)
      expect((await t.inspect()).ready).toBe(false)
      expect(readdirSync(t.downloads)).toEqual([])
      expect(readdirSync(dirname(t.shortcut))).toEqual([])
      expect(t.events).toEqual(['transfer', 'fetch'])
    })
  })

  test('refuse a changed cache, replacement inode, symlink and altered receipt', async () => {
    await fixture(async (f, t) => {
      await t.enroll()
      const offer = await t.inspect()
      await offer.download(new AbortController().signal, () => {})
      const restart = () =>
        offer.restart(
          () => true,
          async () => 'kept-open',
          Date.now() + 60_000,
        )
      const backup = join(root, 'saved')
      renameSync(t.archive, backup)
      symlinkSync(backup, t.archive)
      await expect(restart()).rejects.toThrow()
      unlinkSync(t.archive)
      writeFileSync(t.archive, zip, { mode: 0o600 })
      await expect(offer.discard()).rejects.toThrow()
      expect(readFileSync(t.archive)).toEqual(zip)
      unlinkSync(t.archive)
      renameSync(backup, t.archive)
      writeFileSync(f.receipt, '{}')
      await expect(restart()).rejects.toThrow()
      writeFileSync(f.receipt, JSON.stringify(f.tab))
      writeFileSync(t.archive, Buffer.alloc(zip.length))
      await expect(restart()).rejects.toThrow(/digest/)
      await expect(t.inspect()).rejects.toThrow(/digest/)
      expect(existsSync(t.downloads)).toBe(false)
      expect(t.events).toEqual(['transfer', 'fetch'])
    })
  })

  test('a newer authorization retires the superseded download without arming a restart', async () => {
    await fixture(async (f, t) => {
      await t.enroll()
      const offer = await t.inspect()
      await offer.download(new AbortController().signal, () => {})
      const newer = { ...t.discovery, revision: t.discovery.revision + 1, digest: 'ba'.repeat(32) }
      t.approve(newer)
      await t.trust(newer)
      const replacement = await t.installer.inspect(target, newer)
      expect(replacement.ready).toBe(false)
      expect(existsSync(t.archive)).toBe(false)
      await replacement.download(new AbortController().signal, () => {})
      await replacement.discard()
      expect(existsSync(t.downloads)).toBe(false)
      expect(readFileSync(f.receipt, 'utf8')).toBe(JSON.stringify(f.tab))
      expect(t.events).toEqual(['transfer', 'fetch', 'transfer', 'fetch'])
    })
  })

  test('expiry after a new check removes the verified download, not the user’s other files', async () => {
    await fixture(async (f, t) => {
      await t.enroll()
      let clock = Date.now()
      let view!: UpdateView
      const app = new DesktopUpdates({
        version,
        profile: f.profile,
        appPath: root,
        config,
        runtime: async () => mac,
        now: () => clock,
        installer: t.installer,
        request: async () => new Response(t.bytes),
        changed: (next) => {
          view = next
        },
        openExternal: async () => {
          throw Error('Unexpected browser')
        },
      })
      const file = join(f.profile, 'user.zip')
      writeFileSync(file, zip)
      try {
        await app.start()
        await app.check()
        await app.act(view.offer!.id, 'download', {
          idle: () => true,
          retrySave: async () => false,
          shutdown: async () => {
            throw Error('No restart')
          },
        })
        await app.check()
        expect(view.offer?.install?.phase).toBe('ready')
        clock = t.discovery.expiresAt
        app.resume()
        expect(view.offer).toBeNull()
      } finally {
        await app.stop()
      }
      expect(t.events).toEqual(['transfer', 'fetch'])
      expect(existsSync(t.downloads)).toBe(false)
      expect(readFileSync(file)).toEqual(zip)
    })
  })

  test('a failed save and save retry cannot authorize replacement; a fresh action waits for exit', async () => {
    await fixture(async (f, t) => {
      await t.enroll()
      let view!: UpdateView
      const app = new DesktopUpdates({
        version,
        profile: f.profile,
        appPath: root,
        config,
        runtime: async () => mac,
        installer: t.installer,
        request: async () => new Response(t.bytes),
        changed: (next) => {
          view = next
        },
        openExternal: async () => {
          throw Error('Unexpected browser')
        },
      })
      let saved = false
      const shutdown = new ShutdownCoordinator({
        pauseAdmission() {},
        confirmTasks: async () => false,
        sealAdmission() {},
        flushEdits: async () =>
          saved ? { status: 'saved' } : { status: 'unknown', reason: 'fixture' },
        flushWorkspace: async () => ({ status: 'saved' }),
        recover: async () => {
          throw Error('No Quit anyway')
        },
        async cleanup() {
          await app.stop()
          t.events.push('drain')
        },
        report(error) {
          throw error
        },
        exit(code) {
          t.events.push(`closing ${code}`)
        },
      })
      const act = (action: UpdateAction) =>
        app.act(view.offer!.id, action, {
          idle: () => true,
          shutdown: (done, current) => shutdown.requestUpdate(current, done),
          retrySave: async () => (saved = true),
        })
      try {
        await app.start()
        await app.check()
        expect(view.offer?.install?.phase).toBe('available')
        expect(t.events).toEqual([])
        await act('update-now')
        expect(view.offer?.install?.phase).toBe('unsaved')
        expect(existsSync(t.lock)).toBe(false)
        await act('retry-save')
        expect(view.offer?.install?.phase).toBe('ready')
        expect(t.events).toEqual(['transfer', 'fetch', 'watch'])
        await act('restart')
        expect(t.events).toEqual(['transfer', 'fetch', 'watch', 'watch', 'drain', 'closing 0'])
        expect(existsSync(t.lock)).toBe(true)
        expect(f.child.exitCode).toBeNull()
        f.child.stdin.end()
        await t.owner.settled()
        expect(t.events.slice(-4)).toEqual(['exit', 'retain', 'upgrade', 'verified'])
        expect(existsSync(t.lock)).toBe(false)
        expect(lstatSync(t.archive).isFile()).toBe(true) // Not a health receipt.
        expect(JSON.parse(readFileSync(f.marker, 'utf8')).version).toBe(version)
      } finally {
        await app.stop()
      }
    })
  })

  test('lost consent, overlapping watches and incorrect receipts never reach the cask', async () => {
    await fixture(async (_f, t) => {
      await t.enroll()
      const offer = await t.inspect()
      await offer.download(new AbortController().signal, () => {})
      const deadline = Date.now() + 60_000
      await expect(
        offer.restart(
          () => true,
          async (done) => {
            await done(() => false)
            return 'closing'
          },
          deadline,
        ),
      ).rejects.toThrow()
      expect(existsSync(t.lock)).toBe(false)
      const original = t.owner.watch.bind(t.owner)
      let held!: BrewPackage
      t.owner.watch = async (candidate, attempt, limit) => {
        held = candidate
        return original(candidate, attempt, limit)
      }
      await offer.restart(
        () => true,
        async () => 'closing',
        deadline,
      )
      expect(existsSync(t.lock)).toBe(false)
      await expect(original(held, 'too late', Date.now() - 1)).rejects.toThrow()
      const watcher = await original(held, 'first', deadline)
      await expect(original(held, 'second', deadline)).rejects.toThrow()
      await expect(offer.discard()).rejects.toThrow()
      await expect(watcher.drained('other')).rejects.toThrow()
      await expect(watcher.drained('first')).rejects.toThrow()
      expect(existsSync(t.lock)).toBe(false)
      expect(t.events).not.toContain('upgrade')
    })
  })

  test('a restored download still needs a working cask runtime before requesting shutdown', async () => {
    await fixture(async (_f, t) => {
      await t.enroll()
      const offer = await t.inspect()
      await offer.download(new AbortController().signal, () => {})
      const restored = await t.inspect()
      expect(restored.ready).toBe(true)
      t.supervisor.prepare = async () => {
        throw Error('Unsupported Homebrew runtime')
      }
      await expect(
        restored.restart(
          () => true,
          async () => {
            t.events.push('shutdown')
            return 'closing'
          },
          Date.now() + 60_000,
        ),
      ).rejects.toThrow('Unsupported Homebrew runtime')
      expect(t.events).toEqual(['transfer', 'fetch'])
      expect(existsSync(t.lock)).toBe(false)
      expect(readFileSync(t.archive)).toEqual(zip)
    })
  })

  test('ordinary exit without a drain receipt releases the watcher, not the upgrade', async () => {
    await fixture(async (f, t) => {
      await t.enroll()
      const offer = await t.inspect()
      await offer.download(new AbortController().signal, () => {})
      const earlyExit = once(f.child, 'exit')
      await expect(
        offer.restart(
          () => true,
          async (done) => {
            f.child.stdin.end()
            await earlyExit
            await expect.poll(() => existsSync(t.lock)).toBe(false)
            await done(() => true)
            return 'closing'
          },
          Date.now() + 60_000,
        ),
      ).rejects.toThrow()
      expect(t.events).toEqual(['transfer', 'fetch', 'watch', 'exit'])
      expect(readFileSync(t.archive)).toEqual(zip)
    })
  })

  for (const failure of [
    'registration revoked',
    'revision advanced',
    'receipt replaced',
    'command returned without switching',
  ]) {
    test(`after exit: ${failure} requires recovery, never a blind second attempt`, async () => {
      await fixture(async (f, t) => {
        await t.enroll()
        const offer = await t.inspect()
        await offer.download(new AbortController().signal, () => {})
        t.supervisor.retain = async () => {
          if (failure === 'registration revoked') unlinkSync(f.marker)
          if (failure === 'revision advanced')
            await t.trust({ ...t.discovery, revision: t.discovery.revision + 1 })
          if (failure === 'receipt replaced') {
            renameSync(f.receipt, join(root, 'original'))
            writeFileSync(f.receipt, JSON.stringify(f.tab))
          }
        }
        t.supervisor.prepare = async () => async () => {
          t.events.push('upgrade')
        }
        await offer.restart(
          () => true,
          async (done) => {
            await done(() => true)
            return 'closing'
          },
          Date.now() + 60_000,
        )
        f.child.stdin.end()
        await expect(t.owner.settled()).rejects.toThrow()
        expect(t.events.at(-1)).toBe('recovery')
        expect(t.events.includes('upgrade')).toBe(failure === 'command returned without switching')
        expect(existsSync(t.lock)).toBe(true)
        await expect(offer.discard()).rejects.toThrow()
        expect(readFileSync(t.archive)).toEqual(zip)
      })
    })
  }
})
