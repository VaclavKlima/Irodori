import { expect, test } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile, readdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { releaseMetadata, verifyDownloads } from '../scripts/release/mac-release.ts'
import { stageDirectory } from '../scripts/release/desktop-release-workspace.ts'
import { skyModelCredit } from '../src/shared/sky-model-license.ts'

const script = resolve('scripts/release/mac-release.ts')
const previous = '0.3.16'
const version = '0.3.17'
const pending = `# Changelog

## Unreleased — Review a photo

- Inspect the photograph.
- Compare changes.

## 0.3.16 — Earlier

- An earlier release.

## 0.3.9 — Format

- Catalog update.
- **Before upgrading:** This version upgrades the catalog.

## 0.3.0 — Start

- First release.
`
const fixture = () => ({
  'package.json': JSON.stringify({ name: 'irodori', version: previous }),
  'package-lock.json': JSON.stringify({
    version: previous,
    packages: { '': { version: previous }, 'node_modules/other': { version: previous } },
  }),
  'CHANGELOG.md': pending,
  'scripts/release/MACOS-README.md':
    '[v0.3.16](/tree/v0.3.16) Irodori-0.3.16-linux-x64-sources.tar.zst\n',
  'scripts/release/LINUX-README.md': '# Irodori 0.3.16 for Linux\n',
  'scripts/release/LINUX-SOURCES.md': 'Irodori-0.3.16-linux-x64-sources.tar.zst\n',
})
const metadata = (files: Record<string, string>, v = version) =>
  releaseMetadata(v, (file) => files[file])
let root: string
test.beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'irodori Mac release-')))
})
test.afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

test('prepares matching package metadata, source links and notes without changing inputs', () => {
  const files = fixture()
  const plan = metadata(files)
  expect(files).toEqual(fixture())
  expect(JSON.parse(plan.files.get('package-lock.json')!)).toEqual({
    version,
    packages: { '': { version }, 'node_modules/other': { version: previous } },
  })
  expect(JSON.parse(plan.files.get('package.json')!).version).toBe(version)
  expect(plan.notes.toString()).toBe(
    `## 0.3.17 — Review a photo\n\n- Inspect the photograph.\n- Compare changes.\n\n${skyModelCredit}\n`,
  )
  for (const [name, text] of plan.files)
    if (name.startsWith('scripts/')) {
      expect(text).toContain(version)
      expect(text).not.toContain(previous)
    }
  expect(
    metadata({ ...files, 'CHANGELOG.md': pending.replace(' — Review a photo', '') }).changelog,
  ).toContain('## 0.3.17 — Irodori 0.3.17')
})

test('refuses reused, trial and malformed versions, mismatched locks, stale guides and missing highlights', () => {
  for (const v of [
    '0.3.16',
    '0.3.15',
    '0.251.1',
    '0.265.1',
    '0.270.1',
    '0.3.17-rc1',
    '../0.3.17',
    '01.1.1',
  ])
    expect(() => metadata(fixture(), v)).toThrow()
  for (const changes of [
    { 'package-lock.json': '{"version":"9.9.9"}' },
    { 'scripts/release/MACOS-README.md': 'v0.3.11' },
    { 'CHANGELOG.md': pending.replace('## Unreleased', '## Planned') },
    { 'CHANGELOG.md': pending.replace(/- Inspect[^#]+/, '') },
    { 'CHANGELOG.md': pending.replace('0.3.16', '0.3.17') },
    { 'CHANGELOG.md': pending.replace('0.3.16', '0.3.18') },
  ])
    expect(() => metadata({ ...fixture(), ...changes })).toThrow()
})

test('plan mode uses a clean local commit, rejects conflicting tags and never creates a release', async () => {
  const cwd = join(root, 'source')
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  }
  for (const [name, data] of Object.entries(fixture())) {
    const path = join(cwd, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data + '\n')
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' })
  git('init', '-q', '--template=')
  git('add', '.')
  git('commit', '-qm', 'Fixture')
  const plan = (mode = '--plan') =>
    spawnSync(process.execPath, [script, version, mode], { cwd, env, encoding: 'utf8' })
  const result = plan()
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout).toContain('Inspect the photograph.')
  expect(git('status', '--porcelain')).toBe('')
  expect(git('tag')).toBe('')
  expect(await readdir(root)).toEqual(['source'])
  expect(plan('--publish').status).toBe(1)
  await writeFile(join(cwd, 'changed'), 'dirty')
  expect(plan().stderr).toContain('clean checkout')
  await rm(join(cwd, 'changed'))
  git('tag', 'v' + version)
  expect(plan().stderr).toContain('local tag')
})

test('failed work stays private, completed output cannot be overwritten and extra assets are refused', async () => {
  const dir = join(root, 'downloads')
  const names = ['editor.zip', 'sources.tar.zst', 'ffmpeg.tar.gz']
  const lines = names.map((name) => 'a'.repeat(64) + '  ' + name + '\n')
  const sums = lines.join('')
  await expect(
    stageDirectory(dir, async (temp) => {
      await writeFile(join(temp, 'partial'), 'partial')
      throw Error('failed check')
    }),
  ).rejects.toThrow('failed check')
  expect(await readdir(root)).toEqual([])
  await stageDirectory(dir, async (temp) => {
    for (const name of names) await writeFile(join(temp, name), 'example')
    await writeFile(join(temp, 'SHA256SUMS'), sums)
    await writeFile(join(temp, 'editor.zip.sha256'), lines[0])
  })
  await verifyDownloads(dir, names, sums)
  await expect(stageDirectory(dir, async () => {})).rejects.toThrow('already exists')
  await expect(verifyDownloads(dir, names, sums + 'bad')).rejects.toThrow('checksums')
  await symlink('editor.zip', join(dir, 'private'))
  await expect(verifyDownloads(dir, names, sums)).rejects.toThrow()
})
