# One-click updates for Irodori on Apple Silicon

Proposed delivery plan for [#224](https://github.com/IrodoriApp/Irodori/issues/224).
Reviewed against [main at dfae109](https://github.com/IrodoriApp/Irodori/tree/dfae109a97917628bd77c00c9f9f3e44890e43bf)
on December 31, 2026. The [public release requirements](https://github.com/IrodoriApp/Irodori/blob/dfae109a97917628bd77c00c9f9f3e44890e43bf/scripts/release/MACOS-BREW-DISTRIBUTION.md#public-release-gates)
remain open. No version numbers are reserved.

**The [managed pilot](#managed-pilot-preparation) is staged locally.**
The [one-command pilot](#one-command-setup-pilot) delivers Setup through
the user's Homebrew. Setup provisions a separate private Homebrew for the
editor. Only registered copies use it. Public updates remain manual until
the [online qualification](#4-prove-the-online-path-before-opening-enrollment)
and release approvals are complete.

**Why use Homebrew?** On January 1,
2027, two fresh offline macOS 27.3.1 guests used the same public downloads
and an approved first launch of 0.3.15. Both installers verified 0.3.16 and
the backup. macOS blocked the [native restart](desktop-update-research.md#native-relaunch-in-an-isolated-mac).
The [Homebrew-managed copy](desktop-update-research.md#homebrew-relaunch-in-an-isolated-mac)
reopened at the expected path with the correct live code hash and no second
prompt. Neither trial changed the public ZIP installation policy.

**[Two consecutive upgrades](desktop-update-research.md#two-consecutive-homebrew-upgrades)
also passed.** In a third fresh guest, only 0.3.14 received **Open Anyway**.
Both 0.3.15 and 0.3.16 opened without a security prompt. Homebrew explicitly
reported that it did not approve 0.3.16. The cause remains open.

**The [packaged editor](#packaged-editor-rehearsal-on-0316) completed two
one-click updates.** A Standard account in an offline VM needed one
administrator approval at first launch. Both upgrades then reopened the
edited RAW without further approval. [Failure recovery](#supervised-private-upgrade-and-recovery)
has passed with an inert app. Packaged recovery, online delivery and
distribution approval remain open.

## Isolated relaunch test

Use an isolated macOS virtual machine (VM) so the operator can stay signed
in on the host. A second folder alone cannot protect the host's catalog
if macOS drops launch arguments or routes a launch to another Irodori
process. No test account is needed on the host.

**VM setup verified on January 1, 2027.** On an M4 Pro running macOS 27.2.1
(26B131), Apple's installer restored macOS 27.3.1 (26C91) to a local APFS
disk. The reusable base is read-only and powered off before its first boot.
The local launcher creates an independent writable APFS copy and uses
[Apple's first-boot configuration](https://developer.apple.com/documentation/virtualization/vzmacguestprovisioningoptions)
to create a guest account. A fresh copy reached Finder on first boot and
again after a clean shutdown, without manual setup or login. With the
owner's permission, automation confirmed the ordinary guest shutdown
dialog on both boots. The framework reported a clean stop each time.

The guest had four virtual CPUs and 8 GiB of RAM. It had no network adapter,
shared folders, guest sockets or USB passthrough. Remote Login was off. The launcher
refused a second session and an attempt to overwrite a trial. Base file IDs,
sizes, modification times and permissions were unchanged after both boots.
The base and launcher stay on the test Mac outside the repository. This
setup check covered isolation and startup only.

1. Start each independent trial from a fresh copy. Keep the host awake
   and unlocked for guest UI checks. Leave Gatekeeper enabled. Use only
   reviewed test media, with no Apple Account, shared home or real photos.
2. Verify both releases, preserve quarantine and exclude other installations
   and processes. Use Finder for the native baseline or a cask for the
   Homebrew baseline. With the owner's explicit permission, complete the
   first launch inside the disposable guest. The updater must never approve
   security prompts.
3. Check the running executable's path and code hash, then confirm normal
   exit. Test one replacement and relaunch. Stop at any new approval prompt,
   refusal, translocated launch or ambiguous result. Record the outcome
   with quarantine intact. This check needs no photo edits.
4. For a consecutive Homebrew test, start with a clean cask installation.
   Never take over a Finder copy. After each confirmed launch record the
   receipt, live identity and quarantine flags, then quit normally. Keep
   the same guest and profile for the next upgrade. Test editor health,
   data preservation, denial and recovery separately.

## What users should experience

After a one-time setup, Irodori checks for updates automatically. For a routine
release, **Update & restart** downloads and verifies the app, saves work, closes
the editor, installs the update and reopens the same photo and edits.
No browser, Terminal, second click or manual relaunch on that path.

Keep the option to download now and restart later. A migration requires visible
warnings and a separate restart decision. Ordinary quit never installs an update.
People who prefer the ZIP or lack the required Apple tools keep manual
updates. [Linux installation](https://github.com/IrodoriApp/Irodori/issues/223)
is separate. Preserve its published downloads and signed checks.

## What we can reuse

- The [attended Mac trial](https://github.com/IrodoriApp/Irodori/issues/259)
  installed a separate copy and completed two local updates with edits restored.
  The transfers used local files, disposable keys and unchanged storage formats.
- Signed desktop revision 4 verified with the key in 0.3.15 and listed
  0.3.14–0.3.16 for manual installation. The desktop list alone cannot
  authorize an install. None of those releases can register.
- Keep the [existing installer and recovery design](https://github.com/IrodoriApp/Irodori/blob/dfae109a97917628bd77c00c9f9f3e44890e43bf/docs/desktop-update-research.md).
  Homebrew owns the app and receipt. The independent supervisor controls saved
  shutdown, relaunch, recovery and cleanup. The renderer never runs commands.

## 1. Prove that the updater can survive a Homebrew update

The pilot uses a dedicated installation. The shared-installation proposal
below records the original alternatives. Replacing the private Homebrew
and Ruby versions safely still needs a separate rehearsal.

**Local checkpoint, December 31.** The [offline rehearsal](../scripts/release/MACOS-BREW-DISTRIBUTION.md#rehearse-a-runtime-change-offline)
reproduced the 6,000-entry failure with clean tagged inputs. The revised
inventory measures 7.0.18 and 7.0.22 and still rejects 7.0.22 for installation.
An inert cask upgrade between those versions passed in a disposable prefix.

1. **Decide who owns the installation.** Irodori's profile lock cannot exclude
   an independent [Homebrew reset](https://github.com/Homebrew/brew/blob/7.0.22/Library/Homebrew/cmd/update-reset.sh#L60-L99).
   The [download step](../src/main/desktop-updates/homebrew/installer.ts)
   also writes the new recipe before the user commits to a restart. Test a
   private installation with the packaged editor after the
   [supervisor test](#supervised-private-upgrade-and-recovery).
   Keep the [current installation policy](desktop-update-research.md)
   until the owner approves any change. Review support, redistribution,
   security updates, disk use, uninstall and recovery before choosing that design.
   Homebrew classifies a long per-user prefix as [Tier 3](https://docs.brew.sh/Support-Tiers#tier-3).
2. For a shared installation, agree on how to add support for another
   [Homebrew update](https://docs.brew.sh/Manpage#environment). Homebrew can
   update itself during unrelated package installs. Today the
   [verifier](https://github.com/IrodoriApp/Irodori/blob/dfae109a97917628bd77c00c9f9f3e44890e43bf/src/main/desktop-updates/homebrew/feed.ts#L94-L109)
   rejects even a signed change to the compiled runtime. I propose a versioned,
   bounded list of independently qualified Homebrew and Ruby combinations.
   Require explicit owner approval and bind the list to the exact signed
   release review. Preserve the existing policy for old formats. Keep
   supervisor binaries and trust keys fixed. Include the exact commit, wrapper,
   Ruby bottle, executable, selected link and full tree in each supported set.
   Never approve a version range, learn trusted hashes from a user machine
   or modify the user's Homebrew.
3. Setup, the editor and the detached worker must agree on one complete approved
   combination. Check before transfer, before shutdown and at execution. An
   unsupported host should let the user keep editing, explain the issue and
   offer a retry. Test receipt, quarantine, catalog and failure handling on disk.
   Prove that concurrent Homebrew changes cannot race verification, recipe
   publication or replacement. Include an external upgrade while a download is
   deferred. An Irodori profile lock alone cannot establish that.

**Before freezing the supervisor**, install with one approved runtime in a
disposable environment,
change Homebrew independently and complete the next app upgrade with the same
supervisor. Reject mixed, changed, expired or unapproved inputs and competing
writers. If safe coordination cannot be demonstrated, stop public activation
and review isolation options before expanding the installer.

### Shared and private Homebrew tests

On December 31, 2026, two disposable tests used the same inert app versions,
local cask and cached ZIPs on macOS 27.2.1 arm64. Neither ran the editor.

- **Shared installation.** After fetching 1.2.4 and leaving 1.2.3 installed,
  a separate Homebrew 7.0.18 configuration listed the installed cask. A
  `brew upgrade --cask --dry-run` with clean trust settings offered nothing.
  With trust for just that cask, it proposed 1.2.3 → 1.2.4. Both dry runs
  preserved the old receipt. An independent command can see the pending
  release before the editor has saved or shut down.
- **Separate installations.** Two Homebrew trees shared a disposable home
  with distinct caches and configuration. The second tree listed no casks
  and had no Irodori tap or staged archive. Its Git checkout changed from
  7.0.18 to 7.0.22 during the private tree's 1.74-second upgrade. The private
  tree stayed on 7.0.18 and the new receipt, seal and quarantine passed.
  The private prefix used about 74 MiB before installation, excluding cache.

This tests ordinary commands targeting the other tree. A process deliberately
writing to the private tree as the same user remains a separate risk.

### Supervised private upgrade and recovery

On January 1, 2027, the [private integration test](testing.md#private-homebrew-integration)
on macOS 27.2.1 arm64 used two disposable Homebrew installations on APFS.
The source was a locally signed, non-GUI 1.2.3 fixture with a test receipt.
The detached owner ran a real offline Homebrew fetch and upgrade to 1.2.4.
The Rust rehearsal entry used the supervisor's process, journal, backup
and recovery code with a controlled launch result.

- **Before shutdown.** Both installations had the approved 7.0.18 commit.
  Pointing the private checkout at the other Git directory still reached
  the shutdown callback in the original implementation. The verifier now
  checks the private directory permissions, checkout root, Git directory
  and common directory. It rejected the redirect before asking the editor
  to close and released the lock. The staged update remained usable.
- **During replacement.** After a new restart request and confirmed exit,
  the other checkout changed to 7.0.22 while the private upgrade ran.
  Its caskroom stayed empty and it had no Irodori tap. The private runtime
  remained pinned to 7.0.18. Homebrew created the new receipt and installed
  the expected signed app with quarantine intact.
- **After replacement.** The test stopped the native watcher after the
  writer exited and verification passed, before launch. A new owner
  reverified the pair. A simulated launch refusal triggered restoration.
  A read-only caskroom interrupted the second exchange. The original app
  and new receipt remained locked together with the recovery journal.
  Once writes were possible again, another owner restored the exact old
  receipt, verified the original app and retired the backups and lock.
  Only one fetch, one upgrade and one launch attempt occurred.

This covers two specific interruptions. An unknown writer, a partial
Homebrew replacement or a lost health signal after data access still
requires separate handling. No public install policy changed.

The private upgrade case took 16.16 seconds including compilation and
setup. A separate hidden editor test with a simulated installer preserved
the Sony RAW edits, checkpoint, Redo, workspace and original files over
two restarts in 8.29 seconds. All 70 cases across the private, supervisor,
distribution, enrollment, handoff, transfer and editor targets passed.
The 131.33-second batch passed type checking, lint, formatting and build
with 1,288 tests passed and no failures. It reported incomplete because
36 Linux-only RAW cases were skipped on this Mac. The trial supervisor
also built with disposable public keys and passed its file hash checks.

### Packaged editor rehearsal on 0.3.16

On January 1, 2027, the [private builder](../scripts/release/rehearsal/README.md)
packaged the editor three times from this integration checkout on Apple
Silicon. The old 0.3.14 base omitted two real releases. The trial now
preserves the full changelog through 0.3.16 before appending synthetic
entries. The private Python wrapper also locates the release download
checks when invoked from the rehearsal directory.

The builder verified the first install and both signed transitions,
0.251.1 → 0.251.2 → 0.251.3. Each ZIP was about 722 MB and each verified
inventory contained 16,622 entries. The builder used disposable keys
and local archives. Packaging alone establishes neither a successful
editor restart nor public HTTPS delivery.

The offline macOS 27.3.1 guest used an active Standard account and
Apple's Command Line Tools. The executables alone ran Git and Python
with missing SDK diagnostics. Installing the matching SDK and SDK
selection package in the guest resolved them. The 2,490,859,520-byte
archive matched the builder's SHA-256 inside the guest. The operator
verified both updates, provisioned Homebrew from the pinned pack and
bottle, and confirmed the first install and signed OS catalog. Native
Setup showed the expected version, private path and single trusted cask.
Cancelling left no profile, tap or installation. This rehearsal still
prepares the private runtime separately from the native Setup dialog.

Reopening Setup and choosing **Install** installed 0.251.1. The operator
verified the receipt, code seal, quarantine and all 16,622 entries before
first launch. Setup neither registered the editor nor staged an update.
Gatekeeper blocked the first open of the managed editor. This was the
initial launch, before any upgrade. The owner authorized **Open Anyway**
for 0.251.1 only. macOS requested a guest administrator's credentials.
The editor then ran as the Standard user, who registered the private copy.

The first automatic check ran before registration. The status bar's
**About Irodori** panel still reported a Homebrew verification error
after registration. A fresh **Check for updates** offered 0.251.2.
Ordinary **Quit Irodori** left 0.251.1 installed. The closed catalog
(34) and folder settings (22) recorded both fixtures, only the Sony RAW
selected in Editor, explicit SDR, one checkpoint and the RAW cursor at
index 1 of 3 snapshots. Exposure was +0.50 EV. The `before` checkpoint
contained Contrast +20, which was undone once to leave Redo available.

After reopening 0.251.1, the operator used **Check for updates** to avoid
waiting for each daily check. Each offer took one **Update & restart** click.
The editor quit and reopened automatically. Gatekeeper remained enabled.
Neither upgrade required a browser, password, security exception or manual
relaunch. macOS displayed an informational background app notification.

| Private upgrade   | Full-resolution Sony RAW visible again | What’s new visible |
| ----------------- | -------------------------------------- | ------------------ |
| 0.251.1 → 0.251.2 | Within 90 seconds                      | Within 109 seconds |
| 0.251.2 → 0.251.3 | Within 80 seconds                      | Within 91 seconds  |

These are observed upper bounds from one offline VM run with local
archives. Both restarts restored the selection, SDR, Exposure +0.50 EV,
Contrast 0, checkpoint and both history controls. Each release opened
**What’s new** once. It stayed open across an app switch until dismissed.
While 0.251.2 was open, `trial next` verified the automatic recipe refresh.
0.251.3 reported that it was current. After normal quit, `trial report`
matched both originals, catalog and workspace fields, preferences, history
including the revision, cursors and checkpoint against the closed baseline.
The checks confirmed registration, health, receipts, seals, quarantine and
all 16,622 entries per installation. No stale receipt, backup, journal,
install lock or staged transfer remained. On a further offline launch of
0.251.3 the notes stayed closed. Redo restored Contrast +20 and Undo
returned it to 0 with Exposure unchanged.

The private prefix occupied 73,872 KiB. The whole trial folder used
4,321,164 KiB including Setup, inputs, the editor, profile and previews.
Long-term disk use, refusal before data access with the packaged editor,
runtime replacement, migration and the public HTTPS path still need trials.

**Change after packaging.** The [coordinator](../src/main/desktop-updates/coordinator.ts)
now waits for registration and explains how to register. Registering
triggers a check when automatic checks are enabled. Forgetting removes
the offer. The VM used the earlier packages. The registration fix received
automated coverage only.

All 69 cases in `desktop-updates`, `desktop-update-handoff`,
`desktop-update-enrollment`, `desktop-update-brew`, `desktop-updates-ui`
and `desktop-update-brew-ui` passed. The full selection took 91.75 seconds
(1,268 passed, zero failed, 36 Linux-only RAW skips, exit 2). The first run
hit an unrelated merge test that rejected the symlink in macOS's temporary
directory path. The isolated case and the final batch passed with the
physical path to the same directory. Merge code was unchanged.

The three targets `desktop-update-brew`, `desktop-update-distribution`
and `desktop-releases` passed all 37 selected cases. Including routine
checks, 1,239 passed in 65.27 seconds. After tying the history check to
the package version, the Homebrew target passed again (1,226 total in
55.27 seconds). Both batches passed typecheck, lint and formatting and
reported incomplete for 36 Linux-only RAW cases on macOS. Static checks
excluded unrelated nested copies under `.delta`.

### Managed pilot preparation

On January 1, 2027, the regular Setup path on Apple Silicon macOS 27.2.1
installed an inert signed app with real Homebrew in an isolated directory.
The test checked cancellation, refusal of an occupied destination and
the installed receipt, quarantine and seal. Setup provisions
`~/.irodori-updates/homebrew` after confirmation. The editor and detached
supervisor use this same private installation. Recipients need Apple
Command Line Tools. Regular Setup runs as the active non-root console
user without elevation. Only the isolated trial requires a Standard account.

Separately, three full editor ZIPs and the first Setup ZIP were built
locally with disposable signing keys and synthetic versions. Each editor
inventory contained 16,622 entries. The publisher and client verified
both consecutive transitions and the direct upgrade past the middle
version. The publication check used local responses at both expected
URLs. The new verifier accepted Setup with the test policy for simulated
0.3.15 and 0.3.16 inputs. The public policy rejected its signature. Those
released apps cannot verify Setup themselves. These packages were
never launched or published. The VM restarts above used earlier trial
packages with a preinstalled runtime.

Two independent supervisor builds with the existing public keys matched
byte for byte. The live desktop list verified at revision 4 with manual
downloads. The Homebrew endpoint returned HTTP 404. No production signing,
distribution approval, online upgrade or recovery test is implied.

The nine desktop update and release targets passed 115 focused cases
(1,309 total in 139.71 seconds). After tightening publication checks
and consolidating the private runtime tests, the three affected targets
passed 34 focused cases (1,248 total in 100.02 seconds). Typecheck, lint
and formatting passed. Both runs reported 36 Linux-only RAW skips on macOS
and exited 2. Static checks excluded unrelated nested checkouts in `.delta`.

### One-command Setup pilot

For people who already have Homebrew, offer a single [fully qualified
Setup cask](../scripts/release/MACOS-BREW-DISTRIBUTION.md#stage-the-one-command-setup-pilot)
once a trusted tap is available. The user opens **Irodori Setup**, confirms
**Install**, then opens the managed editor and chooses **Register this copy**.
After checking the library and edits, they may trash the old manual app
once. Keep the profile and photo folders. Subsequent **Update & restart**
operations do not need Terminal or another Setup download.

On January 1, 2027, an isolated Homebrew 7.0.18 on Apple Silicon macOS
27.2.1 installed the full 0.260.1 test Setup using the generated cask,
a local tap and cached archive. Trust was limited to the named cask.
The installed Setup seal and quarantine verified. With the old app absent
and a simulated 0.3.15 profile, the worker installed the full editor in
22.95 seconds. The saved update settings, including the last launch and
the user's opt-out, were byte-identical. Removing the external Setup cask left the editor, all 16,622
entries, receipt, quarantine and preferences intact. A changed cached
archive was refused offline. A clean archive installed successfully again.

This used disposable keys and a synthetic feed, without a prior trusted
revision. A real release must advance the live revision and preserve
existing download history. No client fetched a tap or ZIP over HTTPS.
Neither app was launched. Native consent, Gatekeeper decisions, registration
and online upgrades remain to be tested together.

All 17 cases in `desktop-update-brew-private` and
`desktop-update-distribution` passed. The full selection took 110.11 seconds
(1,248 passed, zero failed, 36 Linux-only RAW skips, exit 2). The Setup
case took 28.00 seconds and recovery took 17.26 seconds. Typecheck, lint
and formatting passed with unrelated nested `.delta` checkouts excluded.

### Organization pilot rehearsal on January 1, 2027

The original Finder signer refused every ZIP containing the managed
supervisor. The earlier rehearsal had used the offline desktop command.
The [optional pilot signer](../scripts/release/MACOS-FEED-SIGNER.md#upgrade-a-configured-kit)
requires independently built supervisor pins, the owner's policy, a
pilot-labeled shared editor and an enrollment signature for the exact ZIP.
The owner reviews the enrollment CDHash alongside the archive digest.
Signing discovery alone cannot authorize an installation or upgrade.

On Apple Silicon macOS 27.2.1, rebuilding the previous signer from the
0.3.16 tag matched all eight installed files. Two pilot builds with the
existing public keys produced identical supervisors and signer kits.
An isolated upgrade preserved the authenticated revision 4 receipt, four
reservations and the previous kit. No production key was used to sign.

In a separate rehearsal, an in-memory test vault signed a baseline with
the five real historical archives and the existing release notes. The
signer logic then accepted one new shared editor per revision using test
keys. Revisions 5, 6 and 7 retained six, seven and eight downloads in
total. The client verified A → B, B → C and A → C. A refresh to revision
8 preserved all eight downloads. Both transitions to C verified again
with new signatures. Pairing the previous managed file with the renewed
desktop feed failed. These checks used local responses and a test approval
callback. No owner approval dialog or live upgrade was exercised.

Disposable Homebrew installed the generated Setup cask from a local
cache. The simulated 0.3.15 profile retained its real revision 4 watermark,
skipped 0.3.16 and automatic-check opt-out. Cancel created no installation.
After confirmation, removing Setup preserved the settings byte for byte,
the editor's 16,622 entries, receipt, quarantine and all 17 notice and
source files. Production verification rejected the test installer and all
three pilot discovery feeds. The editor was never opened or registered.

The seven selected targets plus routine checks passed 1,300 cases with
zero failures in 124.20 seconds. The 36 Linux-only RAW cases were skipped
(exit 2). Type checking, lint and formatting passed with unrelated nested
`.delta` checkouts excluded from lint and formatting. The final native
reviewer wording was compiled in both matching kit builds.

## 2. Make the first installation repeatable

Do this alongside the runtime work. Start with macOS 27 on Apple Silicon.
Qualify the macOS 26 installer on that OS before offering it there.

1. Reuse the existing signing identity and revision history. Confirm the
   independent recovery evidence for all three roles with the owner. Complete
   any missing offline restore check. Review redistribution of the supervisor,
   dependencies, catalog and notices. Designate an independent way to deliver
   the [first-download checker](https://github.com/IrodoriApp/Irodori/blob/dfae109a97917628bd77c00c9f9f3e44890e43bf/scripts/release/MACOS-BREW-DISTRIBUTION.md#authenticate-the-first-manual-download).
   Trusted media works for a supervised trial. Public delivery needs an
   authenticated channel independent of GitHub and the build credentials.
2. For the manual route, prepare a **new transitional editor** newer than 0.3.16. The checker verifies
   its ZIP locally without Terminal. This editor works offline and cannot find
   its own successor. Have a verified, strictly newer Setup package and clear
   download instructions ready before directing anyone to the transition.
3. From 0.3.15 and 0.3.16, test the transitional editor's **Verify Irodori
   Setup…** with the downloaded ZIP and matching signature. Back up shared
   folders and quit before installation. Setup checks the OS, existing
   profile, space, bundled Homebrew, command-line tools and conflicts.
   Respect Gatekeeper. Test Cancel, Install, first open and **Register this copy**
   separately. Confirm the new copy runs from
   `~/Applications/Irodori (Homebrew)/Irodori.app`. Test with and without the
   old manual app. Use only the managed copy after registration. Never open older
   code on migrated data.
4. Cover fresh installs and people who skip the transitional release. The
   selector prefers the newest compatible app. Keep an independent entry
   point for eligible older installs. For a newer manual copy, require a
   forward path with a compatible verifier and newer Setup or keep manual
   updates available. Never recommend downgrading to the transitional editor.

**Proceed when** a designated operator can start from the downloaded files,
cancel without changes, complete setup without Terminal, reopen the intended
copy and see the original workspace. Changed, expired or mismatched files,
occupied destinations and interrupted setup have tested recovery instructions.

## 3. Automate the release work

Extend the [resumable release manager](https://github.com/IrodoriApp/Irodori/blob/dfae109a97917628bd77c00c9f9f3e44890e43bf/scripts/release/README.md#resumable-release-preparation).
Add explicit modes for the transitional editor, shared editor and per-OS
Setup. Keep ordinary packaging and its refusal of private builds intact.
Build a separate reviewed distribution path. Rehearsal files stay private.

| Step              | Automated work                                                                                | Owner decision                                             |
| ----------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Prepare           | Build, re-extract, audit licenses and sources, test and record hashes.                        | Review the candidate and evidence.                         |
| Publish downloads | Stage the editor ZIP, sources and checksums. Verify anonymous downloads against tested bytes. | Approve publishing the exact assets.                       |
| Sign              | Prepare each request and verify each response.                                                | Approve signatures in the separate signing session.        |
| Activate          | Deploy both metadata files together. Verify the served pair and supported upgrade paths.      | Approve deployment, then wider enrollment after the pilot. |

Start the automation work using disposable inputs while Setup is in development.
Pin the commit, versions, notes, migrations, public policy and supervisor.
Resume only from matching receipts. Use the existing Finder signer and
revision ledger for discovery. Prepare the enrollment identity, approved
transitions, first-install review and outer Setup signatures in dependency
order. Keep credentials out of CI, builds and agents. Test cancellation and
resumption at each decision without duplicating a release or reusing a revision.

The first managed version has no incoming upgrade authorization. For every
later revision generate fresh signed transitions from **each supported source**,
including skipped versions, and a fresh first-install review. A Linux-only
change or unchanged-download renewal also changes the signed digest. Reject
missing transitions and mixed revisions before publication. Run
[`verify-published --managed`](../scripts/release/MACOS-BREW-DISTRIBUTION.md#authenticated-tap-refresh)
to check `desktop-v1.signed` and `homebrew-v1.json` before recording success.
A client seeing mixed files during deployment should keep
editing and retry safely.

**Renewals are part of the feature.** Track actual expiries in release status.
The [offline Setup package](https://github.com/IrodoriApp/Irodori/blob/dfae109a97917628bd77c00c9f9f3e44890e43bf/scripts/release/MACOS-BREW-DISTRIBUTION.md#private-setup-app)
expires at the earlier of feed expiry or seven days after catalog generation.
This limits new installations. The desktop list and independent first-download
review each last at most 30 days. Automate preparation, reminders and live
verification. Rebuild and recheck Setup per supported OS with a fresh catalog
and approval. Give each refresh a unique immutable name and update the
verifier before shipping the transitional editor. Keep refreshed Setup assets
separate from [published editor releases](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository).
Withdraw stale Setup links. Add a daily read-only expiry check and a
preparation alert with enough time for owner review. Rehearse a renewal
without changing the app. If weekly approvals are unsustainable, review
separate catalog refresh before launch. Keep the seven-day limit intact.

## 4. Prove the online path before opening enrollment

Use an isolated Apple Silicon test system with Apple Command Line Tools,
normal Gatekeeper, a fresh private runtime location, a disposable profile
and tracked photo fixtures. Obtain
approval before attended launches or external publication. The existing
offline trial cannot prove HTTPS delivery.

Qualify **three successive shared editor releases** for manual use as well
as managed startup. After the preceding checks and
separate publication approvals, keep Setup limited to the designated operator.
Use the real versioned GitHub downloads and signed Pages files. Start with
managed release A. Offer B and verify the first upgrade before publishing
the offer for C. Test A directly to C on a second isolated installation.
Keep ordinary ZIP users on manual updates throughout.
If controlled use of the live endpoints is unavailable, use separately pinned
staging builds and credentials for rehearsal. Retain the live acceptance step.

- Verify both routine upgrades restore the selected photo, original bytes,
  edits, history, Redo, checkpoints, settings and offline restart. Check
  quarantine, receipt, exact running identity, workspace and helper health,
  What's New and retained bytes. Include a Homebrew change between releases.
- Separately test a storage migration, warnings across skipped versions,
  interruption, Later, active work, failed saves, low disk space, expired
  metadata, corrupt downloads, concurrent launches and denied relaunch.
  Simulate ten upgrades and compare residual files against clean installs.
- Recover the app and receipt together only after a definite failure before
  granting data access. After access or on uncertainty preserve both copies
  and evidence for review. Never retry a write blindly. Rehearse stopping new
  offers, correcting them with a higher signed revision and preserving existing
  installs. An already authorized offline operation may still finish.

**Open enrollment only for tested systems** after the two
HTTPS upgrades, failure recovery, renewal and independent first install pass.
Record exact artifacts, devices, prompts, timings, skips and remaining gaps
in #224. A successful local trial alone leaves public activation blocked.

## Verification by change

Batch only affected targets with `npm run verify`, one `--target` per ID.
Use the [testing guide](https://github.com/IrodoriApp/Irodori/blob/dfae109a97917628bd77c00c9f9f3e44890e43bf/docs/testing.md#homebrew-supervisor).

- Runtime and ownership — `desktop-update-distribution`, `desktop-update-brew`,
  `desktop-update-enrollment`, `desktop-update-handoff`, `desktop-update-supervisor`.
- First install and consent — `desktop-update-bridge`, `desktop-updates`,
  `desktop-updates-ui`, `desktop-update-brew-ui`, `shutdown-model`, `shutdown-ui`.
- Publisher — `desktop-release-manager`, `desktop-releases`, `desktop-release-keys`,
  `desktop-feed-signer`, `desktop-feed-upgrade`, `verification`.
- Recovery and packaging — `desktop-update-helper`, `desktop-update-supervisor`
  and `desktop-package --foreground` where supported. Add a dedicated foreground
  target for managed startup in the disposable account. Keep the production
  refusal of profile overrides. Record real OS prompts and HTTPS separately
  from simulated tests.
