import { expect, test } from '@playwright/test'
import {
  chmodSync,
  cpSync,
  existsSync,
  readFileSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { verifyDesktopFeed } from '../src/main/desktop-releases'
import { selectDesktopUpdate } from '../src/main/desktop-update-runtime'
import {
  action,
  buildHelper,
  expires,
  fixture,
  healthy,
  metadataPin,
  now,
  saved,
  signMetadata,
  slot,
  version,
} from './desktop-update-helper.helpers'
import { feed, linux } from './desktop-updates.helpers'

test.beforeAll(() => {
  test.setTimeout(120_000)
  buildHelper()
})

test('signed manual offers and installable fixtures cannot substitute for each other', async () => {
  await fixture('Bazzite', async (f) => {
    const manual = signMetadata(Buffer.from(JSON.stringify(feed(now))))
    const verified = verifyDesktopFeed(manual, [metadataPin], 1, now)
    const runtime = {
      platform: linux.platform,
      arch: 'x64',
      distribution: linux.requirements.distribution,
      definitions: new Set([
        `GLIBC_${linux.requirements.minimumGlibc}`,
        `GLIBCXX_${linux.requirements.minimumGlibcxx}`,
        `CXXABI_${linux.requirements.minimumCxxabi}`,
      ]),
    } as const
    expect(selectDesktopUpdate(verified, '0.3.8', runtime, 'manual')).toMatchObject({
      version: '0.3.10',
      installation: 'manual',
    })
    expect(manual.length).toBeLessThanOrEqual(8192) // Refuse the schema, not an oversized proof.
    await f.start({ Stage: { proof: manual.toString('hex') } }).done(1)
    f.noStaging()

    const installable = await f.stage(f.offer({ patch: 10 }))
    const proof = Buffer.from(installable.proof, 'hex')
    expect(() => verifyDesktopFeed(proof, [metadataPin], 1, now)).toThrow('Invalid desktop feed.')
  })
})

test('only a pinned, explicit, forward, compatible fixture may start a transfer', async () => {
  await fixture('Bazzite', async (f) => {
    await f.start('Probe', 2).done(1)
    await f.start({ Stage: { proof: f.offer().proof, path: '../downloads' } }).done(1)
    await f.start({ Run: 'editor' }).done(1)
    const invalid = [
      f.offer({ badKey: 'metadata' }),
      f.offer({ patch: 7 }),
      f.offer({ patch: 8 }),
      ...[
        { schema: 'irodori-desktop-v1' },
        { installation: 'manual' },
        { installation: 'other' },
        { from: f.build(7) },
        { revision: 0 },
        { issued: now + 1 },
        { expires: now },
        { expires: now + 31 * 86400_000 },
        { command: 'editor' },
        ...[
          { platform: 'future-win32' },
          { arch: 'arm64' },
          { runtime: 'unknown' },
          { protocol: 2 },
          { helper: '0.2.0' },
          { strategy: 'unknown' },
        ].map((change) => ({ target: { ...f.target, ...change } })),
      ].map((metadata) => f.offer({ metadata })),
      ...[{ name: 'latest' }, { files: 5 }, { size: 65537 }, { unpacked: 32769 }].map((archive) =>
        f.offer({ archive }),
      ),
    ]
    for (const { proof } of invalid) await f.start({ Stage: { proof } }).done(1)
    f.noStaging()
    const path = f.path('fixture.json')
    const portable = JSON.parse(readFileSync(path, 'utf8'))
    portable.schema = 'portable'
    writeFileSync(path, JSON.stringify(portable))
    expect(await f.start({ Stage: { proof: f.offer().proof } }).done(1)).toContain('not a managed')
  })
})

test('exact signed archive and fixed tree grammar are checked before any extraction', async () => {
  await fixture('Bazzite', async (f) => {
    let revision = 1
    for (const changes of [
      { badKey: 'archive' },
      { archive: { sha256: '0'.repeat(64) } },
      { archive: { size: 100 } },
      { archive: { unpacked: 5 } },
      { metadata: { to: { ...f.build(9), tree: f.build(8).tree } } },
      ...[
        { path: '../unrelated' },
        { path: '/editor' },
        { path: 'a\\b' },
        { path: 'editor' },
        { path: 'EDITOR' },
        { mode: 0o4755 },
        { kind: 'symlink' },
        { kind: 'fifo' },
        { kind: 'hardlink' },
        { text: JSON.stringify({ version: version(10), target: f.target }) },
      ].map((change) => {
        const entries = f.entries(9)
        Object.assign(entries[0], change)
        return { entries }
      }),
    ]) {
      const p = f.offer({ revision: revision++, ...changes })
      const s = await f.transfer(p)
      s.send({ Archive: p.bytes.toString('hex') })
      await s.done(1)
      f.noStaging()
    }
    const p = f.offer({ revision })
    for (const data of [p.bytes.subarray(1), Buffer.alloc(p.bytes.length)]) {
      const s = await f.transfer(p)
      s.send({ Archive: data.toString('hex') })
      expect(await s.done(1)).toContain('archive identity')
      f.noStaging()
    }
  })
})

test('cancel, Later, discard, expiry and signed supersession keep one slot and a durable floor', async () => {
  await fixture('Bazzite', async (f) => {
    const p = f.offer()
    await f.start({ Inspect: { proof: p.proof } }).done('available')
    f.noStaging()
    f.os({ free: 128 * 1024 })
    expect(await f.start({ Stage: { proof: p.proof } }).done(1)).toContain('insufficient space')
    f.noStaging()
    f.os()
    const cancel = await f.transfer(p)
    cancel.send('Cancel')
    await cancel.done('cancelled')
    f.noStaging()
    for (const revision of [p.revision - 1, p.revision]) {
      const { proof } = f.offer({ revision, patch: 10 })
      expect(await f.start({ Stage: { proof } }).done(1)).toContain('rollback')
    }
    await (await f.transfer(p)).done(1) // EOF without a transfer
    f.noStaging()
    await f.stage(p)
    await f.start({ Later: { offer: p.offer } }).done('ready')
    await f.start({ Inspect: { proof: p.proof } }).done('ready')
    await f.start('Probe').done('normal-launch')
    await f.start('Recover').done('ready')
    f.checkTree(8)
    const newer = f.offer({ patch: 10 })
    for (const supersede of [undefined, 'wrong']) {
      await f.start({ Stage: { proof: newer.proof, supersede } }).done(1)
      f.checkTree(9, false)
    }
    await f.stage(newer, p.offer)
    expect(existsSync(f.path(slot(9)))).toBe(false)
    await f.start({ Discard: { offer: p.offer } }).done(1)
    await f.start({ Watch: { offer: p.offer } }).done(1)
    f.checkTree(10, false)
    await f.start({ Discard: { offer: newer.offer } }).done('discarded')
    f.noStaging(10)
    await f.stage(newer)
    f.os({ now: expires })
    await f.start('Recover').done('discarded')
    f.noStaging(10)
  })
})

test('one live watch, no consent from quit, task completion, save retry, stale action or EOF', async () => {
  await fixture('Bazzite', async (f) => {
    const p = await f.stage()
    const first = await f.arm()
    for (const op of [
      'Probe',
      'Recover',
      { Watch: { offer: p.offer } },
      { Discard: { offer: p.offer } },
    ]) {
      expect(await f.start(op).done(1)).toContain('busy')
    }
    await first.done(1)
    for (const bad of [
      { action: 'Quit' },
      { action: 'Later' },
      { idle: false },
      { exclusive: false },
      { warnings_shown: false },
      { ticket: first.ticket },
    ]) {
      const s = await f.arm()
      expect(s.ticket.attempt).not.toBe(first.ticket.attempt)
      s.send({ ...action(s.ticket), ...bad })
      s.send(action(s.ticket)) // a late success cannot restart this attempt
      await s.done(1)
    }
    for (const change of [
      { reason: 'QuitAnyway' },
      { reason: 'Quit' },
      { saved: false },
      { drained: false },
      { retried: true },
      { idle: false },
    ]) {
      const s = await f.drain()
      f.exited()
      s.send({ ...saved(s.ticket), ...change })
      s.send(saved(s.ticket))
      await s.done(1)
      f.os()
    }
    for (const field of ['attempt', 'offer', 'installation', 'profile', 'process']) {
      const s = await f.drain()
      f.exited()
      s.send(saved({ ...s.ticket, [field]: field === 'process' ? 77 : 'wrong' }))
      await s.done(1)
      f.os()
    }
    const eof = await f.drain()
    f.exited()
    await eof.done(1)
    await f.start('Recover').done('ready')
    f.checkTree(8)
    f.checkTree(9, false)
  })
})

test('a stale action or changed candidate cannot ask the editor to drain', async () => {
  await fixture('Bazzite', async (f) => {
    await f.stage()
    for (const change of [{ now: now + 120_001 }, { now: now - 1 }, { free: 0 }]) {
      f.os()
      const s = await f.arm()
      f.os(change)
      s.send(action(s.ticket))
      expect(await s.done(1)).toContain('stale handoff or insufficient space')
      expect(f.phase()).toBe('Ready')
    }
    f.os()
    const expired = await f.arm()
    f.os({ now: expires })
    expired.send(action(expired.ticket))
    await expired.done('discarded')
    f.noStaging()

    f.os()
    await f.stage()
    const s = await f.arm()
    writeFileSync(f.path(slot(9), 'helper'), 'changed')
    s.send(action(s.ticket))
    expect(await s.done(1)).toContain('changed tree')
    f.checkTree(8)
  })
})

test('main cannot assert process exit; fresh evidence, space, and validity are rechecked offline', async () => {
  await fixture('Bazzite', async (f) => {
    await f.stage()
    f.exited()
    await f.start({ Watch: { offer: f.offer().offer } }).done(1)
    for (const change of [
      { original: { Live: { handle: 108, version: version(8) } } },
      { original: { Exited: 109 } },
      { original: 'Unknown' },
      { busy: [version(9)] },
      { now: now + 120_001 },
      { now: now - 1 },
      { free: 128 * 1024 },
    ]) {
      f.os()
      await (await f.restart(change)).done(1)
      f.checkTree(8)
      expect(f.phase()).toBe('Ready')
    }
    f.os()
    await (await f.restart({ now: expires })).done('discarded')
    f.noStaging()
  })
})

test('archive, active, candidate and local trust changes during shutdown fail closed', async () => {
  for (const path of [
    'pending.fixture',
    join(slot(8), 'editor'),
    join(slot(9), 'helper'),
    'fixture.json',
    'journal',
  ]) {
    await fixture('Bazzite', async (f) => {
      await f.stage()
      const s = await f.drain()
      const changed = readFileSync(f.path(path))
      changed[changed.length - 1] ^= 1
      writeFileSync(f.path(path), changed)
      f.exited()
      s.send(saved(s.ticket))
      await s.done(1)
      expect(readFileSync(f.path('current'), 'utf8')).toBe(slot(8))
      expect(readFileSync(f.path(slot(8), 'build.json'), 'utf8')).toBe(f.entries(8)[0].text)
      expect(existsSync(f.path(slot(9)))).toBe(true)
    })
  }
})

test('no staging over an occupied slot; no sweeping or following links during cleanup', async () => {
  await fixture('Bazzite', async (f) => {
    const candidate = f.path(slot(9))
    symlinkSync('portable/Irodori', candidate)
    await f.start({ Stage: { proof: f.offer().proof } }).done(1)
    unlinkSync(candidate)
    const p = await f.stage()
    chmodSync(join(candidate, 'editor'), 0o755)
    await f.start({ Watch: { offer: p.offer } }).done(1)
    chmodSync(join(candidate, 'editor'), 0o700)
    writeFileSync(join(candidate, 'unowned'), 'keep')
    await f.start({ Discard: { offer: p.offer } }).done(1)
    expect(readFileSync(join(candidate, 'unowned'), 'utf8')).toBe('keep')
    f.checkTree(9, false)
    unlinkSync(join(candidate, 'unowned'))
    unlinkSync(join(candidate, 'NOTICE'))
    symlinkSync('../photos/original', join(candidate, 'NOTICE'))
    await f.start('Recover').done(1)
    expect(readFileSync(join(candidate, 'NOTICE'), 'utf8')).toBe('protected:photos/original')
  })
})

test.describe('Bazzite selector', () => {
  test('ten consecutive healthy offline upgrades match ten clean installations', async () => {
    await fixture('Bazzite', async (f) => {
      for (let patch = 9; patch <= 18; patch++) {
        const p = await f.stage(f.offer({ patch }))
        await f.start({ Later: { offer: p.offer } }).done('ready')
        const s = await f.grant(p)
        f.openData(patch)
        f.checkTree(patch - 1, false)
        expect(existsSync(f.path('pending.fixture'))).toBe(true)
        s.send(healthy(s.launch))
        await s.done('healthy')
        f.compareClean(p)
      }
    })
  })

  test('staging loss, interrupted journal and pre-switch crash cannot authorize', async () => {
    await fixture('Bazzite', async (f) => {
      f.os({ fault: 'staged' })
      const transfer = await f.transfer()
      transfer.send({ Archive: f.offer().bytes.toString('hex') })
      await transfer.done(86)
      f.os()
      await f.start('Recover').done('discarded')
      f.noStaging()
      await f.stage()
      for (const fault of ['write-switch', 'before-switch']) {
        f.os()
        await (await f.restart({ fault })).done(86)
        f.exited()
        await f.start('Recover').done('ready')
        expect(existsSync(f.path('journal.next'))).toBe(false)
        f.checkTree(8)
        f.checkTree(9, false)
      }
    })
  })

  test('recovery reclaims only the expected selector residue and never activates it', async () => {
    await fixture('Bazzite', async (f) => {
      await f.stage()
      await (await f.restart({ fault: 'before-switch' })).done(86)
      f.exited()
      const residue = f.path('current.next')
      writeFileSync(residue, slot(10), { mode: 0o600 })
      expect(await f.start('Recover').done(1)).toContain('unknown selector residue')
      expect(readFileSync(residue, 'utf8')).toBe(slot(10))
      f.checkTree(8)
      writeFileSync(residue, slot(9))
      await f.start('Recover').done('ready')
      expect(existsSync(residue)).toBe(false)
      f.checkTree(8)
      f.checkTree(9, false)
    })
  })

  test('recovery after a switch and denied first launch restores exactly once', async () => {
    await fixture('Bazzite', async (f) => {
      await f.stage()
      await (await f.restart({ fault: 'after-switch' })).done(86)
      f.checkTree(9)
      f.checkTree(8, false)
      expect(f.phase()).toHaveProperty('Switching')
      await f.start('Probe').done(1)
      f.exited({ launch: 'Denied', fault: 'restored' })
      await f.start('Recover').done(86)
      f.checkTree(8)
      f.exited()
      await f.start('Recover').done('restored')
      f.checkTree(8)
      f.checkTree(9, false)
      await f.start('Recover').done('ready')
      f.os()
      await (await f.restart({ launch: 'Exited' })).done('restored')
      f.checkTree(8)
    })
  })

  test('uncertainty about launch, running copies or identities preserves both trees', async () => {
    await fixture('Bazzite', async (f) => {
      await f.stage()
      await (await f.restart({ launch: 'Timeout' })).done('manual-recovery')
      f.exited({ launch: 'Denied' })
      await f.start('Recover').done('manual-recovery')
      await f.start('Probe').done(1)
      f.checkTree(9)
      f.checkTree(8, false)
    })
    await fixture('Bazzite', async (f) => {
      await f.stage()
      await (await f.restart({ fault: 'after-switch' })).done(86)
      f.exited({ launch: 'Denied', busy: [version(9)] })
      await f.start('Recover').done(1)
      f.exited({ launch: 'Denied' })
      writeFileSync(f.path(slot(8), 'NOTICE'), 'substitution')
      await f.start('Recover').done(1)
      f.checkTree(9)
      expect(readFileSync(f.path(slot(8), 'NOTICE'), 'utf8')).toBe('substitution')
    })
  })

  test('interrupted grant, durable guard and data changes never permit old startup', async () => {
    for (const fault of ['write-guard', 'guarded', 'write-health']) {
      await fixture('Bazzite', async (f) => {
        await f.stage()
        const s = await f.restart({ fault })
        const { ticket, build } = await s.next('starting')
        f.exited({ fault, busy: [build.version] })
        s.send({ ticket, build })
        if (fault === 'write-health') {
          const { grant } = await s.next('data-allowed')
          f.openData(9)
          s.send(healthy({ ticket, build, grant }))
        }
        await s.done(86)
        f.exited({ launch: 'Denied' })
        await f.start('Recover').done('manual-recovery')
        await f.start('Probe').done(1)
        expect(f.phase()).toHaveProperty(fault === 'write-guard' ? 'Launching' : 'Guarded')
        expect(existsSync(join(f.temp, 'catalog-schema'))).toBe(fault === 'write-health')
        f.checkTree(9)
        f.checkTree(8, false)
      })
    }
  })

  test('replaying a valid switching journal after migration cannot roll back', async () => {
    await fixture('Bazzite', async (f) => {
      await f.stage()
      await (await f.restart({ fault: 'after-switch' })).done(86)
      const stale = readFileSync(f.path('journal'))
      f.exited()
      const s = f.start('Recover')
      const { ticket, build } = await s.next('starting')
      f.exited({ busy: [build.version] })
      s.send({ ticket, build })
      await s.next('data-allowed')
      f.openData(9)
      s.child.kill('SIGKILL')
      await s.closed
      writeFileSync(f.path('journal'), stale)
      f.exited({ launch: 'Denied' })
      expect(await f.start('Recover').done(1)).toContain('conflicting data guard')
      await f.start('Probe').done(1)
      f.checkTree(9)
      f.checkTree(8, false)
      expect(readFileSync(join(f.temp, 'folder-schema'), 'utf8')).toBe('9')
    })
  })

  test('byte-identical substitutes at staging and switching are not owned', async () => {
    for (const switched of [false, true]) {
      await fixture('Bazzite', async (f) => {
        if (switched) {
          await f.stage()
          await (await f.restart({ fault: 'after-switch' })).done(86)
        } else {
          f.os({ fault: 'staged' })
          const transfer = await f.transfer()
          transfer.send({ Archive: f.offer().bytes.toString('hex') })
          await transfer.done(86)
        }
        const inactive = f.path(slot(switched ? 8 : 9))
        const moved = join(f.temp, 'moved')
        renameSync(inactive, moved)
        cpSync(moved, inactive, { recursive: true })
        f.exited({ launch: 'Denied' })
        await f.start('Recover').done(1)
        f.checkTree(switched ? 9 : 8)
        f.checkTree(switched ? 8 : 9, false)
        expect(existsSync(f.path('pending.fixture'))).toBe(true)
      })
    }
  })

  test('durable health, running old copy and partial cleanup block a second package', async () => {
    await fixture('Bazzite', async (f) => {
      const p = await f.stage()
      const s = await f.grant()
      f.openData(p.patch)
      f.exited({ fault: 'healthy', busy: [p.to.version] })
      s.send(healthy(s.launch))
      await s.done(86)
      expect(f.phase()).toHaveProperty('Healthy')
      f.exited({ busy: [version(8)] })
      await f.start('Recover').done(1)
      f.checkTree(8, false)
      f.exited({ fault: 'cleanup' })
      expect(await f.start('Recover').done(1)).toContain('cleanup failure')
      await f.start({ Stage: { proof: f.offer({ patch: 10 }).proof, supersede: p.offer } }).done(1)
      expect(existsSync(f.path('pending.fixture'))).toBe(true)
      f.exited()
      await f.start('Recover').done('healthy')
      f.compareClean(p)
      await f.stage()
    })
  })
})

test('wrong launch, wrong health receipt, partial startup and lost acknowledgement are not success', async () => {
  for (const change of [
    'hello',
    'missing-owner',
    'lost-owner',
    'build',
    'attempt',
    'installation',
    'profile',
    'grant',
    'library_open',
    'workspace_restored',
    'helpers_ready',
    'EOF',
  ]) {
    await fixture('Bazzite', async (f) => {
      await f.stage()
      if (change === 'hello' || change === 'missing-owner') {
        const s = await f.restart()
        const { ticket, build } = await s.next('starting')
        if (change === 'hello') f.exited({ busy: [build.version] })
        s.send({ ticket, build: change === 'hello' ? f.build(8) : build })
        await s.done(1)
      } else {
        const s = await f.grant()
        f.openData(9)
        await f.start('Probe').done(1)
        const ack = healthy(s.launch)
        if (change === 'build') ack.launch.build = f.build(8)
        else if (change === 'grant') ack.grant = 'stale'
        else if (change === 'lost-owner') f.exited()
        else if (['attempt', 'installation', 'profile'].includes(change))
          Object.assign(ack.launch.ticket, { [change]: 'wrong' })
        else Object.assign(ack, { [change]: false })
        if (change !== 'EOF') s.send(ack)
        await s.done(1)
      }
      f.exited({ launch: 'Denied' })
      await f.start('Recover').done('manual-recovery')
      await f.start('Probe').done(1)
      f.checkTree(9)
      f.checkTree(8, false)
      expect(existsSync(f.path('pending.fixture'))).toBe(true)
    })
  }
})

test('hypothetical Win32 fixture uses the same selector policy, not a Windows installer', async () => {
  await fixture('Future', async (f) => {
    const p = await f.stage()
    const s = await f.grant()
    f.openData(p.patch)
    s.send(healthy(s.launch))
    await s.done('healthy')
    f.compareClean(p)
  })
})
