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

## Diagnostic evidence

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
with Lightroom or a guarantee for a never-rendered photo. We deliberately
did not replace native Texture with a scaled proxy: its frequency bands
and feathering depend on native pixel neighborhoods.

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
