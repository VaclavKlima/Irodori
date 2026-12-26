# Round 8 · Live RAW adjustments on Apple Silicon

**The photograph now changes while dragging. Mac performance acceptance is still on hold.** The final build showed a distinct image and matching histogram in all 480 directions across 160 sustained drags with local Texture. The controls showed none. Not one candidate drag met all three live goals. At four masks the first change took about 194–214 ms, useful feedback ran at 7.64–10.71 changes/s and the median release-to-normal time **increased** in every camera/control/cadence cell.

[PR #252](https://github.com/VaclavKlima/Irodori/pull/252) · [Issue #46](https://github.com/VaclavKlima/Irodori/issues/46) · [Review and seven inline requests](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6500846003) · [Camera addendum](https://github.com/VaclavKlima/Irodori/pull/252#issuecomment-8045878496) · [Measurements ZIP](https://github.com/VaclavKlima/Irodori/releases/download/evidence-pr252-r6-r8/irodori-pr252-benchmarks-r6-r8.zip) · [SHA-256 and extraction](edited-preview-reuse.md#benchmark-archive) · [Round 7](edited-preview-round-7.md)

Measured `561f0d7` against `fcf2845` production for the common cameras, and against `86e42fc` production for the same α900 file. **Pristine α900: unsupported → supported**, not a latency improvement. Four first-attempt pairs per performance comparison on one M4 Pro, 24–25 December 2026. The original processing/presentation gate passed. No Linux, Windows, external-monitor or physical HDR-output acceptance.

## What changed on screen

### Four ordered masks, second mask Texture +12

Times are ms. Control had **zero** useful changes in every row, so its live latencies and relative speedups are unavailable. Image is the first changed draft after input; image + graph is the first accepted joint observation. A zero observed lag means both were already present in the same animation-frame sample, not that graph computation was free. Each row represents eight drags per build. For the original ZV-1 Exposure trace, the four pairs yielded **278 in-direction changes from 2,048 inputs**, up from zero. The separate pristine run had zero from 512 Exposure inputs. It did not measure Temperature.

| Camera · control · requested Hz | Delivered Hz, B/C → A | Useful/s |  Image | Image + graph |    p50 |    p95 | Max gap | Reversal |
| ------------------------------- | --------------------: | -------: | -----: | ------------: | -----: | -----: | ------: | -------: |
| ZV-1 · Exposure · 60            |          59.95 → 59.9 |    10.56 |  213.9 |         213.9 | 108.75 |  120.6 |   233.8 |   147.82 |
| ZV-1 · Exposure · 120           |        119.12 → 96.97 |     9.35 | 209.45 |        209.45 | 104.05 |  198.9 |   226.1 |    134.5 |
| ZV-1 · Temperature · 60         |          60.1 → 59.95 |    10.71 | 206.45 |        206.45 | 103.97 | 119.05 |  225.65 |   123.75 |
| ZV-1 · Temperature · 120        |         119.45 → 96.8 |     9.57 |  206.3 |         206.3 | 103.47 |  195.7 |  237.95 |   131.78 |
| α900 · Exposure · 60            |               60 → 60 |     9.06 | 200.22 |        200.22 | 117.08 | 198.55 |   245.6 |      139 |
| α900 · Exposure · 120           |        119.12 → 98.05 |     7.64 | 205.62 |        205.62 | 114.65 | 198.75 |   274.8 |   157.68 |
| α900 · Temperature · 60         |          60.1 → 60.02 |     9.59 | 194.05 |        194.05 |  116.7 |  129.5 |   196.8 |    162.2 |
| α900 · Temperature · 120        |        119.12 → 99.05 |     8.48 | 199.05 |        199.05 |    111 | 192.15 |   206.8 |      145 |

Each 120 Hz request delivered only about 97–99 inputs/s on the candidate, down from about 119. At 60 Hz the request was closely matched. Delivered events, not synthetic frame counts, determine the rates. The α900 used a 6144 MiB GPU policy. The ZV-1 used automatic policy; do not compare the two cameras as optimization arms.

### Release, memory and regressions

Arrows are control → candidate. Hold and blank are measured time per drag, not frame counts. Save is the first history notification after release, not completion of native processing. Last draft counts only an exact final serial with its graph; it was observable on **80 of 160** prepared candidate drags, none on the controls. The other 80 are missing, not instantaneous. The normal receipt and settled pixels were checked separately. Peak is the sampled sum of Electron working sets, including shared pages, not physical GPU allocation.

| Case                     |  Old native held |     Blank | Last draft A | Save A |  Release → normal | Paired Δ | Δ medians | Relative |          Peak MiB |
| ------------------------ | ---------------: | --------: | -----------: | -----: | ----------------: | -------: | --------: | -------: | ----------------: |
| ZV-1 · Exposure · 60     | 2118.65 → 209.78 |    84 → 0 |       124.92 |   5.67 | 1295.15 → 1599.83 |   +20.57 |   +304.68 |  +23.52% | 1389.32 → 1404.75 |
| ZV-1 · Exposure · 120    |   1063.9 → 205.4 | 78.88 → 0 |       111.42 |   5.53 | 1277.55 → 1627.95 |  +201.82 |    +350.4 |  +27.43% | 1200.48 → 1495.06 |
| ZV-1 · Temperature · 60  |  2129.8 → 201.55 |  75.9 → 0 |       110.42 |   5.33 | 1261.62 → 1455.38 |   +49.73 |   +193.75 |  +15.36% |  1332.6 → 1408.39 |
| ZV-1 · Temperature · 120 | 1069.08 → 201.78 | 76.35 → 0 |       108.85 |   5.58 |  1253.97 → 1604.3 |   +81.88 |   +350.32 |  +27.94% | 1151.22 → 1436.38 |
| α900 · Exposure · 60     | 2116.38 → 196.47 | 81.75 → 0 |       141.55 |    5.3 | 1512.28 → 1720.78 |  +134.95 |    +208.5 |  +13.79% |  1160.8 → 1409.62 |
| α900 · Exposure · 120    | 1064.25 → 201.85 | 88.42 → 0 |       128.62 |   6.88 | 1509.38 → 1720.65 |   +94.55 |   +211.28 |     +14% | 1277.61 → 1426.76 |
| α900 · Temperature · 60  | 2129.07 → 187.57 | 81.95 → 0 |        135.9 |    5.4 |  1489.83 → 1709.3 |   +223.1 |   +219.47 |  +14.73% | 1153.35 → 1352.24 |
| α900 · Temperature · 120 |  1071.88 → 194.7 | 76.67 → 0 |       128.93 |    5.1 | 1485.62 → 1702.58 |   +86.95 |   +216.95 |   +14.6% | 1210.15 → 1392.65 |

The ZV-1 Exposure 60 Hz release difference is +305 ms between medians but only about +21 ms as a median within pairs. Cold versus restored native work varied sharply with cadence order. The per-launch values below matter more than a single percentage. No zero denominator was used. The preview gate measures a different workload; it does not excuse these regressions.

### Mask count and native controls

Same two directions and both requested cadences on `tests/fixtures/sony-zv1.ARW`. None, range and Texture-off rows use the established native image observer. The range case is feathered. Texture-on rows require joint image and graph feedback. Only those rows test prepared feedback. The original masked A–D and real Temperature-at-100% controls are also retained separately.

| Roots · control              |   Useful/s 60 |  Useful/s 120 | A p95 60 | A p95 120 | A first 60 | A first 120 |
| ---------------------------- | ------------: | ------------: | -------: | --------: | ---------: | ----------: |
| 0 · None                     |  31.7 → 31.74 |  31.2 → 31.13 |    55.95 |     46.25 |      41.67 |       41.12 |
| 1 · Feathered range          | 29.44 → 29.43 | 28.47 → 28.53 |    56.65 |     52.55 |      43.23 |       45.73 |
| 1 · Ordered, Texture off     | 29.68 → 29.64 | 28.97 → 28.92 |     56.3 |      52.7 |      42.35 |       44.58 |
| 1 · Texture on, Exposure     |     0 → 10.78 |      0 → 9.69 |    121.2 |    165.85 |     181.82 |       174.8 |
| 1 · Texture on, Temperature  |     0 → 10.77 |      0 → 9.75 |   119.95 |     164.3 |     182.38 |      176.32 |
| 4 · Ordered, Texture off     | 29.57 → 29.57 | 28.68 → 28.47 |    54.45 |     51.55 |         43 |       44.88 |
| 4 · Texture on, Exposure     |     0 → 10.56 |      0 → 9.35 |    120.6 |     198.9 |      213.9 |      209.45 |
| 4 · Texture on, Temperature  |     0 → 10.71 |      0 → 9.57 |   119.05 |     195.7 |     206.45 |       206.3 |
| 6 · Ordered, Texture off     | 29.13 → 29.12 | 28.03 → 28.39 |     56.7 |     53.75 |      42.55 |       46.17 |
| 6 · Texture on, Exposure     |      0 → 9.95 |      0 → 8.84 |   125.35 |    195.25 |     210.18 |       208.7 |
| 6 · Texture on, Temperature  |     0 → 10.43 |      0 → 9.15 |   120.45 |    196.45 |     205.93 |       212.5 |
| 12 · Ordered, Texture off    | 27.94 → 27.94 | 27.24 → 26.92 |    60.15 |     54.95 |       42.4 |       45.33 |
| 12 · Texture on, Exposure    |      0 → 9.95 |      0 → 8.66 |    126.6 |     204.5 |     223.12 |      223.12 |
| 12 · Texture on, Temperature |     0 → 10.05 |      0 → 8.97 |    122.3 |       203 |     216.72 |      218.88 |

Across all prepared cases, 20,560 trusted inputs produced 3,051 distinct joint observations before release. Of those, 362 missed their direction, leaving **2,689 useful**. The other 17,509 inputs had no matched live paint. No candidate blank or stale samples were recorded in this sustained set. **86** additional distinct observations after release did not count. The controls accumulated about 13.04 s of blank time, with 0/384 ZV-1 and 0/96 α900 directions responding. There is no old-build latency percentile for a frozen drag.

<details>
<summary>Four-mask runs in pair order, both directions combined per cadence</summary>

| Case                     |    A useful count |                    A useful/s |                         A p95 |                        B/C release |                            A release |
| ------------------------ | ----------------: | ----------------------------: | ----------------------------: | ---------------------------------: | -----------------------------------: |
| ZV-1 · Exposure · 60     | 45 / 46 / 45 / 44 | 10.58 / 10.79 / 10.53 / 10.32 | 120.6 / 120.6 / 119.9 / 123.2 |   1740.85 / 849.45 / 837 / 1794.55 |   1771.1 / 860.35 / 1443.1 / 1756.55 |
| ZV-1 · Exposure · 120    | 24 / 25 / 25 / 24 |      9.16 / 9.34 / 9.4 / 9.36 |   200.8 / 181.1 / 197 / 211.4 |      831 / 1720.4 / 1774.9 / 834.7 |  1160.85 / 1794.2 / 1827.55 / 1461.7 |
| ZV-1 · Temperature · 60  | 47 / 46 / 46 / 45 | 10.99 / 10.71 / 10.71 / 10.55 |   120.1 / 118 / 120.7 / 113.6 |   816.6 / 1764.3 / 1686.95 / 836.3 |    1159.05 / 1751.7 / 1755.5 / 867.2 |
| ZV-1 · Temperature · 120 | 25 / 26 / 26 / 24 |      9.34 / 9.8 / 9.79 / 9.03 | 182.9 / 209.5 / 183.6 / 207.8 |  1673.85 / 830.6 / 834.1 / 1719.05 |  1764.25 / 1444.35 / 856.25 / 1792.4 |
| α900 · Exposure · 60     | 39 / 38 / 39 / 38 |     9.17 / 8.94 / 9.17 / 8.94 | 200.9 / 191.2 / 202.3 / 196.2 | 2028.7 / 1007.2 / 1007.95 / 2016.6 |     2236.4 / 1069.4 / 1381 / 2060.55 |
| α900 · Exposure · 120    | 20 / 21 / 20 / 19 |     7.65 / 8.05 / 7.61 / 7.62 |   195 / 194.9 / 202.5 / 227.7 | 1002.8 / 2013.05 / 2032.6 / 1005.7 | 1378.25 / 2139.35 / 2063.05 / 1068.5 |
| α900 · Temperature · 60  | 41 / 42 / 41 / 41 |     9.57 / 9.79 / 9.59 / 9.58 | 134.1 / 129.4 / 128.8 / 129.6 |  989.05 / 1982.75 / 1971.65 / 1008 | 1342.15 / 2086.3 / 2067.95 / 1350.65 |
| α900 · Temperature · 120 | 22 / 22 / 22 / 22 |      8.47 / 8.47 / 8.57 / 8.5 | 189.6 / 192.7 / 191.6 / 193.5 |   1973.65 / 997.6 / 989.8 / 2072.6 |  2093.7 / 1051.45 / 1349.9 / 2055.25 |

</details>

## Existing workflows

The rows below are first attempts, not the best of several retries. Values are medians of four per-launch summaries, except where explicitly pooled. Paired Δ is the median of the four individual A − control differences. Δ medians subtracts the two displayed medians; relative uses the unrounded control median. Percentiles use nearest rank or the original instrument's definition. A difference between p95s is not a percentile of savings. Intervals can overlap.

| Measure                                            |  Control | Candidate | Paired Δ | Δ medians | Relative |
| -------------------------------------------------- | -------: | --------: | -------: | --------: | -------: |
| Cold eight-mask Fit                                |    781.4 |    758.15 |   -24.15 |    -23.25 |   -2.98% |
| Same selection → native detail                     |  7222.45 |   6736.55 |   -262.6 |    -485.9 |   -6.73% |
| Depth + crop, eight-mask Fit                       |    932.2 |    924.45 |    -11.4 |     -7.75 |   -0.83% |
| Same Depth selection → native                      |  5351.55 |   5364.25 |    +5.85 |     +12.7 |   +0.24% |
| Ordinary early Exposure, feedback-conditioned      |  1038.25 |   1044.35 |     -1.8 |      +6.1 |   +0.59% |
| Held first native, early Exposure                  |   1032.2 |    1045.4 |    +10.1 |     +13.2 |   +1.28% |
| Early Temperature, feedback-conditioned            |  1130.35 |   1143.45 |    +24.5 |     +13.1 |   +1.16% |
| 100 ms cold Exposure, native held                  |  1090.45 |   1094.25 |     +3.3 |      +3.8 |   +0.35% |
| 100 ms automatic Exposure, native held             |  1120.75 |   1115.55 |   -18.05 |      -5.2 |   -0.46% |
| 100 ms disk Exposure, native held                  |  1349.25 |   1340.65 |     -4.2 |      -8.6 |   -0.64% |
| 100 ms GPU Exposure, native held                   |   999.85 |    1022.5 |     -3.3 |    +22.65 |   +2.27% |
| 100 ms GPU Temperature, native held                |   972.55 |      1016 |   +24.25 |    +43.45 |   +4.47% |
| Late disk Exposure, native held                    |   997.05 |   1013.35 |    +16.3 |     +16.3 |   +1.63% |
| 100 ms unblocked cold Exposure                     |  1097.15 |   1058.75 |    -38.4 |     -38.4 |    -3.5% |
| 100 ms unblocked automatic Exposure                |  1120.95 |    1129.9 |    +14.5 |     +8.95 |    +0.8% |
| 100 ms unblocked disk Exposure                     |   1343.2 |   1351.85 |    -1.25 |     +8.65 |   +0.64% |
| 100 ms unblocked GPU Exposure                      |   1096.6 |   1064.35 |   -32.85 |    -32.25 |   -2.94% |
| Warm browsing reversal → final native              |    758.5 |       737 |    -21.5 |     -21.5 |   -2.83% |
| Automatically prepared browsing → final native     |     4644 |    4504.7 |   -139.3 |    -139.3 |      -3% |
| Feathered RAW Exposure, changes/s                  |    28.55 |     28.88 |    +0.33 |     +0.33 |   +1.14% |
| Feathered RAW Exposure, p95                        |    55.65 |      56.2 |    -0.05 |     +0.55 |   +0.99% |
| Trusted Temperature at Fit, p95                    |    64.65 |     61.35 |     -2.9 |      -3.3 |    -5.1% |
| Trusted Temperature at 100%, p95                   |       36 |      35.1 |    -0.65 |      -0.9 |    -2.5% |
| 16 ordered raster masks, local Exposure p95        |     37.2 |     36.85 |    -0.15 |     -0.35 |   -0.94% |
| 16 ordered raster masks, local Saturation reversal |     25.1 |      36.5 |   +11.95 |     +11.4 |  +45.42% |
| 24 MP raster, one Texture root, longest silence    |     35.1 |      61.1 |   +15.65 |       +26 |  +74.07% |
| Depth focus release → normal                       |   4832.2 |   4908.85 |    +64.1 |    +76.65 |   +1.59% |
| Depth radius release → normal                      |   4911.3 |    4954.1 |    +37.6 |     +42.8 |   +0.87% |
| Paced Fit HDR Exposure, image p95                  |    47.45 |      46.8 |    -0.65 |     -0.65 |   -1.37% |
| Paced Fit HDR Exposure, histogram p95              |    47.45 |      46.8 |    -0.65 |     -0.65 |   -1.37% |
| Continuous Fit HDR Exposure, image p95             |    77.45 |     81.35 |     +0.9 |      +3.9 |   +5.04% |
| Paced 100% HDR Exposure, image p95                 |       35 |      34.1 |    -0.95 |      -0.9 |   -2.57% |
| Warmed Exposure, p95                               |    50.45 |     50.65 |     +0.2 |      +0.2 |    +0.4% |
| Warmed Temperature, p95                            |     50.5 |     50.25 |     -0.3 |     -0.25 |   -0.49% |
| Fresh HDR JPEG export, p95                         |  3173.37 |   3117.89 |   -122.3 |    -55.48 |   -1.75% |
| Subsequent original decode, p95                    |  2998.14 |   2991.25 |    -6.17 |     -6.89 |   -0.23% |
| Working source export, p95                         |  2637.05 |   2606.62 |   -25.35 |    -30.44 |   -1.15% |
| Retry using retained preparation, p95              |  3332.74 |   3269.84 |   -67.18 |     -62.9 |   -1.89% |
| 10 s agent sequence → final native                 | 12397.55 |  12381.22 |   -16.33 |    -16.33 |   -0.13% |
| Following manual adjustment → native               |  1760.25 |      1725 |    -37.2 |    -35.25 |      -2% |
| Agent start → visible change during export         |   117.65 |     114.1 |    -3.05 |     -3.55 |   -3.02% |
| Visible change → manual Enter returned             |    24.45 |      26.1 |     +1.9 |     +1.65 |   +6.75% |

- **Short releases:** among 16 committed quick gestures per side, pooled release-to-final-draft median / p95 was 234 / 275.6 → 221.4 / 274.6 ms. These include two candidate attempts with a later display-target failure. Each committed once. The four short cancellations per build wrote nothing. Do not mix clicks with sustained feedback.
- **Cache states:** the ordinary early control waits for feedback before release. The other 100 ms controls keep real time, with either the native reply held or no barrier. `probes` reports `interactive-fit`, `fit-cache` or `gpu`, first accepted input, changed image, drain, actual input occurrences and final readiness. The GPU Exposure return regressed even though the input-to-change interval barely moved. The unblocked result went the other way.
- **Other regressions:** longer silences on the one-root 24 MP raster and slower reversals of 16-mask Saturation are separate from Sony RAW support. The paired HDR burst and warmed adjustment gates failed on both builds. A fully responsive control or a completed export does not certify the image while dragging.
- **Targets:** ≥30 useful changes/s, input p95 ≤33 ms, first ≤50 ms, heavy Fit ≤300 ms, native ≤3 s, Depth ≤1.5 s, fresh export p95 <4 s. Fresh export passed. Heavy Fit, native, Depth and prepared live responsiveness did not. The 15% gate below remains unchanged.

## Review dispositions

### R8.1 · Reacquire an editable source, not a baked image

`FullPreviews` keeps the selected request's recipe and reopens its pinned post-Detail/post-crop linear parent on edit intent. The worker applies Exposure or WB and the ordered masks once. The renderer has one active conversion plus a replaceable latest input. Publication checks the owner, source digest, revision, serial, target and geometry. Crossing the original EV had exposed two canvases. `native prepared Exposure` reproduced it; the final renderer hides the underlying draw while the authenticated draft is shown. A late intermediate response cannot replace the last valid draft after release. The preview graph switches without interpolating the previous edit.

Keeping a live lease took about 120 ms for a worker edit, warm reacquisition about 135 ms and a cold read about 540 ms in the separate implementation probe. This small, non-acceptance experiment used the same 19,774,452-byte reduced source and equal output digests. Reacquisition avoids keeping 768 MiB RAM and 512 MiB GPU admission between gestures. A one-byte-free RAM case was refused. The planner leaves space for the worker and up to three renderer planes by reducing speculative tiles only. It never credits unallocated bytes to another owner, exceeds the hard limit or reduces native precision. The initial fixed cap was discarded after the display experiment below.

At 100% a prepared Fit is deliberately not substituted for native detail. The zoom test changes the slider, checks no reduced draft can appear, cancels and returns to Fit. It does **not** establish continuous prepared feedback at 100%. Edge-range masks and unsupported recipes have no new editable route. A refused draft is not counted as a response.

### R8.2 · Make a frozen drag fail

`prepared-feedback.helpers.ts` and `masked-exposure.helpers.ts` split the actual input sequence at each reversal. Every affected control invocation failed the new directional test, even when Undo and the settled image were correct. The eleven `provisional-feedback` cases include a frozen canvas, unchanged pixels, stale graph, repeated value with the wrong occurrence, post-release-only observations, late original, mismatched geometry/revision/target, mixed layers and renewed blanks. A fully live trace with no held sample passes. The first Temperature pilot incorrectly read the calibration from edit history; the fixed test reads the confirmed camera profile and checks the exact saved tint.

### What a live response means

The prepared test starts with the completed native image in Fit. The photographer moves the real slider, reverses twice and releases. Two mirrored sweeps per requested cadence share one app, with Undo and a pixel check between them. The 128 scheduled moves are not the denominator: count every trusted `input`, including Temperature's initial jump from As Shot to the middle of the track. Cadence is `(inputs − 1) / (last input − first input)`. Each pair uses the same order on both builds; Exposure starts with 60, 120, 120, 60 Hz across pairs; Temperature uses the opposite order. The schedule does not wait for a frame.

An eligible draft needs its own request, source, base revision, target generation, backing size, DPR and occurrence number. The main process verifies the full half-float plane digest; the renderer reports it only after the GPU queue fence. A later animation-frame sample must see the corresponding visible, non-animating three-channel graph for that same serial, a changed digest and changed paths. The trace separates first image from joint feedback. These are paint opportunities, **not** physical scanout, luminance measurements or a fresh pixel readback on every tick.

`observed` includes a valid response that missed its direction. `useful` excludes those arrivals, everything after pointer-up, invisible layers, duplicates and held pixels. The segment begins with the first delivered input in the new direction. Each must earn its own change. Missing latencies are null, not zero. `unmatched` includes coalesced, superseded and pending inputs; the trace does not infer a separate cause for every missing frame. A missing final draft does not earn native time as draft time. The native and history clocks start at release. `initialHold` measures the authorized old native layer while updating; `held` counts repeated draft observations, not extra responses. The raw maximum silence includes both boundary gaps.

The ordinary native and raster controls retain their original image observers and gates. Their image rates are **not** equivalent to a verified prepared image plus graph. Nor is the feedback-conditioned historical `adjust` release equivalent to the fixed-duration `quick` or unblocked `ungated` cases. The native benchmark uses 100% as one decoded image pixel per CSS pixel. Prepared Fit never stands in for 100% detail.

**Independent checks outside the timing interval.** On each camera the Exposure sequence 1 → 0 → −0.5 → 1 and Temperature sequence 6300 → 4400 → 6300 copied the complete submitted RGBA16F drawing buffer and checked each digest against the conversion receipt. All 14 draws and their three separately projected SVG paths matched; repeated inputs recovered the initial pixels and graph. The graph reference projects returned bins, not a second implementation of sensor analysis. This validates transport and display, not absolute colorimetry. Actual captures in the sustained case are taken before the drag, after settling and after Undo, not on each timed input.

### R8.3 · Expire idle use only

Main owns the 20 s idle deadline. The worker no longer keeps a second deadline. Review found that the general 30 s child retirement could still discard the conversion owner: an accelerated real child test failed before the fix. A per-child pin now lasts until the matching disposal receipt. A stale release cannot clear a new lease. Forced close, pressure, cancellation and device loss remain revocable. The controlled-clock suite covers gesture-first, adoption-first and forced revocation; the IPC suite checks actual child retirement, cancellation and cleanup.

Real foreground pointer tests held active movement for 25.72 s, paused and resumed across 25.53 s and escaped after 25.55 s. No early revision; one commit after each of the two releases, followed by Undo; none on Escape. Worker release acknowledgments arrived. An earlier Escape attempt lost the draft before Escape was dispatched, while its isolated retry passed. The child-idle counterexample is independent; it does not prove the cause of that 25 s failure.

### R8.4 · End the switch exemption and isolate target changes

The driver records the destination, binds fixed-sRGB draws to the live generation once per draw serial and requires confirmed workspace ownership. It checks every visible layer after the first completed destination draw, then releases the deliberately late conversion. The initial JPEG switch failed with 20 apparent stale samples: the valid Canvas2D/bitmap handoff had no WebGPU target stamp. After binding that receipt, a pilot classified an unchanged outgoing JPEG as stale because only post-click frames had been normalized. The final observer reads both snapshots identically. The pilot and its overbroad suffix retry are in `earlier.ledger`, excluded from the restarted pairs. Wrong-source, generation, mixed and blank controls still fail. All 16 switch / resize / external revision / device loss cases per side passed, plus a separate delayed prepared conversion after switching.

**Remaining failure:** `a1-quick` and `a4-quick` each failed the cold click. They saw 20 and 1 stale samples while the actual display generation moved 2 → 12 and 2 → 3. The selected native canvas had the committed revision but lagged the new display target. Both isolated retries passed at stable generation 2. This was not a delayed RAW over a new photo. The provisional observer correctly kept these as failures.

The earlier candidate saw 46 such samples during a 2 → 25 change. To isolate it we alternated P3 availability six times **after** the final native draw, checking 12 animation ticks per transition. The fixed 128-slot policy produced 25/23/23/23 mismatches vs 13/14/13/12 on Before. Reverting only that cap produced 13/13. The final budget-based policy gave **15/14/16/14 vs 14/13/15/13** on four fresh pairs. Both still failed strict zero-stale; A remained one tick worse in each pair. Revision 3 stayed visible, no draft and no blank. These are deliberately injected capability changes, not a physical monitor switch or a field failure rate. The native transition needs further work. We did not hide the old image, relabel it as current or weaken the assertion.

### R8.5 · Ordinary tile cost

In the separate diagnostic Metal build, 88 jobs covered 1,487,200 dispatched texels at the same backing size. The graph-enabled trial's 16-sample medians for display on / bypass were: tile GPU 26.80 / 2.69 ms, overlapping status-map wait 27.70 / 4.00, offscreen GPU 26.94 / 3.34, blit 0.066 / 0.262, image observation 36.75 / 16.55 and graph 50.05 / 25.00. The other two trials are in `implementation.tileProfiles`. These intervals are not additive. Bypass omits required color math. No correct rendering substitute was established; the production shader is unchanged. The ordinary uninstrumented controls above remain the performance evidence.

### R8.6 · Zero-Texture atlas

The six-root feathered Detail replay exposed 8 builds / 24 uploads / 8 evictions for eight edits. The temporary retention experiment used 1 / 3 / 1 and held 3,783,996 bytes until close. Both closed at zero; all eight planes and graph digests agreed. The initial ABBA warm worker medians were 55.09, 50.96, 52.18, 56.02 ms, not end-to-end results.

We also tested an isolated, uninstrumented prototype against the measured code. Use the same cold 3000 ms gesture, eight feathered roots with Texture amounts all zero, native reply held. Four alternating X/Y pairs gave 135.88 → 112.45 ms median delay and 216.9 → 186.3 ms p95, with all four plane sequences, native samples and graphs equal. Both showed six changes at the deliberately sparse 2/s input rate; release-to-native went 850.25 → 875.3 ms. This is a real improvement for those sparse inputs, not evidence for sustained cadence. **Not shipped:** changing coverage, order, geometry, target, pressure and device loss have not been fully qualified for this retained owner. No production shader or atlas behavior was changed for this experiment.

### R8.7 · Agent, manual handoff and concurrent export

Across four 22-call chains per build, 62 → 64 revisions got a matching preview. Terminal outcome per build: 72 superseded, 8 offscreen, 8 native with graph, 0 failed and 0 missing. A revision can paint before supersession. These counts are not a success percentage. `records` separates the tool return, preview and native milestones; the final manual revision had identical warm and restarted JPEGs.

In four additional runs per side a worker reported actual progress before the visible agent call. The interactive edit caused it to yield in **all eight** immediate handoffs. The job was running but waiting for foreground work. After Undo, a second manual input was sent on an active retry. All five exports per run completed with the original frozen revision, and graph, Undo and JPEG checks passed. The measured manual interval ends when Enter returns, not at a new native image. This proves interleaving and resumption, not simultaneous GPU execution.

The independent 30-minute `edited-raw-session` on A made 600 visits across all 104 entries from 24 unique originals, 100 native zoom/pan cycles and 30 each of Depth, masked and agent operations. Four exports and restart/history checks passed. Sampled Electron peak: 1,778,400 KiB. This is a stability run, not another latency pair.

### R8.8 and camera addendum · Sony DSLR-A900

The [unchanged RAW and permission review](../../assets/tests/images/raw/sony-dslr-a900/README.md) is [raw.pixls.us entry 5858](https://raw.pixls.us/json/getrepository.php), unnamed contributor, CC0 1.0, 37,933,568 bytes, SHA-256 `ac7c1532df77c321e8010aa1be60c1b9f245b1ac0db6f38fe617a73aae81af50`. The [manifest](../../assets/tests/images/raw/sony-dslr-a900/manifest.json) records the source, full sensor and three embedded image checks plus metadata/maker-note review. It is the only new photo. On the `433a9ab` observer with pristine production, embedded import and unpack worked, but native rendering refused twice: “HDR processing is unavailable for this RAW mode.” That is not a time of zero.

- Bundled LibRaw WASM 0.22.3: Sony `DSLR-A900`, `packed_load_raw()`, one 12-bit image, 6080 × 4048 active/stored, 12,160-byte rows, zero margins and flip 0. Square Bayer `[0,1,3,2]`, black 128, white 4095, four linear limits 3840. This capture's gains are `[2688,1024,1516,1024]`; gains and both matrices are read per file. Validate before and after unpack. Reject other loaders, sensor geometry, channel layout, orientation, pitch, levels and invalid calibration. The camera profile uses 2100–25000 K because blue response at +100 tint is invalid at 2000 and 2050 K. Existing ZV limits remain 2000–25000 K.
- Only this Apple Silicon packed mode is qualified. No A850, rotated/alternate recording mode, ZV lens table, HDR merge, native compressed-row path or other-device claim. A metadata-version change forces a fresh capability decision. The 6048 × 4032 default crop was **not** applied.
- Metal vs the independent scalar working image: all 73,835,520 RGB values compared, mean absolute error 0.0000026663 vs 0.002 allowed, 20 values above 1, 289 below 0, no nonfinite RGB or bad alpha. The independent camera RGB AHD comparison used 64-row readback strips, mean 0.0000008315, fraction over 64/65535 of 0.00017054 vs 0.001 allowed. No retained full CPU copy was added to the GPU path.
- Camera-only and final builds matched seven graph snapshots, including WB, Undo, the explicit crop and restart. The 6080 × 4048 quality-100 SDR JPEG matched the publication receipt, reference file and full decoded RGB digest (`df84d9bc…8cca`). This compares the two builds, not a camera-vendor JPEG or an absolute color calibration. The acceptance workload uses the explicit 6144 MiB GPU policy, not a claim that every automatic policy admits it.

| Scene-linear Texture parent |     Pixels | Float bytes | Aligned bytes/row |       Managed RAM / GPU bytes | Process high-water KiB |
| --------------------------- | ---------: | ----------: | ----------------: | ----------------------------: | ---------------------: |
| 6080 × 4048                 | 24,611,840 | 393,789,440 |            97,280 | 3,715,370,808 / 2,210,570,369 |              2,723,520 |
| Explicit 6000 × 4000        | 24,000,000 | 384,000,000 |            96,000 | 3,629,714,260 / 2,168,965,249 |              3,008,416 |

These are separate runs with 6,442,450,944 bytes per budget and existing reservations of 268,435,456 / 536,870,912 bytes. The process high-water mark is cumulative, not a per-stage delta. Full frame failed the old cap twice; the explicit crop succeeded. The general/raster cap remains 24 million. The larger resident scene-linear route requires the aligned float plane plus 64 rows within 384 MiB and independent checks of actual overlap. `raw-admission` exercises exact limits and one-byte overages, 8192 × 3008 vs 8192 × 3009 and a pitch boundary. No refusal retries at a smaller resolution.

## Verification and first attempts

| First attempts                                      | Control P / F / S | Candidate P / F / S |
| --------------------------------------------------- | ----------------: | ------------------: |
| 19 core                                             |        74 / 2 / 0 |          76 / 0 / 0 |
| 30 standard (includes core)                         |       114 / 6 / 0 |         116 / 4 / 0 |
| 18 quick, sustained, yield and cached               |        72 / 0 / 0 |          70 / 2 / 0 |
| 11 unblocked, interruption, race and export overlap |        44 / 0 / 0 |          44 / 0 / 0 |
| 2 warmed RAW gestures                               |         0 / 8 / 0 |           0 / 8 / 0 |
| 10 prepared selectors                               |        0 / 40 / 0 |          40 / 0 / 0 |
| 6 image-only controls                               |        24 / 0 / 0 |          24 / 0 / 0 |
| Separate atlas experiment X/Y                       |         4 / 0 / 0 |           4 / 0 / 0 |

P / F / S means passed / failed / skipped. These sets overlap. The original 30 are 19 core, 2 browsing, 3 early adjustments, 1 burst, 2 exports and 3 blocked controls. The 18 are 5 quick, 1 sustained, 3 yield, 9 cached. The 11 are 4 unblocked, 4 interruptions, 2 ordering races and 1 overlap. New prepared, ordinary and experimental cases do not replace the original selection.

- In `b2-core` the single-stage blur draw reported target 23 while the display was at 24, and the fourth eye action had two hidden frames. Both isolated retries passed. All four standard burst tests per side failed paced Fit Exposure, including all retries. The two A quick failures and their successful retries are described above. The separate warmed cases failed all eight first attempts and all eight retries per build.
- The prepared controls failed **40/40** tests on the new live requirement. They still provided real timings for already supported work. The candidate passed all 40. The 24 image-only tests per side passed. Additional forced-target failures are not in the directional counts.
- Graph and image evidence: 128/128 initial and 256/256 settled tile witnesses plus 128/128 graph hashes after Undo agreed. For 84 paired release/slow/cache/ungated/race cases, native center readbacks, final graph hashes and conversion-hash sequences all matched. Every one of 160 corresponding HDR exports matched byte-for-byte. The two cold eight-mask cases matched linear source, parent, candidate and union in all pairs. Their **recipe keys** differed in 8/8; these identify processing/recipe state, not pixels. Keys and all four byte hashes are kept separately. A capture of a sample region is not a whole-image comparison.

### Registered commands

| Selection       | Passed | Failed | Skipped |       s | Exit |
| --------------- | -----: | -----: | ------: | ------: | ---: |
| `check-p`       |   1196 |      0 |      36 |   58.61 |    2 |
| `check-a`       |   1205 |      0 |      36 |   58.71 |    2 |
| `nav-p`         |   1294 |      0 |      36 | 1443.26 |    2 |
| `nav-a`         |   1303 |      0 |      36 | 1461.49 |    2 |
| `hdr-p`         |   1204 |      1 |      36 |  492.75 |    1 |
| `hdr-a`         |   1214 |      1 |      36 |  484.73 |    1 |
| `camera-a`      |   1239 |      0 |      36 |  170.68 |    2 |
| `lifetime-a`    |   1305 |      0 |      36 |  278.46 |    2 |
| `gpu-a`         |   1209 |      0 |      36 |   73.82 |    2 |
| `sustained-a`   |   1206 |      0 |      36 | 1889.54 |    2 |
| `exposure-p`    |      0 |      1 |       0 |   12.45 |    1 |
| `exposure-a`    |      0 |      1 |       0 |   12.59 |    1 |
| `temperature-p` |      0 |      1 |       0 |   10.76 |    1 |
| `temperature-a` |      0 |      1 |       0 |   11.47 |    1 |
| `interaction-p` |   1199 |      0 |      36 |   81.07 |    2 |
| `interaction-a` |   1208 |      0 |      36 |   80.01 |    2 |
| `export-p`      |      2 |      0 |       0 |  125.18 |    0 |
| `export-a`      |      2 |      0 |       0 |  127.71 |    0 |
| `preview-a`     |      1 |      0 |       0 |  379.12 |    0 |

Counts include shared checks; do not add them. Exit 2 here means 36 Linux-only `native-raw-executable` cases skipped, not passes. The pristine preview run separately recorded 1 pass in 379.38 s, exit 2 **because there was no baseline yet**. No registered stages were left blocked. The candidate nav selection included 19 navigation and 79 confirmation cases; all 8 prepared lifetime/quality cases, 38 child lifecycle, 8 reopen, 5 camera, 7 RAW HDR, 4 editor MCP and 4 render-cache GPU cases passed in their respective groups. `sunflower-fidelity` also passed.

- Registered HDR paced Fit Exposure was 50.5 → 46.6 ms p95 (isolated retries 48.7 → 47.4). Continuous A delivered 10/40 at 64.7 ms. Warmed Exposure was 50.5 → 50.2 ms and Temperature 51.1 → 49.7 ms, all above 33 ms and still failing in isolation. Registered HDR pan/zoom p95s were 17.7/18.9 → 18.5/18.3 ms. Original-size fresh-worker export p95 on A was 3,183.46 ms. These single verification runs are not additional performance pairs.
- The focused three-case exact-cache sequence was 3/3 P vs 2/3 A. A missed the warm exact frame within 10 seconds, then passed its isolated retry. The [previous intermittent miss](edited-preview-round-7.md#failures-observed-on-the-reviewed-code) is not resolved.
- Separate fresh P and A runs, including individual retries, failed experimental Float32 ACES at SDR sample 407 red (0.56494140625 encoded difference, limit 0.0009765625), gain-map Depth (4.02734375 vs 3.9998764991760254), and three `hdr-assets` cases. Two service doubles lack the shared GPU proof capability; the raster assertion expects `raster-display-referred-v1` rather than `v2`. These are still failures, not permission to change a reference or fall back.

### Registered preview comparison

| Registered medians   | n per build |        P |        A |    Δ ms | Relative |
| -------------------- | ----------: | -------: | -------: | ------: | -------: |
| legacy               |           4 |  2272.95 |  2273.15 |    +0.2 |   +0.01% |
| cpu                  |           4 | 43599.19 | 43236.04 | -363.14 |   -0.83% |
| gpu                  |           4 |  1765.73 |  1675.48 |  -90.25 |   -5.11% |
| cpu-corrected        |           4 |  43287.4 | 43095.81 | -191.58 |   -0.44% |
| gpu-corrected        |           4 |  1545.07 |  1530.75 |  -14.32 |   -0.93% |
| legacy-cached        |          32 |    16.75 |     16.9 |   +0.15 |    +0.9% |
| cpu-cached           |          32 |     16.8 |     16.8 |       0 |       0% |
| gpu-cached           |          32 |     13.3 |     13.2 |    -0.1 |   -0.75% |
| cpu-corrected-cached |          32 |     16.8 |     16.7 |    -0.1 |    -0.6% |
| gpu-corrected-cached |          32 |     13.4 |     13.2 |    -0.2 |   -1.49% |

Cold uncorrected CPU and GPU both stayed below 1.15 × their own baseline. No performance threshold was relaxed. This is the single registered baseline comparison with the benchmark's own sample counts, not a claim of four independent launches.

### Earlier attempts, not pooled

The implementation ledger preserves the initial JSON import failure, unsupported-mode and AHD refusals, readback retention refusal, locked-desktop timeout, two full-grid refusals, uncloneable camera descriptor, two export preflight failures, Unix socket path failures, web typecheck and replay formatting failures. The short relative test socket directory, bounded strip reader and corrected camera/admission logic are distinguished from the initial probes. Early live trials failed under memory pressure, through neutral and after Undo. A separate release gap required preserving the last painted draft. The first overlapping worker assertion failed because foreground work preempted export.

`earlier` contains the first review series: `0481fc2` for the first standard/Texture set and `1dd1c93` for the corrected release set, identical runtime. It includes the earlier 116/120 standard per side, 72/72 vs 71/72 release, 2,702 useful candidate changes and the failed display experiments. Neither that higher live count nor the passing retries replace the final measurements. The complete matched series, preview gate, registered candidate checks, camera and overlap cases were rerun on `561f0d7` after changing the tile policy. The pristine baseline and unchanged verification receipts were reused, not reconstructed from Round 7.

## Reproduction

| Role                        |                                     Commit |                                Source tree |                                  Test tree |
| --------------------------- | -----------------------------------------: | -----------------------------------------: | -----------------------------------------: |
| P · Pristine                | `fcf28453d273b4a466e27cdddb2d942adcea8190` | `05cf0bf43ff39e51e1d02ae71819eaa0bc89d2ea` | `46d279f2bf3ea86b3eba9be6b2108f08b355edd3` |
| B · ZV observer control     | `cf940d649a06db915ddbb77fda792527e217bd7c` | `05cf0bf43ff39e51e1d02ae71819eaa0bc89d2ea` | `bf022d68f77e07b0c86336f21cb8473a1bd3907b` |
| K · Camera only             | `86e42fc377f6768df030265d4b28d6799b67f980` | `ab7ff82071724225c77bde89eb5b9365d8499ab8` | `b4f5d12049f8eca0af32bece773711c336a20ba0` |
| C · Camera observer control | `4c88bd344b4a506cd6e68524d9b959d4a313731e` | `ab7ff82071724225c77bde89eb5b9365d8499ab8` | `2b5eebb66065567765100cdfdd946c7e478e6851` |
| A · Measured                | `561f0d7da269e4380c2b383499cb011b535bcab7` | `613fb4fc15c8eb3fdf805b518633b3a92678789d` | `33ac98a63a13124fad960c8f43e121f2a360076c` |

Mac16,8 · Apple M4 Pro, 16 GPU cores · 24 GiB · macOS 27.2.1 (26B131) · AC · built-in 3024 × 1964 Retina XDR only · Metal 4 hardware, browser `apple / metal-3` · DPR 2. Prepared fixture: 1440 × 900 content, 1564 × 1558 canvas, SDR selected on the real monitor. Node 24.8.0, npm 11.19.1, worker Node 24.23.0, Electron 44.12.1, webgpu 0.6.2, Playwright 1.65.2, TypeScript 5.9.3. Foreground Electron, isolated fixture profiles, one GPU workload at a time. Cold means fixture cache cleared, not OS/driver caches purged. The historical registered launcher can constrain sRGB; it is not pooled with the monitor controls.

`arms` includes the source, scripts, tests, bundle and observer identities. `fixtures` covers the lockfile, 25 originals, raster fixtures and α900 provenance. 42 observer files match across A/B/C. The local detached control commits are reproducible by tree identity; their commit metadata need not travel with the PR. In **new disposable** checkouts at P and K respectively, apply just these observer paths, then compare `git write-tree` subtrees to the archive. `433a9ab` has the Before-compatible α900 capability probes. Do not copy production or new implementation-only tests into B.

```bash
A=561f0d7da269e4380c2b383499cb011b535bcab7
# B only, starting at fcf2845
git restore --source=433a9ab --staged --worktree -- assets/tests/images/raw/sony-dslr-a900 tests/hdr-raw.spec.ts tests/sony-a900.spec.ts
# Both B and C (C starts at 86e42fc)
git restore --source="$A" --staged --worktree -- scripts/verification-plan.ts \
  tests/{agent-feedback.helpers,editor-mcp-raw.spec,masked-exposure.helpers,masked-navigation-native.spec,photo-feedback.helpers,prepared-feedback.helpers,prepared-raw-live.spec,provisional-feedback.helpers,provisional-feedback.spec,provisional-raw.helpers,raw-timeline.helpers,sony-a900-ui.spec,sony-fit-replay.spec}.ts
tree=$(git write-tree)
git rev-parse "$tree:src" "$tree:tests" "$tree:scripts"
```

In each independent build use `export TMPDIR="$(realpath "$TMPDIR")"` on macOS, `npm ci --include=optional`, `npm run setup:electron`, `npm run build:cpu-native`, `(cd vendor/ultrahdr/native/darwin-arm64 && shasum -a 256 -c SHA256SUMS)` and `npm run build`. Check `(cd assets/tests/images/raw/sony-dslr-a900 && shasum -a 256 -c SHA256SUMS)` where present. The prepared controls used the frozen P and K binaries with the corrected test trees, verified against the build manifests. No production branch switch between individual samples.

```bash
unset IRODORI_PREVIEW_BASELINE IRODORI_COMPARE_MONITOR IRODORI_FIT_VARIANT VITE_IRODORI_HDR_GPU_TIMINGS IRODORI_RAW_TILE_PROBE IRODORI_LIVE_A900 IRODORI_PREVIEW_BENCHMARK
npm run check
npm run verify -- --foreground --target masked-navigation-native --target masked-preview-confirmation-ui --target provisional-feedback
npm run verify -- --foreground --target full-previews-raw --target white-balance-raw --target editor-mcp-raw --target hdr-slider-benchmark
npm run benchmark:adjustments -- exposure --foreground
npm run benchmark:adjustments -- temperature --foreground
npm run benchmark:export -- --foreground
npm run verify -- --foreground --target hdr-interaction-benchmark
# Pristine P first, no baseline variable. Save the emitted benchmark.json.
npm run benchmark:preview -- --foreground
# A only: point to that exact file, not to an aggregate rebuilt from this report.
IRODORI_PREVIEW_BASELINE="$baseline" npm run benchmark:preview -- --foreground
npm run verify -- --foreground --target sony-a900 --target sony-a900-ui --target hdr-raw --target white-balance-ui --target raw-admission --target prepared-mask-stack --target lens-correction --target sony-fit-replay
npm run verify -- --foreground --target fit-reopen --target preview-process-lifecycle --target hdr-first-surface-service --target saved-fit-queue --target prepared-raw-live --target adjustment-wiring --target sunflower-fidelity
npm run verify -- --foreground --target hdr --target hdr-render-cache --target hdr-render-cache-gpu
npm run verify -- --foreground --target edited-raw-session
```

The saved P benchmark SHA-256 is `5ae29fee48b161e00e0d04573589542950f7d7883f67f3be3315b8447ca25781`. `preview` includes the raw total-ms series and file digests. Only A's preview invocation used `IRODORI_PREVIEW_BASELINE`. Regenerate a new baseline on the same machine for a new comparison.

Use the [Round 6 direct helper](edited-preview-round-6.md#direct-pairs) and [Round 7 case mapping](edited-preview-round-7.md#fixed-case-mapping) with fresh per-invocation output and JSON paths. `runs[label].recipe` indexes `recipes` with each exact selector and environment, excluding only volatile output paths. Disable tracing, diagnostic timing and all inherited `IRODORI_*` overrides between invocations. Check nonzero counts. Example:

```bash
export IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0 IRODORI_COMPARE_MONITOR=1
label=b1
IRODORI_RAW_TILE_PROBE=1 run prepared raw-gpu 'Sony tile comparison: prepared' tests/masked-navigation-native.spec.ts
IRODORI_RAW_TILE_PROBE=1 IRODORI_RAW_TEMPERATURE=1 IRODORI_REVERSE_CADENCE=1 run temperature raw-gpu 'Sony tile comparison: prepared' tests/masked-navigation-native.spec.ts
unset IRODORI_COMPARE_MONITOR
```

Use labels B1 A1, A2 B2, B3 A3, A4 B4, with C in place of B for α900. For `prepared` use `IRODORI_LIVE_ROOTS=1`, `4`, `6`, `12`; for α900 use `IRODORI_LIVE_A900=1` and four roots. Use `bare`, `range` and `ordered` instead of `prepared` for the zero, feathered and zero-Texture controls. The `series` arrays are in pair order. The archived `start` and recipe distinguish trial, retry and cadence order. The separate full draft checks use `native prepared (Exposure|Temperature)` in `prepared-raw-live`, with and without `IRODORI_LIVE_A900=1`.

For the display diagnostic only, build with `VITE_IRODORI_HDR_GPU_TIMINGS=1` and use `IRODORI_TILE_DIAGNOSTIC=1` for `ordinary Metal tile diagnostic`. Rebuild without flags and verify hashes. `diagnosticSource` records two disposable test changes: for J/L insert the P3 stimulus immediately before reading `const { start, ...timing }` in `provisional-raw.helpers.ts`; for X/Y replace `[0, 5, 9, 9, -29, 0, 0, -42]` with eight zeros in `prepareEightMasks`, applying the recorded atlas patch to Y alone. The extra source strings document the experiment, not runtime switches.

### Reading and checking the JSON

Follow the [download and SHA-256 checks](edited-preview-reuse.md#benchmark-archive).
Run the block below in the same shell from the **extraction root** (beside
`SHA256SUMS`), not the checkout. It needs only Node.js and exits silently on success.

`runs` is the final direct ledger; `verification` is registered work. `records` points to `titles`; `grid` uses `dragFields`. `probes` comes from `node scripts/benchmark-fit-report.mjs <playwright.json> ...`. `implementation` contains the frozen earlier evidence, and `earlier` isolates the superseded review series and failures. SHA-256 witnesses are not pictures. Values are rounded only for reporting. This example recomputes the paired rows from the recorded launch values, keeping absent observations out of the denominator:

```sh
node <<'NODE'
const data = require('./docs/features/edited-preview-round-8.json')
const median = (a) => {
  const b = a.filter(Number.isFinite).sort((x, y) => x - y)
  return b.length ? (b[(b.length - 1) >> 1] + b[b.length >> 1]) / 2 : null
}
for (const [group, rows] of Object.entries(data.series)) {
  for (const [metric, [b, a, pairs, before, after, paired, delta, percent]] of Object.entries(
    rows,
  )) {
    const different = (x, y) => (x === null || y === null ? x !== y : Math.abs(x - y) > 0.00011)
    const x = median(b),
      y = median(a)
    if (
      different(x, before) ||
      different(y, after) ||
      pairs !== a.filter((v, i) => v !== null && b[i] !== null).length ||
      (pairs === 4 &&
        (different(median(a.map((v, i) => v - b[i])), paired) ||
          different(y - x, delta) ||
          (percent !== null && different(100 * (y / x - 1), percent))))
    )
      throw Error(`${group}: ${metric}`)
  }
}
NODE
```
