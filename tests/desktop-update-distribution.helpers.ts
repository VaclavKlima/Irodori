// Real offline publisher with disposable identities and a non-GUI app.
import { execFileSync } from 'node:child_process'
import { createHash, type KeyObject } from 'node:crypto'
import { chmodSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { desktopHistory } from '../scripts/release/desktop-highlights'
import { brewIdentity, supervisorFiles } from '../src/main/desktop-updates/homebrew/proof'
import { skyModelCredit } from '../src/shared/sky-model-license'
import { der, dir, key, privateKey, seal, signedBundle } from './desktop-update-brew.helpers'
import { build, config, feed, signed } from './desktop-updates.helpers'

export const version = '1.2.4'
export const prior = '1.2.3'
export const target = build(version, { platform: 'darwin', requirements: { minimumMacOS: '26.0' } })
const changelog = `## ${version} — Test update\n\n- Local only.\n\n## ${prior} — Test install\n\n- Local only.\n\n${readFileSync('CHANGELOG.md', 'utf8')}`
export const history = desktopHistory(changelog, version)
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex')

export function prepareDistribution(root: string) {
  const trust = join(root, 'trusted')
  const input = join(root, 'private')
  const staged = join(root, 'review')
  const tap = join(input, 'tap')
  const kit = join(input, 'kit')
  const bundle = join(input, 'unpacked/Irodori.app')
  const module = join(bundle, 'Contents/Resources/app')
  for (const path of [
    trust,
    kit,
    join(tap, 'Identities'),
    join(tap, 'Casks'),
    join(module, 'out/main'),
  ])
    dir(path)
  writeFileSync(join(root, 'CHANGELOG.md'), changelog)
  writeFileSync(join(trust, 'enrollment.der'), der)
  writeFileSync(join(trust, 'desktop.json'), JSON.stringify(config))
  // Two signed non-GUI tools and an inert owner; no staged code is executed.
  const hashes: Record<string, string> = {}
  for (const name of supervisorFiles) {
    const file = join(kit, name)
    if (name === 'owner.mjs') writeFileSync(file, 'throw Error("must not execute")')
    else copyFileSync('/bin/cat', file)
    chmodSync(file, name === 'owner.mjs' ? 0o600 : 0o700)
    hashes[name] = sha(readFileSync(file))
  }
  const pins = { key, hashes }
  writeFileSync(join(trust, 'pins.json'), JSON.stringify(pins))
  writeFileSync(
    join(module, 'out/main/homebrew-admission.json'),
    JSON.stringify({ protocol: 1, ...pins, discovery: config }),
  )
  const listing = { ...feed(), history, builds: [{ ...target }] }
  writeFileSync(
    join(module, 'release-highlights.json'),
    JSON.stringify({ schema: 1, notice: skyModelCredit, history }),
  )
  const cdhash = signedBundle(bundle, version)
  const archive = join(input, basename(target.url))
  execFileSync('/usr/bin/ditto', [
    '--norsrc',
    '--noextattr',
    '--noacl',
    '-c',
    '-k',
    '--keepParent',
    bundle,
    archive,
  ])
  const zip = readFileSync(archive)
  const identity = brewIdentity(version, sha(zip), cdhash)
  Object.assign(listing.builds[0], { sha256: identity.sha256, size: zip.length })
  const feedPath = join(input, 'desktop-v1.signed')
  writeFileSync(feedPath, signed(listing))
  writeFileSync(join(tap, `Identities/${version}.signed`), seal(identity.payload))
  const cask = join(tap, 'Casks/irodori.rb')
  writeFileSync(cask, identity.cask)
  writeFileSync(join(input, 'private-notes'), 'do not copy')
  writeFileSync(join(kit, 'unrelated'), 'do not copy')
  const cli = (script: string, args: string[], signer?: KeyObject) =>
    execFileSync(process.execPath, [resolve('scripts/release', script + '.ts'), ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
      input: signer?.export({ format: 'pem', type: 'pkcs8' }),
    })
  const command = (action: string, args: string[], signer?: KeyObject) =>
    cli('mac-brew-distribution', [action, trust, input, version, ...args], signer)
  const review = () => /^Review SHA-256: ([a-f0-9]{64})$/m.exec(command('review', []))![1]
  const sign = (hash: string, signer = privateKey) => command('sign', [hash], signer)
  const stage = () => command('stage', [staged])
  const verify = () => command('verify', [staged])
  return {
    review,
    sign,
    stage,
    verify,
    cli,
    trust,
    input,
    staged,
    listing,
    archive,
    feedPath,
    cask,
    kit,
    tap,
    zip,
  }
}
