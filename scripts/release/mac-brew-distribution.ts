// Offline publisher and first-install verifier. Never run tap code, Homebrew,
// the downloaded app, or anything from the supervisor kit here.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { maxDesktopFeedBytes } from '../../src/main/desktop-updates/discovery/releases.ts'
import { brewFeed } from '../../src/main/desktop-updates/homebrew/feed.ts'
import { verifySupervisor } from '../../src/main/desktop-updates/homebrew/files.ts'
import { supervisorFiles } from '../../src/main/desktop-updates/homebrew/proof.ts'
import { offlineCurl } from '../../src/main/desktop-updates/homebrew/runtime-pins.ts'
import { brewFeedName } from '../../src/main/desktop-updates/discovery/source.ts'
import { stagePages } from './desktop-pages.ts'
import { firstInstallPreflight } from './mac-brew-first-install.ts'
import {
  attributes,
  authenticate,
  bytes,
  proofName,
  review,
  type Review,
} from './mac-brew-review.ts'
import { releaseSignature, signingArguments } from './release-signature.ts'

export async function stageDistribution(output: string, result: Review, proof: Buffer) {
  const { files, wire, kit, record } = result
  const refresh = brewFeed(proof, record.version, files)
  const setup = join(output, 'first-install')
  const supervisor = join(setup, 'supervisor')
  const tap = join(output, 'homebrew-irodori')
  await mkdir(output, { mode: 0o700 })
  await mkdir(setup)
  await mkdir(supervisor)
  for (const file of supervisorFiles)
    await copyFile(join(kit, file), join(supervisor, file), constants.COPYFILE_EXCL)
  await verifySupervisor(supervisor, record.supervisor.hashes)
  await writeFile(join(supervisor, 'owner.lock'), '', { flag: 'wx' })
  await writeFile(join(supervisor, 'offline.curlrc'), offlineCurl, { flag: 'wx' })
  await mkdir(tap)
  for (const dir of ['Casks', 'Identities']) await mkdir(join(tap, dir))
  if ([...files.keys()].some((path) => path.startsWith('Upgrades/')))
    await mkdir(join(tap, 'Upgrades'))
  await writeFile(join(tap, '.gitattributes'), attributes, { flag: 'wx' })
  for (const [path, data] of files) await writeFile(join(tap, path), data, { flag: 'wx' })
  await stagePages(join(output, 'pages'), wire)
  await writeFile(join(output, 'pages/updates', brewFeedName), refresh, { flag: 'wx' })
  // This is the completion marker. Partial trees are never valid handoffs.
  await writeFile(join(setup, proofName), proof, { flag: 'wx' })
}

if (import.meta.main) {
  process.umask(0o077)
  const { args, attended } = signingArguments(process.argv.slice(2), process.argv[2])
  const [action, policy, source, version, extra, current, ...rest] = args
  if (
    !policy ||
    !source ||
    !version ||
    rest.length ||
    !['review', 'sign', 'stage', 'verify', 'preflight'].includes(action) ||
    (action === 'preflight' ? !current : current !== undefined) ||
    (action === 'review' ? extra !== undefined : !extra)
  )
    throw Error(
      'Usage: node scripts/release/mac-brew-distribution.ts review|sign|stage|verify|preflight TRUST INPUT VERSION [REVIEW_SHA256|NEW_DIRECTORY|STAGED_DIRECTORY] [CURRENT_VERSION|new]',
    )
  assert(process.platform === 'darwin' && process.arch === 'arm64' && process.getuid!() > 0)
  const input = resolve(source)
  const staged = action === 'verify' || action === 'preflight' ? resolve(extra) : undefined
  const result = await review(resolve(policy), input, version, staged)
  const { record, payload } = result
  const hash = createHash('sha256').update(payload).digest('hex')
  if (action === 'review') {
    console.log(JSON.stringify(record, null, 2))
    console.log(`Review SHA-256: ${hash}`)
  } else if (action === 'sign') {
    assert.equal(hash, extra, 'Review changed. Do not sign.')
    const signature = await releaseSignature(
      attended,
      'enrollment',
      payload,
      result.signer,
      `first installation ${version}, revision ${record.discovery.revision}`,
      { revision: record.discovery.revision, config: record.config },
    )
    assert(Date.now() < record.discovery.expiresAt, 'Review expired while signing.')
    const signed = Buffer.concat([signature, payload])
    authenticate(result, signed)
    await writeFile(join(input, proofName), signed, { flag: 'wx' })
    console.log(`Signed first-install review ${hash}.`)
  } else if (staged) {
    console.log(`Verified ${version}, ${record.inventory}, revision ${record.discovery.revision}.`)
    if (action === 'preflight') {
      const plan = await firstInstallPreflight(
        result.feed,
        result.build,
        record.discovery.digest,
        current,
      )
      console.log(JSON.stringify(plan, null, 2))
      console.log('Review only. No tap, trust, installation, registration or launch performed.')
    }
  } else {
    const signed = await bytes(join(input, proofName), maxDesktopFeedBytes)
    authenticate(result, signed)
    await stageDistribution(resolve(extra), result, signed)
    console.log(
      `Staged ${version}, revision ${record.discovery.revision}. Nothing published or installed.`,
    )
  }
}
