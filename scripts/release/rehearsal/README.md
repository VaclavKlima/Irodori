# Private Homebrew editor trial

**Preparation is not permission to launch.** This offline trial for
[#224](https://github.com/IrodoriApp/Irodori/issues/224) builds on the
[native Setup and automatic refresh trial](https://github.com/IrodoriApp/Irodori/issues/259).
Never publish the handoff, tap, ZIPs, feeds or keys.
Use a fresh disposable **Standard** account on an Apple Silicon Mac with
macOS 27, local APFS, normal Gatekeeper and the Xcode command line tools.
The updater runs as that user and requires no existing Homebrew, Apple Account
or personal photos. Installing Apple's tools and creating the account are
separate administrator tasks. Gatekeeper can also require administrator
approval for the initial launch. The private prefix is a Homebrew Tier 3
configuration.

## Prepare without launching

Use the #224 integration checkout with the private runtime provisioner.
The [trial base](../../../src/main/desktop-updates/homebrew/layout.ts) must
match the package version and the latest real changelog entry (currently
0.3.16). Keep the complete release history when moving that pin.
With [native prerequisites](../../../docs/install.md#native-prerequisites),
Python 3.12, Node 24, cached npm/Electron and locked Cargo inputs, local
Homebrew tag `7.0.18` and at least 12 GiB free after setup:

```sh
python3.12 scripts/release/linux-sources.py artifacts/desktop-distribution-inputs
node scripts/release/rehearsal/mac-brew-trial.ts
```

Leave all update build variables unset. Do not run another build or verification
at the same time. Record the printed `artifacts/brew-trial-*/IrodoriTrial.tar`
path, SHA-256 and **earliest** expiration (including the Homebrew catalog).
Finish the session before that deadline. Rebuild with new keys if expired.
Rebuild normally before using
`out/` again; a trial build is not a development or public package.

- The [builder](mac-brew-trial.ts) reads the pinned Homebrew Git objects
  without copying the checkout, taps or configuration. It downloads Homebrew's
  signed macOS API catalog and the pinned arm64 Ruby 4.0.10 bottle via HTTPS.
  The editor transfers **local** ZIPs, not GitHub assets. The two disposable
  Ed25519 signers stay in memory. Compare the handoff digest over an independent
  trusted channel before running anything from it.
- The three synthetic versions `0.251.1 → 0.251.2 → 0.251.3` are independently
  packaged from the same sources, with real cumulative offline notes plus
  clearly marked trial entries. They do not represent releases or migrations.
  Each uses `io.github.vaclavklima.Irodori.BrewTrial`, the original main entry,
  and the same pinned standalone owner and native companion. The [private
  wrapper](mac-brew-trial-package.py) shares the release seal and extraction
  audits; the public wrapper rejects the private identity.
- The editor expects the account's exact `~/IrodoriTrial` tree. It redirects
  the profile **before** the single-instance lock, rejects profile switches
  and runs no public update transport. Only the exact next signed announcement,
  [refresh evidence](../MACOS-BREW-DISTRIBUTION.md#authenticated-tap-refresh)
  and ZIP are available. The final editor sees only its current announcement.
- The [native Setup app](../MACOS-BREW-DISTRIBUTION.md#private-setup-app)
  uses the same verifier, confirmation, install and receipt checks as the
  private shared candidate, compiled for the trial identity and paths.
  The ordinary publisher rejects these builds. Neither setup nor the editor
  accepts a runtime switch to select the trial. The trial does not use a
  public feed or the normal `/opt/homebrew` installation.
- The [operator](mac-brew-trial-operator.ts) verifies the media and records the
  closed-store baseline. Only Setup can create the runtime and install a
  cask. The operator cannot enroll or launch an editor. Do **not** mix this
  kit with the earlier command-line trial.

## Operator handoff — only after separate approval

1. Arrange a private transfer of **only** the newly verified tar. Before
   extraction require `~/IrodoriTrial` to be absent, even as a dangling link.
   Allow at least 13 GiB free with the tar already on disk. Set `archive` to
   its absolute path and `expected` to the independently recorded digest.
   Run as the active Standard user. Stop at any error. If continuing with an
   agent in this account, let it do the extraction and checks; don't run
   the commands twice.

   ```sh
   set -eu
   umask 077
   cd "$HOME"
   test "$(/usr/bin/stat -f %u /dev/console)" = "$(/usr/bin/id -u)"
   case " $(/usr/bin/id -G) " in *" 80 "*) exit 1 ;; esac
   test ! -e IrodoriTrial && test ! -L IrodoriTrial || exit 1
   printf '%s  %s\n' "$expected" "$archive" | /usr/bin/shasum -a 256 -c -
   /usr/bin/tar -xf "$archive" -C "$HOME"
   cd "$HOME/IrodoriTrial"
   trial() {
     /usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin HOME="$HOME" \
       "./Irodori Setup.app/Contents/Resources/node" operator.mjs "$1"
   }
   trial check
   ```

2. Review the identities and `inputs/0.251.*/Casks/irodori.rb` recipes.
   Run `trial before-install` to check the signed first install, bundled
   runtime and OS catalog. It must leave `~/IrodoriTrial/.irodori-updates`,
   app, profile, trust, tap and receipt absent. Stop before opening anything
   unless that check and the independent archive check passed.
3. Open `~/IrodoriTrial/Irodori Setup.app` in Finder. Record initial macOS
   prompts separately. Confirm it shows a new installation of **0.251.1**
   in `~/IrodoriTrial/Applications/Irodori (Homebrew)` and the private runtime
   at `~/IrodoriTrial/.irodori-updates/homebrew` with the single cask
   `irodoriapp/irodori/irodori`. Choose **Cancel**. After Setup quits,
   `trial before-install` must still pass. Reopen that exact Setup app;
   only if you approve this plan, choose **Install**. Keep the editor closed.
   After Setup reports success and quits, run `trial installed`. Require a
   verified install, no registration or launch marker and no staged upgrade.
4. Open only `~/IrodoriTrial/Applications/Irodori (Homebrew)/Irodori.app`
   by its exact path. Record initial OS prompts separately; any initial
   decision belongs to the operator. Check the version and choose **Irodori
   → Homebrew registration… → Register this copy**. Open only the supplied
   `~/IrodoriTrial/Photos` folder. View both photos; select only `sony-zv1.ARW`
   in Editor. Select **SDR** explicitly, even if Auto already shows SDR.
   In **Light**, enter Exposure **0.50** and press Return. Wait for Undo to
   become available, then enter Contrast **20** and press Return. In
   **Versions → Save checkpoint…**, save a checkpoint named `before`.
   Wait for it to appear. Click **Undo photo edit** once. Check that
   Exposure is still +0.50, Contrast is 0 and Redo is available. Let saves
   finish. Quit normally, run `trial baseline` and reopen that same path.
   This setup quit must not install anything.
5. If needed, click the version at the bottom right and choose **Check for
   updates** to refresh the offer after registration. The native macOS About
   window only shows the version. Click **Update & restart** once. Leave the app in front
   and idle. Record click-to-ready time, any prompts, executable path, version,
   automatic reopening, restored RAW selection, SDR, edits, checkpoint and
   Undo/Redo availability. Confirm **What’s new** opens once and stays open
   across an app switch. Dismiss it deliberately. Do not edit or invoke
   Undo or Redo before `trial report`. Each action advances the saved
   revision even if the pair returns to the same settings.
6. After the first successful relaunch, while 0.251.2 is still open, run
   `trial next`. This **read-only** check verifies health, registration,
   receipt, the installed inventory, the automatically published refresh
   bytes and cleanup. No `brew update` or manual recipe change. Manually
   check for updates if the daily check is not due, repeat step 5, then check
   that 0.251.3 offers no newer version. Quit normally and run `trial report`.
   It compares the closed catalog, workspace, history, cursors, checkpoint
   and preference evidence to the baseline and checks the originals. Record
   the observed results separately; the report cannot establish the prompts,
   focus or click count.
7. Only after a successful report, reopen 0.251.3 offline. Confirm that
   **What’s new** stays closed. Redo should restore Contrast +20 and Undo
   should return it to 0 with Exposure +0.50 unchanged. Quit normally.

**Stop on unexpected prompts, repeat approval, unverified paths, extra clicks,
timeouts or ambiguity.** Do not remove quarantine, change security settings,
use `sudo`, run another upgrade, reopen an older editor or remove recovery
files. Save any open work. Preserve both trees, profile, logs and journal for
[manual review](../../../docs/desktop-update-research.md#private-homebrew-supervisor).
The inventory compares contents, types, link targets and executable status;
quarantine is required on all non-links. This is not a production publisher
or runtime audit, network isolation, or proof of HTTPS delivery.

After review, quit all trial processes. Verify only the known trial files
are present, record retained sizes and free space, and remove the disposable
account's trial tree and the exact transferred and build archives. Never
delete a user profile, normal prefix, manual copy or unrelated shared file.

---

## Historical evidence

The reports below describe earlier kits. They are not additional steps in
the [current operator handoff](#operator-handoff--only-after-separate-approval)
or evidence of [public release readiness](../MACOS-BREW-DISTRIBUTION.md#public-release-gates).

## Native Setup preparation — December 26, 2026

On Apple Silicon macOS 27.2.1 (26B131), Gatekeeper enabled, the private
builder produced a fresh, ad-hoc signed `io.github.vaclavklima.Irodori.TrialSetup`
and three isolated editors. The normal wrapper rejected each editor and
the normal distribution verifier rejected the trial version. After a fresh
extraction the Setup seal, all three 16,625-entry ZIP inventories, both
signed refresh responses and both local archive streams verified. The last
editor's transport refused further refreshes and downloads. The Setup worker
and runtime preparation refused the build account without creating a prefix
or profile. The default editor build contained no trial root, registration,
supervisor or Homebrew metadata endpoint.

The [16-target background selection](../../../docs/testing.md#homebrew-supervisor)
passed all ten stages in 165.74 s, with 1,311 tests passed, zero failures
and 36 Linux-only `native-raw-executable` skips (exit 2). The hidden editor
restarts use a simulated installer. The following session tested the actual
installer and relaunches separately.

## Attended native Setup and automatic refresh — December 26, 2026

[Trial #259](https://github.com/IrodoriApp/Irodori/issues/259) used the
`cb0fea1` kit in a Standard account on an Apple M4 Pro, macOS 27.2.1
(26B131), APFS, with Gatekeeper enabled and private Homebrew 7.0.18.
Unlike the earlier command-line trial below, Setup installed the first
editor and the registered editor refreshed its own cask both times.

**Operator observations.** The operator reviewed the destination, canceled
Setup, reopened it and chose Install. Gatekeeper required approval on the
first launch of 0.251.1. The operator registered that copy separately.
Both **Update & restart** actions (0.251.1 → 0.251.2 → 0.251.3) reopened
Irodori with the photo and edits restored, without another security prompt
or manual launch. What’s New opened on both updates and stayed open across
an app switch on 0.251.3. The final check offered no newer version.
Click-to-ready times were not recorded.

**Independent checks.**

- `trial before-install` passed after Cancel. `trial installed` verified
  0.251.1 before any launch or registration. An ordinary quit with an
  update available left 0.251.1 installed. `trial baseline` then captured
  the closed workspace with explicit SDR.
- Both new processes ran from the expected path with the expected code
  identity. All three seals, receipts, 16,625-entry inventories and
  quarantine checks passed. Both refresh files matched the signed local
  inputs. The tap stayed at its initial Git commit while the working
  recipe advanced. Registration and launch state advanced; no pending
  download, backup, journal or install lock remained.
- **`trial report` failed only on `historyHash`.** The operator confirmed
  using Undo and Redo once each after the baseline. The RAW revision went
  from 3 to 5. A read-only comparison reproduced the exact baseline hash
  by changing only that counter in memory. Neither the saved data nor
  the baseline was rewritten. Both originals matched the fixtures byte
  for byte. The `Before` checkpoint, SDR and sole selection `sony-zv1.ARW`
  matched. The RAW cursor remained at index 1 of three snapshots (Exposure
  +0.50, Contrast 0, Redo +20). SQLite `quick_check` returned `ok` for
  both catalog 34 and folder settings 22.

After review, the disposable tree (5,007,932 KiB) and the single handoff
tar (2,737,224 KiB) were removed. Free space increased by 4.79 GiB and
2.67 GiB respectively. No cask or tap was added to the host Homebrew.
These **local** transfers used disposable keys and unchanged storage
formats. [Public distribution, migration and recovery](../MACOS-BREW-DISTRIBUTION.md#public-release-gates)
remain unqualified.

## Disk rehearsal — December 20, 2026

The following two reports describe the earlier [#251](https://github.com/IrodoriApp/Irodori/issues/251)
kit with command-line installation and manually staged recipes. They are
not evidence of attended native Setup or automatic refresh.

Apple M4 Pro, macOS 27.2.1 (26B131), APFS, Gatekeeper enabled. A disposable
disk harness used the extracted kit's tagged Homebrew 7.0.18, portable
Ruby 4.0.10, local catalog, signed recipes, ZIPs and supervisor pins. The
harness supplied the scratch paths and called the commands itself. The
operator's read-only `check` passed; its other commands refused this account.

| Private build |   ZIP bytes | Cached fetch | Install or upgrade |
| ------------- | ----------: | -----------: | -----------------: |
| 0.251.1       | 821,279,104 | During setup |           16.364 s |
| 0.251.2       | 821,279,139 |      1.130 s |           35.813 s |
| 0.251.3       | 821,279,154 |      1.415 s |           28.170 s |

Both transfers used the trial's streaming transport and the normal download
verifier. Each installed tree matched its 16,624-entry extracted inventory,
quarantine on non-links, arm64 identity, strict seal, supervisor admission
file and real cask receipt. These are command timings under concurrent
machine load, **not** click-to-ready measurements. No Standard-account
setup, registration, editor launch, migration or supervisor-driven restart
was attempted on these packages. The [background targets](../../../docs/testing.md#homebrew-supervisor)
tested the hidden editor and the detached transaction separately (1,258
passed, 0 failed, 36 Linux-only RAW skips in 181.79 s). The final build
also remaps Rust paths and bounds the trial ZIP stream; the transfer test
and package checks passed after those changes.

## Attended trial — December 26, 2026

**Both supervised upgrades reopened the editor.** The operator confirmed
that What’s New opened automatically on both 0.251.2 and 0.251.3, with no
additional macOS security prompts after the initial Gatekeeper warning
and approval of 0.251.1. Gatekeeper stayed enabled. This was a fresh kit
from `9ba6a20` built in the Standard account on the same M4 Pro, macOS
27.2.1 (26B131), APFS, with private Homebrew 7.0.18. It did not reuse the
December 20 archives or keys.

- `trial check` and `trial setup-trusted-cask` passed. The first registration
  attempt left no marker. Repeating registration and keeping the editor in
  front succeeded; the reason for the first result is unknown. Ordinary
  quit left 0.251.1 installed. `trial baseline` passed before reopening.
- 0.251.1 → 0.251.2 and, after `trial next`, 0.251.2 → 0.251.3 used signed
  local ZIPs. Each new process ran at the exact trial path with the expected
  arm64 code hash. The installed seal, 16,624-entry inventory, quarantine
  on non-links, cask receipt and tap commit matched. Registration and the
  successful launch marker advanced after health. Neither attempt left a
  pending ZIP, shortcut, backup, guard, journal or install lock. The final
  signed revision contained only 0.251.3, so there was no newer build.
- After normal quit, `trial report` matched the baseline. Both originals,
  the edit history and the `Before update` checkpoint had unchanged hashes.
  The editor retained only `sony-zv1.ARW` as the active selection, SDR,
  Exposure +0.50 and Contrast 0. The RAW history cursor was at index 1 of
  three snapshots, with Contrast +20 available to redo. SQLite `quick_check`
  returned `ok` for both the catalog (34) and folder settings (22).
- Before teardown, `du -sk` measured 5,243,312 KiB in the trial tree,
  including 2,441,088 KiB of inputs and 802,880 KiB of initial setup cache.
  These were not pending update downloads. The separate build tar occupied
  2,598,332 KiB. Both the tar and the disposable installation were removed
  from the Standard account after verification. Free space increased by
  2.48 GiB and 5.01 GiB respectively.

We did not time the restarts or confirm whether What’s New stayed open
across app switching. The local recipe refresh, disposable keys and unchanged
storage formats do not qualify production HTTPS delivery, publisher trust,
migration or rollback. [Mac release qualification](https://github.com/IrodoriApp/Irodori/issues/224)
remains open.
