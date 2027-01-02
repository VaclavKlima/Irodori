// Reproduce candidate measurements from tagged objects and a verified bottle.
// This tool never runs Homebrew or Ruby, or writes an installation policy.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  readBrewFile,
  supervisorEnvironment,
} from '../../../src/main/desktop-updates/homebrew/files.ts'
import { brewRuntimePins } from '../../../src/main/desktop-updates/homebrew/runtime-pins.ts'
import { inventory } from '../mac-brew-review.ts'

import { candidate } from './mac-brew-trial-inputs.ts'

const git = (...args: string[]) =>
  execFileSync('/usr/bin/git', ['--no-replace-objects', '-C', '/opt/homebrew', ...args], {
    env: {
      ...supervisorEnvironment,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_NO_LAZY_FETCH: '1',
      GIT_ALLOW_PROTOCOL: '',
    },
    maxBuffer: 64 * 1024 ** 2,
    timeout: 30_000,
  })

const [path, ...extra] = process.argv.slice(2)
assert(
  path && !extra.length,
  'Usage: node scripts/release/rehearsal/mac-brew-runtime.ts RUBY_BOTTLE',
)
assert(process.platform === 'darwin' && process.arch === 'arm64' && process.getuid!() > 0)
process.umask(0o077)
const { rubyVersion, rubyDigest } = brewRuntimePins
const { bytes } = await readBrewFile(resolve(path), 32 * 1024 ** 2)
assert.equal(hash('sha256', bytes), rubyDigest, 'Unexpected portable Ruby bottle.')

for (const { brewVersion, brewCommit, inventory: expected } of [brewRuntimePins, candidate]) {
  assert.equal(git('rev-parse', `refs/tags/${brewVersion}^{commit}`).toString().trim(), brewCommit)
  const prefix = await mkdtemp(join(await realpath(tmpdir()), 'irodori-brew-inventory-'))
  try {
    const extract = (destination: string, input: Buffer) =>
      execFileSync('/usr/bin/tar', ['--no-mac-metadata', '-xf', '-', '-C', destination], {
        env: supervisorEnvironment,
        input,
        timeout: 30_000,
      })
    extract(prefix, git('archive', brewCommit, '--', 'bin/brew', 'Library/Homebrew'))
    const vendor = join(prefix, 'Library/Homebrew/vendor')
    const metadata = async (name: string) =>
      (await readBrewFile(join(vendor, name))).bytes.toString()
    assert.equal((await metadata('portable-ruby-version')).trim(), rubyVersion)
    assert(
      (await metadata('portable-ruby-arm64-darwin')).split('\n').includes(`ruby_SHA=${rubyDigest}`),
    )
    extract(vendor, bytes)
    await symlink(rubyVersion, join(vendor, 'portable-ruby/current'))
    const start = performance.now()
    const measured = inventory(prefix, '--runtime', rubyVersion)
    assert.equal(measured, expected)
    console.log(
      `Homebrew ${brewVersion}, Ruby ${rubyVersion}: ${measured} (${Math.round(performance.now() - start)} ms)`,
    )
  } finally {
    await rm(prefix, { recursive: true, force: true })
  }
}
