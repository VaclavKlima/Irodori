# Irodori README artwork

## Hero

The hero pairs Little Jizō with the **actual Irodori 0.3.2 Editor**, showing a sunset mountain with **Color → Grading** open. The wide composition fades the left edge and lower part of the window into charcoal. The phone composition moves the name above a closer crop of the photograph, histogram and color wheel. The palette below the name pairs the sunset tones with Irodori’s Sunflower yellow.

### Credits

- **Photograph:** [Mountain at golden hour](https://unsplash.com/photos/mountain-at-golden-hour-aIeukKl3raU) by Luca Bravo, under the [Unsplash License](https://unsplash.com/license). The [existing JPEG](../../tests/fixtures/photos/mountain-ridge.jpg) was opened without edits. The hero scales, crops and shades the Editor view for the composition. The photograph is not covered by the project’s Apache-2.0 license.
- **Mark and type:** the project’s [Original Little Jizō](../app/icons/README.md) and its bundled [Lato](../app/fonts/lato/OFL.txt) Regular and Bold.

### Refresh the artwork

1. Use the [desktop release](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.2) with a fresh, isolated profile and a folder containing only a copy of the credited photo. Open the photo in Editor at Fit in SDR, close Console and select **Color → Grading**. Capture the **1440 × 840 content area**, not the desktop. Check that the view contains no personal paths, accounts or unrelated photos. Keep this raw PNG outside Git.
2. With the project’s npm dependencies installed, run `node assets/readme/compose.mjs /path/to/editor.png` from the repository root. It overwrites only `hero.webp` and `hero-compact.webp` in this directory. The lettering is rendered from the bundled fonts and the WebPs do not inherit capture metadata.
3. Check both images on the GitHub-rendered README. At 600 CSS pixels and below, the `<picture>` should switch to the compact composition. Neither hero banner nor its source photograph is bundled into the application.

## Field Notes: Japan & Czechia

Photographs © Václav Klíma. The photographer approved these three images for Irodori’s README gallery and as downloadable JPEGs for readers to edit in the first-edit tutorial. This permission does not place the photographs under Apache-2.0 or grant a general reuse license.

| Practice JPEG                                                | Camera original | First edit |
| ------------------------------------------------------------ | --------------- | ---------- |
| [Dragon after dark](field-notes/dragon-after-dark.jpg)       | `DSC01994.ARW`  | Shadows    |
| [Clouds over the bay](field-notes/clouds-over-the-bay.jpg)   | `DSC01538.ARW`  | Highlights |
| [Wings on a fingertip](field-notes/wings-on-a-fingertip.jpg) | `DSC00333.ARW`  | Crop       |

The JPEGs retain the camera preview’s sRGB appearance and full 1616 × 1080 framing. Each was losslessly repacked without camera metadata or an embedded thumbnail. The source images, previews, thumbnails and metadata were reviewed for private information before inclusion; only the documentation derivatives are distributed. The RAW originals remain with the photographer. These are not test fixtures or application resources.

To rebuild both layouts from the three JPEGs and bundled Lato fonts, run `node assets/readme/field-notes/compose.mjs` from the repository root with the project’s npm dependencies installed. It writes only `gallery.webp` and `gallery-compact.webp` beside the samples. The wide layout is a three-photo strip; at 600 CSS pixels and below the dragon leads, with the other two photographs underneath. No camera files, network access or running editor are needed.

## Your photos, your folders

The [wide](library/folders.webp) and [compact](library/folders-compact.webp) layouts pair crops of **Settings → Folders** and **Statistics** from the same isolated [Irodori 0.3.7](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.7) session. The folder names are examples. The counts, sizes and format chart come from the app. No photographs appear in the artwork.

To recapture, use a fresh profile and temporary copies of the [Sony ARW](../../tests/fixtures/README.md) in **Alps** and the [five JPEG fixtures](../../tests/fixtures/photos/CREDITS.md) split between **Japan · 2025** (alpine lake, coastal dunes and quiet valley), **Studio** (mountain ridge) and **Wildlife** (forest light). Watch **Japan · 2025**, then rename its temporary parent to simulate a disconnected drive. Check that the folder is **Offline** and Statistics shows three offline photos out of six.

Capture both views at 2×, abbreviate the temporary path prefix and crop to the relevant controls. Keep the two panels side by side on wide screens. At 1023 CSS pixels and below, stack them and omit the size column so the controls stay legible beside GitHub’s repository sidebar. Use the bundled [Lato](../app/fonts/lato/OFL.txt) for captions. Keep only the finished, metadata-free WebPs here.

## Inside the Edit

The eight [feature spreads](inside-the-edit/README.md) pair Václav Klíma’s photographs with real Irodori controls. Their credits, capture notes and publication scope are separate from the Field Notes practice downloads.
