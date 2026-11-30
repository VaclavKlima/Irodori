# Depth maps and background blur

**Recommendation, November 29, 2026.** Pursue an editable prototype. Two local
photographs produced usable background separation on both Bazzite Radeon
adapters. The enlarged comparisons also show lost feet and fragmented spokes.
Map inspection and an undoable correction brush belong in the first prototype.
Shipping automatic blur would require further photographic and pipeline checks.
This is the feasibility study for [issue #62](https://github.com/VaclavKlima/Irodori/issues/62).

## What the photographs show

| Photograph            | Result                                                                                                                                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two Andean flamingos  | Focusing on the nearer bird’s body preserves its plumage while the rock and water behind it soften. The map separates the overlapping bodies. At the rear bird’s feet, it assigns some toes the depth of the ground and the blur smears them. |
| Bicycle against trees | Focusing on the front tire keeps the rim distinct as the background softens. The hub crop shows broken or missing fine spokes in the map. Those gaps become visible in the photograph with blur applied.                                      |

The comparison boards show the original, the estimated depth and the result
at the same framing, with a matching detail crop below. The standalone 16-bit
grayscale PNGs preserve the model grid and linearly span its full output range.
White means nearer and black means farther within that photograph. Values have
no physical distance unit. The focus control can preserve detail the camera
recorded. Existing optical blur stays in the source.

Both unchanged originals were checked against the committed SHA-256 manifest
at revision `5449e096`. The test used the public-domain flamingo photograph by
Adrian Pingstone and the CC BY 2.0 bicycle photograph by Dhodges. The review
files include the source, photographer and license. [Fixture manifest](../../assets/tests/images/raster/wikimedia/object-selection/manifest.json)
· [Flamingo source](https://commons.wikimedia.org/wiki/File:Two_andeanflamingo_june2003_arp.jpg)
· [Bicycle source](https://commons.wikimedia.org/wiki/File:Bicycle_with_Mavic_CXP_14_wheels.jpg)
· [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/).

## What ran

Depth Anything V2 Small supplies relative depth from a single RGB photograph.
The Small code and weights permit redistribution under Apache-2.0 with the
applicable notices. The Base, Large and Giant weights carry a noncommercial
license. The experiment used the FP32 ONNX Community export at revision
`4472b7362082ad9968fee890ca0f1e5aca36b93d`, 99,060,839 bytes, SHA-256
`afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c`.
[Upstream model and licenses](https://github.com/DepthAnything/Depth-Anything-V2)
· [Pinned export and preprocessing settings](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d).

On Bazzite 45 with Mesa 26.3.1, bundled Node 24.20.0 and ONNX Runtime 1.31.1 refused the
unmodified graph under the app’s strict WebGPU policy because some operations
were assigned to CPU. With ONNXSlim 0.1.99, fixing the input shape before
constant folding produced two FP32 graphs that ran entirely on WebGPU. The
input was oriented, converted to sRGB and resized with bicubic sampling to a
518-pixel short edge, with the long edge rounded to a multiple of 14. RGB
channels used the pinned model’s mean and standard deviation.

```python
fixed = onnxslim.slim(onnx.load("model.onnx"), input_shapes=[f"pixel_values:1,3,{height},{width}"])
```

| Photograph | Model grid | SDR proof  | RX 7900 XTX inference | Radeon 610M inference |
| ---------- | ---------- | ---------- | --------------------- | --------------------- |
| Flamingos  | 700 × 518  | 1000 × 737 | 106 ms                | 1,615 ms              |
| Bicycle    | 518 × 700  | 734 × 1000 | 69 ms                 | 1,578 ms              |

These are single measured calls per photograph, after session creation.
Profiles contained only `WebGpuExecutionProvider` with CPU fallback disabled.
A separate flamingo run confirmed activity on PCI `0000:03:00.0` and
`0000:18:00.0` from the inference process’s own DRM engine counters.
Both devices produced identical Float32 maps for the two photographs. Against
a separately selected CPU reference running the original export, maximum
absolute differences were 0.000029 and 0.000037 respectively, rounded up.
This comparison checks the graph conversion. Photographic depth accuracy was
assessed visually.

The blur used a separate Dawn compute pass in linear light with 192 disk
samples and a maximum 24-pixel radius on the 1000-pixel proofs. It reduced
the weight of nearer samples when blurring a farther pixel to limit color
bleed. The 1st and 99th depth percentiles set the working range. Focus was
the median of a 7 × 7 patch on the nearer bird (58%, 40%) or the tire
(73%, 45%). The protected band extended 0.22 or 0.18 below that value. For
more distant pixels, the radius increased smoothly over the next 0.53 of
relative depth. A two-plane color test matched the input exactly at radii
of 0 and 12 pixels on each device. Both produced identical SDR photo results.
The two blur dispatches took 4.6–4.7 ms on the RX 7900 XTX and 16–20 ms on
the 610M from queue submission through readback, excluding setup. Within
the protected region, all 161,757 audited flamingo pixels and 177,474 bicycle
pixels matched the source exactly.

AMD’s MIT-licensed FidelityFX Depth of Field describes separate near/far
accumulation and occlusion handling using a scene depth buffer. It is a
candidate reference for more complex blur. A photograph supplies one visible
surface per pixel, so the color behind a foreground edge is unknown. Wide
foreground blur makes that limitation especially visible. [FidelityFX technique](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/depth-of-field/)
· [AMD license](https://gpuopen.com/fidelityfx-dof/).

## Proposed first editor workflow

1. Generate depth once on demand. **Show depth map** switches the photograph
   in place, preserving pan, zoom and the current edits. A near/far key makes
   the map readable. The view toggle stays outside edit history and export.
2. Click the subject to choose focus, widen the focus range if needed and
   adjust **Background blur**. Pixels nearer than the range also stay sharp.
   The cached map supports changing focus and amount without another inference.
   Adobe documents a comparable map, point focus and refinement workflow.
   [Lightroom Lens Blur](https://helpx.adobe.com/lightroom/web/edit-photos/apply-effects/apply-lens-blur.html).
3. Correct a missed part by sampling a nearby depth and brushing it onto the
   map. A feathered stroke can restore the depth of a toe or spoke. Store the
   generated base and corrections separately so each correction can be undone.
   Persist the accepted map, model/source identity and blur settings with
   the photo. Restart and frozen exports should reuse the accepted result.
   The existing selection pipeline already owns photo registration, immutable
   generated assets and editable brush proposals. Continuous depth needs its
   own precision and sampling contract. [Object selection](object-selection.md).

A depth-range mask could later turn the same corrected map into coverage by
selecting a near/far interval with soft boundaries. It fits the compound mask
and Paint/Erase owners. Select Background currently supplies semantic
foreground/background coverage. A continuous map also orders the rock, water
and both birds. Independent foreground blur and aperture shapes can be
evaluated separately. [Range masks](mask-ranges.md) · [Select Background](sky-background-selection.md).

## Adoption limits

The study covers two opaque SDR JPEGs at review size. A production decision
needs full-resolution evidence for hair, fur, fine gaps, glass, reflections
and bright defocused highlights, including before/after inspection at 100%.
Packaging needs a bounded strategy for arbitrary aspect ratios and exact
source registration through orientation, crop and lens corrections. Measure
peak RAM/VRAM and full-source cost, cancellation, stale-photo disposal and
explicit capability refusal/retry before enabling the effect.

For RAW/HDR, use a stable neutral proxy for inference, then apply the saved
depth to floating-point color in the appropriate linear rendition before
output encoding. Preserve over-range highlights and the relationship between
an authored HDR image and its independent SDR primary. Check preview, frozen
SDR/HDR output and restart against the same accepted map. Editor integration,
manual correction quality, HDR and other operating systems remain unverified.
