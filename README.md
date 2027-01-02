<h1 id="irodori">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/readme/hero-compact.webp">
    <img src="assets/readme/hero.webp" alt="Irodori — Personal photo editing. Little Jizō beside a sunset mountain and the Editor’s color grading controls.">
  </picture>
</h1>

Irodori (彩り, Japanese for “an arrangement of colors”) is a desktop photo editor for the pictures you keep in your own folders. Lift the shadows with a slider, or ask the optional online **Codex Console** to do it and fine-tune the result by hand. Both use the same edit history. The edits travel with the folder; the original stays untouched.

## Install Irodori

- **[Download for Mac (Apple Silicon)](https://github.com/IrodoriApp/Irodori/releases/download/v0.3.16/Irodori-0.3.16-macos-arm64.zip)** — [0.3.16](https://github.com/IrodoriApp/Irodori/releases/tag/v0.3.16) for macOS 26 or later, M-series chip. [Verify, install and open](docs/install.md#macos-download). This build has an ad-hoc signature. Apple has not notarized it.
- **[Download for Linux x86-64](https://github.com/IrodoriApp/Irodori/releases/download/v0.3.16/Irodori-0.3.16-linux-x64.tar.zst)** — [0.3.16](https://github.com/IrodoriApp/Irodori/releases/tag/v0.3.16), an unsigned portable app tested on Bazzite 45. [Verify, unpack and launch](docs/install.md#linux-download).

**Updating from 0.3.15 or 0.3.16?** These versions still check the old update address. Find new downloads on [Releases](https://github.com/IrodoriApp/Irodori/releases) and [install them manually](docs/install.md#before-upgrading).

**Sharing edits between devices?** Mac and Linux use the same folder settings. Versions before 0.3.9 cannot read upgraded edits. [Check folder compatibility](docs/install.md#before-upgrading) before opening shared folders in a newer version.

No developer tools or account are needed for manual editing. There is no Intel Mac or Windows download.

**Select Sky** in both 0.3.16 downloads uses [EoMT-S](docs/licensing.md#select-sky), which permits commercial use. Downloads through 0.3.15 include the [previous model for noncommercial use only](https://github.com/IrodoriApp/Irodori/blob/v0.3.15/assets/app/object-selection/automatic/NOTICE).

## Try your first edit

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme/field-notes/gallery-compact.webp">
  <img src="assets/readme/field-notes/gallery.webp" alt="Field Notes: Japan & Czechia. A green dragon beside a glowing ramen sign, clouds over a turquoise bay, and orange wings resting on a fingertip.">
</picture>

Use your own photo or save one of these practice JPEGs by [Václav Klíma](assets/readme/README.md#field-notes-japan--czechia):

- [**Dragon after dark**](assets/readme/field-notes/dragon-after-dark.jpg?raw=true) — Raise **Light → Shadows** to bring out the dragon’s scales beside the neon sign.
- [**Clouds over the bay**](assets/readme/field-notes/clouds-over-the-bay.jpg?raw=true) — Lower **Light → Highlights** to bring out the folds in the brightest cloud.
- [**Wings on a fingertip**](assets/readme/field-notes/wings-on-a-fingertip.jpg?raw=true) — Open **Crop and straighten** and frame the wings more tightly. Leave a little of the fingertip for scale, then choose **Apply crop**.

1. Choose **Open Folder** and pick the writable folder where you saved the photo. Use **Import** instead if you want to copy it from a card or drive.
2. Double-click the photo to open it in **Editor** and try the edit above. For a light adjustment, click **Before** and **After** above the photo to compare, or choose **Split** and drag the divider.
3. Choose **Export → High quality** and pick a destination. The edit becomes a separate JPEG; your original stays untouched.

## Your photos, your folders

<picture>
  <source media="(max-width: 1023px)" srcset="assets/readme/library/folders-compact.webp">
  <img src="assets/readme/library/folders.webp" alt="The Japan · 2025 folder is offline with watching enabled. Statistics counts its three photos among six in the Library: five JPEGs and one RAW.">
</picture>

Keep your originals on an external drive. Since Irodori 0.3.7, [**Library → Manage folders…**](docs/using-irodori.md#manage-folders-and-view-statistics) shows each folder’s last known photo count and size, even when the drive is disconnected. **Settings → Statistics** includes offline photos in the totals.

Reconnect the drive at the same location to resume watching, or choose **Locate Folder…** if the folder moved. **Remove from Library…** forgets the folder on this device without deleting originals or saved edits.

## Inside the Edit

Explore eight editing tools through Václav Klíma’s photographs from Japan and Czechia, from choosing what stays in focus to checking the JPEG you’ll share.

- **Shape a photograph:** [Depth Blur](#depth-blur) · [Codex Console](#codex-console) · [Color range masks](#color-range-masks) · [Color Mixer](#color-mixer) · [Targeted tone curves](#targeted-tone-curves)
- **Compare and finish:** [Named Versions](#named-versions) · [Selective presets](#selective-presets) · [JPEG output proof](#jpeg-output-proof)

### Depth Blur

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme/inside-the-edit/depth-blur-compact.webp">
  <img src="assets/readme/inside-the-edit/depth-blur.webp" alt="A stone guardian before blur, its colored depth overlay, and the result. The focus range is 73–93; the guardian stays sharp while the trees behind it soften.">
</picture>

Generate a [depth map](docs/features/depth-blur.md), then use **Click to focus** on the guardian. **Overlay** shows which trees sit beyond the protected range. Raise **Background blur** and look at the edge of the carved ear: the forest softens, not the stone.

### Codex Console

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme/inside-the-edit/codex-console-compact.webp">
  <img src="assets/readme/inside-the-edit/codex-console.webp" alt="A lantern-lit storefront and its woodwork mask. Codex set local exposure to +0.36 EV; the photographer kept the mask and lowered the same slider to +0.25 EV.">
</picture>

The brief for the optional [online Codex Console](docs/features/agent-console.md#using-the-console) was to reveal the woodwork without turning night into day. Codex painted **Storefront woodwork**; Václav lowered its **Local Exposure** from +0.36 to +0.25 EV by hand. Both passes belong to the same photo’s Undo history.

Choose a [specific photo folder](docs/features/agent-console.md#working-through-a-folder) to let Codex work through it without preselecting every photo. **Follow edits** shows each change as it’s saved. In **All Photos**, Codex can still work only on the active photo and your selection.

### Color range masks

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme/inside-the-edit/color-range-compact.webp">
  <img src="assets/readme/inside-the-edit/color-range.webp" alt="An amber jellyfish beside its sampled swatch, Range and Softness sliders. The white coverage view shows the bell selected without the reflection in the tank glass.">
</picture>

**Sample color** found amber in the jellyfish and in the glass. Intersecting the [color range mask](docs/features/mask-ranges.md) with a feathered radial gradient kept the lift on the bell. Toggle **Show overlay** to check the edge against the photograph.

### Color Mixer

<picture>
  <source media="(max-width: 600px) and (prefers-reduced-motion: no-preference)" srcset="assets/readme/inside-the-edit/color-mixer-motion-compact.webp">
  <source media="(max-width: 600px)" srcset="assets/readme/inside-the-edit/color-mixer-compact.webp">
  <source media="(prefers-reduced-motion: no-preference)" srcset="assets/readme/inside-the-edit/color-mixer-motion.webp">
  <img src="assets/readme/inside-the-edit/color-mixer.webp" alt="Blue selected in the eight-band Color Mixer. Changing its Hue shifts the aquarium water while the fish’s yellow stripe stays the same.">
</picture>

Select **Blue** in **Color → Mixer** and move **Hue**. The recording shows five actual slider positions: watch the water change and use the yellow stripe as a reference. Saturation and luminance stay fixed during the sweep.

### Targeted tone curves

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme/inside-the-edit/tone-curves-compact.webp">
  <img src="assets/readme/inside-the-edit/tone-curves.webp" alt="A line connects a sampled patch of castle wall to its point on the Master curve: 12.8% input is lifted to 19.9% output.">
</picture>

With **[Target tones on photo](docs/features/tone-curves.md#target-tones-on-the-photograph)** active, drag up on the shaded masonry. Irodori places the point on the **Master** curve for you. Unlike a mask, the curve lifts similar tones elsewhere in the frame, too.

### Named Versions

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme/inside-the-edit/versions-compact.webp">
  <img src="assets/readme/inside-the-edit/versions.webp" alt="Three dogs on a rock in fog. The A and B selectors hold Silver Fog and Warm Stone; Split compares the two saved looks at the same framing.">
</picture>

Neither side is “before.” **Silver Fog** and **Warm Stone** are two finished interpretations of one photograph. Choose them in **[Versions](docs/features/edit-checkpoints.md#save-compare-and-restore)** and switch between **A**, **B** and **Split** without applying either look.

### Selective presets

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme/inside-the-edit/presets-compact.webp">
  <img src="assets/readme/inside-the-edit/presets.webp" alt="The Vermilion preset includes Color mixer and Color grading but leaves Crop and straighten unchecked. A gate, painted eaves and rooftops share a palette, not a crop.">
</picture>

The gate supplies the colors for **Vermilion**. When [saving the preset](docs/features/named-presets.md#workflow), check **Color mixer** and **Color grading** but leave **Crop and straighten** unchecked. The other two photographs keep their own framing.

### JPEG output proof

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme/inside-the-edit/output-proof-compact.webp">
  <img src="assets/readme/inside-the-edit/output-proof.webp" alt="JPEG quality sliders at 24 and 92 over the same treeline detail. Both regions were inspected at 100% in Output preview with sharpening off.">
</picture>

Before exporting the valley, compare the fine branches rather than the empty sky. **Export → Custom… → [Preview output](docs/features/output-proof.md)** decodes the actual JPEG. Change **JPEG quality**, choose **Update preview**, and inspect the same patch at **100%**.

## File formats and HDR

Open JPEG, PNG, TIFF and supported Sony ARW captures (tested on ZV-1 and ZV-1A). Apple Silicon also supports single photos in the [Sony DSLR-A900 packed 12-bit mode](docs/raw-processing.md#dslr-a900-packed-12-bit-mode). Export individual photos or a batch as SDR or gain-map HDR JPEG. [Sony RAW HDR preview](docs/hdr-processing.md) and [bracket merging](docs/merge-processing.md) are experimental; broader HDR formats are [planned](docs/features/hdr-file-support.md).

Both downloads open [HEIC and HEIF stills](docs/using-irodori.md#open-your-photos), including supported Apple and ISO HDR gain maps. macOS supplies the codecs. On Linux, opening HEIC photos requires **libheif** and an HEVC decoder. Previewing or exporting HEIC output also requires an HEVC encoder. Choose **Export → Custom… → File format → HEIC** for SDR or ISO gain-map HEIC output.

See the [photo guide](docs/using-irodori.md) for browsing, comparing, moving edits between devices and using the optional online Console.

## Contribute

[Report a bug or suggest a feature](https://github.com/IrodoriApp/Irodori/issues). To work on the editor, start with the [contributor guide](CONTRIBUTING.md) or go straight to [adding a camera, lens or image processor](src/main/processing/README.md).

Irodori’s original code and documentation are [Apache-2.0](LICENSE). Third-party software, models and photos keep their own terms; see [NOTICE](NOTICE) and the [licensing guide](docs/licensing.md).

Hero photograph by [Luca Bravo](https://unsplash.com/photos/mountain-at-golden-hour-aIeukKl3raU). [Artwork credits](assets/readme/README.md).
