# Desktop downloads

## Choose a workflow

- **Prepare the next Mac update pilot** with [one local command](#prepare-the-mac-pilot).
  It builds and checks the editor and source downloads. The owner can then
  [review and publish the pilot](#review-and-publish-the-mac-pilot) in Terminal.
- **Prepare a normal download:** [start or resume](#start-or-resume), then
  [build on each selected host](#prepare-a-candidate-on-its-own-host).
  The [private queue](#optional-private-github-exchange) is optional. Stop
  after verifying the candidates; [publication](#publication-boundary)
  needs separate approval.
- **Prepare signed discovery:** [qualify the inventory](#prepare-and-qualify),
  [provision a manual build](#provision-a-release-build), then
  [sign and verify](#sign-verify-then-publish). For owner approval in Finder
  or renewal without a new build, use the [Mac feed signer](MACOS-FEED-SIGNER.md).
  For a replacement signing Mac, use the [key runbook](MACOS-RELEASE-KEYS.md).
- **Work on private Mac installation:** use the [Setup and shared candidate
  runbook](MACOS-BREW-DISTRIBUTION.md), not the normal download commands.
  The [isolated rehearsal](rehearsal/README.md) is a separate build with
  disposable keys and local transfers. Never distribute it.

See the [updater architecture](../../docs/desktop-update-research.md),
[historical evidence](../../docs/desktop-update-research.md#evidence-and-limits)
and [outstanding public release requirements](MACOS-BREW-DISTRIBUTION.md#public-release-gates).

## Prepare the Mac pilot

From a clean checkout on the configured Apple Silicon Mac, run:

```sh
npm run release:mac -- 0.3.17
```

Choose the next unused stable version. Add `--plan` to preview the notes and
check the proposed version without building or accessing the release folder.
The first bullet under `## Unreleased` in [the changelog](../../CHANGELOG.md)
becomes the short highlight. An optional heading such as
`## Unreleased — Review a photo` supplies the title. Keep all applicable
[format warnings](#prepare-and-qualify). The command checks local tags only.

The command exports the commit and changes versions, source links and notes
inside that copy. It runs the release and distribution tests there, rebuilds
the supervisor against the reviewed pins, verifies locked sources offline,
prepares both source downloads, builds the native CPU helper and editor, and
compares the sealed app with its ZIP. It does not open the editor. A failure
leaves no completed candidate. Running the same command again checks the
saved assets and records against that source without overwriting them.

The private output is under
`~/Library/Application Support/Irodori Releases/VERSION/`. Only
`downloads/` contains potential release assets. Review `candidate.json`,
`release-notes.md`, the local `github-draft.json` preview and `release.patch`.
The patch must be reviewed and applied to the recorded base before selecting
a release commit. Keep the displayed review digest separately. It detects
changes against that record and does not authorize distribution. Never tag the unmodified base or submit the draft preview
as an API request. Keep the separately verified supervisor in `kit/` private.
There is no remote draft, signing request, tag, enrollment or publication.
Follow [pilot qualification and signing](MACOS-BREW-DISTRIBUTION.md#sign-and-stage)
and the [public rollout checks](MACOS-BREW-DISTRIBUTION.md#public-release-gates)
before any distribution. The manual and Linux workflows below stay separate.

### Review and publish the Mac pilot

On the configured Mac, check the saved build without accessing signing keys.

```sh
npm run release:pilot -- 0.3.17
```

The check reconstructs the exact version commit in a temporary Git repository,
checks the local ZIP and its extracted app, and compares the live update feed
with the saved receipt. The first run may download several GB of previously
published archives. Keep the verified cache for later runs. Nothing is launched,
signed or published by this check.

After [qualifying the exact build and its source downloads](#prepare-and-qualify),
the owner can start the attended run in a private Terminal. Use a clean,
reviewed checkout and the configured signer. Keep passwords in 1Password.

```sh
npm run release:pilot -- 0.3.17 --approve
```

1. Compare the version, commit, ZIP digest and CDHash with the qualification
   record. Approve the enrollment signature only if they match.
2. **PUBLISH** makes the version tag public, then uploads and verifies the five
   downloads in a draft. It publishes a prerelease without changing Latest or
   the update feeds. The tag remains public if an upload fails.
3. The tool downloads all five assets anonymously and verifies their hashes.
   The installed signer then opens the desktop review. Approve the exact new
   revision. The tool requests enrollment signatures for supported transitions
   and the first-install record. The first managed version has no transitions.
4. **ACTIVATE** offers this version to **every eligible client**. Withhold
   approval to leave the downloads available without changing discovery.
   After approval the tool publishes both signed files in one Pages commit,
   verifies both over HTTPS and schedules the renewal reminder.

Return cancels a typed challenge. Rerun the same command after an interruption.
The tool checks completed signatures and the saved GitHub release ID before
reusing them. If GitHub still shows the exact complete draft after a failed
publication attempt, **RETRY** approves another attempt on that same draft.
If creation or a signer reservation is uncertain, inspect the existing state
first. Never delete receipts to retry. The tag points
to the reviewed source plus the version patch. Carry those changes into the
development branch separately before preparing the following version.

This workflow does not publish Setup, a tap or an installer. The
[public rollout requirements](MACOS-BREW-DISTRIBUTION.md#public-release-gates)
still apply. Existing manual copies still require manual installation.

### Provision the build Mac once

Use the [Mac prerequisites](#apple-silicon-download), including the accepted
native HDR codec, local dependencies, cached Electron ZIP and offline Cargo
inputs. Install `zstd`. Under `~/Library/Application Support/Irodori Releases`
use owner-only directories (mode `0700`) for the root, `public-policy` and
`cache`. Place only the four reviewed public trust files and the independently
reviewed supervisor [pins](MACOS-BREW-DISTRIBUTION.md#prepare-one-shared-candidate)
in `public-policy`. Populate `cache` with
`python3.12 scripts/release/linux-sources.py "$HOME/Library/Application Support/Irodori Releases/cache"`.
Refresh it if the source lock changes. No signing key or password belongs here.

For the first attended pilot, use the [configured pilot signer](MACOS-FEED-SIGNER.md#upgrade-a-configured-kit)
and a signed-in GitHub CLI with write access to IrodoriApp/Irodori. In the
same release root, create private `pilot/VERSION/` directories (0700).
Save the previous independently approved desktop receipt as `previous.signed`.
Save `review.json` with three lowercase SHA-256 strings. Use `candidate` from the
build review, `signer` from the installed kit review, and `previous` from the
previous release record. Keep both files owner-only (0600). Never learn these
values from a public download. After a confirmed publication, `release:mac`
carries the verified receipt and signer pin into the next version automatically.
Keep earlier private identity records for skipped-version upgrades.

## Resumable release preparation

The [release manager](desktop-release.ts) prepares **private, manual-install
candidates**. The Mac can work while Bazzite is off and vice versa. Neither
host needs inbound access, a background service, a self-hosted runner or
signing credentials for these steps. No command here creates a public tag,
changes the feed, invokes the release signer or publishes a download.

### Start or resume

1. Assign the stable version, review `package.json`, `package-lock.json`,
   [notes and migrations](#prepare-and-qualify) and both platforms' source
   links. Commit those changes first. Check that the **full commit** is the
   reviewed one available to both hosts; fetch and check any existing tag
   independently. Never reuse a published version for different source.
2. From the clean checkout, run `npm run release` for both platforms, or
   `npm run release -- mac` or `npm run release -- linux` for just one.
   The command pins the commit, version, selection and notes digest in
   `artifacts/release/request.json` and writes `release-notes.md` for review.
   It does not bump versions, switch branches, build or connect to GitHub.
3. Use `npm run release:status` to inspect the local session without hashing
   large archives. Use `npm run release:resume` to verify the pinned checkout
   and rehash the current candidates. Use the same checkout and session
   when returning later. For multiple releases, set `IRODORI_RELEASE_DIR`
   to a separate new path under a trusted, existing directory outside Git
   **before** starting each session. Set it again when resuming.

### Prepare a candidate on its own host

Follow the [Mac](#apple-silicon-download) or [Bazzite](#bazzite-download)
prerequisites, including installed dependencies, native helpers, cached
Electron and Cargo inputs and the [verified source cache](#matching-source-audit).
On Linux also install GNU tar and `zstd`. The manager sets npm and Cargo
offline. Electron Packager checks the cached ZIP against the checksums in
the locked Electron package, without fetching a separate checksum file.
If the ZIP is missing or invalid, run `npm run setup:electron` online
after a fresh `npm ci` on that host. An already extracted Electron
installation can cause setup to skip the cache check. In place of the
package and archive commands below, run:

```sh
npm run release:resume -- build "$SOURCE_CACHE"
```

This builds **only the local platform** and re-extracts and audits the
archive. It uses the ordinary package entry without update configuration.
The Mac wrapper still applies the existing ad-hoc code seal. It does not
produce a managed, Setup, bridge or trial build. Do not run another build
concurrently. The result is under `build-darwin/download` or
`build-linux/download` in the session. Test the relocated executable in
`unpacked/` using the respective platform instructions below. Do not use
the packager's temporary paths after the build finishes.

Record the **commit, platform, version, tested archive SHA-256 and test
results independently** of the exchange. Compare the digest with the
actual ZIP or tarball (`shasum -a 256` or `sha256sum`). Only after review:

```sh
npm run release:resume -- stage "$REVIEWED_SHA256"
```

This copies the recorded archive and receipt into `darwin/` or `linux/`.
It does not certify the test results. A matching retry is safe; a conflicting
candidate stops. Failed steps do not replace completed ones. After an abrupt
stop, first confirm no workers remain before inspecting a stale verification
lock or removing an abandoned `.preparing-*` directory. Do not edit the
receipts or overwrite a staged candidate. For a replacement, start a
separate reviewed session.

### Optional private GitHub exchange

Use only after owner approval. On each host use an authenticated `gh` CLI
with write access to **a separate, owner-only, initialized private repository**
on GitHub.com. Set `IRODORI_RELEASE_QUEUE=IrodoriApp/REPO` with its exact
name and export it. The CLI checks the organization and queue repository IDs.
Keep Actions, collaborators and public access off. Never
use the application repository or a fork. The tool does not provision this
repository or install a worker. Only explicit exchange commands contact it.

Use the organization-aware CLI on both hosts and start a fresh session for
the next release. The retained pre-transfer draft appears as read-only history.
Leave its original request, asset and local receipts unchanged. An older
session cannot resume a new request under the organization name.

1. **Mac:** `npm run release:resume -- queue` records the Linux request as
   a private draft. Keep a separate copy of the approved commit and request
   digest. Mac preparation can continue independently.
2. **Bazzite, later:** `npm run release:status -- queue` lists requests.
   Treat these as untrusted data. Review the source independently **before**
   checking out or running anything. From the approved commit, start with
   the **same selection** as on the Mac; compare request digests. Build,
   test and stage locally as above. `npm run release:resume -- send` pins
   the existing draft in the sender's own session before uploading only
   the staged Linux tarball. The upload uses the draft ID, not the tag.
   Resume from that session; a replacement draft is not a retry.
3. **Mac, later:** inspect `npm run release:status -- queue`, compare the
   build record independently, then run
   `npm run release:resume -- fetch "$REVIEWED_LINUX_SHA256"`. The digest
   must come from the trusted test record, **not** from GitHub. The manager
   checks the request, name, size and digest and rehashes the downloaded
   bytes before accepting them. It never unpacks or runs a returned file.
   Run `npm run release:resume` to recheck both candidates.

Use **one originating session per version** and one operator at a time.
Keep `queue-attempt.json` (repository and request digest) and `queue-draft.json`
(the same identity plus the draft ID) **on each host**. Only `queue` can
create a draft. `send` can only adopt an existing matching draft. Neither
host can see the other’s local records.

After creation or upload the manager verifies the draft by ID and in the
queue, retrying only missing reads for up to five attempts. If confirmation fails,
inspect the private repository. **An empty list does not prove a failed
write.** Repeat `npm run release:resume -- queue` in the same session:
it will not create another draft. If the response was lost it needs one
exact matching listing to recover the ID. If no draft appears, even after
an interruption before sending, use the private file handoff below rather
than deleting the records or starting another queue request. For an
uncertain upload, inspect the pinned draft before resuming `send` from
the original Linux session. Do not retry against a replacement draft.

Never publish the draft or replace a conflicting, partial or duplicate
upload automatically. Retire completed drafts manually after preserving
the reviewed artifacts; keep fewer than 100 in the queue.
Without GitHub, privately transfer just the staged `linux/` directory to a
new owner-only directory (mode `0700`, regular files, no links) and use
`npm run release:resume -- import "$RETURN_DIRECTORY" "$REVIEWED_LINUX_SHA256"`.

**Stop at private staging.** Complete the [distribution checklist](../../docs/licensing.md#requirements-before-distributing-an-application-binary),
companion source and checksum preparation, release approval and
[signed inventory procedure](#signed-desktop-metadata-v1) separately.
Retain previous compatible downloads when only one platform ships. A late
platform must preserve the original tag and assets. Signing remains an
[attended owner action on the Mac](MACOS-RELEASE-KEYS.md#sign-a-reviewed-release).

## Apple Silicon download

Start with the exact application tag on an Apple Silicon Mac. Follow the [native prerequisites](../../docs/install.md#native-prerequisites), including the checked-in C++ HDR codec. Do not modify the tagged app sources or reuse a development launch. The following commands need Python 3.11+ (`python3.12` here), curl, and the Xcode command line tools. For an approved discovery build, set the [reviewed public configuration](#provision-a-release-build) on the packaging command only.

```sh
python3.12 scripts/release/linux-sources.py artifacts/desktop-distribution-inputs
npm run package:desktop -- --mac-candidate artifacts/macos-build
python3.12 scripts/release/package-macos.py artifacts/macos-build/Irodori-darwin-arm64 artifacts/desktop-distribution-inputs artifacts/macos-download
IRODORI_PACKAGED_EXECUTABLE="$PWD/artifacts/macos-download/unpacked/Irodori.app/Contents/MacOS/Irodori" \
  npm run verify -- --target desktop-package --target import-pipeline --target export-encoder-selection --target native-hdr-mask-capability --target heic --foreground
```

Both output directories must be new; packaging leaves the local `dist/` alone.
The wrapper rejects private trial entries and stale source links, stages the complete
notices offline, sets the reviewed minimum OS and ad-hoc signs the frameworks,
helpers and app. It creates a Finder ZIP and re-extracts it. It checks the arm64
deployment targets across the Mach-O payload, including Dawn, against the bundle
minimum. It verifies the nested signatures, native helper checksums, portable paths,
file modes, Select Sky model and notices before writing the ZIP’s SHA-256 file.
None of these commands installs, notarizes or publishes the app.

For both platforms, audit `out/main/heic` inside the extracted application.
Only the system adapter, its checksum and MIT notice may ship. Check the
[adapter dependencies](../../assets/app/heic/README.md) and test the actual
HEIC export and restart. Do not copy codec libraries or plugins into the app.

The [source and replacement guide](MACOS-README.md) stays inside the installed bundle. The [Mac libvips build](https://github.com/lovell/sharp-libvips/actions/runs/46152652527/job/141002614073) uses the same upstream archives, patches and librsvg lock as Linux, with `./build.sh darwin-arm64v8`. The library companion and FFmpeg asset on the matching release serve both builds. Keep the verified input cache available for the lifetime of the download. If a primary URL is unavailable, an exact mirror is usable only if the byte size and SHA-256 match the lock.

Only after release approval and verification on the target Mac, add the ZIP and its `.zip.sha256` to the release. Preserve the existing tag, Linux downloads and `SHA256SUMS`. If Mac ships first, include the matching shared library companion and locked FFmpeg source even without a Linux app. Verify an unauthenticated download before linking to it. Do not describe the app as Developer ID signed, notarized, universal, or tested on an OS or chip you did not run.

### Rehearse a manual Mac upgrade

This checks the [manual path](../../docs/desktop-update-research.md) without a managed installer.
Use a checkout with the native prerequisites, installed dependencies, cached npm
and Electron inputs for both builds, the `v0.3.6` Git object, Python 3.12, Xcode
command line tools and 14 GiB free. Leave `IRODORI_DESKTOP_UPDATE_CONFIG`
**unset**. Do not run during another build.

```sh
python3.12 scripts/release/linux-sources.py artifacts/desktop-distribution-inputs
node scripts/release/mac-rehearsal.ts
```

The [builder](mac-rehearsal.ts) uses a disposable, in-memory Ed25519 signer.
It packages the current checkout with its public pin, verifies the re-extracted
ZIP, stages a **local-only** Pages tree and rechecks the signed bytes, archive
and bundled history. It builds an unmodified 0.3.6 from the pinned tag separately.
It does not launch either app. Never publish this tree, key, feed or ZIP.

For an approved foreground run, set `run` to the exact newly printed directory:

```sh
run="$PWD/artifacts/mac-rehearsal-XXXXXX"
IRODORI_MAC_REHEARSAL="$run" \
IRODORI_PACKAGED_EXECUTABLE="$run/wrapped/unpacked/Irodori.app/Contents/MacOS/Irodori" \
  npm run verify -- --target desktop-releases --target desktop-updates --target desktop-update-mac-manual --target desktop-package --target import-pipeline --target export-encoder-selection --target native-hdr-mask-capability --foreground
```

The [manual target](../../tests/desktop-update-mac-manual.spec.ts) opens only
isolated test profiles. The first uses the real legacy package, which has **no**
launch marker. The second uses an update-aware 0.3.8 fixture to check the staged
offer with the actual Mac runtime and intercepted browser links. Both hand off
to the extracted editor and restart offline. This is not a network, Finder,
Gatekeeper or self-installation test. Record evidence and clean up the rehearsal.
Build again from the exact approved release tag and real public pins for delivery.

## Bazzite download

These are maintainer steps for **Bazzite x86-64**; none publishes a release or changes the user's desktop.
Normal local packaging still uses `npm run package:desktop`.

1. Start with a clean checkout, `ONNXRUNTIME_NODE_INSTALL=skip npm ci --include=optional` and `npm run setup:electron`.
   Keep the bundled Linux ONNX runtime. The install flag skips the separate CUDA and TensorRT
   provider download, which is not part of this desktop distribution.
   Prepare the two codec archives from the [native prerequisites](../../docs/install.md#native-prerequisites).
   Install the system libheif headers and HEVC decoder and encoder plugins for qualification.
   Verify `readelf -d resources/app/out/main/heic/irodori-heic` reports `PIE`,
   needs `libheif.so.1` and has no `TEXTREL` entry;
   also check that a decoder-only installation permits import but disables HEIC export.
2. With the documented compilers and `patch` on `PATH`, run
   `sh scripts/release/build-linux-helpers.sh /absolute/path/to/codec-archives`.
   This uses bubblewrap and a neutral build path without network access.
   The full compiler logs remain in `artifacts/`; only portable source, ABI and binary receipts are staged.
3. Run `python3 scripts/release/linux-sources.py artifacts/linux-distribution-inputs`, then
   `npm run package:desktop -- --linux-candidate`. You may provide the same verified cache via
   `IRODORI_LINUX_SOURCE_CACHE`. Packaging rechecks it offline and stages the upstream notices.
   The printed path is a **fresh private candidate**, not the normal `dist/` or an installed app.
   Packages include only the host's ONNX, Dawn and PTY runtime variants. The complete LibRaw inputs and modification recipes are in `resources/app/sources/libraw`.
4. On a private display or an explicitly approved foreground session, set
   `IRODORI_PACKAGED_EXECUTABLE` to that candidate's `irodori` and run
   `npm run verify -- --target desktop-package --foreground`. Test the target artifact, not a dev window.
5. On the re-extracted app, run `python3 scripts/release/check-linux-download.py /path/to/Irodori-linux-x64`.
   It checks workstation paths, link destinations, file modes, helper hashes, the exact model files and license texts, and the recipient-facing notice.
6. Stage the source companion with `python3 scripts/release/stage-linux-sources.py artifacts/linux-distribution-inputs /path/to/new-companion-directory`.
   Publish the tested app archive, companion, byte-identical locked `ffmpeg-2b68d2ba.tar.gz` and checksums together.
   Use the [recipient's instructions](LINUX-SOURCES.md) on newly downloaded files. Keep verified upstream inputs available for the lifetime of the download. Never upload the entire private build tree or cache.

## Matching source audit

With Python 3.11+ and curl, run `python3 scripts/release/linux-sources.py /path/to/source-cache`.
Use `--offline` to verify the whole set again without network access. The lock includes the pristine
[sharp-libvips 1.3.5 recipe](https://github.com/lovell/sharp-libvips/tree/2f980c03e4bdb18da89c4761bfd9828d6b4dd158),
its versioned inputs and individual patches, and the complete crates.io inputs to its pinned librsvg
release lock. The [tagged Linux build](https://github.com/lovell/sharp-libvips/actions/runs/46152652527/job/141002614071)
resolved no newer crate versions. The upstream recipe contains the actual configuration choices and inline
source edits; 28 reported component versions are not 28 unmodified shared libraries.

Electron 44.12.1 pins Chromium 152.0.7977.169 and FFmpeg `2b68d2ba`. Its source archive contains
the `DEPS`, `patches/ffmpeg/.patches` and ordered patches, and [Linux build instructions](https://github.com/electron/electron/blob/v44.12.1/docs/development/build-instructions-gn.md).
Keep the Electron, Chromium, Node, Dawn, ExifTool and linked-library notices with their actual payloads.
The [runtime notice inventory and libvips replacement path](../../assets/app/licenses/desktop-runtime/README.md)
are distinct from the [release checklist](../../docs/licensing.md#requirements-before-distributing-an-application-binary).
The retrieval lock verifies source bytes; it is **not** by itself a complete notice bundle, general rights
clearance or authorization to mirror upstream test photographs.

## Publication boundary

**Select Sky** uses [TU/e’s EoMT-S](https://huggingface.co/tue-mps/coco_panoptic_eomt_small_640_2x)
under MIT with [Meta’s DINOv2](https://github.com/facebookresearch/dinov2#license)
under Apache-2.0. Ship the [credits, changes and license texts](../../assets/app/object-selection/automatic/NOTICE).
Both download audits verify the pinned manifest, parts and notices and reject
extra files, including obsolete sky chunks. Review any new model before changing
these pins.

Published downloads through 0.3.15 retain [Meta’s noncommercial terms](https://github.com/IrodoriApp/Irodori/blob/v0.3.15/assets/app/object-selection/automatic/NOTICE).
Use each release’s tagged tools and notices for historical package audits. Leave existing
downloads and tags unchanged. In the first EoMT release, mention the model change in
the first changelog bullet so users checking from an older app see it before upgrading.

## Signed desktop metadata (v1)

[Release metadata #221](https://github.com/IrodoriApp/Irodori/issues/221) is local tooling,
not an updater or permission to publish. Existing downloads require a manual upgrade.
The [verification contract](../../src/main/desktop-updates/discovery/releases.ts) needs no Electron, network,
user profile or library. Run `npm run verify -- --target desktop-releases` for disposable-key,
synthetic archive checks, **not** release qualification.

The examples use offline signing by default. For owner-approved signing on
an online Mac, see [1Password setup, backup and recovery](MACOS-RELEASE-KEYS.md).
Only signing commands accept the opt-in flag; builds, request preparation
and verifiers never need vault access. Signing, verification and Pages staging
reject the private trial versions `0.251.1`–`0.251.3`, the `0.265.1` rehearsal
and the `0.270.1` signer practice.

### Prepare and qualify

1. In [CHANGELOG.md](../../CHANGELOG.md), leave pending work under `## Unreleased`
   until assigning a new version. Use `## X.Y.Z — Title` and put the short feature
   highlight in the first bullet. Use a separate `- **Before upgrading:** ...` bullet on the
   first release writing a new storage pair. Record that pair newest-first in
   [desktop-highlights.ts](desktop-highlights.ts). Keep all intervening entries, even if a
   package is retired. Local and candidate packaging stage and recheck `release-highlights.json`
   under `resources/app` (Mac: `Contents/Resources/app`), with `schema: 1`, the model notice
   and the same plain-text `history` through the packaged version. This does not retrofit old ZIPs.
2. Complete the platform checks above, including the relocated app, runtime requirements,
   [distribution checklist](../../docs/licensing.md#requirements-before-distributing-an-application-binary),
   exact source companions, replacement instructions and Select Sky notices. Record the tested
   revision, package SHA-256, runtime audit and supported starting version **independently** of
   the download host. A nearby checksum alone is not qualification. Publish packages, checksums,
   sources and release notices first, then compare fresh anonymous downloads to the verified bytes.
3. Keep a reviewed **complete** `inventory.json` beside copies of every still-supported app
   archive outside Git. Only add an entry after step 2. Compare the inventory with the last
   approved inventory, retain older compatible builds and remove entries only on deliberate
   retirement. Append a late Mac ZIP to the same inventory even if Linux has advanced; do not
   move its tag or replace other assets. A source-only release gets no entry. Increment `revision`
   on **every** signing, including refreshes. Do not import data or keys from a public feed.

Inventory shape (illustrative, not a qualification record; replace the digest and use the
actual reviewed `upgradeFrom`):

```json
{
  "revision": 1,
  "qualified": [
    {
      "version": "0.3.6",
      "platform": "darwin",
      "requirements": { "minimumMacOS": "26.0" },
      "upgradeFrom": "0.3.0",
      "sha256": "<64 lowercase hex digits from the private qualification record>"
    }
  ]
}
```

- `darwin` means Apple Silicon `arm64` ZIP. `minimumMacOS` is the **product** version, not
  Darwin's kernel number, Electron's minimum or the test host. The 0.3.6 GPU runtime requires
  26.0. Recheck the bundled Dawn arm64 `minos`, other binaries and `LSMinimumSystemVersion`
  for each ZIP as in [package-macos.py](package-macos.py).
- `linux` means the `x64` portable `tar.zst`. V1 limits eligibility to the qualified distro;
  this does not assert that other distributions are incompatible. Replace `requirements` with
  `distribution: "bazzite"` and dotted numeric strings `minimumGlibc`, `minimumGlibcxx` and
  `minimumCxxabi`. Audit version **needs** (`readelf --version-info`) of the actual ELF payload
  including helpers, Electron, Node, Dawn and libraries against resolved host providers. Record
  the greatest required external `GLIBC_`, `GLIBCXX_` and `CXXABI_` versions, not the build
  machine's versions. Check remaining runtime dependencies on the target. Bazzite testing of
  0.3.10 does **not** establish those floors. Never substitute the kernel, a tested distro
  version or the unrelated camera tooling minimum. Withhold a build if requirements are
  unknown or cannot be expressed by v1.
- `upgradeFrom` is the inclusive minimum stable installed version for a direct, forward,
  same-platform/architecture manual package upgrade. v1 starts at 0.3.0 (folder storage);
  it does not offer a 0.2.x managed-library migration. No in-app replacement is authorized.

### Provision a release build

Use the approved revision floor and **independently verified public** Ed25519
SPKI DER files. For example, for an initial revision of 1:

```sh
node scripts/release/desktop-feed.ts config 1 /trusted/release-public.der /trusted/desktop.json
IRODORI_DESKTOP_UPDATE_CONFIG=/trusted/desktop.json npm run package:desktop -- --mac-candidate artifacts/macos-build
```

Check the printed SHA-256 fingerprint against the offline record before building.
The config command writes a **new** `.json` file only. For planned rotation,
append additional approved `.der` paths after the output path (four pins total).
Use the same JSON for verification and staging: this enforces the app’s actual
accepted pins and revision floor. A single DER instead of JSON verifies that
one signer with a floor of 1, not the complete release policy. Without a config
the app remains offline. Never distribute a build made with a rehearsal key.

The [offline manual bridge](MACOS-BREW-DISTRIBUTION.md#offline-manual-setup-bridge)
uses its own private packaging command, **not** this online configuration.
It checks later Setup downloads inside Irodori without enabling enrollment.
The [first-download checker](MACOS-BREW-DISTRIBUTION.md#authenticate-the-first-manual-download)
must come from an independently trusted source, not the ZIP, tap or Pages.
For the [private shared ZIP, tap, Setup app and authenticated refresh](MACOS-BREW-DISTRIBUTION.md),
use the separate preparation workflow. Neither the public wrapper nor the
discovery feed can authorize a Homebrew installation.

### Homebrew registration files

**Local preparation only.** [Enrollment](../../docs/desktop-update-research.md#homebrew-enrollment)
is separate from v1 discovery and never authorizes an upgrade. For a future
Apple Silicon release newer than 0.3.16, verify a second, independent Ed25519
SPKI DER public key out of band. Use it only with the [complete shared
candidate inputs](MACOS-BREW-DISTRIBUTION.md#prepare-one-shared-candidate).
An enrollment-only build or reuse of a discovery pin is refused.

After qualifying the actual ZIP, independently review the SHA-256 and the
40-hex `CDHash` printed by `codesign --display --verbose=3 --arch arm64` on
its extracted, strictly verified app. Sign those values for the same stable
version from protected offline storage, not a local Homebrew receipt:

```sh
node scripts/release/mac-brew-enrollment.ts /trusted/desktop.json /trusted/enrollment.der \
  "$VERSION" "$ZIP_SHA256" "$ARM64_CDHASH" /staging/new-registration < /secure/enrollment-private.pem
```

The [signer](mac-brew-enrollment.ts) self-verifies before writing a fresh
directory. It does not measure, qualify, publish or install the archive.
`Casks/irodori.rb` is the complete app-only recipe for the versioned GitHub
ZIP. `Identities/VERSION.signed` contains the 64-byte signature followed by
the exact UTF-8 identity including the recipe and installed code hash. Keep
prior signed identities when advancing the recipe. A release identity is
immutable; it says nothing about update freshness or restart consent.
Never publish the staging directory automatically, sign with a discovery
key, or treat a matching ad-hoc seal as Apple notarization.

### Homebrew upgrade authorization

**Private qualification only.** Review the source and target identities,
the complete discovery history (especially migration warnings), and the
qualified ZIP before signing. Use a fresh staging tap containing both
`Identities` files and the target `Casks/irodori.rb`. Create its `Upgrades`
directory and sign one explicitly supported starting version at a time:

```sh
node scripts/release/mac-brew-upgrade.ts /trusted/desktop.json /trusted/enrollment.der \
  /private/desktop-v1.signed /staging/tap /private "$FROM" "$TO" \
  "/staging/tap/Upgrades/$FROM-$TO.sig" < /secure/enrollment-private.pem
```

The [offline signer](mac-brew-upgrade.ts) verifies discovery, both identities,
the target recipe and local archive. It writes a new 64-byte Ed25519 signature
over the [reconstructed transition](../../src/main/desktop-updates/homebrew/proof.ts),
not a command or a new feed. Any discovery refresh changes the digest; review
and re-sign each approved pair. The publisher includes these signatures in
the signed refresh. A detached signature alone cannot authorize an upgrade.
If verification fails, a managed editor offers neither installation nor a
manual ZIP. Check again after correcting the evidence.

### Private Homebrew supervisor

For **isolated qualification only**, on Apple Silicon with the locked Rust
dependencies cached, stage a fresh kit outside the app:

```sh
node scripts/release/mac-brew-supervisor.ts /trusted/desktop.json /trusted/enrollment.der /staging/new-kit
```

The [builder](mac-brew-supervisor.ts) stages worker Node, `owner.mjs`, the
native `irodori-brew` executable, `owner.lock`, a curl config disabling
all protocols and a `pins.json` review output. It does not install, enroll,
launch or trust anything. Verify all three code hashes independently. Both
private editors must use the same reviewed pins: pass the absolute path of
`pins.json` as `IRODORI_PRIVATE_BREW_SUPERVISOR` **at build time only**,
with both registration inputs and `IRODORI_PRIVATE_BREW_SHARED=1`. The
build embeds `homebrew-admission.json` including discovery policy under
`out/main` for the signed replacement check. The public Mac wrapper
rejects such a build. Never distribute it or use end-user profiles for tests.

The private entry requires the exact managed paths, a separately provisioned
`homebrew-supervisor` directory (0700) in the profile, the pinned kit, and an
explicitly trusted single cask in the kit's `xdg/homebrew/trust.json`. No
automatic provisioning or trust changes in the editor. The [separate installer](MACOS-BREW-DISTRIBUTION.md#private-setup-app)
provisions the shared candidate only on confirmation. The worker checks the
[pinned Homebrew and Ruby trees](MACOS-BREW-DISTRIBUTION.md#runtime-inventory),
environment files, Gatekeeper status and fixed paths. Prepopulate the private Homebrew API cache
for the OS. Git transports and curl protocols are disabled for the cask;
Homebrew retains its extraction sandbox. This is not system-wide network
isolation or a full audit of Homebrew and its dependencies.

Only a reviewed operator, with the editor closed and the independent kit
verified against the original build pins, may request `./node owner.mjs --recover`
from the kit in a clean environment. This may reopen an already installed
candidate. It never issues another upgrade. Preserve uncertain state for
review; see [recovery](../../docs/desktop-update-research.md#private-homebrew-supervisor).
The [public release gate](https://github.com/IrodoriApp/Irodori/issues/224)
remains closed. This staging recipe is not authorization for an attended run.

For the [isolated packaged editor trial](rehearsal/README.md), use the
separate builder. Do not mix its trial-only companion, paths, local inputs or
synthetic versions with this procedure or the release inventory below.

### Sign, verify, then publish

For an [owner-configured Mac signer](MACOS-FEED-SIGNER.md), use
`node scripts/release/desktop-feed.ts request /private/inventory.json`
and [open the checked request directly](MACOS-FEED-SIGNER.md#new-downloads).
The owner reviews the native dialog and approves locally. After approval use the
resulting `desktop-rN.signed` as the input to verification and staging.
The public name is still `updates/desktop-v1.signed`.

On a trusted offline host, from a reviewed checkout with the complete changelog, use Node 24+:

```sh
node scripts/release/desktop-feed.ts sign /private/inventory.json /trusted/release-public.der /private/desktop-v1.signed < /secure/release-private.pem
node scripts/release/desktop-feed.ts verify /private/desktop-v1.signed /trusted/desktop.json /private
```

The signer streams the exact named archives against the reviewed pins, derives size and
versioned GitHub HTTPS asset and release URLs, and self-verifies against the independently
provided public key before writing a **new** file. Missing or changed archives fail the whole
run; never publish partial results. The second command rechecks all bytes and prints the
authenticated JSON. Review the revision, complete build list, floors, notices and history.
Publish the verified packages on **GitHub Releases** before updating the signed feed on
**GitHub Pages**. Neither command uploads or installs anything.

Use a dedicated Ed25519 key. Feed unencrypted PKCS#8 PEM only to signing stdin from protected
offline storage; never use key material in arguments, environment variables, logs, source,
build inputs or artifacts. Provision the SPKI DER **public** key independently, verify its
SHA-256 fingerprint out of band and embed it in the reviewed main-process build. A planned
Pages address alone does not provision trust. For planned rotation, ship a bridge release
pinning both old and new public keys while still signing with the old one; switch signatures
after rollout and retire the old pin in a subsequent trusted build. Old-only clients need a
manual upgrade after cutover. On compromise stop publishing and distribute a trusted replacement
with the compromised pin removed out of band; never accept feed-directed key replacement.

### Consumer contract for [#222](https://github.com/IrodoriApp/Irodori/issues/222)

- Cap the entire response at 256 KiB. The first 64 bytes are the Ed25519 signature over the
  remaining exact UTF-8 JSON bytes (`schema: "irodori-desktop-v1"`); no reserialization.
  Call `verifyDesktopFeed(bytes, pinnedPublicKeyObjects, minimumRevision)` **before** using
  any field. Use the greater of the embedded revision floor and the highest accepted revision;
  persist that revision and digest only after verification, reject different bytes at the
  same revision. UTC epoch milliseconds satisfy `issuedAt <= now < expiresAt`, at most 30 days.
  Refresh before expiry. Treat bad signatures, invalid data, rollback, stale cache or clock
  failures as no trusted offer, never as permission to fall back to unsigned metadata. Keep
  the app and offline notes available; a manual check can report failure.
- Only `builds` are downloads. Filter by platform, architecture, requirements and supported
  path first; unknown compatibility is not a match. Compare stable versions numerically.
  `desktopChanges(history, installed, target)` returns all highlights in `(installed, target]`.
  Surface every non-null `migrationWarning` before consent: 0.3.8 → 0.3.10 crosses 0.3.9
  (catalog 33 → 34, edit settings 21 → 22), 0.3.9 → 0.3.10 does not. Older apps including
  Mac 0.3.6 cannot read upgraded edits. Preserve `releaseUrl` for matching sources.
  Treat highlights as plain text.
- The v1 feed’s exact `notice` is a compatibility constant. The 0.3.15 validator
  rejects any other value and that app displays its own legacy warning until upgraded.
  Current builds use a separate EoMT credit for the offline highlights, About,
  update offers, Setup and release notes. Do not copy the feed notice into those surfaces.
  The Mac signer verifies each new archive's offline highlights against its own
  version. Published downloads through 0.3.15 require the original notice.
  Later downloads require the EoMT credit, including in a mixed inventory.
  Upgrade the signer kit before adding the first EoMT download.
- Bind package verification to the exact `url`. Call `verifyDesktopArchive(localPath, verifiedBuild)`
  against the signed size and SHA-256. A metadata signature is neither
  Developer ID signing nor notarization. Never use a renderer-supplied path, URL or key.

### GitHub distribution

Use `IrodoriApp/Irodori` and the organization Pages address below. Before
the next signing, [upgrade the existing signer](MACOS-FEED-SIGNER.md#upgrade-a-configured-kit)
with the reviewed organization-aware code. Preserve the previous receipt,
revision reservations and keys. The five builds in signed revision 4 keep
their exact original URLs in signed history. New entries use the organization.
The current reader opens the corresponding organization URLs directly so
the downloader still allows just one redirect to the release asset service.
Older clients do not follow the move. No transition release is planned.

The current project site serves only the small signed feed and a link to the installation guide.
Keep builds, checksums, notices and corresponding source files on their versioned
[GitHub Releases](https://github.com/IrodoriApp/Irodori/releases), not on Pages. Never
select a package via `releases/latest`. No store, paid Apple account or end-user GitHub
login is required for this distribution path.

For an approved release, [provision the main-process verification keys](../../docs/desktop-integration.md#optional-update-discovery)
at build time. The app expects the exact project URL below. A staged feed, a
local key or a Pages deployment alone does not enable discovery.

The following single-file procedure applies to manual releases. For a managed
Mac pilot, [stage and verify both files](MACOS-BREW-DISTRIBUTION.md#authenticated-tap-refresh)
together, including on renewals and Linux additions. The desktop-only command
refuses local directories containing a managed review or refresh file.

After signing, stage the public site **locally** in a new directory outside the private
archive directory. This uses the same verification as `verify` above, including every
referenced archive. It needs the public key only.

```sh
node scripts/release/desktop-feed.ts stage-pages /private/desktop-v1.signed /trusted/desktop.json /private /staging/irodori-pages
```

1. Review the revision against the last published inventory. Check the staged directory:
   `index.html`, `.nojekyll`, `.gitattributes` and `updates/desktop-v1.signed` only. Keep
   the hidden files to prevent Jekyll processing and Git line-ending conversion. Do not
   publish the archive directory, inventory, signing material, checkout or build logs.
2. **Only with release approval**, use a dedicated `gh-pages` branch whose root contains
   the staged files, including the hidden ones. For first deployment, configure
   [Settings → Pages → Deploy from a branch](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
   for that branch and `/(root)`, with HTTPS enforced. Do not point Pages at `main` or
   `docs/`. Staging neither creates a branch nor changes repository settings.
3. Before enabling checks in a release, confirm the exact project URL below returns
   the expected bytes anonymously over HTTPS without redirects. Use a fresh local
   destination; an error page, old cached response or failed comparison is **not** a
   successful deployment.

   ```sh
   curl --fail --silent --show-error --proto '=https' --location --max-redirs 0 \
     https://irodoriapp.github.io/Irodori/updates/desktop-v1.signed -o /staging/served.signed &&
     cmp /private/desktop-v1.signed /staging/served.signed &&
     node scripts/release/desktop-feed.ts verify /staging/served.signed /trusted/desktop.json /private
   ```

4. On the maintainer's Mac, finish every deployment with
   [`verify-published`](MACOS-FEED-SIGNER.md#seven-day-reminder) to check the
   exact public bytes and schedule the seven-day renewal alert in Reminders.
   An unpublished signature never moves the alert.
5. Re-sign **and deploy** the list before the 30-day expiry, even without a new
   build. This limits how long an old signed list can hide a newer release.
   The installed app, keys, downloads and offline notes do not expire. If a
   refresh is missed, checks have no trusted offer until a fresh list arrives.
   Use the [same-download refresh](MACOS-FEED-SIGNER.md#refresh-without-a-release)
   or increment the inventory revision and sign again. If a
   published revision needs correction, sign a **higher** revision with the last
   qualified inventory. Do not roll back the revision or replace an existing release tag.

V1 offers **manual installation only**. Existing Mac downloads are ad-hoc signed;
macOS may require user approval. [Mac qualification #224](https://github.com/IrodoriApp/Irodori/issues/224)
now targets [Homebrew-managed copies](../../docs/desktop-update-research.md).
Use the [fetch-only probe](../../docs/testing.md#homebrew-download-only) to
compare GitHub bytes with reviewed signed metadata in a disposable cache.
It neither authorizes installation nor replaces the distribution checks.
Never publish rehearsal packages, test metadata or fixture binaries. Keep
the GitHub instructions available and do not bypass Gatekeeper.
