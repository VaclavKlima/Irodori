// A draft in a separate private repository survives either computer going
// offline. GitHub is transport only: never execute a job or trust its checksum.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { desktopAsset } from '../../src/main/desktop-updates/discovery/releases.ts'
import { readBrewFile } from '../../src/main/desktop-updates/homebrew/files.ts'
import { syncFile } from '../../src/main/export/files.ts'

interface Request {
  version: string
  request: Buffer
  requestSha256: string
}

interface Draft {
  id: number
  tag_name: string
  draft: boolean
  body: string
  assets: { name: string; size: number; digest: string; state: string }[]
}

interface Candidate {
  archive: string
  size: number
  sha256: string
}

export const releaseRepository = 'IrodoriApp/Irodori'
// Retained across the organization transfer. Never adopt it for a new job,
// even if someone changes its tag and body to match a current request.
const historicalDraftId = 500836049
const prefix = 'irodori-linux-v'
const tag = (plan: Request) => prefix + plan.version

function checkDraft(plan: Request, draft: Draft, expectedId?: number) {
  assert(
    Number.isSafeInteger(draft.id) &&
      draft.id > 0 &&
      draft.id !== historicalDraftId &&
      draft.draft === true &&
      draft.tag_name === tag(plan),
    'Invalid private draft identity.',
  )
  assert(
    expectedId === undefined || draft.id === expectedId,
    'Conflicting private draft identity. Inspect the queue.',
  )
  assert(
    draft.body.trim() === plan.request.toString().trim(),
    'Queued request differs from the local plan. Check the commit and platform selection.',
  )
  assert(
    Array.isArray(draft.assets) && draft.assets.length <= 1,
    'Unexpected private queue assets.',
  )
}

function checkAsset(
  asset: Draft['assets'][number],
  archive: string,
  sha256: string,
  size?: number,
) {
  assert(
    asset.state === 'uploaded' && asset.name === archive && asset.digest === `sha256:${sha256}`,
    'Incomplete or conflicting Linux upload. Do not replace it.',
  )
  if (size !== undefined) assert(asset.size === size, 'Wrong upload size.')
}

// Keep gh diagnostics, authenticated URLs and arbitrary response bodies out
// of release reports. Only the explicit queue subcommands reach this code.
function gh(args: string[], options: { cwd?: string; input?: string; transfer?: boolean } = {}) {
  try {
    return execFileSync('gh', args, {
      cwd: options.cwd,
      input: options.input,
      env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: options.transfer ? 30 * 60_000 : 30_000,
      maxBuffer: 2 * 1024 ** 2,
    })
  } catch {
    throw Error(
      'GitHub exchange failed. Check access and inspect the private queue before retrying.',
    )
  }
}

export function privateQueue(root: string) {
  const repo = process.env.IRODORI_RELEASE_QUEUE
  assert(
    repo &&
      /^IrodoriApp\/[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(repo) &&
      repo.toLowerCase() !== releaseRepository.toLowerCase(),
    'Set IRODORI_RELEASE_QUEUE to the separate private IrodoriApp/REPO.',
  )
  const path = `repos/${repo}`
  const repository = ['--repo', `github.com/${repo}`]
  const api = ['api', '--hostname', 'github.com']
  const info = JSON.parse(gh([...api, path]))
  // Pin both identities independently of the operator-supplied name. A
  // different private repository must never receive an unpublished build.
  assert(
    info.id === 1515078832 &&
      info.owner?.id === 376478603 &&
      info.full_name === repo &&
      info.private === true &&
      info.visibility === 'private' &&
      info.fork === false &&
      info.archived === false &&
      info.permissions?.push === true,
    'Use a writable, private, non-fork coordination repository.',
  )

  // Both records are immutable. Only the process that exclusively creates
  // and flushes the attempt may POST, even if it never receives a response.
  const attempt = join(root, 'queue-attempt.json')
  const receipt = join(root, 'queue-draft.json')
  const record = (plan: Request, id?: number) =>
    JSON.stringify({ repository: repo, requestSha256: plan.requestSha256, id }) + '\n'

  async function save(file: string, contents: string) {
    await writeFile(file, contents, { flag: 'wx', mode: 0o600, flush: true })
    // Persist the directory entry as well as the file contents.
    await syncFile(root)
  }

  async function queueState(plan: Request) {
    const attempted = !!lstatSync(attempt, { throwIfNoEntry: false })
    if (attempted) {
      const { bytes } = await readBrewFile(attempt, 1024, true)
      assert(
        bytes.toString() === record(plan),
        'Queue attempt belongs to another request or repository.',
      )
    }
    if (!lstatSync(receipt, { throwIfNoEntry: false })) return { attempted }
    const { bytes } = await readBrewFile(receipt, 1024, true)
    const { id }: { id: number } = JSON.parse(bytes.toString())
    assert(
      attempted && Number.isSafeInteger(id) && id > 0 && bytes.toString() === record(plan, id),
      'Invalid private draft receipt.',
    )
    return { attempted, id }
  }

  function jobs(): Draft[] {
    const releases: Draft[] = JSON.parse(gh([...api, `${path}/releases?per_page=100`]))
    assert(Array.isArray(releases) && releases.length < 100, 'Review and retire old queue entries.')
    const tags = new Set<string>()
    for (const draft of releases) {
      assert(
        draft.draft === true && draft.tag_name.startsWith(prefix),
        'Not a dedicated draft queue.',
      )
      assert(!tags.has(draft.tag_name), 'Duplicate requests. Inspect the private queue.')
      tags.add(draft.tag_name)
    }
    return releases
  }

  function find(plan: Request, id?: number) {
    const draft = jobs().find((entry) => entry.tag_name === tag(plan))
    if (draft) checkDraft(plan, draft, id)
    return draft
  }

  function byId(plan: Request, id: number) {
    const draft: Draft = JSON.parse(gh([...api, `${path}/releases/${id}`]))
    checkDraft(plan, draft, id)
    return draft
  }

  function create(plan: Request) {
    const body = JSON.stringify({
      draft: true,
      tag_name: tag(plan),
      name: tag(plan),
      body: plan.request.toString().trim(),
    })
    const draft: Draft = JSON.parse(
      gh([...api, '--method', 'POST', `${path}/releases`, '--input', '-'], { input: body }),
    )
    checkDraft(plan, draft)
    return draft
  }

  async function ensureDraft(plan: Request, action: 'queue' | 'send') {
    const saved = await queueState(plan)
    if (saved.id !== undefined) return saved.id

    const listed = find(plan)
    if (action === 'send') assert(listed, 'No matching private request.')
    assert(
      listed || !saved.attempted,
      'Draft creation already attempted. Inspect the private queue and retry later.',
    )
    if (!saved.attempted) await save(attempt, record(plan))
    const draft = listed ?? create(plan)
    // Pin the ID before confirmation: even the list immediately after a
    // successful POST can be stale. Also pin drafts adopted from the list.
    await save(receipt, record(plan, draft.id))
    return draft.id
  }

  function hasUpload(draft: Draft, item: Candidate) {
    if (!draft.assets.length) return false
    checkAsset(draft.assets[0], item.archive, item.sha256, item.size)
    return true
  }

  // The releases list can lag a successful POST or upload. Require the exact
  // draft by ID and a unique listing. Retry missing data only, never a write.
  async function confirm(plan: Request, id: number, item?: Candidate) {
    for (const wait of [0, 250, 750, 1500, 3000]) {
      if (wait) await delay(wait)
      const direct = byId(plan, id)
      const confirmed = !item || hasUpload(direct, item)
      const listed = find(plan, id)
      if (!listed) continue
      if ((!item || hasUpload(listed, item)) && confirmed) return
    }
    throw Error('Could not confirm the write. Inspect the private draft before retrying.')
  }

  async function result(plan: Request, archive: string, sha256: string) {
    const { attempted, id } = await queueState(plan)
    assert(!attempted || id !== undefined, 'Resume queue to reconcile the private draft first.')
    const asset = find(plan, id)?.assets[0]
    assert(asset, 'Linux result not available yet. Keep the existing session and resume later.')
    checkAsset(asset, archive, sha256)
    return {
      size: asset.size,
      async download(destination: string) {
        gh(
          [
            'release',
            'download',
            tag(plan),
            ...repository,
            '--pattern',
            archive,
            '--output',
            destination,
          ],
          { transfer: true },
        )
      },
    }
  }

  return {
    result,
    list() {
      const entries = jobs()
      if (!entries.length)
        console.log('No private build requests visible. Recent drafts may be delayed.')
      for (const draft of entries) {
        const { version, commit, selection, schema, repository } = JSON.parse(draft.body)
        const name = basename(desktopAsset(version, 'linux').url)
        const historical = draft.id === historicalDraftId
        assert(
          schema === 'irodori-release-request-v1' &&
            repository === (historical ? 'VaclavKlima/Irodori' : releaseRepository) &&
            draft.tag_name === prefix + version &&
            /^[a-f0-9]{40}$/.test(commit) &&
            ['linux', 'both'].includes(selection),
          'Invalid private request.',
        )
        if (historical) {
          console.log(`${version} · ${commit} · ${selection} · Linux historical (read only)`)
          continue
        }
        const [asset] = draft.assets
        const uploaded =
          draft.assets.length === 1 && asset.name === name && asset.state === 'uploaded'
        const state = !draft.assets.length
          ? 'pending'
          : uploaded
            ? 'uploaded, review required'
            : 'inspect incomplete upload'
        console.log(`${version} · ${commit} · ${selection} · Linux ${state}`)
      }
    },
    async enqueue(plan: Request) {
      const id = await ensureDraft(plan, 'queue')
      await confirm(plan, id)
      console.log('Linux request saved in the private queue.')
    },
    async send(plan: Request, dir: string, item: Candidate) {
      const id = await ensureDraft(plan, 'send')
      const draft = find(plan, id)
      assert(draft, 'No matching private request.')
      // Upload by the persisted ID. A tag lookup inside `gh release upload`
      // could select a replacement draft between preflight and the write.
      if (!hasUpload(draft, item) && !hasUpload(byId(plan, id), item))
        gh(
          [
            ...api,
            '--method',
            'POST',
            `https://uploads.github.com/${path}/releases/${id}/assets?name=${encodeURIComponent(item.archive)}`,
            '--header',
            'Content-Type: application/octet-stream',
            '--input',
            item.archive,
          ],
          { cwd: dir, transfer: true },
        )
      await confirm(plan, id, item)
      console.log('Linux archive in private staging. Compare the digest independently on the Mac.')
    },
  }
}
