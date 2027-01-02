// Build a standalone, offline first-install app from a reviewed private stage.
// The recipient needs neither a checkout nor a Node installation.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { chmod, copyFile, mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'
import { DESKTOP_ID } from '../../src/shared/desktop-identity.ts'
import { brewFile } from '../../src/main/desktop-updates/homebrew/files.ts'
import { brewTrial } from '../../src/main/desktop-updates/homebrew/layout.ts'
import { supervisorFiles } from '../../src/main/desktop-updates/homebrew/proof.ts'
import { maxBrewArchiveBytes } from '../../src/main/desktop-updates/homebrew/download.ts'
import { setupArchiveName, setupPayload } from '../../src/main/desktop-updates/setup/proof.ts'
import { brewFeedName } from '../../src/main/desktop-updates/discovery/source.ts'
import { pageFiles } from './desktop-pages.ts'
import { proofName, review } from './mac-brew-review.ts'
import { setupCatalog } from './mac-brew-setup.ts'
import { buildRuntimeMedia, inspectRuntimeMedia } from './mac-brew-runtime-media.ts'

const [policy, source, version, stage, expected, output] = process.argv.slice(2)
assert(
  output && process.argv.length === 8 && process.platform === 'darwin' && process.arch === 'arm64',
  'Usage: node scripts/release/mac-brew-setup-package.ts TRUST INPUT VERSION STAGED REVIEW_SHA256 NEW_DIRECTORY',
)
process.umask(0o077)
const trust = resolve(policy)
const input = resolve(source)
const staged = resolve(stage)
const release = await review(trust, input, version, staged)
assert.equal(createHash('sha256').update(release.payload).digest('hex'), expected)
const os = execFileSync('/usr/bin/sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim()
const root = resolve(output)
const app = join(root, 'Irodori Setup.app')
const contents = join(app, 'Contents')
const resources = join(contents, 'Resources')
const media = join(resources, 'media')
const distribution = join(media, 'distribution')
const copy = async (file: string, dest: string) => {
  await mkdir(dirname(dest), { recursive: true, mode: 0o700 })
  await copyFile(file, dest, constants.COPYFILE_EXCL)
}
await mkdir(root, { mode: 0o700 })
await mkdir(join(contents, 'MacOS'), { recursive: true })
await copy(release.archive, join(media, basename(release.archive)))
const runtime = join(media, 'runtime')
const packDigest = await buildRuntimeMedia(runtime, join(input, 'ruby.tar.gz'))
const catalog = await setupCatalog(input, await inspectRuntimeMedia(runtime, packDigest), os)
await writeFile(join(media, catalog.name), catalog.data, { flag: 'wx' })
for (const name of ['desktop.json', 'enrollment.der', 'pins.json'])
  await copy(join(trust, name), join(media, 'trust', name))
// Never recursively copy a release directory, Git checkout or trust store.
for (const name of [
  ...Object.keys(pageFiles).map((name) => `pages/${name}`),
  'pages/updates/desktop-v1.signed',
  `pages/updates/${brewFeedName}`,
  'homebrew-irodori/.gitattributes',
  ...[...release.files.keys()].map((name) => `homebrew-irodori/${name}`),
  `first-install/${proofName}`,
  ...[...supervisorFiles, 'offline.curlrc', 'owner.lock'].map(
    (name) => `first-install/supervisor/${name}`,
  ),
])
  await copy(join(staged, name), join(distribution, name))
const checked = await review(join(media, 'trust'), media, version, distribution)
assert(checked.payload.equals(release.payload), 'Setup media changed.')

const tools = resolve('scripts/release')
for (const name of ['LICENSE', 'NOTICE']) await copy(name, join(resources, name))
await copy('assets/app/icons/generated/irodori.icns', join(resources, 'irodori.icns'))
await copy('assets/app/icons/manifest.json', join(resources, 'Little-Jizo-provenance.json'))
await copy('node_modules/node-darwin-arm64/LICENSE', join(resources, 'Node-LICENSE'))
await copy('node_modules/node-darwin-arm64/bin/node', join(resources, 'node'))
await chmod(join(resources, 'node'), 0o700)
await copy(join(tools, 'mac-brew-inventory.py'), join(resources, 'mac-brew-inventory.py'))
await build({
  entryPoints: [join(tools, 'mac-brew-setup-entry.ts')],
  outfile: join(resources, 'setup.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  define: {
    __IRODORI_BREW_TRIAL__: JSON.stringify(brewTrial),
    __IRODORI_SETUP_VERSION__: JSON.stringify(version),
    __IRODORI_SETUP_DIGEST__: JSON.stringify(expected),
    __IRODORI_SETUP_PACK_DIGEST__: JSON.stringify(packDigest),
  },
})
const run = (tool: string, ...args: string[]) =>
  execFileSync(tool, args, { stdio: ['ignore', 'inherit', 'inherit'] })
const info = join(contents, 'Info.plist')
await writeFile(
  info,
  JSON.stringify({
    CFBundleIdentifier: `${DESKTOP_ID}.${brewTrial ? 'TrialSetup' : 'PrivateSetup'}`,
    CFBundleName: 'Irodori Setup',
    CFBundleExecutable: 'Irodori Setup',
    CFBundlePackageType: 'APPL',
    CFBundleVersion: version,
    CFBundleShortVersionString: version,
    CFBundleIconFile: 'irodori.icns',
    LSMinimumSystemVersion: '26.0',
  }),
  { flag: 'wx' },
)
run('/usr/bin/plutil', '-convert', 'xml1', info)
run(
  '/usr/bin/xcrun',
  'swiftc',
  '-swift-version',
  '5',
  '-O',
  '-target',
  'arm64-apple-macosx26.0',
  '-module-cache-path',
  join(root, 'module-cache'),
  join(tools, 'mac-brew-setup.swift'),
  '-o',
  join(contents, 'MacOS/Irodori Setup'),
)
run('/usr/bin/codesign', '--verify', '--strict', join(resources, 'node'))
run('/usr/bin/codesign', '--force', '--sign', '-', '--timestamp=none', app)
const archive = join(root, setupArchiveName(version))
run(
  '/usr/bin/ditto',
  '--norsrc',
  '--noextattr',
  '--noacl',
  '-c',
  '-k',
  '--keepParent',
  app,
  archive,
)
const before = await brewFile(archive, maxBrewArchiveBytes)
const unpacked = join(root, 'unpacked')
run('/usr/bin/ditto', '-x', '-k', archive, unpacked)
const extracted = join(unpacked, basename(app))
run('/usr/bin/codesign', '--verify', '--deep', '--strict', extracted)
const recipient = join(extracted, 'Contents/Resources/media')
const final = await review(
  join(recipient, 'trust'),
  recipient,
  version,
  join(recipient, 'distribution'),
)
assert(final.payload.equals(release.payload), 'Re-extracted setup media changed.')
const extractedKey = await inspectRuntimeMedia(join(recipient, 'runtime'), packDigest)
const extractedCatalog = await setupCatalog(recipient, extractedKey, os)
assert(extractedCatalog.data.equals(catalog.data), 'Re-extracted setup catalog changed.')
const hash = createHash('sha256')
for await (const chunk of createReadStream(archive, { end: Number(before.size) }))
  hash.update(chunk)
const after = await brewFile(archive, maxBrewArchiveBytes)
assert(before.dev === after.dev && before.ino === after.ino && before.ctimeNs === after.ctimeNs)
const sha256 = hash.digest('hex')
console.log(`Private setup only. Do not publish or launch. SHA-256: ${sha256}  ${archive}`)
if (!brewTrial) {
  const payload = setupPayload({
    version,
    macOS: os.split('.')[0],
    review: expected,
    revision: final.feed.revision,
    issuedAt: Math.max(final.feed.issuedAt, catalog.generatedAt),
    expiresAt: Math.min(final.feed.expiresAt, catalog.expiresAt),
    size: Number(after.size),
    sha256,
  })
  await writeFile(`${archive}.review`, payload, { flag: 'wx' })
  console.log(`Setup review SHA-256: ${createHash('sha256').update(payload).digest('hex')}`)
}
