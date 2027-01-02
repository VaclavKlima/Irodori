import assert from 'node:assert/strict'
import { lstatSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  compareStableVersions,
  verifyDesktopFeed,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import {
  brewFeedName,
  desktopUpdateSource,
  fetchBrewFeed,
  type DesktopUpdateConfig,
} from '../../src/main/desktop-updates/discovery/source.ts'
import { proofName, review } from './mac-brew-review.ts'
import { publishedReminder } from './mac-feed-reminder.ts'

// Discovery v1 deliberately describes manual downloads even for a managed ZIP.
// Catch a missing --managed on either the publisher input or the staged pair.
export function requireManualPublication(input: string, archives: string) {
  for (const dir of new Set([dirname(resolve(input)), resolve(archives)]))
    for (const file of [brewFeedName, proofName])
      assert(
        !lstatSync(join(dir, file), { throwIfNoEntry: false }),
        'Use mac-brew-distribution.ts to stage both files, then use verify-published with --managed TRUST_DIRECTORY STAGED_DIRECTORY.',
      )
}

export async function publishedManagedReminder(
  expected: Buffer,
  config: DesktopUpdateConfig,
  archives: string,
  trust: string,
  staged: string,
  request = fetch,
) {
  const { keys, minimumRevision } = desktopUpdateSource(config)
  const feed = verifyDesktopFeed(expected, keys, minimumRevision)
  const latest = feed.builds
    .filter((build) => build.platform === 'darwin')
    .sort((a, b) => compareStableVersions(b.version, a.version))[0]
  assert(latest, 'A managed release requires a Mac build.')

  // Reconstruct the signed release with independent pins, including each
  // transition. Compare the authenticated bytes without reopening the stage.
  const release = await review(resolve(trust), resolve(archives), latest.version, resolve(staged))
  assert.deepEqual(release.record.config, config, 'The staged discovery policy differs.')
  assert(release.wire.equals(expected) && release.refresh, 'The staged release differs.')
  const live = await fetchBrewFeed(AbortSignal.timeout(15_000), request)
  assert(
    live.equals(release.refresh),
    'Pages does not serve the approved Homebrew feed. Keep the existing reminder.',
  )
  // Check discovery and its remaining lifetime last, after both network reads.
  return publishedReminder(expected, config, request)
}
