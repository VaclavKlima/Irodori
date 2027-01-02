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

Follow [Build from source](install.md#build-from-source) to install dependencies, prepare the host-native helpers and package the app, in that order. In particular, rerun `npm run build:cpu-native` after changing the pinned Electron runtime. A helper built against an older Electron/V8/Chromium tuple is not a valid substitute on macOS or Linux.
Packaging uses [@electron/packager](https://electron.github.io/packager/main/interfaces/Options.html)
and the installed Electron version for the current host/architecture. It produces
`dist/Irodori-darwin-<arch>/Irodori.app` or `dist/Irodori-linux-<arch>/irodori`.
The normal macOS package is an unsigned local build. The [Apple Silicon release
recipe](../scripts/release/README.md#apple-silicon-download) adds the required notices and
an ad-hoc resource seal for the downloadable ZIP. Developer ID signing, notarization,
Windows packaging and cross-compilation are separate work.

For a release candidate, audit the lockfile with `npm audit --omit=dev` **and** check Electron's entry in `npm audit --json`: the npm installer is development-only, but the Electron framework ships inside the app. A clean production audit alone is not clearance for distribution. Check the packaged module versions, keep developer tooling findings separate, and run the actual offline package test below. A successful dev launch is not a package test.

The stage contains the built application, matching installed production dependency
graph, licenses and icon provenance. Development dependencies, source photographs,
fixtures and test/benchmark directories are excluded. Workers, sharp, ExifTool,
LibRaw WASM, Dawn, the bundled Node binary and native helpers remain ordinary files
outside ASAR. Existing userData/sessionData/library paths, sandboxing and the typed
renderer bridge are preserved. The temporary packaging stage is removed afterwards.

## Optional update discovery

[Discovery #222](https://github.com/IrodoriApp/Irodori/issues/222) consumes the
[signed v1 contract](../scripts/release/README.md#signed-desktop-metadata-v1).
See [About and Update](using-irodori.md#check-for-updates-and-read-release-notes)
for the manual workflow. No production pin or Pages deployment is supplied here.
Unconfigured builds stay offline. No runtime environment variable, preference or
renderer request can choose a feed, file or key.

**Provision only an approved release build.** Verify the SPKI public key fingerprints
out of band, independently of the feed. Generate a reviewed JSON file outside the
checkout with the [release config command](../scripts/release/README.md#provision-a-release-build).
It contains exactly these fields:

- `publicKeys`: one to four distinct, standard base64-encoded **public** Ed25519
  SPKI DER keys, without line breaks (`openssl base64 -A -in release-public.der`).
  Use multiple pins only during reviewed rotation. Never pass a private key.
- `minimumRevision`: a positive integer no lower than the approved revision floor.
- `installation`: `"manual"` for the v1 ZIP or portable tar.zst.

Set `IRODORI_DESKTOP_UPDATE_CONFIG=/absolute/path/to/reviewed-public.json` for
`npm run package:desktop` (or its platform candidate variant) **at build time only**.
The [build](../electron.vite.config.ts) validates the file and embeds the public
configuration in main. Only a packaged launch without an explicit isolated
`--user-data-dir` can use it. Ordinary development and automated launches do not
check. The dedicated hidden fixture injects an in-memory response, ephemeral pin
and inert browser adapter in the unpackaged test entry only.

The [private Mac bridge](../scripts/release/MACOS-BREW-DISTRIBUTION.md#offline-manual-setup-bridge)
is mutually exclusive with that online configuration and with Homebrew
enrollment. **Irodori → Verify Irodori Setup…** is a native command on the
manual copy only. Its file picker uses the main-process picker guard. No
IPC, environment variable at launch or downloaded file provisions trust.
Verification can advance the existing device-local revision barrier, but
never extracts, launches or adopts the download.

Main starts after workspace restoration. It checks locally for Apple Silicon macOS
using Electron’s product version, or Bazzite x86-64 using `ID=bazzite` and the
version definitions of the mapped system `libc` and `libstdc++` providers. Linux
requires readable `/proc/self/maps`, providers under `/usr/lib64` or `/lib64` and
`/usr/bin/readelf`. Missing, ambiguous or unknown evidence disables the offer;
a kernel number or tested distro version never supplies an ABI floor. Measure
the actual package requirements separately as described in the release contract.

Manual-install checks fetch only `https://irodoriapp.github.io/Irodori/updates/desktop-v1.signed`
without redirects, cookies or personalization (ordinary network addressing still
applies). Only a registered private shared Mac candidate with an eligible offer
also checks [signed Homebrew evidence](../scripts/release/MACOS-BREW-DISTRIBUTION.md#authenticated-tap-refresh)
at `updates/homebrew-v1.json` on the same origin. The total check timeout is
15 seconds and the body cap is 256 KiB per response. Feed signature verification
precedes parsing. `desktop-updates.json` in Electron user data is a bounded local
record of preference, skip, last check attempt, highest authenticated revision,
SHA-256 and expiry, plus successful launch and notes range. Unreadable state
fails closed. No offer or package is loaded from that file. Resetting the entire
profile loses that history; the embedded revision floor still applies.

Automatic checks wait at least eight seconds after restoration and normally run
daily. They can refresh earlier near expiry, at most hourly. Manual checks do not
change the automatic preference. A new check retires the previous offer; expiry,
resume and link use recheck freshness. Only a trusted button click can ask main
to open a verified release or archive in the external browser. **Public
packages** have no in-app transfer, replacement, restart or service after
quit. The [private Homebrew handoff](desktop-update-research.md#private-homebrew-handoff)
requires a [separately pinned supervisor](desktop-update-research.md#private-homebrew-supervisor)
that the public entry does not supply. Only a private managed build waits
for startup admission before opening resource settings and the photo library.
The isolated, unpackaged editor tests use an inert installer.
See the [managed update decision](desktop-update-research.md) and
[verification runbook](testing.md#desktop-updates).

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

### Wayland SDR compatibility

If the **whole window**, including its toolbar and icon, looks washed out on an
SDR display, quit the editor and run `./irodori --sdr-compatibility` from the
packaged directory. In desktops that expose launcher actions (such as GNOME),
right-click the installed Irodori application and choose **Open in SDR compatibility mode**.
To make only a personal Desktop copy use this mode on double-click, append
` --sdr-compatibility` after the quoted executable on its main `Exec=` line.
Leave the Applications entry's default command unchanged.

This Linux/Wayland option forces Chromium's sRGB color profile and disables
`WaylandWpColorManagerV1` before the first window. Forcing sRGB alone did not
correct the Bazzite user's display. The opt-in path retains the normal hardware
WebGPU/Vulkan configuration; the switch is ignored outside Linux/Wayland.
Editor and Output preview stay SDR/sRGB for this
process, even if a monitor advertises HDR; the probe still reports actual
capabilities. This is a startup option, not a theme change or monitor modeset.
It does not rewrite the saved workspace preview preference,
use a different library, or change exported pixels.

Fully quit before switching back to the normal HDR-capable launcher: both
commands share one profile and a second invocation focuses its existing window.
The [v0.3.1 download](https://github.com/IrodoriApp/Irodori/releases/tag/v0.3.1)
predates the named option. For that older executable, use
`./irodori --force-color-profile=srgb --disable-features=WaylandWpColorManagerV1`
instead. v0.3.2 recognizes that exact pair as the same display policy: existing
shortcuts do not need new arguments when pointed at the updated executable.

## Focused acceptance

For [#180](https://github.com/IrodoriApp/Irodori/issues/180), set
`IRODORI_PACKAGED_EXECUTABLE` to the new Linux executable and run
`npm run verify -- --target desktop-integration --target mutter-output-mode --target desktop-sdr-compatibility --foreground`
on a hardware-accelerated Wayland display. The packaged test reopens the same
isolated profile normally after a compatibility launch. Neither a virtual
display nor an Electron capture is a physical luminance measurement.

On Bazzite with Electron 44.12.1 and a private Mutter 51.1 SDR display, the
normal package bound `wp_color_manager_v1` and tagged its top-level surface.
The same package with `--sdr-compatibility` did neither. Both freedesktop entry
points opened the same private profile with the Radeon hardware adapter and
the saved HDR preference intact. Recheck the native surface when upgrading
Electron: an SDR preview badge alone does not establish how the window is tagged.

`desktop-integration` verifies original/derivative hashes, alpha and dimensions,
platform container headers and desktop-entry path quoting. Real packaged startup
uses the shared launch/cleanup module with explicit isolated profiles and offline
networking. The original packaged main entry requires a foreground launch; it is
never silently substituted into a hidden test or added to routine fast checks.

For [maximized startup](https://github.com/IrodoriApp/Irodori/issues/169), the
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
unverified in [#170](https://github.com/IrodoriApp/Irodori/issues/170).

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

## Dependency refresh candidate — December 7, 2026

[Draft PR #167](https://github.com/IrodoriApp/Irodori/pull/167) pairs the
[qualified Mac v3 encoder](../native/irodori-codec/README.md#apple-silicon-v3-qualification--december-7-2026)
with Electron 44.12.1, MCP SDK 1.32.2 and sharp 0.35.6. The separately shipped
worker is **Node 24.23.0** on all six optional package targets. Application
updates include ExifTool wrapper 38.3.0 (Perl/Windows distributions 13.59.3),
Dawn `webgpu` 0.6.2, React/DOM 19.3.1 and Lucide 1.88.0. Build/test updates
stay on Vite 7 and ESLint 10; Playwright Test 1.65.2 and Playwright MCP 0.0.86
keep their own declared Playwright versions. TypeScript, electron-vite and
the pinned RAW, JPEG, merge and camera toolchains are not major-migrated.
[LibRaw 0.22.3 input hardening](https://github.com/IrodoriApp/Irodori/issues/174)
is a separate native/WASM review before public distribution, not something an
npm audit can clear.

The `desktop-package` case checks the actual worker executable's version and
the entire host production module inventory. It starts the restricted Console
PTY with a test-only Codex stand-in (no account or model calls), exercises
packaged stdio MCP, and exports/reopens a real Sony Q100 photo. The optional
`desktop-worker-upgrade` target first registers a **copy** of a tracked RAW and
saves an exposure edit with the old package. The new package must keep the
same ID, unchanged original and saved history, and be able to undo and redo
the edit in the same isolated profile. Neither case opens a personal library.

**Mac package, M4 Pro / macOS 27.2.1.** At `92e748e` the offline app contained
136 host production module paths and versions matching the lockfile. Its
worker reported v24.23.0; the packaged ExifTool executable reported 13.59
and read the tracked ZV-1 original without modifying it. Both Q100 actions
again returned the same 42,762,410-byte JPEG as the previous package (SHA-256
`2c89cb1c79299bacef4b095cfd281753d41a7d4c529f1524d3d1d69e51a3d1d0`).
SDR primary, original, edit history and reopened HDR content passed. A
separate clean profile edited with `8da96f9` + v3 / worker v24.20.0 reopened
with v24.23.0; Undo and Redo preserved the photo and settings. The two
foreground targets passed; the invocation reported 1,112 passed, no failures,
34 Linux-only skips in 99.51 s (incomplete, exit 2). Both npm audits had
zero findings.

The initial packaged Console check reproduced `posix_spawnp failed` with
the upstream mode-0644 Darwin `node-pty` helper. A clean `npm ci` now sets
mode 0755 on that host prebuild without changing its bytes or enabling
additional agent tools. The repackaged Console started the offline fixture,
showed its terminal output and delivered an interrupt.

The installed Codex 0.174.0 also exposed a pre-existing preflight refusal on
the previous PR head. Its daemon-update inventory flag is managed outside the
session. The [daemonless compatibility check](features/agent-console.md#automatic-release-compatibility--november-14-2026)
still requires the strict session overrides, in-app updates off and the
original photo-tool restrictions. No sign-in or model turn is part of these
checks.

**Final worker, GPU and MCP checks.** The 17 background targets listed below
(with `mcp-import` run separately) had 1,214 passes, 0 failures and 37 Linux-only
skips in 264.93 s (exit 2). Both real photographic native mask mip chains
matched the renderer exactly. The edited 5422 × 3622 Sony native Q100 JPEG
also retained its earlier hash (`1d4930a9…`); full-map source error was
1.27824 ΔE_ITP native versus 1.27807 WASM, with independent sampled error
below 0.004082. `npm run mcp:test` passed the isolated import using the new
Playwright MCP in 68.82 s (exit 0). Counts overlap; this was not a comprehensive
checkpoint or a physical display test.

### Bazzite handoff

Use the **current PR head**, not `main` or the previously tested `8da96f9`
package. Preserve the earlier complete Linux package in a separate location
before repackaging; copying just its executable is not enough. Use a GNOME
Wayland session on the Radeon workstation and the independent libjpeg-turbo
**3.2.0** test reader. From the PR checkout:

```sh
gh pr checkout 167 --repo IrodoriApp/Irodori
git rev-parse HEAD # Compare with the candidate SHA in the PR.
npm ci --include=optional
npm run setup:electron
npm run build:cpu-native
npm run build:raw-native -- /absolute/path/to/LibRaw-0.22.1.tar.gz
IRODORI_CODEC_ARCHIVE_DIR=/absolute/path/to/verified-codec-archives npm run build:export-native
npm run package:desktop
npm audit --omit=dev
npm audit

IRODORI_PREVIOUS_PACKAGED_EXECUTABLE=/absolute/path/to/previous-package/irodori \
IRODORI_PACKAGED_EXECUTABLE="$PWD/dist/Irodori-linux-x64/irodori" \
  npm run verify -- --target desktop-package --target desktop-worker-upgrade --foreground

npm run verify -- --target agent-session --target catalog-migration --target import-pipeline \
  --target native-mask-portability --target native-hdr-mask-capability --target shared-rendering \
  --target native-hdr-mask-lifecycle --target export-encoder-selection --target export-gain-map-quality \
  --target export-native --target export-native-production-fullsize --target export-proof-rendering \
  --target export-rendering --target export-resources-encoder \
  --target hdr-jpeg --target editor-mcp --target camera-control-mcp --target mcp-import
```

If the earlier package is unavailable, run `desktop-package --foreground`
alone and report the two-package check as outstanding. Do not pass two
copies of the current application as an upgrade.

Post the commit, worker and installed Codex versions, actual GPU/driver/compositor, monitor mode,
test counts/skips and packaged export result in
[#173](https://github.com/IrodoriApp/Irodori/issues/173) / the PR. In the
visible package, verify the real zoom and crop pickers (choose, Escape,
outside dismissal) with the old 44.3.0-only workaround **off**. With the
owner present and a suitable HDR monitor, hold the source/edits fixed through
SDR → HDR → SDR, recording actual display generations, positive HDR headroom
and matching presented frames. If the owner is keeping the monitor in SDR,
leave it there and keep that check outstanding; file output is not display
evidence. Do not merge or deploy as part of this verification.

### Bazzite after integrating current main — December 7, 2026

The [integrated candidate](https://github.com/IrodoriApp/Irodori/commit/cc6bcf3911b8bccde3d25317a1e2caa6622cacf2)
includes the working-resolution migration from `main`. On Bazzite 45.20261205,
GNOME 51.1 Wayland, RX 7900 XTX / RADV Mesa 26.3.1, the 18 background targets
above passed: **1,256 passed, 0 failed or skipped in 476.18 s**, including
isolated MCP, both photographic mask pyramids and full-size native/WASM Q100.
All 136 packaged production module paths and versions matched the lock; both
npm audits reported zero findings. The packaged Editor's Maximum and Custom
Q100 exports were byte-identical (42,759,077 bytes, SHA-256 `cb235aaa7fcf896114c6134a05f2dffb045cbaeadc07263c46781954cc71e8af`).
The separately encoded SDR primary, original, saved history and HDR reopen passed.

The upgrade used a separate complete Linux package rebuilt from `8da96f9`
(worker Node 24.20.0) to **write** the library before the candidate (24.23.0)
opened it. The original check incorrectly required the old settings version.
Across v20 → v21, only the version and the new native-size (1×) upscaling
setting may differ. The corrected check compares every setting and snapshot,
the cursor and revision, the original's bytes, and the settings after Undo and Redo.
On [`540e440`](https://github.com/IrodoriApp/Irodori/commit/540e4402109c1e35836ce80ad949d4f8bc14e0f4),
`desktop-package` and `desktop-worker-upgrade --foreground` passed:
**1,150 passed, 0 failed or skipped in 127.26 s**. Counts overlap the background run.

**Native Wayland pickers: 6/6 passed** in an attended session on the same
`540e440` package. The isolated Editor kept focus throughout. For both
**Preview zoom** and crop's **Aspect ratio**, each popup stayed open for
3.353–3.354 s (209 samples per case); the Wayland trace confirmed creation,
configuration and destruction of each `xdg_popup`. Choosing 200% zoom or
1:1 crop emitted one trusted `input` and one `change`. Alt+Down then Escape
and mouse-open then outside click left the value unchanged and emitted
neither event. The saved history and generated source bytes were unchanged
after cancelling the crop draft. The 44.3.0-only workaround remained off.
Three earlier probes stopped on focus loss and are not counted.

#### Physical display transition: MSI signal passed; Editor HDR failed

The owner confirmed the packaged Editor **opened on the MSI MAG342CQR**.
Wayland independently identified its toplevel surface entering `DP-2` at
startup and re-entering that same connector after each mode switch. The
maximized window had a 3440-pixel-wide content area. Earlier placement
attempts relied on Electron's `ScreenDetails.currentScreen`; its LG label
was **not** evidence that the window was on the LG.

On the [tested revision](https://github.com/IrodoriApp/Irodori/commit/cd054886db1cdd66039765e75202cc77e837d020),
an owner-authorized, temporary Mutter configuration switched only the MSI
(3440 × 1440 at 144 Hz). A read-only DRM connector check confirmed actual
HDR output metadata, not simulated headroom. The LG stayed in SDR throughout.

| Observation                | Initial SDR | MSI HDR         | Restored SDR |
| -------------------------- | ----------- | --------------- | ------------ |
| MSI compositor / connector | SDR / none  | BT.2100 / PQ    | SDR / none   |
| Electron's current screen  | LG, 0 stops | LG, 0 stops     | LG, 0 stops  |
| Editor's presented frame   | SDR, gen. 2 | **SDR**, gen. 4 | SDR, gen. 4  |

During HDR, Electron enumerated **5.622 stops** on the MSI but still marked
the LG as current. On Auto, Irodori kept the `rgba16float` WebGPU canvas in
**standard** tone mapping; no generation-matched HDR frame appeared. The
same copied Sony RAW, +0.25 EV edit, source identity, history and Automatic
resource preferences survived the test. The complete original display
configuration was restored, the rollback timer was disarmed, and the test
window closed. No absolute luminance was measured.

At this revision [#173](https://github.com/IrodoriApp/Irodori/issues/173)
was blocked on identifying the active Wayland output, not on finding HDR
hardware or moving the window. The [corrective result](#physical-mixed-monitor-acceptance--december-8-2026)
below verifies actual presented frames rather than selecting whichever
monitor reports the most headroom.

#### Wayland current-output fix

[#173](https://github.com/IrodoriApp/Irodori/issues/173) reuses the guarded
native screen refresh on **Electron 44.12.1**, in addition to the prior
44.3.0 pin. On 44.12.1, [same-owner `SetEmbedder`](https://github.com/electron/electron/blob/v44.12.1/shell/browser/api/electron_api_web_contents.cc#L4551-L4565)
refreshes the mapped view's [Chromium ScreenInfos](https://github.com/chromium/chromium/blob/152.0.7977.169/content/browser/renderer_host/render_widget_host_view_aura.cc#L1060-L1065).
[Wayland's display lookup](https://github.com/chromium/chromium/blob/152.0.7977.169/ui/ozone/platform/wayland/host/wayland_screen.cc#L334-L359)
uses the native window's entered output. The renderer still consumes
`currentScreen` and its actual reported headroom. There is no monitor ranking,
headroom override, renderer reload or new IPC. The existing idle, pointer,
keyboard, open-picker and focus guards still apply.

**Isolated two-output check (not physical HDR):** a private headless Mutter
51.1 session mapped the real Editor to 1920 × 1080 and 2560 × 1440 virtual
outputs. Before the fix, moving right and back left the renderer on the
previous output both times; independently observed Wayland surface-enter
events and maximized content sizes identified the actual output. Refreshing
the mapped view corrected each mismatch. With the fix installed the display
target followed **1920 → 2560 → 1920** automatically, without forcing a
refresh from the test. Both outputs had the same label. This exercises
output selection, not HDR brightness or physical scanout. In the packaged
Editor the same copied Sony RAW at +0.25 EV kept its source, edit revision
and resource settings: the display target, presentation receipt and
`rgba16float` canvas agreed on generations **2 → 3 → 4** in SDR.

With a pointer and keyboard on that private seat,
`wayland-display` + `professional-dropdown-native --foreground` passed
**1,152 checks, 0 failed or skipped in 99.76 s**. The focused
`hdr-editor-ui` native case also passed (1 test, 22.2 s including startup);
it checks focus, terminal and field input, held pan, and screen metadata
after a renderer reload. This is not a pass of the entire `hdr-editor-ui`
file or a physical HDR check.

**Reported headroom is not the compositor mode.** The next physical run on
`8208404` identified the MSI correctly, but stopped at its initial SDR
baseline. Mutter was in default mode, the DRM connector had no HDR metadata,
and Wayland reported gamma 2.2, maximum luminance 80 and reference white 77.
Chromium reports `log2(80/77)` (about 0.055 stops) even in this SDR mode;
the LG reported `log2(80/80)`. No HDR switch was issued in that run.
Chromium's [`SupportsHDR`](https://github.com/chromium/chromium/blob/152.0.7977.169/ui/gfx/display_color_spaces.cc#L158-L162)
also accepts this ratio, so the CSS dynamic-range query is not independent confirmation.

On GNOME Wayland, main reads Mutter's active `color-mode` via the system's
read-only `busctl --user … GetCurrentState`. It never sets a mode. The table
is refreshed on native output configuration notifications, resume and explicit
re-probe, not on every frame or idle tick. Match the already selected
`currentScreen` to its unique named logical output; a mirrored, unrecognized
or unavailable result cannot authorize HDR. Only BT.2100 plus positive
reported headroom, hardware and an extended canvas can select HDR. Keep the
raw headroom for diagnostics without rounding it to zero. Other platforms
retain their existing capability policy; this is not a new rendering backend.

**Attended packaged check:** build the candidate, agree on a foreground
session with the owner, and start with both displays in SDR. Use the actual
labels reported by ScreenDetails. On this workstation:

```sh
IRODORI_PACKAGED_EXECUTABLE="$PWD/dist/Irodori-linux-x64/irodori" \
IRODORI_TEST_HDR_MONITOR='Microstep 34"' IRODORI_TEST_SDR_MONITOR='LG Electronics 22"' \
  npm run verify -- --target desktop-wayland-hdr --foreground
```

Follow the test window title: start maximized on the MSI, enable its HDR,
move to the LG **while the MSI still reports HDR**, move back, then disable
HDR. The test only observes display settings; restore the original desktop
even if interrupted. This layout needs two uniquely named displays with
distinct maximized logical widths so compositor placement is a separate
test witness. Each stage requires a fresh generation-matched GPU frame of
the same copied RAW and edit, the expected float-canvas tone mapping and
unchanged history and resource preferences. Record actual connector modes
and restoration separately. Neither virtual monitors nor simulated
capability events complete this physical check.

**Authorized idle-desktop placement.** Add
`IRODORI_TEST_WINDOW_PLACEMENT=gnome-idle` to the foreground command when
the workstation owner has approved the run and been warned. The test
places its own maximized window on the requested monitor regardless of
where it first opened or where the pointer is. It rehearses both moves in
SDR before releasing the first frame receipt to the separate HDR operator.
No person needs to press a key or move the mouse.

GNOME owns native Wayland placement. On two horizontally adjacent outputs
the test uses GNOME's existing **per-window** Super+Shift+Left/Right
bindings, checking focus on the isolated window again immediately before
each shortcut and verifying the compositor-configured width afterwards.
This opt-in path requires an unlocked desktop idle for at least ten
seconds, system Python with Gio/libevdev, and existing user access to
`/dev/uinput`. Its temporary device exposes only the four keys needed for
those two shortcuts, no pointer or text keys. Unexpected input, lost
window ownership, ambiguous placement, missing permissions or changed
bindings stop the run; it does not install a daemon, change permissions,
unlock the session, or guess placement from the cursor. The application
and its renderer have no access to the placement helper. Keep an
independent rollback armed before changing the MSI's physical color mode.

#### Physical mixed-monitor acceptance — December 8, 2026

**All five stages passed without human input.** The exact `desktop-wayland-hdr`
case ran against the [unchanged `ac0940b` package](https://github.com/IrodoriApp/Irodori/commit/ac0940bc127d5ffe5faae949d0fff445bc80eae7)
with the [idle placement harness](https://github.com/IrodoriApp/Irodori/commit/7c0f3265fe9d213627e87f2710ae94f8951cf9d7):
one passed, zero failed or skipped, 14.25 s including Playwright startup.
The separate background `desktop-integration` verification passed 1,154
checks with zero failures or skips in 60.94 s, including typecheck, lint,
formatting and the placement safety tests.
The same isolated Sony RAW, +0.25 EV edit at revision 1, saved history and
Automatic resource preferences were held throughout. Each row is a new,
visible `rgba16float` frame with matching target, presentation and canvas generations.

| Test window | MSI connector | LG connector | Reported stops on the window's monitor | Canvas tone mapping | Generation |
| ----------- | ------------- | ------------ | -------------------------------------- | ------------------- | ---------- |
| MSI         | SDR           | SDR          | 0.05514                                | standard            | 5          |
| MSI         | BT.2100 / PQ  | SDR          | 5.62238                                | extended            | 7          |
| LG          | BT.2100 / PQ  | SDR          | 0                                      | standard            | 8          |
| MSI         | BT.2100 / PQ  | SDR          | 5.62238                                | extended            | 9          |
| MSI         | SDR           | SDR          | 0.05514                                | standard            | 11         |

Wayland surface-enter events and the native maximized widths (3440/1920)
confirmed placement. DRM `HDR_OUTPUT_METADATA` independently confirmed PQ
(EOTF 2) on `DP-2` throughout all three middle frames and no HDR metadata
on `HDMI-2`. The first manual move was not attempted; it had qualified only
the initial two stages. The first automated rehearsal moved correctly, but
GNOME relocated the window during the later modeset. The final harness
checks placement while waiting for the frame and allows one guarded
correction per stage after two consecutive off-target width samples.
Issuing a shortcut alone never counts as a pass.

The original SDR modes, layout, scales, refresh rates, RGB ranges and primary
display were restored. The rollback timer, test window, temporary input
device and isolated profile were removed. This completes the Bazzite device
check; it does not certify luminance, Windows, signing or deployment.

## Electron 44.12.1 on Bazzite — December 6, 2026

**Candidate only; physical SDR → HDR → SDR is still unverified.** [PR #167](https://github.com/IrodoriApp/Irodori/pull/167)
incorporates `main` at `6dd9aba` and its v3 codec. The original Apple Silicon
package used v2; this Linux result does not qualify the Mac rebuild ([#171](https://github.com/IrodoriApp/Irodori/issues/171)).

The unsigned package ran on Bazzite 45.20261205 x64, GNOME 51.1 Wayland,
RX 7900 XTX / RADV (Mesa 26.3.1). It contains Electron 44.12.1, Chromium
152.0.7977.169, V8 15.2.124.45-electron.0, bundled worker Node 24.20.0,
sharp 0.35.6 / libvips 8.18.8 and MCP SDK 1.32.2. All 134 host production
module paths/versions matched the lock. The mask, RAW and HDR codec helpers
were rebuilt; their staged and packaged SHA-256 values matched. Only the
selected Linux native codec is copied alongside the shared WASM and notices.
No encoder or display fallback was enabled.

| Check                        | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact native mask            | All 24 synthetic combinations matched. Both committed Sony RAWs (`sony-zv1.ARW`, `DSC03243.ARW`) matched the actual Electron oracle at all 14 mip levels, with zero differing bytes and no primitive-control failures. The tested helper and Electron framework matched the package.                                                                                                                                                                                                                                    |
| Full-size Q100               | The packaged Linux v3 codec and its WASM reference returned the same 43,843,820-byte, 5422 × 3622 JPEG (`c8a523a6…`). Every reconstructed binary16 word matched at headrooms 1, 2 and 4; maximum sampled independent error 0.003601, limit 0.02. Native peak RSS was 839,929,856 bytes; WASM heap capacity was 842,203,136 bytes.                                                                                                                                                                                       |
| Packaged workflow            | Maximum and explicit Custom HDR Q100 produced identical 42,759,077-byte files (`cb235aaa…`) with the separately exported SDR primary intact. The original and saved edit history survived restart; the reopened JPEG contained authored highlights above white. The packaged MCP server read the same saved revision/settings.                                                                                                                                                                                          |
| Native pickers               | In the visible, isolated packaged Editor, zoom and crop aspect each held an actual Wayland popup for over 3.3 s. Mouse-open/choice emitted one trusted input/change pair; keyboard-open/Escape and outside dismissal did not change the value or photo history. Wayland `xdg_popup` creation, configure and destruction were observed for all six cases. The 44.3.0 refresh workaround stayed **off**.                                                                                                                  |
| Physical monitor transitions | Both monitors stayed in GNOME color mode 0 (SDR); the packaged window on the LG reported zero headroom stops. The MSI advertises an HDR mode, but support is not a transition. No desktop settings were changed. Resume [#173](https://github.com/IrodoriApp/Irodori/issues/173) in an attended session: keep the photo and edits fixed; observe updated display generations and matching frames on real SDR, HDR with positive headroom, then SDR again. File reconstruction is not evidence of physical presentation. |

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
