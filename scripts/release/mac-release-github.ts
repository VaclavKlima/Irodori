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

export async function publishGitHubPilot(
  plan: GitHubPilot,
  downloads: string,
  state: string,
): Promise<string> {
  plan = structuredClone(plan)
  await privateDirectory(state)
  const files = await verifyLocal(plan, downloads)
  const tag = 'v' + plan.version
  const sha256 = hash('sha256', JSON.stringify(plan))
  const attempt = join(state, 'github-create.json')
  const receipt = join(state, 'github-release.json')
  const publishing = join(state, 'github-publish.json')
  const record = (id?: number) =>
    JSON.stringify({ repository: releaseRepository, sha256, id }) + '\n'
  const save = async (path: string, id?: number) => {
    await writeFile(path, record(id), { flag: 'wx', mode: 0o600, flush: true })
    await syncFile(state)
  }
  const read = async (path: string) => (await readBrewFile(path, 1024, true)).bytes.toString()

  checkTarget(plan.commit, tag)
  const found = listed(tag)
  let id: number
  if (await present(receipt)) {
    const saved = await read(receipt)
    id = JSON.parse(saved).id
    assert(
      validId(id) && saved === record(id) && (await read(attempt)) === record(),
      'GitHub receipt belongs to a different publication.',
    )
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
  if (await present(publishing)) {
    assert((await read(publishing)) === record(id), 'Conflicting publication receipt.')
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
    checkTarget(plan.commit, tag)
    complete(true)
    // Only the process winning this exclusive marker may make the draft public.
    await save(publishing, id)
    const published = api<Release>(path, 'PATCH', {
      draft: false,
      prerelease: true,
      make_latest: 'false',
    })
    assert(!inspect(plan, published, id, false).length)
  }
  checkTarget(plan.commit, tag)
  complete(false)
  const url = `https://github.com/${releaseRepository}/releases/tag/${tag}`
  const published = api<Release & { html_url: string }>(releases + '/tags/' + tag)
  assert(
    !inspect(plan, published, id, false).length && published.html_url === url,
    'Public release URL mismatch.',
  )
  return url
}
