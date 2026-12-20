# Desktop updates: architecture and release gates

**Decision:** keep installation manual for ZIP and portable downloads. For
explicitly managed Apple Silicon installs, qualify Homebrew Cask instead of
replacing a signed app bundle ourselves. Never silently adopt an existing
copy, install Homebrew, claim a user's downloads or require administrator access.
[Bazzite](https://github.com/VaclavKlima/Irodori/issues/223) has a separate
installation decision. Windows is not a supported download.

The [published 0.3.11 builds](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.11)
on both platforms predate the updater. They require a first manual upgrade.
Their release notes describe the folder-aware Console, not the experimental
updater that once used the same version locally. No live feed, production
key, public cask or in-app installation is enabled by this work.

## What is maintained

- **Release tooling** derives cumulative highlights and migration warnings
  from the [changelog](../CHANGELOG.md). Only numbered releases enter
  offline notes and the [signed v1 inventory](../scripts/release/README.md#signed-desktop-metadata-v1).
  V1 describes the exact manual packages. It cannot authorize installation.
- **Electron main** owns [discovery](desktop-integration.md#optional-update-discovery),
  freshness, trusted keys, device preferences and the highest compatible
  stable build. Checks never download packages. Only a trusted action can
  open one of the selected build's versioned GitHub links.
- **Renderer and preload** implement the [optional header action](design/update-placement.md)
  and [offline What's New](using-irodori.md#check-for-updates-and-read-release-notes).
  Release notes survive app switches. First launch without a prior version
  establishes a baseline. No renderer-supplied paths, URLs, keys or commands.
- **Verification** keeps three boundaries separate: [isolated editor tests](testing.md#desktop-updates)
  exercise the managed UI and real saves with an inert installer; the
  [offline Rust fixture](../native/irodori-update-helper/README.md) exercises
  transaction and recovery rules on disposable files; the [Homebrew probe](testing.md#homebrew-download-only)
  verifies an actual HTTPS download and a quarantined cache hit. Neither the
  probe nor the fixture ships in the editor.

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

## Evidence and limits

December 2026, Apple M4 Pro, macOS 27.2.1, APFS, Gatekeeper enabled:

- [Direct bundle exchange](https://github.com/VaclavKlima/Irodori/issues/224)
  failed at Gatekeeper relaunch. The original required an explicit repair.
  [Stock Sparkle](https://github.com/VaclavKlima/Irodori/issues/230) did
  not preserve quarantine, and [Finder](https://github.com/VaclavKlima/Irodori/issues/229)
  required manual installation. None is a fallback for a failed cask update.
- [Two private editor upgrades](https://github.com/VaclavKlima/Irodori/issues/237)
  via isolated Homebrew 7.0.18 reopened automatically after one initial
  approval. Both retained quarantine on all 16,623 entries, RAW edits, five
  history snapshots, checkpoint, workspace, SDR preference and originals.
  Download event to ready: 52.183 s and 39.248 s with **local ZIPs**.
  Simulated launcher non-dispatch restored the preceding app and receipt;
  that does not prove recovery after ambiguous dispatch or data access.
- [Download qualification](https://github.com/VaclavKlima/Irodori/issues/238)
  verified the real 0.3.6 ZIP through the private cache without installing
  it. A separate benchmark reduced median full verification from 4.080 to
  2.688 s per private bundle, not per restart. The experiments used
  disposable keys and do not establish production publisher identity.

[Cleanup #240](https://github.com/VaclavKlima/Irodori/issues/240) retired the
direct adapter and account-specific handoff tools. The pre-cleanup worktree
is preserved in the original local clone on `archive/desktop-update-research-240`
(`da21d08`). Inspect it with `git show archive/desktop-update-research-240:docs/desktop-update-research.md`;
do not merge it into the release branch or publish its trial builds.

**Next gate:** [Mac qualification #224](https://github.com/VaclavKlima/Irodori/issues/224#issuecomment-7875873859)
needs explicit enrollment, publisher and cask verification, a newer
authenticated release pair, attended upgrades from HTTPS, interruption
and recovery checks, and bounded post-health cleanup. Existing ZIPs
alone do not establish any of these.
