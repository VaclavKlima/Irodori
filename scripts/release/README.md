# Desktop downloads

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
   Verify `readelf -d resources/app/out/main/heic/irodori-heic` needs `libheif.so.1`;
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
5. On the re-extracted app, run `python3 scripts/release/check-linux-download.py /path/to/Irodori-linux-x64 --edition noncommercial-sky`.
   It checks workstation paths, link destinations, file modes, helper hashes, model parts, exact attribution/license and the recipient-facing notice. Without that edition flag the **general-use** check must reject the same app.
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

The currently qualified **Select Sky** graph contains pretrained weights listed as **CC BY-NC 4.0**
by [Meta](https://github.com/facebookresearch/Mask2Former/blob/9b0651c6c1d5b3af2e6da0589b719c514ec0d69a/MODEL_ZOO.md#license).
The approved personal-project distribution keeps Select Sky with an explicit
**noncommercial use only** notice in the app, README, archive and release notes.
This is not commercial clearance. Another model or edition needs its own review;
do not remove model chunks, bypass a failing hash, or move an existing tag.

## Signed desktop metadata (v1)

[Release metadata #221](https://github.com/VaclavKlima/Irodori/issues/221) is local tooling,
not an updater or permission to publish. Existing downloads require a manual upgrade.
The [verification contract](../../src/main/desktop-releases.ts) needs no Electron, network,
user profile or library. Run `npm run verify -- --target desktop-releases` for disposable-key,
synthetic archive checks, **not** release qualification.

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

### Sign, verify, then publish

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

### Consumer contract for [#222](https://github.com/VaclavKlima/Irodori/issues/222)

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
  Mac 0.3.6 cannot read upgraded edits. Preserve `notice` and `releaseUrl` for model terms
  and matching sources. Treat highlights as text, not markup or commands.
- Bind package verification to the exact `url`. Call `verifyDesktopArchive(localPath, verifiedBuild)`
  against the signed size and SHA-256. A metadata signature is neither
  Developer ID signing nor notarization. Never use a renderer-supplied path, URL or key.

### GitHub distribution

The project site serves only the small signed feed and a link to the installation guide.
Keep builds, checksums, notices and corresponding source files on their versioned
[GitHub Releases](https://github.com/VaclavKlima/Irodori/releases), not on Pages. Never
select a package via `releases/latest`. No store, paid Apple account or end-user GitHub
login is required for this distribution path.

For an approved release, [provision the main-process verification keys](../../docs/desktop-integration.md#optional-update-discovery)
at build time. The app expects the exact project URL below. A staged feed, a
local key or a Pages deployment alone does not enable discovery.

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
     https://vaclavklima.github.io/Irodori/updates/desktop-v1.signed -o /staging/served.signed &&
     cmp /private/desktop-v1.signed /staging/served.signed &&
     node scripts/release/desktop-feed.ts verify /staging/served.signed /trusted/desktop.json /private
   ```

4. Re-sign and refresh before the 30-day expiry, even without a new build. If a
   published revision needs correction, sign a **higher** revision with the last
   qualified inventory. Do not roll back the revision or replace an existing release tag.

V1 offers **manual installation only**. Existing Mac downloads are ad-hoc signed;
macOS may require user approval. [Mac qualification #224](https://github.com/VaclavKlima/Irodori/issues/224)
now targets [Homebrew-managed copies](../../docs/desktop-update-research.md).
Use the [fetch-only probe](../../docs/testing.md#homebrew-download-only) to
compare GitHub bytes with reviewed signed metadata in a disposable cache.
It neither authorizes installation nor replaces the distribution checks.
Never publish rehearsal packages, test metadata or fixture binaries. Keep
the GitHub instructions available and do not bypass Gatekeeper.
