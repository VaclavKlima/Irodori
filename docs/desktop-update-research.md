# Desktop updates: architecture and release gates

**Decision:** keep installation manual for ZIP and portable downloads. For
explicitly managed Apple Silicon installs, qualify Homebrew Cask instead of
replacing a signed app bundle ourselves. Never silently adopt an existing
copy, install Homebrew, claim a user's downloads or require administrator access.
[Bazzite](https://github.com/IrodoriApp/Irodori/issues/223) has a separate
installation decision. Windows is not a supported download.

The [published 0.3.11 builds](https://github.com/IrodoriApp/Irodori/releases/tag/v0.3.11)
predate discovery. Mac [0.3.13](https://github.com/IrodoriApp/Irodori/releases/tag/v0.3.13)
and [0.3.14](https://github.com/IrodoriApp/Irodori/releases/tag/v0.3.14)
include offline notes but not online checks or enrollment. All require
manual upgrades. No live feed, production key, public cask or in-app
installation is enabled by this work.

For current instructions, see the [release workflows](../scripts/release/README.md#choose-a-workflow)
and [verification targets](testing.md#desktop-updates). For prior experiments,
see [evidence and limits](#evidence-and-limits). The [public Mac release
requirements](../scripts/release/MACOS-BREW-DISTRIBUTION.md#public-release-gates)
remain open.

## What is maintained

- **Build modes** are checked by the [same policy](../scripts/release/desktop-update-build.ts)
  during compilation and packaging. Manual builds optionally check signed
  discovery. The offline Setup bridge verifies local files only. The shared
  candidate requires discovery, enrollment and supervisor pins. The private
  trial requires trial pins, an isolated identity and a reserved version.
- **Main-process modules** live under [desktop-updates](../src/main/desktop-updates/).
  `app.ts` connects Electron to the coordinator. `discovery/` owns signed
  release data and compatibility; `homebrew/` owns managed installation
  and the detached worker; `setup/` verifies the first-install download.
- **Release tooling** derives cumulative highlights and migration warnings
  from the [changelog](../CHANGELOG.md). Only numbered releases enter
  offline notes and the [signed v1 inventory](../scripts/release/README.md#signed-desktop-metadata-v1).
  V1 describes the exact manual packages. It cannot authorize installation.
  The separate [Mac staging workflow](../scripts/release/MACOS-BREW-DISTRIBUTION.md)
  binds a reviewed shared ZIP, installed inventory, supervisor, tap and
  discovery revision to a signed first-install record. The [outer Setup
  signature](../scripts/release/MACOS-BREW-DISTRIBUTION.md#authenticate-setup-before-opening)
  uses a third key and an independently trusted verifier. The selected
  [manual bridge](../scripts/release/MACOS-BREW-DISTRIBUTION.md#offline-manual-setup-bridge)
  supplies that verifier and all three public pins in a one-time manual
  editor download. It cannot authenticate itself. An [independent browser
  check](../scripts/release/MACOS-BREW-DISTRIBUTION.md#authenticate-the-first-manual-download)
  can verify the initial ZIP locally, but its source must be authenticated
  separately from GitHub. [Attended Mac signing and recovery](../scripts/release/MACOS-RELEASE-KEYS.md)
  keeps the same public policy as offline signing. The [Finder signer](../scripts/release/MACOS-FEED-SIGNER.md)
  handles manual feed approval and renewal without granting a build agent
  vault access. Independent recovery and deployment remain owner operations.
- **Electron main** owns [discovery](desktop-integration.md#optional-update-discovery),
  freshness, trusted keys, device preferences and the highest compatible
  stable build. Checks never download packages. Only a trusted action can
  open one of the selected build's versioned GitHub links.
- **Renderer and preload** implement the [optional header action](design/update-placement.md)
  and [offline What's New](using-irodori.md#check-for-updates-and-read-release-notes).
  Release notes survive app switches. First launch without a prior version
  establishes a baseline. No renderer-supplied paths, URLs, keys or commands.
- **Verification** keeps the boundaries separate: [isolated editor tests](testing.md#desktop-updates)
  exercise the managed UI and real saves with an inert installer; the
  [offline Rust fixture](../native/irodori-update-helper/README.md) exercises
  transaction and recovery rules on disposable files; the [Homebrew probe](testing.md#homebrew-download-only)
  verifies an actual HTTPS download and a quarantined cache hit. The
  [supervisor tests](testing.md#homebrew-supervisor) use real process and
  filesystem evidence, not LaunchServices or a real photo library. None of
  these test programs ship in the editor.

## Homebrew enrollment

[Enrollment #242](https://github.com/IrodoriApp/Irodori/issues/242) registers
an **already installed** copy. It does not install Homebrew, add or trust a tap,
run `brew`, download an offer, or change the manual v1 workflow. The proposed
tap is not live. No current public package can enroll.

The [one-command pilot](macos-update-rollout.md#one-command-setup-pilot)
uses a separate cask to deliver **Setup only**. The user must independently
trust that tap before Homebrew loads its Ruby. The private editor cask below
is never offered to the user's existing Homebrew.

1. **Before a first transition**, check the exact release and [shared-folder
   warnings](install.md#before-upgrading), back up the entire folder, finish
   saving and quit the ZIP copy on all devices. Never start an older editor
   on migrated settings. Wait if the new version is older than the installed
   version, lacks compatible sources, or the destination or cask is occupied.
2. The [private Setup app](../scripts/release/MACOS-BREW-DISTRIBUTION.md#private-setup-app)
   verifies its bundled Homebrew and Ruby inputs. Only after approval does it
   create `~/.irodori-updates/homebrew` and install the exact
   `irodoriapp/irodori/irodori` cask in the per-user app directory
   `~/Applications/Irodori (Homebrew)`. Setup leaves any manual copy alone.
   The user may trash the old app after checking the new copy and its edits.
   The private cask and download must be authenticated **before**
   Homebrew evaluates anything. Use the [read-only preflight](../scripts/release/MACOS-BREW-DISTRIBUTION.md#first-install-review)
   before considering installation. Enrollment cannot secure it retroactively.
   Open the managed copy at its exact path, not
   by bundle ID. Respect all macOS approval decisions.
3. In a [separately provisioned build](../scripts/release/README.md#homebrew-registration-files),
   choose **Irodori → Homebrew registration…**. This native command is absent
   from ordinary ZIP, development and isolated-profile launches. Review the
   version and location. **Cancel** is the default. **Register this copy**
   records an opt-in for this installation only. Use the same command to
   **Forget registration** without affecting the cask or application data.

When registration is missing, the managed editor shows registration
instructions and pauses automatic and manual checks. Registering the copy
triggers a check if automatic checks are enabled and respects skipped
versions. Forgetting registration clears the offer. The editor refuses
registration changes during checks and transfers. A pending transfer saved across
sessions also prevents forgetting the copy. The presence of a registration
file alone never authorizes an update.

[Main](../src/main/desktop-updates/homebrew/enrollment.ts) checks the active desktop owner,
normal profile, direct Caskroom link, exact tap, explicit destination and
single app-only receipt. It compares the recipe byte for byte with signed
evidence and checks both the running process and the on-disk bundle against
the installed version’s signed code identity. A newer signed recipe may
coexist with the old identity. No Ruby is evaluated. On confirmation, the
checks run again before changing `homebrew-enrollment.json` in the profile.
That file is a local preference bound to file identities and receipt bytes,
**not a credential or permission to replace anything**.

If evidence disagrees, registration stops. Preserve the app, receipt and
profile. Investigate missing or altered files before retrying. An external
reinstall or restored profile can invalidate the binding. After independent
review and with Irodori closed, retain a copy of the old registration file
outside the profile before explicitly registering afresh. Do not repair a
receipt by hand or delete migration backups. A managed upgrade advances
the binding only after successful health checks.

## Private Homebrew handoff

[#243](https://github.com/IrodoriApp/Irodori/issues/243) connects the existing
update controls and shutdown coordinator to an **optional main-process owner**.
The public entry does not provide one. Even a provisioned build with a registered
copy and two signed identities needs a [separately approved transition](../scripts/release/README.md#homebrew-upgrade-authorization)
for the exact discovery revision and starting version.

- [The editor](../src/main/desktop-updates/homebrew/installer.ts) checks metadata
  without transferring an app or changing the tap. Both managed modes
  [authenticate a second response](../scripts/release/MACOS-BREW-DISTRIBUTION.md#authenticated-tap-refresh)
  and advance only the local recipe after a consented, verified download.
  Failed verification offers a retry, not a ZIP that managed startup would reject.
  An explicit action stages one ZIP under the profile’s
  private `homebrew-cache/downloads`. The size, SHA-256, file identity, cask
  shortcut and quarantine must agree after offline `brew fetch`. A fresh check
  can recover a verified download, never restart consent. Before transfer,
  `pending.json` records the private temporary filename and file and directory
  identities. After interruption a fresh check can reclaim just that partial
  file or its matching published link. A new download still requires consent.
  Unknown files, legacy unrecorded transfers or a pending installation lock
  prevent cleanup. The same-volume 6 GiB reserve is
  a qualification floor, not a measured production space bound.
- [The installation owner](../src/main/desktop-updates/homebrew/owner.ts) locks the
  attempt and subscribes to process exit before saves. It needs both the
  attempt-specific drain receipt and independent exit, within the original
  restart deadline. It rechecks the saved revision, registration, app, receipt,
  signed transition, ZIP and quarantine around backup. Only then may Homebrew
  upgrade the named cask without quitting another app. Verify the resulting
  receipt, strict arm64 seal and quarantine even on command success. On
  uncertainty preserve evidence and stop; never retry the command blindly.

## Private Homebrew supervisor

[#247](https://github.com/IrodoriApp/Irodori/issues/247) implements this
handoff for a separately built, explicitly provisioned Mac pair. **No
shipping installer.** [The private build](../scripts/release/README.md#private-homebrew-supervisor)
pins one kit outside both app trees: worker Node, a self-contained
[offline owner](../src/main/desktop-updates/homebrew/supervisor.ts) and a
[native companion](../native/irodori-update-helper/README.md#apple-silicon-companion).
The editor never evaluates the cask. After separate first-time setup the detached
owner is the only caller of Homebrew; the companion never runs Homebrew. No
service is installed.

1. Before shutdown, verify the private kit, signed offer, enrollment, cached
   ZIP and [runtime trees](../scripts/release/MACOS-BREW-DISTRIBUTION.md#runtime-inventory).
   Acquire the profile lock and native lease. Subscribe to
   the original executable’s process lifetime **before** asking for saves.
   The saved-and-drained receipt must match the live attempt. The supervisor
   then needs an actual macOS exit event, not a closed pipe or missing PID.
2. Verify independent APFS clones of the app and `Caskroom/irodori`, including
   receipt, symlink, modes, file contents and quarantine. Persist `Switching`
   and recheck authorization before the one scoped upgrade. A successful
   command is not proof of installation. Reauthenticate the installed pair,
   ZIP, consented transition, revision and compatible admission protocol.
   For shared candidates the pinned worker also checks the signed installed
   inventory and quarantine on all non-links before launch and data admission.
3. Record `Launching` before requesting the exact URL through `NSWorkspace`,
   with running-app substitution disabled. The new editor blocks before
   settings and library open. Check the launched process and the native
   admission peer, persist `Guarded` and a separate `data.guard`, then
   issue a one-use challenge. Only the matching editor may answer after
   library open, workspace restoration, native mask startup and successful
   HDR and system HEIC capability checks on the Mac. Until
   then, keep both copies and do not advance registration or What’s New.
4. Persist `Healthy` before committing the new local binding. Retire only
   the recorded ZIP, shortcut, pending record and inactive trees. The native
   owner renames the terminal journal to `transaction.completed` under its
   lease, removes the matching installation lock and flushes the profile
   directory before removing that proof. A later normal start can retry
   **terminal cleanup only**, including either side of the lock removal.
   A bare or replaced lock requires review. Never restore an old
   executable after a grant, even if the new editor exits immediately.

**Recovery is conservative.** A verified refusal or observed candidate exit
before admission restores both retained trees, revalidates the old binding
and stops without opening an old editor. The two exchanges are individually
atomic, not one filesystem operation. `Restoring` can reconcile either half.
An interrupted `Switching` can recognize the original pair or launch an
already completed, still-authorized replacement; it cannot repeat an upgrade.
An uncertain cask writer, mixed pair, inconsistent journal, unknown residue,
ambiguous launch or missing health acknowledgement requires review. Preserve
the profile, kit and both trees; if an editor is still open, save work. Never
delete the lock, reset the guard or manually downgrade to force a retry.

## Consent and recovery

The following are acceptance criteria for a **future managed installer**,
not claims about the released app.

1. Verify ownership, platform, architecture, runtime, installed version,
   revision, expiry and package identity. Require independent archive
   authentication in addition to discovery. Use the exact versioned URL,
   restrict redirects, bound bytes and time, and recheck space and trust
   before switching. Allow at most one pending package. Preserve quarantine,
   validate the full inventory, nested code, helpers and notices, and leave
   all macOS approval decisions to the operator.
2. One explicit **Update & restart** can cover a routine transfer for up
   to ten minutes. New work, user input, blur, suspend or document loss
   cancels restart. A verified download is not consent. If any intervening
   release migrates data, show every warning before download and again
   before a separate **Restart & update**. In particular, versions before
   0.3.9 cannot read upgraded edits. [Back up shared folders first](install.md#before-upgrading).
3. Require a fresh, exclusive handoff bound to this installation, offer,
   document, profile and process. Recheck the two-minute final deadline,
   active work and [confirmed saves](shutdown.md). Require both a successful
   drain receipt and independent OS evidence of exit. Ordinary quit, EOF,
   a save retry or task completion never permits replacement.
4. Journal the app and receipt before replacement. Verify the installed
   result independently of command status and relaunch the exact copy.
   Restore a verified backup only on definite failure **before** allowing
   data access. Mark that boundary before opening the catalog or writable
   settings. Never replay a switch or roll back an executable against
   possibly migrated data. Preserve ambiguous state for manual recovery.
5. Require a matching health acknowledgement after workspace restoration
   and essential helper checks. Only then retire the previous build.
   Reclaim owned staging on cancellation, failure, supersession or expiry;
   retry interrupted cleanup without touching running, unrelated or user
   files. Migration backups are not disposable installer files.

---

## Evidence and limits

These are historical results, not current installation instructions. See the
[private rehearsal runbook](../scripts/release/rehearsal/README.md) for the
isolated test account and [distribution evidence](../scripts/release/MACOS-BREW-DISTRIBUTION.md#local-evidence--december-26-2026)
for the separate packaging and signing trials.

### Native replacement without Homebrew

**January 1, 2027 · [#224](https://github.com/IrodoriApp/Irodori/issues/224).**
Three consecutive replacements and a reversal worked on disk. No editor
ran in this comparison. In a [separate VM test](#native-relaunch-in-an-isolated-mac),
macOS blocked the native update after an approved first launch. The
[matched Homebrew trial](#homebrew-relaunch-in-an-isolated-mac) reopened
the same release without a second prompt. Keep public ZIPs manual.

On an M4 Pro, macOS 27.2.1 (26B131), local APFS, Gatekeeper enabled, the
test downloaded four public arm64 ZIPs over HTTPS into a private directory.
The [0.3.13 baseline](https://github.com/IrodoriApp/Irodori/releases/tag/v0.3.13)
matched its published checksum and GitHub asset digest. For 0.3.14–0.3.16,
the release verifier checked sizes and hashes against signed desktop revision
4 using the public key in 0.3.15. All three entries specified manual
installation. The signed file's SHA-256 was
`d1fb9bef6fb5f7d3c8eda71f049f4619da046d58b31781f64bf93c79ddeda5b4`.

The test marked the ZIPs as web downloads through Foundation, extracted with
quarantine enabled and compared each [archive and bundle inventory](../scripts/release/mac-brew-inventory.py).
All four releases used the same bundle ID, no Team ID and distinct ad-hoc
code hashes. The native test used
[FileManager replacement](https://developer.apple.com/documentation/foundation/filemanager/replaceitemat%28_%3Awithitemat%3Abackupitemname%3Aoptions%3A%29)
on one volume with `usingNewMetadataOnly` and `withoutDeletingBackupItem`.
It checked the new bundle and retained backup against their own pre-switch
inventories, strict nested code signatures, file identities of the bundle
and executable, and exact quarantine bytes by path on every non-link.

| Transition      | Incoming entries | Quarantined non-links | Replacement call |
| --------------- | ---------------: | --------------------: | ---------------: |
| 0.3.13 → 0.3.14 |           16,624 |                16,610 |            10 ms |
| 0.3.14 → 0.3.15 |           16,624 |                16,610 |             9 ms |
| 0.3.15 → 0.3.16 |           16,621 |                16,607 |             8 ms |

These are single helper calls, excluding transfer, extraction, checks and
startup. The test restored 0.3.15 before any launch or data access and
reapplied 0.3.16. An APFS exchange of 0.3.13 and 0.3.14 and its reversal
also passed. These checks cover deliberate reversal only. Crash recovery,
save and shutdown, migration and restart remain untested here.

**Same downloads, different installers.** A separate offline Homebrew
7.0.18 comparison installed 0.3.15 and upgraded to 0.3.16 from the same
ZIPs with a disposable home, prefix, cache and local cask. It kept the
[outer directory](https://github.com/Homebrew/brew/blob/7.0.18/Library/Homebrew/cask/artifact/moved.rb#L263-L273).
FileManager replaced it. Both replaced the executable, preserved quarantine
and produced the expected 0.3.16 inventory and code hash.

- [Apple's distribution check](https://developer.apple.com/forums/thread/706442)
  returned exit 70 for both methods. The native candidates carried an
  ad-hoc signature warning and a fatal missing notarization ticket.
  Independent uncached `spctl --assess --type execute` checks rejected
  both 0.3.16 copies (exit 3).
- Neither copy had a user-approved starting installation. These diagnostic
  checks cannot predict the prompt after an approved first launch. The
  [earlier attended cask trial](https://github.com/IrodoriApp/Irodori/issues/237)
  used different local builds and reported a changed signer. Homebrew
  [checks signer continuity](https://github.com/Homebrew/brew/blob/7.0.18/Library/Homebrew/cask/upgrade.rb#L325-L348)
  before transferring approval. The earlier success does not establish a
  cause or a general exception for Homebrew.

**Other routes.** [Apple's replacement guidance](https://developer.apple.com/documentation/security/updating-mac-software)
addresses code-signing cache integrity. It provides no publisher identity.
[Notarization](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
requires a suitable Developer ID signature. The
[fee waiver](https://developer.apple.com/help/account/membership/fee-waivers/)
excludes individuals and single-person businesses. Open-source licensing
alone does not qualify a project.

A source review of [Sparkle 2.11.2](https://github.com/sparkle-project/Sparkle/releases/tag/2.11.2)
found that the stock installer still [tries to remove quarantine](https://github.com/sparkle-project/Sparkle/blob/2.11.2/Autoupdate/SUPlainInstaller.m#L48-L55),
can [install on ordinary quit after dismissal](https://github.com/sparkle-project/Sparkle/blob/2.11.2/Sparkle/SPUUserDriver.h#L208-L224)
and [starts cleanup after requesting relaunch](https://github.com/sparkle-project/Sparkle/blob/2.11.2/Autoupdate/AppInstaller.m#L848-L866).
An external backup alone cannot satisfy the consent and quarantine rules.

**What would change the decision.** A reviewed installer must first preserve
the [consent and recovery requirements](#consent-and-recovery). Before a
visible trial, obtain separate approval and prove isolation even if launch
arguments are lost. Public builds share the normal [profile](../src/main/app-identity.ts).
Use fresh disposable accounts or VM snapshots, no other Irodori copy and
only tracked fixtures. Test each method independently with the same releases
and an operator-approved baseline. Record the first and subsequent prompts,
exact running version and path, quarantine, saved edits and recovery on denial.
Stop at a new approval requirement, a translocated launch or ambiguous state.
Never replace a Homebrew-managed app from a separate installer.

### Native relaunch in an isolated Mac

**Replacement passed. Automatic relaunch failed.** Approving 0.3.15 once
did not let the native installer reopen 0.3.16 without another security
decision in this test.

On January 1, 2027, a separate offline macOS 27.3.1 (26C91) guest on
Apple Silicon had Gatekeeper enabled, an empty account and no other
Irodori installation. The host verified the public arm64 ZIPs for 0.3.15
and 0.3.16 against signed desktop revision 4 and attached them on read-only
media. The guest used Foundation's
[quarantine properties](https://developer.apple.com/documentation/foundation/urlresourcekey/quarantinepropertieskey)
to mark both ZIPs as web downloads with the original GitHub URLs and
extracted them with `ditto --qtn`. This simulated download provenance.
The guest did not exercise a browser, online checks or a shipping updater.

In preliminary copies, Launch Services reported activity while macOS was
still verifying 0.3.15. A programmatic move into the user's Applications
folder produced a temporary App Translocation path during assessment.
macOS then displayed **“Irodori” Not Opened**. Neither an open request nor an
entry in the running-app list establishes a successful launch. The test
discarded those copies without granting an exception.

On a fresh copy, Finder moved the extracted 0.3.15 app into a new folder
which the operator named `~/Applications`.
The helper rechecked the complete inventory, strict nested code signature
and 16,610 quarantine marks. macOS blocked the first launch. The callback
reported status zero with no bundle identity and PID −1. With the owner's
permission, test automation completed **Open Anyway** only for that copy
in the guest. The empty editor displayed 0.3.15. The helper verified the live
executable under `~/Applications/Irodori.app` and code hash
`73bfa913c2c8c104ed137376406c9614bfa696b0`, observed normal quit and
checked that the executable was no longer in use.

After a separate test confirmation, the native helper used the FileManager
options above. It verified the installed 0.3.16 tree and strict nested
signature, code hash `0eb1ff01f4881d2a92b35f9ca1be58d8d15cc349`, all
16,607 quarantine values byte for byte and the retained 0.3.15 backup.
The helper requested the exact installed URL through Launch Services with
application substitution disabled. A temporary path appeared during
assessment. macOS showed **“Irodori” Not Opened** again. After **Done**,
the callback had no bundle identity, installed path or usable PID. No
0.3.16 approval, retry or rollback followed. The VM shut down cleanly.

This rules out a prompt-free update for this pair and method under the
tested conditions. A verified backup alone does not demonstrate recovery.

### Homebrew relaunch in an isolated Mac

**0.3.16 opened without a second security prompt.** On January 1, 2027,
a fresh offline macOS 27.3.1 (26C91) guest used the same public ZIPs,
signed revision 4, read-only media, simulated web-download quarantine
and Launch Services checks as the [native trial](#native-relaunch-in-an-isolated-mac).
Gatekeeper stayed enabled. Homebrew managed both versions from the start
in `~/Applications`. It never took over a Finder installation.

The test used Homebrew 7.0.18 in a private prefix, portable Ruby 4.0.10,
a local tap, a preloaded signed catalog and a separate Apple-signed Git
executable for the experiment. No Xcode or Command Line Tools installation
was needed in the guest. The harness placed each quarantined ZIP in the
download cache and checked each cask receipt against its local tap commit,
version and app path. Timings cover the offline scripts including receipt
checks and initial runtime setup, excluding the full app checks and launch.

| Guest operation   |   Time | Verified entries | Quarantined non-links | First launch of that version |
| ----------------- | -----: | ---------------: | --------------------: | ---------------------------- |
| Install 0.3.15    | 17.0 s |           16,624 |                16,610 | Blocked until Open Anyway    |
| Upgrade to 0.3.16 | 19.4 s |           16,621 |                16,607 | Opened without intervention  |

Both installations passed strict nested signature and inventory checks.
Every quarantine value matched the corresponding ZIP's timestamp, agent
and event ID. The flags were `0081` on each ZIP and `0181` on the installed
app directory and executable before launch.

- **First open.** macOS blocked 0.3.15. The callback reported status zero,
  no identity and PID −1. With the owner's permission, test automation used
  **Open Anyway** only for this copy. The empty editor displayed 0.3.15.
  The helper confirmed the installed executable path and live code hash.
  The directory and executable now had flags `01c1`. After normal quit and
  confirmed exit, the helper made a separate APFS backup and verified it
  before and after the upgrade, including every quarantine value.
- **Upgrade.** Homebrew retained the app directory's file ID and replaced
  the executable. It [warned that the signer changed](https://github.com/Homebrew/brew/blob/7.0.18/Library/Homebrew/cask/upgrade.rb#L474-L493).
  Independently, 0.3.16 failed the 0.3.15 designated code requirement
  (−67050). Each version matched its own expected code hash.
- **Relaunch.** Launch Services returned the correct bundle ID, installed
  path and a new PID. The helper matched that process to the 0.3.16 code
  hash above. The editor displayed **What’s new in 0.3.16** and the version
  in its status bar. The directory and executable still had flags `0181`.
  The editor quit normally and the VM powered off cleanly.

The two methods gave different launch results. This comparison does not
isolate the cause or show that Homebrew transferred approval. In particular,
the running 0.3.16 copy lacked the `01c1` flags seen on the approved baseline.
The [next trial](#two-consecutive-homebrew-upgrades) tested an upgrade
from that state without granting another exception.

### Two consecutive Homebrew upgrades

**Both updates reopened the editor without another security prompt.**
On January 1, 2027, a fresh offline macOS 27.3.1 (26C91) VM kept the same
account, profile, private Homebrew 7.0.18 installation, local tap and app
path for all three versions. Gatekeeper stayed enabled. The public Apple
Silicon ZIPs matched signed revision 4. The test repeated the [cask and
quarantine checks](#homebrew-relaunch-in-an-isolated-mac) with verbose
logging and simulated web-download quarantine.

| Guest operation | Script time | Verified entries | Quarantined non-links | First launch of that version |
| --------------- | ----------: | ---------------: | --------------------: | ---------------------------- |
| Install 0.3.14  |      17.7 s |           16,624 |                16,610 | Blocked until Open Anyway    |
| 0.3.14 → 0.3.15 |      20.0 s |           16,624 |                16,610 | Opened without intervention  |
| 0.3.15 → 0.3.16 |      19.6 s |           16,621 |                16,607 | Opened without intervention  |

Times include receipt checks and initial runtime setup where applicable.
They exclude downloads, full inventory checks, backups and relaunch.
Only 0.3.14 received **Open Anyway**, with the owner's permission. Its live
code hash was `739d5ae7e1c9f6f8285bae153fb54042c3d78580`. The app directory
and executable flags changed from `0181` to `01c1` on approval.

- **First upgrade.** Homebrew warned of a signer change. The directory
  and executable flags stayed `0181` through launch and quit of 0.3.15.
  The second upgrade therefore started from a copy that had never
  received **Open Anyway**.
- **Second upgrade.** Homebrew [reported](https://github.com/Homebrew/brew/blob/7.0.18/Library/Homebrew/cask/upgrade.rb#L474-L501)
  “irodori wasn't quarantine approved so not approving now. macOS may
  prompt at next launch.” The running 0.3.16 copy still had flags `0181`.
  This run does not establish why macOS allowed either launch.

After each normal exit, the operator started the next update in the lab
helper. Both upgrades retained the directory ID, replaced the executable
and passed receipt, inventory, quarantine and strict signature checks.
Each new app failed its predecessor's designated requirement (−67050).
Both backups passed revalidation. Launch Services opened each expected
version at `~/Applications/Irodori.app` with the correct live code hash.
The editor displayed the matching version and release notes both times.
The editor quit normally and the guest powered off cleanly.

The lab used an empty library. The [non-trial supervisor](../native/irodori-update-helper/src/brew/main.rs)
now uses `~/.irodori-updates/homebrew` and a [different managed app path](../native/irodori-update-helper/src/brew/supervisor.rs).
This run did not exercise the editor's update handoff, HTTPS delivery,
restoration of edits or recovery of both the app and its receipt.

### Earlier trials

December 2026, Apple M4 Pro, macOS 27.2.1, APFS, Gatekeeper enabled:

- [Direct bundle exchange](https://github.com/IrodoriApp/Irodori/issues/224)
  failed at Gatekeeper relaunch. The original required an explicit repair.
  [Stock Sparkle](https://github.com/IrodoriApp/Irodori/issues/230) did
  not preserve quarantine, and [Finder](https://github.com/IrodoriApp/Irodori/issues/229)
  required manual installation. None is a fallback for a failed cask update.
- [Private editor trial decision #234](https://github.com/IrodoriApp/Irodori/issues/234):
  **stop before launching the editor with Sparkle 2.11.0**. In 17 loopback
  information checks, the delegate vetoed nine differences from the signed
  offer; no ZIP was requested. The [stock installer](https://github.com/sparkle-project/Sparkle/blob/bef2743ccad93e1c04e70c44cd80252d90d2637f/Autoupdate/AppInstaller.m#L754-L771)
  can advance on ordinary quit and start cleanup before editor health.
  Reconsider only if one owner can retain the verified download, preserve
  quarantine, require fresh restart consent and recover independently.
- [One-click prototype #235](https://github.com/IrodoriApp/Irodori/issues/235):
  one trusted action reached strict shutdown in the hidden editor. A failed
  save kept it open; retry did not install. Two isolated roots on this Mac
  staged the **same** 821,525,799-byte editor ZIP with separate enrollment
  records. Only inert fixtures exercised the APFS exchange, interruption
  and recovery. No packaged editor was launched in this experiment.
- [Attended Homebrew upgrades #236](https://github.com/IrodoriApp/Irodori/issues/236):
  a disposable Electron app, not Irodori, needed initial approval in a
  Standard account. With Homebrew 7.0.18, both loopback upgrades retained
  quarantine on 607/607 entries and reopened without another Gatekeeper
  prompt. Click to ready took 45.565 s and 10.158 s. The first included
  declining Python’s local network request. Homebrew removed its backups
  before app health; the independent copies were verified, not restored.
- [Two private editor upgrades](https://github.com/IrodoriApp/Irodori/issues/237)
  via isolated Homebrew 7.0.18 reopened automatically after one initial
  approval. Both retained quarantine on all 16,623 entries, RAW edits, five
  history snapshots, checkpoint, workspace, SDR preference and originals.
  Download event to ready: 52.183 s (0.3.9 → 0.3.10) and 39.248 s
  (0.3.10 → 0.3.11) with **local ZIPs**. The retired `mac-brew-package.ts`
  built the kit; `brew-helper.py` ran `prepare`, `install 0.3.9` and
  `report 0.3.11` after quit. Both accounts removed their test trees.
  A [separate rehearsal](https://github.com/IrodoriApp/Irodori/issues/237#issuecomment-7874608849)
  restored the preceding app and receipt after simulated launcher non-dispatch,
  not after ambiguous dispatch or data access.
- [Download qualification](https://github.com/IrodoriApp/Irodori/issues/238)
  verified the real 0.3.6 ZIP through the private cache without installing
  it. A separate benchmark reduced median full verification from 4.080 to
  2.688 s per private bundle, not per restart. The experiments used
  disposable keys and do not establish production publisher identity.
- [Handoff qualification](https://github.com/IrodoriApp/Irodori/issues/243)
  exercised one actual Homebrew 7.0.18 upgrade of inert fixtures, 1.2.3 → 1.2.4.
  The ZIP stream was local; the harness supplied registration and observed a
  separate test process exit. Both the replacement and independent APFS backup
  matched their receipts, files, modes and arm64 signatures, with quarantine on
  9/9 entries each. Neither was launched. [Regression tests](testing.md#homebrew-handoff)
  cover the running copy separately with a simulated cask operation.
- [Supervisor qualification](https://github.com/IrodoriApp/Irodori/issues/247)
  used disposable keys, an inert signed source, a fixture source receipt and
  a 13,948-byte local target ZIP. A tagged Homebrew 7.0.18 in a private prefix
  fetched from cache (890 ms) and upgraded 1.2.3 → 1.2.4 (1,629 ms). With
  launch refusal **simulated**, the native transaction restored the verified
  original app, receipt bytes, link and registration, and removed the staging
  and lock. A cache miss refused HTTPS. A separate unversioned Homebrew
  export produced an unacceptable receipt; the supervisor kept both copies.
  The harness supplied the disposable runtime and dispatch adapter, not the
  shipping prefix, a live feed or LaunchServices. A quarantined dummy process
  did not reach admission before the test timeout. Only a **locally built,
  unquarantined** non-GUI process completed the health exchange. This is not
  evidence of Gatekeeper acceptance or a successful packaged editor restart.
- [Integrated trial preparation #251](https://github.com/IrodoriApp/Irodori/issues/251)
  brings the three private changes onto `563d69d`. The [trial kit](../scripts/release/rehearsal/README.md)
  uses the actual editor and native supervisor with a separate bundle ID,
  isolated paths, three synthetic versions of the same HEIC-enabled tree
  and two signed **local** transfers. No signing key is retained. The
  ordinary Mac wrapper rejects these packages. The [disk rehearsal](../scripts/release/rehearsal/README.md#disk-rehearsal--december-20-2026)
  installed the first editor and completed both real Homebrew upgrades
  with verified receipts and quarantine. It did not launch an editor.
- [Attended supervisor trial](../scripts/release/rehearsal/README.md#attended-trial--december-26-2026):
  after initial Gatekeeper approval, both packaged **local** updates
  (0.251.1 → 0.251.2 → 0.251.3) reopened without another macOS security
  prompt. The operator confirmed What’s New opened automatically both times.
  Both updates passed live identity, receipt, health and cleanup checks.
  The final closed-store report matched the original edits, Redo position,
  checkpoint, workspace, SDR preference and photo hashes. This was not
  a live tap, public release, migration or failure-recovery trial.
- **GitHub download, December 26:** the [fetch-only probe](testing.md#homebrew-download-only)
  verified the [0.3.14 Mac ZIP](https://github.com/IrodoriApp/Irodori/releases/download/v0.3.14/Irodori-0.3.14-macos-arm64.zip)
  (821,347,205 bytes) against the [release checksum](https://github.com/IrodoriApp/Irodori/issues/254)
  in 22.954 s. Homebrew 7.0.18 reused the same quarantined cache file in
  2.199 s. The probe used a disposable signed manual inventory with history
  from the release tag `efd79c9`. It did not extract, install or launch the
  editor. The public feed returned HTTP 404. Neither tagged editor includes
  the managed handoff, so 0.3.13 → 0.3.14 is **not** an in-app upgrade path.
  The local restart and public download checks are separate results.
- [Distribution rehearsal #257](../scripts/release/MACOS-BREW-DISTRIBUTION.md#local-evidence--december-26-2026)
  integrated the 0.3.14 tree, signed and reverified a disposable first-install
  record, then installed the staged cask in a private prefix from the verified
  local cache. The 16,625-entry signed inventory matched before and after the
  install. No packaged editor launch, real profile, live tap or HTTPS upgrade.
- [Setup and refresh #258](../scripts/release/MACOS-BREW-DISTRIBUTION.md#private-setup-and-refresh-rehearsal)
  exercised first install and a local cask upgrade with two full-size ZIPs.
  A separate registered fixture exercised signed discovery through automatic
  tap publication. This rehearsal did not exercise the native confirmation.
- [Attended native Setup and automatic refresh #259](../scripts/release/rehearsal/README.md#attended-native-setup-and-automatic-refresh--december-26-2026)
  verified Cancel, Install and separate registration in a Standard account.
  After initial Gatekeeper approval, both **local** updates refreshed the cask
  and reopened the editor without manual intervention or another prompt.
  What’s New stayed open across an app switch on the final version. The
  strict report flagged a history hash change: the operator used Undo and
  Redo. Only the RAW revision counter differed; the saved edits, snapshots,
  checkpoint, workspace, SDR and originals matched.

[Cleanup #240](https://github.com/IrodoriApp/Irodori/issues/240) retired the
direct adapter and account-specific handoff tools. The pre-cleanup worktree
is preserved in the original local clone on `archive/desktop-update-research-240`
(`da21d08`). Inspect it with `git show archive/desktop-update-research-240:docs/desktop-update-research.md`;
do not merge it into the release branch or publish its trial builds.

**Next gate:** [Mac qualification #224](https://github.com/IrodoriApp/Irodori/issues/224)
requires independent authentication of the initial bridge release and its
publisher, plus review of the supervisor and Homebrew runtime. Then qualify
the [downloaded Setup app and signed HTTPS service](../scripts/release/MACOS-BREW-DISTRIBUTION.md#public-release-gates)
with two consecutive upgrades between eligible managed releases. Verify OS
prompts, quarantine, concurrent launches, post-migration safety, recovery
and retained bytes. The local trial and the public ZIP download are not
an end-to-end HTTPS upgrade.
