// Owner side of the manual feed handoff. No paths, executable code, keys,
// timestamps or consent are taken from the producer's JSON.
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { createReadStream, lstatSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { isDeepStrictEqual, promisify } from 'node:util'
import { createZstdDecompress } from 'node:zlib'
import {
  compareStableVersions,
  highlightsFile,
  maxDesktopFeedBytes,
  verifyDesktopArchive,
  verifyDesktopFeed,
  type DesktopBuild,
  type DesktopFeed,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import { desktopFeedEndpoint } from '../../src/main/desktop-updates/discovery/source.ts'
import {
  checkSupervisorPins,
  eligibleBrewVersion,
  verifyBrewIdentity,
  type SupervisorPins,
} from '../../src/main/desktop-updates/homebrew/proof.ts'
import {
  brewFile,
  brewFileIdentity,
  privateDirectory,
  readBrewFile,
  supervisorEnvironment,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { syncFile } from '../../src/main/export/files.ts'
import { DESKTOP_ID } from '../../src/shared/desktop-identity.ts'
import { legacySkyModelNotice, skyModelCredit } from '../../src/shared/sky-model-license.ts'
import { datedFeed, feedRequest, requestName } from './desktop-inventory.ts'
import { requireReleaseHistory } from './desktop-highlights.ts'
import { readReleasePolicy } from './mac-release-policy.ts'
import { signWithVault, type Vault } from './mac-release-vault.ts'

const encode = (value: unknown) => Buffer.from(JSON.stringify(value))
const create = (path: string, data: Buffer) =>
  writeFile(path, data, { mode: 0o600, flag: 'wx', flush: true })
const digest = (data: Buffer) => hash('sha256', data)
const signedName = (revision: number) => `desktop-r${revision}.signed`
const archiveLimit = 2 ** 31 - 1
const reviewLifetime = 10 * 60_000

interface Owner {
  account: string
  vault: string
  policy: string
  kit: string
}

function ownerRecord({ account, vault, policy, kit }: Owner) {
  assert([account, vault].every((id) => typeof id === 'string' && /^[a-zA-Z0-9]{26}$/.test(id)))
  for (const pin of [policy, kit]) assert(typeof pin === 'string' && /^[a-f0-9]{64}$/.test(pin))
  return encode({ account, vault, policy, kit })
}

// Provision once, outside the kit and the exchange directory. Missing state
// on later launches is an error, never a request to start at revision one.
export async function provisionSigner(root: string, trust: string, owner: Owner) {
  await privateDirectory(root)
  assert(trust !== root && !trust.startsWith(root + sep))
  const record = ownerRecord(owner)
  const local = join(root, 'trust')
  const state = join(root, 'feed-signer')
  assert(!lstatSync(state, { throwIfNoEntry: false }), 'Signer already configured.')
  assert((await readReleasePolicy(local)).policy === owner.policy)
  // Only public material is copied, only on the owner's explicit first setup.
  // Never update a pre-existing public handoff to fit this Mac.
  if (!lstatSync(trust, { throwIfNoEntry: false })) {
    await mkdir(trust, { mode: 0o700 })
    await privateDirectory(trust)
    for (const name of ['desktop.der', 'desktop.json', 'enrollment.der', 'setup.der']) {
      const { bytes } = await readBrewFile(join(local, name), 4096)
      await create(join(trust, name), bytes)
    }
    await syncFile(trust)
  }
  await privateDirectory(trust)
  assert((await readReleasePolicy(trust)).policy === owner.policy)
  await mkdir(state, { mode: 0o700 })
  await create(join(state, 'latest.json'), encode(null))
  await create(join(state, 'owner.json'), record)
  await syncFile(state)
  await syncFile(root)
}

export async function signerOwner(root: string) {
  const state = join(root, 'feed-signer')
  await privateDirectory(root)
  await privateDirectory(state)
  const { bytes } = await readBrewFile(join(state, 'owner.json'), 512, true)
  const owner: Owner = JSON.parse(bytes.toString())
  assert(bytes.equals(ownerRecord(owner)))
  return owner
}

// Authenticate the last *local receipt* at its recorded signing time. It
// may have expired while the Mac was off. Never use it as a live offer.
export async function previousFeed(
  directory: string,
  trust: Awaited<ReturnType<typeof readReleasePolicy>>,
) {
  await privateDirectory(directory)
  const { bytes } = await readBrewFile(
    join(directory, 'latest.json'),
    2 * maxDesktopFeedBytes,
    true,
  )
  if (bytes.equals(encode(null))) return null
  const { issuedAt, signed } = JSON.parse(bytes.toString())
  const wire = Buffer.from(signed, 'base64')
  assert(bytes.equals(encode({ issuedAt, signed: wire.toString('base64') })))
  const feed = verifyDesktopFeed(wire, trust.keys, trust.minimumRevision, issuedAt)
  requireReleaseHistory(feed.history)
  assert(feed.issuedAt === issuedAt)
  const reservation = await readBrewFile(join(directory, `reserved-${feed.revision}`), 256, true)
  assert(
    reservation.bytes.equals(
      encode({ revision: feed.revision, sha256: digest(wire.subarray(64)) }),
    ),
  )
  return { feed, wire }
}

function checkAdditions(feed: DesktopFeed, prior?: DesktopFeed) {
  assert(feed.builds.some((build) => build.version === feed.history.at(-1)?.version))
  for (const note of feed.history) {
    for (const text of [note.title, note.highlight, note.migrationWarning ?? ''])
      assert(text.length <= 4096 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text))
  }
  if (!prior) return feed.builds
  assert(isDeepStrictEqual(feed.history.slice(0, prior.history.length), prior.history))
  const remaining = new Map(feed.builds.map((build) => [build.url, build]))
  for (const old of prior.builds) {
    assert(isDeepStrictEqual(remaining.get(old.url), old), 'Do not remove or change a release.')
    remaining.delete(old.url)
  }
  return [...remaining.values()]
}

async function archiveMetadata(path: string, member: string, maxBuffer = maxDesktopFeedBytes) {
  // macOS tar delegates .zst to a PATH executable. Keep the system-only
  // environment and decompress in the pinned Node runtime instead.
  const linux = path.endsWith('.tar.zst')
  const result = promisify(execFile)('/usr/bin/tar', ['-xOf', linux ? '-' : path, member], {
    cwd: '/',
    env: supervisorEnvironment,
    encoding: 'buffer',
    maxBuffer,
    timeout: 60_000,
  })
  if (linux) {
    const stream = pipeline(createReadStream(path), createZstdDecompress(), result.child.stdin!)
    await Promise.all([stream, result])
  } else result.child.stdin!.end()
  return (await result).stdout
}

export interface FeedPilot {
  policy: string
  hashes: SupervisorPins
}

type Policy = Awaited<ReturnType<typeof readReleasePolicy>>
type PilotDownload = { url: string; cdhash: string }

async function checkMacPackage(
  path: string,
  build: DesktopBuild & { platform: 'darwin' },
  pins: Policy,
  pilot?: FeedPilot,
): Promise<PilotDownload | undefined> {
  const {
    version,
    requirements: { minimumMacOS: minimum },
  } = build
  const plist = await archiveMetadata(path, 'Irodori.app/Contents/Info.plist')
  const info = JSON.parse(
    execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], {
      input: plist,
      encoding: 'utf8',
      cwd: '/',
      env: supervisorEnvironment,
      stdio: ['pipe', 'pipe', 'ignore'],
      maxBuffer: maxDesktopFeedBytes,
      timeout: 5000,
    }),
  )
  assert(info.CFBundleIdentifier === DESKTOP_ID && info.CFBundleExecutable === 'Irodori')
  assert(info.CFBundleVersion === version && info.CFBundleShortVersionString === version)
  assert(info.LSMinimumSystemVersion === minimum, 'Wrong macOS deployment floor.')
  const main = await archiveMetadata(
    path,
    'Irodori.app/Contents/Resources/app/out/main/index.js',
    8 * 1024 ** 2,
  )
  const resources = 'Irodori.app/Contents/Resources'
  const dir = resources + '/app/out/main'
  const members = execFileSync('/usr/bin/tar', ['-tf', path, '--include', dir + '/*'], {
    cwd: '/',
    env: supervisorEnvironment,
    encoding: 'utf8',
    maxBuffer: maxDesktopFeedBytes,
    timeout: 60_000,
  }).split('\n')
  assert(
    main.length &&
      !main.includes('verify-irodori-setup') &&
      !members.includes(dir + '/setup-bridge.json'),
    'Not a public editor.',
  )
  const admission = dir + '/homebrew-admission.json'
  const managed = main.includes('homebrew-supervisor')
  if (!managed && !members.includes(admission)) return
  assert(
    pilot && managed && eligibleBrewVersion(version) && pilot.policy === pins.policy,
    'Not an approved Mac pilot.',
  )
  checkSupervisorPins(pilot.hashes)
  const { enrollment: key, config: discovery } = pins.trust
  const expected = { protocol: 1, key, hashes: pilot.hashes, discovery }
  assert(members.filter((name) => name === admission).length === 1)
  assert(
    (await archiveMetadata(path, admission, 1024)).equals(encode(expected)),
    'Unexpected pilot admission policy.',
  )
  for (const value of [
    desktopFeedEndpoint,
    key,
    ...discovery.publicKeys,
    ...Object.values(pilot.hashes),
  ])
    assert(main.includes(value), 'Missing compiled pilot policy.')
  const notice = await archiveMetadata(path, resources + '/READ-ME-FIRST.md')
  assert(
    notice.toString().startsWith(`# Irodori ${version} · Mac update pilot\n`),
    'Missing pilot notice.',
  )
  // The enrollment owner can authorize the exact archive before discovery.
  // This is an identity only. Upgrades must still bind the final signed feed.
  const { bytes } = await readBrewFile(
    join(dirname(path), 'tap/Identities', version + '.signed'),
    4096,
  )
  const identity = verifyBrewIdentity(bytes, version, key)
  assert(identity.sha256 === build.sha256, 'Pilot identity does not match the ZIP.')
  return { url: build.url, cdhash: identity.cdhash }
}

async function checkArchives(
  directory: string,
  feed: DesktopFeed,
  additions: DesktopBuild[],
  pins: Policy,
  pilot?: FeedPilot,
) {
  const identities: string[] = []
  const pilots: PilotDownload[] = []
  for (const build of feed.builds) {
    const path = join(directory, basename(build.url))
    const before = await brewFile(path, archiveLimit)
    const actual = await verifyDesktopArchive(path, build)
    if (additions.includes(build)) {
      // Read only fixed metadata members to stdout, never unpack or run
      // a package. A request alone cannot rewrite the bundled release notes.
      if (build.platform === 'darwin') {
        const shared = await checkMacPackage(path, build, pins, pilot)
        if (shared) pilots.push(shared)
      }
      const base =
        build.platform === 'darwin'
          ? 'Irodori.app/Contents/Resources/app'
          : 'Irodori-linux-x64/resources/app'
      const pkg = JSON.parse((await archiveMetadata(path, `${base}/package.json`)).toString())
      assert(
        pkg.name === 'irodori' && pkg.version === build.version && pkg.main === 'out/main/index.js',
      )
      const notes = await archiveMetadata(path, `${base}/${highlightsFile}`)
      const history = feed.history.slice(
        0,
        feed.history.findIndex((r) => r.version === build.version) + 1,
      )
      // The v1 wire notice is fixed. Each archive must still match its own bundled model.
      const notice =
        compareStableVersions(build.version, '0.3.15') <= 0 ? legacySkyModelNotice : skyModelCredit
      assert(notes.equals(encode({ schema: 1, notice, history })), 'Notes differ.')
    }
    const after = await brewFile(path, archiveLimit)
    for (const info of [before, after])
      assert(brewFileIdentity(info) === brewFileIdentity(actual) && info.ctimeNs === actual.ctimeNs)
    identities.push(`${brewFileIdentity(actual)}:${actual.ctimeNs}`)
  }
  return { identities, pilots }
}

export interface FeedReview {
  kind: 'First feed' | 'New downloads' | 'Refresh'
  added: string[]
  pilots?: PilotDownload[]
  payload: string
  sha256: string
  policy: string
  desktop: string
  previousExpiry: string | null
}

export async function signFeed(
  root: string,
  trust: string,
  selected: string,
  provider: Vault,
  review: (plan: FeedReview) => Promise<boolean>,
  expectedDigest?: string,
  pilot?: FeedPilot,
) {
  const owner = await signerOwner(root)
  assert(provider.account === owner.account && provider.vault === owner.vault)
  await privateDirectory(trust)
  const pins = await readReleasePolicy(trust)
  assert(pins.policy === owner.policy)
  const directory = dirname(selected)
  const directoryId = await privateDirectory(directory)
  for (const privatePath of [root, trust])
    assert(directory !== privatePath && !directory.startsWith(privatePath + sep))

  const records = join(root, 'feed-signer')
  const prior = await previousFeed(records, pins)
  const revision = prior ? prior.feed.revision + 1 : pins.minimumRevision
  const slot = join(records, `reserved-${revision}`)
  const next = join(records, 'next.json')
  const issuedAt = Date.now()
  const started = performance.now()
  assert(!prior || issuedAt > prior.feed.issuedAt)
  const input = await readBrewFile(selected, maxDesktopFeedBytes, true)
  if (expectedDigest !== undefined)
    assert.equal(digest(input.bytes), expectedDigest, 'Selection changed.')
  let feed: DesktopFeed
  if (basename(selected) === requestName) {
    feed = datedFeed(JSON.parse(input.bytes.toString()), issuedAt, revision)
    assert(feed.revision === revision && feedRequest(feed).equals(input.bytes), 'Invalid request.')
  } else {
    assert(prior && basename(selected) === signedName(prior.feed.revision))
    assert(prior.wire.equals(input.bytes), 'Only the last approved feed can be refreshed.')
    feed = datedFeed({ ...prior.feed, revision }, issuedAt, revision)
  }
  const additions = checkAdditions(feed, prior?.feed)
  assert(additions.length || basename(selected) !== requestName, 'Select the last feed to refresh.')
  const payload = encode(feed)
  const sha256 = digest(payload)
  const output = join(directory, signedName(revision))
  const fresh = () => {
    const age = Date.now() - issuedAt
    assert(
      age >= 0 && age < reviewLifetime && performance.now() - started < reviewLifetime,
      'Review expired.',
    )
  }
  async function unchanged() {
    fresh()
    assert((await privateDirectory(directory)) === directoryId)
    const current = await readBrewFile(selected, maxDesktopFeedBytes, true)
    assert(input.id === current.id && input.bytes.equals(current.bytes))
    assert(isDeepStrictEqual(owner, await signerOwner(root)))
    assert((await readReleasePolicy(trust)).policy === owner.policy)
    assert((await readReleasePolicy(join(root, 'trust'))).policy === owner.policy)
    for (const path of [output, slot, next])
      assert(
        !lstatSync(path, { throwIfNoEntry: false }),
        'Output or pending revision already exists.',
      )
    assert(isDeepStrictEqual(await previousFeed(records, pins), prior))
  }
  const checked = await checkArchives(directory, feed, additions, pins, pilot)
  const { identities, pilots } = checked
  await unchanged()
  const plan: FeedReview = {
    kind: !prior ? 'First feed' : additions.length ? 'New downloads' : 'Refresh',
    added: additions.map((build) => build.url),
    ...(pilots.length ? { pilots } : {}),
    payload: payload.toString('base64'),
    sha256,
    policy: pins.policy,
    desktop: pins.fingerprints.desktop,
    previousExpiry: prior ? new Date(prior.feed.expiresAt).toISOString() : null,
  }
  const signature = await signWithVault(
    root,
    {
      ...provider,
      async approve(_summary, challenge) {
        assert(challenge === `SIGN ${sha256.slice(0, 8)}`)
        if (!(await review(plan))) return false
        await unchanged()
        assert(
          isDeepStrictEqual(
            await checkArchives(directory, feed, pilots.length ? additions : [], pins, pilot),
            checked,
          ),
        )
        await unchanged()
        return true
      },
    },
    owner.policy,
    'desktop',
    payload,
    pins.keys[0],
    'desktop update feed',
    {
      revision,
      config: pins.trust.config,
      async beforeSign() {
        await unchanged()
        for (const [i, build] of feed.builds.entries()) {
          const file = await brewFile(join(directory, basename(build.url)), archiveLimit)
          assert(`${brewFileIdentity(file)}:${file.ctimeNs}` === identities[i])
        }
        fresh()
        // A concurrent signer loses this exclusive slot. An interruption
        // leaves it occupied, never silently reusing a possible signature.
        await create(slot, encode({ revision, sha256 }))
        await syncFile(records)
        fresh()
      },
    },
  )
  const wire = Buffer.concat([signature, payload])
  verifyDesktopFeed(wire, pins.keys, revision)
  await create(next, encode({ issuedAt, signed: wire.toString('base64') }))
  await rename(next, join(records, 'latest.json'))
  await syncFile(records)
  assert((await previousFeed(records, pins))?.wire.equals(wire))
  assert((await privateDirectory(directory)) === directoryId)
  await create(output, wire)
  assert((await readBrewFile(output, maxDesktopFeedBytes, true)).bytes.equals(wire))
  return { output, revision, expiresAt: feed.expiresAt, sha256: digest(wire) }
}
