import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import {
  verifyDesktopArchive,
  verifyDesktopFeed,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import {
  desktopUpdateSource,
  type DesktopUpdateConfig,
} from '../../src/main/desktop-updates/discovery/source.ts'
import { requireReleaseHistory } from './desktop-highlights.ts'
import { feedRequest, prepareFeed, requestName } from './desktop-inventory.ts'
import { stagePages } from './desktop-pages.ts'
import { publishedManagedReminder, requireManualPublication } from './mac-brew-published.ts'
import { publishedReminder, scheduleReminder } from './mac-feed-reminder.ts'
import { releaseSignature, signingArguments } from './release-signature.ts'

// Validate the exact public bytes using the same rules as the app. A DER
// decoder alone can accept trailing data that must never enter a build.
async function publicConfig(revision: number, paths: string[]): Promise<DesktopUpdateConfig> {
  const publicKeys = await Promise.all(paths.map((path) => readFile(path, 'base64')))
  return { minimumRevision: revision, publicKeys, installation: 'manual' }
}

const { args, attended } = signingArguments(process.argv.slice(2), process.argv[2])
const [action, input, keyPath, destination, ...extra] = args
const managed = action === 'verify-published' && extra[0] === '--managed'
if (action === 'request' && input && args.length === 2) {
  const path = join(dirname(input), requestName)
  await writeFile(path, feedRequest(await prepareFeed(input)), {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
  console.log(`Prepared ${path} for owner review. Nothing signed or published.`)
} else if (
  !input ||
  !keyPath ||
  !destination ||
  !['config', 'sign', 'verify', 'stage-pages', 'verify-published'].includes(action) ||
  (action === 'verify-published' && !keyPath.endsWith('.json')) ||
  (managed && (!extra[1] || !extra[2])) ||
  (action === 'config'
    ? !destination.endsWith('.json') || extra.length > 3
    : extra.length !== (action === 'stage-pages' ? 1 : managed ? 3 : 0))
) {
  throw new Error(
    'Usage: node scripts/release/desktop-feed.ts config MIN_REVISION PUBLIC.der NEW_CONFIG.json [OTHER_PUBLIC.der ...]\n' +
      '       node scripts/release/desktop-feed.ts request INVENTORY\n' +
      '       node scripts/release/desktop-feed.ts sign INVENTORY PUBLIC.der NEW_FEED < PRIVATE.pem\n' +
      '       node scripts/release/desktop-feed.ts verify FEED PUBLIC.der|CONFIG.json ARCHIVE_DIRECTORY\n' +
      '       node scripts/release/desktop-feed.ts verify-published FEED CONFIG.json ARCHIVE_DIRECTORY [--managed TRUST_DIRECTORY STAGED_DIRECTORY]  (Mac: schedules renewal in Reminders)\n' +
      '       node scripts/release/desktop-feed.ts stage-pages FEED PUBLIC.der|CONFIG.json ARCHIVE_DIRECTORY NEW_PAGES_ROOT',
  )
} else if (action === 'config') {
  if (!/^[1-9]\d*$/.test(input)) throw new Error('Expected a positive revision floor.')
  const config = await publicConfig(Number(input), [keyPath, ...extra])
  desktopUpdateSource(config)
  await writeFile(destination, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' })
  for (const encoded of config.publicKeys)
    console.log(
      `Public SPKI SHA-256: ${createHash('sha256').update(encoded, 'base64').digest('hex')}`,
    )
} else if (action === 'sign') {
  const { keys } = desktopUpdateSource(await publicConfig(1, [keyPath]))
  const feed = await prepareFeed(input)
  const payload = Buffer.from(JSON.stringify(feed))
  const summary = feed.builds.map(
    (b) =>
      `${b.platform} ${b.version} from ${b.upgradeFrom} ${JSON.stringify(b.requirements)} ${b.sha256}`,
  )
  const signature = await releaseSignature(
    attended,
    'desktop',
    payload,
    keys[0],
    `desktop revision ${feed.revision}, expires ${new Date(feed.expiresAt).toISOString()}\n${summary.join('\n')}`,
    { revision: feed.revision },
  )
  const bytes = Buffer.concat([signature, payload])
  verifyDesktopFeed(bytes, keys, feed.revision)
  await writeFile(destination, bytes, { flag: 'wx' })
  console.log(`Signed desktop revision ${feed.revision} with ${feed.builds.length} builds.`)
} else {
  const config = keyPath.endsWith('.json')
    ? JSON.parse(await readFile(keyPath, 'utf8'))
    : await publicConfig(1, [keyPath])
  const { keys, minimumRevision } = desktopUpdateSource(config)
  const bytes = await readFile(input)
  const feed = verifyDesktopFeed(bytes, keys, minimumRevision)
  requireReleaseHistory(feed.history)
  for (const build of feed.builds)
    await verifyDesktopArchive(join(destination, basename(build.url)), build)
  if (action === 'stage-pages') {
    requireManualPublication(input, destination)
    await stagePages(extra[0], bytes)
    console.log(`Staged desktop revision ${feed.revision} for GitHub Pages. Nothing was published.`)
  } else if (action === 'verify-published') {
    if (!managed) requireManualPublication(input, destination)
    const plan = managed
      ? await publishedManagedReminder(bytes, config, destination, extra[1], extra[2])
      : await publishedReminder(bytes, config)
    scheduleReminder(plan)
    console.log(
      `Verified live revision ${plan.revision} (${managed ? 'desktop and Homebrew feeds' : 'desktop feed only'}). Renewal reminder set for ${new Date(plan.alarm).toISOString()}. Expires ${plan.expires}.`,
    )
  } else console.log(JSON.stringify(feed, null, 2))
}
