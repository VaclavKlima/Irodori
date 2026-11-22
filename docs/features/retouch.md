# Retouch prototype

[Issue #119](https://github.com/VaclavKlima/Irodori/issues/119) covers removing
objects and filling selected regions on opaque SDR JPEG and PNG.
[Issue #136](https://github.com/VaclavKlima/Irodori/issues/136) adds single
supported Sony ARW photos with scene-linear HDR working data. Turn on the
prototype in Editor → Retouch on Apple Silicon. Saved repairs remain available
with generation switched off.

## Editing a repair

Start with Brush, Select object, or Use for retouch from Masks. Paint, Erase,
and Feather work on a Retouch draft. An existing adjustment mask supplies
copied coverage. Protect has separate coverage and takes precedence after
feathering. Remove has a default instruction. Fill requires one.

Review inputs shows the exact square crop and the guide sent to Codex. The guide
uses red for effective replacement coverage and green for protection. Generate
runs one job using the dedicated Irodori ChatGPT sign-in and that account’s
Codex allowance. For a manual repair or a proposal handed off to the Editor,
Generate and Apply each require a click.

Retouch accepts stable Codex CLI releases from 0.170.x through 0.179.x. Before
each job, Irodori checks the installed CLI's available features and verifies
the isolated App Server configuration and workspace.

Review the current edit and candidate in the same viewport at Fit or 100%.
For Sony RAW, choose SDR in the photo viewer for matched review. The photo keeps
its HDR working data and export eligibility after Apply. Refine coverage and preview again, regenerate with another approval, or
discard. Apply becomes available when the matching candidate preview is
presented. Applied repairs can be renamed, shown, hidden, removed, or reopened
with their saved pixels. Apply and saved changes enter the photo’s Undo/Redo
history.

[Match surrounding color](https://github.com/VaclavKlima/Irodori/issues/138)
runs automatically on each newly generated candidate. It estimates a local
color and brightness correction from the disclosed crop. It compares suitable
pixels just inside each repair edge with the smooth original surface beside it.
The edge fit must improve the match on separate samples. Small residual
corrections can taper into individual edge neighborhoods when the broad fit
leaves different brightness shifts along a single border. The toggle compares
both appearances using the same generated pixels. If the surroundings provide
too little evidence, the panel explains why and keeps the generated candidate
available. Apply saves the reviewed result. Generate a new candidate to update
the color match on a saved repair.

## Console Retouch

An explicit request in the managed Console can generate and apply one repair
on the active Editor photo. The request freezes the photo and its confirmed
revision. The agent first inspects the exact context crop and coverage guide,
checks that the repair covers the intended subject and that nearby details are
protected, and can adjust the draft before generation.

For a pedestrian or another discrete object, **Inspect region** locates the
subject. The Console can start with a detected silhouette, paint missed areas,
erase excess coverage, and add a small feather on the draft. Protect has its
own brush and feather controls. This keeps visible crosswalk stripes and curb
segments available as references and avoids a separate saved mask or edit.

The agent runs one isolated Codex job and compares the current edit with the
unapplied candidate in the same native-size SDR region. This uses the
production rendering path, with the same framing, edits and color matching
that the repair will use. It can inspect smaller seam regions at native size.
Apply requires the full repair comparison, a current review token and a
positive assessment of the requested result, edge blending and surrounding
detail. An accepted repair adds one undoable edit. When the review fails, the
agent reports the visible issue and leaves the photo as it was. Ending the
request cancels or discards its unfinished draft. The Console asks the
photographer to finish or discard any open manual Retouch draft first.

For example, select the problem area with **Inspect region**, then ask
“Remove the window reflection in this region. Check the coverage, the left
edge and the sky color before applying.”

On Apple Silicon, the trusted prompt hook, managed MCP connection and shared
Retouch service passed isolated end-to-end cases with a test generator. The
JPEG and Sony ZV-1 RAW cases verified the actual guide and matched native
frames, exact sampled outside and Protect pixels, review refusal, one
generation and one Undo. The RAW case retained the HDR master and exported
an HDR gain-map JPEG. The focused Console and Editor run recorded 1,108
passes, zero failures and 34 Linux-only skips in 120.5 seconds. The final
direct JPEG and RAW cases passed in 5.5 and 19.4 seconds respectively.
Photographic judgment by a signed-in model remains a live review.
[Focused verification](../../artifacts/verification/2026-11-19T12-18-55.223Z-check-JpRpS7/summary.md),
[Sony RAW case](../../artifacts/verification/playwright-1795090967152-596b0c11-e7ec-42f8-b525-f2d309c67030/playwright/summary.json)

The later Console coverage refinement passed the isolated JPEG and Sony RAW
cases. Both checked painted, erased and feathered coverage in the disclosed
guide and sampled unchanged erased and protected pixels in the rendered pair.
The Mac agent-policy and Retouch lifecycle run recorded 1,093 passes, one
cancellation-fixture timing failure and 34 Linux-only skips in 157.1 seconds.
The exact cancellation case passed in a 2.8-second rerun.
[Focused verification](../../artifacts/verification/2026-11-19T13-17-16.698Z-check-E2FkEL/summary.md),
[Cancellation rerun](../../artifacts/verification/playwright-1795094414850-4c0de6fb-d860-4c71-a9b2-2aa287a4d165/playwright/summary.json)

### Experimental alignment cues

An explicit guide test can add up to 12 straight alignment cues in canonical
coordinates. Blue is drawn only inside the existing replacement coverage.
The original context PNG, red replacement values and green Protect values
are preserved. The isolated generator still receives two hashed inputs.

One signed-in trial on a private Sony RAW street scene kept the same context,
repair and Protect coverage and supplied both measured edges of five stripes.
The matched native SDR review used the production Dawn blend and the existing
point renderer. Across 55 visible edge measurements inside the mask, mean
distance from the expected continuation increased from 1.5 px for the
previous candidate to 6.9 px for the guided one. The candidate still showed
broken joins and the pedestrian outline. It was not applied. This approach is
available for explicit experiments and stays out of ordinary Retouch requests.

The Mac `agent-policy`, `retouch-provider` and `retouch-lifecycle` targets
verified cue validation, exact red and green pixels, two approved inputs,
guide-hash checking, Protect, one Undo and RAW HDR export. All six stages
passed with 1,094 test passes, zero failures and 34 Linux-only skips in
111.0 seconds. [Local verification](../../artifacts/verification/2026-11-19T13-52-52.329Z-check-eStfek/summary.md)

## Rendering and ownership

[Issue #137](https://github.com/VaclavKlima/Irodori/issues/137) extends the
native crop to 3,072 pixels per side. Crops through 1,024 pixels per side use
native resolution. A larger crop and its guide are sent as two 1,024-pixel
squares for one generation job. The Editor discloses the input and native
placement sizes. The candidate is enlarged on the native grid, so fine
texture within the generated area can look softer at 100%. The native
coverage, protection and RAW source stay on their original grids.

A candidate must be an opaque square PNG at least as large as the disclosed
input, at most 2,048 pixels per side, and at most 16 MiB. The short-lived App Server runs with
the qualified Codex CLI build, a private workspace containing the two disclosed
PNGs, one active job, and a 120-second deadline. Irodori checks the thread, turn,
reference paths and hashes, and decoded artifact before publishing one
candidate. One approved job can use multiple provider calls.

Drafts are bound to the active photo and confirmed source revision. Navigation,
new edits, removal, timeout, and shutdown fence late work. Applied candidate
pixels and canonical coverage enter the catalog in the same transaction as
history. One Dawn blend composites repairs in creation order in linear sRGB
before detail, crop, and color. A zero effective-coverage pixel preserves
the stage’s incoming value exactly. Preview, saved versions, restart, and
accepted SDR export read the saved pixels.

For single Sony RAW, Irodori samples a bounded crop from the lens-corrected
working image onto the canonical grid. Codex receives the disclosed SDR sRGB
crop. A per-crop logarithmic brightness mapping limits and encodes the scene
values for this PNG. An accepted repair keeps that mapping with the patch and
coverage. The shared Dawn stage maps the generated pixels back to scene-linear
Rec.2020 and composites them before detail, crop, and grading. The existing green
lens mapping registers the patch with the current corrected image. Zero
coverage preserves the incoming scene samples exactly. Both the SDR output and
the HDR gain-map output use the same repaired working image.

The generated area is bounded by the recorded scene peak and sRGB gamut of
its input. The photographer can use Protect to preserve nearby detail. Authored
HDR JPEGs, HDR merge masters, and other RAW families require their own source
qualification.

## Device and quality scope

On Apple M4 Pro with macOS 26.7 (25G229), Node 24.8.0, and Codex CLI 0.170.0,
the production provider used the dedicated ChatGPT sign-in and verified both
approved file hashes for each candidate. The two opaque 1,254 × 1,254 PNGs
were composited by the production Dawn stage. The local comparison boards
show the original on the left and Retouch on the right.

- **Mug fill** took 31.4 seconds. The waterline and reflections follow the
  inside of the rim at Fit and 100%. The rim, handle, and cloth retain their
  original appearance. The water surface is slightly smooth. All 1,194,487
  zero-coverage pixels were preserved exactly. [Receipt and comparison boards](../../artifacts/research/generative-retouch/live-prototype-api/qualified/mug-fill/)
- **Flamingo removal** took 35.3 seconds. The upright bird, legs, and toes are
  removed and the water reads cleanly at Fit. At 100%, an angular transition
  remains across the feeding bird’s chest and neck, and the filled foreground
  dirt has a smaller texture and tone join. All 1,521,344 zero-coverage pixels
  were preserved exactly, including the 105,240 fully protected pixels.
  [Receipt and comparison boards](../../artifacts/research/generative-retouch/live-prototype-api/qualified/flamingo-remove/)

In a separate signed-in run with a synthetic 64 × 64 crop, Codex acknowledged
the interrupt after image generation started. The turn reported interrupted
and emitted no completed image. Irodori finished cancellation in 9 ms on
that run and removed the private job directory. The loopback run tested a
late provider body after interruption and received no completed candidate.
Direct references outside the workspace and symlinks to them reached zero
image endpoints in the loopback isolation tests. [Signed-in cancellation receipt](../../artifacts/research/generative-retouch/live-prototype-api/live-cancellation.json), [loopback cancellation receipt](../../artifacts/research/generative-retouch/codex-cancel-loopback.json), [file-isolation results](generative-retouch-feasibility.md#approved-job-and-file-boundary)

Retouch stays opt-in while the overlap seam is unresolved.
[Linux x64 qualification · issue #135](https://github.com/VaclavKlima/Irodori/issues/135)

On the same Mac, the installed Codex CLI 0.171.0 passed the isolated App Server
loopback test in 29.2 seconds. The approved edit returned both reference hashes
and the expected PNG. Direct and symlinked outside-file references sent zero
image requests. The loopback used a synthetic account and a mock image endpoint.
[Local receipt](../../artifacts/research/generative-retouch/codex-0.171.0-loopback.json)

## Mac verification

The focused foreground run covered the Retouch provider, Dawn composite, Editor
lifecycle, and Sunflower UI at 1100 × 700 with Console open. It also covered
inspection MCP, checkpoint storage and models, and the existing mask migration
models. The isolated Editor cases used synthetic candidates via the normal
Codex provider boundary. They verified copied mask independence, Apply, undo
and redo, named-version restore, a cache-cleared restart, straightened preview,
frozen SDR export, and rejection of matching late results.

All eight stages passed in 73.2 seconds. The runner recorded 1,102 passes,
zero failures, and 34 skips. It returned exit 2 for platform-only tests
unavailable on macOS. [Local verification summary](../../artifacts/verification/2026-11-19T09-34-56.525Z-check-2xrlOG/summary.md)

## Single Sony RAW qualification

On Apple M4 Pro with macOS 26.7 (25G229), a tracked Sony ZV-1 compressed ARW
completed Generate → Apply with a deterministic provider candidate, then
survived Undo/Redo and a cache-cleared restart. Both frozen SDR JPEG and ISO
21496-1 HDR gain-map JPEG exported from the persisted repair. The managed RAW
still matched its import hash. The native Editor presented a settled
comparison at 100% in SDR and applied the repair to the HDR edit. Independent
Dawn tests covered lens registration, protected and zero-coverage pixels,
and byte-identical frozen SDR output from cached and cold working sources.

The combined run recorded 1,096 passes, zero failures, and 34 Linux-only skips
in 106.3 seconds. All eight stages passed. The runner reported exit 2 for
the Linux-only skips. The strengthened 100% foreground case passed in a
focused rerun. These checks use a deterministic candidate and leave the
photographic quality of a particular reflection removal to review in the
Editor. [Local verification summary](../../artifacts/verification/2026-11-19T09-56-11.800Z-check-qK8k7g/summary.md)

## Larger regions on Apple Silicon

The foreground Sony ZV-1 RAW check prepared a 2,868 × 2,868 native square
and disclosed the exact 1,024 × 1,024 crop and guide before Generate.
One deterministic candidate was reviewed at 100% and applied to the HDR
edit. Lifecycle checks retained the input scale and native placement through
Undo/Redo, a cold restart and frozen SDR/HDR export. The GPU reference
verified scaled pixel-center placement and exact zero-coverage source
values. No live photographic quality claim follows from these deterministic
candidates.

The six targeted suites and cheap checks recorded 1,096 passes, zero failures
and 34 Linux-only skips in 112.5 seconds. All eight stages passed. The runner
reported exit 2 for the Linux-only skips. [Local verification summary](../../artifacts/verification/2026-11-19T10-11-04.592Z-check-FQSGVM/summary.md)

## Match surrounding color verification

The Mac Editor check used a deterministic generated candidate with a known
color shift. Matching changed the presented candidate at 100%, and turning
it off restored the original candidate pixels. Apply remained explicit.
Opening a saved repair retained its accepted appearance. A newly generated
candidate is required to start a color match.

The scaled Sony RAW lifecycle saved a match, restored it through Undo/Redo and
a cache-cleared restart, then exported SDR JPEG and HDR gain-map JPEG from the
same accepted settings. One provider turn supplied the candidate. The shared
Dawn test preserved the incoming pixels outside coverage and under full Protect
exactly. The fitter checks cover aligned SDR and HDR examples and refusal with
insufficient evidence.

The focused run recorded 1,102 passes, zero failures and 34 Linux-only skips in
120.0 seconds. All eight stages passed. The runner reported exit 2 for the
Linux-only skips. [Local verification summary](../../artifacts/verification/2026-11-19T10-43-08.977Z-check-f8bcNY/summary.md)

### Automatic matching and edge refinement

The local worker compares reliable generated pixels just inside the repair with
stable original pixels just outside it. It excludes the repair's original
pixels and protected pixels from the reference and uses the existing exterior
fit when the boundary estimate fails its held-out comparison. Apply, Undo/Redo,
restart and frozen export use the same accepted recipe and Dawn compositor.

In a private Mac review of the same saved Sony RAW candidate at native size,
the median color difference across clean sky scanlines fell from 4.77 to 4.33
8-bit RGB levels on the left edge and 4.73 to 4.07 on the right. The prior and
revised matches used the same generated pixels and coverage. A faint outline
remained, especially at the upper-left corner. This comparison used one saved
candidate and SDR rendering. Cross-platform acceptance remains in
[#135](https://github.com/VaclavKlima/Irodori/issues/135).

On Apple M4 Pro with macOS 26.7, the final foreground run covered default
matching and comparison in the Editor, the shared SDR and HDR Dawn composites,
and the fitted boundary regression. It recorded 1,099 passes and zero failures
in 86.9 seconds. All eight stages passed. The 34 Linux-only native RAW checks
caused exit 2. The initial run separately passed all three lifecycle cases and
Sunflower fidelity, including cancellation during matching, cold restart and
both export paths. The revised pixel comparison waits for the presented pan
and passed three focused repetitions. [Final verification](../../artifacts/verification/2026-11-19T11-31-21.181Z-check-4FZq8l/summary.md),
[initial lifecycle and layout evidence](../../artifacts/verification/2026-11-19T11-27-19.490Z-check-WgofMn/details.md)

### Localized corner refinement

The fitter can add a compact residual over the accepted broad color fit. Each
residual is tested against independently held-out nearby samples and uses only
smooth, unprotected original color outside the repair as the reference. The
correction tapers inside the coverage and is replayed in the same scene-linear
Dawn compositor for preview and export.

A private native-size SDR review of the latest saved Sony RAW candidate showed
the upper-left brightness step at eight pixels inside the selection fall from
5.8 to 3.7 display luma levels. The middle-left step fell from 3.2 to 0.7 and
the lower-left step from 6.6 to 0.1. A thin reflection just outside the top
border remained visible. It can be included in the repair selection before
regenerating.

The Mac run covered opposite-signed residuals, compact GPU falloff, exact
protected and zero-coverage pixels, and the shared Retouch lifecycle through
restart and frozen SDR/HDR export. All eight stages passed with 1,100 test
passes and zero failures in 102.5 seconds. The 34 Linux-only native RAW skips
caused exit 2. [Local verification](../../artifacts/verification/2026-11-19T11-53-49.342Z-check-DcVbfS/summary.md)
