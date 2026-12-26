# Round 6: editing a RAW while it loads

**[PR #252](https://github.com/VaclavKlima/Irodori/pull/252) · 23 December 2026 · M4 Pro, Metal.** [Original head](https://github.com/VaclavKlima/Irodori/commit/974435642331dadda847531953bb14487a17c03e) versus [measured implementation](https://github.com/VaclavKlima/Irodori/commit/2a61e9d3236d20e38512de471a88f4ed7e52f3ca). [All nine dispositions](#review-dispositions) · [GPU and transfer experiment](#what-changed-the-cost-of-a-provisional-edit) · [reproduction](#method-and-reproduction) · [per-pair tables](#detailed-paired-results).

Extract the [measurements ZIP](https://github.com/VaclavKlima/Irodori/releases/download/evidence-pr252-r6-r8/irodori-pr252-benchmarks-r6-r8.zip)
outside the checkout ([SHA-256 and commands](edited-preview-reuse.md#benchmark-archive)).
This report uses `docs/features/edited-preview-round-6.json` in the extracted directory.

**A quick release now shows the value the photographer actually saved.** The original provisional result survived 0/16 quick releases before and 16/16 after. The replacement path previously took a median 818.6 ms from pointer-up to the correct pixels. That fell to **267.85 ms** (-67.28%). These were post-release responses, not live updates. With native detail held, 32/32 cached attempts supported editing instead of 0/32. A hit still does not make the slider immediately available.

Four alternating pairs, new app sessions and isolated catalogs. Values are **ms** except counts and rates; lower is faster except for rates. The quick-release row pools the 16 releases on each side. Other rows compare medians of first-attempt run summaries, not pooled percentiles. Negative time changes are improvements. There is no percentage when Before could not perform the operation.

| What the photographer sees                     |  Before |   After |       Δ |     Δ % |
| ---------------------------------------------- | ------: | ------: | ------: | ------: |
| Selection → first accepted Exposure input      |  727.75 |   760.9 |   33.15 |   4.56% |
| Selection → first changed Exposure image       | 1109.65 | 1062.45 |   -47.2 |  -4.25% |
| First input → matching Exposure image          |   381.9 |  298.85 |  -83.05 | -21.75% |
| Early Exposure input → paint, p95              |   608.7 |   425.2 |  -183.5 | -30.15% |
| First input → matching Temperature image       |   329.1 |  241.85 |  -87.25 | -26.51% |
| Early Temperature input → paint, p95           |   517.3 |  316.35 | -200.95 | -38.85% |
| Quick Exposure releases → correct final pixels |   818.6 |  267.85 | -550.75 | -67.28% |
| Click only, after pointer-up                   |  1088.3 |   275.4 |  -812.9 | -74.69% |
| 50 ms drag, after pointer-up                   |  809.45 |  306.95 |  -502.5 | -62.08% |
| 100 ms drag, after pointer-up                  |  811.25 |  264.85 |  -546.4 | -67.35% |
| 250 ms drag, after pointer-up                  |  873.75 |  202.95 |  -670.8 | -76.77% |
| Selection → full detail with early edit        | 8419.35 | 8322.25 |   -97.1 |  -1.15% |
| Eight masks, no new edit → first correct Fit   |   740.8 |   779.8 |      39 |   5.26% |
| Same recipe → native                           | 7687.85 |  7731.6 |   43.75 |   0.57% |
| Different eight masks and saved Depth → Fit    |  912.75 |  946.75 |      34 |   3.73% |
| Same Depth recipe → native                     | 5602.75 |  5356.6 | -246.15 |  -4.39% |
| Automatic preview, first view on a hit         |   52.23 |   58.35 |    6.12 |  11.72% |
| Return to six edited RAWs                      |   60.17 |   62.28 |    2.11 |   3.51% |
| New mask visibility combination                |  213.03 |  206.53 |    -6.5 |  -3.05% |
| Mask visibility GPU hit, p95                   |   68.95 |   54.35 |   -14.6 | -21.17% |
| Open feathered RAW, useful Exposure changes/s  |    28.8 |    28.6 |    -0.2 |  -0.69% |
| Same drag, p95                                 |   54.78 |   54.85 |    0.07 |   0.13% |
| Depth focus release → normal                   |  5073.2 |  5214.5 |   141.3 |   2.79% |
| Depth radius release → normal                  |  5301.5 |  5267.4 |   -34.1 |  -0.64% |
| Last local MCP call → matching normal image    | 1972.15 |  1985.9 |   13.75 |    0.7% |
| Continuous HDR Fit Exposure, p95               |    68.1 |   66.95 |   -1.15 |  -1.69% |
| HDR export, fresh worker p95                   | 3273.24 | 3394.06 |  120.82 |   3.69% |
| HDR export, warm working source p95            | 2659.31 | 2748.63 |   89.32 |   3.36% |

### How to read these results

- **Correctness:** 75/76 → 76/76 core cases; 115/120 → 116/120 across the original 30 cases × 4 launches per build. Settled comparisons 228/228, full-size HDR JPEG comparisons 160/160, early center and graph checks 56/56. The early samples are not a full-image comparison. [Failures and retries](#matched-outcomes) are included; quality counts do not excuse a missed deadline or failed screen capture.
- **Browsing:** automatically prepared 40 → 40 of 40 under 100 ms. Cold 0 → 0 of 40. The first-view metric excludes misses. Selection-to-edit readiness has a separate clock below.
- **Sustained feedback:** 0/8 → 0/8 feathered RAW Exposure drags met both ≥30 useful changes/s and p95 ≤33 ms. The full 168-drag mix matched 3897/4804 → 3849/4804 inputs, with 126 → 122 drags meeting both limits. A late matching frame is not an extra live input.
- **Budgets:** neither build meets the 50 ms first-response, 300 ms heavy cold Fit, 3 s heavy native or 1.5 s Depth refinement goals. These goals are not substitutes for the existing gates. See [registered checks](#registered-verification) for independent benchmark commands and platform skips.

## Review dispositions

The [review](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6477810084) and all eight inline threads were evaluated on the same Mac. “Verified” here means the named case or comparison passed, **not** that all product targets were achieved.

| Item                                                                         | Disposition                               | What was verified and what is still limited                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [M1](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5031411677) | Fixed                                     | `provisional Detail applies Exposure and calibrated WB exactly once with inactive roots` compares Metal RGBA16F hashes and all bins against fresh renders. Detail on, +1 EV/4800 K/−5 saved, +2 EV/6800 K/+12 draft, then restored. Empty, disabled-only and neutral-only agree; active and mixed agree with their own reference. The Metal grid is synthetic with Sony calibration. The separate physical RAW tests cover Escape, acceptance, undo and convergence. |
| [M2](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5031411686) | Fixed on eligible sources                 | `provisional RAW` cold, automatic, disk, GPU and late-hit probes with native held. All 32 non-cold EV/WB attempts on After enabled the control, showed its final value, verified the graph, committed once and restored with undo. No second display offer on ordinary hits. A reduced linear source still takes time to acquire. Missing or inadmissible sources stay noneditable.                                                                                  |
| [M3](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5031411694) | Fixed; not instant                        | 16/16 final values matched their original draft serial on clicks and 50/100/250 ms releases. All 16 were **post-release**, not live. Cancellation left history unchanged. `ack-first` and `paint-first` force opposite orders. Tests interrupt a delayed result with switch, resize, external revision and device destruction. No claim that intermediate values all appear.                                                                                         |
| [M4](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5031411705) | Fixed                                     | `rapid dwell charges…` and `only the unchanged presentation…` start from the pre-click state, cap each interval at the deadline and credit its **previous** classification. A first observation at 105 ms earns zero time in a 100 ms visit. Two consecutive matching completed observations are still needed for a hit.                                                                                                                                             |
| [M5](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5031411710) | Fixed                                     | `Fit conversion and release each drain or retire their owner` covers missing and late replies, both orders, child exit and shutdown using real bundled-Node processes with injected jobs. Disposal and final-edit cases check the reservation survives until drain, stale identity is rejected, and the next request can run.                                                                                                                                        |
| [M6](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5031411721) | Implemented and measured                  | `saved Fit interruption` checks cancellation, crossed completion, hung work, failure and shutdown. `saved Fit foreground selection` traces actual child identity, cancellation, terminal/exit, dispatch and first surface at 600, 1100 and 12000 ms. No second idle worker or extra unbudgeted decoder. Synchronous work can still delay cancellation.                                                                                                               |
| [M7](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5031411731) | Implemented and measured                  | One active edit device and one latest pending input. The experiment distinguishes prewarmed and lazy starts, setup, shader waits, ordered composition, display and readback. Device loss, memory refusal, viewport/profile changes, revocation and release have separate controls. No permanent per-photo GPU allocation.                                                                                                                                            |
| [M8](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5031411737) | Implemented and measured                  | `binary Fit pipe` exercises receipt-first, bytes-first, missing, oversized and concurrent delivery; `transient Fit edits authenticate…` checks malformed hashes/lengths, late cancellation, revision and persistence. Four-way trials verified the real Electron/worker route. The speedup from transfer alone is small.                                                                                                                                             |
| M9                                                                           | Optimizations shipped; targets partly met | In-place native mask roots where dependency-safe, parallel strip validation and writes, pipelined prepared-mask uploads, no duplicate cached display, fewer post-commit restarts, bounded early editing. The exact gates, regressions, Depth parent trade-off and screen-capture limits below remain visible. Neither the ACES approximation nor a lower resolution was substituted.                                                                                 |

### Cached first view versus actual editing

These are After medians in ms for the **same 100 ms** gesture and eight-mask recipe. Within a cell the order is **Exposure / Temperature**. First view, enabled and accepted times start at selection. “Feedback” starts at the **first** input and ends at the first matching changed image. Here it is the fourth, final input that matched. “After up” starts at release. The native column is selection to normal quality after committing. The comparison build refused the cached operations, so there is no speedup percentage for their edit latency.

| Preparation            |     First view |          Enabled |          Accepted |        Feedback |        After up |            Native |
| ---------------------- | -------------: | ---------------: | ----------------: | --------------: | --------------: | ----------------: |
| Cold                   | 741.9 / 737.25 |   741.9 / 737.25 |   776.95 / 772.35 |   365.9 / 356.7 | 264.85 / 255.55 |     8103.4 / 7814 |
| Automatically prepared |  63.25 / 61.75 |   835.2 / 835.15 |   865.15 / 866.15 | 355.05 / 332.15 |   254.6 / 231.3 |    8328 / 8156.95 |
| Persistent disk        |  59.75 / 61.95 | 1016.55 / 1018.8 |  1043.4 / 1049.45 | 380.85 / 385.55 |  279.9 / 284.35 |   8665.5 / 8200.1 |
| GPU warm               |   36.8 / 35.25 |  1053.3 / 1057.2 | 1084.45 / 1086.85 |     317.1 / 321 |   217.2 / 220.3 | 4745.25 / 4701.45 |
| Deliberately late disk | 742.15 / 734.2 |   742.15 / 734.2 |   773.75 / 768.65 |  301.7 / 313.45 |  200.5 / 212.25 |   8370.7 / 8059.1 |

The late test holds the disk result until the matching worker offer; it does not measure typical disk latency. In all eight such visits the offer preceded the visible cached canvas by 28.6–37.8 ms. The 24 ordinary non-cold hits had no second pixel offer, so their `offer` values are absent; `ready` is observed separately. No `blank`, `stale` or `rollback` sample was recorded across the 60 candidate gestures in the quick, slow and cached groups, including the four cancellations. This says nothing about blank time **during navigation**, which is measured separately.

## Matched outcomes

Pairs in execution order. Each cell is pass / fail / skip. Times exclude retries. New controls are outside the 30. A refusal is not an instantaneous adjustment.

| Run | Core   | Browse | Early | HDR   | Export | Transition | 30 cases |      s | Quick | Slow  | Interrupt idle | Cache/WB |
| --- | ------ | ------ | ----- | ----- | ------ | ---------- | -------- | -----: | ----- | ----- | -------------- | -------- |
| b05 | 19/0/0 | 2/0/0  | 3/0/0 | 0/1/0 | 2/0/0  | 3/0/0      | 29/1/0   | 674.49 | 5/0/0 | 1/0/0 | 3/0/0          | 1/8/0    |
| a05 | 19/0/0 | 2/0/0  | 3/0/0 | 0/1/0 | 2/0/0  | 3/0/0      | 29/1/0   | 670.93 | 5/0/0 | 1/0/0 | 3/0/0          | 9/0/0    |
| a06 | 19/0/0 | 2/0/0  | 3/0/0 | 0/1/0 | 2/0/0  | 3/0/0      | 29/1/0   | 673.58 | 5/0/0 | 1/0/0 | 3/0/0          | 9/0/0    |
| b06 | 19/0/0 | 2/0/0  | 3/0/0 | 0/1/0 | 2/0/0  | 3/0/0      | 29/1/0   |  665.1 | 5/0/0 | 1/0/0 | 3/0/0          | 1/8/0    |
| b07 | 18/1/0 | 2/0/0  | 3/0/0 | 0/1/0 | 2/0/0  | 3/0/0      | 28/2/0   | 678.12 | 5/0/0 | 1/0/0 | 3/0/0          | 1/8/0    |
| a07 | 19/0/0 | 2/0/0  | 3/0/0 | 0/1/0 | 2/0/0  | 3/0/0      | 29/1/0   | 669.94 | 5/0/0 | 1/0/0 | 3/0/0          | 9/0/0    |
| a08 | 19/0/0 | 2/0/0  | 3/0/0 | 0/1/0 | 2/0/0  | 3/0/0      | 29/1/0   | 679.58 | 5/0/0 | 1/0/0 | 3/0/0          | 9/0/0    |
| b08 | 19/0/0 | 2/0/0  | 3/0/0 | 0/1/0 | 2/0/0  | 3/0/0      | 29/1/0   | 670.97 | 5/0/0 | 1/0/0 | 3/0/0          | 1/8/0    |

### Independent quality counts

Same-position comparisons. Settled excludes the four ten-file HDR JPEG series and new controls. The early column compares the centered half-float readback and settled graph hash only where both runs have outputs. The two cache columns compare automatic, disk, GPU and late-hit results to the same build’s cold 100 ms edit by control. A dash means no comparable input, not a mismatch. A stream or screenshot failure remains a failure even when separate hashes match.

| Pair | Settled | HDR exports | Early | Before cache vs cold | After cache vs cold |
| ---- | ------: | ----------: | ----: | -------------------: | ------------------: |
| 05   |   57/57 |       40/40 | 14/14 |                    — |               16/16 |
| 06   |   57/57 |       40/40 | 14/14 |                    — |               16/16 |
| 07   |   57/57 |       40/40 | 14/14 |                    — |               16/16 |
| 08   |   57/57 |       40/40 | 14/14 |                    — |               16/16 |

### Failures in the paired series

The first attempt is counted above; a retry uses the isolated title. No later result replaces it.

| Selection  | Case                                                                                                         | Isolated pass / fail / skip |     s |
| ---------- | ------------------------------------------------------------------------------------------------------------ | --------------------------- | ----: |
| b05-burst  | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0/1/0                       | 53.84 |
| b05-cached | automatic Exposure 100ms release                                                                             | 0/1/0                       | 11.26 |
| b05-cached | automatic WB 100ms release                                                                                   | 0/1/0                       | 11.22 |
| b05-cached | disk Exposure 100ms release                                                                                  | 0/1/0                       |  12.3 |
| b05-cached | disk WB 100ms release                                                                                        | 0/1/0                       | 12.25 |
| b05-cached | gpu Exposure 100ms release                                                                                   | 0/1/0                       | 15.99 |
| b05-cached | gpu WB 100ms release                                                                                         | 0/1/0                       | 15.99 |
| b05-cached | late Exposure 100ms release                                                                                  | 0/1/0                       | 11.58 |
| b05-cached | late WB 100ms release                                                                                        | 0/1/0                       | 11.55 |
| a05-burst  | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0/1/0                       | 53.86 |
| a06-burst  | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0/1/0                       | 53.74 |
| b06-burst  | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0/1/0                       |  53.8 |
| b06-cached | automatic Exposure 100ms release                                                                             | 0/1/0                       | 11.65 |
| b06-cached | automatic WB 100ms release                                                                                   | 0/1/0                       | 11.43 |
| b06-cached | disk Exposure 100ms release                                                                                  | 0/1/0                       | 12.63 |
| b06-cached | disk WB 100ms release                                                                                        | 0/1/0                       | 12.38 |
| b06-cached | gpu Exposure 100ms release                                                                                   | 0/1/0                       | 16.06 |
| b06-cached | gpu WB 100ms release                                                                                         | 0/1/0                       | 16.06 |
| b06-cached | late Exposure 100ms release                                                                                  | 0/1/0                       | 11.83 |
| b06-cached | late WB 100ms release                                                                                        | 0/1/0                       | 11.67 |
| b07-core   | eight masks: physical monitor eye changes and rapid reversals                                                | 1/0/0                       | 23.23 |
| b07-burst  | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0/1/0                       | 53.58 |
| b07-cached | automatic Exposure 100ms release                                                                             | 0/1/0                       | 11.08 |
| b07-cached | automatic WB 100ms release                                                                                   | 0/1/0                       | 11.39 |
| b07-cached | disk Exposure 100ms release                                                                                  | 0/1/0                       | 12.34 |
| b07-cached | disk WB 100ms release                                                                                        | 0/1/0                       | 12.26 |
| b07-cached | gpu Exposure 100ms release                                                                                   | 0/1/0                       | 16.04 |
| b07-cached | gpu WB 100ms release                                                                                         | 0/1/0                       | 15.98 |
| b07-cached | late Exposure 100ms release                                                                                  | 0/1/0                       | 12.07 |
| b07-cached | late WB 100ms release                                                                                        | 0/1/0                       | 11.85 |
| a07-burst  | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0/1/0                       | 53.79 |
| a08-burst  | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0/1/0                       |  53.8 |
| b08-burst  | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0/1/0                       | 53.79 |
| b08-cached | automatic Exposure 100ms release                                                                             | 0/1/0                       |  11.3 |
| b08-cached | automatic WB 100ms release                                                                                   | 0/1/0                       | 11.41 |
| b08-cached | disk Exposure 100ms release                                                                                  | 0/1/0                       | 12.84 |
| b08-cached | disk WB 100ms release                                                                                        | 0/1/0                       | 12.64 |
| b08-cached | gpu Exposure 100ms release                                                                                   | 0/1/0                       | 16.57 |
| b08-cached | gpu WB 100ms release                                                                                         | 0/1/0                       | 16.68 |
| b08-cached | late Exposure 100ms release                                                                                  | 0/1/0                       | 11.91 |
| b08-cached | late WB 100ms release                                                                                        | 0/1/0                       | 11.82 |

## Untouched control

The control was the live head of [PR #252](https://github.com/VaclavKlima/Irodori/pull/252) for the [Round 6 review](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6477810084), not Round 5 numbers copied into a new table. The original tests ran in a separate clean checkout before any application changes. The two fresh ordinary builds agreed on every recorded bundle, helper and codec manifest. The new tests were developed in the other checkout; the `base-` selections below stayed on the original tests.

On the original registered run, 19 navigation and 28 masked-preview cases passed. In the ordinary early Exposure drag the first confirmed Fit was at 694.3 ms, first trusted input at 711.3, first matched edit at 1103.6 and pointer-up at 1362.5. Delay to first feedback was **392.3 ms**. Only two of four inputs matched (p95 616.8 ms). The final native result arrived at 8828.3 ms. This observer waited for the final paint before release, so it did **not** establish click behavior. The two other, unchanged recipes took 732.4 / 7705.9 ms and 891.0 / 5812.4 ms to first Fit / native. All six automatic entries were present, using 116,999,040 bytes. The old dwell intervals are not used in the matched comparison.

The original GPU group ran for 519.21 s with 1,310 passes and 36 Linux-only skips. The three desktop selections had separate failures:

- The experimental f32 path returned 0 for sample 407 red, reference 0.279499789. Encoded error 0.56494140625 exceeded 0.0009765625. It failed again in isolation. This is not the reference precision policy used by the Mac.
- The original gain-map JPEG check measured 4.02734375 at input, 3.9998764991760254 working and 3.92578125 exported. The output discrepancy was 0.07409525 against 0.05. It failed again in isolation. This is distinct from the original-size Sony RAW exports.
- The Depth focus-range grip test expected four control changes and four frame requests. It saw four and **five**. The isolated retry passed in 7.3 s. Both observations are retained. The blocked admission, compound-mask and first-surface targets ran in separate invocations; platform skips are not passes.

The original registered warmed RAW Exposure and Temperature checks failed at 42.7 / 42.6 ms and failed again at 42.7 / 43.6 ms. Paced HDR Fit Exposure p95 was 44.0 ms (retry 47.5); continuous returned just 10/40 images and 10/40 histograms at 73.2 ms p95. The independent HDR pan and zoom selection had no functional failures. The two export cases passed, with 3567.57 ms fresh-worker p95. Preview ran without a prior baseline, as intended: one pass, exit 2, producing the control JSON for the candidate.

The **unmodified** direct suite gave 19/19 core (342.42 s), browsing 2/2 (54.00 s), early changes 3/3 (41.82 s), HDR sliders 0/1 (54.51 s; isolated failure too), export 2/2 (124.06 s) and held/profile/Depth 3/3 (43.40 s): 29/30. The ordinary trusted edit took 362.6 ms to appear after the first input, 583.5 ms p95, 2/4 matched. Unchanged native took 7700.9 and 5367.7 ms. Detail / crop / mask preparation / post-reply on the first recipe took 1557 / 1225 / 2177 / 1599 ms. Masked Exposure D produced 46/96 responses, 28.8/s, p95 49.2 ms. Fresh export p95 3225.52 ms. The three newly saved Depth controls matched, with no faster reuse. With Retouch the separate warm/fresh pairs were 862.72/708.90, 769.48/709.36 and 839.86/708.68 ms, identical pixels; again 0/3 faster.

Cancellation (1/1), viewport and admission controls (3/3), physical HDR (1/1), stable SDR (1/1), recovery (3/3), Retouch (1/1) and the separate timestamp build (2/2) ran outside those 30 cases. **The immediate forced SDR launch after physical HDR failed the original capture equality comparison** despite equal source/parent/stack/candidate/union identities. The image and all three curves remained present in both sampled phases. Its isolated retry and the stable launch passed. In the instrumented build, 24 complete presented D queries: median 88 jobs, 1,487,200 texels, tile 27.79 ms, offscreen 27.85, blit 0.13, host status map 29.45. They are overlapping intervals. The ordinary bundles were restored and verified.

### New reproductions on the same production build

- The old interval rule credited a post-deadline observation at 105 ms with 25 ms of a 100 ms dwell, for either B or wrong C. With the new integration both have zero time and remain misses; 100 ms is blank. The valid A → C → blank → B case and the late second confirmation also passed.
- After correcting two test setup mistakes (the histogram samples the 128 × 96 linear grid, not the 64 × 48 canvas; a worker fixture needs an absolute source path), a real Metal render with Detail and Sony WB calibration showed different draft and restored hashes **and** histograms for both disabled-only and neutral-only roots. Expected +2 EV SHA-256 `635131d920594370e50db54a871465f44e8088d7ad4c3501e6a2c768b9dfe20c`; received `92a6b4bd1233ff9db48eefa166ab2611a387d13f8003931d149586f131dc6277`. No such discrepancy with no roots, active or mixed roots.
- The worker test with a 600 ms limit remained pending after an early release acknowledgment and a missing conversion. The 1200 ms late reply was accepted. Both failed in isolation. Controlled saved-Fit cancellation and a crossed terminal reply failed to preserve the worker; forced shutdown and an unresponsive worker were reaped. The simulated genuine device error was replaced with generic cancellation. The in-memory-only service fixture could not publish an authenticated draft.
- In the six-case UI pilot, the automatic preview appeared in 66.7 ms and the GPU view in 40.3 ms but neither enabled the requested adjustment. A live offer at 702.8 ms followed by the delayed cache hit at 740.7 ms also failed to authorize editing. Holding back a real 19,493,696-byte converted click result until acknowledgment left no matching paint before releasing the replacement. All four failed on isolated retries. The ordinary 50 ms drag recovered via a replacement 801.9 ms after release; its original conversion returned no pixels. The three-second paced trace matched all six changes. These are separate from the matched observations.

## Engineering decisions and unsuccessful trials

- **Rendering decisions come from the active roots.** Fit saves whether it actually ran the ordered point pass. It does not infer that from the saved array length. The no-root path uses the real globals and calibration in display, and the ordered path uses the already composed plane and neutral display parameters. Only Exposure and white balance can be reapplied to the pre-point mip. Neither cache pixels nor an embedded camera JPEG are linear sources.
- **Display and edit readiness are separate.** A verified cache hit is not grounds to discard a live offer. At the 120 ms disk deadline native work can proceed; later disk and worker results are reconciled on the same photo, original, request, settings revision, target, DPR and viewport. A cached view adopts only the token, not another canvas upload. New cached selections can settle for 300 ms, interrupted by inspector pointer/focus intent. A fully cached native rendition skips all preparation stages; if still needed after 300 ms it can lend the pinned, verified post-Detail parent to a Fit-only pass. Source, allocation and device failures never make the bitmap editable. A cache hit is **not** a promise of sub-100 ms edit readiness.
- **Quick releases.** On pilot `ca6f5d2` both forced click orders passed, but the four ordinary committed gestures still matched no original draft, recovering through new Fits 790–821 ms after release. Worker traces showed a release/exit before the first conversion returned. The fix is a short, revocable handoff after a real point-only save. It never waits to write history. Only the exact next revision, EV and WB may use that retiring token; unrelated edits, navigation, removal, close and a 650 ms deadline revoke it. Keep one replaceable pending input, never a queue of old frames. On `ba4c83b` click/50/100/250 ms each got their final draft (307/420/265/237 ms after release), with matching native center and graph, but there were 35/49/30/27 blank animation samples. The GPU WB case also exposed a race between IPC delivery and the replaceable pending value. The next revision retained the already verified display underneath the edit, allowed the exact final value across that race and avoided starting an obsolete Detail stage while the corrected source was finishing.
- **Worker lifecycle.** A conversion is not discharged by a release acknowledgment. It has its own deadline (at most 5 s; release at most 2 s), and failure retains the reservation through termination. Saved work uses a random per-job ID and a cooperative abort, separate from the source nonce. A stale cancellation cannot terminate a later job. Only the original job may acknowledge after draining; crossed completion also drains. An unresponsive worker still exits. Off-screen Fits without Depth no longer copy a full-size native plane back to the CPU after capturing the reduced result. The run with a genuine foreground interruption on `ca6f5d2` reused the worker with first display at 657.9 ms, versus 1551.9 ms and a relaunch on the initial corrected control. That is a diagnostic pair, not an attribution of all of the elapsed difference to process launch.
- **Device lifetime.** The active editable lease can own one independent renderer, its device, a reduced RGBA32F texture and the device-scoped shader caches. The first cold composition supplies only entry names, WGSL and binding layouts for prewarming; no raw buffers, closures over image jobs, native queue or live mask resources are transferred between devices. The separate redisplay allowance is still 768 MiB RAM / 512 MiB GPU; this is a ceiling, not a physical allocation. Expiry is 20 s or earlier explicit release. The conversion and both queues must drain before destruction. Unavailable device work is not silently replaced with CPU output.
- **Transport.** The first attempt (`b55ac75`) passed the Metal inactive-root case and 12 lifecycle cases, but all five Electron pilots and their retries failed during import. Electron 44 and bundled Node 24 could not deserialize each other's `advanced` V8 IPC format. This was removed. The JSON channel now conveys the ID, metadata, hash and length, while the actual RGBA16F bytes traverse private fd 4. One response can be in flight, with exactly the dimensions and length calculated from the authorized view (48 MiB maximum). Join both delivery orders, authenticate the complete plane, and check the live identity again before publishing. A partial, oversized or stalled transfer cannot seed the next one. This is **not zero-copy**: GPU readback, padding removal, kernel pipe buffers, a dedicated main-process backing, Electron/context-bridge serialization and a GPU upload remain. Initial display, ordinary monitor redisplay, persistent confirmed previews and export are separate from draft transport.
- **First transport experiment.** On `ded4207492b3a006822b479c407170325d0016a0`, four orders with six events per launch showed median p50 276.77 / 179.90 / 282.80 / 183.00 ms for neither / reuse / memory / both. Reuse eliminated most shader waits. The initial socket writer was slightly slower than the file arm despite eliminating six 19,493,696-byte writes and reads per run. Median child round-trip residual was 19.35 ms with both against 1.63 ms with reuse only; main IPC-handler time was 163.97 vs 163.10 ms. I replaced the socket writer with an asynchronous complete write of the existing immutable plane on the inherited pipe. Prewarming both device and active shader variants was retained for testing because the unprimed combined path's first change was 387.85 ms vs 318.90 ms primed. All 120 inputs across these five arms painted live. All draft hashes and settled samples matched the same-round neither case.
- **Native work.** A cold control attributed about 1.57 s to ordered mask composition (690 ms inside the Texture field), 295 ms to parent read/verification and 224 ms to strip proofs. Each native root now writes its own prior pixel in place after any spatial candidate has been generated separately. Projected Texture still uses a separate plane because it reads neighboring samples. Global and legacy selection, alpha, root order, numerical status and exact output validation remain. An already allocated native destination can read one disjoint band ahead while verifying both strip and whole hashes. The first version used `entries()` and bypassed the deletion fixture's custom iterator; it failed twice. Iterating the actual descriptors in order restored the deletion check without dropping the inode check. Integer crop now uses the same bounded overlapped write-and-hash primitive as Detail. The prepared HDR upload can pipeline three verifications within the existing staging credits; raster still admits one. Numerical, transport-size and per-strip checks remain mandatory.
- **Reproductions are not product fixes.** The in-memory service test initially tried to list a disk directory normally created only on the first write. It now precreates the empty directory and requires it to remain empty. During the switch race the first harness delayed dispatch of an old RAW until after selecting the new JPEG, effectively selecting the RAW a second time. This failed twice. The corrected switch probe holds the reply instead, allowing the real selection to cancel the old request; resize, unrelated revisions and device destruction are exercised separately. No production timing threshold was relaxed. All changes to the common observer manifest were frozen again before the reported pairs.

### Why the first four pairs were not the final comparison

The first corrected series (`B01 → A01, A02 → B02, B03 → A03, A04 → B04`, candidate `cc0b4cc`) exposed a user-visible regression. Both builds passed 116/120 of the original cases, including all 76 core cases; all eight HDR slider checks and isolated retries failed. The eight non-cold edit probes per run failed on Before and on their isolated retries; all passed on the candidate. Final draft receipt on short gestures went from 0/16 to 16/16, with median time from release to the correct value falling from 817.70 to 261.85 ms. Settled, export, early and cache-to-cold comparisons matched 228/228, 160/160, 56/56 and 64/64. This is diagnostic evidence, not part of the final medians.

On that build, toggling a mask to an unseen combination took **296.48 vs 211.88 ms** (+39.93%). GPU hits usually remained fast, but two last reversals took 761.1 and 616.3 ms. Of those, **737.2 and 592.3 ms preceded the save notification**; attributing the entire delay to a cached draw would be misleading. An admission hit now refreshes the corrected source's existing LRU timestamp. Geometry admission needs that exact grid and can otherwise fall back to another source request under eviction. This doesn't pin an image or change the 2 GiB limit. The earlier outliers alone do not prove that eviction caused both stalls.

I isolated prewarming on the same binaries and monitor, with the original ten-click `eight masks: physical monitor eye changes and rapid reversals` test. Each launch has four unseen combinations, four GPU hits and two disk hits. Three interleaved diagnostic launches per policy (lazy / warm / warm / lazy / lazy / warm) gave the following **per-launch medians** for the unseen combinations:

| Policy                                           | First launch (ms) | Second |  Third | Median |
| ------------------------------------------------ | ----------------: | -----: | -----: | -----: |
| `cc0b4cc` prewarm every eligible lease           |            273.40 | 313.40 | 315.60 | 313.40 |
| `cc0b4cc` lazy editor                            |            218.15 | 226.30 | 209.50 | 218.15 |
| `aace29a` lazy only on uncached mask-only output |            286.15 | 245.35 | 303.00 | 286.15 |
| `2a61e9d` lazy on both mask-only paths           |            213.65 | 204.05 | 205.35 | 205.35 |

Prewarming every prepared parent was too costly. Delaying only the uncached mask pass still left a warm-up on a cache hit immediately preceding another reversal. A mask-only request now keeps its reduced linear input, but initializes and reuses the second device on actual edit intent. Cold RAW and Detail passes still have time to prepare pipelines in parallel with native processing. No hidden frames were recorded in these twelve checks. The worst GPU hit in the last three was 58.6 ms. These are isolated diagnostics, not pooled into the repeated full comparison.

### Additional verification outside the original target list

The first candidate, `39294ed4ee5fea7785760b30bd0ed20ccb34d2ea`, completed the quick-release probes with no sampled blanks. But `six edited RAWs reuse Fit when navigating before native detail, including after restart` failed both in the registered selection and in isolation. All six restored views came from cache; one **additional** display offer arrived for the last selected RAW. The original no-duplicate assertion stayed intact. The corrected path sends a source-only receipt after the cache canvas has fenced. It skips a second display transform, readback, file and IPC plane, while retaining the admitted pre-point source and a texture for actual monitor changes. An outstanding late cache lookup can still adopt an earlier matching full offer. The candidate-only `only a fenced cache hit may adopt a source-only receipt with no second upload` checks source hash, request, settings, scale and target and verifies no second pixel reservation.

The original restart test passed in isolation after the correction (48.96 s), with 6/6 disk returns and 6/6 after restart (medians 59.95 and 68.35 ms), then passed in the full registered navigation run. On `212bc83`, all 19 navigation and 54 masked-preview cases passed. In that run the click, 50, 100 and 250 ms controls painted after release in 290.2, 287.7, 258.2 and 198.3 ms. Both forced orders, the switch, resize, external revision and device-loss cases passed. The two forced click releases waited 399.1 / 290.5 ms for feedback after pointer-up. No sampled blank, stale or rollback frames were recorded in the 17 instrumented gestures. This does not claim that every short drag had visible movement **before** release.

The same 19 + 54 cases passed again on `2a61e9d` (1119.68 s including common checks), including the two inactive-mask Exposure cases, forced reply orders and the four interruption cases. The registered click, 50, 100 and 250 ms cases painted 273.6 / 296.3 / 247.3 / 183.3 ms after pointer-up. Forced acknowledgment-first and paint-first results took 390.3 / 316.1 ms after pointer-up, with one write and one matching serial each. The 50 ms cancellation wrote nothing. No blank, stale or rollback samples were recorded in the 17 traces. These registered runs do not contribute additional matched samples.

The added `workspace` check on `212bc83` found an out-of-date preload inventory. Both the original and the corrected app expose `getEditRecipe`, `updateFitViewport` and `editFit`; the old exact array omitted all three. I verified the three trusted typed handlers, the unchanged public key set, and the same failure on the original app (1.71 s, isolated rerun 1.15 s). One preliminary direct invocation collided with its own log name before Playwright started; it contributed no measurement. The test-only commit `cc0b4cc` keeps the exact ordered inventory, includes these three methods and adds an assertion that an unowned Fit request returns null. The corrected test passed alone in 2.11 s. No application, bundle or common observer changed between these two commits.

The candidate's new prepared-upload ordering, stalled-damage and cancellation check passed. The added `hdr-assets` selection exposed **three older failures**. Two injected proof renderers (`ACES regenerates retired proofs…` and `current composite masters…`) do not supply the required shared GPU proof capability. `color-managed display-referred rasters…` expects the `raster-display-referred-v1` render ID but receives `v2-white-balance…`. All three failed separately again. I ran exactly these three on the original production tree and unchanged `hdr-assets.spec.ts` (2.18 s total); all three failed there and again in isolated reruns (0.73, 0.74, 0.71 s). The two blocked prepared-mask GPU targets completed separately. I did not restore retired CPU rendering or change the expected identity to make these tests pass.

## Reliability and bottlenecks

### Mask reversals and desktop capture

The **B07** control failed `eight masks: physical monitor eye changes and rapid reversals` at the original zero-hidden-frames assertion. The tenth click (revision 12, GPU) saved at 25.0 ms and became visible at 80.1 ms, with **three hidden samples**. The isolated retry passed in 23.23 s. All ten first-attempt timings were published before the assertion, so the slow or blank observations are still included. B05 also took 710.7 ms on the last GPU reversal, of which 686.6 ms preceded the save notification. This is separate from the slow prewarm on previously unseen combinations found in the initial series.

The original and the first implementation series both failed the separate **desktop capture equality** check immediately after a physical HDR session. The source, parent, stack, candidate and union checks succeeded. Both handoff samples showed an image with three curves during loading and at full resolution. Both isolated retries and the separate stable SDR launches passed. This is not a reason to weaken the byte comparison, to merge capture and linear-data evidence, or to assume a cause.

On the measured build the physical six-RAW HDR predecessor passed (51.58 s). **The immediate forced SDR check passed on its first attempt** (23.22 s), as did the standalone cold launch (22.46 s). Both retained image and all three curves through “Loading full detail…” → “Full resolution”. Mean absolute RGB byte errors against native were 1.2611 and 1.2542 (limit 8). The five identities also matched the original stable run. This one clean sequence does not rule out the intermittent screen discrepancy.

The 57 settled checks per pair cover 40 control digests, eight heavy RAW source/parent/candidate/union digests, four single-stage captures, three newly saved Depth results and two sequence exports. The JSON includes the eight full SHA-256 values shared across all launches. Each heavy-case receipt also has a **recipe identity**, not a fifth plane: the stack key is checked within each same-catalog no-Fit comparison. It differs across independently generated Depth stroke UUIDs, including between two launches of the unchanged build. No pixel tolerance was substituted for a hash.

### Independent controls on the measured build

The eight direct selections below recorded **13 passed, 0 failed, 0 skipped in 186.24 s**. Before and the first comparison each recorded 12/13; those first attempts include the SDR capture failures above. Per-selection counts and times are in the JSON under `diagnostics`.

- Cancellation passed 1/1. Four viewport/scale replacements required one native request on each build; 246.0 / 80.3 / 247.6 / 295.4 ms Before and 154.5 / 112.2 / 256.9 / 280.9 ms After. Missing Depth parent reconstruction rose 793.4 → 1237.7 ms. The constrained check passed with the optional output suppressed and offered (2550.3 / 2637.9 → 2770.2 / 3086.7 ms respectively). These are single samples.
- Late simulated Retina and strict SDR/HDR Retry GPU passed 3/3 in 11.81 s. Both retries reused the source. These are isolated failure and profile controls, not evidence of an actual hardware reset.
- With Retouch, authenticated parent versus fresh took 771.55/730.70, 857.12/769.74 and 794.52/723.35 ms. The three pairs had identical hashes; reuse won 0/3 on each build. This is a separate recipe from the 12 saves below.
- The isolated timestamp build passed both tests. Of 24 complete presented D queries on each side, medians were 88 jobs, 1,487,200 texels, **27.79 → 27.89 ms** GPU tiles, 27.85 → 28.02 ms offscreen, 0.13 → 0.13 ms final blit and 29.45 → 29.55 ms host status map. Tile work alone consumes most of 33 ms and exceeds a 60 Hz frame. The offscreen and map intervals include waits; they cannot be added to GPU time. The ordinary production manifest matched after restoring the non-instrumented build.

### Input, release and convergence are different measurements

- The ordinary cold Exposure drag matched **two of four** changes on every launch, before and after. The first accepted input moved **later** by 33.15 ms. The delay from that input to a matching image fell 83.05 ms; the selection-to-image saving was 47.20 ms. Those are independent medians, not an arithmetic decomposition. The measured p50 fell from 493.30 to 362.02 ms (−26.61%). Temperature matched eight of 16 inputs across the four runs on each side.
- The older driver waits for the last frame before releasing. Its ordinary release moved from 1372.45 to 1221.65 ms after selection. Both sides made two HDR requests; release to full detail was 7051.15 → 7100.60 ms. Keeping the last draft alive does **not** eliminate the committed request. Native convergence after short releases was mixed: clicks improved 4.40%, 50 and 100 ms drags improved 5.12% and 2.70%, but the 250 ms case worsened 2.31%.
- The four fixed release patterns produced **52 input changes** per build. Before, none matched their original draft serial. A later replacement eventually showed the saved edit. After, the **16 final inputs** matched and **36 intermediate inputs** did not. No draft matched while the pointer was down on either build. Pooled release p95 was **1380.1 → 318.2 ms**. There were 1,679 → 0 blank animation samples across these 16 releases; these are counts, not durations or unique screen refreshes. Neither side reported a stale or rolled-back result. The four separate 50 ms cancellations made no writes and showed no late draft.
- In the three-second trace both builds showed all 24 changes while down. Across the four launches p50 was 280.33 → 174.80 ms, p95 377.70 → 300.60 ms and the longest gap per run had a median of 541.15 → 516.30 ms. The input cadence itself is 500 ms. Sampled peak working set increased **68.19 MiB** (+4.38%); the independent transport experiment below did not show a consistent memory saving.

### Browsing and interrupting the idle worker

The six automatic Fit files still occupied **116,999,040 bytes** after 12 s. Both builds confirmed 16/16, 12/12 and 12/12 hits at 100, 200 and 300 ms respectively in **each** of automatic, preseeded, warm and prediction-enabled loops. The cold loop confirmed 0/16, 0/12 and 0/12 on both; no measured latency is assigned to those misses. No wrong-photo dwell was recorded. Pooled first-view p50 / p95 on the automatic loop was 52.2 / 72.0 → 58.55 / 74.0 ms. Ordinary six-photo returns and restarts remained 24/24 below 100 ms each, but restart median rose 67.05 → 68.28 ms.

There is a **cost to waiting for selection to settle**. During each ten-selection automatic loop, foreground `preview:hdr` starts fell from ten to zero before the counter snapshot; preseeded and warm fell from ten to one. This is an IPC request count, not the number of RAW decodes. The final selection still finishes at native quality. The automatic loop returned the same 194,936,960 bytes per run, but blank time grew 357.4 → 393.2 ms per 1900 ms loop and final native readiness slowed **4292.40 → 5009.95 ms** (+16.72%). The cold loop spent about 1.89 s blank on both. The 300 ms settling delay can be cut short by inspector intent; it does not apply to a cold miss.

The offsets below start after the six edits. First display and native times start at the click; worker events are relative to the main-process foreground request. A negative event time means UI activity preceded that request.

- **600 ms:** before saved generation. First display 602.55 → 605.25 ms, native 5096.10 → 4982.35 ms. No worker-reuse percentage is applicable.
- **1100 ms:** saved work began about 120 ms before the foreground request. All four original workers exited (−3.41, +3.22, −1.10, −0.23 ms); all four replacements emitted `spawn` at 7.49–9.49 ms. Only one original job was still active at time zero. All four candidate workers received cooperative cancellation, acknowledged between +66.28 and +98.60 ms, and served the next request without exiting. Median cancellation was at −17.32 ms, acknowledgment at +86.44 ms and foreground dispatch at +91.65 ms vs +7.54 ms before. The first worker surface nonetheless moved **653.41 → 612.85 ms**, and first display **725.50 → 683.85 ms** (−5.74%, faster in all four pairs). Native time was **5113.55 → 5123.60 ms**. Spawn is a process event, not completion of GPU initialization. The trace cannot attribute all the savings to startup or compare one exit time to four cooperative drains.
- **12000 ms:** generation complete, same worker on both sides. First display 74.80 → 71.95 ms but native **4687.70 → 5208.15 ms** (+11.10%). A second idle decoder would need its own memory allocation and is not justified by these data.

### Native preparation and Depth

These are elapsed ms for two **different** saved recipes, without a new edit. The durations include worker and preparation subintervals that overlap. “After IPC” is the interval left after request start and reply, not GPU-only time. The Fit overhead is the median of each run's native minus its separate no-Fit control; it is not the difference between the two displayed medians.

| Interval                         | Eight masks Before → After | Saved Depth Before → After |
| -------------------------------- | -------------------------: | -------------------------: |
| Full source job                  |            865.00 → 917.68 |          1047.93 → 1043.43 |
| Detail                           |          1715.53 → 1671.45 |          1573.07 → 1395.63 |
| Crop                             |          1138.56 → 1266.57 |            799.79 → 844.19 |
| Mask preparation                 |          2110.93 → 2055.54 |           1012.47 → 932.91 |
| Parent read and verification     |            249.14 → 243.42 |            194.88 → 182.56 |
| Ordered composition              |          1575.16 → 1485.26 |            609.87 → 560.97 |
| After IPC                        |          1443.17 → 1300.55 |           1024.18 → 981.14 |
| No-Fit native control            |          6543.75 → 6783.70 |          4611.70 → 4812.60 |
| Additional elapsed time with Fit |            953.75 → 803.70 |            969.05 → 537.00 |

Ordered composition improved **5.71% / 8.02%** and the complete mask job **2.62% / 7.86%**. The first recipe still spent 688.97 ms in the Texture field and 237.78 ms proving strips. The plane write rose from 159.01 to 183.28 ms. Crop was **11.24% / 5.55% slower** despite overlapping eligible I/O; no independent gain is claimed for that change. The first recipe's native time was effectively flat (+0.57%). The Depth recipe gained 4.39% by the median, but the four Before values split into two near 5.35 s and two near 5.85 s. It is not a consistent quarter-second saving. Provisional center mean absolute error against native remained 1.25 / 2.99 RGB byte levels. The provisional grid is not expected to be byte-identical to native.

For the three new Depth saves per launch, **all 12/12 warm and fresh results matched on each side**. Authenticated parent reuse was faster in just 1/12 on each. Pooled medians for reuse versus fresh were 647.60 vs 613.20 ms Before and 648.90 vs 616.10 ms After. The per-launch medians below use a different aggregation. Verifying and loading the parent can cost more than processing this RAW again. I did not bypass authentication, make a selection rule based on one camera or replace all reuse with fresh processing.

### Already open, sustained interaction and export

- **Feathered RAW:** 183/384 → 182/384 useful responses. Median p50 improved 47.22 → 44.75 ms; p95 was flat at roughly 55 ms. Median reversal response improved 50.48 → 48.53 ms; longest silence worsened **51.60 → 60.40 ms**. Frame time remained 32.60 ms, queue time 6.40 → 5.05 ms. Neither build hit both response gates. Combined with focus and radius the count was 343/556 → 340/556. Depth focus p95 rose 21.10 → 24.35 ms; radius fell 22.95 → 21.25 ms. Both refinements still take about five seconds.
- **Raster:** active eight-mask Exposure rose from 84/96 to 88/96 paints and 54.35 → 55.38/s; p95 was 26.80 → 26.90 ms. **Ordered 16-mask Exposure regressed** in all four rate comparisons, 77/96 → 67/96 paints, 48.92 → 41.68/s (−14.80%) and p95 35.55 → 38.15 ms (+7.31%). Release improved 1152.10 → 1102.00 ms. Do not equate this raster path to a live RAW edit or infer that the isolated GPU gain applies to it. The entire mixed sweep recorded 151 hidden samples per build, no stale samples or stale Texture draws. The foreground D trace had zero blank ms. Not every raster sweep measures blank duration.
- **White balance:** Fit p95 65.65 → 64.20 ms and normal after release 43.60 → 41.90 ms. At 100%, 36.35 → 35.35 and 17.30 → 16.40 ms. Fit matched 122/128 → 121/128 including drain; 100% matched 128/128 on both. **Local MCP:** the full chain including the ten-second driver took 12389.26 → 12367.66 ms, manual follow-up 1793.90 → 1754.35 ms. This is a local tool chain, not network or model latency.
- **HDR:** all eight paired benchmark launches and isolated retries missed the existing gate. Across all controls and both zoom levels, paced delivered all 2560 images and curves per side, but none of the 64 cases met every gate. Paced Fit Exposure p95 was 47.20 → 47.80 ms. Continuous delivered 774 → 777 images and 763 → 769 curves out of 2560 opportunities; no complete case passed. The separate one-second 60 Hz Fit trace yielded a median 33 → 32.5 live images, plus 1 → 1.5 late. The 120 Hz driver actually produced 109.5 → 104 distinct inputs, with 32 live images and two late on both. Neither trace replaces the registered p95 requirement.
- **Export:** paired fresh p50 fell 3066.97 → 3039.18 ms but fresh p95 rose 3.69% and warm-source p95 rose 3.36%. All four candidate ten-file fresh p95s stayed below 4 s: 3392.78, 3442.50, 3089.65, 3395.33 ms. Source preparation, rendition and HDR encoding remain substantial (candidate medians 624.94, 882.18 and 1047.38 ms). The four ten-file series produced one full JPEG SHA-256 across both builds, `d740e9f8ae7ce5f9988efae72c4c93670e028ecde85c8eafd1c7142c7a6d5394`. The existing gain-map failure concerns a different input and route.

### Registered commands are separate measurements

The original registered **warmed** Exposure and Temperature p95s regressed **42.7 → 50.8 ms** (+18.97%) and **42.6 → 50.4 ms** (+18.31%). Isolated candidate retries were 50.2 and 50.1 ms. The two cases use a native-ready Sony RAW, not the held editable Fit. Do not infer a warm improvement from the early edit numbers. Both still fail 33 ms. The registered HDR slider also failed: paced Fit Exposure 46.8 ms (retry 43.9), continuous 10/40 images and graphs at 73.7 ms. HDR pan/zoom succeeded on the selected hardware (18.5 / 18.1 ms p95). Both original-size HDR export checks passed; fresh p95 was **3613.07 ms** against 4 s.

The **15% uncorrected preview gate passed** in 381.43 s. The actual copied baseline and the pristine output both hashed to `3cc1c027b046bc11458615b28095d9670177c583608d8cd116a46c565353d3f2`. Uncorrected GPU median moved 1761.55 → 1765.44 ms (+0.22%), corrected 1594.74 → 1590.66 ms (−0.26%), uncorrected cached stayed at 13.10 ms. This command does not measure editable cached previews.

The measured `npm run check` recorded 1193 passed, 0 failed, 36 skipped (56.74 s). The service group recorded 1309/0/36 (72.49 s) and the GPU group 1314/0/36 (525.57 s). All three exited **2**, not a complete cross-platform pass. The GPU group includes the real Metal inactive-root pixel and histogram test. The experimental Float32 case in the separate RAW group still failed at exactly the original sample 407 red, including on isolated retry (0.56494140625 vs 0.0009765625). The ordinary precision policy was unchanged.

The RAW group also recorded a **candidate-only first-attempt failure** in `a warm exact edited HDR frame is visibly restored before native upload without enabling unfinished editing`. After evicting the native source, the test held re-upload and waited 10 s for a main-canvas exact cache hit; it observed `miss`. The original control had passed. The isolated candidate retry passed in 10.5 s. This is a separate 1100 × 700 exact-presentation test, not a held eight-mask Fit case. A missed lookup is significant even without evidence of a wrong-revision paint.

I repeated the failing title with its two immediate predecessors, alternating Before → After, After → Before, Before → After. All **18/18** cases passed, including three exact restorations per build. The test file was identical on both builds (Git blob `aaa1e082f46406e9f93946e38167cf5298f3a43e`). The single miss remains unexplained. I did not increase the timeout, report the retry as the first result, or assume the miss was harmless.

The original gain-map JPEG check failed identically on both builds and both isolated retries. The decoded input peak **4.02734375** did not equal working **3.9998764991760254**. Export **3.92578125** differed from working by **0.07409524917602539**, above the `<0.05` limit. This remains open; the matching full-size RAW export hashes do not override it.

The blocked compound-mask selection ran separately without failure. The resumed source-admission selection ran but skipped its Linux-only target. Display and the corrected `workspace` bridge selection completed with no failures (119.66 s and 92.46 s); the Before focus-range count failure did not recur. Across all invocations the 52 distinct skipped cases were 36 Linux native RAW, nine Linux first-surface, one Linux source-admission and six interactive lifecycle tests requiring the experimental f32 policy. These are not passes. No cross-platform acceptance, live camera test or full repository checkpoint is claimed.

## What changed the cost of a provisional edit?

**Keep the reusable GPU and the in-memory transfer.** The GPU change did most of the work. On the final build, relative to neither optimization, the median of run p50s fell from **270.20 ms** to:

- **180.38 ms** with only GPU reuse (−89.82 ms, **−33.24%**).
- **263.75 ms** with only memory transfer (−6.45 ms, **−2.39%**).
- **170.93 ms** with both (−99.27 ms, **−36.74%**). The combined p50 beat reuse alone in all four rounds. Its p95 was **263.20 vs 366.95 ms** (−28.27%) and its first response after input **263.20 vs 356.60 ms** (−26.19%). Each p95 is the slowest of only six steps. These are isolated effects on the corrected build, not percentages of the original PR's delay.

The expensive part was not requesting the device (about 1 ms). Without reuse, point pipeline acquisition after the first input still took 70.69 ms. With both, it took 0.08 ms. Ordered composition including its shader waits fell from 150.65 to 74.58 ms. Preparing the pipelines asynchronously took 61.56 ms. With lazy creation on the same cold recipe, the first response took 350.60 ms despite nearly equal warm p50 (167.0 vs 167.7 ms). Prewarming has a cost: first Fit took 740.25 vs 707.05 ms lazy, and 710.10 ms with neither. Retain prewarming during RAW and Detail preparation, not for rapid mask reversals.

The pipe removed **116,962,176 bytes (111.54 MiB) of transient writes and the same logical reads** per six-step launch. It was not free. The child round-trip residual rose from 1.21 ms with reuse alone to 10.75 ms with both. The latter avoided 10.38 ms writing the file and 2.96 ms reading it, and the overall main-handler interval fell from 162.44 to 152.04 ms. The two integrity hashes, bridge copy and GPU upload remain. Memory alone reduced p50 in all four rounds but **worsened p95 in two**. These nested intervals are not additive.

**Native interference:** both optimizations increased median native time to 7873.50 from 7723.55 ms (+149.95 ms, +1.94%). Three of four paired differences were slower (+122.6, +172.2, +127.7, −870.4 ms). The median sampled app working-set peak was 1558.88 vs 1576.46 MiB (−17.58 MiB). These are aggregate Electron process samples, not private allocations or total unified memory. The managed display estimate was 398.37 MiB RAM / 200.57 MiB GPU in all arms. The earlier `212bc83` sweep measured +37.04 MiB and −2.78% native time with both; no consistent memory or native gain is established. That earlier sweep's p50s were 270.00 / 231.10 / 267.63 / 211.43 ms for neither / GPU / memory / both. Neither series is pooled with an earlier implementation.

All **120/120** scheduled changes across the four primary and one diagnostic arms painted while down. Every launch produced one history write, no reported stale frame, blank sample or rollback, and the same six draft SHA-256 values by input, settled center hash and graph hash as its same-round control. This slow cadence is intentionally distinct from the 30 Hz gate.

### GPU reuse × transport experiment

Common corrected build `2a61e9d3236d20e38512de471a88f4ed7e52f3ca`. The isolated production bundles were the same in all arms. The trusted three-second drag schedules six changes at 500 ms intervals and does not wait for a paint before releasing. Fresh application, profile and eight-mask RAW per run. Each summary cell is a median across four first attempts. Changes in the expanded table are relative to neither optimization. The fifth arm tests the combined path without prewarming.

The four primary modes were run in these orders: neither / reuse / both / memory, memory / both / reuse / neither, both / neither / memory / reuse, reuse / memory / neither / both. The lazy diagnostic followed each block. `delay` is input to first feedback; `warmP50` excludes the first input. `p50` and `p95` condition on matched drafts. The release value must survive the transition to normal quality; misses do not become zero-latency samples.

| Metric                   |   Neither |  GPU only | Memory only |      Both | Both, lazy |
| ------------------------ | --------: | --------: | ----------: | --------: | ---------: |
| first                    |     710.1 |    752.35 |      702.75 |    740.25 |     707.05 |
| accepted                 |    745.05 |    788.15 |      737.65 |    775.15 |     741.05 |
| delay                    |     356.6 |    292.25 |       300.4 |     263.2 |      350.6 |
| p50                      |     270.2 |    180.38 |      263.75 |    170.93 |      176.9 |
| warmP50                  |     267.4 |       177 |      262.45 |     167.7 |        167 |
| p95                      |    366.95 |    292.25 |       356.9 |     263.2 |      350.6 |
| gap                      |    554.35 |    506.95 |       565.2 |    511.15 |     527.35 |
| live                     |         6 |         6 |           6 |         6 |          6 |
| drain                    |         0 |         0 |           0 |         0 |          0 |
| matched                  |         6 |         6 |           6 |         6 |          6 |
| unmatched                |         0 |         0 |           0 |         0 |          0 |
| native                   |   7723.55 |      7639 |     7715.25 |    7873.5 |     7637.6 |
| refine                   |   3978.85 |    3861.3 |      3972.3 |   4092.55 |     3885.9 |
| peakMiB                  |   1576.46 |    1563.6 |     1568.85 |   1558.88 |    1629.02 |
| displayRamMiB            |    398.37 |    398.37 |      398.37 |    398.37 |     398.37 |
| displayGpuMiB            |    200.57 |    200.57 |      200.57 |    200.57 |     200.57 |
| jobs                     |         6 |         6 |           6 |         6 |          6 |
| disk                     |         6 |         6 |           0 |         0 |          0 |
| bytes                    | 116962176 | 116962176 |   116962176 | 116962176 |  116962176 |
| memoryBytes              |         0 |         0 |   116962176 | 116962176 |  116962176 |
| first.initializeMs       |      0.94 |      1.14 |        0.95 |      1.08 |       0.97 |
| first.prewarmMs          |         0 |     61.52 |           0 |     61.56 |          0 |
| first.deviceWaitMs       |      0.97 |      0.03 |        0.98 |      0.02 |          1 |
| first.pointPipelineMs    |     76.81 |      0.08 |       70.72 |      0.09 |       79.9 |
| first.pointCompiles      |         4 |         — |           4 |         — |          4 |
| warm.pointPipelineMs     |     70.69 |      0.08 |          72 |      0.08 |       0.08 |
| median.pointFenceMs      |      24.3 |     25.92 |       26.52 |     29.29 |      28.22 |
| median.composeMs         |    150.65 |     74.63 |      151.61 |     74.58 |      78.88 |
| median.pipelineMs        |     13.25 |      0.07 |       12.87 |      0.07 |       0.08 |
| median.renderAndFenceMs  |     37.97 |      37.3 |       36.39 |      36.3 |      35.59 |
| median.mapMs             |      2.54 |      2.51 |        2.65 |      2.73 |       2.79 |
| median.copyAndValidateMs |      8.09 |      7.79 |        7.85 |      8.13 |       8.23 |
| median.bodyHashMs        |      6.31 |      6.26 |         6.3 |      6.29 |        6.3 |
| median.fileWriteMs       |     10.82 |     10.38 |           0 |         0 |          0 |
| median.mainReadMs        |      2.88 |      2.96 |           0 |         0 |          0 |
| median.mainHashMs        |      6.39 |      6.43 |        6.41 |      6.42 |       6.42 |
| median.workerMs          |    238.38 |    148.92 |      226.38 |    134.09 |     142.47 |
| workerWait               |    240.19 |    150.43 |      237.87 |    144.62 |     152.03 |
| transport                |      2.12 |      1.21 |       11.88 |     10.75 |      10.05 |
| main                     |     11.37 |     11.47 |        7.43 |      7.46 |       7.46 |
| ipc                      |    251.92 |    162.44 |      245.34 |    152.04 |     159.48 |
| upload                   |      0.35 |       0.3 |         0.3 |       0.4 |        0.3 |

<details>
<summary>Per-round stage measurements and differences</summary>

`first.` uses the first conversion, `warm.` excludes it and `median.` includes every conversion in that launch. The worker reports device setup and shader waits, ordered composition including its own fences, display fence, readback map, validation and hash, then the file write if used. `workerWait` includes child IPC. `transport` subtracts worker body time from this elapsed duration; it includes scheduling, queue drain and serialization, not just copying. `main` subtracts child round trip from main handler elapsed. Renderer upload is host enqueue time. Working-set readings are process samples; display peaks are managed bytes, not dedicated physical memory. Do not add these nested spans.

| Metric                   | Mode    | Runs                                          |    Median |         Δ |     Δ % |
| ------------------------ | ------- | --------------------------------------------- | --------: | --------: | ------: |
| first                    | neither | 701.2 / 699.9 / 727.8 / 719                   |     710.1 |         0 |      0% |
| first                    | reuse   | 766.8 / 755.7 / 742.7 / 749                   |    752.35 |     42.25 |   5.95% |
| first                    | memory  | 697.6 / 707.9 / 717.3 / 695                   |    702.75 |     -7.35 |  -1.04% |
| first                    | both    | 741.2 / 753.5 / 736.5 / 739.3                 |    740.25 |     30.15 |   4.25% |
| first                    | lazy    | 704.9 / 735.7 / 709.2 / 698.9                 |    707.05 |     -3.05 |  -0.43% |
| accepted                 | neither | 736.2 / 733 / 754.3 / 753.9                   |    745.05 |         0 |      0% |
| accepted                 | reuse   | 802 / 792.3 / 770.2 / 784                     |    788.15 |      43.1 |   5.78% |
| accepted                 | memory  | 732.4 / 742.9 / 752.7 / 730.9                 |    737.65 |      -7.4 |  -0.99% |
| accepted                 | both    | 776.1 / 788.4 / 770.9 / 774.2                 |    775.15 |      30.1 |   4.04% |
| accepted                 | lazy    | 738.4 / 763.2 / 743.7 / 733.7                 |    741.05 |        -4 |  -0.54% |
| delay                    | neither | 348.2 / 368.9 / 365 / 317.2                   |     356.6 |         0 |      0% |
| delay                    | reuse   | 198.4 / 283.9 / 300.6 / 325.7                 |    292.25 |    -64.35 | -18.05% |
| delay                    | memory  | 349.9 / 250.9 / 242.2 / 363.9                 |     300.4 |     -56.2 | -15.76% |
| delay                    | both    | 236.6 / 306.7 / 175.5 / 289.8                 |     263.2 |     -93.4 | -26.19% |
| delay                    | lazy    | 350.6 / 245.9 / 350.6 / 352.4                 |     350.6 |        -6 |  -1.68% |
| p50                      | neither | 269.9 / 263.65 / 274.75 / 270.5               |     270.2 |         0 |      0% |
| p50                      | reuse   | 186.9 / 176.95 / 183.8 / 169.85               |    180.38 |    -89.82 | -33.24% |
| p50                      | memory  | 267.5 / 257.2 / 260 / 269.25                  |    263.75 |     -6.45 |  -2.39% |
| p50                      | both    | 174.95 / 175.8 / 166.9 / 161.6                |    170.93 |    -99.27 | -36.74% |
| p50                      | lazy    | 184.55 / 177.75 / 169.35 / 176.05             |     176.9 |     -93.3 | -34.53% |
| warmP50                  | neither | 268.3 / 258.3 / 266.8 / 268                   |     267.4 |         0 |      0% |
| warmP50                  | reuse   | 183.1 / 173.2 / 180.8 / 167.4                 |       177 |     -90.4 | -33.81% |
| warmP50                  | memory  | 260.5 / 257.8 / 264.4 / 265.7                 |    262.45 |     -4.95 |  -1.85% |
| warmP50                  | both    | 174.3 / 168.8 / 166.6 / 160.4                 |     167.7 |     -99.7 | -37.28% |
| warmP50                  | lazy    | 168 / 165.7 / 166 / 168.8                     |       167 |    -100.4 | -37.55% |
| p95                      | neither | 348.2 / 368.9 / 365 / 401.3                   |    366.95 |         0 |      0% |
| p95                      | reuse   | 248 / 283.9 / 300.6 / 325.7                   |    292.25 |     -74.7 | -20.36% |
| p95                      | memory  | 349.9 / 322.8 / 377.1 / 363.9                 |     356.9 |    -10.05 |  -2.74% |
| p95                      | both    | 236.6 / 306.7 / 185.9 / 289.8                 |     263.2 |   -103.75 | -28.27% |
| p95                      | lazy    | 350.6 / 245.9 / 350.6 / 352.4                 |     350.6 |    -16.35 |  -4.46% |
| gap                      | neither | 500.9 / 550.4 / 558.3 / 643.7                 |    554.35 |         0 |      0% |
| gap                      | reuse   | 566.9 / 509.8 / 504.1 / 502.3                 |    506.95 |     -47.4 |  -8.55% |
| gap                      | memory  | 565.7 / 564.7 / 610.7 / 551.2                 |     565.2 |     10.85 |   1.96% |
| gap                      | both    | 500.6 / 532.1 / 518.4 / 503.9                 |    511.15 |     -43.2 |  -7.79% |
| gap                      | lazy    | 542.4 / 531.4 / 517.5 / 523.3                 |    527.35 |       -27 |  -4.87% |
| live                     | neither | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| live                     | reuse   | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| live                     | memory  | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| live                     | both    | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| live                     | lazy    | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| drain                    | neither | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| drain                    | reuse   | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| drain                    | memory  | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| drain                    | both    | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| drain                    | lazy    | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| matched                  | neither | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| matched                  | reuse   | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| matched                  | memory  | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| matched                  | both    | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| matched                  | lazy    | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| unmatched                | neither | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| unmatched                | reuse   | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| unmatched                | memory  | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| unmatched                | both    | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| unmatched                | lazy    | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| native                   | neither | 7645.5 / 7718 / 7729.1 / 8761                 |   7723.55 |         0 |      0% |
| native                   | reuse   | 7734.1 / 7557.7 / 7595 / 7683                 |      7639 |    -84.55 |  -1.09% |
| native                   | memory  | 7620.3 / 8961 / 7706.5 / 7724                 |   7715.25 |      -8.3 |  -0.11% |
| native                   | both    | 7768.1 / 7890.2 / 7856.8 / 7890.6             |    7873.5 |    149.95 |   1.94% |
| native                   | lazy    | 7622.6 / 7652.6 / 7935.9 / 7574.1             |    7637.6 |    -85.95 |  -1.11% |
| refine                   | neither | 3909.7 / 3983.4 / 3974.3 / 5005.1             |   3978.85 |         0 |      0% |
| refine                   | reuse   | 3932.5 / 3763 / 3825.2 / 3897.4               |    3861.3 |   -117.55 |  -2.95% |
| refine                   | memory  | 3886.4 / 5216.6 / 3952.6 / 3992               |    3972.3 |     -6.55 |  -0.16% |
| refine                   | both    | 3990.8 / 4100.2 / 4084.9 / 4115.8             |   4092.55 |     113.7 |   2.86% |
| refine                   | lazy    | 3884.1 / 3887.7 / 4192.9 / 3838.8             |    3885.9 |    -92.95 |  -2.34% |
| peakMiB                  | neither | 1590.42 / 1496.03 / 1562.5 / 1597.36          |   1576.46 |         0 |      0% |
| peakMiB                  | reuse   | 1661.77 / 1559.42 / 1567.78 / 1483.33         |    1563.6 |    -12.86 |  -0.82% |
| peakMiB                  | memory  | 1572.95 / 1713.89 / 1509.09 / 1564.75         |   1568.85 |     -7.61 |  -0.48% |
| peakMiB                  | both    | 1545.33 / 1572.44 / 1540 / 1622.05            |   1558.88 |    -17.58 |  -1.12% |
| peakMiB                  | lazy    | 1661.02 / 1538.14 / 1597.02 / 1682.86         |   1629.02 |     52.56 |   3.33% |
| displayRamMiB            | neither | 398.37 / 398.37 / 398.37 / 398.37             |    398.37 |         0 |      0% |
| displayRamMiB            | reuse   | 398.37 / 398.37 / 398.37 / 398.37             |    398.37 |         0 |      0% |
| displayRamMiB            | memory  | 398.37 / 398.37 / 398.37 / 398.37             |    398.37 |         0 |      0% |
| displayRamMiB            | both    | 398.37 / 398.37 / 398.37 / 398.37             |    398.37 |         0 |      0% |
| displayRamMiB            | lazy    | 398.37 / 398.37 / 398.37 / 398.37             |    398.37 |         0 |      0% |
| displayGpuMiB            | neither | 200.57 / 200.57 / 200.57 / 200.57             |    200.57 |         0 |      0% |
| displayGpuMiB            | reuse   | 200.57 / 200.57 / 200.57 / 200.57             |    200.57 |         0 |      0% |
| displayGpuMiB            | memory  | 200.57 / 200.57 / 200.57 / 200.57             |    200.57 |         0 |      0% |
| displayGpuMiB            | both    | 200.57 / 200.57 / 200.57 / 200.57             |    200.57 |         0 |      0% |
| displayGpuMiB            | lazy    | 200.57 / 200.57 / 200.57 / 200.57             |    200.57 |         0 |      0% |
| jobs                     | neither | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| jobs                     | reuse   | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| jobs                     | memory  | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| jobs                     | both    | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| jobs                     | lazy    | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| disk                     | neither | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| disk                     | reuse   | 6 / 6 / 6 / 6                                 |         6 |         0 |      0% |
| disk                     | memory  | 0 / 0 / 0 / 0                                 |         0 |        -6 |   -100% |
| disk                     | both    | 0 / 0 / 0 / 0                                 |         0 |        -6 |   -100% |
| disk                     | lazy    | 0 / 0 / 0 / 0                                 |         0 |        -6 |   -100% |
| bytes                    | neither | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 |         0 |      0% |
| bytes                    | reuse   | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 |         0 |      0% |
| bytes                    | memory  | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 |         0 |      0% |
| bytes                    | both    | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 |         0 |      0% |
| bytes                    | lazy    | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 |         0 |      0% |
| memoryBytes              | neither | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| memoryBytes              | reuse   | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| memoryBytes              | memory  | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 | 116962176 |       — |
| memoryBytes              | both    | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 | 116962176 |       — |
| memoryBytes              | lazy    | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 | 116962176 |       — |
| first.initializeMs       | neither | 0.93 / 0.93 / 0.94 / 0.95                     |      0.94 |         0 |      0% |
| first.initializeMs       | reuse   | 1.17 / 1.11 / 1.07 / 1.37                     |      1.14 |       0.2 |  21.28% |
| first.initializeMs       | memory  | 0.96 / 0.95 / 1.17 / 0.95                     |      0.95 |      0.01 |   1.06% |
| first.initializeMs       | both    | 1.08 / 1.08 / 1.08 / 1.09                     |      1.08 |      0.14 |  14.89% |
| first.initializeMs       | lazy    | 0.97 / 0.97 / 0.97 / 0.94                     |      0.97 |      0.03 |   3.19% |
| first.prewarmMs          | neither | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| first.prewarmMs          | reuse   | 67.13 / 57.28 / 62.66 / 60.39                 |     61.52 |     61.52 |       — |
| first.prewarmMs          | memory  | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| first.prewarmMs          | both    | 59.01 / 60.1 / 65.75 / 63.02                  |     61.56 |     61.56 |       — |
| first.prewarmMs          | lazy    | 0 / 0 / 0 / 0                                 |         0 |         0 |       — |
| first.deviceWaitMs       | neither | 0.97 / 0.96 / 0.97 / 0.97                     |      0.97 |         0 |      0% |
| first.deviceWaitMs       | reuse   | 0.03 / 0.02 / 0.03 / 0.02                     |      0.03 |     -0.94 | -96.91% |
| first.deviceWaitMs       | memory  | 0.99 / 0.97 / 1.2 / 0.98                      |      0.98 |      0.01 |   1.03% |
| first.deviceWaitMs       | both    | 0.03 / 0.02 / 0.02 / 0.02                     |      0.02 |     -0.95 | -97.94% |
| first.deviceWaitMs       | lazy    | 1 / 1 / 1 / 0.97                              |         1 |      0.03 |   3.09% |
| first.pointPipelineMs    | neither | 90.98 / 72.13 / 81.48 / 70.68                 |     76.81 |         0 |      0% |
| first.pointPipelineMs    | reuse   | 0.11 / 0.08 / 0.08 / 0.08                     |      0.08 |    -76.73 |  -99.9% |
| first.pointPipelineMs    | memory  | 76.6 / 64.69 / 64.84 / 82.06                  |     70.72 |     -6.09 |  -7.93% |
| first.pointPipelineMs    | both    | 0.1 / 0.09 / 0.08 / 0.09                      |      0.09 |    -76.72 | -99.88% |
| first.pointPipelineMs    | lazy    | 77.89 / 64.68 / 86.7 / 81.91                  |      79.9 |      3.09 |   4.02% |
| first.pointCompiles      | neither | 4 / 4 / 4 / 4                                 |         4 |         0 |      0% |
| first.pointCompiles      | reuse   | — / — / — / —                                 |         — |         — |       — |
| first.pointCompiles      | memory  | 4 / 4 / 4 / 4                                 |         4 |         0 |      0% |
| first.pointCompiles      | both    | — / — / — / —                                 |         — |         — |       — |
| first.pointCompiles      | lazy    | 4 / 4 / 4 / 4                                 |         4 |         0 |      0% |
| warm.pointPipelineMs     | neither | 71.32 / 69.3 / 70.07 / 74.24                  |     70.69 |         0 |      0% |
| warm.pointPipelineMs     | reuse   | 0.08 / 0.08 / 0.08 / 0.08                     |      0.08 |    -70.61 | -99.89% |
| warm.pointPipelineMs     | memory  | 70.25 / 67.61 / 76.89 / 73.75                 |        72 |      1.31 |   1.85% |
| warm.pointPipelineMs     | both    | 0.08 / 0.08 / 0.08 / 0.08                     |      0.08 |    -70.61 | -99.89% |
| warm.pointPipelineMs     | lazy    | 0.08 / 0.08 / 0.08 / 0.08                     |      0.08 |    -70.61 | -99.89% |
| median.pointFenceMs      | neither | 23.81 / 24.8 / 23.61 / 30                     |      24.3 |         0 |      0% |
| median.pointFenceMs      | reuse   | 26.15 / 25.7 / 28.84 / 22.27                  |     25.92 |      1.62 |   6.67% |
| median.pointFenceMs      | memory  | 29.58 / 25.87 / 25.81 / 27.16                 |     26.52 |      2.22 |   9.14% |
| median.pointFenceMs      | both    | 26.18 / 30.09 / 30.33 / 28.49                 |     29.29 |      4.99 |  20.53% |
| median.pointFenceMs      | lazy    | 27.45 / 28.99 / 29.81 / 24.61                 |     28.22 |      3.92 |  16.13% |
| median.composeMs         | neither | 152.36 / 142.77 / 150.37 / 150.93             |    150.65 |         0 |      0% |
| median.composeMs         | reuse   | 74.86 / 74.39 / 79.44 / 68.3                  |     74.63 |    -76.02 | -50.46% |
| median.composeMs         | memory  | 159.77 / 142.73 / 150.21 / 153                |    151.61 |      0.96 |   0.64% |
| median.composeMs         | both    | 76.45 / 79.73 / 72.71 / 71.48                 |     74.58 |    -76.07 | -50.49% |
| median.composeMs         | lazy    | 87.15 / 77.86 / 77.31 / 79.91                 |     78.88 |    -71.77 | -47.64% |
| median.pipelineMs        | neither | 13.26 / 14.47 / 12.89 / 13.25                 |     13.25 |         0 |      0% |
| median.pipelineMs        | reuse   | 0.07 / 0.07 / 0.07 / 0.08                     |      0.07 |    -13.18 | -99.47% |
| median.pipelineMs        | memory  | 12.58 / 12.92 / 13.31 / 12.82                 |     12.87 |     -0.38 |  -2.87% |
| median.pipelineMs        | both    | 0.07 / 0.08 / 0.07 / 0.07                     |      0.07 |    -13.18 | -99.47% |
| median.pipelineMs        | lazy    | 0.08 / 0.08 / 0.08 / 0.07                     |      0.08 |    -13.17 |  -99.4% |
| median.renderAndFenceMs  | neither | 43.48 / 39.83 / 36.1 / 35.79                  |     37.97 |         0 |      0% |
| median.renderAndFenceMs  | reuse   | 34.98 / 37.78 / 40.78 / 36.82                 |      37.3 |     -0.67 |  -1.76% |
| median.renderAndFenceMs  | memory  | 34.99 / 38.46 / 34.21 / 37.78                 |     36.39 |     -1.58 |  -4.16% |
| median.renderAndFenceMs  | both    | 40.83 / 35.45 / 36.72 / 35.87                 |      36.3 |     -1.67 |   -4.4% |
| median.renderAndFenceMs  | lazy    | 37.91 / 35.07 / 34.54 / 36.11                 |     35.59 |     -2.38 |  -6.27% |
| median.mapMs             | neither | 2.55 / 2.18 / 2.52 / 3.5                      |      2.54 |         0 |      0% |
| median.mapMs             | reuse   | 2.53 / 2.91 / 2.5 / 2.35                      |      2.51 |     -0.03 |  -1.18% |
| median.mapMs             | memory  | 2.31 / 3.25 / 2.41 / 2.89                     |      2.65 |      0.11 |   4.33% |
| median.mapMs             | both    | 2.34 / 2.82 / 2.64 / 2.93                     |      2.73 |      0.19 |   7.48% |
| median.mapMs             | lazy    | 2.37 / 3.19 / 2.78 / 2.81                     |      2.79 |      0.25 |   9.84% |
| median.copyAndValidateMs | neither | 7.92 / 8.1 / 8.1 / 8.09                       |      8.09 |         0 |      0% |
| median.copyAndValidateMs | reuse   | 7.68 / 7.67 / 7.9 / 8.4                       |      7.79 |      -0.3 |  -3.71% |
| median.copyAndValidateMs | memory  | 7.89 / 8.3 / 7.81 / 7.59                      |      7.85 |     -0.24 |  -2.97% |
| median.copyAndValidateMs | both    | 7.94 / 8.36 / 8.33 / 7.94                     |      8.13 |      0.04 |   0.49% |
| median.copyAndValidateMs | lazy    | 8.23 / 7.91 / 8.23 / 8.28                     |      8.23 |      0.14 |   1.73% |
| median.bodyHashMs        | neither | 6.22 / 6.35 / 6.32 / 6.31                     |      6.31 |         0 |      0% |
| median.bodyHashMs        | reuse   | 6.1 / 6.24 / 6.28 / 6.35                      |      6.26 |     -0.05 |  -0.79% |
| median.bodyHashMs        | memory  | 6.2 / 6.29 / 6.33 / 6.32                      |       6.3 |     -0.01 |  -0.16% |
| median.bodyHashMs        | both    | 6.11 / 6.37 / 6.3 / 6.29                      |      6.29 |     -0.02 |  -0.32% |
| median.bodyHashMs        | lazy    | 6.23 / 6.31 / 6.29 / 6.36                     |       6.3 |     -0.01 |  -0.16% |
| median.fileWriteMs       | neither | 10.16 / 11.47 / 8.82 / 15.95                  |     10.82 |         0 |      0% |
| median.fileWriteMs       | reuse   | 11.16 / 9.61 / 8.18 / 14.94                   |     10.38 |     -0.44 |  -4.07% |
| median.fileWriteMs       | memory  | 0 / 0 / 0 / 0                                 |         0 |    -10.82 |   -100% |
| median.fileWriteMs       | both    | 0 / 0 / 0 / 0                                 |         0 |    -10.82 |   -100% |
| median.fileWriteMs       | lazy    | 0 / 0 / 0 / 0                                 |         0 |    -10.82 |   -100% |
| median.mainReadMs        | neither | 3.05 / 2.83 / 2.92 / 2.66                     |      2.88 |         0 |      0% |
| median.mainReadMs        | reuse   | 3.06 / 3.86 / 2.61 / 2.86                     |      2.96 |      0.08 |   2.78% |
| median.mainReadMs        | memory  | 0 / 0 / 0 / 0                                 |         0 |     -2.88 |   -100% |
| median.mainReadMs        | both    | 0 / 0 / 0 / 0                                 |         0 |     -2.88 |   -100% |
| median.mainReadMs        | lazy    | 0 / 0 / 0 / 0                                 |         0 |     -2.88 |   -100% |
| median.mainHashMs        | neither | 6.37 / 6.4 / 6.46 / 6.39                      |      6.39 |         0 |      0% |
| median.mainHashMs        | reuse   | 6.35 / 6.43 / 6.46 / 6.43                     |      6.43 |      0.04 |   0.63% |
| median.mainHashMs        | memory  | 6.47 / 6.32 / 6.41 / 6.4                      |      6.41 |      0.02 |   0.31% |
| median.mainHashMs        | both    | 6.43 / 6.42 / 6.37 / 6.41                     |      6.42 |      0.03 |   0.47% |
| median.mainHashMs        | lazy    | 6.42 / 6.41 / 6.42 / 6.46                     |      6.42 |      0.03 |   0.47% |
| median.workerMs          | neither | 237.62 / 233.15 / 239.46 / 239.15             |    238.38 |         0 |      0% |
| median.workerMs          | reuse   | 153.25 / 144.58 / 153.64 / 137.96             |    148.92 |    -89.46 | -37.53% |
| median.workerMs          | memory  | 227.95 / 221 / 224.8 / 228.99                 |    226.38 |       -12 |  -5.03% |
| median.workerMs          | both    | 139.12 / 138.57 / 129.61 / 125.96             |    134.09 |   -104.29 | -43.75% |
| median.workerMs          | lazy    | 148.17 / 143.08 / 134.17 / 141.85             |    142.47 |    -95.91 | -40.23% |
| workerWait               | neither | 239.75 / 234.67 / 242.19 / 240.62             |    240.19 |         0 |      0% |
| workerWait               | reuse   | 155.41 / 146.13 / 154.73 / 140.05             |    150.43 |    -89.76 | -37.37% |
| workerWait               | memory  | 241.77 / 232.28 / 234.28 / 241.46             |    237.87 |     -2.32 |  -0.97% |
| workerWait               | both    | 148.83 / 148.82 / 140.41 / 137.63             |    144.62 |    -95.57 | -39.79% |
| workerWait               | lazy    | 157.1 / 152.59 / 142.78 / 151.47              |    152.03 |    -88.16 |  -36.7% |
| transport                | neither | 2.13 / 1.84 / 4.09 / 2.11                     |      2.12 |         0 |      0% |
| transport                | reuse   | 1.65 / 1.01 / 1.06 / 1.36                     |      1.21 |     -0.91 | -42.92% |
| transport                | memory  | 12.3 / 12.96 / 10.62 / 11.46                  |     11.88 |      9.76 | 460.38% |
| transport                | both    | 9.71 / 11.17 / 10.34 / 11.36                  |     10.75 |      8.63 | 407.08% |
| transport                | lazy    | 7.88 / 11.02 / 9.08 / 11.33                   |     10.05 |      7.93 | 374.06% |
| main                     | neither | 11.37 / 11.37 / 11.84 / 11.36                 |     11.37 |         0 |      0% |
| main                     | reuse   | 11.4 / 12.3 / 11.26 / 11.54                   |     11.47 |       0.1 |   0.88% |
| main                     | memory  | 7.53 / 7.4 / 7.44 / 7.42                      |      7.43 |     -3.94 | -34.65% |
| main                     | both    | 7.45 / 7.47 / 7.42 / 7.48                     |      7.46 |     -3.91 | -34.39% |
| main                     | lazy    | 7.47 / 7.39 / 7.44 / 7.47                     |      7.46 |     -3.91 | -34.39% |
| ipc                      | neither | 251.44 / 246.44 / 254.07 / 252.4              |    251.92 |         0 |      0% |
| ipc                      | reuse   | 166.72 / 159.11 / 165.78 / 151.28             |    162.44 |    -89.48 | -35.52% |
| ipc                      | memory  | 249.19 / 239.62 / 241.8 / 248.88              |    245.34 |     -6.58 |  -2.61% |
| ipc                      | both    | 156.19 / 156.25 / 147.89 / 145.1              |    152.04 |    -99.88 | -39.65% |
| ipc                      | lazy    | 164.57 / 159.99 / 150.07 / 158.97             |    159.48 |    -92.44 | -36.69% |
| upload                   | neither | 0.3 / 0.4 / 0.4 / 0.3                         |      0.35 |         0 |      0% |
| upload                   | reuse   | 0.3 / 0.3 / 0.3 / 0.3                         |       0.3 |     -0.05 | -14.29% |
| upload                   | memory  | 0.3 / 0.3 / 0.4 / 0.3                         |       0.3 |     -0.05 | -14.29% |
| upload                   | both    | 0.4 / 0.4 / 0.3 / 0.4                         |       0.4 |      0.05 |  14.29% |
| upload                   | lazy    | 0.4 / 0.3 / 0.3 / 0.3                         |       0.3 |     -0.05 | -14.29% |

</details>

## Registered verification

Each invocation includes its own cheap checks when selected. Rows overlap; do not sum them as unique tests. Exit 2 is incomplete, including platform skips. The arrow shows the isolated rerun, not a replacement of the first observation. A resume is a new selection for stages blocked by an earlier failure. No paused, failed or skipped run earns a pass.

| Selection             | Commit  | UI         | Pass / fail / skip / interrupted | Seconds | Exit | Failure → retry                                                          |
| --------------------- | ------- | ---------- | -------------------------------: | ------: | ---: | ------------------------------------------------------------------------ |
| base-blur             | 9744356 | foreground |                1204 / 1 / 36 / 0 |  183.76 |    1 | `depth-blur-sources` → failed                                            |
| base-blur-resume      | 9744356 | foreground |                1191 / 0 / 36 / 0 |   60.08 |    2 | —                                                                        |
| base-check            | 9744356 | background |                1190 / 0 / 36 / 0 |   55.94 |    2 | —                                                                        |
| base-display          | 9744356 | foreground |                1216 / 1 / 36 / 0 |  127.99 |    1 | `depth-focus-range` → passed                                             |
| base-display-resume   | 9744356 | foreground |                1190 / 0 / 45 / 0 |   57.43 |    2 | —                                                                        |
| base-export           | 9744356 | foreground |                    2 / 0 / 0 / 0 |  133.03 |    0 | —                                                                        |
| base-exposure         | 9744356 | foreground |                    0 / 1 / 0 / 0 |   12.23 |    1 | `adjustment-benchmark` → failed                                          |
| base-gpu              | 9744356 | foreground |                1310 / 0 / 36 / 0 |  519.21 |    2 | —                                                                        |
| base-hdr-interaction  | 9744356 | foreground |                1193 / 0 / 36 / 0 |    79.7 |    2 | —                                                                        |
| base-hdr-slider       | 9744356 | foreground |                1190 / 1 / 36 / 0 |  114.98 |    1 | `hdr-slider-benchmark` → failed                                          |
| base-nav              | 9744356 | foreground |                1237 / 0 / 36 / 0 |  794.83 |    2 | —                                                                        |
| base-preview          | 9744356 | foreground |                    1 / 0 / 0 / 0 |   383.1 |    2 | —                                                                        |
| base-raw              | 9744356 | foreground |                1210 / 1 / 42 / 0 |  202.29 |    1 | `interactive-preview-gpu` → failed                                       |
| base-raw-resume       | 9744356 | foreground |                1190 / 0 / 37 / 0 |    58.1 |    2 | —                                                                        |
| base-service          | 9744356 | foreground |                1284 / 0 / 36 / 0 |    67.5 |    2 | —                                                                        |
| base-temperature      | 9744356 | foreground |                    0 / 1 / 0 / 0 |   11.88 |    1 | `adjustment-benchmark` → failed                                          |
| final-blur            | 2a61e9d | foreground |                1207 / 1 / 36 / 0 |  182.05 |    1 | `depth-blur-sources` → failed                                            |
| final-blur-resume     | 2a61e9d | foreground |                1194 / 0 / 36 / 0 |   60.69 |    2 | —                                                                        |
| final-bridge          | 2a61e9d | foreground |                1204 / 0 / 36 / 0 |   92.46 |    2 | —                                                                        |
| final-check           | 39294ed | background |                1192 / 0 / 36 / 0 |   58.26 |    2 | —                                                                        |
| final-display         | 2a61e9d | foreground |                1220 / 0 / 45 / 0 |  119.66 |    2 | —                                                                        |
| final-export          | 2a61e9d | foreground |                    2 / 0 / 0 / 0 |  133.45 |    0 | —                                                                        |
| final-exposure        | 2a61e9d | foreground |                    0 / 1 / 0 / 0 |   11.74 |    1 | `adjustment-benchmark` → failed                                          |
| final-extra           | 39294ed | foreground |                1211 / 3 / 36 / 0 |   60.07 |    1 | `hdr-assets` → failed; `hdr-assets` → failed; `hdr-assets` → failed      |
| final-extra-resume    | 39294ed | foreground |                1206 / 0 / 36 / 0 |   68.97 |    2 | —                                                                        |
| final-gpu             | 2a61e9d | foreground |                1314 / 0 / 36 / 0 |  525.57 |    2 | —                                                                        |
| final-hdr-interaction | 2a61e9d | foreground |                1196 / 0 / 36 / 0 |   79.46 |    2 | —                                                                        |
| final-hdr-slider      | 2a61e9d | foreground |                1193 / 1 / 36 / 0 |  114.21 |    1 | `hdr-slider-benchmark` → failed                                          |
| final-nav             | 39294ed | foreground |                1264 / 1 / 36 / 0 | 1125.95 |    1 | `masked-preview-confirmation-ui` → failed                                |
| final-preview         | 2a61e9d | foreground |                    1 / 0 / 0 / 0 |  381.43 |    0 | —                                                                        |
| final-raw             | 2a61e9d | foreground |                1212 / 2 / 42 / 0 |  214.47 |    1 | `hdr-presentation-cache-ui` → passed; `interactive-preview-gpu` → failed |
| final-raw-resume      | 2a61e9d | foreground |                1193 / 0 / 37 / 0 |   58.88 |    2 | —                                                                        |
| final-service         | 39294ed | foreground |                1308 / 0 / 36 / 0 |   74.37 |    2 | —                                                                        |
| final-temperature     | 2a61e9d | foreground |                    0 / 1 / 0 / 0 |   11.95 |    1 | `adjustment-benchmark` → failed                                          |
| measured-check        | 2a61e9d | background |                1193 / 0 / 36 / 0 |   56.74 |    2 | —                                                                        |
| measured-nav          | 2a61e9d | foreground |                1266 / 0 / 36 / 0 | 1119.68 |    2 | —                                                                        |
| measured-service      | 2a61e9d | foreground |                1309 / 0 / 36 / 0 |   72.49 |    2 | —                                                                        |
| recheck-bridge        | 212bc83 | foreground |                1203 / 1 / 36 / 0 |   93.29 |    1 | `workspace` → failed                                                     |
| recheck-check         | 212bc83 | background |                1193 / 0 / 36 / 0 |   55.97 |    2 | —                                                                        |
| recheck-nav           | 212bc83 | foreground |                1266 / 0 / 36 / 0 | 1128.41 |    2 | —                                                                        |
| recheck-service       | 212bc83 | foreground |                1309 / 0 / 36 / 0 |   73.29 |    2 | —                                                                        |

### Independent registered clocks

The registered control predates the Round 6 observer corrections. These rows are not extra matched pairs. The HDR slider rows here are Fit Exposure only. Times are milliseconds.

| Command         | Metric                         |   Before |    After |       Δ |    Δ % |
| --------------- | ------------------------------ | -------: | -------: | ------: | -----: |
| preview         | legacy                         |  2310.19 |  2291.34 |  -18.85 | -0.82% |
| preview         | cpu                            | 43596.27 | 43603.26 |    6.99 |  0.02% |
| preview         | gpu                            |  1761.55 |  1765.44 |    3.89 |  0.22% |
| preview         | cpu-corrected                  | 43786.48 | 43450.71 | -335.77 | -0.77% |
| preview         | gpu-corrected                  |  1594.74 |  1590.66 |   -4.08 | -0.26% |
| preview         | legacy-cached                  |     16.8 |     16.8 |       0 |     0% |
| preview         | cpu-cached                     |    16.85 |     16.7 |   -0.15 | -0.89% |
| preview         | gpu-cached                     |     13.1 |     13.1 |       0 |     0% |
| preview         | cpu-corrected-cached           |     16.9 |    16.95 |    0.05 |   0.3% |
| preview         | gpu-corrected-cached           |    13.15 |     13.2 |    0.05 |  0.38% |
| hdr-interaction | panP95Ms                       |     17.7 |     18.5 |     0.8 |  4.52% |
| hdr-interaction | zoomP95Ms                      |     17.9 |     18.1 |     0.2 |  1.12% |
| hdr-interaction | drag.p95Ms                     |     17.8 |     18.9 |     1.1 |  6.18% |
| hdr-interaction | horizontal-warm.p95Ms          |     15.1 |     15.8 |     0.7 |  4.64% |
| hdr-interaction | horizontal-warm.presentations  |       40 |       40 |       0 |     0% |
| hdr-interaction | horizontal-warm.refinementMs   |     16.3 |     16.3 |       0 |     0% |
| hdr-interaction | vertical-warm.p95Ms            |     14.9 |     16.3 |     1.4 |   9.4% |
| hdr-interaction | vertical-warm.presentations    |       40 |       40 |       0 |     0% |
| hdr-interaction | vertical-warm.refinementMs     |     15.8 |       16 |     0.2 |  1.27% |
| hdr-interaction | drag-warm.p95Ms                |     15.8 |     15.5 |    -0.3 |  -1.9% |
| hdr-interaction | drag-warm.presentations        |       43 |       43 |       0 |     0% |
| hdr-interaction | drag-warm.refinementMs         |     16.8 |     16.7 |    -0.1 |  -0.6% |
| hdr-interaction | horizontal-cold.p95Ms          |     18.7 |     23.3 |     4.6 |  24.6% |
| hdr-interaction | horizontal-cold.presentations  |       39 |       39 |       0 |     0% |
| hdr-interaction | horizontal-cold.refinementMs   |       17 |     16.9 |    -0.1 | -0.59% |
| hdr-interaction | vertical-cold.p95Ms            |     18.5 |       18 |    -0.5 |  -2.7% |
| hdr-interaction | vertical-cold.presentations    |       40 |       39 |      -1 |  -2.5% |
| hdr-interaction | vertical-cold.refinementMs     |     16.9 |     16.2 |    -0.7 | -4.14% |
| hdr-interaction | drag-cold.p95Ms                |     19.3 |     20.7 |     1.4 |  7.25% |
| hdr-interaction | drag-cold.presentations        |       40 |       40 |       0 |     0% |
| hdr-interaction | drag-cold.refinementMs         |     17.3 |     16.9 |    -0.4 | -2.31% |
| exposure        | p95                            |     42.7 |     50.8 |     8.1 | 18.97% |
| temperature     | p95                            |     42.6 |     50.4 |     7.8 | 18.31% |
| hdr-slider      | paced.images                   |       40 |       40 |       0 |     0% |
| hdr-slider      | paced.curves                   |       40 |       40 |       0 |     0% |
| hdr-slider      | paced.p95                      |       44 |     46.8 |     2.8 |  6.36% |
| hdr-slider      | paced.curve95                  |       44 |     46.8 |     2.8 |  6.36% |
| hdr-slider      | continuous.images              |       10 |       10 |       0 |     0% |
| hdr-slider      | continuous.curves              |       10 |       10 |       0 |     0% |
| hdr-slider      | continuous.p95                 |     73.2 |     73.7 |     0.5 |  0.68% |
| hdr-slider      | continuous.curve95             |     73.2 |     73.7 |     0.5 |  0.68% |
| export          | fresh-workers.p95              |  3567.57 |  3613.07 |    45.5 |  1.28% |
| export          | subsequent.p95                 |  3220.88 |  3388.59 |  167.71 |  5.21% |
| export          | fresh-workers.p50              |  3159.92 |  3223.53 |   63.61 |  2.01% |
| export          | first                          |  3236.89 |  3613.07 |  376.18 | 11.62% |
| export          | first.workerStartupMs          |    73.66 |    70.53 |   -3.13 | -4.25% |
| export          | first.gpuInitializeMs          |    55.74 |     57.2 |    1.46 |  2.62% |
| export          | first.sourcePreparationMs      |   627.26 |   759.02 |  131.76 | 21.01% |
| export          | first.renditionMs              |   897.38 |   895.41 |   -1.97 | -0.22% |
| export          | first.gpuTilesMs               |   712.43 |   702.44 |   -9.99 |  -1.4% |
| export          | first.gpuPackingMs             |   116.78 |   124.21 |    7.43 |  6.36% |
| export          | first.hdrEncodeMs              |  1212.43 |  1426.36 |  213.93 | 17.64% |
| export          | first.sdrEncodeMs              |   422.99 |   418.83 |   -4.16 | -0.98% |
| export          | first.publicationMs            |   148.92 |    159.3 |   10.38 |  6.97% |
| export          | subsequent.p50                 |  3090.12 |   3090.8 |    0.68 |  0.02% |
| export          | warm-working-source.p95        |   2728.4 |  2683.79 |  -44.61 | -1.64% |
| export          | retained-preparation-retry.p95 |  3571.23 |  3547.17 |  -24.06 | -0.67% |
| export          | warm-working-source.p50        |  2663.89 |  2657.73 |   -6.16 | -0.23% |
| export          | retained-preparation-retry.p50 |  3313.63 |  3368.08 |   54.45 |  1.64% |

### Skipped cases

The same platform or policy skip can occur in many selections. The JSON preserves distinct titles and per-selection counts. No skipped case was counted as passing.

| Target                          | Distinct skipped titles | Selections |
| ------------------------------- | ----------------------: | ---------: |
| `native-raw-executable`         |                      36 |         33 |
| `hdr-first-surface-ui`          |                       9 |          2 |
| `interactive-preview-lifecycle` |                       6 |          2 |
| `hdr-source-cache-admission-ui` |                       1 |          2 |

### Warmed adjustment follow-up

The registered Exposure and Temperature p95s worsened by about one 120 Hz interval. To distinguish run-to-run variation from a persistent difference, I repeated the same two warmed tests together in four additional alternating pairs on the ordinary bundles, with no monitor override. This is separate from the unmodified registered benchmark and the original 30-case series. Each result uses the actual editor, five warm-ups and 60 sequential inputs. It waits for the matching completed serial, GPU fence and a visible animation frame. First attempts only:

| Control     | Measure | Before runs                 | After runs                  | Before | After |     Δ |    Δ % |
| ----------- | ------- | --------------------------- | --------------------------- | -----: | ----: | ----: | -----: |
| exposure    | p50     | 42.55 / 49.75 / 50.1 / 42.4 | 42.15 / 48.45 / 50.1 / 42.1 |  46.15 |  45.3 | -0.85 | -1.84% |
| exposure    | p95     | 50.3 / 50.3 / 50.5 / 50.2   | 50.2 / 50.7 / 50.5 / 50.2   |   50.3 | 50.35 |  0.05 |   0.1% |
| temperature | p50     | 49.35 / 42.2 / 42.1 / 43.4  | 50 / 50 / 50 / 42.25        |   42.8 |    50 |   7.2 | 16.82% |
| temperature | p95     | 51 / 50.3 / 50.3 / 50.3     | 50.8 / 50.2 / 50.3 / 50.2   |   50.3 | 50.25 | -0.05 |  -0.1% |

Per run in execution order, isolated retries of failing controls (ms, p95). A dash would mean no retry was needed. Original gate: ≤33 ms.

| Run | Exposure | Temperature |
| --- | -------: | ----------: |
| b1  |     50.2 |        50.4 |
| a1  |     50.4 |        50.4 |
| a2  |     50.3 |        50.2 |
| b2  |       51 |        50.1 |
| b3  |     50.2 |        50.4 |
| a3  |     50.3 |        50.2 |
| a4  |     50.3 |        50.2 |
| b4  |     50.4 |        50.3 |

All 16 warmed cases and their 16 isolated retries still failed the 33 ms limit. The earlier **p95 difference did not persist**: the untouched control also measured about 50 ms when interleaved with the candidate. The original measurements remain in the registered table above. Temperature p50 was 7.2 ms slower by the median of these four runs; two of the four pairs account for most of that shift. The visible-frame clock includes presentation cadence. These observations do not identify a cause or demonstrate that warmed adjustment is fast enough.

## Exact build and test identities

| Checkout       | Commit                                     | `src`                                      | `tests`                                    | `scripts`                                  |
| -------------- | ------------------------------------------ | ------------------------------------------ | ------------------------------------------ | ------------------------------------------ |
| before         | `974435642331dadda847531953bb14487a17c03e` | `0445d0ff249ce6f653e590947839c45198395f92` | `eb279506c6ada02db4209911108aa3b4bc29d745` | `7a49202e35c4b5501dfff277a81228a94937e7c5` |
| control        | `533765acf7f3613eb7f0684a094224d03b2ca53e` | `0445d0ff249ce6f653e590947839c45198395f92` | `5cf94f58ce01fe8cdcc75dcb925bb11ad31dd874` | `7a49202e35c4b5501dfff277a81228a94937e7c5` |
| pilot          | `39294ed4ee5fea7785760b30bd0ed20ccb34d2ea` | `383680ef8930837ab3337c084cf7f3475b70a7f4` | `07dc1ba1f23d5a0a13d5bdccb601ca593ff7c9ba` | `de4163e8b8de81e15daf66d5b0ae3ecff3462faa` |
| firstFactorial | `212bc830e3342207c3442db9a3eae856da6956df` | `31c8a5f45cb60540619c36f81fb6f134570822be` | `c2d5ad4c9c65042b117928340ffbc60fb048e58f` | `de4163e8b8de81e15daf66d5b0ae3ecff3462faa` |
| firstSeries    | `cc0b4ccf1ac95f7f1f211155c64a633fbdbbd1e8` | `31c8a5f45cb60540619c36f81fb6f134570822be` | `9e3d6be2b71c090c1da28f7f8a1a015df023f114` | `de4163e8b8de81e15daf66d5b0ae3ecff3462faa` |
| maskTrial      | `aace29a2a5007a14ab80f5bfb8159b3ae14b0155` | `b5255653ba9d6da125ff4924bfe6c1a425f29768` | `9e3d6be2b71c090c1da28f7f8a1a015df023f114` | `de4163e8b8de81e15daf66d5b0ae3ecff3462faa` |
| after          | `2a61e9d3236d20e38512de471a88f4ed7e52f3ca` | `c0c3a593f42f2dae8e9ed46bbaa514eab5c77377` | `9e3d6be2b71c090c1da28f7f8a1a015df023f114` | `de4163e8b8de81e15daf66d5b0ae3ecff3462faa` |

`before` used original source and tests. `control` is the detached test-only checkout. `pilot` exposed the redundant cached offer. `firstFactorial` includes its fix; `firstSeries` differs only in the preload inventory test. The mask trials changed just the source LRU touch and warm-up policy. The final factorial and all four reported pairs use the actual `after` production build and the same 27-file common harness. The subsequent report commit is not part of the measured source or tests. Final order: **B05 → A05, A06 → B06, B07 → A07, A08 → B08**. One earlier commissioning run on `680cf1b` is excluded because the expanded harness was subsequently corrected; that run also passed 29/30, missed the HDR gate and refused all eight cache probes.

Git trees for both arms: `assets/tests/images` `57ff8ddd2c085f84dbdbb332716cda185bd3fdf8`, `tests/fixtures` `22c3e28f11a4fda748d2743a462a2a089eaaadf0`. The following are SHA-256 values of the ordered `shasum` manifests, except for individual JSON digests. The [archived Round 6 JSON](edited-preview-reuse.md#benchmark-archive) lists paths and hashes for the input set and ordinary bundles.

| Identity             | SHA-256                                                            |
| -------------------- | ------------------------------------------------------------------ |
| Before 17            | `c402635d7c6f7d918dd3b9dc4b0f1681f68ccf2b7768fb843fe6f8c408cfade2` |
| Corrected 17         | `e2338171170a5a39dc7b1ac3e7b1043426b156ef3f09b9db2c5133f36344ac44` |
| Corrected 27         | `981e8c07899d3762bc57e46c2de2878f158d16e454790f8d718c83a079599107` |
| Locked inputs        | `56b6398cd3e73484086c52795500edf9889f480a91300f772f3f4358cfffcb09` |
| Ordinary Before      | `fa175974b5a7e23bf9a3d21ab881529b91d4dcd847ef24eba25c8323bc7100b7` |
| Initial comparison   | `6514fe9b070de16af3f6a105b220391e7245ccaad9df8740053a09babfab2312` |
| Mask-only pilot      | `ce0da6348e72e0eadc668e536b9359b68d0e61f028bb07d88c3bd7546a52c240` |
| Ordinary After       | `f6f17f23cc5dfdd46f56c1296ac6700502a7c22839a5832bc76f2e66cc3ef04c` |
| Before timestamps    | `c1972293886b03123b11d0c178704ed1966aea9d232862f9a27da7e5a733eeba` |
| Initial timestamps   | `b4a5b429236c9829a3619c4d6fc69a5b642258d53e3846ed3413a9d696e9ac22` |
| After timestamps     | `df5327edb31910b493860a208f18d8e114d116c2d83e989fee0981224181187b` |
| Control preview JSON | `3cc1c027b046bc11458615b28095d9670177c583608d8cd116a46c565353d3f2` |

## Method and reproduction

I measured only the unlocked physical Apple Silicon desktop: Mac16,8, M4 Pro, 24 GiB unified memory, hardware Metal 4, built-in 3024 × 1964 Retina XDR, no external display, macOS 27.2.1 (26B131), AC, power mode 0. I checked the on-console user, lock state and AC between launches. Foreground benchmarks used one worker, isolated profiles, no tracing, the same committed inputs and cache budgets. The heavy editing driver uses a 1440 × 900 content area at DPR 2. A completed GPU fence and visible canvas are **visibility proxies**, not optical measurements. `IRODORI_COMPARE_MONITOR=1` requests the physical monitor's profile. An unset comparison flag uses the ordinary test profile (forced sRGB), not a different physical monitor. Simulated profile, DPR and device-loss checks are labeled separately. Nothing here establishes Linux, AMD, Bazzite or other Mac performance.

Node 24.8.0, npm 11.19.1, TypeScript 5.9.3, Electron 44.12.1, Playwright 1.66.0-alpha-2026-11-18, bundled Node 24.23.0, WebGPU 0.6.2. No dependency, precision, ACES, mask-order, resolution, resource-budget, tolerance or performance-limit changes. The fitted display is a reduced working preview, not a new working asset or the source of a full-resolution render.

### Clean builds and manifests

Use independent clean checkouts and Bash on the same display. First run the registered protocol and the direct suite on the original PR head with its original tests. Save the original preview benchmark JSON and verify its SHA-256. Only then change the control's tests, keeping its built application, helper and source unchanged. The control's test-only commit is a local detached reconstruction, not another PR. To reproduce it from the published history, start at `680cf1bd61516bb815951946d341ea2ae6946bdf` (same production tree as Before) and apply only the tests in `a45be68a7c60e3137115ac4107ee5b52c87ff1ad`. Alternatively restore the 27 named test files from the measured After commit onto the original source. Leave implementation-specific service and renderer tests on their matching sources.

```bash
set -eu
export TMPDIR="$(realpath "$TMPDIR")"
unset VITE_IRODORI_HDR_GPU_TIMINGS IRODORI_COMPARE_MONITOR IRODORI_PREVIEW_BASELINE IRODORI_TEST_UI_MODE IRODORI_FIT_VARIANT
npm ci --include=optional
npm run setup:electron
npm run build:cpu-native
(cd vendor/ultrahdr/native/darwin-arm64 && shasum -a 256 -c SHA256SUMS)
npm run build
shasum -a 256 out/renderer/assets/index-*.js out/main/index.js out/main/preview-worker.js \
  out/main/export-worker.js out/preload/index.* vendor/ultrahdr/native/darwin-arm64/SHA256SUMS \
  vendor/native-cpu-render/darwin-arm64/irodori-cpu-render package-lock.json > "$TMPDIR/build.sha"
shasum -a 256 tests/{electron.fixture,photo-feedback.helpers,masked-controls.helpers,masked-exposure.helpers,masked-navigation-native.helpers,masked-navigation-native.spec,masked-preview-confirmation-ui.spec,rapid-raw.helpers,raw-timeline.helpers,editor-mcp-raw.spec,hdr-slider-benchmark.spec,hdr-paint.helpers,adjustment-benchmark.spec,retouch-composite-gpu.spec}.ts > "$TMPDIR/harness.sha"
shasum -a 256 tests/{fit-paint,early-edit}.helpers.ts tests/export-benchmark.spec.ts >> "$TMPDIR/harness.sha"
shasum -a 256 "$TMPDIR/build.sha" "$TMPDIR/harness.sha"
# Expanded manifest on the corrected checkouts only
shasum -a 256 tests/provisional-raw.helpers.ts tests/{hdr-navigation-snapshot,preview-process-lifecycle,mask-edge-gpu,raw-half-recovery-ui,hdr-render-cache-gpu,interactive-preview-gpu,display-rendering-reference,depth-blur-sources,full-previews}.spec.ts >> "$TMPDIR/harness.sha"
shasum -a 256 "$TMPDIR/harness.sha"
```

### Registered verification

Use the [Round 5 registered commands](https://github.com/VaclavKlima/Irodori/blob/974435642331dadda847531953bb14487a17c03e/docs/features/edited-preview-round-5.md#L386) through the five functional target groups (inclusive); the historical one-off rechecks are not new groups. Unset the monitor flag, GPU timings and variant. Use `npm run check` for fast Node coverage. Only the candidate `npm run benchmark:preview -- --foreground` uses `IRODORI_PREVIEW_BASELINE`, set to the absolute path of the byte-verified Before `benchmark.json`, not to an older branch's file. Confirm `baseline.json` in the candidate invocation has the same digest. Read each invocation's `summary.md` first; use the corresponding isolated rerun from its details on failure, then run blocked targets in a new selection. The registered navigation selection also includes the new foreground scenarios on After. It is not a matched speed comparison.

Additional candidate targets and the identical failure check on Before:

```bash
verify hdr-assets prepared-mask-hdr-gpu prepared-mask-consumer-gpu prepared-mask-stack
verify prepared-mask-consumer-gpu prepared-mask-hdr-gpu
verify workspace
IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0 \
  IRODORI_VERIFICATION_DIR="$PWD/artifacts/verification/playwright-r6-extra-inherited" \
  npx playwright test --project=service --workers=1 tests/hdr-assets.spec.ts \
  --grep 'ACES regenerates retired|color-managed display-referred rasters bypass|current composite masters keep' --reporter=list,json
IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0 \
  IRODORI_VERIFICATION_DIR="$PWD/artifacts/verification/playwright-r6-extra-bridge" \
  npx playwright test --project=electron --workers=1 tests/workspace.spec.ts \
  --grep 'starts the built desktop application with its isolated preload bridge' --reporter=list,json
```

### Direct pairs

Each label starts fresh. Use one unique `tag` per invocation; do not overwrite a failure. The 30 comparable cases comprise 19 core, two rapid browsing, three early adjustments, one HDR slider benchmark, two HDR exports and three transition/Depth controls. `adjust` retains the historical feedback-conditioned release, so `quick` and `cached` are independent tests. Use the same `--grep` and project on both sides. Export timings and full-file hashes come from the two benchmark JSON files under the unique output directory. Do not mix the separate `--foreground` registered benchmarks into these pairs.

```bash
unset IRODORI_COMPARE_MONITOR IRODORI_PREVIEW_BASELINE IRODORI_PREVIEW_BENCHMARK IRODORI_FIT_VARIANT VITE_IRODORI_HDR_GPU_TIMINGS
export IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0
spec=tests/masked-preview-confirmation-ui.spec.ts
raw=("$spec" tests/masked-navigation-native.spec.ts tests/editor-mcp-raw.spec.ts)
core='masked Exposure [ABCD]|local controls at warm|local Texture amount|ordered local controls|24 MP raster Fit|live Depth Blur|eight masks: physical monitor|six edited RAWs reuse Fit|cold Fit (shows|includes)|single-stage RAW|ten seconds of frozen RAW|trusted RAW white balance'
run() {
  local dir="$PWD/artifacts/verification/playwright-r6-${label:?unique label}-$1"
  local project=$2 pattern=$3
  shift 3
  test ! -e "$dir" && test ! -e "$dir.json" || return 1
  IRODORI_VERIFICATION_DIR="$dir" PLAYWRIGHT_JSON_OUTPUT_NAME="$dir.json" \
    npx playwright test --project="$project" --workers=1 "$@" --grep "$pattern" --reporter=list,json
}
export IRODORI_COMPARE_MONITOR=1
run core raw-gpu "$core" "${raw[@]}"
run browsing raw-gpu 'rapid edited RAW|automatic edited RAW' "$spec"
run adjust raw-gpu 'early RAW adjustment on an eight-mask Fit: (held|ordinary|temperature)' "$spec"
unset IRODORI_COMPARE_MONITOR
IRODORI_PREVIEW_BENCHMARK=1 run burst benchmark 'all eight HDR sliders' tests/hdr-slider-benchmark.spec.ts
IRODORI_PREVIEW_BENCHMARK=1 run export benchmark 'quality 100 original-size HDR export|quality 100 warm working-source' tests/export-benchmark.spec.ts
run blocked raw-gpu 'profile transition replaces|both projection and native held|three new RAW blur' "$spec"
# Separate, corrected observers only
export IRODORI_COMPARE_MONITOR=1
run quick raw-gpu 'provisional RAW cold Exposure (click|50ms|100ms|250ms) (cancel|release)' "$spec"
run slow raw-gpu 'provisional RAW cold Exposure 3000ms release' "$spec"
run yield raw-gpu 'saved Fit foreground selection' "$spec"
run cached raw-gpu 'provisional RAW (automatic|disk|gpu|late)|provisional RAW cold WB' "$spec"
# Separate warmed follow-up only, in the same BA / AB / BA / AB order, using new labels
unset IRODORI_COMPARE_MONITOR
IRODORI_PREVIEW_BENCHMARK=1 run warmed benchmark 'benchmarks warmed RAW (exposure|temperature) gestures' tests/adjustment-benchmark.spec.ts
# Cache-miss follow-up: repeat the same test and its two predecessors, BA / AB / BA
run restore raw-gpu 'a provisional opposite eye|a retired Fit fence|a warm exact edited HDR frame' tests/hdr-presentation-cache-ui.spec.ts
```

These are individual commands: when a gate fails, retain that run, isolate its failed title under a new label using `(?: @\S+)*$` after the escaped test title, and resume the next command. Use the published `scripts/benchmark-fit-report.mjs` with Node 24 on the direct `*.json` Playwright reports, one argument per file. Each line is a sanitized record. `inputs` are `[value, input ms, paint ms or null, serial or null]`. Unavailable display times do not earn zero latency. In the worker experiment the same `slow` command uses `IRODORI_FIT_VARIANT` set to `neither`, `reuse`, `memory`, `both` or `lazy`, changing only the transport and GPU lifetime on the same production bundles under foreground test mode. Use the orders above with an independent label for every variant. Unset the variant for whole-build comparisons.

### Extra controls, recovery and hardware timestamps

```bash
export IRODORI_COMPARE_MONITOR=1
run cancel raw-gpu 'early RAW adjustment on an eight-mask Fit: cancel' "$spec"
unset IRODORI_COMPARE_MONITOR
run red raw-gpu 'pending RAW Fit follows|missing generated Depth|constrained native Texture' "$spec"
run hdr raw-gpu 'six edited RAWs reuse Fit' "$spec"
run sdr raw-gpu 'cold Fit shows' "$spec"
run stable raw-gpu 'cold Fit shows' "$spec"
run recovery electron 'late simulated Retina|strict RAW Retry GPU' tests/raw-half-recovery-ui.spec.ts
run retouch raw-gpu 'Depth reuses the authenticated' tests/retouch-composite-gpu.spec.ts
VITE_IRODORI_HDR_GPU_TIMINGS=1 npm run build
IRODORI_COMPARE_MONITOR=1 run stamps raw-gpu 'masked Exposure D|cold Fit shows' "${raw[@]}"
npm run build
shasum -a 256 -c "$TMPDIR/build.sha"
# New regressions only, on ordinary matching sources
IRODORI_COMPARE_MONITOR=1 run races raw-gpu 'provisional RAW cold Exposure click (ack-first|paint-first|switch|resize|external|device-loss)' "$spec"
IRODORI_COMPARE_MONITOR=1 run inactive raw-gpu 'provisional RAW inactive mask Exposure' "$spec"
```

The six-RAW predecessor selects its own monitor override. Launch forced SDR immediately afterward and again standalone. The simulated transition test changes the requested compositor configuration inside the isolated app. The original `capturePage` byte comparison covers the centered 300 × 184 CSS px, after two animation frames. It is independent of the exact native file hashes. The new gesture diagnostic copies a centered 600 × 368 RGBA16F region from the normal recovery buffer before unmap, using the padded row pitch, and hashes the three settled graph paths separately. Neither is a measurement of the panel.

## Detailed paired results

All times are ms unless stated. B = Before, A = After. Within each cell, pair 05 / 06 / 07 / 08. The summary columns are medians of available run-level readings, rounded to hundredths before comparison. Δ = After − Before. Relative change uses Before as denominator; a dash is unavailable or has no nonzero baseline. Differences are omitted if either series has missing runs. Do not sum nested timings. Percentiles are the observer’s or nearest rank, not confidence intervals. The median of run p95s is not a pooled p95. Counts are per run. Retries are never substituted.

<details>
<summary>Early editing on the cold RAW</summary>

The original driver waits for the final paint before release. It is not a click. `first` is the confirmed Fit, `accepted` the first trusted change, `visible` the first matching edit, `firstDelay` the time between the latter two; `release` and `native` are selection-relative. `gap` includes the boundaries. `p50` and `p95` condition on matches, not all inputs.

| Case             | Metric      | Before runs                       | After runs                        |  Before |   After |       Δ |     Δ % |
| ---------------- | ----------- | --------------------------------- | --------------------------------- | ------: | ------: | ------: | ------: |
| edit-held        | first       | 713.4 / 701.2 / 709.3 / 696.3     | 735.3 / 734.3 / 734.9 / 742.2     |  705.25 |   735.1 |   29.85 |   4.23% |
| edit-held        | disabled    | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |       0 |       — |
| edit-held        | accepted    | 731.3 / 719.1 / 726.3 / 722.7     | 751.6 / 760.3 / 752.5 / 761.6     |   724.5 |   756.4 |    31.9 |    4.4% |
| edit-held        | visible     | 1113.1 / 1084.1 / 1100.8 / 1121   | 1018.6 / 1009 / 1076 / 1058.5     | 1106.95 | 1038.55 |   -68.4 |  -6.18% |
| edit-held        | firstDelay  | 381.8 / 365 / 374.5 / 398.3       | 267 / 248.7 / 323.5 / 296.9       |  378.15 |  281.95 |   -96.2 | -25.44% |
| edit-held        | inputs      | 4 / 4 / 4 / 4                     | 4 / 4 / 4 / 4                     |       4 |       4 |       0 |      0% |
| edit-held        | paints      | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-held        | unmatched   | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-held        | live        | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-held        | timeout     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |       0 |       — |
| edit-held        | p50         | 494.6 / 470.1 / 495.65 / 516.1    | 333.8 / 320.35 / 386.6 / 357.45   |  495.13 |  345.63 |  -149.5 | -30.19% |
| edit-held        | p95         | 607.4 / 575.2 / 616.8 / 633.9     | 400.6 / 392 / 449.7 / 418         |   612.1 |   409.3 |  -202.8 | -33.13% |
| edit-held        | release     | 1381.2 / 1335.4 / 1375.2 / 1397   | 1184.4 / 1185 / 1243.9 / 1217.9   |  1378.2 | 1201.45 | -176.75 | -12.82% |
| edit-held        | postRelease | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |       0 |       — |
| edit-held        | gap         | 381.8 / 365 / 374.5 / 398.3       | 267 / 248.7 / 323.5 / 296.9       |  378.15 |  281.95 |   -96.2 | -25.44% |
| edit-held        | native      | 8535.3 / 8337.4 / 8543.4 / 8471.9 | 8399 / 8556.8 / 8109.8 / 8245.7   |  8503.6 | 8322.35 | -181.25 |  -2.13% |
| edit-held        | requests    | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-held        | refine      | 7154.1 / 7002 / 7168.2 / 7074.9   | 7214.6 / 7371.8 / 6865.9 / 7027.8 |  7114.5 |  7121.2 |     6.7 |   0.09% |
| edit-ordinary    | first       | 727.1 / 704.6 / 705.2 / 705.7     | 737.4 / 747.9 / 756.9 / 737.4     |  705.45 |  742.65 |    37.2 |   5.27% |
| edit-ordinary    | disabled    | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |       0 |       — |
| edit-ordinary    | accepted    | 744.8 / 722.2 / 723 / 732.5       | 755.2 / 765.7 / 774 / 756.1       |  727.75 |   760.9 |   33.15 |   4.56% |
| edit-ordinary    | visible     | 1143.4 / 1096 / 1104.8 / 1114.5   | 1045.5 / 947.3 / 1081.4 / 1079.4  | 1109.65 | 1062.45 |   -47.2 |  -4.25% |
| edit-ordinary    | firstDelay  | 398.6 / 373.8 / 381.8 / 382       | 290.3 / 181.6 / 307.4 / 323.3     |   381.9 |  298.85 |  -83.05 | -21.75% |
| edit-ordinary    | inputs      | 4 / 4 / 4 / 4                     | 4 / 4 / 4 / 4                     |       4 |       4 |       0 |      0% |
| edit-ordinary    | paints      | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-ordinary    | unmatched   | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-ordinary    | live        | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-ordinary    | timeout     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |       0 |       — |
| edit-ordinary    | p50         | 515.9 / 491.35 / 490.8 / 495.25   | 353.6 / 232.65 / 370.45 / 382.6   |   493.3 |  362.02 | -131.28 | -26.61% |
| edit-ordinary    | p95         | 633.2 / 608.9 / 599.8 / 608.5     | 416.9 / 283.7 / 433.5 / 441.9     |   608.7 |   425.2 |  -183.5 | -30.15% |
| edit-ordinary    | release     | 1419.4 / 1371.5 / 1363 / 1373.4   | 1204.6 / 1081.6 / 1248.1 / 1238.7 | 1372.45 | 1221.65 |  -150.8 | -10.99% |
| edit-ordinary    | postRelease | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |       0 |       — |
| edit-ordinary    | gap         | 398.6 / 373.8 / 381.8 / 382       | 290.3 / 181.6 / 307.4 / 323.3     |   381.9 |  298.85 |  -83.05 | -21.75% |
| edit-ordinary    | native      | 8731.5 / 8345.4 / 8386.3 / 8452.4 | 8358.9 / 7941.6 / 8460.6 / 8285.6 | 8419.35 | 8322.25 |   -97.1 |  -1.15% |
| edit-ordinary    | requests    | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-ordinary    | refine      | 7312.1 / 6973.9 / 7023.3 / 7079   | 7154.3 / 6860 / 7212.5 / 7046.9   | 7051.15 |  7100.6 |   49.45 |    0.7% |
| edit-temperature | first       | 888.7 / 882 / 864.8 / 867.5       | 906.7 / 890 / 906.7 / 943.2       |  874.75 |   906.7 |   31.95 |   3.65% |
| edit-temperature | disabled    | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |       0 |       — |
| edit-temperature | accepted    | 906.2 / 899.2 / 880.2 / 884.5     | 924.3 / 907.6 / 924.2 / 960.5     |  891.85 |  924.25 |    32.4 |   3.63% |
| edit-temperature | visible     | 1240.3 / 1223.2 / 1206.1 / 1216.8 | 1181.3 / 1149.2 / 1166.3 / 1059.8 |    1220 | 1157.75 |  -62.25 |   -5.1% |
| edit-temperature | firstDelay  | 334.1 / 324 / 325.9 / 332.3       | 257 / 241.6 / 242.1 / 99.3        |   329.1 |  241.85 |  -87.25 | -26.51% |
| edit-temperature | inputs      | 4 / 4 / 4 / 4                     | 4 / 4 / 4 / 4                     |       4 |       4 |       0 |      0% |
| edit-temperature | paints      | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-temperature | unmatched   | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-temperature | live        | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-temperature | timeout     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |       0 |       — |
| edit-temperature | p50         | 421.45 / 424.9 / 413.8 / 432.85   | 286.8 / 278.85 / 283.65 / 191.3   |  423.17 |  281.25 | -141.92 | -33.54% |
| edit-temperature | p95         | 508.8 / 525.8 / 501.7 / 533.4     | 316.6 / 316.1 / 325.2 / 283.3     |   517.3 |  316.35 | -200.95 | -38.85% |
| edit-temperature | release     | 1454.1 / 1456.4 / 1415.2 / 1459.6 | 1282.2 / 1265.5 / 1291.4 / 1277   | 1455.25 |  1279.6 | -175.65 | -12.07% |
| edit-temperature | postRelease | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |       0 |       — |
| edit-temperature | gap         | 334.1 / 324 / 325.9 / 332.3       | 257 / 241.6 / 242.1 / 207.8       |   329.1 |  241.85 |  -87.25 | -26.51% |
| edit-temperature | native      | 5944.5 / 5971.4 / 6013.1 / 5929.7 | 6105.5 / 5936.5 / 5739.2 / 5779.3 | 5957.95 |  5857.9 | -100.05 |  -1.68% |
| edit-temperature | requests    | 2 / 2 / 2 / 2                     | 2 / 2 / 2 / 2                     |       2 |       2 |       0 |      0% |
| edit-temperature | refine      | 4490.4 / 4515 / 4597.9 / 4470.1   | 4823.3 / 4671 / 4447.8 / 4502.3   |  4502.7 | 4586.65 |   83.95 |   1.86% |

</details>

<details>
<summary>Fixed-duration and cached preview controls</summary>

First confirmed view, live offer and enabled control are distinct. An input seen before pointer-up earns one live response. `matched` counts original draft replies; a replacement for the committed revision can provide final feedback but cannot add a live match. `final` is the first matching final draft or replacement. `postRelease` is zero if already visible. `blank` and `rollback` count sampled frames. `file` and `disk` refer to the transient handoff, not permanent storage. The instrumented six-step trace is separate from ordinary early drags.

| Case                           | Metric      | Before runs                                   | After runs                                    |    Before |     After |         Δ |      Δ % |
| ------------------------------ | ----------- | --------------------------------------------- | --------------------------------------------- | --------: | --------: | --------: | -------: |
| probe-cold-EV-click-release    | first       | 701.4 / 709.3 / 722.2 / 700.9                 | 732.8 / 747.9 / 734.3 / 741.4                 |    705.35 |    737.85 |      32.5 |    4.61% |
| probe-cold-EV-click-release    | ready       | 701.4 / 709.3 / 722.2 / 700.9                 | 732.8 / 747.9 / 734.3 / 741.4                 |    705.35 |    737.85 |      32.5 |    4.61% |
| probe-cold-EV-click-release    | offer       | 669.4 / 680.6 / 686 / 669.5                   | 697 / 716.9 / 702.1 / 711.9                   |    675.05 |       707 |     31.95 |    4.73% |
| probe-cold-EV-click-release    | accepted    | 733.2 / 741.5 / 754.5 / 732.8                 | 763.7 / 771.4 / 758.1 / 771.9                 |    737.35 |    767.55 |      30.2 |     4.1% |
| probe-cold-EV-click-release    | visible     | 1534.7 / 1551.2 / 2129.9 / 2117.5             | 1037.1 / 1042.8 / 1044.5 / 1076.5             |   1834.35 |   1043.65 |    -790.7 |  -43.11% |
| probe-cold-EV-click-release    | delay       | 801.5 / 809.7 / 1375.4 / 1384.7               | 273.4 / 271.4 / 286.4 / 304.6                 |   1092.55 |     279.9 |   -812.65 |  -74.38% |
| probe-cold-EV-click-release    | refused     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-click-release    | events      | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-EV-click-release    | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-click-release    | unmatched   | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-cold-EV-click-release    | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-click-release    | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-click-release    | duration    | 4 / 4.3 / 4.5 / 4.9                           | 4.7 / 4 / 4.8 / 5.1                           |       4.4 |      4.75 |      0.35 |    7.95% |
| probe-cold-EV-click-release    | rate        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-click-release    | gap         | 3.8 / 4.1 / 4.4 / 4.6                         | 4.5 / 3.9 / 4.5 / 5                           |      4.25 |       4.5 |      0.25 |    5.88% |
| probe-cold-EV-click-release    | p50         | — / — / — / —                                 | 273.4 / 271.4 / 286.4 / 304.6                 |         — |     279.9 |         — |        — |
| probe-cold-EV-click-release    | p95         | — / — / — / —                                 | 273.4 / 271.4 / 286.4 / 304.6                 |         — |     279.9 |         — |        — |
| probe-cold-EV-click-release    | up          | 737 / 745.6 / 758.9 / 737.4                   | 768.2 / 775.3 / 762.6 / 776.9                 |     741.5 |    771.75 |     30.25 |    4.08% |
| probe-cold-EV-click-release    | final       | 1534.7 / 1551.2 / 2129.9 / 2117.5             | 1037.1 / 1042.8 / 1044.5 / 1076.5             |   1834.35 |   1043.65 |    -790.7 |  -43.11% |
| probe-cold-EV-click-release    | postRelease | 797.7 / 805.6 / 1371 / 1380.1                 | 268.9 / 267.5 / 281.9 / 299.6                 |    1088.3 |     275.4 |    -812.9 |  -74.69% |
| probe-cold-EV-click-release    | native      | 8118.7 / 8582.9 / 8585.4 / 8481.2             | 8091.6 / 8222 / 7930.1 / 8340.7               |   8532.05 |    8156.8 |   -375.25 |    -4.4% |
| probe-cold-EV-click-release    | refine      | 7381.7 / 7837.3 / 7826.5 / 7743.8             | 7323.4 / 7446.7 / 7167.5 / 7563.8             |   7785.15 |   7385.05 |    -400.1 |   -5.14% |
| probe-cold-EV-click-release    | replacement | 1534.7 / 1551.2 / 2129.9 / 2117.5             | 1624.5 / 1613.9 / 1609.3 / 1641.1             |   1834.35 |    1619.2 |   -215.15 |  -11.73% |
| probe-cold-EV-click-release    | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-click-release    | rollback    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-click-release    | blank       | 93 / 94 / 162 / 163                           | 0 / 0 / 0 / 0                                 |       128 |         0 |      -128 |    -100% |
| probe-cold-EV-click-release    | requests    | 2 / 2 / 2 / 2                                 | 2 / 2 / 2 / 2                                 |         2 |         2 |         0 |       0% |
| probe-cold-EV-click-release    | writes      | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-EV-click-release    | peakMiB     | 1499.41 / 1509.75 / 1676.73 / 1567.03         | 1553.38 / 1526.89 / 1562.8 / 1567.89          |   1538.39 |   1558.09 |      19.7 |    1.28% |
| probe-cold-EV-click-release    | jobs        | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-click-release    | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-click-release    | ipc         | 14.97 / 13.94 / 12.44 / 14.46                 | 247.2 / 246.93 / 257.63 / 279.17              |      14.2 |    252.41 |    238.21 | 1677.54% |
| probe-cold-EV-click-release    | child       | — / — / — / —                                 | 239.44 / 239.07 / 249.67 / 271.45             |         — |    244.56 |         — |        — |
| probe-cold-EV-click-release    | upload      | 1.8 / 1.9 / 1.9 / 1.8                         | 1.2 / 0.75 / 0.9 / 0.75                       |      1.85 |      0.82 |     -1.03 |  -55.68% |
| probe-cold-EV-click-release    | bytes       | 0 / 0 / 0 / 0                                 | 19493696 / 19493696 / 19493696 / 19493696     |         0 |  19493696 |  19493696 |        — |
| probe-cold-EV-click-release    | memoryBytes | — / — / — / —                                 | 19493696 / 19493696 / 19493696 / 19493696     |         — |  19493696 |         — |        — |
| probe-cold-EV-click-release    | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-release       | first       | 701.1 / 705.1 / 702.1 / 730                   | 752.5 / 745.6 / 744.5 / 742.7                 |     703.6 |    745.05 |     41.45 |    5.89% |
| probe-cold-EV-50-release       | ready       | 701.1 / 705.1 / 702.1 / 730                   | 752.5 / 745.6 / 744.5 / 742.7                 |     703.6 |    745.05 |     41.45 |    5.89% |
| probe-cold-EV-50-release       | offer       | 666.5 / 674.5 / 672.7 / 696                   | 716.7 / 712.5 / 711.4 / 709.1                 |     673.6 |    711.95 |     38.35 |    5.69% |
| probe-cold-EV-50-release       | accepted    | 735.7 / 740.1 / 737 / 764.9                   | 779.2 / 780.4 / 777.9 / 777.3                 |    738.55 |    778.55 |        40 |    5.42% |
| probe-cold-EV-50-release       | visible     | 1601.1 / 1596.8 / 1627.2 / 1620               | 1145 / 1139.5 / 1146.4 / 1136.5               |   1610.55 |   1142.25 |    -468.3 |  -29.08% |
| probe-cold-EV-50-release       | delay       | 865.4 / 856.7 / 890.2 / 855.1                 | 365.8 / 359.1 / 368.5 / 359.2                 |    861.05 |     362.5 |   -498.55 |   -57.9% |
| probe-cold-EV-50-release       | refused     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-release       | events      | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |         0 |       0% |
| probe-cold-EV-50-release       | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-50-release       | unmatched   | 4 / 4 / 4 / 4                                 | 3 / 3 / 3 / 3                                 |         4 |         3 |        -1 |     -25% |
| probe-cold-EV-50-release       | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-release       | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-50-release       | duration    | 53.8 / 49.8 / 63.5 / 54.9                     | 56.1 / 55.4 / 50.6 / 63.3                     |     54.35 |     55.75 |       1.4 |    2.58% |
| probe-cold-EV-50-release       | rate        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-release       | gap         | 53.6 / 49.6 / 63.3 / 54.7                     | 55.8 / 55.2 / 50.3 / 63.1                     |     54.15 |      55.5 |      1.35 |    2.49% |
| probe-cold-EV-50-release       | p50         | — / — / — / —                                 | 316.3 / 310.2 / 326.9 / 302.1                 |         — |    313.25 |         — |        — |
| probe-cold-EV-50-release       | p95         | — / — / — / —                                 | 316.3 / 310.2 / 326.9 / 302.1                 |         — |    313.25 |         — |        — |
| probe-cold-EV-50-release       | up          | 789.3 / 789.7 / 800.3 / 819.6                 | 835 / 835.6 / 828.2 / 840.4                   |       795 |     835.3 |      40.3 |    5.07% |
| probe-cold-EV-50-release       | final       | 1601.1 / 1596.8 / 1627.2 / 1620               | 1145 / 1139.5 / 1146.4 / 1136.5               |   1610.55 |   1142.25 |    -468.3 |  -29.08% |
| probe-cold-EV-50-release       | postRelease | 811.8 / 807.1 / 826.9 / 800.4                 | 310 / 303.9 / 318.2 / 296.1                   |    809.45 |    306.95 |    -502.5 |  -62.08% |
| probe-cold-EV-50-release       | native      | 8540.3 / 8489.3 / 8186.8 / 8489.9             | 8064.2 / 8078.2 / 7970.3 / 8045.5             |    8489.6 |   8054.85 |   -434.75 |   -5.12% |
| probe-cold-EV-50-release       | refine      | 7751 / 7699.6 / 7386.5 / 7670.3               | 7229.2 / 7242.6 / 7142.1 / 7205.1             |   7684.95 |   7217.15 |    -467.8 |   -6.09% |
| probe-cold-EV-50-release       | replacement | 1601.1 / 1596.8 / 1627.2 / 1620               | 1695 / 1703.1 / 1718.7 / 1691.9               |   1610.55 |   1699.05 |      88.5 |     5.5% |
| probe-cold-EV-50-release       | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-release       | rollback    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-release       | blank       | 95 / 94 / 97 / 94                             | 0 / 0 / 0 / 0                                 |      94.5 |         0 |     -94.5 |    -100% |
| probe-cold-EV-50-release       | requests    | 2 / 2 / 2 / 2                                 | 2 / 2 / 2 / 2                                 |         2 |         2 |         0 |       0% |
| probe-cold-EV-50-release       | writes      | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-EV-50-release       | peakMiB     | 1582.48 / 1522.28 / 1585.09 / 1482.66         | 1663.5 / 1606.06 / 1695.25 / 1560.05          |   1552.38 |   1634.78 |      82.4 |    5.31% |
| probe-cold-EV-50-release       | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-cold-EV-50-release       | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-50-release       | ipc         | 66.05 / 63.02 / 78.85 / 67.12                 | 170.38 / 167.87 / 170.36 / 167.44             |     66.59 |    169.12 |    102.53 |  153.97% |
| probe-cold-EV-50-release       | child       | — / — / — / —                                 | 166.33 / 163.85 / 166.38 / 163.44             |         — |    165.09 |         — |        — |
| probe-cold-EV-50-release       | upload      | 2.1 / 1.9 / 1.8 / 1.8                         | 0.8 / 0.8 / 0.8 / 0.75                        |      1.85 |       0.8 |     -1.05 |  -56.76% |
| probe-cold-EV-50-release       | bytes       | 0 / 0 / 0 / 0                                 | 19493696 / 19493696 / 19493696 / 19493696     |         0 |  19493696 |  19493696 |        — |
| probe-cold-EV-50-release       | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-cold-EV-50-release       | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-100-release      | first       | 706 / 706.2 / 707 / 719.7                     | 747.3 / 733.8 / 753.8 / 736.5                 |     706.6 |     741.9 |      35.3 |       5% |
| probe-cold-EV-100-release      | ready       | 706 / 706.2 / 707 / 719.7                     | 747.3 / 733.8 / 753.8 / 736.5                 |     706.6 |     741.9 |      35.3 |       5% |
| probe-cold-EV-100-release      | offer       | 672.6 / 676.4 / 672.6 / 689.4                 | 716.3 / 706.1 / 724.1 / 707.7                 |     674.5 |       712 |      37.5 |    5.56% |
| probe-cold-EV-100-release      | accepted    | 732.4 / 741.1 / 740.9 / 754.3                 | 782.2 / 768.9 / 789.4 / 771.7                 |       741 |    776.95 |     35.95 |    4.85% |
| probe-cold-EV-100-release      | visible     | 1631 / 1656.4 / 1648.6 / 1685.1               | 1114.5 / 1134.3 / 1155.8 / 1139.1             |    1652.5 |    1136.7 |    -515.8 |  -31.21% |
| probe-cold-EV-100-release      | delay       | 898.6 / 915.3 / 907.7 / 930.8                 | 332.3 / 365.4 / 366.4 / 367.4                 |     911.5 |     365.9 |    -545.6 |  -59.86% |
| probe-cold-EV-100-release      | refused     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-100-release      | events      | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |         0 |       0% |
| probe-cold-EV-100-release      | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-100-release      | unmatched   | 4 / 4 / 4 / 4                                 | 3 / 3 / 3 / 3                                 |         4 |         3 |        -1 |     -25% |
| probe-cold-EV-100-release      | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-100-release      | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-100-release      | duration    | 101.3 / 100.8 / 100.1 / 101.8                 | 101.4 / 101.5 / 98.4 / 102                    |    101.05 |    101.45 |       0.4 |     0.4% |
| probe-cold-EV-100-release      | rate        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-100-release      | gap         | 101.1 / 100.6 / 99.9 / 101.7                  | 101.2 / 101.3 / 98.2 / 101.8                  |    100.85 |    101.25 |       0.4 |     0.4% |
| probe-cold-EV-100-release      | p50         | — / — / — / —                                 | 249.1 / 281.4 / 282.9 / 283.9                 |         — |    282.15 |         — |        — |
| probe-cold-EV-100-release      | p95         | — / — / — / —                                 | 249.1 / 281.4 / 282.9 / 283.9                 |         — |    282.15 |         — |        — |
| probe-cold-EV-100-release      | up          | 833.5 / 841.7 / 840.8 / 856                   | 883.4 / 870.2 / 887.6 / 873.5                 |    841.25 |    878.45 |      37.2 |    4.42% |
| probe-cold-EV-100-release      | final       | 1631 / 1656.4 / 1648.6 / 1685.1               | 1114.5 / 1134.3 / 1155.8 / 1139.1             |    1652.5 |    1136.7 |    -515.8 |  -31.21% |
| probe-cold-EV-100-release      | postRelease | 797.5 / 814.7 / 807.8 / 829.1                 | 231.1 / 264.1 / 268.2 / 265.6                 |    811.25 |    264.85 |    -546.4 |  -67.35% |
| probe-cold-EV-100-release      | native      | 8439.9 / 8217.2 / 8196.3 / 8900.8             | 8029.5 / 8118.7 / 8358 / 8088.1               |   8328.55 |    8103.4 |   -225.15 |    -2.7% |
| probe-cold-EV-100-release      | refine      | 7606.4 / 7375.5 / 7355.5 / 8044.8             | 7146.1 / 7248.5 / 7470.4 / 7214.6             |   7490.95 |   7231.55 |    -259.4 |   -3.46% |
| probe-cold-EV-100-release      | replacement | 1631 / 1656.4 / 1648.6 / 1685.1               | 1662.6 / 1691.3 / 1735.7 / 1694.6             |    1652.5 |   1692.95 |     40.45 |    2.45% |
| probe-cold-EV-100-release      | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-100-release      | rollback    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-100-release      | blank       | 93 / 95 / 94 / 97                             | 0 / 0 / 0 / 0                                 |      94.5 |         0 |     -94.5 |    -100% |
| probe-cold-EV-100-release      | requests    | 2 / 2 / 2 / 2                                 | 2 / 2 / 2 / 2                                 |         2 |         2 |         0 |       0% |
| probe-cold-EV-100-release      | writes      | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-EV-100-release      | peakMiB     | 1520.3 / 1524.16 / 1570.75 / 1547.69          | 1644.8 / 1554.09 / 1566.45 / 1567.84          |   1535.93 |   1567.14 |     31.21 |    2.03% |
| probe-cold-EV-100-release      | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-cold-EV-100-release      | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-100-release      | ipc         | 116.66 / 118.1 / 116.16 / 114.64              | 153.39 / 170.93 / 172.33 / 172.91             |    116.41 |    171.63 |     55.22 |   47.44% |
| probe-cold-EV-100-release      | child       | — / — / — / —                                 | 149.37 / 166.99 / 168.35 / 168.89             |         — |    167.67 |         — |        — |
| probe-cold-EV-100-release      | upload      | 2 / 1.8 / 1.9 / 1.9                           | 0.8 / 0.8 / 1 / 0.75                          |       1.9 |       0.8 |      -1.1 |  -57.89% |
| probe-cold-EV-100-release      | bytes       | 0 / 0 / 0 / 0                                 | 19493696 / 19493696 / 19493696 / 19493696     |         0 |  19493696 |  19493696 |        — |
| probe-cold-EV-100-release      | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-cold-EV-100-release      | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-250-release      | first       | 706.2 / 714.7 / 705.9 / 709.1                 | 738.9 / 742.5 / 750.5 / 781.4                 |    707.65 |     746.5 |     38.85 |    5.49% |
| probe-cold-EV-250-release      | ready       | 706.2 / 714.7 / 705.9 / 709.1                 | 738.9 / 742.5 / 750.5 / 781.4                 |    707.65 |     746.5 |     38.85 |    5.49% |
| probe-cold-EV-250-release      | offer       | 677.7 / 679.8 / 676.5 / 674.9                 | 703.6 / 713.5 / 716.3 / 745.2                 |     677.1 |     714.9 |      37.8 |    5.58% |
| probe-cold-EV-250-release      | accepted    | 742 / 749.6 / 740.8 / 744.1                   | 765.4 / 777.4 / 775.8 / 815.7                 |    743.05 |     776.6 |     33.55 |    4.52% |
| probe-cold-EV-250-release      | visible     | 1877.7 / 1910.6 / 1854.4 / 1817.5             | 1214.5 / 1237.5 / 1235.6 / 1242.6             |   1866.05 |   1236.55 |    -629.5 |  -33.73% |
| probe-cold-EV-250-release      | delay       | 1135.7 / 1161 / 1113.6 / 1073.4               | 449.1 / 460.1 / 459.8 / 426.9                 |   1124.65 |    454.45 |    -670.2 |  -59.59% |
| probe-cold-EV-250-release      | refused     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-250-release      | events      | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |         0 |       0% |
| probe-cold-EV-250-release      | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-250-release      | unmatched   | 4 / 4 / 4 / 4                                 | 3 / 3 / 3 / 3                                 |         4 |         3 |        -1 |     -25% |
| probe-cold-EV-250-release      | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-250-release      | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-250-release      | duration    | 251.6 / 249.8 / 250.5 / 251                   | 251.6 / 250.1 / 251.7 / 249.9                 |    250.75 |    250.85 |       0.1 |    0.04% |
| probe-cold-EV-250-release      | rate        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-250-release      | gap         | 251.5 / 249.6 / 250.3 / 250.9                 | 251.5 / 250 / 251.5 / 249.8                   |     250.6 |    250.75 |      0.15 |    0.06% |
| probe-cold-EV-250-release      | p50         | — / — / — / —                                 | 257.3 / 262.5 / 266.7 / 236.3                 |         — |     259.9 |         — |        — |
| probe-cold-EV-250-release      | p95         | — / — / — / —                                 | 257.3 / 262.5 / 266.7 / 236.3                 |         — |     259.9 |         — |        — |
| probe-cold-EV-250-release      | up          | 993.5 / 999.2 / 991.1 / 995                   | 1016.9 / 1027.4 / 1027.3 / 1065.5             |    994.25 |   1027.35 |      33.1 |    3.33% |
| probe-cold-EV-250-release      | final       | 1877.7 / 1910.6 / 1854.4 / 1817.5             | 1214.5 / 1237.5 / 1235.6 / 1242.6             |   1866.05 |   1236.55 |    -629.5 |  -33.73% |
| probe-cold-EV-250-release      | postRelease | 884.2 / 911.4 / 863.3 / 822.5                 | 197.6 / 210.1 / 208.3 / 177.1                 |    873.75 |    202.95 |    -670.8 |  -76.77% |
| probe-cold-EV-250-release      | native      | 7978.3 / 8065.6 / 8122.7 / 8665.5             | 8299.3 / 8242.9 / 8263.2 / 8495.6             |   8094.15 |   8281.25 |     187.1 |    2.31% |
| probe-cold-EV-250-release      | refine      | 6984.8 / 7066.4 / 7131.6 / 7670.5             | 7282.4 / 7215.5 / 7235.9 / 7430.1             |      7099 |   7259.15 |    160.15 |    2.26% |
| probe-cold-EV-250-release      | replacement | 1877.7 / 1910.6 / 1854.4 / 1817.5             | 2045.8 / 2134.3 / 2049.7 / 2088.1             |   1866.05 |    2068.9 |    202.85 |   10.87% |
| probe-cold-EV-250-release      | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-250-release      | rollback    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-250-release      | blank       | 104 / 107 / 101 / 96                          | 0 / 0 / 0 / 0                                 |     102.5 |         0 |    -102.5 |    -100% |
| probe-cold-EV-250-release      | requests    | 2 / 2 / 2 / 2                                 | 2 / 2 / 2 / 2                                 |         2 |         2 |         0 |       0% |
| probe-cold-EV-250-release      | writes      | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-EV-250-release      | peakMiB     | 1593.66 / 1580.89 / 1650.63 / 1502.48         | 1651.69 / 1581.89 / 1617.03 / 1524.19         |   1587.28 |   1599.46 |     12.18 |    0.77% |
| probe-cold-EV-250-release      | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-cold-EV-250-release      | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-EV-250-release      | ipc         | 309.77 / 319.01 / 289.94 / 268.08             | 212.52 / 220.05 / 218.32 / 202.29             |    299.86 |    215.42 |    -84.44 |  -28.16% |
| probe-cold-EV-250-release      | child       | — / — / — / —                                 | 208.44 / 215.98 / 214.19 / 194.81             |         — |    211.31 |         — |        — |
| probe-cold-EV-250-release      | upload      | 1.7 / 1.5 / 1.6 / 1.6                         | 1.2 / 1.5 / 1 / 1.15                          |       1.6 |      1.17 |     -0.43 |  -26.88% |
| probe-cold-EV-250-release      | bytes       | 0 / 0 / 0 / 0                                 | 19493696 / 19493696 / 19493696 / 19493696     |         0 |  19493696 |  19493696 |        — |
| probe-cold-EV-250-release      | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-cold-EV-250-release      | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | first       | 727.8 / 708.1 / 716.3 / 708.8                 | 739.5 / 738.1 / 738.8 / 744.5                 |    712.55 |    739.15 |      26.6 |    3.73% |
| probe-cold-EV-50-cancel        | ready       | 727.8 / 708.1 / 716.3 / 708.8                 | 739.5 / 738.1 / 738.8 / 744.5                 |    712.55 |    739.15 |      26.6 |    3.73% |
| probe-cold-EV-50-cancel        | offer       | 691.6 / 680.5 / 680.2 / 676.2                 | 703.6 / 707.9 / 702.7 / 712.5                 |    680.35 |    705.75 |      25.4 |    3.73% |
| probe-cold-EV-50-cancel        | accepted    | 756 / 743.2 / 751.2 / 742.4                   | 774.6 / 764.8 / 774.1 / 770.8                 |     747.2 |    772.45 |     25.25 |    3.38% |
| probe-cold-EV-50-cancel        | refused     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | events      | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |         0 |       0% |
| probe-cold-EV-50-cancel        | matched     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | unmatched   | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |         0 |       0% |
| probe-cold-EV-50-cancel        | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | drain       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | duration    | 59 / 54.1 / 55.7 / 61.2                       | 59.7 / 55.1 / 60 / 55                         |     57.35 |      57.4 |      0.05 |    0.09% |
| probe-cold-EV-50-cancel        | rate        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | gap         | 58.8 / 53.8 / 55.5 / 61                       | 59.5 / 55 / 59.7 / 54.8                       |     57.15 |     57.25 |       0.1 |    0.17% |
| probe-cold-EV-50-cancel        | up          | 814.8 / 797 / 806.7 / 803.4                   | 834.1 / 819.8 / 833.8 / 825.6                 |    805.05 |     829.7 |     24.65 |    3.06% |
| probe-cold-EV-50-cancel        | native      | 7369.6 / 7341 / 7199.4 / 7633.9               | 7352.5 / 7514.7 / 7607.9 / 7029.4             |    7355.3 |    7433.6 |      78.3 |    1.06% |
| probe-cold-EV-50-cancel        | refine      | 6554.8 / 6544 / 6392.7 / 6830.5               | 6518.4 / 6694.9 / 6774.1 / 6203.8             |    6549.4 |   6606.65 |     57.25 |    0.87% |
| probe-cold-EV-50-cancel        | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | rollback    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | blank       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | requests    | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-EV-50-cancel        | writes      | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-50-cancel        | peakMiB     | 1483.59 / 1623.77 / 1603.58 / 1574.11         | 1649.8 / 1526.5 / 1668.58 / 1475.56           |   1588.84 |   1588.15 |     -0.69 |   -0.04% |
| probe-cold-EV-50-cancel        | jobs        | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-EV-50-cancel        | valid       | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-EV-50-cancel        | ipc         | 370.8 / 351.36 / 349.35 / 285.08              | 258.27 / 236.43 / 267.97 / 280.45             |    350.36 |    263.12 |    -87.24 |   -24.9% |
| probe-cold-EV-50-cancel        | child       | 359.52 / 339.8 / 337.7 / 273.52               | 250.54 / 229.23 / 260.28 / 272.68             |    338.75 |    255.41 |    -83.34 |   -24.6% |
| probe-cold-EV-50-cancel        | bytes       | 19493696 / 19493696 / 19493696 / 19493696     | 19493696 / 19493696 / 19493696 / 19493696     |  19493696 |  19493696 |         0 |       0% |
| probe-cold-EV-50-cancel        | memoryBytes | 0 / 0 / 0 / 0                                 | 19493696 / 19493696 / 19493696 / 19493696     |         0 |  19493696 |  19493696 |        — |
| probe-cold-EV-50-cancel        | disk        | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-cold-EV-3000-release     | first       | 707.6 / 724.7 / 713.3 / 714.5                 | 756.4 / 765.7 / 740.4 / 748.4                 |     713.9 |     752.4 |      38.5 |    5.39% |
| probe-cold-EV-3000-release     | ready       | 707.6 / 724.7 / 713.3 / 714.5                 | 756.4 / 765.7 / 740.4 / 748.4                 |     713.9 |     752.4 |      38.5 |    5.39% |
| probe-cold-EV-3000-release     | offer       | 676.9 / 690.6 / 685.5 / 684.6                 | 726.4 / 729.8 / 712.6 / 718.7                 |    685.05 |    722.55 |      37.5 |    5.47% |
| probe-cold-EV-3000-release     | accepted    | 742.6 / 759.6 / 748.7 / 749.2                 | 791.9 / 800.4 / 775.9 / 783.3                 |    748.95 |     787.6 |     38.65 |    5.16% |
| probe-cold-EV-3000-release     | visible     | 1115.9 / 1124.6 / 1132.6 / 1131.3             | 1089.6 / 1101.3 / 1075.9 / 1083.6             |   1127.95 |    1086.6 |    -41.35 |   -3.67% |
| probe-cold-EV-3000-release     | delay       | 373.3 / 365 / 383.9 / 382.1                   | 297.7 / 300.9 / 300 / 300.3                   |     377.7 |    300.15 |    -77.55 |  -20.53% |
| probe-cold-EV-3000-release     | refused     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-3000-release     | events      | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |         0 |       0% |
| probe-cold-EV-3000-release     | matched     | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |         0 |       0% |
| probe-cold-EV-3000-release     | unmatched   | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-3000-release     | live        | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |         0 |       0% |
| probe-cold-EV-3000-release     | drain       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-3000-release     | duration    | 3000.4 / 3000.2 / 3002.1 / 2999.9             | 2999 / 2999.6 / 3001.8 / 3001.9               |    3000.3 |    3000.7 |       0.4 |    0.01% |
| probe-cold-EV-3000-release     | rate        | 2 / 2 / 2 / 2                                 | 2 / 2 / 2 / 2                                 |         2 |         2 |         0 |       0% |
| probe-cold-EV-3000-release     | gap         | 516.6 / 532.4 / 549.9 / 550                   | 681 / 507.4 / 525.2 / 505.9                   |    541.15 |     516.3 |    -24.85 |   -4.59% |
| probe-cold-EV-3000-release     | p50         | 283.1 / 291.6 / 273 / 277.55                  | 179.55 / 170.2 / 175.7 / 173.9                |    280.33 |     174.8 |   -105.53 |  -37.64% |
| probe-cold-EV-3000-release     | p95         | 373.3 / 365 / 383.9 / 382.1                   | 347.7 / 300.9 / 300 / 300.3                   |     377.7 |     300.6 |     -77.1 |  -20.41% |
| probe-cold-EV-3000-release     | up          | 3742.8 / 3759.6 / 3750.6 / 3749               | 3790.6 / 3799.9 / 3777.5 / 3785               |    3749.8 |    3787.8 |        38 |    1.01% |
| probe-cold-EV-3000-release     | final       | 3499.1 / 3509.6 / 3505.1 / 3515.3             | 3647.6 / 3466.8 / 3440.5 / 3457.2             |   3507.35 |      3462 |    -45.35 |   -1.29% |
| probe-cold-EV-3000-release     | postRelease | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-3000-release     | native      | 7718.2 / 7917.6 / 7730.5 / 7890.9             | 7427.9 / 7508.5 / 7748 / 7750.3               |    7810.7 |   7628.25 |   -182.45 |   -2.34% |
| probe-cold-EV-3000-release     | refine      | 3975.4 / 4158 / 3979.9 / 4141.9               | 3637.3 / 3708.6 / 3970.5 / 3965.3             |    4060.9 |   3836.95 |   -223.95 |   -5.51% |
| probe-cold-EV-3000-release     | replacement | 4240.9 / 4266.4 / 4247.4 / 4271.2             | 3956.3 / 3982.5 / 4265.9 / 4289.6             |    4256.9 |    4124.2 |    -132.7 |   -3.12% |
| probe-cold-EV-3000-release     | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-3000-release     | rollback    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-EV-3000-release     | blank       | 57 / 58 / 57 / 60                             | 0 / 0 / 0 / 0                                 |      57.5 |         0 |     -57.5 |    -100% |
| probe-cold-EV-3000-release     | requests    | 2 / 2 / 2 / 2                                 | 2 / 2 / 2 / 2                                 |         2 |         2 |         0 |       0% |
| probe-cold-EV-3000-release     | writes      | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-EV-3000-release     | peakMiB     | 1624.86 / 1581.77 / 1533.91 / 1518.98         | 1734.3 / 1603.66 / 1648.39 / 1547.58          |   1557.84 |   1626.03 |     68.19 |    4.38% |
| probe-cold-EV-3000-release     | jobs        | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |         0 |       0% |
| probe-cold-EV-3000-release     | valid       | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |         0 |       0% |
| probe-cold-EV-3000-release     | ipc         | 265.2 / 273.39 / 253.26 / 260.02              | 161.67 / 149.46 / 156.26 / 152.76             |    262.61 |    154.51 |    -108.1 |  -41.16% |
| probe-cold-EV-3000-release     | child       | 253.37 / 261.59 / 241.73 / 248.56             | 154.26 / 142.04 / 148.81 / 145.29             |    250.97 |    147.05 |   -103.92 |  -41.41% |
| probe-cold-EV-3000-release     | upload      | 0.3 / 0.4 / 0.3 / 0.3                         | 0.4 / 0.3 / 0.3 / 0.3                         |       0.3 |       0.3 |         0 |       0% |
| probe-cold-EV-3000-release     | bytes       | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 / 116962176 / 116962176 / 116962176 | 116962176 | 116962176 |         0 |       0% |
| probe-cold-EV-3000-release     | memoryBytes | 0 / 0 / 0 / 0                                 | 116962176 / 116962176 / 116962176 / 116962176 |         0 | 116962176 | 116962176 |        — |
| probe-cold-EV-3000-release     | disk        | 6 / 6 / 6 / 6                                 | 0 / 0 / 0 / 0                                 |         6 |         0 |        -6 |    -100% |
| probe-cold-WB-100-release      | first       | 688.6 / 696.4 / 702.4 / 713.7                 | 733.9 / 738.1 / 801.9 / 736.4                 |     699.4 |    737.25 |     37.85 |    5.41% |
| probe-cold-WB-100-release      | ready       | 688.6 / 696.4 / 702.4 / 713.7                 | 733.9 / 738.1 / 801.9 / 736.4                 |     699.4 |    737.25 |     37.85 |    5.41% |
| probe-cold-WB-100-release      | offer       | 658.4 / 667.6 / 669.3 / 678.1                 | 706.9 / 709.8 / 771.3 / 705.8                 |    668.45 |    708.35 |      39.9 |    5.97% |
| probe-cold-WB-100-release      | accepted    | 724.8 / 731.3 / 737.2 / 748.6                 | 770.9 / 773.4 / 836.7 / 771.3                 |    734.25 |    772.35 |      38.1 |    5.19% |
| probe-cold-WB-100-release      | visible     | 1613.6 / 1629.9 / 1669.1 / 1672.1             | 1127.5 / 1130.2 / 1176.7 / 1130.3             |    1649.5 |   1130.25 |   -519.25 |  -31.48% |
| probe-cold-WB-100-release      | delay       | 888.8 / 898.6 / 931.9 / 923.5                 | 356.6 / 356.8 / 340 / 359                     |    911.05 |     356.7 |   -554.35 |  -60.85% |
| probe-cold-WB-100-release      | refused     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-WB-100-release      | events      | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |         0 |       0% |
| probe-cold-WB-100-release      | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-WB-100-release      | unmatched   | 4 / 4 / 4 / 4                                 | 3 / 3 / 3 / 3                                 |         4 |         3 |        -1 |     -25% |
| probe-cold-WB-100-release      | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-WB-100-release      | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-WB-100-release      | duration    | 100 / 101.6 / 100.7 / 101.4                   | 101.3 / 101.2 / 100.2 / 99.3                  |    101.05 |     100.7 |     -0.35 |   -0.35% |
| probe-cold-WB-100-release      | rate        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-WB-100-release      | gap         | 99.8 / 101.5 / 100.6 / 101.2                  | 101.1 / 101.2 / 100.1 / 99.2                  |     100.9 |     100.6 |      -0.3 |    -0.3% |
| probe-cold-WB-100-release      | p50         | — / — / — / —                                 | 274.9 / 275.4 / 258.4 / 277                   |         — |    275.15 |         — |        — |
| probe-cold-WB-100-release      | p95         | — / — / — / —                                 | 274.9 / 275.4 / 258.4 / 277                   |         — |    275.15 |         — |        — |
| probe-cold-WB-100-release      | up          | 824.6 / 832.8 / 837.8 / 849.8                 | 872 / 874.6 / 936.8 / 870.5                   |     835.3 |     873.3 |        38 |    4.55% |
| probe-cold-WB-100-release      | final       | 1613.6 / 1629.9 / 1669.1 / 1672.1             | 1127.5 / 1130.2 / 1176.7 / 1130.3             |    1649.5 |   1130.25 |   -519.25 |  -31.48% |
| probe-cold-WB-100-release      | postRelease | 789 / 797.1 / 831.3 / 822.3                   | 255.5 / 255.6 / 239.9 / 259.8                 |     809.7 |    255.55 |   -554.15 |  -68.44% |
| probe-cold-WB-100-release      | native      | 8209.1 / 8437.1 / 8523.4 / 8597.9             | 7404.2 / 7700.8 / 8520.5 / 7927.2             |   8480.25 |      7814 |   -666.25 |   -7.86% |
| probe-cold-WB-100-release      | refine      | 7384.5 / 7604.3 / 7685.6 / 7748.1             | 6532.2 / 6826.2 / 7583.7 / 7056.7             |   7644.95 |   6941.45 |    -703.5 |    -9.2% |
| probe-cold-WB-100-release      | replacement | 1613.6 / 1629.9 / 1669.1 / 1672.1             | 1668.9 / 1696.6 / 2001.8 / 1701.5             |    1649.5 |   1699.05 |     49.55 |       3% |
| probe-cold-WB-100-release      | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-WB-100-release      | rollback    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-cold-WB-100-release      | blank       | 92 / 93 / 97 / 96                             | 0 / 0 / 0 / 0                                 |      94.5 |         0 |     -94.5 |    -100% |
| probe-cold-WB-100-release      | requests    | 2 / 2 / 2 / 2                                 | 2 / 2 / 2 / 2                                 |         2 |         2 |         0 |       0% |
| probe-cold-WB-100-release      | writes      | 1 / 1 / 1 / 1                                 | 1 / 1 / 1 / 1                                 |         1 |         1 |         0 |       0% |
| probe-cold-WB-100-release      | peakMiB     | 1658.56 / 1477.41 / 1487.53 / 1472.92         | 1647.8 / 1573.28 / 1701.28 / 1677.55          |   1482.47 |   1662.67 |     180.2 |   12.16% |
| probe-cold-WB-100-release      | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-cold-WB-100-release      | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-cold-WB-100-release      | ipc         | 114.78 / 114.67 / 114.78 / 120.2              | 166.24 / 168.76 / 156.47 / 168.87             |    114.78 |     167.5 |     52.72 |   45.93% |
| probe-cold-WB-100-release      | child       | — / — / — / —                                 | 162.28 / 164.87 / 152.48 / 164.78             |         — |    163.53 |         — |        — |
| probe-cold-WB-100-release      | upload      | 2.2 / 2 / 2.1 / 2                             | 0.7 / 0.8 / 1.1 / 0.75                        |      2.05 |      0.78 |     -1.27 |  -61.95% |
| probe-cold-WB-100-release      | bytes       | 0 / 0 / 0 / 0                                 | 19493696 / 19493696 / 19493696 / 19493696     |         0 |  19493696 |  19493696 |        — |
| probe-cold-WB-100-release      | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-cold-WB-100-release      | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-automatic-EV-100-release | first       | 68.8 / 63.4 / 60 / 65.3                       | 62.4 / 64.6 / 63.7 / 62.8                     |     64.35 |     63.25 |      -1.1 |   -1.71% |
| probe-automatic-EV-100-release | ready       | — / — / — / —                                 | 831.3 / 839.6 / 832.5 / 837.9                 |         — |     835.2 |         — |        — |
| probe-automatic-EV-100-release | accepted    | — / — / — / —                                 | 863.4 / 866 / 866.8 / 864.3                   |         — |    865.15 |         — |        — |
| probe-automatic-EV-100-release | visible     | — / — / — / —                                 | 1187.5 / 1233.7 / 1236.7 / 1206.7             |         — |    1220.2 |         — |        — |
| probe-automatic-EV-100-release | delay       | — / — / — / —                                 | 324.1 / 367.7 / 369.9 / 342.4                 |         — |    355.05 |         — |        — |
| probe-automatic-EV-100-release | refused     | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-automatic-EV-100-release | events      | 0 / 0 / 0 / 0                                 | 4 / 4 / 4 / 4                                 |         0 |         4 |         4 |        — |
| probe-automatic-EV-100-release | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-automatic-EV-100-release | unmatched   | 0 / 0 / 0 / 0                                 | 3 / 3 / 3 / 3                                 |         0 |         3 |         3 |        — |
| probe-automatic-EV-100-release | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-automatic-EV-100-release | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-automatic-EV-100-release | duration    | — / — / — / —                                 | 101.2 / 100 / 101.8 / 101.3                   |         — |    101.25 |         — |        — |
| probe-automatic-EV-100-release | rate        | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-automatic-EV-100-release | gap         | — / — / — / —                                 | 101.1 / 99.8 / 101.5 / 101.1                  |         — |     101.1 |         — |        — |
| probe-automatic-EV-100-release | p50         | — / — / — / —                                 | 241.5 / 285.6 / 289.6 / 260.3                 |         — |    272.95 |         — |        — |
| probe-automatic-EV-100-release | p95         | — / — / — / —                                 | 241.5 / 285.6 / 289.6 / 260.3                 |         — |    272.95 |         — |        — |
| probe-automatic-EV-100-release | up          | — / — / — / —                                 | 964.5 / 965.8 / 968.3 / 965.4                 |         — |     965.6 |         — |        — |
| probe-automatic-EV-100-release | final       | — / — / — / —                                 | 1187.5 / 1233.7 / 1236.7 / 1206.7             |         — |    1220.2 |         — |        — |
| probe-automatic-EV-100-release | postRelease | — / — / — / —                                 | 223 / 267.9 / 268.4 / 241.3                   |         — |     254.6 |         — |        — |
| probe-automatic-EV-100-release | native      | — / — / — / —                                 | 8269.6 / 8449.8 / 8244.1 / 8386.4             |         — |      8328 |         — |        — |
| probe-automatic-EV-100-release | refine      | — / — / — / —                                 | 7305.1 / 7484 / 7275.8 / 7421                 |         — |   7363.05 |         — |        — |
| probe-automatic-EV-100-release | replacement | — / — / — / —                                 | 2011 / 2054.9 / 2059.5 / 2023.4               |         — |   2039.15 |         — |        — |
| probe-automatic-EV-100-release | stale       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-automatic-EV-100-release | rollback    | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-automatic-EV-100-release | blank       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-automatic-EV-100-release | requests    | — / — / — / —                                 | 2 / 2 / 2 / 2                                 |         — |         2 |         — |        — |
| probe-automatic-EV-100-release | writes      | — / — / — / —                                 | 1 / 1 / 1 / 1                                 |         — |         1 |         — |        — |
| probe-automatic-EV-100-release | peakMiB     | — / — / — / —                                 | 1747.19 / 1704.48 / 1710.33 / 1755.59         |         — |   1728.76 |         — |        — |
| probe-automatic-EV-100-release | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-automatic-EV-100-release | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-automatic-EV-100-release | ipc         | — / — / — / —                                 | 150.73 / 172 / 173.46 / 160.91                |         — |    166.45 |         — |        — |
| probe-automatic-EV-100-release | child       | — / — / — / —                                 | 146.54 / 167.92 / 169.41 / 157.04             |         — |    162.48 |         — |        — |
| probe-automatic-EV-100-release | upload      | — / — / — / —                                 | 0.85 / 1.55 / 1.15 / 0.8                      |         — |         1 |         — |        — |
| probe-automatic-EV-100-release | bytes       | — / — / — / —                                 | 19493696 / 19493696 / 19493696 / 19493696     |         — |  19493696 |         — |        — |
| probe-automatic-EV-100-release | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-automatic-EV-100-release | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-automatic-WB-100-release | first       | 59.8 / 59.1 / 60.2 / 68.4                     | 58.7 / 62 / 61.5 / 65                         |        60 |     61.75 |      1.75 |    2.92% |
| probe-automatic-WB-100-release | ready       | — / — / — / —                                 | 842.3 / 829.2 / 836.5 / 833.8                 |         — |    835.15 |         — |        — |
| probe-automatic-WB-100-release | accepted    | — / — / — / —                                 | 878.6 / 865.2 / 861.8 / 867.1                 |         — |    866.15 |         — |        — |
| probe-automatic-WB-100-release | visible     | — / — / — / —                                 | 1200.6 / 1206.8 / 1204 / 1189.8               |         — |    1202.3 |         — |        — |
| probe-automatic-WB-100-release | delay       | — / — / — / —                                 | 322 / 341.6 / 342.2 / 322.7                   |         — |    332.15 |         — |        — |
| probe-automatic-WB-100-release | refused     | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-automatic-WB-100-release | events      | 0 / 0 / 0 / 0                                 | 4 / 4 / 4 / 4                                 |         0 |         4 |         4 |        — |
| probe-automatic-WB-100-release | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-automatic-WB-100-release | unmatched   | 0 / 0 / 0 / 0                                 | 3 / 3 / 3 / 3                                 |         0 |         3 |         3 |        — |
| probe-automatic-WB-100-release | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-automatic-WB-100-release | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-automatic-WB-100-release | duration    | — / — / — / —                                 | 101.6 / 101.3 / 100.5 / 100.7                 |         — |       101 |         — |        — |
| probe-automatic-WB-100-release | rate        | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-automatic-WB-100-release | gap         | — / — / — / —                                 | 101.4 / 101.2 / 100.4 / 100.5                 |         — |    100.85 |         — |        — |
| probe-automatic-WB-100-release | p50         | — / — / — / —                                 | 239.8 / 261.3 / 258.8 / 241.2                 |         — |       250 |         — |        — |
| probe-automatic-WB-100-release | p95         | — / — / — / —                                 | 239.8 / 261.3 / 258.8 / 241.2                 |         — |       250 |         — |        — |
| probe-automatic-WB-100-release | up          | — / — / — / —                                 | 980 / 966.4 / 962.2 / 967.6                   |         — |       967 |         — |        — |
| probe-automatic-WB-100-release | final       | — / — / — / —                                 | 1200.6 / 1206.8 / 1204 / 1189.8               |         — |    1202.3 |         — |        — |
| probe-automatic-WB-100-release | postRelease | — / — / — / —                                 | 220.6 / 240.4 / 241.8 / 222.2                 |         — |     231.3 |         — |        — |
| probe-automatic-WB-100-release | native      | — / — / — / —                                 | 8153 / 8330.9 / 8160.9 / 7926                 |         — |   8156.95 |         — |        — |
| probe-automatic-WB-100-release | refine      | — / — / — / —                                 | 7173 / 7364.5 / 7198.7 / 6958.4               |         — |   7185.85 |         — |        — |
| probe-automatic-WB-100-release | replacement | — / — / — / —                                 | 2000.7 / 2029.3 / 2028.3 / 2001.8             |         — |   2015.05 |         — |        — |
| probe-automatic-WB-100-release | stale       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-automatic-WB-100-release | rollback    | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-automatic-WB-100-release | blank       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-automatic-WB-100-release | requests    | — / — / — / —                                 | 2 / 2 / 2 / 2                                 |         — |         2 |         — |        — |
| probe-automatic-WB-100-release | writes      | — / — / — / —                                 | 1 / 1 / 1 / 1                                 |         — |         1 |         — |        — |
| probe-automatic-WB-100-release | peakMiB     | — / — / — / —                                 | 1704.94 / 1605.77 / 1688 / 1653.86            |         — |   1670.93 |         — |        — |
| probe-automatic-WB-100-release | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-automatic-WB-100-release | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-automatic-WB-100-release | ipc         | — / — / — / —                                 | 145.16 / 160.8 / 158.9 / 148.93               |         — |    153.92 |         — |        — |
| probe-automatic-WB-100-release | child       | — / — / — / —                                 | 141.28 / 156.95 / 154.95 / 144.86             |         — |    149.91 |         — |        — |
| probe-automatic-WB-100-release | upload      | — / — / — / —                                 | 1.65 / 0.8 / 1.05 / 1.05                      |         — |      1.05 |         — |        — |
| probe-automatic-WB-100-release | bytes       | — / — / — / —                                 | 19493696 / 19493696 / 19493696 / 19493696     |         — |  19493696 |         — |        — |
| probe-automatic-WB-100-release | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-automatic-WB-100-release | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-disk-EV-100-release      | first       | 62.5 / 64.1 / 57.6 / 62.8                     | 55.1 / 60.7 / 60.4 / 59.1                     |     62.65 |     59.75 |      -2.9 |   -4.63% |
| probe-disk-EV-100-release      | ready       | — / — / — / —                                 | 1014.2 / 1011.1 / 1018.9 / 1025.8             |         — |   1016.55 |         — |        — |
| probe-disk-EV-100-release      | accepted    | — / — / — / —                                 | 1039.3 / 1036.9 / 1047.5 / 1052.4             |         — |    1043.4 |         — |        — |
| probe-disk-EV-100-release      | visible     | — / — / — / —                                 | 1438.8 / 1402.6 / 1443.5 / 1410.7             |         — |   1424.75 |         — |        — |
| probe-disk-EV-100-release      | delay       | — / — / — / —                                 | 399.5 / 365.7 / 396 / 358.3                   |         — |    380.85 |         — |        — |
| probe-disk-EV-100-release      | refused     | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-disk-EV-100-release      | events      | 0 / 0 / 0 / 0                                 | 4 / 4 / 4 / 4                                 |         0 |         4 |         4 |        — |
| probe-disk-EV-100-release      | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-disk-EV-100-release      | unmatched   | 0 / 0 / 0 / 0                                 | 3 / 3 / 3 / 3                                 |         0 |         3 |         3 |        — |
| probe-disk-EV-100-release      | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-disk-EV-100-release      | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-disk-EV-100-release      | duration    | — / — / — / —                                 | 101.3 / 101.8 / 100.3 / 102.2                 |         — |    101.55 |         — |        — |
| probe-disk-EV-100-release      | rate        | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-disk-EV-100-release      | gap         | — / — / — / —                                 | 101.1 / 101.7 / 100.2 / 102.1                 |         — |     101.4 |         — |        — |
| probe-disk-EV-100-release      | p50         | — / — / — / —                                 | 314.6 / 281.3 / 315.4 / 276.5                 |         — |    297.95 |         — |        — |
| probe-disk-EV-100-release      | p95         | — / — / — / —                                 | 314.6 / 281.3 / 315.4 / 276.5                 |         — |    297.95 |         — |        — |
| probe-disk-EV-100-release      | up          | — / — / — / —                                 | 1140.4 / 1138.6 / 1147.7 / 1154.5             |         — |   1144.05 |         — |        — |
| probe-disk-EV-100-release      | final       | — / — / — / —                                 | 1438.8 / 1402.6 / 1443.5 / 1410.7             |         — |   1424.75 |         — |        — |
| probe-disk-EV-100-release      | postRelease | — / — / — / —                                 | 298.4 / 264 / 295.8 / 256.2                   |         — |     279.9 |         — |        — |
| probe-disk-EV-100-release      | native      | — / — / — / —                                 | 8763.5 / 8534.5 / 8875.5 / 8567.5             |         — |    8665.5 |         — |        — |
| probe-disk-EV-100-release      | refine      | — / — / — / —                                 | 7623.1 / 7395.9 / 7727.8 / 7413               |         — |   7518.05 |         — |        — |
| probe-disk-EV-100-release      | replacement | — / — / — / —                                 | 2263.7 / 2211 / 2260.3 / 2225.8               |         — |   2243.05 |         — |        — |
| probe-disk-EV-100-release      | stale       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-disk-EV-100-release      | rollback    | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-disk-EV-100-release      | blank       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-disk-EV-100-release      | requests    | — / — / — / —                                 | 2 / 2 / 2 / 2                                 |         — |         2 |         — |        — |
| probe-disk-EV-100-release      | writes      | — / — / — / —                                 | 1 / 1 / 1 / 1                                 |         — |         1 |         — |        — |
| probe-disk-EV-100-release      | peakMiB     | — / — / — / —                                 | 1678.64 / 1727.27 / 1643.73 / 1704.05         |         — |   1691.35 |         — |        — |
| probe-disk-EV-100-release      | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-disk-EV-100-release      | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-disk-EV-100-release      | ipc         | — / — / — / —                                 | 185.62 / 169.87 / 184.75 / 166.78             |         — |    177.31 |         — |        — |
| probe-disk-EV-100-release      | child       | — / — / — / —                                 | 181.47 / 165.76 / 180.55 / 162.65             |         — |    173.16 |         — |        — |
| probe-disk-EV-100-release      | upload      | — / — / — / —                                 | 1.1 / 1.45 / 1.55 / 1.4                       |         — |      1.42 |         — |        — |
| probe-disk-EV-100-release      | bytes       | — / — / — / —                                 | 19493696 / 19493696 / 19493696 / 19493696     |         — |  19493696 |         — |        — |
| probe-disk-EV-100-release      | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-disk-EV-100-release      | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-disk-WB-100-release      | first       | 61.5 / 65 / 59.2 / 64.1                       | 61.8 / 59.2 / 65.3 / 62.1                     |      62.8 |     61.95 |     -0.85 |   -1.35% |
| probe-disk-WB-100-release      | ready       | — / — / — / —                                 | 1010.5 / 1036.8 / 1017 / 1020.6               |         — |    1018.8 |         — |        — |
| probe-disk-WB-100-release      | accepted    | — / — / — / —                                 | 1040.2 / 1070.3 / 1052 / 1046.9               |         — |   1049.45 |         — |        — |
| probe-disk-WB-100-release      | visible     | — / — / — / —                                 | 1410.5 / 1451.1 / 1443.9 / 1437.2             |         — |   1440.55 |         — |        — |
| probe-disk-WB-100-release      | delay       | — / — / — / —                                 | 370.3 / 380.8 / 391.9 / 390.3                 |         — |    385.55 |         — |        — |
| probe-disk-WB-100-release      | refused     | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-disk-WB-100-release      | events      | 0 / 0 / 0 / 0                                 | 4 / 4 / 4 / 4                                 |         0 |         4 |         4 |        — |
| probe-disk-WB-100-release      | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-disk-WB-100-release      | unmatched   | 0 / 0 / 0 / 0                                 | 3 / 3 / 3 / 3                                 |         0 |         3 |         3 |        — |
| probe-disk-WB-100-release      | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-disk-WB-100-release      | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-disk-WB-100-release      | duration    | — / — / — / —                                 | 100.4 / 101.2 / 102 / 101.6                   |         — |     101.4 |         — |        — |
| probe-disk-WB-100-release      | rate        | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-disk-WB-100-release      | gap         | — / — / — / —                                 | 100.3 / 101 / 101.7 / 101.4                   |         — |     101.2 |         — |        — |
| probe-disk-WB-100-release      | p50         | — / — / — / —                                 | 288.2 / 300.2 / 310.9 / 308.5                 |         — |    304.35 |         — |        — |
| probe-disk-WB-100-release      | p95         | — / — / — / —                                 | 288.2 / 300.2 / 310.9 / 308.5                 |         — |    304.35 |         — |        — |
| probe-disk-WB-100-release      | up          | — / — / — / —                                 | 1140.5 / 1171.3 / 1153.7 / 1148.3             |         — |      1151 |         — |        — |
| probe-disk-WB-100-release      | final       | — / — / — / —                                 | 1410.5 / 1451.1 / 1443.9 / 1437.2             |         — |   1440.55 |         — |        — |
| probe-disk-WB-100-release      | postRelease | — / — / — / —                                 | 270 / 279.8 / 290.2 / 288.9                   |         — |    284.35 |         — |        — |
| probe-disk-WB-100-release      | native      | — / — / — / —                                 | 8337.1 / 8063.1 / 8560.2 / 8055.3             |         — |    8200.1 |         — |        — |
| probe-disk-WB-100-release      | refine      | — / — / — / —                                 | 7196.6 / 6891.8 / 7406.5 / 6907               |         — |    7051.8 |         — |        — |
| probe-disk-WB-100-release      | replacement | — / — / — / —                                 | 2221 / 2261 / 2275.3 / 2262.2                 |         — |    2261.6 |         — |        — |
| probe-disk-WB-100-release      | stale       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-disk-WB-100-release      | rollback    | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-disk-WB-100-release      | blank       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-disk-WB-100-release      | requests    | — / — / — / —                                 | 2 / 2 / 2 / 2                                 |         — |         2 |         — |        — |
| probe-disk-WB-100-release      | writes      | — / — / — / —                                 | 1 / 1 / 1 / 1                                 |         — |         1 |         — |        — |
| probe-disk-WB-100-release      | peakMiB     | — / — / — / —                                 | 1701.61 / 1611.5 / 1677.59 / 1751.52          |         — |    1689.6 |         — |        — |
| probe-disk-WB-100-release      | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-disk-WB-100-release      | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-disk-WB-100-release      | ipc         | — / — / — / —                                 | 171.89 / 177.41 / 181.62 / 182.18             |         — |    179.51 |         — |        — |
| probe-disk-WB-100-release      | child       | — / — / — / —                                 | 167.65 / 173.03 / 177.57 / 177.9              |         — |     175.3 |         — |        — |
| probe-disk-WB-100-release      | upload      | — / — / — / —                                 | 1.25 / 1.35 / 1.15 / 1.45                     |         — |       1.3 |         — |        — |
| probe-disk-WB-100-release      | bytes       | — / — / — / —                                 | 19493696 / 19493696 / 19493696 / 19493696     |         — |  19493696 |         — |        — |
| probe-disk-WB-100-release      | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-disk-WB-100-release      | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-gpu-EV-100-release       | first       | 32.9 / 30.6 / 37.6 / 31.7                     | 30.5 / 37.8 / 40.4 / 35.8                     |      32.3 |      36.8 |       4.5 |   13.93% |
| probe-gpu-EV-100-release       | ready       | — / — / — / —                                 | 1071.9 / 981.8 / 1034.7 / 1077.5              |         — |    1053.3 |         — |        — |
| probe-gpu-EV-100-release       | accepted    | — / — / — / —                                 | 1100.6 / 1015.4 / 1068.3 / 1103.8             |         — |   1084.45 |         — |        — |
| probe-gpu-EV-100-release       | visible     | — / — / — / —                                 | 1413.6 / 1331.8 / 1391.1 / 1421.6             |         — |   1402.35 |         — |        — |
| probe-gpu-EV-100-release       | delay       | — / — / — / —                                 | 313 / 316.4 / 322.8 / 317.8                   |         — |     317.1 |         — |        — |
| probe-gpu-EV-100-release       | refused     | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-gpu-EV-100-release       | events      | 0 / 0 / 0 / 0                                 | 4 / 4 / 4 / 4                                 |         0 |         4 |         4 |        — |
| probe-gpu-EV-100-release       | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-gpu-EV-100-release       | unmatched   | 0 / 0 / 0 / 0                                 | 3 / 3 / 3 / 3                                 |         0 |         3 |         3 |        — |
| probe-gpu-EV-100-release       | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-gpu-EV-100-release       | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-gpu-EV-100-release       | duration    | — / — / — / —                                 | 101.6 / 100.2 / 101.8 / 100                   |         — |     100.9 |         — |        — |
| probe-gpu-EV-100-release       | rate        | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-gpu-EV-100-release       | gap         | — / — / — / —                                 | 101.4 / 100 / 101.7 / 99.8                    |         — |     100.7 |         — |        — |
| probe-gpu-EV-100-release       | p50         | — / — / — / —                                 | 232.6 / 235.5 / 242.2 / 235.6                 |         — |    235.55 |         — |        — |
| probe-gpu-EV-100-release       | p95         | — / — / — / —                                 | 232.6 / 235.5 / 242.2 / 235.6                 |         — |    235.55 |         — |        — |
| probe-gpu-EV-100-release       | up          | — / — / — / —                                 | 1202 / 1115.4 / 1170 / 1203.6                 |         — |      1186 |         — |        — |
| probe-gpu-EV-100-release       | final       | — / — / — / —                                 | 1413.6 / 1331.8 / 1391.1 / 1421.6             |         — |   1402.35 |         — |        — |
| probe-gpu-EV-100-release       | postRelease | — / — / — / —                                 | 211.6 / 216.4 / 221.1 / 218                   |         — |     217.2 |         — |        — |
| probe-gpu-EV-100-release       | native      | — / — / — / —                                 | 4712.9 / 4673.2 / 4846.7 / 4777.6             |         — |   4745.25 |         — |        — |
| probe-gpu-EV-100-release       | refine      | — / — / — / —                                 | 3510.9 / 3557.8 / 3676.7 / 3574               |         — |    3565.9 |         — |        — |
| probe-gpu-EV-100-release       | replacement | — / — / — / —                                 | 1846.4 / 1771.3 / 1832.1 / 1852.5             |         — |   1839.25 |         — |        — |
| probe-gpu-EV-100-release       | stale       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-gpu-EV-100-release       | rollback    | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-gpu-EV-100-release       | blank       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-gpu-EV-100-release       | requests    | — / — / — / —                                 | 2 / 2 / 2 / 2                                 |         — |         2 |         — |        — |
| probe-gpu-EV-100-release       | writes      | — / — / — / —                                 | 1 / 1 / 1 / 1                                 |         — |         1 |         — |        — |
| probe-gpu-EV-100-release       | peakMiB     | — / — / — / —                                 | 1707.14 / 1635.19 / 1580.89 / 1851.59         |         — |   1671.16 |         — |        — |
| probe-gpu-EV-100-release       | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-gpu-EV-100-release       | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-gpu-EV-100-release       | ipc         | — / — / — / —                                 | 145.18 / 145.45 / 150.85 / 147.16             |         — |    146.31 |         — |        — |
| probe-gpu-EV-100-release       | child       | — / — / — / —                                 | 141.35 / 141.28 / 146.85 / 143.28             |         — |    142.31 |         — |        — |
| probe-gpu-EV-100-release       | upload      | — / — / — / —                                 | 1 / 1 / 0.95 / 1                              |         — |         1 |         — |        — |
| probe-gpu-EV-100-release       | bytes       | — / — / — / —                                 | 19493696 / 19493696 / 19493696 / 19493696     |         — |  19493696 |         — |        — |
| probe-gpu-EV-100-release       | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-gpu-EV-100-release       | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-gpu-WB-100-release       | first       | 37.3 / 38.5 / 40.2 / 38.3                     | 33.7 / 37.4 / 36.3 / 34.2                     |      38.4 |     35.25 |     -3.15 |    -8.2% |
| probe-gpu-WB-100-release       | ready       | — / — / — / —                                 | 1068.3 / 1063.2 / 994 / 1051.2                |         — |    1057.2 |         — |        — |
| probe-gpu-WB-100-release       | accepted    | — / — / — / —                                 | 1102.7 / 1096.9 / 1021 / 1076.8               |         — |   1086.85 |         — |        — |
| probe-gpu-WB-100-release       | visible     | — / — / — / —                                 | 1417.8 / 1421 / 1339 / 1400.8                 |         — |    1409.3 |         — |        — |
| probe-gpu-WB-100-release       | delay       | — / — / — / —                                 | 315.1 / 324.1 / 318 / 324                     |         — |       321 |         — |        — |
| probe-gpu-WB-100-release       | refused     | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-gpu-WB-100-release       | events      | 0 / 0 / 0 / 0                                 | 4 / 4 / 4 / 4                                 |         0 |         4 |         4 |        — |
| probe-gpu-WB-100-release       | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-gpu-WB-100-release       | unmatched   | 0 / 0 / 0 / 0                                 | 3 / 3 / 3 / 3                                 |         0 |         3 |         3 |        — |
| probe-gpu-WB-100-release       | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-gpu-WB-100-release       | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-gpu-WB-100-release       | duration    | — / — / — / —                                 | 102.3 / 99.5 / 100.4 / 101.3                  |         — |    100.85 |         — |        — |
| probe-gpu-WB-100-release       | rate        | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-gpu-WB-100-release       | gap         | — / — / — / —                                 | 102.2 / 99.3 / 100.3 / 101.1                  |         — |     100.7 |         — |        — |
| probe-gpu-WB-100-release       | p50         | — / — / — / —                                 | 235 / 241.9 / 237.7 / 243.2                   |         — |     239.8 |         — |        — |
| probe-gpu-WB-100-release       | p95         | — / — / — / —                                 | 235 / 241.9 / 237.7 / 243.2                   |         — |     239.8 |         — |        — |
| probe-gpu-WB-100-release       | up          | — / — / — / —                                 | 1204.9 / 1196.2 / 1121.3 / 1177.9             |         — |   1187.05 |         — |        — |
| probe-gpu-WB-100-release       | final       | — / — / — / —                                 | 1417.8 / 1421 / 1339 / 1400.8                 |         — |    1409.3 |         — |        — |
| probe-gpu-WB-100-release       | postRelease | — / — / — / —                                 | 212.9 / 224.8 / 217.7 / 222.9                 |         — |     220.3 |         — |        — |
| probe-gpu-WB-100-release       | native      | — / — / — / —                                 | 4723.1 / 4679.8 / 4562.5 / 4875.3             |         — |   4701.45 |         — |        — |
| probe-gpu-WB-100-release       | refine      | — / — / — / —                                 | 3518.2 / 3483.6 / 3441.2 / 3697.4             |         — |    3500.9 |         — |        — |
| probe-gpu-WB-100-release       | replacement | — / — / — / —                                 | 1849.5 / 1886 / 1785.6 / 1849.3               |         — |    1849.4 |         — |        — |
| probe-gpu-WB-100-release       | stale       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-gpu-WB-100-release       | rollback    | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-gpu-WB-100-release       | blank       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-gpu-WB-100-release       | requests    | — / — / — / —                                 | 2 / 2 / 2 / 2                                 |         — |         2 |         — |        — |
| probe-gpu-WB-100-release       | writes      | — / — / — / —                                 | 1 / 1 / 1 / 1                                 |         — |         1 |         — |        — |
| probe-gpu-WB-100-release       | peakMiB     | — / — / — / —                                 | 1626.17 / 1533.52 / 1636.05 / 1646.59         |         — |   1631.11 |         — |        — |
| probe-gpu-WB-100-release       | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-gpu-WB-100-release       | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-gpu-WB-100-release       | ipc         | — / — / — / —                                 | 148.1 / 150.41 / 146.74 / 148.41              |         — |    148.25 |         — |        — |
| probe-gpu-WB-100-release       | child       | — / — / — / —                                 | 144.11 / 146.42 / 142.7 / 144.43              |         — |    144.27 |         — |        — |
| probe-gpu-WB-100-release       | upload      | — / — / — / —                                 | 0.75 / 1.15 / 1.3 / 1.4                       |         — |      1.23 |         — |        — |
| probe-gpu-WB-100-release       | bytes       | — / — / — / —                                 | 19493696 / 19493696 / 19493696 / 19493696     |         — |  19493696 |         — |        — |
| probe-gpu-WB-100-release       | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-gpu-WB-100-release       | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-late-EV-100-release      | first       | 716.2 / 742.3 / 757.9 / 741.4                 | 732.7 / 741.2 / 743.1 / 748.4                 |    741.85 |    742.15 |       0.3 |    0.04% |
| probe-late-EV-100-release      | ready       | — / — / — / —                                 | 732.7 / 741.2 / 743.1 / 748.4                 |         — |    742.15 |         — |        — |
| probe-late-EV-100-release      | offer       | 682.6 / 703.2 / 718.4 / 705.6                 | 699.3 / 705 / 705.3 / 712.1                   |     704.4 |    705.15 |      0.75 |    0.11% |
| probe-late-EV-100-release      | accepted    | — / — / — / —                                 | 767.5 / 776.3 / 771.2 / 783.1                 |         — |    773.75 |         — |        — |
| probe-late-EV-100-release      | visible     | — / — / — / —                                 | 1082.8 / 1061.8 / 1066.6 / 1091.1             |         — |    1074.7 |         — |        — |
| probe-late-EV-100-release      | delay       | — / — / — / —                                 | 315.3 / 285.5 / 295.4 / 308                   |         — |     301.7 |         — |        — |
| probe-late-EV-100-release      | refused     | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-late-EV-100-release      | events      | 0 / 0 / 0 / 0                                 | 4 / 4 / 4 / 4                                 |         0 |         4 |         4 |        — |
| probe-late-EV-100-release      | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-late-EV-100-release      | unmatched   | 0 / 0 / 0 / 0                                 | 3 / 3 / 3 / 3                                 |         0 |         3 |         3 |        — |
| probe-late-EV-100-release      | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-late-EV-100-release      | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-late-EV-100-release      | duration    | — / — / — / —                                 | 101.3 / 101.4 / 101.3 / 101.5                 |         — |    101.35 |         — |        — |
| probe-late-EV-100-release      | rate        | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-late-EV-100-release      | gap         | — / — / — / —                                 | 101.1 / 101.3 / 101.1 / 101.3                 |         — |     101.2 |         — |        — |
| probe-late-EV-100-release      | p50         | — / — / — / —                                 | 233.2 / 203.9 / 213.8 / 226.1                 |         — |    219.95 |         — |        — |
| probe-late-EV-100-release      | p95         | — / — / — / —                                 | 233.2 / 203.9 / 213.8 / 226.1                 |         — |    219.95 |         — |        — |
| probe-late-EV-100-release      | up          | — / — / — / —                                 | 868.6 / 877.6 / 872.3 / 884.4                 |         — |    874.95 |         — |        — |
| probe-late-EV-100-release      | final       | — / — / — / —                                 | 1082.8 / 1061.8 / 1066.6 / 1091.1             |         — |    1074.7 |         — |        — |
| probe-late-EV-100-release      | postRelease | — / — / — / —                                 | 214.2 / 184.2 / 194.3 / 206.7                 |         — |     200.5 |         — |        — |
| probe-late-EV-100-release      | native      | — / — / — / —                                 | 8565.6 / 8178.2 / 8481.4 / 8260               |         — |    8370.7 |         — |        — |
| probe-late-EV-100-release      | refine      | — / — / — / —                                 | 7697 / 7300.6 / 7609.1 / 7375.6               |         — |   7492.35 |         — |        — |
| probe-late-EV-100-release      | replacement | — / — / — / —                                 | 1899.8 / 1898 / 1913.6 / 1940.3               |         — |    1906.7 |         — |        — |
| probe-late-EV-100-release      | stale       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-late-EV-100-release      | rollback    | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-late-EV-100-release      | blank       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-late-EV-100-release      | requests    | — / — / — / —                                 | 2 / 2 / 2 / 2                                 |         — |         2 |         — |        — |
| probe-late-EV-100-release      | writes      | — / — / — / —                                 | 1 / 1 / 1 / 1                                 |         — |         1 |         — |        — |
| probe-late-EV-100-release      | peakMiB     | — / — / — / —                                 | 1733.53 / 1675.17 / 1662.03 / 1688.95         |         — |   1682.06 |         — |        — |
| probe-late-EV-100-release      | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-late-EV-100-release      | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-late-EV-100-release      | ipc         | — / — / — / —                                 | 144.43 / 132.11 / 135.85 / 142.13             |         — |    138.99 |         — |        — |
| probe-late-EV-100-release      | child       | — / — / — / —                                 | 140.41 / 128.15 / 131.75 / 137.92             |         — |    134.83 |         — |        — |
| probe-late-EV-100-release      | upload      | — / — / — / —                                 | 1.35 / 1.4 / 1.4 / 1.6                        |         — |       1.4 |         — |        — |
| probe-late-EV-100-release      | bytes       | — / — / — / —                                 | 19493696 / 19493696 / 19493696 / 19493696     |         — |  19493696 |         — |        — |
| probe-late-EV-100-release      | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-late-EV-100-release      | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-late-WB-100-release      | first       | 721.3 / 768.5 / 728.7 / 739.5                 | 720 / 720.4 / 753 / 748                       |     734.1 |     734.2 |       0.1 |    0.01% |
| probe-late-WB-100-release      | ready       | — / — / — / —                                 | 720 / 720.4 / 753 / 748                       |         — |     734.2 |         — |        — |
| probe-late-WB-100-release      | offer       | 689.7 / 734.3 / 700.3 / 711.4                 | 689.3 / 691.8 / 716 / 710.9                   |    705.85 |    701.35 |      -4.5 |   -0.64% |
| probe-late-WB-100-release      | accepted    | — / — / — / —                                 | 754.6 / 748.8 / 788 / 782.7                   |         — |    768.65 |         — |        — |
| probe-late-WB-100-release      | visible     | — / — / — / —                                 | 1066.3 / 1049.2 / 1103.2 / 1098.2             |         — |   1082.25 |         — |        — |
| probe-late-WB-100-release      | delay       | — / — / — / —                                 | 311.7 / 300.4 / 315.2 / 315.5                 |         — |    313.45 |         — |        — |
| probe-late-WB-100-release      | refused     | 1 / 1 / 1 / 1                                 | 0 / 0 / 0 / 0                                 |         1 |         0 |        -1 |    -100% |
| probe-late-WB-100-release      | events      | 0 / 0 / 0 / 0                                 | 4 / 4 / 4 / 4                                 |         0 |         4 |         4 |        — |
| probe-late-WB-100-release      | matched     | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-late-WB-100-release      | unmatched   | 0 / 0 / 0 / 0                                 | 3 / 3 / 3 / 3                                 |         0 |         3 |         3 |        — |
| probe-late-WB-100-release      | live        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |
| probe-late-WB-100-release      | drain       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-late-WB-100-release      | duration    | — / — / — / —                                 | 101.5 / 101.8 / 101.3 / 100                   |         — |     101.4 |         — |        — |
| probe-late-WB-100-release      | rate        | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-late-WB-100-release      | gap         | — / — / — / —                                 | 101.3 / 101.6 / 101.1 / 99.8                  |         — |     101.2 |         — |        — |
| probe-late-WB-100-release      | p50         | — / — / — / —                                 | 227.7 / 218.7 / 232.5 / 234.3                 |         — |     230.1 |         — |        — |
| probe-late-WB-100-release      | p95         | — / — / — / —                                 | 227.7 / 218.7 / 232.5 / 234.3                 |         — |     230.1 |         — |        — |
| probe-late-WB-100-release      | up          | — / — / — / —                                 | 855.9 / 850.4 / 889.1 / 882.5                 |         — |     869.2 |         — |        — |
| probe-late-WB-100-release      | final       | — / — / — / —                                 | 1066.3 / 1049.2 / 1103.2 / 1098.2             |         — |   1082.25 |         — |        — |
| probe-late-WB-100-release      | postRelease | — / — / — / —                                 | 210.4 / 198.8 / 214.1 / 215.7                 |         — |    212.25 |         — |        — |
| probe-late-WB-100-release      | native      | — / — / — / —                                 | 8036.7 / 8254.8 / 7953.1 / 8081.5             |         — |    8059.1 |         — |        — |
| probe-late-WB-100-release      | refine      | — / — / — / —                                 | 7180.8 / 7404.4 / 7064 / 7199                 |         — |    7189.9 |         — |        — |
| probe-late-WB-100-release      | replacement | — / — / — / —                                 | 1853.7 / 1872.2 / 1928 / 1921.4               |         — |    1896.8 |         — |        — |
| probe-late-WB-100-release      | stale       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-late-WB-100-release      | rollback    | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-late-WB-100-release      | blank       | — / — / — / —                                 | 0 / 0 / 0 / 0                                 |         — |         0 |         — |        — |
| probe-late-WB-100-release      | requests    | — / — / — / —                                 | 2 / 2 / 2 / 2                                 |         — |         2 |         — |        — |
| probe-late-WB-100-release      | writes      | — / — / — / —                                 | 1 / 1 / 1 / 1                                 |         — |         1 |         — |        — |
| probe-late-WB-100-release      | peakMiB     | — / — / — / —                                 | 1675 / 1684.14 / 1713.94 / 1746.17            |         — |   1699.04 |         — |        — |
| probe-late-WB-100-release      | jobs        | 0 / 0 / 0 / 0                                 | 2 / 2 / 2 / 2                                 |         0 |         2 |         2 |        — |
| probe-late-WB-100-release      | valid       | 0 / 0 / 0 / 0                                 | 1 / 1 / 1 / 1                                 |         0 |         1 |         1 |        — |
| probe-late-WB-100-release      | ipc         | — / — / — / —                                 | 144.24 / 138.79 / 144.2 / 146.37              |         — |    144.22 |         — |        — |
| probe-late-WB-100-release      | child       | — / — / — / —                                 | 140.13 / 134.75 / 140.09 / 142.22             |         — |    140.11 |         — |        — |
| probe-late-WB-100-release      | upload      | — / — / — / —                                 | 1.3 / 1.3 / 1.45 / 1.4                        |         — |      1.35 |         — |        — |
| probe-late-WB-100-release      | bytes       | — / — / — / —                                 | 19493696 / 19493696 / 19493696 / 19493696     |         — |  19493696 |         — |        — |
| probe-late-WB-100-release      | memoryBytes | — / — / — / —                                 | 38987392 / 38987392 / 38987392 / 38987392     |         — |  38987392 |         — |        — |
| probe-late-WB-100-release      | disk        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |         0 |        — |

</details>

<details>
<summary>Interrupting preview generation</summary>

Worker times are relative to the main-process foreground request. A negative value can mean that UI activity had already interrupted generation. `active` means the previous saved job was still active at the request. `reused` compares child identity. The selection clock starts on click.

| Case               | Metric      | Before runs                               | After runs                                |  Before |   After |       Δ |      Δ % |
| ------------------ | ----------- | ----------------------------------------- | ----------------------------------------- | ------: | ------: | ------: | -------: |
| probe-offset-600   | first       | 599.1 / 602.5 / 602.6 / 608.8             | 611.7 / 604.9 / 605.6 / 601.6             |  602.55 |  605.25 |     2.7 |    0.45% |
| probe-offset-600   | native      | 5005.7 / 4900.8 / 5186.5 / 5476.4         | 4982.8 / 4851.8 / 5334 / 4981.9           |  5096.1 | 4982.35 | -113.75 |   -2.23% |
| probe-offset-600   | active      | 0 / 0 / 0 / 0                             | 0 / 0 / 0 / 0                             |       0 |       0 |       0 |        — |
| probe-offset-600   | full        | 8.04 / 7.75 / 7.97 / 7.9                  | 7.9 / 8.23 / 8.17 / 8.51                  |    7.94 |     8.2 |    0.26 |    3.27% |
| probe-offset-600   | workerFirst | 518.02 / 523.11 / 527.13 / 526.32         | 529.22 / 521.81 / 521.37 / 516.2          |  524.72 |  521.59 |   -3.13 |    -0.6% |
| probe-offset-1100  | first       | 733.8 / 710.2 / 717.2 / 780.7             | 687.9 / 659.4 / 687.8 / 679.9             |   725.5 |  683.85 |  -41.65 |   -5.74% |
| probe-offset-1100  | native      | 5137.4 / 4937.2 / 5089.7 / 5891.6         | 5076.1 / 4915.1 / 5171.1 / 5192.2         | 5113.55 |  5123.6 |   10.05 |     0.2% |
| probe-offset-1100  | active      | 0 / 1 / 0 / 0                             | 1 / 1 / 1 / 1                             |       0 |       1 |       1 |        — |
| probe-offset-1100  | cancel      | — / — / — / —                             | -16.88 / -20.41 / -16.53 / -17.77         |       — |  -17.32 |       — |        — |
| probe-offset-1100  | drain       | — / 3.22 / — / —                          | 88.73 / 66.28 / 98.6 / 84.16              |    3.22 |   86.44 |       — |        — |
| probe-offset-1100  | exit        | -3.41 / 3.22 / -1.1 / -0.23               | — / — / — / —                             |   -0.67 |       — |       — |        — |
| probe-offset-1100  | full        | 7.29 / 9.25 / 7.64 / 7.43                 | 93.57 / 70.68 / 102.94 / 89.73            |    7.54 |   91.65 |   84.11 | 1115.52% |
| probe-offset-1100  | reused      | 0 / 0 / 0 / 0                             | 1 / 1 / 1 / 1                             |       0 |       1 |       1 |        — |
| probe-offset-1100  | workerFirst | 660.21 / 640.19 / 646.62 / 710.57         | 616.97 / 582.98 / 616.46 / 609.24         |  653.41 |  612.85 |  -40.56 |   -6.21% |
| probe-offset-1100  | spawn       | 7.49 / 9.49 / 7.85 / 7.65                 | — / — / — / —                             |    7.75 |       — |       — |        — |
| probe-offset-1100  | savedStart  | -121.02 / -118.62 / -119.9 / -119.83      | -119.66 / -129.93 / -118.71 / -121.19     | -119.87 | -120.42 |   -0.55 |    0.46% |
| probe-offset-1100  | ack         | — / — / — / —                             | 88.73 / 66.28 / 98.6 / 84.16              |       — |   86.44 |       — |        — |
| probe-offset-12000 | first       | 74.4 / 79.2 / 72.5 / 75.2                 | 72.9 / 71 / 68.2 / 75.5                   |    74.8 |   71.95 |   -2.85 |   -3.81% |
| probe-offset-12000 | native      | 4538.3 / 4361.4 / 4837.1 / 5047           | 5165.6 / 5049.1 / 5588 / 5250.7           |  4687.7 | 5208.15 |  520.45 |    11.1% |
| probe-offset-12000 | active      | 0 / 0 / 0 / 0                             | 0 / 0 / 0 / 0                             |       0 |       0 |       0 |        — |
| probe-offset-12000 | full        | 6.9 / 6.14 / 6.5 / 6.54                   | 16.91 / 16.39 / 17.8 / 15.7               |    6.52 |   16.65 |   10.13 |  155.37% |
| probe-offset-12000 | reused      | 1 / 1 / 1 / 1                             | 1 / 1 / 1 / 1                             |       1 |       1 |       0 |       0% |
| probe-offset-12000 | workerFirst | — / — / — / —                             | 386.95 / 381.87 / 377.16 / 382.47         |       — |  382.17 |       — |        — |
| probe-offset-12000 | savedStart  | -8853.58 / -8890.74 / -8842.82 / -8834.64 | -9561.46 / -9415.73 / -9493.49 / -9509.92 | -8848.2 | -9501.7 |  -653.5 |    7.39% |

</details>

<details>
<summary>Two cold eight-mask recipes</summary>

`range` is the separate generic enabled-range observation. `overhead` is the difference to the corresponding no-Fit control. `afterIpc` includes scheduling, upload and presentation after the reply. Draw counters can refer to a later cached draw. RAM and GPU are managed logical MiB, not physical VRAM. `mae` is mean absolute RGB byte error versus native in a center capture.

| Case           | Metric                    | Before runs                           | After runs                            |  Before |   After |       Δ |     Δ % |
| -------------- | ------------------------- | ------------------------------------- | ------------------------------------- | ------: | ------: | ------: | ------: |
| cold-fit       | first                     | 753.5 / 737.3 / 739.7 / 741.9         | 761.6 / 790.8 / 778.2 / 781.4         |   740.8 |   779.8 |      39 |   5.26% |
| cold-fit       | native                    | 7718.5 / 7218.7 / 7682.3 / 7693.4     | 7718 / 7236.1 / 7745.2 / 7775.6       | 7687.85 |  7731.6 |   43.75 |   0.57% |
| cold-fit       | noFit                     | 6546.7 / 6452.7 / 6540.8 / 6980.7     | 6516 / 6612.9 / 6958.9 / 6954.5       | 6543.75 |  6783.7 |  239.95 |   3.67% |
| cold-fit       | range                     | 7464.5 / 7156.5 / 7435.8 / 7195.8     | 7656.5 / 7173.8 / 7433.8 / 7644.3     |  7315.8 | 7539.05 |  223.25 |   3.05% |
| cold-fit       | overhead                  | 1171.8 / 766 / 1141.5 / 712.7         | 1202 / 623.2 / 786.3 / 821.1          |  953.75 |   803.7 | -150.05 | -15.73% |
| cold-fit       | ramMiB                    | 911.53 / 911.53 / 911.53 / 911.53     | 911.53 / 911.53 / 911.53 / 911.53     |  911.53 |  911.53 |       0 |      0% |
| cold-fit       | gpuMiB                    | 2195.62 / 2195.62 / 2195.62 / 2195.62 | 2195.62 / 2195.62 / 2195.62 / 2195.62 | 2195.62 | 2195.62 |       0 |      0% |
| cold-fit       | mae                       | 1.25 / 1.25 / 1.25 / 1.25             | 1.25 / 1.25 / 1.25 / 1.25             |    1.25 |    1.25 |       0 |      0% |
| cold-fit       | afterIpc                  | 1431.85 / 1238.04 / 1454.5 / 1666.97  | 1257.35 / 1264.09 / 1549.06 / 1337.01 | 1443.17 | 1300.55 | -142.62 |  -9.88% |
| cold-fit       | full                      | 891 / 851.63 / 858.98 / 871.02        | 903.85 / 928.24 / 907.13 / 959.09     |     865 |  917.68 |   52.68 |   6.09% |
| cold-fit       | detail-preview            | 1767.68 / 1651.22 / 1786.86 / 1663.38 | 1810.99 / 1410.92 / 1693 / 1649.89    | 1715.53 | 1671.45 |  -44.08 |  -2.57% |
| cold-fit       | crop-preview              | 1260.51 / 1113.13 / 1163.99 / 1056.59 | 1421.79 / 1281.45 / 1251.68 / 1097.62 | 1138.56 | 1266.57 |  128.01 |  11.24% |
| cold-fit       | mask-stack-working        | 2089.33 / 2084.99 / 2132.54 / 2154.55 | 2033.93 / 2050.49 / 2060.59 / 2438.09 | 2110.93 | 2055.54 |  -55.39 |  -2.62% |
| cold-fit       | workerDecoderOpenMs       | 15.29 / 15.11 / 15 / 15.3             | 15.72 / 15.24 / 15.79 / 16.14         |    15.2 |   15.75 |    0.55 |   3.62% |
| cold-fit       | workerUnpackMs            | 106.69 / 102.56 / 101.9 / 104.96      | 104.21 / 102.42 / 104.78 / 106.76     |  103.76 |   104.5 |    0.74 |   0.71% |
| cold-fit       | workerFitSampleMs         | 8.45 / 6.94 / 6.21 / 6.99             | 7.24 / 6.58 / 7.06 / 6.36             |    6.96 |    6.82 |   -0.14 |  -2.01% |
| cold-fit       | workerFitDetailMs         | 67.29 / 64.73 / 62.93 / 65.18         | 65.12 / 67.33 / 68.68 / 65.73         |   64.96 |   66.53 |    1.57 |   2.42% |
| cold-fit       | workerFitMasksMs          | 184.55 / 180.01 / 181.8 / 188.7       | 180.84 / 187.99 / 183.29 / 188.98     |  183.18 |  185.64 |    2.46 |   1.34% |
| cold-fit       | workerFitDisplayMs        | 82.19 / 79.84 / 86.76 / 83.41         | 81.34 / 91.22 / 85.86 / 84.41         |    82.8 |   85.13 |    2.33 |   2.81% |
| cold-fit       | workerInteractiveFitMs    | 361.78 / 338.61 / 345.2 / 351.53      | 376.97 / 398.47 / 388.46 / 390.45     |  348.37 |  389.45 |   41.08 |  11.79% |
| cold-fit       | workerGpuTotalMs          | 506.71 / 490.41 / 493.08 / 499.02     | 522.22 / 546.35 / 535.75 / 535.57     |  496.05 |  535.66 |   39.61 |   7.99% |
| cold-fit       | workerGpuReadbackMs       | 23.93 / 23.03 / 24.03 / 23.29         | 25.13 / 25.04 / 26.19 / 25.53         |   23.61 |   25.33 |    1.72 |   7.29% |
| cold-fit       | workerNativeWriteMs       | 17.37 / 0.55 / 0.96 / 6.02            | 7.08 / 22.23 / 2.61 / 55.18           |    3.49 |   14.66 |   11.17 | 320.06% |
| cold-fit       | workerNativeWholeHashMs   | 102.23 / 102.3 / 102.73 / 103.09      | 105.65 / 100.58 / 103.91 / 102.62     |  102.52 |  103.27 |    0.75 |   0.73% |
| cold-fit       | workerNativeStripHashMs   | 99.16 / 99.55 / 101.92 / 103.25       | 104.47 / 100.88 / 102.65 / 100.3      |  100.73 |  101.77 |    1.04 |   1.03% |
| cold-fit       | maskParentReadAndVerifyMs | 236.28 / 224.37 / 262 / 262.06        | 247.97 / 212.82 / 287.93 / 238.86     |  249.14 |  243.42 |   -5.72 |   -2.3% |
| cold-fit       | maskOrderedCompositionMs  | 1566.1 / 1575.22 / 1575.1 / 1590.31   | 1484.91 / 1485.62 / 1478.55 / 1490.67 | 1575.16 | 1485.26 |   -89.9 |  -5.71% |
| cold-fit       | maskFieldMs               | 682.95 / 685.99 / 689.97 / 688.06     | 687.5 / 688.31 / 689.63 / 690.64      |  687.02 |  688.97 |    1.95 |   0.28% |
| cold-fit       | maskPlaneHashMs           | 110.83 / 114.75 / 112.34 / 117.48     | 114.32 / 118.91 / 114.72 / 113.34     |  113.55 |  114.52 |    0.97 |   0.85% |
| cold-fit       | maskPlaneWriteMs          | 150.37 / 155.35 / 162.68 / 165.57     | 158.29 / 204.62 / 161.95 / 558.46     |  159.01 |  183.28 |   24.27 |  15.26% |
| cold-fit       | maskStripProofMs          | 222.41 / 226.13 / 228.51 / 228.8      | 238.06 / 249.5 / 229.91 / 237.51      |  227.32 |  237.78 |   10.46 |    4.6% |
| cold-fit       | preparationMs             | 6256.69 / 5949.2 / 6197.22 / 5995.87  | 6433.66 / 5941.92 / 6163.92 / 6408.32 | 6096.55 | 6286.12 |  189.57 |   3.11% |
| cold-fit       | draw.queueMs              | 0.4 / 0.2 / 0.4 / 0.2                 | 0.4 / 0.3 / 0.3 / 0.3                 |     0.3 |     0.3 |       0 |      0% |
| cold-fit       | draw.planningMs           | 0.5 / 0.5 / 1.7 / 0.6                 | 0.6 / 0.6 / 0.6 / 0.6                 |    0.55 |     0.6 |    0.05 |   9.09% |
| cold-fit       | draw.tileSubmissionMs     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |       0 |       — |
| cold-fit       | draw.tileFenceMs          | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |       0 |       — |
| cold-fit       | draw.offscreenFenceMs     | 4.6 / 4.5 / 5.3 / 5.4                 | 6.2 / 4.6 / 4.1 / 0.4                 |    4.95 |    4.35 |    -0.6 | -12.12% |
| cold-fit       | draw.finalBlitFenceMs     | 1.9 / 2.9 / 2.2 / 1.9                 | 2.2 / 4.1 / 5.2 / 5.6                 |    2.05 |    4.65 |     2.6 | 126.83% |
| cold-fit       | draw.totalMs              | 12.5 / 13.1 / 14.8 / 13.5             | 14.2 / 15 / 17.5 / 11.9               |    13.3 |    14.6 |     1.3 |   9.77% |
| cold-fit-depth | first                     | 912 / 942.5 / 909.3 / 913.5           | 940 / 948.3 / 945.2 / 951.9           |  912.75 |  946.75 |      34 |   3.73% |
| cold-fit-depth | native                    | 5852.5 / 5368 / 5837.5 / 5328.5       | 5351.7 / 5361.5 / 5347.5 / 5362.5     | 5602.75 |  5356.6 | -246.15 |  -4.39% |
| cold-fit-depth | noFit                     | 4490.9 / 4433.8 / 4833.6 / 4732.5     | 4787.7 / 4712.3 / 4837.5 / 4988.5     |  4611.7 |  4812.6 |   200.9 |   4.36% |
| cold-fit-depth | range                     | 5506 / 4981.2 / 5522.4 / 5173.7       | 4926.9 / 4997.7 / 5125.4 / 5155.1     | 5339.85 | 5061.55 |  -278.3 |  -5.21% |
| cold-fit-depth | overhead                  | 1361.6 / 934.2 / 1003.9 / 596         | 564 / 649.2 / 510 / 374               |  969.05 |     537 | -432.05 | -44.58% |
| cold-fit-depth | ramMiB                    | 835.96 / 835.96 / 835.96 / 835.96     | 835.96 / 835.96 / 835.96 / 835.96     |  835.96 |  835.96 |       0 |      0% |
| cold-fit-depth | gpuMiB                    | 1612.35 / 1612.35 / 1612.35 / 1612.35 | 1612.35 / 1612.35 / 1612.35 / 1612.35 | 1612.35 | 1612.35 |       0 |      0% |
| cold-fit-depth | mae                       | 2.99 / 2.99 / 2.99 / 2.99             | 2.99 / 2.99 / 2.99 / 2.99             |    2.99 |    2.99 |       0 |      0% |
| cold-fit-depth | afterIpc                  | 1038.84 / 1077.2 / 1009.52 / 847.93   | 1102.01 / 1047.7 / 914.59 / 895.96    | 1024.18 |  981.14 |  -43.04 |   -4.2% |
| cold-fit-depth | full                      | 1035.06 / 1071.54 / 1060.8 / 997.27   | 1033.37 / 1043.31 / 1043.55 / 1053.57 | 1047.93 | 1043.43 |    -4.5 |  -0.43% |
| cold-fit-depth | detail-preview            | 1627.29 / 1419.65 / 1665.31 / 1518.84 | 1316.14 / 1537.28 / 1394.62 / 1396.63 | 1573.07 | 1395.63 | -177.44 | -11.28% |
| cold-fit-depth | crop-preview              | 861.37 / 642.31 / 809.07 / 790.5      | 847.35 / 617.62 / 841.03 / 873        |  799.79 |  844.19 |    44.4 |   5.55% |
| cold-fit-depth | mask-stack-working        | 1041.21 / 964.31 / 1100.06 / 983.73   | 859.55 / 913.66 / 959.39 / 952.16     | 1012.47 |  932.91 |  -79.56 |  -7.86% |
| cold-fit-depth | workerDecoderOpenMs       | 15.71 / 14.8 / 15.21 / 15.25          | 15.52 / 14.86 / 15.55 / 15.38         |   15.23 |   15.45 |    0.22 |   1.44% |
| cold-fit-depth | workerUnpackMs            | 105.05 / 105.78 / 103.9 / 105.23      | 102.76 / 102.49 / 103.75 / 103.49     |  105.14 |  103.13 |   -2.01 |  -1.91% |
| cold-fit-depth | workerFitSampleMs         | 51.85 / 52.16 / 48.58 / 46.6          | 46.57 / 46.35 / 48.61 / 46.83         |   50.22 |    46.7 |   -3.52 |  -7.01% |
| cold-fit-depth | workerFitDetailMs         | 53.5 / 54.03 / 52.88 / 53.25          | 48.35 / 52.05 / 53.25 / 52.21         |   53.38 |   52.13 |   -1.25 |  -2.34% |
| cold-fit-depth | workerFitMasksMs          | 108.88 / 116 / 112.43 / 104.2         | 110.87 / 112.6 / 101.8 / 109.53       |  110.66 |   110.2 |   -0.46 |  -0.42% |
| cold-fit-depth | workerFitDisplayMs        | 83.98 / 82.58 / 81.06 / 83.21         | 79.72 / 79.58 / 76.13 / 78.64         |   82.89 |   79.11 |   -3.78 |  -4.56% |
| cold-fit-depth | workerInteractiveFitMs    | 305.56 / 315.96 / 305.39 / 294.74     | 328.92 / 335.95 / 321.15 / 336.94     |  305.48 |  332.44 |   26.96 |   8.83% |
| cold-fit-depth | workerGpuTotalMs          | 146.29 / 153.18 / 145.6 / 145.11      | 146.84 / 147.98 / 148.67 / 148.12     |  145.94 |  148.05 |    2.11 |   1.45% |
| cold-fit-depth | workerGpuReadbackMs       | 26.05 / 25.21 / 23.39 / 23.98         | 25 / 25.18 / 27.09 / 24.35            |   24.59 |   25.09 |     0.5 |   2.03% |
| cold-fit-depth | workerNativeWriteMs       | 22.74 / 26.89 / 28.79 / 0.66          | 0.66 / 3.65 / 10.78 / 16.25           |   24.81 |    7.21 |   -17.6 | -70.94% |
| cold-fit-depth | workerNativeWholeHashMs   | 101.34 / 105.48 / 103.19 / 101.86     | 102.35 / 103.07 / 104.1 / 101.99      |  102.53 |  102.71 |    0.18 |   0.18% |
| cold-fit-depth | workerNativeStripHashMs   | 100.35 / 107.12 / 101.3 / 101.15      | 104.25 / 101.73 / 103.76 / 100.44     |  101.22 |  102.75 |    1.53 |   1.51% |
| cold-fit-depth | maskParentReadAndVerifyMs | 212.87 / 180.02 / 120.62 / 209.74     | 110.27 / 163.03 / 204.43 / 202.09     |  194.88 |  182.56 |  -12.32 |  -6.32% |
| cold-fit-depth | maskOrderedCompositionMs  | 611.67 / 617.28 / 608.06 / 606.66     | 558.06 / 563.89 / 554.14 / 564.12     |  609.87 |  560.97 |   -48.9 |  -8.02% |
| cold-fit-depth | maskFieldMs               | 233.16 / 237.24 / 233.6 / 235.89      | 233.44 / 234.1 / 234.32 / 233.88      |  234.75 |  233.99 |   -0.76 |  -0.32% |
| cold-fit-depth | maskPlaneHashMs           | 64.87 / 65.69 / 65.1 / 66.83          | 65.43 / 65.45 / 66.25 / 65.62         |   65.39 |   65.53 |    0.14 |   0.21% |
| cold-fit-depth | maskPlaneWriteMs          | 145.72 / 96.96 / 300.75 / 97.61       | 118.85 / 116.11 / 134.24 / 115.52     |  121.66 |  117.48 |   -4.18 |  -3.44% |
| cold-fit-depth | maskStripProofMs          | 132.59 / 138.83 / 135.14 / 135.2      | 138.14 / 138.78 / 138.36 / 135.11     |  135.17 |  138.25 |    3.08 |   2.28% |
| cold-fit-depth | preparationMs             | 4782.55 / 4262.52 / 4797.45 / 4450.26 | 4218.63 / 4281.32 / 4401.12 / 4435.57 | 4616.41 | 4341.22 | -275.19 |  -5.96% |
| cold-fit-depth | draw.queueMs              | 0.3 / 0.3 / 0.4 / 0.3                 | 0.4 / 0.3 / 0.4 / 0.3                 |     0.3 |    0.35 |    0.05 |  16.67% |
| cold-fit-depth | draw.planningMs           | 0.5 / 0.7 / 0.6 / 0.6                 | 0.6 / 0.6 / 0.5 / 0.6                 |     0.6 |     0.6 |       0 |      0% |
| cold-fit-depth | draw.tileSubmissionMs     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |       0 |       — |
| cold-fit-depth | draw.tileFenceMs          | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |       0 |       — |
| cold-fit-depth | draw.offscreenFenceMs     | 1.4 / 4.2 / 4.8 / 1.5                 | 1.9 / 4 / 1.7 / 4.3                   |    2.85 |    2.95 |     0.1 |   3.51% |
| cold-fit-depth | draw.finalBlitFenceMs     | 18.7 / 17 / 18.6 / 16.2               | 3.9 / 17 / 19.1 / 16.8                |    17.8 |    16.9 |    -0.9 |  -5.06% |
| cold-fit-depth | draw.totalMs              | 26 / 27.9 / 29.5 / 24                 | 12.1 / 27.6 / 26.7 / 27.7             |   26.95 |   27.15 |     0.2 |   0.74% |

</details>

<details>
<summary>Warm controls, Depth and queueing</summary>

`D` is the feathered Sony RAW. Two reversing 48-input D drags per run. Rates and latency percentiles are medians of per-drag results; `gap` is the maximum silence. `controls` includes A–D, the local and mixed sweeps and Depth, not manual WB. `passed` requires ≥30 useful changes/s and p95 ≤33 ms. `backlog` is a requested-minus-completed serial span. `peakMiB` samples process working sets and can count shared pages more than once. WB 1 = 100%.

| Case     | Metric             | Before runs                           | After runs                            |  Before |   After |      Δ |     Δ % |
| -------- | ------------------ | ------------------------------------- | ------------------------------------- | ------: | ------: | -----: | ------: |
| wb-fit   | inputs             | 32 / 32 / 32 / 32                     | 32 / 32 / 32 / 32                     |      32 |      32 |      0 |      0% |
| wb-fit   | paints             | 31 / 30 / 30 / 31                     | 30 / 30 / 31 / 30                     |    30.5 |      30 |   -0.5 |  -1.64% |
| wb-fit   | unmatched          | 1 / 2 / 2 / 1                         | 2 / 2 / 1 / 2                         |     1.5 |       2 |    0.5 |  33.33% |
| wb-fit   | live               | 29 / 28 / 28 / 29                     | 28 / 28 / 29 / 28                     |    28.5 |      28 |   -0.5 |  -1.75% |
| wb-fit   | p50                | 49.3 / 52.15 / 47.5 / 49.4            | 49.7 / 53.45 / 53.7 / 49.5            |   49.35 |   51.58 |   2.23 |   4.52% |
| wb-fit   | p95                | 60.1 / 68.4 / 64.6 / 66.7             | 62.6 / 65.3 / 66.4 / 63.1             |   65.65 |    64.2 |  -1.45 |  -2.21% |
| wb-fit   | visibleAtRelease   | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| wb-fit   | firstFinal         | 36.7 / 46 / 43.4 / 43.8               | 35.1 / 42.5 / 43.9 / 41.3             |    43.6 |    41.9 |   -1.7 |   -3.9% |
| wb-fit   | release            | 36.7 / 46 / 43.4 / 43.8               | 35.1 / 42.5 / 43.9 / 41.3             |    43.6 |    41.9 |   -1.7 |   -3.9% |
| wb-1     | inputs             | 32 / 32 / 32 / 32                     | 32 / 32 / 32 / 32                     |      32 |      32 |      0 |      0% |
| wb-1     | paints             | 32 / 32 / 32 / 32                     | 32 / 32 / 32 / 32                     |      32 |      32 |      0 |      0% |
| wb-1     | unmatched          | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| wb-1     | live               | 31 / 31 / 31 / 31                     | 31 / 31 / 31 / 31                     |      31 |      31 |      0 |      0% |
| wb-1     | p50                | 28.6 / 29.6 / 28.4 / 28.7             | 28.85 / 28.6 / 28.45 / 27.75          |   28.65 |   28.52 |  -0.13 |  -0.45% |
| wb-1     | p95                | 35.5 / 40.3 / 36.7 / 36               | 34.4 / 41.2 / 36.3 / 33.9             |   36.35 |   35.35 |     -1 |  -2.75% |
| wb-1     | visibleAtRelease   | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| wb-1     | firstFinal         | 20.3 / 16.8 / 17.8 / 8.7              | 4.2 / 17.4 / 16.2 / 16.6              |    17.3 |    16.4 |   -0.9 |   -5.2% |
| wb-1     | release            | 20.3 / 16.8 / 17.8 / 15.7             | 13.8 / 17.4 / 16.2 / 16.6             |    17.3 |    16.4 |   -0.9 |   -5.2% |
| D        | drags              | 2 / 2 / 2 / 2                         | 2 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| D        | inputs             | 96 / 96 / 96 / 96                     | 96 / 96 / 96 / 96                     |      96 |      96 |      0 |      0% |
| D        | paints             | 46 / 46 / 46 / 45                     | 45 / 45 / 46 / 46                     |      46 |    45.5 |   -0.5 |  -1.09% |
| D        | unmatched          | 50 / 50 / 50 / 51                     | 51 / 51 / 50 / 50                     |      50 |    50.5 |    0.5 |      1% |
| D        | passed             | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | rate               | 28.8 / 28.9 / 28.8 / 28.25            | 28.2 / 28.35 / 29 / 28.85             |    28.8 |    28.6 |   -0.2 |  -0.69% |
| D        | p50                | 46.5 / 51.55 / 47.55 / 46.9           | 44 / 45.3 / 44.2 / 49.5               |   47.22 |   44.75 |  -2.47 |  -5.23% |
| D        | p95                | 53.25 / 55.2 / 54.35 / 55.3           | 55.75 / 55.15 / 50.25 / 54.55         |   54.78 |   54.85 |   0.07 |   0.13% |
| D        | gap                | 50.9 / 51 / 52.2 / 62.5               | 67.9 / 68 / 49.7 / 52.9               |    51.6 |    60.4 |    8.8 |  17.05% |
| D        | reverse            | 44 / 53.45 / 47.5 / 55.05             | 51.95 / 61.5 / 42.05 / 45.1           |   50.48 |   48.53 |  -1.95 |  -3.86% |
| D        | firstFinal         | 245.35 / 260.85 / 243.1 / 264.5       | 253.25 / 258.05 / 268.8 / 244.4       |   253.1 |  255.65 |   2.55 |   1.01% |
| D        | release            | 240.45 / 255.8 / 238.45 / 259.8       | 248.1 / 253.15 / 263.7 / 239.65       |  248.13 |  250.63 |    2.5 |   1.01% |
| D        | last               | 245.35 / 260.85 / 243.1 / 264.5       | 253.25 / 258.05 / 268.8 / 244.4       |   253.1 |  255.65 |   2.55 |   1.01% |
| D        | peakMiB            | 1278.3 / 1266.72 / 1282.61 / 1275.8   | 1267.22 / 1279.23 / 1255.08 / 1285.89 | 1277.05 | 1273.22 |  -3.83 |   -0.3% |
| D        | hidden             | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | blankMs            | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | stale              | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | staleDraw          | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | queueMs            | 6.05 / 7.8 / 6.1 / 6.7                | 4.3 / 5.7 / 4.4 / 7.75                |     6.4 |    5.05 |  -1.35 | -21.09% |
| D        | planningMs         | 0.7 / 0.65 / 0.65 / 0.7               | 0.7 / 0.7 / 0.65 / 0.6                |    0.68 |    0.68 |      0 |      0% |
| D        | tileSubmissionMs   | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | tileFenceMs        | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | tileFenceCount     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | offscreenFenceMs   | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | renderSubmissionMs | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| D        | finalBlitFenceMs   | 1.55 / 1.4 / 1.4 / 1.4                | 1.3 / 1.3 / 1.3 / 1.35                |     1.4 |     1.3 |   -0.1 |  -7.14% |
| D        | totalMs            | 32.5 / 32.75 / 32.45 / 32.7           | 32.7 / 32.5 / 32.55 / 32.65           |    32.6 |    32.6 |      0 |      0% |
| D        | backlog            | 4 / 4 / 4 / 5                         | 5 / 5 / 5 / 4                         |       4 |       5 |      1 |     25% |
| focus    | drags              | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| focus    | inputs             | 22 / 22 / 22 / 22                     | 22 / 22 / 22 / 22                     |      22 |      22 |      0 |      0% |
| focus    | paints             | 21 / 20 / 21 / 21                     | 21 / 21 / 19 / 20                     |      21 |    20.5 |   -0.5 |  -2.38% |
| focus    | unmatched          | 1 / 2 / 1 / 1                         | 1 / 1 / 3 / 2                         |       1 |     1.5 |    0.5 |     50% |
| focus    | passed             | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| focus    | rate               | 52.91 / 50.83 / 52.43 / 53.22         | 53.04 / 53.49 / 47.55 / 50.75         |   52.67 |   51.89 |  -0.78 |  -1.48% |
| focus    | p50                | 16.9 / 16.9 / 16.9 / 16.9             | 16.8 / 16.8 / 16.7 / 16.9             |    16.9 |    16.8 |   -0.1 |  -0.59% |
| focus    | p95                | 17.1 / 25 / 25.4 / 17.2               | 23.8 / 17.5 / 24.9 / 25.4             |    21.1 |   24.35 |   3.25 |   15.4% |
| focus    | gap                | 33.4 / 33.4 / 33.2 / 33.5             | 34.2 / 33.2 / 33.6 / 33.3             |    33.4 |   33.45 |   0.05 |   0.15% |
| focus    | reverse            | 16.8 / 16.9 / 16.9 / 16.4             | 17.3 / 16.8 / 16.8 / 16.9             |   16.85 |   16.85 |      0 |      0% |
| focus    | firstFinal         | 25.4 / 24.4 / 25.4 / 25.4             | 42.2 / 41.7 / 41.5 / 50.1             |    25.4 |   41.95 |  16.55 |  65.16% |
| focus    | release            | 5002.4 / 5039.8 / 5106.6 / 5111.9     | 5421.7 / 5087.1 / 5341.9 / 5068.6     |  5073.2 |  5214.5 |  141.3 |   2.79% |
| focus    | last               | 5007.7 / 5045.6 / 5111.9 / 5116.7     | 5425.6 / 5092 / 5346.1 / 5074         | 5078.75 | 5219.05 |  140.3 |   2.76% |
| focus    | peakMiB            | 1239.19 / 1354.45 / 1164.09 / 1220.75 | 1202.88 / 1252.42 / 1294.8 / 1293.06  | 1229.97 | 1272.74 |  42.77 |   3.48% |
| focus    | hidden             | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| focus    | stale              | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| radius   | drags              | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| radius   | inputs             | 21 / 21 / 21 / 21                     | 21 / 21 / 21 / 21                     |      21 |      21 |      0 |      0% |
| radius   | paints             | 20 / 20 / 19 / 18                     | 20 / 18 / 19 / 20                     |    19.5 |    19.5 |      0 |      0% |
| radius   | unmatched          | 1 / 1 / 2 / 3                         | 1 / 3 / 2 / 1                         |     1.5 |     1.5 |      0 |      0% |
| radius   | passed             | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| radius   | rate               | 49.7 / 49.86 / 47.24 / 44.65          | 49.95 / 45.69 / 47.33 / 49.85         |   48.47 |   48.59 |   0.12 |   0.25% |
| radius   | p50                | 20.3 / 20.1 / 20 / 18.2               | 18.8 / 20 / 19.7 / 20.1               |   20.05 |   19.85 |   -0.2 |     -1% |
| radius   | p95                | 20.9 / 21 / 24.9 / 25.8               | 21.1 / 20.7 / 32.5 / 21.4             |   22.95 |   21.25 |   -1.7 |  -7.41% |
| radius   | gap                | 36.9 / 38.6 / 37.1 / 37.9             | 38.6 / 45.5 / 36.1 / 39.2             |    37.5 |    38.9 |    1.4 |   3.73% |
| radius   | reverse            | 20.1 / 20.6 / 20.6 / 19.8             | 21.2 / 20.7 / 15.3 / 20.6             |   20.35 |   20.65 |    0.3 |   1.47% |
| radius   | firstFinal         | 41.5 / 49.9 / 41 / 49.7               | 42.4 / 41.6 / 41.5 / 40.2             |    45.6 |   41.55 |  -4.05 |  -8.88% |
| radius   | release            | 5470.9 / 5273.2 / 5263.3 / 5329.8     | 5253.8 / 4993 / 5281 / 5488.3         |  5301.5 |  5267.4 |  -34.1 |  -0.64% |
| radius   | last               | 5476.2 / 5278.5 / 5268.7 / 5334.4     | 5258.4 / 4998.4 / 5286.1 / 5493.2     | 5306.45 | 5272.25 |  -34.2 |  -0.64% |
| radius   | peakMiB            | 1296.97 / 1267.88 / 1164.36 / 1242.09 | 1305.05 / 1204.63 / 1190.67 / 1296.8  | 1254.99 | 1250.72 |  -4.27 |  -0.34% |
| radius   | hidden             | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| radius   | stale              | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| controls | drags              | 42 / 42 / 42 / 42                     | 42 / 42 / 42 / 42                     |      42 |      42 |      0 |      0% |
| controls | inputs             | 1201 / 1201 / 1201 / 1201             | 1201 / 1201 / 1201 / 1201             |    1201 |    1201 |      0 |      0% |
| controls | paints             | 957 / 979 / 989 / 972                 | 959 / 968 / 973 / 949                 |   975.5 |   963.5 |    -12 |  -1.23% |
| controls | unmatched          | 244 / 222 / 212 / 229                 | 242 / 233 / 228 / 252                 |   225.5 |   237.5 |     12 |   5.32% |
| controls | passed             | 30 / 32 / 32 / 32                     | 28 / 30 / 33 / 31                     |      32 |    30.5 |   -1.5 |  -4.69% |
| controls | rate               | 50.88 / 52.44 / 52.65 / 50.7          | 51.16 / 52.94 / 52.71 / 51            |   51.66 |   51.94 |   0.28 |   0.54% |
| controls | p50                | 23.2 / 21.8 / 24.05 / 23.95           | 23.9 / 24 / 24.05 / 24.1              |   23.57 |   24.02 |   0.45 |   1.91% |
| controls | p95                | 27.4 / 26.2 / 26.5 / 26.05            | 26.3 / 26.55 / 26.15 / 26.95          |   26.35 |   26.43 |   0.08 |    0.3% |
| controls | gap                | 113.6 / 111.9 / 108 / 111.9           | 110.8 / 112.9 / 127.5 / 111.8         |   111.9 |  112.35 |   0.45 |    0.4% |
| controls | reverse            | 23.45 / 22.25 / 24.75 / 23.45         | 23.3 / 24.25 / 24.55 / 24.4           |   23.45 |   24.32 |   0.87 |   3.71% |
| controls | firstFinal         | 26.25 / 27.2 / 30.75 / 33.5           | 27.25 / 31.05 / 33.3 / 32.75          |   28.98 |    31.9 |   2.92 |  10.08% |
| controls | release            | 258.2 / 255.8 / 246.15 / 259.8        | 248.1 / 262.5 / 263.7 / 263.5         |     257 |     263 |      6 |   2.33% |
| controls | last               | 264.1 / 260.85 / 251.1 / 264.5        | 253.25 / 267.75 / 268.8 / 269.1       |  262.48 |  268.27 |   5.79 |   2.21% |
| controls | peakMiB            | 4026.22 / 4014.39 / 4174.03 / 4098.11 | 3951.86 / 4138.98 / 3926.19 / 3992.22 | 4062.16 | 3972.04 | -90.12 |  -2.22% |
| controls | hidden             | 37 / 38 / 38 / 38                     | 37 / 38 / 38 / 38                     |      38 |      38 |      0 |      0% |
| controls | stale              | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| controls | staleDraw          | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |

</details>

<details>
<summary>Edited RAW browsing and mask visibility</summary>

Each rapid loop uses four 100 ms and three each 200/300 ms selections, 1900 ms total. `first` and `p95` use only hits. Rapid `held`, `stale`, `blank` and `correct` are durations. Longer visits count sampled frames. `bytes` is the returned IPC payload; `written` counts final Fit files including bins. Neither measures physical storage traffic. `native` is the final selected image only. Eye times end at the matching visible revision, not the later native-ready event.

| Case                | Metric      | Before runs                                   | After runs                                    |    Before |     After |       Δ |     Δ % |
| ------------------- | ----------- | --------------------------------------------- | --------------------------------------------- | --------: | --------: | ------: | ------: |
| six-first           | n           | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |       0 |      0% |
| six-first           | first       | 714.7 / 715.9 / 719.85 / 709.55               | 728.25 / 740 / 741.8 / 744.25                 |     715.3 |     740.9 |    25.6 |   3.58% |
| six-first           | p95         | 749.1 / 779.4 / 766.5 / 752.5                 | 788.2 / 793.1 / 812.5 / 796.3                 |     759.5 |     794.7 |    35.2 |   4.63% |
| six-first           | under100    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| six-first           | hidden      | 500 / 506 / 501 / 500                         | 514 / 518 / 522 / 521                         |     500.5 |     519.5 |      19 |    3.8% |
| six-first           | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| six-return          | n           | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |       0 |      0% |
| six-return          | first       | 60.2 / 60.15 / 60.1 / 60.65                   | 60.4 / 64.15 / 68.1 / 60.35                   |     60.17 |     62.28 |    2.11 |   3.51% |
| six-return          | p95         | 66.5 / 68.3 / 68.3 / 66.9                     | 68.5 / 69.1 / 70.7 / 61.8                     |      67.6 |      68.8 |     1.2 |   1.78% |
| six-return          | under100    | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |       0 |      0% |
| six-return          | hidden      | 34 / 36 / 35 / 35                             | 37 / 36 / 38 / 36                             |        35 |      36.5 |     1.5 |   4.29% |
| six-return          | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| six-restart         | n           | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |       0 |      0% |
| six-restart         | first       | 67.5 / 68.3 / 66.2 / 66.6                     | 68.55 / 68.05 / 68.25 / 68.3                  |     67.05 |     68.28 |    1.23 |   1.83% |
| six-restart         | p95         | 69.2 / 68.4 / 68.2 / 69.6                     | 69.3 / 70.1 / 70 / 68.7                       |      68.8 |     69.65 |    0.85 |   1.24% |
| six-restart         | under100    | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |       0 |      0% |
| six-restart         | hidden      | 35 / 35 / 35 / 38                             | 40 / 38 / 38 / 38                             |        35 |        38 |       3 |   8.57% |
| six-restart         | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| eye-interactive-fit | n           | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| eye-interactive-fit | visible     | 213.4 / 211 / 212.65 / 230.55                 | 219.3 / 201.8 / 210.05 / 203                  |    213.03 |    206.53 |    -6.5 |  -3.05% |
| eye-interactive-fit | p95         | 229.2 / 253.8 / 223.7 / 264.3                 | 245.5 / 325.2 / 299.9 / 248.4                 |     241.5 |    274.15 |   32.65 |  13.52% |
| eye-interactive-fit | native      | 2881.35 / 2526.6 / 2765.35 / 2652.35          | 2814.35 / 2464.6 / 2568.45 / 2685.6           |   2708.85 |   2627.02 |  -81.83 |  -3.02% |
| eye-interactive-fit | hidden      | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| eye-gpu             | n           | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| eye-gpu             | visible     | 23.55 / 23.45 / 23.2 / 24.8                   | 26.95 / 24.7 / 24.35 / 24.2                   |      23.5 |     24.52 |    1.02 |   4.34% |
| eye-gpu             | p95         | 710.7 / 57.8 / 80.1 / 56.5                    | 57.4 / 49.1 / 51.3 / 57.4                     |     68.95 |     54.35 |   -14.6 | -21.17% |
| eye-gpu             | native      | 1131.8 / 1144.5 / 1137.5 / 1170.5             | 1177.2 / 1143.9 / 1181.9 / 1150.6             |      1141 |    1163.9 |    22.9 |   2.01% |
| eye-gpu             | hidden      | 0 / 0 / 3 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| eye-fit-cache       | n           | 2 / 2 / 2 / 2                                 | 2 / 2 / 2 / 2                                 |         2 |         2 |       0 |      0% |
| eye-fit-cache       | visible     | 62.6 / 84.05 / 63.05 / 76.95                  | 73.1 / 70.8 / 71.65 / 69                      |        70 |     71.22 |    1.22 |   1.74% |
| eye-fit-cache       | p95         | 67.6 / 98.8 / 74.4 / 96.5                     | 74.8 / 75.2 / 74.1 / 71.4                     |     85.45 |     74.45 |     -11 | -12.87% |
| eye-fit-cache       | hidden      | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-100      | n           | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-cold-100      | hits        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-100      | under100    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-100      | miss        | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-cold-100      | held        | 9.4 / 10 / 9.8 / 10.5                         | 10.3 / 10.3 / 9.5 / 10.6                      |       9.9 |      10.3 |     0.4 |   4.04% |
| rapid-cold-100      | blank       | 390.6 / 390 / 390.2 / 389.5                   | 389.7 / 389.7 / 390.5 / 389.4                 |     390.1 |     389.7 |    -0.4 |   -0.1% |
| rapid-cold-100      | correct     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-100      | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-200      | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-cold-200      | hits        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-200      | under100    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-200      | miss        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-cold-200      | held        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-200      | blank       | 600 / 600 / 600 / 600                         | 600 / 600 / 600 / 600                         |       600 |       600 |       0 |      0% |
| rapid-cold-200      | correct     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-200      | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-300      | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-cold-300      | hits        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-300      | under100    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-300      | miss        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-cold-300      | held        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-300      | blank       | 900 / 900 / 900 / 900                         | 900 / 900 / 900 / 900                         |       900 |       900 |       0 |      0% |
| rapid-cold-300      | correct     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold-300      | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold          | n           | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-cold          | hits        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold          | under100    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold          | miss        | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-cold          | held        | 9.4 / 10 / 9.8 / 10.5                         | 10.3 / 10.3 / 9.5 / 10.6                      |       9.9 |      10.3 |     0.4 |   4.04% |
| rapid-cold          | blank       | 1890.6 / 1890 / 1890.2 / 1889.5               | 1889.7 / 1889.7 / 1890.5 / 1889.4             |    1890.1 |    1889.7 |    -0.4 |  -0.02% |
| rapid-cold          | correct     | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold          | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold          | starts      | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-cold          | releases    | 11 / 11 / 11 / 11                             | 11 / 11 / 11 / 11                             |        11 |        11 |       0 |      0% |
| rapid-cold          | predictions | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold          | reads       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold          | bytes       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold          | speculative | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-cold          | native      | 5089 / 5429.3 / 5397.6 / 5270                 | 5642.3 / 5136.3 / 5131.5 / 5259.4             |    5333.8 |   5197.85 | -135.95 |  -2.55% |
| rapid-preseeded-100 | n           | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-preseeded-100 | hits        | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-preseeded-100 | under100    | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-preseeded-100 | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded-100 | first       | 49.55 / 49.75 / 48.6 / 53.1                   | 49.85 / 60.25 / 47 / 49.05                    |     49.65 |     49.45 |    -0.2 |   -0.4% |
| rapid-preseeded-100 | p95         | 52.4 / 51.3 / 53.1 / 54.4                     | 56 / 80.2 / 55.1 / 58.8                       |     52.75 |      57.4 |    4.65 |   8.82% |
| rapid-preseeded-100 | held        | 38 / 40 / 38.2 / 32.3                         | 34.7 / 47.8 / 34.2 / 44.5                     |      38.1 |      39.6 |     1.5 |   3.94% |
| rapid-preseeded-100 | blank       | 107.8 / 106.1 / 112.4 / 123.4                 | 126.5 / 167.4 / 115 / 128.8                   |     110.1 |    127.65 |   17.55 |  15.94% |
| rapid-preseeded-100 | correct     | 254.2 / 253.9 / 249.4 / 244.3                 | 238.8 / 184.8 / 250.8 / 226.7                 |    251.65 |    232.75 |   -18.9 |  -7.51% |
| rapid-preseeded-100 | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded-200 | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-preseeded-200 | hits        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-preseeded-200 | under100    | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-preseeded-200 | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded-200 | first       | 51.9 / 51.6 / 52 / 52.3                       | 52.5 / 50.6 / 44.5 / 50.7                     |     51.95 |     50.65 |    -1.3 |   -2.5% |
| rapid-preseeded-200 | p95         | 51.9 / 52.3 / 52.3 / 52.7                     | 52.6 / 51.1 / 53.2 / 51.1                     |      52.3 |     51.85 |   -0.45 |  -0.86% |
| rapid-preseeded-200 | held        | 21.9 / 34.5 / 21.6 / 24.2                     | 28.5 / 27.9 / 23.1 / 29                       |     23.05 |      28.2 |    5.15 |  22.34% |
| rapid-preseeded-200 | blank       | 105.7 / 98 / 110.5 / 109.9                    | 102.4 / 95.9 / 98.9 / 101.8                   |     107.8 |    100.35 |   -7.45 |  -6.91% |
| rapid-preseeded-200 | correct     | 472.4 / 467.5 / 467.9 / 465.9                 | 469.1 / 476.2 / 478 / 469.2                   |     467.7 |     472.7 |       5 |   1.07% |
| rapid-preseeded-200 | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded-300 | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-preseeded-300 | hits        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-preseeded-300 | under100    | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-preseeded-300 | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded-300 | first       | 52.9 / 52.8 / 44.5 / 52.5                     | 51.5 / 56.4 / 52.6 / 57.5                     |     52.65 |      54.5 |    1.85 |   3.51% |
| rapid-preseeded-300 | p95         | 53 / 53 / 52.4 / 53.1                         | 52.7 / 57.7 / 53.4 / 57.6                     |        53 |      55.5 |     2.5 |   4.72% |
| rapid-preseeded-300 | held        | 21.3 / 21 / 20.8 / 23.4                       | 26.9 / 30.7 / 22.1 / 35.9                     |     21.15 |      28.8 |    7.65 |  36.17% |
| rapid-preseeded-300 | blank       | 104.5 / 104.9 / 99.7 / 109.9                  | 105.5 / 113.1 / 111.6 / 114.9                 |     104.7 |    112.35 |    7.65 |   7.31% |
| rapid-preseeded-300 | correct     | 774.2 / 774.1 / 779.5 / 766.7                 | 767.6 / 756.2 / 766.3 / 749.2                 |    774.15 |    761.25 |   -12.9 |  -1.67% |
| rapid-preseeded-300 | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded     | n           | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-preseeded     | hits        | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-preseeded     | under100    | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-preseeded     | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded     | first       | 50.8 / 51.25 / 50.95 / 52.45                  | 51.75 / 54.35 / 50.2 / 52.2                   |      51.1 |     51.98 |    0.88 |   1.72% |
| rapid-preseeded     | p95         | 53 / 53 / 53.1 / 54.4                         | 56 / 80.2 / 55.1 / 58.8                       |     53.05 |      57.4 |    4.35 |    8.2% |
| rapid-preseeded     | held        | 81.2 / 95.5 / 80.6 / 79.9                     | 90.1 / 106.4 / 79.4 / 109.4                   |      80.9 |     98.25 |   17.35 |  21.45% |
| rapid-preseeded     | blank       | 318 / 309 / 322.6 / 343.2                     | 334.4 / 376.4 / 325.5 / 345.5                 |     320.3 |    339.95 |   19.65 |   6.13% |
| rapid-preseeded     | correct     | 1500.8 / 1495.5 / 1496.8 / 1476.9             | 1475.5 / 1417.2 / 1495.1 / 1445.1             |   1496.15 |    1460.3 |  -35.85 |   -2.4% |
| rapid-preseeded     | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded     | starts      | 10 / 10 / 10 / 10                             | 1 / 1 / 1 / 1                                 |        10 |         1 |      -9 |    -90% |
| rapid-preseeded     | releases    | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-preseeded     | predictions | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded     | reads       | 9 / 9 / 9 / 9                                 | 9 / 9 / 9 / 9                                 |         9 |         9 |       0 |      0% |
| rapid-preseeded     | bytes       | 175443264 / 175443264 / 175443264 / 175443264 | 175443264 / 175443264 / 175443264 / 175443264 | 175443264 | 175443264 |       0 |      0% |
| rapid-preseeded     | speculative | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-preseeded     | native      | 695.5 / 696.5 / 704.1 / 708.3                 | 722.6 / 720.7 / 746.6 / 725.6                 |     700.3 |     724.1 |    23.8 |    3.4% |
| rapid-warm-100      | n           | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-warm-100      | hits        | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-warm-100      | under100    | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-warm-100      | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm-100      | first       | 50.95 / 48.15 / 49.5 / 50.2                   | 48.1 / 56.95 / 51.55 / 52.65                  |     49.85 |      52.1 |    2.25 |   4.51% |
| rapid-warm-100      | p95         | 53 / 59.3 / 57.6 / 53.5                       | 56.9 / 66 / 56.9 / 59                         |     55.55 |     57.95 |     2.4 |   4.32% |
| rapid-warm-100      | held        | 38.8 / 33.9 / 35.5 / 34.8                     | 35.1 / 52.2 / 35.8 / 52.4                     |     35.15 |        44 |    8.85 |  25.18% |
| rapid-warm-100      | blank       | 116.2 / 119.5 / 123.6 / 115.9                 | 121.9 / 136 / 124.5 / 128.4                   |    117.85 |    126.45 |     8.6 |    7.3% |
| rapid-warm-100      | correct     | 245 / 246.6 / 240.9 / 249.3                   | 243 / 211.8 / 239.7 / 219.2                   |     245.8 |    229.45 |  -16.35 |  -6.65% |
| rapid-warm-100      | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm-200      | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-warm-200      | hits        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-warm-200      | under100    | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-warm-200      | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm-200      | first       | 51.9 / 50.9 / 43.5 / 52.6                     | 44.2 / 50.8 / 52.7 / 50.7                     |      51.4 |     50.75 |   -0.65 |  -1.26% |
| rapid-warm-200      | p95         | 52.6 / 52.3 / 51.2 / 53.8                     | 51.4 / 51.7 / 53.5 / 51.8                     |     52.45 |     51.75 |    -0.7 |  -1.33% |
| rapid-warm-200      | held        | 23 / 30.9 / 31.2 / 24.6                       | 22.6 / 28.1 / 24.2 / 34.1                     |     27.75 |     26.15 |    -1.6 |  -5.77% |
| rapid-warm-200      | blank       | 103.5 / 93.9 / 85.9 / 107                     | 98.6 / 102.4 / 110.3 / 97                     |      98.7 |     100.5 |     1.8 |   1.82% |
| rapid-warm-200      | correct     | 473.5 / 475.2 / 482.9 / 468.4                 | 478.8 / 469.5 / 465.5 / 468.9                 |    474.35 |     469.2 |   -5.15 |  -1.09% |
| rapid-warm-200      | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm-300      | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-warm-300      | hits        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-warm-300      | under100    | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-warm-300      | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm-300      | first       | 50.6 / 52.9 / 50.5 / 53.5                     | 52 / 57.4 / 53.4 / 55.4                       |     51.75 |      54.4 |    2.65 |   5.12% |
| rapid-warm-300      | p95         | 53.1 / 53.3 / 53.4 / 54.9                     | 52.5 / 58.1 / 53.5 / 57.6                     |     53.35 |     55.55 |     2.2 |   4.12% |
| rapid-warm-300      | held        | 20.6 / 20.9 / 24.5 / 23.5                     | 26.4 / 34.3 / 21.9 / 36.3                     |      22.2 |     30.35 |    8.15 |  36.71% |
| rapid-warm-300      | blank       | 104.4 / 107.7 / 102.9 / 110.1                 | 105.8 / 114.6 / 112 / 110.5                   |    106.05 |    111.25 |     5.2 |    4.9% |
| rapid-warm-300      | correct     | 775 / 771.4 / 772.6 / 766.4                   | 767.8 / 751.1 / 766.1 / 753.2                 |       772 |    759.65 |  -12.35 |   -1.6% |
| rapid-warm-300      | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm          | n           | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-warm          | hits        | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-warm          | under100    | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-warm          | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm          | first       | 51.25 / 51.6 / 49.9 / 52.55                   | 49.8 / 56.95 / 53.05 / 53.4                   |     51.42 |     53.22 |     1.8 |    3.5% |
| rapid-warm          | p95         | 53.1 / 59.3 / 57.6 / 54.9                     | 56.9 / 66 / 56.9 / 59                         |     56.25 |     57.95 |     1.7 |   3.02% |
| rapid-warm          | held        | 82.4 / 85.7 / 91.2 / 82.9                     | 84.1 / 114.6 / 81.9 / 122.8                   |      84.3 |     99.35 |   15.05 |  17.85% |
| rapid-warm          | blank       | 324.1 / 321.1 / 312.4 / 333                   | 326.3 / 353 / 346.8 / 335.9                   |     322.6 |    341.35 |   18.75 |   5.81% |
| rapid-warm          | correct     | 1493.5 / 1493.2 / 1496.4 / 1484.1             | 1489.6 / 1432.4 / 1471.3 / 1441.3             |   1493.35 |    1456.3 |  -37.05 |  -2.48% |
| rapid-warm          | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm          | starts      | 10 / 10 / 10 / 10                             | 1 / 1 / 1 / 1                                 |        10 |         1 |      -9 |    -90% |
| rapid-warm          | releases    | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-warm          | predictions | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm          | reads       | 9 / 9 / 9 / 9                                 | 9 / 9 / 9 / 9                                 |         9 |         9 |       0 |      0% |
| rapid-warm          | bytes       | 175443264 / 175443264 / 175443264 / 175443264 | 175443264 / 175443264 / 175443264 / 175443264 | 175443264 | 175443264 |       0 |      0% |
| rapid-warm          | speculative | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-warm          | native      | 699.2 / 693.8 / 698.4 / 715                   | 723 / 734.3 / 726.9 / 728.5                   |     698.8 |     727.7 |    28.9 |   4.14% |
| rapid-predicted-100 | n           | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-predicted-100 | hits        | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-predicted-100 | under100    | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-predicted-100 | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted-100 | first       | 52.4 / 52.25 / 50.5 / 48.95                   | 47.7 / 59 / 48.85 / 54                        |     51.38 |     51.42 |    0.04 |   0.08% |
| rapid-predicted-100 | p95         | 56.4 / 56.9 / 51.6 / 52.4                     | 48.3 / 66.6 / 60 / 65.9                       |      54.4 |     62.95 |    8.55 |  15.72% |
| rapid-predicted-100 | held        | 35.2 / 33.4 / 42.9 / 38.6                     | 35.1 / 50.8 / 43.4 / 51.7                     |      36.9 |      47.1 |    10.2 |  27.64% |
| rapid-predicted-100 | blank       | 120.1 / 123.4 / 111.3 / 111.6                 | 114.3 / 140.9 / 127.5 / 135.1                 |    115.85 |     131.3 |   15.45 |  13.34% |
| rapid-predicted-100 | correct     | 244.7 / 243.2 / 245.8 / 249.8                 | 250.6 / 208.3 / 229.1 / 213.2                 |    245.25 |    221.15 |   -24.1 |  -9.83% |
| rapid-predicted-100 | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted-200 | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-predicted-200 | hits        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-predicted-200 | under100    | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-predicted-200 | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted-200 | first       | 52.2 / 50.5 / 51.2 / 53.2                     | 52.6 / 51.7 / 52.7 / 50.8                     |      51.7 |     52.15 |    0.45 |   0.87% |
| rapid-predicted-200 | p95         | 52.7 / 52.6 / 52.1 / 53.3                     | 53.3 / 52 / 52.7 / 51.5                       |     52.65 |     52.35 |    -0.3 |  -0.57% |
| rapid-predicted-200 | held        | 22.2 / 27.4 / 26.2 / 23.1                     | 28.7 / 29.9 / 25.3 / 36                       |     24.65 |      29.3 |    4.65 |  18.86% |
| rapid-predicted-200 | blank       | 109.2 / 100.8 / 100.2 / 112.1                 | 105.2 / 99.8 / 108.4 / 93.5                   |       105 |     102.5 |    -2.5 |  -2.38% |
| rapid-predicted-200 | correct     | 468.6 / 471.8 / 473.6 / 464.8                 | 466.1 / 470.3 / 466.3 / 470.5                 |     470.2 |     468.3 |    -1.9 |   -0.4% |
| rapid-predicted-200 | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted-300 | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-predicted-300 | hits        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-predicted-300 | under100    | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-predicted-300 | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted-300 | first       | 51.3 / 52.2 / 52.1 / 51.4                     | 52.8 / 57.4 / 56.7 / 55.4                     |     51.75 |     56.05 |     4.3 |   8.31% |
| rapid-predicted-300 | p95         | 53 / 53.4 / 53 / 51.8                         | 53.2 / 58.3 / 59.4 / 60.7                     |        53 |     58.85 |    5.85 |  11.04% |
| rapid-predicted-300 | held        | 21.1 / 20.9 / 21 / 22.2                       | 22.3 / 33.7 / 31 / 32.2                       |     21.05 |      31.6 |   10.55 |  50.12% |
| rapid-predicted-300 | blank       | 108.3 / 107 / 112.8 / 104.3                   | 112.2 / 115.7 / 109.4 / 118.3                 |    107.65 |    113.95 |     6.3 |   5.85% |
| rapid-predicted-300 | correct     | 770.6 / 772.1 / 766.2 / 773.5                 | 765.5 / 750.6 / 759.6 / 749.5                 |    771.35 |     755.1 |  -16.25 |  -2.11% |
| rapid-predicted-300 | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted     | n           | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-predicted     | hits        | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-predicted     | under100    | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-predicted     | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted     | first       | 52.2 / 51.95 / 51.4 / 51.55                   | 51.75 / 56.65 / 51.55 / 53.45                 |     51.75 |      52.6 |    0.85 |   1.64% |
| rapid-predicted     | p95         | 56.4 / 56.9 / 53 / 53.3                       | 53.3 / 66.6 / 60 / 65.9                       |     54.85 |     62.95 |     8.1 |  14.77% |
| rapid-predicted     | held        | 78.5 / 81.7 / 90.1 / 83.9                     | 86.1 / 114.4 / 99.7 / 119.9                   |      82.8 |    107.05 |   24.25 |  29.29% |
| rapid-predicted     | blank       | 337.6 / 331.2 / 324.3 / 328                   | 331.7 / 356.4 / 345.3 / 346.9                 |     329.6 |     346.1 |    16.5 |   5.01% |
| rapid-predicted     | correct     | 1483.9 / 1487.1 / 1485.6 / 1488.1             | 1482.2 / 1429.2 / 1455 / 1433.2               |   1486.35 |    1444.1 |  -42.25 |  -2.84% |
| rapid-predicted     | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted     | starts      | 10 / 10 / 10 / 10                             | 1 / 1 / 1 / 1                                 |        10 |         1 |      -9 |    -90% |
| rapid-predicted     | releases    | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-predicted     | predictions | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted     | reads       | 9 / 9 / 9 / 9                                 | 9 / 9 / 9 / 9                                 |         9 |         9 |       0 |      0% |
| rapid-predicted     | bytes       | 175443264 / 175443264 / 175443264 / 175443264 | 175443264 / 175443264 / 175443264 / 175443264 | 175443264 | 175443264 |       0 |      0% |
| rapid-predicted     | speculative | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-predicted     | native      | 698.5 / 693.1 / 700 / 711.7                   | 742.1 / 727.1 / 753.8 / 726.8                 |    699.25 |     734.6 |   35.35 |   5.06% |
| idle-work           | starts      | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| idle-work           | releases    | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| idle-work           | predictions | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| idle-work           | reads       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| idle-work           | bytes       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| idle-work           | speculative | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| idle-work           | coverage    | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |       0 |      0% |
| idle-work           | files       | 6 / 6 / 6 / 6                                 | 6 / 6 / 6 / 6                                 |         6 |         6 |       0 |      0% |
| idle-work           | written     | 116999040 / 116999040 / 116999040 / 116999040 | 116999040 / 116999040 / 116999040 / 116999040 | 116999040 | 116999040 |       0 |      0% |
| rapid-automatic-100 | n           | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-automatic-100 | hits        | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-automatic-100 | under100    | 4 / 4 / 4 / 4                                 | 4 / 4 / 4 / 4                                 |         4 |         4 |       0 |      0% |
| rapid-automatic-100 | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic-100 | first       | 50.55 / 51.75 / 52.05 / 54.55                 | 65.75 / 65.2 / 64.95 / 65.9                   |      51.9 |     65.47 |   13.57 |  26.15% |
| rapid-automatic-100 | p95         | 61.8 / 77.2 / 72 / 72.2                       | 74 / 67.5 / 75.2 / 76                         |      72.1 |      74.6 |     2.5 |   3.47% |
| rapid-automatic-100 | held        | 50 / 49.8 / 43.6 / 44.3                       | 62 / 58.7 / 57.4 / 61.3                       |     47.05 |        60 |   12.95 |  27.52% |
| rapid-automatic-100 | blank       | 136.1 / 151.7 / 151.8 / 156.8                 | 178.3 / 168.3 / 177.8 / 174.7                 |    151.75 |    176.25 |    24.5 |  16.14% |
| rapid-automatic-100 | correct     | 213.9 / 198.5 / 204.6 / 198.9                 | 159.7 / 173 / 164.8 / 164                     |    201.75 |     164.4 |  -37.35 | -18.51% |
| rapid-automatic-100 | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic-200 | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-automatic-200 | hits        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-automatic-200 | under100    | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-automatic-200 | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic-200 | first       | 52.5 / 52.4 / 49.2 / 52.5                     | 52.1 / 50.7 / 51.5 / 50.1                     |     52.45 |      51.1 |   -1.35 |  -2.57% |
| rapid-automatic-200 | p95         | 60.1 / 52.6 / 52.4 / 58.8                     | 58.9 / 58.1 / 59.2 / 50.2                     |      55.7 |      58.5 |     2.8 |   5.03% |
| rapid-automatic-200 | held        | 28 / 30.5 / 33.1 / 32.2                       | 33.4 / 31.9 / 34.3 / 29.4                     |     31.35 |     32.65 |     1.3 |   4.15% |
| rapid-automatic-200 | blank       | 113.2 / 105 / 95.6 / 108.4                    | 104.5 / 105 / 104.6 / 99.8                    |     106.7 |    104.55 |   -2.15 |  -2.01% |
| rapid-automatic-200 | correct     | 458.8 / 464.5 / 471.3 / 459.4                 | 462.1 / 463.1 / 461.1 / 470.8                 |    461.95 |     462.6 |    0.65 |   0.14% |
| rapid-automatic-200 | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic-300 | n           | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-automatic-300 | hits        | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-automatic-300 | under100    | 3 / 3 / 3 / 3                                 | 3 / 3 / 3 / 3                                 |         3 |         3 |       0 |      0% |
| rapid-automatic-300 | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic-300 | first       | 52.5 / 52.7 / 50.4 / 52.2                     | 58.7 / 57.9 / 57.4 / 57.6                     |     52.35 |     57.75 |     5.4 |  10.32% |
| rapid-automatic-300 | p95         | 52.6 / 52.9 / 51.1 / 53.3                     | 65.7 / 64.8 / 58.1 / 58.4                     |     52.75 |      61.6 |    8.85 |  16.78% |
| rapid-automatic-300 | held        | 26.9 / 30 / 33.5 / 26.3                       | 38.5 / 39.5 / 37.6 / 40.1                     |     28.45 |        39 |   10.55 |  37.08% |
| rapid-automatic-300 | blank       | 105.5 / 103.3 / 92.9 / 108.4                  | 120.4 / 117.7 / 113 / 112.9                   |     104.4 |    115.35 |   10.95 |  10.49% |
| rapid-automatic-300 | correct     | 767.6 / 766.7 / 773.6 / 765.3                 | 741.1 / 742.8 / 749.4 / 747                   |    767.15 |     744.9 |  -22.25 |   -2.9% |
| rapid-automatic-300 | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic     | n           | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-automatic     | hits        | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-automatic     | under100    | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-automatic     | miss        | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic     | first       | 52.35 / 52.1 / 50.75 / 52.35                  | 61.75 / 58.05 / 58.65 / 58                    |     52.23 |     58.35 |    6.12 |  11.72% |
| rapid-automatic     | p95         | 61.8 / 77.2 / 72 / 72.2                       | 74 / 67.5 / 75.2 / 76                         |      72.1 |      74.6 |     2.5 |   3.47% |
| rapid-automatic     | held        | 104.9 / 110.3 / 110.2 / 102.8                 | 133.9 / 130.1 / 129.3 / 130.8                 |    107.55 |    130.45 |    22.9 |  21.29% |
| rapid-automatic     | blank       | 354.8 / 360 / 340.3 / 373.6                   | 403.2 / 391 / 395.4 / 387.4                   |     357.4 |     393.2 |    35.8 |  10.02% |
| rapid-automatic     | correct     | 1440.3 / 1429.7 / 1449.5 / 1423.6             | 1362.9 / 1378.9 / 1375.3 / 1381.8             |      1435 |    1377.1 |   -57.9 |  -4.03% |
| rapid-automatic     | stale       | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic     | starts      | 10 / 10 / 10 / 10                             | 0 / 0 / 0 / 0                                 |        10 |         0 |     -10 |   -100% |
| rapid-automatic     | releases    | 11 / 11 / 11 / 11                             | 11 / 11 / 11 / 11                             |        11 |        11 |       0 |      0% |
| rapid-automatic     | predictions | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic     | reads       | 10 / 10 / 10 / 10                             | 10 / 10 / 10 / 10                             |        10 |        10 |       0 |      0% |
| rapid-automatic     | bytes       | 194936960 / 194936960 / 194936960 / 194936960 | 194936960 / 194936960 / 194936960 / 194936960 | 194936960 | 194936960 |       0 |      0% |
| rapid-automatic     | speculative | 0 / 0 / 0 / 0                                 | 0 / 0 / 0 / 0                                 |         0 |         0 |       0 |       — |
| rapid-automatic     | native      | 4677.8 / 4270.5 / 4165.8 / 4314.3             | 4982.9 / 4662.2 / 5037 / 5129.3               |    4292.4 |   5009.95 |  717.55 |  16.72% |

</details>

<details>
<summary>Local MCP, parent reuse, retargeting and partial sources</summary>

The agent test uses real local tools, not an online model. `last` measures the last call to a matching paint, `fromStart` includes the ten-second driver, `manual` is the subsequent manual edit. `wins` counts faster authenticated parent reuse in the three new saves. Partial and single-stage controls need not produce a provisional Fit.

| Case           | Metric    | Before runs                               | After runs                                |   Before |    After |      Δ |    Δ % |
| -------------- | --------- | ----------------------------------------- | ----------------------------------------- | -------: | -------: | -----: | -----: |
| mcp-chain      | calls     | 22 / 22 / 22 / 22                         | 22 / 22 / 22 / 22                         |       22 |       22 |      0 |     0% |
| mcp-chain      | paints    | 2 / 2 / 2 / 2                             | 2 / 2 / 2 / 2                             |        2 |        2 |      0 |     0% |
| mcp-chain      | last      | 1993.4 / 1950.9 / 2097.4 / 1946.2         | 1931.4 / 1926.7 / 2040.4 / 2235.8         |  1972.15 |   1985.9 |  13.75 |   0.7% |
| mcp-chain      | manual    | 1783.5 / 1798.1 / 1789.7 / 1875.7         | 1720.2 / 1740.6 / 1768.1 / 1909           |   1793.9 |  1754.35 | -39.55 |  -2.2% |
| mcp-chain      | fromStart | 12399.68 / 12412.77 / 12378.85 / 12377.38 | 12367.09 / 12368.23 / 12452.95 / 12364.97 | 12389.26 | 12367.66 |  -21.6 | -0.17% |
| mcp-chain      | tool      | 9.79 / 10.72 / 9.74 / 10                  | 10.18 / 10.04 / 10.57 / 10.26             |     9.89 |    10.22 |   0.33 |  3.34% |
| partial-parent | first     | 601.5 / 616.3 / 615.1 / 615.9             | 618.1 / 608.6 / 611.4 / 620.5             |    615.5 |   614.75 |  -0.75 | -0.12% |
| partial-parent | native    | 4968.7 / 4767 / 4965.7 / 4868.3           | 5044 / 4719.2 / 4533.1 / 4987             |     4917 |   4853.1 |  -63.9 |  -1.3% |
| partial-parent | noFit     | 4698.5 / 4268.7 / 4784.1 / 4334.7         | 4741.5 / 4377.8 / 4304.1 / 4519.7         |   4516.6 |  4448.75 | -67.85 |  -1.5% |
| point-only     | n         | 2 / 2 / 2 / 2                             | 2 / 2 / 2 / 2                             |        2 |        2 |      0 |     0% |
| point-only     | first     | 926.95 / 946.55 / 955.3 / 958.1           | 942.55 / 980.25 / 958.75 / 948.4          |   950.92 |   953.58 |   2.66 |  0.28% |
| point-only     | native    | 926.95 / 946.55 / 955.3 / 958.1           | 942.55 / 980.25 / 958.75 / 948.4          |   950.92 |   953.58 |   2.66 |  0.28% |
| point-only     | blank     | 219 / 225 / 225 / 227                     | 222 / 233 / 226 / 225                     |      225 |    225.5 |    0.5 |  0.22% |
| blur-only      | n         | 2 / 2 / 2 / 2                             | 2 / 2 / 2 / 2                             |        2 |        2 |      0 |     0% |
| blur-only      | first     | 1185.45 / 1131.6 / 1189.05 / 1130.85      | 1142.15 / 1117 / 1128.4 / 1188.4          |  1158.53 |  1135.28 | -23.25 | -2.01% |
| blur-only      | native    | 1185.45 / 1131.6 / 1189.05 / 1130.85      | 1142.15 / 1117 / 1128.4 / 1188.4          |  1158.53 |  1135.28 | -23.25 | -2.01% |
| blur-only      | blank     | 283 / 269 / 283 / 269                     | 272 / 266 / 269 / 283                     |      276 |    270.5 |   -5.5 | -1.99% |
| fit-transition | ms        | 194.3 / 190.1 / 202.8 / 177.7             | 207.2 / 263 / 220.3 / 368.5               |    192.2 |   241.65 |  49.45 | 25.73% |
| fit-transition | blank     | 170.3 / 167.8 / 178.4 / 156.6             | 187.7 / 242.9 / 200.3 / 345.9             |   169.05 |    221.6 |  52.55 | 31.09% |
| fit-transition | stale     | 0 / 0 / 0 / 0                             | 0 / 0 / 0 / 0                             |        0 |        0 |      0 |      — |
| fit-transition | requests  | 1 / 1 / 1 / 1                             | 1 / 1 / 1 / 1                             |        1 |        1 |      0 |     0% |
| consecutive    | n         | 2 / 2 / 2 / 2                             | 2 / 2 / 2 / 2                             |        2 |        2 |      0 |     0% |
| consecutive    | p95       | 15.6 / 23.2 / 16.3 / 15.8                 | 14.5 / 15.5 / 26.3 / 15.9                 |    16.05 |     15.7 |  -0.35 | -2.18% |
| consecutive    | stale     | 0 / 0 / 0 / 0                             | 0 / 0 / 0 / 0                             |        0 |        0 |      0 |      — |
| consecutive    | blank     | 0 / 0 / 0 / 0                             | 0 / 0 / 0 / 0                             |        0 |        0 |      0 |      — |
| consecutive    | restored  | 1 / 1 / 1 / 1                             | 1 / 1 / 1 / 1                             |        1 |        1 |      0 |     0% |
| depth-saves    | n         | 3 / 3 / 3 / 3                             | 3 / 3 / 3 / 3                             |        3 |        3 |      0 |     0% |
| depth-saves    | save      | 5 / 5.2 / 5.1 / 5.1                       | 5.3 / 4.7 / 5.3 / 4.7                     |      5.1 |        5 |   -0.1 | -1.96% |
| depth-saves    | warm      | 745.6 / 645.3 / 649.9 / 644.7             | 674.7 / 667.1 / 623.5 / 630.7             |    647.6 |    648.9 |    1.3 |   0.2% |
| depth-saves    | fresh     | 653.5 / 588.4 / 589.5 / 618.1             | 594.3 / 600 / 606.4 / 673.7               |    603.8 |    603.2 |   -0.6 |  -0.1% |
| depth-saves    | wins      | 0 / 0 / 0 / 1                             | 0 / 0 / 0 / 1                             |        0 |        0 |      0 |      — |
| depth-saves    | equal     | 3 / 3 / 3 / 3                             | 3 / 3 / 3 / 3                             |        3 |        3 |      0 |     0% |

</details>

<details>
<summary>HDR image and histogram</summary>

Each paced and continuous case has 40 opportunities. Pooled mode rows sum feedback and take medians of the case percentiles. The `hz` rows use the separate one-second equal-span trajectory, actual distinct inputs and independently deduplicated image and histogram updates. Late responses are outside that second.

| Case                        | Metric     | Before runs                       | After runs                        |  Before |   After |      Δ |     Δ % |
| --------------------------- | ---------- | --------------------------------- | --------------------------------- | ------: | ------: | -----: | ------: |
| paced-fit-Exposure          | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Exposure          | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Exposure          | p50        | 43.25 / 42.4 / 42.45 / 42.6       | 42.4 / 42.2 / 42.45 / 42.8        |   42.53 |   42.42 |  -0.11 |  -0.26% |
| paced-fit-Exposure          | p95        | 48.8 / 46.8 / 47.6 / 44.1         | 47.6 / 46 / 48 / 48.4             |    47.2 |    47.8 |    0.6 |   1.27% |
| paced-fit-Exposure          | curve95    | 48.8 / 46.8 / 47.6 / 44.1         | 47.6 / 46 / 48 / 49.8             |    47.2 |    47.8 |    0.6 |   1.27% |
| paced-fit-Exposure          | refine     | 20.3 / 40.5 / 17.5 / 17.4         | 17.9 / 16.8 / 42.7 / 18.6         |    18.9 |   18.25 |  -0.65 |  -3.44% |
| paced-fit-Exposure          | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-fit-Exposure     | images     | 9 / 11 / 11 / 10                  | 10 / 10 / 11 / 10                 |    10.5 |      10 |   -0.5 |  -4.76% |
| continuous-fit-Exposure     | curves     | 9 / 11 / 11 / 10                  | 10 / 10 / 11 / 10                 |    10.5 |      10 |   -0.5 |  -4.76% |
| continuous-fit-Exposure     | p50        | 56.5 / 56.3 / 58.5 / 56           | 55.95 / 56.5 / 56.1 / 55.1        |    56.4 |   56.03 |  -0.37 |  -0.66% |
| continuous-fit-Exposure     | p95        | 71.3 / 64.9 / 84.1 / 64.6         | 64.6 / 68.9 / 65 / 71.1           |    68.1 |   66.95 |  -1.15 |  -1.69% |
| continuous-fit-Exposure     | curve95    | 71.3 / 64.9 / 84.1 / 64.6         | 64.6 / 68.9 / 65 / 71.1           |    68.1 |   66.95 |  -1.15 |  -1.69% |
| continuous-fit-Exposure     | refine     | 17.5 / 10.3 / 10.4 / 9.9          | 17.8 / 10 / 10.1 / 17             |   10.35 |   13.55 |    3.2 |  30.92% |
| continuous-fit-Exposure     | drain      | 39.4 / 45.3 / 59.1 / 46.7         | 45.6 / 59.2 / 37.3 / 50.8         |      46 |    48.2 |    2.2 |   4.78% |
| continuous-fit-Exposure     | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-fit-Contrast          | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Contrast          | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Contrast          | p50        | 42.1 / 42.15 / 41.85 / 42.1       | 42.1 / 42.1 / 42.15 / 42.15       |    42.1 |   42.13 |   0.03 |   0.07% |
| paced-fit-Contrast          | p95        | 46.2 / 43 / 43.5 / 43.2           | 43.5 / 46.6 / 47.6 / 44.1         |   43.35 |   45.35 |      2 |   4.61% |
| paced-fit-Contrast          | curve95    | 46.2 / 43 / 43.5 / 43.2           | 43.5 / 46.6 / 47.6 / 44.1         |   43.35 |   45.35 |      2 |   4.61% |
| paced-fit-Contrast          | refine     | 15.8 / 16.8 / 25.5 / 17           | 17.1 / 17 / 16.1 / 19.1           |    16.9 |   17.05 |   0.15 |   0.89% |
| paced-fit-Contrast          | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-fit-Contrast     | images     | 10 / 11 / 11 / 11                 | 10 / 11 / 10 / 10                 |      11 |      10 |     -1 |  -9.09% |
| continuous-fit-Contrast     | curves     | 10 / 11 / 11 / 11                 | 10 / 11 / 10 / 10                 |      11 |      10 |     -1 |  -9.09% |
| continuous-fit-Contrast     | p50        | 51.2 / 55 / 54.6 / 55.5           | 55.2 / 50.2 / 54.35 / 54.75       |    54.8 |   54.55 |  -0.25 |  -0.46% |
| continuous-fit-Contrast     | p95        | 82.2 / 56 / 64.8 / 70.9           | 76.9 / 56.2 / 79.7 / 56.5         |   67.85 |    66.7 |  -1.15 |  -1.69% |
| continuous-fit-Contrast     | curve95    | 82.2 / 56 / 64.8 / 70.9           | 76.9 / 56.2 / 79.7 / 56.5         |   67.85 |    66.7 |  -1.15 |  -1.69% |
| continuous-fit-Contrast     | refine     | 16.1 / 10.6 / 9.8 / 17            | 10.3 / 17.5 / 16.5 / 10.3         |   13.35 |    13.4 |   0.05 |   0.37% |
| continuous-fit-Contrast     | drain      | 45.9 / 45.1 / 45.4 / 48.8         | 51.4 / 45.1 / 54.7 / 36.7         |   45.65 |   48.25 |    2.6 |    5.7% |
| continuous-fit-Contrast     | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-fit-Highlights        | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Highlights        | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Highlights        | p50        | 42.25 / 42 / 42 / 42              | 42.15 / 42 / 42.2 / 41.95         |      42 |   42.08 |   0.08 |   0.19% |
| paced-fit-Highlights        | p95        | 44.2 / 42.9 / 43.9 / 42.6         | 43.9 / 43.7 / 46 / 42.8           |    43.4 |    43.8 |    0.4 |   0.92% |
| paced-fit-Highlights        | curve95    | 44.2 / 42.9 / 43.9 / 42.6         | 43.9 / 43.7 / 46 / 42.8           |    43.4 |    43.8 |    0.4 |   0.92% |
| paced-fit-Highlights        | refine     | 15.7 / 16.9 / 16.7 / 17.3         | 18 / 17.6 / 18.4 / 16.1           |    16.8 |    17.8 |      1 |   5.95% |
| paced-fit-Highlights        | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-fit-Highlights   | images     | 10 / 10 / 10 / 10                 | 10 / 10 / 10 / 10                 |      10 |      10 |      0 |      0% |
| continuous-fit-Highlights   | curves     | 10 / 10 / 10 / 10                 | 10 / 10 / 10 / 10                 |      10 |      10 |      0 |      0% |
| continuous-fit-Highlights   | p50        | 54.1 / 54.4 / 53.6 / 54.3         | 54.1 / 49.7 / 54.95 / 52.15       |    54.2 |   53.13 |  -1.07 |  -1.97% |
| continuous-fit-Highlights   | p95        | 80.4 / 55.5 / 67.5 / 56           | 55.4 / 56.1 / 55.9 / 56.2         |   61.75 |      56 |  -5.75 |  -9.31% |
| continuous-fit-Highlights   | curve95    | 80.4 / 58.2 / 67.5 / 56           | 55.4 / 56.1 / 55.9 / 56.2         |   62.85 |      56 |  -6.85 |  -10.9% |
| continuous-fit-Highlights   | refine     | 16.5 / 9.5 / 17.3 / 16.9          | 17.1 / 16.7 / 17.6 / 16.6         |    16.7 |    16.9 |    0.2 |    1.2% |
| continuous-fit-Highlights   | drain      | 37.4 / 36.1 / 44.5 / 37.6         | 36.9 / 43.9 / 37 / 36.4           |    37.5 |   36.95 |  -0.55 |  -1.47% |
| continuous-fit-Highlights   | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-fit-Shadows           | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Shadows           | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Shadows           | p50        | 42 / 42 / 42 / 42.05              | 42 / 42 / 42 / 41.9               |      42 |      42 |      0 |      0% |
| paced-fit-Shadows           | p95        | 43.8 / 42.9 / 43.3 / 43           | 42.7 / 43.6 / 42.3 / 43.9         |   43.15 |   43.15 |      0 |      0% |
| paced-fit-Shadows           | curve95    | 43.8 / 42.9 / 43.3 / 43           | 42.7 / 43.6 / 42.3 / 43.9         |   43.15 |   43.15 |      0 |      0% |
| paced-fit-Shadows           | refine     | 16.8 / 16.1 / 16.5 / 17.3         | 15.5 / 16.1 / 17.6 / 17.6         |   16.65 |   16.85 |    0.2 |    1.2% |
| paced-fit-Shadows           | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-fit-Shadows      | images     | 10 / 10 / 10 / 10                 | 10 / 10 / 10 / 10                 |      10 |      10 |      0 |      0% |
| continuous-fit-Shadows      | curves     | 10 / 10 / 10 / 10                 | 10 / 10 / 10 / 10                 |      10 |      10 |      0 |      0% |
| continuous-fit-Shadows      | p50        | 50.35 / 55.15 / 54.7 / 52.75      | 51.8 / 49.85 / 54.6 / 53.7        |   53.73 |   52.75 |  -0.98 |  -1.82% |
| continuous-fit-Shadows      | p95        | 54.8 / 82 / 58.3 / 66.3           | 72.1 / 55.9 / 79 / 83.1           |    62.3 |   75.55 |  13.25 |  21.27% |
| continuous-fit-Shadows      | curve95    | 54.8 / 82 / 58.3 / 66.3           | 72.1 / 60.2 / 79 / 83.1           |    62.3 |   75.55 |  13.25 |  21.27% |
| continuous-fit-Shadows      | refine     | 17.3 / 16.7 / 16.8 / 17.2         | 17 / 9.8 / 17 / 15.6              |      17 |    16.3 |   -0.7 |  -4.12% |
| continuous-fit-Shadows      | drain      | 35.1 / 54.3 / 38 / 47.8           | 54.6 / 36.3 / 53.7 / 40           |    42.9 |   46.85 |   3.95 |   9.21% |
| continuous-fit-Shadows      | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-fit-Whites            | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Whites            | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Whites            | p50        | 42 / 42.1 / 42 / 42               | 42 / 42.1 / 42 / 42.1             |      42 |   42.05 |   0.05 |   0.12% |
| paced-fit-Whites            | p95        | 47.1 / 42.9 / 43.9 / 43.5         | 44.1 / 43.1 / 43.1 / 48.2         |    43.7 |    43.6 |   -0.1 |  -0.23% |
| paced-fit-Whites            | curve95    | 47.1 / 42.9 / 45.1 / 43.5         | 44.1 / 43.1 / 43.1 / 48.2         |    44.3 |    43.6 |   -0.7 |  -1.58% |
| paced-fit-Whites            | refine     | 17 / 16.6 / 15.3 / 16.8           | 16.8 / 16.9 / 17.4 / 21.5         |    16.7 |   17.15 |   0.45 |   2.69% |
| paced-fit-Whites            | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-fit-Whites       | images     | 10 / 10 / 11 / 10                 | 10 / 10 / 10 / 11                 |      10 |      10 |      0 |      0% |
| continuous-fit-Whites       | curves     | 10 / 10 / 11 / 10                 | 10 / 10 / 10 / 11                 |      10 |      10 |      0 |      0% |
| continuous-fit-Whites       | p50        | 54.75 / 52.6 / 54.5 / 52.35       | 50.25 / 54.05 / 54.8 / 49.9       |   53.55 |   52.15 |   -1.4 |  -2.61% |
| continuous-fit-Whites       | p95        | 82.4 / 56 / 66.4 / 55.2           | 55.2 / 55.1 / 55.5 / 66.7         |    61.2 |   55.35 |  -5.85 |  -9.56% |
| continuous-fit-Whites       | curve95    | 82.4 / 56 / 66.4 / 58.9           | 58.2 / 55.1 / 55.5 / 66.7         |   62.65 |   56.85 |   -5.8 |  -9.26% |
| continuous-fit-Whites       | refine     | 17.5 / 16.9 / 16.7 / 17.4         | 10 / 17 / 17.1 / 16.8             |   17.15 |    16.9 |  -0.25 |  -1.46% |
| continuous-fit-Whites       | drain      | 45.2 / 36.2 / 62.3 / 37.5         | 37.3 / 36.9 / 36.7 / 62.1         |   41.35 |    37.1 |  -4.25 | -10.28% |
| continuous-fit-Whites       | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-fit-Blacks            | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Blacks            | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Blacks            | p50        | 42.1 / 42 / 42.1 / 42             | 42 / 42.1 / 42 / 42.1             |   42.05 |   42.05 |      0 |      0% |
| paced-fit-Blacks            | p95        | 46.2 / 43.1 / 43.3 / 42.5         | 42.5 / 43.6 / 42.8 / 43.9         |    43.2 |    43.2 |      0 |      0% |
| paced-fit-Blacks            | curve95    | 46.2 / 43.1 / 43.3 / 42.5         | 42.5 / 43.6 / 42.8 / 43.9         |    43.2 |    43.2 |      0 |      0% |
| paced-fit-Blacks            | refine     | 18.8 / 16.7 / 16.9 / 16.6         | 18.1 / 17.3 / 17.7 / 16.8         |    16.8 |    17.5 |    0.7 |   4.17% |
| paced-fit-Blacks            | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-fit-Blacks       | images     | 10 / 10 / 10 / 10                 | 10 / 10 / 10 / 11                 |      10 |      10 |      0 |      0% |
| continuous-fit-Blacks       | curves     | 10 / 10 / 10 / 10                 | 10 / 10 / 10 / 11                 |      10 |      10 |      0 |      0% |
| continuous-fit-Blacks       | p50        | 51.95 / 54.5 / 53.7 / 54.75       | 48.4 / 48.9 / 54.65 / 55.2        |    54.1 |   51.77 |  -2.33 |  -4.31% |
| continuous-fit-Blacks       | p95        | 63.5 / 82.2 / 77.8 / 73.1         | 55 / 55.6 / 79.2 / 59.3           |   75.45 |   57.45 |    -18 | -23.86% |
| continuous-fit-Blacks       | curve95    | 63.5 / 82.2 / 77.8 / 73.1         | 55 / 59.7 / 79.2 / 59.3           |   75.45 |    59.5 | -15.95 | -21.14% |
| continuous-fit-Blacks       | refine     | 9.5 / 16.7 / 17.2 / 17.1          | 17.1 / 17.6 / 17.1 / 16.5         |    16.9 |    17.1 |    0.2 |   1.18% |
| continuous-fit-Blacks       | drain      | 37.5 / 45.7 / 46.5 / 46.6         | 36.3 / 36.6 / 45.6 / 55.1         |    46.1 |    41.1 |     -5 | -10.85% |
| continuous-fit-Blacks       | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-fit-Temperature       | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Temperature       | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Temperature       | p50        | 42.1 / 42 / 42 / 42.1             | 42 / 42.1 / 42.1 / 42.1           |   42.05 |    42.1 |   0.05 |   0.12% |
| paced-fit-Temperature       | p95        | 43.6 / 42.9 / 43.2 / 43.6         | 43.5 / 43.4 / 42.2 / 43.2         |    43.4 |    43.3 |   -0.1 |  -0.23% |
| paced-fit-Temperature       | curve95    | 43.6 / 42.9 / 43.2 / 43.6         | 43.5 / 43.4 / 42.2 / 43.2         |    43.4 |    43.3 |   -0.1 |  -0.23% |
| paced-fit-Temperature       | refine     | 17.9 / 34.5 / 17.6 / 17.5         | 18.8 / 41.4 / 41.4 / 34.7         |   17.75 |   38.05 |   20.3 | 114.37% |
| paced-fit-Temperature       | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-fit-Temperature  | images     | 10 / 10 / 11 / 10                 | 10 / 10 / 10 / 10                 |      10 |      10 |      0 |      0% |
| continuous-fit-Temperature  | curves     | 10 / 10 / 11 / 10                 | 10 / 9 / 10 / 10                  |      10 |      10 |      0 |      0% |
| continuous-fit-Temperature  | p50        | 47.15 / 48 / 46.6 / 50            | 51.45 / 46.5 / 47.6 / 47.1        |   47.58 |   47.35 |  -0.23 |  -0.48% |
| continuous-fit-Temperature  | p95        | 77.4 / 55.8 / 54.4 / 55.3         | 55.8 / 65.6 / 55.2 / 55.2         |   55.55 |    55.5 |  -0.05 |  -0.09% |
| continuous-fit-Temperature  | curve95    | 77.4 / 55.8 / 54.4 / 55.3         | 55.8 / 62.5 / 55.2 / 55.2         |   55.55 |    55.5 |  -0.05 |  -0.09% |
| continuous-fit-Temperature  | refine     | 16.5 / 16.8 / 15.8 / 17           | 16.8 / 17.1 / 16.9 / 17.5         |   16.65 |      17 |   0.35 |    2.1% |
| continuous-fit-Temperature  | drain      | 38 / 45.1 / 47.6 / 36.8           | 36.8 / 37.5 / 37 / 36.6           |   41.55 |    36.9 |  -4.65 | -11.19% |
| continuous-fit-Temperature  | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-fit-Tint              | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Tint              | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-fit-Tint              | p50        | 42.1 / 42 / 42 / 42               | 42 / 42.1 / 42 / 42               |      42 |      42 |      0 |      0% |
| paced-fit-Tint              | p95        | 42.4 / 44.5 / 42.5 / 42.4         | 42.3 / 43.5 / 42.9 / 43.2         |   42.45 |   43.05 |    0.6 |   1.41% |
| paced-fit-Tint              | curve95    | 42.4 / 44.5 / 42.5 / 42.4         | 42.3 / 43.5 / 42.9 / 43.2         |   42.45 |   43.05 |    0.6 |   1.41% |
| paced-fit-Tint              | refine     | 16.6 / 17.1 / 17.5 / 17.3         | 17.5 / 16.1 / 16.5 / 16.9         |    17.2 |    16.7 |   -0.5 |  -2.91% |
| paced-fit-Tint              | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-fit-Tint         | images     | 11 / 10 / 10 / 11                 | 10 / 10 / 10 / 10                 |    10.5 |      10 |   -0.5 |  -4.76% |
| continuous-fit-Tint         | curves     | 11 / 10 / 10 / 11                 | 10 / 10 / 10 / 10                 |    10.5 |      10 |   -0.5 |  -4.76% |
| continuous-fit-Tint         | p50        | 53.2 / 49.65 / 53.65 / 48.4       | 47.7 / 47.85 / 47 / 49.25         |   51.42 |   47.78 |  -3.64 |  -7.08% |
| continuous-fit-Tint         | p95        | 58.4 / 55.3 / 55.6 / 68.3         | 55.7 / 56.3 / 55.6 / 55.2         |      57 |   55.65 |  -1.35 |  -2.37% |
| continuous-fit-Tint         | curve95    | 58.4 / 55.3 / 60.1 / 68.3         | 55.7 / 56.3 / 55.6 / 55.2         |   59.25 |   55.65 |   -3.6 |  -6.08% |
| continuous-fit-Tint         | refine     | 16.4 / 16.7 / 17.1 / 16           | 17 / 17.4 / 16.6 / 16.9           |   16.55 |   16.95 |    0.4 |   2.42% |
| continuous-fit-Tint         | drain      | 53.4 / 36.2 / 39.2 / 61.6         | 36.6 / 37.7 / 37.4 / 37           |    46.3 |    37.2 |   -9.1 | -19.65% |
| continuous-fit-Tint         | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-100%-Exposure         | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Exposure         | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Exposure         | p50        | 33.7 / 33.6 / 33.7 / 33.8         | 33.6 / 33.7 / 33.7 / 33.65        |    33.7 |   33.67 |  -0.03 |  -0.09% |
| paced-100%-Exposure         | p95        | 35.2 / 34.4 / 34.2 / 35.4         | 35.2 / 34.8 / 34.7 / 34.9         |    34.8 |   34.85 |   0.05 |   0.14% |
| paced-100%-Exposure         | curve95    | 35.2 / 34.4 / 34.2 / 35.4         | 35.2 / 34.8 / 34.7 / 34.9         |    34.8 |   34.85 |   0.05 |   0.14% |
| paced-100%-Exposure         | refine     | 16.7 / 16.8 / 17.1 / 17.1         | 17.2 / 16.3 / 17.2 / 17.1         |   16.95 |   17.15 |    0.2 |   1.18% |
| paced-100%-Exposure         | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-100%-Exposure    | images     | 14 / 13 / 13 / 14                 | 14 / 14 / 14 / 14                 |    13.5 |      14 |    0.5 |    3.7% |
| continuous-100%-Exposure    | curves     | 14 / 11 / 11 / 14                 | 14 / 12 / 14 / 13                 |    12.5 |    13.5 |      1 |      8% |
| continuous-100%-Exposure    | p50        | 46.3 / 46.6 / 46.8 / 46.25        | 46.65 / 46.05 / 46.5 / 46.8       |   46.45 |   46.58 |   0.13 |   0.28% |
| continuous-100%-Exposure    | p95        | 47.2 / 69.7 / 60.3 / 76           | 48.3 / 67.5 / 57.6 / 48.9         |      65 |   53.25 | -11.75 | -18.08% |
| continuous-100%-Exposure    | curve95    | 47.2 / 64.3 / 48.2 / 76           | 48.3 / 52.1 / 57.6 / 48.9         |   56.25 |    50.5 |  -5.75 | -10.22% |
| continuous-100%-Exposure    | refine     | 17.2 / 17.2 / 16.1 / 18.7         | 15.5 / 17.2 / 17.1 / 11.1         |    17.2 |    16.3 |   -0.9 |  -5.23% |
| continuous-100%-Exposure    | drain      | 28.1 / 28.8 / 29.5 / 26.8         | 37.3 / 35.8 / 36.5 / 31.9         |   28.45 |   36.15 |    7.7 |  27.07% |
| continuous-100%-Exposure    | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-100%-Contrast         | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Contrast         | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Contrast         | p50        | 33.7 / 33.7 / 33.75 / 33.75       | 33.7 / 33.7 / 33.7 / 33.75        |   33.73 |    33.7 |  -0.03 |  -0.09% |
| paced-100%-Contrast         | p95        | 34.5 / 34.6 / 34.8 / 35.3         | 35.3 / 35.3 / 34.6 / 34.3         |    34.7 |   34.95 |   0.25 |   0.72% |
| paced-100%-Contrast         | curve95    | 34.5 / 34.6 / 34.8 / 35.3         | 35.3 / 35.3 / 34.6 / 34.3         |    34.7 |   34.95 |   0.25 |   0.72% |
| paced-100%-Contrast         | refine     | 17.3 / 16.4 / 16.7 / 17.3         | 16.8 / 17 / 40.5 / 18.1           |      17 |   17.55 |   0.55 |   3.24% |
| paced-100%-Contrast         | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-100%-Contrast    | images     | 13 / 14 / 15 / 14                 | 15 / 15 / 14 / 13                 |      14 |    14.5 |    0.5 |   3.57% |
| continuous-100%-Contrast    | curves     | 13 / 14 / 15 / 14                 | 15 / 15 / 14 / 12                 |      14 |    14.5 |    0.5 |   3.57% |
| continuous-100%-Contrast    | p50        | 46.9 / 46.75 / 45.9 / 45.85       | 39.8 / 44.4 / 46.55 / 46.8        |   46.33 |   45.47 |  -0.86 |  -1.86% |
| continuous-100%-Contrast    | p95        | 67 / 49.1 / 47.6 / 48.4           | 73.1 / 56.3 / 47.5 / 74           |   48.75 |    64.7 |  15.95 |  32.72% |
| continuous-100%-Contrast    | curve95    | 67 / 49.1 / 47.6 / 49.8           | 73.1 / 56.3 / 47.5 / 74           |   49.45 |    64.7 |  15.25 |  30.84% |
| continuous-100%-Contrast    | refine     | 16 / 16.9 / 17.4 / 17.2           | 17.4 / 17.6 / 16.6 / 17.4         |   17.05 |    17.4 |   0.35 |   2.05% |
| continuous-100%-Contrast    | drain      | 28.1 / 29 / 36 / 28.6             | 36.9 / 36.6 / 28.8 / 28.5         |    28.8 |    32.7 |    3.9 |  13.54% |
| continuous-100%-Contrast    | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-100%-Highlights       | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Highlights       | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Highlights       | p50        | 33.8 / 33.7 / 33.6 / 33.65        | 33.7 / 33.7 / 33.7 / 33.7         |   33.67 |    33.7 |   0.03 |   0.09% |
| paced-100%-Highlights       | p95        | 34.5 / 34.6 / 34.6 / 35           | 35.3 / 35.2 / 34.4 / 34.8         |    34.6 |      35 |    0.4 |   1.16% |
| paced-100%-Highlights       | curve95    | 34.5 / 34.6 / 34.6 / 35           | 35.3 / 35.2 / 34.4 / 34.8         |    34.6 |      35 |    0.4 |   1.16% |
| paced-100%-Highlights       | refine     | 17.2 / 42.5 / 17.2 / 16.6         | 16.8 / 17.2 / 17 / 16.9           |    17.2 |   16.95 |  -0.25 |  -1.45% |
| paced-100%-Highlights       | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-100%-Highlights  | images     | 15 / 14 / 14 / 13                 | 14 / 13 / 13 / 14                 |      14 |    13.5 |   -0.5 |  -3.57% |
| continuous-100%-Highlights  | curves     | 15 / 13 / 14 / 13                 | 14 / 13 / 13 / 14                 |    13.5 |    13.5 |      0 |      0% |
| continuous-100%-Highlights  | p50        | 46.6 / 46.7 / 44.8 / 47.2         | 46.8 / 46.5 / 47.2 / 46.4         |   46.65 |   46.65 |      0 |      0% |
| continuous-100%-Highlights  | p95        | 56.6 / 71.6 / 58 / 72.3           | 48.6 / 74.6 / 71.7 / 50.3         |    64.8 |      61 |   -3.8 |  -5.86% |
| continuous-100%-Highlights  | curve95    | 56.6 / 71.6 / 58 / 72.3           | 48.6 / 74.6 / 71.7 / 50.3         |    64.8 |      61 |   -3.8 |  -5.86% |
| continuous-100%-Highlights  | refine     | 16.5 / 17.1 / 16.3 / 17.4         | 17.4 / 17.9 / 16.6 / 16.7         |    16.8 |   17.05 |   0.25 |   1.49% |
| continuous-100%-Highlights  | drain      | 42.9 / 36.3 / 29.8 / 30.1         | 29.2 / 28.6 / 28.5 / 38.7         |    33.2 |    28.9 |   -4.3 | -12.95% |
| continuous-100%-Highlights  | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-100%-Shadows          | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Shadows          | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Shadows          | p50        | 33.5 / 33.6 / 33.7 / 33.7         | 33.8 / 33.7 / 33.7 / 33.7         |   33.65 |    33.7 |   0.05 |   0.15% |
| paced-100%-Shadows          | p95        | 34.2 / 34.5 / 34.1 / 35.2         | 34.7 / 35.3 / 33.8 / 35.5         |   34.35 |      35 |   0.65 |   1.89% |
| paced-100%-Shadows          | curve95    | 34.2 / 34.5 / 34.1 / 35.2         | 34.7 / 35.3 / 33.8 / 35.5         |   34.35 |      35 |   0.65 |   1.89% |
| paced-100%-Shadows          | refine     | 17.4 / 17.4 / 16 / 17.3           | 16.6 / 17.4 / 16.9 / 16.7         |   17.35 |    16.8 |  -0.55 |  -3.17% |
| paced-100%-Shadows          | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-100%-Shadows     | images     | 14 / 14 / 14 / 14                 | 13 / 15 / 14 / 14                 |      14 |      14 |      0 |      0% |
| continuous-100%-Shadows     | curves     | 14 / 14 / 14 / 14                 | 12 / 15 / 14 / 14                 |      14 |      14 |      0 |      0% |
| continuous-100%-Shadows     | p50        | 46.5 / 46.95 / 46.15 / 46.75      | 45.7 / 46.3 / 46.7 / 46.15        |   46.63 |   46.22 |  -0.41 |  -0.88% |
| continuous-100%-Shadows     | p95        | 48.6 / 48.7 / 47.7 / 55           | 70.6 / 49.8 / 48.2 / 74.1         |   48.65 |    60.2 |  11.55 |  23.74% |
| continuous-100%-Shadows     | curve95    | 48.6 / 48.7 / 47.7 / 55           | 70.6 / 49.8 / 48.2 / 74.1         |   48.65 |    60.2 |  11.55 |  23.74% |
| continuous-100%-Shadows     | refine     | 17.6 / 17.8 / 17.8 / 18.1         | 17.7 / 17.5 / 16.7 / 17.6         |    17.8 |   17.55 |  -0.25 |   -1.4% |
| continuous-100%-Shadows     | drain      | 33.1 / 28.3 / 28.4 / 37.2         | 30.5 / 44.3 / 29.3 / 39.6         |   30.75 |   35.05 |    4.3 |  13.98% |
| continuous-100%-Shadows     | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-100%-Whites           | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Whites           | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Whites           | p50        | 33.6 / 33.7 / 33.65 / 33.65       | 33.75 / 33.7 / 33.7 / 33.75       |   33.65 |   33.73 |   0.08 |   0.24% |
| paced-100%-Whites           | p95        | 35.2 / 34.1 / 34.7 / 35           | 35.2 / 33.9 / 34.6 / 35.7         |   34.85 |    34.9 |   0.05 |   0.14% |
| paced-100%-Whites           | curve95    | 35.2 / 34.1 / 34.7 / 35           | 35.2 / 33.9 / 34.6 / 35.7         |   34.85 |    34.9 |   0.05 |   0.14% |
| paced-100%-Whites           | refine     | 17.8 / 17.3 / 15.7 / 15.7         | 17.6 / 18 / 17.2 / 17.1           |    16.5 |    17.4 |    0.9 |   5.45% |
| paced-100%-Whites           | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-100%-Whites      | images     | 15 / 14 / 14 / 14                 | 15 / 14 / 14 / 15                 |      14 |    14.5 |    0.5 |   3.57% |
| continuous-100%-Whites      | curves     | 15 / 14 / 12 / 12                 | 15 / 14 / 13 / 15                 |      13 |    14.5 |    1.5 |  11.54% |
| continuous-100%-Whites      | p50        | 41.8 / 46.55 / 46.65 / 46.3       | 41.8 / 45.45 / 46.45 / 45.9       |   46.42 |   45.67 |  -0.75 |  -1.62% |
| continuous-100%-Whites      | p95        | 74.8 / 64.9 / 56.6 / 52.2         | 47.6 / 69.8 / 64.7 / 47.5         |   60.75 |   56.15 |   -4.6 |  -7.57% |
| continuous-100%-Whites      | curve95    | 74.8 / 64.9 / 49.2 / 47.7         | 47.6 / 69.8 / 64.7 / 47.5         |   57.05 |   56.15 |   -0.9 |  -1.58% |
| continuous-100%-Whites      | refine     | 17.9 / 17.7 / 17.7 / 17.5         | 14.8 / 16.4 / 17.1 / 14.7         |    17.7 |    15.6 |   -2.1 | -11.86% |
| continuous-100%-Whites      | drain      | 36.2 / 29.2 / 33 / 28.2           | 37.4 / 44 / 31.9 / 28.9           |    31.1 |   34.65 |   3.55 |  11.41% |
| continuous-100%-Whites      | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-100%-Blacks           | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Blacks           | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Blacks           | p50        | 33.7 / 33.7 / 33.7 / 33.7         | 33.8 / 33.65 / 33.7 / 33.8        |    33.7 |   33.75 |   0.05 |   0.15% |
| paced-100%-Blacks           | p95        | 34.4 / 34.6 / 34.6 / 34.1         | 35.4 / 35.6 / 34 / 35.6           |    34.5 |    35.5 |      1 |    2.9% |
| paced-100%-Blacks           | curve95    | 34.4 / 34.6 / 34.6 / 34.1         | 35.4 / 35.6 / 34 / 35.6           |    34.5 |    35.5 |      1 |    2.9% |
| paced-100%-Blacks           | refine     | 16.4 / 17.2 / 17.1 / 17.1         | 18.7 / 16.8 / 17.1 / 17           |    17.1 |   17.05 |  -0.05 |  -0.29% |
| paced-100%-Blacks           | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-100%-Blacks      | images     | 14 / 14 / 14 / 14                 | 14 / 15 / 14 / 13                 |      14 |      14 |      0 |      0% |
| continuous-100%-Blacks      | curves     | 14 / 14 / 13 / 14                 | 14 / 15 / 14 / 13                 |      14 |      14 |      0 |      0% |
| continuous-100%-Blacks      | p50        | 46.4 / 46.4 / 47.15 / 44.65       | 45.85 / 45.9 / 47.1 / 46.7        |    46.4 |    46.3 |   -0.1 |  -0.22% |
| continuous-100%-Blacks      | p95        | 48.2 / 48.7 / 48.1 / 49.9         | 63.5 / 48.3 / 48.2 / 72.5         |   48.45 |    55.9 |   7.45 |  15.38% |
| continuous-100%-Blacks      | curve95    | 50.1 / 48.7 / 48.1 / 49.9         | 63.5 / 48.3 / 48.2 / 72.5         |    49.3 |    55.9 |    6.6 |  13.39% |
| continuous-100%-Blacks      | refine     | 15.9 / 17.2 / 16.5 / 17.7         | 17.8 / 17.5 / 16.4 / 16.9         |   16.85 |    17.2 |   0.35 |   2.08% |
| continuous-100%-Blacks      | drain      | 28.3 / 28 / 30.5 / 45.7           | 31 / 36.9 / 29 / 37.1             |    29.4 |   33.95 |   4.55 |  15.48% |
| continuous-100%-Blacks      | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-100%-Temperature      | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Temperature      | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Temperature      | p50        | 33.6 / 33.7 / 33.7 / 33.6         | 32.4 / 32.65 / 33.7 / 33.65       |   33.65 |   33.15 |   -0.5 |  -1.49% |
| paced-100%-Temperature      | p95        | 34.3 / 34.7 / 34.4 / 35.2         | 33.9 / 34.2 / 33.9 / 34           |   34.55 |   33.95 |   -0.6 |  -1.74% |
| paced-100%-Temperature      | curve95    | 34.3 / 34.7 / 34.4 / 35.6         | 33.9 / 34.2 / 33.9 / 34           |   34.55 |   33.95 |   -0.6 |  -1.74% |
| paced-100%-Temperature      | refine     | 17.1 / 18.4 / 17.6 / 41.5         | 18.4 / 17.4 / 17.9 / 17.3         |      18 |   17.65 |  -0.35 |  -1.94% |
| paced-100%-Temperature      | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-100%-Temperature | images     | 14 / 14 / 14 / 15                 | 15 / 15 / 14 / 14                 |      14 |    14.5 |    0.5 |   3.57% |
| continuous-100%-Temperature | curves     | 14 / 14 / 14 / 14                 | 15 / 15 / 14 / 14                 |      14 |    14.5 |    0.5 |   3.57% |
| continuous-100%-Temperature | p50        | 46.2 / 45.7 / 46.5 / 39.5         | 44.7 / 40 / 46.35 / 45.9          |   45.95 |    45.3 |  -0.65 |  -1.41% |
| continuous-100%-Temperature | p95        | 48.6 / 56.5 / 47.7 / 54.8         | 48.4 / 54.2 / 47.9 / 46.6         |    51.7 |   48.15 |  -3.55 |  -6.87% |
| continuous-100%-Temperature | curve95    | 48.6 / 56.5 / 47.7 / 54.8         | 52.2 / 54.2 / 47.9 / 46.6         |    51.7 |   50.05 |  -1.65 |  -3.19% |
| continuous-100%-Temperature | refine     | 16.7 / 17.6 / 17.3 / 14.9         | 14.6 / 16.4 / 17.7 / 16.5         |      17 |   16.45 |  -0.55 |  -3.24% |
| continuous-100%-Temperature | drain      | 28.9 / 36.9 / 29.5 / 35.2         | 37.3 / 37.4 / 28.5 / 29.7         |   32.35 |    33.5 |   1.15 |   3.55% |
| continuous-100%-Temperature | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced-100%-Tint             | images     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Tint             | curves     | 40 / 40 / 40 / 40                 | 40 / 40 / 40 / 40                 |      40 |      40 |      0 |      0% |
| paced-100%-Tint             | p50        | 33.75 / 33.7 / 33.7 / 33.7        | 33.7 / 33.7 / 33.7 / 33.7         |    33.7 |    33.7 |      0 |      0% |
| paced-100%-Tint             | p95        | 34.4 / 34.7 / 34.1 / 35.6         | 35.6 / 34.6 / 34.7 / 34.3         |   34.55 |   34.65 |    0.1 |   0.29% |
| paced-100%-Tint             | curve95    | 34.4 / 34.7 / 34.1 / 35.6         | 35.6 / 34.6 / 34.7 / 34.3         |   34.55 |   34.65 |    0.1 |   0.29% |
| paced-100%-Tint             | refine     | 41.4 / 42.4 / 17.2 / 15.7         | 17.9 / 16.8 / 17.7 / 16.8         |    29.3 |   17.25 | -12.05 | -41.13% |
| paced-100%-Tint             | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous-100%-Tint        | images     | 14 / 13 / 13 / 14                 | 15 / 15 / 14 / 14                 |    13.5 |    14.5 |      1 |   7.41% |
| continuous-100%-Tint        | curves     | 14 / 13 / 13 / 14                 | 14 / 15 / 14 / 14                 |    13.5 |      14 |    0.5 |    3.7% |
| continuous-100%-Tint        | p50        | 46.15 / 46.5 / 45.8 / 40          | 38.9 / 39.4 / 46.45 / 46          |   45.97 |    42.7 |  -3.27 |  -7.11% |
| continuous-100%-Tint        | p95        | 64.4 / 65.5 / 62.3 / 48.1         | 47 / 53.5 / 56.3 / 47.7           |   63.35 |    50.6 | -12.75 | -20.13% |
| continuous-100%-Tint        | curve95    | 64.4 / 65.5 / 62.3 / 48.1         | 48.5 / 53.5 / 56.3 / 50.1         |   63.35 |    51.8 | -11.55 | -18.23% |
| continuous-100%-Tint        | refine     | 15.4 / 17.7 / 17.8 / 18.8         | 17.5 / 18.5 / 17.5 / 16.5         |   17.75 |    17.5 |  -0.25 |  -1.41% |
| continuous-100%-Tint        | drain      | 36.9 / 29.1 / 28.8 / 35.1         | 30.1 / 30 / 28.4 / 28.6           |    32.1 |    29.3 |   -2.8 |  -8.72% |
| continuous-100%-Tint        | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced                       | n          | 16 / 16 / 16 / 16                 | 16 / 16 / 16 / 16                 |      16 |      16 |      0 |      0% |
| paced                       | images     | 640 / 640 / 640 / 640             | 640 / 640 / 640 / 640             |     640 |     640 |      0 |      0% |
| paced                       | curves     | 640 / 640 / 640 / 640             | 640 / 640 / 640 / 640             |     640 |     640 |      0 |      0% |
| paced                       | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| paced                       | p95        | 38.8 / 38.8 / 38.65 / 39          | 38.95 / 39.35 / 38.45 / 39.25     |    38.8 |    39.1 |    0.3 |   0.77% |
| paced                       | curve95    | 38.8 / 38.8 / 38.65 / 39          | 38.95 / 39.35 / 38.45 / 39.25     |    38.8 |    39.1 |    0.3 |   0.77% |
| paced                       | refine     | 17.15 / 17.15 / 17.1 / 17.2       | 17.55 / 17 / 17.5 / 17.1          |   17.15 |    17.3 |   0.15 |   0.87% |
| continuous                  | n          | 16 / 16 / 16 / 16                 | 16 / 16 / 16 / 16                 |      16 |      16 |      0 |      0% |
| continuous                  | images     | 193 / 192 / 195 / 194             | 195 / 197 / 192 / 193             |   193.5 |     194 |    0.5 |   0.26% |
| continuous                  | curves     | 193 / 189 / 190 / 191             | 193 / 194 / 191 / 191             |   190.5 |     192 |    1.5 |   0.79% |
| continuous                  | passed     | 0 / 0 / 0 / 0                     | 0 / 0 / 0 / 0                     |       0 |       0 |      0 |       — |
| continuous                  | p95        | 63.95 / 56.25 / 58.15 / 55.65     | 55.55 / 56.15 / 56.1 / 56.35      |    57.2 |   56.13 |  -1.07 |  -1.87% |
| continuous                  | curve95    | 63.95 / 57.35 / 58.15 / 57.45     | 55.75 / 56.25 / 56.1 / 56.35      |    57.8 |   56.17 |  -1.63 |  -2.82% |
| continuous                  | refine     | 16.5 / 16.9 / 16.95 / 17.2        | 17.05 / 17.3 / 16.95 / 16.65      |   16.92 |      17 |   0.08 |   0.47% |
| hz60-fit                    | inputs     | 60 / 60 / 60 / 60                 | 60 / 60 / 60 / 60                 |      60 |      60 |      0 |      0% |
| hz60-fit                    | images     | 33 / 33 / 33 / 32                 | 33 / 33 / 32 / 32                 |      33 |    32.5 |   -0.5 |  -1.52% |
| hz60-fit                    | curves     | 33 / 33 / 33 / 32                 | 33 / 33 / 32 / 32                 |      33 |    32.5 |   -0.5 |  -1.52% |
| hz60-fit                    | lateImages | 1 / 1 / 1 / 2                     | 1 / 1 / 2 / 2                     |       1 |     1.5 |    0.5 |     50% |
| hz60-fit                    | lateCurves | 1 / 1 / 1 / 2                     | 0 / 1 / 2 / 2                     |       1 |     1.5 |    0.5 |     50% |
| hz60-fit                    | drain      | 50.5 / 50.4 / 50.5 / 56.5         | 25.8 / 26 / 33.8 / 40.9           |    50.5 |    29.9 |  -20.6 | -40.79% |
| hz60-fit                    | release    | 1000.3 / 1000.4 / 1000.6 / 1000.7 | 1008.9 / 1007.6 / 1008.6 / 1001.6 |  1000.5 |  1008.1 |    7.6 |   0.76% |
| hz60-fit                    | firstEv    | -3 / -3 / -3 / -3                 | -3 / -3 / -3 / -3                 |      -3 |      -3 |      0 |      0% |
| hz60-fit                    | lastEv     | 3 / 3 / 3 / 3                     | 3 / 3 / 3 / 3                     |       3 |       3 |      0 |      0% |
| hz120-fit                   | inputs     | 107 / 96 / 112 / 120              | 110 / 109 / 96 / 99               |   109.5 |     104 |   -5.5 |  -5.02% |
| hz120-fit                   | images     | 32 / 33 / 32 / 32                 | 32 / 33 / 32 / 32                 |      32 |      32 |      0 |      0% |
| hz120-fit                   | curves     | 32 / 33 / 32 / 32                 | 32 / 33 / 32 / 32                 |      32 |      32 |      0 |      0% |
| hz120-fit                   | lateImages | 2 / 1 / 2 / 2                     | 3 / 2 / 2 / 2                     |       2 |       2 |      0 |      0% |
| hz120-fit                   | lateCurves | 2 / 1 / 2 / 2                     | 3 / 2 / 2 / 2                     |       2 |       2 |      0 |      0% |
| hz120-fit                   | drain      | 41.4 / 57.9 / 40.7 / 42.9         | 59 / 58.7 / 41.9 / 32.2           |   42.15 |    50.3 |   8.15 |  19.34% |
| hz120-fit                   | release    | 1001.3 / 1000.4 / 1001.6 / 1001.6 | 1001.1 / 1001.4 / 1000.7 / 1009.1 | 1001.45 | 1001.25 |   -0.2 |  -0.02% |
| hz120-fit                   | firstEv    | -3 / -3 / -3 / -3                 | -3 / -3 / -3 / -3                 |      -3 |      -3 |      0 |      0% |
| hz120-fit                   | lastEv     | 3 / 2.95 / 3 / 3                  | 3 / 3 / 3 / 3                     |       3 |       3 |      0 |      0% |
| hz60-100%                   | inputs     | 60 / 60 / 60 / 60                 | 60 / 60 / 60 / 60                 |      60 |      60 |      0 |      0% |
| hz60-100%                   | images     | 48 / 47 / 48 / 48                 | 48 / 47 / 48 / 48                 |      48 |      48 |      0 |      0% |
| hz60-100%                   | curves     | 47 / 47 / 47 / 48                 | 48 / 47 / 48 / 48                 |      47 |      48 |      1 |   2.13% |
| hz60-100%                   | lateImages | 2 / 2 / 2 / 1                     | 2 / 2 / 2 / 1                     |       2 |       2 |      0 |      0% |
| hz60-100%                   | lateCurves | 2 / 1 / 2 / 0                     | 2 / 2 / 2 / 1                     |     1.5 |       2 |    0.5 |  33.33% |
| hz60-100%                   | drain      | 24.9 / 26.1 / 25.3 / 25.5         | 25.4 / 25.6 / 25.4 / 15.4         |    25.4 |    25.4 |      0 |      0% |
| hz60-100%                   | release    | 1008.7 / 1000.8 / 1008.8 / 1009.2 | 1008.8 / 1002.3 / 1007.9 / 1009.3 | 1008.75 | 1008.35 |   -0.4 |  -0.04% |
| hz60-100%                   | firstEv    | -3 / -3 / -3 / -3                 | -3 / -3 / -3 / -3                 |      -3 |      -3 |      0 |      0% |
| hz60-100%                   | lastEv     | 3 / 3 / 3 / 3                     | 3 / 3 / 3 / 3                     |       3 |       3 |      0 |      0% |
| hz120-100%                  | inputs     | 96 / 111 / 106 / 94               | 93 / 96 / 94 / 94                 |     101 |      94 |     -7 |  -6.93% |
| hz120-100%                  | images     | 48 / 47 / 47 / 46                 | 48 / 47 / 47 / 47                 |      47 |      47 |      0 |      0% |
| hz120-100%                  | curves     | 48 / 47 / 47 / 46                 | 48 / 47 / 46 / 47                 |      47 |      47 |      0 |      0% |
| hz120-100%                  | lateImages | 2 / 2 / 2 / 2                     | 2 / 3 / 2 / 2                     |       2 |       2 |      0 |      0% |
| hz120-100%                  | lateCurves | 2 / 2 / 2 / 2                     | 1 / 3 / 2 / 2                     |       2 |       2 |      0 |      0% |
| hz120-100%                  | drain      | 32 / 25.8 / 24.9 / 32.4           | 33.8 / 44.2 / 17.3 / 25.5         |    28.9 |   29.65 |   0.75 |    2.6% |
| hz120-100%                  | release    | 1010.2 / 1000.5 / 1008.9 / 1001.8 | 1000.6 / 1008.9 / 1008.6 / 1000.9 | 1005.35 | 1004.75 |   -0.6 |  -0.06% |
| hz120-100%                  | firstEv    | -3 / -3 / -3 / -3                 | -3 / -3 / -3 / -3                 |      -3 |      -3 |      0 |      0% |
| hz120-100%                  | lastEv     | 3 / 3 / 3 / 3                     | 2.95 / 3 / 2.95 / 3               |       3 |    2.98 |  -0.02 |  -0.67% |

</details>

<details>
<summary>Original-size HDR export</summary>

Ten files per series per run. `first.` reports the first fresh worker, other stage times are medians. `gpuMiB` and `rssMiB` are the maximum managed GPU estimate and observed encoder RSS. The original source and full-size JPEG checks and hashing are outside the measured interval.

| Case                       | Metric                    | Before runs                               | After runs                                |   Before |    After |      Δ |     Δ % |
| -------------------------- | ------------------------- | ----------------------------------------- | ----------------------------------------- | -------: | -------: | -----: | ------: |
| fresh-workers              | n                         | 10 / 10 / 10 / 10                         | 10 / 10 / 10 / 10                         |       10 |       10 |      0 |      0% |
| fresh-workers              | p50                       | 3093.49 / 2980.2 / 3052.72 / 3081.23      | 2946.16 / 3253.33 / 3016.83 / 3061.53     |  3066.97 |  3039.18 | -27.79 |  -0.91% |
| fresh-workers              | p95                       | 3319.64 / 3064.63 / 3365.98 / 3226.85     | 3392.78 / 3442.5 / 3089.65 / 3395.33      |  3273.24 |  3394.06 | 120.82 |   3.69% |
| fresh-workers              | first                     | 3065.95 / 2990.1 / 3217.32 / 3051.12      | 3392.78 / 3229.44 / 2988.23 / 3062.77     |  3058.53 |  3146.11 |  87.58 |   2.86% |
| fresh-workers              | bytes                     | 43844411 / 43844411 / 43844411 / 43844411 | 43844411 / 43844411 / 43844411 / 43844411 | 43844411 | 43844411 |      0 |      0% |
| fresh-workers              | gpuMiB                    | 387.87 / 387.87 / 387.87 / 387.87         | 387.87 / 387.87 / 387.87 / 387.87         |   387.87 |   387.87 |      0 |      0% |
| fresh-workers              | rssMiB                    | 986.08 / 986.19 / 986.09 / 986.22         | 986.17 / 986.17 / 986.2 / 986.22          |   986.14 |   986.18 |   0.04 |      0% |
| fresh-workers              | sourcePreparationMs       | 620.33 / 620.77 / 620.25 / 626.89         | 612.99 / 660.8 / 622.34 / 627.54          |   620.55 |   624.94 |   4.39 |   0.71% |
| fresh-workers              | first.sourcePreparationMs | 619.77 / 608.45 / 627.52 / 622.83         | 619.87 / 616.61 / 610.96 / 617.72         |    621.3 |   617.16 |  -4.14 |  -0.67% |
| fresh-workers              | workerStartupMs           | 68.52 / 70.14 / 69.69 / 69.8              | 68.67 / 68.17 / 71.01 / 69.59             |    69.75 |    69.13 |  -0.62 |  -0.89% |
| fresh-workers              | first.workerStartupMs     | 68.38 / 69.59 / 68.65 / 69.63             | 69.23 / 67.91 / 69.95 / 70.76             |    69.12 |    69.59 |   0.47 |   0.68% |
| fresh-workers              | gpuInitializeMs           | 52.14 / 52.28 / 51.64 / 51.98             | 51.98 / 51.41 / 51.92 / 52.52             |    52.06 |    51.95 |  -0.11 |  -0.21% |
| fresh-workers              | first.gpuInitializeMs     | 56.97 / 52.08 / 55.69 / 51.95             | 52.23 / 56.82 / 53.43 / 56.29             |    53.88 |    54.86 |   0.98 |   1.82% |
| fresh-workers              | gpuTilesMs                | 692.51 / 697.81 / 697.98 / 700.48         | 690.35 / 692.71 / 698.14 / 700.21         |   697.89 |   695.42 |  -2.47 |  -0.35% |
| fresh-workers              | first.gpuTilesMs          | 698.27 / 693.75 / 702.44 / 688.08         | 691.78 / 680.23 / 693.57 / 696.1          |   696.01 |   692.67 |  -3.34 |  -0.48% |
| fresh-workers              | gpuPackingMs              | 128.97 / 115.15 / 128.37 / 117.53         | 117.22 / 121.07 / 130.83 / 134.15         |   122.95 |   125.95 |      3 |   2.44% |
| fresh-workers              | first.gpuPackingMs        | 116.28 / 114.52 / 141.11 / 114.82         | 117.44 / 118.9 / 127.22 / 139.85          |   115.55 |   123.06 |   7.51 |    6.5% |
| fresh-workers              | renditionMs               | 883.85 / 876.77 / 891.06 / 887.81         | 874.74 / 874.17 / 889.62 / 898.74         |   885.83 |   882.18 |  -3.65 |  -0.41% |
| fresh-workers              | first.renditionMs         | 883.15 / 871.85 / 910.89 / 866.56         | 872.97 / 867.42 / 885.8 / 903.89          |    877.5 |   879.38 |   1.88 |   0.21% |
| fresh-workers              | hdrEncodeMs               | 1079.81 / 1035.91 / 1057.53 / 1098.33     | 1025.57 / 1221.52 / 1040.44 / 1054.33     |  1068.67 |  1047.38 | -21.29 |  -1.99% |
| fresh-workers              | first.hdrEncodeMs         | 1058.4 / 1071.55 / 1198.05 / 1087.41      | 1450.59 / 1252.52 / 1040.83 / 1052.47     |  1079.48 |  1152.49 |  73.01 |   6.76% |
| fresh-workers              | sdrEncodeMs               | 419.61 / 420.59 / 421.39 / 422.25         | 417.89 / 419.13 / 420.11 / 422            |   420.99 |   419.62 |  -1.37 |  -0.33% |
| fresh-workers              | first.sdrEncodeMs         | 420.45 / 417.23 / 421.07 / 419.09         | 418.41 / 419.16 / 419.55 / 422.3          |   419.77 |   419.36 |  -0.41 |   -0.1% |
| fresh-workers              | publicationMs             | 148.34 / 104.55 / 140.96 / 111.48         | 104.89 / 145.92 / 108.25 / 142.77         |   126.22 |   125.51 |  -0.71 |  -0.56% |
| fresh-workers              | first.publicationMs       | 155.08 / 100.67 / 143.55 / 110.64         | 107.82 / 139.44 / 101.22 / 141.62         |   127.09 |   123.63 |  -3.46 |  -2.72% |
| subsequent                 | n                         | 10 / 10 / 10 / 10                         | 10 / 10 / 10 / 10                         |       10 |       10 |      0 |      0% |
| subsequent                 | p50                       | 3063.86 / 2990.02 / 3027.03 / 3025.27     | 2929.07 / 3070.85 / 3030.53 / 3070.69     |  3026.15 |  3050.61 |  24.46 |   0.81% |
| subsequent                 | p95                       | 3263.34 / 3015.42 / 3282.05 / 3085.26     | 3057.41 / 3212.7 / 3054.82 / 3275.9       |   3174.3 |  3135.05 | -39.25 |  -1.24% |
| subsequent                 | first                     | 2998.43 / 2962.96 / 3018.15 / 3012.06     | 2929.37 / 3180.39 / 3020.71 / 3018.65     |  3005.24 |  3019.68 |  14.44 |   0.48% |
| subsequent                 | bytes                     | 43844411 / 43844411 / 43844411 / 43844411 | 43844411 / 43844411 / 43844411 / 43844411 | 43844411 | 43844411 |      0 |      0% |
| subsequent                 | gpuMiB                    | 387.87 / 387.87 / 387.87 / 387.87         | 387.87 / 387.87 / 387.87 / 387.87         |   387.87 |   387.87 |      0 |      0% |
| subsequent                 | rssMiB                    | 986.08 / 986.22 / 986.09 / 986.09         | 986.2 / 986.17 / 986.17 / 986.17          |   986.09 |   986.17 |   0.08 |   0.01% |
| subsequent                 | sourcePreparationMs       | 609.1 / 626.02 / 618.06 / 621.39          | 608.36 / 615.78 / 624.12 / 621.86         |   619.72 |   618.82 |   -0.9 |  -0.15% |
| subsequent                 | workerStartupMs           | 68.43 / 71.12 / 70.41 / 69.99             | 67.58 / 68.82 / 69.31 / 69.51             |     70.2 |    69.06 |  -1.14 |  -1.62% |
| subsequent                 | gpuInitializeMs           | 51.09 / 51.7 / 52.13 / 52.43              | 51.71 / 51.57 / 52.57 / 52.09             |    51.92 |     51.9 |  -0.02 |  -0.04% |
| subsequent                 | gpuTilesMs                | 689.7 / 694.97 / 695.79 / 704.19          | 690.89 / 689.39 / 701.6 / 699.27          |   695.38 |   695.08 |   -0.3 |  -0.04% |
| subsequent                 | gpuPackingMs              | 125.59 / 120.65 / 139.81 / 139.88         | 116.67 / 138.17 / 133.69 / 121.2          |    132.7 |   127.44 |  -5.26 |  -3.96% |
| subsequent                 | renditionMs               | 881.02 / 879.25 / 900.83 / 902.86         | 875.68 / 890.97 / 897.19 / 883.68         |   890.92 |   887.33 |  -3.59 |   -0.4% |
| subsequent                 | hdrEncodeMs               | 1097.06 / 1044.34 / 1035.84 / 1051.33     | 1019.09 / 1085.5 / 1059.57 / 1058.26      |  1047.84 |  1058.91 |  11.07 |   1.06% |
| subsequent                 | sdrEncodeMs               | 416.83 / 421.64 / 421.51 / 422.61         | 419.78 / 418.42 / 421.37 / 420.42         |   421.57 |    420.1 |  -1.47 |  -0.35% |
| subsequent                 | publicationMs             | 147.16 / 103.74 / 144.82 / 108.87         | 106.81 / 147.37 / 105.66 / 136.83         |   126.84 |   121.82 |  -5.02 |  -3.96% |
| warm-working-source        | n                         | 10 / 10 / 10 / 10                         | 10 / 10 / 10 / 10                         |       10 |       10 |      0 |      0% |
| warm-working-source        | p50                       | 2628.39 / 2603.1 / 2637.69 / 2614.91      | 2635.65 / 2631.39 / 2598.4 / 2650.32      |  2621.65 |  2633.52 |  11.87 |   0.45% |
| warm-working-source        | p95                       | 2659.8 / 2657.85 / 2667.97 / 2658.81      | 2678.3 / 2818.95 / 2622.04 / 2896.13      |  2659.31 |  2748.63 |  89.32 |   3.36% |
| warm-working-source        | first                     | 2659.8 / 2657.85 / 2667.97 / 2658.81      | 2668.49 / 2726.47 / 2622.04 / 2896.13     |  2659.31 |  2697.48 |  38.17 |   1.44% |
| warm-working-source        | bytes                     | 43844411 / 43844411 / 43844411 / 43844411 | 43844411 / 43844411 / 43844411 / 43844411 | 43844411 | 43844411 |      0 |      0% |
| warm-working-source        | gpuMiB                    | 387.87 / 387.87 / 387.87 / 387.87         | 387.87 / 387.87 / 387.87 / 387.87         |   387.87 |   387.87 |      0 |      0% |
| warm-working-source        | rssMiB                    | 986.19 / 986.22 / 986.22 / 986.22         | 986.2 / 986.08 / 986.2 / 986.17           |   986.22 |   986.18 |  -0.04 |      0% |
| warm-working-source        | sourcePreparationMs       | 0.17 / 0.17 / 0.16 / 0.17                 | 0.17 / 0.16 / 0.16 / 0.18                 |     0.17 |     0.17 |      0 |      0% |
| warm-working-source        | workerStartupMs           | 71.35 / 73.36 / 72.81 / 73.93             | 74.78 / 70.71 / 71.85 / 72.17             |    73.09 |    72.01 |  -1.08 |  -1.48% |
| warm-working-source        | gpuInitializeMs           | 52.6 / 52.43 / 52.82 / 52.74              | 52.15 / 51.96 / 52.14 / 52.46             |    52.67 |    52.14 |  -0.53 |  -1.01% |
| warm-working-source        | gpuTilesMs                | 698.1 / 702.64 / 702.9 / 705.96           | 705.65 / 697.62 / 702.54 / 702.25         |   702.77 |   702.39 |  -0.38 |  -0.05% |
| warm-working-source        | gpuPackingMs              | 133.69 / 117.75 / 116.77 / 135.41         | 128.49 / 140.32 / 132.15 / 138.77         |   125.72 |   135.46 |   9.74 |   7.75% |
| warm-working-source        | renditionMs               | 898.07 / 888.99 / 886.35 / 906.59         | 898.74 / 901.85 / 897.67 / 907.06         |   893.53 |    900.3 |   6.77 |   0.76% |
| warm-working-source        | hdrEncodeMs               | 1013.83 / 1022.58 / 1019.52 / 1025.01     | 1034.72 / 1017.96 / 1020.68 / 1021.65     |  1021.05 |  1021.16 |   0.11 |   0.01% |
| warm-working-source        | sdrEncodeMs               | 419.85 / 423.63 / 422.39 / 422.39         | 424.55 / 419.7 / 423.18 / 421.13          |   422.39 |   422.15 |  -0.24 |  -0.06% |
| warm-working-source        | publicationMs             | 141.6 / 99.56 / 140.33 / 103.88           | 111.63 / 139.42 / 102.89 / 137.71         |   122.11 |   124.67 |   2.56 |    2.1% |
| retained-preparation-retry | n                         | 10 / 10 / 10 / 10                         | 10 / 10 / 10 / 10                         |       10 |       10 |      0 |      0% |
| retained-preparation-retry | p50                       | 3359.12 / 3274.84 / 3357.94 / 3308.14     | 3313.17 / 3284.5 / 3310.64 / 3343.33      |  3333.04 |   3311.9 | -21.14 |  -0.63% |
| retained-preparation-retry | p95                       | 3593.11 / 3332.02 / 3434.23 / 3397.79     | 3445.77 / 3632.26 / 3341.72 / 3529.13     |  3416.01 |  3487.45 |  71.44 |   2.09% |
| retained-preparation-retry | first                     | 3317.2 / 3230.99 / 3309.95 / 3277.39      | 3409.82 / 3293.38 / 3255.62 / 3450.7      |  3293.67 |   3351.6 |  57.93 |   1.76% |
| retained-preparation-retry | bytes                     | 43844411 / 43844411 / 43844411 / 43844411 | 43844411 / 43844411 / 43844411 / 43844411 | 43844411 | 43844411 |      0 |      0% |
| retained-preparation-retry | gpuMiB                    | 387.87 / 387.87 / 387.87 / 387.87         | 387.87 / 387.87 / 387.87 / 387.87         |   387.87 |   387.87 |      0 |      0% |
| retained-preparation-retry | rssMiB                    | 986.09 / 986.11 / 986.22 / 986.22         | 986.2 / 986.2 / 986.2 / 986.08            |   986.16 |    986.2 |   0.04 |      0% |
| retained-preparation-retry | sourcePreparationMs       | 258.69 / 259.06 / 258.08 / 258.99         | 256.45 / 259.85 / 257.39 / 259.49         |   258.84 |   258.44 |   -0.4 |  -0.15% |
| retained-preparation-retry | workerStartupMs           | 72.11 / 73.19 / 77.3 / 72.74              | 72.8 / 69.74 / 72.69 / 72.14              |    72.97 |    72.41 |  -0.56 |  -0.77% |
| retained-preparation-retry | gpuInitializeMs           | 52.08 / 52.25 / 52.34 / 52.54             | 52 / 51.54 / 52.23 / 52.13                |     52.3 |    52.06 |  -0.24 |  -0.46% |
| retained-preparation-retry | gpuTilesMs                | 701.14 / 706.87 / 712.84 / 705.44         | 703.01 / 692.65 / 707.21 / 703.47         |   706.15 |   703.24 |  -2.91 |  -0.41% |
| retained-preparation-retry | gpuPackingMs              | 137.63 / 139.44 / 129.44 / 124.69         | 139.61 / 114.52 / 116.89 / 117.01         |   133.53 |   116.95 | -16.58 | -12.42% |
| retained-preparation-retry | renditionMs               | 899.71 / 909.66 / 905.9 / 898.62          | 907.88 / 873.2 / 894.2 / 885.97           |   902.81 |   890.09 | -12.72 |  -1.41% |
| retained-preparation-retry | hdrEncodeMs               | 1088.18 / 1024.84 / 1062.43 / 1043.18     | 1039.61 / 1004.77 / 1044.99 / 1059.77     |  1052.81 |   1042.3 | -10.51 |     -1% |
| retained-preparation-retry | sdrEncodeMs               | 419.61 / 421.36 / 424.58 / 421.23         | 422.62 / 417.71 / 420.19 / 420.77         |    421.3 |   420.48 |  -0.82 |  -0.19% |
| retained-preparation-retry | publicationMs             | 139.28 / 107.88 / 120.79 / 106.22         | 108.25 / 140.47 / 98.02 / 138.21          |   114.34 |   123.23 |   8.89 |   7.78% |

</details>

<details>
<summary>Raster control sweeps</summary>

A–C are global raster Exposure controls. Active, neutral and ordered series use the indicated root counts. The 24 MP suffix is the number of Texture layers. These are not Sony RAW cases.

| Case                | Metric     | Before runs                           | After runs                            |  Before |   After |      Δ |     Δ % |
| ------------------- | ---------- | ------------------------------------- | ------------------------------------- | ------: | ------: | -----: | ------: |
| A                   | drags      | 2 / 2 / 2 / 2                         | 2 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| A                   | inputs     | 96 / 96 / 96 / 96                     | 96 / 96 / 96 / 96                     |      96 |      96 |      0 |      0% |
| A                   | paints     | 86 / 91 / 93 / 94                     | 78 / 87 / 93 / 90                     |      92 |    88.5 |   -3.5 |   -3.8% |
| A                   | unmatched  | 10 / 5 / 3 / 2                        | 18 / 9 / 3 / 6                        |       4 |     7.5 |    3.5 |   87.5% |
| A                   | passed     | 2 / 2 / 2 / 2                         | 2 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| A                   | rate       | 53.65 / 57.25 / 58.5 / 59.1           | 49 / 54.45 / 58.5 / 56.45             |   57.88 |   55.45 |  -2.43 |   -4.2% |
| A                   | p50        | 17.3 / 17.25 / 18.65 / 17.9           | 15.65 / 17.3 / 18.15 / 19             |    17.6 |   17.73 |   0.13 |   0.74% |
| A                   | p95        | 20.2 / 19.65 / 19.45 / 19.8           | 20.2 / 19.65 / 19.3 / 19.45           |   19.73 |   19.55 |  -0.18 |  -0.91% |
| A                   | gap        | 40.6 / 44.2 / 44.2 / 27.7             | 36.5 / 36.8 / 33.1 / 36.1             |    42.4 |    36.3 |   -6.1 | -14.39% |
| A                   | reverse    | 18 / 18.2 / 13.65 / 19.05             | 16.85 / 14.95 / 14 / 19.1             |    18.1 |    15.9 |   -2.2 | -12.15% |
| A                   | firstFinal | 17.3 / 17.05 / 17.05 / 17.6           | 17.5 / 17.75 / 17.35 / 16.75          |   17.18 |   17.43 |   0.25 |   1.46% |
| A                   | release    | 138.45 / 126.75 / 123.75 / 136.25     | 135.95 / 140.7 / 132.95 / 126.75      |   131.5 |  134.45 |   2.95 |   2.24% |
| A                   | last       | 145.15 / 131.45 / 129.15 / 141.15     | 140.8 / 145.8 / 137.75 / 132.15       |   136.3 |  139.28 |   2.98 |   2.19% |
| A                   | peakMiB    | 1251.25 / 1272.17 / 1254.81 / 1262.42 | 1258.75 / 1291.97 / 1255.06 / 1262.89 | 1258.62 | 1260.82 |    2.2 |   0.17% |
| A                   | hidden     | 2 / 2 / 2 / 2                         | 2 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| A                   | blankMs    | 2.5 / 2.8 / 6.1 / 7                   | 6 / 8.1 / 11.9 / 4.7                  |    4.45 |    7.05 |    2.6 |  58.43% |
| A                   | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| A                   | staleDraw  | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| B                   | drags      | 2 / 2 / 2 / 2                         | 2 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| B                   | inputs     | 96 / 96 / 96 / 96                     | 96 / 96 / 96 / 96                     |      96 |      96 |      0 |      0% |
| B                   | paints     | 70 / 84 / 86 / 79                     | 82 / 76 / 83 / 67                     |    81.5 |      79 |   -2.5 |  -3.07% |
| B                   | unmatched  | 26 / 12 / 10 / 17                     | 14 / 20 / 13 / 29                     |    14.5 |      17 |    2.5 |  17.24% |
| B                   | passed     | 2 / 2 / 2 / 2                         | 2 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| B                   | rate       | 44 / 52.55 / 54 / 49.6                | 51.3 / 47.55 / 52.05 / 42.1           |   51.08 |   49.42 |  -1.66 |  -3.25% |
| B                   | p50        | 18.85 / 19 / 19 / 19.05               | 19 / 19.15 / 19.25 / 19.05            |      19 |    19.1 |    0.1 |   0.53% |
| B                   | p95        | 20.5 / 20.7 / 20.3 / 20.45            | 24.1 / 23.9 / 20.35 / 27.8            |   20.48 |      24 |   3.52 |  17.19% |
| B                   | gap        | 86.8 / 66 / 66.8 / 109                | 80.3 / 92.3 / 84.3 / 80.6             |    76.8 |   82.45 |   5.65 |   7.36% |
| B                   | reverse    | 19.95 / 18.15 / 18.3 / 19.2           | 19.65 / 18.75 / 18.6 / 28.55          |   18.75 |    19.2 |   0.45 |    2.4% |
| B                   | firstFinal | 21.55 / 21.8 / 22.5 / 19.15           | 22.05 / 17.65 / 18 / 21.3             |   21.68 |   19.65 |  -2.03 |  -9.36% |
| B                   | release    | 213.35 / 225.5 / 223 / 228.45         | 214.05 / 245.1 / 218.35 / 216.4       |  224.25 |  217.38 |  -6.87 |  -3.06% |
| B                   | last       | 220.25 / 232.6 / 229.85 / 235.1       | 221.05 / 251.75 / 225.5 / 221.95      |  231.22 |  223.72 |   -7.5 |  -3.24% |
| B                   | peakMiB    | 1379.64 / 1367.94 / 1403.19 / 1334.86 | 1398.11 / 1421.31 / 1372.09 / 1350.8  | 1373.79 |  1385.1 |  11.31 |   0.82% |
| B                   | hidden     | 2 / 2 / 2 / 2                         | 2 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| B                   | blankMs    | 15.9 / 15.1 / 15.2 / 15.3             | 15.4 / 15.3 / 15.5 / 15.5             |   15.25 |   15.45 |    0.2 |   1.31% |
| B                   | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| B                   | staleDraw  | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| C                   | drags      | 2 / 2 / 2 / 2                         | 2 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| C                   | inputs     | 96 / 96 / 96 / 96                     | 96 / 96 / 96 / 96                     |      96 |      96 |      0 |      0% |
| C                   | paints     | 89 / 88 / 87 / 89                     | 89 / 88 / 90 / 85                     |    88.5 |    88.5 |      0 |      0% |
| C                   | unmatched  | 7 / 8 / 9 / 7                         | 7 / 8 / 6 / 11                        |     7.5 |     7.5 |      0 |      0% |
| C                   | passed     | 2 / 2 / 2 / 2                         | 2 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| C                   | rate       | 55.95 / 55.35 / 54.6 / 55.95          | 55.95 / 55.35 / 56.6 / 53.45          |   55.65 |   55.65 |      0 |      0% |
| C                   | p50        | 24.2 / 24.2 / 24.2 / 24.05            | 24.2 / 24.1 / 24.05 / 24.2            |    24.2 |   24.15 |  -0.05 |  -0.21% |
| C                   | p95        | 25.7 / 25.55 / 25.35 / 25.9           | 26.1 / 25.65 / 25.95 / 25.4           |   25.63 |    25.8 |   0.17 |   0.66% |
| C                   | gap        | 43.5 / 44.6 / 83.1 / 49.9             | 44.3 / 46.2 / 42.9 / 53.9             |   47.25 |   45.25 |     -2 |  -4.23% |
| C                   | reverse    | 24.25 / 24.2 / 24.05 / 24.1           | 24.2 / 24.1 / 20.15 / 22.7            |   24.15 |    23.4 |  -0.75 |  -3.11% |
| C                   | firstFinal | 24.65 / 24.65 / 26.35 / 24.55         | 24.4 / 25 / 25 / 29                   |   24.65 |      25 |   0.35 |   1.42% |
| C                   | release    | 1428.5 / 1389.85 / 1397.1 / 1400.9    | 1391.3 / 1405.8 / 1405 / 1436.85      |    1399 |  1405.4 |    6.4 |   0.46% |
| C                   | last       | 1433.45 / 1394.45 / 1402.3 / 1405     | 1396.4 / 1410.5 / 1409.4 / 1441.9     | 1403.65 | 1409.95 |    6.3 |   0.45% |
| C                   | peakMiB    | 2131.88 / 2054.3 / 2086.66 / 2022.7   | 2123.05 / 2080.75 / 2069 / 2076.27    | 2070.48 | 2078.51 |   8.03 |   0.39% |
| C                   | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| C                   | blankMs    | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| C                   | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| C                   | staleDraw  | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active1Exposure     | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active1Exposure     | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| active1Exposure     | paints     | 20 / 21 / 21 / 21                     | 21 / 22 / 22 / 22                     |      21 |      22 |      1 |   4.76% |
| active1Exposure     | unmatched  | 4 / 3 / 3 / 3                         | 3 / 2 / 2 / 2                         |       3 |       2 |     -1 | -33.33% |
| active1Exposure     | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active1Exposure     | rate       | 50.99 / 53.2 / 53.31 / 52.23          | 52.94 / 55.71 / 55.6 / 55.54          |   52.72 |   55.57 |   2.85 |   5.41% |
| active1Exposure     | p50        | 17.5 / 19.3 / 20.6 / 18.6             | 19.1 / 19.5 / 19.3 / 19.1             |   18.95 |    19.2 |   0.25 |   1.32% |
| active1Exposure     | p95        | 27.6 / 26.5 / 26.1 / 25.6             | 20.5 / 26 / 20.7 / 25.6               |    26.3 |   23.15 |  -3.15 | -11.98% |
| active1Exposure     | gap        | 29.8 / 28.8 / 27.3 / 33.7             | 32.7 / 25.5 / 25.5 / 26.8             |    29.3 |   26.15 |  -3.15 | -10.75% |
| active1Exposure     | reverse    | 34 / 16.9 / 16.9 / 17.4               | 18.8 / 25 / 19.3 / 20.3               |   17.15 |    19.8 |   2.65 |  15.45% |
| active1Exposure     | firstFinal | 65.7 / 65.4 / 65.9 / 75.2             | 74.7 / 66.6 / 67.1 / 73.9             |    65.8 |    70.5 |    4.7 |   7.14% |
| active1Exposure     | release    | 210.4 / 201.8 / 218.3 / 201.8         | 193.9 / 194.4 / 219 / 201.4           |   206.1 |   197.9 |   -8.2 |  -3.98% |
| active1Exposure     | last       | 216.5 / 208.1 / 224.5 / 208.2         | 199.6 / 201.2 / 225.3 / 207.5         |  212.35 |  204.35 |     -8 |  -3.77% |
| active1Exposure     | peakMiB    | 1378.67 / 1362.56 / 1376.58 / 1368.8  | 1316.83 / 1319.48 / 1351.11 / 1374.63 | 1372.69 |  1335.3 | -37.39 |  -2.72% |
| active1Exposure     | hidden     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active1Exposure     | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active1Saturation   | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active1Saturation   | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| active1Saturation   | paints     | 22 / 22 / 22 / 23                     | 20 / 22 / 22 / 22                     |      22 |      22 |      0 |      0% |
| active1Saturation   | unmatched  | 2 / 2 / 2 / 1                         | 4 / 2 / 2 / 2                         |       2 |       2 |      0 |      0% |
| active1Saturation   | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active1Saturation   | rate       | 55.49 / 55.46 / 55.8 / 57.76          | 50.37 / 55.14 / 55.1 / 55.47          |   55.64 |   55.12 |  -0.52 |  -0.93% |
| active1Saturation   | p50        | 19.2 / 19 / 19.4 / 19.2               | 19.2 / 19.2 / 24.4 / 19.2             |    19.2 |    19.2 |      0 |      0% |
| active1Saturation   | p95        | 25.6 / 19.8 / 26.4 / 20.2             | 26.1 / 26.5 / 26.4 / 28.1             |    22.9 |   26.45 |   3.55 |   15.5% |
| active1Saturation   | gap        | 30.8 / 28.2 / 31.8 / 27.7             | 60.2 / 28.2 / 33.4 / 29.3             |    29.5 |   31.35 |   1.85 |   6.27% |
| active1Saturation   | reverse    | 18.8 / 18.9 / 27.1 / 19.2             | 25.2 / 25.5 / 24.5 / 19.3             |   19.05 |   24.85 |    5.8 |  30.45% |
| active1Saturation   | firstFinal | 74.9 / 66.3 / 65.3 / 75.8             | 67.1 / 83 / 67.6 / 66.8               |    70.6 |   67.35 |  -3.25 |   -4.6% |
| active1Saturation   | release    | 219.4 / 203.7 / 204 / 211.7           | 214.2 / 216.7 / 218 / 213.9           |  207.85 |  215.45 |    7.6 |   3.66% |
| active1Saturation   | last       | 225.8 / 207.8 / 208.5 / 218.1         | 218.9 / 223.6 / 225 / 218.4           |   213.3 |  221.25 |   7.95 |   3.73% |
| active1Saturation   | peakMiB    | 1412.7 / 1375.63 / 1412.59 / 1380.97  | 1394.78 / 1415.25 / 1362.83 / 1414.67 | 1396.78 | 1404.72 |   7.94 |   0.57% |
| active1Saturation   | hidden     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active1Saturation   | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active4Exposure     | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active4Exposure     | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| active4Exposure     | paints     | 19 / 22 / 20 / 20                     | 21 / 23 / 21 / 19                     |      20 |      21 |      1 |      5% |
| active4Exposure     | unmatched  | 5 / 2 / 4 / 4                         | 3 / 1 / 3 / 5                         |       4 |       3 |     -1 |    -25% |
| active4Exposure     | passed     | 0 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active4Exposure     | rate       | 48.2 / 55.07 / 50.3 / 50.49           | 53.48 / 57.79 / 52.7 / 48.28          |   50.39 |   53.09 |    2.7 |   5.36% |
| active4Exposure     | p50        | 25.3 / 25.7 / 19.7 / 19.3             | 25.1 / 25.4 / 18.7 / 24               |    22.5 |   24.55 |   2.05 |   9.11% |
| active4Exposure     | p95        | 36 / 26.5 / 26.8 / 25.3               | 27.1 / 26.6 / 28.2 / 28.2             |   26.65 |   27.65 |      1 |   3.75% |
| active4Exposure     | gap        | 33.4 / 26.3 / 34.6 / 43               | 27.7 / 26 / 28.1 / 33.7               |      34 |    27.9 |   -6.1 | -17.94% |
| active4Exposure     | reverse    | 25.3 / 26.5 / 18.5 / 19.5             | 18.5 / 26.5 / 18.5 / 24.6             |    22.4 |   21.55 |  -0.85 |  -3.79% |
| active4Exposure     | firstFinal | 66.7 / 66 / 67.3 / 82.2               | 73.3 / 69.4 / 66.4 / 74.9             |      67 |   71.35 |   4.35 |   6.49% |
| active4Exposure     | release    | 213.5 / 193.8 / 220.7 / 218.4         | 203.5 / 217.2 / 205.5 / 218.5         |  215.95 |  211.35 |   -4.6 |  -2.13% |
| active4Exposure     | last       | 218.1 / 200.4 / 227.5 / 225           | 207.8 / 226.2 / 209.6 / 225.9         |  221.55 |  217.75 |   -3.8 |  -1.72% |
| active4Exposure     | peakMiB    | 1473.75 / 1435.31 / 1433.83 / 1477.17 | 1446.34 / 1484.41 / 1432.28 / 1460.95 | 1454.53 | 1453.64 |  -0.89 |  -0.06% |
| active4Exposure     | hidden     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active4Exposure     | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active4Saturation   | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active4Saturation   | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| active4Saturation   | paints     | 21 / 21 / 21 / 21                     | 19 / 22 / 21 / 21                     |      21 |      21 |      0 |      0% |
| active4Saturation   | unmatched  | 3 / 3 / 3 / 3                         | 5 / 2 / 3 / 3                         |       3 |       3 |      0 |      0% |
| active4Saturation   | passed     | 1 / 1 / 1 / 1                         | 0 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active4Saturation   | rate       | 52.9 / 52.67 / 53.18 / 52.88          | 47.8 / 55.28 / 52.51 / 52.53          |   52.89 |   52.52 |  -0.37 |   -0.7% |
| active4Saturation   | p50        | 25.5 / 19.2 / 19.4 / 25.5             | 20.4 / 18.9 / 25 / 19                 |   22.45 |    19.7 |  -2.75 | -12.25% |
| active4Saturation   | p95        | 27.2 / 28.5 / 25.4 / 26.9             | 33.8 / 28.3 / 26.8 / 28               |   27.05 |   28.15 |    1.1 |   4.07% |
| active4Saturation   | gap        | 44.8 / 33.8 / 49.5 / 44.7             | 43.3 / 45 / 39.6 / 45.1               |   44.75 |   44.15 |   -0.6 |  -1.34% |
| active4Saturation   | reverse    | 25.8 / 20.3 / 19.1 / 26.9             | 25.6 / 18.7 / 26.8 / 19.2             |   23.05 |    22.4 |  -0.65 |  -2.82% |
| active4Saturation   | firstFinal | 74.9 / 67.6 / 65.5 / 73.7             | 73.7 / 65.2 / 67.2 / 75.2             |   70.65 |   70.45 |   -0.2 |  -0.28% |
| active4Saturation   | release    | 211.8 / 203.5 / 196.1 / 203           | 205.4 / 195.6 / 220.5 / 219.1         |  203.25 |  212.25 |      9 |   4.43% |
| active4Saturation   | last       | 217.9 / 209.8 / 200.2 / 207.7         | 210.2 / 200.2 / 228.8 / 224.8         |  208.75 |   217.5 |   8.75 |   4.19% |
| active4Saturation   | peakMiB    | 1499.83 / 1489.98 / 1444.88 / 1485.06 | 1476 / 1491.94 / 1510.75 / 1487.36    | 1487.52 | 1489.65 |   2.13 |   0.14% |
| active4Saturation   | hidden     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active4Saturation   | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active8Exposure     | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active8Exposure     | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| active8Exposure     | paints     | 22 / 18 / 23 / 21                     | 22 / 22 / 22 / 22                     |    21.5 |      22 |    0.5 |   2.33% |
| active8Exposure     | unmatched  | 2 / 6 / 1 / 3                         | 2 / 2 / 2 / 2                         |     2.5 |       2 |   -0.5 |    -20% |
| active8Exposure     | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active8Exposure     | rate       | 55.4 / 44.89 / 57.4 / 53.3            | 55.67 / 55.21 / 54.96 / 55.54         |   54.35 |   55.38 |   1.03 |    1.9% |
| active8Exposure     | p50        | 25.2 / 20.5 / 25.2 / 25.4             | 25.4 / 25.5 / 19.1 / 25               |    25.2 |    25.2 |      0 |      0% |
| active8Exposure     | p95        | 27 / 28.3 / 26.6 / 26.3               | 26.9 / 26.8 / 28.6 / 26.9             |    26.8 |    26.9 |    0.1 |   0.37% |
| active8Exposure     | gap        | 26.1 / 47 / 28.2 / 32.9               | 31.1 / 28.8 / 33.3 / 27.8             |   30.55 |   29.95 |   -0.6 |  -1.96% |
| active8Exposure     | reverse    | 24.6 / 26.7 / 25.5 / 25.6             | 25.6 / 25.9 / 20.8 / 25.5             |   25.55 |   25.55 |      0 |      0% |
| active8Exposure     | firstFinal | 75.7 / 75.2 / 83.8 / 67.7             | 73.7 / 76.1 / 65.5 / 75.8             |   75.45 |   74.75 |   -0.7 |  -0.93% |
| active8Exposure     | release    | 218.5 / 200.3 / 200 / 211.1           | 202.4 / 203 / 200.5 / 203.6           |   205.7 |   202.7 |     -3 |  -1.46% |
| active8Exposure     | last       | 225.3 / 206.7 / 207.9 / 215.7         | 206.6 / 209.5 / 207.3 / 207.8         |   211.8 |  207.55 |  -4.25 |  -2.01% |
| active8Exposure     | peakMiB    | 1565.33 / 1511.22 / 1526.42 / 1550.97 | 1503.67 / 1516.08 / 1549.33 / 1558.53 |  1538.7 |  1532.7 |     -6 |  -0.39% |
| active8Exposure     | hidden     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active8Exposure     | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active8Saturation   | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active8Saturation   | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| active8Saturation   | paints     | 20 / 20 / 21 / 20                     | 19 / 21 / 19 / 19                     |      20 |      19 |     -1 |     -5% |
| active8Saturation   | unmatched  | 4 / 4 / 3 / 4                         | 5 / 3 / 5 / 5                         |       4 |       5 |      1 |     25% |
| active8Saturation   | passed     | 1 / 1 / 1 / 1                         | 0 / 1 / 1 / 0                         |       1 |     0.5 |   -0.5 |    -50% |
| active8Saturation   | rate       | 50.15 / 50.13 / 52.61 / 50.68         | 48.04 / 52.83 / 47.9 / 48.04          |   50.41 |   48.04 |  -2.37 |   -4.7% |
| active8Saturation   | p50        | 23 / 20.5 / 25.4 / 25.6               | 24.3 / 19.2 / 19.2 / 25.6             |    24.2 |   21.75 |  -2.45 | -10.12% |
| active8Saturation   | p95        | 27.6 / 29 / 28.8 / 27.5               | 37.4 / 27.2 / 27.4 / 38               |    28.2 |    32.4 |    4.2 |  14.89% |
| active8Saturation   | gap        | 33.3 / 40.9 / 33.1 / 57.1             | 39.1 / 28.8 / 35.8 / 42.8             |    37.1 |   37.45 |   0.35 |   0.94% |
| active8Saturation   | reverse    | 17.1 / 15.1 / 25.3 / 25.3             | 24.3 / 19.5 / 27.4 / 25.2             |    21.2 |   24.75 |   3.55 |  16.75% |
| active8Saturation   | firstFinal | 73.5 / 74 / 74 / 76                   | 75.5 / 66.5 / 68.5 / 75.7             |      74 |      72 |     -2 |   -2.7% |
| active8Saturation   | release    | 213.5 / 203.9 / 202.3 / 202.1         | 213.9 / 210.8 / 205 / 207.7           |   203.1 |  209.25 |   6.15 |   3.03% |
| active8Saturation   | last       | 218.3 / 208.2 / 208.4 / 207           | 218.6 / 215.4 / 209.7 / 215           |   208.3 |   215.2 |    6.9 |   3.31% |
| active8Saturation   | peakMiB    | 1645.36 / 1627.3 / 1625.14 / 1626.94  | 1621.22 / 1634.59 / 1660.63 / 1636.75 | 1627.12 | 1635.67 |   8.55 |   0.53% |
| active8Saturation   | hidden     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active8Saturation   | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active16Exposure    | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active16Exposure    | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| active16Exposure    | paints     | 14 / 15 / 15 / 14                     | 16 / 15 / 16 / 15                     |    14.5 |    15.5 |      1 |    6.9% |
| active16Exposure    | unmatched  | 10 / 9 / 9 / 10                       | 8 / 9 / 8 / 9                         |     9.5 |     8.5 |     -1 | -10.53% |
| active16Exposure    | passed     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active16Exposure    | rate       | 35.06 / 37.51 / 37.55 / 35.07         | 40.04 / 37.6 / 40.31 / 37.82          |   36.29 |   38.93 |   2.64 |   7.27% |
| active16Exposure    | p50        | 25.3 / 25.8 / 25.5 / 25.8             | 25.2 / 25.5 / 26.2 / 25.3             |   25.65 |    25.4 |  -0.25 |  -0.97% |
| active16Exposure    | p95        | 36.1 / 44.4 / 36.8 / 37.6             | 36.7 / 37.7 / 36.9 / 36.8             |    37.2 |   36.85 |  -0.35 |  -0.94% |
| active16Exposure    | gap        | 51.8 / 31.8 / 33.7 / 33.5             | 50 / 34.4 / 33.3 / 34                 |    33.6 |    34.2 |    0.6 |   1.79% |
| active16Exposure    | reverse    | 36 / 43.7 / 38 / 42.4                 | 25.2 / 19.7 / 35.3 / 24.6             |    40.2 |    24.9 |  -15.3 | -38.06% |
| active16Exposure    | firstFinal | 83 / 83.7 / 83.8 / 92.6               | 74.1 / 93.1 / 91.3 / 92.8             |   83.75 |   92.05 |    8.3 |   9.91% |
| active16Exposure    | release    | 260.3 / 210.3 / 207.9 / 225.7         | 211.6 / 218.9 / 228.2 / 220           |     218 |  219.45 |   1.45 |   0.67% |
| active16Exposure    | last       | 266.9 / 217.3 / 214.9 / 233.7         | 218.3 / 225.9 / 233.3 / 225.7         |   225.5 |   225.8 |    0.3 |   0.13% |
| active16Exposure    | peakMiB    | 1675.19 / 1638.58 / 1642.83 / 1656.09 | 1631.98 / 1667.03 / 1696.17 / 1700.86 | 1649.46 |  1681.6 |  32.14 |   1.95% |
| active16Exposure    | hidden     | 1 / 1 / 0 / 1                         | 1 / 1 / 1 / 0                         |       1 |       1 |      0 |      0% |
| active16Exposure    | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active16Saturation  | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active16Saturation  | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| active16Saturation  | paints     | 14 / 16 / 15 / 14                     | 14 / 16 / 14 / 16                     |    14.5 |      15 |    0.5 |   3.45% |
| active16Saturation  | unmatched  | 10 / 8 / 9 / 10                       | 10 / 8 / 10 / 8                       |     9.5 |       9 |   -0.5 |  -5.26% |
| active16Saturation  | passed     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| active16Saturation  | rate       | 35.22 / 40.13 / 37.84 / 35.45         | 35.35 / 39.98 / 35.22 / 39.98         |   36.65 |   37.66 |   1.01 |   2.76% |
| active16Saturation  | p50        | 25.8 / 25.2 / 25.7 / 25.2             | 27.7 / 25.3 / 25.7 / 25.6             |   25.45 |   25.65 |    0.2 |   0.79% |
| active16Saturation  | p95        | 36.1 / 37.3 / 37.6 / 36.7             | 42.1 / 37 / 37 / 36.3                 |      37 |      37 |      0 |      0% |
| active16Saturation  | gap        | 40.7 / 35.4 / 32.7 / 39.2             | 42.6 / 33.5 / 51.2 / 33.8             |    37.3 |    38.2 |    0.9 |   2.41% |
| active16Saturation  | reverse    | 43.4 / 35.1 / 42.5 / 41.9             | 45.4 / 26.3 / 54.1 / 36.1             |    42.2 |   40.75 |  -1.45 |  -3.44% |
| active16Saturation  | firstFinal | 75.2 / 77.1 / 84 / 78.7               | 82.5 / 92.1 / 74.7 / 92.5             |    77.9 |    87.3 |    9.4 |  12.07% |
| active16Saturation  | release    | 218.9 / 211.4 / 213.1 / 225.3         | 215.9 / 234.3 / 211.9 / 224           |     216 |  219.95 |   3.95 |   1.83% |
| active16Saturation  | last       | 224 / 218.6 / 218 / 230.8             | 223.9 / 241.6 / 216.9 / 231.8         |   221.3 |  227.85 |   6.55 |   2.96% |
| active16Saturation  | peakMiB    | 1685.22 / 1671.13 / 1656.89 / 1670.42 | 1641.36 / 1686.03 / 1676.23 / 1665.17 | 1670.78 |  1670.7 |  -0.08 |      0% |
| active16Saturation  | hidden     | 1 / 1 / 1 / 1                         | 0 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| active16Saturation  | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral1Exposure    | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral1Exposure    | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| neutral1Exposure    | paints     | 18 / 18 / 17 / 18                     | 18 / 19 / 17 / 17                     |      18 |    17.5 |   -0.5 |  -2.78% |
| neutral1Exposure    | unmatched  | 6 / 6 / 7 / 6                         | 6 / 5 / 7 / 7                         |       6 |     6.5 |    0.5 |   8.33% |
| neutral1Exposure    | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral1Exposure    | rate       | 45.85 / 45.31 / 43.28 / 45.2          | 45.39 / 47.9 / 42.76 / 42.86          |   45.26 |   44.13 |  -1.13 |   -2.5% |
| neutral1Exposure    | p50        | 19.1 / 19.2 / 19.2 / 19.3             | 19.2 / 19.7 / 19.6 / 19.1             |    19.2 |    19.4 |    0.2 |   1.04% |
| neutral1Exposure    | p95        | 25.6 / 24.3 / 26.6 / 25.4             | 25.4 / 25.2 / 23.6 / 25.1             |    25.5 |   25.15 |  -0.35 |  -1.37% |
| neutral1Exposure    | gap        | 98.3 / 99.3 / 108 / 92.9              | 98.9 / 98 / 127.5 / 99.3              |    98.8 |    99.1 |    0.3 |    0.3% |
| neutral1Exposure    | reverse    | 18.9 / 20.5 / 19.2 / 23.7             | 19.2 / 19.7 / 18.8 / 19.1             |   19.85 |   19.15 |   -0.7 |  -3.53% |
| neutral1Exposure    | firstFinal | 26.3 / 25.1 / 66.8 / 23.5             | 35.2 / 25.5 / 34.3 / 32.1             |    25.7 |    33.2 |    7.5 |  29.18% |
| neutral1Exposure    | release    | 213.2 / 210.3 / 238.1 / 199.8         | 202.2 / 194.1 / 209.2 / 219.3         |  211.75 |   205.7 |  -6.05 |  -2.86% |
| neutral1Exposure    | last       | 217.3 / 216.7 / 243 / 205.9           | 208.6 / 200.1 / 215.5 / 225.5         |     217 |  212.05 |  -4.95 |  -2.28% |
| neutral1Exposure    | peakMiB    | 1326.33 / 1354.47 / 1327.33 / 1352.66 | 1356.47 / 1329.48 / 1327.23 / 1354.55 | 1339.99 | 1342.01 |   2.02 |   0.15% |
| neutral1Exposure    | hidden     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral1Exposure    | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral1Saturation  | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral1Saturation  | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| neutral1Saturation  | paints     | 21 / 22 / 22 / 23                     | 22 / 23 / 23 / 21                     |      22 |    22.5 |    0.5 |   2.27% |
| neutral1Saturation  | unmatched  | 3 / 2 / 2 / 1                         | 2 / 1 / 1 / 3                         |       2 |     1.5 |   -0.5 |    -25% |
| neutral1Saturation  | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral1Saturation  | rate       | 53.14 / 55.33 / 55.58 / 58.36         | 55.29 / 57.76 / 58.07 / 52.66         |   55.45 |   56.52 |   1.07 |   1.93% |
| neutral1Saturation  | p50        | 17.5 / 19.2 / 19.2 / 19.3             | 19.2 / 20.2 / 19.5 / 19.1             |    19.2 |   19.35 |   0.15 |   0.78% |
| neutral1Saturation  | p95        | 28.1 / 25.4 / 21.3 / 23.7             | 25.4 / 27 / 20.4 / 20.5               |   24.55 |   22.95 |   -1.6 |  -6.52% |
| neutral1Saturation  | gap        | 28.4 / 27.9 / 27.8 / 27.3             | 33.2 / 26.6 / 27.2 / 45.2             |   27.85 |    30.2 |   2.35 |   8.44% |
| neutral1Saturation  | reverse    | 24.1 / 19.6 / 18.6 / 18.7             | 20.4 / 26.2 / 18.7 / 20.5             |   19.15 |   20.45 |    1.3 |   6.79% |
| neutral1Saturation  | firstFinal | 83 / 65.6 / 67 / 60.4                 | 73.5 / 73.9 / 67.3 / 75.7             |    66.3 |    73.7 |    7.4 |  11.16% |
| neutral1Saturation  | release    | 207.8 / 193.8 / 204.9 / 197           | 193.3 / 202.2 / 195.9 / 277.7         |  200.95 |  199.05 |   -1.9 |  -0.95% |
| neutral1Saturation  | last       | 216.6 / 199.8 / 209 / 201             | 200 / 208.5 / 200.2 / 283.8           |     205 |  204.35 |  -0.65 |  -0.32% |
| neutral1Saturation  | peakMiB    | 1357.92 / 1373.22 / 1361.27 / 1377.28 | 1370.58 / 1387.84 / 1340 / 1369.16    | 1367.24 | 1369.87 |   2.63 |   0.19% |
| neutral1Saturation  | hidden     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral1Saturation  | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral4Exposure    | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral4Exposure    | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| neutral4Exposure    | paints     | 16 / 17 / 18 / 17                     | 17 / 17 / 16 / 14                     |      17 |    16.5 |   -0.5 |  -2.94% |
| neutral4Exposure    | unmatched  | 8 / 7 / 6 / 7                         | 7 / 7 / 8 / 10                        |       7 |     7.5 |    0.5 |   7.14% |
| neutral4Exposure    | passed     | 0 / 0 / 1 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral4Exposure    | rate       | 40.46 / 42.56 / 45.15 / 43.11         | 43.04 / 42.08 / 40.18 / 35.03         |   42.84 |   41.13 |  -1.71 |  -3.99% |
| neutral4Exposure    | p50        | 19.3 / 20 / 25.4 / 19.4               | 23.8 / 24 / 20.1 / 19.3               |    19.7 |   21.95 |   2.25 |  11.42% |
| neutral4Exposure    | p95        | 38.5 / 35.9 / 27.7 / 36.3             | 36 / 36.2 / 36 / 41.6                 |    36.1 |    36.1 |      0 |      0% |
| neutral4Exposure    | gap        | 113.6 / 111.5 / 84.6 / 99.8           | 109 / 112.9 / 126.4 / 100.5           |  105.65 |  110.95 |    5.3 |   5.02% |
| neutral4Exposure    | reverse    | 19.2 / 20.3 / 25.9 / 19.1             | 18.9 / 17.9 / 19.9 / 53.1             |   19.75 |    19.4 |  -0.35 |  -1.77% |
| neutral4Exposure    | firstFinal | 118.5 / 126 / 131.9 / 125.4           | 135.1 / 142.4 / 134.8 / 124.3         |   125.7 |  134.95 |   9.25 |   7.36% |
| neutral4Exposure    | release    | 213.7 / 209.1 / 237.3 / 221.6         | 219.4 / 239.5 / 233.9 / 223.9         |  217.65 |   228.9 |  11.25 |   5.17% |
| neutral4Exposure    | last       | 218 / 217 / 243.6 / 226               | 226 / 250.2 / 242.3 / 231.6           |     222 |  236.95 |  14.95 |   6.73% |
| neutral4Exposure    | peakMiB    | 1428.3 / 1436.5 / 1447.75 / 1406.23   | 1433.36 / 1442.67 / 1451.95 / 1429.08 |  1432.4 | 1438.01 |   5.61 |   0.39% |
| neutral4Exposure    | hidden     | 7 / 7 / 7 / 7                         | 7 / 7 / 8 / 6                         |       7 |       7 |      0 |      0% |
| neutral4Exposure    | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral4Saturation  | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral4Saturation  | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| neutral4Saturation  | paints     | 22 / 22 / 20 / 22                     | 20 / 19 / 21 / 20                     |      22 |      20 |     -2 |  -9.09% |
| neutral4Saturation  | unmatched  | 2 / 2 / 4 / 2                         | 4 / 5 / 3 / 4                         |       2 |       4 |      2 |    100% |
| neutral4Saturation  | passed     | 1 / 1 / 1 / 1                         | 1 / 0 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral4Saturation  | rate       | 55.29 / 55.22 / 50.15 / 55.4          | 50.2 / 48.16 / 52.72 / 49.85          |   55.25 |   50.03 |  -5.22 |  -9.45% |
| neutral4Saturation  | p50        | 19.1 / 25.6 / 19.7 / 25.4             | 20.5 / 20.8 / 19.4 / 23.8             |   22.55 |   20.65 |   -1.9 |  -8.43% |
| neutral4Saturation  | p95        | 29 / 26.8 / 26.9 / 26.9               | 25.2 / 34 / 26 / 27                   |    26.9 |    26.5 |   -0.4 |  -1.49% |
| neutral4Saturation  | gap        | 33.6 / 28.2 / 33.4 / 28.1             | 33.9 / 39.4 / 28.9 / 34.7             |    30.8 |    34.3 |    3.5 |  11.36% |
| neutral4Saturation  | reverse    | 17.7 / 25.4 / 18.4 / 25.4             | 18.8 / 16.3 / 19.2 / 23.8             |    21.9 |      19 |   -2.9 | -13.24% |
| neutral4Saturation  | firstFinal | 66 / 67.2 / 67.5 / 77.1               | 73.8 / 74 / 66.8 / 75.4               |   67.35 |    73.9 |   6.55 |   9.73% |
| neutral4Saturation  | release    | 204.2 / 210.6 / 200.6 / 186.7         | 211.7 / 201 / 210.5 / 199.7           |   202.4 |  205.75 |   3.35 |   1.66% |
| neutral4Saturation  | last       | 208.2 / 216.8 / 206.8 / 193.3         | 216.3 / 207.3 / 217 / 206.5           |   207.5 |   211.8 |    4.3 |   2.07% |
| neutral4Saturation  | peakMiB    | 1430.47 / 1445.8 / 1480.09 / 1406.11  | 1437.78 / 1442.8 / 1462.45 / 1410.27  | 1438.13 | 1440.29 |   2.16 |   0.15% |
| neutral4Saturation  | hidden     | 0 / 1 / 1 / 1                         | 0 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral4Saturation  | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral8Exposure    | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral8Exposure    | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| neutral8Exposure    | paints     | 13 / 18 / 18 / 14                     | 18 / 17 / 18 / 16                     |      16 |    17.5 |    1.5 |   9.38% |
| neutral8Exposure    | unmatched  | 11 / 6 / 6 / 10                       | 6 / 7 / 6 / 8                         |       8 |     6.5 |   -1.5 | -18.75% |
| neutral8Exposure    | passed     | 0 / 1 / 0 / 0                         | 0 / 0 / 1 / 0                         |       0 |       0 |      0 |       — |
| neutral8Exposure    | rate       | 32.65 / 45.32 / 45.23 / 35.46         | 45.77 / 42.94 / 45.11 / 40.28         |   40.34 |   44.02 |   3.68 |   9.12% |
| neutral8Exposure    | p50        | 24.2 / 25.5 / 25.7 / 24.9             | 24.7 / 24.9 / 25.3 / 24.1             |    25.2 |    24.8 |   -0.4 |  -1.59% |
| neutral8Exposure    | p95        | 36.4 / 26.9 / 35.2 / 36.2             | 40.8 / 33.4 / 26.3 / 36.2             |    35.7 |    34.8 |   -0.9 |  -2.52% |
| neutral8Exposure    | gap        | 111.6 / 100.5 / 95.2 / 111.9          | 97.6 / 92.4 / 95 / 95                 |  106.05 |      95 | -11.05 | -10.42% |
| neutral8Exposure    | reverse    | 24.1 / 25.5 / 25.9 / 25               | 25.6 / 15.5 / 24.8 / 18.8             |   25.25 |    21.8 |  -3.45 | -13.66% |
| neutral8Exposure    | firstFinal | 118.8 / 124.2 / 135.9 / 135.8         | 126.5 / 143.4 / 125.2 / 133.7         |     130 |   130.1 |    0.1 |   0.08% |
| neutral8Exposure    | release    | 228 / 220 / 219 / 222.7               | 213.3 / 227.9 / 234.3 / 228.3         |  221.35 |   228.1 |   6.75 |   3.05% |
| neutral8Exposure    | last       | 234.9 / 226 / 225.5 / 227             | 217.7 / 234.8 / 240.9 / 235           |   226.5 |   234.9 |    8.4 |   3.71% |
| neutral8Exposure    | peakMiB    | 1517.69 / 1507.22 / 1495.48 / 1502.69 | 1507.83 / 1541.69 / 1487.08 / 1528.8  | 1504.95 | 1518.32 |  13.37 |   0.89% |
| neutral8Exposure    | hidden     | 6 / 7 / 7 / 7                         | 7 / 7 / 6 / 8                         |       7 |       7 |      0 |      0% |
| neutral8Exposure    | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral8Saturation  | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral8Saturation  | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| neutral8Saturation  | paints     | 20 / 21 / 20 / 19                     | 22 / 21 / 21 / 20                     |      20 |      21 |      1 |      5% |
| neutral8Saturation  | unmatched  | 4 / 3 / 4 / 5                         | 2 / 3 / 3 / 4                         |       4 |       3 |     -1 |    -25% |
| neutral8Saturation  | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral8Saturation  | rate       | 50.8 / 52.38 / 50.28 / 47.64          | 55.56 / 53.04 / 52.76 / 50.16         |   50.54 |    52.9 |   2.36 |   4.67% |
| neutral8Saturation  | p50        | 23.8 / 19.2 / 25.6 / 24.5             | 25.6 / 25.2 / 25.4 / 20.7             |   24.15 |    25.3 |   1.15 |   4.76% |
| neutral8Saturation  | p95        | 30.5 / 28.9 / 27.5 / 28               | 26.9 / 26.7 / 27 / 25.8               |   28.45 |    26.8 |  -1.65 |   -5.8% |
| neutral8Saturation  | gap        | 42.6 / 32.8 / 61.8 / 33.4             | 33.7 / 33.1 / 33.2 / 45.3             |      38 |   33.45 |  -4.55 | -11.97% |
| neutral8Saturation  | reverse    | 23.6 / 19.2 / 25.4 / 25.4             | 25.5 / 25.7 / 26.2 / 25.8             |    24.5 |   25.75 |   1.25 |    5.1% |
| neutral8Saturation  | firstFinal | 74.1 / 75.3 / 66.3 / 82.2             | 74.4 / 74 / 74.5 / 84.4               |    74.7 |   74.45 |  -0.25 |  -0.33% |
| neutral8Saturation  | release    | 226 / 193.6 / 202.6 / 209.7           | 210.5 / 211.9 / 217.3 / 208.2         |  206.15 |   211.2 |   5.05 |   2.45% |
| neutral8Saturation  | last       | 233.8 / 199.8 / 209.3 / 216.1         | 215.1 / 216.5 / 225.7 / 215.2         |   212.7 |  215.85 |   3.15 |   1.48% |
| neutral8Saturation  | peakMiB    | 1621.91 / 1599.53 / 1591.56 / 1633.41 | 1597.64 / 1661.69 / 1632.06 / 1632.92 | 1610.72 | 1632.49 |  21.77 |   1.35% |
| neutral8Saturation  | hidden     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral8Saturation  | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral16Exposure   | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral16Exposure   | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| neutral16Exposure   | paints     | 12 / 13 / 12 / 12                     | 12 / 13 / 11 / 12                     |      12 |      12 |      0 |      0% |
| neutral16Exposure   | unmatched  | 12 / 11 / 12 / 12                     | 12 / 11 / 13 / 12                     |      12 |      12 |      0 |      0% |
| neutral16Exposure   | passed     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral16Exposure   | rate       | 30.26 / 32.57 / 30.22 / 30.17         | 30.27 / 32.47 / 27.59 / 30.18         |   30.24 |   30.23 |  -0.01 |  -0.03% |
| neutral16Exposure   | p50        | 25.4 / 26.1 / 27.1 / 25.4             | 25.2 / 23.7 / 26.1 / 25.5             |   25.75 |   25.35 |   -0.4 |  -1.55% |
| neutral16Exposure   | p95        | 36.2 / 37.4 / 37.2 / 37.3             | 37.4 / 36.8 / 37.2 / 37               |   37.25 |    37.1 |  -0.15 |   -0.4% |
| neutral16Exposure   | gap        | 113.4 / 111.9 / 98.8 / 96.4           | 110.8 / 98.7 / 113.3 / 111.8          |  105.35 |   111.3 |   5.95 |   5.65% |
| neutral16Exposure   | reverse    | 25.4 / 22.4 / 34.4 / 27.1             | 19.7 / 19.2 / 43.7 / 24.2             |   26.25 |   21.95 |   -4.3 | -16.38% |
| neutral16Exposure   | firstFinal | 141.7 / 135.5 / 150.2 / 140           | 142.9 / 148.7 / 133.1 / 150.7         |  140.85 |   145.8 |   4.95 |   3.51% |
| neutral16Exposure   | release    | 254.5 / 226.1 / 234.7 / 226.3         | 236.1 / 231.4 / 235.1 / 236.3         |   230.5 |   235.6 |    5.1 |   2.21% |
| neutral16Exposure   | last       | 259 / 233.5 / 241.8 / 231.4           | 240.8 / 239.8 / 240 / 241.5           |  237.65 |   240.4 |   2.75 |   1.16% |
| neutral16Exposure   | peakMiB    | 1681.45 / 1647.13 / 1690.38 / 1625.22 | 1639.77 / 1692.63 / 1683.78 / 1684.55 | 1664.29 | 1684.16 |  19.87 |   1.19% |
| neutral16Exposure   | hidden     | 8 / 8 / 8 / 7                         | 8 / 8 / 7 / 8                         |       8 |       8 |      0 |      0% |
| neutral16Exposure   | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral16Saturation | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral16Saturation | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| neutral16Saturation | paints     | 15 / 15 / 16 / 16                     | 15 / 13 / 15 / 14                     |    15.5 |    14.5 |     -1 |  -6.45% |
| neutral16Saturation | unmatched  | 9 / 9 / 8 / 8                         | 9 / 11 / 9 / 10                       |     8.5 |     9.5 |      1 |  11.76% |
| neutral16Saturation | passed     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| neutral16Saturation | rate       | 37.75 / 37.71 / 40.05 / 40.35         | 37.59 / 32.89 / 38.16 / 35.28         |    38.9 |   36.44 |  -2.46 |  -6.32% |
| neutral16Saturation | p50        | 28.9 / 27.3 / 25.4 / 25.6             | 25.4 / 25.4 / 26.1 / 25.5             |   26.45 |   25.45 |     -1 |  -3.78% |
| neutral16Saturation | p95        | 43.8 / 44.3 / 35.8 / 36.3             | 37.3 / 36.9 / 37.4 / 36.1             |   40.05 |    37.1 |  -2.95 |  -7.37% |
| neutral16Saturation | gap        | 45.4 / 33.3 / 45.6 / 32.3             | 51.2 / 39 / 33.3 / 60.4               |   39.35 |    45.1 |   5.75 |  14.61% |
| neutral16Saturation | reverse    | 25.9 / 36.5 / 34.1 / 36.3             | 36.7 / 41.6 / 35.2 / 52.8             |    35.2 |   39.15 |   3.95 |  11.22% |
| neutral16Saturation | firstFinal | 86 / 84.2 / 82.4 / 84.4               | 91.2 / 78.6 / 74.6 / 85.7             |    84.3 |   82.15 |  -2.15 |  -2.55% |
| neutral16Saturation | release    | 220.6 / 220.1 / 217.2 / 219           | 226 / 213.6 / 220 / 218.1             |  219.55 |  219.05 |   -0.5 |  -0.23% |
| neutral16Saturation | last       | 225.5 / 224.9 / 225.2 / 223.7         | 232.5 / 218.6 / 224.8 / 222.9         |  225.05 |  223.85 |   -1.2 |  -0.53% |
| neutral16Saturation | peakMiB    | 1661.27 / 1658 / 1663.31 / 1626.19    | 1621.34 / 1704.13 / 1667.08 / 1626.27 | 1659.63 | 1646.67 | -12.96 |  -0.78% |
| neutral16Saturation | hidden     | 1 / 0 / 1 / 1                         | 1 / 0 / 1 / 1                         |       1 |       1 |      0 |      0% |
| neutral16Saturation | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered1Exposure    | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered1Exposure    | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| ordered1Exposure    | paints     | 22 / 20 / 22 / 21                     | 22 / 22 / 22 / 21                     |    21.5 |      22 |    0.5 |   2.33% |
| ordered1Exposure    | unmatched  | 2 / 4 / 2 / 3                         | 2 / 2 / 2 / 3                         |     2.5 |       2 |   -0.5 |    -20% |
| ordered1Exposure    | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered1Exposure    | rate       | 55.37 / 50.71 / 55.58 / 53.27         | 55.68 / 55.56 / 55.32 / 53.1          |   54.32 |   55.44 |   1.12 |   2.06% |
| ordered1Exposure    | p50        | 22.7 / 19.4 / 24.9 / 24.4             | 23.9 / 24.7 / 19.4 / 19.9             |   23.55 |    21.9 |  -1.65 |  -7.01% |
| ordered1Exposure    | p95        | 25.4 / 23.3 / 25.3 / 25.2             | 25.4 / 25.3 / 24.8 / 25               |   25.25 |   25.15 |   -0.1 |   -0.4% |
| ordered1Exposure    | gap        | 43.4 / 44.1 / 32.3 / 33.4             | 26.2 / 26.9 / 29.7 / 33.6             |    38.4 |    28.3 |  -10.1 |  -26.3% |
| ordered1Exposure    | reverse    | 23.3 / 19.1 / 24.7 / 25.1             | 23.8 / 24.8 / 20.2 / 24.9             |      24 |    24.3 |    0.3 |   1.25% |
| ordered1Exposure    | firstFinal | 21.5 / 27.7 / 25.8 / 33.3             | 26.6 / 24.6 / 14.6 / 16.7             |   26.75 |   20.65 |   -6.1 |  -22.8% |
| ordered1Exposure    | release    | 1028.1 / 1045.7 / 1045.5 / 1020.1     | 1009.6 / 1022.4 / 1055.4 / 1049.9     |  1036.8 | 1036.15 |  -0.65 |  -0.06% |
| ordered1Exposure    | last       | 1033.2 / 1050.4 / 1050.6 / 1025.5     | 1014.5 / 1027.3 / 1059.9 / 1054.7     |  1041.8 |    1041 |   -0.8 |  -0.08% |
| ordered1Exposure    | peakMiB    | 1650.05 / 1615.69 / 1621.98 / 1618.52 | 1612.56 / 1639.03 / 1661.89 / 1614.67 | 1620.25 | 1626.85 |    6.6 |   0.41% |
| ordered1Exposure    | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered1Exposure    | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered1Saturation  | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered1Saturation  | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| ordered1Saturation  | paints     | 21 / 22 / 22 / 19                     | 20 / 22 / 21 / 21                     |    21.5 |      21 |   -0.5 |  -2.33% |
| ordered1Saturation  | unmatched  | 3 / 2 / 2 / 5                         | 4 / 2 / 3 / 3                         |     2.5 |       3 |    0.5 |     20% |
| ordered1Saturation  | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered1Saturation  | rate       | 52.71 / 55.32 / 55.28 / 48.62         | 50.25 / 55.23 / 52.94 / 52.72         |      54 |   52.83 |  -1.17 |  -2.17% |
| ordered1Saturation  | p50        | 19.4 / 19.6 / 24.4 / 19.7             | 19.7 / 20.9 / 19.3 / 23.4             |   19.65 |    20.3 |   0.65 |   3.31% |
| ordered1Saturation  | p95        | 25.7 / 23.1 / 25.5 / 28.8             | 26.5 / 25.2 / 20.3 / 25.1             |    25.6 |   25.15 |  -0.45 |  -1.76% |
| ordered1Saturation  | gap        | 28.1 / 28.1 / 28.8 / 34.7             | 50 / 28.9 / 33 / 33.1                 |   28.45 |   33.05 |    4.6 |  16.17% |
| ordered1Saturation  | reverse    | 19.9 / 19.5 / 24.9 / 16.5             | 26.5 / 23.7 / 19.8 / 23.4             |    19.7 |   23.55 |   3.85 |  19.54% |
| ordered1Saturation  | firstFinal | 26.2 / 27.1 / 27.1 / 26.9             | 27 / 16.4 / 27 / 25.7                 |      27 |   26.35 |  -0.65 |  -2.41% |
| ordered1Saturation  | release    | 995.1 / 1028.7 / 1042.3 / 1024.4      | 1016.7 / 1102.5 / 1054.4 / 1029.8     | 1026.55 |  1042.1 |  15.55 |   1.51% |
| ordered1Saturation  | last       | 1000.2 / 1033.4 / 1047.4 / 1029.4     | 1021.4 / 1107.3 / 1059 / 1034.6       |  1031.4 |  1046.8 |   15.4 |   1.49% |
| ordered1Saturation  | peakMiB    | 1672.3 / 1662.73 / 1651.38 / 1633.38  | 1633.47 / 1675.72 / 1618.09 / 1661.83 | 1657.06 | 1647.65 |  -9.41 |  -0.57% |
| ordered1Saturation  | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered1Saturation  | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered4Exposure    | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered4Exposure    | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| ordered4Exposure    | paints     | 22 / 22 / 20 / 20                     | 21 / 22 / 22 / 22                     |      21 |      22 |      1 |   4.76% |
| ordered4Exposure    | unmatched  | 2 / 2 / 4 / 4                         | 3 / 2 / 2 / 2                         |       3 |       2 |     -1 | -33.33% |
| ordered4Exposure    | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered4Exposure    | rate       | 55.15 / 55.14 / 50.14 / 50.35         | 52.9 / 55.17 / 55.36 / 55.4           |   52.75 |   55.27 |   2.52 |   4.78% |
| ordered4Exposure    | p50        | 23.1 / 23.9 / 21.1 / 20.3             | 20.1 / 24.3 / 24.4 / 24.8             |    22.1 |   24.35 |   2.25 |  10.18% |
| ordered4Exposure    | p95        | 25.2 / 25.2 / 27.8 / 24.7             | 25.7 / 25.1 / 25.4 / 25.4             |    25.2 |    25.4 |    0.2 |   0.79% |
| ordered4Exposure    | gap        | 47 / 29.8 / 37.5 / 37                 | 46.6 / 34.7 / 28.7 / 28.3             |   37.25 |    31.7 |  -5.55 |  -14.9% |
| ordered4Exposure    | reverse    | 25.2 / 20 / 18.2 / 20.7               | 19.6 / 24.2 / 23 / 25.1               |   20.35 |    23.6 |   3.25 |  15.97% |
| ordered4Exposure    | firstFinal | 22.3 / 25.2 / 26.8 / 26.7             | 27.5 / 24.2 / 26.2 / 24.1             |   25.95 |    25.2 |  -0.75 |  -2.89% |
| ordered4Exposure    | release    | 1015.3 / 1040.6 / 1037.4 / 1062.5     | 1031.1 / 1030.7 / 1088 / 1062.6       |    1039 | 1046.85 |   7.85 |   0.76% |
| ordered4Exposure    | last       | 1020.1 / 1046.1 / 1043 / 1067.4       | 1035.9 / 1035.8 / 1092.3 / 1067.7     | 1044.55 |  1051.8 |   7.25 |   0.69% |
| ordered4Exposure    | peakMiB    | 1734.97 / 1690.25 / 1690.2 / 1721.16  | 1684.22 / 1684.34 / 1720.53 / 1683.13 |  1705.7 | 1684.28 | -21.42 |  -1.26% |
| ordered4Exposure    | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered4Exposure    | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered4Saturation  | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered4Saturation  | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| ordered4Saturation  | paints     | 21 / 22 / 16 / 22                     | 22 / 22 / 20 / 21                     |    21.5 |    21.5 |      0 |      0% |
| ordered4Saturation  | unmatched  | 3 / 2 / 8 / 2                         | 2 / 2 / 4 / 3                         |     2.5 |     2.5 |      0 |      0% |
| ordered4Saturation  | passed     | 1 / 1 / 0 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered4Saturation  | rate       | 52.51 / 55.37 / 40.13 / 55.42         | 55.28 / 55.37 / 50.29 / 52.72         |   53.94 |      54 |   0.06 |   0.11% |
| ordered4Saturation  | p50        | 23.3 / 24.3 / 19.7 / 24.6             | 25 / 24.3 / 19.7 / 24.3               |    23.8 |    24.3 |    0.5 |    2.1% |
| ordered4Saturation  | p95        | 27.7 / 25.4 / 34.8 / 25.3             | 25.7 / 26 / 27.9 / 25.3               |   26.55 |   25.85 |   -0.7 |  -2.64% |
| ordered4Saturation  | gap        | 31.1 / 33 / 51.9 / 32.9               | 28.2 / 29.3 / 28.5 / 45.8             |   32.95 |    28.9 |  -4.05 | -12.29% |
| ordered4Saturation  | reverse    | 26.1 / 24.8 / 32.1 / 25.3             | 25.7 / 23.1 / 32.7 / 24.8             |    25.7 |   25.25 |  -0.45 |  -1.75% |
| ordered4Saturation  | firstFinal | 22.7 / 25.9 / 26.5 / 24.5             | 23.8 / 27.6 / 28.1 / 26.1             |    25.2 |   26.85 |   1.65 |   6.55% |
| ordered4Saturation  | release    | 1027.9 / 1079.3 / 1079.9 / 1071.5     | 1030.2 / 1022.5 / 1077.8 / 1050.5     |  1075.4 | 1040.35 | -35.05 |  -3.26% |
| ordered4Saturation  | last       | 1032.7 / 1084.2 / 1084.3 / 1076.6     | 1034.7 / 1027.2 / 1082.3 / 1055.7     |  1080.4 |  1045.2 |  -35.2 |  -3.26% |
| ordered4Saturation  | peakMiB    | 1727.06 / 1792.56 / 1747.33 / 1755.53 | 1725.03 / 1731.19 / 1755.45 / 1707.47 | 1751.43 | 1728.11 | -23.32 |  -1.33% |
| ordered4Saturation  | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered4Saturation  | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered8Exposure    | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered8Exposure    | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| ordered8Exposure    | paints     | 20 / 20 / 22 / 22                     | 23 / 21 / 22 / 22                     |      21 |      22 |      1 |   4.76% |
| ordered8Exposure    | unmatched  | 4 / 4 / 2 / 2                         | 1 / 3 / 2 / 2                         |       3 |       2 |     -1 | -33.33% |
| ordered8Exposure    | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered8Exposure    | rate       | 50.45 / 50.34 / 55.25 / 55.5          | 57.64 / 53.27 / 55.3 / 55.72          |   52.85 |   55.51 |   2.66 |   5.03% |
| ordered8Exposure    | p50        | 24.1 / 25.2 / 24.8 / 24.5             | 24.1 / 24.3 / 24.5 / 24.1             |   24.65 |    24.2 |  -0.45 |  -1.83% |
| ordered8Exposure    | p95        | 25.2 / 25.7 / 25.4 / 25.1             | 25.4 / 25.2 / 25.7 / 26.8             |    25.3 |   25.55 |   0.25 |   0.99% |
| ordered8Exposure    | gap        | 43.6 / 38.4 / 33.4 / 32.6             | 33.5 / 33.5 / 33.9 / 30.9             |    35.9 |    33.5 |   -2.4 |  -6.69% |
| ordered8Exposure    | reverse    | 21.4 / 25.2 / 25.3 / 23.5             | 23.9 / 22.9 / 24.6 / 22.5             |   24.35 |    23.4 |  -0.95 |   -3.9% |
| ordered8Exposure    | firstFinal | 24.3 / 27.3 / 29.4 / 27.7             | 23.9 / 26.9 / 27 / 22.3               |    27.5 |    25.4 |   -2.1 |  -7.64% |
| ordered8Exposure    | release    | 1335.3 / 1087.3 / 1111.1 / 1129.2     | 1027.9 / 1236.3 / 1151.2 / 1068.5     | 1120.15 | 1109.85 |  -10.3 |  -0.92% |
| ordered8Exposure    | last       | 1340.3 / 1092.3 / 1116.7 / 1134.1     | 1034 / 1241.1 / 1156 / 1073.6         |  1125.4 |  1114.8 |  -10.6 |  -0.94% |
| ordered8Exposure    | peakMiB    | 1769.55 / 1766.23 / 1725.03 / 1730.53 | 1774.13 / 1757.84 / 1734.92 / 1811.83 | 1748.38 | 1765.99 |  17.61 |   1.01% |
| ordered8Exposure    | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered8Exposure    | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered8Saturation  | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered8Saturation  | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| ordered8Saturation  | paints     | 20 / 21 / 23 / 20                     | 21 / 20 / 22 / 20                     |    20.5 |    20.5 |      0 |      0% |
| ordered8Saturation  | unmatched  | 4 / 3 / 1 / 4                         | 3 / 4 / 2 / 4                         |     3.5 |     3.5 |      0 |      0% |
| ordered8Saturation  | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered8Saturation  | rate       | 50.96 / 53.37 / 58.07 / 50.67         | 53.3 / 50.53 / 55.19 / 50.57          |   52.16 |   51.94 |  -0.22 |  -0.42% |
| ordered8Saturation  | p50        | 23.7 / 23.1 / 23 / 23.7               | 24.2 / 24.6 / 24.6 / 24.6             |    23.4 |    24.6 |    1.2 |   5.13% |
| ordered8Saturation  | p95        | 27.9 / 27.7 / 25.2 / 31.5             | 25.3 / 25.2 / 25.2 / 27.1             |    27.8 |   25.25 |  -2.55 |  -9.17% |
| ordered8Saturation  | gap        | 34.5 / 34.1 / 34 / 32.7               | 44.9 / 42.5 / 33.9 / 54.7             |   34.05 |    43.7 |   9.65 |  28.34% |
| ordered8Saturation  | reverse    | 24.2 / 21.2 / 22 / 21.8               | 25 / 24.5 / 23.3 / 25.1               |    21.9 |   24.75 |   2.85 |  13.01% |
| ordered8Saturation  | firstFinal | 25.4 / 24.8 / 32.1 / 25               | 25.2 / 23.2 / 24.3 / 24               |    25.2 |   24.15 |  -1.05 |  -4.17% |
| ordered8Saturation  | release    | 1089.7 / 1082.7 / 1143.7 / 1146.8     | 1088.5 / 1041.7 / 1116.3 / 1097.2     |  1116.7 | 1092.85 | -23.85 |  -2.14% |
| ordered8Saturation  | last       | 1093.9 / 1088 / 1149.5 / 1151.8       | 1094.3 / 1046.5 / 1121.3 / 1102.7     |  1121.7 |  1098.5 |  -23.2 |  -2.07% |
| ordered8Saturation  | peakMiB    | 1785.64 / 1787.64 / 1773.94 / 1760.75 | 1786.98 / 1737.28 / 1793.63 / 1790.73 | 1779.79 | 1788.86 |   9.07 |   0.51% |
| ordered8Saturation  | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered8Saturation  | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered16Exposure   | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered16Exposure   | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| ordered16Exposure   | paints     | 20 / 20 / 19 / 18                     | 16 / 17 / 16 / 18                     |    19.5 |    16.5 |     -3 | -15.38% |
| ordered16Exposure   | unmatched  | 4 / 4 / 5 / 6                         | 8 / 7 / 8 / 6                         |     4.5 |     7.5 |      3 |  66.67% |
| ordered16Exposure   | passed     | 0 / 0 / 0 / 0                         | 0 / 0 / 1 / 0                         |       0 |       0 |      0 |       — |
| ordered16Exposure   | rate       | 50.75 / 50.39 / 47.45 / 45.44         | 40.24 / 42.64 / 40.72 / 45.26         |   48.92 |   41.68 |  -7.24 |  -14.8% |
| ordered16Exposure   | p50        | 24.2 / 24.7 / 24.6 / 23.9             | 25 / 24.8 / 28.3 / 25.1               |    24.4 |   25.05 |   0.65 |   2.66% |
| ordered16Exposure   | p95        | 34.4 / 35.7 / 39.1 / 35.4             | 39.6 / 38.6 / 30.4 / 37.7             |   35.55 |   38.15 |    2.6 |   7.31% |
| ordered16Exposure   | gap        | 31.3 / 30.8 / 33.6 / 33.5             | 34.4 / 45.7 / 34.5 / 45               |    32.4 |   39.75 |   7.35 |  22.69% |
| ordered16Exposure   | reverse    | 43 / 36.3 / 24.8 / 25.1               | 36.7 / 41.7 / 38.6 / 24.1             |    30.7 |   37.65 |   6.95 |  22.64% |
| ordered16Exposure   | firstFinal | 28.1 / 27.5 / 34.3 / 35.6             | 24 / 24.4 / 28 / 32.6                 |    31.2 |    26.2 |     -5 | -16.03% |
| ordered16Exposure   | release    | 1189.9 / 1128.7 / 1143 / 1161.2       | 1054.8 / 1093 / 1121.6 / 1111         |  1152.1 |    1102 |  -50.1 |  -4.35% |
| ordered16Exposure   | last       | 1194.5 / 1133.7 / 1148.8 / 1166.8     | 1060 / 1098.4 / 1127.2 / 1116.9       |  1157.8 | 1107.65 | -50.15 |  -4.33% |
| ordered16Exposure   | peakMiB    | 1797.97 / 1732.48 / 1776.52 / 1802.61 | 1738.95 / 1761.69 / 1774.05 / 1748.22 | 1787.24 | 1754.95 | -32.29 |  -1.81% |
| ordered16Exposure   | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered16Exposure   | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered16Saturation | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| ordered16Saturation | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| ordered16Saturation | paints     | 19 / 15 / 19 / 18                     | 16 / 15 / 16 / 17                     |    18.5 |      16 |   -2.5 | -13.51% |
| ordered16Saturation | unmatched  | 5 / 9 / 5 / 6                         | 8 / 9 / 8 / 7                         |     5.5 |       8 |    2.5 |  45.45% |
| ordered16Saturation | passed     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered16Saturation | rate       | 47.58 / 37.66 / 47.83 / 45.54         | 40.29 / 37.85 / 40.06 / 42.96         |   46.56 |   40.17 |  -6.39 | -13.72% |
| ordered16Saturation | p50        | 24.8 / 25.3 / 24.7 / 24.5             | 25.3 / 25.3 / 24.8 / 25.2             |   24.75 |   25.25 |    0.5 |   2.02% |
| ordered16Saturation | p95        | 44.4 / 41.5 / 43.9 / 42.1             | 41.6 / 39.4 / 41.5 / 40.9             |      43 |    41.2 |   -1.8 |  -4.19% |
| ordered16Saturation | gap        | 45.5 / 51.2 / 44.9 / 50.4             | 48.9 / 45.1 / 51.1 / 48.1             |   47.95 |    48.5 |   0.55 |   1.15% |
| ordered16Saturation | reverse    | 22.9 / 22.1 / 41.6 / 25.8             | 36.9 / 42 / 53.2 / 35.5               |   24.35 |   39.45 |   15.1 |  62.01% |
| ordered16Saturation | firstFinal | 31.8 / 25.3 / 28.7 / 34.4             | 23.8 / 36.2 / 33.7 / 34.9             |   30.25 |    34.3 |   4.05 |  13.39% |
| ordered16Saturation | release    | 1116.1 / 1146.1 / 1188 / 1224.5       | 1075.9 / 1095.3 / 1086.3 / 1078       | 1167.05 | 1082.15 |  -84.9 |  -7.27% |
| ordered16Saturation | last       | 1122.2 / 1151.7 / 1193.5 / 1230.5     | 1081.4 / 1100.8 / 1091.9 / 1083.1     |  1172.6 |  1087.5 |  -85.1 |  -7.26% |
| ordered16Saturation | peakMiB    | 1789.7 / 1768.67 / 1818.91 / 1780.78  | 1781.83 / 1779.61 / 1827.56 / 1818.47 | 1785.24 | 1800.15 |  14.91 |   0.84% |
| ordered16Saturation | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| ordered16Saturation | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| amount4Texture      | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| amount4Texture      | inputs     | 25 / 25 / 25 / 25                     | 25 / 25 / 25 / 25                     |      25 |      25 |      0 |      0% |
| amount4Texture      | paints     | 22 / 22 / 22 / 22                     | 21 / 23 / 21 / 22                     |      22 |    21.5 |   -0.5 |  -2.27% |
| amount4Texture      | unmatched  | 3 / 3 / 3 / 3                         | 4 / 2 / 4 / 3                         |       3 |     3.5 |    0.5 |  16.67% |
| amount4Texture      | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| amount4Texture      | rate       | 54.48 / 54.39 / 54.48 / 54.48         | 51.95 / 57.13 / 51.99 / 54.5          |   54.48 |   53.25 |  -1.23 |  -2.26% |
| amount4Texture      | p50        | 23 / 23.2 / 24.4 / 24.3               | 23.9 / 25 / 24.8 / 24.4               |   23.75 |    24.6 |   0.85 |   3.58% |
| amount4Texture      | p95        | 25.1 / 25.5 / 25.6 / 25.2             | 25.6 / 25.3 / 25.4 / 25.2             |   25.35 |   25.35 |      0 |      0% |
| amount4Texture      | gap        | 34.3 / 28.9 / 30.5 / 34               | 28.2 / 23 / 33.7 / 27.5               |   32.25 |   27.85 |   -4.4 | -13.64% |
| amount4Texture      | reverse    | 23.1 / 23.2 / 25.2 / 24.7             | 18.7 / 25 / 23.1 / 25.1               |   23.95 |   24.05 |    0.1 |   0.42% |
| amount4Texture      | firstFinal | 25 / 24.2 / 25.1 / 25.1               | 24.1 / 25.2 / 24.2 / 25.1             |   25.05 |   24.65 |   -0.4 |   -1.6% |
| amount4Texture      | release    | 1129.8 / 1109.8 / 1133 / 1126.1       | 1079.1 / 1107.2 / 1178 / 1273.5       | 1127.95 |  1142.6 |  14.65 |    1.3% |
| amount4Texture      | last       | 1135.5 / 1116.2 / 1138.8 / 1132.3     | 1084.6 / 1112.1 / 1183.8 / 1278.5     |  1133.9 | 1147.95 |  14.05 |   1.24% |
| amount4Texture      | peakMiB    | 1590.14 / 1658.27 / 1566.25 / 1550.45 | 1620.34 / 1648.39 / 1617.64 / 1629.31 |  1578.2 | 1624.82 |  46.62 |   2.95% |
| amount4Texture      | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| amount4Texture      | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| earlierExposure     | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| earlierExposure     | inputs     | 25 / 25 / 25 / 25                     | 25 / 25 / 25 / 25                     |      25 |      25 |      0 |      0% |
| earlierExposure     | paints     | 22 / 19 / 21 / 21                     | 22 / 21 / 16 / 21                     |      21 |      21 |      0 |      0% |
| earlierExposure     | unmatched  | 3 / 6 / 4 / 4                         | 3 / 4 / 9 / 4                         |       4 |       4 |      0 |      0% |
| earlierExposure     | passed     | 1 / 0 / 1 / 1                         | 0 / 0 / 0 / 1                         |       1 |       0 |     -1 |   -100% |
| earlierExposure     | rate       | 53.67 / 46.13 / 51.27 / 51.03         | 53.51 / 51.28 / 38.79 / 51.26         |   51.15 |   51.27 |   0.12 |   0.23% |
| earlierExposure     | p50        | 21 / 20.1 / 23.9 / 24.6               | 20.2 / 25.1 / 23.4 / 24.3             |   22.45 |   23.85 |    1.4 |   6.24% |
| earlierExposure     | p95        | 30.3 / 42.4 / 30 / 29.9               | 33.1 / 36.6 / 34.7 / 30.4             |   30.15 |    33.9 |   3.75 |  12.44% |
| earlierExposure     | gap        | 30.4 / 42.4 / 30.1 / 30.1             | 33.9 / 41.8 / 43.4 / 35.9             |   30.25 |   38.85 |    8.6 |  28.43% |
| earlierExposure     | reverse    | 17.5 / 16.3 / 16.5 / 20.2             | 19.8 / 25.1 / 24.6 / 24.5             |      17 |   24.55 |   7.55 |  44.41% |
| earlierExposure     | firstFinal | 26.1 / 24.9 / 26.5 / 24.6             | 24.7 / 25.1 / 24.5 / 26.3             |    25.5 |    24.9 |   -0.6 |  -2.35% |
| earlierExposure     | release    | 1154.6 / 1183.4 / 1173.6 / 1213.1     | 1127.4 / 1124.9 / 1154.9 / 1143.1     |  1178.5 | 1135.25 | -43.25 |  -3.67% |
| earlierExposure     | last       | 1159.5 / 1189 / 1178.6 / 1218.3       | 1132.2 / 1129.6 / 1160.5 / 1148.1     |  1183.8 | 1140.15 | -43.65 |  -3.69% |
| earlierExposure     | peakMiB    | 1694.16 / 1654.8 / 1727.19 / 1656.59  | 1659.02 / 1707.28 / 1697.77 / 1659.81 | 1675.38 | 1678.79 |   3.41 |    0.2% |
| earlierExposure     | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| earlierExposure     | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| earlierSaturation   | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| earlierSaturation   | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| earlierSaturation   | paints     | 20 / 21 / 22 / 20                     | 21 / 17 / 22 / 21                     |    20.5 |      21 |    0.5 |   2.44% |
| earlierSaturation   | unmatched  | 4 / 3 / 2 / 4                         | 3 / 7 / 2 / 3                         |     3.5 |       3 |   -0.5 | -14.29% |
| earlierSaturation   | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| earlierSaturation   | rate       | 50.28 / 52.99 / 54.81 / 50.72         | 52.71 / 42.66 / 55.4 / 52.87          |   51.86 |   52.79 |   0.93 |   1.79% |
| earlierSaturation   | p50        | 23.6 / 24.7 / 24.3 / 23.8             | 24.5 / 19.8 / 24.7 / 24.3             |   24.05 |    24.4 |   0.35 |   1.46% |
| earlierSaturation   | p95        | 25 / 25.6 / 26.2 / 26.5               | 32.8 / 31.5 / 25.4 / 25.4             |    25.9 |   28.45 |   2.55 |   9.85% |
| earlierSaturation   | gap        | 33.8 / 44.3 / 46.3 / 43.7             | 34 / 50 / 30 / 33.8                   |      44 |    33.9 |  -10.1 | -22.95% |
| earlierSaturation   | reverse    | 24.8 / 24.6 / 25.9 / 24.1             | 22.8 / 28.5 / 24.7 / 24.6             |    24.7 |   24.65 |  -0.05 |   -0.2% |
| earlierSaturation   | firstFinal | 23 / 25.5 / 22.7 / 30                 | 23.7 / 25.3 / 24.7 / 25.3             |   24.25 |      25 |   0.75 |   3.09% |
| earlierSaturation   | release    | 1136.4 / 1160 / 1160 / 1130.1         | 1089.9 / 1188.9 / 1143.1 / 1156.3     |  1148.2 |  1149.7 |    1.5 |   0.13% |
| earlierSaturation   | last       | 1141.5 / 1165.1 / 1166 / 1135.7       | 1095 / 1194.1 / 1148.2 / 1161.4       |  1153.3 |  1154.8 |    1.5 |   0.13% |
| earlierSaturation   | peakMiB    | 1656.69 / 1676.88 / 1685.92 / 1673.44 | 1704.11 / 1692.03 / 1679.23 / 1675.48 | 1675.16 | 1685.63 |  10.47 |   0.63% |
| earlierSaturation   | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| earlierSaturation   | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| laterExposure       | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| laterExposure       | inputs     | 24 / 24 / 24 / 24                     | 24 / 24 / 24 / 24                     |      24 |      24 |      0 |      0% |
| laterExposure       | paints     | 22 / 21 / 21 / 20                     | 20 / 22 / 21 / 21                     |      21 |      21 |      0 |      0% |
| laterExposure       | unmatched  | 2 / 3 / 3 / 4                         | 4 / 2 / 3 / 3                         |       3 |       3 |      0 |      0% |
| laterExposure       | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| laterExposure       | rate       | 55.19 / 52.79 / 52.96 / 50            | 50.31 / 55.37 / 52.74 / 52.88         |   52.88 |   52.81 |  -0.07 |  -0.13% |
| laterExposure       | p50        | 24.1 / 24.5 / 24.3 / 24.9             | 19.9 / 24.7 / 24.9 / 24.3             |    24.4 |    24.5 |    0.1 |   0.41% |
| laterExposure       | p95        | 25.2 / 25.9 / 26.1 / 25.8             | 26.2 / 25.1 / 26.6 / 26.6             |   25.85 |    26.4 |   0.55 |   2.13% |
| laterExposure       | gap        | 33.7 / 34.6 / 33.2 / 38.7             | 33.8 / 33.9 / 34.2 / 33.7             |   34.15 |   33.85 |   -0.3 |  -0.88% |
| laterExposure       | reverse    | 23 / 24.2 / 24.8 / 22.4               | 19.7 / 24.3 / 24.8 / 21.6             |    23.6 |   22.95 |  -0.65 |  -2.75% |
| laterExposure       | firstFinal | 23.1 / 24 / 24.9 / 23.5               | 24.2 / 16.1 / 24.6 / 23.9             |   23.75 |   24.05 |    0.3 |   1.26% |
| laterExposure       | release    | 1159.2 / 1150.7 / 1121 / 1160.9       | 1115.9 / 1104.4 / 1138.8 / 1155.4     | 1154.95 | 1127.35 |  -27.6 |  -2.39% |
| laterExposure       | last       | 1164 / 1155.8 / 1126 / 1166.4         | 1120.8 / 1109 / 1144.1 / 1160.3       |  1159.9 | 1132.45 | -27.45 |  -2.37% |
| laterExposure       | peakMiB    | 1691 / 1639.48 / 1656.91 / 1667.28    | 1671.19 / 1673.02 / 1698.48 / 1656.22 |  1662.1 | 1672.11 |  10.01 |    0.6% |
| laterExposure       | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| laterExposure       | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| laterSaturation     | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| laterSaturation     | inputs     | 25 / 25 / 25 / 25                     | 25 / 25 / 25 / 25                     |      25 |      25 |      0 |      0% |
| laterSaturation     | paints     | 23 / 20 / 22 / 21                     | 22 / 22 / 21 / 22                     |    21.5 |      22 |    0.5 |   2.33% |
| laterSaturation     | unmatched  | 2 / 5 / 3 / 4                         | 3 / 3 / 4 / 3                         |     3.5 |       3 |   -0.5 | -14.29% |
| laterSaturation     | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| laterSaturation     | rate       | 57.4 / 50.28 / 54.43 / 52.62          | 55.42 / 55.3 / 52.79 / 55.21          |   53.52 |   55.25 |   1.73 |   3.23% |
| laterSaturation     | p50        | 24.1 / 19.8 / 23.6 / 23.7             | 24.3 / 19.4 / 24.8 / 24.2             |   23.65 |   24.25 |    0.6 |   2.54% |
| laterSaturation     | p95        | 26 / 25 / 30 / 24                     | 25.7 / 20 / 25.5 / 25.3               |    25.5 |    25.4 |   -0.1 |  -0.39% |
| laterSaturation     | gap        | 31.4 / 35.7 / 30.1 / 45.2             | 31.2 / 32.9 / 44.1 / 34.5             |   33.55 |    33.7 |   0.15 |   0.45% |
| laterSaturation     | reverse    | 23.8 / 18.4 / 24 / 23.4               | 25.3 / 19.5 / 24.7 / 22.7             |    23.6 |    23.7 |    0.1 |   0.42% |
| laterSaturation     | firstFinal | 22.9 / 15.3 / 26.8 / 23               | 25.3 / 16.4 / 27 / 23.5               |   22.95 |    24.4 |   1.45 |   6.32% |
| laterSaturation     | release    | 1152.3 / 1174.3 / 1143.2 / 1138.2     | 1123.5 / 1168.8 / 1105.1 / 1120.3     | 1147.75 |  1121.9 | -25.85 |  -2.25% |
| laterSaturation     | last       | 1157.5 / 1179.1 / 1148.3 / 1143.1     | 1127.9 / 1173.2 / 1109.9 / 1124.8     |  1152.9 | 1126.35 | -26.55 |   -2.3% |
| laterSaturation     | peakMiB    | 1710.72 / 1711.84 / 1725.22 / 1707.16 | 1738.11 / 1716.66 / 1716.89 / 1700.81 | 1711.28 | 1716.78 |    5.5 |   0.32% |
| laterSaturation     | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| laterSaturation     | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| 24mp1               | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| 24mp1               | inputs     | 25 / 25 / 25 / 25                     | 25 / 25 / 25 / 25                     |      25 |      25 |      0 |      0% |
| 24mp1               | paints     | 19 / 22 / 23 / 22                     | 22 / 19 / 17 / 21                     |      22 |      20 |     -2 |  -9.09% |
| 24mp1               | unmatched  | 6 / 3 / 2 / 3                         | 3 / 6 / 8 / 4                         |       3 |       5 |      2 |  66.67% |
| 24mp1               | passed     | 0 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| 24mp1               | rate       | 47.08 / 54.37 / 57.19 / 54.69         | 54.75 / 47.37 / 42.14 / 52.14         |   54.53 |   49.75 |  -4.78 |  -8.77% |
| 24mp1               | p50        | 19.9 / 19.6 / 19.7 / 19.6             | 19.3 / 19.6 / 19.8 / 20.1             |   19.65 |    19.7 |   0.05 |   0.25% |
| 24mp1               | p95        | 33.7 / 25.1 / 21.9 / 21.3             | 24.6 / 25.6 / 22.8 / 23               |    23.5 |    23.8 |    0.3 |   1.28% |
| 24mp1               | gap        | 63.4 / 35 / 27.3 / 44.3               | 34.3 / 34 / 88.5 / 50.3               |   39.65 |    42.3 |   2.65 |   6.68% |
| 24mp1               | reverse    | 19.3 / 35.8 / 19.8 / 19.5             | 20 / 24.9 / 75.1 / 21                 |   19.65 |   22.95 |    3.3 |  16.79% |
| 24mp1               | firstFinal | 22.1 / 16.5 / 16.3 / 15.4             | 17.2 / 16.7 / 27.8 / 16.5             |    16.4 |   16.95 |   0.55 |   3.35% |
| 24mp1               | release    | 4004.5 / 3950.3 / 4325.1 / 4021       | 3987.7 / 3999.4 / 4096.3 / 4293.3     | 4012.75 | 4047.85 |   35.1 |   0.87% |
| 24mp1               | last       | 4008.6 / 3955.7 / 4330.3 / 4026.1     | 3991.8 / 4004.9 / 4101.8 / 4298.6     | 4017.35 | 4053.35 |     36 |    0.9% |
| 24mp1               | peakMiB    | 3189.89 / 3192.42 / 3294.13 / 3140.8  | 3474.55 / 3390.09 / 3214.47 / 3386.36 | 3191.15 | 3388.23 | 197.08 |   6.18% |
| 24mp1               | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| 24mp1               | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| 24mp2               | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| 24mp2               | inputs     | 25 / 25 / 25 / 25                     | 25 / 25 / 25 / 25                     |      25 |      25 |      0 |      0% |
| 24mp2               | paints     | 22 / 23 / 21 / 23                     | 21 / 23 / 22 / 21                     |    22.5 |    21.5 |     -1 |  -4.44% |
| 24mp2               | unmatched  | 3 / 2 / 4 / 2                         | 4 / 2 / 3 / 4                         |     2.5 |     3.5 |      1 |     40% |
| 24mp2               | passed     | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| 24mp2               | rate       | 54.33 / 56.85 / 52.23 / 57.02         | 52.38 / 58.26 / 54.55 / 53.03         |   55.59 |   53.79 |   -1.8 |  -3.24% |
| 24mp2               | p50        | 20 / 23.4 / 19.9 / 19.6               | 19.2 / 19.6 / 19.7 / 23.3             |   19.95 |   19.65 |   -0.3 |   -1.5% |
| 24mp2               | p95        | 29 / 27 / 26.6 / 24.3                 | 25.5 / 28.2 / 25 / 29                 |    26.8 |   26.85 |   0.05 |   0.19% |
| 24mp2               | gap        | 36.8 / 27.8 / 39 / 35.4               | 49.9 / 22.8 / 45.3 / 29.5             |    36.1 |    37.4 |    1.3 |    3.6% |
| 24mp2               | reverse    | 16.7 / 24.1 / 26 / 19.5               | 16.1 / 28.2 / 25 / 27.4               |    21.8 |    26.2 |    4.4 |  20.18% |
| 24mp2               | firstFinal | 16.5 / 15.2 / 18.3 / 29.3             | 17.5 / 25.9 / 26.2 / 24.8             |    17.4 |   25.35 |   7.95 |  45.69% |
| 24mp2               | release    | 4022.9 / 3968.1 / 4015 / 4159.1       | 4233.7 / 4038.7 / 3901.4 / 4088       | 4018.95 | 4063.35 |   44.4 |    1.1% |
| 24mp2               | last       | 4028.1 / 3973.2 / 4020.1 / 4164       | 4237.6 / 4043.5 / 3906.3 / 4092.9     |  4024.1 |  4068.2 |   44.1 |    1.1% |
| 24mp2               | peakMiB    | 4011.27 / 4014.39 / 4088.17 / 4098.11 | 3866.41 / 4138.98 / 3926.19 / 3992.22 | 4051.28 |  3959.2 | -92.08 |  -2.27% |
| 24mp2               | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| 24mp2               | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| 24mp3               | drags      | 1 / 1 / 1 / 1                         | 1 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| 24mp3               | inputs     | 25 / 25 / 25 / 25                     | 25 / 25 / 25 / 25                     |      25 |      25 |      0 |      0% |
| 24mp3               | paints     | 21 / 19 / 21 / 22                     | 18 / 20 / 23 / 20                     |      21 |      20 |     -1 |  -4.76% |
| 24mp3               | unmatched  | 4 / 6 / 4 / 3                         | 7 / 5 / 2 / 5                         |       4 |       5 |      1 |     25% |
| 24mp3               | passed     | 1 / 1 / 1 / 1                         | 0 / 1 / 1 / 1                         |       1 |       1 |      0 |      0% |
| 24mp3               | rate       | 52.11 / 46.98 / 52.96 / 54.58         | 45.48 / 50.42 / 57.76 / 50.51         |   52.53 |   50.47 |  -2.06 |  -3.92% |
| 24mp3               | p50        | 19.8 / 19.6 / 23.9 / 23.4             | 17 / 20.1 / 24.4 / 19.8               |    21.6 |   19.95 |  -1.65 |  -7.64% |
| 24mp3               | p95        | 25.7 / 29.6 / 25.8 / 27.9             | 38 / 25.2 / 25.1 / 28.4               |   26.85 |    26.8 |  -0.05 |  -0.19% |
| 24mp3               | gap        | 39.3 / 50.6 / 37.4 / 34.6             | 34.7 / 40.8 / 29 / 33.8               |   38.35 |   34.25 |   -4.1 | -10.69% |
| 24mp3               | reverse    | 20.1 / 23 / 24.5 / 20.8               | 13.3 / 25.7 / 24.6 / 25.2             |    21.9 |    24.9 |      3 |   13.7% |
| 24mp3               | firstFinal | 17.2 / 16.4 / 26.2 / 33.7             | 16.2 / 34.5 / 32.9 / 24.5             |    21.7 |    28.7 |      7 |  32.26% |
| 24mp3               | release    | 4501.7 / 4155.1 / 4378.7 / 4446.9     | 4413.2 / 4126.6 / 4329 / 4034.4       |  4412.8 |  4227.8 |   -185 |  -4.19% |
| 24mp3               | last       | 4506.6 / 4159.4 / 4383.1 / 4451.3     | 4417.4 / 4131.7 / 4334.1 / 4039.4     |  4417.2 |  4232.9 | -184.3 |  -4.17% |
| 24mp3               | peakMiB    | 4026.22 / 3971.98 / 4174.03 / 3993.28 | 3951.86 / 4100.72 / 3920.97 / 3964.8  | 4009.75 | 3958.33 | -51.42 |  -1.28% |
| 24mp3               | hidden     | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |
| 24mp3               | stale      | 0 / 0 / 0 / 0                         | 0 / 0 / 0 / 0                         |       0 |       0 |      0 |       — |

</details>
