# Editing with Irodori

## Open your photos

Use **Open Folder** to work where the files already live. Its menu also offers **Open Files…** and **Open Folder with Subfolders…**. Use **Import** when you want copies: choose a card or folder, review the photos, then **Choose destination**. Import leaves the source files in place. A read-only folder can be browsed and exported; import into a writable folder to edit.

**HEIC and HEIF** (`.heic`, `.heif`): Irodori opens the primary HEVC still and reconstructs [supported Apple and ISO HDR gain maps](features/hdr-file-support.md#heic-gain-maps). The SDR view uses the original primary image. After a thumbnail loads, Import marks a supported map **HDR gain map** and an unusable one **SDR only**. Check **Display details** for the source bit depth, HDR headroom or fallback reason. Depth data and additional images remain in the untouched original.

HEIC uses the codecs on your computer. macOS supplies these built in. On Linux, install your distribution’s **libheif** and HEVC plugins, then reopen Irodori. A decoder alone lets you open photos. Exporting and previewing HEIC also need an encoder. If either is missing, **Custom** explains why HEIC is unavailable. You can still choose JPEG.

In **Library**, search by filename, camera, lens or capture date. Double-click a photo or press **Enter** to open it in **Editor**. The **Photos** panel lets you move through the folder without leaving the editor.

If you delete a folder and create another with the same name, choose it with **Open Folder** or as your **Import** destination. When Irodori asks, choose **Open as new folder** to keep using that path. The previous folder’s photos stay offline in the Library; their edits are never applied to the new photos. If the current folder has saved edits of its own, it keeps them. If you moved the original instead, choose **Locate previous folder…** and select it. **Cancel** leaves both folders alone.

### Manage folders and view statistics

Choose **Settings → Folders**, or **Manage folders…** next to the folder picker in Library to go straight to the selected folder. Search by name or path, or filter by availability or watching. Expand a row to change watching, locate an offline folder, or choose **Remove from Library…**. If the same path appears twice, the **Previous folder** badge identifies the older entry.

**External drive disconnected?** Leave the folder in the Library. It stays **Offline** with its last known counts and sizes. Watching pauses until the original folder is available again. Reconnect the drive at the same path, or choose **Locate Folder…** if the drive mounts somewhere else. Use **Remove from Library…** only if you want to forget the folder on this device.

Check the folder and photo count before confirming. Removal stops watching and removes just that folder and its photos from this device’s Library, including offline photos. It does not delete original files, merge results or saved edits on disk, or remove separately opened subfolders. Reopen the original folder with its settings file to bring back its photos and saved edits. Removing a folder cannot recover files you previously deleted.

**Settings → Statistics** shows the Library’s photo count, offline photos, formats and sizes by folder. Select a folder to manage it. Sizes are the last known sizes of indexed originals, not disk usage. Merge results count as photos but do not add to original size. **Settings → Preview memory** keeps the separate RAM and GPU memory budgets; choose **Apply** to save changes.

### Watch for new photos

For a folder that keeps receiving photos, such as game screenshots, choose **Open and Watch Folder…** from the **Open Folder** menu. If the folder is already open, select it in **Library** and enable **Watch for new photos**. Irodori checks it in the background when enabled, after launch, and about every two minutes while running. New images appear in place without copying files, opening Import, or switching the photo you’re editing. Each batch gets one status-bar message and, when Irodori is in the background, a silent desktop notification if your system allows it.

Watching applies to that folder only, not its subfolders, and is off by default on each device. Uncheck the option to stop. Photos removed from the Library stay removed until you explicitly reopen them. Offline folders and files still being written are checked again later; nothing runs after you quit.

## Two ways to edit, one history

```mermaid
flowchart LR
    M["Move a slider"] --> H["Photo's edit history"]
    C["Ask Codex (optional)"] --> H
    H --> V["Save a named Version"]
    H --> J["Export a new JPEG"]
```

Try **Crop and straighten**, shape contrast with a [tone curve](features/tone-curves.md), or open **Masks** to [brush or draw a gradient](features/local-adjustments.md) over just part of the frame. Use **Undo** to step back. In **Versions**, save two looks, compare the same region and restore the one you prefer. Saved Versions survive a restart.

To deepen a blue sky without changing its reflection, choose **Masks → Create mask → Select Sky**. Zoom to **100%** and check the overlay around leaves, branches and reflections. Choose **Use mask**, then use **Paint** or **Erase** in **Coverage** to correct any missed gaps or unwanted areas. See the [model terms for your version](licensing.md#select-sky).

In the mask’s **Adjustments → Color Mixer**, choose **Blue** and lower **Luminance**. A dot marks each edited band. **Color → Vibrance** favors less saturated colors. **Color Grading** lets you tint shadows, midtones and highlights separately. Expand **Tone blending** to adjust how they overlap. Each section resets independently.

Manual editing works locally without sign-in. If you want help, install a compatible Codex CLI, open **Console → Connect Codex**, sign in and review the hooks. Try “Lift the shadows a little, but leave the exposure alone.” The online assistant can receive prompts, photo previews and tool results. Its supported edits appear in the same controls and Undo history as yours. See [Console setup and limits](features/agent-console.md#using-the-console).

For an HDR photo, try “Keep the sunset bright. Check the sun, cloud edges and foreground on my HDR display before and after editing.” The assistant can inspect a [brightness overlay and darker views](features/detail-inspection.md#hdr-review) made from the edited HDR image. It can sample the same spots through local edits and check whether their colors fit the current HDR display. The assistant receives SDR images and calculated readings. Judge the final brightness on your screen.

For sharing, try “Compare the sky on a 2× and a 4× HDR screen, then check the embedded SDR image. Don't export yet.” The Console can mark clipped colors, compare contrast in a region and inspect both renditions of a proposed HDR file. The simulated screens use Display P3 channel limits. They leave the workspace display setting alone.

For a longer job, choose a specific **Photo folder** before sending your request. Codex can read its name, list filenames, and inspect and edit photos in it **even if they aren’t selected**. Try “List the next ten photos,” “Go back three photos,” or “Brighten the next five photos individually.” The [folder and its contents](features/agent-console.md#working-through-a-folder) are fixed for the request. To limit access to just the active photo and selection, choose **All Photos** before submitting.

With **Follow edits** on (the default), the Editor shows each photo as Codex saves a change. Uncheck it in the Console to browse independently. Neither browsing nor following changes the targets of a request already in progress.

## Save instructions for the photo assistant

In **Presets → Agent**, choose **+ New…**, enter a name and instructions, then choose **Save preset**. You can edit, duplicate or delete these instructions offline, even without a photo open. They stay on this device. In Console, try “Update my Night streets Agent Preset to keep shadows dark.” The online assistant can receive saved instructions when it reads them.

To keep the look of a finished photo, choose **Presets → Agent → Create from current photo**. Check the SDR preview. Choose **Write instructions** to work offline, or **Draft in Console** and submit a prompt such as “Japan 2026. Keep the warm highlights, but choose exposure for each photo.” When Codex inspects the photo, it receives the rendered preview and edit settings online.

Review the draft and choose **Save preset**. **Save visual reference** keeps a small local copy after the original is removed. You can also include read-only tone and color settings. Use **Edit…** to view, replace or remove that copy. Asking Console to inspect a saved reference sends the image to Codex.

## Start with your saved settings

For a repeatable palette, save your curves, mixer and grading in **Presets → Settings**. When creating or editing an Agent Preset, go to **Starting settings → Choose Settings preset…**. Pick the palette, review its groups and values, link the displayed revision and choose **Save preset**.

You can also ask Console, “Link my Japan Colors Settings preset to Japan 2026. Keep the palette and adapt exposure for each photo.” The [linked settings](features/named-presets.md#start-with-a-settings-preset) supply actual adjustments. An optional reference photo is for comparison.

If you change the palette, choose **Edit… → Review or replace…** and approve the new revision before using it. If you delete it, choose **Relink…** or **Detach**. Save to confirm.

## Use a saved look on one photo

1. Open the next photo in Editor. In **Presets → Agent**, select a saved look and choose **Use on current photo**.
2. Check the name, filename, starting settings and optional SDR reference in Console. Connect Codex if prompted. **Remove preset** cancels the attachment without editing anything.
3. Type “Use this look, but keep the sky cooler this time” and press Enter. Codex receives the instructions, linked settings, any saved reference and the photo previews it inspects online. It applies the linked groups together and preserves them unless you ask for changes. If a group is incompatible, it skips the photo. The request applies only to the current photo, even if several are selected. Your extra direction leaves the saved look unchanged.
4. Review the result. **Stop** ends further edits. Each saved change has its own **Undo** and **Redo** step.

You can also ask Console directly, “Use the Japan 2026 Agent Preset on this photo.” The [attachment](features/named-presets.md#use-on-current-photo) clears after one successful submission. To reuse exact adjustment values, choose **Presets → Settings**.

## Try a look before editing an album

1. Select the whole album. In **Presets → Agent**, choose the look and **Try on sample**. You can also ask Console, “Try Japan 2026 on a sample of my selection.”
2. Check the exclusions and pick up to ten photos with different light or colors. Enter any **Temporary instructions**, choose **Attach sample** and submit a Console prompt. Online Codex inspects each photo and makes real, undoable edits. The sample stops for review.
3. Inspect the results in **Batch report**. Edit the saved preset if needed. Choose **Review remaining** to return to the original selection, even after restart. The source and completed trials stay out. Confirm **Attach selection** and send a new prompt to continue.
4. **Stop** keeps saved edits. Check the [per-photo results](features/named-presets.md#try-a-sample-and-continue) for unfinished work. **Use on selection** opens a fresh review of the current selection.

If a photo is **Skipped**, check the reason. For example, a camera-specific white balance may be incompatible. Review the linked groups or detach the Settings preset before retrying. For **Conflicted**, check the newer manual edits first. For **Partially edited** or **Interrupted**, inspect the photo and its history, then undo any unwanted changes. Choose **Review remaining** when you are ready. Each new run needs your approval.

## Compare light and detail

- Above the photo, click **Before** to see it without your adjustments and **After** to see your current edit. Before keeps your framing and lens corrections. Choose **Split** and drag the line left or right to compare the same detail. With the line focused, use the arrow keys to move it in 1% steps, or Home/End to reach either edge.
- With the photo focused, `\` toggles Before and **Y** toggles Split. Neither the buttons nor the shortcuts change your edit history.
- The adjacent **Auto / SDR / HDR** picker changes only the preview display preference. **Auto · SDR**, for example, means Auto is selected and the photo is shown in SDR. Click the **ⓘ** button for display details.
- Double-click to switch between Fit and **100%** (one decoded pixel per CSS pixel). Drag to pan; pinch or Ctrl-scroll to zoom around the pointer.
- Use the histogram and clipping indicators to inspect tones. For supported Sony RAW files, **Color → As Shot** uses the camera’s recorded white balance. See [histograms and white balance](raw-processing.md#white-balance-statistics-and-comparison) for the differences between SDR and HDR readouts.

## Select and remove photographs

Ctrl/Cmd-click to select individual photos or Shift-click for a range. In the Editor, a range across stack covers includes their members, even when collapsed; Library lists photos individually. Check the selection count before exporting or removing a group. **Remove from Library** removes membership on this device after confirmation, not original files or saved edits. Open the folder again to add them back.

## Take your edits with you

Close Irodori and copy the **whole photo folder**, including `Irodori.settings.sqlite` and any `.irodori` merge-result directories. Open that folder on the other device. Its Library builds new thumbnails, but your edit history, masks and Versions travel with the photos. If a previously known drive mounts at a different path, use **Locate Folder**.

## Export and merge

Select one or more photos and choose **Export**. Quick presets write JPEGs at full working size. Under **Custom…**, choose **File format → JPEG** or **HEIC**, then **Auto**, **SDR** or **HDR**. Auto writes HDR for supported sources and SDR for the rest. HDR files include an SDR image for ordinary viewers and an ISO gain map for compatible viewers. HEIC output uses sRGB primaries, so very saturated wide-gamut colors can change. Choose output dimensions, names and metadata and [preview the encoded result](features/output-proof.md). Existing files are renamed or skipped, not overwritten. See [export](features/export.md) for details.

For an **experimental** workflow with compatible Sony RAW captures, select the originals and choose **Actions → Merge selected photos to HDR…** or **Stack selected photos for noise reduction…**. Review the alignment and crop before merging. The result is a separate editable photo; the sources remain in place. Read the [merge guide](merge-processing.md) for camera and sequence limits.

## Check for updates and read release notes

Open the version at the right of the status bar for **About Irodori**. In packages
with bundled notes, **What’s new** works offline. On the first successful workspace
launch after an upgrade, it shows the changes since the last recorded version,
including intermediate releases. You can switch apps without losing the notes.
Dismiss with **Done** or Escape and reopen them from About. A first launch
without a previous version record (including older apps that never kept one)
establishes a baseline; it does not report an upgrade.

**On 0.3.15 and 0.3.16**, both automatic and manual checks use the previous
update address. It stopped working when the project moved to IrodoriApp.
Check [Releases](https://github.com/IrodoriApp/Irodori/releases) for a newer
version and [install it manually](install.md#before-upgrading). To stop
background checks, turn off **Check for updates automatically** in About.
Editing and offline release notes still work.

Versions through 0.3.11 predate in-app notes. The 0.3.13 and 0.3.14 downloads
include offline notes only. If a build lacks [update checks](desktop-integration.md#optional-update-discovery),
About explains why it cannot check online.

In builds configured for the new update address, Linux update offers require
Bazzite x86-64 and `/usr/bin/readelf` to check library compatibility.

- Leave **Check for updates automatically** on for quiet checks after startup,
  normally daily, or turn it off on this device. **Check for updates** still works
  manually. Checks request only a signed release list, never a package, photo,
  catalog, account or device ID. If verification or the connection fails, About
  explains the problem and editing stays available.
- A compatible release adds **Update** immediately before Settings in Editor and
  Library. Review its size, highlights, terms and shared-folder warnings. Closing
  keeps the button. **Later** hides it until the next check. **Skip version**
  suppresses that version across restarts. A successful manual check brings it
  back if it is still the newest compatible release.
- **View instructions** shows the exact filename and SHA-256. **Release & sources**
  opens the matching release in your browser. **Download in browser** opens only
  the matching archive. Irodori does not manage, verify or install that download.
  Compare the checksum before opening the archive. If it differs, stop. Finish saving
  and quit before replacing the app or unpacking a new portable copy. See the
  [installation guide](install.md) for platform details.

If a release changes the edit format, older apps may not open upgraded edits.
Back up the **whole photo folder** or wait until every device can upgrade.
