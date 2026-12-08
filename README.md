# Irodori

_Personal photo editing_

A local desktop photo editor with an integrated agent console. The current milestone provides **opening photo folders in place, importing from cards and drives, portable edit history, nondestructive exposure, contrast, highlights, shadows, whites, blacks, Saturation/Vibrance, and lens edits, shared Undo/Redo, camera-aware RAW white balance, RGB histograms, clipping overlays, Before/After comparison, MCP pixel inspection, experimental Sony RAW HDR/SDR preview, and individual/batch SDR/HDR JPEG export** in an Electron desktop workspace. [GitHub Issues](https://github.com/VaclavKlima/Irodori/issues) owns task scope, priority and completion. The [professional-editing guide](docs/features/professional-editing.md) records delivered tools and technical limits; the [legacy task map](docs/features/README.md#workspace-feedback-backlog) preserves old TODO references.

## Install Irodori

### Linux download (tested on Bazzite x86-64)

From the [v0.3.1 release](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.1), download **`Irodori-0.3.1-linux-x64.tar.zst`** and **`SHA256SUMS`** into the same folder. This is the unsigned portable editor, not an installer. You don't need npm, Rust or the separate `camera-runtime` download.

Open a terminal in the download folder and run:

```sh
sha256sum --check --ignore-missing SHA256SUMS
```

Continue only if it prints `Irodori-0.3.1-linux-x64.tar.zst: OK`. Extract into a **new** directory so an existing installation is not overwritten:

```sh
mkdir -p "$HOME/.local/opt"
mkdir "$HOME/.local/opt/irodori-0.3.1" &&
  tar --zstd -xf Irodori-0.3.1-linux-x64.tar.zst -C "$HOME/.local/opt/irodori-0.3.1" --strip-components=1 &&
  "$HOME/.local/opt/irodori-0.3.1/irodori"
```

On later launches, run `~/.local/opt/irodori-0.3.1/irodori`. Keep the whole directory together. First launch does not import photos: choose **Open Folder** when you're ready.

**Washed-out menus or icons on an SDR Wayland monitor?** Fully quit Irodori first. For the published **v0.3.1** download, launch with:

```sh
"$HOME/.local/opt/irodori-0.3.1/irodori" --force-color-profile=srgb --disable-features=WaylandWpColorManagerV1
```

In **new builds from this checkout**, use `./irodori --sdr-compatibility` from the packaged directory instead, or choose **Open in SDR compatibility mode** from the generated Linux launcher's actions. This uses your usual library and GPU, not a separate profile. It changes how the whole window is displayed, not photo edits or JPEG export. Quit and launch normally for HDR preview. [Launcher details](docs/desktop-integration.md#wayland-sdr-compatibility)

**Select Sky model: noncommercial use only (CC BY-NC 4.0).** Do not use the bundled Meta model for commercial work without separate permission. This is a restriction on the sky weights, not a change to Irodori's Apache-2.0 code license, Select Background or the manual tools. See the [credits and graph modifications](assets/app/object-selection/automatic/NOTICE) and [full weights license](assets/app/object-selection/automatic/LICENSE-Mask2Former-weights-CC-BY-NC-4.0.txt). The same terms apply to the model in v0.3.0; its MIT-only model notice was incomplete.

### Build from source

To build a local app on **Linux x86-64** (tested on Bazzite) or **Apple Silicon macOS**:

1. Download [Source code (.tar.gz)](https://github.com/VaclavKlima/Irodori/archive/refs/tags/v0.3.1.tar.gz), extract it somewhere you can keep, and open a terminal in `Irodori-0.3.1`. The archive contains the app's build inputs but omits project test photographs; use a Git clone if you need the full photographic test suite. [v0.3.0](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.0) remains available as a source-only release.
2. Install Node.js 24 LTS (or newer), npm, Rust with Cargo, Python 3, a C/C++ toolchain and an archiver. On Linux you also need GNU Make, CMake, NASM, `patch`, `curl` and `tar`. Then install the locked dependencies and Electron:

   ```sh
   npm ci --include=optional
   npm run setup:electron
   ```

3. Build the native helpers for your platform using the [native prerequisites](#native-prerequisites) for that checkout. This step is required even if `npm ci` succeeded.
4. Package and open the app:

   - **Linux:** Run `npm run package:desktop -- --install-launcher`, then choose **Irodori** from Applications. You can also run `./dist/Irodori-linux-x64/irodori`. Keep the whole `dist/Irodori-linux-x64` directory in place: the menu entry points there. For an optional GNOME desktop shortcut, copy `io.github.vaclavklima.Irodori.desktop` from `~/.local/share/applications/` (or `$XDG_DATA_HOME/applications/`) to your Desktop folder, mark the copy executable, and choose **Allow Launching** if prompted. This needs desktop icons enabled; the Applications entry does not.
   - **macOS:** Run `npm run package:desktop`, then copy `dist/Irodori-darwin-arm64/Irodori.app` to your Applications folder in Finder. This is an unsigned local build, not a signed or notarized download.

The v0.3.1 download is Linux x86-64 only. There is no macOS or Windows binary in this release, or supported Windows packaging command. Apple Silicon package verification is [tracked separately](https://github.com/VaclavKlima/Irodori/issues/178).

## Editing features

The ongoing professional-editing work adds crop/straighten, eight-range HSL,
three-way grading and **Detail** controls for Luminance noise, Color noise,
Sharpening, Radius and Threshold. Detail updates the preview when a gesture is
committed and shares Undo/Redo, MCP and frozen export settings. Focused real
RAW/HDR edit/export/restart, whole-source CPU/GPU agreement, native keyboard and
minimum-size checks pass. Resource refusal/cancellation and full-size 1.25× SDR
export also pass. Strong-noise quality and remaining performance acceptance stay
open. **Editor → Upscaling** sets the working size using GPU Lanczos3.
The scale is stored with each photo and follows its crop. Selective copy/paste and bounded batch edits share normal photo history,
conflict checks and retained task results; the clipboard clears on application restart.
Master/Red/Green/Blue curves now share preview, history, MCP and frozen export.
See [curve controls and acceptance limits](docs/features/tone-curves.md), including
the deliberate version-12 color-order appearance migration. [Named presets](docs/features/named-presets.md)
now save independent local definitions and reuse the same application/history service.
The **Versions** inspector saves [named per-photo checkpoints](docs/features/edit-checkpoints.md)
such as Natural and Stronger. Compare saved versions or frozen Current edits at
the same 100% region with A/B switching or split, then restore either as one
undoable edit. Checkpoints retain complete settings and local masks through restart.

The Editor’s **Blur** panel generates a local depth map. Correct fine edges with the depth brush, choose a protected focus range, and adjust foreground and background blur independently. The managed Console shares the brush, inspections and undoable Apply. [Depth Blur](docs/features/depth-blur.md)

Custom JPEG export includes [Output preview](docs/features/output-proof.md): an explicit,
cancellable proof of the encoded JPEG at export dimensions, shared with Console.
Console also supports [detail inspection](docs/features/detail-inspection.md): whole-photo
or grid-bound regions, independent resolution/JPEG quality or lossless SDR PNG,
and matched neutral Before/After. Editor's **Inspect region** adds temporary context
for the next prompt. Native SDR delivery and HDR metadata do not establish true
HDR vision or physical display luminance; strict HDR requests remain unavailable.
Custom export and Console offer Off/Low/Standard/High [output sharpening](docs/features/output-sharpening.md), applied at the final output size and shared by Output preview and frozen JPEG exports.

The [masking core](docs/features/local-adjustments.md) adds multiple named brush
masks with independent Exposure, Contrast, Highlights, Shadows, Whites and Blacks.
Open **Masks** in the inspector and use **Create mask** to choose Brush,
Select object, Select Sky, Select Background, Linear gradient or Radial gradient. The mask list keeps named rows and visibility controls; each row's
**⋯** menu contains rename, duplicate, invert, Move up/down and delete. Dragging
also reorders masks; the top mask applies last. **Coverage** contains selection
and Paint/Erase tools, while **Adjustments** contains local Light, Color and optional **Texture** controls.
[Masked Texture](docs/features/masked-texture.md) adds a root amount −100…+100,
default 0, shared with history, Console and frozen SDR/HDR output. Its
application integration has [reconciled background functional acceptance](docs/features/masked-texture.md#full-application-integration--2026-11-15)
covering 1,169 distinct cases on RX 7900 XTX;
native foreground visuals, physical HDR and other-device qualification remain
pending. Exact HDR service analysis/clipping with active Texture retains the
availability limits in the brief.
**Show overlay** remains available above both tabs. Mask edits share the photo's
Undo/Redo, restart and frozen SDR/HDR exports. **Select object** creates
[editable SAM 2 point/box proposals](docs/features/object-selection.md), with separate
Paint/Erase corrections retained when AI coverage is refined. The same implementation has focused
[Bazzite masking checks](docs/features/masking-bazzite-acceptance.md) on both Radeon
adapters; that record links the separate RAW startup correction and platform limits.
**Coverage → Mask edges** adds whole-mask [Feather and Expand/Contract](docs/features/mask-edges.md),
including manual corrections, with shared Undo/Redo, Console and frozen exports.
[Linear/radial gradients](docs/features/mask-gradients.md) support drawing, centered
keyboard creation and editable photo-registered geometry. [Compound coverage](docs/features/mask-compounds.md) adds ordered Add, Subtract and
Intersect parts, independent editable copies and nested groups. Coverage keeps
starting coverage fixed and separates part editing from result corrections;
Texture, Light and Color apply once to the destination result. [Color and luminance range masks](docs/features/mask-ranges.md)
select stable source colors or brightness before creative edits, with up to five
color samples, soft boundaries and editable compound intersections. Automatic
[Select Sky and Select Background](docs/features/sky-background-selection.md) create
editable proposals without guides, including disconnected sky regions. Inspect the
overlay before accepting; difficult foliage, reflections and HDR qualification
retain the explicit limits in the brief. Additional local operators remain planned.
GPU histograms include active local edits. [Whole-photo clipping](docs/features/masked-clipping.md)
also follows supported local masks, with focused Bazzite acceptance. Active curves,
full HDR service statistics/pixel analysis and other-device qualification retain
the explicit limits recorded in the briefs.

The [GPU-first processing policy](docs/gpu-processing.md) selects one common
production backend per stage across macOS and Bazzite. Suitable image operations
prefer GPU execution; native multicore/SIMD CPU kernels and TypeScript orchestration
remain appropriate. The [stage inventory](docs/processing-stages.md) records current
owners, limits and unfinished consolidation. Backend failures are explicit and
retryable, with no silent equivalent CPU restart. Algorithms, quality, precision,
memory and performance gates remain unchanged. Historical platform/backend evidence
below retains its original scope.

The **0.2.0 Bazzite milestone** adopts ordinary GPU editing feedback, exact completed-frame reuse, a dedicated catalog writer, native RAW preparation and recovery helpers, native HDR JPEG encoding, and Automatic or custom RAM/VRAM budgets. It verifies the eight enabled sliders, navigation and spatial input at the minimum Console-open, large and maximized ultrawide layouts, including actual import/export/merge contention. See the [0.2.0 release notes](CHANGELOG.md) and the [Bazzite implementation and acceptance ledger](docs/bazzite-native-engine.md) for measured scope and retained limitations. The native CPU helper uses a Rust process/protocol bridge with checked generated C++ numerical math. This release's performance acceptance is scoped to Bazzite; macOS testing and the separate whole-merge timing targets remain separate.

The full product direction, including RAW processing, persistent edits, HDR, and agent-driven editing, is described in [Irodori.md](Irodori.md).

The [rendering and full HDR roadmap](docs/features/README.md) contains planned implementation briefs, dependencies, and completion criteria for RAW brackets or HDR files → nondestructive HDR editing → HDR/SDR preview → HDR/SDR export. The bounded [Sony HDR merge and noise-stacking path](docs/merge-processing.md) remains experimental. The supplied handheld portrait pair/triple and fourteen observed Sony ZV-1A continuous BRK captures pass native Auto Align, exact reviewed-master publication and restart. These include aperture-changing, long-exposure and two-frame brackets; independent native crops verify sampled image quality. Final M4 Pro 2/3/5/9-source Sony noise measurements pass the 15-second cold publication gate. The stricter three-RAW five-second target remains unmet for both HDR and noise; [Mac workability](docs/mac-workability.md) records the unchanged gates, sharp-interaction results and remaining gaps. Controlled larger HDR brackets and 32-frame real RAW sequences remain unverified. SDR and ISO 21496-1 HDR JPEG export are implemented; ISO 21496-1 HDR JPEG reimport is supported within the bounds below; other HDR imports and export formats remain **Planned**. The [experimental Sony RAW HDR pipeline](docs/hdr-processing.md) adds HDR/SDR presentation and domain-aware analysis, with local Linux and built-in Mac Retina display evidence. Physical luminance, Windows and broader platform certification remain unverified.

An [isolated HDR display diagnostic](docs/hdr-diagnostic.md) is available with `npm run hdr:diagnostic`. It uses a temporary profile and synthetic patches; it is separate from photograph processing. Local Linux and macOS hardware canvas submissions are recorded; physical luminance remains unmeasured.

Supported Sony RAWs and merge masters use one [ACES 2 rendering pipeline](docs/display-rendering.md) after white balance and Light edits, in HDR and SDR. Capture scale stays fixed at 1, with no content-based exposure normalization. Already-rendered raster inputs remain color-managed display images. Existing RAWs adopt the current pipeline automatically; numeric history, originals and merge-master bytes remain intact. Measured camera calibration and physical display luminance remain unverified.

The Editor follows the retained [Sunflower prototype](docs/design/prototype.html).
The display badge beside the filename opens display mode, crop, before/after
comparison and diagnostics. The lower-right capsule contains dimensions and zoom;
**Toggle hover** changes whether floating controls stay visible. The exact
layout, controls and ownership rules are recorded in the
[design system](docs/design-system.md).

The bottom bar keeps Console and the library count on the left. A slow photo
save appears there; if a write fails, **Details** identifies the photo and the
reason. On the right, hover or focus the activity icon for Irodori's CPU and
resident memory, open **Background tasks** for progress and results, or click
the version for **About Irodori**. Unavailable readings are not shown as zero.

The [scrolling and recovery standard](docs/scrolling-design.md) covers continuous browsing in Editor Photos, Library, import review, and task errors. Mode, selection, focus, search/grouping/folds, list anchors, Console visibility, and active-photo zoom recover from committed workspace checkpoints after restart or a crash.

## Export photographs

Select photos in Editor or Library and click **Export**, or use the shared photo Actions/context menu. Export includes unloaded and filtered-out selections. With no selection it uses the active Editor or focused Library photo.

Choose a destination once; it is remembered across restarts. **Maximum quality**, **High quality** and **Smaller file** use JPEG quality 100, 90 and 80 at each photo’s full working size. Auto produces HDR JPEG for verified HDR RAWs, merge results and supported HDR JPEGs, and SDR JPEG for other raster inputs. Quality 100 remains lossy. **Custom…** configures output, optional maximum dimensions, names, metadata and collision handling; **Last custom** reuses the last accepted Custom settings. Existing files are renamed or skipped and never replaced.

For smooth HDR skies, choose **Maximum quality** or a **Custom** HDR JPEG at quality **100**. Both use the same quality-first gain map. File size depends on the photograph and dimensions; this does not change the SDR image, RAW preview or photo edits.

Background tasks retain exported/skipped/failed counts and **Show in folder**. You can continue editing or cancel; completed files remain. HDR JPEG carries a controlled SDR primary for ordinary readers and an ISO 21496-1 gain map for compatible HDR readers. ISO gain-map JPEGs reimport with HDR recognition; SDR mode retains their authored primary image. Other HDR formats and physical display brightness remain separate verification gates. See [JPEG export](docs/features/export.md) for privacy, recovery and compatibility details.

## Start developing

Use Node.js **24 or newer** and npm. Node.js **24 LTS** is the recommended development version, also recorded in `.nvmrc`. On macOS arm64 and Linux x64, prepare the [native helpers](#native-prerequisites) after installation and before launching development or building. Run these commands from the repository root:

```sh
npm ci
npm run dev
```

`npm ci` installs the exact versions in `package-lock.json`. Keep optional dependencies and the project's install hook enabled: on macOS it makes the Console's bundled PTY helper executable before packaging. Use `npm install` when intentionally updating dependencies and include the lockfile changes.

The shared [camera MCP registration](.codex/config.toml) starts automatically after
trusting this checkout and refreshing Codex. Complete the per-machine
[camera prerequisites](docs/camera-control.md#one-time-prerequisites-per-machine)
first: run `npm run camera:setup` after `npm ci` on Apple Silicon macOS 14+ or
Linux x64/Bazzite. Linux USB permissions remain a host responsibility.
Camera control runs independently of Electron; it does not require `npm run dev`.

The renderer development server starts on port `5173` and automatically tries the next available port if it is occupied. Electron uses the selected port. Set `IRODORI_DEV_PORT` to choose a different starting port, for example `IRODORI_DEV_PORT=5180 npm run dev`.

The main window opens maximized in both the desktop app and `npm run dev`. It fills the monitor’s usable area without entering full screen, so you can still restore or resize it.

`npm run dev` also enables Electron's Chrome DevTools Protocol endpoint at `http://127.0.0.1:9222` for the separate `irodori_ui` MCP server. `npm run dev:mcp` is an alias. Run one development instance at a time because the debugging port is fixed. Production launches keep debugging disabled.

Stopping the development launcher requests orderly application shutdown and keeps
Vite alive while saving or a recovery choice is pending. **Keep open** cancels
the stop request. If saving cannot be confirmed, a native dialog also offers
**Retry saving** when the editor is available and **Quit anyway** with an unsaved
changes warning. See [shutdown and save recovery](docs/shutdown.md) for ownership,
development-server loss and verification limits.

Electron downloads its runtime on first use if it is not already installed. To download it explicitly after `npm ci`, run `npm run setup:electron`. Dependency installation and the first runtime download require network access; subsequent launches and photo imports work offline.

To build and launch the built application:

```sh
npm run build
npm start
```

For an unsigned host-native macOS application or Linux application directory, run
`npm run package:desktop`. Linux also supports `-- --install-launcher` for a
user-local Bazzite desktop entry. See [desktop integration](docs/desktop-integration.md)
for prerequisites, isolated packaged acceptance and platform limits.

Development and Electron test launches require a graphical session or a provisioned virtual display on Linux. Compatible automated tests use hidden windows by default; see [background testing](docs/background-testing.md). Public installers, signing, automated CI and broader platform verification remain separate work.

<a id="linux-x64-native-prerequisites"></a>

### Native prerequisites

From the extracted source directory or repository root, build the HDR clipping-mask helper on **both** Apple Silicon and Linux x64:

```sh
npm run build:cpu-native
```

**Linux x64 only:** this checkout already contains the pinned [LibRaw source](vendor/libraw/README.md) for both decoders. Fetch the two HDR JPEG source archives and build the helpers. The builders verify the exact archive SHA-256 values before compiling; a different upstream version is not a substitute.

```sh
mkdir -p artifacts/release-inputs
curl -fL https://codeload.github.com/google/libultrahdr/tar.gz/refs/tags/v2.0.2 -o artifacts/release-inputs/source.tar.gz
curl -fL https://codeload.github.com/libjpeg-turbo/libjpeg-turbo/tar.gz/refs/tags/3.1.0 -o artifacts/release-inputs/jpeg.tar.gz
npm run build:raw-native
IRODORI_CODEC_ARCHIVE_DIR="$PWD/artifacts/release-inputs" npm run build:export-native
```

**Apple Silicon:** the source release already includes the accepted v3 C++ HDR JPEG helper and its checksum. There is no separate native RAW build on macOS. To rebuild the encoder from source instead, install CMake, Make and `patch`, then run `npm run build:export-native`. The
[Mac upgrade comparison](native/irodori-codec/README.md#apple-silicon-v3-qualification--december-7-2026)
verified full-size photographic output against the previous Mac encoder and
the packaged Editor. The [Bazzite qualification](native/irodori-codec/README.md#v3-correction-and-bazzite-acceptance)
is separate.

See the [current mask host contract](native/irodori-cpu-render/README.md#current-contract--2026-11-03), [RAW source host](native/raw-source/README.md) and [HDR encoder](native/irodori-codec/README.md#build-and-package) for required tools, exact archive names and hashes, licenses and tool overrides. The Linux builders use pinned inputs without downloading dependencies. Native compilation alone does not establish image quality or application acceptance.

Keep each runtime's executable, checksums, build records and licenses together. The application build validates and copies the runtime directories beside its workers; missing or invalid required helpers fail the build. Preserve the matching checked merge WASM and manifest with their source as well. Installing JavaScript dependencies is insufficient to reconstruct these runtime assets.

<a id="import-photographs"></a>

## Open and import photographs

Use **Open Folder** to work on photographs where they already live, including on an external drive. The adjacent menu offers **Open Files…** for individual photographs and **Open Folder with Subfolders…** for a whole tree. Use **All Photos** or choose a folder in the Library or Editor.

Use **Import** to copy selected photos from a card, disk or folder. Choose the source, review the photographs, then **Choose destination** and start the import. The copies go directly into that folder. Source files stay on the card. A conflicting filename receives a numbered suffix. A verified copy already at the destination keeps its edits. When the source has Irodori settings, newly imported photos inherit their saved edits and Versions. The copies can then be edited independently.

Device review offers mounted sources, photo selection and background progress. Cancel stops further work and keeps completed photos. The status bar shows progress and errors. One import runs at a time. JPEG, PNG, TIFF and Sony ARW are supported. Sony ZV-1 12-bit compressed RAW has real-camera fixture coverage.

### Take edits to another device

Each writable photo folder contains **Irodori.settings.sqlite**. This file holds that folder’s edit history, Undo/Redo position, named Versions, masks, saved depth maps and Retouch assets. Close Irodori, take or copy the whole folder to the other device, then use **Open Folder** there. The drive can mount under a different path. Include any **.irodori** merge-result directories. The receiving device builds its own thumbnails and library index.

Disconnected photos remain listed. Use **Locate Folder** after a mount-path change. Read-only folders support browsing and export. Import into a writable folder to continue editing. When saving fails, the last committed edit remains available. If another instance has saved a newer revision, reopen the folder to read its edits before continuing.

Version 0.3.0 starts a fresh device index under `folder-library-v1/` in Irodori’s user-data directory. The previous `library/` belongs to Irodori 0.2.0. Retain it to access previous work with that version. Open or import your chosen original photo folders to begin in 0.3.0.

Portable folder format v1 is the starting point for upgrades. When a later release changes the folder format or edit settings, it must supply a migration for each version step. The migration keeps a backup beside the folder settings, upgrades saved history and Versions together, and rolls back if validation fails. A folder written by a newer, unsupported release must be opened with a compatible version of Irodori.

Exposure, contrast, highlights, shadows, whites, blacks, Master/RGB curves, Saturation/Vibrance, eight-range mixer, three-way grading, supported white balance, crop/straighten, single-image noise reduction, detail sharpening and lens corrections share persistent edit history and Undo/Redo. Selective copy/paste, [named presets](docs/features/named-presets.md) and bounded batch edits use explicit setting groups and per-photo revision checks. Combined real Sony RAW, photographic raster, ISO gain-map and genuine HDR-merge edit/export/restart checks pass, as does the saved neutral-preview performance comparison. Photographic quality, full-size resources, native editing interaction and sustained responsiveness retain their recorded limits; see [the acceptance record](docs/features/professional-editing-processing.md). [Output preview](docs/features/output-proof.md) provides final-size JPEG proofs with separate Off/Low/Standard/High output sharpening shared by Custom export and Console. Broader HDR import, additional export formats and other agent providers remain future milestones; metadata comes from the imported file and missing fields display a dash. The [Codex photo console](docs/features/agent-console.md) supports a dedicated sign-in and restricted photo tools, with authenticated live acceptance recorded separately.

## Merge photographs

Select 2–32 compatible Sony RAWs, then choose **Actions → Merge selected photos to HDR…** or **Stack selected photos for noise reduction…**. Both actions also appear in the photo context menu. The review opens at Fit with native detail already prepared. Scroll or drag to pan a zoomed image; pinch or Ctrl-scroll to zoom around the pointer. The zoom toolbar provides Fit and 100%. With the image focused, use **+ / −**, **0**, **1**, and arrow keys; Shift pans farther. Zoom and framing survive settings and reference changes. Review alignment, reference choice, deghosting and shared-area crop, then choose **Merge**. The destination defaults to the reference photograph’s folder. Choose another writable destination in review when needed. The resulting .irodori directory contains the verified pixels, mask, previews and recipe. The new editable master preserves its sources and appears through **Open result** in the task details. This is experimental; see [processing limits and verification gaps](docs/merge-processing.md).

A grouped photograph also offers **Merge K group originals to HDR…** and **Stack K group originals for noise reduction…** directly. These use the group's current originals in persisted order, including hidden or unloaded members, and exclude previous merge results. The menu shows both the full member count and original count. Groups outside the 2–32 original limit or containing known unsupported formats explain why merge is disabled; the existing review verifies camera and capture compatibility.

## Browse the Library

**Library**, with its Images icon beside **Editor**, shows each photograph in the selected folder or All Photos individually, including originals in collapsed stacks and merged results. **Editor** opens the photograph editing workspace, with a compact **Photos** panel. In Library, scroll continuously, search filenames, camera, lens, format and capture dates with case-insensitive literal terms, and group by **Date**, **Month** or **Year**. Date is the default; newest recorded camera dates appear first. Invalid or missing dates appear under **Unknown date**. Merge results identify their reference date. Search updates after 200 ms; ISO text such as `2026-10` is supported.

Click a group heading to fold or expand its photos; **Collapse all groups** and **Expand all groups** make it easy to scan the dates. Folds are remembered separately for Date, Month and Year during the session, including across searches and visits to Editor. Section checkboxes select every matching photo, including folded and unloaded photos, while retaining selections elsewhere. Click selects one, Ctrl/Cmd-click toggles, Shift-click selects the inclusive search range, and Ctrl/Cmd+Shift adds it. These ranges select individuals without expanding stacks. The count includes selections outside current results; **Clear selection** clears the shared selection. Arrow keys move focus through expanded groups, Space toggles selection, and Enter or double-click opens the focused photo in Editor while retaining selection. Photo actions use the focused browser photo. Delete waits for pending selection and confirms all selected filenames before system Trash.

Search, grouping, scroll and focus survive workspace switches for the session. Grouping and catalog updates retain the first visible photo. The editor remains mounted and suspended, preserving same-photo zoom and pan. Console and background tasks remain available; a merge completed while browsing stays in Library until **Open result** opens Editor. The current catalog stores a transactional browsing index populated when originals or merged results are published; reopening does not run legacy index backfills. See [Library browsing](docs/all-photos.md).

<a id="select-and-delete-photographs"></a>

## Select and remove photographs

The stack expansion, continuous scrolling and stack-aware ranges below apply to the Editor's Photos panel. Library browsing shows every photo individually and uses the individual ranges described above.

Photo stacks expand inline through a separate member-count button. Use **Actions → Group selected photos** for at least two ungrouped photographs. The shared menu follows the [menu design standard](docs/menu-design.md), with nonempty **Photo**, **Selection**, and **Photo group** sections plus a separate bottom **Trash** section. Headings show the focused filename, selection count, and group membership/original counts. Editor Actions uses the active photograph; Library Actions uses browser focus after pending selection resolves. **Set this photo as group cover** and **Remove this photo from group** affect that photograph. **Select entire group**, **Ungroup photos**, and **Remove entire group from Library…** cover every current member, including hidden and unloaded members. Only Select entire group changes selection before an operation changes the library. Merge results become collapsed covers while retaining their sources and older results. Covers and members remain individually editable; hidden selections stay counted and named. Stacks and their expansion state persist across restarts. Continuous scrolling covers every visible row; Previous/Next photo navigation follows the same order.

Sony ZV-1A ARW captures in the observed continuous and continuous BRK modes group after successful import. BRK frames 1 and 2 group immediately, and frame 3 extends that group. **Actions → Group capture sequences** scans existing originals in a cancellable metadata-only background task, preserving manual organization. Missing or conflicting metadata and single-frame BRK presses stay available for manual grouping. The explicit scan refreshes older capture metadata; untouched automatic groups can combine while preserving their earliest group, cover and expansion. Additional cameras and recording modes remain unverified. See [stack behavior and capture acceptance](docs/photo-stacks.md).

- Click a thumbnail to select that individual photo, including when it is a stack cover. **Ctrl/Cmd-click** toggles an individual photo. **Shift-click** replaces selection with the inclusive gallery range; every cover in that range includes its entire current stack, including collapsed members and members across loaded and unloaded records. Ctrl/Cmd+Shift-click adds the resolved range. A range between expanded members includes only those members when their cover is outside the range. Hidden anchors use their cover's position; Shift-click without an anchor selects the clicked photo individually.
- Scrolling keeps your selection and preview. The library shows the selection count, including photos across loaded and unloaded records. Preview Previous/Next switches to a single selected photo.
- Press **Delete** or **Backspace** in the collection, or use **Remove from Library** in the photo menu. The confirmation freezes the selected targets and shows the filenames. Removing a group includes its hidden members.
- Removal affects this device’s collection. The originals, merge bundles and saved edits remain in their folders. Explicitly open those files or their folder to add them again.

## Preview controls

- Scroll over the photo or merge preview to pan horizontally and vertically; **Shift + wheel** pans horizontally with a vertical wheel. Scrolling at Fit leaves the view unchanged. Pinch on a touchpad or hold **Ctrl** while scrolling to zoom around the pointer. Mouse zoom follows total wheel distance, so high-resolution fragments and coalesced events produce the same change: 120 normalized pixels zoom in by 10%, and the reverse movement undoes that step. Zooming out from a larger view stops at **Fit** and restores its resize behavior; a 2% mouse snap zone catches small high-resolution remainders. Explicit toolbar scales below Fit remain available. Pinch retains native sensitivity. These gestures apply when the preview is ready; panels and the console scroll independently. Use the [wheel recorder](docs/preview-wheel-debugging.md) to compare physical input with preview changes.
- Drag with the left mouse button to move a zoomed image; movement stops at the image edges. In both previews, dragging hides and locks the mouse cursor so panning continues beyond the window edges. Release restores the cursor immediately and adds a short, bounded glide. Escape, new input, resize or photo/edit changes stop the glide; reduced motion disables it.
- Use the compact toolbar for zoom steps, percentage presets from 10% to 3200%, and **Fit**. Double-click the preview to switch between Fit and 100%.
- With the preview focused, use **+ / −** to zoom, **0** for Fit, **1** for 100%, and **arrow keys** to pan. Hold Shift with an arrow for a larger step.
- A different photo starts in Fit. Import updates and selection changes on the same photo keep its view. Resizing the window or console recalculates Fit and preserves manual zoom where possible.

The photograph uses compact eight-pixel gutters, with its filename in the upper toolbar. One 48-pixel footer holds two lines of available camera/lens and exposure metadata on the left, navigation and zoom in the center, and resolution/loading or retry status on the right. Missing fields are omitted; when none are available it says **Metadata unavailable**. Long filenames and metadata are visually truncated and retain their full accessible text and tooltip. Derived photographs show available equipment and **Merged photo**, without exposure values. Dimensions, format and detailed metadata remain in the inspector; the resolution status describes authoritative decoded dimensions. Both side panels remain visible and scroll independently, including at 1100 × 700 with Console open.

The large preview always uses Irodori's full-resolution rendering. On first opening, a neutral loader appears until it is ready. Later openings can show a blurred, 96-pixel placeholder derived from that exact rendering while the full frame loads. Camera JPEGs remain useful in import review and the gallery, but never appear as a fallback in the large preview. Errors show **Retry**.

Sony ZV-1 and ZV-1A Bayer RAW processing requires a hardware Dawn/WebGPU adapter. LibRaw unpacks the sensor data; GPU compute passes perform AHD demosaicing, camera white balance, camera-color conversion into signed linear Rec.2020/D65. ACES 2 follows white balance and Light edits in the display stage. A floating-point linear result supports continuous exposure, contrast, highlights, shadows, whites, and blacks adjustment. Unsupported recording modes and GPU failures report an explicit reason; a later request can retry after the failed owner drains. Native GPU code runs only in the bundled Node worker; Electron's renderer remains sandboxed.

Raster full frames and on-demand SDR proofs are lossless **RGBA8 sRGB** at native decoded dimensions, displayed through a canvas without PNG compression or decoding. These are **8-bit SDR display images**, not editing masters. Exposure uses floating-point pixels derived from originals before display clipping. At **100%**, one decoded pixel occupies one CSS pixel; Fit never enlarges a small photo. Sony ZV-1/ZV-1A previews automatically apply verified embedded distortion, vignetting, and lateral chromatic-aberration corrections. **Lens corrections** appears below Light and Color, collapsed by default. Inspector section expansion persists across photo changes and restart, independently of each photo's edits. The histogram stays pinned above the scrolling controls; its disclosure can collapse the plot. Lens checkboxes persist independently per photo. Missing tables show a short explanation; existing imports load processing metadata without reimporting. The corrected crop has authoritative native dimensions and can be smaller than the uncorrected image. Import-review and gallery thumbnails retain their quick-preview behavior.

One foreground preview runs at a time, independently of imports. Versioned frames, matching placeholders, and prepared float assets share the **2 GiB LRU disk cache** under `library/cache/previews/`; uncompressed frames retain fewer photos than the previous PNG cache. SHA-256 checks detect damaged frame data. Active requests and streams are leased against eviction, and changing photos cancels obsolete work. A separate **256 MiB bitmap cache** keeps recently displayed frames ready for fast revisits; active bitmaps are pinned until deselected. A GPU worker stays warm for up to 30 seconds, releases photo textures when deselected, and bounds processing allocations to 1 GiB. Workers can retain bounded upstream linear data for nearby exposure, contrast, highlights, shadows, whites, blacks, and lens changes and release their process memory after the idle timeout. Old disposable cache versions rebuild automatically without reimporting originals.

Use `npm run gpu:check` to verify a real hardware computation and `npm run benchmark:preview -- --foreground` to compare test-only CPU/RGBA references and the former CPU/PNG path against GPU/RGBA presentation in isolated Electron. Production CPU preview overrides are retired. `IRODORI_PREVIEW_DIAGNOSTICS=1` logs backend and stage timings without changing originals. Historical Linux/Radeon and Mac M4 Pro backend evidence retains its recorded scope. The [bounded Bazzite consolidation checks](docs/processing-stages.md#bazzite-qualification--2026-11-04) pass on both available Radeon adapters; remaining consolidation and performance acceptance stay open. [Mac workability](docs/mac-workability.md) records the remaining performance failures. Windows verification and installers remain outstanding. Native `webgpu` files must remain external to the JS bundle and be unpacked alongside the bundled Node runtime in future installers.

## Preview runtime

Preview generation runs in a separate process using a pinned, bundled Node 24 runtime. This avoids a [known Electron/GLib conflict on Linux](https://sharp.pixelplumbing.com/install/#electron-and-linux) that crashes sharp's native decoder inside Electron. No system Node executable, ExifTool installation, or online processing service is required by the running app. npm installs the optional runtime binary for the target OS and CPU; keep optional dependencies enabled.

The production build keeps processing dependencies external in `node_modules`. An installable distributable is a later milestone; packaging requirements and licenses are documented in [runtime dependencies](docs/runtime-dependencies.md).

## License and contributions

Irodori's original code and documentation are licensed under [Apache-2.0](LICENSE).
Commercial reuse and contributions are welcome under its terms. Contributions
to separately licensed files retain those files' applicable terms.

Dependencies, adapted source, and photographic fixtures retain their own
licenses and permissions. See [NOTICE](NOTICE) and the [licensing inventory](docs/licensing.md)
for attribution, fixture exceptions, and outstanding binary-distribution requirements.

## Stack and boundaries

| Layer        | Technology and responsibility                                          |
| ------------ | ---------------------------------------------------------------------- |
| Desktop      | Electron; native window controls and application lifecycle             |
| Build        | electron-vite; separate main, preload, and renderer builds             |
| Interface    | React and TypeScript; CSS Modules, CSS variables, and Lucide icons     |
| Console      | xterm.js/Fit; isolated bundled-Node Codex PTY and restricted photo MCP |
| Verification | Playwright Electron tests and a locally pinned Playwright MCP server   |

`src/main` owns privileged desktop operations. `src/preload` exposes typed library and import operations, with shared contracts in `src/shared`. Background-task snapshots and the reusable `TaskProgress` component support both measured progress and operations with unknown totals. `src/renderer` contains the library and import UI. The renderer is sandboxed, uses context isolation, and has no Node integration.

Manual exposure/contrast/highlights/shadows/whites/blacks/lens editing and the dedicated editing MCP server share the application API and history. The Playwright MCP server remains a separate development tool for testing the UI.

## Commands

| Command                                        | Purpose                                                                     |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| `npm run setup:electron`                       | Download the Electron runtime explicitly before the first launch            |
| `npm run dev`                                  | Launch Electron with live renderer updates and loopback debugging           |
| `npm run build`                                | Build main, preload, and renderer for production                            |
| `npm start`                                    | Launch the previously built application                                     |
| `npm run typecheck`                            | Check TypeScript without rewriting source                                   |
| `npm run lint`                                 | Check lint rules                                                            |
| `npm run format:check`                         | Check source and documentation formatting                                   |
| `npm run test:e2e`                             | Run functional tests quietly; defer native-only cases as incomplete         |
| `npm run check`                                | Run type checks, lint, formatting checks, and fast Node tests               |
| `npm run verify -- --target adjustment-wiring` | Cheap checks plus one explicit feature target                               |
| `npm run check:full -- --foreground`           | All functional tests and isolated MCP at an agreed checkpoint               |
| `npm run check:all -- --foreground`            | Functional tests, isolated MCP, and every benchmark family                  |
| `npm run benchmark:preview -- --foreground`    | Preview processing and Electron presentation only                           |
| `npm run benchmark:hdr -- --foreground`        | HDR edit and selection latency                                              |
| `npm run benchmark:merge -- --foreground`      | Isolated merge worker runtime, memory, and scratch measurements             |
| `npm run benchmark:export`                     | Quality-100 original-size HDR export through durable publication            |
| `npm run build:export-native`                  | Rebuild the accepted host-native HDR encoder from pinned sources            |
| `npm run build:cpu-native`                     | Build and stage the macOS arm64 / Linux x64 native HDR mask host            |
| `npm run build:raw-native -- <archive>`        | Build and stage the Linux x64 RAW host from the pinned LibRaw archive       |
| `npm run benchmark:all -- --foreground`        | Every benchmark family, including all named adjustments                     |
| `npm run dev:mcp`                              | Alias for `npm run dev`                                                     |
| `npm run mcp:ui`                               | Start the stdio Playwright MCP server for the running app                   |
| `npm run mcp:test`                             | Build and test photo import through MCP using an isolated temporary library |
| `npm run mcp:check`                            | Verify the MCP protocol, UI inspection, interaction, and screenshot capture |
| `npm run mcp:camera`                           | Start the development USB camera stdio MCP server                           |
| `npm run camera:setup`                         | Download and verify the pinned development camera runtime                   |
| `npm run camera:setup:macos`                   | macOS compatibility alias for camera:setup                                  |
| `npm run camera:build`                         | Explicit maintainer build of the platform camera runtime                    |
| `npm run camera:acceptance`                    | Discover cameras only; hardware capture requires explicit run flags         |

Use `npm run verify -- --target <id>` for routine feature verification; repeat `--target` to combine IDs from the suite registry. Broad scopes (`ui`, `adjustments`, `preview`, `library`, `mcp`) remain available for deliberate regression checks. Add `--plan` to preview selection without artifacts. Comprehensive commands require a user-requested or previously agreed checkpoint; completing a feature alone never triggers one. `benchmark:preview` deliberately covers preview measurements only; `benchmark:all` and `check:all` retain all existing performance gates. Supply a saved `IRODORI_PREVIEW_BASELINE` to enforce the 15% uncorrected-preview limit. Every invocation preserves `summary.md`, structured results, and detailed evidence in a separate ignored artifact directory. Read the compact report first. See the [verification workflow](docs/testing.md#choose-verification) for budgets, failure reruns, locking, and diagnostic tracing.

Automated Electron tests run hidden without taking native focus. Add `--foreground` explicitly for native focus, pointer lock, display checks and presentation benchmarks. A background selection with required native cases reports incomplete (exit 2) and provides foreground reruns. Normal development and manual inspection remain visible. See [background testing](docs/background-testing.md) for commands, test-author requirements and platform limits.

For step-by-step module registration, examples, and verification, see [Adding lens corrections and image processors](src/main/processing/README.md). The [RAW processing overview](docs/raw-processing.md) covers pipeline contracts and measured results.

For MCP startup, Codex registration, acceptance checks, and troubleshooting, see [docs/testing.md](docs/testing.md). Contributor instructions are in [AGENTS.md](AGENTS.md).

## Light adjustments and history

Use the Exposure slider or numeric value for −5 to +5 EV in 0.01 EV steps. Contrast uses the same slider and numeric value, from −100 to +100 in integer steps; 0 is neutral. It applies a smooth luminance curve after exposure, around fixed linear middle gray (0.18). Highlights uses integer steps from −100 to +100 after contrast: negative values compress bright tones and reveal retained detail above display white; positive values brighten them. Values at or below linear middle gray are unchanged. Shadows lifts or deepens dark detail while preserving pure black. Whites adjusts bright tones and the white endpoint; Blacks lifts or clips the black endpoint. These three controls also use integer steps from −100 to +100 with 0 as neutral, and run after Highlights in that order. Enter `0` to reset an adjustment. A drag or repeated arrow-key gesture commits one history entry on release; Escape cancels it. Photo changes and normal shutdown flush unfinished gestures. Exposure, contrast, highlights, shadows, whites, blacks, and independent lens toggles share the toolbar Undo/Redo buttons above the photograph and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, or Ctrl+Y shortcuts. Text fields and the Codex console keep their own keyboard behavior. A new edit after Undo discards the redo branch. Edits persist across restarts and leave originals unchanged.

RAW and merge editor presentation uses WebGPU; raster editing uses WebGL2. GPU failure shows an explicit reason and **Retry GPU**, preserving the source and saved edits; an active valid adjustment is committed before controls disable. See [HDR recovery](docs/gpu-processing.md#strict-hdr-presentation-and-retry--2026-11-01). Canvas2D remains available for ready RGBA bitmap display. Both GPU presenters use smooth reduction, nearest-pixel magnification, and a subtle pixel grid from 800%. The HDR renderer retains bounded Float32 content tiles after the fixed ACES rendition, letting pan, zoom and monitor changes reuse those pixels. GPU edits retain normal detail during interaction and coalesce pending inputs when rendering falls behind; commits retain the validated source upload. Histogram readback proceeds independently and converges to the displayed edit. See [the sampling and memory contract](docs/display-rendering.md#interactive-presentation). Merge review uses the same grid and combines its result and deghost overlay in one viewport-sized canvas, drawing wheel and pan changes once per animation frame. The main photo renderer pauses while the merge dialog is open and restores its view on close. Interactive float textures prepare after the first full-resolution frame. Exposure, contrast, highlights, shadows, whites, and blacks changes preserve zoom and pan. Gallery and import-review thumbnails keep their quick-preview behavior.

Agents can use the dedicated `npm run --silent mcp:editor` stdio server with a normally running application. It shares the application's edit service and history and requires expected revisions to prevent overwriting concurrent edits. See [editing MCP setup and tests](docs/testing.md#dedicated-editing-mcp-server). The [integrated Codex console](docs/features/agent-console.md) uses a dedicated sign-in and automatically registered restricted photo MCP. Open Console, connect, review its hooks with `/hooks`, and submit photo requests. Resume/New is an explicit choice after restart; arbitrary shell commands are unavailable.

A separate development-only `irodori_camera` server controls USB cameras without
Electron or a photo library. The tracked `.codex/config.toml` registers it portably
through `npm run --silent mcp:camera` from the checkout or its subdirectories.
Reuse suitable fixtures first; agents may take needed bounded captures once the
camera and scene are ready, asking for missing information or physical setup.
Sony ZV-1A settings, RAW/JPEG capture, three
separate software exposures and restoration have macOS MCP evidence through
ImageCaptureCore. Linux uses the pinned repository-managed gphoto2 runtime;
physical Bazzite acceptance remains
pending and Windows camera support is unavailable. See
[camera setup, complete recipes, recovery and evidence](docs/camera-control.md).

Use **Crop photo** in the toolbar, or **Crop → Crop and straighten** in the inspector.
Drag the uncropped source frame/corners, or set native-pixel center/size, aspect ratio,
quarter turns and Straighten. Angle, size and aspect changes fit the shown draft inside
the photograph. Apply crop creates one history entry and shows the leveled result;
Cancel crop restores the committed framing and previous zoom/pan. Arrow keys move a
focused handle by one native pixel, or ten with Shift. Other adjustments and photo-wide
history pause during framing. UI and MCP validate actual prepared dimensions, preserve
originals and freeze crop geometry in exports. Crop has focused small-PNG/component
evidence; real RAW/HDR, native visual/input and performance acceptance remain pending.
See [crop status and bounds](docs/features/crop-straighten.md).

The **Color Mixer** inspector offers red, orange, yellow, green, aqua, blue, purple
and magenta ranges, each with Hue/Saturation/Luminance. **Color Grading** offers
Shadows/Midtones/Highlights with a shared wheel and numeric controls, plus Blending
and Balance. Wheel arrows change hue or saturation; Shift uses larger steps and
Escape cancels. Section resets and gestures use the same photo-wide Undo/Redo as
Light. Selected ranges/tones and disclosures persist as workspace preferences.
Agents can read `irodori_get_edit_capabilities` and apply partial range/tone patches
with `irodori_update_edits`. These tools have focused independent processing,
small-raster export and hidden UI/MCP evidence; real-photo HDR, native visual/input
and performance acceptance remains pending. See the
[processing and adoption record](docs/features/color-mixer-grading-processing.md).

## Histogram, comparison, and RAW white balance

The collapsible, 112-pixel histogram describes fixed Rec.2020 HDR content for RAWs and merge masters, including in SDR preview. Raster photographs retain their displayed SDR histogram. HDR adds an equal-width logarithmic extension through +4 stops; monitor changes move only the capability marker and warnings. GPU analysis uses 8,192 stable photo-wide samples while dragging and 65,536 after release. Zoom and pan do not change its bins. Hover the plot or focus it and use arrow keys, Home or End for numerical screen-reader descriptions. The visible panel keeps the plot, HDR ranges and clipping controls, with compact preparation/failure status when needed. Detailed numerical statistics remain available through MCP.

For HDR photographs, the histogram's **Show HDR ranges** eye button colors fixed content luminance before presentation: cyan through +1 stop, blue through +2, purple through +3, and magenta above +3. Red stripes take precedence above reported display headroom; unknown headroom remains unavailable. The ranges remain available in SDR preview and never change histogram statistics. The toggle starts off, resets on another photograph or restart, and creates no edits. Switching it off restores selected warning overlays.

Shadow clipping means all display channels reach 0; highlight clipping means any display channel reaches 255. Hover a clipping indicator to preview its overlay, or click to toggle it. Blue marks shadows and red marks highlights. These SDR endpoints do not establish loss of RAW sensor data. Focus the preview and press **J** to toggle both overlays.

Use **Before** or `\` for the neutral image, and the comparison button or **Y** for a vertical split. Drag the divider or focus it and use arrow keys, Home, or End. Before retains the current lens corrections and framing, with neutral light controls and As Shot white balance. Split overlays and its histogram describe After. Comparison, split position, and overlays are transient and reset on a different photo; starting an edit in full Before returns to After.

For verified Sony ZV-1/ZV-1A RAW profiles, Color offers Temperature (2000–25000 K, 50 K steps), Tint (−100…+100, positive toward magenta), and **As Shot**. As Shot preserves the original gains exactly; its Kelvin and Tint readouts are estimates. Editing either value selects Custom. As Shot restores both in one undoable edit. Raster images and unsupported cameras keep normal viewing with these controls unavailable. The Neutral white balance picker samples an evenly lit neutral midtone from a supported single RAW capture before creative edits. Choose a 7, 15 or 31 pixel area, click the photo or enter Sample X/Y percentages, inspect the proposal and click Apply white balance. Sampling is read-only; Apply creates one combined Temperature/Tint history entry. Escape or Cancel picker leaves edits unchanged. Invalid dark, clipped, uneven or unsupported areas cannot be applied. Actual Sony/photo and native visual acceptance are still pending; see the [picker brief](docs/features/white-balance-picker.md). Automatic balance, other presets and additional cameras remain future work.

MCP `irodori_get_photo_statistics` accepts `photoId` and `expectedRevision` and returns exact committed RGB bins, visible-pixel and clipping counts, revision, rendering identity and SDR sRGB information. White balance patches are atomic, for example `{ "whiteBalance": { "mode": "custom", "kelvin": 6500, "tint": 20 }, "exposureEv": 0.5 }`, or `{ "whiteBalance": { "mode": "as-shot" } }`. All edits share history.

MCP `irodori_get_photo_pixel` samples committed HDR edits, including merged masters, at integer native-image `x`/`y` coordinates. Supply `photoId`, `expectedRevision` and `domain` (`working-hdr`, `content-hdr` or `output`); output uses `target: "sdr"` or `"current"`, with the current `targetGeneration` from display state. It returns authoritative dimensions, revision/source identity, linear RGB, straight alpha, relative luminance and stops above reference white (`null` at nonpositive luminance). Unsupported processing and stale requests fail. Pixel readouts are available through this API; the preview has no inspection button or Alt-hover gesture.

New imports of verified Sony RAW modes now use experimental HDR processing with Auto/HDR/SDR workspace preferences. Click the presentation badge for the actual frame color space and precision, current monitor, headroom, adapter and display-capability explanation. The compact SDR fallback badge keeps fallback visible without expanding the toolbar; loading or failed frames do not claim a presented color space. HDR working assets can display directly without waiting for an SDR proof; edits and display-mode changes reuse that source. ACES 2 renders fixed Rec.2020/D65 content using the official 1000-nit preset and a 100-nit reference (10×, approximately +3.32 stops). HDR presentation converts to supported P3/sRGB canvas primaries and clamps representational limits to active headroom. SDR preview renders the direct SDR ACES rendition from working pixels. These are software rendering parameters, not measured screen luminance. Existing RAWs and merge masters use this default automatically; raster images bypass scene rendering. The inspector presents a monitor-independent HDR content histogram. Working HDR, Content HDR and Output analysis remain available through MCP; content luminance above reported headroom, canvas channel clipping, gamut limitation and sensor saturation have separate meanings. Output statistics and pixel inspection follow the actual presentation mapping. See [the processing contract and verification gates](docs/hdr-processing.md).
