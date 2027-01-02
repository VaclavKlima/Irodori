# Changelog

## Unreleased — Mac update pilot and reusable Console instructions

- On Apple Silicon, the Mac pilot adds in-app updates for copies installed through Irodori Setup and registered in the editor. You choose when to update and restart. If you installed the ZIP yourself, continue to install updates manually.
- Save instructions you use often as **Agent Presets**. Reuse them in Console or draft a preset from the current photo.
- **Console** can now check HDR highlights before and after an edit, even with curves and local masks. Ask it to check a bright area against your display’s reported limits or compare how the HDR and SDR versions of an export look.
- **About Irodori** now says “Irodori is up to date.” when a check confirms you have the latest version for your platform. A compatibility message appears only when a newer version has system requirements your computer doesn’t meet.

## 0.3.16 — Clearer popups and finer sky masks

- **Select Sky** now uses EoMT-S, a model that permits commercial use and keeps more fine branches out of sky masks. **About Irodori** and **What’s new** stay above the version button when you open or resize Console.
- Click the version number in the status bar to open **About Irodori**, then choose **What’s new** to read release notes offline. A brighter edge and a deeper shadow make menus, status panels and display details easier to see against the editor.
- Select Sky can find sky through gaps in foliage. Use **Paint** or **Erase** to refine the result. Existing masks keep their saved coverage. The previous model’s noncommercial restriction still applies to downloads through 0.3.15.

## 0.3.15 — Desktop update checks and release notes

- In builds with update checks enabled, Irodori quietly checks for a compatible download after startup. Choose **Update** beside Settings to review it, or keep editing. Checking never downloads or installs the app.
- Open the version in the status bar for **About Irodori**. You can turn automatic checks off, check manually, or read **What’s new** offline. Unconfigured builds stay offline.
- Installation remains manual. There is no catalog or folder format change since 0.3.9. If upgrading from an earlier version, read the [shared-folder warning](docs/install.md#before-upgrading).

## 0.3.14 — Revisit edited photos and compare masks

- Return to an edited RAW or toggle a mask to see a matching saved preview while full detail loads. A first visit or a new combination of masks can still take longer.
- On Mac, drag **Exposure** or **Temperature** at Fit on supported Sony RAWs to see the photo and histogram update together, including with local Texture. The final image can take longer to settle after release. [Measurements and limitations](docs/features/edited-preview-reuse.md#current-results).
- Apple Silicon now supports the verified [Sony DSLR-A900 packed 12-bit mode](docs/raw-processing.md#dslr-a900-packed-12-bit-mode) for single photos, including full-size 6080 × 4048 SDR JPEG export.
- Installation remains manual. No catalog or folder format change since 0.3.9. If upgrading from an earlier version, read the [shared-folder warning](docs/install.md#before-upgrading).

## 0.3.13 — Open and export HEIC photos

- Open and edit **HEIC and HEIF** photos, including supported Apple and ISO HDR gain maps. Choose **Export → Custom… → File format → HEIC** to save an SDR or HDR copy. Quick presets still write JPEGs.
- HEIC uses your Mac’s built-in codecs. On Linux, opening HEIC requires system libheif and an HEVC decoder. Export and output preview also need an HEVC encoder.
- **Display details** shows the gain map and headroom or explains why only SDR is available. **Preview output** shows the actual encoded result. HEIC export uses sRGB primaries, so very saturated wide-gamut colors can change. [Formats and limits](docs/features/hdr-file-support.md#heic-gain-maps).
- Open the version in the status bar for **What’s new**, even offline. This build does not check for updates online. [Installation remains manual](docs/install.md#before-upgrading).
- No catalog or folder format change since 0.3.9. Older versions do not open HEIC files.

## 0.3.11 — Work through a folder with Codex

- Choose a specific **Photo folder** before sending a Console prompt. Codex can now list its photos, move forward or back, and edit requested photos without preselection. Try “Go back three photos” or “Brighten the next five photos individually.” **All Photos** still limits access to the active photo and selection.
- **Follow edits** shows each photo in the Editor as Codex saves changes. Turn it off to browse independently. The original folder and selection stay fixed for the request. [How folder access works](docs/features/agent-console.md#working-through-a-folder).
- No storage format change since 0.3.9. If upgrading from an earlier version, read the [shared-folder warning](docs/install.md#linux-download) first.

## 0.3.10 — More room for photos

- The window controls now share one row with the toolbar. Drag the empty space in the middle to move the window. Choose **Editor** or **Library** beside Irodori; the yellow underline marks the active workspace.
- Menus and dialogs stay below the window controls. The divider beneath the header runs the full width of the window.
- There is no new catalog or folder format change from 0.3.9. If upgrading from an earlier version, read the [shared-folder warning](docs/install.md#linux-download) first.

## 0.3.9 — Color inside masks

- Choose **Masks → Adjustments** to change Vibrance, mix eight color ranges or grade shadows, midtones and highlights inside a mask. A dot marks edited mixer ranges. Each section resets independently. The [Console](docs/features/agent-console.md#using-the-console) can adjust the same controls and shares your Undo history.
- **Before upgrading:** This version upgrades the local catalog and writable folder settings. Earlier builds, including Mac 0.3.6, cannot open upgraded edits. If you share folders with an older build, keep a separate copy or wait to upgrade. Originals are unchanged. [Upgrade details](docs/install.md#linux-download).

## 0.3.8 — Codex Console startup

- [Console](docs/features/agent-console.md#using-the-console) connects again with Codex 0.177.1. If 0.3.7 refused startup with `unknown configuration field features.code_mode_all_tools_schema`, open the updated app and reconnect. No changes to `config.toml` or your Codex installation are needed. The photo-tool restrictions and hook trust checks remain in place.

## 0.3.7 — Library folders and statistics

- Open **Settings → Folders** or **Manage folders…** in Library to find, watch, locate or remove a folder. **Remove from Library…** only removes the selected entry and its photos from this device’s Library. It never deletes originals, merge results or saved edits on disk.
- Disconnected folders stay **Offline** with their last known counts and sizes. Watching resumes when the original folder reconnects. A **Previous folder** badge distinguishes an older entry at a reused path.
- **Settings → Statistics** shows photos by format, offline photos and the size of indexed originals by folder. Select a folder to manage it. RAM and GPU budgets remain under **Preview memory**. [Manage folders and view statistics](docs/using-irodori.md#manage-folders-and-view-statistics).

## 0.3.6 — Reopen a recreated photo folder

- If you delete a photo folder and create another at the same path, choose **Open as new folder** when opening it or choosing it as an Import destination. The previous photos stay offline and their edits are not applied to the new photos. If you moved the original, choose **Locate previous folder…** instead. [Open your photos](docs/using-irodori.md#open-your-photos).
- Workspace errors now appear below the app header, clear of the photo toolbar. Choose **Details** to read the full message.
- [Download the Apple Silicon app](docs/install.md#macos-download) for macOS 26 or later. The ZIP contains the ready-to-run editor; it is ad-hoc signed and not notarized. The Linux x86-64 download is unchanged.

## 0.3.5 — GPU memory for raster upscaling

- **Editor → Upscaling** now uses the GPU memory budget in **Settings → Preview memory** instead of a fixed 512 MiB ceiling. With enough memory, you can enlarge a photo with masked Texture and keep editing at the new size.
- If an enlargement does not fit, Irodori shows how much memory is needed and how much remains. The previous edit stays usable: choose a smaller size or change the budget and **Retry**. The whole-image and masked Texture pixel limits are unchanged. [Working size and limits](docs/features/upscaling.md#working-size).

## 0.3.4 — Before and After in the Editor

- Choose **Before**, **After**, or **Split** directly above the photo. The separate **Auto / SDR / HDR** picker controls the display; the info button explains what is being shown. Crop remains under **Geometry**.
- Drag the Split line or its wider center grip without losing it after the first movement. You can reverse direction or move past a photo edge without panning or changing your edits. [Compare light and detail](docs/using-irodori.md#compare-light-and-detail).

## 0.3.3 — Watched photo folders

- Choose **Open and Watch Folder…**, or enable **Watch for new photos** for an existing folder in Library. Irodori discovers new photos in place on launch and about every two minutes while running.
- Each batch gets one notification without interrupting editing. Files still being written are retried; photos removed from the Library stay removed. [How to watch a folder](docs/using-irodori.md#watch-for-new-photos).

## 0.3.2 — Wayland SDR compatibility

- On Linux/Wayland, start with `--sdr-compatibility` if the whole window looks washed out on an SDR monitor. The generated desktop entry also offers **Open in SDR compatibility mode**. Both keep GPU acceleration, use the normal library, and leave JPEG export unchanged.
- Fully quit and launch normally to return to HDR and wide-gamut preview. No monitor settings or saved preview preferences are changed by the launch option.
- Shortcuts that already specify the two v0.3.1 workaround flags select the same compatibility mode after upgrading.

## 0.3.1 — First Bazzite/Linux x86-64 download

- Run the unsigned portable Linux app without compiling. The release includes checksums, third-party notices and corresponding source directions.
- Both the native Sony RAW helper and WASM decoder use LibRaw 0.22.3.
- Select Sky remains available. Its bundled Meta model is for **noncommercial use only (CC BY-NC 4.0)**; menus and Console tools disclose this before use. Irodori's own code remains Apache-2.0.

## 0.3.0 — Folder-based photo storage

- Open photos and folders in place, or import verified copies from an SD card into a chosen folder.
- Carry edits, Undo/Redo, Versions, masks and Retouch assets between devices with the folder’s `Irodori.settings.sqlite`. Keep generated merge-result directories alongside it.
- Browse several folders together, reconnect offline folders and remove entries from the device library while preserving files on disk.
- **Storage format break.** Irodori starts with a fresh local index. Previous managed libraries remain available to 0.2.0. Open the desired original folders to start using portable format v1.

## 0.2.0 — 2026-10-23

Improve Bazzite image editing on maximized ultrawide displays while preserving full-quality refinement, shared history, Undo/Redo and original photographs.

- Adopt ordinary Linux GPU feedback, exact completed-frame reuse, linear64 rendering and fewer unnecessary waits.
- Use native LibRaw/Rust source preparation, a Rust process/protocol bridge with checked generated C++ math for CPU recovery and masks, and native Ultra HDR encoding. Retain the Electron/React interface and validated browser WebGPU/native Dawn processing.
- Move catalog writes into a dedicated worker with durable publication and recovery.
- Add machine-based Automatic RAM/VRAM budgets and optional separate limits in Settings. Active image owners keep frozen budgets; settings apply to later owners.
- Remove obsolete catalog/settings/source/cache compatibility and unused production experiments while retaining independent numerical references.

Acceptance covers all eight enabled sliders, navigation, zoom/pan/drag and real import, individual/batch export, noise merge and HDR merge interference across the recorded Bazzite layouts and 60/120 Hz input. See the [implementation and acceptance ledger](docs/bazzite-native-engine.md) for source-matched evidence and retained failed attempts. Synthetic input cadence, visible updates and physical scanout are distinct; memory snapshots are not continuous peak measurements.

Libraries require current catalog 17/settings 7. Older formats reject before mutation; some old generated sources or merge results can be unavailable. Originals and recoverable bundles remain preserved. macOS acceptance and the older whole-merge timing targets remain separate work.
