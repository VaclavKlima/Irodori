# Edited RAW navigation and mask comparison

This is the edited-photo activation work in [#46](https://github.com/VaclavKlima/Irodori/issues/46),
not the earlier slider cadence study or [pan/zoom](masked-navigation-performance.md).
The interaction clock starts at selection or the eye button and stops at the
first visible **matching edited view**. Native editing readiness and histogram
publication are separate. A cold photo or a new spatial recipe can still take
seconds; a preview that cannot be identified must not be used to hide a miss.

For comparing unpredicted mask combinations rather than revisiting a
finished pair, see the [mask visibility study](mask-visibility-performance.md).

## Current results

[PR #252](https://github.com/VaclavKlima/Irodori/pull/252) reuses matching views
when you return to an edited photo or toggle a mask. On Mac, eligible Exposure
and Temperature drags also update the Fit image and histogram together.
**Mac performance acceptance remains open.** These results come from one M4 Pro.

- **Navigation and masks.** In [Round 7](edited-preview-round-7.md#returning-to-edited-photos),
  40/40 warm visits showed the right view within 100 ms, versus 0/40 cold.
  Median time to see a mask change was 25 ms from GPU memory, 71 ms from disk
  and 205 ms for a new combination. The new combination took 2.75 s to reach
  full detail.
- **Live adjustments.** In [Round 8](edited-preview-round-8.md#what-changed-on-screen),
  dragging Exposure at 60 Hz on a ZV-1 RAW with four masks and local Texture
  went from 0 to 10.56 useful changes/s. Median time from release to normal
  rendering rose from 1.30 to 1.60 s. None of the 160 prepared drags met
  [all three live targets](edited-preview-round-8.md#existing-workflows).
  [Failed checks](edited-preview-round-8.md#verification-and-first-attempts)
  included display transitions, warmed adjustments and HDR sliders.
- **Final Mac checks.** Round 8 used a 6 GiB GPU budget for the α900. The
  [focused follow-up](edited-preview-mac-stabilization.md) passed on Automatic
  (2 GiB) without rerunning the benchmarks. With GPU completion deliberately
  delayed, the image and histogram stayed in sync. The active, uncropped
  6080 × 4048 SDR JPEG and decoded RGB matched a separate 6 GiB control.
  The test checked the crop after restart, not a cropped export.

An **exact final draft** shows the saved value and its matching histogram at
Fit, not full resolution. Round 8 observed one on 80/160 drags. In the focused
repeat test the cached native result appeared directly, without a separate
final draft. That is not a zero-latency draft or evidence of a timeout.

**Measurements and reproduction:** [Round 6](edited-preview-round-6.md#method-and-reproduction)
· [Round 7](edited-preview-round-7.md#reproduction-and-identities)
· [Round 8](edited-preview-round-8.md#reproduction) · [Benchmark archive](#benchmark-archive) ·
[Focused Mac checks](edited-preview-mac-stabilization.md#focused-reproduction) ·
[Platform scope](../editor-responsiveness.md#ordinary-editor-preview-policy).

### Benchmark archive

[Download the Round 6–8 measurements (ZIP)](https://github.com/VaclavKlima/Irodori/releases/download/evidence-pr252-r6-r8/irodori-pr252-benchmarks-r6-r8.zip).
The three JSON files come from `5c0b3a5c50063120b92b86c766fc659721584302`.
The [evidence tag](https://github.com/VaclavKlima/Irodori/releases/tag/evidence-pr252-r6-r8)
points to the mainline base, so GitHub’s source archives do not contain the
measurements. The [licensed α900 RAW](../../assets/tests/images/raw/sony-dslr-a900/README.md)
remains in Git.

Run this in a shell to download the ZIP, check its SHA-256 and restore the
original relative paths in a new directory outside the checkout:

```sh
dir=$(mktemp -d "${TMPDIR:-/tmp}/irodori-pr252.XXXXXXXX") &&
  cd "$dir" &&
  curl -q -fsSLO https://github.com/VaclavKlima/Irodori/releases/download/evidence-pr252-r6-r8/irodori-pr252-benchmarks-r6-r8.zip &&
  printf '%s\n' '7a39d1ec9465ea04bcb6c1b6581f40a97c8027f2ff38f493e49633631736bf72  irodori-pr252-benchmarks-r6-r8.zip' | shasum -a 256 -c - &&
  unzip -q irodori-pr252-benchmarks-r6-r8.zip &&
  shasum -a 256 -c SHA256SUMS
```

Once the ZIP and all three JSON files report `OK`, run the
[Round 8 Node check](edited-preview-round-8.md#reading-and-checking-the-json)
in the same directory. No application build or package install is needed.

<details>
<summary>Check the extracted files independently against the original Git blobs</summary>

```sh
shasum -a 256 -c <<'SHA256SUMS'
2fb23e475b02ca1215e317a8469baac55c4b91c28a7ce708083700c442bef859  docs/features/edited-preview-round-6.json
1adf99b18aee2cc1cd2ec951ea40a6a34f0404a5857ec263053c56c5c4b2076f  docs/features/edited-preview-round-7.json
0954b05af532fdb154c0ac976ea0da1cf14e901f463637d76efe996eead9fbc3  docs/features/edited-preview-round-8.json
SHA256SUMS
```

</details>

The implementation notes and measurements below describe earlier checkpoints.

## What is reused

- The existing HDR presenter retains completed normal `rgba16float` views
  inside its **96 MiB** shared GPU allowance. The scope includes Sony RAWs under
  both SDR and HDR presentation. The cache transfers ownership of finished
  surfaces; no second full-resolution source is needed for an eye comparison.
- Only After with no HDR range visualization can display a view before native
  preparation. The early view is separate from the editable canvas. The current
  photo and edit snapshot must be confirmed. Ordered settings including
  immutable mask references, source identity, output policies, target, physical
  viewport and view must match. A new history revision with identical settings
  can reuse pixels. The revision is **not** reused to authorize editing, mask
  coverage, clipping, statistics or export.
- A foreground spatial Fit can be saved as soon as the matching edited view
  has drawn. When available, the existing fenced half-float recovery plane
  replaces it with a finished Fit after a quiet interval. Main stores checksummed files
  in the local preview cache, not the photograph's folder. Individual pixel
  planes are limited to **48 MiB**; together with any 6 KiB histogram trailers
  the tier gets at most **one quarter of the existing 2 GiB** disk budget
  and must yield to pinned and foreground work. At
  2048 × 1200 physical pixels a frame is 18.75 MiB. Five such frames fit in
  the GPU allowance, or 27 in the disk allowance, before other constraints.
  A restart can reuse the same physical display characteristics even though
  live generation numbers are session-local. A target change cancels an
  in-flight presentation.
- Idle lookahead considers one alternative, not all combinations: the
  selected mask with its enabled flag reversed, or a nearby photograph at Fit.
  It uses a read-only frozen request and the normal renderer. It cannot change
  selection, write history or publish live histogram results. Foreground activity
  cancels speculation. An unprepared or unaffordable alternative is a miss.

## Native work on a miss

The HDR-source editor consumes the cropped/filtered parent and two verified
Texture planes. It no longer waits for a separate SDR bitmap and placeholder.
Actual SDR proof and raster consumers still request them. All three native
assets retain independent integrity and lifetime checks. A disk hit still
requires native validation before native use.

The isolated GPU worker probes independent Texture coverages in parallel and
overlaps up to two independent edge jobs when the frozen admission allows.
Compound children finish before their parents. One device and atlas process
the ordered stack bottom-to-top. The rolling RGBA result, Texture candidate
and union remain on the device between roots. The original local-Laplacian
method, ordinary point math, native grid, alpha handling and exact legacy
selection outside the Texture union are unchanged.

With spare RAM, the preview worker can retain **one** checkpoint after the
first active Texture in processing order (RGBA plus union, at most 384 MiB)
and a bounded cache of encoded edges. The checkpoint key includes the parent,
domain, geometry, global edits and every contributing earlier mask. The
current implementation restricts this reuse to brush and gradient trees;
generated and sampled bases use full validation. Unrelated worker jobs,
release and idle shutdown retire scratch. Export never uses preview scratch.

## Cold Fit decision (#46)

The warm cache does not address the first visit to an edited photo. On the
M4 Pro, the installed 0.3.11 cache timestamps for a private 4843 × 3632 crop
span 21.8 s: about 0.84 s for RAW, 2.72 s for Detail, 0.65 s for crop and
17.56 s for the eight-mask rendition, including a 6.50 s SDR proof. At
`8bf3e1a` the same five Texture adjustments took 7.59 s in an isolated
worker starting with the cropped parent, including strip verification. The
stack and both plane hashes matched. Neither clock measures first paint.

Try one bounded change before tile invalidation or larger caches: borrow the
corrected RAW on a cold spatial miss, render the edited Fit mip for display
only, and continue the existing exact job. The smaller grid should remove
most spatial work from the first paint, but decode, shader setup and mask
preparation remain. Measure selection to visible Fit separately from native
handoff on a tracked RAW. Aim for 500 ms; report misses. Do not trade a
wrong revision, omitted masks or changed export pixels for that goal.

### Interactive Fit, before native preparation

The renderer can supply a Fit viewport and display target without waiting for
the edit reply. Main supplies the source fingerprint and committed settings.
Only a foreground supported sensor RAW requests this pass: a **source miss**
with active Detail or masked Texture, a **Detail miss** on a cached RAW,
or a **Texture rendition miss** on a prepared parent. It runs on the
corrected texture before readback, on the composed linear frame after saved
Depth Blur, or on the verified parent at the first missing expensive stage.
It is not a fallback from a failed GPU job. Retry,
Before/Split, manual zoom, HDR ranges, crop framing, sampled range masks,
upscaling, retouch, merge and authored JPEG retain their ordinary paths.

1. Sample the linear Rec.2020 parent with the committed crop and decoder
   orientation applied exactly once. Average premultiplied samples on the
   ordinary Fit grid or, if that would exceed 2,097,152 pixels, the nearest
   coarser grid within that cap. Only levels 1–4 are eligible. This is not a
   camera JPEG.
2. Run GPU noise reduction and sharpening on that smaller grid, scaling the
   sharpening radius within the existing operator limits. Project mask
   geometry, generated grayscale bases, feather and shift to the reduced
   grid without changing the saved definitions. If a gradient is too small
   to validate there, decline the pass rather than omit the mask.
3. Compose global settings and enabled masks in order. At 1:4 and smaller,
   project the last visible Texture band in the root shader. Each pixel
   interpolates its two contributing anchors from the native 97-anchor
   sampling pattern. The residual is attenuated beyond 1:4. At 1:2 use the
   ordinary GPU operator on the reduced grid. These are **approximations**:
   crop resampling, fine detail and mask boundaries may change at refinement.
4. The normal display conversion and viewport sampler consume that mip
   without a second WB or edit pass. The worker writes a temporary, hashed
   half-float viewport. Main verifies size, digest, request, source and edit
   revision and unlinks the transfer file before publishing the native cache
   entry. The renderer accepts it only on a finished-view miss for a matching
   confirmed photo, revision, request, viewport, DPR and target.

The displayed frame is marked `interactive-fit` and **Loading full detail…**.
It is not a working asset, recovery plane, exact first surface, completed
cache entry, editing authorization, native analysis, sample or export input.
Its separately labelled RGB graph is computed before display conversion.
The same native job continues. The tradeoff is extra work before
native completion, not a second retained image pyramid. The frozen resource
policy covers the overlapping RAW loan, reduced buffers, coverage, codec
workspace and viewport transfer (at most 48 MiB). No cache budget increased.

### Matched cold-open evidence

Foreground Electron on the M4 Pro, SDR target, automatic RAM and 6144 MiB GPU
allowance. `masked-preview-confirmation-ui` authors an 88%-width crop,
noise reduction 7/53, sharpening 35/1.4/40, eight overlapping brushes, seven
feathered edges and Texture +5/+9/+9/−29/−42 on the tracked Sony RAW below.
Each arm restarts the isolated app with its preview directory cleared. The
control omits only the optional Fit hint from the same real IPC call.

| Cold selection               | Interactive Fit | No Fit hint | Native editing ready with Fit |
| ---------------------------- | --------------: | ----------: | ----------------------------: |
| Focused comparison           |          826 ms |     10.96 s |                       11.33 s |
| Final 16-target verification |        1,557 ms |     11.93 s |                       13.55 s |

The two comparisons reduced time to a visible image by **92.5% and 87.0%**.
The first-view clock ends on
the following animation frame after the matching canvas becomes visible;
native readiness was observed separately through Playwright. The extra worker
pass took 436 ms and 1,168 ms including sampling, Detail, masks, display and
file write. In particular, mask work varied from 191 ms to 765 ms.
On the central 300 × 184 CSS-pixel capture the mean absolute preview-to-final
RGB difference was 1.25/255. The two **final** captures were byte-identical,
as were the RAW working, processed parent, stack, candidate and union hashes.
History was unchanged. These are bounded observations, not a 500 ms p95
pass: a first run with the new shader took 1.69 s and another photo-cache
miss took 843 ms. Clearing the app cache does not reset OS or shader caches.
No physical display, private-photo timing or broad visual acceptance is implied.

The focused pair was `playwright-1797800281176-b4a317ba-c629-4c77-aa2d-7d1d961394ef`.
The 16-target foreground run `2026-12-20T21-02-12.530Z-check-pN5Slo` on
`8bf3e1a` plus these changes recorded **1,249 passes, no failures and 51
skips** in 491.97 s (incomplete, exit 2). All nine stages passed, including
the packaged Mac startup/import/export/restart case and Sunflower fidelity.
Warm eye reversals retained 32.7 ms median / 44.8 ms p95, and warm photo
returns 24.0 ms median / 28.8 ms p95. The skips cover Linux-only native RAW
and exact first-surface cases (45) and the separate Float32 gesture policy
disabled on macOS (6). Verification exceeded the 60 s routine budget.

`mask-edge-gpu` checks all decoder flips with lens mapping, crop rotation and
straightening and exercises a generated mask, both signs of Texture, HDR
output and a refused budget. `full-previews` checks bad lengths, mismatched
digests, changed revisions, cancellation, retry and unpublished-file cleanup.
The other-device follow-up for [#46](https://github.com/VaclavKlima/Irodori/issues/46)
is to run these two targets with `masked-preview-confirmation-ui`,
`hdr-first-surface-ui`, `hdr-first-surface-orientation-gpu`, `full-previews-raw`
and `masked-texture-production-gpu` in the foreground on Bazzite x64 with
the native RAW host and both Radeon adapters. Verify the matched cold pair,
unchanged final pixels, warm cache hits and cancellation before claiming
Linux acceptance. Windows and physical HDR remain unverified.

### Saved Depth Blur on a cold open (#46)

The `2bd58e8` checkpoint excluded saved Depth Blur. A private M4 Pro
diagnostic for a 3957 × 2643 off-center crop with eight masks showed no Fit
pass. The native cache writes spanned 7.12 s: 1.07 s to prepare the blurred
RAW parent, then 2.40 s for Detail, 1.63 s for crop and 2.02 s for the
Texture rendition. These are file timestamps, not the user's full wait.

Sample the already blurred linear parent before the downstream stages. This
preserves the saved map, brush corrections, occlusion, blur radius and
out-of-crop contributions without running a second blur operator. Readback
already oriented that frame. The Fit pass charges the existing frame, one
upload staging copy and one GPU texture (about 308 MiB each at 5496 × 3672).
The temporary texture is destroyed after downsampling. If the overlap cannot
fit, native processing continues without an unblurred substitute.

The matched test also exposed an independent limit: at a 1142 × 942 CSS
viewport the ordinary first mip of a 3957 × 2643 crop needs almost 40 MiB.
The transient pass now chooses 989 × 660 rather than abandoning Fit. The
exact surface, native mip selection, working pixels and export are unchanged.

Cold selection and cold restore are separate cases. On restore the initial
display probe advanced the target generation about 15 ms after the one-shot
request. The renderer correctly rejected the stale transfer. A restored Fit
now waits for initial display capabilities or a reported probe failure before
requesting the source, with a 250 ms ceiling for slow drivers and permission
prompts. The renderer still checks the exact target at presentation time.
Mask edge preparation needs the source grid too. On a new photo it waits
for the Editor to **submit** its source request, not for rendering to finish.
Otherwise a geometry-only read could prepare the parent without a viewport
while the display probe was pending, eliminating the opportunity for Fit.

The matched `masked-preview-confirmation-ui` case uses the tracked Sony RAW,
a generated depth map with three painted corrections, soft background blur
14, focus 32–78, Detail 10/57 and 26/1/49, an off-center 72% crop, eight
brush masks and three Texture adjustments. It is not the private original.
The control omits the viewport hint, and a third cold launch restores the
edited photo directly. `depth-blur-gpu` checks that the composed parent is
sampled exactly once without modification, refuses the unblurred texture
and checks a constrained budget. `mask-edge-gpu` covers both sides of the
32 MiB selection boundary.

On the M4 Pro, the focused foreground SDR run
`playwright-1797804912343-173765d3-f405-4254-93b5-d9f41184ca7d` measured
989 ms from selection to visible Fit versus 7,379 ms without the hint
(86.6% less waiting). Full editing was ready at 7,463 ms. Sampling the
blurred frame took 36 ms of the 351 ms Fit pass. The center capture differed
from the final view by 2.99/255 mean absolute RGB; both final captures were
identical. On cold restore, source request to GPU fence took 1,075 ms.
This clock excludes app startup, folder discovery and the initial display
probe. Neither result meets the 500 ms goal.

The final foreground run `2026-12-20T22-18-47.881Z-check-RFFB8C` on `2bd58e8`
plus this change used Electron 44.12.1, macOS 27.2.1, Metal, 24 GiB unified
memory and the same automatic RAM / 6144 MiB GPU test settings.

| Cold selection             | Visible Fit | No Fit hint | Native editing ready with Fit |
| -------------------------- | ----------: | ----------: | ----------------------------: |
| Saved Depth Blur + 8 masks |     1.016 s |     7.178 s |                       7.925 s |
| Original 8-mask case       |     0.853 s |    10.839 s |                      11.299 s |

Both final center captures and all five working/stack hashes matched their
controls. Direct restore with blur took 1.075 s from request to GPU fence.
The 14 targets covered both cold cases, Depth Blur, mask edges and ranges,
full previews, HDR first surfaces and presentation cache, workspace recovery,
Sunflower fidelity and packaged launch/import/HDR export/restart. All ten
stages passed in 493.97 s (over the routine budget): 1,248 passed, zero
failed, 36 Linux-only `native-raw-executable` skips (incomplete, exit 2).

A separate read-only diagnostic on the reported private image used its
already blurred 5496 × 3672 cached parent, saved adjustments and all eight
masks, including compound gradients. The isolated SDR pass took 2.04 s
(1.32 s in masks) and produced a verified 2284 × 1294 viewport in memory
without changing the parent hash. This excludes RAW decode, depth processing,
IPC and display. It is not a cold-open time or a reproducible fixture.

**Bazzite follow-up for [#46](https://github.com/VaclavKlima/Irodori/issues/46):**
with the Linux x64 native RAW host, run `masked-preview-confirmation-ui`,
`depth-blur-gpu`, `mask-edge-gpu`, `mask-edge-ui`, `mask-ranges-ui` and
`workspace-recovery-ui` in the foreground on the RX 7900 XTX and Radeon
610M. Check both selection and direct restore after the Wayland display
probe, native handoff and unchanged hashes, including refusal under a tight
budget. The Mac SDR measurements do not establish Linux performance or
physical HDR appearance.

### First mask edit and histogram handoff (#46)

The Mac Depth Fit build prepared a reduced view in 362 ms on a two-mask
photo, but two new Texture states spent 2.19 s and 1.89 s in native stack
preparation alone. A reusable parent skipped Fit even on a rendition miss.
The early image also had no histogram, and independent source, mask and
presenter flags could announce completion before native handoff.

On a new Texture state the worker takes ownership of the exact bytes it
already checked against the parent and strip hashes, avoiding a second read
and hash. It samples this **already cropped and filtered** grid without
reapplying crop, orientation, blur or Detail. The crop still maps mask
coordinates to the original photograph. The mask pass applies global edits
and white balance once. The same renderer, memory limits and one-shot
request and revision checks apply as on a RAW miss.
The worker continues to build the full native stack. No additional image
grid is kept between requests.

The existing GPU histogram samples up to 65,536 edited Fit pixels in the
Rec.2020 content domain. It shares the viewport readback and excludes the
surround, display gamut and monitor clipping. Only the matching fenced view
shows the **Preview** graph. The native histogram replaces it without an
empty intermediate state. This graph cannot drive clipping, regional
diagnostics or editing. The footer keeps **Loading full detail…** through
mask and upload work. A canvas replacement cannot inherit native readiness
from the previous owner. The display selector can describe the fenced
preview without reporting native editing readiness.

Completed views can reuse their matching native RGB counts, including
read-only lookahead that does not publish to the live histogram. On disk
the optional 6 KiB trailer (three arrays of 512 unsigned 32-bit counts)
shares the view checksum and LRU charge. Old pixel-only entries still
work and can be upgraded when a native view settles. Display generation is
always taken from the current validated target. Neither approximate pixels
nor their histogram enter the completed view cache.

The foreground `masked-preview-confirmation-ui` case uses the tracked Sony
RAW and two overlapping brush masks (Texture −23 and −25). It clicks the
second eye without waiting for prediction, reverses it, restarts the isolated
profile with preview files cleared and repeats the same click without the
Fit hint. In the focused M4 Pro run
`playwright-1797807505658-e5790a02-bd6d-4fe6-9959-09e7aeb3816b`, the first
edited view fenced in **560 ms**, compared with **1,749 ms** to the native
frame without Fit. Native readiness with Fit was **1,949 ms**. The resulting
stack keys matched. These are renderer clocks, not physical display latency.
The speedup is to first feedback; it does not make full-detail tools ready
sooner. Warm reversals and direct cold opens are measured separately.

The eight-target foreground run `2026-12-20T23-07-51.990Z-check-WxZVNH`
measured **614 ms vs 2,160 ms** for that first eye change (native ready at
2,780 ms with Fit). The cold cases with and without saved blur showed their
graphs and images together at 1,047 and 913 ms, and reached native editing
at 8.99 and 13.93 s. Their final center captures and working/stack hashes
matched the no-hint controls. Warm eye changes measured 35.2 ms median /
47.0 ms p95 and warm returns 24.0 ms median / 29.3 ms p95. The test samples
each animation frame during the cold handoff: the photo stays visible, the
display selection stays SDR, all three graph paths stay drawn and the footer
changes directly from loading full detail to full resolution. The small GPU
case also matches the content bins under different SDR/HDR display targets
and different amounts of surrounding canvas. These are not physical HDR
or sub-500 ms acceptance results.

Two issues surfaced in the earlier foreground selections. The workspace
bridge inventory had not included the four existing preview methods from
the checkpoints; the exact startup check passed with the updated inventory.
During Texture field blur, an edit notification could disable the destination
mask row between focus and Enter. `mask-texture-ui` reproduced it by holding
the edit refresh. Workspace selection now stays enabled for the current
photo, but actual edits still require confirmation. The held-refresh test
passed after the change, including the subsequent external edit.

After this fix `2026-12-20T23-15-56.598Z-check-Ndvjpg` covered mask Texture,
edges, compounds, row actions, preview confirmation and the repackaged Mac
app (1,185 passed, zero failed in 301.04 s). The first eye fenced in 571 ms
vs 1,911 ms without Fit, with native ready at 2,262 ms. Warm eye changes
were 33.1 ms median / 45.5 ms p95. Cold Fit took 885 ms without Depth Blur
and 1,018 ms with it; native readiness took 12.92 s and 8.96 s respectively.
The preceding eight-target run passed 1,200 cases in 371.72 s. Both runs
exceeded the routine budget and returned incomplete (exit 2) for the same
36 Linux-only native RAW skips. Across the four selections and the focused
bridge rerun, the latest result per case was 1,282 passed, 36 skipped.
No uncorrected-preview benchmark baseline was supplied.

On Bazzite, extend the [#46](https://github.com/VaclavKlima/Irodori/issues/46)
foreground follow-up above with `masked-texture-preview-gpu`, `hdr-content-ui`,
`hdr-presentation-cache-ui` and `mask-texture-ui`. Check the first unpredicted
eye, a cold handoff with no graph gap or loading reversal, a warm pair, disk
restore and keyboard selection during confirmation on both adapters. The
Linux native RAW and physical display results are still outstanding.

### Browsing more photos than the renderer can retain (#46)

The two-photo test missed a common sequence: open six different edited
RAWs, leaving each one as soon as its Fit view appears. One 2284 × 1294
Retina viewport costs 22.55 MiB. Only four fit the 96 MiB presentation
cache. In a read-only diagnostic the 15 disk views covered four of the six
photographs; ten were for the same photo. One native rendition plus its
parents consumed about 975 MiB. Waiting for native completion and then
another quiet interval before saving anything means that a fast browser
can pay for Fit on every lap.

The foreground test reproduced six misses on the second lap in
`playwright-1797839327646-73a48c41-930a-411c-8455-c1c89d40c2cf`:
716–802 ms on the first lap (median 775 ms) and 766–801 ms on the second
(median 779 ms). These misses justified retaining the short-lived Fit
rather than growing the native source cache. The first attempt at the test
could not select a collapsed bracket member; the test now expands the
capture group before measuring.

- A fenced Fit and its histogram can now survive leaving before native
  completion. `.fit16` and `.rgba16` files share one slot per exact view
  key and one disk allowance. The provisional digest has a separate prefix:
  changing the extension cannot promote it. A finished view wins even
  against a late provisional save. Neither lookahead nor the native
  renderer can import a provisional file into the exact GPU cache.
- The same source, confirmed settings, display and framing checks apply on
  every visit. The footer says **Cached · Loading detail…** on a hit. It
  does not grant tool readiness. An in-progress cache lookup can suppress
  a redundant Fit pass, never native preparation. The request waits up to
  120 ms for an existing lookup, not for unconfirmed edits or a worker.
- Keep the latest view per photo in preference to extra revisions when
  evicting. At the observed size, six views including RGB bins use about
  135 MiB of the existing 512 MiB maximum. They still yield to foreground
  allocations. Changing the display target, recipe or viewport can still
  require a fresh view.
- A geometry read or interrupted edit can leave just the uncropped
  corrected RAW. Previously this skipped both quick paths and waited for
  all native processing. The Detail worker can now run Fit on that same
  oriented, already depth-processed parent before filtering. The pass
  checks the strip and whole hashes and budgets a full buffer and upload
  staging plus one GPU texture (about 308 MiB each at 5496 × 3672).
  Native Detail still streams its own input. If Detail is already cached,
  a new crop can instead use the ordinary pre-Texture Fit. No request runs
  Fit twice.

`masked-preview-confirmation-ui` uses the six tracked ZV-1A RAWs
`DSC03280`, `DSC03277`–`DSC03279`, `DSC03483` and `DSC03489` at `2bd58e8`,
not the user's files. Each gets an 89% crop, noise reduction 8/52,
sharpening 26/1/49, contrast, a feathered gradient with Texture +12 and
alternating quarter turns. The foreground measurement starts at the real
photo button's click and ends one animation frame after the matching
edited canvas is visible. Each selection must show the current histogram
and display generation without claiming editing readiness. A restart
with the cache preserved tests disk versus GPU reuse. A separate arm
requests mask geometry on an empty cache, then times the selection with
only the uncropped parent resident, with and without the Fit hint. Its
clock ends at the GPU fence for Fit or the native editing-ready receipt.
These are not physical scanout or whole-application launch measurements.

#### M4 Pro results, 2026-12-21

Irodori 0.3.11 development build, macOS 27.2.1, Electron 44.12.1, Metal,
HDR mode for the six-photo loop, automatic RAM and 6144 MiB GPU policy.
`2026-12-21T08-07-32.372Z-check-QBGO6d` measured:

| Selection                             | First edited view | Median | Cached |
| ------------------------------------- | ----------------: | -----: | -----: |
| Cold lap                              |        741–837 ms | 811 ms |    0/6 |
| Return before native detail completed |          60–69 ms |  66 ms |    6/6 |
| Same lap after restart                |          60–69 ms |  66 ms |    6/6 |

Median return time fell 91.5% versus the 779 ms control; the first lap
was 36 ms slower. Direct restore of the last unfinished RAW fenced at
235 ms on the renderer's navigation clock. The restart lap produced no
new Fit offers. After native completion the last photo had one finished
file, not two copies. A first visit to a different or newly edited photo
is **not** a hit.

With just the decoded parent, the old path produced no early view.
The new pass fenced at **710 ms** against **7.23 s** to native readiness
without the hint. Native readiness with the hint took **7.40 s** (+175 ms);
the prepared mask keys matched. On the separate eight-mask SDR controls,
first visible / native ready were 1.16 / 11.22 s and 1.02 / 7.96 s with
saved Depth Blur. Final captures and working/stack hashes matched the
no-hint controls. Cold results are still above 500 ms. The partial-parent
case reproduces one multi-second wait; it does not identify the cause of
every slow first photo in a private library.

Foreground targets: `masked-preview-confirmation-ui`, `full-previews`,
`hdr-presentation-cache-ui`, `preview-process-lifecycle`,
`hdr-first-surface-service`, `detail-preview-cache-gpu`, `full-previews-raw`,
`hdr-first-surface-ui`, `import-preparation-raw`, `full-preview-ui`,
`sunflower-fidelity`, `desktop-package`. All ten stages passed, including
the packaged offline RAW import, HDR export and restart. **1,246 passed,
zero failed, 45 Linux-only skips** (36 native RAW executable, nine native
first-surface UI). The run exceeded 60 s (468.19 s total), incomplete
exit 2. No preview baseline was supplied; the 15% benchmark gate was not run.

**Bazzite verification for [#46](https://github.com/VaclavKlima/Irodori/issues/46):**
repeat the foreground loop, direct restore, partial parent, target-change
and cache-pressure checks above with the Linux x64 native RAW host on RX
7900 XTX and Radeon 610M. Verify no duplicate Fit on a hit, no stale edit
or target on a miss, the same native mask key, and refusal without an
over-budget allocation. Neither Linux nor physical HDR output is certified.

## Earlier checkpoint: diagnostic evidence

Apple M4 Pro, 24 GiB unified memory, macOS 27.2.1, Dawn Metal. A private
read-only diagnostic compared the 0.3.11 worker to the changed worker from
the same cached 3672 × 4590 post-Detail/crop parent. The settings had seven
masks, two nonzero Texture amounts and five feathered edges. The fourth mask
changed only its enabled flag. Each cell represents **one** observed rebuild,
not a distribution or an Electron input-to-display time.

| Worker and verified strip descriptors |  Eye off | Eye back on |
| ------------------------------------- | -------: | ----------: |
| 0.3.11 including SDR proof            | 8,956 ms |    9,059 ms |
| New HDR working request               | 4,066 ms |    2,014 ms |

The second request reused the lower checkpoint and executed one Texture job
instead of two. Its candidate, coverage and complete stack key matched the
previous saved enabled result exactly. The first request includes startup.
The capture is private diagnostic context, not a committed acceptance image.
The functional cases instead use the tracked Sony RAW, generated coverage and
independent ordered-Texture reference vectors.

## Editor verification

`masked-preview-confirmation-ui` opens the tracked `tests/fixtures/sony-zv1.ARW`
(`14c9d2912584a3ccc5cf10f554fbe495fc960c36758a14d7d858b36ac5ca88e2`)
in an isolated profile. Its foreground scenario uses an 85%-width crop,
noise reduction 8/51, sharpening 32, seven overlapping brushes, five edge
filters and Texture +20/+7. It selects the fourth mask, checks that lookahead
did not commit edits, and reverses the eye repeatedly, including while native
preparation is unfinished. The check compares a 180 × 120 CSS-pixel center
capture of each GPU hit to its corresponding settled compositor output and
requires the two states to differ. Subsequent switches go from the tracked
alpine JPEG back to the masked RAW. Restart requires the persistent Fit hit
and exact saved history. Background uses a smaller crop and automatic budgets.

On the M4 Pro, with Electron 44.12.1, a 6 GiB test-profile GPU allowance
and the SDR display target on the HDR-source presenter, the focused
foreground pixel-witness run observed **31.0 ms median, 44.0 ms p95,
44.6 ms maximum** across 21 GPU eye returns. One warm photo return was
29.6 ms. These are renderer button activation through a following animation
frame observing the matching visible canvas after the GPU fence. They do
not include physical mouse delivery, prove hardware scanout, or measure
first uncached Texture processing. The two central captures matched exactly.

An extended foreground pass alternated the eye 21 times (median 30.9 ms,
p95 44.3 ms, max 66.2 ms) and returned to the same edited RAW 20 times
(p95 30.0 ms, max 32.5 ms).
Every observed return used GPU pixels. This is a hot two-state, two-photo
test, not a miss-rate claim for an arbitrary folder, a speed comparison
with Lightroom or a guarantee for a never-rendered photo. The later
interactive Fit pass never replaces native Texture or enters these caches.

Verification notes: the native source-cache comparison now hides the floating
toolbar using the same Toggle hover setup as `hdr-presentation-cache-ui`.
The original cold versus warm difference was eleven pixels in rows 20–28
of a 948 × 1166 capture. Full-canvas byte equality is still required. The
minimum-size mask test now checks all eight shipped tools, including both
ranges, Sky and Background, before testing eye actions.

`detail-preview-cache` has two pre-existing failures on this Mac: the raster
and HDR cases compare GPU Detail bytes to the CPU reference byte-for-byte.
Both failed identically on an isolated archive of the original `a3f6878`
sources (666 differing byte positions and the same differing HDR hash).
The original assertions are unchanged. The separate `detail-preview-cache-gpu`
gate checks the [documented numerical limits](../processing-stages.md#completion)
and exact alpha. Neither result substitutes for the other.

The 17-target foreground selection on `a3f6878` plus the local changes
(`2026-12-20T18-40-29.195Z-check-wNtCEZ`) recorded **1,252 passes, no
failures, 37 Linux-only skips** in 268.68 s, exit 2. Typecheck, lint,
formatting, build, Node, service, Electron and both GPU groups passed.
This included `detail-preview-cache-gpu`, not the separate two failing
CPU-byte comparisons above. The seven-mask case in this batch observed
**32.0 / 43.3 ms** median/p95 for eye reversals and **26.7 / 31.0 ms** for
warm photo returns. The invocation exceeded the 60 s routine budget.
Other-device work remains open: repeat the same foreground profile on
Bazzite with the native RAW host and the two Radeon adapters, then on
supported Windows hardware. Check target changes, cancellation, reduced
memory and exact compositor comparisons. No 120 Hz, physical HDR or
uncorrected-preview baseline acceptance is implied.

The final point-mask handoff also checks that a ready source is not mistaken
for an already presented new mask revision. The three-target rerun
(`masked-preview-confirmation-ui`, `masked-navigation-ui`, `mask-texture-ui`;
`2026-12-20T18-45-07.094Z-check-qlDBlg`) recorded **1,170 passes, no failures,
36 Linux-only skips**, 130.55 s, exit 2. This overlaps the earlier selection;
do not sum the counts. The foreground seven-mask case took 30.21 s including
opening, authoring, refinement, reversals, photo changes and restart:

| Renderer activation to visible view | Samples |  Median |     p95 | Maximum |
| ----------------------------------- | ------: | ------: | ------: | ------: |
| Warm mask reversals                 |      21 | 32.7 ms | 44.2 ms | 48.4 ms |
| Warm returns to edited RAW          |      20 | 25.3 ms | 28.9 ms | 33.2 ms |

`mask-edge-gpu` checks 1/2/4-way submission and reuse of five 1536 × 1024
brush coverages. In one ordered diagnostic the uncached times were 90.7,
58.0 and 55.7 ms; cached reads were 2.5, 2.3 and 2.2 ms. The first run
includes cold setup, so this is not a controlled throughput speedup.
All output hashes agreed. Two jobs bound concurrent scratch without paying
for four simultaneous working sets for a small observed difference.
