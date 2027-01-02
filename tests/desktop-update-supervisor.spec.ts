import { expect, test } from '@playwright/test'
import { buildSupervisor, stageSupervisor } from './desktop-update-supervisor.helpers'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  chmodSync,
  chownSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import {
  DetachedBrewOwner,
  frames,
  verifySupervisor,
} from '../src/main/desktop-updates/homebrew/channel'
import { BrewInstaller } from '../src/main/desktop-updates/homebrew/installer'
import { brewFeedName, desktopFeedEndpoint } from '../src/main/desktop-updates/discovery/source'
import { DesktopUpdateStore } from '../src/main/desktop-updates/store'
import {
  dir,
  key,
  signedBundle,
  signedRefresh,
  version,
  withBrewCopy,
  type BrewFixture,
} from './desktop-update-brew.helpers'
import { build } from './desktop-updates.helpers'

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const zip = Buffer.from('local transfer only')
const next = '1.2.4'
const target = {
  ...build(next, { platform: 'darwin', requirements: { minimumMacOS: '26.0' } }),
  size: zip.length,
  sha256: sha(zip),
  upgradeFrom: version,
}
let tools: string
let binary: string

test('supervisor input rejects partial, oversized and non-object messages', async () => {
  for (const data of ['{}', 'null\n', '[]\n', '"hello"\n', 'x'.repeat(16_385)])
    await expect(frames(Readable.from([Buffer.from(data)])).next()).rejects.toThrow()
})

type Scenario = {
  launch?:
    | 'healthy'
    | 'denied'
    | 'unknown'
    | 'bad-health'
    | 'lost-health'
    | 'stale'
    | 'cleanup'
    | 'terminal'
    | 'wrong-peer'
    | 'early-exit'
  fault?: 'before' | 'mixed' | 'after' | 'lost-owner' | 'runtime'
}

async function prepare(root: string, f: BrewFixture, scenario: Scenario) {
  const { kit, pins } = stageSupervisor(f, tools)
  if (scenario.fault === 'lost-owner') writeFileSync(join(kit, 'interrupt'), '')
  writeFileSync(join(kit, 'case.json'), JSON.stringify({ ...scenario, key, pid: f.copy.pid }))
  const eventsPath = join(kit, 'events')
  writeFileSync(eventsPath, '')
  const events = () => readFileSync(eventsPath, 'utf8').trim().split('\n').filter(Boolean)
  const marker = join(f.profile, 'homebrew-enrollment.json')
  const lock = join(f.profile, 'homebrew-install.lock')
  const journal = join(kit, 'transaction')
  const appBackup = join(kit, 'previous.app')
  const roomBackup = join(kit, 'previous.receipt')
  const phase = () => JSON.parse(readFileSync(journal, 'utf8').split('\n')[2]).phase
  const sourceReceipt = readFileSync(f.receipt)
  const data = join(f.profile, 'unrelated')
  writeFileSync(data, 'catalog, edits and original photos are not installer files')
  const staged = join(root, 'new/Irodori.app')
  const to = f.publish(next, signedBundle(staged, next, binary), target.sha256)
  const discovery = {
    installed: version,
    digest: 'ae'.repeat(32),
    revision: 9,
    issuedAt: Date.now() - 1_000,
    expiresAt: Date.now() + 600_000,
  }
  const proof = join(f.tap, 'Upgrades', `${discovery.digest}.json`)
  dir(dirname(proof))
  const refresh = signedRefresh(f, discovery, target, to, pins)
  const { digest, revision, expiresAt } = discovery
  await new DesktopUpdateStore(f.profile).save({
    lastLaunch: version,
    trusted: { digest, revision, expiresAt },
  })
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
  const download = () => offer.download(new AbortController().signal, () => {})
  const restart = () =>
    offer.restart(
      () => true,
      async (drained) => {
        await drained(() => true)
        expect(events()).toEqual(['fetch', 'done'])
        expect(existsSync(lock)).toBe(true)
        expect(existsSync(journal)).toBe(false)
        const exited = once(f.child, 'exit')
        f.child.stdin.end()
        await exited
        return 'closing'
      },
      Date.now() + 60_000,
    )
  const recover = async (mode = '--recover') => {
    const child = spawn(join(kit, 'node'), ['owner.mjs', mode], {
      cwd: kit,
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: 15_000,
    })
    child.stderr.resume()
    return (await once(child, 'close'))[0]
  }
  const completed = async () => {
    await expect
      .poll(() => events().slice(2), { timeout: 15_000 })
      .toContainEqual(expect.stringMatching(/^(done|stopped:)/))
    await expect.poll(() => existsSync(join(kit, 'dispatch.sock'))).toBe(false)
  }
  const clean = (expected: string) => {
    expect(JSON.parse(readFileSync(marker, 'utf8')).version).toBe(expected)
    expect(JSON.parse(readFileSync(f.receipt, 'utf8')).source.version).toBe(expected)
    for (const path of [
      lock,
      journal,
      join(kit, 'transaction.completed'),
      appBackup,
      roomBackup,
      join(kit, 'data.guard'),
      join(kit, 'cask.running'),
      join(f.profile, 'homebrew-cache/downloads'),
      join(f.profile, 'homebrew-cache/Cask/irodori--1.2.4.zip'),
    ])
      expect(lstatSync(path, { throwIfNoEntry: false }), path).toBeUndefined()
    expect(readFileSync(data, 'utf8')).toContain('catalog, edits and original photos')
  }
  return {
    kit,
    events,
    download,
    offer,
    restart,
    recover,
    completed,
    clean,
    phase,
    marker,
    lock,
    journal,
    proof,
    appBackup,
    roomBackup,
    sourceReceipt,
    pins,
  }
}

async function fixture(
  scenario: Scenario,
  run: (f: BrewFixture, t: Awaited<ReturnType<typeof prepare>>) => Promise<void>,
) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'irodori-supervisor-'))
  try {
    await withBrewCopy(root, async (f) => run(f, await prepare(root, f, scenario)))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test.describe('independent APFS installation and recovery', () => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Apple Silicon only.')
  test.beforeAll(async () => {
    test.setTimeout(120_000)
    tools = await buildSupervisor('desktop-update-supervisor')
    binary = join(tools, 'debug/examples/brew-rehearsal')
  })

  test('a detached owner waits for drain AND native exit, grants data once and retires only on health', async () => {
    await fixture({ launch: 'healthy' }, async (_f, t) => {
      expect(await t.download()).toBe(true)
      await t.restart()
      await t.completed()
      expect(t.events(), t.events().join(',')).toContain('granted')
      await expect.poll(t.events).toContain('acknowledged')
      expect(t.events().filter((s) => s === 'upgrade')).toHaveLength(1)
      t.clean(next)
    })
  })

  test('a definite refusal before data access restores both original trees', async () => {
    await fixture({ launch: 'denied' }, async (f, t) => {
      // Even admin-group write access is unsafe for the private Caskroom.
      const parent = dirname(f.room)
      if (process.getgroups!().includes(80)) chownSync(parent, process.getuid!(), 80)
      chmodSync(parent, 0o775)
      await expect(t.download()).rejects.toThrow(/ownership/)
      expect(t.events()).toEqual([])
      chmodSync(parent, 0o700)
      const sourceMark = '0081;6b27b7d4;;12345678-9abc-4def-8123-456789abcdef'
      execFileSync('/usr/bin/xattr', ['-w', 'com.apple.quarantine', sourceMark, f.bundle])
      await t.download()
      await t.restart()
      await t.completed()
      expect(t.events()).toEqual(['fetch', 'done', 'upgrade', 'dispatch', 'done'])
      expect(readFileSync(f.receipt)).toEqual(t.sourceReceipt)
      expect(
        execFileSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', f.bundle], {
          encoding: 'utf8',
        }).trim(),
      ).toBe(sourceMark)
      t.clean(version)
    })
  })

  test('a rejected drain or changed helper never installs on quit', async () => {
    await fixture({}, async (f, t) => {
      await t.download()
      await t.offer.restart(
        () => true,
        async () => 'kept-open',
        Date.now() + 60_000,
      )
      expect(existsSync(t.lock)).toBe(false)
      await expect(verifySupervisor(t.kit, { ...t.pins, node: '1'.repeat(64) })).rejects.toThrow()
      f.child.stdin.end()
      expect(t.events()).not.toContain('upgrade')
      expect(existsSync(t.journal)).toBe(false)
    })
  })

  for (const launch of ['unknown', 'wrong-peer', 'lost-health', 'bad-health', 'stale'] as const) {
    test(`${launch}: no rollback or retirement on ambiguous dispatch or after data access`, async () => {
      await fixture({ launch }, async (f, t) => {
        await t.download()
        await t.restart()
        await t.completed()
        const preGrant = launch === 'unknown' || launch === 'wrong-peer'
        expect(t.phase()).toHaveProperty(preGrant ? 'Launching' : 'Guarded')
        expect(existsSync(join(t.kit, 'data.guard'))).toBe(!preGrant)
        expect(t.events().includes('granted')).toBe(!preGrant)
        expect(await t.recover()).not.toBe(0)
        expect(JSON.parse(readFileSync(f.receipt, 'utf8')).source.version).toBe(next)
        expect(JSON.parse(readFileSync(t.marker, 'utf8')).version).toBe(version)
        expect(existsSync(t.appBackup) && existsSync(t.roomBackup)).toBe(true)
        expect(t.events().filter((s) => s === 'upgrade')).toHaveLength(1)
      })
    })
  }

  test('a confirmed exit of the exact candidate before admission restores the verified pair', async () => {
    await fixture({ launch: 'early-exit' }, async (f, t) => {
      await t.download()
      await t.restart()
      await t.completed()
      expect(t.events()).toContain('editor exit 0')
      expect(t.events()).not.toContain('granted')
      expect(readFileSync(f.receipt)).toEqual(t.sourceReceipt)
      t.clean(version)
    })
  })

  for (const fault of ['lost-owner', 'runtime'] as const) {
    test(`${fault} failure after retention cannot authorize a cask command`, async () => {
      await fixture({ fault }, async (f, t) => {
        await t.download()
        await t.restart()
        await t.completed()
        expect(t.events()).toContain(
          fault === 'runtime' ? 'stopped: runtime changed' : 'interrupted',
        )
        expect(t.events()).not.toContain('upgrade')
        expect(existsSync(join(t.kit, 'cask.running'))).toBe(false)
        expect(t.phase()).toHaveProperty('Switching')
        expect(readFileSync(f.receipt)).toEqual(t.sourceReceipt)
        expect(await t.recover()).toBe(0)
        t.clean(version)
      })
    })
  }

  for (const fault of ['before', 'after', 'mixed'] as const) {
    test(`${fault} switch interruption reconciles disk without replaying Homebrew`, async () => {
      await fixture({ fault, launch: 'denied' }, async (f, t) => {
        await t.download()
        await t.restart()
        await t.completed()
        expect(t.phase()).toHaveProperty('Switching')
        const result = await t.recover()
        expect(t.events().filter((s) => s === 'upgrade')).toHaveLength(1)
        if (fault === 'mixed') {
          expect(result).not.toBe(0)
          expect(existsSync(t.appBackup) && existsSync(t.roomBackup)).toBe(true)
          expect(t.events()).not.toContain('dispatch')
        } else {
          expect(result, t.events().join(',')).toBe(0)
          expect(readFileSync(f.receipt)).toEqual(t.sourceReceipt)
          t.clean(version)
        }
      })
    })
  }

  test('a pending writer, new revision, revoked transition or replaced ZIP blocks independent launch', async () => {
    await fixture({ fault: 'after', launch: 'denied' }, async (f, t) => {
      await t.download()
      await t.restart()
      await t.completed()
      const writer = join(t.kit, 'cask.running')
      writeFileSync(writer, 'uncertain')
      expect(await t.recover()).not.toBe(0)
      unlinkSync(writer)
      expect(await t.recover('--cleanup')).not.toBe(0)
      const state = new DesktopUpdateStore(f.profile)
      await state.open()
      const trusted = state.current.trusted!
      await state.save({ trusted: { ...trusted, revision: trusted.revision + 1 } })
      expect(await t.recover()).not.toBe(0)
      await state.save({ trusted })
      renameSync(t.proof, `${t.proof}.held`)
      expect(await t.recover()).not.toBe(0)
      renameSync(`${t.proof}.held`, t.proof)
      const downloads = join(f.profile, 'homebrew-cache/downloads')
      const archive = join(
        downloads,
        JSON.parse(readFileSync(join(downloads, 'pending.json'), 'utf8')).name,
      )
      renameSync(archive, `${archive}.held`)
      writeFileSync(archive, zip, { mode: 0o600 })
      expect(await t.recover()).not.toBe(0)
      expect(t.events()).not.toContain('dispatch')
      expect(t.phase()).toHaveProperty('Switching')
      expect(existsSync(t.appBackup) && existsSync(t.roomBackup)).toBe(true)
    })
  })

  for (const mode of ['admit', '--cleanup', '--recover']) {
    test(`${mode} resumes terminal cleanup only with the original lock or after its unlink`, async () => {
      await fixture({ launch: 'terminal' }, async (f, t) => {
        await t.download()
        await t.restart()
        await t.completed()
        const proof = join(t.kit, 'transaction.completed')
        expect(readFileSync(proof, 'utf8')).toBe('unrelated')
        expect(t.phase()).toHaveProperty('Healthy')
        expect(existsSync(t.appBackup) || existsSync(t.roomBackup)).toBe(false)
        // Recreate the two crash boundaries with the real terminal journal.
        unlinkSync(proof)
        renameSync(t.journal, proof)
        const held = `${t.lock}.held`
        renameSync(t.lock, held)
        writeFileSync(t.lock, readFileSync(held), { mode: 0o600 })
        expect(await t.recover('--cleanup')).not.toBe(0)
        expect(readFileSync(t.lock)).toEqual(readFileSync(held))
        unlinkSync(t.lock)
        if (mode !== '--recover') renameSync(held, t.lock)
        if (mode === 'admit') {
          const enter = () =>
            execFileSync(join(f.bundle, 'Contents/MacOS/Irodori'), ['editor'], {
              cwd: t.kit,
              input: '',
              stdio: 'pipe',
              timeout: 10_000,
              encoding: 'utf8',
            })
          expect(JSON.parse(enter())).toEqual({ event: 'normal' })
          writeFileSync(t.lock, 'unexplained', { mode: 0o600 })
          expect(enter).toThrow()
          expect(await t.recover()).not.toBe(0)
          expect(readFileSync(t.lock, 'utf8')).toBe('unexplained')
          unlinkSync(t.lock)
        } else expect(await t.recover(mode)).toBe(0)
        t.clean(next)
        expect(t.events().filter((s) => s === 'dispatch')).toHaveLength(1)
      })
    })
  }

  test('unknown residue stops cleanup; a later recovery only retires the original backup', async () => {
    await fixture({ launch: 'cleanup' }, async (_f, t) => {
      await t.download()
      await t.restart()
      await t.completed()
      expect(t.phase()).toHaveProperty('Healthy')
      const occupied = join(t.kit, 'cleanup-0')
      expect(readFileSync(occupied, 'utf8')).toBe('unrelated')
      unlinkSync(occupied)
      const foreign = join(t.appBackup, 'foreign')
      writeFileSync(foreign, 'untouched')
      expect(await t.recover()).not.toBe(0)
      expect(readFileSync(foreign, 'utf8')).toBe('untouched')
      unlinkSync(foreign)
      expect(await t.recover('--cleanup')).toBe(0)
      t.clean(next)
      expect(t.events().filter((s) => s === 'dispatch')).toHaveLength(1)
    })
  })
})
