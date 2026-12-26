# Comparing masks on an edited RAW ([#46](https://github.com/VaclavKlima/Irodori/issues/46))

The [PR #252 review comparison](edited-preview-review.md) follows this
checkpoint. It covers live raster Texture feedback, numeric mask drafts,
uncached Fit publication, native readiness and the remaining stalls.
The measurements below describe the earlier implementations.

**Mac implementation:** the [active Fit session](#implementation-boundaries)
reduced the median for [four unseen combinations](#matched-mask-eye-results-on-the-m4-pro)
from 803 to 255 ms on the final ten-click run, with zero animation
frames where all photo canvases were hidden. The
[Exposure comparison](#matched-exposure-drags-21-december-2026) separates
drag feedback from the slower full-detail result. Global Exposure with
local Texture still holds the previous photograph instead of updating
continuously. The investigation and rejected alternatives follow.

The [Navigation checkpoint](edited-preview-reuse.md#browsing-more-photos-than-the-renderer-can-retain-46)
(`8c15d68`) makes revisiting a photo cheap. It does not make a **new
combination** of visible masks cheap. The earlier seven-mask comparison
waited for the selected mask to be predicted, then alternated that pair.
That is not a test of trying different eyes while looking at the photo.

## Decision before a larger refactor

The first four uncached states in the foreground diagnostic appeared in
710–865 ms. The same user can see a different response on the very next
click: a GPU or disk return took 31–65 ms. The cost on misses is split
across worker startup, reading the full parent, processing masks, and
returning a display-ready frame. The save notification arrived in 11–23 ms.
An input queue or more finished frames alone cannot solve the first miss.

Try **one** isolated experiment: keep the pre-mask Fit pixels, projected
edge data and compiled programs across different enabled subsets. Run
the current ordered compositor from that input. Check against the same
Fit calculation from scratch, measure setup and steady-state separately,
and include display conversion. This should remove the repeated native
parent read and resampling (high confidence, about 250 ms here). Whether
it gets the _whole interaction_ near 100 ms is unknown. That is a proposed
comparison goal, not a change to any existing acceptance gate. Bound this
to one development session before starting integration, leaving native
processing, export, storage policy and the released build unchanged.
The [commercial comparison](../performance-decisions.md#commercial-references-and-fair-measurements)
is about workflow: show the comparison without waiting for committed
processing. There is no matched Lightroom timing here.

## What happens on a click

Irodori 0.3.11, macOS 27.2.1, Apple M4 Pro, 24 GiB unified memory,
Metal, Electron 44.12.1, automatic RAM and 6144 MiB GPU policy. The
isolated test used `tests/fixtures/sony-zv1.ARW` (tracked at `8c15d68`),
the HDR-source editor with **SDR output**, Fit at 2284 × 1294 physical
pixels, 88% crop, noise reduction 7/53, sharpening 35/1.4/40 and eight
overlapping brushes. Seven have shaped edges; five use Texture. The
overlay is off. No private photograph or user library is a test input.

The foreground `masked-preview-confirmation-ui` case clicks eyes
4, 4, 4, 4, 8, 6, 6, 8, 2, 2. Timing starts at the button's click event.
The first visible result is an animation frame observing the correct
revision on the edited canvas after its GPU fence, not physical scanout.
Selected steps wait for the full native presenter, the rest reverse as soon
as the preview is visible. Check every history step, the final settings and
the native stack key, not just the state of the button.

In the instrumented run `playwright-1797842001636-53097c5d-1199-4c8f-8739-166178185caa`:

| Disabled layers | Edit event | First visible | Native ready | Frames with all three canvases hidden |
| --------------- | ---------: | ------------: | -----------: | ------------------------------------: |
| 4               |      22 ms |        710 ms |     reversed |                                    80 |
| 8               |      16 ms |        817 ms |      changed |                                    96 |
| 8 and 6         |      11 ms |        865 ms |       4.92 s |                                   102 |
| 2               |      16 ms |        802 ms |       5.00 s |                                    94 |

Median **810 ms** for the four new states vs **41 ms** for the six returns.
Even the returns hid the main, early and retained canvases for 2–5 animation
callbacks. This breaks visual comparison independently of render time.
The eye became usable again in 23–59 ms on the misses. The library event
is a revision notification, not a disk-flush or physical storage clock.

| Miss stage                              | Observed time | Interpretation                                                                |
| --------------------------------------- | ------------: | ----------------------------------------------------------------------------- |
| Click to mask worker start              |     88–135 ms | Includes confirmation, scheduling, retired owners and possible child startup. |
| Read and verify working parent          |    199–210 ms | 263.68 MiB even though only visibility changed. No RAW decode needed.         |
| Upload and sample the parent            |      45–52 ms | Recreates the same 1192 × 905 linear input.                                   |
| Project edges and compose ordered roots |    182–209 ms | Includes setup, GPU waits and transfers, not just shader execution.           |
| Convert and read back the viewport      |    109–163 ms | Includes the preview histogram, validation and hash.                          |
| Worker offer to visible view            |      41–48 ms | Main checks, IPC, browser upload, presentation and frame observation.         |

Stages are ranges, not additive percentiles. Worker entry/publication
used wall-clock markers; inner passes used elapsed process clocks. Small
gaps include setup, scheduling and temporary file publication. Four
different worker PIDs started the four misses. Cancelling obsolete work
can retire the child (`PreviewProcess.run` / `retireChild`), so keeping
data in an ordinary worker-local map alone would not reproduce reuse.

The first diagnostic (`playwright-1797841855755-2ebea952-0204-4be4-acba-2f5916a9e464`)
failed the no-console-errors assertion: interrupting an idle prediction
rejected an Electron handler. The main/preload bridge now returns an error
reply like the foreground preview handler and rethrows to the existing
caller. This preserves rejection and cleanup, not a speedup. The rerun
above passed. No cancellation was disabled to collect the measurements.

## Bounded GPU replay

In `playwright-1797842138110-17329b8b-af0c-4107-9769-5429b68bb209` a
temporary probe ran in the isolated worker at the first unpredicted eye.
It used the verified, cropped, post-Detail parent from `renderMaskFit`.
One seed pass with all roots enabled populated the data. The next 16
distinct states each disabled one or two masks (zero-based disabled-bit
sets `1,2,4,8,16,32,64,128,3,33,96,132,34,72,17,68` in stack order).
Then the same states were rendered again from the same full parent with
fresh sampling, point processors and edges. Both arms used the same
already warm GPU device and display programs. No cache of finished
combinations was used. This is a fixed-order, single-device feasibility
test, not a performance guarantee.

| Worker median, 16 states | Rebuild per state | Retain Fit input, edge data and programs |
| ------------------------ | ----------------: | ---------------------------------------: |
| Parent sampling          |           39.1 ms |                                     0 ms |
| Mask work                |          101.5 ms |                                  39.0 ms |
| Display and readback     |           98.6 ms |                                  94.7 ms |
| Complete measured pass   |          240.2 ms |                             **134.2 ms** |

**44% less time inside this pass.** All 16 frame hashes and all 16
histogram hashes matched their normal Fit counterparts, and were distinct
across states. This verifies consistency with the existing approximate
Fit pass, not equivalence to native detail. The seed took 326 ms _after_
sampling. Neither arm includes the initial parent read, commit, IPC, screen
presentation or concurrent native rendering. The 134 ms number must not
be compared directly with 810 ms as an end-to-end speedup.

The reusable input was 16.46 MiB of Float32 data plus 0.36 MiB of Base64
edge data for this fixture, not a measured physical memory peak. Programs,
transient textures, atlas decoding, copies, staging and the viewport cost
extra. With explicit allowance for the retained plane and 128 MiB scratch,
the existing display planner accounted for up to 1730 MiB RAM and 851 MiB
GPU including existing reservations. No additional persistent files are
needed. Display rendering and its fence alone took 73 ms median; another
19 ms went to readback through validation and hashing. Moving only the
mask math cannot produce a sub-100 ms interaction.

## Recommendation: refactor the active preview, not the native renderer

1. **Keep the comparison visible.** On a same-photo, same-view eye change,
   keep the last displayed image and its graph together, marked as updating,
   until the matching new frame is fenced. Do not call it the new revision
   or enable editing. Retire on photo, source, framing, display, comparison
   or capability change, cancellation without a valid owner, and error.
   [PhotoPreview](../../src/renderer/src/components/PhotoPreview.tsx) invalidates
   readiness as soon as the Texture parameters diverge, and
   [useEditedView](../../src/renderer/src/hooks/useEditedView.ts) tears down its old canvas on
   a new key. Test actual continuity, not only time to a new frame.
2. **Give one active photo a reusable Fit session.** Prepare its input
   after Depth Blur, native Detail and crop, before global/local point work,
   during the first successful native preparation. Do not repurpose the
   cold pass's approximate Detail as this parent. Reuse the current
   [Fit sampler](../../src/main/gpu/interactive-fit.ts),
   [edge preparation](../../src/main/mask-edges/native.ts),
   [ordered composition](../../src/main/gpu/masked-texture-point.mjs) and
   [display](../../src/main/gpu/hdr-first-surface.ts)
   programs. Key the input by verified parent, geometry, domain, Fit level
   and processing policy. Key edges by canonical geometry and coverage
   content, not the eye or history revision. Use the existing resource
   policy before allocating; evict the single session on pressure or
   replacement, drain leases, and skip it if unaffordable.
3. **Separate cancellation of refinement from the session lifetime.**
   First try a cooperatively cancellable mask job in the existing
   [preview worker](../../src/main/preview-worker.ts):
   while comparing, prioritize the latest confirmed view and postpone
   starting expensive native work until the interaction pauses. Keep one
   foreground owner, cancel superseded jobs and retain the forced shutdown
   path. Never coalesce accepted history entries. Verify photo, revision,
   request, ordered settings, display generation and viewport again before
   publication. The GPU/disk hit path stays first. Do not wait on a new
   full-grid validation just to draw the verified proxy.
4. **Measure before moving presentation.** A projected first milestone
   is 200–300 ms for new Fit combinations, not a measured promise. If
   presentation still dominates, test sharing the display-side WebGPU
   programs and keeping output on the browser GPU rather than transporting
   a 22.55 MiB half-float viewport on each click. Keep native modules out
   of Electron. Preserve the existing precision, content histogram and
   failure policies. A separate display worker is only justified if draining
   the single owner still limits input and the extra device can be admitted.

Do not pre-render every subset (256 for eight masks, about 5.6 GiB at
this viewport) or subtract an independently rendered mask. A lower root
changes the pixels entering each later Texture operator; ordered composition
and selection outside the Texture union must survive. Keep native processing,
editing authorization, capture/export and exact caches independent. A new
full-resolution checkpoint per root or a tiled rewrite would spend much
more memory or require proving neighborhood and boundary equivalence,
without solving the measured delay before the first Fit.

Start with one Fit-only vertical slice on the above fixture, not a general
renderer migration. Recheck peak admission, refusal, cancellation during a
running native pass, revision conflicts, Undo, target changes, device loss
and unchanged native output against the no-session control. Require no blank
frames during a valid same-view comparison, no regression on warm returns,
and report click-to-visible and native completion separately. Manual zoom,
sampled ranges, generated bases, HDR presentation and other devices require
separate evidence; do not extend the proxy to them by assumption.

The first implementation decision is whether to budget a few engineering
days for this Fit slice and its cancellation tests before pursuing faster
full-resolution editing. Stop if the extra work harms warm returns, changes
native output or cannot be admitted safely. If it misses the interaction
goal, use the measured stage breakdown to decide whether to move presentation
to the browser GPU; do not start a parallel production rendering backend.

## Mac implementation decision

The external review was of `563d69d`, not this branch. Its global-draft
hypothesis is testable: `useEdits` resolved the entire stack on changes to
authored settings, and snapshot/atlas work was coupled to per-frame controls.
Measure that in the real renderer, separately from eye changes. Its proposed
native Texture rewrite starts from an older implementation: this branch
already does one Z-layer coverage probe with small flags, a single atlas,
GPU-resident ordered composition and union, and one optional lower prefix.
There is no full RGBA readback per coverage probe to remove here.

Spend this iteration on separating mask ownership from global controls
and on the active Fit session supported by the replay, not on changing
photographic math. Preserve the existing Mac arithmetic and admission
limits. Compare matched pointer paths, cancellation, hidden frames,
normal-quality handoff and history against the Navigation code. The goal
for unchanged coverage is no repeated payload work, not just fewer
accepted pointer events. Tile invalidation cannot avoid recoloring a
global Exposure change. Depth Blur, saving and export optimizations need
separate bottleneck evidence and are not part of this intervention.

### Implementation boundaries

- The renderer detaches the accepted stack, chunks and generated bases.
  Resolution is shared only while the photo and all three immutable
  inputs match. Local drafts, range planes and prepared coverage still
  have independent owners. The two presenters use the same one-entry
  [packing and atlas plan](../../src/renderer/src/preview/preview-mask-plan.ts).
  Global controls do not invalidate coverage. Replacing a plane still
  validates it; matching hashes with different bodies are not a cache hit.
  The ordinary processing, IPC and history snapshots remain independent.
- The [mask preparation worker](../../src/main/processing/mask-stack-preparation.ts)
  keeps **one** verified Float32 mip from the post-Detail, post-crop
  parent, before exposure or any mask. An initial RAW/Detail job can
  publish a quick result; the subsequent native mask job primes this
  session without sending another view. A compatible new request runs
  the ordered compositor and display pass **before** reading the full
  parent. Native processing always authenticates the file again, and
  only its receipt can authorize editing. Neither the Fit calculation
  nor the cache format for finished pixels changed.
- A session requires spare managed RAM for the 32 MiB mip limit plus a
  conservative 128 MiB allowance for projected edges (32 MiB encoded
  limit, with string and workspace overhead). Existing native scratch,
  live presentations and temporary work are charged separately. This
  **160 MiB reservation is not an allocation or a measured RSS peak**.
  An empty or declined session costs native work nothing. Before native
  edge preparation the worker budgets the retained planes, not the full
  allowance, and drops the session if those planes would crowd out the
  canonical edge grid. On completion or cooperative cancellation it
  reports retained image bytes, including the native prefix, to main for
  independent admissions such as export. There are no new persistent files.
  The session ends on source replacement, unrelated worker work, tighter
  admission, shutdown or the existing idle timeout.
- Supersession cancels a single identified job, not its owning process.
  The next job waits for both the terminal cleanup receipt and any Fit
  publication to drain. Worker faults, publication errors and failure
  to drain within the two-second cancellation grace retire the child.
  No accepted history operation is dropped.
- An eye intent may hold a previously presented Fit only on the same
  photo, source, framing, recipe apart from root visibility, and display.
  The other canvas is charged before drawing and becomes visible only
  after a matching confirmed GPU completion. For a raster global gesture
  with ordered Texture, the original WebGL drawing buffer can stay
  visible across release while the next committed recipe is prepared.
  These holds are **Updating mask…**, not a new preview or a source for
  sampling. The slider does not yet recolor a Texture result during drag.

The session is not an edited-mip display replay service: a target change
can reuse the linear **input**, but does not resubmit an in-flight Fit
for a new target. The [display ramp](#monitor-changes-during-an-in-flight-fit)
remains separate. No comparison to Lightroom speed is implied.

### Matched mask-eye results on the M4 Pro

**Final build:** after correcting the [display precondition](#mac-validation-notes),
the paired HDR navigation → SDR eye rerun measured **255.4 ms** median
for new combinations (305.9, 266.0, 223.1, 244.9 ms), **36.8 ms** for
returns (24.3–71.2 ms), no hidden frames and a single target generation
throughout all ten clicks. The two measured new native completions took
3.55 and 4.35 s. This is a **68% reduction** on new combinations from
the Navigation baseline, not a 68% speedup of the native renderer.

**Earlier matched integration run:**
The same ten clicks, settings and viewport as [the original
diagnostic](#what-happens-on-a-click), with no wait for prediction.
`playwright-1797859374439-47431bae-0da2-4266-9a22-d71a33bd3e70` used
the Navigation renderer. `playwright-1797860224622-78ce6aaa-4469-479a-adc5-f54c021302bb`
used the active session, cancellation protocol and two-canvas handoff.
These are application measurements, not the earlier isolated replay.

| Click → first matching visible result                         | Navigation | Refactored |
| ------------------------------------------------------------- | ---------: | ---------: |
| Disable 4                                                     |     745 ms |     322 ms |
| Disable 8                                                     |     851 ms |     256 ms |
| Disable 6 with 8 off                                          |     801 ms |     224 ms |
| Disable 2                                                     |     806 ms |     287 ms |
| Median of four new combinations                               | **803 ms** | **272 ms** |
| Median of six cached returns                                  |      41 ms |      39 ms |
| Animation frames with no photo canvas visible, all ten clicks |        382 |          0 |

About **66% less waiting** on misses in this pair. Four misses are
not enough to characterize a tail. This is still above the proposed
250 ms median and far from instant. Native readiness on the two misses
where the test waited was 5.06 / 5.07 s before and 3.88 / 4.60 s
after. All ten history records, final settings and final native stack
identity matched the intended toggles. The continuity check observes
canvas visibility, not every displayed pixel or physical scanout.

The [GPU check](../../tests/mask-edge-gpu.spec.ts) primes a post-crop
session, changes visibility under both SDR and HDR targets and compares
the resulting bytes and histograms to fresh Fit calculations. Parent
replacement forces a new read. The [native check](../../tests/masked-texture-production-gpu.spec.ts)
also deliberately corrupts the working file after priming to verify that
the provisional path cannot authorize a damaged native result.

### Matched Exposure drags, 21 December 2026

The [new foreground cases](../../tests/masked-navigation-native.spec.ts)
use the navigation fixtures above and the tracked flamingo JPEG. Irodori
0.3.11 on macOS 27.2.1, Electron 44.12.1, M4 Pro, 24 GiB, Metal, DPR 2,
1440 × 900 content, 1564 × 1558 canvas, Fit, Console closed, SDR output.
A–C are WebGL2 on 2344 × 2708; D is the WebGPU HDR-source presenter on
5422 × 3622 with the reference arithmetic. Default resource policy,
already prepared sources, warm pipelines and coverage. No inference or
decode in the drag interval. A is unedited, B uses four masks including
the bird selection and no Texture, C adds local Texture +25, D uses
the Sony RAW with a feathered luminance range.

Matched diagnostic runs `playwright-1797859771274-a4eca59a-a00c-4258-8345-ca4c23d7eae1`
(Navigation `8c15d68` plus the investigation changes) and
`playwright-1797860668951-5ed60746-9a55-4dfc-b7a8-fc52506e7d00`
(refactored) used the same temporary function counters and JS probes.
These probes can affect timing, particularly while scanning large strings.
The [observer](../../tests/masked-exposure.helpers.ts) times trusted
range input through a matching GPU-completed draw and following animation
frame on the renderer clock. This is not scanout. Two mirrored 48-move
drags with reversals, scheduled at 60 Hz per case. All delivered 96 inputs;
the median gap was 16.7 ms except D before (25.6 ms). No render pacing.

| Case | Visible responses / 96, before → after | Observed updates/s | Input → visible ms p50 / p95 / p99 / max              | Longest silence ms | Last input → normal ms (both drags) |
| ---- | -------------------------------------- | ------------------ | ----------------------------------------------------- | ------------------ | ----------------------------------- |
| A    | 94 → 84                                | 59 → 53            | 18.7 / 19.1 / 19.2 / 19.2 → 18.3 / 19.7 / 21.2 / 21.2 | 28 → 41            | 142, 132 → 142, 141                 |
| B    | 53 → 85                                | 32 → 53            | 19.0 / 20.0 / 28.3 / 28.3 → 18.6 / 19.6 / 20.6 / 20.6 | 318 → 68           | 227, 225 → 252, 241                 |
| C    | 0 → 0                                  | 0 → 0              | none → none                                           | 788 → 797          | 1792, 1808 → 1776, 1835             |
| D    | 20 → 16                                | 6 → 10             | 242 / 264 / 270 / 270 → 108 / 113 / 113 / 113         | 255 → 103          | 264, 276 → 342, 358                 |

Coalesced or still unpublished at release: A/B 0, C 96, D 76 → 80.
Draws superseded before the following observation don't count as visible.
The D gestures finished in about 0.8 s each instead of 1.7–1.8 s because
the event loop was not blocked as often. There were fewer observed frames
but better cadence. Gaps between observed responses at p95 were 27 → 34 ms
for A, 109 → 18 ms for B and 187 → 96 ms for D. History events took
3.7–8.3 ms before and 3.7–12.1 ms after pointer release. Each gesture
committed once; one Undo restored the original settings and displayed
pixels. All eight final image hashes matched across builds (WebGL canvas
PNG, or a center window crop for WebGPU, outside the timed interval).

| Work during both warmed drafts              | A     | B       | C       | D       |
| ------------------------------------------- | ----- | ------- | ------- | ------- |
| Stack resolutions                           | 0     | 96 → 0  | 96 → 0  | 96 → 0  |
| PNG validation calls                        | 0     | 648 → 0 | 96 → 0  | 44 → 0  |
| Encoded-payload clones                      | 0     | 96 → 0  | 96 → 0  | 212 → 0 |
| JSON serializations containing PNGs         | 0     | 288 → 0 | 288 → 0 | 288 → 0 |
| Atlas plans with masks                      | 0     | 138 → 0 | 0       | 22 → 0  |
| Geometry packs / atlas layer decodes        | 0 / 0 | 0 / 0   | 0 / 0   | 0 / 0   |
| Edge/range requests / full preview requests | 0 / 0 | 0 / 0   | 0 / 0   | 0 / 0   |

This was **not** a fresh GPU atlas upload per event. Raster B did 96
`texImage2D` calls to allocate histogram storage, now reused; 96
histogram reads remained necessary to reflect changing colors. The RAW
serialized about 1.61 billion characters of mask-bearing JSON per drag
before the change. These are string lengths, not disk or GPU traffic.

This is not whole-goal acceptance. A did not improve, B's release was
slightly slower, D still missed the 33 ms p95 target and its release
was slower. In D the GPU-completed draw still took about 100 ms. Measure
tile evaluation, status fences and the release queue separately before
changing arithmetic or quality. C never applied new Exposure to stale
Texture. Both measured gestures kept a photo visible through the handoff,
but a correct interactive Texture draft remains unsolved; the next useful
test is a compatible reduced ordered preview before exact processing.

### Mac validation notes

The instrumented comparison builds were disposable. The normal application
contains no study probes or environment selectors. The permanent checks
include instrumented immutable snapshots, held worker cancellation, stale
responses, damaged assets, native admission refusal, Undo/Redo during
a delayed refresh, and full-quality handoff. The foreground harness still
checks for encoded clones, serialization and WebGL uploads during the
gesture. Its unusual Texture case requires the original rendered canvas
to remain visible into the handoff and forbids new global controls on the
old Texture result.

The first check exposed an outdated synthetic histogram request: the
test was passing an array instead of the new plan. The corrected test
still verifies mapped-buffer cleanup and supersession, and fails fast if
the expected readback never starts. The 21-target foreground run
`2026-12-21T13-48-29.528Z-check-sqvJ1x` then passed 1,278 cases with
36 Linux-only skips but failed one eight-mask observation: it did not
see a matching dedicated Fit canvas before native readiness. The exact
rerun passed. After the worker memory and Undo changes, the nine-target
foreground check `2026-12-21T14-01-27.062Z-check-RCejIp` passed 1,258
cases including packaged startup, RAW import, Split, edited export and
restart. It had 36 Linux-only skips and the same one failure. Both checks
exceeded 60 seconds (564 s and 466 s respectively); hardware work was
serial. The second exact rerun also passed on its own.

Running just the six-photo HDR case and **then** the SDR eye case
reproduced the problem. A display probe recorded a P3 → sRGB change at
14,633 ms on the renderer clock. At 14,730 ms the starting native
canvas still carried the previous target (generation 3, not 4), with
no eligible retained view. The first click therefore had nothing safe
to hold and the reversal had no current-target cache entry. The test
now requires a visible, normal, completed starting draw of the requested
revision **and display generation**. It does not wait for speculation,
accept a native-only return or allow obsolete primaries. Every early
frame must match that starting generation. This isolates same-display
performance, not continuous handoff across an actual target change.

The corrected pair `playwright-1797862384482-0dea0b24-5610-47d7-a681-8899b0aa931d`
passed both cases in sequence (48.8 s + 29.8 s), including six same-target
returns and six restart hits at 60–68 ms. Across the two foreground
selections and this focused rerun, the latest result per distinct case
was **1,280 passed and 36 Linux-only skips**. This is not a single clean
full-suite invocation. Type checking, lint, formatting, build, isolated
packaged workflow and the Sunflower layout checks passed. The local
ad-hoc signed Apple Silicon candidate was verified with `codesign --verify
--deep --strict`; no install, release or other-platform testing.

The 21-target run's six-photo selection measured 739–877 ms cold and 59–61 ms
on the return lap, then 59–68 ms on the restart lap (12/12 Fit-cache
hits). Direct restoration fenced at 244 ms. One display-transition photo
needed a new Fit. The single cold eight-mask RAW appeared at 874 ms
and reached editing at 12.39 s, against 11.24 s for native-only. With
saved Depth Blur those numbers were 1.03 s, 8.47 s and 7.40 s. This
measures the cost of the whole optional path, not just session setup.
The same six-photo test still cannot promise immediate feedback during
an active monitor ramp. No saved `IRODORI_PREVIEW_BASELINE` was available
for the separate 15% uncorrected-preview regression gate.

### PR integration with HEIC (0.3.13)

The Interactive measurements above are from the 0.3.11-based checkpoint
`78dc4e5`. Integration `de8916d` preserves the newer HEIC diagnostics
and uses `authoredGainMap` to keep authored JPEG and HEIC renditions
out of the scene-linear RAW cache, lookahead and Fit paths. Neither
the rendering arithmetic nor the display target checks were relaxed.

On the same Mac, `2026-12-21T14-40-44.037Z-check-OBo5in` ran
`hdr-presentation-cache`, `heic`, `hdr-jpeg-ui`, `full-previews`,
`masked-preview-confirmation-ui` and `sunflower-fidelity` in the
foreground. **1,213 passed, 1 failed, 36 Linux-only skips** in 288 s.
All six HEIC tests, authored HDR JPEG presentation and the layout checks
passed. The eight-mask test caught a second timing of the transition:
the starting display and canvas agreed on generation 3, but a subsequent
eye result was already on generation 4. The exact isolated rerun passed.
On macOS, when Playwright explicitly requests sRGB, the comparison now
waits for the actual sRGB target and its completed draw before the first
click. It still requires one generation and zero hidden frames throughout
the series. This is a measurement precondition, not a production override.

The corrected HDR navigation → SDR eye pair
`playwright-1797864424275-41d9331c-8fa7-4b8a-89f0-9f335c526bcb`
passed in sequence (47.0 s and 30.2 s). The six RAWs took 736–857 ms
cold and 65–70 ms on the two return laps (12/12 Fit-cache hits, including
restart). All ten eye changes used display generation 4, with zero hidden
frames. The four misses took 307.7, 260.1, 221.8 and 276.5 ms (median
**268.3 ms**); the six returns took **37.3 ms** median. Native readiness on
the two measured misses was 3.62 and 4.50 s. These results are a separate
integration sample, not a replacement for the matched checkpoint comparison.
The six-target selection and the focused rerun cover 1,214 distinct passes
and 36 Linux-only skips. The full selection was not repeated after the
test-only change.

## Investigation verification (before implementation)

The committed Navigation checkpoint does **not** contain the experiment.
The [eight-mask foreground case](../../tests/masked-preview-confirmation-ui.spec.ts)
is the repeatable UI measurement. The GPU replay and its file instrumentation
were temporary and removed before running the registered targets.

`2026-12-21T08-39-03.802Z-check-6rrPZc` ran `masked-preview-confirmation-ui`,
`full-previews`, `masked-texture-preview-gpu` and `workspace` in the
foreground. The eight-mask case passed with 819 ms median for unseen
combinations and 37 ms for returns. Every edit was present and the final
native stack key matched the initial one. The overall run failed: 1,213
passed, one failed, 36 Linux-only skips, 278.56 s. The separate six-photo
test assumed an unchanged display, but its first photo was rendered in HDR
and the next five in SDR. The original rerun reproduced it. Waiting on the
raster before the first RAW did not prevent that switch. It is correct to
reject an HDR entry when the display has fallen back to SDR.

The six-photo case was requesting HDR under Playwright's
[forced sRGB profile](../hdr-diagnostic.md#run).
The display reported P3 / HDR at 1.2× headroom and then sRGB / SDR at 1×.
A diagnostic transition lap confirmed that **only** the first photo
needed another Fit and all six then hit. Direct restore still failed its
visibility check in that run. Use the existing `hdrDisplay` fixture for
this case, record the real output characteristics, and check that any
mid-lap output change invalidates only affected views. Both the return
and restart laps still require six hits. This changes neither production
display selection nor the cache key.

### Monitor changes during an in-flight Fit

The real HDR harness exposed an additional limitation on the M4 Pro.
On the first extended canvas, macOS raised the reported headroom from
1.20× to 11.15×, staying in HDR / P3. A diagnostic listener recorded
19 target changes in 1,738 ms (median interval 92 ms). While switching
straight to the second RAW, its only Fit offer arrived at 834 ms for
generation 2, by then obsolete. The UI reached full resolution without
a matching early frame. The first run and its diagnostic rerun failed
the early-view assertion. This is separate from the steady SDR eight-mask
measurements, and it can affect real HDR navigation.

[useFullPreview](../../src/renderer/src/hooks/useFullPreview.ts) freezes
the optional viewport per native request; headroom changes within the
same mode don't restart that source request.
[useEditedView](../../src/renderer/src/hooks/useEditedView.ts) correctly
rejects the obsolete display-encoded pixels. **Do not relax that check.**
Preserve the linear edited mip in the proposed session so that only the
latest target conversion has to run again. Test an actual transition
while a second request is in flight separately from same-target reuse.

The corrected cache-only rerun `playwright-1797843176093-9e3d17b2-9054-4891-b959-041c349e3f63`
passed in 46.5 s. After measuring the first HDR selection, the test
waits for a 500 ms interval with no display generation changes, still
before native readiness. The transition lap had one required redraw
(800 ms) and five hits. The same-target return lap had six hits at
59–61 ms, direct restore fenced at 237 ms on the renderer clock, and
the restart lap had six hits at 59–68 ms. No duplicate Fit was offered
on the restart lap. This isolates reuse, **not** a fix for switching
during the ramp. The four-target run was not repeated; the latest result
per case is 1,214 passes and 36 Linux-only skips. No new app was packaged.

On Bazzite x64, repeat the four foreground targets on RX 7900 XTX and
Radeon 610M under [#46](https://github.com/VaclavKlima/Irodori/issues/46),
including a display change during preparation. Record the actual adapter,
target sequence, edit-to-frame timings and hidden frames. Linux performance
and physical HDR appearance remain unverified.
