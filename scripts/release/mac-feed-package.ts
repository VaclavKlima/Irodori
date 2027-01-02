// Stage a maintainer-only tool using source and optional public pilot inputs.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { readBrewFile, verifySupervisor } from '../../src/main/desktop-updates/homebrew/files.ts'
import { kitDigest, kitName, launcher, reviewLauncher } from './mac-feed-kit.ts'
import { readReleasePolicy } from './mac-release-policy.ts'

const [, , destination, mode, trust, supervisor] = process.argv
const practice = mode === '--practice'
const pilot = mode === '--pilot'
assert(
  process.platform === 'darwin' &&
    process.arch === 'arm64' &&
    destination &&
    (pilot
      ? trust && supervisor && process.argv.length === 6
      : process.argv.length === (practice ? 4 : 3)),
  'Usage on Apple Silicon: node scripts/release/mac-feed-package.ts NEW_DIRECTORY [--practice | --pilot PUBLIC_TRUST REVIEWED_SUPERVISOR]',
)
process.umask(0o077)
// Compile the independently built supervisor into the review policy. A
// request directory, installer or update feed cannot enable the pilot.
async function pilotPolicy() {
  const record = await readReleasePolicy(resolve(trust))
  const directory = resolve(supervisor)
  const pins = JSON.parse(
    (await readBrewFile(join(directory, 'pins.json'), 1024, true)).bytes.toString(),
  )
  assert.deepEqual(Object.keys(pins).sort(), ['hashes', 'key'])
  assert.equal(pins.key, record.trust.enrollment)
  await verifySupervisor(directory, pins.hashes)
  return { policy: record.policy, hashes: pins.hashes }
}
const reviewed = pilot ? await pilotPolicy() : null
const root = resolve(destination)
const folder = practice ? 'Irodori Signer Practice' : kitName
const entry = practice ? 'practice.mjs' : 'signer.mjs'
const kit = join(root, folder)
await mkdir(root)
await mkdir(kit)
for (const name of ['LICENSE', 'NOTICE']) await copyFile(name, join(kit, name))
await copyFile('node_modules/node-darwin-arm64/LICENSE', join(kit, 'Node-LICENSE'))
for (const name of ['LICENSE', 'NOTICE', 'Node-LICENSE']) await chmod(join(kit, name), 0o600)
await copyFile('node_modules/node-darwin-arm64/bin/node', join(kit, 'node'))
await build({
  entryPoints: [
    practice
      ? 'scripts/release/rehearsal/mac-feed-practice.ts'
      : 'scripts/release/mac-feed-entry.ts',
  ],
  outfile: join(kit, entry),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  define: {
    __IRODORI_BREW_TRIAL__: 'false',
    __IRODORI_FEED_PRACTICE__: JSON.stringify(practice),
    __IRODORI_FEED_PILOT__: JSON.stringify(reviewed),
  },
})
execFileSync(
  '/usr/bin/xcrun',
  [
    'swiftc',
    '-swift-version',
    '5',
    '-O',
    ...(practice ? ['-D', 'FEED_PRACTICE'] : []),
    '-target',
    'arm64-apple-macosx26.0',
    '-module-cache-path',
    join(root, 'module-cache'),
    'scripts/release/mac-feed-review.swift',
    '-o',
    join(kit, 'review'),
  ],
  { stdio: 'inherit' },
)
for (const name of ['node', 'review']) {
  await chmod(join(kit, name), 0o700)
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', join(kit, name)])
}
await chmod(join(kit, entry), 0o600)
for (const name of practice ? ['Practice.command'] : [launcher, reviewLauncher]) {
  await writeFile(
    join(kit, name),
    `#!/bin/sh
set -eu
test "$#" -eq 0
if ! test -t 0 || ! test -t 1 || ! test -t 2 || test -n "\${CI-}\${DELTA_SCRATCH_DIR-}\${NODE_OPTIONS-}"; then
  echo "Use an interactive Terminal on the signing Mac." >&2
  exit 1
fi
cd "$HOME/${folder}"
exec /usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin LC_ALL=C ./node "$PWD/${entry}"${name === reviewLauncher ? ' review-selected' : ''}
`,
    { flag: 'wx', mode: 0o700 },
  )
}
if (practice) console.log(`Offline practice only: ${kit}`)
else console.log(`Private signer kit: ${kit}\nKit SHA-256: ${await kitDigest(kit)}`)
