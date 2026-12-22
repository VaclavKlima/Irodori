# Editing with spatial masks — PR #252 review

Scope: [#46](https://github.com/VaclavKlima/Irodori/issues/46),
[review 6444012613](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6444012613).
This is not the native-maximized 120 Hz investigation. The commercial
comparison is the [workflow](../performance-decisions.md), not a measured
Lightroom timing.

See [round 2](edited-preview-round-2.md) for the follow-up fixes and
matched measurements starting from `0bb1fef`. The results below are
the original comparison.

## What changed for a photographer

The four-mask JPEG now visibly follows Exposure even with local Texture
enabled. In six warm drags it showed **267 distinct responses to 288
trusted inputs**, versus none. The 16-mask local sliders also moved
throughout the gesture instead of leaving the photo almost still.
Unseen RAW mask combinations are still about a quarter second. The
feathered RAW is still around ten responses per second, and the final
JPEG with Texture still takes nearly two seconds after the last input.
No claim of instant native processing or full performance acceptance.

## Three paired repetitions

This section uses **new runs only**. All changes are candidate minus
baseline. Rates, latencies, maximum gaps and last-input-to-normal times
are medians of individual drags; p50 and p95 are calculated within a drag
before taking that median. Brackets give the min–max across drags. A
missing latency is not zero. Counts are totals. Percentage changes use
unrounded samples, so rounding may affect the last digit.

### Global Exposure

| Workload           | Metric and units       |                Before |                 After | Absolute change | % change |  n per arm | Verdict               |
| ------------------ | ---------------------- | --------------------: | --------------------: | --------------: | -------: | ---------: | --------------------- |
| A · JPEG           | Responses              |                   272 |                   275 |              +3 |    +1.1% | 288 inputs | Similar               |
| A                  | Updates/s              |      58.9 [51.8–59.4] |      58.9 [50.4–59.1] |               0 |       0% |          6 | Similar               |
| A                  | Input p95 ms           |                  19.1 |                  19.6 |            +0.4 |    +2.4% |          6 | Under 33              |
| A                  | Longest gap ms         |      28.5 [27.9–43.7] |      28.4 [27.4–43.8] |            −0.1 |    −0.4% |          6 | Similar               |
| A                  | Last input → normal ms |                 133.5 |                 137.6 |            +4.1 |    +3.0% |          6 | Slightly slower       |
| B · four masks     | Responses              |                   254 |                   260 |              +6 |    +2.4% | 288 inputs | Similar               |
| B                  | Updates/s              |      53.9 [48.7–55.3] |      55.8 [50.1–57.6] |            +1.9 |    +3.5% |          6 | Similar               |
| B                  | Input p95 ms           |                  20.0 |                  19.8 |            −0.2 |    −1.0% |          6 | Under 33              |
| B                  | Longest gap ms         |      93.4 [42.8–96.5] |     62.9 [44.3–110.6] |           −30.6 |   −32.7% |          6 | Worse maximum         |
| B                  | Last input → normal ms |                 251.9 |                 252.6 |            +0.8 |    +0.3% |          6 | Similar               |
| C · B + Texture 25 | Responses              |                     0 |                   267 |            +267 |      N/A | 288 inputs | Live                  |
| C                  | Updates/s              |               0 [0–0] |      56.5 [50.3–57.9] |           +56.5 |      N/A |          6 | All over 20 and 30    |
| C                  | Input p95 ms           |                     — |      25.4 [25.1–25.9] |               — |      N/A |          6 | All under 33          |
| C                  | Longest gap ms         |   795.3 [789.6–797.5] |     43.4 [30.0–105.9] |          −751.9 |   −94.5% |          6 | **Missed 100 once**   |
| C                  | Last input → normal ms | 1,887.8 [1,833–1,925] | 1,958.2 [1,825–2,023] |           +70.4 |    +3.7% |          6 | **Slower refinement** |
| D · feathered RAW  | Responses              |                    48 |                    48 |               0 |       0% | 288 inputs | No gain               |
| D                  | Updates/s              |      10.0 [10.0–10.1] |      10.1 [10.0–10.1] |            <0.1 |    +0.2% |          6 | Below 30              |
| D                  | Input p95 ms           |       111.2 [110–118] |       114.7 [111–121] |            +3.5 |    +3.1% |          6 | Above 33              |
| D                  | Longest gap ms         |    105.2 [95.4–112.9] |    106.4 [97.7–110.7] |            +1.2 |    +1.1% |          6 | Above 100             |
| D                  | Last input → normal ms |                 351.1 |                 355.9 |            +4.8 |    +1.4% |          6 | Slightly slower       |

| Workload | Input p50 ms before → after | First reversed input → reversed result ms | Last input → normal range ms | Peak sampled Electron MiB before → after |
| -------- | --------------------------- | ----------------------------------------- | ---------------------------- | ---------------------------------------- |
| A        | 17.7 → 18.8                 | 16.7 → 18.9                               | 133–134 → 133–142            | 1,261 → 1,263                            |
| B        | 18.8 → 18.8                 | 19.0 → 19.0                               | 225–264 → 226–267            | 1,383 → 1,378                            |
| C        | — → 24.3                    | — → 25.1                                  | 1,833–1,925 → 1,825–2,023    | 2,079 → 2,118                            |
| D        | 104.1 → 104.6               | 106.8 → 110.0                             | 286–358 → 295–359            | 1,293 → 1,294                            |

**C, every warm drag.** Both sides delivered 48 inputs each time.
Before: zero matches, unavailable latency and the entire gesture silent.
After: no detected hidden or stale frames on any drag; old handoff
frames counted as zero responses. Each gesture advanced history once;
Undo restored the exact settings and witness on every A–D case.

| Repetition / direction | After responses | Updates/s | p50 / p95 ms | Longest gap ms | Last input → normal ms before → after |
| ---------------------- | --------------: | --------: | ------------ | -------------: | ------------------------------------- |
| 1 +                    |              40 |      50.3 | 24.2 / 25.1  |          105.9 | 1,918 → 1,959                         |
| 1 −                    |              46 |      57.7 | 24.3 / 25.6  |           33.4 | 1,842 → 1,957                         |
| 2 +                    |              45 |      56.4 | 24.3 / 25.2  |           51.0 | 1,857 → 1,999                         |
| 2 −                    |              45 |      56.5 | 24.3 / 25.9  |           42.5 | 1,925 → 2,023                         |
| 3 +                    |              45 |      56.5 | 24.5 / 25.5  |           44.3 | 1,925 → 1,893                         |
| 3 −                    |              46 |      57.9 | 24.9 / 25.1  |           30.0 | 1,833 → 1,825                         |

All 24 paired final witnesses matched. SHA-256 prefixes for initial /
first / mirrored final: A `5dc240f8 / 1dbe192a / 47fc94da`, B
`f86f0022 / 75b7020f / 95e5ec68`, C `871f2365 / 20863291 / 4b95b980`,
D `e3d03c58 / f377d732 / fa9f6ed5`. D is a center capture, not a
full-frame hash. No draft is required to equal the native Texture image.

For D, the main edit refresh took 0.4 → 0.4 ms median, HDR preview handler
2.6 → 4.1 ms, and coverage reauthorization 61.8 → 61.3 ms. The latter is
material, but they do not explain all of the 356 ms to settled quality.
The source request is a logical restart, not necessarily a RAW decode.
C spent only 1.1 ms on refresh and 15.2 ms in coverage. Its prepared
Texture rendition and GL replacement still run after commit: an
amount-only reusable field cannot survive a change in Exposure.

### Local controls

One generated bird root, one active numeric control at a time; the
additional enabled roots are gradients. All eight workloads delivered
72 trusted inputs per build, three independent 24-move sweeps, with
release and saved settings checked. L = Local Exposure, S = Local
Saturation. The 16-root controls produced just **one** observation each
on the original build; the other two sweeps in each case had no latency
sample. Do not interpret that one observation as a reliable percentile.

| Workload           | Metric and units       |              Before |               After | Absolute change | % change | n per arm | Verdict              |
| ------------------ | ---------------------- | ------------------: | ------------------: | --------------: | -------: | --------: | -------------------- |
| L1                 | Updates/s              |        47.3 [42–50] |        52.2 [51–55] |            +4.9 |   +10.4% |         3 | More                 |
| S1                 | Updates/s              |        45.0 [45–47] |        54.8 [52–59] |            +9.9 |   +21.9% |         3 | More                 |
| L4                 | Updates/s              |        49.8 [45–50] |        55.1 [53–56] |            +5.3 |   +10.6% |         3 | More, slower p95     |
| S4                 | Updates/s              |        40.7 [33–42] |        53.8 [51–55] |           +13.0 |   +32.0% |         3 | More, slower release |
| L8                 | Updates/s              |        40.3 [25–53] |        54.4 [53–56] |           +14.2 |   +35.3% |         3 | More, slower p95     |
| S8                 | Updates/s              |        30.6 [25–37] |        50.5 [45–53] |           +19.9 |   +65.1% |         3 | Shorter gaps         |
| L16                | Updates/s              |           0 [0–2.5] |        38.4 [35–41] |           +38.4 |      N/A |         3 | Live, p95 >33 ms     |
| S16                | Updates/s              |           0 [0–2.5] |        38.3 [36–40] |           +38.3 |      N/A |         3 | Live, p95 >33 ms     |
| Texture amount · C | Last input → normal ms | 2,000 [1,877–2,001] | 1,784 [1,750–1,917] |            −217 |   −10.8% |         3 | Still release only   |

| Workload | Responses | p50 ms      | p95 ms      | Median longest gap ms | Last input → normal ms |
| -------- | --------- | ----------- | ----------- | --------------------- | ---------------------- |
| L1       | 56 → 63   | 19.1 → 18.8 | 27.5 → 20.5 | 45.3 → 29.3           | 233 → 218              |
| S1       | 55 → 66   | 18.9 → 18.9 | 27.4 → 27.7 | 50.5 → 28.5           | 236 → 217              |
| L4       | 58 → 65   | 19.2 → 24.1 | 20.4 → 25.7 | 65.3 → 25.1           | 225 → 225              |
| S4       | 46 → 63   | 19.0 → 19.0 | 21.5 → 27.9 | 71.3 → 38.6           | 216 → 233              |
| L8       | 47 → 65   | 19.1 → 24.5 | 20.4 → 26.7 | 78.7 → 28.5           | 241 → 225              |
| S8       | 37 → 59   | 19.0 → 25.1 | 27.8 → 26.9 | 107.9 → 34.5          | 233 → 226              |
| L16      | 1 → 45    | 26.6 → 25.3 | 26.6 → 43.0 | 397.1 → 33.8          | 241 → 233              |
| S16      | 1 → 45    | 25.4 → 25.5 | 25.4 → 42.1 | 393.0 → 33.6          | 241 → 226              |

The paint handoff trades some latency on individual values for fewer
long silences. It did not accelerate every update. The 16-root p95 is
still above the desired 33 ms. The local Texture amount path is distinct
from C's **global** controls: 75 trusted inputs (press plus 24 moves
per sweep), no live responses, p50/p95 unavailable. The entire silent
interval was 409–413 ms before and 398–399 ms after.

**Work per eight-sweep set** (median, 192 inputs). Counts during
movement stop at pointer-up. Refinement is measured separately up to the
normal result. The first paired diagnostic cleared its function marks
between Light and Color: only the two complete counter sets are used for
pack/atlas/base totals. Upload and clone samples were complete throughout.

| Workload | Metric and units                  |          Before |     After |    Absolute change | % change | n per arm | Verdict         |
| -------- | --------------------------------- | --------------: | --------: | -----------------: | -------: | --------: | --------------- |
| Move     | Encoded tree clones               |             192 |         0 |               −192 |    −100% |    3 sets | Removed         |
| Move     | Packs / atlas plans / base checks | 192 / 384 / 960 | 0 / 0 / 0 | −192 / −384 / −960 |    −100% |    2 sets | Removed         |
| Move     | Typed-array GL writes             |             192 |       170 |                −22 |   −11.5% |    3 sets | Latest pending  |
| Move     | Upload bytes                      |       2,949,120 |     2,720 |         −2,946,400 |   −99.9% |    3 sets | 16 bytes/write  |
| Refine   | Encoded tree clones               |              24 |        16 |                 −8 |   −33.3% |    3 sets | Still validates |
| Refine   | Packs / atlas plans               |         24 / 48 |   16 / 32 |           −8 / −16 |   −33.3% |    2 sets | Still validates |
| Refine   | Base checks                       |             136 |        96 |                −40 |   −29.4% |    2 sets | Still validates |
| Refine   | Typed-array GL writes             |              24 |        24 |                  0 |       0% |    3 sets | Same count      |
| Refine   | Upload bytes                      |         368,640 |   245,888 |           −122,752 |   −33.3% |    3 sets | Smaller         |

The generated atlas had no new bitmap strip uploads during those local
point sweeps. A local Texture amount change still uploaded 228,524,160
typed-array bytes and 50,780,416 bitmap bytes on replacement. GPU memory
traffic is not the same as the number of validation calls.

### RAW navigation and mask visibility

The three ten-click series used the same saved crop, eight brushes,
five Texture roots and seven shaped edges. Each trial checked all ten
history changes, completed display generation and the final native stack.
The six-photo runs leave before native completion. The first, return
and restart rows are separate laps. An intermediate HDR transition lap
is **not** counted as a same-display hit. The eyes and navigation rows
pool events across the three runs per build.

| Workload                 | Metric and units              |              Before |               After | Absolute change | % change | n per arm | Verdict             |
| ------------------------ | ----------------------------- | ------------------: | ------------------: | --------------: | -------: | --------: | ------------------- |
| Unseen mask combinations | Median click → visible ms     |     277.1 [222–371] |     265.0 [215–300] |           −12.0 |    −4.3% |        12 | Better median, >100 |
| Cached eyes              | Median click → visible ms     |        32.9 [23–74] |        34.8 [24–78] |            +1.8 |    +5.5% |        18 | Slower median       |
| Misses allowed to refine | Median native ready ms        | 4,104 [3,637–4,789] | 4,091 [3,687–4,517] |             −13 |    −0.3% |         6 | Still seconds       |
| All eyes                 | Hidden animation frames       |                   0 |                   0 |               0 |      N/A | 30 clicks | None                |
| Six RAWs, first          | Median selection → visible ms |       820 [744–870] |       815 [737–862] |              −5 |    −0.6% |        18 | 0 hits both         |
| Same-display return      | Median selection → visible ms |        63.3 [59–70] |        66.6 [59–69] |            +3.4 |    +5.4% |        18 | 18/18 hits both     |
| After restart            | Median selection → visible ms |        68.0 [60–72] |        68.2 [60–73] |            +0.2 |    +0.3% |        18 | 18/18 hits both     |
| Direct restore           | Median request → fence ms     |     241.9 [233–244] |     238.2 [236–246] |            −3.7 |    −1.5% |         3 | Excludes startup    |

No evidence of a warm-cache speedup. The spread overlaps, with both
GPU and disk returns in the eye series. A cache hit is not permission
to edit or to analyze pixels. The visibility checks observe the DOM
canvases, revisions and target, not physical scanout or every pixel
of an intervening frame.

**Changing photos is different from changing an eye.** A separate
diagnostic sampled every animation callback between selection and the
matching early canvas. It counted callbacks with no visible photo canvas
or placeholder, a still-visible previous Fit identified by its original
fence, and any newly published Fit for the wrong photo or revision.
The first category can include an intentional neutral loader. These
are totals across six selections, not milliseconds. Run IDs:
`playwright-20261221T174423Z-before-visibility` and
`playwright-20261221T174515Z-after-visibility`. This extra observer is
not mixed into the timed three-pair table.

| Six selections | No photo visible, callbacks before → after | Previous Fit still visible | New wrong Fit |
| -------------- | ------------------------------------------ | -------------------------- | ------------- |
| Cold           | 594 → 570                                  | 1 → 1                      | 0 → 0         |
| Return         | 33 → 35                                    | 3 → 2                      | 0 → 0         |
| After restart  | 38 → 34                                    | 2 → 2                      | 0 → 0         |

Even a cache hit left **5–6 callbacks without a photo** on each
candidate return. A different photo must not inherit the previous
photo's pixels. This is still a visible discontinuity. The extra HDR
transition lap happened only in the baseline diagnostic (125 callbacks
without a photo, four with the previous Fit, no wrong new Fit), so it
has no paired result here. Both diagnostic cases passed (51.0 / 45.6 s).

### Cold RAW, native readiness and depth controls

Single cold pairs, not p95. Each control omits the optional viewport
hint only. Keep the saved-blur and no-blur cases separate: they have
different crops, Detail settings, edge filters and Texture roots.

| Workload            | Metric and units              | Before |  After | Absolute change | % change | n per arm | Verdict              |
| ------------------- | ----------------------------- | -----: | -----: | --------------: | -------: | --------: | -------------------- |
| Eight masks         | First Fit ms                  |    889 |    858 |             −31 |    −3.5% |         1 | Above 500            |
| Eight masks         | Native with Fit ms            | 12,361 | 11,873 |            −488 |    −3.9% |         1 | Still seconds        |
| Eight masks         | Native only ms                | 10,698 | 11,129 |            +431 |    +4.0% |         1 | Slower control       |
| With blur           | First Fit ms                  |  1,042 |  1,035 |              −7 |    −0.6% |         1 | Above 500            |
| With blur           | Native with Fit ms            |  8,489 |  7,979 |            −510 |    −6.0% |         1 | Still seconds        |
| With blur           | Native only ms                |  6,845 |  7,059 |            +214 |    +3.1% |         1 | Slower control       |
| With blur           | Direct restore → Fit fence ms |  1,119 |  1,110 |              −9 |    −0.8% |         1 | Above 500            |
| Downstream Exposure | Fit on saved blur ms          |    232 |    242 |             +10 |    +4.3% |         1 | Slower               |
| Downstream Exposure | Native on saved blur ms       |  2,392 |  2,343 |             −49 |    −2.1% |         1 | Parent reused        |
| Far focus boundary  | Last move → Photo ms          |  7,830 |  7,207 |            −623 |    −8.0% |         1 | Release only         |
| Background radius   | Last move → Photo ms          |  7,626 |  7,967 |            +341 |    +4.5% |         1 | Release only, slower |

On the candidate, early Fit cost **744 ms more to native** on the
eight-mask RAW and **920 ms more with blur**, versus that build's
native-only controls. The optional worker pass itself took 462 and
367 ms. These are separate clocks; the paired difference is not a
microbenchmark of a single kernel. Both settled captures and the RAW
working, parent, stack, candidate and union hashes matched the no-hint
controls. Fit-to-native mean absolute RGB differences were 1.255 and
2.992 code values out of 255, respectively, unchanged from baseline.

The saved-photo test also changes Exposure, checks the same verified
blurred file on disk and reverses the edit before measuring the two
depth tools separately. Focus and background radius both delivered
24 trusted pointer moves and **zero Photo responses** while moving;
throughput 0/s and input latency unavailable. Full silent intervals:
392 → 395 ms for focus and 401 → 391 ms for radius. Both require
different blurred pixels and downstream spatial work on release.
No inference that reusing depth data makes a new focus change cheap.
Baseline for this extra workload:
`playwright-20261221T165354Z-before-local3`; candidate: the final
registered navigation selection.

### Registered run IDs

The [baseline receipts](#baseline-receipts) include the initial full
navigation group. The matched A–D runs below use the same corrected
warm observer with the application builds exchanged. A focused
`playwright-*` ID refers to `playwright/summary.json` in that run.
This list uses the common prefix `playwright-20261221T`.

| Pair                              | Before                    | After                    | Order / scope                                 |
| --------------------------------- | ------------------------- | ------------------------ | --------------------------------------------- |
| Exposure 1                        | `170649Z-before-warm1`    | `170555Z-after-1`        | After then before; no function marks          |
| Exposure 2, local 1, navigation 2 | `170952Z-before-local-p2` | `170729Z-after-local-p2` | After then before; same probes on both        |
| Exposure 3, local 2, navigation 3 | `171218Z-before-local-p3` | `171441Z-after-local-p3` | Before then after                             |
| Local 3                           | `171743Z-before-local-p4` | `171720Z-after-local-p4` | After then before; complete function counters |

Before runs containing C failed **only** the new positive feedback
assertion after recording zero results. All corresponding candidate
cases passed. The first navigation pair comes from the registered
selections `2026-12-21T16-18-32.826Z-check-Aojbu3` and
`2026-12-21T17-18-07.125Z-check-RrhO8r`. No failed eye precondition is used.
The repeated order is not fully randomized; the matched small samples
do not establish significance for small differences.

## Decision before optimization

On the checked-out review head, the generated bird mask with Texture +25
made the picture stand still for **96 of 96** Exposure inputs. Both
gestures then waited another 1.79–1.87 s. Without Texture, 78 results
were visible. This is a correctness guard, not a slow slider: an old
prepared overlay already contains the old global and ordered point edits.
Reusing it with different Exposure is not valid. Try a display-only
projection of the spatial band, starting from the presenter's own
filtered working texture and using the existing raster color and coverage
programs. High confidence this removes the native wait during movement;
less certainty about achieving 20 distinct updates/s within the budget.
Do not change final pixels, precision, histogram ownership or exports.

Bound this pass to the two lifecycle fixes, one raster implementation,
immutable point-layout reuse and the requested scheduling, transfer and
native-reuse experiments. Budget one engineering session, prioritizing
the photographer's gesture over a renderer migration. Defer native
rewrites, new dependencies and disk formats. A faster intermediate pass
alone does not justify a regression in the whole interaction.

## Protocol

Baseline `45328e94a3f7c05a5f7926405d323017f91ead0a`, the PR head and
reviewed commit. Empty initial diff (SHA-256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`).
The Git object and a separate copy of the clean `out` build were frozen
before production edits. Irodori 0.3.13, Node 24.8.0, npm 11.19.1,
macOS 27.2.1 (26B131), M4 Pro, 24 GiB, arm64, AC power, power mode 0.
Lockfile SHA-256 `7baf88c058ff5043f650eac6051aa0b28effedf30c0cf081db0e73a8d594cb1c`.
Use `npm ci --include=optional`, `npm run setup:electron`,
`npm run build:cpu-native` and the accepted C++ Ultra HDR host with
verified `SHA256SUMS`. No private library, trace or profiler.

The candidate was measured locally on that same HEAD, not on a
published branch update. Baseline `src` tree
`936c43c9f1870fb73cc42a74e36bbc2744226438`; final candidate `src`
tree `26fc0556db710533e42b62971a2f0d0bdb51d243`. Candidate code and
tests on top of the original tree, excluding this evolving report:
`159680b147668e6169448de36aff1e16ba2bc09c` (`git write-tree` with
a temporary index). SHA-256 of `git diff --cached --binary HEAD -- src tests`
in that index: `c440f497c5a3b0f6ebcd83b9b7748402280f6bf1b4745d2359be0d3fb4fc307c`.
This includes new files. A separate six-photo visibility diagnostic
subsequently extended the test only. Including that observer the
code-and-tests tree is `be906a765f26d5021570cf0a1ad217539e02ab26`,
diff SHA-256 `4596de2ffadbff9f14307002383795f9df8b735744a1bb49f4a3300d10847a9a`;
the application tree is unchanged. The uninstrumented final renderer bundle's
SHA-256 was `afe41690a5cbffb11f6e4405751f49beae11076f24e055517c19c552a1d85c1f`.
The original clean build and final build used `electron-vite build`.
Tests used the project launcher; neither installed application was replaced.

The [matched Exposure path](mask-visibility-performance.md#matched-exposure-drags-21-december-2026)
is two mirrored 48-move drags, scheduled at 60 Hz with a reversal, not
paced on replies. The observation is a trusted input → matching GPU
completion → following animation frame on the visible canvas, not scanout.
A held photograph contributes no responses. Gaps include pointer-down and
pointer-up, never the gap between drags. Normal quality is separate from
input feedback. Compare the WebGL canvas or WebGPU center-window witness
outside the interval, committed settings and one Undo per drag.
Use [the six-photo protocol](edited-preview-reuse.md#browsing-more-photos-than-the-renderer-can-retain-46)
separately from the SDR ten-click eye sequence. Clearing an isolated
profile does not clear the OS or shader cache.

| Tracked input                       | SHA-256                                                            |
| ----------------------------------- | ------------------------------------------------------------------ |
| `Flamant_rose_Salines_de_Thyna.jpg` | `3b87780172e91a6986610d6632babda98bf6ab24ab6e03cdff50bd70e33db5c6` |
| `sony-zv1.ARW`                      | `14c9d2912584a3ccc5cf10f554fbe495fc960c36758a14d7d858b36ac5ca88e2` |
| `alpine-lake.jpg`                   | `f349334517fad6132a107581a7d524160782b18d97fe423c9d277540e74dd081` |
| `DSC03280.ARW`                      | `dead1a70a02909faf8458119fcc8f7067733b756978fd26921710e3008364605` |
| `DSC03277.ARW`                      | `159e5461fceddede2dc9903cb080caf63dcd2e4dc9ef70881b35f1fc65bd91db` |
| `DSC03278.ARW`                      | `d3f8954afbe5f9d1d61ca5bea39d25a04a18143eb8fa1f6360960c4e0cbb1578` |
| `DSC03279.ARW`                      | `e17e3c0ab859945212e031e35e13c241224ed1ccb0f1335de4c0f1fc4dc90f3c` |
| `DSC03483.ARW`                      | `7e6e048962eacf890ef8bfb04fcadb5ac42e578bc5b67aa7912f08281975569f` |
| `DSC03489.ARW`                      | `d825bcd7c121e2998f8506bdb6ac02f6992c604443c4d0ecf4dde0c96b66be64` |

## Baseline receipts

Electron 44.12.1. Run IDs are relative to ignored `artifacts/verification/`.
The navigation run used the unmodified harness. Its original longest-gap
clock started at first input; the matched repetitions use pointer-down on
**both** builds. The extra test files made later checkouts dirty, not
the application (`git diff HEAD -- src` was empty; frozen renderer bundle
SHA-256 `a061a3006019c145f48353407ec700a2ffab53613cc726723f5680d504a65504`).

- `2026-12-21T16-18-32.826Z-check-Aojbu3`: 1,185 passed, 36 Linux-only
  skips, 383.45 s, incomplete (exit 2). `functional/raw-gpu-exclusive/summary.json`
  contains `masked-exposure`, `mask-visibility`, both `cold-fit` cases
  and `six-*` annotations. The six first visits took 824 ms median,
  the display-transition lap required one new Fit, and the same-display
  return and restart laps hit 6/6 each. No old PR timing is a control.
- `2026-12-21T16-24-57.011Z-benchmark-K795BH`: 1,167 passed, one failed,
  36 Linux-only skips, 64.32 s, exit 1. `partial-hdr-sliders.json`:
  Fit Exposure passed 40 paced observations, but only 5 continuous
  completions and 5 histograms against the required 30. Exact rerun
  `playwright-20261221T163239Z-before-hdr-confirm` failed identically.
  No results for subsequent controls or 100% in that run.
- `2026-12-21T16-26-01.519Z-benchmark-OteBRo`: 389.45 s, exit 1, no
  prior baseline. **Not just a missing baseline**: uncorrected GPU
  (2,560 ms) failed to beat legacy (2,316 ms). All 180 records were
  written. The preserved `benchmark.json`, SHA-256
  `f9f2d982e22f5743d226848a786971762371047a17dfcca2a27b99131c2d6617`,
  was copied outside verification to `$PWD/artifacts/review252/before/benchmark.json`
  for the 15% comparison. Run paths are historical, not committed artifacts.

## What changed by review item

| Item                                                                                             | Implementation and boundary                                                                                                                                                                                                                                                                                                              | Regression check and evidence                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [1. Lost offer](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5004217788)          | `useEditedView.ts`, `fit-lookup.ts`: subscribe synchronously, before device, policy, key or disk awaits. The 120 ms deadline unblocks native work, not presentation. Exact wins. One matching transfer, maximum 48 MiB, expires after 30 s; charge it to the live owners. Recheck authorization before upload, blit and after the fence. | `hdr-presentation-cache`: miss then offer, deadline then offer then miss (one), deadline then offer then exact (zero), duplicate delivery, pressure, expiry, changed token, DPR, source, revision and target, cancellation of both pending and waiting owners. These order tests control the subscription, not OS disk latency.                                                                                 |
| [2. Optional write](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5004217796)      | `interactive-fit.ts`, `preview-worker.ts`, `hdr-processing.ts`: only an allowlist of transfer-file errors can decline Fit with a reason. Create exclusively, check ownership before removing a partial file. No retry of native work. GPU, validation, reporting, cancellation and shutdown are not storage misses.                      | Real worker `detail-preview-cache-gpu` and `masked-texture-production-gpu`: pre-create the transfer file. Both controls failed with `EEXIST` on old code. After: foreign bytes intact, decline reported, single native result matching the no-hint linear hash, or both ordered-plane hashes and job count. The first mask test accidentally warmed the prefix; independent cold workers fixed that comparison. |
| [3. Live raster Texture](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5004217802) | `PhotoPreview.tsx`, `presenter.ts`, `raster-texture-draft.ts`, `masks-gpu.ts`: a WebGL2 display draft during global gestures, not a working asset. No old overlay or changes to scene-linear or authored-HDR presentation.                                                                                                               | `masked-navigation-native` C, mirrored real drags, identity, fence, release, Undo, actual canvas change, Escape, concurrent shared-API change, interruption and navigation. `hdr-navigation-snapshot` verifies order and scratch bounds.                                                                                                                                                                        |
| [4. Local values](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5004217815)        | `useMasks.ts`, `useMaskEdgeCoverage.ts`, `preview-adjustments.ts`, `preview-mask-plan.ts`, `masks-gpu.ts`, both presenters and gesture handoff. Only a detached numeric draft can borrow the validated layout. Per-consumer differences are against the last actual upload, not the last input.                                          | `hdr-navigation-snapshot`: four generated bases, 96 updates, no PNG rescans, old packets unchanged, exact fresh packing, neutral transitions, reorder, edge, replacement and geometry. `masked-navigation-native`: real local Light and Color controls through settlement. Linux handoff logic tested in Node, not on Linux hardware.                                                                           |
| 5. RAW scheduling                                                                                | Keep `editor-preview-policy.ts` unchanged. The fixed 88-tile workload moves waiting between phases; removing cancellation points did not remove the expensive math.                                                                                                                                                                      | D diagnostic below; same reference policy and final witnesses.                                                                                                                                                                                                                                                                                                                                                  |
| 6. Uncached views                                                                                | `masked-texture-point.mjs`, `interactive-fit.ts`: write the final selected Float32 pixels directly to a same-device storage texture. Read the numerical status, not the whole linear image. `library.ts`, `full-previews.ts`: recheck authoritative source and history revision without fetching mask or depth planes.                   | `mask-edge-gpu` warm/fresh SDR and HDR, `full-previews` replaced source, stale revision, cancellation and corrupt transfers. 3072 × 2048 physical passes at exactly 48 MiB; 3073 × 2048 refused. The target-generation ramp is separate from same-target results.                                                                                                                                               |
| 7. Native readiness                                                                              | `depth-blur/service.ts` borrows the active source's already verified base only for matching source, grid, model and hash. Existing working identity already separates blur from downstream changes. `mask-stack-preparation.ts`, `masked-texture*.mjs`, `preview-worker.ts` retain one admitted native field.                            | `masked-preview-confirmation-ui`: check blurred linear file inode, timestamp and hash across downstream Exposure and Undo while the prepared stack changes. `masked-texture-production-gpu`: amount change, sign reversal, changed global, earlier root, parent and poisoned field against fresh native results.                                                                                                |

### Why a draft can move without changing the saved photograph

The existing WebGL working source has already consumed the upstream
spatial edits. For each enabled Texture in processing order, start from
that source at 1:4, apply global edits and the already entered lower
roots, and reconstruct a scalar signed-asinh residual from the two
contributing interpolation anchors. The display shader reapplies the
point pipeline at viewport resolution. It reads a residual **only** for
covered, non-hidden pixels at that root, then applies the root's Light
and Color and blends once. It uses the raster luminance coefficients and
the same prepared range, generated, edge and compound coverage. Outside
the union it executes the ordinary point calculation. This is a preview
of a frequency band, not the full native 97-anchor reconstruction.

The draft has its own gesture, increasing serial, confirmed stack,
revision, epoch, target and dimensions. It never advances the canonical
presentation serial, supplies histogram or clipping samples, enters a
confirmed cache, or establishes a revision for history, Console or export.
The existing updating handoff can retain the painted buffer until a real
native replacement. No active input can queue more than one replacement.
The endpoint is not a new result merely because a slider label moved.

This route needs an existing point-mask program and a ready prepared
overlay at Fit in After mode. A stack containing **only** spatial controls
without an active point program, unsupported geometry, a draft grid below
16 pixels per side, or insufficient budget keeps the previous behavior.
No live claim for Before, Split, manual zoom, HDR, or local Texture amount.
One float RGBA prefix plus one scalar per Texture per quarter-grid pixel
costs 7,934,440 bytes on C (586 × 677 × 20), capped at 32 MiB. This is
tracked GPU storage, not a physical GPU peak. There is no new disk tier.

### Failed attempts and diagnostics

- Direct resubmission as soon as the GL fence fired produced **47 fenced
  draws but only two following-frame observations** on one C drag. On the
  first run with a new shader the other drag took 2.84 s and had zero
  responses (`playwright-20261221T164117Z-draft-c1`). Repeating that
  schedule warm gave only 3 and 1 responses. Waiting for one paint
  opportunity, while replacing rather than queuing pending inputs, gave
  39 and 39 in `playwright-20261221T164240Z-draft-c3`. Making the shader
  independent of image dimensions still left **2,256 ms** maximum
  silence the first time that shader ran; the reverse drag had 42
  responses in 794 ms (`playwright-20261221T164412Z-draft-c4`). This
  first-use cost is consistent with driver compilation, not a timed
  compiler trace. Do not extrapolate warm results to a cold shader cache.
- Patching values alone left the 16-root case at 1 and 0 responses
  (`playwright-20261221T164644Z-after-local1`). Applying the same
  bounded paint handoff to local input gave 15 and 14 in
  `playwright-20261221T164755Z-after-local2`. The first Texture-amount
  observer also tried to fence a transitional non-WebGL bitmap. It now
  requires the real editable WebGL surface; the original failed run
  `playwright-20261221T163250Z-before-local` is not an amount timing.
- Two baseline eye launches timed out **before the first click** waiting
  for the forced sRGB target (`playwright-20261221T163405Z-before-1`,
  `playwright-20261221T163545Z-before-stages`). The six-photo HDR
  prelude followed by the SDR series reproduced a valid starting state.
  Keep the target check. The transition lap tests rejection, not a
  guarantee that an invalidated one-shot Fit will be reissued mid-ramp.

### Same-device Fit diagnostic

`playwright-20261221T163722Z-before-stages-hdr` and
`playwright-20261221T164935Z-after-stages-hdr` ran six RAWs then the
ten eyes. Separate disposable builds logged only viewport timings and
digests and timed the authoritative check. All four matching unseen-eye
viewport and RGB histogram hashes agreed. No native file or private photo
was used as a reference. These are elapsed host intervals, not shader
timestamps. The readback measure includes validation; do not sum overlapping
sub-stages. A smaller host transfer does **not** eliminate the final
display-encoded half-float viewport transfer.

| Workload | Metric and units                | Before | After | Absolute change | % change | n per arm | Verdict                       |
| -------- | ------------------------------- | -----: | ----: | --------------: | -------: | --------: | ----------------------------- |
| Miss     | Display and fence, median ms    |   81.5 |  76.1 |            −5.4 |    −6.6% |         4 | Still dominant                |
| Miss     | Readback through validation, ms |   14.9 |  13.4 |            −1.5 |    −9.7% |         4 | Small                         |
| Miss     | Hash, ms                        |    7.1 |   7.2 |            +0.1 |    +1.4% |         4 | No clear change               |
| Miss     | Whole display function, ms      |  106.9 |  98.9 |            −8.0 |    −7.5% |         4 | Excludes upstream composition |
| Miss     | Identity recheck, ms            |    0.6 |   0.3 |            −0.3 |   −52.8% |         4 | Not the bottleneck            |
| Miss     | Click to visible, ms            |  309.3 | 254.0 |           −55.3 |   −17.9% |         4 | Above 100 ms                  |
| Return   | Click to visible, ms            |   36.4 |  38.0 |            +1.6 |    +4.4% |         6 | Slower sample                 |

Planned peak RAM/GPU at display: 1,277,634,532 / 686,530,120 bytes
in both diagnostics. The earlier plane allowance covers the new
destination. This is the planner's reservation, not measured physical
memory or the whole app. The lightweight check saves under a millisecond
here and is not an explanation for the whole click difference.

### RAW scheduling decision

Six diagnostic launches in the order 32, 64, 128, 128, 64, 32 on the
frozen application, two D drags each. Only change `tileBatch: 32` in
the reference policy for the 64 and 128 arms. The reference arithmetic,
tile size, histogram, status readback and completion fences stayed on.
The renderer's existing `frameTimings` provides elapsed host intervals.
During these runs only, measure `localMaskStatusReadback.mapAsync`
separately and count `jobs.length / 4` at each submission until the
next completed frame. No GPU timestamps, tracing or profiler.

| Median unless specified                            |              32 |              64 |             128 |
| -------------------------------------------------- | --------------: | --------------: | --------------: |
| Tile runs per changed 88-tile frame                |               3 |               2 |               1 |
| Visible results / 192 inputs                       |              32 |              32 |              36 |
| Queue age, ms                                      |             4.5 |             4.5 |             4.5 |
| Tile submission, ms                                |             0.1 |             0.1 |            <0.1 |
| Intermediate tile fences, ms                       |            62.7 |            60.3 |               0 |
| Numerical status map including queued GPU work, ms |            24.3 |            24.8 |            81.6 |
| Offscreen fence, ms                                |             0.2 |             0.3 |             4.5 |
| Recovery copy / map / CPU copy, ms                 | 0.7 / 0.8 / 0.7 | 0.7 / 1.0 / 0.7 | 0.7 / 1.0 / 0.7 |
| Final blit fence, ms                               |             0.9 |             1.0 |             1.0 |
| Completed frame, ms                                |            91.2 |            90.8 |            89.0 |
| Per-drag input p95, ms                             |           112.2 |           110.4 |           107.3 |
| Longest gap per drag, ms                           |           103.7 |            99.7 |           104.1 |
| Reversal to first visible reversed input, ms       |           106.1 |           106.9 |           166.4 |
| Reversal min–max, ms                               |      99.4–110.9 |     103.1–171.7 |     161.2–174.1 |
| Last input to normal, ms                           |           349.1 |           342.0 |           305.6 |

No extra submitted tiles between measured completions at any size.
That is **not** zero discarded input: 160, 160 and 156 delivered values
respectively had no distinct observed result. The counter does not see
unpublished work after the last completion. All final hashes and Undo
matched. The 128 arm improved some timings but cost 60.3 ms more at
reversal. The 64 arm had the same response count and a worse reversal
tail. Neither justified longer non-interruptible work. The dominant time
is evaluating and waiting for 1,487,200 changed texels, not copying the
recovery plane. No reduced arithmetic, lower resolution or artificial
delay to input was used.

Run IDs, in order, prefixed with `playwright-20261221T`:
`164448Z-before-raw32`, `164459Z-before-raw64`, `164509Z-before-raw128`,
`164520Z-before-rev-raw128`, `164530Z-before-rev-raw64`,
`164541Z-before-rev-raw32`.

### Native field experiment

Use the native half-grid pair of Float32 values **after** reconstruction
and **before** the first Texture amount, rooted in the entering pixels,
not the mask's name. Changing Exposure, an earlier point adjustment,
the working parent, domain, geometry or balance invalidates it. Earlier
generated or sampled coverage declines reuse. Validate the parent on
every native job and check the field digest before reuse. No use in
exports. With spare admission, the worker can retain one field (maximum
32 MiB, 12,695,104 bytes on C) across its same-parent raster proof. Allow
three field sizes in the native RAM calculation, plus GPU readback
headroom before capture. Release on an unrelated job or worker retirement.

Separate A/B/B/A amount-only diagnostic, prefixed `playwright-20261221T`:
`165241Z-before-local-field`, `165254Z-after-local-field`,
`165305Z-after-local-field2`, `165315Z-before-local-field2`. Both new
arms recorded a miss then reuse and the same two native candidate hashes
as both old arms (`fed70af4…` → `e4139d11…`). Last input to normal
was 1,943 and 1,924 ms before versus 1,750 and 1,817 ms after. This is
a modest saving, not live local Texture. The numeric control still
commits on release. The native proof and canvas replacement remain.

## Reproduction

Use the [native prerequisites](../install.md#native-prerequisites) and
the [foreground harness](../background-testing.md) on an idle desktop.
Keep a separate copy of the clean `out` tree. Use the same lockfile
and absolute temporary directory on both sides. Never build over a
running Playwright group. Read each invocation's `summary.md` before
its selected `summary.json` or benchmark evidence.

```sh
export TMPDIR="$(realpath "$TMPDIR")"
npm run verify -- --plan --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target hdr-slider-benchmark
# First application only, no older baseline available:
npm run benchmark:preview -- --foreground
# Set BEFORE_RUN to this run's directory under artifacts/verification/.
mkdir -p artifacts/review252/before
cp "$BEFORE_RUN"/benchmarks/preview/results/*/benchmark.json artifacts/review252/before/
shasum -a 256 "$PWD/artifacts/review252/before/benchmark.json"
# After the same first three commands on the second application:
IRODORI_PREVIEW_BASELINE="$PWD/artifacts/review252/before/benchmark.json" npm run benchmark:preview -- --foreground
```

For alternation, use the same test sources with the frozen application
in `out/` and then with the candidate in `out/`, not two different
observers. Use a new isolated profile for each case. The new positive
Texture assertion runs **after** the `masked-exposure` annotation is
recorded: the old application is expected to fail that assertion. Do
not remove it or count the negative control as a passing suite.

```sh
IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0 npx playwright test \
  --project=raw-gpu tests/masked-navigation-native.spec.ts \
  tests/masked-preview-confirmation-ui.spec.ts --workers=1 \
  --grep 'masked Exposure [ABCD]|local controls at warm|local Texture amount|six edited RAWs reuse Fit|eight masks: unpredicted'
```

Function counters are diagnostics, not GPU timings. To reproduce them
on a disposable copy of **each** non-minified build, run this once before
the focused command. Do not retain or package these copies. Without
marks, the helper reports the function counts as unavailable.

```js
// node, from the project root
const fs = require('node:fs')
const dir = 'out/renderer/assets'
const file = dir + '/' + fs.readdirSync(dir).find((n) => /^index-.*\.js$/.test(n))
let source = fs.readFileSync(file, 'utf8')
for (const [fn, label] of [
  ['packLocalMasks', 'pack'],
  ['maskBaseAtlasPlan', 'atlas'],
  ['validateMaskBaseContent', 'base'],
]) {
  const entry = new RegExp(`function ${fn}\\([^\\n]*?\\) \\{`)
  if (!entry.test(source)) throw Error(fn)
  source = source.replace(entry, `$&performance.mark("mask-probe:${label}");`)
}
fs.writeFileSync(file, source)
```

The local observer reads the selected root's Light or Saturation word at
the actual WebGL upload, fences the photo draw, and requires the same
visible presentation on the next animation frame. A moving Texture
amount label cannot match a point control. Shader work, uploads,
memoization and application-level edits are different counts. Time the
depth tools with `--grep 'live Depth Blur'` separately: those controls
do not submit a new Photo request during movement. The response count
is zero for the observed unchanged request, not the number of times
the handles moved.

### Reading the controls

- The uncorrected benchmark is **not** a mask edit. With the original
  app the four legacy generation times were 2,008 / 1,998 / 2,041 /
  2,034 ms; the GPU times were 2,407 / 2,468 / 2,413 / 2,389 ms. Its
  presentation took 150–153 ms versus legacy's 284–300 ms. The deficit
  was in generation, not showing the generated image. `preview-benchmark`
  uses the same Sony fixture but a separate 800 × 600 draw and its own
  worker and transport protocol. Neither the raster draft nor the
  spatial Fit offer runs in that workload. Keep the legacy comparison
  and the matched 15% regression gate distinct.
- A, B and C used ANGLE Metal on the Apple M4 Pro, D the WebGPU Apple
  `metal-3` adapter with reference arithmetic. SDR output, Fit at
  1440 × 900 content with Console closed, DPR 2, 1564 × 1558 canvas.
  JPEG: 2344 × 2708. Sony RAW: 5422 × 3622. The eye and lap tests use
  their own registered viewport and memory policy (automatic RAM,
  6144 MiB GPU, 2284 × 1294 physical eye viewport). The six-photo
  harness requests HDR on the actual display. This is not a measurement
  of HDR luminance or physical scanout.
- The main-process diagnostic samples Electron `getAppMetrics()` every
  100 ms while dragging and settling. The sum of `workingSetSize` can
  double-count shared pages, omit independent Node/native processes and
  miss short peaks. It is not a peak private footprint or a VRAM counter.
  IPC handler times use the main clock; they can overlap and are not
  gaps or segments that can be added to renderer times.

## Existing performance gates

**Two failures on both builds.** An unchanged failure is still a failure.
`benchmark:preview` used the original `benchmark.json`, not an
after-the-fact tolerance. The candidate runner's snapshot matched its
SHA-256 exactly; the candidate result hash is
`dd444aadb1f705bb7dd70506a135eaacd91f1de69912391e3a4910ad7a93308a`.
Both the CPU and GPU uncorrected 15% checks passed. The separate
GPU-faster-than-legacy assertion failed on both. The cached GPU beat
the 19.205 ms limit and corrected GPU beat corrected CPU.

| Workload      | Median total ms |    Before |     After | Absolute change ms | % change | n per arm | Verdict                        |
| ------------- | --------------- | --------: | --------: | -----------------: | -------: | --------: | ------------------------------ |
| Legacy        | Cold            |  2,316.39 |  2,308.83 |              −7.57 |   −0.33% |         4 | Reference                      |
| CPU           | Cold            | 43,877.53 | 44,198.27 |            +320.74 |   +0.73% |         4 | Within 15%                     |
| GPU           | Cold            |  2,560.30 |  2,629.07 |             +68.77 |   +2.69% |         4 | Within 15%, slower than legacy |
| CPU corrected | Cold            | 43,845.71 | 43,779.04 |             −66.67 |   −0.15% |         4 | Reference                      |
| GPU corrected | Cold            |  2,410.58 |  2,434.83 |             +24.25 |   +1.01% |         4 | Faster than CPU                |
| Legacy        | Cached          |     16.70 |     16.70 |                  0 |       0% |        32 | Similar                        |
| CPU           | Cached          |     16.80 |     16.85 |              +0.05 |   +0.30% |        32 | Similar                        |
| GPU           | Cached          |     13.15 |     13.25 |              +0.10 |   +0.76% |        32 | Pass                           |
| CPU corrected | Cached          |     16.80 |     16.80 |                  0 |       0% |        32 | Similar                        |
| GPU corrected | Cached          |     13.30 |     13.30 |                  0 |       0% |        32 | Similar                        |

`hdr-slider-benchmark` failed on continuous Fit Exposure. Both registered
runs recorded **5 matching frames and 5 histograms** for the reported
40 input values, with zero policy failures, versus the minimum 30 of
each. Paced p95 for 40 observations: frame 100.5 → 100.3 ms (−0.2 ms,
−0.2%), histogram 95.9 → 96.6 ms (+0.7 ms, +0.7%). The exact rerun
`playwright-20261221T172640Z-after-hdr-confirm` also failed, at 4/4.
The partial reports show reference frames near 86 ms; no evidence
for the remaining controls or 100% in those runs. The benchmark was
not modified to keep going after its gate or to count held frames.

## Validation notes

| Invocation            | Run ID                                      | Passed / failed / skipped | Seconds | Exit and scope |
| --------------------- | ------------------------------------------- | ------------------------: | ------: | -------------- |
| `npm run check`       | `2026-12-21T16-54-44.405Z-check-N7LrBt`     |            1,175 / 0 / 36 |   52.89 | 2, incomplete  |
| `npm run check` again | `2026-12-21T17-43-14.779Z-check-KIbx1l`     |            1,175 / 0 / 36 |   52.78 | 2, incomplete  |
| Final navigation      | `2026-12-21T17-18-07.125Z-check-RrhO8r`     |            1,197 / 0 / 36 |  449.36 | 2, incomplete  |
| Final HDR sliders     | `2026-12-21T17-25-36.870Z-benchmark-4ovP5G` |            1,175 / 1 / 36 |   63.48 | 1, failed      |
| Final preview         | `2026-12-21T17-26-49.969Z-benchmark-0rtfM2` |                 0 / 1 / 0 |  392.86 | 1, failed      |
| Additional 28 targets | `2026-12-21T17-33-23.116Z-check-ECETxE`     |            1,327 / 0 / 36 |  403.90 | 2, incomplete  |

The two final functional selections together have **1,349 distinct
passes**, no failures and 36 Linux-only `native-raw-executable` skips.
The same Node tests run multiple times; do not sum the counts. The
final selections include type checking, lint, formatting and production
builds. All 22 navigation cases passed, including the corrected B witness,
the direct shared edit API during a manual gesture, cancellation, Undo
during refinement and switching photos. This is not a live AI session.
The final registered run without extra function marks also observed 43 and 42 C
responses, p95 25.9 and 25.2 ms, longest gaps 35.4 and 46.1 ms, no hidden
or stale frames. This additional sample does not erase the 105.9 ms
miss in the paired runs. The display-change test held a real normal
render, changed target generation and verified the obsolete receipt
retired before the new image could present. The additional selection
includes the real prepared-raster, histogram, worker lifecycle, Depth
Blur, RAW, HDR, export, and Sunflower checks. The functional selections
exceeded the normal 60 s routine budget; `check` exceeded 15 s.

The first candidate selection (`2026-12-21T16-55-59.907Z-check-ecfiLh`,
1,196 passed, one failed, 36 Linux-only skips, 457.57 s, exit 1) caught
an invalid B starting witness. The exact B rerun failed as well. The
expected PNG digest `5dc240f8…` is **A**, the unmasked photograph; the
Undo result `f86f0022…` is the masked B starting picture. The working
frame's geometry revision could arrive before the first mask atlas
finished decoding. `playwright-20261221T170439Z-after-witness` and
`playwright-20261221T170450Z-before-witness` checked active GL uniforms,
serials and pixel digests across each gesture. Both builds agreed on
`f86f0022…`, both final results, and both Undo results. The warm
observer now requires the actual masking program, loaded layers, 65,536
histogram samples, the GL fence and Fit observation before the starting
and Undo witnesses. There is no sleep, image tolerance or retry of a bad
pixel comparison. This distinguishes warm feedback from the earlier
unmasked instant; it does not prove a gapless initial mask activation.

The final paired runs also include a correction to upload curves to the
draft's own GL program: uniform state is not shared with the canonical
program. `masked-texture-raster-webgl` compares a real two-Texture draft
to the point-only path with transparency. It requires a change inside,
exact alpha and hidden RGB, unchanged pixels outside the covered area,
and no advancement of the confirmed presentation serial.

### Remaining commands and platform scope

The additional registered selection is:

```sh
npm run verify -- --foreground \
  --target hdr-presentation-cache --target hdr-presentation-cache-ui \
  --target hdr-source-cache --target hdr-first-surface-service \
  --target full-previews --target full-previews-raw \
  --target preview-process-lifecycle --target masked-texture-production-gpu \
  --target masked-texture-preview-gpu --target masked-texture-raster-webgl \
  --target mask-texture-ui --target masks-webgl --target mask-compound-webgl \
  --target mask-edge-gpu --target mask-ranges-gpu --target hdr-navigation-snapshot \
  --target hdr-histogram-lifecycle --target hdr-gesture-handoff \
  --target edit-gesture-commit --target depth-blur-gpu --target depth-focus-range \
  --target depth-blur-editor --target export-rendering --target export-resources-gpu \
  --target hdr-jpeg-ui --target hdr-content-gpu --target sunflower-fidelity \
  --target detail-preview-cache-gpu
```

Device follow-up remains under [#46](https://github.com/VaclavKlima/Irodori/issues/46)
and [Bazzite verification](https://github.com/VaclavKlima/Irodori/issues/35).
With the project's Linux x64 native RAW and accepted codec prerequisites
installed, run `npm run check`, the two foreground selections above,
`npm run verify -- --foreground --target hdr-first-surface-ui --target hdr-first-surface-orientation-gpu --target hdr-source-cache-admission-ui`
and the same paired observers separately on the RX 7900 XTX and Radeon
610M. Record actual devices, memory, display ramps, shader warm-up,
active local Light and Color handoff, same-key replacement, error and
cancellation paths and all final witnesses. Use a baseline captured on
**that** machine. The Mac validation cannot qualify Linux's interactive
precision or native host, Windows, physical HDR, or private photographs.
No full-suite, packaging or 120 Hz investigation is implied.

### Remaining bottlenecks

1. Measure first-use shader compilation separately from a warm draw;
   the large first-use gap is unresolved. A single supported draft now
   gives useful interaction, but it does not remove canonical proof,
   bitmap and texture upload costs after release.
2. The RAW reference color pass and 61 ms coverage reauthorization
   deserve separate experiments. Moving waits or raising the queue
   depth alone did not remove the work.
3. Keep cold spatial preparation, saved-depth reuse and live focus
   distinct. A focus/radius change still rebuilds the blurred parent
   and downstream stages. The new field helps amount changes only
   when its exact entering image survives.
4. The preview legacy and HDR burst gates, the 100 ms worst-gap goal,
   and other-device acceptance remain open. No quality, precision or
   resource limit was relaxed to turn these into passes.
