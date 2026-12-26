# Irodori 0.3.14 for Linux x86-64

This is the unsigned portable photo editor for Bazzite. Extract the whole
directory, keep it somewhere you own, then run `./irodori` from that directory.
No root access, Node.js installation or build is needed. Choose **Open Folder**
to work on your own photos. Do not copy just the executable.

**Before upgrading:** Quit any running copy. This version uses the same storage
format as 0.3.9. Upgrading from an earlier version migrates the catalog and
writable folder settings, saving a backup of the folder database. Builds older
than 0.3.9, including Mac 0.3.6, cannot read the upgraded edits. Keep a separate
copy of shared folders or wait until all your devices are up to date.

To open HEIC and HEIF photos, install your distribution’s libheif and HEVC
decoder plugin. **Export → Custom… → File format → HEIC** and output preview
also require an HEVC encoder plugin. Irodori does not install these codecs.
Quick presets still write JPEGs.

Choose a specific **Photo folder** before submitting a Console request to let
Codex list, navigate and edit photos in that folder, including unselected ones.
Try “Go forward three photos” or “Adjust the next five photos individually.”
**All Photos** limits access to your active photo and selection. Turn off
**Follow edits** in Console to browse without following each saved change.

Open the version in the status bar for **What’s new** offline. In builds with
update checks, **Update** appears beside Settings for a compatible download.
Choose **View instructions** to verify the archive. Installation is manual.

The window controls now share the toolbar. Drag its empty center to move the
window. The yellow underline shows whether **Editor** or **Library** is active.

Select a mask and open **Adjustments** for **Color → Vibrance**, **Color Mixer**
and **Color Grading**. Dots mark edited ranges. Each section resets independently.
The optional Console can adjust the same settings.

If the optional Console refused to start with Codex 0.177.1, open Console and
reconnect. You do not need to edit `config.toml` or downgrade Codex.

Choose **Manage folders…** in Library to watch, locate or remove a folder.
Disconnected drives stay listed as **Offline**. Reconnect the original drive to
resume watching. **Remove from Library…** does not delete files or saved edits
on disk. Use **Settings → Statistics** to see counts and sizes by folder.

If you deleted a photo folder and created another at the same path, select it
and choose **Open as new folder**. No rename is needed. The previous photos
stay offline and their edits remain separate. If you moved the original folder
instead, choose **Locate previous folder…**.

For raster photos, **Editor → Upscaling** uses the GPU budget in **Settings →
Preview memory**. Leave it on **Automatic** to use the presenting GPU's budget.
If an enlargement does not fit, the previous edit stays intact.

In the Editor, click **Before**, **After** or **Split** above the photo. In Split
view, grab the line or its center handle and drag to compare your edits. Use the
separate **Auto / SDR / HDR** picker to change only the display mode.

For a game screenshots folder, choose **Open and Watch Folder…**. If it’s
already open, select it in **Library** and check **Watch for new photos**.
Irodori checks on launch and about every two minutes while running.

If the whole window looks washed out on an SDR Wayland monitor, **quit Irodori**
and run `./irodori --sdr-compatibility`. This keeps GPU acceleration and your
usual library, but presents the window in SDR/sRGB. It does not change monitor
settings, edits, or HDR JPEG export. To use HDR preview again, quit and launch
`./irodori` without the option. A second launch only focuses the running editor.

**Select Sky model: noncommercial use only (CC BY-NC 4.0).** Meta and the
Mask2Former authors trained the Swin-T ADE20K weights. ShaderError converted
them to ONNX; Irodori adapted the graph for native WebGPU. The [credits and
modifications](resources/app/out/main/object-selection-model/automatic/NOTICE)
and [full license](resources/app/out/main/object-selection-model/automatic/LICENSE-Mask2Former-weights-CC-BY-NC-4.0.txt)
are included offline. [Meta's model zoo](https://github.com/facebookresearch/Mask2Former/blob/9b0651c6c1d5b3af2e6da0589b719c514ec0d69a/MODEL_ZOO.md#license)
lists the weights separately from the MIT project code. Do not use this model
for commercial work without separate permission. This restriction does not
relicense Irodori's own code or apply to Select Background or manual masks.

Irodori's original code is [Apache-2.0](resources/app/LICENSE).
See the [project notice](resources/app/NOTICE), [runtime notices](resources/app/licenses/desktop-runtime/README.md)
and [source and library replacement instructions](resources/app/sources/linux/LINUX-SOURCES.md).
The matching LibRaw source and build recipes are included under `resources/app/sources/libraw`.
The companion source download on the same release is for rebuilding libraries;
it is not needed to run the editor.
