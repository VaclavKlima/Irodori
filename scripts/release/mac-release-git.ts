// Work in an isolated bare repository. Neither the owner's index and refs
// nor checkout hooks, URL rewrites or extra remote push rules participate.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { eligibleBrewVersion } from '../../src/main/desktop-updates/homebrew/proof.ts'
import { git as local } from './desktop-release-workspace.ts'
import type { reviewMacCandidate } from './mac-release.ts'

export const remote = 'https://github.com/IrodoriApp/Irodori.git'
export type PilotGit = (args: string[], input?: Buffer) => string
type Source = Awaited<ReturnType<typeof reviewMacCandidate>>['plan']

export async function pilotGit<T>(work: (git: PilotGit) => T, base?: string) {
  const source: NodeJS.ProcessEnv = {}
  if (base) {
    assert.match(base, /^[a-f0-9]{40}$/)
    source.GIT_ALTERNATE_OBJECT_DIRECTORIES = local(
      'rev-parse',
      '--path-format=absolute',
      '--git-path',
      'objects',
    ).trim()
    const time = Number(local('log', '-1', '--format=%ct', base))
    assert(Number.isSafeInteger(time) && time > 0)
    // Reconstruct the very same object on a retry, even after a lost reply.
    source.GIT_AUTHOR_DATE = source.GIT_COMMITTER_DATE = '@' + (time + 1) + ' +0000'
  }
  const cwd = await mkdtemp(join(tmpdir(), 'irodori-pilot-'))
  try {
    const env = {
      PATH: process.env.PATH,
      HOME: homedir(),
      GH_PROMPT_DISABLED: '1',
      GH_NO_UPDATE_NOTIFIER: '1',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_ALLOW_PROTOCOL: 'https',
      ...source,
      GIT_TERMINAL_PROMPT: '0',
    }
    function run(command: string, args: string[], input?: Buffer) {
      try {
        return execFileSync(command, args, {
          cwd,
          env,
          input,
          stdio: 'pipe',
          timeout: 90_000,
          encoding: 'utf8',
        }).trim()
      } catch {
        throw Error(
          'Git operation failed. Check the reviewed source and GitHub access before retrying.',
        )
      }
    }
    const git: PilotGit = (args, input) =>
      run(
        'git',
        [
          '-c',
          'core.hooksPath=/dev/null',
          '-c',
          'http.followRedirects=false',
          '-c',
          'credential.helper=!gh auth git-credential',
          '-c',
          'user.name=Irodori Release',
          '-c',
          'user.email=noreply@github.com',
          ...args,
        ],
        input,
      )
    git(['init', '--bare', '--template=', '--object-format=sha1'])
    return work(git)
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

export function pilotCommit(git: PilotGit, { commit, files, patch, version }: Source) {
  assert(eligibleBrewVersion(version))
  assert.match(commit, /^[a-f0-9]{40}$/)
  git(['read-tree', commit])
  git(['apply', '--cached', '--whitespace=error', '-'], Buffer.from(patch))
  const names = git(['diff', '--cached', '--name-only', '-z', commit, '--'])
  assert.equal(names, [...files.keys()].sort().join('\0') + '\0', 'Unexpected release patch paths.')
  for (const [file, text] of files) {
    const blob = git(['hash-object', '--stdin'], Buffer.from(text))
    assert.equal(
      git(['ls-files', '--stage', '--', file]),
      '100644 ' + blob + ' 0\t' + file,
      'Unexpected release patch content or file mode.',
    )
  }
  const tree = git(['write-tree'])
  const sha = git([
    'commit-tree',
    tree,
    '-p',
    commit,
    '-m',
    'Prepare Irodori ' + version + ' for the Mac update pilot',
  ])
  assert.match(sha, /^[a-f0-9]{40}$/)
  return sha
}

export function pushPilotTag(git: PilotGit, plan: Source, expected: string) {
  assert.equal(pilotCommit(git, plan), expected, 'The release commit changed.')
  const ref = 'refs/tags/v' + plan.version
  const read = () => git(['ls-remote', '--refs', remote, ref])
  if (!read()) git(['push', '--porcelain', '--no-follow-tags', remote, expected + ':' + ref])
  assert.equal(read(), expected + '\t' + ref, 'Release tag conflict. Never replace a release.')
}
