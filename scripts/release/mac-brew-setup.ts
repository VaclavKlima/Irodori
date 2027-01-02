// Private, one-shot setup. Only the native entry selects the real account.
// The same operation can be rehearsed against a disposable home and prefix.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { constants as cryptoConstants, createHash, randomUUID, verify } from 'node:crypto'
import { constants } from 'node:fs'
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readlink,
  realpath,
  rmdir,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { APP_NAME } from '../../src/shared/app-identity.ts'
import { verifyDesktopArchive } from '../../src/main/desktop-updates/discovery/releases.ts'
import {
  checkPrefix,
  inspectInstalledBrewCopy,
} from '../../src/main/desktop-updates/homebrew/enrollment.ts'
import {
  brewCache,
  brewFile,
  brewFileIdentity,
  brewLock,
  privateDirectory,
  readBrewFile,
  supervisorEnvironment,
  verifySupervisor,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { brewToken, supervisorFiles } from '../../src/main/desktop-updates/homebrew/proof.ts'
import { prepareBrew } from '../../src/main/desktop-updates/homebrew/runtime.ts'
import { offlineCurl } from '../../src/main/desktop-updates/homebrew/runtime-pins.ts'
import { brewArchiveName } from '../../src/main/desktop-updates/homebrew/download.ts'
import { catalogLifetime } from '../../src/main/desktop-updates/setup/proof.ts'
import {
  existingVersion,
  firstInstallPreflight,
  requireSetupTools,
} from './mac-brew-first-install.ts'
import { bytes, contents, inventory, review } from './mac-brew-review.ts'
import {
  homebrewKeyDigest,
  inspectRuntimeMedia,
  provisionRuntimeMedia,
} from './mac-brew-runtime-media.ts'

export type SetupPlan = Awaited<ReturnType<typeof firstInstallPreflight>>
type Layout = { home: string; prefix: string }

const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const create = (path: string, data: string | Buffer) =>
  writeFile(path, data, { mode: 0o600, flag: 'wx', flush: true })

async function absent(path: string) {
  await lstat(path).then(
    () => {
      throw Error(`Already occupied: ${path}`)
    },
    (error) => {
      if (error.code !== 'ENOENT') throw error
    },
  )
}

// One private pipe per review. A default answer, truncated line, or input
// queued for a previous plan must not authorize this one.
export async function requestSetupApproval(plan: SetupPlan, input: Readable, output: Writable) {
  const challenge = randomUUID()
  const prompt = {
    challenge,
    version: plan.version,
    current: plan.current,
    destination: plan.destination,
    cask: plan.cask,
    runtime: plan.runtime,
    notice: plan.notice,
    warnings: plan.changes.flatMap(({ migrationWarning }) =>
      migrationWarning ? [migrationWarning] : [],
    ),
  }
  output.write(JSON.stringify(prompt) + '\n')
  const expected = Buffer.from(`install ${challenge}\n`)
  let offset = 0
  for await (const chunk of input) {
    if (!Buffer.isBuffer(chunk) || !chunk.equals(expected.subarray(offset, offset + chunk.length)))
      return false
    offset += chunk.length
    if (offset === expected.length) return true
  }
  return false
}

// Homebrew 7 needs its own OS catalog even for an offline, app-only cask.
// Use the pinned Homebrew release's JWS key, not a key from the envelope or
// a machine-wide cache. Only copy the original signed file, never sidecars.
export async function setupCatalog(directory: string, publicKey: Buffer, os: string) {
  const tag = os.startsWith('27.')
    ? 'arm64_golden_gate'
    : os.startsWith('26.')
      ? 'arm64_tahoe'
      : null
  assert(tag, 'This macOS version has no reviewed Homebrew catalog.')
  const name = `packages.${tag}.jws.json`
  const data = await bytes(join(directory, name), 40_000_000)
  assert.equal(digest(publicKey), homebrewKeyDigest)
  const { payload, signatures } = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
  assert(typeof payload === 'string' && Array.isArray(signatures))
  const signature = signatures.find((s) => s.header?.kid === 'homebrew-1')
  assert(signature, 'Missing Homebrew signature.')
  assert.deepEqual(JSON.parse(Buffer.from(signature.protected, 'base64url').toString()), {
    alg: 'PS512',
    b64: false,
    crit: ['b64'],
  })
  assert(
    verify(
      'sha512',
      Buffer.from(`${signature.protected}.${payload}`),
      {
        key: publicKey,
        padding: cryptoConstants.RSA_PKCS1_PSS_PADDING,
        saltLength: cryptoConstants.RSA_PSS_SALTLEN_DIGEST,
      },
      Buffer.from(signature.signature, 'base64url'),
    ),
    'Invalid Homebrew catalog signature.',
  )
  const { metadata } = JSON.parse(payload)
  const generatedAt = metadata.generated_at * 1000
  const age = Date.now() - generatedAt
  assert(
    metadata.bottle_tag === tag &&
      Number.isSafeInteger(metadata.generated_at) &&
      age >= 0 &&
      age < catalogLifetime,
    'Stale or incompatible Homebrew catalog.',
  )
  return { name, data, generatedAt, expiresAt: generatedAt + catalogLifetime }
}

async function inspect(media: string, version: string, layout: Layout, packDigest: string) {
  const { home } = layout
  requireSetupTools()
  const catalogKey = await inspectRuntimeMedia(join(media, 'runtime'), packDigest)
  const release = await review(join(media, 'trust'), media, version, join(media, 'distribution'))
  const profileState = await setupState(home)
  const current = await existingVersion(home)
  const plan = await firstInstallPreflight(
    release.feed,
    release.build,
    release.record.discovery.digest,
    current,
    layout,
  )
  const catalog = await setupCatalog(media, catalogKey, plan.productVersion)
  assert.deepEqual(await setupState(home), profileState, 'Manual copy or update settings changed.')
  return { release, plan, catalog, profileState }
}

// Never overwrite preferences or advance the launch/notes marker. The old
// editor may not know about the managed lock. Detect a changed manual copy
// or saved revision even if the old editor has already quit again.
async function setupState(home: string) {
  const snapshot = async (path: string, limit: number) => {
    try {
      const { id, bytes } = await readBrewFile(path, limit)
      return { id, hash: digest(bytes) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      await absent(path)
      return null
    }
  }
  return {
    updates: await snapshot(
      join(home, 'Library/Application Support', APP_NAME, 'desktop-updates.json'),
      4096,
    ),
    manual: await snapshot(
      join(home, 'Applications', `${APP_NAME}.app`, 'Contents/Info.plist'),
      1024 ** 2,
    ),
  }
}

// Never pull a tap or inherit hooks, remotes, credentials or user Git settings.
// Homebrew records the local tap's Git HEAD in its receipt.
export function initializeTap(tap: string, version: string) {
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: tap,
      timeout: 15_000,
      stdio: 'pipe',
      env: {
        ...supervisorEnvironment,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_ALLOW_PROTOCOL: '',
        GIT_TERMINAL_PROMPT: '0',
        GIT_EDITOR: 'true',
      },
    })
  git('init', '-q', '--template=', '--initial-branch=main')
  git('add', '--', 'Casks', 'Identities')
  git(
    '-c',
    'user.name=Irodori Setup',
    '-c',
    'user.email=setup@localhost.invalid',
    'commit',
    '-qm',
    `Verified Irodori ${version}`,
  )
}

export async function installManagedCopy(
  media: string,
  version: string,
  layout: Layout,
  confirm: (plan: SetupPlan) => Promise<boolean>,
  approvedDigest: string,
  packDigest: string,
) {
  const { home, prefix } = layout
  const reviewed = await inspect(media, version, layout, packDigest)
  assert.equal(digest(reviewed.release.payload), approvedDigest, 'Wrong first-install review.')
  if (!(await confirm(reviewed.plan))) return false

  // Nothing above this line writes to the account, profile or prefix.
  const { release, plan, catalog, profileState } = await inspect(media, version, layout, packDigest)
  assert.deepEqual(plan, reviewed.plan, 'Installation plan changed.')
  assert.deepEqual(profileState, reviewed.profileState, 'Manual copy or update settings changed.')
  assert(
    release.payload.equals(reviewed.release.payload) && catalog.data.equals(reviewed.catalog.data),
    'Installation inputs changed.',
  )
  const { build, record, archive, kit, files } = release
  const { tap, supervisor, destination } = plan
  const profile = join(home, 'Library/Application Support', APP_NAME)
  const cache = brewCache(profile)
  const apps = dirname(destination)
  const lock = brewLock(profile)
  const nonce = randomUUID()
  const createDir = async (path: string) => {
    await mkdir(path, { mode: 0o700 })
    return privateDirectory(path)
  }
  const parent = async (path: string) => {
    await mkdir(path, { mode: 0o700 }).catch((error) => {
      if (error.code !== 'EEXIST') throw error
    })
    const info = await lstat(path)
    assert(
      info.isDirectory() &&
        info.uid === process.getuid!() &&
        !(info.mode & 0o022) &&
        (await realpath(path)) === path,
    )
  }
  await parent(profile)
  await create(lock, nonce)
  const guard = await readBrewFile(lock, 128, true)
  const owned = async () => {
    const now = await readBrewFile(lock, 128, true)
    assert(now.id === guard.id && now.bytes.toString() === nonce)
    assert.equal((await lstat('/dev/console')).uid, process.getuid!())
    await absent(join(profile, 'SingletonLock'))
    await absent(join(profile, 'homebrew-enrollment.json'))
    assert.deepEqual(
      await setupState(home),
      profileState,
      'Manual copy or update settings changed.',
    )
  }

  try {
    await owned()
    // Reserve the entire private parent exclusively. The same lock covers
    // provisioning, installation, and admission of the managed editor.
    const roots = new Map<string, string>()
    const runtimeRoot = dirname(prefix)
    roots.set(runtimeRoot, await createDir(runtimeRoot))
    await provisionRuntimeMedia(join(media, 'runtime'), prefix, inventory, packDigest)
    assert.equal(await privateDirectory(runtimeRoot), roots.get(runtimeRoot))
    roots.set(prefix, await privateDirectory(prefix))
    await checkPrefix(prefix)
    await owned()
    await parent(dirname(apps))
    await parent(dirname(tap))
    for (const dir of [
      apps,
      supervisor,
      cache,
      join(cache, 'api'),
      join(cache, 'api/internal'),
      join(cache, 'downloads'),
      join(cache, 'Cask'),
      tap,
      join(tap, 'Casks'),
      join(tap, 'Identities'),
      join(tap, 'Upgrades'),
      join(supervisor, 'xdg'),
      join(supervisor, 'xdg/homebrew'),
    ])
      roots.set(dir, await createDir(dir))

    const cached = join(cache, 'downloads', brewArchiveName(build))
    const copy = async (source: string, target: string, mode: number) => {
      await copyFile(source, target, constants.COPYFILE_EXCL)
      await chmod(target, mode)
    }
    await copy(archive, cached, 0o600)
    const staged = await verifyDesktopArchive(cached, build)
    assert.equal(inventory(cached, '--zip'), record.inventory)
    for (const file of supervisorFiles)
      await copy(join(kit, file), join(supervisor, file), file === 'owner.mjs' ? 0o600 : 0o700)
    await create(join(supervisor, 'owner.lock'), '')
    await create(join(supervisor, 'offline.curlrc'), offlineCurl)
    await create(join(cache, 'api/internal', catalog.name), catalog.data)
    // Install only this release's identity. Other transitions in the staged
    // publisher tree are not permission to change this new installation.
    const identity = `Identities/${version}.signed`
    const recipe = `Casks/${brewToken}.rb`
    for (const name of [identity, recipe]) await create(join(tap, name), files.get(name)!)
    initializeTap(tap, version)

    const recheck = async () => {
      await owned()
      for (const [dir, id] of roots) assert.equal(await privateDirectory(dir), id)
      await contents(apps, [])
      await absent(join(prefix, 'Caskroom', brewToken))
      await contents(tap, ['.git', 'Casks', 'Identities', 'Upgrades'])
      await contents(join(tap, 'Casks'), [`${brewToken}.rb`])
      for (const name of [identity, recipe])
        assert((await bytes(join(tap, name))).equals(files.get(name)!))
      await verifySupervisor(supervisor, record.supervisor.hashes)
      const current = await brewFile(cached, build.size, true)
      assert(
        brewFileIdentity(current) === brewFileIdentity(staged) &&
          current.ctimeNs === staged.ctimeNs,
      )
      assert(Date.now() >= release.feed.issuedAt && Date.now() < release.feed.expiresAt)
      assert(Date.now() >= catalog.generatedAt && Date.now() < catalog.expiresAt)
    }
    await recheck()
    await create(
      join(supervisor, 'xdg/homebrew/trust.json'),
      JSON.stringify({ trustedcasks: [plan.cask] }),
    )
    const { env, recheck: checkRuntime } = await prepareBrew(
      home,
      prefix,
      cache,
      AbortSignal.timeout(60_000),
      inventory,
    )
    await checkRuntime()
    await recheck()
    execFileSync(
      join(prefix, 'bin/brew'),
      ['install', '--cask', '--yes', '--require-sha', `--appdir=${apps}`, plan.cask],
      { cwd: supervisor, env, timeout: 180_000, stdio: 'pipe' },
    )

    await owned()
    const key = record.supervisor.key
    const installed = await inspectInstalledBrewCopy({ home, prefix, key, version })
    assert.equal(installed.release.cdhash, record.cdhash)
    assert.equal(installed.release.sha256, record.sha256)
    assert.deepEqual(
      JSON.parse(
        (
          await bytes(
            join(destination, 'Contents/Resources/app/out/main/homebrew-admission.json'),
            1024,
          )
        ).toString(),
      ),
      { protocol: 1, ...record.supervisor, discovery: record.config },
    )
    await verifySupervisor(supervisor, record.supervisor.hashes)
    assert.equal(inventory(destination, '--installed'), record.inventory)

    // Retire only the setup-owned cache entry, not the original installer or
    // Homebrew's ordinary cache. Leave the download slot free for updates.
    const shortcut = join(cache, 'Cask', `${brewToken}--${version}.zip`)
    for (const [dir, id] of roots) assert.equal(await privateDirectory(dir), id)
    const checked = await verifyDesktopArchive(cached, build)
    assert.equal(brewFileIdentity(checked), brewFileIdentity(staged))
    assert.equal(await readlink(shortcut), relative(dirname(shortcut), cached))
    await contents(join(cache, 'downloads'), [brewArchiveName(build)])
    await owned()
    await unlink(shortcut)
    assert.equal(
      brewFileIdentity(await brewFile(cached, build.size, true)),
      brewFileIdentity(staged),
    )
    await unlink(cached)
    await rmdir(join(cache, 'downloads'))
    await owned()
    await unlink(lock)
    return true
  } catch (cause) {
    // A writer may have outlived its parent. Keep the admission veto and
    // evidence; never infer that uninstall, replay or a launch would be safe.
    throw Error(
      'Setup stopped. Preserve the installation and setup lock for review. Do not retry or open Irodori.',
      { cause },
    )
  }
}
