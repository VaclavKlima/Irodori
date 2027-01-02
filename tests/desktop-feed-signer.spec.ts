import { expect, test } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { hash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { requireReleaseHistory } from '../scripts/release/desktop-highlights'
import { feedRequest, prepareFeed, requestName } from '../scripts/release/desktop-inventory'
import {
  kitDigest,
  kitName,
  launcher,
  requestApproval,
  reviewLauncher,
} from '../scripts/release/mac-feed-kit'
import { claimSelection, withSelection } from '../scripts/release/mac-feed-handoff'
import { openReview } from '../scripts/release/mac-feed-open'
import {
  provisionSigner,
  signFeed,
  type FeedPilot,
  type FeedReview,
} from '../scripts/release/mac-feed-signer'
import type { practice as practiceRun } from '../scripts/release/rehearsal/mac-feed-practice'
import { backupKeys, createKeys, signWithVault } from '../scripts/release/mac-release-vault'
import { readReleasePolicy } from '../scripts/release/mac-release-policy'
import { desktopFeedEndpoint } from '../src/main/desktop-updates/discovery/source'
import { brewIdentity, enrollmentKey } from '../src/main/desktop-updates/homebrew/proof'
import {
  desktopAsset,
  desktopFeedLifetime,
  maxDesktopFeedBytes,
  verifyDesktopFeed,
  type QualifiedArchive,
} from '../src/main/desktop-updates/discovery/releases'
import { account, vault, fixture } from './desktop-release-vault.helpers'
import { fixtureArchive, fixtureMac } from './desktop-release-archive.helpers'
import { highlights, linux } from './desktop-updates.helpers'
import { legacySkyModelNotice, skyModelCredit } from '../src/shared/sky-model-license'

const apple = process.platform === 'darwin' && process.arch === 'arm64'
let root: string
test.beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'desktop-signer-'))
})
test.afterEach(() => rmSync(root, { recursive: true, force: true }))

function archive(version: string, platform: 'linux' | 'darwin' = 'darwin', label = version) {
  return fixtureArchive(
    root,
    version,
    highlights(version, legacySkyModelNotice),
    platform === 'darwin' ? fixtureMac : linux,
    label,
  )
}

async function setup() {
  const keys = join(root, 'private')
  const trust = join(root, 'public')
  const state = join(keys, 'feed-signer')
  const f = fixture()
  const policy = await createKeys(keys, f.provider, 7)
  await backupKeys(keys, f.provider, policy)
  f.calls.length = 0
  const owner = { account, vault, policy, kit: 'ba'.repeat(32) }
  await provisionSigner(keys, trust, owner)
  const inventory = join(root, 'inventory.json')
  const request = join(root, requestName)
  const output = join(root, 'desktop-r7.signed')
  const reviews: FeedReview[] = []
  async function prepare(qualified: QualifiedArchive[], revision = 7) {
    writeFileSync(inventory, JSON.stringify({ revision, qualified }))
    const feed = await prepareFeed(inventory)
    writeFileSync(request, feedRequest(feed), { mode: 0o600 })
    return feed
  }
  const sign = (file = request, approve = () => true, pilot?: FeedPilot) =>
    signFeed(
      keys,
      trust,
      file,
      f.provider,
      async (plan) => {
        reviews.push(plan)
        return approve()
      },
      undefined,
      pilot,
    )
  return { ...f, keys, trust, owner, state, inventory, request, output, reviews, prepare, sign }
}

const pilotFailures = {
  'no opt-in': /approved Mac pilot/,
  'different policy': /approved Mac pilot/,
  'different embedded pins': /admission policy/,
  'missing compiled pin': /compiled pilot policy/,
  'different endpoint': /compiled pilot policy/,
  'bridge marker': /public editor/,
  'bridge file': /public editor/,
  'private wrapper': /pilot notice/,
  'missing identity': /ENOENT/,
  'different ZIP': /identity does not match/,
  'invalid signature': /enrollment signature/,
}

async function pilotRequest(fault?: keyof typeof pilotFailures) {
  const f = await setup()
  const { trust, policy, keys } = await readReleasePolicy(f.trust)
  const { enrollment: key, config: discovery } = trust
  const hashes = {
    node: '11'.repeat(32),
    'owner.mjs': '22'.repeat(32),
    'irodori-brew': '33'.repeat(32),
  }
  const first = await f.prepare([archive('0.3.15')])
  const version = '1.0.0'
  const history = [
    ...first.history,
    { ...first.history.at(-1)!, version, title: 'Mac update pilot' },
  ]
  const notes = JSON.stringify({ schema: 1, notice: skyModelCredit, history })
  const entry = ['homebrew-supervisor', key, discovery.publicKeys[0], ...Object.values(hashes)]
  if (fault === 'missing compiled pin') entry.pop()
  if (fault === 'bridge marker') entry.push('verify-irodori-setup')
  entry.push(
    fault === 'different endpoint'
      ? 'https://other.invalid/desktop-v1.signed'
      : desktopFeedEndpoint,
  )
  const candidate = fixtureArchive(root, version, notes, fixtureMac, version, {
    readme:
      fault === 'private wrapper'
        ? `# Private shared candidate ${version} — never distribute\n\n`
        : `# Irodori ${version} · Mac update pilot\n\nFor designated pilot testing only.\n`,
    admission: {
      protocol: 1,
      key,
      hashes: fault === 'different embedded pins' ? { ...hashes, node: '44'.repeat(32) } : hashes,
      discovery,
    },
    entry: entry.join(' '),
    bridge: fault === 'bridge file',
  })
  const asset = desktopAsset(version, 'darwin')
  const size = readFileSync(join(root, basename(asset.url))).length
  const build = { ...candidate, ...asset, installation: 'manual' as const, size }
  const builds = [...first.builds, build]
  writeFileSync(f.request, feedRequest({ ...first, history, builds }))

  const cdhash = '55'.repeat(20)
  const sha256 = fault === 'different ZIP' ? '00'.repeat(32) : build.sha256
  const { payload } = brewIdentity(version, sha256, cdhash)
  const signature = await signWithVault(
    f.keys,
    f.provider,
    policy,
    'enrollment',
    payload,
    enrollmentKey(key, discovery),
    'test identity',
    { config: discovery },
  )
  f.calls.length = 0
  const directory = join(root, 'tap/Identities')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const identity = join(directory, version + '.signed')
  if (fault === 'invalid signature') signature.fill(0)
  if (fault !== 'missing identity')
    writeFileSync(identity, Buffer.concat([signature, payload]), { mode: 0o600 })
  const pilot = { policy: fault === 'different policy' ? '00'.repeat(32) : policy, hashes }
  return { ...f, pilot, keys, builds, identity, url: asset.url, cdhash }
}

test('one-time configuration preserves key custody and rejects a conflicting setup', async () => {
  const f = await setup()
  expect(readdirSync(f.trust).sort()).toEqual([
    'desktop.der',
    'desktop.json',
    'enrollment.der',
    'setup.der',
  ])
  const pins = await readReleasePolicy(f.trust)
  expect(pins.policy).toBe(f.owner.policy)
  await expect(
    signWithVault(
      f.keys,
      f.provider,
      f.owner.policy,
      'desktop',
      Buffer.from('old cli'),
      pins.keys[0],
      'test',
      { revision: 7 },
    ),
  ).rejects.toThrow(/configured feed signer/)
  await expect(provisionSigner(f.keys, f.trust, f.owner)).rejects.toThrow()
  const selected = join(root, 'other')
  await expect(
    provisionSigner(f.keys, selected, { ...f.owner, policy: '00'.repeat(32) }),
  ).rejects.toThrow()
  expect(existsSync(selected)).toBe(false)
  expect(f.calls).toEqual([])
  expect(readdirSync(f.state).sort()).toEqual(['latest.json', 'owner.json'])
})

test('the native response must match a fresh challenge and the full payload digest', () => {
  const plan: FeedReview = {
    kind: 'First feed',
    added: [],
    payload: 'test',
    sha256: '01'.repeat(32),
    policy: '02'.repeat(32),
    desktop: '03'.repeat(32),
    previousExpiry: null,
  }
  let answer = Buffer.alloc(0)
  expect(
    requestApproval(plan, ({ challenge, sha256 }) => {
      answer = Buffer.from(`approve ${challenge} ${sha256}\n`)
      return answer
    }),
  ).toBe(true)
  for (const invalid of [answer, Buffer.alloc(0), Buffer.from('SIGN 01010101\n')])
    expect(requestApproval(plan, () => invalid)).toBe(false)
  expect(
    requestApproval(plan, ({ challenge }) =>
      Buffer.from(`approve ${challenge} ${'01'.repeat(31)}00\n`),
    ),
  ).toBe(false)
})

test.describe('Apple Silicon feed handoff', () => {
  test.skip(!apple, 'Native signer and system archive reader require Apple Silicon.')

  for (const fault of Object.keys(pilotFailures) as (keyof typeof pilotFailures)[]) {
    test(`Mac pilot rejects ${fault} before owner review`, async () => {
      const f = await pilotRequest(fault)
      const pilot = fault === 'no opt-in' ? undefined : f.pilot
      await expect(f.sign(f.request, undefined, pilot)).rejects.toThrow(pilotFailures[fault])
      expect(f.reviews).toEqual([])
      expect(f.calls).toEqual([])
      expect(existsSync(join(f.state, 'reserved-7'))).toBe(false)
    })
  }

  test('Mac pilot review binds only the new managed ZIP and cancellation preserves the revision', async () => {
    const f = await pilotRequest()
    await expect(f.sign(f.request, () => false, f.pilot)).rejects.toThrow(/Canceled/)
    expect(f.reviews[0].pilots).toEqual([{ url: f.url, cdhash: f.cdhash }])
    expect(f.calls).toEqual([])
    expect(existsSync(join(f.state, 'reserved-7'))).toBe(false)
    expect(existsSync(f.output)).toBe(false)
    await f.sign(f.request, undefined, f.pilot)
    const signed = readFileSync(f.output)
    expect(f.reviews[1].pilots).toEqual(f.reviews[0].pilots)
    expect(hash('sha256', signed.subarray(64))).toBe(f.reviews[1].sha256)
    expect(verifyDesktopFeed(signed, f.keys, 7).builds).toEqual(f.builds)
    rmSync(f.identity)
    await f.sign(f.output)
    expect(f.reviews[2].pilots).toBeUndefined()
    expect(f.reviews[2].kind).toBe('Refresh')
  })

  test('Mac pilot checks the identity again after owner approval', async () => {
    const f = await pilotRequest()
    await expect(
      f.sign(
        f.request,
        () => {
          rmSync(f.identity)
          return true
        },
        f.pilot,
      ),
    ).rejects.toThrow(/ENOENT/)
    expect(f.calls).toEqual([])
    expect(existsSync(join(f.state, 'reserved-7'))).toBe(false)
  })

  for (const mismatch of ['neither', 'legacy', 'current']) {
    test(`mixed v1 downloads check each archive's Select Sky credit (incorrect credit on ${mismatch})`, async () => {
      const f = await setup()
      const legacy = fixtureArchive(
        root,
        '0.3.15',
        highlights('0.3.15', mismatch === 'legacy' ? skyModelCredit : legacySkyModelNotice),
        fixtureMac,
      )
      const feed = await f.prepare([legacy])
      // Add a synthetic next release without changing the project's public release history.
      const version = '0.3.16'
      const history = [...feed.history, { ...feed.history.at(-1)!, version, title: 'Fixture' }]
      const notice = mismatch === 'current' ? legacySkyModelNotice : skyModelCredit
      const archive = fixtureArchive(
        root,
        version,
        JSON.stringify({ schema: 1, notice, history }),
        linux,
      )
      const asset = desktopAsset(version, 'linux')
      const size = readFileSync(join(root, basename(asset.url))).length
      const build = { ...archive, ...asset, installation: 'manual' as const, size }
      writeFileSync(f.request, feedRequest({ ...feed, history, builds: [build, ...feed.builds] }))
      if (mismatch !== 'neither') {
        await expect(f.sign()).rejects.toThrow(/Notes differ/)
        expect(f.reviews).toEqual([])
        expect(f.calls).toEqual([])
        expect(existsSync(f.output)).toBe(false)
        return
      }
      const result = await f.sign()
      const signed = verifyDesktopFeed(
        readFileSync(result.output),
        (await readReleasePolicy(f.trust)).keys,
        7,
      )
      expect(signed.notice).toBe(legacySkyModelNotice)
      expect(signed.builds).toEqual([build, ...feed.builds])
    })
  }

  test('direct launch reports the exact displayed feed and cancellation reads no key material', async () => {
    const f = await setup()
    await f.prepare([archive('0.3.14')])
    const digest = hash('sha256', readFileSync(f.request))
    const kit = join(root, kitName)
    mkdirSync(kit, { mode: 0o700 })
    for (const file of [launcher, 'node', 'signer.mjs', 'review', reviewLauncher])
      writeFileSync(join(kit, file), 'test', { mode: 0o600 })
    const pin = await kitDigest(kit)
    const unused = () => {
      throw Error('Unexpected launch')
    }
    await expect(openReview(kit, 'aa'.repeat(32), f.request, digest, unused)).rejects.toThrow(
      /fingerprint/,
    )
    await expect(openReview(kit, pin, f.request, '00'.repeat(32), unused)).rejects.toThrow(
      /changed/,
    )
    const keyFile = join(f.keys, 'irodori-signing.json')
    renameSync(keyFile, keyFile + '.absent')
    let payload = ''
    const result = await openReview(kit, pin, f.request, digest, async (file) => {
      expect(file).toBe(join(kit, reviewLauncher))
      const selected = await claimSelection(kit, f.keys, f.trust)
      try {
        expect(selected.path).toBe(f.request)
        await expect(claimSelection(kit, f.keys, f.trust)).rejects.toThrow(/EEXIST/)
        await expect(
          signFeed(
            f.keys,
            f.trust,
            selected.path,
            f.provider,
            async (plan) => {
              const feed = JSON.parse(Buffer.from(plan.payload, 'base64').toString())
              payload = plan.sha256
              await selected.receipt.writeFile(`${feed.issuedAt} ${payload}\n`)
              return false
            },
            selected.sha256,
          ),
        ).rejects.toThrow(/Canceled/)
      } finally {
        await selected.receipt.close()
      }
    })
    expect(result).toMatchObject({ revision: 7, sha256: digest, payload })
    expect(payload).toHaveLength(64)
    expect(existsSync(join(kit, 'pending-review'))).toBe(false)
    await expect(
      openReview(kit, pin, f.request, digest, async () => {
        const selected = await claimSelection(kit, f.keys, f.trust)
        await selected.receipt.writeFile(`${Date.now()} ${'ab'.repeat(32)}\n`)
        await selected.receipt.close()
      }),
    ).rejects.toThrow(/Unexpected review payload/)
    expect(existsSync(join(kit, 'pending-review'))).toBe(false)
    expect(f.calls).toEqual([])
    expect(existsSync(f.output)).toBe(false)
    expect(readFileSync(join(f.state, 'latest.json'), 'utf8')).toBe('null')
    renameSync(keyFile + '.absent', keyFile)
    const approved = await openReview(kit, pin, f.request, digest, async () => {
      const selected = await claimSelection(kit, f.keys, f.trust)
      try {
        await signFeed(
          f.keys,
          f.trust,
          selected.path,
          f.provider,
          async (plan) => {
            const feed = JSON.parse(Buffer.from(plan.payload, 'base64').toString())
            await selected.receipt.writeFile(`${feed.issuedAt} ${plan.sha256}\n`)
            return true
          },
          selected.sha256,
        )
      } finally {
        await selected.receipt.close()
      }
    })
    const signed = readFileSync(f.output)
    expect(approved.payload).toBe(hash('sha256', signed.subarray(64)))
    expect(verifyDesktopFeed(signed, (await readReleasePolicy(f.trust)).keys, 7).revision).toBe(7)
    expect(f.calls.map((call) => call[0])).toEqual(['document', 'read'])
  })

  test('direct review rejects stale, aliased, substituted and private selections before approval', async () => {
    const f = await setup()
    await f.prepare([archive('0.3.14')])
    const digest = hash('sha256', readFileSync(f.request))
    const kit = join(root, kitName)
    mkdirSync(kit, { mode: 0o700 })
    const claim = () => claimSelection(kit, f.keys, f.trust)
    const alias = join(root, 'alias')
    symlinkSync(root, alias)
    for (const path of [
      join(alias, requestName),
      f.inventory,
      'desktop.irodorifeed',
      join(f.keys, requestName),
      join(f.trust, requestName),
    ]) {
      await withSelection(kit, path, digest, async () => {
        await expect(claim()).rejects.toThrow()
      })
    }
    await withSelection(kit, f.request, digest, async () => {
      const now = Date.now
      try {
        Date.now = () => now() + 121_000
        await expect(claim()).rejects.toThrow()
      } finally {
        Date.now = now
      }
      writeFileSync(f.request, 'changed')
      await expect(claim()).rejects.toThrow(/changed/)
    })
    await f.prepare([archive('0.3.13')])
    await expect(
      signFeed(
        f.keys,
        f.trust,
        f.request,
        f.provider,
        async () => {
          throw Error('Unexpected review')
        },
        digest,
      ),
    ).rejects.toThrow(/Selection changed/)
    expect(f.calls).toEqual([])
    expect(existsSync(f.output)).toBe(false)
  })

  test('offline practice has no real provider, accepts only its own sample and verifies cancel first', async () => {
    test.setTimeout(120_000)
    const stage = join(root, 'test-kit')
    execFileSync(process.execPath, ['scripts/release/mac-feed-package.ts', stage, '--practice'])
    const kit = join(stage, 'Irodori Signer Practice')
    expect(existsSync(join(kit, 'signer.mjs'))).toBe(false)
    const entry = join(kit, 'practice.mjs')
    expect(readFileSync(entry, 'utf8')).not.toMatch(
      /\/opt\/homebrew|macVault\(|configure-first-feed|fetch\(|osascript|OP_BIOMETRIC/,
    )
    expect(spawnSync(join(kit, 'node'), [entry], { input: 'approve\n' }).status).toBe(1)
    expect(spawnSync(join(kit, 'Practice.command'), [], { input: 'approve\n' }).status).toBe(1)
    const { practice }: { practice: typeof practiceRun } = await import(pathToFileURL(entry).href)
    for (const action of ['other', 'quit', 'early', 'cancel', 'sign']) {
      let directory = ''
      let done = false
      const challenges: string[] = []
      const run = practice(root, (_, operation, data) => {
        const prompt = JSON.parse(JSON.stringify(data))
        if (operation === 'choose') {
          directory = prompt.directory
          const sample = join(directory, requestName)
          expect(existsSync(sample)).toBe(true)
          const selected = action === 'other' ? join(root, requestName) : sample
          return Buffer.from(JSON.stringify(action === 'quit' ? null : selected))
        }
        if (operation === 'done') {
          expect(prompt.revision).toBe(270)
          expect(hash('sha256', readFileSync(prompt.output))).toBe(prompt.sha256)
          done = true
        } else {
          const feed = JSON.parse(Buffer.from(prompt.payload, 'base64').toString())
          expect(feed.builds.map((b: { version: string }) => b.version)).toEqual(['0.270.1'])
          expect(() => requireReleaseHistory(feed.history)).toThrow(/Trial versions/)
          expect(prompt.step).toBe(challenges.length ? 'sign' : 'cancel')
          expect(challenges).not.toContain(prompt.challenge)
          challenges.push(prompt.challenge)
          if (action === 'early' || (action === 'sign' && prompt.step === 'sign'))
            return Buffer.from(`approve ${prompt.challenge} ${prompt.sha256}\n`)
        }
        return Buffer.alloc(0)
      })
      if (action === 'other') await expect(run).rejects.toThrow(/practice file/)
      else if (action === 'early') await expect(run).rejects.toThrow(/Cancel first/)
      else expect(await run).toBe(action === 'sign')
      expect(done).toBe(action === 'sign')
      expect(directory).not.toBe('')
      expect(existsSync(directory)).toBe(false)
    }
  })

  test('a request, a late Linux build and a refresh sign exactly the reviewed v1 payloads', async () => {
    const f = await setup()
    const first = archive('0.3.14')
    writeFileSync(f.inventory, JSON.stringify({ revision: 7, qualified: [first] }))
    const args = ['scripts/release/desktop-feed.ts', 'request', f.inventory]
    execFileSync(process.execPath, args)
    expect(spawnSync(process.execPath, args).status).not.toBe(0)
    expect(
      spawnSync(process.execPath, [...args, '--1password', account, vault, f.owner.policy]).status,
    ).not.toBe(0)
    expect(f.calls).toEqual([])
    const { keys } = await readReleasePolicy(f.trust)
    const firstResult = await f.sign()
    expect(firstResult.output).toBe(f.output)
    const one = readFileSync(f.output)
    const firstFeed = verifyDesktopFeed(one, keys, 7)
    expect(firstFeed.history.at(-1)?.version).toBe('0.3.14')
    expect(firstFeed.expiresAt - firstFeed.issuedAt).toBe(desktopFeedLifetime)
    expect(f.reviews[0].kind).toBe('First feed')
    expect(f.reviews[0].sha256).toBe(hash('sha256', one.subarray(64)))
    expect(Buffer.from(f.reviews[0].payload, 'base64')).toEqual(one.subarray(64))
    expect(f.calls.map((c) => c[0])).toEqual(['document', 'read'])
    expect(f.calls[1][2]).toContain('/Irodori desktop ')
    expect(JSON.stringify(f.reviews)).not.toContain(account)
    await expect(f.sign()).rejects.toThrow()
    const late = archive('0.3.13', 'linux')
    await f.prepare([late], 8)
    await expect(f.sign()).rejects.toThrow()
    await f.prepare([{ ...first, upgradeFrom: '0.3.9' }, late], 8)
    await expect(f.sign()).rejects.toThrow(/change a release/)
    await f.prepare([first, late], 8)
    const second = await f.sign()
    const before = verifyDesktopFeed(readFileSync(second.output), keys, 8)
    expect(f.reviews[1].added).toEqual([desktopAsset('0.3.13', 'linux').url])
    expect(f.reviews[1].kind).toBe('New downloads')
    const refresh = await f.sign(second.output)
    const after = verifyDesktopFeed(readFileSync(refresh.output), keys, 9)
    expect(f.reviews[2]).toMatchObject({
      kind: 'Refresh',
      added: [],
      previousExpiry: new Date(before.expiresAt).toISOString(),
    })
    expect(after).toEqual({
      ...before,
      revision: 9,
      issuedAt: after.issuedAt,
      expiresAt: after.issuedAt + desktopFeedLifetime,
    })
    expect(after.expiresAt).toBeGreaterThan(before.expiresAt)
    expect(readFileSync(f.output)).toEqual(one)
    await expect(f.sign(second.output)).rejects.toThrow()
    const verified = execFileSync(process.execPath, [
      'scripts/release/desktop-feed.ts',
      'verify',
      refresh.output,
      join(f.trust, 'desktop.json'),
      root,
    ])
    expect(JSON.parse(verified.toString())).toEqual(after)
    expect(f.reviews).toHaveLength(3)
  })

  test('an expired receipt is historical evidence only and requires a new approval', async () => {
    const f = await setup()
    await f.prepare([archive('0.3.14')])
    const now = Date.now
    try {
      Date.now = () => now() - desktopFeedLifetime - 5000
      await f.sign()
    } finally {
      Date.now = now
    }
    const { keys } = await readReleasePolicy(f.trust)
    expect(() => verifyDesktopFeed(readFileSync(f.output), keys, 7)).toThrow(/Stale/)
    await expect(f.sign(f.output, () => false)).rejects.toThrow(/Canceled/)
    expect(f.calls).toHaveLength(2)
    const refresh = await f.sign(f.output)
    expect(verifyDesktopFeed(readFileSync(refresh.output), keys, 8).revision).toBe(8)
  })

  test('invalid requests, unsafe files and mislabeled archives never reach approval', async () => {
    const f = await setup()
    const feed = await f.prepare([archive('0.3.14')])
    const [build] = feed.builds
    const valid = feedRequest(feed)
    for (const bad of [
      Buffer.alloc(maxDesktopFeedBytes + 1),
      Buffer.from('{"schema":"irodori-feed-request-v1","command":"echo"}'),
      Buffer.from(JSON.stringify({ ...JSON.parse(valid.toString()), policy: f.owner.policy })),
      feedRequest({ ...feed, revision: 6 }),
      feedRequest({ ...feed, revision: 8 }),
      Buffer.from(valid.toString().replace('github.com', 'other.invalid')),
      Buffer.from(valid.toString().replace('26.0', '25.0')),
      feedRequest({ ...feed, builds: [{ ...build, size: build.size + 1 }] }),
      feedRequest({ ...feed, history: feed.history.map((n) => ({ ...n, highlight: 'Changed' })) }),
      feedRequest({
        ...feed,
        history: [...feed.history, { ...feed.history.at(-1)!, version: '0.251.1' }],
      }),
      feedRequest({
        ...feed,
        history: [...feed.history, { ...feed.history.at(-1)!, version: '0.265.1' }],
      }),
    ]) {
      writeFileSync(f.request, bad)
      await expect(f.sign()).rejects.toThrow()
    }
    writeFileSync(f.request, valid)
    chmodSync(f.request, 0o644)
    await expect(f.sign()).rejects.toThrow()
    chmodSync(f.request, 0o600)
    const path = join(root, basename(build.url))
    renameSync(path, path + '.old')
    symlinkSync(path + '.old', path)
    await expect(f.sign()).rejects.toThrow()
    rmSync(path)
    await f.prepare([archive('0.3.14', 'darwin', '0.3.13')])
    await expect(f.sign()).rejects.toThrow()
    expect(f.reviews).toEqual([])
    expect(f.calls).toEqual([])
    expect(existsSync(f.output)).toBe(false)
  })

  test('cancel, stale review, changed request or replaced archive do not open the vault', async () => {
    const f = await setup()
    const feed = await f.prepare([archive('0.3.14')])
    await expect(f.sign(f.request, () => false)).rejects.toThrow(/Canceled/)
    const now = Date.now
    try {
      await expect(
        f.sign(f.request, () => {
          Date.now = () => now() + 600_001
          return true
        }),
      ).rejects.toThrow(/expired/)
    } finally {
      Date.now = now
    }
    await expect(
      f.sign(f.request, () => {
        writeFileSync(f.request, 'changed')
        return true
      }),
    ).rejects.toThrow()
    writeFileSync(f.request, feedRequest(feed))
    await expect(
      f.sign(f.request, () => {
        const path = join(root, basename(feed.builds[0].url))
        renameSync(path, path + '.old')
        writeFileSync(path, readFileSync(path + '.old'))
        return true
      }),
    ).rejects.toThrow()
    expect(f.calls).toEqual([])
    expect(existsSync(f.output)).toBe(false)
  })

  test('racing signers reserve one revision and a damaged local receipt stops the next review', async () => {
    const f = await setup()
    await f.prepare([archive('0.3.14')])
    const results = await Promise.allSettled([f.sign(), f.sign()])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const count = f.reviews.length
    const receipt = join(f.state, 'latest.json')
    const original = readFileSync(receipt)
    writeFileSync(receipt, 'null')
    await expect(f.sign()).rejects.toThrow()
    writeFileSync(receipt, original)
    rmSync(join(f.state, 'reserved-7'))
    await expect(f.sign(f.output)).rejects.toThrow()
    expect(f.reviews).toHaveLength(count)
  })

  test('a late conflict or interrupted reservation cannot overwrite or reuse a revision', async () => {
    const f = await setup()
    await f.prepare([archive('0.3.14')])
    const provider = {
      ...f.provider,
      run(args: string[]) {
        if (args[0] === 'read') writeFileSync(f.output, 'occupied')
        return f.provider.run(args)
      },
    }
    await expect(signFeed(f.keys, f.trust, f.request, provider, async () => true)).rejects.toThrow(
      /already exists/,
    )
    expect(readFileSync(f.output, 'utf8')).toBe('occupied')
    rmSync(f.output)
    writeFileSync(join(f.state, 'reserved-7'), 'uncertain')
    await expect(f.sign()).rejects.toThrow(/pending revision/)
    expect(f.reviews).toEqual([])
    expect(existsSync(f.output)).toBe(false)
  })

  test('the sealed native reviewer and packaged entry have no headless signing route', async () => {
    test.setTimeout(120_000)
    const stage = join(root, 'stage')
    const kit = join(stage, kitName)
    const output = execFileSync(process.execPath, ['scripts/release/mac-feed-package.ts', stage], {
      encoding: 'utf8',
    })
    const pin = await kitDigest(kit)
    expect(output).toContain(pin)
    expect(readFileSync(join(kit, 'signer.mjs'), 'utf8')).not.toMatch(
      /practice\.mjs|fixtureArchive/,
    )
    const result = spawnSync(join(kit, 'node'), [join(kit, 'signer.mjs')], {
      input: 'approve\n',
      encoding: 'utf8',
    })
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('Signer stopped')
    expect(spawnSync(join(kit, launcher), [], { input: 'approve\n' }).status).not.toBe(0)
    expect(spawnSync(join(kit, reviewLauncher), [], { input: 'approve\n' }).status).not.toBe(0)
    expect(spawnSync(join(kit, reviewLauncher), [requestName]).status).not.toBe(0)
    expect(readFileSync(join(kit, reviewLauncher), 'utf8')).toContain(
      '"$PWD/signer.mjs" review-selected',
    )
    const direct = readFileSync(join(kit, reviewLauncher))
    writeFileSync(join(kit, reviewLauncher), 'replacement')
    expect(await kitDigest(kit)).not.toEqual(pin)
    writeFileSync(join(kit, reviewLauncher), direct)
    writeFileSync(join(kit, 'review'), 'replacement')
    expect(await kitDigest(kit)).not.toEqual(pin)
  })
})
