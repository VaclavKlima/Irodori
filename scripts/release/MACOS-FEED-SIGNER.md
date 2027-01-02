# Irodori Release Signer

The maintainer signs **one manual desktop update list** on an Apple Silicon Mac.
The editor, build host and release manager never need access to 1Password.
There is no background service. Signing does not upload anything, install an
update, approve a managed package or grant permission to publish.

## Practice before setup

The [practice build](rehearsal/mac-feed-practice.ts) uses the same approval
and signing code with **new, disposable keys and an in-memory vault**. It
has no 1Password CLI provider, release configuration or reminder integration.
Do not copy the production signer or sign in to a real vault in a test account.

1. Build on Apple Silicon with the prerequisites below:
   `node scripts/release/mac-feed-package.ts artifacts/feed-practice --practice`.
   Transfer only `Irodori Signer Practice` to a separate Standard Mac account
   with no signing directory. Verify the transfer digest before extraction.
   Keep the private folder at `~/Irodori Signer Practice` with its original
   permissions. Don't bypass Gatekeeper.
2. Open `Practice.command` in Finder. Select `desktop.irodorifeed` from the
   practice folder the picker opens. It must say **Practice 1 of 2**,
   revision **270**, synthetic Mac **0.270.1**. Open **View Details**, check
   the practice note, go **Back**, then **Cancel**. The second review only
   follows cancellation without a signature or vault read.
3. Only on **Practice 2 of 2** click **Approve & Sign**. Expect **Practice
   passed**, then **Done**. Temporary keys and files are removed when the
   practice exits normally. Stop if anything asks for credentials. This tests
   the UI, not live vault access. The separate [owner vault rehearsal](MACOS-RELEASE-KEYS.md#rehearse-first)
   covers the actual 1Password integration. Never use practice data for release.

## One-time owner setup

Use the [attended Mac prerequisites and verified recovery set](MACOS-RELEASE-KEYS.md).
Start **before the first production feed signature**. Check the original
policy fingerprint, minimum revision and role fingerprints over a separate
trusted channel. Stop if a revision was already used, custody is uncertain,
or you are restoring a different machine. Never initialize over prior state.

1. In a separate build session, review the [signer sources](mac-feed-entry.ts),
   locked Node runtime, native [reviewer](mac-feed-review.swift) and build
   tools independently of any request. Use macOS 26+ with the command-line
   tools, Node 24+ and `npm ci --include=optional`. From the checkout root:

   ```sh
   node scripts/release/mac-feed-package.ts artifacts/feed-kit
   ```

   This stages a private `Irodori Release Signer` folder in a **new** directory.
   Verify its contents and record the printed kit SHA-256 independently. The
   [kit digest](mac-feed-kit.ts) covers both launchers, Node, bundled JS and native
   reviewer. Its own self-check is not proof of origin. Keep the approved copy
   outside checkouts and request folders. Do not install a tool sent with a
   request. Never bypass Gatekeeper. The kit is not notarized or for distribution.

2. Copy only that reviewed folder to `~/Irodori Release Signer` (new, mode
   `0700`). Keep the original file modes. In a private Mac Terminal, with no
   builds, agents, shell tracing or Node flags, set `ACCOUNT_ID`, `VAULT_ID`,
   `POLICY_SHA256` from the [original records](MACOS-RELEASE-KEYS.md#create-and-back-up-once)
   and `KIT_SHA256` from step 1. Do not share the IDs or any credentials.

   ```sh
   cd "$HOME/Irodori Release Signer" &&
     ./node "$PWD/signer.mjs" configure-first-feed \
       "$ACCOUNT_ID" "$VAULT_ID" "$POLICY_SHA256" "$KIT_SHA256"
   ```

   Configuration checks the policy, creates or verifies `~/Irodori Feed Trust`
   (four public files only) and creates `~/.irodori-signing/feed-signer`
   for the private owner settings and revision record. It never writes
   passwords or private keys, changes a key, opens a vault or signs a feed.
   Keep the signed revision and its digest separately as well. A full
   rollback or loss of this Mac cannot be detected from local files alone.

## Upgrade a configured kit

After the repository transfer, use a kit built from the reviewed
[organization-aware release tools](README.md#github-distribution). Check the
last signed receipt and reservations in place. Never reset them to change
the GitHub owner. The new reader preserves the five original build records
and requires organization URLs for new downloads.

For the [Homebrew pilot](MACOS-BREW-DISTRIBUTION.md#prepare-one-shared-candidate),
use the optional build below in place of the ordinary kit build. First
compare the three supervisor hashes with an independent non-trial build.
Use the public owner trust folder and the reviewed supervisor directory
including its original `pins.json`. Keep both separate from release requests.

```sh
node scripts/release/mac-feed-package.ts "$NEW_DIRECTORY" --pilot \
  "$HOME/Irodori Feed Trust" "$REVIEWED_SUPERVISOR"
```

The kit embeds the public policy fingerprint and the three supervisor
hashes. Only this build can review a new shared editor. It also handles
ordinary downloads and refreshes. Changing those pins requires a new
reviewed kit. Installing the kit does not enroll a Mac, open 1Password or
approve a release.

Before adding the first EoMT-S download, use a signer built with the
version-aware archive check. It requires the original Select Sky notice
through version 0.3.15 and the EoMT-S credit in later downloads. Older
editors still require the original notice in the desktop v1 feed.

Leave the current signer closed. Build and independently check the new kit
as in setup step 1. Compare the old fingerprint with the original installation
record. With explicit owner approval, run the [upgrade](mac-feed-upgrade.ts)
on the signing Mac. Use the absolute path of the new kit and the two independently
recorded fingerprints.

```sh
node scripts/release/mac-feed-upgrade.ts "$NEW_KIT" "$OLD_KIT_SHA256" "$NEW_KIT_SHA256"
```

Keep each backup. The original picker-only kit uses `Irodori Release Signer.backup`.
Kits with `Review.command` append a hyphen and the outgoing kit fingerprint
to that backup name. The upgrade changes the executable fingerprint
in the existing owner record and preserves the signing identity, policy, last
receipt and revision reservations. Do not repeat initial setup. If the upgrade
stops, preserve the files and inspect the state before any retry.

## New downloads

1. After [qualification and anonymous download checks](README.md#prepare-and-qualify),
   prepare a **complete** `inventory.json` and the exact named archives in a
   fresh, canonical, owner-only directory (`0700`). Use the next revision,
   starting at the approved floor. From the reviewed checkout with the new
   changelog, the build operator or agent can run:

   ```sh
   node scripts/release/desktop-feed.ts request /private/inventory.json
   ```

   This writes `desktop.irodorifeed` once, with only the proposed revision,
   builds and notes. If transferring to another Mac, send just this data
   file (`0600`) and the archives. For each new pilot download, also include
   the signed enrollment identity at `tap/Identities/VERSION.signed` beside
   the request. Do not send scripts, casks, supervisor binaries or signing settings.

2. **Operator or agent on the signing Mac.** After verifying the request
   against the qualification records, [open the native review](mac-feed-open.ts)
   with its absolute path, verified SHA-256 and the approved kit fingerprint.
   The owner does not need to type these values or browse for the file.

   ```sh
   node scripts/release/mac-feed-open.ts "$REQUEST" "$REQUEST_SHA256" "$KIT_SHA256"
   ```

   macOS opens the fixed `Review.command` in a separate background Terminal.
   Only a private, canonical `desktop.irodorifeed` can be preselected.
   The selection expires after two minutes and can be claimed once. The native
   reviewer reports the issue time and payload digest when its window first
   takes focus. The operator reconstructs the dated payload from the checked
   request and compares the digest. The receipt confirms display only.
   If it fails or differs, cancel the review and investigate. Do not start
   a second review while the first is active. The original Finder launcher
   `Irodori Release Signer.command` still offers manual file selection.

3. **Owner.** For a new shared editor, expect **Mac update pilot** and compare
   the displayed enrollment CDHash to the independently audited arm64 app.
   The signer verifies the enrollment signature, ZIP digest, pilot notice,
   compiled pins and admission policy. It never executes the app or measures
   its CDHash. Stop if the pilot label is absent for a shared editor.
   Check **Revision**, new versus retained downloads, versions, upgrade
   floors and expiry. Compare new hashes and runtime requirements with your
   independent qualification record. **View Details** shows the feed contents,
   including URLs, skipped releases and migration warnings. Cancel on any
   discrepancy. The tool matches the packaged version and notes, Mac bundle
   identity and declared deployment floor, not actual ABI measurements,
   release provenance, legal clearance or a successful launch.
4. Only **Approve & Sign** authorizes the displayed bytes. The native reviewer
   rehashes them, binding its reply to a fresh challenge. Cancel is the default.
   The tool rechecks the input and archives before accessing 1Password,
   checks the encrypted backup byte-for-byte, and requests only the desktop
   password. Authenticate if prompted. The review times out after ten minutes.
   No credentials, pasted hashes, second tab or shell variables are needed
   for routine approval. A Delta permission prompt is not signing consent.
5. Record the verified `desktop-rN.signed` digest and expiry. Keep this file
   beside the archives. For example, with `N=1` and `DIR` the reviewed
   directory, the release operator can verify with public files only:

   ```sh
   node scripts/release/desktop-feed.ts verify "$DIR/desktop-r$N.signed" \
     "$HOME/Irodori Feed Trust/desktop.json" "$DIR"
   ```

   For a shared editor, copy the exact signed result as `desktop-v1.signed`
   and continue with [managed staging](MACOS-BREW-DISTRIBUTION.md#sign-and-stage).
   With separate publication approval, verify both files using `--managed`
   before scheduling the renewal alert. For a manual release, [stage and
   verify Pages](README.md#github-distribution) and [set the renewal alert](#seven-day-reminder).
   Do not publish the kit,
   request, owner records or archive directory.

## Seven-day reminder

As the final check **after each deployment**, run this on the maintainer’s
Mac with the approved feed and archives. No vault or private keys needed:

```sh
node scripts/release/desktop-feed.ts verify-published "$DIR/desktop-r$N.signed" \
  "$HOME/Irodori Feed Trust/desktop.json" "$DIR"
```

This rechecks the archives and verifies that the fixed HTTPS endpoint serves
the exact approved, currently valid bytes. Only then does it schedule **Refresh
the Irodori desktop update feed** in Apple Reminders, seven days before the
signed expiry (rounded down to the minute). The alert follows the live revision,
not the date of upload or the latest local signature. The task is created in
the default list with the public revision, digest and deadline. Later checks
reuse it, including after completion. No daemon or recurring calendar rule.

Allow Automation of Reminders if you want the alert, and enable its notifications.
Check the saved time after the first deployment. A conflicting or duplicate
task, permission failure or overdue renewal needs manual attention. If the
alarm cannot be confirmed, check Reminders and set it manually. Do **not**
sign again just to retry this check. Earlier CLI copies do not set reminders.

## Refresh without a release

For managed updates, a new revision changes the digest that every forward
transition authenticates. Retain the immutable enrollment identities and
[regenerate the transitions and release proof](MACOS-BREW-DISTRIBUTION.md#authenticated-tap-refresh).
Keep the current pair live until a new pair is verified and approved.

Before **30 days from signing** (allow several days for deployment), open
the same Finder launcher and select the **last signed `desktop-rN.signed`**
beside the same archives. No new request or build is needed. The refresh
uses the local authenticated receipt, not a downloaded feed. It rechecks
each archive and changes only the revision and dates. Approve and publish
the new file as above. Publishing a new app only resets this clock when
you also sign and deploy a new feed. A reminder never renews or signs anything.

If overdue, the signer can authenticate its own previous receipt at its
original signing time for comparison only. The editor still rejects expired
metadata. Do not change clocks, reuse revisions, retire downloads or rewrite
history to get around a refusal. Deliberate retirements need separate review.

## If interrupted

On normal return the operator removes the temporary selection and display
receipt. If a launch was interrupted, first confirm no review is active and
check the last approval record. Preserve any stale `pending-review` directory
outside the kit for inspection before launching again. Never reuse its contents.

Cancel before approval leaves no signature. After approval do **not** retry
blindly. The signer reserves `reserved-N` before signing and persists the
verified result in `latest.json` before returning a public copy. A pending
reservation, `next.json`, conflicting output or unreadable state is a stop
for review. Preserve all records, compare with the independent signing log,
and verify any recovered signed bytes with the public verifier. Never clear
an uncertain reservation. Do not switch to another signer, use older CLI
copies, reset the state or run `configure-first-feed` to recover.
