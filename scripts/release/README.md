# First Linux desktop download

These are maintainer steps for **Bazzite x86-64**; none publishes a release or changes the user's desktop.
Normal local packaging still uses `npm run package:desktop`.

1. Start with a clean checkout, `npm ci --include=optional` and `npm run setup:electron`.
   Prepare the two codec archives from the [native prerequisites](../../docs/install.md#native-prerequisites).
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
