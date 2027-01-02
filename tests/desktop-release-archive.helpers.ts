// Tiny, non-launchable fixtures for both the signer tests and the disconnected
// Finder practice kit. Never extract or execute an application in this helper.
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import {
  desktopAsset,
  highlightsFile,
  type DesktopTarget,
  type QualifiedArchive,
} from '../src/main/desktop-updates/discovery/releases.ts'
import { DESKTOP_ID } from '../src/shared/desktop-identity.ts'

export const fixtureMac = { platform: 'darwin', requirements: { minimumMacOS: '26.0' } } as const

export function fixtureArchive(
  root: string,
  version: string,
  notes: string,
  target: DesktopTarget,
  label = version,
  pilot?: { readme: string; admission: object; entry: string; bridge?: boolean },
): QualifiedArchive {
  const mac = target.platform === 'darwin'
  const name = basename(desktopAsset(version, target.platform).url)
  const base = mac ? 'Irodori.app' : 'Irodori-linux-x64'
  const stage = mkdtempSync(join(root, 'staging-'))
  const path = join(stage, base, mac ? 'Contents/Resources/app' : 'resources/app')
  mkdirSync(path, { recursive: true })
  if (mac) {
    const plist = join(stage, base, 'Contents/Info.plist')
    writeFileSync(
      plist,
      JSON.stringify({
        CFBundleIdentifier: DESKTOP_ID,
        CFBundleExecutable: 'Irodori',
        CFBundleVersion: version,
        CFBundleShortVersionString: version,
        LSMinimumSystemVersion: target.requirements.minimumMacOS,
      }),
    )
    execFileSync('/usr/bin/plutil', ['-convert', 'binary1', plist])
    const main = join(path, 'out/main')
    mkdirSync(main, { recursive: true })
    const entry = 'throw Error("do not run")' + (pilot ? '\n// ' + pilot.entry : '')
    writeFileSync(join(main, 'index.js'), entry)
    if (pilot) {
      writeFileSync(join(path, '..', 'READ-ME-FIRST.md'), pilot.readme)
      writeFileSync(join(main, 'homebrew-admission.json'), JSON.stringify(pilot.admission))
      if (pilot.bridge) writeFileSync(join(main, 'setup-bridge.json'), '{}')
    }
  }
  writeFileSync(join(path, highlightsFile), notes)
  writeFileSync(
    join(path, 'package.json'),
    JSON.stringify({ name: 'irodori', main: 'out/main/index.js', version: label }),
  )
  const contents = execFileSync(
    '/usr/bin/tar',
    ['--format', mac ? 'zip' : 'ustar', '-cf', '-', base],
    { cwd: stage },
  )
  const bytes = mac ? contents : zstdCompressSync(contents)
  writeFileSync(join(root, name), bytes, { flag: 'wx', mode: 0o600 })
  return { ...target, version, sha256: hash('sha256', bytes), upgradeFrom: '0.3.0' }
}
