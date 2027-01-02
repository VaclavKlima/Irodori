import { expect, test } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto'
import { access, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { publishedReminder } from '../scripts/release/mac-feed-reminder'
import { desktopFeedEndpoint } from '../src/main/desktop-updates/discovery/source'
import {
  desktopHistory,
  stageDesktopHighlights,
  trialHistory,
} from '../scripts/release/desktop-highlights.ts'
import { trialVersions } from '../src/main/desktop-updates/homebrew/layout.ts'
import { CATALOG_VERSION } from '../src/main/catalog/editing-migration'
import {
  currentDesktopAsset,
  desktopChanges,
  desktopAsset,
  highlightsFile,
  maxDesktopFeedBytes,
  verifyDesktopArchive,
  verifyDesktopFeed,
  type DesktopFeed,
  type DesktopTarget,
  type QualifiedArchive,
} from '../src/main/desktop-updates/discovery/releases.ts'
import { bundledHistory } from '../src/main/desktop-updates/store'
import { DesktopUpdates } from '../src/main/desktop-updates/coordinator'
import type { UpdateView } from '../src/shared/desktop-updates'
import { SETTINGS_VERSION } from '../src/shared/edits'
import { legacySkyModelNotice, skyModelCredit } from '../src/shared/sky-model-license'

// Synthetic ABI versions and tiny fixture bytes, NOT qualification data for historical downloads.
const linux = {
  platform: 'linux',
  requirements: {
    distribution: 'bazzite',
    minimumGlibc: '99.1',
    minimumGlibcxx: '99.2.3',
    minimumCxxabi: '99.4',
  },
} as const
const mac = { platform: 'darwin', requirements: { minimumMacOS: '26.0' } } as const
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const other = generateKeyPairSync('ed25519')
const script = resolve('scripts/release/desktop-feed.ts')
let directory: string

test.beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'irodori-desktop-releases-'))
  await writeFile(join(directory, 'public.der'), publicKey.export({ type: 'spki', format: 'der' }))
  const changelog = await readFile('CHANGELOG.md', 'utf8')
  await writeFile(
    join(directory, 'CHANGELOG.md'),
    `## 2.0.0 — Source only\n\n- Not a download.\n\n## 1.0.0 — Fixture\n\n- A newer runtime.\n\n${changelog}`,
  )
})

test.afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

async function archive(version: string, target: DesktopTarget): Promise<QualifiedArchive> {
  const suffix = target.platform === 'linux' ? 'linux-x64.tar.zst' : 'macos-arm64.zip'
  const file = `Irodori-${version}-${suffix}`
  const data = Buffer.from(`fixture ${file}`)
  await writeFile(join(directory, file), data)
  return {
    ...target,
    version,
    sha256: createHash('sha256').update(data).digest('hex'),
    upgradeFrom: '0.3.0',
  }
}

function cli(...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: directory,
    encoding: 'utf8',
    input: args[0] === 'sign' ? privateKey.export({ type: 'pkcs8', format: 'pem' }) : undefined,
  })
}

async function generate(qualified: QualifiedArchive[], revision = 1) {
  await writeFile(join(directory, 'inventory.json'), JSON.stringify({ revision, qualified }))
  const name = `feed-${revision}.signed`
  const result = cli('sign', 'inventory.json', 'public.der', name)
  if (result.status !== 0) throw new Error(result.stderr)
  const bytes = await readFile(join(directory, name))
  const feed = verifyDesktopFeed(bytes, [publicKey], revision)
  return { bytes, feed, name }
}

test('only the five signed pre-transfer records keep their original GitHub addresses', async () => {
  const { feed } = await generate(
    [
      await archive('0.3.14', mac),
      await archive('0.3.15', mac),
      await archive('0.3.15', linux),
      await archive('0.3.16', mac),
      await archive('0.3.16', linux),
      await archive('1.0.0', mac),
    ],
    5,
  )
  expect(feed.builds).toHaveLength(6)
  for (const build of feed.builds) {
    const old = build.version !== '1.0.0'
    const owner = old ? 'VaclavKlima' : 'IrodoriApp'
    const otherOwner = old ? 'IrodoriApp' : 'VaclavKlima'
    const live = currentDesktopAsset(build.version, build.platform)
    for (const field of ['url', 'releaseUrl'] as const) {
      expect(build[field]).toContain(`https://github.com/${owner}/Irodori/releases/`)
      expect(live[field]).toBe(build[field].replace(owner, 'IrodoriApp'))
      const builds = feed.builds.map((b) =>
        b === build ? { ...b, [field]: b[field].replace(owner, otherOwner) } : b,
      )
      const data = Buffer.from(JSON.stringify({ ...feed, builds }))
      const wire = Buffer.concat([sign(null, data, privateKey), data])
      expect(() => verifyDesktopFeed(wire, [publicKey], 1)).toThrow()
    }
  }
  expect(desktopAsset('0.3.14', 'linux').url).toContain('/IrodoriApp/')
})

test('a late Mac ZIP on an older tag coexists with Linux; source-only tags offer nothing', async () => {
  const tar = await archive('0.3.10', linux)
  const supported = [tar, await archive('0.3.6', linux)]
  const first = await generate(supported)
  expect(first.feed.builds).toHaveLength(2)
  const { bytes, feed, name } = await generate([...supported, await archive('0.3.6', mac)], 2)
  expect(verify(null, bytes.subarray(64), publicKey, bytes.subarray(0, 64))).toBe(true)
  // 0.3.15 validates the literal, independently of local model attribution.
  expect(feed.notice).toBe('Select Sky model: noncommercial use only (CC BY-NC 4.0).')
  expect(feed.builds).toHaveLength(3)
  expect(feed.builds.slice(1)).toEqual(first.feed.builds)
  const base = 'https://github.com/IrodoriApp/Irodori/releases'
  expect(feed.builds[2]).toMatchObject({
    ...tar,
    arch: 'x64',
    packageType: 'tar.zst',
    installation: 'manual',
    url: `${base}/download/v0.3.10/Irodori-0.3.10-linux-x64.tar.zst`,
    size: Buffer.byteLength('fixture Irodori-0.3.10-linux-x64.tar.zst'),
  })
  expect(feed.builds[0]).toMatchObject({
    ...mac,
    arch: 'arm64',
    packageType: 'zip',
    releaseUrl: `${base}/tag/v0.3.6`,
    url: `${base}/download/v0.3.6/Irodori-0.3.6-macos-arm64.zip`,
  })
  expect(feed.history.at(-1)?.version).toBe('0.3.10')
  const checked = cli('verify', name, 'public.der', '.')
  expect(checked.status, checked.stderr).toBe(0)
  expect(JSON.parse(checked.stdout)).toEqual(feed)
})

test('the public build configuration pins the signing key and revision used for Pages staging', async () => {
  const { name, feed } = await generate([await archive('0.3.6', mac)], 7)
  const der = await readFile(join(directory, 'public.der'))
  const next = other.publicKey.export({ type: 'spki', format: 'der' })
  await writeFile(join(directory, 'next.der'), next)
  const result = cli('config', '7', 'next.der', 'bridge.json', 'public.der')
  expect(result.status, result.stderr).toBe(0)
  for (const key of [der, next])
    expect(result.stdout).toContain(createHash('sha256').update(key).digest('hex'))
  const config = await readFile(join(directory, 'bridge.json'), 'utf8')
  expect(JSON.parse(config)).toEqual({
    minimumRevision: 7,
    installation: 'manual',
    publicKeys: [next, der].map((key) => key.toString('base64')),
  })
  expect(cli('config', '1', 'public.der', 'bridge.json').status).not.toBe(0)
  expect(await readFile(join(directory, 'bridge.json'), 'utf8')).toBe(config)
  expect(JSON.parse(cli('verify', name, 'bridge.json', '.').stdout)).toEqual(feed)
  expect(cli('stage-pages', name, 'bridge.json', '.', 'valid').status).toBe(0)
  for (const [revision, key] of [
    ['8', 'public.der'],
    ['7', 'next.der'],
  ]) {
    const file = `${revision}.json`
    expect(cli('config', revision, key, file).status).toBe(0)
    expect(cli('stage-pages', name, file, '.', 'invalid').status).not.toBe(0)
    await expect(access(join(directory, 'invalid'))).rejects.toThrow(/ENOENT/)
  }
})

test('build pin generation rejects malformed keys, duplicates and invalid revision floors', async () => {
  const der = await readFile(join(directory, 'public.der'))
  await writeFile(join(directory, 'invalid.der'), Buffer.concat([der, Buffer.from('extra')]))
  for (const [revision, key, ...additional] of [
    ['0', 'public.der'],
    ['1.5', 'public.der'],
    ['9007199254740992', 'public.der'],
    ['7', 'invalid.der'],
    ['7', 'public.der', 'public.der'],
  ]) {
    expect(cli('config', revision, key, 'bad.json', ...additional).status).not.toBe(0)
    await expect(access(join(directory, 'bad.json'))).rejects.toThrow(/ENOENT/)
  }
})

test('only the exact verified live feed sets a deadline seven days before expiration', async () => {
  const { bytes, feed } = await generate([await archive('0.3.10', mac)], 7)
  const config = {
    minimumRevision: 7,
    installation: 'manual' as const,
    publicKeys: [publicKey.export({ type: 'spki', format: 'der' }).toString('base64')],
  }
  const serve =
    (body: Buffer): typeof fetch =>
    async (url, options) => {
      expect(url).toBe(desktopFeedEndpoint)
      expect(options).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' })
      return new Response(new Uint8Array(body))
    }
  const plan = await publishedReminder(bytes, config, serve(bytes))
  expect(plan).toEqual({
    revision: 7,
    digest: createHash('sha256').update(bytes).digest('hex'),
    alarm: Math.floor((feed.expiresAt - 7 * 86400_000) / 60_000) * 60_000,
    expires: new Date(feed.expiresAt).toISOString(),
  })
  const changed = Buffer.from(bytes)
  changed[0] ^= 1
  await expect(publishedReminder(bytes, config, serve(changed))).rejects.toThrow(/Pages/)
  await expect(publishedReminder(changed, config, serve(changed))).rejects.toThrow(/signature/)
  await expect(
    publishedReminder(bytes, { ...config, minimumRevision: 8 }, serve(bytes)),
  ).rejects.toThrow(/Stale/)
  for (const remaining of [0, 7 * 86400_000]) {
    const body = Buffer.from(JSON.stringify({ ...feed, expiresAt: Date.now() + remaining }))
    const wire = Buffer.concat([sign(null, body, privateKey), body])
    await expect(publishedReminder(wire, config, serve(wire))).rejects.toThrow(
      remaining ? /Refresh/ : /Stale/,
    )
  }
  expect(cli('verify-published', 'feed-7.signed', 'public.der', '.').stderr).toContain('Usage:')
})

test('a managed publication requires a complete stage and an explicit trust directory', async () => {
  const { name } = await generate([await archive('1.0.0', mac)])
  expect(cli('config', '1', 'public.der', 'desktop.json').status).toBe(0)
  const verify = (...args: string[]) => cli('verify-published', name, 'desktop.json', '.', ...args)
  for (const args of [['--managed'], ['--managed', 'trust'], ['--other', 'trust', 'stage']])
    expect(verify(...args).stderr).toContain('Usage:')
  expect(verify('--managed', '.', 'missing').stderr).toContain('enrollment.der')
  for (const file of ['first-install.signed', 'homebrew-v1.json']) {
    await writeFile(join(directory, file), 'incomplete')
    expect(verify().stderr).toContain('verify-published with --managed')
    expect(cli('stage-pages', name, 'desktop.json', '.', 'partial').stderr).toContain(
      'stage both files',
    )
    await rm(join(directory, file))
  }
})

test('the Mac reminder reuses its own task, refuses conflicts and confirms the saved alarm', async () => {
  // Exercise the JXA script with an in-memory object model only, never Reminders.
  const source = await readFile('scripts/release/mac-reminders-automation.js', 'utf8')
  const records: Record<string, unknown>[] = []
  const app = {
    reminders: {
      whose:
        ({ name }: { name: string }) =>
        () =>
          records
            .filter((r) => r.name === name)
            .map((r) => new Proxy(r, { get: (record, key: string) => () => record[key] })),
    },
    Reminder: (data: object) => ({ ...data, completed: false }),
    defaultList: () => ({ reminders: records }),
  }
  const alarm = Math.floor(Date.now() / 60_000) * 60_000 + 86400_000
  const set = (revision: number, when = alarm, digest = 'bc'.repeat(32)) => {
    const expires = new Date(when + 7 * 86400_000).toISOString()
    return runInNewContext(`${source}\nrun([input])`, {
      Application: () => app,
      input: JSON.stringify({ revision, alarm: when, digest, expires }),
    })
  }
  expect(set(3)).toBe('scheduled')
  expect(set(3)).toBe('scheduled')
  expect(records).toHaveLength(1)
  const task = records[0]
  task.completed = true
  expect(set(4, alarm + 60_000)).toBe('scheduled')
  expect(task.completed).toBe(false)
  expect((task.remindMeDate as Date).getTime()).toBe(alarm + 60_000)
  expect(() => set(4, alarm, 'cd'.repeat(32))).toThrow(/Changed/)
  expect(() => set(3)).toThrow(/Conflicting/)
  records.push({ ...task })
  expect(() => set(5)).toThrow(/Check reminders/)
  records.pop()
  task.body = 'A personal note'
  expect(() => set(5)).toThrow(/Conflicting/)
  expect(task.body).toBe('A personal note')
  expect((task.remindMeDate as Date).getTime()).toBe(alarm + 60_000)
  records.length = 0
  app.Reminder = (data) => ({ ...data, completed: true })
  expect(() => set(6)).toThrow(/not confirmed/)
})

test('ordinary signing and Pages staging both refuse reserved trial history', async () => {
  const version = trialVersions[0]
  const entry = await archive(version, mac)
  const changelog = await readFile('CHANGELOG.md', 'utf8')
  await writeFile(
    join(directory, 'CHANGELOG.md'),
    `## ${version} — Trial\n\n- Private.\n\n${changelog}`,
  )
  await expect(generate([entry])).rejects.toThrow(/trial/i)
  await expect(access(join(directory, 'feed-1.signed'))).rejects.toThrow()

  // A separately signed trial feed must not pass the public staging path.
  const asset = desktopAsset(version, 'darwin')
  const size = Buffer.byteLength(`fixture Irodori-${version}-macos-arm64.zip`)
  const body = Buffer.from(
    JSON.stringify({
      schema: 'irodori-desktop-v1',
      revision: 1,
      issuedAt: Date.now() - 1000,
      expiresAt: Date.now() + 60000,
      history: trialHistory(changelog, version),
      notice: legacySkyModelNotice,
      builds: [{ ...entry, ...asset, installation: 'manual', size }],
    }),
  )
  const wire = Buffer.concat([sign(null, body, privateKey), body])
  verifyDesktopFeed(wire, [publicKey], 1)
  await writeFile(join(directory, 'trial.signed'), wire)
  expect(cli('stage-pages', 'trial.signed', 'public.der', '.', 'pages').stderr).toMatch(/trial/i)
  await expect(access(join(directory, 'pages'))).rejects.toThrow()
})

test('Pages staging excludes private inputs and preserves the exact signed bytes', async () => {
  const { bytes, name } = await generate([
    await archive('0.3.6', mac),
    await archive('0.3.10', linux),
  ])
  const root = join(directory, 'pages')
  const stage = () => cli('stage-pages', name, 'public.der', '.', root)
  const result = stage()
  expect(result.status, result.stderr).toBe(0)
  expect((await readdir(root)).sort()).toEqual([
    '.gitattributes',
    '.nojekyll',
    'index.html',
    'updates',
  ])
  expect(await readdir(join(root, 'updates'))).toEqual(['desktop-v1.signed'])
  expect(await readFile(join(root, '.gitattributes'), 'utf8')).toContain(
    'updates/desktop-v1.signed binary',
  )
  const staged = join(root, 'updates', 'desktop-v1.signed')
  expect(await readFile(staged)).toEqual(bytes)
  expect(cli('verify', staged, 'public.der', '.').status).toBe(0)
  await writeFile(staged, 'existing deployment')
  expect(stage().status).not.toBe(0)
  expect(await readFile(staged, 'utf8')).toBe('existing deployment')
})

test('discovery consumes the staged Pages feed, not the newest tag or a source-only entry', async () => {
  const zip = await archive('0.3.6', mac)
  const { name } = await generate([await archive('0.3.10', linux), zip])
  const site = join(directory, 'pages')
  const stage = cli('stage-pages', name, 'public.der', '.', site)
  expect(stage.status, stage.stderr).toBe(0)
  await stageDesktopHighlights('.', directory, '0.3.5')
  const views: UpdateView[] = []
  const requests: string[] = []
  const links: string[] = []
  const app = new DesktopUpdates({
    version: '0.3.5',
    appPath: directory,
    profile: directory,
    config: {
      installation: 'manual',
      minimumRevision: 1,
      publicKeys: [(await readFile(join(directory, 'public.der'))).toString('base64')],
    },
    runtime: async () => ({ platform: 'darwin', arch: 'arm64', productVersion: '26.0' }),
    request: async (url) => {
      requests.push(String(url))
      const bytes = await readFile(join(site, 'updates', 'desktop-v1.signed'))
      return new Response(new Uint8Array(bytes))
    },
    changed: (view) => views.push(view),
    openExternal: async (url) => {
      links.push(url)
    },
  })
  try {
    await app.start()
    await app.check()
    expect(requests).toEqual(['https://irodoriapp.github.io/Irodori/updates/desktop-v1.signed'])
    expect(views.at(-1)?.notice).toBe(skyModelCredit)
    const offer = views.at(-1)?.offer
    expect(offer).toMatchObject({ version: '0.3.6', sha256: zip.sha256 })
    expect(offer?.changes.map((note) => note.version)).toEqual(['0.3.6'])
    expect(links).toEqual([])
    await app.openLink(offer!.id, 'download')
    expect(links).toEqual([
      'https://github.com/IrodoriApp/Irodori/releases/download/v0.3.6/Irodori-0.3.6-macos-arm64.zip',
    ])
  } finally {
    await app.stop()
  }
})

test('Pages staging rejects a bad signature or missing package before creating output', async () => {
  const { bytes, name } = await generate([
    await archive('0.3.6', mac),
    await archive('0.3.10', linux),
  ])
  const root = join(directory, 'pages')
  const invalid = Buffer.from(bytes)
  invalid[0] ^= 1
  await writeFile(join(directory, 'invalid.signed'), invalid)
  expect(cli('stage-pages', 'invalid.signed', 'public.der', '.', root).stderr).toMatch(/signature/)
  await expect(access(root)).rejects.toThrow(/ENOENT/)
  await rm(join(directory, 'Irodori-0.3.10-linux-x64.tar.zst'))
  expect(cli('stage-pages', name, 'public.der', '.', root).stderr).toMatch(/ENOENT/)
  await expect(access(root)).rejects.toThrow(/ENOENT/)
})

test('advancing both runtime floors retains older builds and their own upgrade paths', async () => {
  const { feed } = await generate([
    await archive('0.3.10', linux),
    await archive('0.3.6', mac),
    await archive('0.3.8', {
      ...linux,
      requirements: { ...linux.requirements, minimumGlibc: '98.0' },
    }),
    {
      ...(await archive('1.0.0', { platform: 'darwin', requirements: { minimumMacOS: '27.0' } })),
      upgradeFrom: '0.3.6',
    },
  ])
  expect(feed.builds.map((build) => build.version)).toEqual(['0.3.6', '0.3.8', '0.3.10', '1.0.0'])
  expect(feed.builds.map((build) => build.requirements)).toEqual([
    { minimumMacOS: '26.0' },
    { ...linux.requirements, minimumGlibc: '98.0' },
    linux.requirements,
    { minimumMacOS: '27.0' },
  ])
  expect(feed.builds[3].upgradeFrom).toBe('0.3.6')
})

test('bundled and signed 0.3.11 notes describe the published Console release, not the updater prototype', async () => {
  const version = '0.3.11'
  const { feed } = await generate([await archive(version, mac), await archive(version, linux)])
  await stageDesktopHighlights('.', directory, version)
  const history = await bundledHistory(directory, version)
  expect(history).toEqual(feed.history)
  expect(desktopChanges(history, '0.3.10', version)).toEqual([
    expect.objectContaining({
      version,
      title: 'Work through a folder with Codex',
      highlight: expect.stringContaining('Photo folder'),
      migrationWarning: null,
    }),
  ])
})

test('offline and signed highlights retain skipped migrations without warning twice', async () => {
  const { feed } = await generate([await archive('0.3.10', linux)])
  await stageDesktopHighlights('.', directory, '0.3.10')
  const offline = JSON.parse(await readFile(join(directory, highlightsFile), 'utf8'))
  expect(offline).toEqual({ schema: 1, notice: skyModelCredit, history: feed.history })
  expect(feed.history.find((entry) => entry.version === '0.3.6')).toMatchObject({
    catalogVersion: 33,
    settingsVersion: 21,
  })
  const skipped = desktopChanges(feed.history, '0.3.8', '0.3.10')
  expect(skipped.map((entry) => entry.title)).toEqual([
    'Color inside masks',
    'More room for photos',
  ])
  expect(skipped[0]).toMatchObject({
    migrationWarning: expect.stringContaining('cannot open upgraded edits'),
    catalogVersion: 34,
    settingsVersion: 22,
  })
  expect(skipped[1].highlight).toContain('toolbar')
  expect(desktopChanges(feed.history, '0.3.9', '0.3.10').map((r) => r.migrationWarning)).toEqual([
    null,
  ])
  expect(() => desktopChanges(feed.history, '0.2.0', '0.3.10')).toThrow()
  const { version } = JSON.parse(await readFile('package.json', 'utf8'))
  const changelog = await readFile('CHANGELOG.md', 'utf8')
  expect(desktopHistory(changelog, version).at(-1)).toMatchObject({
    catalogVersion: CATALOG_VERSION,
    settingsVersion: SETTINGS_VERSION,
  })
  expect(() => desktopHistory(changelog.replaceAll('**Before upgrading:**', ''), '0.3.10')).toThrow(
    /warning/,
  )
  expect(() => desktopHistory(changelog, '9.0.0')).toThrow(/Missing/)
})

test('missing packages, changed pins and untrusted signers produce no feed', async () => {
  const tar = await archive('0.3.10', linux)
  const zip = await archive('0.3.6', mac)
  await rm(join(directory, 'Irodori-0.3.6-macos-arm64.zip'))
  await writeFile(join(directory, 'Irodori-0.3.6-linux-x64-sources.tar.zst'), 'sources')
  await expect(generate([tar, zip])).rejects.toThrow(/ENOENT/)
  await expect(generate([{ ...tar, sha256: '0'.repeat(64) }])).rejects.toThrow(/digest mismatch/)
  await writeFile(
    join(directory, 'public.der'),
    other.publicKey.export({ type: 'spki', format: 'der' }),
  )
  await expect(generate([tar])).rejects.toThrow(/signature/)
  await expect(access(join(directory, 'feed-1.signed'))).rejects.toThrow()
})

test('only pinned public keys can authenticate exact, timely, non-rolled-back bytes', async () => {
  const { bytes, feed } = await generate([await archive('0.3.6', mac)], 4)
  const keys = [other.publicKey, publicKey]
  expect(verifyDesktopFeed(bytes, keys, 4, feed.issuedAt)).toEqual(feed)
  for (const badKeys of [[], [other.publicKey], [privateKey]])
    expect(() => verifyDesktopFeed(bytes, badKeys, 1)).toThrow(/signature/)
  for (const index of [0, bytes.length - 1]) {
    const altered = Buffer.from(bytes)
    altered[index] ^= 1
    expect(() => verifyDesktopFeed(altered, keys, 4)).toThrow(/signature/)
  }
  expect(() => verifyDesktopFeed(bytes.subarray(64), keys, 1)).toThrow(/signature/)
  expect(() => verifyDesktopFeed(Buffer.alloc(maxDesktopFeedBytes + 1), keys, 1)).toThrow(/size/)
  expect(() => verifyDesktopFeed(bytes, keys, 5)).toThrow(/Stale/)
  expect(() => verifyDesktopFeed(bytes, keys, 4, feed.issuedAt - 1)).toThrow(/Stale/)
  expect(() => verifyDesktopFeed(bytes, keys, 4, feed.expiresAt)).toThrow(/Stale/)
})

test('even correctly signed metadata must satisfy the desktop contract', async () => {
  const { feed } = await generate([await archive('0.3.10', linux)])
  function check(value: unknown): DesktopFeed {
    const body = Buffer.from(JSON.stringify(value))
    return verifyDesktopFeed(Buffer.concat([sign(null, body, privateKey), body]), [publicKey], 1)
  }
  const [build] = feed.builds
  for (const patch of [
    { url: build.url.replace('https:', 'http:') },
    { url: build.url.replace('IrodoriApp', 'someone-else') },
    { url: `${build.url}?redirect=1` },
    { arch: 'arm64' },
    { packageType: 'zip' },
    { version: '0.3.10-beta' },
    { requirements: { minimumKernel: '6.5' } },
    { requirements: { ...linux.requirements, unknownConstraint: true } },
    { unsupportedUpgradeConstraint: true },
    { upgradeFrom: '0.2.0' },
    { size: 0 },
    { sha256: 'invalid' },
  ])
    expect(() => check({ ...feed, builds: [{ ...build, ...patch }] })).toThrow()
  expect(() => check({ ...feed, builds: [build, build] })).toThrow(/duplicate/)
  expect(() => check({ ...feed, schema: 'unknown' })).toThrow()
  expect(() => check({ ...feed, publicKey: 'not a trust input' })).toThrow()
  expect(() => check({ ...feed, notice: '' })).toThrow()
  expect(() => check({ ...feed, notice: skyModelCredit })).toThrow()
  expect(() => check({ ...feed, expiresAt: feed.expiresAt + 1 })).toThrow()
  feed.history = feed.history.filter((entry) => entry.version !== '0.3.9')
  expect(() => check(feed)).toThrow(/warning/)
})

test('verification rejects truncation and same-size package tampering', async () => {
  const { feed, name } = await generate([await archive('0.3.6', mac)])
  const file = join(directory, 'Irodori-0.3.6-macos-arm64.zip')
  const bytes = await readFile(file)
  const linked = join(directory, 'linked.zip')
  await symlink(file, linked)
  await expect(verifyDesktopArchive(linked, feed.builds[0])).rejects.toThrow()
  bytes[0] ^= 1
  await writeFile(file, bytes)
  await expect(verifyDesktopArchive(file, feed.builds[0])).rejects.toThrow(/digest mismatch/)
  expect(cli('verify', name, 'public.der', '.').status).not.toBe(0)
  await writeFile(file, bytes.subarray(1))
  await expect(verifyDesktopArchive(file, feed.builds[0])).rejects.toThrow(/size mismatch/)
})
