// Attended release. Nothing in candidate files, the network, a saved signature
// or a command line switch grants permission to publish either public change.
import assert from 'node:assert/strict'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fetchDesktopFeed } from '../../src/main/desktop-updates/discovery/source.ts'
import { eligibleBrewVersion } from '../../src/main/desktop-updates/homebrew/proof.ts'
import { cleanSource, git } from './desktop-release-workspace.ts'
import { publishedManagedReminder } from './mac-brew-published.ts'
import { scheduleReminder } from './mac-feed-reminder.ts'
import {
  authorizeUpgrades,
  desktopApproval,
  enroll,
  ownerSession,
  stagePair,
} from './mac-release-approval.ts'
import { checkPublishedAssets } from './mac-release-downloads.ts'
import { pilotGit, pushPilotTag } from './mac-release-git.ts'
import {
  checkPilotRepository,
  publishGitHubPilot,
  verifyPublicPilot,
} from './mac-release-github.ts'
import { deployPilotPages } from './mac-release-pages.ts'
import { verifyPilotFeed } from './mac-release-history.ts'
import {
  digest,
  folder,
  keep,
  read,
  prepareSession,
  type PilotSession,
} from './mac-release-session.ts'
import { requireOwnerTerminal, type Vault } from './mac-release-vault.ts'

type Pair = Awaited<ReturnType<typeof stagePair>>
interface Steps {
  approve: Vault['approve']
  enroll: () => Promise<void>
  publish: () => Promise<void>
  download: () => Promise<void>
  sign: () => Promise<Pair>
  activate: (pair: Pair) => Promise<void>
  confirm: (pair: Pair) => Promise<void>
}

export async function runPilot(version: string, commit: string, revision: number, steps: Steps) {
  await steps.enroll()
  const publish =
    'Publish the public v' +
    version +
    ' tag at ' +
    commit +
    ' and the five reviewed downloads as a GitHub prerelease. This confirms Mac qualification and redistribution clearance. The tag is public even if an upload fails.'
  assert(await steps.approve(publish, 'PUBLISH ' + version), 'Stopped before GitHub publication.')
  await steps.publish()
  await steps.download()
  const pair = await steps.sign()
  const activate =
    'Offer ' +
    version +
    ' to compatible installed copies via the public update feeds. This affects every eligible client.\nDesktop revision ' +
    revision +
    ' SHA-256: ' +
    digest(pair.wire) +
    '\nHomebrew SHA-256: ' +
    digest(pair.refresh)
  assert(
    await steps.approve(activate, 'ACTIVATE ' + version),
    'Stopped before changing the public update feeds.',
  )
  await steps.activate(pair)
  await steps.confirm(pair)
}

export async function waitForPublished(
  { policy, trust, input }: PilotSession,
  { wire, staged }: Pick<Pair, 'wire' | 'staged'>,
  request = fetch,
  pause: () => Promise<void> = () => wait(15_000),
) {
  // Pages deployment and its two HTTP caches can finish at different times.
  // Never push again or postpone the renewal deadline on a partial response.
  for (let attempt = 0; ; attempt++) {
    let propagating = false
    try {
      return await publishedManagedReminder(
        wire,
        policy.trust.config,
        input,
        trust,
        staged,
        async (url, options) => {
          const response = await request(url, options)
          propagating = response.status === 404 || response.status >= 500
          return response
        },
      )
    } catch (error) {
      if (
        attempt === 5 ||
        (!propagating &&
          !(error instanceof Error && error.message.startsWith('Pages does not serve')))
      )
        throw error
      console.log('Waiting for both public feeds to reach GitHub Pages…')
      await pause()
    }
  }
}

async function confirmLive(session: PilotSession, pair: Pick<Pair, 'wire' | 'staged'>) {
  const reminder = await waitForPublished(session, pair)
  await keep(join(session.session, 'published.signed'), pair.wire)
  console.log('Both feeds verified over HTTPS. Refresh before ' + reminder.expires + '.')
  scheduleReminder(reminder)
}

async function release(session: PilotSession, source: string) {
  const { plan, github, proposed, downloads, prior, reply } = session
  const { version, commit } = github
  cleanSource(source)
  const state = join(session.session, 'github')
  if (session.live) {
    // A previous push may already be visible. Only verify and finish the
    // reminder. Do not request further signatures or publication approval.
    await verifyPublicPilot(github, state)
    const staged = join(session.session, 'verified/release')
    return confirmLive(session, { wire: session.live, staged })
  }
  checkPilotRepository(plan.commit)
  const { approve, sign } = await ownerSession(session)
  let target: Awaited<ReturnType<typeof enroll>>
  await runPilot(version, commit, proposed.feed.revision, {
    approve,
    async enroll() {
      target = await enroll(session, sign)
    },
    async publish() {
      cleanSource(source)
      checkPilotRepository(plan.commit)
      await pilotGit((git) => pushPilotTag(git, plan, commit), plan.commit)
      const url = await publishGitHubPilot(github, downloads, await folder(state), approve)
      console.log('Public pilot downloads: ' + url)
    },
    async download() {
      console.log('Verifying all five public downloads without GitHub credentials…')
      await checkPublishedAssets(version, github.assets)
    },
    async sign() {
      cleanSource(source)
      const live = await fetchDesktopFeed(AbortSignal.timeout(20_000))
      if (!live.equals(prior)) {
        assert(live.equals(await read(reply)), 'Public discovery changed during publication.')
      }
      const wire = await desktopApproval(session)
      await authorizeUpgrades(session, target, wire, sign)
      return stagePair(session, wire, sign)
    },
    async activate({ wire, refresh }) {
      cleanSource(source)
      await verifyPublicPilot(github, state)
      const { expiresAt } = verifyPilotFeed(
        wire,
        proposed.request,
        session.policy.keys,
        proposed.feed.revision,
      )
      assert(
        expiresAt > Date.now() + 7 * 86400_000,
        'Insufficient time to schedule renewal. Review the feed before activating.',
      )
      await deployPilotPages(prior, wire, refresh, session.priorRefresh)
    },
    confirm: (pair) => confirmLive(session, pair),
  })
}

async function main() {
  process.umask(0o077)
  const [version, mode, ...rest] = process.argv.slice(2)
  assert(
    version && (!mode || mode === '--approve') && !rest.length && eligibleBrewVersion(version),
    'Usage: npm run release:pilot -- VERSION [--approve]',
  )
  if (mode) await requireOwnerTerminal()
  assert(
    process.platform === 'darwin' && process.arch === 'arm64' && process.getuid!() > 0,
    'Use an Apple Silicon Mac.',
  )
  const source = git('rev-parse', '--verify', 'HEAD').trim()
  if (mode) cleanSource(source)
  const root = join(userInfo().homedir, 'Library/Application Support/Irodori Releases')
  console.log('Checking the saved build, signer, signed history and retained archives…')
  const session = await prepareSession(root, version)
  const { github, proposed, audit, plan } = session
  console.log(
    [
      github.name,
      'Base ' + plan.commit,
      'Release commit ' + github.commit,
      github.body,
      'Apple Silicon · macOS 26.0+ · upgrades from 0.3.0 · revision ' + proposed.feed.revision,
      'arm64 CDHash ' + audit.cdhash,
      'Bundle inventory ' + audit.inventory,
      ...github.assets.map((a) => a.sha256 + '  ' + a.name),
      'Review the platform checks, redistribution rights and matching sources before approval.',
    ].join('\n'),
  )
  if (!mode) {
    console.log('Private review ready. This check made no signing request or public change.')
    return
  }
  await release(session, source)
}

if (import.meta.main)
  await main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Mac pilot stopped.')
    process.exitCode = 1
  })
