// The private review record and previous signed receipt live outside the
// candidate. Nothing supplied by GitHub selects a key, version or release base.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { basename, join } from 'node:path'
import {
  maxDesktopFeedBytes,
  verifyDesktopArchive,
  verifyDesktopFeed,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import { fetchDesktopFeed } from '../../src/main/desktop-updates/discovery/source.ts'
import {
  privateDirectory,
  readBrewFile,
  supervisorEnvironment,
  verifySupervisor,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { eligibleBrewVersion } from '../../src/main/desktop-updates/homebrew/proof.ts'
import { present, stageDirectory } from './desktop-release-workspace.ts'
import { inventory, review } from './mac-brew-review.ts'
import { kitDigest, kitName } from './mac-feed-kit.ts'
import { auditPilot } from './mac-pilot-audit.ts'
import { reviewMacCandidate } from './mac-release.ts'
import { retainArchives } from './mac-release-downloads.ts'
import { pilotCommit, pilotGit } from './mac-release-git.ts'
import { pilotFeed, verifyPilotFeed } from './mac-release-history.ts'
import { readReleasePolicy } from './mac-release-policy.ts'

export const digest = (data: Buffer) => hash('sha256', data)
export const read = async (path: string, limit = maxDesktopFeedBytes) =>
  (await readBrewFile(path, limit, true)).bytes

export async function keep(path: string, data: Buffer) {
  if (!(await present(path))) await writeFile(path, data, { mode: 0o600, flag: 'wx', flush: true })
  assert(
    (await read(path, data.length)).equals(data),
    'A saved release record differs. Stop and inspect it.',
  )
}

export async function folder(path: string) {
  if (!(await present(path))) await mkdir(path, { mode: 0o700 })
  await privateDirectory(path)
  return path
}

export async function prepareSession(root: string, version: string) {
  assert(eligibleBrewVersion(version))
  const trust = join(root, 'public-policy')
  const pilot = join(root, 'pilot')
  const session = join(pilot, version)
  for (const dir of [root, trust, pilot, session]) await privateDirectory(dir)
  const { candidate, signer, previous } = JSON.parse(
    (await read(join(session, 'review.json'), 1024)).toString(),
  )
  for (const pin of [candidate, signer, previous])
    assert(typeof pin === 'string' && /^[a-f0-9]{64}$/.test(pin))
  const kit = join(userInfo().homedir, kitName)
  assert((await kitDigest(kit)) === signer, 'Check the installed signer fingerprint.')
  const policy = await readReleasePolicy(trust)
  const prior = await read(join(session, 'previous.signed'))
  assert(digest(prior) === previous, 'The previous receipt changed.')
  const before = verifyDesktopFeed(prior, policy.keys, policy.minimumRevision)
  let priorRefresh: Buffer | undefined
  if (
    before.builds.some((build) => build.platform === 'darwin' && eligibleBrewVersion(build.version))
  ) {
    const previousVersion = before.history.at(-1)!.version
    const old = join(pilot, previousVersion)
    const verified = await review(
      trust,
      join(old, 'input'),
      previousVersion,
      join(old, 'verified/release'),
    )
    assert(
      verified.wire.equals(prior) && verified.refresh,
      'Missing the verified previous feed pair.',
    )
    priorRefresh = verified.refresh
  }
  const { plan, receipt, draft, assets, downloads } = await reviewMacCandidate(
    root,
    version,
    candidate,
  )
  const commit = await pilotGit((git) => pilotCommit(git, plan), plan.commit)
  const github = { version, commit, body: draft.body, name: draft.name, assets }
  const input = join(session, 'input')
  const archive = assets[0]
  if (!(await present(input))) {
    await stageDirectory(input, async (dir) => {
      for (const name of [archive.name, archive.name + '.sha256'])
        await copyFile(
          join(downloads, name),
          join(dir, name),
          constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE,
        )
      const local = join(dir, archive.name)
      await verifyDesktopArchive(local, archive)
      assert.equal(inventory(local, '--zip'), receipt.audit.inventory)
      // Only extract the pinned, locally built editor. Historical downloads stay opaque.
      const options = { env: supervisorEnvironment, timeout: 180_000 }
      execFileSync('/usr/bin/ditto', ['-x', '-k', local, join(dir, 'unpacked')], options)
      execFileSync('/bin/cp', ['-cR', join(root, version, 'kit'), join(dir, 'kit')], options)
    })
  }
  await privateDirectory(input)
  await verifySupervisor(join(input, 'kit'), receipt.supervisor)
  const audit = await auditPilot(input, version, trust, plan.changelog)
  assert.deepEqual(
    { ...audit, passed: receipt.audit.passed },
    receipt.audit,
    'The extracted application changed.',
  )
  const cache = await folder(join(pilot, 'archives'))
  await retainArchives(cache, before)
  for (const build of before.builds) {
    const name = basename(build.url)
    const path = join(input, name)
    if (!(await present(path)))
      await copyFile(join(cache, name), path, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
  }
  const proposed = await pilotFeed(input, prior, trust, version, archive.sha256, plan.changelog)
  const reply = join(input, 'desktop-r' + proposed.feed.revision + '.signed')
  const live = await fetchDesktopFeed(AbortSignal.timeout(20_000))
  if (!live.equals(prior)) {
    assert(
      (await present(reply)) && live.equals(await read(reply)),
      'Live discovery differs from this release. Stop before signing.',
    )
    verifyPilotFeed(live, proposed.request, policy.keys, proposed.feed.revision)
  }
  return {
    session,
    input,
    pilot,
    plan,
    github,
    policy,
    trust,
    audit,
    downloads,
    prior,
    priorRefresh,
    live: live.equals(prior) ? undefined : live,
    kit,
    signer: String(signer),
    proposed,
    reply,
  }
}

export type PilotSession = Awaited<ReturnType<typeof prepareSession>>
