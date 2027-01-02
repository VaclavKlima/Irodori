import { expect, test } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { desktopAsset } from '../src/main/desktop-updates/discovery/releases.ts'
import { skyModelCredit } from '../src/shared/sky-model-license.ts'

const script = resolve('scripts/release/desktop-release.ts')
const version = '9.8.7'
const local = process.platform === 'darwin' ? 'darwin' : 'linux'
const name = (platform: 'darwin' | 'linux') => basename(desktopAsset(version, platform).url)
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const queue = 'IrodoriApp/fixture-queue'
let root: string, cwd: string, session: string, commit: string
let env: NodeJS.ProcessEnv

function git(...args: string[]) {
  return execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd,
    env,
    stdio: 'pipe',
    encoding: 'utf8',
  }).trim()
}

function run(...args: string[]) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8' })
  expect(result.error).toBeUndefined()
  return result
}

function ok(...args: string[]) {
  const result = run(...args)
  expect(result.status, result.stderr).toBe(0)
  return result.stdout
}

function refuses(...args: string[]) {
  const result = run(...args)
  expect(result.status, result.stdout).toBe(1)
  return result.stderr
}

test.beforeEach(async () => {
  root = await mkdtemp(join(await realpath(tmpdir()), 'release-manager-'))
  cwd = join(root, 'source')
  session = join(cwd, 'artifacts/release')
  await mkdir(cwd)
  // No real gh, npm, packaging commands, git credentials or user hooks.
  await symlink(process.execPath, join(root, 'node'))
  await symlink(resolve('tests/desktop-release-fixture.mjs'), join(root, 'fixture.mjs'))
  for (const command of ['gh', 'npm', 'python3', 'python3.12', 'tar']) {
    const stub = `#!/bin/sh\nexec node "$HOME/fixture.mjs" ${command} "$@"\n`
    await writeFile(join(root, command), stub, { mode: 0o700 })
  }
  env = {
    HOME: root,
    PATH: `${root}:/usr/bin:/bin`,
    TMPDIR: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    IRODORI_RELEASE_QUEUE: queue,
  }
  git('init', '--quiet', '--template=')
  await writeFile(join(cwd, '.gitignore'), 'artifacts/\n')
  await writeFile(join(cwd, 'package.json'), JSON.stringify({ name: 'irodori', version }))
  await writeFile(
    join(cwd, 'package-lock.json'),
    JSON.stringify({ version, packages: { '': { version } } }),
  )
  await writeFile(
    join(cwd, 'CHANGELOG.md'),
    (await readFile('CHANGELOG.md', 'utf8')).replace(
      '# Changelog',
      `# Changelog\n\n## Unreleased\n\n- Still pending.\n\n## ${version} — Fixture\n\n- Release highlight.\n- Full notes.`,
    ),
  )
  git('add', '.')
  git('commit', '-qm', 'Fixture')
  commit = git('rev-parse', 'HEAD')
})

test.afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function handoff(platform: 'darwin' | 'linux', data: string) {
  const dir = await mkdtemp(join(root, 'return-'))
  const record = {
    schema: 'irodori-release-candidate-v1',
    requestSha256: sha(await readFile(join(session, 'request.json'))),
    platform,
    archive: name(platform),
    size: Buffer.byteLength(data),
    sha256: sha(data),
  }
  await writeFile(join(dir, record.archive), data, { mode: 0o600 })
  await writeFile(join(dir, 'candidate.json'), JSON.stringify(record, null, 2) + '\n', {
    mode: 0o600,
  })
  return dir
}

test('a session pins a clean source, selection and complete release notes without contacting GitHub', async () => {
  expect(ok('status')).toContain('No release session')
  expect(refuses('resume')).toContain('No release session')
  await writeFile(join(cwd, 'stray'), 'not committed')
  expect(refuses('start')).toContain('clean checkout')
  await rm(join(cwd, 'stray'))
  expect(ok('start', 'mac')).toContain(commit)
  expect(ok('status')).not.toContain('Bazzite')
  expect(await readFile(join(session, 'release-notes.md'), 'utf8')).toBe(
    `## ${version} — Fixture\n\n- Release highlight.\n- Full notes.\n\n${skyModelCredit}\n`,
  )
  expect(refuses('start', 'linux')).toContain('already exists')
  expect(refuses('resume', 'queue')).toContain('No Linux')
  expect(await readdir(root)).not.toContain('calls')
  git('commit', '--allow-empty', '-qm', 'Newer source')
  expect(ok('status')).toContain(commit)
  expect(refuses('resume')).toContain(`approved commit ${commit}`)
  git('tag', `v${version}`)
  expect(refuses('status')).toContain('Existing tag')
})

test('refuse inconsistent lockfiles, changed notes and requests with extra commands', async () => {
  const lock = join(cwd, 'package-lock.json')
  await writeFile(lock, '{"version":"1.0.0"}')
  git('commit', '-am', 'Mismatched lock')
  expect(refuses('start')).toContain('must agree')
  git('checkout', '--quiet', '--detach', commit)
  ok('start', 'linux')
  const path = join(session, 'request.json')
  const request = await readFile(path, 'utf8')
  await writeFile(path, JSON.stringify({ ...JSON.parse(request), command: 'publish' }))
  expect(refuses('resume', 'queue')).toContain('Request does not match')
  await writeFile(path, request)
  await writeFile(join(session, 'release-notes.md'), 'edited')
  expect(refuses('resume')).toContain('notes changed')
  expect(await readdir(root)).not.toContain('calls')
})

test('only an explicit local build packages; failed builds leave no success or stale lock', async () => {
  ok('start')
  const cache = join(root, 'cache')
  await mkdir(cache)
  env.IRODORI_PRIVATE_BREW_SHARED = '1'
  env.IRODORI_DESKTOP_UPDATE_CONFIG = 'must-not-be-passed'
  await writeFile(join(root, 'fail-build'), '')
  refuses('resume', 'build', cache)
  expect(ok('resume')).toContain('pending')
  expect(await readdir(join(cwd, 'artifacts/verification'))).toEqual([])
  await rm(join(root, 'fail-build'))
  expect(ok('resume', 'build', cache)).toContain('needs qualification')
  expect(refuses('resume', 'build', cache)).toContain('already exists')
  expect(refuses('resume', 'stage', sha('other'))).toContain('independent review')
  const archive = join(session, `build-${local}`, 'download', name(local))
  await writeFile(archive, 'tampered')
  expect(refuses('resume', 'stage', sha('original'))).toContain('digest mismatch')
  await writeFile(archive, 'original')
  expect(ok('resume', 'stage', sha('original'))).toContain('staged')
  expect(ok('resume')).toContain('staged, bytes verified')
  expect(await readdir(join(session, local))).toHaveLength(2)
})

test('late Linux import preserves the Mac candidate, retries and refuses conflicts', async () => {
  ok('start')
  const mac = await handoff('darwin', 'Mac')
  const linux = await handoff('linux', 'Linux')
  expect(ok('resume', 'import', mac, sha('Mac'))).toContain('Bazzite x86-64: pending')
  const zip = join(session, 'darwin', name('darwin'))
  expect(refuses('resume', 'import', linux, sha('wrong'))).toContain('independent review')
  await writeFile(join(linux, name('linux')), 'Linus')
  expect(refuses('resume', 'import', linux, sha('Linux'))).toContain('digest mismatch')
  expect(await readdir(session)).not.toContain('linux')
  await writeFile(join(linux, name('linux')), 'Linux')
  ok('resume', 'import', linux, sha('Linux'))
  ok('resume', 'import', linux, sha('Linux'))
  expect(ok('resume').match(/bytes verified/g)).toHaveLength(2)
  const other = await handoff('linux', 'Replacement')
  expect(refuses('resume', 'import', other, sha('Replacement'))).toContain('Conflicting')
  expect(await readFile(zip, 'utf8')).toBe('Mac')
  expect(await readFile(join(session, 'linux', name('linux')), 'utf8')).toBe('Linux')
  await writeFile(zip, 'Bad')
  expect(refuses('resume')).toContain('digest mismatch')
})

test('reject links, unrelated files, mismatched requests and unselected platforms', async () => {
  ok('start', 'linux')
  const mac = await handoff('darwin', 'Mac')
  expect(refuses('resume', 'import', mac, sha('Mac'))).toContain('not requested')
  const dir = await handoff('linux', 'Linux')
  const archive = join(dir, name('linux'))
  await writeFile(join(dir, 'notes'), 'private')
  expect(refuses('resume', 'import', dir, sha('Linux'))).toContain('mixed handoff')
  await rm(join(dir, 'notes'))
  await rm(archive)
  await symlink(join(mac, name('darwin')), archive)
  refuses('resume', 'import', dir, sha('Linux'))
  await rm(archive)
  await writeFile(archive, 'Linux', { mode: 0o600 })
  const path = join(dir, 'candidate.json')
  const receipt = JSON.parse(await readFile(path, 'utf8'))
  receipt.requestSha256 = 'a'.repeat(64)
  await writeFile(path, JSON.stringify(receipt, null, 2) + '\n')
  expect(refuses('resume', 'import', dir, sha('Linux'))).toContain('different request')
  await chmod(session, 0o755)
  refuses('resume')
  expect(await readdir(session)).not.toContain('linux')
})

test('private draft exchange resumes across separate sessions and an interrupted download', async () => {
  env.STALE_LIST = '1'
  ok('start')
  const mac = await handoff('darwin', 'Mac')
  ok('resume', 'import', mac, sha('Mac'))
  ok('resume', 'queue')
  ok('resume', 'queue')
  expect(refuses('resume', 'fetch', sha('Linux'))).toContain('not available yet')
  env.IRODORI_RELEASE_DIR = join(root, 'bazzite')
  expect(ok('status', 'queue')).toContain(`${commit} · both · Linux pending`)
  ok('start')
  const linux = await handoff('linux', 'Linux')
  ok('resume', 'import', linux, sha('Linux'))
  const pending = await readFile(join(root, 'drafts'))
  ok('resume', 'send')
  // Even an explicit retry can encounter a stale, empty asset list.
  await writeFile(join(root, 'stale-list'), pending, { flag: 'wx' })
  ok('resume', 'send')
  delete env.IRODORI_RELEASE_DIR
  expect(ok('status', 'queue')).toContain('uploaded, review required')
  expect(refuses('resume', 'fetch', sha('Wrong'))).toContain('conflicting')
  env.BROKEN_DOWNLOAD = '1'
  const error = refuses('resume', 'fetch', sha('Linux'))
  expect(error).toContain('exchange failed')
  expect(error).not.toContain('private diagnostic')
  expect((await readdir(session)).sort()).toEqual([
    'darwin',
    'queue-attempt.json',
    'queue-draft.json',
    'release-notes.md',
    'request.json',
  ])
  delete env.BROKEN_DOWNLOAD
  ok('resume', 'fetch', sha('Linux'))
  ok('resume', 'fetch', sha('Linux'))
  expect(ok('resume').match(/bytes verified/g)).toHaveLength(2)
  const calls = await readFile(join(root, 'calls'), 'utf8')
  expect(calls.match(/POST repos\//g)).toHaveLength(1)
  expect(calls).toContain('releases/123')
  expect(calls.match(/uploads\.github\.com/g)).toHaveLength(1)
  expect(calls.match(/release download/g)).toHaveLength(2)
  expect(calls).not.toMatch(/--clobber|publish|--delete|\.zip|\.pem/)
})

test('a separate sender pins the draft before upload, including a lost upload response', async () => {
  ok('start')
  ok('resume', 'queue')
  const file = join(root, 'drafts')
  const [draft] = JSON.parse(await readFile(file, 'utf8'))
  const sender = join(root, 'sender')
  env.IRODORI_RELEASE_DIR = sender
  ok('start')
  const linux = await handoff('linux', 'Linux')
  ok('resume', 'import', linux, sha('Linux'))
  env.LOST_UPLOAD = '1'
  expect(refuses('resume', 'send')).toContain('exchange failed')
  delete env.LOST_UPLOAD
  const uploaded = await readFile(file)
  expect(JSON.parse(uploaded.toString())[0].assets).toHaveLength(1)
  expect(await readFile(join(sender, 'queue-draft.json'))).toEqual(
    await readFile(join(session, 'queue-draft.json')),
  )
  await writeFile(file, JSON.stringify([{ ...draft, id: draft.id + 1 }]))
  expect(refuses('resume', 'send')).toContain('draft identity')
  await writeFile(file, uploaded)
  ok('resume', 'send')
  const calls = await readFile(join(root, 'calls'), 'utf8')
  expect(calls.match(/uploads\.github\.com/g)).toHaveLength(1)
  expect(calls).not.toContain('release upload')
})

test('a lost create response and a stale queue across invocations never replay the POST', async () => {
  ok('start')
  env.STALE_LIST = 'always'
  env.LOST_RESPONSE = '1'
  expect(refuses('resume', 'queue')).toContain('exchange failed')
  delete env.LOST_RESPONSE
  expect(ok('status', 'queue')).toContain('No private build requests')
  const error = refuses('resume', 'queue')
  expect((await readFile(join(root, 'calls'), 'utf8')).match(/POST/g)).toHaveLength(1)
  expect(error).toContain('already attempted')
  await rm(join(root, 'stale-list'))
  expect(ok('status', 'queue')).toContain('Linux pending')
  expect(refuses('resume', 'fetch', sha('Linux'))).toContain('reconcile')
  env.WRONG_BODY = '1'
  expect(refuses('resume', 'queue')).toContain('differs')
  delete env.WRONG_BODY
  ok('resume', 'queue')
  expect((await readFile(join(root, 'calls'), 'utf8')).match(/POST/g)).toHaveLength(1)
})

test('an uncertain attempt is not cleared by an empty queue or a changed local record', async () => {
  ok('start')
  env.REJECT_CREATE = '1'
  expect(refuses('resume', 'queue')).toContain('exchange failed')
  delete env.REJECT_CREATE
  expect(await readdir(root)).not.toContain('drafts')
  expect(refuses('resume', 'queue')).toContain('already attempted')
  const file = join(session, 'queue-attempt.json')
  const attempt = JSON.parse(await readFile(file, 'utf8'))
  for (const change of [{ repository: 'IrodoriApp/other' }, { requestSha256: sha('other') }]) {
    await writeFile(file, JSON.stringify({ ...attempt, ...change }) + '\n')
    expect(refuses('resume', 'queue')).toContain('another request or repository')
  }
  await writeFile(file, '')
  refuses('resume', 'queue')
  await rm(file)
  await symlink(join(root, 'absent'), file)
  refuses('resume', 'queue')
  expect((await readFile(join(root, 'calls'), 'utf8')).match(/POST/g)).toHaveLength(1)
  expect(await readdir(root)).not.toContain('drafts')
})

test('a confirmed or adopted draft stays pinned when the list goes stale or changes IDs', async () => {
  ok('start')
  ok('resume', 'queue')
  const file = join(root, 'drafts')
  const [draft] = JSON.parse(await readFile(file, 'utf8'))
  for (const dir of [session, join(root, 'second-session')]) {
    env.IRODORI_RELEASE_DIR = dir
    if (dir !== session) {
      ok('start')
      ok('resume', 'queue')
    }
    await writeFile(join(root, 'stale-list'), '[]', { flag: 'wx' })
    ok('resume', 'queue')
    await writeFile(file, JSON.stringify([{ ...draft, id: draft.id + 1 }]))
    expect(refuses('resume', 'queue')).toContain('draft identity')
    expect(refuses('resume', 'fetch', sha('Linux'))).toContain('draft identity')
    await writeFile(file, JSON.stringify([draft]))
  }
  // An orphaned receipt must not make the session look unused.
  await rm(join(env.IRODORI_RELEASE_DIR!, 'queue-attempt.json'))
  await writeFile(file, '[]')
  expect(refuses('resume', 'queue')).toContain('draft receipt')
  expect((await readFile(join(root, 'calls'), 'utf8')).match(/POST/g)).toHaveLength(1)
})

test('a permanently stale list stops after bounded reads without creating a second draft', async () => {
  ok('start')
  env.STALE_LIST = 'always'
  expect(refuses('resume', 'queue')).toContain('Inspect the private draft')
  const calls = await readFile(join(root, 'calls'), 'utf8')
  expect(calls.match(/POST/g)).toHaveLength(1)
  expect(calls.match(/releases\/123\b/g)).toHaveLength(5)
  expect(calls.match(/releases\?per_page/g)).toHaveLength(6)
  env.WRONG_ID = '1'
  expect(refuses('resume', 'queue')).toContain('draft identity')
  delete env.WRONG_ID
  await rm(join(root, 'stale-list'))
  ok('resume', 'queue')
  expect((await readFile(join(root, 'calls'), 'utf8')).match(/POST/g)).toHaveLength(1)
})

test('a conflicting direct read after a write is never treated as delayed visibility', async () => {
  ok('start')
  env.WRONG_ID = '1'
  expect(refuses('resume', 'queue')).toContain('draft identity')
  delete env.WRONG_ID
  const linux = await handoff('linux', 'Linux')
  ok('resume', 'import', linux, sha('Linux'))
  env.WRONG_BODY = '1'
  expect(refuses('resume', 'send')).toContain('differs')
  delete env.WRONG_BODY
  env.WRONG_DIGEST = '1'
  expect(refuses('resume', 'send')).toContain('conflicting')
  const calls = await readFile(join(root, 'calls'), 'utf8')
  expect(calls.match(/POST repos\//g)).toHaveLength(1)
  expect(calls.match(/uploads\.github\.com/g)).toHaveLength(1)
  // One read for the failed create and each preflight, one after upload.
  expect(calls.match(/releases\/123$/gm)).toHaveLength(4)
})

test('only the retained pre-transfer draft is listed as history and it cannot be adopted', async () => {
  ok('start')
  const file = join(root, 'drafts')
  const request = await readFile(join(session, 'request.json'), 'utf8')
  const prior = request.replace('IrodoriApp/Irodori', 'VaclavKlima/Irodori')
  const legacy = {
    id: 500836049,
    draft: true,
    tag_name: 'irodori-linux-v9.8.6',
    body: prior.replace(version, '9.8.6'),
    assets: [{ name: 'Irodori-9.8.6-linux-x64.tar.zst', state: 'uploaded' }],
  }
  await writeFile(file, JSON.stringify([{ ...legacy, id: 122 }]))
  expect(refuses('status', 'queue')).toContain('Invalid private request')
  const edited = { ...legacy, tag_name: `irodori-linux-v${version}`, body: request }
  await writeFile(file, JSON.stringify([edited]))
  expect(refuses('resume', 'queue')).toContain('draft identity')
  expect(refuses('resume', 'fetch', sha('Linux'))).toContain('draft identity')
  expect(await readdir(session)).not.toContain('queue-attempt.json')
  await writeFile(file, JSON.stringify([legacy]))
  ok('resume', 'queue')
  const listing = ok('status', 'queue')
  expect(listing).toContain(`9.8.6 · ${commit} · both · Linux historical (read only)`)
  expect(listing).toContain(`${version} · ${commit} · both · Linux pending`)
  ok('resume', 'queue')
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual([expect.anything(), legacy])
})

test('queue rejects public destinations, modified requests and ambiguous drafts before uploading', async () => {
  ok('start')
  for (const repo of ['VaclavKlima/fixture-queue', 'IrodoriApp/Irodori', 'IrodoriApp/irodori']) {
    env.IRODORI_RELEASE_QUEUE = repo
    expect(refuses('resume', 'queue')).toContain('separate private')
  }
  expect(await readdir(root)).not.toContain('calls')
  env.IRODORI_RELEASE_QUEUE = queue
  for (const flag of ['PUBLIC_REPO', 'WRONG_QUEUE', 'WRONG_OWNER']) {
    env[flag] = '1'
    expect(refuses('resume', 'queue')).toContain('non-fork')
    delete env[flag]
  }
  ok('resume', 'queue')
  const file = join(root, 'drafts')
  const [draft] = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify([{ ...draft, body: 'other' }]))
  expect(refuses('resume', 'queue')).toContain('differs')
  await writeFile(file, JSON.stringify([draft, draft]))
  expect(refuses('resume', 'queue')).toContain('Duplicate')
  const published = { ...draft, draft: false }
  await writeFile(file, JSON.stringify([draft, { ...published, id: 124, tag_name: 'other' }]))
  expect(refuses('resume', 'queue')).toContain('dedicated draft')
  await writeFile(file, JSON.stringify([published]))
  expect(refuses('resume', 'queue')).toContain('draft identity')
  expect((await readFile(join(root, 'calls'), 'utf8')).match(/POST/g)).toHaveLength(1)
})

test('desktop model audits require the reviewed EoMT bundle and reject leftover sky files', async () => {
  const models = join(root, 'out/main/object-selection-model/automatic')
  await cp('assets/app/object-selection/automatic', models, {
    recursive: true,
    mode: constants.COPYFILE_FICLONE,
  })
  const check = (system: 'MACOS' | 'LINUX') => {
    const result = execFileSync(process.platform === 'darwin' ? 'python3.12' : 'python3', [
      '-IB',
      '-c',
      `
import json, runpy, sys
from pathlib import Path
audit = runpy.run_path("scripts/release/download_checks.py")["audit_automatic_models"]
notice = Path(sys.argv[2])
print(json.dumps(audit(Path(sys.argv[1]), notice, notice)))
`,
      root,
      `scripts/release/${system}-README.md`,
    ])
    return JSON.parse(result.toString())
  }
  expect(check('MACOS')).toEqual([])
  expect(check('LINUX')).toEqual([])
  const leftover = join(models, 'sky.onnx.gz.02')
  await writeFile(leftover, 'obsolete')
  expect(check('MACOS')).toContain('Unexpected or missing automatic selection model files.')
  await rm(leftover)
  await writeFile(join(models, 'sky.onnx.gz.00'), 'changed')
  expect(check('LINUX')).toContain('Model part does not match manifest: sky.onnx.gz.00')
  await rm(join(models, 'LICENSE-EoMT.txt'))
  expect(check('MACOS')).toContain(
    'Missing or unreviewed automatic model metadata or terms: LICENSE-EoMT.txt',
  )
})
