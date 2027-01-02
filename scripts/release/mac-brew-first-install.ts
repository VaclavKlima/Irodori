// Read-only operator check. The account and prefix are fixed by brewLayout,
// never by the feed, a renderer, shell configuration or a path argument.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstat, realpath, statfs } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { skyModelCredit } from '../../src/shared/sky-model-license.ts'
import { APP_NAME } from '../../src/shared/app-identity.ts'
import {
  compareStableVersions,
  desktopChanges,
  type DesktopBuild,
  type DesktopFeed,
} from '../../src/main/desktop-updates/discovery/releases.ts'
import { brewLayout, managedBrewPrefix } from '../../src/main/desktop-updates/homebrew/layout.ts'
import {
  brewApp,
  brewAppDirectory,
  brewTap,
  brewToken,
  tapDirectory,
} from '../../src/main/desktop-updates/homebrew/proof.ts'
import { brewVersion, rubyVersion } from '../../src/main/desktop-updates/homebrew/runtime-pins.ts'
import {
  selectDesktopUpdate,
  supportsMacOS,
} from '../../src/main/desktop-updates/discovery/runtime.ts'
import { DesktopUpdateStore } from '../../src/main/desktop-updates/store.ts'

async function exists(path: string) {
  return lstat(path).then(
    () => true,
    (error) => {
      if (error.code !== 'ENOENT') throw error
      return false
    },
  )
}

const system = (tool: string, ...args: string[]) =>
  execFileSync(tool, args, {
    encoding: 'utf8',
    timeout: 5000,
    env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
  }).trim()

// Separate from host probes so refusal paths can be exercised on disposable
// files. A dangling symlink is occupied, not permission to repair a location.
export async function inspectFirstInstall(
  home: string,
  productVersion: string,
  feed: DesktopFeed,
  build: DesktopBuild,
  digest: string,
  current: string,
) {
  assert(
    build.platform === 'darwin' && supportsMacOS(productVersion, build.requirements.minimumMacOS),
  )
  const apps = join(home, 'Applications')
  const profile = join(home, 'Library/Application Support', APP_NAME)
  const prefix = managedBrewPrefix(home)
  const tap = join(prefix, tapDirectory)
  const destination = join(apps, brewAppDirectory)
  const volume = (await lstat(home)).dev
  for (const dir of [home, join(home, 'Library'), dirname(profile), apps, profile]) {
    if ([apps, profile].includes(dir) && !(await exists(dir))) continue
    const stat = await lstat(dir)
    assert(
      stat.isDirectory() &&
        (await realpath(dir)) === dir &&
        stat.uid === process.getuid!() &&
        stat.dev === volume &&
        (stat.mode & 0o700) === 0o700 &&
        !(stat.mode & 0o022),
      `Unsupported installation directory: ${dir}`,
    )
  }
  for (const path of [
    destination,
    // The entire parent is reserved exclusively by this install. Never
    // adopt an existing runtime, even an empty directory or dangling link.
    dirname(prefix),
    join(home, '.homebrew/brew.env'),
    ...[
      'SingletonLock',
      'homebrew-enrollment.json',
      'homebrew-supervisor',
      'homebrew-install.lock',
      'homebrew-cache',
    ].map((name) => join(profile, name)),
  ])
    assert(!(await exists(path)), `Occupied or conflicting path: ${path}`)

  const state = new DesktopUpdateStore(profile)
  await state.open()
  const { lastLaunch, trusted } = state.current
  assert(
    !trusted ||
      trusted.revision < feed.revision ||
      (trusted.revision === feed.revision && trusted.digest === digest),
    'Stale or changed revision.',
  )
  const manual = join(apps, brewApp)
  let changes: ReturnType<typeof desktopChanges> = []
  if (current === 'new') {
    assert(
      !(await exists(profile)) && !(await exists(manual)),
      'Review the existing installation first.',
    )
  } else {
    assert(
      !lastLaunch || compareStableVersions(lastLaunch, current) <= 0,
      'Newer profile already used.',
    )
    // A newer manual app may have been copied but never opened. Check both
    // versions and retain warnings from the oldest known data writer.
    for (const from of new Set([current, lastLaunch ?? current])) {
      const selected = selectDesktopUpdate(
        feed,
        from,
        { platform: 'darwin', arch: 'arm64', productVersion },
        'manual',
      )
      assert(
        selected === build,
        'No supported forward transition from this manual copy or profile.',
      )
    }
    changes = desktopChanges(feed.history, lastLaunch ?? current, build.version)
    if (await exists(manual)) {
      assert.equal(await realpath(manual), manual)
      const info = join(manual, 'Contents/Info.plist')
      assert.equal(await realpath(info), info)
      assert.equal(
        system('/usr/bin/plutil', '-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', info),
        current,
        'Manual copy does not match the reviewed version.',
      )
    }
  }
  assert(Date.now() >= feed.issuedAt && Date.now() < feed.expiresAt, 'Stale first-install review.')
  return {
    current,
    lastLaunch,
    version: build.version,
    productVersion,
    notice: skyModelCredit,
    changes,
    release: build.releaseUrl,
    cask: `${brewTap}/${brewToken}`,
    runtime: { prefix, brewVersion, rubyVersion },
    tap,
    destination: join(destination, brewApp),
    supervisor: join(profile, 'homebrew-supervisor'),
  }
}

export async function firstInstallPreflight(
  feed: DesktopFeed,
  build: DesktopBuild,
  digest: string,
  current: string,
  { home, prefix } = brewLayout(),
) {
  assert(
    process.platform === 'darwin' &&
      process.arch === 'arm64' &&
      process.getuid!() > 0 &&
      process.getuid!() === process.geteuid!() &&
      (await lstat('/dev/console')).uid === process.getuid!(),
  )
  assert.equal(system('/usr/sbin/spctl', '--status'), 'assessments enabled')
  assert(!(await exists('/etc/homebrew/brew.env')))
  assert.equal(prefix, managedBrewPrefix(home))
  const space = await statfs(home)
  assert(space.bavail * space.bsize >= build.size + 6 * 1024 ** 3, 'Insufficient space.')
  return inspectFirstInstall(
    home,
    system('/usr/bin/sw_vers', '-productVersion'),
    feed,
    build,
    digest,
    current,
  )
}

// Probe the selected developer tools before running any of the command
// line shims. A missing SDK must not leave a partially installed runtime.
export function requireSetupTools() {
  try {
    assert(system('/usr/bin/xcode-select', '-p'))
    for (const tool of ['git', 'python3']) assert(system('/usr/bin/xcrun', '--find', tool))
    assert(system('/usr/bin/xcrun', '--sdk', 'macosx', '--show-sdk-path'))
  } catch {
    throw Error(
      'Apple Command Line Tools with the macOS SDK are required. Install them and reopen Setup.',
    )
  }
}

export async function existingVersion(home: string) {
  const manual = join(home, 'Applications', brewApp)
  if (await exists(manual)) {
    const info = join(manual, 'Contents/Info.plist')
    assert.equal(await realpath(info), info)
    return system(
      '/usr/bin/plutil',
      '-extract',
      'CFBundleShortVersionString',
      'raw',
      '-o',
      '-',
      info,
    )
  }
  const profile = join(home, 'Library/Application Support', APP_NAME)
  if (!(await exists(profile))) return 'new'
  assert.equal(await realpath(profile), profile)
  const state = new DesktopUpdateStore(profile)
  await state.open()
  assert(state.current.lastLaunch, 'Cannot identify the previous version of this profile.')
  return state.current.lastLaunch
}
