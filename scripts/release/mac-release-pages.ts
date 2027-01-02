// The caller authenticates and approves the signed pair before this step.
// Only known site blobs enter the commit. No checkout or deployment directory.
import assert from 'node:assert/strict'
import { pilotGit, remote, type PilotGit } from './mac-release-git.ts'
import { maxDesktopFeedBytes } from '../../src/main/desktop-updates/discovery/releases.ts'
import { brewFeedName } from '../../src/main/desktop-updates/discovery/source.ts'
import { pageFiles } from './desktop-pages.ts'

const branch = 'refs/heads/gh-pages'

// Low-level Git adapter also used with an isolated, file-only fixture.
export function pushPagesPair(
  git: PilotGit,
  prior: Buffer,
  wire: Buffer,
  refresh: Buffer,
  priorRefresh?: Buffer,
) {
  for (const data of [prior, wire, refresh])
    assert(data.length > 0 && data.length <= maxDesktopFeedBytes, 'Invalid Pages file size.')
  assert(!wire.equals(prior), 'Expected a new signed desktop revision.')

  const readBranch = () => {
    git(['fetch', '--no-tags', '--no-recurse-submodules', '--depth=1', remote, branch])
    const commit = git(['rev-parse', '--verify', 'FETCH_HEAD^{commit}'])
    return { commit, tree: git(['rev-parse', commit + '^{tree}']) }
  }
  const blob = (data: Buffer) => git(['hash-object', '-w', '--stdin'], data)
  const tree = (entries: string[]) => git(['mktree'], Buffer.from(entries.join('\n') + '\n'))
  const site = Object.entries(pageFiles).map(
    ([name, text]) => `100644 blob ${blob(Buffer.from(text))}\t${name}`,
  )
  const root = (desktop: Buffer, managed?: string) => {
    const updates = [`100644 blob ${blob(desktop)}\tdesktop-v1.signed`]
    if (managed) updates.push(`100644 blob ${managed}\t${brewFeedName}`)
    return tree([...site, `040000 tree ${tree(updates)}\tupdates`])
  }

  const before = readBranch()
  const next = root(wire, blob(refresh))
  if (before.tree === next) return // Includes a lost push response.
  // The first managed deployment expects no Homebrew feed. Later updates
  // must replace exactly the independently verified previous pair.
  const existing = priorRefresh && blob(priorRefresh)
  assert(before.tree === root(prior, existing), 'The Pages site or previous revision changed.')
  const commit = git([
    'commit-tree',
    next,
    '-p',
    before.commit,
    '-m',
    'Publish verified Mac update feeds',
  ])
  assert.equal(
    git(['ls-remote', '--refs', remote, branch]),
    before.commit + '\t' + branch,
    'Pages moved before publication.',
  )
  git(['push', '--porcelain', '--no-follow-tags', remote, commit + ':' + branch])
  assert.deepEqual(
    readBranch(),
    { commit, tree: next },
    'Check the deployed Pages commit before retrying.',
  )
}

export async function deployPilotPages(
  prior: Buffer,
  wire: Buffer,
  refresh: Buffer,
  priorRefresh?: Buffer,
): Promise<void> {
  const snapshot = [
    Buffer.from(prior),
    Buffer.from(wire),
    Buffer.from(refresh),
    priorRefresh && Buffer.from(priorRefresh),
  ] as const
  await pilotGit((git) => pushPagesPair(git, ...snapshot))
}
