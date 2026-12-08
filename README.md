<h1 id="irodori">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/readme/hero-compact.webp">
    <img src="assets/readme/hero.webp" alt="Irodori — Personal photo editing. Little Jizō beside a sunset mountain and the Editor’s color grading controls.">
  </picture>
</h1>

Irodori (彩り, Japanese for “an arrangement of colors”) is a desktop photo editor for the pictures you keep in your own folders. Lift the shadows with a slider, or ask the optional online **Codex Console** to do it and fine-tune the result by hand. Both use the same edit history. The edits travel with the folder; the original stays untouched.

## Install Irodori

**[Download Irodori 0.3.3 for Linux x86-64](https://github.com/VaclavKlima/Irodori/releases/download/v0.3.3/Irodori-0.3.3-linux-x64.tar.zst)** · [Verify, unpack and launch](docs/install.md#linux-download) · [Release notes](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.3)

The download is an unsigned portable app tested on Bazzite. No developer tools or account are needed for manual editing. **Apple Silicon macOS** is [source-build only](docs/install.md#build-from-source). There is no Windows package or supported Windows packaging command.

The bundled **Select Sky** model is [noncommercial only (CC BY-NC 4.0)](assets/app/object-selection/automatic/NOTICE). This restriction does not apply to Irodori’s own code or its manual editing tools.

## Try your first edit

<a href="https://commons.wikimedia.org/wiki/File:Storm_clouds_over_a_field.jpg"><img src="https://upload.wikimedia.org/wikipedia/commons/4/46/Storm_clouds_over_a_field.jpg" width="480" alt="A shaded field and tree line under bright storm clouds"></a>

Use your own photo or save [**Storm clouds over a field**](https://upload.wikimedia.org/wikipedia/commons/4/46/Storm_clouds_over_a_field.jpg) by Casimir Kromkowski ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)), shown above as published.

1. Choose **Open Folder** and pick a writable folder containing the photo. **Import** is for copying photos from a card or drive instead.
2. Select the photo in **Editor**. Under **Light**, raise **Shadows** until you can see detail beneath the trees. Focus the photo and press **Y** to compare in Split view. In newer source builds, you can also click **Before**, **After**, or **Split** directly above the photo.
3. Choose **Export → High quality** and pick a destination. You now have a separate JPEG to share; reopen the photo in Irodori to keep editing.

## What else can I do?

- **Work on part of a photo.** Brush on a mask or draw a gradient to adjust a subject without changing the whole frame. Shape color with curves, the color mixer and grading wheels.
- **Keep more than one look.** Save named **Versions** of a photo to compare later. To give a series a consistent look, copy just the adjustments you want or save a preset.
- **Work in SDR or HDR.** Open JPEG, PNG, TIFF and supported Sony ARW captures (tested on ZV-1 and ZV-1A). Export individual photos or a batch as SDR or gain-map HDR JPEG. [Sony RAW HDR preview](docs/hdr-processing.md) and [bracket merging](docs/merge-processing.md) are experimental; broader HDR formats are [planned](docs/features/hdr-file-support.md).

See the [photo guide](docs/using-irodori.md) for browsing, comparing, moving edits between devices and using the optional online Console.

## Contribute

[Report a bug or suggest a feature](https://github.com/VaclavKlima/Irodori/issues). To work on the editor, start with the [contributor guide](CONTRIBUTING.md) or go straight to [adding a camera, lens or image processor](src/main/processing/README.md).

Irodori’s original code and documentation are [Apache-2.0](LICENSE). Third-party software, models and photos keep their own terms; see [NOTICE](NOTICE) and the [licensing guide](docs/licensing.md).

Hero photograph by [Luca Bravo](https://unsplash.com/photos/mountain-at-golden-hour-aIeukKl3raU). [Artwork credits](assets/readme/README.md).
