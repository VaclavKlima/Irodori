import { expect } from '@playwright/test'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { once } from 'node:events'
import { chmodSync, copyFileSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrewEnrollment } from '../src/main/desktop-updates/homebrew/enrollment'
import { brewFeed } from '../src/main/desktop-updates/homebrew/feed'
import {
  brewIdentity,
  brewUpgradePayload,
  type SupervisorPins,
} from '../src/main/desktop-updates/homebrew/proof'
import { brewRuntimePins } from '../src/main/desktop-updates/homebrew/runtime-pins'
import type { DesktopBuild } from '../src/main/desktop-updates/discovery/releases'
import type { Discovery } from '../src/main/desktop-updates/install'
import { config } from './desktop-updates.helpers'

export const version = '1.2.3'
export const archive = 'ab'.repeat(32)
export const { privateKey, publicKey } = generateKeyPairSync('ed25519')
export const der = publicKey.export({ type: 'spki', format: 'der' })
export const key = der.toString('base64')
export const seal = (bytes: Buffer) => Buffer.concat([sign(null, bytes, privateKey), bytes])
export const dir = (path: string) => mkdirSync(path, { mode: 0o700, recursive: true })

export const fixturePins = {
  node: 'ab'.repeat(32),
  'owner.mjs': 'cd'.repeat(32),
  'irodori-brew': 'ef'.repeat(32),
}

export function signedRefresh(
  f: BrewFixture,
  discovery: Discovery,
  build: DesktopBuild,
  to: ReturnType<typeof brewIdentity>,
  hashes: SupervisorPins = fixturePins,
  inventory = `9:${build.sha256}`,
) {
  const { version: next, url, sha256, size } = build
  const data = brewUpgradePayload(discovery, build, f.source, to, Date.now())
  const files = new Map([
    [`Identities/${next}.signed`, seal(to.payload)],
    ['Casks/irodori.rb', Buffer.from(to.cask)],
    [`Upgrades/${version}-${next}.sig`, sign(null, data, privateKey)],
  ])
  const { revision, issuedAt, expiresAt, digest } = discovery
  const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
  const proof = seal(
    Buffer.from(
      JSON.stringify({
        schema: 'irodori-brew-first-install-v1',
        tap: 'irodoriapp/irodori',
        version: next,
        discovery: { revision, issuedAt, expiresAt, digest },
        config,
        url,
        sha256,
        size,
        cdhash: to.cdhash,
        inventory,
        supervisor: { key, hashes },
        runtime: brewRuntimePins,
        files: Object.fromEntries([...files].map(([name, data]) => [name, sha(data)])),
      }),
    ),
  )
  return brewFeed(proof, next, files)
}

// Use a disposable, ad-hoc signed non-GUI process. No Homebrew command,
// installed editor, LaunchServices, profile, or connection to a feed is needed.
export type BrewFixture = ReturnType<typeof setup>
export async function withBrewCopy(
  root: string,
  run: (f: BrewFixture) => Promise<void>,
  runtime: 'stub' | 'provisioned' = 'stub',
) {
  const f = setup(root, runtime)
  const closed = once(f.child, 'close')
  try {
    await once(f.child, 'spawn')
    await run(f)
  } finally {
    if (!f.child.stdin.writableEnded) f.child.stdin.end()
    await closed
  }
}

export function signedBundle(bundle: string, version: string, binary = '/bin/cat') {
  const executable = join(bundle, 'Contents/MacOS/Irodori')
  dir(join(bundle, 'Contents/MacOS'))
  dir(join(bundle, 'Contents/Resources'))
  writeFileSync(
    join(bundle, 'Contents/Info.plist'),
    JSON.stringify({
      CFBundleExecutable: 'Irodori',
      CFBundleIdentifier: 'io.github.vaclavklima.Irodori',
      CFBundlePackageType: 'APPL',
      CFBundleVersion: version,
      CFBundleShortVersionString: version,
      LSMinimumSystemVersion: '26.0',
    }),
  )
  execFileSync('/usr/bin/plutil', ['-convert', 'xml1', join(bundle, 'Contents/Info.plist')])
  copyFileSync(binary, executable)
  chmodSync(executable, 0o755)
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--timestamp=none', bundle], {
    stdio: 'pipe',
  })
  const display = spawnSync('/usr/bin/codesign', ['-d', '--verbose=3', '--arch', 'arm64', bundle], {
    encoding: 'utf8',
  })
  expect(display.status, display.stderr).toBe(0)
  return /^CDHash=([a-f0-9]{40})$/m.exec(display.stderr)![1]
}

function setup(root: string, runtime: 'stub' | 'provisioned') {
  const home = join(root, 'home')
  const prefix = join(root, 'prefix')
  const profile = join(home, 'Library/Application Support/Irodori')
  const apps = join(home, 'Applications/Irodori (Homebrew)')
  const bundle = join(apps, 'Irodori.app')
  const executable = join(bundle, 'Contents/MacOS/Irodori')
  const marker = join(profile, 'homebrew-enrollment.json')
  const room = join(prefix, 'Caskroom/irodori')
  const link = join(room, version, 'Irodori.app')
  const meta = join(room, '.metadata')
  const saved = join(meta, version, '20261220010101.000/Casks')
  const receipt = join(meta, 'INSTALL_RECEIPT.json')
  const settings = join(meta, 'config.json')
  const tap = join(prefix, 'Library/Taps/irodoriapp/homebrew-irodori')
  const recipe = join(tap, 'Casks/irodori.rb')
  const identities = join(tap, 'Identities')
  const pins = join(prefix, 'var/homebrew/pinned_casks')
  for (const path of [
    profile,
    join(prefix, 'bin'),
    join(room, version),
    saved,
    join(tap, 'Casks'),
    identities,
    pins,
  ])
    dir(path)
  if (runtime === 'stub')
    writeFileSync(join(prefix, 'bin/brew'), 'must not run', { mode: 0o700, flag: 'wx' })
  const cdhash = signedBundle(bundle, version)
  function publish(v: string, hash = cdhash, digest = archive) {
    const identity = brewIdentity(v, digest, hash)
    writeFileSync(recipe, identity.cask)
    writeFileSync(join(identities, `${v}.signed`), seal(identity.payload), { mode: 0o600 })
    return identity
  }
  const source = publish(version)
  symlinkSync(bundle, link)
  // Homebrew 7.0.18 Cask::Tab and Cask::Config, simple app-only artifact.
  const tab = {
    homebrew_version: '7.0.18',
    loaded_from_api: false,
    loaded_from_internal_api: false,
    installed_on_request: true,
    arch: 'arm64',
    uninstall_flight_blocks: false,
    runtime_dependencies: {},
    uninstall_artifacts: [{ app: ['Irodori.app'] }],
    source: { tap: 'irodoriapp/irodori', path: recipe, tap_git_head: 'a1'.repeat(20), version },
  }
  writeFileSync(receipt, JSON.stringify(tab))
  writeFileSync(settings, JSON.stringify({ explicit: { appdir: apps } }))
  writeFileSync(join(saved, 'irodori.json'), '{}')
  const child = spawn(executable, [], {
    stdio: ['pipe', 'ignore', 'ignore'],
    timeout: runtime === 'stub' ? 30_000 : 120_000,
  })
  const copy = { home, prefix, profile, executable, version, pid: child.pid!, key }
  const registration = new BrewEnrollment(copy)
  return {
    registration,
    copy,
    child,
    bundle,
    profile,
    marker,
    receipt,
    tab,
    room,
    link,
    saved,
    settings,
    recipe,
    pins,
    publish,
    source,
    tap,
  }
}
