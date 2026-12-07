# Masked noise reduction

[Issue #106](https://github.com/VaclavKlima/Irodori/issues/106) is deferred after
the photographer's review of the night-city comparison.

Use a gentle global setting for the buildings, then raise noise reduction inside
a sky or river mask. The first delivery targets Bazzite and the Radeon RX 7900 XTX.
The existing denoiser is the candidate. Earlier work on the user's night-city
RAW found that it reduced fine color speckling while coarser mottling persisted.
The first milestone tests whether local control makes a useful difference on
that photograph. [Earlier photographic findings](denoising-method-review.md)

## 1. Check the photograph before building the controls

Use the pinned Sony ZV-1A ISO 3200 original, its hash and both saved edits in an
isolated profile. Start with the second edit, which used Luminance 38, Color 60
and Sharpening 5. Freeze the sky, river, lit windows and a skyline crossing on
the recorded 5482 × 2741 crop. Keep exposure, sharpening, crop, lens settings
and rendition identical between comparisons. Use an evidence checkout containing
both the implementation and the tracked RAW from its denoising evidence branch.
[RAW and saved edits](https://github.com/VaclavKlima/Irodori/tree/96b566bb29df36317bf25a27d50f5bf4194cd344/assets/tests/images/raw/sony-zv-1a/night-city)

First compare the already available global filter at the saved strengths and
at stronger color-only and combined settings, including the upper limit.
These renders show what a fully covered patch can achieve. Compare the same
100% crops side by side and review the whole photograph at Fit. Record fine
speckling and coarse blotches separately. Proceed to a small GPU mask test
only if there is visible cleanup worth applying locally. That test must also
preserve window edges and river reflections across a feathered boundary.
Inspect the skyline for color bleed, halos, seams or new bright points.
If either check fails, record the crops and the failing condition on #106. A
stronger filtering method has its own issue. [Global denoising #41](https://github.com/VaclavKlima/Irodori/issues/41)

### Night-city comparison on Bazzite, November 29, 2026

The isolated library replayed both saved edits from the pinned RAW. Starting
at the second edit, only the two global noise strengths varied. The production
preview worker at `5449e096` returned four lossless 5482 × 2741 direct SDR
proofs. Each used 1,276 GPU Detail tiles and 43 GPU proof strips on the
RX 7900 XTX (RADV, Mesa 26.3.1). The working-source hash matched across all
four renders. [Renderer revision](https://github.com/VaclavKlima/Irodori/commit/5449e0966348449dfe663cae2db46bee11aac72e)

| Luminance / Color | Sky, fine | Sky, 16 px | River, fine | River, 16 px |
| ----------------- | --------: | ---------: | ----------: | -----------: |
| 38 / 60 (saved)   |      6.83 |       4.49 |        4.75 |         2.86 |
| 38 / 80           |      4.88 |       4.55 |        3.77 |         2.87 |
| 69 / 80           |      4.66 |       4.84 |        3.05 |         3.00 |
| 100 / 100         |      3.92 |       5.01 |        2.48 |         3.07 |

The table measures RMS differences in R−G and B−G across horizontal and
vertical neighbors in 8-bit SDR code values. The 16 px columns apply the same
measure to neighboring 16 × 16 block means. These describe color variation in
this photograph, which includes real reflections. Each 384 × 256 native crop
uses the same top-left coordinates in the saved frame. The sky starts at
(2784, 180), the river at (2496, 1365), the lit windows at (168, 2145), and
the skyline at (3600, 675). All 16 PNG crops matched their full proof
byte for byte when decoded.

Color 80 at Luminance 38 reduced fine speckles in the sky and water. Broader
colored patches persisted even at 100 / 100, where the reflection and window
edges also looked softer. The self-contained local board includes all four Fit
views, the native crops, and a downloadable record of the settings, frame
hashes and measurements.

The photographer saw too little difference to justify using a mask. Work
stopped before the feathered-skyline trial and controls. Revisit local noise
reduction if a future comparison shows sky or river cleanup the photographer
wants to apply selectively. [Photographic evidence on #106](https://github.com/VaclavKlima/Irodori/issues/106#issuecomment-7256794806)

## 2. Define what the sliders mean

Add a **Noise reduction** group under **Masks → Adjustments**, with **Luminance
noise** and **Color noise**. Each root mask stores two integers from 0 to 100,
initially 0. Compound parts continue to supply coverage. One reset clears both
values in one Undo step.

Zero inherits the strength already in effect for that channel. A positive
amount uses that fraction of the headroom between the global value and 100.
For example, global Color 60 and local Color 50 give 80 inside the mask and
70 at half coverage over the global setting. Resolve enabled masks in the
existing bottom-to-top order. For each positive channel, interpolate from the
preceding strength toward that mask's target by its coverage. A color-only
mask therefore preserves the luminance strength underneath it. The edited path
filters once at the resulting strengths, independent of mask count.
[Existing mask behavior](local-adjustments.md)

## 3. Integrate the native filter and edit history

- Extend the shared GPU Detail filter to accept the two strengths per output
  pixel. Use the existing canonical coverage for brush, gradient, range and
  compound masks, including inversion and feathering. Read signed linear sRGB
  or Rec.2020 pixels from the full prepared image before sharpening and crop.
  Carry the existing four-pixel denoising halo across tile, mask and crop
  boundaries. Keep the existing global path for neutral local edits.
  [Detail processing and numerical tolerances](detail-processing.md)
- Preserve the exact native result at zero local coverage, including alpha.
  Use the matched global-only Detail result with all other edits applied to
  protect those pixels where sharpening or masked Texture samples neighbors.
  Test the boundary with both enabled. Fit, resizing and JPEG comparisons
  account for their sampling or compression footprint. Freeze the strengths,
  mask order, coverage, geometry and source identity for previews, proofs and
  exports. Render both members of authored SDR/HDR pairs in their own domains.
  Include the strength maps, halos and protected-pixel baseline in the existing
  RAM and GPU memory budgets.
- Extend the existing revision-checked mask update and `irodori_mutate_masks`.
  Migrate current settings, Undo/Redo snapshots and named Versions in the
  catalog and portable folder to neutral local strengths. Preserve old frozen
  jobs, duplicates, visibility and ordering. Reuse the standard adjustment
  rows. Show draft values while dragging and process once on commit. Check
  cancellation and stale revisions. A refusal or GPU failure must report its
  cause and retain the edit for an explicit GPU retry or reset.

## 4. Verify and deliver

Check zero coverage against the baseline pixel words, full coverage against
the same global strengths, and each channel alone. Cover overlapping and
reordered masks, tile and crop edges, sharpening and Texture, and signed HDR
pixels. Reuse the registered spatial Detail, mask service/MCP and preview/export
targets where affected. Add focused coverage for the new photographic case.
[Verification targets](../../scripts/verification-plan.ts)

On Bazzite, repeat the fixed city crops through the real Editor, restart the
app, and compare the frozen SDR/HDR proof and export for each rendition. Verify
the controls at 1100 × 700 with Console open. Record the adapter, settings,
results and any failure on #106. Publish after current-device acceptance and
link the remaining macOS and Windows checks for those devices.
