# Install Irodori

## Before upgrading

Quit Irodori on all devices that share a photo folder. On both Mac and Linux, 0.3.11 uses the same storage format as 0.3.9. Upgrading from 0.3.8 or earlier migrates the device catalog and writable folder settings for [color controls inside masks](features/local-adjustments.md#masked-creative-color--issue-213). Irodori saves a backup of `Irodori.settings.sqlite` beside the folder database before migrating it. Original photos stay unchanged.

**Versions before 0.3.9 cannot read upgraded edits.** Update all devices before reopening a shared folder, or keep a separate copy of the whole folder for older versions.

Back up the whole photo folder first, including `Irodori.settings.sqlite` and any `.irodori` directories. Keep the working app until the new copy opens normally. Restoring an older app does not undo a database migration.

The published Mac and Linux 0.3.11 downloads predate [optional update checks](using-irodori.md#check-for-updates-and-read-release-notes). The first upgrade is manual. Use the download for your platform, not the newest tag on GitHub.

## macOS download

Use the [Irodori 0.3.11 Apple Silicon app](https://github.com/VaclavKlima/Irodori/releases/download/v0.3.11/Irodori-0.3.11-macos-arm64.zip) on a Mac with an **Apple M-series chip and macOS 26 or later**. Check **Apple menu → About This Mac** if you’re unsure. The bundled GPU runtime sets the OS minimum. There is no Intel Mac download.

1. Download the ZIP and its [SHA-256 checksum](https://github.com/VaclavKlima/Irodori/releases/download/v0.3.11/Irodori-0.3.11-macos-arm64.zip.sha256) to the same folder. In Terminal, open that folder (for example `cd ~/Downloads`) and run:

   ```sh
   shasum -a 256 -c Irodori-0.3.11-macos-arm64.zip.sha256
   ```

   Continue only if it prints `Irodori-0.3.11-macos-arm64.zip: OK`. If Safari already expanded the ZIP, turn off **Open “safe” files after downloading** in Safari settings and download it again to verify the archive.

2. Quit any running copy of Irodori and [check folder compatibility](#before-upgrading) if you’re upgrading. Double-click the verified ZIP in Finder, then move the entire **Irodori.app** to **Applications** in your home folder (`~/Applications`). Open it from there. No installer, administrator privileges, developer tools or account are needed for manual editing.
3. This build is **ad-hoc signed**, not Developer ID signed or notarized by Apple. If macOS says it cannot verify the developer, and you trust this verified download, try opening it once, then use **System Settings → Privacy & Security → Open Anyway** for **Irodori**. Do not disable Gatekeeper. If the checksum differs or macOS reports damage or malware, stop rather than overriding the warning. [Apple’s first-launch guidance](https://support.apple.com/en-us/102445).

When you’re ready, [try your first edit](../README.md#try-your-first-edit). The [release notes](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.11) and `Contents/Resources/READ-ME-FIRST.md` inside the app identify its corresponding sources and third-party notices.

## Linux download

The [v0.3.11 release](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.11) includes an unsigned, portable **Linux x86-64** app tested on Bazzite. You need `sha256sum`, `tar` and `zstd` to verify and unpack it, but no npm, Rust, `camera-runtime` or source download.

If you’re upgrading, quit Irodori and [check folder compatibility](#before-upgrading) first.

1. Download the [app archive](https://github.com/VaclavKlima/Irodori/releases/download/v0.3.11/Irodori-0.3.11-linux-x64.tar.zst) and [SHA256SUMS](https://github.com/VaclavKlima/Irodori/releases/download/v0.3.11/SHA256SUMS) into the same folder.
2. Open a terminal there and verify the download:

   ```sh
   sha256sum --check --ignore-missing SHA256SUMS
   ```

   Continue only if it prints `Irodori-0.3.11-linux-x64.tar.zst: OK`.

3. Extract into a **new directory** and launch:

   ```sh
   mkdir -p "$HOME/.local/opt"
   mkdir "$HOME/.local/opt/irodori-0.3.11" &&
     tar --zstd -xf Irodori-0.3.11-linux-x64.tar.zst -C "$HOME/.local/opt/irodori-0.3.11" --strip-components=1 &&
     "$HOME/.local/opt/irodori-0.3.11/irodori"
   ```

   On later launches, run `~/.local/opt/irodori-0.3.11/irodori`. Keep the whole directory together. Unpacking does not install a desktop shortcut or import any photos. When you’re ready, [try your first edit](../README.md#try-your-first-edit).

**Washed-out menus on a Wayland SDR display?** Fully quit Irodori, then run `~/.local/opt/irodori-0.3.11/irodori --sdr-compatibility`. This changes window presentation, not your library, edits or exports. Quit and launch normally for HDR preview. See [launcher options and the older v0.3.1 workaround](desktop-integration.md#wayland-sdr-compatibility).

## Model terms for both downloads

**Select Sky model: noncommercial use only (CC BY-NC 4.0).** Do not use the bundled Meta sky weights for commercial work without separate permission. This does not restrict Select Background, manual tools or Irodori’s Apache-2.0 code. See the [credits and changes](../assets/app/object-selection/automatic/NOTICE) and [full model license](../assets/app/object-selection/automatic/LICENSE-Mask2Former-weights-CC-BY-NC-4.0.txt). The same terms apply to the model in v0.3.0; its MIT-only model notice was incomplete.

## Build from source

If you prefer to build locally, use **Apple Silicon macOS** or **Linux x86-64**. Windows packaging is not supported.

Download and extract the [v0.3.11 application source](https://github.com/VaclavKlima/Irodori/archive/refs/tags/v0.3.11.tar.gz), or use a Git clone if contributing. The source archive includes the build inputs but omits test photographs; a clone includes them. Run the following in the extracted `Irodori-0.3.11` directory or the root of your clone.

Install Node.js **24 or newer** (24 LTS recommended), npm, Rust with Cargo, Python 3, a C/C++ toolchain and an archiver. Linux also needs GNU Make, CMake, NASM, `patch`, `curl` and `tar`. Keep npm optional dependencies and install scripts enabled.

```sh
npm ci --include=optional
npm run setup:electron
```

### Native prerequisites

For builds from the HEIC-enabled checkout, use Rust 1.88 or later and Cargo.
The [system HEIC adapter](../assets/app/heic/README.md) builds automatically.
On macOS use Xcode Command Line Tools with the macOS 26+ SDK. On Linux
install `libheif` development headers (1.20+; `libheif-devel` on Fedora)
and binutils (`readelf`). These are build prerequisites, not libraries to
copy into the portable app. For HEIC at runtime, the Linux host needs
`libheif.so.1` with HEVC decoder support (e.g. libde265) and an HEVC encoder
(e.g. x265) for export. Plugin availability depends on the distribution.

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
