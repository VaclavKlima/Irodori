import { expect, test } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { datedFeed, feedRequest } from '../scripts/release/desktop-inventory.ts'
import {
  authorizeUpgrades,
  desktopApproval,
  enroll,
  signedRecord,
  stagePair,
} from '../scripts/release/mac-release-approval.ts'
import { checkPublishedAssets, pilotAssetNames } from '../scripts/release/mac-release-downloads.ts'
import {
  pilotCommit,
  pilotGit,
  pushPilotTag,
  remote,
  type PilotGit,
} from '../scripts/release/mac-release-git.ts'
import { runPilot, waitForPublished } from '../scripts/release/mac-release-pilot.ts'
import { nextPilotReview } from '../scripts/release/mac-release.ts'
import { releasePolicy } from '../scripts/release/mac-release-policy.ts'
import { digest, keep, type PilotSession } from '../scripts/release/mac-release-session.ts'
import { brewIdentity, verifyBrewIdentity } from '../src/main/desktop-updates/homebrew/proof.ts'
import { key, privateKey, publicKey, dir, seal } from './desktop-update-brew.helpers'
import { prepareDistribution, prior, version } from './desktop-update-distribution.helpers'
import { build, config, signed } from './desktop-updates.helpers'

let root: string
test.beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'mac-pilot-')))
})
test.afterEach(async () => {
  await rm(root, { force: true, recursive: true })
})

test('CI and redirected input cannot approve or start a signing session', () => {
  const result = spawnSync(
    process.execPath,
    [resolve('scripts/release/mac-release-pilot.ts'), version, '--approve'],
    {
      env: { HOME: root, CI: '1' },
      cwd: root,
      encoding: 'utf8',
      input: 'PUBLISH ' + version + '\n',
    },
  )
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('interactive Terminal')
})

test('only the exact versioned source can be tagged and retries never replace a tag', async () => {
  await pilotGit((git) => {
    const blob = git(['hash-object', '-w', '--stdin'], Buffer.from('old\n'))
    const tree = git(['mktree'], Buffer.from('100644 blob ' + blob + '\tversion\n'))
    const commit = git(['commit-tree', tree, '-m', 'base'])
    const patch = '--- a/version\n+++ b/version\n@@ -1 +1 @@\n-old\n+new\n'
    const plan = {
      commit,
      version,
      previous: prior,
      files: new Map([['version', 'new\n']]),
      patch,
      notes: Buffer.from('Notes'),
      changelog: 'Test',
    }
    const result = pilotCommit(git, plan)
    expect(git(['show', result + ':version'])).toBe('new')
    expect(git(['rev-parse', result + '^'])).toBe(commit)
    expect(git(['show', commit + ':version'])).toBe('old')
    expect(() => pilotCommit(git, { ...plan, patch: patch.replace('+new', '+other') })).toThrow(
      /patch content/,
    )
    expect(() => pilotCommit(git, { ...plan, files: new Map() })).toThrow(/patch paths/)
    const ref = 'refs/tags/v' + version
    let current = ''
    let pushes = 0
    const repo: PilotGit = (args, input) => {
      if (args[0] === 'ls-remote') {
        expect(args).toEqual(['ls-remote', '--refs', remote, ref])
        return current
      }
      if (args[0] === 'push') {
        expect(args).toEqual([
          'push',
          '--porcelain',
          '--no-follow-tags',
          remote,
          result + ':' + ref,
        ])
        pushes++
        return (current = result + '\t' + ref)
      }
      if (args[0] === 'commit-tree') return result
      return git(args, input)
    }
    pushPilotTag(repo, plan, result)
    pushPilotTag(repo, plan, result)
    current = commit + '\t' + ref
    expect(() => pushPilotTag(repo, plan, result)).toThrow(/tag conflict/)
    expect(pushes).toBe(1)
  })
})

test('cancel, changed downloads and failed signing each stop at the right boundary', async () => {
  const pair = { staged: root, wire: Buffer.from('desktop'), refresh: Buffer.from('tap') }
  const order = [
    'enrollment',
    'PUBLISH ' + version,
    'github',
    'download',
    'sign',
    'ACTIVATE ' + version,
    'pages',
    'live',
  ]
  for (const stop of order) {
    const calls: string[] = []
    const step = async (label: string) => {
      calls.push(label)
      if (label === stop) throw Error('aborted')
    }
    await expect(
      runPilot(version, 'a'.repeat(40), 5, {
        async approve(_summary, challenge) {
          calls.push(challenge)
          return challenge !== stop
        },
        enroll: () => step('enrollment'),
        publish: () => step('github'),
        download: () => step('download'),
        async sign() {
          await step('sign')
          return pair
        },
        activate: () => step('pages'),
        confirm: () => step('live'),
      }),
    ).rejects.toThrow(/aborted|Stopped/)
    expect(calls).toEqual(order.slice(0, order.indexOf(stop) + 1))
  }
})

test('a saved signature is reusable only for the exact payload and key', async () => {
  const path = join(root, 'identity')
  const payload = Buffer.from('approved')
  const issue = async (data: Buffer) => sign(null, data, privateKey)
  const refuse = async () => {
    throw Error('unexpected signing attempt')
  }
  const proof = await signedRecord(path, publicKey, payload, 'identity', issue)
  expect(await signedRecord(path, publicKey, payload, 'identity', refuse)).toEqual(proof)
  await expect(
    signedRecord(path, publicKey, Buffer.from('new'), 'identity', refuse),
  ).rejects.toThrow(/signature/)
  await expect(
    signedRecord(path, generateKeyPairSync('ed25519').publicKey, payload, 'identity', refuse),
  ).rejects.toThrow(/signature/)
  await writeFile(path, Buffer.concat([proof, Buffer.from('extra')]))
  await expect(signedRecord(path, publicKey, payload, 'identity', refuse)).rejects.toThrow(
    /changed/,
  )
})

test('an attended pilot stages and rechecks both signed feeds with disposable keys and an inert Mac app', async () => {
  test.skip(process.platform !== 'darwin' || process.arch !== 'arm64', 'Mac code signing fixture')
  const mask = process.umask(0o077)
  try {
    const f = prepareDistribution(root)
    const { input, trust, tap } = f
    const publisher = generateKeyPairSync('ed25519')
      .publicKey.export({ type: 'spki', format: 'der' })
      .toString('base64')
    const policy = releasePolicy({ config, enrollment: key, publisher })
    const path = join(tap, 'Identities', version + '.signed')
    const { sha256, cdhash, payload } = verifyBrewIdentity(await readFile(path), version, key)
    await rm(path)
    await rm(f.feedPath)
    const previousZip = Buffer.from('retained ZIP')
    const previous = {
      ...build(prior, { platform: 'darwin', requirements: { minimumMacOS: '26.0' } }),
      sha256: digest(previousZip),
      size: previousZip.length,
    }
    const archive = join(input, basename(previous.url))
    await writeFile(archive, previousZip)
    const saved = join(root, prior, 'input/tap/Identities')
    dir(saved)
    await writeFile(
      join(saved, prior + '.signed'),
      seal(brewIdentity(prior, previous.sha256, 'ab'.repeat(20)).payload),
    )
    const feed = datedFeed(
      { ...f.listing, builds: [previous, ...f.listing.builds] },
      Date.now() - 1000,
      3,
    )
    const wire = signed(feed)
    const session = {
      session: root,
      input,
      trust,
      pilot: root,
      policy,
      reply: join(input, 'desktop-r5.signed'),
      plan: { version, changelog: await readFile(join(root, 'CHANGELOG.md'), 'utf8') },
      audit: { sha256, cdhash, enrollmentPayloadSha256: digest(payload) },
      proposed: { feed, request: feedRequest(feed), inventory: Buffer.from('inventory') },
    } as PilotSession
    const payloads: string[] = []
    const issue = async (data: Buffer, description: string) => {
      payloads.push(description)
      return sign(null, data, privateKey)
    }
    const assets = pilotAssetNames(version).map((name) => {
      const data = name.endsWith('.zip') ? f.zip : Buffer.from(name)
      return { name, data, size: data.length, sha256: digest(data) }
    })
    let target: ReturnType<typeof brewIdentity>
    let published = false
    let active = false
    let verified = false
    const run = () =>
      runPilot(version, 'a'.repeat(40), 5, {
        approve: async () => true,
        async enroll() {
          target = await enroll(session, issue)
        },
        async publish() {
          published = true
        },
        async download() {
          expect(published).toBe(true)
          await checkPublishedAssets(version, assets, async (url) => {
            const { data, size } = assets.find((a) => String(url).endsWith('/' + a.name))!
            return new Response(data, { headers: { 'Content-Length': String(size) } })
          })
          await keep(session.reply, wire)
        },
        async sign() {
          const approved = await desktopApproval(session)
          await authorizeUpgrades(session, target, approved, issue)
          return stagePair(session, approved, issue)
        },
        async activate(pair) {
          expect(pair.wire.equals(wire)).toBe(true)
          active = true
        },
        async confirm(pair) {
          expect(active).toBe(true)
          let tries = 0
          let pauses = 0
          const reminder = await waitForPublished(
            session,
            pair,
            async (url) => {
              if (++tries === 1) return new Response('missing', { status: 404 })
              if (tries === 2) return new Response('previous')
              return new Response(
                new Uint8Array(String(url).endsWith('.json') ? pair.refresh : wire),
              )
            },
            async () => {
              pauses++
            },
          )
          expect(pauses).toBe(2)
          expect(reminder.revision).toBe(5)
          verified = true
        },
      })
    await run()
    expect(verified).toBe(true)
    expect(payloads).toHaveLength(3)
    expect(payloads[1]).toContain(prior + ' → ' + version)
    await run()
    expect(payloads).toHaveLength(3)
    const publishedDir = join(root, 'pilot', version)
    const trustPath = join(root, 'public-policy')
    dir(publishedDir)
    dir(trustPath)
    const signer = 'ab'.repeat(32)
    const candidate = '12'.repeat(32)
    const next = join(root, 'pilot', '1.2.5')
    await writeFile(join(publishedDir, 'review.json'), JSON.stringify({ signer }))
    await nextPilotReview(root, '1.2.5', version, candidate)
    await expect(readFile(join(next, 'review.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    await writeFile(join(publishedDir, 'published.signed'), wire)
    await writeFile(join(trustPath, 'desktop.json'), JSON.stringify(config))
    for (const [name, data] of Object.entries({
      desktop: config.publicKeys[0],
      enrollment: key,
      setup: publisher,
    }))
      await writeFile(join(trustPath, name + '.der'), Buffer.from(data, 'base64'))
    await nextPilotReview(root, '1.2.5', version, candidate)
    expect(await readFile(join(next, 'previous.signed'))).toEqual(wire)
    expect(JSON.parse(await readFile(join(next, 'review.json'), 'utf8'))).toEqual({
      candidate,
      signer,
      previous: digest(wire),
    })
    await expect(nextPilotReview(root, '1.2.5', version, 'cd'.repeat(32))).rejects.toThrow()
    await writeFile(session.reply, signed({ ...feed, revision: 6 }))
    await expect(desktopApproval(session)).rejects.toThrow(/does not match/)
  } finally {
    process.umask(mask)
  }
})
