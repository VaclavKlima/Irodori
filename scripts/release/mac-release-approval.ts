// The checkout can prepare a request. Only the installed revision-aware
// desktop signer can approve it. Enrollment uses its own key and prompts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { verify, type KeyObject } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { maxDesktopFeedBytes } from '../../src/main/desktop-updates/discovery/releases.ts'
import {
  brewIdentity,
  brewToken,
  brewUpgradePayload,
  eligibleBrewVersion,
  enrollmentKey,
  verifyBrewIdentity,
} from '../../src/main/desktop-updates/homebrew/proof.ts'
import { requestName } from './desktop-inventory.ts'
import { present, stageDirectory } from './desktop-release-workspace.ts'
import { stageDistribution } from './mac-brew-distribution.ts'
import { authenticate, contents, proofName, review } from './mac-brew-review.ts'
import { openReview } from './mac-feed-open.ts'
import { previousFeed, signerOwner } from './mac-feed-signer.ts'
import { verifyPilotFeed } from './mac-release-history.ts'
import { digest, folder, keep, read, type PilotSession } from './mac-release-session.ts'
import { macVault, signingRoot, signWithVault } from './mac-release-vault.ts'

type Endorse = (payload: Buffer, description: string, revision?: number) => Promise<Buffer>

export async function signedRecord(
  path: string,
  key: KeyObject,
  payload: Buffer,
  description: string,
  sign: Endorse,
  revision?: number,
  detached = false,
) {
  const saved = await present(path)
  const data = saved
    ? await read(path, maxDesktopFeedBytes)
    : await sign(payload, description, revision)
  const signature = data.subarray(0, 64)
  assert(
    verify(null, payload, key, signature),
    'The enrollment signature does not match the reviewed bytes.',
  )
  const record = detached ? signature : Buffer.concat([signature, payload])
  if (saved) assert(data.equals(record), 'The signed record changed.')
  else await keep(path, record)
  return record
}

export async function ownerSession(session: PilotSession) {
  const { policy, signer, prior, reply, proposed } = session
  const root = signingRoot()
  const owner = await signerOwner(root)
  assert(owner.kit === signer && owner.policy === policy.policy, 'Signer and review policy differ.')
  // Refuse to publish new bytes if a prior signature or reservation is unresolved.
  const records = join(root, 'feed-signer')
  const latest = await previousFeed(records, policy)
  const revision = proposed.feed.revision
  assert(
    latest && !(await present(join(records, 'next.json'))),
    'Check the owner ledger before continuing.',
  )
  if (latest.wire.equals(prior)) {
    assert(
      !(await present(reply)) && !(await present(join(records, 'reserved-' + revision))),
      'Check the pending desktop revision. Do not sign again.',
    )
  } else {
    // A crash after the ledger commit may have prevented delivery of the reply.
    verifyPilotFeed(latest.wire, proposed.request, policy.keys, revision)
    await keep(reply, latest.wire)
  }
  const vault = await macVault(owner.account, owner.vault)
  const { config, enrollment } = policy.trust
  const key = enrollmentKey(enrollment, config)
  const sign: Endorse = (payload, description, revision) =>
    signWithVault(root, vault, policy.policy, 'enrollment', payload, key, description, {
      config,
      revision,
    })
  return { sign, approve: vault.approve }
}

export async function enroll(
  { input, plan: { version }, audit, policy }: PilotSession,
  sign: Endorse,
) {
  const { enrollment, config } = policy.trust
  const key = enrollmentKey(enrollment, config)
  const { sha256, cdhash } = audit
  const { cask, payload } = brewIdentity(version, sha256, cdhash)
  assert.equal(digest(payload), audit.enrollmentPayloadSha256)
  const tap = await folder(join(input, 'tap'))
  const identities = await folder(join(tap, 'Identities'))
  const casks = await folder(join(tap, 'Casks'))
  const proof = await signedRecord(
    join(identities, version + '.signed'),
    key,
    payload,
    'Homebrew identity ' + version + '\nZIP SHA-256: ' + sha256 + '\nCDHash: ' + cdhash,
    sign,
  )
  const target = verifyBrewIdentity(proof, version, enrollment)
  await keep(join(casks, brewToken + '.rb'), Buffer.from(cask))
  return target
}

export async function desktopApproval({
  input,
  proposed,
  kit,
  signer,
  reply,
  policy,
}: PilotSession) {
  const { feed, request } = proposed
  await keep(join(input, 'inventory.json'), proposed.inventory)
  const path = join(input, requestName)
  await keep(path, request)
  let displayed
  if (!(await present(reply))) {
    displayed = await openReview(kit, signer, path, digest(request), (file) => {
      execFileSync('/usr/bin/open', ['-g', '-b', 'com.apple.Terminal', file], { timeout: 15_000 })
    })
    console.log(
      'Review desktop revision ' +
        displayed.revision +
        ' in the signer. If you cancel there, press Ctrl+C here.',
    )
    const deadline = performance.now() + 10 * 60_000
    while (!(await present(reply))) {
      assert(performance.now() < deadline, 'Check the signer before resuming.')
      await wait(500)
    }
  }
  const wire = await read(reply)
  verifyPilotFeed(wire, request, policy.keys, feed.revision)
  if (displayed)
    assert.equal(digest(wire.subarray(64)), displayed.payload, 'Unexpected desktop approval.')
  await keep(join(input, 'desktop-v1.signed'), wire)
  return wire
}

export async function authorizeUpgrades(
  { policy, pilot, input, proposed, plan: { version } }: PilotSession,
  target: ReturnType<typeof brewIdentity>,
  wire: Buffer,
  sign: Endorse,
) {
  const { enrollment, config } = policy.trust
  const key = enrollmentKey(enrollment, config)
  const { revision, issuedAt, expiresAt, builds } = verifyPilotFeed(
    wire,
    proposed.request,
    policy.keys,
    proposed.feed.revision,
  )
  const build = builds.find((b) => b.platform === 'darwin' && b.version === version)!
  const tap = join(input, 'tap')
  const names = [version + '.signed']
  const transitions = []
  for (const prior of builds) {
    const installed = prior.version
    if (prior.platform !== 'darwin' || !eligibleBrewVersion(installed) || installed === version)
      continue
    const name = installed + '.signed'
    const proof = await read(join(pilot, installed, 'input/tap/Identities', name), 4096)
    const from = verifyBrewIdentity(proof, installed, enrollment)
    assert.equal(from.sha256, prior.sha256)
    names.push(name)
    await keep(join(tap, 'Identities', name), proof)
    const dir = await folder(join(tap, 'Upgrades'))
    const path = installed + '-' + version + '.sig'
    const discovery = { installed, revision, issuedAt, expiresAt, digest: digest(wire) }
    const payload = brewUpgradePayload(discovery, build, from, target, Date.now())
    await signedRecord(
      join(dir, path),
      key,
      payload,
      'Homebrew upgrade ' +
        installed +
        ' → ' +
        version +
        ', revision ' +
        revision +
        '\nFeed SHA-256: ' +
        discovery.digest,
      sign,
      revision,
      true,
    )
    transitions.push(path)
  }
  await contents(join(tap, 'Identities'), names)
  if (transitions.length || (await present(join(tap, 'Upgrades'))))
    await contents(join(tap, 'Upgrades'), transitions)
}

export async function stagePair(session: PilotSession, wire: Buffer, sign: Endorse) {
  const {
    trust,
    input,
    plan: { version, changelog },
  } = session
  const result = await review(trust, input, version, undefined, changelog)
  assert(result.wire.equals(wire))
  const { record, signer, payload } = result
  const { revision } = record.discovery
  const proof = await signedRecord(
    join(input, proofName),
    signer,
    payload,
    'first installation ' +
      version +
      ', revision ' +
      revision +
      '\nInventory: ' +
      record.inventory +
      '\nFeed SHA-256: ' +
      record.discovery.digest,
    sign,
    revision,
  )
  authenticate(result, proof)
  assert(Date.now() < record.discovery.expiresAt, 'Review expired while signing.')
  const output = join(session.session, 'verified')
  if (!(await present(output)))
    await stageDirectory(output, (dir) => stageDistribution(join(dir, 'release'), result, proof))
  const staged = join(output, 'release')
  const checked = await review(trust, input, version, staged)
  assert(checked.wire.equals(wire) && checked.payload.equals(payload) && checked.refresh)
  return { staged, wire, refresh: checked.refresh }
}
