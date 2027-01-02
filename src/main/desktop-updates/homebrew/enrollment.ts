import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  link,
  lstat,
  opendir,
  readlink,
  realpath,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type { App } from 'electron'
import { APP_NAME } from '../../../shared/app-identity.ts'
import {
  brewCache,
  brewFile,
  brewFileIdentity,
  brewLock,
  privateDirectory,
  readBrewFile,
} from './files.ts'
import { verifyBrewRefresh } from './feed.ts'
import { brewLayout } from './layout.ts'
import { privateBrewRoots } from './runtime.ts'
import {
  compareStableVersions,
  desktopAsset,
  maxDesktopFeedBytes,
  type DesktopBuild,
} from '../discovery/releases.ts'
import type { Discovery } from '../install.ts'
import { fetchBrewFeed } from '../discovery/source.ts'
import { checkBrewRevision } from '../store.ts'
import { supportsMacOS } from '../discovery/runtime.ts'
import {
  brewApp,
  brewAppDirectory,
  brewTap,
  brewToken,
  brewUpgradePayload,
  codeRequirement,
  eligibleBrewVersion,
  type SupervisorPins,
  tapDirectory,
  verifyBrewIdentity,
} from './proof.ts'
import { settingsFiles } from '../../resource-settings.ts'

// Only the packaged main process constructs this context. Never locate a prefix via
// PATH, run brew, load Ruby, or accept a path, PID or trust decision from a renderer.
interface Installation {
  home: string
  prefix: string
  profile: string
  executable: string
  version: string
  pid: number
  key: string
}

const appDirectory = (home: string) => join(home, 'Applications', brewAppDirectory)
const bundlePath = (home: string) => join(appDirectory(home), brewApp)
const binaryPath = (home: string) => join(bundlePath(home), 'Contents/MacOS', APP_NAME)

// Only the documented manual location is an alternative to managed admission
// in a shared candidate. A misplaced managed editor, an isolated launch or
// even a dangling transaction marker must not open the normal profile.
export async function manualBrewCandidate(home: string, executable: string, profile: string) {
  const expected = join(home, 'Applications', brewApp, 'Contents/MacOS', APP_NAME)
  if (executable !== expected || profile !== join(home, 'Library/Application Support', APP_NAME))
    return false
  if ((await realpath(executable)) !== expected || (await realpath(profile)) !== profile)
    return false
  for (const name of [
    'homebrew-supervisor',
    'homebrew-install.lock',
    'homebrew-enrollment.json',
    'homebrew-cache',
  ])
    if (!(await absent(join(profile, name)))) return false
  return true
}

export function runningBrewCopy(app: App, key: string | null) {
  if (
    !key ||
    process.platform !== 'darwin' ||
    process.arch !== 'arm64' ||
    !app.isPackaged ||
    app.commandLine.hasSwitch('user-data-dir') ||
    !supportsMacOS(process.getSystemVersion(), '26.0') ||
    !eligibleBrewVersion(app.getVersion())
  )
    return null
  const { home, prefix } = brewLayout()
  const profile = join(home, 'Library/Application Support', APP_NAME)
  if (
    process.execPath !== binaryPath(home) ||
    app.getPath('exe') !== process.execPath ||
    app.getAppPath() !== join(bundlePath(home), 'Contents/Resources/app') ||
    app.getPath('userData') !== profile ||
    app.getPath('sessionData') !== profile
  )
    return null
  return new BrewEnrollment({
    home,
    profile,
    prefix,
    executable: process.execPath,
    pid: process.pid,
    version: app.getVersion(),
    key,
  })
}

function requireMatch(condition: unknown): asserts condition {
  if (!condition) throw new Error('Could not confirm ownership of this Homebrew installation.')
}

export { brewFile, brewFileIdentity, readBrewFile }

// A private installation has no group-writable shared containers.
async function directory(path: string) {
  const info = await lstat(path, { bigint: true })
  requireMatch(
    info.isDirectory() &&
      info.uid === BigInt(process.getuid!()) &&
      !(info.mode & 0o022n) &&
      (info.mode & 0o700n) === 0o700n &&
      (await realpath(path)) === path,
  )
  return brewFileIdentity(info)
}

async function contents(path: string, expected: string[]) {
  const remaining = new Set(expected)
  for await (const entry of await opendir(path)) requireMatch(remaining.delete(entry.name))
  requireMatch(!remaining.size)
}

async function absent(path: string) {
  try {
    await lstat(path)
    return false
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
    throw error
  }
}

const codesign = (...args: string[]) =>
  promisify(execFile)('/usr/bin/codesign', args, {
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' },
    timeout: 30_000,
    maxBuffer: 16_384,
  })

async function verifyProcess(
  copy: Pick<Installation, 'pid' | 'version' | 'executable'>,
  cdhash: string,
) {
  // Both pieces of evidence matter: a different process can have the same ID,
  // and a valid bundle at the same path may have replaced the running binary.
  const requirement = codeRequirement(copy.version, cdhash)
  const pid = String(copy.pid)
  const { stderr } = await codesign('--display', pid)
  requireMatch(stderr.split('\n')[0] === `Executable=${copy.executable}`)
  await codesign('--verify', '--strict', requirement, pid)
}

type InstalledCopy = Pick<Installation, 'home' | 'prefix' | 'version' | 'key'>

async function inspectTap(copy: InstalledCopy) {
  const { prefix, version, key } = copy
  const tap = join(prefix, tapDirectory)
  const cask = join(tap, 'Casks', `${brewToken}.rb`)
  for (const component of ['Library', 'Library/Taps', dirname(tapDirectory)])
    await directory(join(prefix, component))
  const tapId = await directory(tap)
  await directory(join(tap, 'Identities'))
  await directory(join(tap, 'Casks'))
  await contents(join(tap, 'Casks'), [`${brewToken}.rb`])
  const signed = async (v: string) => {
    const proof = await readBrewFile(join(tap, 'Identities', `${v}.signed`), 4096)
    return verifyBrewIdentity(proof.bytes, v, key)
  }
  const installed = await signed(version)
  // A normal tap refresh advances the recipe without changing the installed
  // build. Require the exact signed recipe at the tip, but never enroll its version.
  const recipe = await readBrewFile(cask, 4096)
  const tip = /^ {2}version "([0-9.]+)"$/m.exec(recipe.bytes.toString())?.[1]
  requireMatch(tip && eligibleBrewVersion(tip) && compareStableVersions(tip, version) >= 0)
  const current = tip === version ? installed : await signed(tip)
  requireMatch(recipe.bytes.equals(Buffer.from(current.cask)))
  return { tapId, tap, cask, recipeId: recipe.id, release: installed, target: current }
}

export async function checkPrefix(prefix: string) {
  const roots = await privateBrewRoots(prefix)
  await directory(join(prefix, 'bin'))
  const brew = await brewFile(join(prefix, 'bin/brew'), 1024 * 1024)
  requireMatch(brew.mode & 0o100n)
  await directory(join(prefix, 'var'))
  await directory(join(prefix, 'var/homebrew'))
  const pins = join(prefix, 'var/homebrew/pinned_casks')
  if (!(await absent(pins))) {
    await directory(pins)
    requireMatch(await absent(join(pins, brewToken)))
  }
  await directory(join(prefix, 'Caskroom'))
  return roots
}

async function receipt(copy: InstalledCopy) {
  const { home, prefix, version } = copy
  const room = join(prefix, 'Caskroom', brewToken)
  const metadata = join(room, '.metadata')
  const slot = join(room, version)
  const roots = await checkPrefix(prefix)
  const { tapId, tap, cask, recipeId, release, target } = await inspectTap(copy)
  const roomId = await directory(room)
  await contents(room, ['.metadata', version])
  await directory(slot)
  await contents(slot, [brewApp])
  const link = join(slot, brewApp)
  const info = await lstat(link, { bigint: true })
  requireMatch(
    info.isSymbolicLink() &&
      info.uid === BigInt(process.getuid!()) &&
      (await readlink(link)) === bundlePath(home),
  )
  await directory(metadata)
  await contents(metadata, ['INSTALL_RECEIPT.json', 'config.json', version])
  const installed = await readBrewFile(join(metadata, 'INSTALL_RECEIPT.json'))
  const config = await readBrewFile(join(metadata, 'config.json'))
  const tab = JSON.parse(installed.bytes.toString())
  requireMatch(
    typeof tab.homebrew_version === 'string' &&
      tab.homebrew_version.startsWith('7.') &&
      compareStableVersions(tab.homebrew_version, '7.0.18') >= 0 &&
      tab.installed_on_request === true &&
      tab.arch === 'arm64' &&
      tab.loaded_from_api === false &&
      tab.loaded_from_internal_api === false &&
      tab.uninstall_flight_blocks === false &&
      tab.source.tap === brewTap &&
      tab.source.path === cask &&
      tab.source.version === version &&
      typeof tab.source.tap_git_head === 'string' &&
      /^[0-9a-f]{40}$/.test(tab.source.tap_git_head) &&
      JSON.stringify(tab.runtime_dependencies) === '{}' &&
      JSON.stringify(tab.uninstall_artifacts) === JSON.stringify([{ app: [brewApp] }]) &&
      JSON.parse(config.bytes.toString()).explicit.appdir === appDirectory(home),
  )
  // Homebrew 7 stores an empty JSON object for a simple app artifact. Never
  // accept an installed Ruby definition, flight blocks, or a second version.
  const saved = join(metadata, version)
  await directory(saved)
  let timestamp: string | undefined
  for await (const entry of await opendir(saved)) {
    requireMatch(!timestamp && /^\d{14}\.\d{3}$/.test(entry.name))
    timestamp = entry.name
  }
  requireMatch(timestamp)
  const folder = join(saved, timestamp)
  await directory(folder)
  await contents(folder, ['Casks'])
  await directory(join(folder, 'Casks'))
  await contents(join(folder, 'Casks'), [`${brewToken}.json`])
  const definition = await readBrewFile(join(folder, 'Casks', `${brewToken}.json`))
  requireMatch(definition.bytes.toString().trim() === '{}')

  const files = [installed, config, definition].map(({ id, bytes }) => [
    id,
    createHash('sha256').update(bytes).digest('hex'),
  ])
  return {
    tap,
    recipeId,
    release,
    target,
    binding: JSON.stringify([
      roots,
      tapId,
      roomId,
      brewFileIdentity(info),
      release.payload.toString(),
      files,
    ]),
  }
}

export async function inspectInstalledBrewCopy(copy: InstalledCopy, pid?: number) {
  requireMatch(eligibleBrewVersion(copy.version))
  const before = await receipt(copy)
  const bundle = bundlePath(copy.home)
  const app = await directory(bundle)
  if (pid !== undefined)
    await verifyProcess({ ...copy, pid, executable: binaryPath(copy.home) }, before.release.cdhash)
  await codesign(
    '--verify',
    '--strict',
    '--deep',
    '--arch',
    'arm64',
    codeRequirement(copy.version, before.release.cdhash),
    bundle,
  )
  const checked = await receipt(copy)
  requireMatch(
    app === (await directory(bundle)) &&
      checked.binding === before.binding &&
      checked.target.payload.equals(before.target.payload),
  )
  return checked
}

async function checkTransition(
  { tap, release, target }: Awaited<ReturnType<typeof inspectInstalledBrewCopy>>,
  build: DesktopBuild,
  discovery: Discovery,
  key: string,
) {
  const payload = brewUpgradePayload(discovery, build, release, target, Date.now())
  const upgrades = join(tap, 'Upgrades')
  await directory(upgrades)
  const refresh = join(upgrades, `${discovery.digest}.json`)
  const { bytes } = await readBrewFile(refresh, maxDesktopFeedBytes, true)
  const checked = verifyBrewRefresh(bytes, build, discovery, release, key)
  requireMatch(payload.equals(checked.payload))
  return payload
}

function transitionId(installation: string, marker: string, payload: Buffer) {
  return createHash('sha256').update(installation).update(marker).update(payload).digest('hex')
}

// Never replace an unrelated file. A retry can reuse only byte-identical
// evidence. Temporary names are not Ruby definitions.
async function publishProof(path: string, bytes: Buffer) {
  if (await absent(path)) {
    const temp = `${path}.${randomUUID()}.tmp`
    await writeFile(temp, bytes, { flag: 'wx', mode: 0o600, flush: true })
    try {
      await link(temp, path)
    } finally {
      await unlink(temp)
    }
  }
  requireMatch((await readBrewFile(path, bytes.length, true)).bytes.equals(bytes))
}

// After the switch the old app and receipt no longer occupy their enrolled
// paths. Reconstruct the original authorization using the still-current
// opt-in, both signed identities and the newly verified installed version.
export async function verifyReplacedBrewCopy(
  copy: InstalledCopy & { profile: string },
  discovery: Discovery,
  upgradeFrom: string,
  size: number,
  id: string,
  cdhash: string,
) {
  const marker = await readBrewFile(join(copy.profile, 'homebrew-enrollment.json'), 512, true)
  const original = JSON.parse(marker.bytes.toString())
  requireMatch(
    original.schema === 1 &&
      original.version === discovery.installed &&
      /^[a-f0-9]{64}$/.test(original.installation) &&
      compareStableVersions(discovery.installed, copy.version) < 0,
  )
  const installed = await inspectInstalledBrewCopy(copy)
  const target = installed.release
  requireMatch(target.cdhash === cdhash)
  const proof = await readBrewFile(
    join(installed.tap, 'Identities', `${discovery.installed}.signed`),
    4096,
  )
  const release = verifyBrewIdentity(proof.bytes, discovery.installed, copy.key)
  const build: DesktopBuild = {
    ...desktopAsset(copy.version, 'darwin'),
    version: copy.version,
    platform: 'darwin',
    installation: 'manual',
    requirements: { minimumMacOS: '26.0' },
    upgradeFrom,
    size,
    sha256: target.sha256,
  }
  const payload = await checkTransition(
    { ...installed, release, target },
    build,
    discovery,
    copy.key,
  )
  requireMatch(transitionId(original.installation, marker.id, payload) === id)
  return build
}

/** A device-local opt-in, not an installer or authorization for any download.
 * The marker is only meaningful alongside fresh signed and local evidence. */
export class BrewEnrollment {
  private readonly copy: Installation
  private readonly marker: string

  constructor(copy: Installation) {
    this.copy = { ...copy }
    this.marker = join(copy.profile, 'homebrew-enrollment.json')
  }

  private async evidence(afterExit: boolean) {
    const { home, profile, prefix, executable, version, pid } = this.copy
    requireMatch(
      process.platform === 'darwin' &&
        process.arch === 'arm64' &&
        process.getuid!() > 0 &&
        process.getuid!() === process.geteuid!() &&
        (await lstat('/dev/console')).uid === process.getuid!() &&
        isAbsolute(home) &&
        isAbsolute(prefix) &&
        profile === join(home, 'Library/Application Support', APP_NAME) &&
        executable === binaryPath(home) &&
        Number.isSafeInteger(pid) &&
        pid > 0 &&
        eligibleBrewVersion(version),
    )
    const bundle = bundlePath(home)
    const account = await directory(home)
    await directory(join(home, 'Library'))
    await directory(join(home, 'Library/Application Support'))
    const profileId = await directory(profile)
    await directory(join(home, 'Applications'))
    const destination = await directory(appDirectory(home))
    const app = await directory(bundle)
    const binary = await brewFile(executable, 256 * 1024 ** 2)
    requireMatch(binary.mode & 0o100n)
    const installed = await inspectInstalledBrewCopy(this.copy, afterExit ? undefined : pid)
    const { binding } = installed
    requireMatch(
      app === (await directory(bundle)) &&
        brewFileIdentity(binary) === brewFileIdentity(await lstat(executable, { bigint: true })) &&
        destination === (await directory(appDirectory(home))) &&
        profileId === (await directory(profile)),
    )
    const installation = createHash('sha256')
      .update(
        JSON.stringify([
          process.getuid!(),
          prefix,
          home,
          account,
          profileId,
          destination,
          app,
          brewFileIdentity(binary),
          binding,
        ]),
      )
      .digest('hex')
    const record = JSON.stringify({ schema: 1, version, installation }) + '\n'
    return { record, installed, installation }
  }

  private async inspect(afterExit = false) {
    const evidence = await this.evidence(afterExit)
    if (await absent(this.marker)) return { ...evidence, marker: null }
    const marker = await readBrewFile(this.marker, 512, true)
    requireMatch(marker.bytes.equals(Buffer.from(evidence.record)))
    return { ...evidence, marker: marker.id }
  }

  // Only the supervisor can commit a verified healthy installation (or the
  // verified restored pair). A forgotten or replaced opt-in is never recreated.
  async commitBinding(previous: string) {
    const { record } = await this.evidence(true)
    const marker = await readBrewFile(this.marker, 512, true)
    if (marker.bytes.equals(Buffer.from(record))) return // interrupted cleanup
    requireMatch(createHash('sha256').update(marker.bytes).digest('hex') === previous)
    const temporary = `${this.marker}.${randomUUID()}.tmp`
    await settingsFiles.writeExclusive(temporary, record)
    try {
      const current = await readBrewFile(this.marker, 512, true)
      requireMatch(current.id === marker.id && current.bytes.equals(marker.bytes))
      await settingsFiles.rename(temporary, this.marker)
    } catch (error) {
      await settingsFiles.remove(temporary)
      throw error
    }
  }

  async registered() {
    return (await this.inspect()).marker !== null
  }

  // Absence pauses discovery. Presence never authorizes an offer.
  needsRegistration() {
    return absent(this.marker)
  }

  // The check is read-only. Reconstruct the recipe from signed data; never
  // pull a Git remote or evaluate downloaded Ruby. Keep the tap inode stable
  // and publish the recipe last, only after a consented, verified transfer.
  async prepareRefresh(
    build: DesktopBuild,
    discovery: Discovery,
    pins: SupervisorPins,
    signal: AbortSignal,
    request: typeof fetch,
  ) {
    const { profile, key } = this.copy
    requireMatch(!(await this.needsRegistration()) && (await absent(brewLock(profile))))
    const { installation, marker, installed } = await this.inspect()
    const { release, tap } = installed
    requireMatch(marker && compareStableVersions(installed.target.version, build.version) <= 0)
    await checkBrewRevision(profile, discovery)
    const wire = await fetchBrewFeed(signal, request)
    const { target, identity, payload } = verifyBrewRefresh(
      wire,
      build,
      discovery,
      release,
      key,
      pins,
    )
    const copy = this.authorization(installation, marker, release, target, discovery, payload)
    const identities = join(tap, 'Identities')
    const upgrades = join(tap, 'Upgrades')
    const casks = join(tap, 'Casks')
    const directories = [tap, identities, upgrades, casks]
    const ids = await Promise.all(directories.map(privateDirectory))

    const check = async (cancel: AbortSignal) => {
      cancel.throwIfAborted()
      const current = await this.inspect()
      requireMatch(
        current.installation === installation &&
          current.marker === marker &&
          ((current.installed.recipeId === installed.recipeId &&
            current.installed.target.payload.equals(installed.target.payload)) ||
            current.installed.target.payload.equals(target.payload)),
      )
      await checkBrewRevision(profile, discovery)
      for (const [i, dir] of directories.entries())
        requireMatch((await privateDirectory(dir)) === ids[i])
      requireMatch(
        (await absent(brewLock(profile))) &&
          Date.now() >= discovery.issuedAt &&
          Date.now() < discovery.expiresAt,
      )
      cancel.throwIfAborted()
      return current.installed
    }
    await check(signal)

    const publish = async (cancel: AbortSignal) => {
      const current = await check(cancel)
      const recipe = join(casks, `${brewToken}.rb`)
      const lock = brewLock(profile)
      const nonce = randomUUID()
      await settingsFiles.writeExclusive(lock, nonce)
      const lockId = (await readBrewFile(lock, 128, true)).id
      const owned = async () => {
        const current = await readBrewFile(lock, 128, true)
        requireMatch(current.id === lockId && current.bytes.toString() === nonce)
      }
      try {
        await owned()
        cancel.throwIfAborted()
        await publishProof(join(identities, `${target.version}.signed`), identity)
        await publishProof(join(upgrades, `${discovery.digest}.json`), wire)
        if (!current.target.payload.equals(target.payload)) {
          const temp = join(tap, `.recipe-${nonce}`)
          await settingsFiles.writeExclusive(temp, target.cask)
          const tempId = (await readBrewFile(temp, 4096, true)).id
          try {
            const latest = await this.inspect()
            requireMatch(
              latest.installation === installation &&
                latest.marker === marker &&
                latest.installed.recipeId === current.recipeId &&
                latest.installed.target.payload.equals(current.target.payload),
            )
            await checkBrewRevision(profile, discovery)
            await owned()
            const staged = await readBrewFile(temp, 4096, true)
            const previous = await readBrewFile(recipe, 4096)
            requireMatch(
              staged.id === tempId &&
                staged.bytes.equals(Buffer.from(target.cask)) &&
                previous.id === current.recipeId &&
                previous.bytes.equals(Buffer.from(current.target.cask)) &&
                (await privateDirectory(casks)) === ids[3] &&
                Date.now() >= discovery.issuedAt &&
                Date.now() < discovery.expiresAt,
            )
            cancel.throwIfAborted()
            await rename(temp, recipe)
          } finally {
            if (!(await absent(temp)) && (await readBrewFile(temp, 4096, true)).id === tempId)
              await unlink(temp)
          }
        }
        requireMatch((await this.authorize(build, discovery)).id === copy.id)
      } finally {
        await owned()
        await unlink(lock)
      }
    }
    return { copy, check, publish }
  }

  /** Reconstruct the signed transition from trusted inputs at each boundary.
   * Never derive an instruction or destination from the receipt or the ZIP. */
  async authorize(build: DesktopBuild, discovery: Discovery) {
    return this.transition(build, discovery, false)
  }

  // Only for the offline owner after it observes exit. Reconstruct the
  // original binding from disk; never mint a fresh registration in this path.
  async checkAfterExit(build: DesktopBuild, discovery: Discovery, id: string) {
    const current = await this.transition(build, discovery, true)
    requireMatch(current.id === id)
  }

  private async transition(build: DesktopBuild, discovery: Discovery, afterExit: boolean) {
    requireMatch(!(await absent(this.marker)))
    const { installation, marker, installed } = await this.inspect(afterExit)
    requireMatch(marker)
    const { release, target } = installed
    const payload = await checkTransition(installed, build, discovery, this.copy.key)
    return this.authorization(installation, marker, release, target, discovery, payload)
  }

  private authorization(
    installation: string,
    marker: string,
    release: ReturnType<typeof verifyBrewIdentity>,
    target: ReturnType<typeof verifyBrewIdentity>,
    discovery: Discovery,
    payload: Buffer,
  ) {
    const { profile, prefix, home, pid } = this.copy
    const id = transitionId(installation, marker, payload)
    return {
      id,
      pid,
      profile,
      prefix,
      appDirectory: appDirectory(home),
      source: release.version,
      version: target.version,
      cdhash: target.cdhash,
      cask: target.cask,
      expiresAt: discovery.expiresAt,
    }
  }

  async review(confirm: (registered: boolean) => Promise<boolean>, current: () => boolean) {
    if (!current()) return
    requireMatch(await absent(brewLock(this.copy.profile)))
    const before = await this.inspect()
    if (!current() || !(await confirm(before.marker !== null)) || !current()) return
    const after = await this.inspect()
    // An earlier session may have a staged ZIP bound to this exact marker.
    if (before.marker)
      requireMatch(await absent(join(brewCache(this.copy.profile), 'downloads', 'pending.json')))
    requireMatch(
      (await absent(brewLock(this.copy.profile))) &&
        current() &&
        before.record === after.record &&
        before.installed.target.payload.equals(after.installed.target.payload) &&
        before.marker === after.marker,
    )
    if (before.marker) await settingsFiles.remove(this.marker)
    else await settingsFiles.writeExclusive(this.marker, before.record)
    return !before.marker
  }
}
