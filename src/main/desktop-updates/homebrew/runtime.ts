// Shared by Setup, its read-only preflight and the detached owner.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdir, realpath } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { APP_NAME } from '../../../shared/app-identity.ts'
import {
  brewCache,
  privateDirectory,
  readBrewFile,
  supervisorEnvironment,
  supervisorRoot,
} from './files.ts'
import { brewTap, brewToken } from './proof.ts'
import {
  brewCommit,
  brewRuntimePins,
  brewVersion,
  brewWrapperHash,
  offlineCurl,
  rubyExecutableHash,
  rubyVersion,
} from './runtime-pins.ts'

const run = promisify(execFile)
const item = `${brewTap}/${brewToken}`

function requireMatch(value: unknown): asserts value {
  if (!value) throw Error('Unsupported Homebrew supervisor environment.')
}

// Setup uses its reviewed adjacent inventory script. The owner embeds that
// same script in the separately pinned worker, never in the incoming editor.
type Inventory = (path: string, ...args: string[]) => string | Promise<string>

const gitEnvironment = {
  GIT_ALLOW_PROTOCOL: '',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_NO_LAZY_FETCH: '1',
  GIT_TERMINAL_PROMPT: '0',
}

// Bind both directories so replacing the parent and moving the original
// checkout into it cannot carry registration or a runtime check forward.
export async function privateBrewRoots(prefix: string) {
  const parent = await privateDirectory(dirname(prefix))
  const checkout = await privateDirectory(prefix)
  return `${parent}:${checkout}`
}

export async function verifyBrewRuntime(
  prefix: string,
  inventory: Inventory,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const roots = await privateBrewRoots(prefix)
  // This Homebrew version probes these tools even when PATH is system-only.
  // Neither is covered by the pinned checkout or the portable Ruby bottle.
  for (const tool of ['git', 'curl']) {
    await lstat(join(prefix, 'opt', tool, 'bin', tool)).then(
      () => requireMatch(false),
      (error) => requireMatch(error.code === 'ENOENT'),
    )
  }
  const tree = await inventory(prefix, '--runtime', rubyVersion)
  if (tree !== brewRuntimePins.inventory)
    throw Error('Unrecognized Homebrew or portable Ruby tree.')
  const vendor = join(prefix, 'Library/Homebrew/vendor/portable-ruby')
  const ruby = join(vendor, rubyVersion, 'bin/ruby')
  requireMatch((await realpath(join(vendor, 'current/bin/ruby'))) === ruby)
  for (const [file, hash] of [
    [join(prefix, 'bin/brew'), brewWrapperHash],
    [ruby, rubyExecutableHash],
  ]) {
    const { bytes } = await readBrewFile(file, 16 * 1024 ** 2)
    requireMatch(createHash('sha256').update(bytes).digest('hex') === hash)
  }
  // Two checkouts can have the same HEAD. Reject a redirected Git directory,
  // linked worktree or parent repository even when the code inventory matches.
  const metadata = join(prefix, '.git')
  requireMatch((await lstat(metadata)).isDirectory() && (await realpath(metadata)) === metadata)
  const { stdout } = await run(
    '/usr/bin/git',
    [
      '--no-optional-locks',
      '-C',
      prefix,
      'rev-parse',
      '--path-format=absolute',
      '--show-toplevel',
      '--absolute-git-dir',
      '--git-common-dir',
      'HEAD',
    ],
    {
      env: { ...supervisorEnvironment, ...gitEnvironment },
      signal,
      timeout: 5000,
      maxBuffer: 4096,
    },
  )
  requireMatch(stdout === [prefix, metadata, metadata, brewCommit, ''].join('\n'))
  requireMatch((await privateBrewRoots(prefix)) === roots)
}

export async function prepareBrew(
  home: string,
  prefix: string,
  cache: string,
  signal: AbortSignal,
  inventory: Inventory,
) {
  const { username } = userInfo()
  const profile = join(home, 'Library/Application Support', APP_NAME)
  const root = supervisorRoot(profile)
  const brew = join(prefix, 'bin/brew')
  requireMatch(cache === brewCache(profile))
  const tmp = join(root, 'tmp')
  const logs = join(root, 'logs')
  const xdg = join(root, 'xdg')
  for (const dir of [tmp, logs, xdg]) {
    await mkdir(dir, { mode: 0o700 }).catch((error) => {
      if (error.code !== 'EEXIST') throw error
    })
    await privateDirectory(dir)
  }
  const curlrc = join(root, 'offline.curlrc')
  const recheck = async () => {
    await verifyBrewRuntime(prefix, inventory, signal)
    // Never infer cask trust from installation or inherit shell settings.
    await privateDirectory(join(xdg, 'homebrew'))
    const trust = await readBrewFile(join(xdg, 'homebrew/trust.json'), 4096, true)
    requireMatch(
      JSON.stringify(JSON.parse(trust.bytes.toString())) ===
        JSON.stringify({ trustedcasks: [item] }),
    )
    for (const path of [
      '/etc/homebrew/brew.env',
      join(prefix, 'etc/homebrew/brew.env'),
      join(xdg, 'homebrew/brew.env'),
      join(home, '.homebrew/brew.env'),
    ]) {
      await lstat(path).then(
        () => requireMatch(false),
        (error) => requireMatch(error.code === 'ENOENT'),
      )
    }
    requireMatch((await readBrewFile(curlrc, 64, true)).bytes.equals(Buffer.from(offlineCurl)))
    signal.throwIfAborted()
  }
  await recheck()
  requireMatch(
    (
      await run('/usr/sbin/spctl', ['--status'], { env: supervisorEnvironment, timeout: 5000 })
    ).stdout.trim() === 'assessments enabled',
  )
  const env = {
    HOME: home,
    CFFIXED_USER_HOME: home,
    USER: username,
    LOGNAME: username,
    XDG_CONFIG_HOME: xdg,
    PATH: supervisorEnvironment.PATH,
    LC_ALL: 'en_US.UTF-8',
    TMPDIR: `${tmp}/`,
    HOMEBREW_TEMP: tmp,
    HOMEBREW_LOGS: logs,
    HOMEBREW_CACHE: cache,
    HOMEBREW_NO_AUTO_UPDATE: '1',
    HOMEBREW_NO_SUDO: '1',
    HOMEBREW_NO_INSTALL_CLEANUP: '1',
    HOMEBREW_NO_AUTOREMOVE: '1',
    HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK: '1',
    HOMEBREW_NO_ANALYTICS: '1',
    HOMEBREW_NO_ENV_HINTS: '1',
    HOMEBREW_NO_BOOTSNAP: '1',
    HOMEBREW_NO_GITHUB_API: '1',
    HOMEBREW_CURLRC: curlrc,
    HOMEBREW_CURL_RETRIES: '1',
    ...gitEnvironment,
    HTTPS_PROXY: 'http://127.0.0.1:1',
    https_proxy: 'http://127.0.0.1:1',
    http_proxy: 'http://127.0.0.1:1',
  }
  const options = { cwd: root, env, signal, timeout: 10_000, maxBuffer: 1024 * 1024 }
  // Homebrew must apply its own extraction sandbox. A second, different
  // Seatbelt profile prevents that. For this pinned curl-only recipe, reject
  // every transport protocol even on a cache miss. Never retry unrestricted.
  const invoke = (argv: readonly string[]) => {
    const child = run(brew, argv, options)
    child.child.stdin?.end()
    return child
  }
  for (const [option, value] of [
    ['--prefix', prefix],
    ['--repository', prefix],
    ['--cache', cache],
    ['--caskroom', join(prefix, 'Caskroom')],
  ]) {
    requireMatch((await invoke([option])).stdout.trim() === value)
  }
  // An archive of the same sources without its Git tag emits an
  // unversioned receipt. Reject it before the editor closes.
  requireMatch((await invoke(['--version'])).stdout.split('\n')[0] === `Homebrew ${brewVersion}`)
  return { env, recheck }
}
