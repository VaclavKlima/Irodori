import { build as bundle } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { chmodSync, constants, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { supervisorRoot, type SupervisorPins } from '../src/main/desktop-updates/homebrew/channel'
import { dir, type BrewFixture } from './desktop-update-brew.helpers'

export async function buildSupervisor(worker: string) {
  const tools = resolve(process.env.IRODORI_VERIFICATION_DIR!, worker)
  execFileSync('cargo', [
    'build',
    '--quiet',
    '--locked',
    '--offline',
    '--features',
    'mac-supervisor',
    '--manifest-path',
    'native/irodori-update-helper/Cargo.toml',
    '--target-dir',
    tools,
    '--bin',
    'irodori-brew',
    '--example',
    'brew-rehearsal',
  ])
  await bundle({
    entryPoints: [`tests/${worker}.worker.ts`],
    platform: 'node',
    bundle: true,
    define: {
      __IRODORI_INVENTORY__: JSON.stringify(
        readFileSync('scripts/release/mac-brew-inventory.py', 'utf8'),
      ),
    },
    format: 'esm',
    outfile: join(tools, 'owner.mjs'),
  })
  return tools
}

export function stageSupervisor(f: BrewFixture, tools: string) {
  const kit = supervisorRoot(f.profile)
  dir(kit)
  dir(join(f.copy.prefix, 'var/homebrew/locks'))
  writeFileSync(join(kit, 'owner.lock'), '', { mode: 0o600 })
  const pins = {} as SupervisorPins
  for (const [file, src] of [
    ['node', 'node_modules/node-darwin-arm64/bin/node'],
    ['owner.mjs', join(tools, 'owner.mjs')],
    ['irodori-brew', join(tools, 'debug/examples/brew-rehearsal')],
  ] as const) {
    const path = join(kit, file)
    copyFileSync(src, path, constants.COPYFILE_FICLONE)
    chmodSync(path, file === 'owner.mjs' ? 0o600 : 0o700)
    pins[file] = hash('sha256', readFileSync(path))
  }
  return { kit, pins }
}
