import { expect, test } from '@playwright/test'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock } from 'node:test'
import {
  maxDesktopFeedBytes,
  verifyDesktopFeed,
} from '../src/main/desktop-updates/discovery/releases'
import { bazziteRuntime, selectDesktopUpdate } from '../src/main/desktop-updates/discovery/runtime'
import { desktopUpdateSource, fetchDesktopFeed } from '../src/main/desktop-updates/discovery/source'
import { DesktopUpdates, type DesktopUpdateOptions } from '../src/main/desktop-updates/coordinator'
import { settingsFiles } from '../src/main/resource-settings'
import type { UpdateView } from '../src/shared/desktop-updates'
import { build, config, feed, highlights, linux, mac, signed } from './desktop-updates.helpers'

const source = desktopUpdateSource(config)
const now = Date.now()
let directory: string
let clock: number
let response: Buffer
let links: string[]
let requests: number
let view: UpdateView
const controllers: DesktopUpdates[] = []

test.beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'irodori-updates-'))
  clock = now
  response = signed(feed(now))
  links = []
  requests = 0
})
test.afterEach(async () => {
  for (const controller of controllers.splice(0)) await controller.stop()
  await rm(directory, { recursive: true, force: true })
})

async function create(options: Partial<DesktopUpdateOptions> = {}) {
  const version = options.version ?? '0.3.8'
  await writeFile(join(directory, 'release-highlights.json'), highlights(version))
  const controller = new DesktopUpdates({
    version,
    profile: directory,
    appPath: directory,
    config,
    runtime: async () => mac,
    now: () => clock,
    changed: (next) => {
      view = next
    },
    request: async () => {
      requests++
      return new Response(new Uint8Array(response))
    },
    openExternal: async (url) => {
      links.push(url)
    },
    ...options,
  })
  controllers.push(controller)
  return controller
}

async function launch(options?: Partial<DesktopUpdateOptions>) {
  const app = await create(options)
  view = (await app.start()).view
  return app
}

test('public build input accepts a revision floor and independent Ed25519 pins, never a URL', () => {
  const second = generateKeyPairSync('ed25519')
    .publicKey.export({ type: 'spki', format: 'der' })
    .toString('base64')
  const both = desktopUpdateSource({ ...config, publicKeys: [second, ...config.publicKeys] })
  expect(verifyDesktopFeed(response, both.keys, both.minimumRevision, now)).toEqual(feed(now))
  for (const patch of [
    { endpoint: 'https://updates.invalid/desktop-v1.signed' },
    { minimumRevision: 0 },
    { publicKeys: [] },
    { publicKeys: ['bad'] },
    { privateKey: 'unexpected' },
  ])
    expect(() => desktopUpdateSource({ ...config, ...patch })).toThrow()
})

test('streams only the bounded signed response without redirects, credentials or identity', async () => {
  const signal = AbortSignal.timeout(2000)
  const bytes = await fetchDesktopFeed(signal, async (url, init) => {
    expect(url).toBe('https://irodoriapp.github.io/Irodori/updates/desktop-v1.signed')
    expect(init).toEqual({
      signal,
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      headers: { Accept: 'application/octet-stream', 'Accept-Encoding': 'identity' },
    })
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(response.subarray(0, 7))
          controller.enqueue(response.subarray(7))
          controller.close()
        },
      }),
    )
  })
  expect(bytes.equals(response)).toBe(true)
  for (const invalid of [
    new Response(null, { status: 302 }),
    new Response('body', { headers: { 'Content-Length': `${maxDesktopFeedBytes + 1}` } }),
    new Response('truncated', { headers: { 'Content-Length': '4096' } }),
    new Response('encoded', { headers: { 'Content-Encoding': 'gzip' } }),
    new Response(new Uint8Array(maxDesktopFeedBytes + 1)),
  ])
    await expect(fetchDesktopFeed(signal, async () => invalid)).rejects.toThrow()
})

test('mixed builds use product version, architecture, migration floor and manual installation before numeric ranking', () => {
  const value = feed(now)
  const select = (
    installed: string,
    runtime = { ...mac } as { platform: 'darwin'; arch: 'arm64'; productVersion: string },
  ) =>
    selectDesktopUpdate(
      verifyDesktopFeed(signed(value), source.keys, 3, now),
      installed,
      runtime,
      'manual',
    )?.version
  expect(select('0.3.8')).toBe('0.3.10')
  expect(select('0.3.10')).toBeUndefined()
  expect(select('0.2.0')).toBeUndefined()
  expect(select('0.3.8-beta')).toBeUndefined()
  expect(select('0.3.8', { ...mac, productVersion: '26.9.9' })).toBeUndefined()
  expect(select('0.3.8', { ...mac, productVersion: 'Unknown' })).toBeUndefined()
  value.builds[0].upgradeFrom = '0.3.9'
  expect(select('0.3.8')).toBe('0.3.9')
  expect(select('0.3.9')).toBe('0.3.10')
  value.builds[0] = build('0.3.10', {
    platform: 'darwin',
    requirements: { minimumMacOS: '27.2.2' },
  })
  expect(select('0.3.8')).toBe('0.3.9')
  expect(select('0.3.8', { ...mac, productVersion: '27.10.0' })).toBe('0.3.10')
  value.builds = [build('0.3.10', linux)]
  expect(select('0.3.8')).toBeUndefined()
  for (const patch of [{ arch: 'x64' }, { installation: 'managed' }, { version: '0.4.0-rc' }]) {
    value.builds = [Object.assign(build('0.3.10'), patch)]
    expect(() => select('0.3.8')).toThrow()
  }
})

test('Bazzite needs version definitions from both mapped providers, never version needs or kernel data', async () => {
  const maps = '0 r-x 0 0 0 /usr/lib64/libc.so.6\n1 r-x 0 0 1 /usr/lib64/libstdc++.so.6.0.34'
  const inspect = async (
    path: string,
  ) => `Version definition section '.gnu.version_d' contains 3 entries:
    ${path.includes('libc.so') ? 'Name: GLIBC_99.8' : 'Name: GLIBCXX_99.9.4\n Name: CXXABI_99.9.8'}
Version needs section '.gnu.version_r' contains 2 entries:
    Name: GLIBC_99.9\n Name: CXXABI_99.9.9`
  const runtime = await bazziteRuntime('ID="bazzite"\nVERSION_ID=99', maps, inspect)
  expect(runtime).not.toBeNull()
  const value = feed(now)
  value.builds.push(build('0.3.9', linux))
  const select = () =>
    selectDesktopUpdate(
      verifyDesktopFeed(signed(value), source.keys, 3, now),
      '0.3.8',
      runtime!,
      'manual',
    )?.version
  expect(select()).toBe('0.3.10')
  for (const field of ['minimumGlibc', 'minimumGlibcxx', 'minimumCxxabi']) {
    value.builds[1] = build('0.3.10', {
      ...linux,
      requirements: { ...linux.requirements, [field]: '99.9.9' },
    })
    expect(select()).toBe('0.3.9')
  }
  for (const release of ['ID=fedora', 'ID_LIKE=bazzite', 'ID=bazzite\nID=fedora'])
    expect(await bazziteRuntime(release, maps, inspect)).toBeNull()
  expect(
    await bazziteRuntime('ID=bazzite', maps.replace('/usr/lib64', '/home'), inspect),
  ).toBeNull()
  expect(await bazziteRuntime('ID=bazzite', maps, async () => 'GLIBCXX_99.9.4')).toBeNull()
})

test('the same signed revision offers 0.3.15 to 0.3.14 and confirms 0.3.15 is current on Apple Silicon', async () => {
  const pins = { ...config, minimumRevision: 2 }
  response = signed({ ...feed(now, '0.3.15'), revision: 2 })
  const previous = await launch({ version: '0.3.14', config: pins })
  await previous.check()
  expect(view).toMatchObject({ status: 'available', offer: { version: '0.3.15' } })
  await previous.stop()

  const current = await launch({ version: '0.3.15', config: pins })
  await current.check(false)
  expect(view).toMatchObject({
    status: 'current',
    message: 'Irodori is up to date.',
    offer: null,
    skipped: null,
  })
})

test('only a matching platform build can confirm the installed version is current', async () => {
  const app = await launch({ version: '0.3.9' })
  const other = build('0.3.10', linux)
  let revision = feed(now).revision
  for (const builds of [[other], [build('0.3.8'), other]]) {
    response = signed({ ...feed(now), revision: revision++, builds })
    await app.check()
    expect(view).toMatchObject({
      status: 'no-offer',
      message: expect.stringContaining('Could not confirm'),
      offer: null,
    })
  }
  response = signed({ ...feed(now), revision, builds: [build('0.3.9'), other] })
  await app.check()
  expect(view).toMatchObject({ status: 'current', message: 'Irodori is up to date.', offer: null })
})

test('missing history and a restricted direct upgrade do not imply system incompatibility', async () => {
  const app = await launch()
  const value = feed(now)
  const newer = build('0.3.10')
  response = signed({
    ...value,
    history: value.history.filter((entry) => entry.version !== '0.3.8'),
    builds: [newer],
  })
  await app.check()
  expect(view).toMatchObject({
    status: 'no-offer',
    message: expect.stringContaining('Could not confirm'),
    offer: null,
  })
  response = signed({
    ...value,
    revision: value.revision + 1,
    builds: [{ ...newer, upgradeFrom: '0.3.9' }],
  })
  await app.check()
  expect(view).toMatchObject({
    status: 'no-offer',
    message: expect.stringContaining('can’t update directly'),
    offer: null,
  })
})

test('the verified offer contains every skipped change and opens only its two qualified links', async () => {
  const app = await launch()
  await app.check()
  const offer = view.offer!
  expect(offer.changes.map((entry) => entry.version)).toEqual(['0.3.9', '0.3.10'])
  expect(offer.changes[0].migrationWarning).toContain('Mac 0.3.6')
  expect(offer.size).toBe(763_000_000)
  expect(JSON.stringify(view)).not.toContain('https://')
  expect(links).toEqual([])
  expect(await readdir(directory)).toEqual(['desktop-updates.json', 'release-highlights.json'])
  expect(() => app.openLink(offer.id, 'file:///bad' as 'download')).toThrow()
  expect(() => app.openLink('wrong', 'release')).toThrow()
  await app.openLink(offer.id, 'release')
  await app.openLink(offer.id, 'download')
  expect(links).toEqual([build('0.3.10').releaseUrl, build('0.3.10').url])
  await app.stop()
  const next = await launch({ version: '0.3.9' })
  await next.check()
  expect(view.offer?.changes).toEqual([feed(now).history.at(-1)])
  expect(view.offer?.changes[0].migrationWarning).toBeNull()
  await expect(
    next.act(view.offer!.id, 'update-now', {
      idle: () => true,
      retrySave: async () => false,
      shutdown: async () => 'closing',
    }),
  ).rejects.toThrow('Manual installation only')
})

test('tampering, rollback, changed same revision, expiry, clock drift and key mismatch invalidate offers across restart', async () => {
  const first = await launch()
  await first.check()
  const id = view.offer!.id
  const path = join(directory, 'desktop-updates.json')
  const trusted = {
    revision: 5,
    digest: createHash('sha256').update(response).digest('hex'),
    expiresAt: feed(now).expiresAt,
  }
  expect(JSON.parse(await readFile(path, 'utf8')).trusted).toEqual(trusted)
  await first.stop()
  const next = await launch()
  expect(view.offer).toBeNull()
  await next.check()
  expect(view.offer?.version).toBe('0.3.10')
  const tampered = Buffer.from(response)
  tampered[0] ^= 1
  for (const invalid of [
    tampered,
    response.subarray(64),
    signed({ ...feed(now), revision: 4 }),
    signed({ ...feed(now), expiresAt: now + 4444 }),
    signed({ ...feed(now), revision: 6, issuedAt: now + 1 }),
    signed({ ...feed(now), revision: 6, expiresAt: now }),
    signed({
      ...feed(now),
      revision: 6,
      builds: [Object.assign(build('0.3.10'), { url: 'https://evil.invalid' })],
    }),
  ]) {
    response = invalid
    await next.check()
    expect(view).toMatchObject({ status: 'failed', offer: null })
    expect(() => next.openLink(id, 'download')).toThrow()
    expect(JSON.parse(await readFile(path, 'utf8')).trusted).toEqual(trusted)
  }
  response = signed({ ...feed(now), revision: 6 })
  await next.check()
  const fresh = view.offer!.id
  expect(() => next.openLink(id, 'download')).toThrow()
  clock = feed(now).expiresAt
  expect(() => next.openLink(fresh, 'download')).toThrow()
  expect(view.offer).toBeNull()
  await next.stop()
  clock = now
  const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' })
  for (const patch of [{ minimumRevision: 7 }, { publicKeys: [other.toString('base64')] }]) {
    const app = await launch({ config: { ...config, ...patch } })
    await app.check()
    expect(view.status).toBe('failed')
    await app.stop()
  }
})

test('Later, skip, restore and device opt-out persist without caching a stale offer', async () => {
  const app = await launch()
  await app.check(false)
  await app.dismiss(view.offer!.id, 'later')
  expect(view).toMatchObject({ status: 'later', offer: null })
  await app.check()
  await app.dismiss(view.offer!.id, 'skip')
  await app.stop()
  const reopened = await launch()
  expect(view.skipped).toBe('0.3.10')
  await reopened.check(false)
  expect(view).toMatchObject({ status: 'idle', skipped: '0.3.10', offer: null })
  await reopened.setAutomatic(false)
  await reopened.stop()
  const disabled = await launch()
  expect(view.automatic).toBe(false)
  await disabled.check(false)
  expect(requests).toBe(3)
  response = Buffer.alloc(0)
  await disabled.check()
  expect(view.skipped).toBe('0.3.10')
  response = signed(feed(now))
  await disabled.check()
  expect(view).toMatchObject({ automatic: false, skipped: null, offer: { version: '0.3.10' } })
})

test('no startup, dev, no pins, unknown host and damaged local policy never make a request', async () => {
  const failedLaunch = await create()
  await failedLaunch.check()
  await failedLaunch.stop()
  expect(await readdir(directory)).toEqual(['release-highlights.json'])
  for (const option of [{ appPath: null }, { config: null }, { runtime: async () => null }]) {
    const app = await launch(option)
    await app.check()
    expect(view.offer).toBeNull()
    if (option.runtime)
      expect(view).toMatchObject({
        status: 'failed',
        message: expect.stringContaining('system information'),
      })
    await app.stop()
  }
  const path = join(directory, 'desktop-updates.json')
  for (const corrupt of ['{', JSON.stringify({ ...config, automatic: true }), 'x'.repeat(4097)]) {
    await writeFile(path, corrupt)
    const app = await launch()
    await app.check()
    expect(view).toMatchObject({ status: 'unavailable', automatic: null })
    expect(view.notes).toHaveLength(1)
    expect(await readFile(path, 'utf8')).toBe(corrupt)
    await app.stop()
  }
  expect(requests).toBe(0)
})

test('concurrent checks share one request; opt-out and quit both abort with no late publication', async () => {
  for (const stop of [false, true]) {
    let started!: (signal: AbortSignal) => void
    const requested = new Promise<AbortSignal>((resolve) => {
      started = resolve
    })
    const app = await launch({
      request: async (_url, init) => {
        requests++
        const signal = init!.signal!
        started(signal)
        return new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason)),
        )
      },
    })
    await app.setAutomatic(true)
    const checking = app.check(false)
    const signal = await requested
    await app.check(false)
    if (stop) await app.stop()
    else await app.setAutomatic(false)
    expect(signal.aborted).toBe(true)
    await checking
    expect(view.offer).toBeNull()
    await app.stop()
  }
  expect(requests).toBe(2)
})

test('opting out retires a due timer before the preference write completes', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const app = await launch()
    const save = app.setAutomatic(false)
    app.resume()
    clock += 8000
    mock.timers.tick(8000)
    await save
    expect(view).toMatchObject({ automatic: false, status: 'idle' })
    expect(requests).toBe(0)
  } finally {
    mock.timers.reset()
  }
})

test('a failed preference write preserves the previous policy in both directions', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const app = await launch()
    for (const previous of [true, false]) {
      await app.setAutomatic(previous)
      const fault = mock.method(settingsFiles, 'rename', async () => {
        throw new Error('Publication failed.')
      })
      try {
        await app.setAutomatic(!previous)
      } finally {
        fault.mock.restore()
      }
      expect(view.automatic).toBe(previous)
      expect(view.message).toContain('previous setting')
      expect((await app.start()).view.automatic).toBe(previous)
      expect(await readdir(directory)).toEqual(['desktop-updates.json', 'release-highlights.json'])
      clock += 86400_000
      mock.timers.tick(86400_000)
      expect((await app.start()).view.status).toBe(previous ? 'checking' : 'idle')
      if (previous) await app.setAutomatic(false)
    }
    expect(requests).toBe(0)
  } finally {
    mock.timers.reset()
  }
})

test('quiet checks wait for startup, respect the last attempt across restarts and stop when disabled', async () => {
  const tick = (ms: number) => {
    clock += ms
    mock.timers.tick(ms)
  }
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let finish!: () => void
    const checked = new Promise<void>((resolve) => {
      finish = resolve
    })
    const first = await create({
      changed: (next) => {
        if (next.offer) finish()
      },
    })
    tick(10_000)
    await first.start()
    tick(7999)
    expect(requests).toBe(0)
    tick(1)
    await checked
    await first.stop()
    const second = await launch()
    tick(86_399_999)
    expect(view.status).toBe('idle')
    tick(1)
    expect(view.status).toBe('checking')
    await second.setAutomatic(false)
    tick(2 * 86_400_000)
    expect(view.automatic).toBe(false)
    expect(requests).toBe(1)
  } finally {
    mock.timers.reset()
  }
})

test('managed discovery waits for registration and honors skip and opt-out on registration', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const app = await launch({
      installer: {
        needsRegistration: async () => true,
        inspect: async () => ({
          ready: false,
          issuedAt: now,
          expiresAt: now + 3600_000,
          download: async () => false,
          discard: async () => {},
          async restart() {
            throw Error('Unexpected restart')
          },
        }),
      },
    })
    expect(view).toMatchObject({ status: 'unavailable', automatic: true, offer: null })
    expect(view.message).toContain('Homebrew registration…')
    await app.setAutomatic(false)
    expect(view).toMatchObject({ status: 'unavailable', automatic: false })
    await app.setAutomatic(true)
    clock += 8000
    mock.timers.tick(8000)
    await app.check()
    await app.reviewRegistration(async () => undefined)
    expect(requests).toBe(0)
    const path = join(directory, 'desktop-updates.json')
    expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ checkedAt: 0, trusted: null })

    const register = () => app.reviewRegistration(async () => true)
    const forget = () => app.reviewRegistration(async () => false)
    await register()
    expect(requests).toBe(1)
    const id = view.offer!.id
    await app.reviewRegistration(async () => {
      await app.check()
      await expect(app.dismiss(id, 'skip')).rejects.toThrow()
      return false
    })
    expect(view).toMatchObject({ status: 'unavailable', offer: null })
    await expect(app.dismiss(id, 'later')).rejects.toThrow()
    expect(requests).toBe(1)

    await register()
    await app.dismiss(view.offer!.id, 'skip')
    await forget()
    await register()
    expect(requests).toBe(3)
    expect(view).toMatchObject({ skipped: '0.3.10', offer: null })
    await forget()
    const saving = app.setAutomatic(false)
    await register()
    await saving
    expect(requests).toBe(3)
    expect(view).toMatchObject({ automatic: false, status: 'idle', skipped: '0.3.10' })
    await app.check()
    expect(view).toMatchObject({ automatic: false, skipped: null, offer: { id } })
    const checking = app.check()
    expect(await forget()).toBe(false)
    await checking
    expect(view.offer?.id).toBe(id)
  } finally {
    mock.timers.reset()
  }
})

test('a failed managed check never offers manual ZIP installation or opens a browser', async () => {
  const app = await launch({
    installer: {
      inspect: async () => {
        throw Error('Missing or unverified registration')
      },
    },
  })
  await app.check()
  expect(view).toMatchObject({ status: 'failed', offer: null })
  expect(view.message).toContain('Homebrew')
  expect(() =>
    app.openLink(createHash('sha256').update(response).digest('hex'), 'download'),
  ).toThrow()
  expect(links).toEqual([])
})

test('one-click consent is scoped to one uninterrupted routine transfer and a short final drain', async () => {
  for (const reason of [
    'routine',
    'cancel',
    'keep editing',
    'new task',
    'resume',
    'busy at start',
    'busy at finish',
    'failed verification',
    'expired proof',
    'slow transfer',
    'clock reversed',
    'lost document',
    'interrupted watch',
    'save retry',
    'slow drain',
    'ordinary quit',
  ]) {
    clock = now
    const events: string[] = []
    let active = reason === 'busy at start'
    let start!: () => void
    let finish!: () => void
    const started = new Promise<void>((resolve) => {
      start = resolve
    })
    const transfer = new Promise<void>((resolve) => {
      finish = resolve
    })
    const app = await launch({
      version: '0.3.9',
      installer: {
        inspect: async () => ({
          ready: false,
          issuedAt: now - 1000,
          expiresAt: now + (reason === 'expired proof' ? 1000 : 3600_000),
          async download(signal, report) {
            events.push('download')
            report(1)
            start()
            await transfer
            if (reason === 'failed verification') throw Error('Bad ZIP')
            if (reason === 'new task') active = true
            report(build('0.3.10').size)
            active = reason === 'busy at finish'
            return !signal.aborted
          },
          discard: async () => {},
          async restart(_idle, shutdown) {
            events.push('watch')
            if (reason === 'interrupted watch') app.interruptRestart()
            return shutdown(async () => {
              events.push('receipt')
            })
          },
        }),
      },
    })
    await app.check()
    const id = view.offer!.id
    const handoff = {
      idle: () => !active,
      retrySave: async () => {
        events.push('retry')
        return true
      },
      shutdown: async (drained: () => Promise<void>) => {
        events.push('shutdown')
        if (reason === 'save retry') return 'kept-open' as const
        await app.stop()
        if (reason === 'slow drain') clock += 120_001
        await drained()
        return 'closing' as const
      },
    }
    await expect(app.act('other', 'update-now', handoff)).rejects.toThrow()
    const run = app.act(id, 'update-now', handoff)
    if (reason === 'busy at start') {
      await run
      expect(events).toEqual([])
      await app.stop()
      continue
    }
    await started
    expect(view.offer?.install?.restartAfterDownload).toBe(true)
    await expect(app.act(id, 'update-now', handoff)).rejects.toThrow()
    await expect(app.act(id, 'restart', handoff)).rejects.toThrow()
    if (reason === 'keep editing') await app.act(id, 'keep-editing', handoff)
    if (reason === 'resume') app.resume()
    if (reason === 'lost document') app.interruptRestart()
    const cancel = reason === 'cancel' ? app.act(id, 'cancel', handoff) : undefined
    const quit = reason === 'ordinary quit' ? app.stop() : undefined
    clock += reason === 'slow transfer' ? 600_001 : reason === 'clock reversed' ? -1 : 131_444
    finish()
    await Promise.all([run, cancel, quit])
    if (reason === 'routine') expect(events).toEqual(['download', 'watch', 'shutdown', 'receipt'])
    else if (reason === 'save retry') {
      expect(view.offer?.install?.phase).toBe('unsaved')
      await app.act(id, 'retry-save', handoff)
      expect(view.offer?.install?.phase).toBe('ready')
      expect(events).toEqual(['download', 'watch', 'shutdown', 'retry'])
    } else if (reason === 'slow drain') expect(events).toEqual(['download', 'watch', 'shutdown'])
    else if (reason === 'interrupted watch') expect(events).toEqual(['download', 'watch'])
    else {
      expect(events, reason).toEqual(['download'])
      if (reason === 'expired proof') expect(view.offer).toBeNull()
      else if (reason !== 'ordinary quit') {
        const failed = reason === 'cancel' || reason === 'failed verification'
        expect(view.offer?.install?.phase, reason).toBe(failed ? 'available' : 'ready')
      }
    }
    await app.stop()
  }
})

test('a stale or interrupted restart cannot open shutdown or send the final receipt', async () => {
  for (const reason of ['slow helper', 'ordinary quit', 'long cleanup', 'expired proof']) {
    clock = now
    const events: string[] = []
    const app = await launch({
      installer: {
        inspect: async () => ({
          ready: true,
          issuedAt: now,
          expiresAt: now + 600_000,
          download: async () => false,
          discard: async () => {},
          async restart(_idle, shutdown) {
            if (reason === 'slow helper') clock += 120_001
            if (reason === 'ordinary quit') app.interruptRestart()
            return shutdown(async () => {
              events.push('receipt')
            })
          },
        }),
      },
    })
    await app.check()
    const id = view.offer!.id
    await app.act(id, 'restart', {
      idle: () => true,
      retrySave: async () => true,
      shutdown: async (drained) => {
        events.push('shutdown')
        await app.stop()
        clock += reason === 'expired proof' ? 600_000 : 120_001
        await drained()
        return 'closing'
      },
    })
    expect(events).toEqual(['long cleanup', 'expired proof'].includes(reason) ? ['shutdown'] : [])
    await app.stop()
  }
})

test('the first successful upgrade shows cumulative local notes once, not on failure, downgrade or reload', async () => {
  const app = await create({ config: null })
  expect((await app.start()).showNotes).toBe(false)
  await app.stop()
  const failed = await create({ version: '0.3.9' })
  await failed.stop()
  const upgrade = await create({ version: '0.3.10', config: null })
  const first = await upgrade.start()
  expect(first.showNotes).toBe(true)
  expect(first.view.notes.map((note) => note.version)).toEqual(['0.3.9', '0.3.10'])
  expect((await upgrade.start()).showNotes).toBe(false)
  await upgrade.stop()
  for (const version of ['0.3.10', '0.3.9', '0.3.10']) {
    const restarted = await create({ version, config: null })
    const result = await restarted.start()
    expect(result.showNotes).toBe(false)
    if (version === '0.3.10') expect(result.view.notes).toEqual(first.view.notes)
    await restarted.stop()
  }
  expect(requests).toBe(0)
})
