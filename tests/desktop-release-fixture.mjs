// Isolated CLI doubles. No network, builds, real credentials or editor launches.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

const [command, ...args] = process.argv.slice(2)
const root = process.env.HOME
const file = join(root, 'drafts')
const stale = join(root, 'stale-list')
const archive = 'Irodori-9.8.7-linux-x64.tar.zst'
const tag = 'irodori-linux-v9.8.7'
const repo = 'IrodoriApp/fixture-queue'
const api = ['api', '--hostname', 'github.com']
const target = ['--repo', `github.com/${repo}`]
const json = (value) => console.log(JSON.stringify(value))

if (command === 'gh') {
  appendFileSync(join(root, 'calls'), args.join(' ') + '\n')
  const drafts = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
  if (args[5]?.startsWith('https://uploads.github.com/')) {
    const [draft] = drafts
    assert.deepEqual(args, [
      ...api,
      '--method',
      'POST',
      `https://uploads.github.com/repos/${repo}/releases/${draft.id}/assets?name=${archive}`,
      '--header',
      'Content-Type: application/octet-stream',
      '--input',
      archive,
    ])
    const pin = JSON.parse(readFileSync('../queue-draft.json', 'utf8'))
    assert.equal(pin.repository, repo)
    assert.equal(pin.id, draft.id)
    const data = readFileSync(archive)
    writeFileSync(join(root, 'uploaded'), data, { flag: 'wx' })
    const digest = 'sha256:' + createHash('sha256').update(data).digest('hex')
    if (process.env.STALE_LIST) writeFileSync(stale, JSON.stringify(drafts))
    draft.assets.push({ name: archive, state: 'uploaded', digest, size: data.length })
    writeFileSync(file, JSON.stringify(drafts))
    if (process.env.LOST_UPLOAD) process.exit(1)
  } else if (args[0] === 'api') {
    assert.deepEqual(args.slice(0, 3), api)
    if (args[3] === `repos/${repo}`) {
      json({
        id: process.env.WRONG_QUEUE ? 1515078833 : 1515078832,
        owner: { id: process.env.WRONG_OWNER ? 376478604 : 376478603 },
        full_name: repo,
        private: !process.env.PUBLIC_REPO,
        visibility: 'private',
        fork: false,
        archived: false,
        permissions: { push: true },
      })
    } else if (args[3] === `repos/${repo}/releases?per_page=100`) {
      if (existsSync(stale)) {
        json(JSON.parse(readFileSync(stale, 'utf8')))
        if (process.env.STALE_LIST !== 'always') unlinkSync(stale)
      } else json(drafts)
    } else if (args[3] === `repos/${repo}/releases/123`) {
      const [draft] = drafts
      if (process.env.WRONG_ID) draft.id++
      if (process.env.WRONG_BODY) draft.body = 'another request'
      if (process.env.WRONG_DIGEST && draft.assets.length)
        draft.assets[0].digest = 'sha256:' + '0'.repeat(64)
      json(draft)
    } else {
      assert.deepEqual(args.slice(3), [
        '--method',
        'POST',
        `repos/${repo}/releases`,
        '--input',
        '-',
      ])
      const request = JSON.parse(readFileSync(0, 'utf8'))
      assert.equal(request.draft, true)
      assert.equal(request.tag_name, tag)
      assert.equal(JSON.parse(request.body).repository, 'IrodoriApp/Irodori')
      assert.equal(JSON.parse(request.body).version, '9.8.7')
      // Check the journal at the point of the write, not just after the CLI exits.
      const session = process.env.IRODORI_RELEASE_DIR || 'artifacts/release'
      const attempt = JSON.parse(readFileSync(join(session, 'queue-attempt.json'), 'utf8'))
      assert.equal(attempt.repository, repo)
      assert.equal(
        attempt.requestSha256,
        createHash('sha256')
          .update(request.body + '\n')
          .digest('hex'),
      )
      if (process.env.REJECT_CREATE) process.exit(1)
      const draft = { ...request, id: 123, assets: [] }
      if (process.env.STALE_LIST) writeFileSync(stale, JSON.stringify(drafts))
      assert(!drafts.some((entry) => entry.tag_name === request.tag_name))
      writeFileSync(file, JSON.stringify([draft, ...drafts]))
      if (process.env.LOST_RESPONSE) process.exit(1)
      json(draft)
    }
  } else {
    const output = args.pop()
    assert.deepEqual(args, [
      'release',
      'download',
      tag,
      ...target,
      '--pattern',
      archive,
      '--output',
    ])
    if (process.env.BROKEN_DOWNLOAD) {
      writeFileSync(output, 'L')
      console.error('private diagnostic')
      process.exit(1)
    }
    writeFileSync(output, readFileSync(join(root, 'uploaded')), { flag: 'wx' })
  }
} else {
  assert.equal(process.env.IRODORI_PRIVATE_BREW_SHARED, undefined)
  assert.equal(process.env.IRODORI_DESKTOP_UPDATE_CONFIG, undefined)
  assert.equal(process.env.IRODORI_RELEASE_QUEUE, undefined)
  if (command === 'npm') {
    assert.deepEqual(args.slice(0, 3), ['run', 'package:desktop', '--'])
    if (existsSync(join(root, 'fail-build'))) process.exit(1)
    mkdirSync(args.at(-1))
  } else if (args[1] === 'scripts/release/package-macos.py') {
    mkdirSync(args.at(-1))
    writeFileSync(join(args.at(-1), 'Irodori-9.8.7-macos-arm64.zip'), 'original')
  } else if (command === 'tar') {
    if (args.includes('-cf')) writeFileSync(args[args.indexOf('-cf') + 1], 'original')
  } else if (args[1] === 'scripts/release/linux-sources.py') {
    assert.equal(args.at(-1), '--offline')
  } else assert.equal(args[1], 'scripts/release/check-linux-download.py')
}
