// Compiled into Irodori Setup.app. No runtime override for the account,
// prefix, verifier, media directory, public policy, or release selection.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { brewLayout, brewTrial } from '../../src/main/desktop-updates/homebrew/layout'
import { installManagedCopy, requestSetupApproval } from './mac-brew-setup'

declare const __IRODORI_SETUP_VERSION__: string
declare const __IRODORI_SETUP_DIGEST__: string
declare const __IRODORI_SETUP_PACK_DIGEST__: string

async function main() {
  process.umask(0o077)
  assert(process.platform === 'darwin' && process.arch === 'arm64' && process.argv.length === 2)
  const resources = import.meta.dirname
  assert(
    process.execPath === join(resources, 'node') &&
      process.argv[1] === join(resources, 'setup.mjs'),
  )
  const layout = brewLayout()
  if (brewTrial) assert.equal(resources, join(layout.home, 'Irodori Setup.app/Contents/Resources'))
  const installed = await installManagedCopy(
    join(resources, 'media'),
    __IRODORI_SETUP_VERSION__,
    layout,
    (plan) => requestSetupApproval(plan, process.stdin, process.stdout),
    __IRODORI_SETUP_DIGEST__,
    __IRODORI_SETUP_PACK_DIGEST__,
  )
  if (!installed) process.exitCode = 2
}

main().catch((error: unknown) => {
  // Never send child command lines, environment, paths or stack traces to the UI.
  const message = error instanceof Error ? error.message : ''
  const reason = [
    'Setup stopped.',
    'Apple Command Line Tools',
    'Already occupied:',
    'Occupied or conflicting path:',
    'This macOS version',
    'Insufficient space.',
    'Stale or incompatible Homebrew catalog.',
    'Newer profile already used.',
    'No supported forward transition',
    'Cannot identify the previous version',
  ].some((start) => message.startsWith(start))
    ? message
    : 'Could not verify the package, profile or included update tools. Check the setup instructions.'
  process.stderr.write(reason.slice(0, 512))
  process.exitCode = 1
})
