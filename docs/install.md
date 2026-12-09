# Install Irodori

## Linux download

The [v0.3.6 release](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.6) includes an unsigned, portable **Linux x86-64** app tested on Bazzite. You need `sha256sum`, `tar` and `zstd` to verify and unpack it, but no npm, Rust, `camera-runtime` or source download.

1. Download the [app archive](https://github.com/VaclavKlima/Irodori/releases/download/v0.3.6/Irodori-0.3.6-linux-x64.tar.zst) and [SHA256SUMS](https://github.com/VaclavKlima/Irodori/releases/download/v0.3.6/SHA256SUMS) into the same folder.
2. Open a terminal there and verify the download:

   ```sh
   sha256sum --check --ignore-missing SHA256SUMS
   ```

   Continue only if it prints `Irodori-0.3.6-linux-x64.tar.zst: OK`.

3. Extract into a **new directory** and launch:

   ```sh
   mkdir -p "$HOME/.local/opt"
   mkdir "$HOME/.local/opt/irodori-0.3.6" &&
     tar --zstd -xf Irodori-0.3.6-linux-x64.tar.zst -C "$HOME/.local/opt/irodori-0.3.6" --strip-components=1 &&
     "$HOME/.local/opt/irodori-0.3.6/irodori"
   ```

   On later launches, run `~/.local/opt/irodori-0.3.6/irodori`. Keep the whole directory together. Unpacking does not install a desktop shortcut or import any photos. When you’re ready, [try your first edit](../README.md#try-your-first-edit).

**Washed-out menus on a Wayland SDR display?** Fully quit Irodori, then run `~/.local/opt/irodori-0.3.6/irodori --sdr-compatibility`. This changes window presentation, not your library, edits or exports. Quit and launch normally for HDR preview. See [launcher options and the older v0.3.1 workaround](desktop-integration.md#wayland-sdr-compatibility).

**Select Sky model: noncommercial use only (CC BY-NC 4.0).** Do not use the bundled Meta sky weights for commercial work without separate permission. This does not restrict Select Background, manual tools or Irodori’s Apache-2.0 code. See the [credits and changes](../assets/app/object-selection/automatic/NOTICE) and [full model license](../assets/app/object-selection/automatic/LICENSE-Mask2Former-weights-CC-BY-NC-4.0.txt). The same terms apply to the model in v0.3.0; its MIT-only model notice was incomplete.

## Build from source

You can build locally on **Apple Silicon macOS** or **Linux x86-64**. There is no signed or notarized macOS download; [Apple Silicon package verification](https://github.com/VaclavKlima/Irodori/issues/178) is tracked separately. Windows packaging is not supported.

Download and extract the [v0.3.6 application source](https://github.com/VaclavKlima/Irodori/archive/refs/tags/v0.3.6.tar.gz), or use a Git clone if contributing. The source archive includes the build inputs but omits test photographs; a clone includes them. Run the following in the extracted `Irodori-0.3.6` directory or the root of your clone.

Install Node.js **24 or newer** (24 LTS recommended), npm, Rust with Cargo, Python 3, a C/C++ toolchain and an archiver. Linux also needs GNU Make, CMake, NASM, `patch`, `curl` and `tar`. Keep npm optional dependencies and install scripts enabled.

```sh
npm ci --include=optional
npm run setup:electron
```

### Native prerequisites

On **both platforms**, build the HDR clipping-mask helper before development or packaging:

```sh
npm run build:cpu-native
```

**Linux x86-64:** the checkout provides the pinned [LibRaw source](../vendor/libraw/README.md). Fetch the two HDR JPEG source archives below, then build the RAW and export helpers. The builders verify the exact archive SHA-256 values before compiling.

```sh
mkdir -p artifacts/release-inputs
curl -fL https://codeload.github.com/google/libultrahdr/tar.gz/refs/tags/v2.0.2 -o artifacts/release-inputs/source.tar.gz
curl -fL https://codeload.github.com/libjpeg-turbo/libjpeg-turbo/tar.gz/refs/tags/3.1.0 -o artifacts/release-inputs/jpeg.tar.gz
npm run build:raw-native
IRODORI_CODEC_ARCHIVE_DIR="$PWD/artifacts/release-inputs" npm run build:export-native
```

**Apple Silicon:** the source includes the accepted C++ HDR JPEG helper and its checksum. There is no separate native RAW build on macOS. To rebuild the encoder instead, install CMake, Make and `patch`, then run `npm run build:export-native`. See the [HDR encoder build guide](../native/irodori-codec/README.md#build-and-package) for pinned inputs and platform details.

### Run or package the app

- **For development:** run `npm run dev` in a graphical session. For verification and extension guides, see [Contributing](../CONTRIBUTING.md).
- **Linux:** run `npm run package:desktop -- --install-launcher`, then choose **Irodori** from Applications or run `./dist/Irodori-linux-x64/irodori`. Keep that directory in place: the launcher points to it. See [desktop integration](desktop-integration.md#bazzite-user-local-launcher) for shortcut details.
- **macOS:** run `npm run package:desktop`, then copy `dist/Irodori-darwin-arm64/Irodori.app` to Applications. This is an unsigned local build.
