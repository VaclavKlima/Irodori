# Local adjustments

## Status

**Implemented for #56 with focused macOS acceptance, November 7, 2026.** The first delivery establishes multiple independent brush masks, real processing order and six local Light controls. The subsequent [linear/radial gradients](mask-gradients.md) are scoped to GitHub #84. Automatic subjects (#54), sky/background/object selection (#66), range masks (#67), and optional depth research (#65) remain separate. The subsequent [masked Color implementation](#masked-color--issue-64) extends this core for [GitHub #64](https://github.com/VaclavKlima/Irodori/issues/64). [Shared requirements](README.md#shared-implementation-requirements) apply.

The [November 8 object-selection extension](object-selection.md) enables SAM 2 point/box proposals on Mac, with immutable generated R8 bases underneath separate Paint/Erase corrections. Settings 14/catalog 24 preserve the delivered brush history while adding these references and shared GPU coverage. Bazzite verification is [TODO 69](README.md#task-69). The subsequent [Select Sky/Background extension](sky-background-selection.md) implements #86 through the same editable proposals; its brief retains quality and verification limits. General fine-edge matting and additional local operators remain separate. The [research record](object-selection-research.md) retains original measurements and known quality failures.

The subsequent [whole-mask edge implementation](mask-edges.md) adds settings
15/catalog 25 with neutral Feather and Expand/Contract modifiers. Focused Mac
integration checks pass; their exact scope is recorded in the edge brief,
separately from the earlier brush/selection passes below. Image-guided matting and
recovered fine hair/fur/feather coverage remain separate research.

## Masked creative color — issue #213

[Issue #213](https://github.com/VaclavKlima/Irodori/issues/213) extends the
selected root's **Adjustments**. **Color** now includes Vibrance (−100…+100,
zero neutral). **Color Mixer** uses the [eight global ranges](color-mixer.md)
with a dot and accessible description for modified ranges. **Color Grading**
uses the [three global wheels and numeric controls](color-grading.md), with
Blending and Balance under **Tone blending**. Each disclosure resets only
its own group in one history step. Range and tone selection do not edit the
photograph. A [Color range](mask-ranges.md) still selects canonical source
pixels; a mixer instead changes colors reaching this mask's mixer stage.

The shared `update` mask operation accepts partial `color` patches, e.g.
`{ vibrance: 12, colorMixer: { ranges: { blue: { luminance: -20 } } }, colorGrading: { tones: { highlights: { hue: 35, saturation: 8 } } } }`.
Only roots own these fields. Missing groups are neutral; partial patches
preserve other authored values, including hue at zero saturation. Settings
22/catalog 34 migrate all earlier supported histories and named versions,
preserving v21 upscaling. Portable folder migration backs up the old database
before the transaction. Older builds cannot edit upgraded folders.

After global adjustments, each enabled root runs Texture → relative balance →
Light → Saturation/Vibrance → Mixer → Grading → one coverage blend. The GPU
point and ordered Texture paths use the same compensated creative operator,
in linear sRGB or Rec.2020 as appropriate. The existing descriptor stores
Vibrance and an offset to a 416-byte packet only allocated for active mixing
or grading. Neutral groups skip this arithmetic and retain the intensity path.
No new plane or RAW decode is required. Native HDR clipping uses `MASKCPU5`
for local roots (six doubles for Light, nine for balance, then the common
52-double color packet), with the existing GPU coverage and exact classifier.
Rebuild the native host. Unmasked `MASKCPU3` and the existing clipping limits
for Texture and curves are unchanged.

[Other-device verification](https://github.com/VaclavKlima/Irodori/issues/214)
is separate from Bazzite delivery.

### Local verification — December 12, 2026

Bazzite 45, Wayland, Electron 44.12.1, Node 24.23.0, RX 7900 XTX
(Dawn RADV Navi31, Mesa 26.3.1; ANGLE Vulkan Navi31). Focused verification
and exact reruns reconcile **82 selected passes plus 1,155 other fast passes**,
no unresolved failures, **one skipped**. Latest passing case times sum to
222.25 s, not one wall-clock run. Build, types, lint and formatting passed.
The final foreground `mask-color-ui`, `sunflower-fidelity`, `portable-edits`
invocation was incomplete (1,179 passed, one skipped, 117.51 s, exit 2):
the display reported no HDR headroom. It exceeded the routine budget; tests
were not shortened. Physical HDR, a live signed-in Console, sustained
performance and other platforms were not verified.

- `mask-color`, `masks-model`, `masks-service`, `masks-mcp`, `presets-mcp`,
  `catalog-migration` and `portable-edits`: partial patches, atomic rejection,
  duplication, history, named versions, restart, v32/v33 catalog upgrades and
  portable migration. Updated stale preset expectations and supplied the
  managed request ID to schema validation.
- `mask-color-gpu`, `masks-webgl`, `creative-color-gpu`, `creative-color-webgl`
  and `native-hdr-mask-controller`: independent signed/HDR references, including
  Vibrance alone and half-strength combined edits, at the existing tolerance.
  The local shader checks exercise 1,752 sRGB inputs per frontend and 1,635
  Rec.2020 inputs per authored/scene WGSL path. The native rerun used the
  actual built helper path and arithmetic digest.
- `masks-rendering`, `masked-texture-production-gpu` and `masks-hdr-ui`:
  frozen proof/export, prepared Texture, compound edits through restart,
  actual cropped Sony ZV-1 RAW, forest JPEG and synthetic HDR/merge inputs.
  The service test now registers an isolated photo folder; native Wayland
  capture waits for presented geometry in foreground. Before, Undo and
  outside-coverage checks retain their original bounds.
- `creative-color-ui`, `mask-color-ui` and `sunflower-fidelity`: independent
  resets, keyboard cancellation, modified swatches and restart. At 1100 × 700
  with Console open, the entire mask wheel and both swatch rows can each be
  brought into view with one or two masks without moving the outer workspace.
  Native captures were inspected after fixing the initially cut-off wheel.

## Masked Texture — issue #80

**Masks → Adjustments → Texture** adds one optional
integer root amount from **−100 to +100**, default **0**, with an independent
reset and the shared draft/commit/cancel, photo-wide Undo/Redo, restart and
UI/API/MCP owners. Coverage operands do not receive a second Texture operator.
Settings **20** / catalog **30** add neutral amounts to current settings and all
history snapshots without changing previous edits, history cursors or timestamps.

The common isolated GPU stage uses the frozen signed native-crop-grid method.
After global Detail/crop and point edits, roots run bottom-to-top as **Texture →
Balance → Light → Saturation/Vibrance → Mixer → Grading → one coverage blend**. Each spatial root sees the
complete preceding result. Zero amount bypasses spatial work; zoom does not
change its scale. Existing mask coverage, signed sRGB/Rec.2020, alpha, original
source taps, strict resource admission and explicit GPU failure are preserved.
There is no new CPU pixel backend or automatic lower-resolution fallback.

Native SDR/HDR exports retain the independent authored HDR/SDR pair. Browser HDR
and its interactive histogram consume explicit prepared prefixes. Raster WebGL2
keeps its original source and applies a private Float32 candidate/union overlay
after the unchanged legacy pass. Native pixels outside the Texture union and at
alpha zero retain exact legacy output. Fit retains legacy presentation outside
the affected sampler footprint; filtering can include neighboring Texture
pixels. Encoded proof bitmaps do not replace the original source.
Transient crop framing omits Texture while preserving Light/Color and explains
that its preview resumes on Apply. Exact HDR service statistics/pixel queries and
native clipping with active Texture explicitly refuse under the existing
point-only exact protocol; normal preview/output remain available.

The [feature brief](masked-texture.md) and [ordered integration](masked-texture-integration.md)
retain frozen photo feedback, earlier failures and the current implementation
limits. [Reconciled background acceptance](masked-texture.md#full-application-integration--2026-11-15)
covers 1,169 distinct cases on RX 7900 XTX. Eleven additional native producer/HDR
cases pass on integrated Radeon; browser iGPU execution remains unverified.
Two required native foreground visual cases await
explicit approval and execution; physical HDR, universal photographic quality
and other-device acceptance are not established.
[#122](https://github.com/VaclavKlima/Irodori/issues/122) owns macOS/Windows
consumer qualification after an identified shared-source commit is published.

## Masked Clarity — issue #81

Clarity is **deferred by the user and is no longer a priority**. The first
[fixed Clarity study](masked-clarity.md) stopped after its independent
six-level, bands-3/4 candidate failed the required period-16 contrast response.
The candidate is archived under `scripts/research/masked-clarity/`, using the
existing common Dawn owner and shared helpers; production Texture is restored
to its accepted pre-study implementation. The frozen method, oracle and
source-only photographic selections are retained unchanged. No Clarity GPU/photo execution or UI/API/MCP enablement
has occurred, and no further study is selected. Resume only for a specific
photographic need that demonstrates value beyond existing Texture and masked
Contrast, with explicit user reselection and a separately versioned method.
Preserve v1 and its gates unchanged; Texture's accepted policy remains unchanged.

## Masked Color — issue #64

Each mask has a separate Color group below Light in **Masks → Adjustments**.
Color starts collapsed and retains its disclosure choice while the workspace is
mounted. Local Temperature, Tint and Saturation use integer relative units from
−100 to +100, with zero neutral. Positive Temperature warms; positive Tint adds
magenta. Temperature is not Kelvin, an illuminant measurement or a replacement
for camera-aware global white balance. Reset mask Color resets all three values
in one photo-wide history action; Light and coverage remain independently owned.

The common GLSL/WGSL point stage applies **relative balance → local Light → local
Saturation → one coverage blend**, in the existing bottom-to-top mask order after
global point edits and before tone mapping/output conversion. Each neutral
operator bypasses exactly, including the authored Light substage's nonnegative
domain conversion. Color-only masks therefore retain signed working channels.
Saturation reuses the existing CIE Lab/D65 operator with Vibrance zero, preserving
its hue/luminance semantics. Balance can change colored-pixel luminance.

Relative balance is frozen as `relative-d65-bradford-half-mired-ucs-lab-v1`.
For Temperature `t`, the internal locus coordinate is
`K = 1e6 / (1e6 / 6500 + 0.5 * t)`. In CIE 1960 uv, the target is
`uv(D65) + locusUv(K) - locusUv(6500) - whiteBalanceNormal(K) * tint * 0.0001`.
The normal is the existing Kang-2002 locus normal toward green; subtraction makes
positive Tint magenta. Anchoring the relative locus displacement to actual D65
avoids a neutral daylight/black-body offset. A bounded CPU coefficient operation
prepares linear Bradford D65-to-target matrices in linear sRGB and Rec.2020;
all image samples execute through the existing GPU owners. This creative relative
transform does not infer the photographed illuminant or alter camera gains.

RAW and merge sources apply the operators in scene-linear Rec.2020. Raster
sources use their authored linear sRGB domain. Authored HDR and its independent
SDR primary apply the same frozen mask settings in their respective primaries,
retaining each rendition's white normalization and existing output handling.
Balance adds no clipping, gamut mapping or alpha change. Local gestures reuse the
prepared source rather than decoding RAW again. Pixel identities include Color
and its operator version, while prepared coverage remains independent of Color.
GPU/resource/nonfinite failures remain explicit and never restart equivalent CPU
pixel processing. Mask-aware histograms include Color; the
[masked-clipping implementation and acceptance record](masked-clipping.md) tracks
whole-photo overlays for #93. Full HDR statistics retain their separate
availability limits.

Settings 16/catalog 26 add neutral `color: { temperature, tint, saturation }` to
all existing masks in current settings and every history snapshot, preserving
settings-15 Feather/Expand values, IDs, immutable assets, revisions, cursors,
branches and timestamps. Typed UI/API/MCP mutations accept partial Color groups;
duplication and object refinement retain Color. Accepted older preset and frozen
application settings remain readable. Global presets and copy/paste preserve the
destination masks rather than transferring spatial masks between photographs.

The user selected a stationary warm-colored pot beside foliage instead of a
handheld human-skin capture, to avoid holding a hand in place during remote
operation. Existing anonymous skin and the bird/water/reflected-leg fixtures
qualify their own photographic cases separately. The attempted new pot capture
returned no original and remains uncertain; no automatic shutter retry was made,
and camera settings were restored. The first plant-only private-room frame stays
outside Git and acceptance. Both combined-scene cases were carried forward to
[combined-scene photographic follow-up #96](https://github.com/VaclavKlima/Irodori/issues/96).

Focused Bazzite acceptance reconciles **1059 distinct passing cases** (991 Node,
36 service, 17 Electron and 15 RAW/GPU) across the selected targets and exact
corrective reruns. The [bounded summary](../../artifacts/mask-color/2026-11-10-acceptance/summary.md)
and [details](../../artifacts/mask-color/2026-11-10-acceptance/details.md) preserve
original failed receipts, current passing cases and reuse provenance; this is not
one comprehensive checkpoint or performance benchmark. Selected latest case
runtimes total 187.825 s, which is not a single-run workflow time.

The RX 7900 XTX / Navi31 passes WGSL/GLSL references, overflow/histogram recovery,
manual/MCP edits, migration/history/restart, real source frozen output, native
keyboard and 1100 × 700 Console-open layout. The common GPU tests use 50
independent Decimal80 coefficient matrices and 351 pipeline reference vectors,
retaining existing tolerances. Fit and native bird/skin comparisons show no new
ringing or color halos in those bounded authored-SDR examples. Manual masks have
a protection margin and do not qualify automatic selection or physical alpha.

Four focused WGSL/reference/export cases also pass on Radeon 610M / RADV
RAPHAEL_MENDOCINO, Mesa 26.2.6. Actual adapter receipts identify the executing
hardware; both attempted Mesa GL selectors still produced a Navi31 WebGL
context. The Mac qualification is recorded below. Integrated Radeon WebGL,
Windows, live signed-in Console and physical true-HDR appearance/luminance remain unverified, with
[other-device follow-up #95](https://github.com/VaclavKlima/Irodori/issues/95).

The renderer integration checks exposed implicit low-precision photograph
samplers in the GLSL presenter. Photograph and Before samplers now explicitly
request high precision, including the comparison shader's replacement anchor.
The [ESSL 3.00 specification](https://registry.khronos.org/OpenGL/specs/es/3.0/GLSL_ES_Specification_3.00.pdf)
sections 4.5.4 and 8 define the default sampler precision and texture return
precision. Correct Float32 input/coefficient uploads were recorded before the
fix; all four original overflow/histogram cases pass without changing their
assertions or numeric gates. Existing ACES and global color algorithms are
unchanged. Diagnostic text identifies Local adjustment failures so Color errors
are not incorrectly attributed only to Light.

The recorded checks qualify the bounded current-device implementation. The
November 29 Bazzite results below cover the two combined-scene photographs for
[#96](https://github.com/VaclavKlima/Irodori/issues/96). Other-device
verification is tracked on [#95](https://github.com/VaclavKlima/Irodori/issues/95).

Camera captures and downloaded fixtures undergo full image/embedded-preview/metadata
review and retain original bytes, hashes and permission/credit notices. Fixture
intake alone does not establish a photographic quality pass or true HDR visual
acceptance. Texture is tracked by the subsequent [#80 application integration](#masked-texture--issue-80) and creative color by [#213](#masked-creative-color--issue-213); Clarity and broader masked-clipping qualification remain separately scoped.

### macOS masked Color qualification — November 16, 2026

[#95](https://github.com/VaclavKlima/Irodori/issues/95) records the available-device
slice based on published main `7f06e7a9520415b1ddb3eaac4db7f8e43891a971`:
macOS 26.7 (25G229), Apple M4 Pro, 24 GiB unified memory, bundled Node 24.20.0,
Electron 44.3.0 and Playwright 1.63.0. The checksummed native mask host and accepted
C++ codec match the earlier Mac acceptance. Color processing and its gates are
unchanged; only bounded UI qualification assertions were added.

**64 distinct selected feature/regression cases and 1,061 other cheap checks
pass**, with no unresolved Mac failure. Thirty-four Linux-only native RAW cases
remain unavailable. The reconciled record retains each original failed/incomplete
invocation and exact recovery; it is not a comprehensive checkpoint.

Audited unchanged model, geometry, shared service/MCP, catalog migration, frozen
SDR/HDR rendering and mask/histogram receipts supply 52 selected passes. The new
Color GPU reference, two photographic cases, three UI cases and six browser
GLSL/histogram cases supply the other 12. Source/test/helper, original fixture and
native executable hashes are retained in the local reuse audit.

The [first focused selection](../../artifacts/verification/2026-11-16T19-34-56.766Z-check-jjmnPD/summary.md)
passes 1,076 cases but fails the new test's assumption that Tint is initially
visible without using the compact detail scroller (67.67 s). Existing Color UI
and all six browser cases pass. The test now reveals each Color field/reset,
requires full control visibility and verifies pinned Create mask/Adjustments and
unchanged outer-inspector scroll. Its exact foreground recovery passes one case
in 4.27 s; no production layout or assertion gate was changed. The
[missing GPU/photographic selection](../../artifacts/verification/2026-11-16T19-38-21.397Z-check-GzjQwk/summary.md)
passes 1,071 cases, zero failures, 34 unavailable, 79.85 s, original exit 2. Its
skin case takes 27.41 s; the routine duration warning is retained and reviewed.

Dawn witnesses Apple M4 Pro/Metal and the browser witnesses ANGLE Metal on Apple
M4 Pro. Independent signed/HDR balance → Light → saturation/single-blend references,
exact neutral/disabled/zero-coverage bypass, alpha, overflow refusal and stale
histogram recovery retain their existing bounds. Real authored-SDR skin and
flamingo/water/reflection proofs preserve unmasked pixels and frozen output gates.
All 13 Fit/native photographic outputs were reviewed without obvious new ringing
or bright halos. The reflection's authored rectangle visibly reaches a short
standing-leg section above the waterline; this is manual coverage placement, not
finished matting or a pixel-operator spill claim. Combined-scene acceptance remains
[#96](https://github.com/VaclavKlima/Irodori/issues/96).

The added native 1100 × 700 Console-open case uses the existing synthetic ISO
gain-map chart. Actual Built-in Retina Display capability reports 1800 × 1169
logical pixels/DPR 2 and 14.6438296704× headroom (3.872220993 stops). The nonfallback
Apple/Metal canvas is `rgba16float`, Display-P3, extended tone mapping. Brushed
Color 17/−7/−18, primary Command Undo/Redo, exact neutral reset and restart retain
current HDR frames. The final attachment records revision 9, target generation 2,
matching request/completion serials 1/1 and identical requested/presented source.
The capture confirms the intended detail scroller and pinned controls with Console
open; it does not show all three Color fields simultaneously. No capability probe
or OS display setting was altered. Synthetic HDR and SDR captures do not establish
photographic HDR quality, physical luminance/calibration or model HDR vision.

Local bounded evidence:
`artifacts/mask-color/2026-11-16-macos-qualification/{summary.md,details.md,result.json,reuse-audit.json,environment.json,visual-review.json,photographic-review.json,hdr-presentation.json}`.
Verified default-branch delivery of the qualification test and this brief is
recorded in [#95](https://github.com/VaclavKlima/Irodori/issues/95), which stays open
for Windows x64 and actual integrated Radeon browser qualification. No new
photograph, benchmark or comprehensive checkpoint was needed.

### Stationary pot and foliage on Bazzite — November 29, 2026

The authored SDR fixture shows a green leaf hanging over a terracotta rim beside
red petals. Two independently fixed masks use 3 px Feather and zero Expand.
The pot receives Temperature +20 and Tint +3. The foliage receives Saturation
−25. Global white balance stays As Shot in all five states. The input and mask
hashes, privacy review and attribution are in the [photographic fixture](../../assets/tests/images/raster/wikimedia/pelargonium/README.md).

On the RX 7900 XTX (RADV Navi31, Mesa 26.3.1), the pot's mean red-minus-blue
value rose by 6.35 levels in its interior and 4.61 near the rim. The foliage's
mean RGB channel spread fell by 13.63 and 18.63 levels at the corresponding leaf
patches. Each 7 × 7 protected patch, including both red petal samples, had a
maximum per-channel difference of 0. Full-frame proof and decoded JPEG export
also differed by 0 for baseline, each single mask, both masks and reset. Reset
reproduced the baseline proof and export pixels exactly.

At Fit the pot is subtly warmer and the leaves are less saturated. At native
size the leaf's existing highlight and its shadow on the rim retain their shape.
The unscaled 512 × 512 crop at (240, 1055) showed no new color spill or halo.
Run `npm run verify -- --target mask-color-photographic` to regenerate the Fit
views, crops and measurements. All three photographic cases and 1,136 fast
checks passed in 129.69 s on the initial pot run.

### Anonymous skin and tea leaves on Bazzite — November 29, 2026

Three green tea leaves and a stalk rest directly on an open hand in Arne
Hückelheim's 3888 × 2592 authored SDR JPEG. The regression warms the skin
(Temperature +20, Tint +3) and desaturates the held foliage (Saturation −25).
Both masks use 3 px Feather and zero Expand. Global white balance stays As Shot.
[Source, license and fixed masks](../../assets/tests/images/raster/wikimedia/tea-leaves/README.md).

On the RX 7900 XTX (RADV Navi31, Mesa 26.3.1), the mean red-minus-blue value
increased by **5.14** levels in the palm and **6.80** in the finger beside the
leaf. The mean RGB channel spread fell by **19.59** levels in the leaf interior
and **14.49** near its edge. Each patch is 7 × 7 native pixels. Editing either
subject changed the other subject's protected patches by **0** per channel. The
combined edit matched each single edit in its subject's patches, and two
background patches retained their baseline pixels.

At Fit the hand looked slightly warmer and the held leaves less saturated. In
the native 512 × 512 crop starting at (1370, 1090), the original grain, soft
leaf edges and shadow in the finger crease remained visible. No new halo or
color spill was visible. Across the full frame, proof and decoded quality-100
SDR JPEG matched exactly for baseline, skin only, foliage only, both and reset.
Reset also reproduced baseline pixels exactly in each output.

The `mask-color-photographic` target passed all four photographic cases and
1,136 fast checks in 146.83 s, including 14.92 s for the hand. Both combined-scene
regressions passed in that run. This completes the Bazzite photographic scope
of [#96](https://github.com/VaclavKlima/Irodori/issues/96).

## Goal

Apply local light and color corrections nondestructively, using the same HDR-compatible operators and history as global edits.

## User workflow

Open **Masks → Create mask → Brush** for an empty mask, or choose **Select object…** for an explicit object-selection proposal. Brush creation opens **Coverage** with Paint active; accepting an object proposal opens **Adjustments**. Select a named row to edit that mask. Use the row's **⋯** menu to rename, duplicate, invert, move up/down or delete, and use its visibility toggle to enable or disable it. Dragging also reorders masks. The **top mask applies last**: overlapping tonal changes may change appearance when reordered. New masks begin empty, enabled and neutral, at the top of the list. A duplicate has an independent identity and initially shares immutable geometry with its source.

Each completed stroke, parameter gesture, reorder or management action is one photo-wide Undo step. Coverage visibility, selected mask, detail tab and brush preferences belong to workspace recovery rather than photo history. Older mask-workspace checkpoints retain their stored selection and brush preferences and default the new detail tab to Adjustments. Cancel unfinished strokes/reorders on Escape, lost capture, application blur, source revision changes, photo navigation or tool switching. Flush valid numeric drafts before mask navigation. Preserve middle-button panning and keep crop/picker/brush tools mutually exclusive.

## Controls

Use one **Create mask** command menu rather than adding a header button for every mask type. The renderer-owned tool registry offers Brush, Select object, Linear gradient, Radial gradient, Color range and Luminance range; future automatic selections join the same menu. Unimplemented tools are hidden. Temporarily blocked tools retain a readable reason.

The mask list shows each name, type/status, visibility toggle, drag handle and **⋯** menu. Names use 12px text and metadata 11px; long names retain accessible full text. The list is bounded to two visible rows at content heights of 760px or less and four above that, with its own scrolling. Header controls and detail tabs remain visible while the selected-mask details scroll independently. **Show overlay** is available above both tabs.

**Coverage** contains the selected mask's object-refinement action and Paint/Erase tools. Brush size and feather appear while Paint or Erase is active and remain fixed for a stroke; pressure/flow accumulation is deferred. Object guides, processing, errors and proposals remain inside Coverage until explicit Use mask or Cancel selection. **Adjustments** groups controls into Light, Color, Color Mixer, Color Grading and Texture disclosures. Hidden tab/disclosure bodies remain mounted. Numeric adjustments use `AdjustmentInput`.

**Coverage → Mask edges** shapes the completed selected coverage, including
Paint/Erase and inversion. Feather is 0–64 canonical native pixels in 0.5-pixel
steps; Expand/Contract is −16…+16 integer pixels, with positive values growing
the visible selected area even when inverted. Reset restores both values to zero
in one history step. These modifiers preserve source base/stroke content while
reshaping its combined result. Exact coverage prepares on commit; edge-enabled
brush gestures retain cursor/path feedback until stroke completion. The
[edge contract](mask-edges.md) defines loading, errors, units and ownership.

Creation and per-mask actions share the photo menu's reusable command-menu behavior: keyboard navigation/typeahead, window-bounded placement, Escape/focus restoration and outside dismissal. Actions retain their invoked photo/mask targets and revalidate before execution. Keyboard brush control belongs to the focused photograph, leaving forms, photo navigation and Console shortcuts independent. The minimum 1100 × 700 Console-open layout must keep every editing group reachable.

## Processing approach

Store brush polylines in normalized, oriented, uncorrected native source coordinates. Radius is relative to the canonical short edge. Use the existing crop affine and RAW green-channel distortion mapping, including lens crop and decoder flip, to pull each displayed/output pixel into that grid. Lateral chromatic correction does not create separate mask geometry for RGB. Raster/HDR-JPEG use the once-oriented decoded grid; merges use their immutable published master grid. Geometry metadata is path-free and prepared with the working image, rather than inferred from provisional catalog dimensions.

Evaluate fixed-radius polyline distance with smoothstep feathering, independently of event rate and zoom. Paint combines coverage with `max`; Erase multiplies existing coverage by `1 - strokeCoverage`. Apply inversion after the complete stroke sequence. Preserve zero and full coverage exactly. GPU geometry candidate indexing bounds work to relevant image regions; TypeScript owns validation, indexing and orchestration rather than per-pixel processing.

Evaluate enabled masks bottom-to-top, after the existing global point adjustments and before output/display conversion. Each mask reads the complete previous native-grid result and applies optional Texture, relative balance, six Light operators and [local creative color](#masked-creative-color--issue-213), in that order, then blends `previous + coverage * (local - previous)` once. Texture 0 bypasses spatial work and preserves the existing point path. Do not repeat global white balance, curves or creative color. Retain existing scene-linear Rec.2020 versus authored-image semantics and alpha. Apply the same frozen geometry/order independently to authored HDR and its SDR primary. A geometry or local-control edit must not decode RAW again.

Use shared GPU numeric modules in the existing GLSL/WGSL frontends and native point renderer on both platforms. Include geometry/index buffers in admission, retain cancellation and explicit GPU retry, and never restart equivalent CPU image work on failure. Analysis that cannot include active local edits reports an explicit unavailable reason rather than pre-mask values.

Active Mask edges use one common native Dawn preparation stage after base,
ordered brush and inversion composition. Existing consumers sample its prepared
native R8 coverage without repeating those operations. Zero/zero bypasses that
stage. Canonical full-source borders replicate independently of crop and screen
view, and preparation retains strip halos. Derived coverage is disposable,
revision/source validated and excluded from durable mask content.

## API/MCP implications

Expose capabilities, current masks and typed atomic create/update/duplicate/delete/reorder/stroke operations through the existing photo service. Every mutation identifies a photo, expected photo revision and mask IDs. UI and MCP use the same service; geometry never exposes file paths or shader code. Limits are policy defaults: 32 masks, 4096 points per stroke, 65536 active points per photo, 256 KiB per mutation and 32 MiB retained geometry per photo, additionally bounded by managed image budgets. Refuse excessive work before publishing a changed history.

## Assistant Paint/Erase contracts — issue #107

Standalone and managed Console MCP discovery share the brush schema and limits
with runtime validation. `irodori_mutate_masks` retains its existing
`{photoId, expectedRevision, maskMutation:{operations:[...]}}` envelope; managed
calls also require the current `requestId`. A brush operation uses
`{kind:"stroke", id, componentId?, strokeTarget?, stroke}`. IDs are lowercase
UUIDs from the confirmed mask tree. Omitted `componentId` addresses the root;
`strokeTarget` defaults to `result` (after operands, before inversion/edges),
while `primary` addresses corrections before operands. Generated bases remain
independent from both correction chains.

Every stroke requires `mode` (`add` for Paint, `subtract` for Erase), `radius`
(greater than 0 through 0.5 of the canonical source's shorter dimension, positive
in Float32), `feather` (0–1), and 1–4096 points with finite normalized x/y (0–1).
Unknown fields, unsupported targets and oversized mutations are rejected; the
existing live/retained content limits remain unchanged.

First read the confirmed revision and IDs with `irodori_get_edits`. Map normalized
current cropped-output positions with
`irodori_get_mask_context({photoId,expectedRevision,points:[{x,y}]})`. For ordinary
points, the response includes `brushExamples.paint` and `brushExamples.erase`
using its first actual mapped canonical point. Put either stroke in a brush
operation and choose a suitable radius/feather. Never use preview pixels directly
as canonical coordinates. No templates are returned without points or with
`allowOutsidePhoto:true`, whose extended gradient coordinates are unsuitable for
ordinary strokes. Mapping follows current crop/rotation, lens and decoder flip.

Brush validation failures name the zero-based operation and exact field, such as
`maskMutation.operations[1].stroke.feather`, explain the required value, and
include a minimal operation template plus instructions to replace its illustrative
ID/point with confirmed IDs and mapped points. Missing or foreign mask/component
IDs receive the same diagnostics. Invalid batches publish no partial settings,
immutable content or history. Stale revisions still require refreshing confirmed
settings; accepted batches remain one photo-wide Undo step with restart support.
On-demand `mask-brush` guidance provides the mapping/read/paint/erase sequence.

Focused Bazzite/Linux x64 acceptance on November 13, 2026 reconciles 1,085 distinct
passing cases from `masks-model`, `mask-compound-model`, `generated-mask-bases`,
`mask-geometry`, `masks-service`, `masks-mcp`, `agent-policy`, `agent-guidance` and
`agent-guidance-mcp`, including the runner's cheap prerequisites. The selected run
took 58.11 s; one new managed fixture initially violated its frozen revision after
seeding a generated base. Starting a fresh request after that external publication
fixes the setup; the exact case passes in 1.54 s. Original failures and the
interrupted sandbox attempt remain retained. Source/test type checking, lint,
formatting and the application build pass.

The actual standalone and managed stdio MCP transports use isolated synthetic
fixtures, including persisted generated bases and component corrections. This
qualifies transport, validation and history, not new inference, pixel processing,
photographic taste, signed-in model behavior or physical HDR. Existing rendering
evidence is reused because algorithms and source mapping are unchanged. Evidence:
[`issue-107-20261113-acceptance/summary.md`](../../artifacts/verification/issue-107-20261113-acceptance/summary.md).
macOS/Windows verification remains in
[#114](https://github.com/VaclavKlima/Irodori/issues/114); default-branch delivery
remains owned by [#107](https://github.com/VaclavKlima/Irodori/issues/107).

## Persistence

Settings 13/catalog 23 add a top-first `maskStack` of lightweight descriptors. Immutable content-addressed stroke chunks live in SQLite, outside preview caches; commit new content and history atomically. Duplicates share geometry until further editing. Initially retain content append-only within the declared budget, protecting current/undo/redo and accepted jobs without unsafe eager cleanup.

Settings 14/catalog 24 subsequently add generated bases, and settings 15/catalog
25 add `edge: { featherPx, shiftPx }` with neutral defaults to every existing mask
and historical snapshot. Preserve mask IDs, immutable content, history branches,
revisions, cursors and timestamps. The edge implementation and focused Mac
acceptance are tracked in the [edge brief](mask-edges.md).

Migrate all legacy current/history settings to empty mask stacks while retaining existing curves, revisions, cursors, branches and timestamps. Handle independent preset definitions and legacy frozen job formats explicitly. Cross-photo mask copy/preset inclusion is deferred; applying global presets or Copy/Paste preserves destination masks. Pixel identities include effective geometry, enabled/invert state, parameters, order and algorithm versions; names and workspace selection do not affect pixels.

## Dependencies

Requires [HDR processing](hdr-processing.md), coordinate contracts, and implemented global operators including [vibrance/saturation](vibrance-saturation.md) for local color intensity. [Tone mapping](tone-mapping.md) follows the local stage. Future geometry changes must preserve mask placement; automatic masking is separate.

## Failure handling

Bound stroke count and tile memory; report complexity limits before accepting an unrenderable edit. Cancel interrupted gestures without orphaning durable mask data. Missing historical mask content is an explicit render error. Resolve concurrent edits through expected revisions, not silent mask replacement.

## Acceptance criteria

- Zero coverage and neutral local settings preserve baseline output; full coverage equals the corresponding global operator at the defined stage.
- Synthetic brush/gradient references verify feather falloff, inversion, add/subtract, overlap, and tile seams within fixed tolerances.
- Masks remain registered after zoom, pan, orientation, lens toggles, and merge crop; test edges at Fit and 100%.
- Multiple masks, Undo/Redo, redo branching, restart, migration, deletion, cancellation, and missing-content recovery retain valid durable references.
- Keyboard-only creation/refinement and UI/MCP equivalence pass; enforce memory bounds and measure interaction latency separately for complex masks.

## References

- [Geometry conventions](../raw-processing.md), [preview geometry](../../src/renderer/src/preview/geometry.ts), and [input design](../input-design.md).
- [HDR processing and allocation policy](hdr-processing.md).

## Focused acceptance — November 7, 2026

Local scope: macOS arm64 on Apple M4 Pro, host Node 24.8.0, the accepted bundled
processing workers, isolated libraries and the shared hidden launcher. The
foreground case alone used a visible temporary application window. This is
feature acceptance rather than a comprehensive platform/performance checkpoint.

The affected selection and corrective runs retain **989 distinct passing cases**,
including **24 masking-specific cases**. Another 36 platform-specific RAW/native
controller cases were skipped. Passed evidence is reused; original failed runs
remain failed in their own receipts.

| Evidence                                                                                                                                                                                                               | Result and limits                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Affected selection](../../artifacts/verification/2026-11-07T21-00-51.623Z-check-VtqZHv/summary.md)                                                                                                                    | 979 passes in 75.06 s; model, source coordinates, immutable storage, migration, workspace recovery and actual MCP transport pass. Two UI failures were subsequently corrected, as below. This original receipt is not a complete pass.                                                                                                                         |
| [Mask management](../../artifacts/verification/2026-11-07T21-04-29.728Z-check-Voxw2a/summary.md) and [exact drag/history/restart rerun](../../artifacts/verification/2026-11-07T21-10-27.501Z-check-LTAs0u/summary.md) | Both UI cases pass in their final applicable runs. Pointer-captured reordering uses frozen row centers, previews without history and commits once on release; keyboard strokes, cancellation, independent masks, Undo/Redo and restart pass.                                                                                                                   |
| [Native GPU and real sources](../../artifacts/verification/2026-11-07T21-11-11.315Z-check-3PYJ6Y/summary.md)                                                                                                           | Seven passes in 18.47 s: independent signed/HDR coverage and six-Light references, strip offsets, numerical overflow refusal, actual Sony RAW presentation, real RAW/raster/authored-HDR/v4-merge proof/export agreement and Before/history restoration.                                                                                                       |
| [Native input/minimum layout](../../artifacts/verification/2026-11-07T21-13-33.940Z-check-i5VnKE/summary.md)                                                                                                           | One pass in 3.31 s with 1100 × 700 content and Console open. Electron native keyboard/pointer routing, focus, capture cleanup, one-stroke history and independent panel geometry pass. Physical input devices are not certified.                                                                                                                               |
| [Gentle photographic review](../../artifacts/verification/2026-11-07T21-17-08.301Z-check-DUR4xY/summary.md)                                                                                                            | Exact forest proof/export case passes in 2.84 s after choosing Exposure +0.35 EV, Shadows +5, brush diameter 3% of the canonical short edge and feather 85%. Native before/after crops show a gentle trunk lift with no outward halo; independent lower-right darkening and sampled unmasked pixels remain consistent. Proofs/crops stay in ignored artifacts. |

The unadopted HDR first-surface optimization explicitly declines active local
masks; settled GPU presentation reuses the prepared source. The initial delivery
reported masked histograms unavailable; the follow-up below replaces that
limitation with mask-aware GPU histograms. At that checkpoint, exact clipping
overlays and full HDR statistics/pixel analysis reported unavailable instead of
unmasked results. The [#93 follow-up](masked-clipping.md) records the subsequent
whole-photo clipping implementation and its current acceptance status; full HDR
statistics/pixel analysis remains separately scoped.

Bazzite/Windows acceptance, physical HDR luminance, sustained masking performance,
cross-photo mask transfer, advanced brush dynamics and automatic/range/gradient
mask types remain unverified or planned. No algorithms, numeric gates or resize
policy were weakened. The automatic cheap checks also exposed unchanged
development-launcher timeouts under the bundled Node 24.20 runner; the same
launcher cases pass under the supported host Node 24.8 runtime. The receipts
retain that runtime distinction.

## Mask-aware histogram follow-up — November 7, 2026

An open-app report reproduced **Histogram unavailable** with an enabled mask at
Exposure +1.83 EV and a healthy WebGPU HDR preview. The initial masking delivery
had deliberately disabled analysis that could not apply local edits.

The existing HDR GPU histogram now applies the same ordered masks and canonical
crop/lens mapping as presentation before converting to HDR content. Raster
histograms use the existing GLSL point program, sampled over the complete native
photograph, with a bounded asynchronous readback and byte-bin aggregation. Both
retain the established 65536-sample bound and remain independent of pan/zoom.
Each queued histogram owns its input snapshot; stale source/settings results are
rejected and non-finite mask output produces an explicit analysis error.

Empty or erase-only uninverted masks have provably zero coverage and no longer
activate pixel processing or suppress analysis, even with nonzero Light values.
Statistics ownership is explicit: inactive SDR/CPU hooks do not clear a histogram
owned by GPU presentation. At this histogram checkpoint, clipping overlays, exact
full HDR statistics and HDR pixel sampling with active masks remained unavailable.
[Masked clipping #93](masked-clipping.md) owns the subsequent whole-photo overlay
extension. Exact full HDR statistics and HDR pixel sampling remain separate;
[#59](https://github.com/VaclavKlima/Irodori/issues/59) delivered Console rectangle
diagnostics. Editor regional analysis and mask-ID inspection are tracked in
[#129](https://github.com/VaclavKlima/Irodori/issues/129). The normal Editor
histogram still describes the entire photograph.

Histogram errors follow the same source and pixel-key ownership as successful
results. A superseded invalid readback cannot disable newer healthy HDR editing
or overwrite a raster Before histogram. The HDR midpoint index also carries the
odd half-integer remainder correctly; independent 257-sample references exercise
the boundary instead of changing the expected bins. View-only navigation may
reuse an older histogram serial when its complete pixel key still matches.

Focused macOS evidence uses isolated libraries and the hidden launcher:

- [Exact corrective rerun](../../artifacts/verification/2026-11-07T21-57-25.922Z-check-d9FfmS/summary.md):
  two passes in 12.42 s, including the independent masked HDR histogram and actual
  Sony RAW mask/Before/history workflow; build passed.
- [Final affected checks](../../artifacts/verification/2026-11-07T21-58-05.746Z-check-4TsWlm/summary.md):
  ten passes in 28.78 s across `hdr-histogram-lifecycle`, `masks-webgl`, `masks-ui`
  and the two affected `hdr-content-gpu` cases. Type checking, lint and formatting
  passed. Tests cover full-photo counts, ordering, pan/zoom and Split independence,
  stale success/error readbacks, non-finite rejection, cleanup and queue reuse.

Read-only inspection of the user's already-open app confirmed three histogram
curves, **After / Rec.2020 · HDR content**, a settled WebGPU HDR preview and the
existing +1.83 EV local exposure. No user photo, mask or preference was changed
for that inspection. Physical HDR output and Bazzite/Windows were not qualified.

The [additional regression selection](../../artifacts/verification/2026-11-07T21-43-31.911Z-check-1PX54t/summary.md)
and its [exact rerun](../../artifacts/verification/2026-11-07T21-46-39.099Z-check-SGIhrZ/summary.md)
retain a separate failure in the unchanged streamed SDR-proof alpha assertion:
GPU Float32 rounding produces 179 while its JavaScript Float64 expectation is 178. That test and pixel policy were not changed or weakened. The two histogram
and primaries cases from that file pass in the final affected checks above; the
alpha case remains a separate verification boundary.

## Mask overlay and displayed geometry — November 7, 2026

The colored coverage overlay and brush coordinates follow the photograph's
committed presentation geometry, rather than the latest requested zoom or pan.
Each presenter publishes a captured image size, viewport, view, canonical mask
mapping and source identity only when that photograph has been drawn. Pending
navigation keeps the previous geometry while those pixels remain visible.
Coverage redraws from the presentation callback before the browser can paint the
completed photograph; brush drafts can still update coverage within that frame.

The brush cursor and pointer/keyboard hit testing share the same geometry. During
a viewport resize, pointer coordinates scale into the committed viewport so they
match the temporarily stretched photograph. A source replacement with no valid
presented mapping clears coverage and the cursor and cancels an unfinished brush
draft. Ordinary presentation serial changes do not cancel strokes. This changes
view synchronization, not saved mask geometry, processing algorithms or history.

The [deterministic reproduction](../../artifacts/verification/2026-11-07T22-06-31.118Z-check-7xaAGG/summary.md)
held a genuinely completed HDR offscreen render before its canvas blit: the
photograph remained at scale 1 while the overlay advanced to scale 2. The
[corrected exact rerun](../../artifacts/verification/2026-11-07T22-13-43.033Z-check-PTufaz/summary.md)
passes in 7.04 s including the build. It covers two queued zoom/pan requests,
actual overlay GPU uniforms, brush cursor dimensions/position, an off-center
draft placed against the visible frame, cancellation and unchanged edit history.

The [expanded preview selection](../../artifacts/verification/2026-11-07T22-14-39.390Z-check-7To6Q3/summary.md)
also exposed a stale test expectation for automatic Canvas2D fallback after
WebGL loss. That test now requires the existing explicit GPU failure and Retry
GPU behavior, preserved source/view/history and the original exact pixel
references after recovery. Its [exact rerun](../../artifacts/verification/2026-11-07T22-17-41.811Z-check-U20zW3/summary.md)
passes in 2.29 s; fractional-pan pixel-grid verification passed in the expanded
selection. Production recovery policy and numeric references were unchanged.

The [affected selection](../../artifacts/verification/2026-11-07T22-18-25.776Z-check-djOU5J/summary.md)
retains 33 passes in 38.88 s across verification-plan checks, raster mask controls
and rendering, and actual RAW mask/history/histogram workflows. Type checking,
lint and formatting passed. Its remaining source-replacement test initially read
stroke chunks from the compact history response; the corrected test reads the
hydrated edits response instead.

That [exact source-replacement rerun](../../artifacts/verification/2026-11-07T22-20-07.448Z-check-bUzpmz/summary.md)
passes in 6.10 s. It verifies an equal-sized 180-degree RAW rotation, actual
coverage alpha moving to the rotated location, changed presented source identity,
unchanged stored strokes and exactly one crop history entry. The saved screenshot
was visually inspected. The affected selection and corrective runs retain **37
distinct passing cases**; original failed receipts remain failed. No additional
comprehensive checkpoint or performance benchmark was run. Native Bazzite/Windows
and their cached-presentation branches remain unqualified by this macOS check.

## Expandable Masks panel — November 8, 2026

The layout portion of #58 replaces separate creation buttons with one **Create
mask** menu, readable mask rows with **⋯** actions, **Show overlay** and
**Coverage / Adjustments** tabs. Brush and object selection retain their existing
edit owners; this changes presentation and workspace preferences rather than
photo settings or processing. Old seven-field mask-workspace checkpoints retain
selection, overlay and brush values and default the new detail tab to Adjustments.

The [selected functional run](../../artifacts/verification/2026-11-08T17-48-55.253Z-check-7eqAdL/summary.md)
passes **25 cases in 93.38 s** across `masks-ui`, `object-selection-ui`,
`object-selection-presentation-ui`, `masks-presentation-ui`, `photo-menu-ui`,
`sunflower-fidelity` and `workspace-recovery`. The
[final native/UI run](../../artifacts/verification/2026-11-08T17-53-31.592Z-check-7pzO2i/summary.md)
passes **six cases in 40.03 s**, including native pointer/keyboard masking at
1100 × 700 with Console open and rename-blur focus retention. Type checking,
lint and formatting pass. Explicit foreground captures were used after hidden
captures were partial; those screenshots were visually inspected, and pinned
header/independent-scrolling assertions pass. These runs are focused macOS
acceptance; [Bazzite TODO 69](README.md#task-69) retains native Wayland and other
device checks.

The [final proposal-overlay check](../../artifacts/verification/2026-11-08T17-54-51.633Z-check-UFlwbz/summary.md)
passes in 8.98 seconds: the overlay indicator reflects the temporarily forced
selection coverage, with the normal workspace preference retained afterward.
The development app was restarted through normal save/shutdown; local readback
confirmed the same active photograph, revision and mask IDs, the recovered
Adjustments preference, the new Create mask menu and no preview GPU errors.

The [original prerequisite sweep](../../artifacts/verification/2026-11-08T17-45-33.789Z-check-jlVBK1/summary.md)
remains failed: 940 passes, three development-launcher timeouts and 34 platform
skips. The [first exact host-Node rerun](../../artifacts/verification/2026-11-08T17-47-16.943Z-check-XXrQzH/summary.md)
and [remaining two host-Node reruns](../../artifacts/verification/2026-11-08T17-47-54.292Z-check-wRgH3Q/summary.md)
pass without launcher changes. The bundled-Node shutdown issue remains: the
supervisor matches `Irodori` anywhere in an executable path and consequently
counts bundled Node descendants as live applications. That separate runtime
limitation is not a clean prerequisite pass. No comprehensive checkpoint or
processing benchmark was run for this layout.

## Compound coverage — November 10, 2026

[Compound masks](mask-compounds.md) extend coverage with owned Add, Subtract and
Intersect parts, editable independent copies, fixed starting coverage and separate
result corrections. [Issue #85](https://github.com/VaclavKlima/Irodori/issues/85)
owns implementation and acceptance; [#99](https://github.com/VaclavKlima/Irodori/issues/99)
tracks other-device verification. This tree order supersedes the earlier single
source/brush coverage description above; root Light/Color still apply once.

## Color and luminance range masks — issue #63

[Range masks](mask-ranges.md) add a stable canonical source primitive to the existing
coverage tree, including compound Add/Subtract/Intersect and source replacement.
Color samples ignore brightness scaling; luminance uses source-white percentages
and preserves HDR values above 100%. The linked brief records the reviewed controls,
shared GPU preparation, settings19/catalog29 migration and current verification status.
Other-device acceptance remains in [#105](https://github.com/VaclavKlima/Irodori/issues/105).
