// Local preparation only. A complete directory is the unit of handoff.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstat, mkdtemp, realpath, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { skyModelCredit } from '../../src/shared/sky-model-license.ts'
import { desktopHistory } from './desktop-highlights.ts'

export const present = (path: string) =>
  lstat(path).catch((error) => {
    if (error.code !== 'ENOENT') throw error
  })

export function git(...args: string[]) {
  return execFileSync(
    'git',
    ['--no-optional-locks', '--no-replace-objects', '-c', 'core.fsmonitor=false', ...args],
    { encoding: 'utf8', stdio: 'pipe', maxBuffer: 2 * 1024 ** 2, timeout: 30_000 },
  )
}

export function cleanSource(commit: string) {
  assert(git('rev-parse', '--show-toplevel').trim() === process.cwd(), 'Use the checkout root.')
  assert(
    git('rev-parse', '--verify', 'HEAD').trim() === commit,
    `Return to the approved commit ${commit} before resuming.`,
  )
  assert(
    !git('status', '--porcelain=v1', '-z', '--untracked-files=normal'),
    'Use a clean checkout.',
  )
}

// One immutable directory per completed step. A crash can leave an ignored
// private scratch directory, but never a receipt for a partially copied file.
export async function stageDirectory(destination: string, fill: (dir: string) => Promise<void>) {
  const parent = dirname(destination)
  assert((await realpath(parent)) === parent, 'Use a real directory, not a link.')
  assert(!(await present(destination)), 'Destination already exists. Inspect it instead.')
  const temp = await mkdtemp(join(parent, '.preparing-'))
  try {
    await fill(temp)
    await rename(temp, destination)
  } catch (error) {
    await rm(temp, { recursive: true, force: true })
    throw error
  }
}

export function releaseNotes(changelog: string, version: string) {
  const history = desktopHistory(changelog, version)
  const section = changelog
    .split(/^## /m)
    .slice(1)
    .find((text) => text.startsWith(`${version} — `))
  assert(section && history.at(-1)?.version === version, 'Missing release notes.')
  const notes = Buffer.from(`## ${section.trim()}\n\n${skyModelCredit}\n`)
  assert(notes.length <= 256 * 1024, 'Release notes too long.')
  return notes
}
