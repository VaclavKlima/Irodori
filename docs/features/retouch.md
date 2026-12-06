# Retouch prototype

[Issue #119](https://github.com/VaclavKlima/Irodori/issues/119) covers removing
objects and filling selected regions on opaque SDR JPEG and PNG.
[Issue #136](https://github.com/VaclavKlima/Irodori/issues/136) adds single
supported Sony ARW photos with scene-linear HDR working data. Turn on the
prototype in Editor → Retouch on Apple Silicon. Saved repairs remain available
with generation switched off.

On Bazzite x64, add `IRODORI_RETOUCH_LINUX=1` to the checkout's ignored
`.env.local` and start the Editor with `npm run dev`. For a single launch, use
`IRODORI_RETOUCH_LINUX=1 npm run dev`. In Editor → Retouch, check **Enable
Retouch prototype**. Irodori remembers that choice in the application profile.
Generate uses the dedicated Irodori Console sign-in. Linux release qualification
continues in [#135](https://github.com/VaclavKlima/Irodori/issues/135).

### Bazzite qualification

On December 4 the Bazzite fixture-provider, color-matching, SDR compositing
and HDR-blend targets passed on the RX 7900 XTX (1,151 checks, no skips,
78.79 s). This includes frozen Sony RAW SDR/HDR export and exact untouched
and protected pixels. The provider tests use an isolated fixture, not the
installed Codex account.

The next Bazzite check used the **installed Codex CLI 0.172.0** with the
production Retouch launch restrictions, a synthetic account and two HTTP
endpoints on loopback. The Images endpoint received the approved crop and
guide once; the SHA-256 of each uploaded PNG matched the corresponding
App Server receipt. A reference to an existing file outside the job, both
directly and through a workspace symlink, produced zero Images requests.
With a valid edit request held at the endpoint, interrupting the turn before
releasing the reply yielded `interrupted` and no completed image.

On Bazzite 45.20261125 x64, the explicit `retouch-cli-isolation` and
`retouch-provider` targets passed 1,146 checks, zero failures or skips,
in 100.55 s (base `d75192d`, local qualification changes). Run them with
`npm run verify -- --target retouch-provider --target retouch-cli-isolation`.
The installed-client probe needs no real sign-in; the application continues
to refuse non-OpenAI endpoints.

**Signed-in Editor, December 4.** On the same Bazzite workstation, a separate
1100 × 700 Editor with Console open used its own ChatGPT sign-in, Codex
0.172.0 and `gpt-6.2-sol`. The window presented SDR at 1× display scale.
There were three explicitly started jobs: one cancellation and one attempt per
[project photograph](../../assets/tests/images/raster/wikimedia/object-selection/README.md).

- **Cancel:** The real App Server reported that image generation had started
  for a synthetic 64 × 64 square. It acknowledged the interrupt and ended the
  turn as `interrupted`. The app finished cancellation in 16 ms. No completed
  candidate, edit, changed original or private job directory remained.
- **Mug fill:** The 642 × 642 crop and guide matched both provider receipts.
  Generation and automatic color matching took 29.93 s. Water was visible
  inside the rim at Fit and at 100%. Apply, Undo and Redo preserved a single
  repair in the test copy. All 1,197,636 zero-coverage pixels, including 7,004
  fully protected pixels, matched the original displayed frame exactly.
- **Flamingo removal — rejected:** The 1,024 × 1,024 crop and guide matched
  both receipts; generation took 32.93 s. A thin outline of the upright bird
  remained visible at Fit. At 100%, the feeding bird had a dark angular join
  at the chest/neck overlap, and patches of ground around the former feet did
  not match the surrounding dirt. Color matching reported insufficient
  evidence. All 1,608,968 zero-coverage pixels, including 53,619 fully
  protected pixels, were unchanged. Discard left history unchanged. Exact
  preservation outside the repair does not make the repair photographically
  acceptable.

**Repeatable workflow checks, December 5.** The Linux development opt-in now
exercises the same `retouch-ui` and `retouch-lifecycle` cases using the fixture
provider. The first run exposed two test errors: crop started before the
restored revision's geometry was presented, and the original-file check
compared the content hash to a device-local photo ID. Both reproduced and the
corrected cases passed together (31.9 s). On Bazzite 45.20261205, the final
foreground selection passed **1,162 checks, zero failures or skips, in
169.79 s**:

```sh
IRODORI_RETOUCH_LINUX=1 npm run verify -- --foreground --target retouch-ui --target retouch-lifecycle --target agent-policy --target agent-session
```

This covers 100% comparisons, the large Sony RAW patch with disclosed 1,024 px
inputs, reversible color matching, restart, frozen SDR/HDR export and managed
Console review before one undoable Apply. The managed Console cases used a
test client and generator; the two signed-in photographs above came from the
Editor. The separate restart/export of the _live mug candidate_ did not
produce a confirmed receipt before its temporary profile became unavailable.

**Flamingo boundary check, December 5.** Offline preparation reproduced the
live job's crop and guide byte-for-byte. The archived before/after views show
three different cases:

- **Back and crown against water:** All 302 sampled bright rim pixels were
  only partly selected. Even replacing the bird with water sampled from just
  above it left a bright line. With the same water and a 3 px mask expansion
  limited to those two strips, the number of rim samples at least 20 red
  levels brighter than the water fell from 300 to 2 (8-bit sRGB). This is a
  mask diagnostic, not a new photographic result.
- **Chest overlap:** The white notch at source `(663, 482)` had zero repair
  coverage. The black wedge at `(619, 390)` was fully selected and not
  protected: the rejected fill reproduced that dark shape. A wider mask
  would not fix both.
- **Feet:** Both foot interiors were fully selected and unprotected. The
  mismatched dirt there was replacement texture, not an uncovered foot.

**Corrected guide.** Two 3-native-pixel-radius
repair strokes followed the water-facing back and crown in the original
guide. The Editor prepared the same crop and increased just 2,966 repair
weights; the Protect mask, feet and chest join remained byte-identical.
At 100% the white notch touches the feeding bird's neck; its ownership was
not clear enough to include. The local-water control with the actual new
guide again left 2 of 302 bright rim samples, versus 300 with the old guide.
This tests the selection, not the quality of a new fill.

**Signed-in trial with the corrected guide, December 5 — not accepted.**
The isolated Bazzite Editor sent the approved crop and guide (`ebd1cc835984`)
in one Codex turn. It received one 1254 × 1254 replacement; generation,
validation and the color-match check took 34.79 s. At Fit the outline of the
upright bird was still visible in the water. At 100% a black-and-cream spur
and a white notch interrupted the feeding bird's neck; the dirt around both
former feet had visible foot-shaped patches. The raw replacement shows
continuous water, but its tone and texture do not join the original cleanly
in the Editor. No reliable surrounding color match was found.

An independent comparison of the saved Editor frames confirmed that all
1,607,932 zero-coverage pixels, including 53,619 fully protected pixels, were
identical. The original and edit history did not change. The raw patch and
native comparison views were retained for review; there was no Apply or
second attempt. [#135](https://github.com/VaclavKlima/Irodori/issues/135)
remains blocked on photographic quality. **Linux release generation remains
disabled.** Any further comparison should use the saved patch, not another
generation.

### Refine texture on Bazzite

After generating an opaque SDR JPEG or PNG fill, choose **Refine texture** to
try sampling water or pavement from the same photo. This starts one separate
turn using the dedicated Console sign-in. The turn can inspect the whole
frozen photo, the removal and Protect masks, and the current fill. It can zoom
into a native region anywhere in the photo, select a clean donor rectangle,
outline a target and follow the surface slope. It can correct its proposal
once after inspecting the rendered result. If it recommends keeping the fill,
the Editor shows its reason.

Use **Original**, **Current fill** and **Refined** above the photo to compare at
Fit or 100%. Switching preserves zoom and pan. **Discard refinement** restores
the current fill. **Apply** saves the displayed fill or refinement as one edit.
The saved texture includes its native donor pixels and sampling recipe. Preview,
Undo/Redo, reopening and SDR export use the same compositor. It feathers the
sampled texture into the fill and applies the combined removal and Protect
coverage once. The original file stays in the managed library.

This development feature covers simple surfaces. The Apple Silicon check is
tracked separately. [Bazzite implementation](https://github.com/VaclavKlima/Irodori/issues/144),
[Apple Silicon verification](https://github.com/VaclavKlima/Irodori/issues/145).

On November 27, two signed-in Codex CLI 0.172.0 turns reviewed the retained
boat and pedestrian fills in isolated Bazzite Editors. Both recommended the
sampled texture. At 100%, ripples continue through the former hull without an
obvious repeated pattern. The smooth strip along the former mooring remains
visible. On the plaza, the dark diagonal in the pavement is softer, and the
railing stays continuous. The private comparisons include matched Fit and
native views. [Boat](../../artifacts/research/retouch-editor-144/review-wHHbFf/boat/compare-100.png),
[mooring](../../artifacts/research/retouch-editor-144/review-wHHbFf/boat/mooring-100.png),
[pedestrian](../../artifacts/research/retouch-editor-144/review-wHHbFf/pedestrian/compare-100.png).

The four focused targets passed with 1,142 checks in 107.90 seconds. They
covered partial Protect on a scaled fill, exact untouched pixels, the
1100 × 700 Editor with Console open, discard, Apply, Undo/Redo, the selected
frame after cache removal and restart, and the frozen SDR JPEG pixels. The
partial-Protect compositor case also passed on the integrated Radeon.
[Bazzite verification](../../artifacts/verification/2026-11-27T20-20-26.998Z-check-CSbi9c/summary.md).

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

**Compare native seam match** is an experimental Editor review option. It samples
the native working image near the repair boundary and the clean portion of its
feather. Switch between this result and **Match surrounding color** at the same
zoom using the same generated patch. For a saved repair, **Current edit** shows
the accepted version. At Fit, look for a visible outline. At 100%,
check corners, texture and remnants of the removed object before applying either
result. The existing match remains the default while photographic review is open.

On opaque SDR JPEG and PNG, both controls can also match dark, textured
surfaces. When the smooth-surface fit cannot establish a correction, the
worker looks for corresponding light and dark details around the repair.
It measures the color difference at the boundary and interpolates it through
the fill. It reduces excess contrast only when a separate set of boundary
samples favors that version. The automatic match uses clean pixels in the
disclosed crop. The native comparison uses the working-image seam probes.
Click **Compare native seam match** again to return to the previous color
match or the uncorrected fill. A declined match keeps the reviewed preview
available for Apply or Discard.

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

## SDR visual research checkpoint (2026-11-24)

The photographer reviewed three gallery repairs on Bazzite with a Radeon RX
7900 XTX and found the revised patches hard to spot. Use these previews as
the visual baseline for the local SDR workflow in [issue #119](https://github.com/VaclavKlima/Irodori/issues/119#sdr-visual-research-checkpoint-2026-11-24).
The left side of each board shows the prior repair and the right shows the
reviewed revision. Fit boards and full-resolution composites are retained
alongside the 100% views.

- **Boat removal** reuses nearby water at the same image height, keeping the
  larger ripples and matching their tone to the surrounding water.
  [100% board](../../artifacts/research/generative-retouch/gallery-followup-eFPkxA/boat/detail-100.png)
- **Pedestrian removal** matches the pavement tone and texture along its slope
  while retaining the generated railing.
  [100% board](../../artifacts/research/generative-retouch/gallery-followup-eFPkxA/pedestrian/detail-100.png)
- **Train removal** includes the overlapping pole and wire in the offline
  PowerPaint generation mask and restores the foreground in the final
  composite. The pole core uses original pixels, with separately treated
  edges and a reconstructed wire.
  [100% board](../../artifacts/research/generative-retouch/gallery-followup-eFPkxA/train/pole-100.png)

All three results preserve decoded SDR pixels exactly outside their final
coverage. The local evidence includes alignment, mask and donor choices specific
to each photograph. Automatic selection of those inputs, Editor integration of
this workflow and HDR quality remain open.
[Local results and measurements](../../artifacts/research/generative-retouch/gallery-followup-eFPkxA/summary.md)

### Automatic texture selection trial

A local SDR proof reused saved fills and searched for nearby source texture
using the same rules for water, pavement, and a separate person-removal
fixture. The water gained texture but remained visibly uneven. The pavement
picked up a dark diagonal mark, and the separate fixture kept broken
horizontal lines despite a better texture match. Exact decoded RGB outside
final coverage passed in all three cases. The hand-guided previews remain the
quality baseline. [Local comparisons](../../artifacts/research/generative-retouch/auto-texture-sdr-vPRy3h/summary.md)

### Signed-in Console selection trial

On November 27 the Bazzite trial used Codex CLI 0.172.0, the dedicated
Irodori ChatGPT sign-in, and the Console's configured GPT-6.2 Sol model at
low reasoning effort. Four ephemeral threads inspected frozen SDR images
through the ordinary trusted Irodori request hooks and a research-only MCP.
The model saw each original context, removal mask and saved fill. It could
inspect native crops across the photograph, supply source rectangles and
pair stripe edges, inspect the local preview, and revise it once. Hand-picked
checkpoints and the clean bridge reference were withheld. The street and
bridge sessions used their retained 2,227 px and 1,024 px crops.
[Trial implementation and reproduction](../../scripts/research/retouch-trial/README.md)

The Console produced seven previews. It preferred the first boat repair and
the second pedestrian and crosswalk repairs. It rejected the bridge repair
after its second preview. One hand-guided control per case used the identical
renderer. All eleven decoded PNGs preserved the original outside coverage.
The photographic masks contained zero fully protected pixels. A separate
synthetic stdio check exercised active Protect, frozen ownership and the
two-preview limit.

- The boat's hull ripple measurement moved from 1.24 to 2.36 RMS luma
  levels, close to 2.34 in surrounding source water. The agent recognized
  a smooth trace along the old mooring. The hand-guided control restored
  water texture farther along that path.
- Both pedestrian revisions preserved the saved railing. The second changed
  2,826 pixels of pavement. Its median step at 26 boundary probes was 3.00
  RGB levels, compared with 1.67 for the approved checkpoint and 2.67
  for the hand-guided control. The earlier automatic donor's conspicuous
  diagonal is visible in its own comparison.
- At nine frozen left crosswalk joins, the second preview reduced mean edge
  offset from 2.17 to 1.93 native pixels. Mean left stripe-width error held
  at 4.35 pixels. The control reduced width error to 2.72 pixels but
  produced conspicuous repeated paving. The agent caught mirrored joints
  and poor stripe widths in its first proposal.
- The bridge's second preview brought high-frequency texture closer to the
  withheld photograph. Covered mean absolute RGB error rose from 4.50 to
  5.17 levels, and the measured lane contrast moved farther from the
  reference. The agent correctly rejected the result. Its explanation
  mistook part of a real curb shadow for a heel. The angular break in
  that shadow is a repair defect.

In the blind review the photographer preferred the Console boat repair to
the hand-picked checkpoint, tied the second pedestrian repair with its
checkpoint, and slightly preferred the second crosswalk repair to the
saved fill after inspecting the original photograph. They preferred the
clean bridge photograph to the second Console preview, which the agent
also rejected. [Crosswalk with original and both repairs](../../artifacts/research/generative-retouch/console-sdr-ErGmrE/crosswalk-original.html)

The [private trial record](../../artifacts/research/generative-retouch/console-sdr-ErGmrE/summary.md)
contains the photographer's blind preferences, method key, control receipts
and verification. The [self-contained comparisons](../../artifacts/research/generative-retouch/console-sdr-ErGmrE/comparisons.html)
include Fit and native-size views. The private [review plan](../../artifacts/research/generative-retouch/console-sdr-ErGmrE/review-plan.json)
identifies the exact comparisons. All candidates remained research previews.

### Repairing one road marking from its visible ends

On November 27, two new signed-in Bazzite sessions each reviewed one fixed
SDR repair. The operator measured the visible ends of one stripe on the
original with the subject present. The renderer used those profiles to
continue the paint's direction, width and brightness through the saved fill,
while retaining local pavement texture. The Console inspected original,
saved and revised native views before the operator scored the bridge against
the withheld photograph. Both scenes used the same renderer.

On the bridge, mean absolute RGB error around the marking fell from 9.46 to
5.25 levels across 2,269 covered pixels. Mean line contrast rose from −3.22
to +13.28, compared with +20.14 in the real photograph. The revised line
faded too early through the middle third. The photographer and the Console
preferred the revised marking, and the photographer could still see the
patch where the person had stood. The repair changed 1,953 pixels.
[Original, saved fill, revised marking and clean bridge](../../artifacts/research/generative-retouch/marking-sdr-BEcWSA/bridge-review.html)

On the fourth street stripe, the left width error fell from 4.35 to 1.09
native pixels. The error at the upper left edge fell from 3.26 to 2.17
pixels, while the lower right edge moved from zero to 1.09. Mean edge error
across all 18 joins held at 1.57 pixels. The Console preferred the saved
fill because it saw a pale rim and lengthwise bands in the new paint.
The photographer leaned toward the saved fill because its color difference
was harder to see. The earlier B was available separately in the viewer.
[Street comparison with original context and the earlier B](../../artifacts/research/generative-retouch/marking-sdr-BEcWSA/crosswalk-review.html)

Each decoded PNG preserved the saved fill outside the strip and the original
at zero coverage. The photographic cases had zero fully protected pixels.
The sloped synthetic stripe exercised full and partial Protect, single-render
ownership and native inspection. Background verification recorded 1,133 passes
with zero failures or skips in 63.26 seconds.
[Verification](../../artifacts/verification/2026-11-27T19-12-25.515Z-check-wmNW0g/summary.md)

Structured marking repair remains experimental in
[#141](https://github.com/VaclavKlima/Irodori/issues/141).
The opt-in SDR Editor follow-up covers source texture for simple water
and pavement, matched native comparisons and an explicit Apply.
[#144](https://github.com/VaclavKlima/Irodori/issues/144)
The trials used saved SDR pixels on Bazzite and left the gallery untouched.
[Private trial record](../../artifacts/research/generative-retouch/marking-sdr-BEcWSA/summary.md)

### Responsiveness requirement for local generation

Generate and Regenerate may take longer to leave the desktop responsive.
Consider one cancellable background worker, lower CPU scheduling priority and
a worker CPU budget. Pace GPU submissions at inference checkpoints with bounded
queued work and pauses that leave time for interactive rendering. Preserve the
model settings, output resolution and quality. AMD's GPU-busy percentage
reports aggregate device activity, so use it as a diagnostic alongside VRAM
use and foreground frame times. [Linux CPU controls](https://docs.kernel.org/admin-guide/cgroup-v2.html#cpu-interface-files), [AMD GPU monitoring](https://docs.kernel.org/gpu/amdgpu/thermal.html#busy-percent)

Before enabling a local model in the Editor, compare idle and active generation
on the Bazzite desktop with the same quality settings. Check typing, scrolling,
photo pan and zoom, and cancellation during both cold loading and warm
inference. Include model load and final decode in the check. The scheduler and
foreground behavior are pending implementation and verification.

An offline PowerPaint trial on Bazzite and the Radeon RX 7900 XTX used a
two-CPU quota and synchronized GPU pauses at model block boundaries. The 45-step
896 × 896 train fill completed with the checkpoint settings. The photographer
reviewed the side-by-side model fills and approved the paced result. Warm
Regenerate cancelled in 6.6 ms in one trial. After the first step, measured
work windows accounted for 57% of work plus pause time through denoising. The first step
took 147 seconds and the final decode took about 193 seconds, with individual
decode windows as long as 82 seconds. This pacing design still leaves long
gaps between cancellation opportunities in cold processing. The application
needs a separate solution for those stages and a foreground latency check.
[Local test results and comparison](../../artifacts/research/generative-retouch/paced-sdr-avikh4/summary.md)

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

### Dark textured SDR repairs on Bazzite

On November 28, both matchers declined a 900 × 900 SDR repair that removed
lettering from dark timber. The smooth-surface estimator requires usable
signal in every color channel. Dark blue values and variations along the
grain left too little evidence for its fit. The patch also had stronger
contrast than the surrounding wood.

The SDR worker now checks whether light and dark details correspond across
multiple neighborhoods. It estimates local color offsets from comparable
pixels and interpolates them through the repair on a grid of at most
128 × 128 cells. A versioned recipe stores the portion used by the mask.
Spatially separate samples must confirm the improvement. They stay out of
the accepted fit. The worker evaluates contrast reduction against the same
samples. The GPU applies the recipe to the original generated pixels and
then composites with the existing effective coverage. This uses the
boundary interpolation principle described by Pérez, Gangnet and Blake.
[Poisson Image Editing](https://www.cs.jhu.edu/~misha/Fall07/Papers/Perez03.pdf)

The original unmatched GPU render reproduced the reported draft byte for byte.
Across 2,996 boundary pairs, the median absolute step in 8-bit sRGB luma
fell from 10.69 to 3.00 with the automatic match and 3.33 with the native
comparison. The corresponding means were 12.13, 4.68 and 5.25. All
754,679 zero-coverage pixels in the crop retained their original Float32
words. The RX 7900 XTX and integrated Ryzen 9 7900X3D Radeon produced
identical review PNGs with RADV Mesa 26.3.1. At native size, some generated
grain and small discontinuities along the beams remain visible.
[Private comparison](../../artifacts/research/retouch-color-match/wood-review-ezmy3W/comparison.png),
[measurements](../../artifacts/research/retouch-color-match/wood-review-ezmy3W/seam-measurements.json),
[Apple Silicon verification](https://github.com/VaclavKlima/Irodori/issues/150).

The five focused targets recorded 1,147 passes in 98.24 seconds, with the
Wayland layout check deferred. Its approved foreground rerun passed in
6.8 seconds. The final isolated Editor run recorded 1,137 passes in
83.64 seconds, including returning to a previously reviewed texture, both
buttons, refusal feedback, Apply, Undo/Redo, cold reopen and frozen SDR JPEG
pixels. The launcher tests used a temporary directory with the checkout's
Vite dependency available to their isolated fixtures.
[Combined verification](../../artifacts/verification/2026-11-28T10-27-26.609Z-check-IMFqyd/summary.md),
[final Editor run](../../artifacts/verification/2026-11-28T10-31-15.486Z-check-G9We10/summary.md),
[foreground layout](../../artifacts/verification/playwright-1795862062100-45f92768-14c0-4d3f-adda-aa332e4a3615/playwright/summary.json).
