import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pageFiles } from '../scripts/release/desktop-pages.ts'
import { pushPagesPair } from '../scripts/release/mac-release-pages.ts'

const prior = Buffer.from('prior revision')
const wire = Buffer.from([0, 255, 1, 13, 10, 0])
const refresh = Buffer.from('{"new":true}\n')
const branch = 'refs/heads/gh-pages'
const desktop = 'updates/desktop-v1.signed'
const managed = 'updates/homebrew-v1.json'
const github = 'https://github.com/IrodoriApp/Irodori.git'

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'irodori-local-site-'))
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  }
  function git(dir: string, args: string[], input?: Buffer) {
    return execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        ...args,
      ],
      { cwd: dir, env, input, stdio: 'pipe' },
    )
  }
  const repo = join(root, 'remote.git')
  const staging = join(root, 'publish.git')
  for (const name of [repo, staging])
    git(root, ['init', '--bare', '--template=', '--object-format=sha1', name])
  const remote = (...args: string[]) => git(repo, args).toString().trim()
  const head = () => remote('rev-parse', branch)
  const show = (name: string) => git(repo, ['cat-file', 'blob', branch + ':' + name])
  function stage(path: string, data: Buffer, mode = '100644') {
    const blob = git(repo, ['hash-object', '-w', '--stdin'], data).toString().trim()
    remote('update-index', '--add', '--cacheinfo', mode, blob, path)
  }
  function advance(parent?: string) {
    const commit = remote(
      'commit-tree',
      remote('write-tree'),
      '-m',
      'Fixture',
      ...(parent ? ['-p', parent] : []),
    )
    remote('update-ref', branch, commit)
    return commit
  }
  for (const [name, text] of Object.entries(pageFiles)) stage(name, Buffer.from(text))
  stage(desktop, prior)
  const first = advance()
  let pushes = 0
  function transport(args: string[], input?: Buffer) {
    if (args[0] === 'push') pushes++
    const local = args.map((arg) => (arg === github ? repo : arg))
    return git(staging, local, input).toString().trim()
  }
  return { root, first, head, stage, advance, remote, show, transport, pushes: () => pushes }
}

let f: Awaited<ReturnType<typeof fixture>>
test.beforeEach(async () => {
  f = await fixture()
})
test.afterEach(async () => {
  await rm(f.root, { recursive: true, force: true })
})

test('deploys a single fast-forward commit with the exact two feeds and safely resumes after a lost response', () => {
  expect(() =>
    pushPagesPair(
      (args, input) => {
        const result = f.transport(args, input)
        if (args[0] === 'push') throw Error('response lost')
        return result
      },
      prior,
      wire,
      refresh,
    ),
  ).toThrow('response lost')
  const published = f.head()
  expect(f.remote('rev-parse', published + '^')).toBe(f.first)
  expect(f.show(desktop)).toEqual(wire)
  expect(f.show(managed)).toEqual(refresh)
  for (const [name, text] of Object.entries(pageFiles))
    expect(f.show(name)).toEqual(Buffer.from(text))
  pushPagesPair(f.transport, prior, wire, refresh)
  expect(f.pushes()).toBe(1)
  expect(f.head()).toBe(published)
  const later = Buffer.from('next release')
  expect(() => pushPagesPair(f.transport, wire, later, refresh)).toThrow(/changed/)
  expect(() => pushPagesPair(f.transport, wire, later, refresh, Buffer.from('wrong'))).toThrow(
    /changed/,
  )
  pushPagesPair(f.transport, wire, later, Buffer.from('later update'), refresh)
  expect(f.show(desktop)).toEqual(later)
  expect(f.remote('rev-parse', f.head() + '^')).toBe(published)
})

test('rejects stale approvals, a mismatched retry, changed site files, symlinks and unexpected content', () => {
  expect(() => pushPagesPair(f.transport, Buffer.from('older'), wire, refresh)).toThrow(/changed/)
  expect(() => pushPagesPair(f.transport, prior, prior, refresh)).toThrow(/new signed/)
  expect(() => pushPagesPair(f.transport, prior, wire, refresh, Buffer.from('missing'))).toThrow(
    /changed/,
  )
  f.stage(desktop, wire)
  f.stage(managed, Buffer.from('wrong'))
  f.advance()
  expect(() => pushPagesPair(f.transport, prior, wire, refresh)).toThrow(/changed/)
  f.stage(desktop, prior)
  for (const [name, mode] of [
    ['index.html', '100644'],
    [managed, '120000'],
    ['unexpected', '100644'],
  ]) {
    f.stage(name, Buffer.from('unexpected'), mode)
    const before = f.advance()
    expect(() => pushPagesPair(f.transport, prior, wire, refresh)).toThrow(/changed/)
    expect(f.head()).toBe(before)
    f.remote('read-tree', f.first)
  }
  expect(f.pushes()).toBe(0)
})

test('a concurrent branch advance survives the push and a changed read-back fails verification', () => {
  let competing = ''
  const advance = () => {
    f.stage('index.html', Buffer.from('Changed'))
    competing = f.advance(f.head())
  }
  expect(() =>
    pushPagesPair(
      (args, input) => {
        if (args[0] === 'push') advance()
        return f.transport(args, input)
      },
      prior,
      wire,
      refresh,
    ),
  ).toThrow()
  expect(f.head()).toBe(competing)
  f.remote('update-ref', branch, f.first)
  expect(() =>
    pushPagesPair(
      (args, input) => {
        const result = f.transport(args, input)
        if (args[0] === 'push') advance()
        return result
      },
      prior,
      wire,
      refresh,
    ),
  ).toThrow(/deployed Pages commit/)
  expect(f.head()).toBe(competing)
})
