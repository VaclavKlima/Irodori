# Irodori README hero

The hero pairs Little Jizō with the **actual Irodori 0.3.2 Editor**, showing a sunset mountain with **Color → Grading** open. The wide composition fades the left edge and lower part of the window into charcoal. The phone composition moves the name above a closer crop of the photograph, histogram and color wheel. The palette below the name pairs the sunset tones with Irodori’s Sunflower yellow.

## Credits

- **Photograph:** [Mountain at golden hour](https://unsplash.com/photos/mountain-at-golden-hour-aIeukKl3raU) by Luca Bravo, under the [Unsplash License](https://unsplash.com/license). The [existing JPEG](../../tests/fixtures/photos/mountain-ridge.jpg) was opened without edits. The hero scales, crops and shades the Editor view for the composition. The photograph is not covered by the project’s Apache-2.0 license.
- **Mark and type:** the project’s [Original Little Jizō](../app/icons/README.md) and its bundled [Lato](../app/fonts/lato/OFL.txt) Regular and Bold.

## Refresh the artwork

1. Use the [desktop release](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.2) with a fresh, isolated profile and a folder containing only a copy of the credited photo. Open the photo in Editor at Fit in SDR, close Console and select **Color → Grading**. Capture the **1440 × 840 content area**, not the desktop. Check that the view contains no personal paths, accounts or unrelated photos. Keep this raw PNG outside Git.
2. With the project’s npm dependencies installed, run `node assets/readme/compose.mjs /path/to/editor.png` from the repository root. It overwrites only `hero.webp` and `hero-compact.webp` in this directory. The lettering is rendered from the bundled fonts and the WebPs do not inherit capture metadata.
3. Check both images on the GitHub-rendered README. At 600 CSS pixels and below, the `<picture>` should switch to the compact composition. Only the two finished banners are published; neither they nor the source photograph are bundled into the application.
