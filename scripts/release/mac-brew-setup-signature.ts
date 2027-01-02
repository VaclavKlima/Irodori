// Run from an independently trusted checkout, not from the installer or
// download directory. Never extract the archive or execute any of its code.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, verify } from 'node:crypto'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import {
  readBrewFile,
  supervisorEnvironment,
} from '../../src/main/desktop-updates/homebrew/files.ts'
import { eligibleBrewVersion } from '../../src/main/desktop-updates/homebrew/proof.ts'
import {
  parseSetupReview,
  readSetupTrust,
  setupArchiveName,
  setupKeys,
  signedSetupPayload,
  verifySetupArchive,
} from '../../src/main/desktop-updates/setup/proof.ts'
import { releaseSignature, signingArguments } from './release-signature.ts'

const { args, attended } = signingArguments(process.argv.slice(2), process.argv[2])
const [action, policy, source, version, review, approval, output] = args
const signing = action === 'sign'
const staging = action === 'stage-cask'
assert(
  policy &&
    source &&
    review &&
    ((signing && args.length === 6) ||
      (staging && args.length === 7 && output) ||
      (action === 'verify' && args.length === 5)),
  'Usage: node scripts/release/mac-brew-setup-signature.ts sign|verify|stage-cask TRUST DIRECTORY VERSION REVIEW_SHA256 [SETUP_REVIEW_SHA256 [NEW_TAP_DIRECTORY]]',
)
assert(process.platform === 'darwin' && process.arch === 'arm64' && process.getuid!() > 0)
assert(eligibleBrewVersion(version), 'Not a managed release version.')
const trust = resolve(policy)
const directory = resolve(source)
assert(
  trust !== directory && !trust.startsWith(directory + sep) && !directory.startsWith(trust + sep),
  'Use separate trust and download directories.',
)
const trusted = await readSetupTrust(trust)
const { minimumRevision, publisher: key } = setupKeys(trusted)
const archive = join(directory, setupArchiveName(version))
const proof = `${archive}.signed`
const { bytes: input } = await readBrewFile(signing ? `${archive}.review` : proof, 4096)
const payload = signing ? input : signedSetupPayload(input, key)
if (signing || staging) {
  assert.equal(
    createHash('sha256').update(payload).digest('hex'),
    approval,
    'Setup review changed.',
  )
}

const product = execFileSync('/usr/bin/sw_vers', ['-productVersion'], {
  env: supervisorEnvironment,
  encoding: 'utf8',
  timeout: 5000,
})
const record = parseSetupReview(payload, product, minimumRevision)
assert(record.version === version && record.review === review, 'Wrong first-install review.')
const unchanged = await verifySetupArchive(archive, record)
if (signing) {
  const signature = await releaseSignature(
    attended,
    'setup',
    payload,
    key,
    `Setup ${version}, macOS ${record.macOS}, revision ${record.revision}\nZIP SHA-256: ${record.sha256}`,
    { revision: record.revision, config: trusted.config, enrollment: trusted.enrollment },
  )
  assert(verify(null, payload, key, signature), 'Wrong Setup signer.')
  await unchanged()
  await writeFile(proof, Buffer.concat([signature, payload]), { flag: 'wx', mode: 0o600 })
  console.log(`Signed Setup ${version}, revision ${record.revision}. Nothing published.`)
} else if (staging) {
  // Only an independently reviewed tap can deliver this key. Keep the
  // user's Homebrew completely separate from the editor's private cask.
  const tap = resolve(output)
  assert.equal(await realpath(dirname(tap)), dirname(tap), 'Expected a canonical tap parent.')
  for (const root of [trust, directory])
    assert(!tap.startsWith(root + sep), 'Stage the Setup tap separately.')
  const os = record.macOS === '27' ? 'golden_gate' : 'tahoe'
  const tag = `setup-${version}-macos-${record.macOS}-${record.sha256}`
  const url = `https://github.com/IrodoriApp/Irodori/releases/download/${tag}/${setupArchiveName(version)}`
  // Check the signed record before Homebrew downloads or extracts anything.
  // Let Homebrew compare the actual ZIP with the authenticated digest.
  const cask = `cask "irodori-setup" do
  require "openssl"
  require "json"

  publisher = OpenSSL::PKey.read("${trusted.publisher}".unpack1("m0"))
  proof = "${input.toString('base64')}".unpack1("m0")
  payload = proof.byteslice(64..)
  unless publisher.verify(nil, proof.byteslice(0, 64), payload) &&
         OpenSSL::Digest::SHA256.hexdigest(payload) == "${approval}"
    raise "Invalid Irodori Setup approval"
  end
  review = JSON.parse(payload)
  version "${version},${record.issuedAt}"
  sha256 review.fetch("sha256")
  url "${url}"
  name "Irodori Setup"
  desc "Install Irodori with in-app updates"
  homepage "https://github.com/IrodoriApp/Irodori"
  depends_on arch: :arm64
  depends_on macos: :${os}
  depends_on maximum_macos: :${os}

  now = (Time.now.to_r * 1000).floor
  unless now >= review.fetch("issuedAt") && now < review.fetch("expiresAt")
    disable! date: Date.today.iso8601, because: "requires a current Irodori Setup release"
  end

  app "Irodori Setup.app"
  caveats <<~EOS
    Quit Irodori, open Irodori Setup and choose Install. Open the new copy in
    ~/Applications/Irodori (Homebrew) and enable in-app updates under
    Irodori → Homebrew registration… → Register this copy.
    Once you have checked your library, you can trash the old manual app.
    Removing this cask removes only Setup. Irodori manages its own updates.
  EOS
end
`
  await unchanged()
  await mkdir(tap, { mode: 0o700 })
  await mkdir(join(tap, 'Casks'), { mode: 0o700 })
  await writeFile(join(tap, 'Casks/irodori-setup.rb'), cask, { flag: 'wx', mode: 0o600 })
  console.log(`Staged Setup cask for macOS ${record.macOS}. Nothing published.\n${url}`)
} else {
  await unchanged()
  console.log(`Verified Setup ${version}, revision ${record.revision}, SHA-256 ${record.sha256}.`)
}
