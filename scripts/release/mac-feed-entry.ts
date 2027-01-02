// Bundled with a fixed Node and native reviewer. A Finder .command launch
// preserves the owner TTY requirement; a request is never an executable.
import assert from 'node:assert/strict'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { claimSelection } from './mac-feed-handoff.ts'
import { kitDigest, kitName, nativeDialog, requestApproval } from './mac-feed-kit.ts'
import { provisionSigner, signerOwner, signFeed, type FeedPilot } from './mac-feed-signer.ts'
import { macVault, requireOwnerTerminal, signingRoot } from './mac-release-vault.ts'

declare const __IRODORI_FEED_PILOT__: FeedPilot | null

async function main() {
  await requireOwnerTerminal()
  process.umask(0o077)
  const home = userInfo().homedir
  const kit = join(home, kitName)
  const root = signingRoot()
  const trust = join(home, 'Irodori Feed Trust')
  assert(process.execPath === join(kit, 'node') && process.argv[1] === join(kit, 'signer.mjs'))
  const [action, account, vault, policy, expected] = process.argv.slice(2)
  const actual = await kitDigest(kit)
  if (action === 'configure-first-feed' && process.argv.length === 7) {
    assert(actual === expected)
    await provisionSigner(root, trust, { account, vault, policy, kit: expected })
    console.log('Configured the local signer. Nothing signed or published.')
    return
  }

  const direct = action === 'review-selected' && process.argv.length === 3
  assert(direct || process.argv.length === 2)
  const owner = await signerOwner(root)
  assert(actual === owner.kit)
  const selection = direct ? await claimSelection(kit, root, trust) : undefined
  const selected: unknown = selection
    ? selection.path
    : JSON.parse(nativeDialog(kit, 'choose').toString())
  if (selected === null) return
  assert(typeof selected === 'string')
  console.log('Checking the release request, archives and signing identity…')
  let canceled = false
  try {
    const provider = await macVault(owner.account, owner.vault)
    const result = await signFeed(
      root,
      trust,
      selected,
      provider,
      async (plan) => {
        await requireOwnerTerminal()
        assert(plan.policy === owner.policy && (await kitDigest(kit)) === owner.kit)
        const approved = requestApproval(plan, (prompt) =>
          nativeDialog(kit, 'review', prompt, selection?.receipt.fd),
        )
        if (!approved) canceled = true
        else {
          await requireOwnerTerminal()
          assert((await kitDigest(kit)) === owner.kit)
        }
        return approved
      },
      selection?.sha256,
      __IRODORI_FEED_PILOT__ ?? undefined,
    )
    console.log(`Signed desktop revision ${result.revision}. Nothing published.`)
    try {
      nativeDialog(kit, 'done', result)
    } catch {
      console.error(`Keep the verified file. SHA-256: ${result.sha256}. Do not sign again.`)
    }
  } catch (error) {
    if (!canceled) {
      if (selection && (await selection.receipt.stat()).size === 0)
        await selection.receipt.writeFile('stopped\n')
      throw error
    }
    console.log('Canceled. Nothing signed.')
  } finally {
    await selection?.receipt.close()
  }
}

main().catch(() => {
  // Never echo command lines, untrusted JSON, account IDs or provider output.
  console.error(
    'Signer stopped. Check the trusted kit, configuration, selected files and revision record before retrying. Nothing published.',
  )
  process.exitCode = 1
})
