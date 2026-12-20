# Edited RAW navigation and mask comparison

This is the edited-photo activation work in [#46](https://github.com/VaclavKlima/Irodori/issues/46),
not the earlier slider cadence study or [pan/zoom](masked-navigation-performance.md).
The interaction clock starts at selection or the eye button and stops at the
first visible **matching edited view**. Native editing readiness and histogram
publication are separate. A cold photo or a new spatial recipe can still take
seconds; a preview that cannot be identified must not be used to hide a miss.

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
- When available, the existing fenced half-float recovery plane provides a
  persistent Fit view after a quiet interval. Main stores checksummed files
  in the local preview cache, not the photograph's folder. Individual views
  are limited to **48 MiB**; the tier gets at most **one quarter of the existing
  2 GiB** disk budget and must yield to pinned and foreground work. At
  2048 × 1200 physical pixels a frame is 18.75 MiB. Five such frames fit in
  the GPU allowance, or 27 in the disk allowance, before other constraints.
  A restart can reuse the same physical display characteristics even though
  live generation numbers are session-local. A target change cancels an
  in-flight presentation.
- Idle lookahead considers one alternative, not all combinations: the
  selected mask with its enabled flag reversed, or a nearby photograph at Fit.
  It uses a read-only frozen request and the normal renderer. It cannot change
  selection, write history or publish histogram results. Foreground activity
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
Only a foreground, supported sensor RAW **source miss** with active Detail or
masked Texture requests this pass. It runs before native readback, not in
another decoder or a second full-resolution worker. It is not a fallback from
a failed GPU job. A reusable parent, retry, Before/Split, manual zoom, HDR
ranges, crop framing, sampled range masks, upscaling, retouch, depth blur,
merge and authored JPEG retain their ordinary paths.

1. Borrow the corrected linear Rec.2020 texture after the RAW GPU fence.
   Apply decoder orientation and the committed crop to the sampling grid.
   Average premultiplied samples at the ordinary Fit mip, levels 1–4, capped
   at 2,097,152 pixels. This is not a camera JPEG.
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
cache entry, editing authorization, histogram, sample or export input. The
same native job continues after the loan. The tradeoff is extra work before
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
