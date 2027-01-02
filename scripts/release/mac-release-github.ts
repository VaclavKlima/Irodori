// Called only after the owner has approved the exact release and its publication.
// Never accept upload URLs, file paths or commands from a release or API response.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { open, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { verifyDesktopArchive } from '../../src/main/desktop-updates/discovery/releases.ts'
import {
  brewFile,
  brewFileIdentity,
  privateDirectory,
  readBrewFile,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { syncFile } from '../../src/main/export/files.ts'
import { releaseRepository } from './desktop-release-queue.ts'
import { present } from './desktop-release-workspace.ts'
import { pilotAssetNames } from './mac-release-downloads.ts'

interface Asset {
  name: string
  size: number
  sha256: string
}

export interface GitHubPilot {
  version: string
  commit: string
  body: string
  name: string
  assets: Asset[]
}

interface RemoteAsset {
  name: string
  size: number
  state: string
  digest: string
}

interface Release {
  id: number
  tag_name: string
  target_commitish: string
  name: string
  body: string
  draft: boolean
  prerelease: boolean
  assets: RemoteAsset[]
}

const repo = 'repos/' + releaseRepository
const releases = repo + '/releases'
const validId = (id: number) => Number.isSafeInteger(id) && id > 0

// Stream the verified descriptor directly to gh. Reopening its path could
// follow a replacement symlink. Never log server responses or temporary URLs.
function api<T>(
  url: string,
  method = 'GET',
  body?: object,
  file?: { fd: number; size: number },
): T {
  const args = ['api', '--hostname', 'github.com', '--method', method, url]
  if (body) args.push('--input', '-', '--header', 'Content-Type: application/json')
  if (file)
    args.push(
      '--input',
      '-',
      '--header',
      'Content-Type: application/octet-stream',
      '--header',
      'Content-Length: ' + file.size,
    )
  if (url.startsWith(releases + '?')) args.push('--paginate', '--slurp')
  try {
    return JSON.parse(
      execFileSync('gh', args, {
        env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
        encoding: 'utf8',
        input: body ? JSON.stringify(body) : undefined,
        stdio: file ? [file.fd, 'pipe', 'pipe'] : 'pipe',
        timeout: file ? 30 * 60_000 : 60_000,
        maxBuffer: 16 * 1024 ** 2,
      }),
    )
  } catch {
    throw Error(
      'GitHub request failed. Inspect the release and resume with the original review record.',
    )
  }
}

export function checkPilotRepository(commit: string) {
  const info = api<{
    id: number
    owner: { id: number }
    full_name: string
    visibility: string
    archived: boolean
    fork: boolean
    permissions: { push: boolean }
  }>(repo)
  assert(
    info.id === 1373470999 &&
      info.owner.id === 376478603 &&
      info.full_name === releaseRepository &&
      info.visibility === 'public' &&
      info.archived === false &&
      info.fork === false &&
      info.permissions.push === true,
    'Expected the writable public Irodori repository.',
  )
  assert(
    api<{ sha: string }>(repo + '/git/commits/' + commit).sha === commit,
    'The reviewed commit is missing from GitHub.',
  )
}

function checkTarget(commit: string, tag: string) {
  checkPilotRepository(commit)
  const ref = api<{ ref: string; object: { type: string; sha: string } }>(
    repo + '/git/ref/tags/' + tag,
  )
  assert(
    ref.ref === 'refs/tags/' + tag && ref.object.type === 'commit' && ref.object.sha === commit,
    'The release tag must point directly to the reviewed commit.',
  )
}

function listed(tag: string) {
  const pages = api<Release[][]>(releases + '?per_page=100')
  assert(
    pages.length &&
      pages.every(
        (page) => Array.isArray(page) && page.every((r) => typeof r.tag_name === 'string'),
      ),
    'Incomplete GitHub release list.',
  )
  const matches = pages.flat().filter((release) => release.tag_name === tag)
  assert(matches.length <= 1, 'Multiple matching releases. Inspect GitHub before proceeding.')
  return matches[0]
}

function checkAsset(asset: RemoteAsset, expected: Asset | undefined) {
  assert(
    expected &&
      asset.state === 'uploaded' &&
      asset.name === expected.name &&
      asset.size === expected.size &&
      asset.digest === 'sha256:' + expected.sha256,
    'Unexpected, changed or incomplete GitHub asset.',
  )
}

function inspect(plan: GitHubPilot, release: Release, id: number, draft: boolean) {
  assert(
    validId(id) &&
      release?.id === id &&
      release.draft === draft &&
      release.prerelease === true &&
      release.name === plan.name &&
      release.body === plan.body &&
      release.tag_name === 'v' + plan.version &&
      release.target_commitish === plan.commit &&
      Array.isArray(release.assets),
    'GitHub release differs from the approved pilot.',
  )
  const remaining = new Map(plan.assets.map((asset) => [asset.name, asset]))
  for (const item of release.assets) {
    checkAsset(item, remaining.get(item.name))
    remaining.delete(item.name)
  }
  return [...remaining.values()]
}

async function verifyLocal(plan: GitHubPilot, downloads: string) {
  assert(
    /^[a-f0-9]{40}$/.test(plan.commit) && plan.body && plan.name,
    'Expected an approved Mac pilot and a full release commit.',
  )
  const names = pilotAssetNames(plan.version)
  await privateDirectory(downloads)
  assert.deepEqual(
    plan.assets.map((asset) => asset.name).sort(),
    names,
    'Unexpected publication assets.',
  )
  assert.deepEqual(
    (await readdir(downloads)).sort(),
    names,
    'Unexpected download directory contents.',
  )
  const files = new Map<string, BigIntStats>()
  for (const asset of plan.assets) {
    assert(
      Number.isSafeInteger(asset.size) &&
        asset.size > 0 &&
        asset.size < 2 ** 31 &&
        /^[a-f0-9]{64}$/.test(asset.sha256),
    )
    const path = join(downloads, asset.name)
    const before = await brewFile(path, asset.size, true)
    const verified = await verifyDesktopArchive(path, asset)
    assert(sameFile(before, verified), 'Asset changed during verification.')
    files.set(asset.name, verified)
  }
  return files
}

function sameFile(before: BigIntStats, after: BigIntStats) {
  return brewFileIdentity(before) === brewFileIdentity(after) && before.ctimeNs === after.ctimeNs
}

function receipts(plan: GitHubPilot, state: string) {
  const sha256 = hash('sha256', JSON.stringify(plan))
  const attempt = join(state, 'github-create.json')
  const receipt = join(state, 'github-release.json')
  const publishing = join(state, 'github-publish.json')
  const record = (id?: number, pid?: number) =>
    JSON.stringify({ repository: releaseRepository, sha256, id, pid }) + '\n'
  const save = async (path: string, id?: number, pid?: number) => {
    await writeFile(path, record(id, pid), { flag: 'wx', mode: 0o600, flush: true })
    await syncFile(state)
  }
  const read = async (path: string) => (await readBrewFile(path, 1024, true)).bytes.toString()
  const releaseId = async () => {
    const saved = await read(receipt)
    const { id } = JSON.parse(saved)
    assert(
      validId(id) && saved === record(id) && (await read(attempt)) === record(),
      'GitHub receipt belongs to a different publication.',
    )
    return Number(id)
  }
  const processId = async (path: string, id: number) => {
    const bytes = await read(path)
    const { pid } = JSON.parse(bytes)
    assert(validId(pid) && bytes === record(id, pid), 'Conflicting publication receipt.')
    return Number(pid)
  }
  return { attempt, receipt, publishing, save, releaseId, processId }
}

// Always read the current public state again after an owner review. This
// path must never create a draft, upload a file or send another PATCH.
export async function verifyPublicPilot(plan: GitHubPilot, state: string) {
  await privateDirectory(state)
  const { publishing, releaseId, processId } = receipts(plan, state)
  const id = await releaseId()
  await processId(publishing, id)
  const tag = 'v' + plan.version
  checkTarget(plan.commit, tag)
  const path = releases + '/' + id
  const url = `https://github.com/${releaseRepository}/releases/tag/${tag}`
  const published = api<Release & { html_url: string }>(releases + '/tags/' + tag)
  for (const entry of [listed(tag), api<Release>(path), published]) {
    assert(!inspect(plan, entry, id, false).length, 'Missing GitHub release assets.')
  }
  assert(published.html_url === url, 'Public release URL mismatch.')
  return url
}

export async function publishGitHubPilot(
  plan: GitHubPilot,
  downloads: string,
  state: string,
  retry?: (summary: string, challenge: string) => Promise<boolean>,
): Promise<string> {
  plan = structuredClone(plan)
  await privateDirectory(state)
  const files = await verifyLocal(plan, downloads)
  const tag = 'v' + plan.version
  const { attempt, receipt, publishing, save, releaseId, processId } = receipts(plan, state)
  checkTarget(plan.commit, tag)
  const found = listed(tag)
  let id: number
  if (await present(receipt)) {
    id = await releaseId()
    assert(found?.id === id, 'Missing or replaced GitHub release.')
  } else {
    // A lost creation response has no trusted ID. Never adopt a similar draft.
    assert(
      !found && !(await present(attempt)) && !(await present(publishing)),
      'Release exists or creation is uncertain. Check GitHub before proceeding.',
    )
    await save(attempt)
    const created = api<Release>(releases, 'POST', {
      tag_name: tag,
      target_commitish: plan.commit,
      name: plan.name,
      body: plan.body,
      draft: true,
      prerelease: true,
      make_latest: 'false',
    })
    id = created.id
    inspect(plan, created, id, true)
    assert(!created.assets.length, 'Unexpected assets on a new GitHub release.')
    await save(receipt, id)
  }

  const path = releases + '/' + id
  const byId = (draft: boolean) => inspect(plan, api<Release>(path), id, draft)
  const complete = (draft: boolean) => {
    assert(
      !inspect(plan, listed(tag), id, draft).length && !byId(draft).length,
      'Missing GitHub release assets.',
    )
  }
  let marker = publishing
  if (await present(publishing)) {
    if (!found?.draft) return verifyPublicPilot(plan, state)
    // An interrupted PATCH can leave an intact draft. Only the original Mac
    // may retry, after the last publisher exits and a fresh owner decision.
    let attempt = 0
    do {
      const pid = await processId(marker, id)
      try {
        process.kill(pid, 0)
        throw Error('A publisher is still running.')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
      }
      marker = join(state, 'github-retry-' + ++attempt + '.json')
    } while (await present(marker))
    complete(true)
    assert(
      await retry?.(
        'The previous attempt left the exact verified draft unpublished. Retry publishing draft ' +
          id +
          '?',
        'RETRY ' + plan.version,
      ),
      'Publication retry requires owner approval.',
    )
  } else {
    const pending = byId(true)
    assert.deepEqual(inspect(plan, listed(tag), id, true), pending, 'Conflicting release listings.')
    for (const asset of pending) {
      const file = await open(
        join(downloads, asset.name),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      )
      try {
        const before = files.get(asset.name)
        const now = await file.stat({ bigint: true })
        assert(before && sameFile(before, now), 'Asset changed before upload.')
        const url =
          'https://uploads.github.com/' + path + '/assets?name=' + encodeURIComponent(asset.name)
        checkAsset(
          api<RemoteAsset>(url, 'POST', undefined, { fd: file.fd, size: asset.size }),
          asset,
        )
      } finally {
        await file.close()
      }
    }
  }
  checkTarget(plan.commit, tag)
  complete(true)
  // Two owners racing the same attempt cannot both win this marker.
  await save(marker, id, process.pid)
  const published = api<Release>(path, 'PATCH', {
    draft: false,
    prerelease: true,
    make_latest: 'false',
  })
  assert(!inspect(plan, published, id, false).length)
  return verifyPublicPilot(plan, state)
}
