# Local desktop application

The selected Little Jizō supplies the application header mark and runtime
window/Dock identity. The header displays the bundled 64px PNG at 32px beside
the Irodori wordmark, within the existing 48px header. The user explicitly
requested this header replacement on 2026-11-02; it overrides the aperture mark
in the unchanged historical prototype. [Original provenance](../assets/app/icons/manifest.json) is unchanged;
[derived assets](../assets/app/icons/generated/manifest.json) contain reproducible
PNG sizes, macOS ICNS and Windows ICO. Regenerate with `npm run icons:generate`.
The script verifies the original SHA-256, uses the locked sharp/libvips versions
and deterministic Lanczos3 reduction, and strips metadata only from derivatives.

## Build on the target host

```sh
npm ci
npm run setup:electron
npm run package:desktop
```

Prepare the [host-native helpers](../README.md#linux-x64-native-prerequisites) before packaging. In particular, run `npm run build:cpu-native` after changing the pinned Electron runtime. A helper built against an older Electron/V8/Chromium tuple is not a valid substitute on macOS or Linux.
Packaging uses [@electron/packager](https://electron.github.io/packager/main/interfaces/Options.html)
and the installed Electron version for the current host/architecture. It produces
`dist/Irodori-darwin-<arch>/Irodori.app` or `dist/Irodori-linux-<arch>/irodori`.
The macOS application is unsigned and intended for local use. Public installers,
signing, notarization, Windows packaging and cross-compilation are separate work.

For a release candidate, audit the lockfile with `npm audit --omit=dev` **and** check Electron's entry in `npm audit --json`: the npm installer is development-only, but the Electron framework ships inside the app. A clean production audit alone is not clearance for distribution. Check the packaged module versions, keep developer tooling findings separate, and run the actual offline package test below. A successful dev launch is not a package test.

The stage contains the built application, matching installed production dependency
graph, licenses and icon provenance. Development dependencies, source photographs,
fixtures and test/benchmark directories are excluded. Workers, sharp, ExifTool,
LibRaw WASM, Dawn, the bundled Node binary and native helpers remain ordinary files
outside ASAR. Existing userData/sessionData/library paths, sandboxing and the typed
renderer bridge are preserved. The temporary packaging stage is removed afterwards.

## Bazzite user-local launcher

```sh
npm run package:desktop -- --install-launcher
```

The optional Linux-only flag writes the desktop entry into
`${XDG_DATA_HOME:-$HOME/.local/share}/applications/` and its icon into the matching
`icons/hicolor/256x256/apps/` tree. It needs no system installation or root access.
The launcher uses absolute, quoted paths and the desktop ID
`io.github.vaclavklima.Irodori`, matching Electron's desktop name and window class.
Keep the packaged application at its generated path, or regenerate the launcher
after moving it. Windows assets are supplied without claiming Windows runtime acceptance.

## Focused acceptance

`desktop-integration` verifies original/derivative hashes, alpha and dimensions,
platform container headers and desktop-entry path quoting. Real packaged startup
uses the shared launch/cleanup module with explicit isolated profiles and offline
networking. The original packaged main entry requires a foreground launch; it is
never silently substituted into a hidden test or added to routine fast checks.

For [maximized startup](https://github.com/VaclavKlima/Irodori/issues/169), the
unsigned app and `npm run dev` both opened at the full 1800 × 1063 work area on
an M4 Pro Mac without entering full screen. The packaged window could be restored
and resized to 1100 × 700 content, then reopened maximized on the next launch.

On Bazzite 45.20261125 (GNOME 51.1, Wayland, Electron 44.3.0), two isolated
`npm run dev` launches received a 3440 × 1408 maximized Wayland surface on the
3440 × 1440 primary monitor, leaving the 32 px GNOME bar. The Linux package
opened maximized, not full screen, on the second monitor's 1920 × 1080 work
area. After restoring to 1180 × 720 content, a second-instance activation
preserved that window and size; quitting and reopening the same profile
maximized it again. The two background-testing targets passed 1,144 cases
with no skips in 103.36 s; six hidden launches recorded no show/focus events.
This tests native window management, not HDR display behavior. Windows remains
unverified in [#170](https://github.com/VaclavKlima/Irodori/issues/170).

```sh
npm run verify -- --target desktop-package --foreground
```

Set `IRODORI_PACKAGED_EXECUTABLE` to test another existing host-native output.
The case checks packaged paths/security, byte-preserved Sony RAW import, the exact
shipped Node/worker decoder fallback, offline fonts/icon, restart and profile cleanup.
It compares the Editor's Maximum quality and explicit Custom HDR Q100 files
byte-for-byte, checks their gain map and compares the ordinary primary with
a separate Q100 SDR export. After restart it opens the published file in place,
waits for that photo's presentation, and checks for authored HDR data above SDR
white. The shipped Node/stdio MCP server must read the persisted mask edit.
Finder/Dock/application-switcher and Bazzite launcher/dock appearance require actual
foreground verification. Keep unavailable platform criteria open under backlog #21.
See [Sunflower acceptance](design/sunflower-acceptance.md) for this migration's evidence.

## Electron 44.12.1 on Bazzite — December 6, 2026

**Candidate only; physical SDR → HDR → SDR is still unverified.** [PR #167](https://github.com/VaclavKlima/Irodori/pull/167)
incorporates `main` at `6dd9aba` and its v3 codec. The original Apple Silicon
package used v2; this Linux result does not qualify the Mac rebuild ([#171](https://github.com/VaclavKlima/Irodori/issues/171)).

The unsigned package ran on Bazzite 45.20261205 x64, GNOME 51.1 Wayland,
RX 7900 XTX / RADV (Mesa 26.3.1). It contains Electron 44.12.1, Chromium
152.0.7977.169, V8 15.2.124.45-electron.0, bundled worker Node 24.20.0,
sharp 0.35.6 / libvips 8.18.8 and MCP SDK 1.32.2. All 134 host production
module paths/versions matched the lock. The mask, RAW and HDR codec helpers
were rebuilt; their staged and packaged SHA-256 values matched. Only the
selected Linux native codec is copied alongside the shared WASM and notices.
No encoder or display fallback was enabled.

| Check                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Exact native mask            | All 24 synthetic combinations matched. Both committed Sony RAWs (`sony-zv1.ARW`, `DSC03243.ARW`) matched the actual Electron oracle at all 14 mip levels, with zero differing bytes and no primitive-control failures. The tested helper and Electron framework matched the package.                                                                                                                                                                                                                                     |
| Full-size Q100               | The packaged Linux v3 codec and its WASM reference returned the same 43,843,820-byte, 5422 × 3622 JPEG (`c8a523a6…`). Every reconstructed binary16 word matched at headrooms 1, 2 and 4; maximum sampled independent error 0.003601, limit 0.02. Native peak RSS was 839,929,856 bytes; WASM heap capacity was 842,203,136 bytes.                                                                                                                                                                                        |
| Packaged workflow            | Maximum and explicit Custom HDR Q100 produced identical 42,759,077-byte files (`cb235aaa…`) with the separately exported SDR primary intact. The original and saved edit history survived restart; the reopened JPEG contained authored highlights above white. The packaged MCP server read the same saved revision/settings.                                                                                                                                                                                           |
| Native pickers               | In the visible, isolated packaged Editor, zoom and crop aspect each held an actual Wayland popup for over 3.3 s. Mouse-open/choice emitted one trusted input/change pair; keyboard-open/Escape and outside dismissal did not change the value or photo history. Wayland `xdg_popup` creation, configure and destruction were observed for all six cases. The 44.3.0 refresh workaround stayed **off**.                                                                                                                   |
| Physical monitor transitions | Both monitors stayed in GNOME color mode 0 (SDR); the packaged window on the LG reported zero headroom stops. The MSI advertises an HDR mode, but support is not a transition. No desktop settings were changed. Resume [#173](https://github.com/VaclavKlima/Irodori/issues/173) in an attended session: keep the photo and edits fixed; observe updated display generations and matching frames on real SDR, HDR with positive headroom, then SDR again. File reconstruction is not evidence of physical presentation. |

On `b2018fb`, the 13 background targets (`native-mask-portability`,
`native-hdr-mask-capability`, `native-hdr-mask-lifecycle`, `export-gain-map-quality`,
`export-encoder-selection`, `export-native`, `export-native-fullsize`,
`export-rendering`, `export-proof-rendering`, `export-resources-encoder`,
`hdr-jpeg`, `editor-mcp`, `camera-control-mcp`) passed **1,202 checks in 383.18 s**,
zero failures/skips. The full-size check used the package's codec directory
and the reconstruction checks used the pinned 3.2.0 independent JPEG reader.

On `38bbf71`, `npm run verify -- --target desktop-package --foreground`
passed **1,143 checks in 124.52 s**, zero failures/skips. Counts overlap, not
additive. Initially the separate full-RAW object-selection step correctly
refused 2,102 MiB against the Automatic 2,048 MiB GPU budget; a subsequent
cold statistics request raced the newly registered preview. Both failures
reproduced. The isolated test uses a 4,096 MiB GPU preference for the mask
edit only, restores Automatic before restart, and waits for the reopened
photo rather than retrying cancelled statistics. Q100 used Automatic throughout.
Repackaging removed the unused macOS codec; the Linux runtime and renderer
payloads matched those of the numerical and picker runs. Two subsequent picker
repeat attempts stopped on native focus loss and are not counted as passes.
