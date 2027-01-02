# Irodori for Apple Silicon

This ZIP contains the photo editor for Macs with an Apple M-series chip running **macOS 26 or later**. No Node.js installation or build is needed.

**Before upgrading from a version older than 0.3.9 (including Mac 0.3.6):** Quit Irodori and back up the entire photo folder. Opening the new app upgrades the catalog and writable folder settings, saving a backup of the folder database. Older builds cannot read the upgraded edits. Wait if you still need to share edits with an older device. Originals are unchanged.

Verify the ZIP before expanding it. Move the entire `Irodori.app` to Applications in your home folder (`~/Applications`) and keep the previous copy until the new one opens normally. The app has an ad-hoc signature, not an Apple Developer ID signature or notarization. See [Apple’s first-launch guidance](https://support.apple.com/en-us/102445). Stop if macOS refuses to open it. Do not remove quarantine or disable Gatekeeper.

Open HEIC and HEIF photos, including supported Apple and ISO HDR gain maps. To save a copy, choose **Export → Custom… → File format → HEIC**. Quick presets write JPEGs.

Open the version in the status bar for **What’s new** offline. In builds with update checks enabled, **Update** appears beside Settings when a compatible download is available. You can turn off automatic checks in About. Installation is manual.

**Select Sky model: EoMT-S (MIT).** TU/e’s Mobile Perception Systems Lab trained
the model with Meta’s DINOv2 backbone. Greycard converted it to ONNX and Irodori
adapted the graph for native WebGPU. The [credits and changes](app/out/main/object-selection-model/automatic/NOTICE),
[EoMT license](app/out/main/object-selection-model/automatic/LICENSE-EoMT.txt) and
[DINOv2 license](app/out/main/object-selection-model/automatic/LICENSE-DINOv2.txt)
are included offline.

## Sources and replaceable libraries

These paths are relative to `Irodori.app/Contents/Resources` (in Finder, choose **Show Package Contents**). See the [project notice](app/NOTICE), [Electron and Chromium notices](app/licenses/electron/LICENSES.chromium.html), `app/licenses/electron/frameworks/`, [runtime notices](app/licenses/desktop-runtime/README.md) and [component notice index](app/licenses/components/index.json).

- **Application and LibRaw:** [tagged v0.3.16 source](https://github.com/IrodoriApp/Irodori/tree/v0.3.16). The [LibRaw source kit](app/sources/libraw/vendor/libraw/README.md) includes the pristine archives, modified wrapper and CDDL-covered Irodori sources. The Mac uses LibRaw WASM, not the Linux native sensor helper.
- **HEIC:** Encoding and decoding use the Mac’s built-in ImageIO and Core Image frameworks. The [adapter](https://github.com/IrodoriApp/Irodori/blob/v0.3.16/assets/app/heic/README.md) includes [MIT-licensed HEIF container tools](app/out/main/heic/LICENSE-MIT), not an HEVC codec.
- **sharp/libvips:** The [library source companion](https://github.com/IrodoriApp/Irodori/releases/download/v0.3.16/Irodori-0.3.16-linux-x64-sources.tar.zst) is shared with Linux despite its filename. It contains library source trees, patches, and the same sharp-libvips 1.3.5 recipe. Use **`./build.sh darwin-arm64v8`**, not the Linux target, from the extracted `archives/sharp-libvips-1.3.5.tar.gz`. See the [exact upstream Mac build](https://github.com/lovell/sharp-libvips/actions/runs/46152652527/job/141002614073). The components of the shipped dylib are in [versions.json](app/node_modules/@img/sharp-libvips-darwin-arm64/versions.json).
- **Electron/FFmpeg:** The same companion contains Electron 44.12.1’s `DEPS`, FFmpeg patch series and build instructions. Use the [matching FFmpeg source](https://github.com/IrodoriApp/Irodori/releases/download/v0.3.16/ffmpeg-2b68d2ba.tar.gz). The replaceable `libffmpeg.dylib` is in `Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries`. The Electron [source and platform build instructions](https://github.com/electron/electron/blob/v44.12.1/docs/development/build-instructions-gn.md) also identify the Mac framework dependencies.
- **Complete pristine inputs:** With Python 3.11+ and curl, run `python3 app/sources/runtime/linux-sources.py /path/to/cache` from this Resources directory. Despite the historical name, these are the pinned inputs to both builds. Rerun with `--offline` to verify every archive, patch and locked librsvg crate. None is needed to run the editor.

To try a modified ABI-compatible libvips, quit Irodori and work on **a copy** of the app. Replace `Contents/Resources/app/node_modules/@img/sharp-libvips-darwin-arm64/lib/libvips-cpp.8.18.8.dylib` in that copy, keeping its filename and install name. For a locally built replacement, `codesign --force --sign - /path/to/replacement.dylib` supplies a local ad-hoc signature. Reseal the copy with `codesign --force --sign - /path/to/Irodori.app`, then `codesign --verify --deep --strict /path/to/Irodori.app`. For a change inside Electron Framework, reseal that framework before the app. No developer account or signing key is needed. These steps are for modifying your own copy, not for opening a download. Irodori does not restrict debugging a replacement. Restore the original app to undo the change.
