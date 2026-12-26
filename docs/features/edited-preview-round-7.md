# Round 7: editing a Sony RAW before native detail arrives

**[PR #252](https://github.com/VaclavKlima/Irodori/pull/252) · 24 December 2026 · Apple M4 Pro, Metal.** [Reviewed production](https://github.com/VaclavKlima/Irodori/commit/e7695d752c0b2bd8300f37878d1fa2c6c6af670b) → [measured implementation](https://github.com/VaclavKlima/Irodori/commit/0dc40b1f1713f9c40b067437cb8ea85c1ceea904). [Review dispositions](#review-dispositions) · [paired outcomes](#matched-outcomes) · [additional controls](#additional-controlled-launches) · [verification](#registered-verification) · [reproduction](#reproduction-and-identities) · [per-run tables](#detailed-paired-results).

Extract the [measurements ZIP](https://github.com/VaclavKlima/Irodori/releases/download/evidence-pr252-r6-r8/irodori-pr252-benchmarks-r6-r8.zip)
outside the checkout ([SHA-256 and commands](edited-preview-reuse.md#benchmark-archive)).
This report uses `docs/features/edited-preview-round-7.json` in the extracted directory.

**The three preview races are fixed in the tested cases. The Mac path is not ready for acceptance.** A write can finish before the first conversion starts, a slider can return to an earlier value, and the window can change after a cache hit. The final image now has to belong to the right input, request and display. The extra controls went from **25/36 to 36/36**, including a GPU-warm drag that previously never saved. All 12 controlled committed drafts matched the entire worker image and all three graph paths. These are digital checks, not a physical HDR calibration.

The largest change a photographer can see is on a **GPU return**. The first view still appears in about 38 ms, but the first visible Exposure change moved from **1422.05 to 985.7 ms** from selection. All four pairs improved. This now beats a cold 100 ms edit (1090.15 ms); automatic and disk hits still take longer to edit than cold. The faster path does not use a display bitmap for editing.

**Quick releases are still mostly a wait after letting go.** All 16 final values matched on each build. On A, all 16 appeared after release, and 36 of the 52 events were unmatched. The already-open feathered RAW still missed the combined rate and latency targets on all eight drags. Prepared Texture held the last correct photo instead of going blank throughout the drag, but showed **zero** live changes. Heavy Fit, native detail, Depth refinement and HDR slider targets remain open.

Four retained pairs passed **76/76 core, 116/120 standard and 72/72 additional release/interrupt probes per build**. The four standard failures per build were the HDR slider benchmark, which also failed every isolated retry. All 636 comparable quality checks matched. The first four pairs exposed a navigation regression and are [recorded separately](#scheduling-experiment-excluded-from-the-final-pairs), not pooled with the retained implementation.

The [30-minute session](#extended-session) passed with 551 visits across 104 catalog entries, 24 unique Sony RAWs, manual and local MCP edits, background export and a restart. No real supported 24 MP or larger RAW was available. The [independent verification](#interpreting-the-registered-runs) retains the new display-test setup failure and the existing numerical, asset, timing and screen-capture failures. This report does not establish acceptance on Bazzite or other GPUs.

## What changed on this Mac

Times in ms except useful changes per second. B is reviewed production, A is the retained implementation. Each uses four fresh launches with identical observers in alternating order. Except for quick releases, these are medians of first-attempt launch summaries. Δ is A minus B, not a component of another latency. The detailed tables also show each run and the median within-pair change. The quick rows pool only the click and 50/100/250 ms gestures; the ordinary driver waits for feedback before release. GPU, automatic and disk edit rows start at selection, not at first paint, and use the same 100 ms gesture with no early intent.

| What the photographer sees                              |       B |       A |       Δ |     Δ % |
| ------------------------------------------------------- | ------: | ------: | ------: | ------: |
| First accepted Exposure input → first matching image    |  299.35 |   294.6 |   -4.75 |  -1.59% |
| Selection → first changed Exposure image                | 1055.35 |  1052.4 |   -2.95 |  -0.28% |
| First accepted Temperature input → first matching image |  198.15 |  195.25 |    -2.9 |  -1.46% |
| Quick Exposure release → last draft, pooled median      |  253.95 |   233.2 |  -20.75 |  -8.17% |
| Quick Exposure release → last draft, pooled p95         |   320.8 |   271.1 |   -49.7 | -15.49% |
| GPU return → editable Exposure                          |  1071.1 |  683.75 | -387.35 | -36.16% |
| GPU return → first changed image                        | 1422.05 |   985.7 | -436.35 | -30.68% |
| GPU return → first changed Temperature image            |    1384 | 1000.25 | -383.75 | -27.73% |
| Automatic display hit → first changed image             | 1224.15 | 1142.75 |   -81.4 |  -6.65% |
| Disk return → first changed image                       |  1436.6 | 1341.55 |  -95.05 |  -6.62% |
| Eight masks, cold Fit                                   |   776.2 |   791.1 |    14.9 |   1.92% |
| Same recipe, native without a new edit                  |  7767.3 |  7266.1 |  -501.2 |  -6.45% |
| Same recipe, native with Fit disabled                   |  6802.4 |  6418.7 |  -383.7 |  -5.64% |
| Different recipe with saved Depth, cold Fit             |     951 |  936.65 |  -14.35 |  -1.51% |
| Same Depth recipe, native                               |  5386.1 |  5352.7 |   -33.4 |  -0.62% |
| Open feathered RAW, useful changes/s                    |   28.63 |    28.8 |    0.17 |   0.59% |
| Same drag, input latency p95                            |    55.4 |    52.9 |    -2.5 |  -4.51% |
| Depth focus release → normal                            | 5223.25 | 5118.65 |  -104.6 |     -2% |
| Depth radius release → normal                           |  5467.9 |  5482.4 |    14.5 |   0.27% |
| Paced HDR Exposure at Fit, image p95                    |   48.05 |   46.55 |    -1.5 |  -3.12% |
| Continuous HDR Exposure at Fit, image p95               |   79.05 |    72.4 |   -6.65 |  -8.41% |
| Fresh HDR export p95                                    | 3210.68 | 3306.07 |   95.39 |   2.97% |
| Warm working-source HDR export p95                      | 2718.21 | 2774.65 |   56.44 |   2.08% |

### Acceptance checks

- First response ≤50 ms: 0/4 → 0/4 ordinary Exposure and 0/4 → 0/4 Temperature launches. Cold eight-mask Fit ≤300 ms: 0/4 → 0/4. Native ≤3 s: 0/4 → 0/4.
- Depth release ≤1.5 s: 0/4 → 0/4 focus and 0/4 → 0/4 radius. These measure refinement, not the much cheaper provisional focus changes.
- On the feathered RAW, 0/8 → 0/8 drags cleared **both** ≥30 useful changes/s and p95 ≤33 ms. Across the wider adjustment mix, 3867/4804 → 3861/4804 inputs matched; 126/168 → 123/168 drags cleared both limits.
- Full-size fresh HDR export p95 <4 s: 4/4 → 4/4 launches. Ten exports per launch; nearest-rank p95 is the slowest of ten. Individual paired p95s: 3332.04 / 3124.9 / 3272.77 / 3148.59 → 3270.09 / 3372.03 / 3075.93 / 3342.04 ms. No claim about larger camera inputs.

### Returning to edited photos

The first four rows use existing edited views. Native is for the final selection of each rapid loop, which has a different cost from a first display hit. Requests and stale dwell are totals over all loops; the remaining times are medians of run summaries. A missed visit contributes to the denominator but not the hit latency.

| Rapid mode | Under 100 ms B / A  | First hit ms | Requests | Stale ms | Last native ms  |
| ---------- | ------------------- | ------------ | -------- | -------- | --------------- |
| preseeded  | 39 of 40 / 40 of 40 | 54.3 / 56.6  | 4 / 4    | 0 / 0    | 722.4 / 780.05  |
| warm       | 40 of 40 / 40 of 40 | 54.6 / 54.48 | 4 / 4    | 0 / 0    | 728.8 / 778.45  |
| predicted  | 40 of 40 / 40 of 40 | 56.08 / 55.8 | 4 / 4    | 0 / 0    | 744.2 / 778.55  |
| automatic  | 40 of 40 / 40 of 40 | 58.63 / 57.7 | 0 / 0    | 0 / 0    | 5331.3 / 4969.7 |
| cold       | 0 of 40 / 0 of 40   | — / —        | 40 / 40  | 0 / 0    | 5020.2 / 5198.6 |

| Other navigation tests | First visible ms B / A | p95 ms          | Native ms         |
| ---------------------- | ---------------------- | --------------- | ----------------- |
| Six first visits       | 745.05 / 731.58        | 793.55 / 808.25 | — / —             |
| Six returns            | 60.42 / 60.9           | 67.95 / 67      | — / —             |
| After restart          | 68.1 / 67.8            | 73.85 / 68.7    | — / —             |
| New mask combination   | 209.13 / 205.38        | 290.4 / 301.25  | 2564.43 / 2746.85 |
| Mask GPU hit           | 24.73 / 25.35          | 54.85 / 50.1    | 1164.9 / 1159.65  |
| Mask disk hit          | 65.65 / 71             | 74.7 / 78.1     | — / —             |

| Foreground selection after save | Idle job active B / A | Cancellation observed at ms | Drain at ms  | First correct view ms | Native ms         |
| ------------------------------- | --------------------- | --------------------------- | ------------ | --------------------- | ----------------- |
| 600 ms                          | 0 of 4 / 0 of 4       | — / —                       | — / —        | 617.8 / 604.85        | 5184.1 / 4909     |
| 1100 ms                         | 4 of 4 / 4 of 4       | -18.51 / -18.4              | 85.84 / 90.4 | 685.3 / 669.5         | 5235.8 / 4932.5   |
| 12000 ms                        | 0 of 4 / 0 of 4       | — / —                       | — / —        | 73.4 / 71.3           | 5771.75 / 5327.55 |

The cancellation and drain times are relative to the main-process request. Negative cancellation times mean the earlier UI activity already signaled cancellation. First view and native use selection as their origin. Missing timestamps are not zeroes.

### Regressions and limits

- **Returning without editing still has a cost.** The last photo in a warm reversal reached native readiness later in all four pairs, by 35.7–61 ms. The same direction appears in the preseeded and predicted loops. The initial candidate had added about 300 ms. The retained scheduling change removed most, not all, of that regression. In contrast the final automatic visit improved from 5331.3 to 4969.7 ms. One preseeded visit missed on B (`b07`). All cold visits missed on both. The automatic loop still spent a median 385.95 ms of 1900 ms blank on A; a quick hit is not a continuous image. After 12 s idle, each build prepared six views using 116,999,040 bytes of files. Neither started an HDR request during the timed automatic loop. The predicted loop recorded no recipe predictions, so its label is **not** evidence of successful lookahead.
- **Eight masks:** Detail improved in every pair. Native improved in three, but `a06` was 8292.1 vs `b06` 7777.8 ms. Crop improved in the isolated runs but **not** in the combined median (1173.94 → 1206.33 ms, two wins in four). The mask stage was also slower (2085.3 → 2164.23 ms), and first Fit regressed 14.9 ms. A new mask combination painted slightly sooner but native readiness went from 2564.43 to 2746.85 ms. Fresh HDR export p95 rose 95.39 ms while remaining under 4 s in every paired launch. These small samples do not establish which change caused every difference.
- **Depth:** the authenticated parent won 4/12 → 3/12 times on the paired ZV-1 saves. A's median per-launch parent and fresh times were 612.3 / 589.65 ms. On the other two originals it won 6/6 on A. The six cases on other sources are separate, not a reason to always choose reuse or to drop authentication. The focus and radius sliders have acceptable provisional latencies here, but release to normal takes over five seconds.
- **Ordered 16-mask raster:** neither control met both live limits on either build. Exposure matched 73 → 68 of 96 inputs, with 46.61 → 42.73 useful changes/s and 36.85 → 37.6 ms p95. Saturation matched 64 → 61 of 96, with 40.43 → 38.89 useful changes/s and 43.2 → 41.65 ms p95. Exposure release to normal increased by 11.75 ms and Saturation by 49.6 ms. Active four-root Saturation release also rose (195.55 → 224.5 ms). No stale or hidden frame was sampled in the ordered-16 series, but the wider 168-drag mix recorded 148 → 152 hidden observations. These are counts, not blank durations. Maximum sampled process working sets in that mix were 4084.58 → 4152.08 MiB.
- **HDR:** at both zooms, across eight controls and four launches, paced feedback covered all 2560 image and graph opportunities per build. Continuous feedback covered 777 → 770 images and 766 → 757 graphs out of 2560. No run's 32 individual cases cleared every condition. Continuous Fit Shadows image p95 increased from 58.2 to 80.3 ms even though Fit Exposure improved. In the separate one-second Fit trace at requested 120 Hz, A received 385 inputs across four launches, showed 129 distinct images and 129 graph changes during input, then eight more of each after input. Requested rate is not achieved rate.
- **Manual and agent edits:** the ten-second local MCP sequence had a median 22 calls but only two matching paints on each build. The last call to a matching image increased from 2121.65 to 2165.35 ms. The subsequent manual edit fell from 2170.9 to 1841.45 ms. A quick tool reply is not a quick photograph.

## Review dispositions

The [review body](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6486828040) and all ten inline comments refer to `e7695d7`. Fixes address presentation continuity, not a finding of history corruption. The ungated warm-drag problem was an additional finding.

| Review                                                                                | Disposition                                       | What changed and how to check                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [R7.1](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496870)        | Implemented                                       | The local gesture binds its occurrence before policy, device or blit setup. `edits:update` carries a transient request, source, base revision, generation and physical viewport identity. The confirmed write supplies the actual final EV/WB. Only that conversion can finish for up to 650 ms. History does not await it. No policy IPC on each subsequent drain. See `hdr-first-surface-service` behind retarget and `control policy` on both sliders.        |
| [R7.2](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496876)        | Implemented                                       | Equal parameters are not equal occurrences. Reject a superseded #1, allow a matching #3, and keep only one replaceable pending change. The worker-receipt barrier holds #1 across pointer-up. Test A → B → A and A → B → C for both ACK orders, cancellation, timeout, external change, navigation, exactly one saved revision and Undo.                                                                                                                         |
| [R7.3](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496889)        | Implemented                                       | A positive lookup is valid only for the same live subscription and fenced display after the wait. `fit-reopen` rechecks after admission and storage reservation. A mismatch requests pixels, not just an editable token; a stable hit avoids a second transfer. The window test uses physical resize, simulated DPR and a capability-generation change.                                                                                                          |
| [R7.4](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496899)        | Observer corrected                                | Hold all selected native replies after submission; release all barriers on cleanup. A second native response or a new Fit cannot pass the original-draft gate. Require the exact final serial and graph before release. Separately test ungated input, without delaying native delivery or instrumenting the draft buffer.                                                                                                                                       |
| [R7.5](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496909)        | Observer corrected                                | Check all visible layers, not a prefiltered subset. The negative controls include wrong identity behind a valid canvas, hidden-only frames, rollback, late delivery and intentional switch. Display changes follow the real generation event. Device loss must reach the requested native revision or show an explicit Retry GPU action.                                                                                                                         |
| [R7.6](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496918)        | Implemented                                       | Start and retry outside the interactive async context. Keep at most eight latest tasks through waits; do not delete replacements or drain a busy queue. Recheck before GPU work. The one-second retry does not enqueue repeated conversions. `saved-fit-queue` checks six real cache lookups and bins with a controlled worker, including a held display, active drag, speculative owner, new revision and shutdown. Real six-photo experiments remain separate. |
| [R7.7](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496931)        | Estimator fixed; camera evidence limited          | Model only the proven normalized correction path by live allocation phase. Do not raise a limit. The 24 MP synthetic input can now reach a later gate. The 6240 × 4160 example still exceeds the native HDR and Texture limits.                                                                                                                                                                                                                                  |
| [R7.8](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496940)        | Revised after the first four pairs                | Wait once, for up to 300 ms after a display hit, only without a completed source. Check existing hover/focus and new pointer, key or focus intent. The main process yields the cached reply without another 300 ms wait. Reopen the authenticated parent, never a bitmap. Compare actual dispatch, adoption and first-change timestamps.                                                                                                                         |
| [R7.9](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496951)        | Retained both measured changes                    | Lease-scoped immutable packed masks and R8 atlas, plus grouped projected roots with one checked status vector. Only the same source, projected geometry and mask input can reuse. One retained packet (≤16 MiB including encoded metadata) and one atlas (≤32 MiB), charged within the existing redisplay reservation; close at retarget, failure or release. No persistent data or new full-resolution cache.                                                   |
| [R7.10](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5038496961)       | Rejected coverage prototype; sustained gates open | Compare longer reversing traces, no masks, feathered, ordered and prepared Texture. Extra coverage storage did not earn a user-visible gain. Preserve the authenticated image while dragging prepared Texture, without counting it as feedback. No change to global color arithmetic, mask order, halo, histogram or reference precision.                                                                                                                        |
| [R7.11](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6486828040) | Native improvement; acceptance open               | Refill the existing bounded Detail and crop windows only after their single-flight owner finishes. Check sensor, parent, candidate and union, cold with/without Fit, idle competition and authenticated Depth on additional originals. Keep ordered-16, HDR slider, HDR assets, preview and full-size export gates.                                                                                                                                              |

### Interpreting the evidence

- Each launch has its own catalog and output directory. First attempts, isolated retries, blocked-stage resumes, release probes, uninstrumented timing and timestamp diagnostics remain separate. Exit 2 includes platform or policy deferrals; counts overlap when cheap checks recur. The long session is independent of every latency comparison.
- Input means a trusted event on the enabled control. Multiple events with equal values are distinct. A match needs the original request, selected source, revision, generation and occurrence. A later Fit or native draw has a separate receipt. A release-only result does not contribute to sustained rate. A held correct base image is neither a useful update nor a blank. A sampled blank is a real gap. An earlier serial may not masquerade as the last event even if the global values are equal.
- The controlled comparison reads the complete submitted RGBA16F draft drawing buffer, dropping only row padding. Its SHA-256 must equal the corresponding worker conversion. All three graph paths must equal the projected bins. This readback is off in ordinary timing trials. The standard paired probes also check a 600 × 368 centered native half-float readback and settled graph. These are digital checks, not physical measurements of the panel. Separate compositor captures include the OS display transform; mean byte error on a provisional projection is not a native quality tolerance.
- Timings are local monotonic clocks. Selection-to-visible uses the actual timestamp from each run. Waits, GPU work, processing, hashing and publication can overlap. A row is not reconstructed by adding independent medians or subtracting percentiles. Input latencies condition on observed matches; unmatched inputs, coalescing, refusals and misses are reported separately. Dwell intervals split the preceding interval before observing a new frame. Confirmation requires the same receipt across paints. The target cadence is not the measured input rate.

## Matched outcomes

Runs below are new launches on the same display. B is reviewed production with the corrected observers; A is the ordinary candidate. Each count is a first attempt. The individual retries below never replace them.

| Run | Core / 19 | All / 30 | Release probes / 18 | Failures / skips | Seconds excluding retries |
| --- | --------: | -------: | ------------------: | ---------------: | ------------------------: |
| b05 |        19 |       29 |                  18 |            1 / 0 |                    955.24 |
| a05 |        19 |       29 |                  18 |            1 / 0 |                    936.66 |
| a06 |        19 |       29 |                  18 |            1 / 0 |                    939.51 |
| b06 |        19 |       29 |                  18 |            1 / 0 |                    947.21 |
| b07 |        19 |       29 |                  18 |            1 / 0 |                    962.27 |
| a07 |        19 |       29 |                  18 |            1 / 0 |                    940.37 |
| a08 |        19 |       29 |                  18 |            1 / 0 |                    939.06 |
| b08 |        19 |       29 |                  18 |            1 / 0 |                    944.03 |

### First-attempt failures

| Run       | Failed case                                                                                                  | Retry: pass / fail / skip | Seconds |
| --------- | ------------------------------------------------------------------------------------------------------------ | ------------------------- | ------: |
| b05-burst | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0 / 1 / 0                 |   53.87 |
| a05-burst | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0 / 1 / 0                 |   54.51 |
| a06-burst | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0 / 1 / 0                 |   53.84 |
| b06-burst | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0 / 1 / 0                 |   53.89 |
| b07-burst | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0 / 1 / 0                 |   53.87 |
| a07-burst | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0 / 1 / 0                 |   53.83 |
| a08-burst | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0 / 1 / 0                 |   53.89 |
| b08-burst | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input | 0 / 1 / 0                 |   53.78 |

### Quality comparison counts

Comparable: **636/636**. Settled samples, prepared planes, sequence exports and Depth: 228/228. Full-size HDR JPEG SHA-256: 160/160. Native center and settled graph after early input: 120/120. Within-arm cache versus cold checks: 128/128. These are comparison counts, not unique photos. Unavailable pairs: 0. Details by run and arm are in the JSON.

The cold workload checks sensor, parent, candidate and union. It also checks the prepared key against the corresponding no-hint run. Mask IDs are generated by the isolated catalogs, so the context key is not a cross-catalog pixel hash. The additional controlled draft and worker checks have separate denominators.

### Release and readiness

| Arm | Set    | Enabled | Final draft | Events | Live | Drain | Unmatched | Writes | Blank / stale / rollback | Release p50 / p95 | Range       |
| --- | ------ | ------: | ----------: | -----: | ---: | ----: | --------: | -----: | ------------------------ | ----------------- | ----------- |
| B   | quick  |   16/16 |       16/16 |     52 |    1 |    16 |        35 |     16 | 0 / 0 / 0                | 253.95 / 320.8    | 141.7–320.8 |
| B   | cached |   32/32 |       32/32 |    128 |    0 |    32 |        96 |     32 | 0 / 0 / 0                | 228.45 / 283.3    | 188.7–288.1 |
| A   | quick  |   16/16 |       16/16 |     52 |    0 |    16 |        36 |     16 | 0 / 0 / 0                | 233.2 / 271.1     | 101.4–271.1 |
| A   | cached |   32/32 |       32/32 |    128 |    0 |    32 |        96 |     32 | 0 / 0 / 0                | 168.6 / 204.3     | 122.2–206.4 |

Quick pools the four fixed releases, not Escape. Cached pools both sliders and four types of cached arrival at 100 ms. p95 is nearest rank over **matched** final occurrences, floored at zero if already visible. The slow six-step trace is not a sustained throughput test.

| 100 ms gesture | First Fit B / A | Dispatched B / A | Enabled B / A    | First accepted B / A | First change B / A | Final after up B / A | Native B / A      |
| -------------- | --------------- | ---------------- | ---------------- | -------------------- | ------------------ | -------------------- | ----------------- |
| cold EV        | 747.3 / 730.95  | 27.75 / 27.65    | 747.3 / 730.95   | 781.75 / 765.95      | 1130.8 / 1090.15   | 244.9 / 226.85       | 8400.4 / 7675     |
| cold WB        | 749.55 / 737    | 25.65 / 26.25    | 749.55 / 737     | 784.95 / 772         | 1141.35 / 1085     | 259.45 / 214.9       | 8230.2 / 7676.45  |
| automatic EV   | 62.7 / 64.9     | 352.5 / 350.6    | 833.55 / 835.35  | 867.9 / 862.65       | 1224.15 / 1142.75  | 251.6 / 174.85       | 8433.6 / 8096.5   |
| automatic WB   | 60.65 / 60.1    | 350.8 / 349.35   | 833.25 / 829.15  | 867.4 / 862.3        | 1214.8 / 1136.55   | 239.2 / 177.7        | 8375.4 / 7927.85  |
| disk EV        | 67.15 / 60.3    | 353.9 / 351.9    | 1028.15 / 1009.3 | 1058.4 / 1043.85     | 1436.6 / 1341.55   | 281.8 / 197.95       | 8668.7 / 8119.75  |
| disk WB        | 61 / 61.45      | 352.1 / 352.1    | 1026.8 / 1019.8  | 1055.2 / 1051.3      | 1427.8 / 1345      | 266.9 / 192.65       | 8698.15 / 7916.75 |
| gpu EV         | 37.6 / 37.8     | 24.65 / 22.8     | 1071.1 / 683.75  | 1105.8 / 715.05      | 1422.05 / 985.7    | 214.95 / 169.95      | 4880.8 / 4521.6   |
| gpu WB         | 38.6 / 36.65    | 26.55 / 22.55    | 1041.75 / 701.45 | 1072.3 / 734.75      | 1384 / 1000.25     | 210.35 / 165.2       | 4803.3 / 4616.8   |
| late EV        | 740.25 / 741.95 | 140.55 / 140.25  | 740.25 / 741.95  | 774.35 / 771.4       | 1074.7 / 1008.75   | 204.15 / 135         | 8284.7 / 7851.3   |
| late WB        | 741 / 731.95    | 138.15 / 138.25  | 741 / 731.95     | 776.05 / 767.05      | 1078.45 / 1002.8   | 210.45 / 129.05      | 8216.7 / 7773.1   |

### Live controls

| Case                | Useful/s B / A | Latency p50 B / A | Latency p95 B / A | Longest silence B / A | Release to normal B / A |
| ------------------- | -------------- | ----------------- | ----------------- | --------------------- | ----------------------- |
| D                   | 28.63 / 28.8   | 48.08 / 47.1      | 55.4 / 52.9       | 51.4 / 50.95          | 252.88 / 250.35         |
| ordered16Exposure   | 46.61 / 42.73  | 24.95 / 24.8      | 36.85 / 37.6      | 41.75 / 34.15         | 1098.3 / 1110.05        |
| ordered16Saturation | 40.43 / 38.89  | 24.9 / 25.2       | 43.2 / 41.65      | 48 / 52.5             | 1116.3 / 1165.9         |
| focus               | 51.76 / 51.08  | 17 / 17           | 25.05 / 25.45     | 33.75 / 34.45         | 5223.25 / 5118.65       |
| radius              | 48.7 / 47.3    | 19.75 / 20        | 23.15 / 21.45     | 38.55 / 41.85         | 5467.9 / 5482.4         |

D cleared both gates on 0/8 B and 0/8 A drags. At 100/200/300 ms dwell, automatic selections under 100 ms were 40 → 40 of 40 per arm, and cold selections were 0 → 0. Sampled hidden frames on the new/GPU/disk mask-eye cases: 0 → 0.

### Why the ungated trial matters

The original GPU-warm case failed twice without the native barrier: after 60 s the window still said revision 2 and `gesturing=true`, not saved revision 3. The first handoff fix (`c98f3eb`) reproduced it twice. In that instrumented trial the source-only reply arrived at 1068.3 ms and the range enabled at 1073.6. A trusted input arrived at 1158.3. At 1165.4 the range was disabled, the GPU view disappeared and the old native upload was still loading. Pointer-up at 1269.2 sent **zero** writes. Native readiness at 1588.2 did not recover the gesture. These are selection-relative times from one renderer, not differences between medians.

The cached native canvas claimed readiness for the original revision while the control was still using the editable Fit. Changing a point then removed the very view which had enabled it. The fix excludes that base publication from the handoff while this exact local gesture owns the Fit. A newer revision, changed viewport, different request or source, cancellation, and device failure remain separate transitions.

With the same final observers in the separate ungated GPU-warm trial, the reviewed build again sent zero writes and timed out twice. The initial candidate (`d367e55`) received four trusted changes, issued one write, showed serial 4 at 1420.5 ms from selection (160.3 ms after pointer-up), and reached native readiness at 5006.2 ms. No blank, stale or rollback frame was sampled in its four ungated cases. This did not imply instant GPU-warm editing: the cached image took 37.3 ms, but the control did not enable until 1082.1 ms.

**Intent has different effects on different visits.** In the initial automatic hover control, dispatch moved from 352.0 to 50.4 ms and first visible change from 1219.9 to 805.0 ms. Fresh keyboard/focus activity during the wait dispatched at 69.2 ms. The separate tab-focused-before-selection case did **not** show immediate promotion: dispatch was 326.8 ms, consistent with the browsing deadline. That setup focuses before switching photos; it does not prove that the element kept focus. On the GPU-warm pointer path, B had already issued the request at 23.2 ms before intent but did not receive the editable source until 1072.9 ms. The initial candidate dispatched at 69.3 ms and received the source at 748.6 ms. These traces do not support subtracting two fixed waits from every cache hit. The tables below compare B with the retained implementation, not this first attempt.

**Retained candidate (`0dc40b1`).** The same nine groups passed 25/36 on reviewed production and 36/36 on the candidate. All eleven original failures repeated in isolation: six delayed or reversed edits, three geometry changes, the ungated GPU return and the prepared Texture hold. The candidate's ungated GPU return showed the cached image at 34.3 ms, dispatched at 23 ms, received the editable source at 753.7 ms and enabled at 759 ms. It accepted four events, saved once, showed #4 at 1119.8 ms (181.2 ms after release), and reached native detail at 4645 ms. None of the four ungated trials recorded a blank, rollback or stale frame on A.

On the retained automatic path, a stationary pointer in the inspector dispatched at 51.6 ms. Fresh keyboard/focus activity was marked at 59.2 ms and dispatched at 63.1 ms. The pointer move from the browser was marked at 61.2 ms and dispatched at 92.3 ms. The pre-focused tab still waited (354.4 ms); **that trial does not demonstrate immediate promotion**. Switching photos can change which element is focused. These are individual observations, not a p95.

## Additional controlled launches

These are independent of the 30-case paired runs. B and A share the final observer, including the same exposure track, physical foreground mode and resource settings. They are individual observations, not distributions. Timings are selection-relative except for release latency. A missing edit remains missing even if the native frame eventually arrives.

| Case                            | B final serial | A final serial | B original paint | A original paint | B rollback | A rollback | A full pixels |
| ------------------------------- | -------------: | -------------: | ---------------: | ---------------: | ---------: | ---------: | ------------- |
| policy-cold-EV-click-ack-first  |              — |              1 |                — |           1010.5 |          0 |          0 | match         |
| A-B-A-cold-EV-click-ack-first   |              — |              3 |                — |           1206.2 |          0 |          0 | match         |
| A-B-A-cold-EV-click-paint-first |              3 |              3 |           1314.4 |           1231.1 |         20 |          0 | match         |
| A-B-C-cold-EV-click-ack-first   |              3 |              3 |           1306.8 |           1225.6 |          0 |          0 | match         |
| A-B-C-cold-EV-click-paint-first |              3 |              3 |           1300.9 |           1147.4 |          0 |          0 | match         |
| policy-cold-WB-click-ack-first  |              — |              1 |                — |           1034.1 |          0 |          0 | match         |
| A-B-A-cold-WB-click-ack-first   |              — |              3 |                — |           1208.8 |          0 |          0 | match         |
| A-B-A-cold-WB-click-paint-first |              3 |              3 |           1313.7 |           1208.6 |         20 |          0 | match         |
| A-B-C-cold-WB-click-ack-first   |              3 |              3 |           1279.3 |           1223.9 |          0 |          0 | match         |
| A-B-C-cold-WB-click-paint-first |              3 |              3 |           1317.2 |             1245 |          0 |          0 | match         |
| A-B-A-cold-EV-click-cancel      |              — |              — |                — |                — |          0 |          0 | —             |
| cold-EV-click-ack-first         |              1 |              1 |           1195.2 |           1181.9 |          0 |          0 | match         |
| cold-EV-click-paint-first       |              1 |              1 |           1095.4 |           1017.1 |          0 |          0 | match         |

### Cached-selection promotion and ungated paths

The ungated rows never hold a native response. `Dispatch` is the renderer’s source request; `source` is a matching source-only receipt after a disk/GPU hit. A cold offer carries pixels instead. The last two columns are direct observations from the selection clock, not a sum of delays.

| Case                              | First B / A   | Dispatch B / A | Source B / A    | Enabled B / A   | Trusted B / A   | First change B / A | Native B / A    |
| --------------------------------- | ------------- | -------------- | --------------- | --------------- | --------------- | ------------------ | --------------- |
| pointer-automatic-EV-100-release  | 60.5 / 59.1   | 84.6 / 92.3    | 549.2 / 556.9   | 552.3 / 560.3   | 578.7 / 586.8   | 945.2 / 859.6      | 8919.3 / 7903.4 |
| pointer-disk-EV-100-release       | 64.7 / 61.5   | 90 / 85.2      | 751.3 / 739.9   | 756.5 / 744.9   | 782.7 / 773.7   | 1172.9 / 1071.7    | 8510 / 8173.7   |
| pointer-gpu-EV-100-release        | 36.7 / 36.7   | 23.2 / 23.1    | 1072.9 / 756.4  | 1079.6 / 761.8  | 1112.6 / 796.1  | 1437.1 / 1062.4    | 4979.2 / 4495.2 |
| hover-automatic-EV-100-release    | 61.4 / 63.8   | 352 / 51.6     | 837 / 506.1     | 839.8 / 515.4   | 871.2 / 549.3   | 1219.9 / 800.7     | 8501.3 / 7648.7 |
| focus-automatic-EV-100-release    | 65.4 / 67     | 352.4 / 354.4  | 847.6 / 839.5   | 850.3 / 843.5   | 885.7 / 878.1   | 1240.3 / 1150.3    | 8876.1 / 8007.3 |
| keyboard-automatic-EV-100-release | 63.2 / 57.4   | 69 / 63.1      | 527.8 / 524.4   | 530.7 / 527.4   | 565.7 / 560.2   | 892.2 / 819.4      | 8209.6 / 7674.6 |
| ungated-cold-EV-100-release       | 758.3 / 727.6 | 28.2 / 27.4    | — / —           | 758.3 / 727.6   | 793.7 / 762.5   | 1160.8 / 1086.1    | 8459.5 / 7627.4 |
| ungated-automatic-EV-100-release  | 59 / 65.3     | 351.5 / 352.7  | 835.8 / 832.1   | 842.3 / 834.9   | 869 / 869.7     | 1209.9 / 1141.8    | 8391.2 / 8137   |
| ungated-disk-EV-100-release       | 66.4 / 63.7   | 352.5 / 352.8  | 1014.8 / 1015.2 | 1017.7 / 1021.9 | 1052.5 / 1050.4 | 1418.8 / 1356.4    | 9124.3 / 8050.9 |
| ungated-gpu-EV-100-release        | 36.6 / 34.3   | 22.7 / 23      | 1047.2 / 753.7  | 1054 / 759      | 1105.6 / 845    | — / 1119.8         | — / 4645        |

### Current geometry and interruptions

| Change         | Current usable B / A | Pixel transfers B / A | Source-only B / A | Requests B / A |
| -------------- | -------------------- | --------------------- | ----------------- | -------------- |
| hit-stable     | true / true          | 0 / 0                 | 1 / 1             | 1 / 1          |
| hit-width      | false / true         | 0 / 1                 | 1 / 0             | 1 / 1          |
| hit-Retina     | false / true         | 0 / 1                 | 1 / 0             | 1 / 1          |
| hit-generation | false / true         | 0 / 1                 | 1 / 0             | 1 / 1          |

All four interruption controls (resize, selected-photo switch, external edit and device loss) passed on both arms. In each loss run the observed display generation changed from 2 to 3. No late draft was authorized during these transitions. The separate recovery group exercises Retry GPU. The Escape reversal had three inputs and zero writes, and every candidate committed reversal used #3, not #1 or #2. The controlled candidate checked the entire original draft buffer and matched the three graph paths on 12 of 12 committed cases. No timing credit is assigned to the cancelled case.

### Depth across additional camera originals

Each held parent was authenticated, each comparison checked both whole-frame and per-strip equality, and each “fresh” result regenerated from the sensor. “Wins” count only lower request latency for the verified parent.

| Source       | Arm | Parent ms             | Fresh ms               |  Wins |
| ------------ | --- | --------------------- | ---------------------- | ----: |
| DSC03483.ARW | B   | 698.7 / 762.6 / 562.4 | 1033.6 / 644.9 / 575.5 | 2 / 3 |
| DSC03483.ARW | A   | 597.1 / 586.5 / 582.1 | 599.1 / 653.9 / 795.6  | 3 / 3 |
| DSC03278.ARW | B   | 935.6 / 742.2 / 686.9 | 984.6 / 797.4 / 807.4  | 3 / 3 |
| DSC03278.ARW | A   | 751.6 / 873.8 / 676.6 | 830.6 / 931.2 / 845.4  | 3 / 3 |

### Launch ledger outside the pairs

| Run      | Group     | Passed / failed / skipped | Seconds |
| -------- | --------- | ------------------------- | ------: |
| bextra   | orders    | 5 / 6 / 0                 |  167.76 |
| bextra   | extent    | 1 / 3 / 0                 |   50.37 |
| bextra   | race      | 2 / 0 / 0                 |   30.88 |
| bextra   | interrupt | 4 / 0 / 0                 |   50.19 |
| bextra   | intent    | 6 / 0 / 0                 |   91.65 |
| bextra   | ungated   | 3 / 1 / 0                 |  122.71 |
| bextra   | depth     | 2 / 0 / 0                 |   26.73 |
| bextra   | inactive  | 2 / 0 / 0                 |    16.5 |
| bextra   | prepared  | 0 / 1 / 0                 |   24.59 |
| apromote | orders    | 11 / 0 / 0                |  153.25 |
| apromote | extent    | 4 / 0 / 0                 |   49.77 |
| apromote | race      | 2 / 0 / 0                 |   28.23 |
| apromote | interrupt | 4 / 0 / 0                 |   47.43 |
| apromote | intent    | 6 / 0 / 0                 |   87.27 |
| apromote | ungated   | 4 / 0 / 0                 |   59.89 |
| apromote | depth     | 2 / 0 / 0                 |   25.14 |
| apromote | inactive  | 2 / 0 / 0                 |   15.99 |
| apromote | prepared  | 1 / 0 / 0                 |   22.74 |
| aother   | cancel    | 1 / 0 / 0                 |    7.47 |
| aother   | red       | 3 / 0 / 0                 |   30.57 |
| aother   | hdr       | 1 / 0 / 0                 |   51.21 |
| aother   | sdr       | 0 / 1 / 0                 |   22.69 |
| aother   | stable    | 1 / 0 / 0                 |   21.21 |
| aother   | recovery  | 3 / 0 / 0                 |   10.71 |
| aother   | retouch   | 1 / 0 / 0                 |    6.82 |
| adiag    | stamps    | 2 / 0 / 0                 |   31.99 |

| Run             | First failure or skip                                                                  | Isolated retry: pass / fail / skip | Seconds |
| --------------- | -------------------------------------------------------------------------------------- | ---------------------------------- | ------: |
| bextra-orders   | control policy cold Exposure click ack-first                                           | 0 / 1 / 0                          |   16.31 |
| bextra-orders   | control A-B-A cold Exposure click ack-first                                            | 0 / 1 / 0                          |   16.02 |
| bextra-orders   | control A-B-A cold Exposure click paint-first                                          | 0 / 1 / 0                          |   16.13 |
| bextra-orders   | control policy cold WB click ack-first                                                 | 0 / 1 / 0                          |   16.47 |
| bextra-orders   | control A-B-A cold WB click ack-first                                                  | 0 / 1 / 0                          |   15.78 |
| bextra-orders   | control A-B-A cold WB click paint-first                                                | 0 / 1 / 0                          |   16.74 |
| bextra-extent   | saved RAW hit before editable dispatch: width                                          | 0 / 1 / 0                          |   13.04 |
| bextra-extent   | saved RAW hit before editable dispatch: Retina                                         | 0 / 1 / 0                          |   12.91 |
| bextra-extent   | saved RAW hit before editable dispatch: generation                                     | 0 / 1 / 0                          |   12.84 |
| bextra-ungated  | control ungated gpu Exposure 100ms release                                             | 0 / 1 / 0                          |   77.37 |
| bextra-prepared | Sony tile comparison: prepared                                                         | 0 / 1 / 0                          |   24.15 |
| aother-sdr      | cold Fit shows the saved eight-mask RAW before native detail without caching the draft | 1 / 0 / 0                          |   21.08 |

### Display-generation control under forced sRGB

The registered `final-nav` run had one new failure. Its isolated retry failed too. In that launcher, `force-color-profile=srgb` makes main reject a request to enable Display P3. The first test tried to toggle P3 from off to on, so there was no new target. It received one source-only adoption and no replacement pixels. This was the correct result for an unchanged view but an invalid stimulus for the test. The same test with the physical monitor override had changed generation 3 → 4, transferred 19,493,696 bytes and passed on A. The original failures remain in the verification ledger.

Only `tests/fit-geometry.helpers.ts` changed after the pairs. The observer now changes gamut on a P3 target and headroom on sRGB, checking the actual generation before it waits for pixels. Headroom is part of the stored identity even in SDR. Neither the production profile guard nor the cache policy was relaxed. Both arms used identical updated observers. The selected case is `provisional RAW saved RAW hit before editable dispatch: generation`, with `IRODORI_COMPARE_MONITOR` unset for forced sRGB and set to `1` for the monitor comparison. The four direct results below are independent of the paired totals.

| Direct run    | First pass / fail / skip | Seconds | Generations | Transfers | Adoptions | Confirmed pixels | Isolated retry |
| ------------- | ------------------------ | ------: | ----------- | --------: | --------: | ---------------- | -------------- |
| fix-a-srgb    | 1 / 0 / 0                |   13.92 | 3 → 4       |         1 |         0 | interactive-fit  | —              |
| fix-b-srgb    | 0 / 1 / 0                |   13.45 | 3 → 4       |         0 |         1 | missing          | 0 / 1 / 0      |
| fix-b-monitor | 0 / 1 / 0                |   12.79 | 3 → 4       |         0 |         1 | missing          | 0 / 1 / 0      |
| fix-a-monitor | 1 / 0 / 0                |   13.94 | 3 → 4       |         1 |         0 | interactive-fit  | —              |

The affected registered target was rerun on the verified tree as `npm run verify -- --foreground --target masked-preview-confirmation-ui` (1275 / 0 / 36 pass / fail / skip, 1271.46 s). All 79 preview UI cases passed, including all four saved-hit controls. The sRGB generation change produced one 1564 × 1558 transfer, no source-only adoption and a confirmed generation-4 frame at 990.8 ms from the start of the post-change observation. The original combined navigation run and this narrower verification are not pooled.

### Where a cache hit spends time

Use separate clocks. Dispatch and source receipt are from selection on the renderer. Worker start and first offer are relative to the main process receiving the first HDR request for this photo. Start includes validation, admission and scheduling, not just the timer. Service is computed per request from the first job to its own first offer, not from the difference between medians. Source receipt is an editable source, not a new unvalidated image. Each row is the median of four 100 ms Exposure probes without early intent. The JSON also includes Temperature and the separate intent observations.

| Preparation | Arm     | Dispatch | First job          | Worker start | Worker offer | Service | Source receipt | Enabled | First change |
| ----------- | ------- | -------: | ------------------ | -----------: | -----------: | ------: | -------------: | ------: | -----------: |
| automatic   | B       |    352.5 | detail-preview     |        18.26 |       476.32 |   457.9 |          830.2 |  833.55 |      1224.15 |
| automatic   | Initial |   324.85 | detail-preview     |        17.03 |       472.13 |  454.69 |          797.8 |   802.3 |       1092.4 |
| automatic   | A       |    350.6 | detail-preview     |        20.77 |       479.01 |  458.11 |         831.75 |  835.35 |      1142.75 |
| disk        | B       |    353.9 | detail-preview     |        26.32 |       671.31 |  649.34 |        1025.35 | 1028.15 |       1436.6 |
| disk        | Initial |   325.75 | detail-preview     |        24.31 |       661.18 |  641.43 |            989 |   995.4 |      1342.55 |
| disk        | A       |    351.9 | detail-preview     |        24.47 |       650.77 |  626.57 |        1004.65 |  1009.3 |      1341.55 |
| gpu         | B       |    24.65 | mask-stack-working |        551.8 |      1040.61 |  486.49 |        1067.95 |  1071.1 |      1422.05 |
| gpu         | Initial |    320.9 | mask-stack-working |       270.38 |       711.89 |  442.51 |         1034.3 |  1040.6 |      1344.85 |
| gpu         | A       |     22.8 | mask-stack-working |       248.62 |        649.5 |  403.04 |          677.6 |  683.75 |        985.7 |
| late        | B       |   140.55 | detail-preview     |        12.88 |       545.72 |  532.47 |              — |  740.25 |       1074.7 |
| late        | Initial |    140.7 | detail-preview     |        11.82 |       559.79 |  549.39 |              — |   752.5 |      1021.25 |
| late        | A       |   140.25 | detail-preview     |        11.76 |        550.3 |  539.65 |              — |  741.95 |      1008.75 |

A GPU return can dispatch before the confirmed paint. On the reviewed build, reopening the cached linear parent still started on a separate 300 ms timer in main; that path starts a mask-stack job. In the initial candidate the added renderer wait largely replaced this saving in the no-intent case. The retained build has neither delay on a completed source. Disk and automatic hits normally start Detail instead and can still wait for the renderer grace period when no edit intent is observed. In the deliberately late case, source preparation already started on a miss. None of these intervals can be read as isolated GPU execution time.

### Scheduling experiment, excluded from the final pairs

The first candidate (`d367e55`) removed the deferred reopen timer in main but started a single renderer deadline before the lookup finished, even when a completed GPU source was available. All four initial pairs (01–04) passed the 19 core and 18 release cases in both directions. Each had 29/30 standard passes. Only the HDR burst case failed, including all eight isolated retries. All 636 comparisons matched. The initial candidate also passed 35/35 independent controls. These results prompted a change, not a second chance to pass a gate. `selection.paired` in the JSON retains all first-run series and retry outcomes in their original order, and `selection.controlled` retains the separate initial candidate observations. The `final-check` and `final-service` registered names belong to this **earlier** commit; `release-check` and `release-service` test the retained one.

Each row uses the same ten 100/200/300 ms visits. Native time is from the last selection to editing readiness, not first paint. Starts count `preview:hdr` requests during the whole sequence, **including** the final visit but excluding the wait after it. They do not measure sensor decodes or identify which visit triggered a request. First-paint hits below 100 ms are totals over all visits.

| Mode      | Build / runs   | Under 100 ms | Requests per sequence | Last native ms per run            | Median ms |
| --------- | -------------- | -----------: | --------------------- | --------------------------------- | --------: |
| preseeded | Reviewed 01–04 |        40/40 | 1 / 1 / 1 / 1         | 726.7 / 735.7 / 734.7 / 738       |     735.2 |
| preseeded | Initial 01–04  |        40/40 | 1 / 1 / 1 / 1         | 1034.8 / 1051.3 / 1060.5 / 1070.9 |    1055.9 |
| preseeded | Pilot 1–2      |        20/20 | 1 / 1                 | 790.3 / 782.4                     |    786.35 |
| warm      | Reviewed 01–04 |        40/40 | 1 / 1 / 1 / 1         | 731.8 / 796.7 / 736.2 / 743.3     |    739.75 |
| warm      | Initial 01–04  |        40/40 | 2 / 1 / 1 / 2         | 1063.4 / 1057.5 / 1089.7 / 1055.2 |   1060.45 |
| warm      | Pilot 1–2      |        20/20 | 1 / 1                 | 804 / 781.9                       |    792.95 |
| predicted | Reviewed 01–04 |        40/40 | 1 / 1 / 1 / 1         | 746.8 / 755.2 / 751.9 / 746.2     |    749.35 |
| predicted | Initial 01–04  |        40/40 | 0 / 2 / 3 / 1         | 1070.6 / 1050.8 / 1054.9 / 1058.2 |   1056.55 |
| predicted | Pilot 1–2      |        20/20 | 1 / 1                 | 777.9 / 782.6                     |    780.25 |
| automatic | Reviewed 01–04 |        40/40 | 0 / 0 / 0 / 0         | 5014.5 / 5927.6 / 5344.9 / 5588.8 |   5466.85 |
| automatic | Initial 01–04  |        40/40 | 3 / 1 / 1 / 1         | 5807 / 4775.7 / 5153.1 / 5030.7   |    5091.9 |
| automatic | Pilot 1–2      |        20/20 | 0 / 0                 | 4725.1 / 4878.8                   |   4801.95 |
| cold      | Reviewed 01–04 |         0/40 | 10 / 10 / 10 / 10     | 5113.2 / 5096.2 / 5218.5 / 5445   |   5165.85 |
| cold      | Initial 01–04  |         0/40 | 10 / 10 / 10 / 10     | 5004.1 / 4980.7 / 5112.3 / 5049.4 |   5026.75 |
| cold      | Pilot 1–2      |         0/20 | 10 / 10               | 5198.2 / 5124.1                   |   5161.15 |

All final visits in the preseeded, warm and predicted loops initially painted from the GPU. Automatic returns used the display cache. No stale dwell was sampled. The extra ~300 ms on already completed sources was consistent across the four pairs. Automatic browsing also went from zero starts to six over four sequences. This warranted a bounded renderer change: skip the delay for a completed source and start the single cancellable timer **after** a verified display hit otherwise. The hint cannot authorize editing. Main still reopens the authenticated scene-linear parent and rechecks the display before suppressing pixels.

The two pilots used only the browsing group plus five 100 ms Exposure releases (`control (pointer|ungated) gpu`, `provisional RAW gpu Exposure`, `control hover automatic`, `provisional RAW automatic Exposure`). They are not paired acceptance runs. All ten releases wrote once and showed the last occurrence without a sampled blank, rollback or stale frame. The final four pairs (05–08) and separate controls start from fresh sessions; no values from the initial pairs or pilots enter their comparisons.

| Pilot case                     | Pilot 1 / 2 dispatch ms | Enabled ms    | First change ms | Native ms       |
| ------------------------------ | ----------------------- | ------------- | --------------- | --------------- |
| automatic-EV-100-release       | 352.4 / 351.7           | 827.7 / 835.1 | 1141.3 / 1135.3 | 8189.3 / 7935.8 |
| gpu-EV-100-release             | 27 / 23.4               | 738.2 / 656   | 1039.6 / 956.5  | 4535.4 / 4570.9 |
| ungated-gpu-EV-100-release     | 27 / 27.6               | 761.9 / 787.8 | 1119.2 / 1120.2 | 4670.8 / 4687   |
| pointer-gpu-EV-100-release     | 26.7 / 25.7             | 744.4 / 768.1 | 1047.6 / 1085   | 4530.7 / 4726.4 |
| hover-automatic-EV-100-release | 48.3 / 51.5             | 512.7 / 518.2 | 818.7 / 824.7   | 7691.6 / 7651.2 |

## R7.7 · Admission is not camera qualification

These are synthetic **dimension-only** inputs with no lens crop, two sensor bytes per active pixel and otherwise permissive limits. The table gives logical bytes at the first device gate; it is not measured RSS, elapsed time or real sensor coverage. GPU admission still adds the renderer's frozen reservation and checks the adapter. A live Fit is admitted separately and charged to the subsequent worker. Full unnormalized readbacks, camera-only, merge and consumer paths do not take this shortcut.

| Grid        | Reviewed GPU estimate |         Capture only |  Normalized readback | Native HDR frame and 64-row strip | Texture size  |
| ----------- | --------------------: | -------------------: | -------------------: | --------------------------------- | ------------- |
| 5472 × 3648 |             959102976 |            638943608 |            650051664 | 324993024 · fits                  | fits          |
| 6000 × 4000 |  1153024000 · refused |            768164216 |            780353616 | 390144000 · fits                  | exactly 24 MP |
| 6240 × 4160 |  1247068160 · refused |            830833016 |            843513936 | 421724160 · refused               | refused       |
| 8192 × 5464 |  2149931008 · refused | 1432519032 · refused | 1449197648 · refused | 724566016 · refused               | refused       |

The original model charged a full third float plane. In the normalized corrected path, first take the peak of padded linear texture + aligned RAW + demosaic stripes + bindings + Lab curve. The demosaic buffers retire at an actual GPU fence before the second float texture. Correction keeps both padded textures, lens uniform and LUT; the remaining bindings overlap capture but are destroyed before the two padded 64-row readback slots. Capture-only has no such slots. Use the maximum simultaneous allocation, not the sum of disjoint phases. The existing conservative host allowance (including decoder, destination and staging), 1 GiB GPU ceiling, device dimensions, buffer, storage binding, optional Fit and policy checks remain.

`raw-admission` exercises exact and one-byte-short budgets including odd pitch, plus 8192 × 4031/4032 for the normalized path and 4095/4096 rows for capture. The later 384 MiB HDR boundary is 8192 × 3008 plus 64 rows; one extra row fails. The prepared Texture parent accepts 6000 × 4000 but rejects 6000 × 4001. Passing one gate does not imply a full image, available display lease or export. There is no supported 24 MP or larger camera original in this checkout. Only the existing Sony family was measured. No JPEG, raster benchmark or repeated copy is presented as additional RAW qualification.

## R7.9 · Independent edit-worker measurements

`tests/sony-fit-replay.spec.ts` uses the real normalized Sony sensor on an isolated worker device, no lens profile, 1142 × 647 logical viewport at DPR 2, reference SDR and a deterministic stack of projected gradients, feathered edges, positive and negative Texture. This is **not** click-to-image latency. Only the pre-point reduced linear input is reused. Each of eight sequential EV/WB occurrences recomputes all RGB work; a new worker starts each variant. First includes editor startup. p95 over eight is the slowest step. Initial sensor-to-projection time excludes opening the camera file and unpacking it.

Each row is a median of five per-launch values (orders reversed between sets). No GPU timestamp queries in these rows. The five edit medians expose the range. Packet holds per-lease validated geometry, packing and projected mask data; atlas adds the R8 texture. Grouped alone keeps dispatch and copy order but uses one mapped status vector for all eligible projected roots. The original global and final proof checks still run separately. Combined enables both. The original device, prewarm, transfer policy, point precision and grid are identical across variants.

| Roots | Variant  | Edit medians (ms)                     | Median |     Δ % |    p95 |  First | Initial projection | Compose |  Wait | Extra RAM / GPU bytes |
| ----: | -------- | ------------------------------------- | -----: | ------: | -----: | -----: | -----------------: | ------: | ----: | --------------------: |
|     0 | control  | 48.72 / 48.76 / 49.98 / 50.55 / 50.32 |  49.98 |      0% |  60.07 |  60.07 |             311.91 |    1.43 |     — |                 0 / 0 |
|     0 | packet   | 48.37 / 48.85 / 49.63 / 50 / 50.88    |  49.63 |   -0.7% |  55.29 |  55.29 |             307.08 |    1.43 |     — |                 0 / 0 |
|     0 | atlas    | 49.79 / 49.1 / 49.56 / 48.98 / 50.02  |  49.56 |  -0.84% |  59.54 |  59.54 |             300.97 |    1.41 |     — |                 0 / 0 |
|     0 | grouped  | 48.22 / 48.36 / 49.41 / 49.97 / 49.38 |  49.38 |   -1.2% |  58.32 |  58.32 |             312.73 |    1.44 |     — |                 0 / 0 |
|     0 | combined | 49.23 / 48.47 / 49.35 / 49.55 / 49.98 |  49.35 |  -1.26% |  59.13 |  59.13 |             305.92 |    1.45 |     — |                 0 / 0 |
|     1 | control  | 60.25 / 59.01 / 60.67 / 60.25 / 59.37 |  60.25 |      0% |  75.96 |  75.96 |             357.13 |   12.93 |  5.02 |                 0 / 0 |
|     1 | packet   | 58.12 / 57.51 / 57.74 / 59.07 / 60.27 |  58.12 |  -3.54% |  74.22 |  74.22 |             357.72 |   11.48 |  5.03 |             90544 / 0 |
|     1 | atlas    | 55.19 / 57.05 / 57.42 / 56.36 / 57.16 |  57.05 |  -5.31% |  75.91 |  75.91 |              358.3 |    9.21 |  5.15 |       90544 / 1261332 |
|     1 | grouped  | 59.88 / 59.87 / 59.88 / 59.14 / 60.14 |  59.88 |  -0.61% |  77.98 |  77.98 |             360.19 |   12.87 |  5.06 |                 0 / 0 |
|     1 | combined | 59.24 / 55.31 / 55.32 / 56.31 / 58.55 |  56.31 |  -6.54% |  77.22 |  77.22 |             361.52 |    9.47 |  5.16 |       90544 / 1261332 |
|     6 | control  | 74.59 / 75.94 / 73.8 / 74.47 / 74.85  |  74.59 |      0% |  97.67 |  97.67 |             411.74 |   27.07 | 12.61 |                 0 / 0 |
|     6 | packet   | 70.33 / 69.3 / 71.26 / 70.89 / 71.86  |  70.89 |  -4.96% |   96.6 |   96.6 |             411.74 |   23.92 | 12.75 |            253608 / 0 |
|     6 | atlas    | 64.89 / 66.38 / 64.89 / 65.07 / 64.85 |  64.89 |    -13% | 103.56 | 103.56 |             403.69 |      18 |  12.6 |      253608 / 3783996 |
|     6 | grouped  | 70.99 / 68.1 / 70.98 / 70.38 / 71.44  |  70.98 |  -4.84% |  94.12 |  94.12 |             410.08 |   23.18 |  9.33 |                 0 / 0 |
|     6 | combined | 60.89 / 62.51 / 62.97 / 62.16 / 62.81 |  62.51 |  -16.2% |  94.63 |  94.63 |             413.77 |   14.39 |  9.28 |      253608 / 3783996 |
|    12 | control  | 92.64 / 92.49 / 93.22 / 93.11 / 95.5  |  93.11 |      0% |  117.2 |  117.2 |             457.21 |    46.4 | 22.26 |                 0 / 0 |
|    12 | packet   | 84.72 / 86.24 / 86.62 / 85.98 / 87.59 |  86.24 |  -7.38% | 120.46 | 120.46 |             449.69 |   39.56 | 22.23 |            481832 / 0 |
|    12 | atlas    | 75.75 / 76.34 / 75.62 / 76.94 / 77.21 |  76.34 | -18.01% | 123.24 | 123.24 |             444.54 |   29.41 | 22.33 |      481832 / 7567992 |
|    12 | grouped  | 84.5 / 84.51 / 84.8 / 85.23 / 84.38   |  84.51 |  -9.24% | 118.86 | 118.86 |             451.97 |    38.2 |  15.2 |                 0 / 0 |
|    12 | combined | 68.29 / 68.5 / 69.4 / 69.26 / 70.15   |  69.26 | -25.61% | 114.25 | 114.25 |             459.36 |   21.87 | 15.33 |      481832 / 7567992 |

The separate timestamp-query control and combined runs distinguish GPU compute intervals from host waits. Wait includes GPU execution, submission scheduling, and host synchronization. Individual GPU intervals exclude queue copies, which still execute in order. Never add waits to GPU time.

| Roots | Variant  | Point GPU | Host wait | Compose | Full conversion |
| ----: | -------- | --------: | --------: | ------: | --------------: |
|     1 | control  |      1.77 |      5.15 |   12.69 |           60.71 |
|     1 | combined |      1.77 |      5.02 |    9.28 |           56.69 |
|     6 | control  |      6.78 |     12.88 |   27.45 |           75.23 |
|     6 | combined |      6.88 |      9.52 |   15.43 |           63.04 |
|    12 | control  |     13.34 |     22.78 |    50.9 |           98.18 |
|    12 | combined |     13.24 |     15.09 |   22.12 |            69.3 |

The replay checked **864 complete RGBA16F planes and histogram receipts**, including reference steps, against the corresponding occurrence of the first launch, not 864 independent photos. These counts include the 64 timestamped steps. The first four-root-count pilot set (160 steps) is preserved separately rather than pooled because a spatial preparation experiment crossed the launch sequence. For each edit the test checks the actual byte hash, exact reversible values, and retired-token refusal. Full drawing-buffer versus worker comparisons in the controlled UI tests are separate from this worker replay.

## R7.10 · Already-open RAW, not provisional Fit

**Rejected the extra coverage cache.** I tried one exact FP32 coverage word per unique texel at the current source mip for a single prepared coverage root. The key was the immutable coverage packet and its geometry, source, mip and display generation. One-pixel halo invocations shared the same clamped texel; an atomic zero sentinel distinguished uncomputed cells from true zero. Even on a hit, the shader recomputed global Exposure, local color, validation and the display transform. The ordinary histogram and prepared Texture overlay were unchanged. The additional 4,905,100 logical GPU bytes were active on the feathered Sony test, not a bypassed experiment. The prototype was removed, not disabled behind a production flag.

The long track delivers 128 distinct positions with two reversals, then mirrors them after Undo. The 60/120 figures below are **requested** Hz. Medians are across drags, gap is the longest boundary-inclusive silence and reversal measures the first direction change. Diagnostic samples are separate. A and B here differ only in the prototype, **not** the PR comparison.

| Condition            | Drags per arm | Input Hz B / A  | Useful/s B / A | p50 ms B / A  | p95 ms B / A  | Max gap ms B / A  | Reversal ms B / A |
| -------------------- | ------------: | --------------- | -------------- | ------------- | ------------- | ----------------- | ----------------- |
| No mask 60           |             2 | 60.18 / 60.13   | 31.95 / 31.45  | 43.80 / 43.25 | 54.50 / 56.20 | 61.80 / 70.50     | 54.95 / 47.75     |
| No mask 120          |             2 | 117.72 / 112.24 | 30.80 / 31.50  | 43.15 / 42.90 | 46.75 / 48.85 | 44.90 / 46.40     | 50.50 / 54.95     |
| Feathered 60         |             8 | 60.06 / 60.12   | 29.60 / 29.55  | 45.50 / 44.50 | 54.50 / 55.30 | 61.50 / 78.70     | 50.70 / 48.60     |
| Feathered 120        |             8 | 97.48 / 98.16   | 28.80 / 29.05  | 45.90 / 45.75 | 52.35 / 51.05 | 50.80 / 54.90     | 53.50 / 46.70     |
| Four ordered 60      |             2 | 60.09 / 60.11   | 29.35 / 29.55  | 52.40 / 49.15 | 58.30 / 56.00 | 50.60 / 55.60     | 50.60 / 56.00     |
| Four ordered 120     |             2 | 101.11 / 102.42 | 28.05 / 28.80  | 46.40 / 45.80 | 53.05 / 51.05 | 51.10 / 51.00     | 65.40 / 66.20     |
| Prepared Texture 60  |             2 | 60.22 / 60.16   | 0 / 0          | —             | —             | 2126.60 / 2129.40 | —                 |
| Prepared Texture 120 |             2 | 119.08 / 119.11 | 0 / 0          | —             | —             | 1076.10 / 1075.80 | —                 |
| Original D, 48 moves |             6 | 60.34 / 60.21   | 28.85 / 28.85  | 45.20 / 45.00 | 55.65 / 55.95 | 65.90 / 63.10     | 63.60 / 47.65     |

In the separate timestamp builds, the feathered 60 Hz tile dispatch measured **27.88 → 27.63 ms** across 88 jobs / 1,487,200 dispatched texels. The mapped status wait was 29.30 → 29.35 ms and the blit 0.13 → 0.13 ms. At requested 120 Hz, tile time was 27.73 → 27.52 ms. The unmodified 60 Hz bare and ordered controls took 27.20 and 28.70 ms in tiles. These overlapping clocks do not show a large saving from skipping geometry. The already prepared Texture case had **no** active point updates: there is no corresponding active overlay interval to report. Its prior frozen plane already contains the global controls and cannot be recolored as though they had not run. No drift was observed in the comparable settled sample hashes or post-Undo histogram hashes. No variant cleared both live gates.

**Continuity is separate from responsiveness.** The new prepared-Texture probe exposed blanking throughout the entire drag. On the pilot 60 Hz track, two drags showed 2294 / 2288 ms of gaps. Holding only the same authorized native Fit under the pointer reduced those observations to 144 / 157 ms, with 255 / 254 held frames. At 120 Hz, gaps changed from 1111 / 1111 to 18 / 24 ms. Both final positions matched the original samples. Remaining gaps after release are not classified as hits. The hold does not earn an update, authorize an old draft or cross an accepted settings change.

The final independent prepared-Texture runs (`bextra-prepared` / `apromote-prepared`) confirmed this distinction. Each row is a separate 128-input drag. All four settled sample hashes agreed between builds. Neither showed a matching live change during these drags; no stale draw was observed. Blank time spans input through normal presentation, not just time with the pointer down.

| Requested Hz / direction | Held samples B / A | Blank ms B / A | Release → normal ms B / A |
| ------------------------ | -----------------: | -------------: | ------------------------: |
| 60 / first               |            0 / 256 | 2293.2 / 152.7 |           1770.8 / 1760.7 |
| 60 / reverse             |            0 / 255 | 2312.5 / 141.2 |           1861.7 / 1814.9 |
| 120 / first              |            0 / 128 |  1110.8 / 15.4 |             821.7 / 845.8 |
| 120 / reverse            |            0 / 129 |    1111.5 / 18 |             836.7 / 847.8 |

## R7.11 · Native preparation and crop

The original cold eight-mask run needed 7,763.7 ms to reach native quality and **6,494.9 ms even without Fit**. Its worker stages measured 906.69 ms source (including 380.81 ms Fit), 1,797.87 ms Detail, 1,079.87 ms crop and 2,039.12 ms mask processing. Within mask processing, parent authentication was 218.57 ms, ordered composition 1,512.75 ms (including 701.55 ms building Texture fields), and plane publication 163.53 ms (including 116.38 ms hashing). The main-process strip proof was another 247.81 ms. After the measured request, scheduling, transfer and presentation still cost 1,641.39 ms. Do not sum those nested and overlapping clocks.

The 0.88 crop looks axis-aligned, but the verified automatic lens correction leaves **5422 × 3622**. The resulting 4771-wide output starts at x = 325.5. Copying integers would be wrong. The GPU filters 285 tiles, uploads 299,423,872 bytes and reads back 276,488,992 bytes. `sony-native-stages` exercises the same lens-corrected ARW, sharpening, noise settings and crop outside the UI. Each launch prepares one Detail file, then crops it three times and revalidates the resulting strips. The following numbers are per-launch medians for crop and single observations for Detail. The JSON includes every launch and the full source, Detail and crop hashes.

| Isolated stage (ms) | B1 / B2 / B3 / B4                     | A1 / A2 / A3 / A4                     | B median | A median |
| ------------------- | ------------------------------------- | ------------------------------------- | -------: | -------: |
| Detail              | 1520 / 1659.04 / 1596.32 / 1450.29    | 1384.95 / 1354.33 / 1347.63 / 1360.82 |  1558.16 |  1357.57 |
| Crop                | 1248.41 / 1059.07 / 1050.32 / 1055.94 | 862.33 / 847.98 / 895.37 / 887.60     |  1057.51 |   874.97 |
| Crop input          | 250.21 / 247.9 / 246.95 / 245.67      | 249.80 / 248.53 / 244.76 / 261.62     |   247.43 |   249.17 |
| Crop tile calls     | 659.66 / 579.25 / 558.29 / 513.20     | 353.62 / 354.49 / 350.63 / 362.64     |   568.77 |   354.06 |

Both stages improved in all four alternating pairs. The same scheduler and shaders now refill bounded work windows instead of allocating hundreds of large arrays. The Detail owner still takes its independent copy before its first await. The upload window is not overwritten while in use. The main difference is in the host tile calls (submission, waits, mapping, copies and checks), not the file read or the filter math. This experiment isolates a source of overhead, not proof of the cause of the historical 11.24% regression. All eight source and Detail results and all 24 crops matched. No extra permanent storage, lower precision or bypass of the strip or whole-file digests.

### Paired native breakdown

| Metric                      | Eight masks B / A | With Depth B / A  |
| --------------------------- | ----------------- | ----------------- |
| first                       | 776.2 / 791.1     | 951 / 936.65      |
| full                        | 902.99 / 913.69   | 1065.8 / 1059.86  |
| workerInteractiveFitMs      | 381.93 / 388.81   | 333.51 / 327.1    |
| detail-preview              | 1780.51 / 1415.98 | 1408.12 / 1343.06 |
| crop-preview                | 1173.94 / 1206.33 | 840.21 / 755.55   |
| mask-stack-working          | 2085.3 / 2164.23  | 877.75 / 886.78   |
| maskParentReadAndVerifyMs   | 264.79 / 268.2    | 137.2 / 135.63    |
| maskOrderedCompositionMs    | 1492.18 / 1504.15 | 561.53 / 564.29   |
| maskFieldMs                 | 694.37 / 696.79   | 233.81 / 237.06   |
| maskStripProofMs            | 228.03 / 226.04   | 136.21 / 135.32   |
| ipc                         | 6189.34 / 5949.76 | 4354.08 / 4286.06 |
| afterIpc                    | 1590.34 / 1485.96 | 1006.61 / 1032.35 |
| fit.load.streamMs           | 239.2 / 240.25    | 151.1 / 151       |
| fit.load.hashMs             | 111.45 / 110.25   | 66.05 / 66.3      |
| fit.load.writeTextureMs     | 6.55 / 6.35       | 43.75 / 43.5      |
| fit.load.pipelinesMs        | 406.95 / 404.15   | 275.1 / 275.3     |
| draw.totalMs                | 14.65 / 13.7      | 22.9 / 27.9       |
| native                      | 7767.3 / 7266.1   | 5386.1 / 5352.7   |
| control.preparationMs       | 5599.58 / 5227.92 | 4062.96 / 4017.13 |
| control.compositionMs       | 1530.61 / 1540.07 | 612.6 / 617.56    |
| control.load.streamMs       | 243 / 242.25      | 151.1 / 152.35    |
| control.load.writeTextureMs | 6.3 / 7           | 43.5 / 43.35      |
| control.draw.totalMs        | 495.9 / 490.75    | 200.3 / 202.25    |
| noFit                       | 6802.4 / 6418.7   | 4737.7 / 4701.9   |
| overhead                    | 1052.85 / 954.9   | 703.4 / 651.45    |
| ramMiB                      | 911.53 / 911.53   | 835.96 / 835.96   |
| gpuMiB                      | 2195.62 / 2195.62 | 1612.35 / 1612.35 |

Across three new ZV-1 saves per launch the authenticated parent won 4/12 B and 3/12 A. Per-save timings and other camera originals are reported separately. Both routes require complete, verified native pixels. The three background offsets have their own original worker lifecycle data, not a component of these cold profiles.

## Extended session

A separate foreground run used 104 catalog entries made from **24 byte-unique tracked Sony originals** and 80 repeated copies, not 104 different cameras or scenes. It visited 104 distinct entries over 551 visits in 30.04 minutes of editing. Import, verification and restart are outside that duration. The test applied 28 Depth edits, 28 twelve-mask stacks, 28 further MCP tonal changes and the corresponding manual Exposure edits. It checked 92 full-resolution zoom / pan / Fit cycles, four exported SDR files during browsing, then the saved checkpoint history after restart. The tool client is local; it does not call an online model.

Electron process working sets sampled during the session peaked at 1546.69 MiB. The separate every-tenth-visit series below has 56 samples and reached 1186.89 MiB. Managed RAM and GPU allocations reached 656.46 and 2386.2 MiB, respectively, in those samples. The managed columns are renderer accounting at the sampled native draws, not physical memory measurements. Every checked draw had to fit both frozen budgets. Process working sets may double-count shared pages; these data are not proof that no leak is possible.

| Elapsed s | Working set MiB | Managed RAM MiB | Managed GPU MiB |
| --------: | --------------: | --------------: | --------------: |
|     12.61 |          851.56 |          655.34 |         1956.64 |
|     36.53 |         1042.42 |          639.68 |         1856.49 |
|     72.46 |         1052.36 |          651.97 |         1977.95 |
|     96.77 |         1016.94 |          639.68 |         1856.49 |
|    131.94 |         1129.89 |          655.34 |         1956.64 |
|    156.21 |            1092 |          641.78 |          1880.7 |
|    191.48 |         1099.42 |          655.34 |         1956.64 |
|    215.68 |          1058.5 |          640.61 |         1875.61 |
|    251.52 |         1065.22 |          655.34 |         1956.64 |
|    275.58 |          976.89 |          639.68 |         1856.49 |
|    311.19 |          935.89 |          655.34 |         1956.64 |
|    335.98 |          893.44 |          639.68 |         1867.56 |
|    372.19 |          943.39 |          655.34 |         1956.64 |
|    398.65 |          947.09 |          639.68 |         1856.49 |
|    433.38 |          906.23 |          655.34 |         1956.64 |
|    459.69 |          934.77 |          639.68 |         1856.49 |
|    495.59 |          1005.7 |          651.97 |         1977.95 |
|    521.32 |          913.78 |          639.68 |         1856.49 |
|    557.42 |             999 |          653.17 |         1983.62 |
|    584.58 |           859.8 |          639.68 |         1856.49 |
|    620.42 |          966.61 |          655.34 |         1956.64 |
|     645.1 |         1001.08 |          639.68 |         1867.56 |
|    682.08 |          920.36 |          655.34 |         1956.64 |
|    709.76 |          877.91 |          639.68 |         1856.49 |
|    748.16 |         1186.89 |          655.34 |         1956.64 |
|    773.94 |          922.39 |          640.61 |         1877.94 |
|    810.33 |         1075.52 |          655.34 |         1956.64 |
|     836.7 |          908.95 |          639.68 |         1856.49 |
|    874.14 |          923.44 |          653.17 |         1983.62 |
|    900.52 |          953.73 |          639.68 |         1856.49 |
|    939.29 |         1027.98 |          651.97 |         1977.95 |
|    965.08 |         1044.55 |          639.68 |         1893.67 |
|   1007.21 |          911.55 |          651.97 |         1977.95 |
|   1035.83 |          898.42 |          639.68 |         1856.49 |
|   1078.55 |          926.52 |          655.34 |         1956.64 |
|   1104.89 |          832.33 |          639.68 |         1856.49 |
|   1144.45 |          900.81 |          655.34 |         1956.64 |
|   1171.24 |          778.89 |          639.68 |         1867.56 |
|   1212.83 |             823 |          655.34 |         1956.64 |
|   1239.72 |          845.05 |          640.61 |         1866.87 |
|   1280.37 |          900.91 |          655.34 |         1956.64 |
|    1307.4 |          928.39 |          641.78 |          1880.7 |
|   1347.53 |          874.88 |          655.34 |         1956.64 |
|   1378.24 |           852.7 |          639.68 |         1856.49 |
|    1421.9 |          920.34 |          655.34 |         1956.64 |
|   1451.45 |          839.05 |          639.68 |         1856.49 |
|   1492.42 |          975.91 |          655.34 |         1956.64 |
|   1521.45 |          846.38 |          639.68 |         1856.49 |
|   1562.14 |          956.88 |          651.97 |         1977.95 |
|   1590.64 |          891.88 |          639.68 |         1856.49 |
|   1629.66 |          939.91 |          655.34 |         1956.64 |
|   1659.13 |          783.45 |          641.78 |          1880.7 |
|   1698.63 |          906.52 |          653.17 |         1983.62 |
|   1731.37 |          884.23 |          656.46 |         2356.14 |
|   1770.87 |          866.73 |          655.34 |         1956.64 |
|   1801.36 |          877.08 |          653.09 |          2386.2 |

## Pristine capture before observer changes

The supplied Node 24 audit ran on clean `e7695d7` (SHA-256 of the script `03e3d405182d7a93b65117efc55fbb457f8e678efe46a2dc6effd2d744dd84b1`). Exit 0 means the reviewed problems **reproduced**, not that they passed. All 1,907 existing result rows and the 52-event release mapping agreed. This was an isolated probe of the reviewed implementation, not GPU evidence and not a candidate gate.

The delayed dispatch and A → B → A controls lost continuity. A new width of 112 retained the old displayed flag without pixels or adoption. A second native delivery alone satisfied feedback and a wrong photo escaped all three counters. With a visible lease, all six queued preparations were lost. With a drag already active, one reached admission. The detached control admitted zero during the drag and six afterward. See R7.7 for the dimension-only controls.

The first registered navigation invocation crossed a screen lock and was interrupted (exit 130). All three failed cases passed individually after unlock. The interrupted run is in the verification ledger, not the timings. The complete foreground selection was restarted as `restored-nav`. The two non-UI checks made while locked are functional evidence only; duration can include host sleep.

These direct groups used unchanged production **and** unchanged observers on the reviewed commit. They are not paired trials. The initial result of each case remains in the table; failures and their separate retries follow.

| Group    | Passed / failed / skipped | Seconds |
| -------- | ------------------------: | ------: |
| core     |                19 / 0 / 0 |  343.27 |
| browsing |                 2 / 0 / 0 |   55.43 |
| adjust   |                 3 / 0 / 0 |   41.24 |
| burst    |                 0 / 1 / 0 |   54.24 |
| export   |                 2 / 0 / 0 |  122.52 |
| blocked  |                 3 / 0 / 0 |   42.95 |
| quick    |                 5 / 0 / 0 |   71.43 |
| slow     |                 1 / 0 / 0 |   14.29 |
| yield    |                 3 / 0 / 0 |   52.01 |
| cached   |                 9 / 0 / 0 |  135.79 |
| cancel   |                 1 / 0 / 0 |    7.04 |
| red      |                 3 / 0 / 0 |   27.97 |
| hdr      |                 1 / 0 / 0 |   49.41 |
| sdr      |                 0 / 1 / 0 |   22.51 |
| stable   |                 1 / 0 / 0 |   21.89 |
| recovery |                 3 / 0 / 0 |   10.61 |
| retouch  |                 1 / 0 / 0 |    6.47 |
| stamps   |                 2 / 0 / 0 |    32.5 |

- pristine-burst: all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input. Retry 0 / 1 / 0 in 53.94 s.
- pristine-sdr: cold Fit shows the saved eight-mask RAW before native detail without caching the draft. Retry 1 / 0 / 0 in 21.24 s.

The old quick-release observer recorded 4 matched of 13 input occurrences across 4 releases (0 live); median release-to-feedback was 276.85 ms. That observer could accept a replacement. It cannot certify original-request draft success. The separate JSON entry contains the original per-case measurements.

### Controls and unsuccessful attempts

- The first observer revision was tested against the original production tree before acceptance. `control-orders` had 5 passes / 6 failures, all six reproduced individually. Both controls failed before dispatch; in both A → B → A ACK-first trials #1 returned 19,493,696 bytes and #3 returned zero. In the corresponding paint-first cases #3 did paint, but the observer rejected earlier occurrences after release. Both A → B → C orders for both controls and Escape passed. In `control-extent`, only stable passed; all three changed extents produced a source-only receipt with no usable current Fit (and failed their retries).
- Independently, one of the first worker pilots assumed the uncorrected sensor crop had fractional phase. The no-lens crop actually took the integer path. A subsequent pilot supplied options in the stage callback position. Both were retried, then corrected to inspect the real metadata, use the actual automatic lens plan and check dimensions. The initial reversal driver tried to intercept a per-child send method on the prototype. The corrected driver holds the first worker receipt instead and does not block the pixel pipe. These setup failures are not included in performance samples.
- The first foreground interruption observer incorrectly expected a stable generation through a device reset and lacked the raster handoff identity. Both failed, including retries. The revision now follows actual display events and records the outgoing validated URL on the very same bitmap node, even across a viewport remount. A narrower viewport-only listener still failed and was discarded. The GPU-warm pilot then exposed the separate main-canvas **cached** target, serial and source receipt; the original counter classified those draws as missing a generation. The final observer checks the cache receipt independently from the native one. A cached receipt never counts as a draft. The prepared-Texture navigation pilot failed before the drag because it required the WebGL state field on WebGPU. The final predicate checks the exact same Texture key and the HDR `presented` stage; raster checks are unchanged.
- In the first grouped worker pilot a boolean sentinel was not a valid buffer owner. All three masked sizes failed again on retry. The no-batch path now uses no owner. This pilot supplied no timing evidence. The experiment also observed that a single scalar shader status did not need to be read by the host after each projected root. The implementation still copies a **separate status word for every root** before reuse and rejects on any nonzero word. One GPU regression makes an intermediate point alone overflow; control and optimized hashes, changed coverage, cancellation and release are checked independently.

### Failures observed on the reviewed code

These are independent runs on clean `e7695d7`, not conclusions inferred from Round 6.

- **HDR sliders:** at Fit, paced Exposure presented 40/40 images and graphs at 47.3 ms p95. Continuous Exposure yielded 9/40 at 69.9 ms p95. The first failing check (paced Exposure ≤33 ms) also failed at 47.3 ms in isolation. Warmed RAW Exposure and Temperature p95s were 50.1 and 50.5 ms, with 51.5 and 50.3 ms on the individual retries.
- **Exact-cache UI:** `a warm exact edited HDR frame …` expected a hit within 10 seconds, observed a miss, then passed its isolated retry. This intermittent failure is present **before** the changes. A passing retry does not prove that the timeout is resolved.
- **Experimental interactive Float32 ACES:** SDR sample 407 red, reference 0.279499789, exact 0.279499799, experimental 0; encoded difference 0.56494140625 vs 0.0009765625 allowed. The retry reproduced it. This is not permission to ship that experimental display transform.
- **Gain-map Depth:** expected 4.02734375, observed 3.9998764991760254, including the retry.
- **Three HDR asset checks:** both ACES proof service doubles supply `render` and `releaseFrame` but not the required `mergeDevice`. They fail with `The shared GPU proof capability is unavailable.` The neutral raster check expects `raster-display-referred-v1` while the engine emits `raster-display-referred-v2`. All three failed again in isolation. These failures stop the tests before the remaining pixel assertions, not evidence that the pixels passed or failed. No fallback or threshold change is justified by these failures.

The blocked selections were resumed independently. In particular, the native RAW cache admission case needs Linux; a selection containing only that deferred case and passing Node checks did not exercise the feature on Mac. Ordinary Darwin policy also defers the experimental interactive preview lifecycle and first-surface UI cases. The original preview benchmark recorded its baseline with no prior file; its incomplete exit is expected. The candidate must use that saved file for the actual comparison.

## Interpreting the registered runs

The verification runner measures different workloads from the matched launches. Its ordinary foreground launcher also constrains the profile to sRGB unless a case requests the monitor. The generation-stimulus failure in `final-nav` is new and is [accounted for separately](#display-generation-control-under-forced-srgb). It is not one of the baseline failures.

- **Existing timing failures:** the registered HDR slider test still failed. Paced Fit Exposure delivered 40 images and graphs at 44 ms p95, above 33 ms (retry 48.7 ms). Continuous Fit Exposure reached 10/40 images and graphs, **84 ms** p95, worse than 69.9 ms on B despite the opposite direction in the paired runs. Individual warmed RAW Exposure and Temperature commands gave 50.2 / 50.1 ms, then 50.1 / 50.3 ms on their retries. None passed the original gate.
- **Separate follow-ups:** the four warmed pairs put both controls near 50 ms p95 in both builds. Every first attempt and isolated retry exceeded 33 ms. The exact restoration sequence with its two predecessors passed 8/9 → 9/9. The one miss on B (`bx1`, case 3) passed alone. Both arms had a miss in the registered run, so these smaller sequences do not establish that the intermittent miss is fixed.
- **Separate interaction and export tests:** HDR pan / zoom p95s were 18.2 / 19.4 → 18.7 / 18.4 ms. This selection had no assertion failures but was incomplete because of platform skips. Original-size HDR export passed both registered cases; fresh-worker p95 was 3486.35 → 3413.6 ms. That is not an extra sample for the paired p95.
- **Uncorrected preview gate passed.** The registered comparison used the byte-verified pristine baseline. GPU median went from 1887.21 to 1718.61 ms (−8.93%); CPU from 43666.81 to 43453.1 ms (−0.49%). Both are inside the 15% regression limit. Corrected GPU went from 1874.13 to 1547.97 ms. These are preview processing and presentation workloads, not the eight-mask editor.
- **Existing functional failures repeated on A.** The exact HDR restoration was a miss at 10 s and passed its isolated retry. The experimental Float32 ACES discrepancy at sample 407, the gain-map Depth value and the three HDR asset failures described above reproduced, including on isolated retry. Unblocked WebGL and prepared-mask cases ran in separate selections; native RAW cache admission remained deferred. No assertion, limit or rendering policy was relaxed.
- **Independent GPU checks:** `final-gpu` passed 1318, failed 0, skipped 36. `final-extended` passed 1201, failed 0, skipped 36. These counts include common checks. On the ordinary bundles, all 32 replay steps (eight per root count) reproduced the diagnostic image and histogram hashes. The ordinary service selection and the 1196-pass fast selection were incomplete only for the 36 native RAW executable cases.

The following are case counts **inside** the registered selections, not additional launches. They distinguish regressions under controlled dependencies from real desktop and Metal coverage.

| Selection         | Cases                                           | Passed / selected |
| ----------------- | ----------------------------------------------- | ----------------: |
| `release-check`   | `provisional-feedback` negative controls        |             3 / 3 |
| `release-check`   | `edit-gesture-commit`                           |           32 / 32 |
| `release-service` | `fit-reopen`                                    |             5 / 5 |
| `release-service` | `saved-fit-queue`                               |             6 / 6 |
| `release-service` | `raw-admission`                                 |             6 / 6 |
| `release-service` | `hdr-first-surface-service`                     |           31 / 31 |
| `release-service` | `preview-process-lifecycle`                     |           37 / 37 |
| `final-nav`       | `masked-navigation-native`                      |           19 / 19 |
| `final-nav`       | `masked-preview-confirmation-ui`, first attempt |           78 / 79 |
| `final-gpu`       | `masked-texture-production-gpu`                 |           12 / 12 |
| `final-extended`  | `sony-fit-replay`                               |             4 / 4 |
| `final-extended`  | `sony-native-stages`                            |             1 / 1 |
| `final-soak`      | `edited-raw-session`, including restart         |             1 / 1 |

### Monitor, loss and resource checks

- Both six-photo HDR runs showed six `interactive-fit` first frames, six `fit-cache` returns and six `fit-cache` restart hits. The transition lap re-rendered only changed display identities. Every sample checked the target generation, revision, histogram and no stale frames. This does **not** make a subsequent OS capture exact.
- Immediately following the HDR run with the forced-sRGB eight-mask case failed on **both** builds. The native hashes agreed with the no-Fit control before `capture().equals(native)` failed. Each isolated retry and the next stable launch passed. Stable first view / native were 783.9 / 8285.4 ms on B and 738 / 7209 ms on A. The failure does not prove a numerical difference in those hashes; conversely, matching hashes do not excuse the compositor capture. This transition remains unresolved.
- Late simulated Retina and strict RAW Retry GPU passed on both arms. In A the observed generations went 3 → 6 in SDR and 3 → 13 in HDR, reusing the healthy source. The constrained Texture cases on A reached native at 2952.1 ms without an early offer and at 3358.4 ms with the admitted offer. The missing Depth parent was regenerated (794.2 → 1044.7 ms). With Retouch, parent reuse won only one of three on A and none on B; all whole-frame and strip comparisons agreed.
- The separate timestamp build recorded 12 complete feathered-RAW tile samples on each of two drags per build. Median tile GPU intervals were 28.15 / 28.11 → 27.95 / 27.89 ms, status-map waits 29.75 / 29.35 → 29.2 / 29.65 ms, over 88 jobs and 1,487,200 dispatched texels at source mip 2. Blit was 0.13 ms. These overlap and are not ordinary input latency. The normal rebuild matched the measured production manifest after diagnostics.

## Registered verification

Each invocation includes its own cheap checks when selected. Rows overlap; do not sum them as unique tests. Exit 2 is incomplete, including platform skips. The arrow shows the isolated rerun, not a replacement of the first observation. A resume is a new selection for stages blocked by an earlier failure. No paused, failed or skipped run earns a pass. Full run IDs, blocked targets and failure titles are in the JSON.

| Selection             | Commit  | UI         | Pass / fail / skip / interrupted | Seconds | Exit | Failure → retry                                                                                                                 |
| --------------------- | ------- | ---------- | -------------------------------- | ------: | ---: | ------------------------------------------------------------------------------------------------------------------------------- |
| base-blur             | e7695d7 | foreground | 1207 / 1 / 36 / 0                |  182.56 |    1 | `depth-blur-sources` → failed                                                                                                   |
| base-blur-resume      | e7695d7 | foreground | 1194 / 0 / 36 / 0                |   60.16 |    2 | —                                                                                                                               |
| base-bridge           | e7695d7 | foreground | 1204 / 0 / 36 / 0                |   92.74 |    2 | —                                                                                                                               |
| base-check            | e7695d7 | background | 1193 / 0 / 36 / 0                | 1041.49 |    2 | —                                                                                                                               |
| base-display          | e7695d7 | foreground | 1220 / 0 / 45 / 0                |  118.71 |    2 | —                                                                                                                               |
| base-export           | e7695d7 | foreground | 2 / 0 / 0 / 0                    |  132.84 |    0 | —                                                                                                                               |
| base-exposure         | e7695d7 | foreground | 0 / 1 / 0 / 0                    |   11.72 |    1 | `adjustment-benchmark` → failed                                                                                                 |
| base-extra            | e7695d7 | foreground | 1212 / 3 / 36 / 0                |   60.08 |    1 | `hdr-assets` → failed; `hdr-assets` → failed; `hdr-assets` → failed                                                             |
| base-extra-resume     | e7695d7 | foreground | 1207 / 0 / 36 / 0                |   66.07 |    2 | —                                                                                                                               |
| base-gpu              | e7695d7 | foreground | 1314 / 0 / 36 / 0                |  522.37 |    2 | —                                                                                                                               |
| base-hdr-interaction  | e7695d7 | foreground | 1196 / 0 / 36 / 0                |   77.93 |    2 | —                                                                                                                               |
| base-hdr-slider       | e7695d7 | foreground | 1193 / 1 / 36 / 0                |  114.99 |    1 | `hdr-slider-benchmark` → failed                                                                                                 |
| base-nav              | e7695d7 | foreground | 1260 / 3 / 36 / 0                | 1995.12 |  130 | `masked-preview-confirmation-ui` → passed; `masked-preview-confirmation-ui` → passed; `masked-preview-confirmation-ui` → passed |
| base-preview          | e7695d7 | foreground | 1 / 0 / 0 / 0                    |   382.8 |    2 | —                                                                                                                               |
| base-raw              | e7695d7 | foreground | 1212 / 2 / 42 / 0                |  213.43 |    1 | `hdr-presentation-cache-ui` → passed; `interactive-preview-gpu` → failed                                                        |
| base-raw-resume       | e7695d7 | foreground | 1193 / 0 / 37 / 0                |   58.94 |    2 | —                                                                                                                               |
| base-service          | e7695d7 | foreground | 1309 / 0 / 36 / 0                |  683.02 |    2 | —                                                                                                                               |
| base-temperature      | e7695d7 | foreground | 0 / 1 / 0 / 0                    |   12.35 |    1 | `adjustment-benchmark` → failed                                                                                                 |
| final-blur            | 0dc40b1 | foreground | 1210 / 1 / 36 / 0                |  187.66 |    1 | `depth-blur-sources` → failed                                                                                                   |
| final-blur-resume     | 0dc40b1 | foreground | 1197 / 0 / 36 / 0                |   59.88 |    2 | —                                                                                                                               |
| final-bridge          | 0dc40b1 | foreground | 1207 / 0 / 36 / 0                |   93.08 |    2 | —                                                                                                                               |
| final-check           | d367e55 | background | 1196 / 0 / 36 / 0                |   57.63 |    2 | —                                                                                                                               |
| final-display         | 0dc40b1 | foreground | 1223 / 0 / 45 / 0                |  117.74 |    2 | —                                                                                                                               |
| final-export          | 0dc40b1 | foreground | 2 / 0 / 0 / 0                    |  129.24 |    0 | —                                                                                                                               |
| final-exposure        | 0dc40b1 | foreground | 0 / 1 / 0 / 0                    |   11.25 |    1 | `adjustment-benchmark` → failed                                                                                                 |
| final-extended        | 0dc40b1 | foreground | 1201 / 0 / 36 / 0                |   71.36 |    2 | —                                                                                                                               |
| final-extra           | 0dc40b1 | foreground | 1215 / 3 / 36 / 0                |   62.56 |    1 | `hdr-assets` → failed; `hdr-assets` → failed; `hdr-assets` → failed                                                             |
| final-extra-resume    | 0dc40b1 | foreground | 1210 / 0 / 36 / 0                |   61.87 |    2 | —                                                                                                                               |
| final-gpu             | 0dc40b1 | foreground | 1318 / 0 / 36 / 0                |  518.35 |    2 | —                                                                                                                               |
| final-hdr-interaction | 0dc40b1 | foreground | 1199 / 0 / 36 / 0                |   77.89 |    2 | —                                                                                                                               |
| final-hdr-slider      | 0dc40b1 | foreground | 1196 / 1 / 36 / 0                |  112.93 |    1 | `hdr-slider-benchmark` → failed                                                                                                 |
| final-nav             | 0dc40b1 | foreground | 1293 / 1 / 36 / 0                | 1499.84 |    1 | `masked-preview-confirmation-ui` → failed                                                                                       |
| final-preview         | 0dc40b1 | foreground | 1 / 0 / 0 / 0                    |  379.79 |    0 | —                                                                                                                               |
| final-raw             | 0dc40b1 | foreground | 1215 / 2 / 42 / 0                |  215.15 |    1 | `hdr-presentation-cache-ui` → passed; `interactive-preview-gpu` → failed                                                        |
| final-raw-resume      | 0dc40b1 | foreground | 1196 / 0 / 37 / 0                |   59.84 |    2 | —                                                                                                                               |
| final-service         | d367e55 | foreground | 1338 / 0 / 36 / 0                |   79.36 |    2 | —                                                                                                                               |
| final-soak            | 0dc40b1 | foreground | 1197 / 0 / 36 / 0                |  1891.3 |    2 | —                                                                                                                               |
| final-temperature     | 0dc40b1 | foreground | 0 / 1 / 0 / 0                    |   10.81 |    1 | `adjustment-benchmark` → failed                                                                                                 |
| fixed-check           | 8ce7e38 | background | 1196 / 0 / 36 / 0                |   58.05 |    2 | —                                                                                                                               |
| fixed-navigation      | 8ce7e38 | foreground | 1275 / 0 / 36 / 0                | 1271.46 |    2 | —                                                                                                                               |
| release-check         | 0dc40b1 | background | 1196 / 0 / 36 / 0                |   57.68 |    2 | —                                                                                                                               |
| release-service       | 0dc40b1 | foreground | 1338 / 0 / 36 / 0                |   79.81 |    2 | —                                                                                                                               |
| restored-nav          | e7695d7 | foreground | 1266 / 0 / 36 / 0                | 1156.57 |    2 | —                                                                                                                               |

### Independent registered clocks

These are independent benchmark commands, not additional matched pairs. The HDR slider rows here are Fit Exposure only. Times are milliseconds.

| Command         | Metric                         |   Before |    After |       Δ |     Δ % |
| --------------- | ------------------------------ | -------: | -------: | ------: | ------: |
| preview         | legacy                         |  2315.96 |  2286.68 |  -29.28 |  -1.26% |
| preview         | cpu                            | 43666.81 |  43453.1 | -213.71 |  -0.49% |
| preview         | gpu                            |  1887.21 |  1718.61 |  -168.6 |  -8.93% |
| preview         | cpu-corrected                  | 43345.46 | 43238.04 | -107.42 |  -0.25% |
| preview         | gpu-corrected                  |  1874.13 |  1547.97 | -326.16 |  -17.4% |
| preview         | legacy-cached                  |    16.75 |     16.6 |   -0.15 |   -0.9% |
| preview         | cpu-cached                     |     16.8 |     16.7 |    -0.1 |   -0.6% |
| preview         | gpu-cached                     |       13 |     13.3 |     0.3 |   2.31% |
| preview         | cpu-corrected-cached           |     16.7 |     16.8 |     0.1 |    0.6% |
| preview         | gpu-corrected-cached           |    13.25 |    13.35 |     0.1 |   0.75% |
| hdr-interaction | panP95Ms                       |     18.2 |     18.7 |     0.5 |   2.75% |
| hdr-interaction | zoomP95Ms                      |     19.4 |     18.4 |      -1 |  -5.15% |
| hdr-interaction | drag.p95Ms                     |     18.7 |     18.7 |       0 |      0% |
| hdr-interaction | horizontal-warm.p95Ms          |     15.3 |     15.1 |    -0.2 |  -1.31% |
| hdr-interaction | horizontal-warm.presentations  |       40 |       40 |       0 |      0% |
| hdr-interaction | horizontal-warm.refinementMs   |     16.3 |     16.5 |     0.2 |   1.23% |
| hdr-interaction | vertical-warm.p95Ms            |       15 |     15.9 |     0.9 |      6% |
| hdr-interaction | vertical-warm.presentations    |       40 |       40 |       0 |      0% |
| hdr-interaction | vertical-warm.refinementMs     |     16.3 |     16.4 |     0.1 |   0.61% |
| hdr-interaction | drag-warm.p95Ms                |     15.5 |     15.8 |     0.3 |   1.94% |
| hdr-interaction | drag-warm.presentations        |       43 |       43 |       0 |      0% |
| hdr-interaction | drag-warm.refinementMs         |     16.8 |     16.4 |    -0.4 |  -2.38% |
| hdr-interaction | horizontal-cold.p95Ms          |     19.1 |     22.1 |       3 |  15.71% |
| hdr-interaction | horizontal-cold.presentations  |       40 |       40 |       0 |      0% |
| hdr-interaction | horizontal-cold.refinementMs   |     16.6 |     16.6 |       0 |      0% |
| hdr-interaction | vertical-cold.p95Ms            |     18.1 |     16.9 |    -1.2 |  -6.63% |
| hdr-interaction | vertical-cold.presentations    |       40 |       40 |       0 |      0% |
| hdr-interaction | vertical-cold.refinementMs     |     16.9 |     16.6 |    -0.3 |  -1.78% |
| hdr-interaction | drag-cold.p95Ms                |     18.7 |     19.4 |     0.7 |   3.74% |
| hdr-interaction | drag-cold.presentations        |       40 |       40 |       0 |      0% |
| hdr-interaction | drag-cold.refinementMs         |     15.1 |     16.7 |     1.6 |   10.6% |
| exposure        | p95                            |     50.1 |     50.2 |     0.1 |    0.2% |
| temperature     | p95                            |     50.5 |     50.1 |    -0.4 |  -0.79% |
| hdr-slider      | paced.images                   |       40 |       40 |       0 |      0% |
| hdr-slider      | paced.curves                   |       40 |       40 |       0 |      0% |
| hdr-slider      | paced.p95                      |     47.3 |       44 |    -3.3 |  -6.98% |
| hdr-slider      | paced.curve95                  |     47.3 |       44 |    -3.3 |  -6.98% |
| hdr-slider      | continuous.images              |        9 |       10 |       1 |  11.11% |
| hdr-slider      | continuous.curves              |        9 |       10 |       1 |  11.11% |
| hdr-slider      | continuous.p95                 |     69.9 |       84 |    14.1 |  20.17% |
| hdr-slider      | continuous.curve95             |     69.9 |       84 |    14.1 |  20.17% |
| export          | fresh-workers.p95              |  3486.35 |   3413.6 |  -72.75 |  -2.09% |
| export          | subsequent.p95                 |  3316.21 |  3085.54 | -230.67 |  -6.96% |
| export          | fresh-workers.p50              |  3141.19 |  3032.67 | -108.52 |  -3.45% |
| export          | first                          |  3231.95 |   3413.6 |  181.65 |   5.62% |
| export          | first.workerStartupMs          |    74.77 |    75.03 |    0.26 |   0.35% |
| export          | first.gpuInitializeMs          |    55.97 |    53.55 |   -2.42 |  -4.32% |
| export          | first.sourcePreparationMs      |   616.77 |   659.72 |   42.95 |   6.96% |
| export          | first.renditionMs              |    889.9 |   908.74 |   18.84 |   2.12% |
| export          | first.gpuTilesMs               |   701.72 |   714.63 |   12.91 |   1.84% |
| export          | first.gpuPackingMs             |   119.97 |   128.55 |    8.58 |   7.15% |
| export          | first.hdrEncodeMs              |  1214.53 |   1384.7 |  170.17 |  14.01% |
| export          | first.sdrEncodeMs              |   426.24 |   426.66 |    0.42 |    0.1% |
| export          | first.publicationMs            |   149.34 |    97.47 |  -51.87 | -34.73% |
| export          | subsequent.p50                 |  3054.71 |  3020.21 |   -34.5 |  -1.13% |
| export          | warm-working-source.p95        |  2815.03 |   2652.7 | -162.33 |  -5.77% |
| export          | retained-preparation-retry.p95 |  3576.45 |  3470.83 | -105.62 |  -2.95% |
| export          | warm-working-source.p50        |  2649.67 |  2619.59 |  -30.08 |  -1.14% |
| export          | retained-preparation-retry.p50 |  3393.03 |  3304.41 |  -88.62 |  -2.61% |

### Skipped cases

The same platform or policy skip can occur in many selections. The JSON preserves distinct titles and per-selection counts. No skipped case was counted as passing.

| Target                          | Distinct skipped titles | Selections |
| ------------------------------- | ----------------------: | ---------: |
| `native-raw-executable`         |                      36 |         35 |
| `hdr-first-surface-ui`          |                       9 |          2 |
| `interactive-preview-lifecycle` |                       6 |          2 |
| `hdr-source-cache-admission-ui` |                       1 |          2 |

### Separate warmed adjustments and exact-cache follow-ups

These repeat the two [Round 6 follow-up selectors](https://github.com/VaclavKlima/Irodori/blob/e7695d752c0b2bd8300f37878d1fa2c6c6af670b/docs/features/edited-preview-round-6.md#L852), not the standard pairs. The original registered Exposure and Temperature failures and intermittent exact-cache miss justified checking both again. Identical test files on the two ordinary builds; no comparison-monitor override or timestamps. Five warm-ups followed by 60 sequential inputs per control. Each waits for the matching completed serial, GPU fence and visible frame. Temperature includes clipping. Medians are across first attempts only. Neither this workload nor the slow six-step trace is a sustained input-rate test.

| Control     | Measure | B runs                      | A runs                    |     B |     A | Median paired Δ |     Δ |    Δ % |
| ----------- | ------- | --------------------------- | ------------------------- | ----: | ----: | --------------: | ----: | -----: |
| exposure    | p50     | 41.9 / 43.35 / 43.35 / 42.3 | 42.15 / 49 / 42 / 43.05   | 42.83 |  42.6 |             0.5 | -0.23 | -0.54% |
| exposure    | p95     | 50 / 50.4 / 50.3 / 50.3     | 50.2 / 50.5 / 50.3 / 50.4 |  50.3 | 50.35 |             0.1 |  0.05 |   0.1% |
| temperature | p50     | 48.5 / 50 / 49.6 / 48.4     | 42 / 49.9 / 49.9 / 48.4   | 49.05 | 49.15 |           -0.05 |   0.1 |   0.2% |
| temperature | p95     | 50.4 / 50.4 / 50.6 / 50.7   | 50.1 / 50.4 / 50.4 / 50.3 |  50.5 | 50.35 |           -0.25 | -0.15 |  -0.3% |

Warmed p95 limit: 33 ms. The restore sequence runs the speculative opposite eye and retired Fit fence first, then the exact edited HDR cache restore with native upload held. Run labels below give execution order. Each retry column lists the one-based case number, pass/fail/skip and warmed p95 when available. Timings are first-attempt seconds.

| Run | Group   | Passed / failed / skipped | Seconds | Isolated retries                     |
| --- | ------- | ------------------------- | ------: | ------------------------------------ |
| bw1 | warmed  | 0 / 2 / 0                 |   14.99 | #1: 0/1/0 50.5 ms; #2: 0/1/0 50.3 ms |
| aw1 | warmed  | 0 / 2 / 0                 |   14.73 | #1: 0/1/0 50.6 ms; #2: 0/1/0 50.3 ms |
| aw2 | warmed  | 0 / 2 / 0                 |   14.06 | #1: 0/1/0 50.2 ms; #2: 0/1/0 50.3 ms |
| bw2 | warmed  | 0 / 2 / 0                 |   14.95 | #1: 0/1/0 50.3 ms; #2: 0/1/0 51.7 ms |
| bw3 | warmed  | 0 / 2 / 0                 |   14.11 | #1: 0/1/0 50.5 ms; #2: 0/1/0 50.4 ms |
| aw3 | warmed  | 0 / 2 / 0                 |   14.89 | #1: 0/1/0 50.3 ms; #2: 0/1/0 50.2 ms |
| aw4 | warmed  | 0 / 2 / 0                 |   13.93 | #1: 0/1/0 51.4 ms; #2: 0/1/0 50.2 ms |
| bw4 | warmed  | 0 / 2 / 0                 |   14.89 | #1: 0/1/0 50.2 ms; #2: 0/1/0 43.6 ms |
| bx1 | restore | 2 / 1 / 0                 |    25.2 | #3: 1/0/0                            |
| ax1 | restore | 3 / 0 / 0                 |   17.71 | —                                    |
| ax2 | restore | 3 / 0 / 0                 |   16.52 | —                                    |
| bx2 | restore | 3 / 0 / 0                 |   17.91 | —                                    |
| bx3 | restore | 3 / 0 / 0                 |   16.62 | —                                    |
| ax3 | restore | 3 / 0 / 0                 |   17.46 | —                                    |

## Reproduction and identities

Mac16,8 · Apple M4 Pro · 24 GiB unified memory · macOS 27.2.1 (26B131) · hardware Metal 4 · built-in 3024 × 1964 Liquid Retina XDR only · Retina DPR 2 · AC power, power mode 0. No external-monitor or physical luminance claim. Node 24.8.0 / npm 11.19.1, bundled worker Node 24.23.0, Electron 44.12.1, TypeScript 5.9.3, webgpu 0.6.2 and @playwright/test 1.65.2. Isolated profiles; no personal catalog, simulator or software rasterizer. The standard Fit and slider window is 1440 × 900. Keep the fixture-specific viewport, monitor overrides and frozen resource settings: e.g. eight-mask SDR uses automatic RAM and 6144 MiB GPU; separate large-window and pressure cases are not pooled with that view.

| Tree            | Commit                                     | Source                                     | Tests                                      | Scripts                                    |
| --------------- | ------------------------------------------ | ------------------------------------------ | ------------------------------------------ | ------------------------------------------ |
| before          | `e7695d752c0b2bd8300f37878d1fa2c6c6af670b` | `c0c3a593f42f2dae8e9ed46bbaa514eab5c77377` | `9e3d6be2b71c090c1da28f7f8a1a015df023f114` | `de4163e8b8de81e15daf66d5b0ae3ecff3462faa` |
| control         | `fdb56d6b7cf567d6362a8ce2f00eeadddf0c81db` | `c0c3a593f42f2dae8e9ed46bbaa514eab5c77377` | `82292f98838a0f7313f6f0289374cb14b9470477` | `e62b12d96fd0015413b19e98ec7832f1c38c1236` |
| initial         | `d367e55d3cc4079c35b53fa54dbb29e5fa915efb` | `492fdccb5cc1b477b10112664e6f55882bf0096b` | `7814acb1905b037dfc2daf976834e1deafaaa9cf` | `fa1ec26c0c2ca740c88df7cc64e58b72ac5136d9` |
| after           | `0dc40b1f1713f9c40b067437cb8ea85c1ceea904` | `05cf0bf43ff39e51e1d02ae71819eaa0bc89d2ea` | `7814acb1905b037dfc2daf976834e1deafaaa9cf` | `fa1ec26c0c2ca740c88df7cc64e58b72ac5136d9` |
| geometryControl | `b168fe83abb359b10cc93d698a73ac7f755383e0` | `c0c3a593f42f2dae8e9ed46bbaa514eab5c77377` | `1bcf81d311924cfc7b2b4ee037002ed6c2f33ec3` | `e62b12d96fd0015413b19e98ec7832f1c38c1236` |
| verified        | `8ce7e38bc830620d8b992e7ea8d3e4649b796741` | `05cf0bf43ff39e51e1d02ae71819eaa0bc89d2ea` | `46d279f2bf3ea86b3eba9be6b2108f08b355edd3` | `fa1ec26c0c2ca740c88df7cc64e58b72ac5136d9` |

The baseline binary was built before changing tests. Reconstruct the local detached control from the published observer-only `58baa191736edfb0584cca5dc971ada7fed569bf`, then cherry-pick only `51e8bfae7d76eaad3ceff92856af06a4fc1a6c83`. The commit date can change the local SHA. Verify the source, tests and scripts trees above. Do not copy the candidate’s implementation-specific service or GPU tests to the control. Both production builds use the same lockfile, release tools, profiles and monitor. The final evidence-only commit is not the measured code.

`control` and `after` are the matched pair commits. `geometryControl` and `verified` are the two additional measurements after a test-only fix to the display-generation stimulus. Apply just the `verified` commit to the detached control to reproduce `geometryControl`. The two observer manifests differ only at `tests/fit-geometry.helpers.ts`, called by the separate geometry tests, not by any timed pair. Both 17- and 27-file manifests, production bundles and scripts are identical to the respective paired build. The evidence-only commit preserves the exact `verified` source, test and script trees.

| SHA-256 input                                       | Digest                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| `base.sha`                                          | `f6f17f23cc5dfdd46f56c1296ac6700502a7c22839a5832bc76f2e66cc3ef04c` |
| `trial.sha`                                         | `43f27841fe1875cabc8a3f974e85b229866518043c92cc8d81ae36fe37b80d01` |
| `original17.sha`                                    | `e2338171170a5a39dc7b1ac3e7b1043426b156ef3f09b9db2c5133f36344ac44` |
| `original.sha`                                      | `981e8c07899d3762bc57e46c2de2878f158d16e454790f8d718c83a079599107` |
| `common17.sha`                                      | `27c4301b814f3e0c1edc7a6127c1c19c36cd4f32e8c8518d600f6cf5ced869d9` |
| `common27.sha`                                      | `723c000229e9f678dc9c530622d93afd869c44b5dd52bde6b314931580f869d1` |
| `common.sha`                                        | `75a3e7d86ae2ada2bef011c2a94554da7f34d5759ad666ce7151c062f0287e6b` |
| `inputs`                                            | `56b6398cd3e73484086c52795500edf9889f480a91300f772f3f4358cfffcb09` |
| `sony.sha`                                          | `fff9741b8957cd1b531736210f7bddf0ffc2aa0cd87e2c6aa113cb044ed9050b` |
| `pristine-diag.sha`                                 | `df5327edb31910b493860a208f18d8e114d116c2d83e989fee0981224181187b` |
| `factor.sha`                                        | `e5886e95361ac57b61f5681f6344605b86375e6695d8a5a0328b3f6c5278d582` |
| `tiles.sha`                                         | `7b727febca4a4fc9d9aae99728df29bd2ccf9ad9ee270332ecb136c2dc78959a` |
| `spatial.sha`                                       | `42c31070534670ebe30ef6837eefd2166c08883bcab2747fe5b9647ad240abd7` |
| `final-diag.sha`                                    | `33899aa7289f51b872946cdb4f8d0615f7650b78c03eb98d4571acc326a45ae1` |
| `initial/trial.sha`                                 | `69d42e2aafb2fea64554a4f7c8696e5d8bb1bade44adbee3d88110a76ded51dc` |
| `follow.sha`                                        | `7ce5d3fb734a7a41ccd8f4dd26295efb870b6c67bf2a74be2357baf337c5e870` |
| `geometry.sha`                                      | `13f4b80ae0c044187c69edd41aa18fc85b19b7cfd7bbe3d3f93a0acfd510cfab` |
| Original preview benchmark and copied gate baseline | `62c61e18225f112f0e69fc9562eff775825f8e5e387ddb0a470dfb9d9a9de193` |
| Read-only audit on reviewed commit                  | `03e3d405182d7a93b65117efc55fbb457f8e678efe46a2dc6effd2d744dd84b1` |

The [archived Round 7 JSON](edited-preview-reuse.md#benchmark-archive) contains ordered relative-path → digest maps. A manifest hashes the UTF-8 `shasum -a 256` output in that order (two spaces, relative name, LF). `inputs` contains the lockfile, eight benchmark ARWs and two raster inputs. `sony.sha` covers the 24 unique tracked ARWs including the additional stress sources. They are one ZV-1 and 23 ZV-1A originals, stored header dimensions 5504 × 3672, EXIF 5472 × 3648. Actual verified working dimensions can differ. The original 17 and 27 file hashes reproduce Round 6; the 36-file common manifest adds the corrected observer helpers, controls and reducer. The experiment manifests are identifiers of diagnostic snapshots, not alternative production builds.

### Setup and benchmark commands

Follow the [pinned Round 6 build and hash recipe](https://github.com/VaclavKlima/Irodori/blob/e7695d752c0b2bd8300f37878d1fa2c6c6af670b/docs/features/edited-preview-round-6.md#L780) in each independent worktree. On the pristine checkout only, before editing any observer, run `node /path/to/Irodori-252-Mac-audit-e7695d7.mjs`. It is pinned to source locations and is not installed or used on the candidate.

```bash
set -eu
export TMPDIR="$(realpath "$TMPDIR")"
unset VITE_IRODORI_HDR_GPU_TIMINGS IRODORI_FIT_VARIANT IRODORI_PREVIEW_BASELINE IRODORI_COMPARE_MONITOR IRODORI_TEST_UI_MODE IRODORI_PREVIEW_BENCHMARK
npm ci --include=optional
npm run setup:electron
npm run build:cpu-native
(cd vendor/ultrahdr/native/darwin-arm64 && shasum -a 256 -c SHA256SUMS)
npm run build
shasum -a 256 out/renderer/assets/index-*.js out/main/index.js out/main/preview-worker.js out/main/export-worker.js out/preload/index.* vendor/ultrahdr/native/darwin-arm64/SHA256SUMS vendor/native-cpu-render/darwin-arm64/irodori-cpu-render package-lock.json > "$TMPDIR/build.sha"
shasum -a 256 tests/{electron.fixture,photo-feedback.helpers,masked-controls.helpers,masked-exposure.helpers,masked-navigation-native.helpers,masked-navigation-native.spec,masked-preview-confirmation-ui.spec,rapid-raw.helpers,raw-timeline.helpers,editor-mcp-raw.spec,hdr-slider-benchmark.spec,hdr-paint.helpers,adjustment-benchmark.spec,retouch-composite-gpu.spec}.ts > "$TMPDIR/harness.sha"
shasum -a 256 tests/{fit-paint,early-edit}.helpers.ts tests/export-benchmark.spec.ts >> "$TMPDIR/harness.sha"
shasum -a 256 "$TMPDIR/harness.sha"
shasum -a 256 tests/provisional-raw.helpers.ts tests/{hdr-navigation-snapshot,preview-process-lifecycle,mask-edge-gpu,raw-half-recovery-ui,hdr-render-cache-gpu,interactive-preview-gpu,display-rendering-reference,depth-blur-sources,full-previews}.spec.ts >> "$TMPDIR/harness.sha"
shasum -a 256 "$TMPDIR/harness.sha"
# Corrected checkouts only
shasum -a 256 tests/{provisional-feedback,fit-draft-pixels,fit-release,fit-geometry}.helpers.ts tests/{provisional-feedback,edited-raw-session,sony-fit-replay,sony-native-stages}.spec.ts scripts/benchmark-fit-report.mjs >> "$TMPDIR/harness.sha"
shasum -a 256 "$TMPDIR/harness.sha"
```

Registered commands (B pristine then A; one at a time). Unset the monitor and variant flags. For A set `IRODORI_PREVIEW_BASELINE` only on the preview command, pointing to the verified original `benchmark.json`. A failing command is not retried as a whole; first use the isolated command in its details with a fresh output directory and resume only the blocked stages.

```bash
verify() { local args=(); for t; do args+=(--target "$t"); done; npm run verify -- --foreground "${args[@]}"; }
npm run check
verify masked-navigation-native masked-preview-confirmation-ui
verify hdr-slider-benchmark
verify hdr-interaction-benchmark
npm run benchmark:adjustments -- exposure --foreground
npm run benchmark:adjustments -- temperature --foreground
npm run benchmark:export -- --foreground
npm run benchmark:preview -- --foreground
verify hdr-presentation-cache hdr-source-cache hdr-first-surface-service full-previews preview-process-lifecycle hdr-navigation-snapshot edit-gesture-commit mask-edge-service mask-ranges-service hdr-readback hdr-render-cache generated-mask-bases mask-texture-service
# Append fit-reopen saved-fit-queue raw-admission provisional-feedback on A
verify full-previews-raw white-balance-raw hdr-first-surface-orientation-gpu hdr-render-cache-gpu hdr-histogram-lifecycle hdr-gesture-handoff depth-blur-gpu masked-texture-production-gpu masked-texture-preview-gpu mask-edge-gpu mask-ranges-gpu export-gpu export-proof-rendering export-resources-gpu export-rendering hdr-content-gpu detail-preview-cache-gpu display-rendering-reference retouch-composite-gpu retouch-hdr-blend-gpu export-output-sharpening-gpu export-resize-gpu spatial-detail-owner detail-preparation-gpu detail-frame-gpu crop-filter-gpu crop-frame-gpu crop-preparation-gpu
verify import-raw hdr-source-cache-admission-ui hdr-presentation-cache-ui hdr-content-ui interactive-preview-gpu interactive-preview-lifecycle preview-pixels-ui editor-mcp-raw
verify depth-blur-sources depth-blur-editor masked-texture-raster-webgl mask-compound-webgl
verify mask-texture-ui masks-webgl depth-focus-range hdr-jpeg-ui sunflower-fidelity raster-presentation-lifecycle detail-comparison-ui raster-spatial-comparison hdr-first-surface-ui
verify hdr-assets prepared-mask-hdr-gpu prepared-mask-consumer-gpu prepared-mask-stack
# Candidate only
verify sony-fit-replay sony-native-stages
# Candidate only
verify edited-raw-session
verify workspace
```

### Fixed case mapping

Use the [unchanged paired selectors and `run` function](https://github.com/VaclavKlima/Irodori/blob/e7695d752c0b2bd8300f37878d1fa2c6c6af670b/docs/features/edited-preview-round-6.md#L820) with a fresh `playwright-r7-${label}-${group}` output directory and JSON per invocation. A label denotes one set of new launches, not one app process. Sequence: initial b01 a01, a02 b02, b03 a03, a04 b04; retained b05 a05, a06 b06, b07 a07, a08 b08. Preserve the 19 core and 30 total: core 19, browsing 2, adjust 3, burst 1, export 2, blocked 3. Add the separate 18 controls: quick 5, slow 1, yield 3, cached 9. Use the same one-worker projects, foreground mode, real pointer driver, `IRODORI_TEST_TRACE=0`, comparison monitor for core/browsing/adjust and those 18 probes; unset it for burst/export/blocked. Use `IRODORI_PREVIEW_BENCHMARK=1` for the two benchmark groups. `node scripts/benchmark-fit-report.mjs <playwright.json> ...` reduces each file to a line of sanitized observations. Do not pool the historic feedback-conditioned release, fixed-duration or ungated paths.

Use the same [extra controls](https://github.com/VaclavKlima/Irodori/blob/e7695d752c0b2bd8300f37878d1fa2c6c6af670b/docs/features/edited-preview-round-6.md#L861) for cancellation, admission, HDR → SDR, recovery, Retouch and separate timestamps. The additional Round 7 selectors for the above `run` function are:

```bash
export IRODORI_COMPARE_MONITOR=1
run orders raw-gpu 'provisional RAW control (policy|A-B-A|A-B-C)' "$spec"
run extent raw-gpu 'saved RAW hit before editable dispatch' "$spec"
run race raw-gpu 'provisional RAW cold Exposure click (ack-first|paint-first)' "$spec"
run interrupt raw-gpu 'provisional RAW cold Exposure click (switch|resize|external|device-loss)' "$spec"
run inactive raw-gpu 'provisional RAW inactive mask Exposure' "$spec"
run intent raw-gpu 'provisional RAW control (hover|focus|pointer|keyboard)' "$spec"
run ungated raw-gpu 'provisional RAW control ungated' "$spec"
IRODORI_SONY_DEPTH=1 run depth raw-gpu 'Depth parent comparison on' "$spec"
IRODORI_RAW_TILE_PROBE=1 run prepared raw-gpu 'Sony tile comparison: prepared' tests/masked-navigation-native.spec.ts
IRODORI_RAW_TILE_PROBE=1 run tiles raw-gpu 'Sony tile comparison' tests/masked-navigation-native.spec.ts
unset IRODORI_COMPARE_MONITOR
run crop raw-gpu 'Sony Detail and fractional' tests/sony-native-stages.spec.ts
for arm in control packet atlas grouped combined; do
  IRODORI_FIT_VARIANT="$arm" run "points-$arm" raw-gpu 'Sony Fit replay with' tests/sony-fit-replay.spec.ts
done
```

The point experiment imports the worker implementation directly; no Electron presentation or IPC time is included. Alternate variant order and label every set. For the separate GPU intervals set `IRODORI_MERGE_GPU_TIMESTAMPS=1` only for the control and combined arms. For browser GPU intervals use `VITE_IRODORI_HDR_GPU_TIMINGS=1 npm run build`, then rebuild normally and re-check the manifest. The discarded coverage prototype is described above, not a supported switch. The long session is the explicit `edited-raw-session` target without `IRODORI_SESSION_SMOKE`; the short fixture calibration used `IRODORI_SESSION_SMOKE=1`. All input hashes, verification IDs, failing titles and retries are in the JSON.

## Detailed paired results

B = unchanged production, A = measured candidate. Runs are in pair order 05 / 06 / 07 / 08. Times in ms except where indicated. Each table reports the per-run values, their medians, the median **within-pair change**, the difference between the two displayed medians and the latter relative to B. The per-run values expose the range; exact paired differences and min/max are also checked in the calculation. Percentiles use nearest rank or the original observer’s definition. Differences between run-level p95 summaries are descriptive; they are not latency of a substage, a pooled percentile or a percentile of savings. Never sum overlapping intervals. A dash means not measured, an incomplete comparison or a zero denominator. First attempts only.

<details>
<summary>Early editing on the cold RAW</summary>

The original driver waits for the final paint before release. It is not a click. `first` is the confirmed Fit, `accepted` the first trusted change, `visible` the first matching edit, `firstDelay` the time between the latter two; `release` and `native` are selection-relative. `gap` includes the boundaries. `p50` and `p95` condition on matches, not all inputs.

| Case             | Metric      | B runs                         | A runs                         |       B |       A | Paired Δ |       Δ |     Δ % |
| ---------------- | ----------- | ------------------------------ | ------------------------------ | ------: | ------: | -------: | ------: | ------: |
| edit-held        | first       | 740.6, 737.5, 741.4, 759.5     | 716.9, 742.5, 749.9, 737       |     741 |  739.75 |    -8.75 |   -1.25 |  -0.17% |
| edit-held        | disabled    | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| edit-held        | accepted    | 765.1, 755.1, 766.5, 776.9     | 734.3, 767.1, 767.4, 754.6     |   765.8 |  760.85 |    -10.7 |   -4.95 |  -0.65% |
| edit-held        | visible     | 1040.4, 1047.3, 965.8, 1067.3  | 1015.4, 933.7, 1058.3, 968.5   | 1043.85 |  991.95 |    -61.9 |   -51.9 |  -4.97% |
| edit-held        | firstDelay  | 275.3, 292.2, 199.3, 290.4     | 281.1, 166.6, 290.9, 213.9     |  282.85 |   247.5 |   -35.35 |  -35.35 |  -12.5% |
| edit-held        | inputs      | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| edit-held        | paints      | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-held        | unmatched   | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-held        | live        | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-held        | timeout     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| edit-held        | p50         | 342, 358.25, 266.45, 349.55    | 323.55, 225.05, 332.25, 248.55 |  345.77 |  286.05 |   -59.73 |  -59.72 | -17.27% |
| edit-held        | p95         | 408.7, 424.3, 333.6, 408.7     | 366, 283.5, 373.6, 283.2       |   408.7 |  324.75 |    -84.1 |  -83.95 | -20.54% |
| edit-held        | release     | 1208.2, 1212.1, 1141.9, 1226.6 | 1134.5, 1084.4, 1175.9, 1071.4 | 1210.15 | 1109.45 |   -100.7 |  -100.7 |  -8.32% |
| edit-held        | postRelease | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| edit-held        | gap         | 275.3, 292.2, 199.3, 290.4     | 281.1, 166.6, 290.9, 213.9     |  282.85 |   247.5 |   -35.35 |  -35.35 |  -12.5% |
| edit-held        | native      | 8080.9, 8830.7, 8483.1, 8347.6 | 7880.4, 7873.4, 7863.7, 7829.4 | 8415.35 | 7868.55 |   -568.8 |  -546.8 |   -6.5% |
| edit-held        | requests    | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-held        | refine      | 6872.7, 7618.6, 7341.2, 7121   | 6745.9, 6789, 6687.8, 6758     |  7231.1 | 6751.95 |   -508.2 | -479.15 |  -6.63% |
| edit-ordinary    | first       | 756.5, 725.3, 741.1, 735.7     | 758.2, 748.2, 724.2, 731.7     |   738.4 |  739.95 |    -1.15 |    1.55 |   0.21% |
| edit-ordinary    | disabled    | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| edit-ordinary    | accepted    | 782, 750.3, 766.3, 753.4       | 775.8, 765.9, 741.9, 749.4     |  759.85 |  757.65 |     -5.1 |    -2.2 |  -0.29% |
| edit-ordinary    | visible     | 947.9, 1058.4, 1066.1, 1052.3  | 1074.4, 1056.5, 1007.2, 1048.3 | 1055.35 |  1052.4 |    -2.95 |   -2.95 |  -0.28% |
| edit-ordinary    | firstDelay  | 165.9, 308.1, 299.8, 298.9     | 298.6, 290.6, 265.3, 298.9     |  299.35 |   294.6 |    -8.75 |   -4.75 |  -1.59% |
| edit-ordinary    | inputs      | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| edit-ordinary    | paints      | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-ordinary    | unmatched   | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-ordinary    | live        | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-ordinary    | timeout     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| edit-ordinary    | p50         | 224.95, 375.1, 363.4, 374.65   | 336.2, 328.25, 311.95, 336.35  |  369.02 |  332.23 |   -42.58 |  -36.79 |  -9.97% |
| edit-ordinary    | p95         | 284, 442.1, 427, 450.4         | 373.8, 365.9, 358.6, 373.8     |  434.55 |  369.85 |    -72.3 |   -64.7 | -14.89% |
| edit-ordinary    | release     | 1098.6, 1225.8, 1224.5, 1236.4 | 1192.4, 1174.2, 1133.5, 1165.9 | 1225.15 | 1170.05 |   -61.05 |   -55.1 |   -4.5% |
| edit-ordinary    | postRelease | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| edit-ordinary    | gap         | 165.9, 308.1, 299.8, 298.9     | 298.6, 290.6, 265.3, 298.9     |  299.35 |   294.6 |    -8.75 |   -4.75 |  -1.59% |
| edit-ordinary    | native      | 8559.4, 8833.5, 8500.7, 8049.8 | 7999.2, 7955.8, 7806.4, 8241.2 | 8530.05 |  7977.5 |  -627.25 | -552.55 |  -6.48% |
| edit-ordinary    | requests    | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-ordinary    | refine      | 7460.8, 7607.7, 7276.2, 6813.4 | 6806.8, 6781.6, 6672.9, 7075.3 |  7368.5 |  6794.2 |  -628.65 |  -574.3 |  -7.79% |
| edit-temperature | first       | 904.6, 935.7, 895.5, 886       | 883.7, 902.2, 904.1, 886       |  900.05 |   894.1 |   -10.45 |   -5.95 |  -0.66% |
| edit-temperature | disabled    | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| edit-temperature | accepted    | 922.4, 953.2, 913.1, 903.6     | 901.5, 919.8, 920.3, 905       |  917.75 |   912.4 |    -9.75 |   -5.35 |  -0.58% |
| edit-temperature | visible     | 1062.6, 1192.6, 1070, 1160.5   | 1141.7, 1111.4, 1087.1, 1103.9 | 1115.25 | 1107.65 |   -19.75 |    -7.6 |  -0.68% |
| edit-temperature | firstDelay  | 140.2, 239.4, 156.9, 256.9     | 240.2, 191.6, 166.8, 198.9     |  198.15 |  195.25 |   -18.95 |    -2.9 |  -1.46% |
| edit-temperature | inputs      | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| edit-temperature | paints      | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-temperature | unmatched   | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-temperature | live        | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-temperature | timeout     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| edit-temperature | p50         | 186.85, 281.9, 182.7, 298.85   | 279, 228.7, 200.1, 231.95      |  234.38 |  230.32 |    -17.9 |   -4.06 |  -1.73% |
| edit-temperature | p95         | 233.5, 324.4, 208.5, 340.8     | 317.8, 265.8, 233.4, 265       |  278.95 |   265.4 |   -16.85 |  -13.55 |  -4.86% |
| edit-temperature | release     | 1197, 1310.7, 1154.3, 1285     | 1251, 1220.7, 1187.4, 1203.5   |    1241 |  1212.1 |    -24.2 |   -28.9 |  -2.33% |
| edit-temperature | postRelease | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| edit-temperature | gap         | 140.2, 239.4, 156.9, 256.9     | 240.2, 191.6, 166.8, 198.9     |  198.15 |  195.25 |   -18.95 |    -2.9 |  -1.46% |
| edit-temperature | native      | 6332.7, 5970.8, 6108.3, 5717.4 | 5656.4, 5634.1, 5633.5, 5620.2 | 6039.55 |  5633.8 |  -405.75 | -405.75 |  -6.72% |
| edit-temperature | requests    | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| edit-temperature | refine      | 5135.7, 4660.1, 4954, 4432.4   | 4405.4, 4413.4, 4446.1, 4416.7 | 4807.05 | 4415.05 |   -377.3 |    -392 |  -8.15% |

</details>

<details>
<summary>Fixed-duration and cached preview controls</summary>

First confirmed view, live offer and enabled control are distinct. An input seen before pointer-up earns one live response. `matched` counts original draft replies; a replacement cannot add a match. `postRelease` is zero if already visible. `blank` and `rollback` count sampled frames. `disk` refers to the transient handoff, not permanent storage. The six-step trace is separate from ordinary early drags.

| Case                           | Metric           | B runs                         | A runs                         |       B |       A | Paired Δ |       Δ |     Δ % |
| ------------------------------ | ---------------- | ------------------------------ | ------------------------------ | ------: | ------: | -------: | ------: | ------: |
| probe-cold-EV-click-release    | first            | 752.3, 737.2, 751.6, 753.3     | 744.4, 736.1, 750.8, 727.4     |  751.95 |  740.25 |     -4.5 |   -11.7 |  -1.56% |
| probe-cold-EV-click-release    | ready            | 752.3, 737.2, 751.6, 753.3     | 744.4, 736.1, 750.8, 727.4     |  751.95 |  740.25 |     -4.5 |   -11.7 |  -1.56% |
| probe-cold-EV-click-release    | offer            | 721.4, 705.3, 717.3, 725.7     | 710.5, 702, 722.2, 698.1       |  719.35 |  706.25 |     -7.1 |   -13.1 |  -1.82% |
| probe-cold-EV-click-release    | dispatch         | 27.8, 26.2, 26.2, 27.1         | 27.9, 27, 26.6, 26.7           |   26.65 |   26.85 |     0.25 |     0.2 |   0.75% |
| probe-cold-EV-click-release    | sourceOnly       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | accepted         | 782.6, 768.8, 783.5, 785.4     | 775.1, 759.6, 776, 759         |  783.05 |  767.35 |    -8.35 |   -15.7 |     -2% |
| probe-cold-EV-click-release    | visible          | 1052.5, 1038.3, 1051.6, 1055.2 | 1044.8, 1029.7, 1046.4, 1027.9 | 1052.05 | 1037.25 |    -8.15 |   -14.8 |  -1.41% |
| probe-cold-EV-click-release    | delay            | 269.9, 269.5, 268.1, 269.8     | 269.7, 270.1, 270.4, 268.9     |  269.65 |   269.9 |      0.2 |    0.25 |   0.09% |
| probe-cold-EV-click-release    | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | events           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-click-release    | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-click-release    | unmatched        | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-click-release    | duration         | 4.5, 4.7, 8.3, 3.9             | 4.6, 4.2, 4.7, 4.7             |     4.6 |    4.65 |     -0.2 |    0.05 |   1.09% |
| probe-cold-EV-click-release    | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | gap              | 4.4, 4.6, 8.1, 3.8             | 4.5, 4, 4.6, 4.5               |     4.5 |     4.5 |    -0.25 |       0 |      0% |
| probe-cold-EV-click-release    | p50              | 269.9, 269.5, 268.1, 269.8     | 269.7, 270.1, 270.4, 268.9     |  269.65 |   269.9 |      0.2 |    0.25 |   0.09% |
| probe-cold-EV-click-release    | p95              | 269.9, 269.5, 268.1, 269.8     | 269.7, 270.1, 270.4, 268.9     |  269.65 |   269.9 |      0.2 |    0.25 |   0.09% |
| probe-cold-EV-click-release    | up               | 787, 773.4, 791.6, 789.2       | 779.6, 763.6, 780.6, 763.5     |   788.1 |   771.6 |    -10.4 |   -16.5 |  -2.09% |
| probe-cold-EV-click-release    | final            | 1052.5, 1038.3, 1051.6, 1055.2 | 1044.8, 1029.7, 1046.4, 1027.9 | 1052.05 | 1037.25 |    -8.15 |   -14.8 |  -1.41% |
| probe-cold-EV-click-release    | postRelease      | 265.5, 264.9, 260, 266         | 265.2, 266.1, 265.8, 264.4     |   265.2 |   265.5 |     0.45 |     0.3 |   0.11% |
| probe-cold-EV-click-release    | native           | 8153.8, 8256.9, 8074.8, 8337.5 | 7646.4, 7681, 7902.4, 7726.9   | 8205.35 | 7703.95 |  -541.65 |  -501.4 |  -6.11% |
| probe-cold-EV-click-release    | refine           | 7366.8, 7483.5, 7283.2, 7548.3 | 6866.8, 6917.4, 7121.8, 6963.4 | 7425.15 |  6940.4 |  -533.05 | -484.75 |  -6.53% |
| probe-cold-EV-click-release    | replacement      | 1619, 1603.6, 1609.9, 1636.7   | 1609.5, 1595.8, 1611.1, 1585.8 | 1614.45 | 1602.65 |    -8.65 |   -11.8 |  -0.73% |
| probe-cold-EV-click-release    | normal           | 8160.3, 8261.8, 8100.5, 8344.8 | 7652.8, 7688.6, 7930.2, 7736   | 8211.05 |  7712.3 |  -540.35 | -498.75 |  -6.07% |
| probe-cold-EV-click-release    | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-click-release    | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-EV-click-release    | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-click-release    | jobs             | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-click-release    | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-click-release    | ipc              | 241.14, 243.45, 235.25, 245.81 | 241.52, 244.07, 240.58, 240.54 |  242.29 |  241.05 |      0.5 |   -1.24 |  -0.51% |
| probe-cold-EV-click-release    | child            | 233.26, 235.61, 227.47, 237.96 | 233.88, 236.34, 232.85, 232.81 |  234.44 |  233.37 |     0.68 |   -1.07 |  -0.46% |
| probe-cold-EV-click-release    | upload           | 0.9, 1.1, 0.85, 0.7            | 0.7, 0.8, 0.75, 0.9            |    0.88 |    0.78 |    -0.15 |    -0.1 | -11.36% |
| probe-cold-EV-click-release    | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | first            | 758.6, 751.9, 769.2, 735       | 731.9, 746.2, 748.8, 747.4     |  755.25 |   746.8 |   -13.05 |   -8.45 |  -1.12% |
| probe-cold-EV-50-release       | ready            | 758.6, 751.9, 769.2, 735       | 731.9, 746.2, 748.8, 747.4     |  755.25 |   746.8 |   -13.05 |   -8.45 |  -1.12% |
| probe-cold-EV-50-release       | offer            | 730.9, 716.6, 736, 707.1       | 697.3, 716.9, 713.8, 713.9     |  723.75 |  713.85 |   -10.95 |    -9.9 |  -1.37% |
| probe-cold-EV-50-release       | dispatch         | 28.9, 27.5, 28.2, 26.1         | 27.2, 28.4, 27, 27.3           |   27.85 |   27.25 |    -0.15 |    -0.6 |  -2.15% |
| probe-cold-EV-50-release       | sourceOnly       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | accepted         | 793.6, 786.9, 804.3, 770.3     | 766.5, 781.4, 783.6, 780.6     |  790.25 |     781 |    -13.1 |   -9.25 |  -1.17% |
| probe-cold-EV-50-release       | visible          | 1158.5, 1139.3, 1102.7, 1153.8 | 1050.3, 1106.5, 1108.7, 1105.9 | 1146.55 |  1106.2 |   -40.35 |  -40.35 |  -3.52% |
| probe-cold-EV-50-release       | delay            | 364.9, 352.4, 298.4, 383.5     | 283.8, 325.1, 325.1, 325.3     |  358.65 |   325.1 |   -42.75 |  -33.55 |  -9.35% |
| probe-cold-EV-50-release       | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-cold-EV-50-release       | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-50-release       | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-cold-EV-50-release       | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-50-release       | duration         | 50.4, 54.8, 50.3, 62.9         | 50.7, 54.2, 54.8, 56.7         |    52.6 |    54.5 |    -0.15 |     1.9 |   3.61% |
| probe-cold-EV-50-release       | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | gap              | 50.2, 54.7, 50.1, 62.7         | 50.5, 54, 54.7, 56.5           |   52.45 |   54.35 |     -0.2 |     1.9 |   3.62% |
| probe-cold-EV-50-release       | p50              | 324.9, 303.8, 258.4, 326.8     | 243.5, 277.2, 276.5, 274.8     |  314.35 |  275.65 |    -39.3 |   -38.7 | -12.31% |
| probe-cold-EV-50-release       | p95              | 324.9, 303.8, 258.4, 326.8     | 243.5, 277.2, 276.5, 274.8     |  314.35 |  275.65 |    -39.3 |   -38.7 | -12.31% |
| probe-cold-EV-50-release       | up               | 843.8, 841.6, 854.4, 833       | 817, 835.4, 838.3, 837.1       |   842.7 |  836.25 |   -11.15 |   -6.45 |  -0.77% |
| probe-cold-EV-50-release       | final            | 1158.5, 1139.3, 1102.7, 1153.8 | 1050.3, 1106.5, 1108.7, 1105.9 | 1146.55 |  1106.2 |   -40.35 |  -40.35 |  -3.52% |
| probe-cold-EV-50-release       | postRelease      | 314.7, 297.7, 248.3, 320.8     | 233.3, 271.1, 270.4, 268.8     |   306.2 |   269.6 |    -39.3 |   -36.6 | -11.95% |
| probe-cold-EV-50-release       | native           | 8517.9, 8421.9, 9219.3, 8253.2 | 7685.2, 7988.7, 7752.6, 7709.6 |  8469.9 |  7731.1 |  -688.15 |  -738.8 |  -8.72% |
| probe-cold-EV-50-release       | refine           | 7674.1, 7580.3, 8364.9, 7420.2 | 6868.2, 7153.3, 6914.3, 6872.5 |  7627.2 |  6893.4 |   -676.8 |  -733.8 |  -9.62% |
| probe-cold-EV-50-release       | replacement      | 1725.6, 1693.2, 1919.3, 1718.4 | 1598.5, 1661.2, 1655.7, 1672.4 |    1722 | 1658.45 |   -86.55 |  -63.55 |  -3.69% |
| probe-cold-EV-50-release       | normal           | 8526.5, 8454, 9227.4, 8260.9   | 7717.6, 7995.9, 7783.1, 7722.2 | 8490.25 | 7752.65 |   -673.8 |  -737.6 |  -8.69% |
| probe-cold-EV-50-release       | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-release       | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-EV-50-release       | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-50-release       | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-EV-50-release       | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-50-release       | ipc              | 169.97, 165.9, 138.71, 182.15  | 131.68, 151.75, 151.39, 152.86 |  167.94 |  151.57 |   -21.72 |  -16.37 |  -9.75% |
| probe-cold-EV-50-release       | child            | 165.94, 161.92, 134.64, 178.2  | 127.74, 147.76, 147.42, 148.84 |  163.93 |  147.59 |   -21.76 |  -16.34 |  -9.97% |
| probe-cold-EV-50-release       | upload           | 0.8, 0.75, 1.3, 0.9            | 0.75, 1.1, 1.05, 0.7           |    0.85 |     0.9 |    -0.13 |    0.05 |   5.88% |
| probe-cold-EV-50-release       | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | first            | 751.7, 742.9, 759.5, 739.6     | 728.9, 733, 739.8, 725         |   747.3 |  730.95 |   -17.15 |  -16.35 |  -2.19% |
| probe-cold-EV-100-release      | ready            | 751.7, 742.9, 759.5, 739.6     | 728.9, 733, 739.8, 725         |   747.3 |  730.95 |   -17.15 |  -16.35 |  -2.19% |
| probe-cold-EV-100-release      | offer            | 721.2, 714.1, 731.4, 710.9     | 699.2, 701.6, 711.3, 698.4     |  717.65 |   700.4 |    -16.3 |  -17.25 |   -2.4% |
| probe-cold-EV-100-release      | dispatch         | 27.2, 28.3, 26.7, 29.4         | 27.2, 28.6, 27.6, 27.7         |   27.75 |   27.65 |     0.15 |    -0.1 |  -0.36% |
| probe-cold-EV-100-release      | sourceOnly       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | accepted         | 785.6, 777.9, 793.1, 775.8     | 764, 767.9, 774.7, 759.7       |  781.75 |  765.95 |   -17.25 |   -15.8 |  -2.02% |
| probe-cold-EV-100-release      | visible          | 1143.8, 1127.3, 1134.3, 1090.9 | 1088.7, 1084.9, 1108.8, 1091.6 |  1130.8 | 1090.15 |   -33.95 |  -40.65 |  -3.59% |
| probe-cold-EV-100-release      | delay            | 358.2, 349.4, 341.2, 315.1     | 324.7, 317, 334.1, 331.9       |   345.3 |   328.3 |   -19.75 |     -17 |  -4.92% |
| probe-cold-EV-100-release      | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-cold-EV-100-release      | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-100-release      | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-cold-EV-100-release      | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-100-release      | duration         | 100, 100.2, 101, 100.1         | 101.6, 101.8, 101.2, 101.8     |  100.15 |   101.7 |      1.6 |    1.55 |   1.55% |
| probe-cold-EV-100-release      | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | gap              | 99.7, 100, 100.8, 99.9         | 101.3, 101.6, 101, 101.6       |   99.95 |  101.45 |      1.6 |     1.5 |    1.5% |
| probe-cold-EV-100-release      | p50              | 275.3, 267.8, 258.2, 233.4     | 243.2, 235.2, 252.3, 250       |     263 |   246.6 |      -19 |   -16.4 |  -6.24% |
| probe-cold-EV-100-release      | p95              | 275.3, 267.8, 258.2, 233.4     | 243.2, 235.2, 252.3, 250       |     263 |   246.6 |      -19 |   -16.4 |  -6.24% |
| probe-cold-EV-100-release      | up               | 885.3, 877.9, 893.9, 875.7     | 865.3, 869.5, 875.7, 861.3     |   881.6 |   867.4 |    -16.3 |   -14.2 |  -1.61% |
| probe-cold-EV-100-release      | final            | 1143.8, 1127.3, 1134.3, 1090.9 | 1088.7, 1084.9, 1108.8, 1091.6 |  1130.8 | 1090.15 |   -33.95 |  -40.65 |  -3.59% |
| probe-cold-EV-100-release      | postRelease      | 258.5, 249.4, 240.4, 215.2     | 223.4, 215.4, 233.1, 230.3     |   244.9 |  226.85 |   -20.65 |  -18.05 |  -7.37% |
| probe-cold-EV-100-release      | native           | 8282.3, 8518.5, 9493.2, 7916.4 | 7580.5, 7693.2, 7656.8, 7710.1 |  8400.4 |    7675 |  -763.55 |  -725.4 |  -8.64% |
| probe-cold-EV-100-release      | refine           | 7397, 7640.6, 8599.3, 7040.7   | 6715.2, 6823.7, 6781.1, 6848.8 |  7518.8 |  6802.4 |  -749.35 |  -716.4 |  -9.53% |
| probe-cold-EV-100-release      | replacement      | 1725.3, 1692.8, 2091.6, 1649.3 | 1661.3, 1666.5, 1681.6, 1650.2 | 1709.05 |  1663.9 |   -45.15 |  -45.15 |  -2.64% |
| probe-cold-EV-100-release      | normal           | 8313, 8527.9, 9527, 7924.1     | 7586.1, 7701.1, 7664.5, 7744.1 | 8420.45 |  7682.8 |  -776.85 | -737.65 |  -8.76% |
| probe-cold-EV-100-release      | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-100-release      | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-EV-100-release      | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-100-release      | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-EV-100-release      | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-100-release      | ipc              | 169.04, 164.37, 158.61, 147.42 | 150.45, 148.99, 153.46, 154.28 |  161.49 |  151.95 |   -10.27 |   -9.54 |  -5.91% |
| probe-cold-EV-100-release      | child            | 165.15, 160.31, 154.5, 143.4   | 146.5, 145.13, 149.45, 150.33  |  157.41 |  147.97 |   -10.12 |   -9.44 |     -6% |
| probe-cold-EV-100-release      | upload           | 0.9, 0.7, 1.3, 1.05            | 1, 1.05, 0.8, 1.05             |    0.98 |    1.02 |     0.05 |    0.04 |   4.08% |
| probe-cold-EV-100-release      | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | first            | 761.1, 744.3, 740.6, 731.5     | 738.8, 721.6, 744.1, 739.5     |  742.45 |  739.15 |     -9.4 |    -3.3 |  -0.44% |
| probe-cold-EV-250-release      | ready            | 761.1, 744.3, 740.6, 731.5     | 738.8, 721.6, 744.1, 739.5     |  742.45 |  739.15 |     -9.4 |    -3.3 |  -0.44% |
| probe-cold-EV-250-release      | offer            | 727.2, 710.8, 712.1, 705.1     | 710.4, 691.2, 712.7, 708.6     |  711.45 |   709.5 |     -8.1 |   -1.95 |  -0.27% |
| probe-cold-EV-250-release      | dispatch         | 28.4, 28, 28.3, 27.9           | 26.9, 26.4, 27.1, 28           |   28.15 |      27 |    -1.35 |   -1.15 |  -4.09% |
| probe-cold-EV-250-release      | sourceOnly       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | accepted         | 796.1, 779.1, 775.6, 775.9     | 773.7, 756.6, 772.4, 774.6     |   777.5 |  773.05 |    -12.8 |   -4.45 |  -0.57% |
| probe-cold-EV-250-release      | visible          | 1238.4, 1227.7, 998.9, 1216.1  | 1157.6, 1140.7, 1130.3, 1149.4 |  1221.9 | 1145.05 |   -73.75 |  -76.85 |  -6.29% |
| probe-cold-EV-250-release      | delay            | 442.3, 448.6, 223.3, 440.2     | 383.9, 384.1, 357.9, 374.8     |  441.25 |  379.35 |   -61.45 |   -61.9 | -14.03% |
| probe-cold-EV-250-release      | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-cold-EV-250-release      | matched          | 1, 1, 2, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-250-release      | unmatched        | 3, 3, 2, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-cold-EV-250-release      | live             | 0, 0, 1, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-250-release      | duration         | 251.5, 251.3, 251, 261.4       | 251.9, 251.1, 256.6, 250.4     |   251.4 |   251.5 |      0.1 |     0.1 |   0.04% |
| probe-cold-EV-250-release      | rate             | 0, 0, 3.98, 0                  | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | gap              | 251.2, 251.2, 223.3, 261.3     | 251.7, 250.9, 256.5, 250.2     |   251.2 |   251.3 |      0.1 |     0.1 |   0.04% |
| probe-cold-EV-250-release      | p50              | 251.1, 258.1, 212.85, 247.8    | 186.3, 192.9, 167.4, 182.9     |  249.45 |   184.6 |   -64.85 |  -64.85 |    -26% |
| probe-cold-EV-250-release      | p95              | 251.1, 258.1, 223.3, 247.8     | 186.3, 192.9, 167.4, 182.9     |  249.45 |   184.6 |   -64.85 |  -64.85 |    -26% |
| probe-cold-EV-250-release      | up               | 1047.3, 1030.3, 1026.4, 1037.2 | 1025.4, 1007.5, 1028.9, 1024.8 | 1033.75 |  1025.1 |   -17.15 |   -8.65 |  -0.84% |
| probe-cold-EV-250-release      | final            | 1238.4, 1227.7, 1168.1, 1216.1 | 1157.6, 1140.7, 1130.3, 1149.4 |  1221.9 | 1145.05 |   -73.75 |  -76.85 |  -6.29% |
| probe-cold-EV-250-release      | postRelease      | 191.1, 197.4, 141.7, 178.9     | 132.2, 133.2, 101.4, 124.6     |     185 |   128.4 |    -56.6 |   -56.6 | -30.59% |
| probe-cold-EV-250-release      | native           | 8449.2, 8203.1, 8452.5, 8397.9 | 7912.4, 8180.4, 8014.9, 7831.3 | 8423.55 | 7963.65 |   -487.2 |  -459.9 |  -5.46% |
| probe-cold-EV-250-release      | refine           | 7401.9, 7172.8, 7426.1, 7360.7 | 6887, 7172.9, 6986, 6806.5     |  7381.3 |  6936.5 |   -477.5 |  -444.8 |  -6.03% |
| probe-cold-EV-250-release      | replacement      | 2076.1, 2068.5, 2006.9, 2058   | 1988.8, 1953.2, 1987.1, 1946.3 | 2063.25 | 1970.15 |    -99.5 |   -93.1 |  -4.51% |
| probe-cold-EV-250-release      | normal           | 8482, 8210.8, 8486.1, 8427     | 7944.6, 8188.1, 8024.2, 7838.1 |  8454.5 |  7984.4 |  -499.65 |  -470.1 |  -5.56% |
| probe-cold-EV-250-release      | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-250-release      | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-EV-250-release      | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-250-release      | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-EV-250-release      | valid            | 1, 1, 2, 2                     | 2, 1, 2, 1                     |     1.5 |     1.5 |        0 |       0 |      0% |
| probe-cold-EV-250-release      | ipc              | 210.31, 212.13, 180.96, 200.57 | 172.25, 180, 163.03, 173.81    |  205.44 |  173.03 |   -29.45 |  -32.41 | -15.78% |
| probe-cold-EV-250-release      | child            | 206.13, 208.02, 173.11, 192.8  | 164.51, 172.55, 155.28, 169.74 |  199.47 |  167.13 |   -29.27 |  -32.34 | -16.21% |
| probe-cold-EV-250-release      | upload           | 1.3, 1.2, 0.9, 1.2             | 1.1, 1.15, 0.9, 1              |     1.2 |    1.05 |    -0.13 |   -0.15 |  -12.5% |
| probe-cold-EV-250-release      | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | first            | 756.6, 743, 727.6, 748.5       | 739, 762, 731.9, 756.6         |  745.75 |   747.8 |      6.2 |    2.05 |   0.27% |
| probe-cold-EV-50-cancel        | ready            | 756.6, 743, 727.6, 748.5       | 739, 762, 731.9, 756.6         |  745.75 |   747.8 |      6.2 |    2.05 |   0.27% |
| probe-cold-EV-50-cancel        | offer            | 724.9, 713.4, 695, 721         | 702.8, 729, 700.6, 722.4       |   717.2 |   712.6 |      3.5 |    -4.6 |  -0.64% |
| probe-cold-EV-50-cancel        | dispatch         | 27.8, 27.8, 27.4, 28.4         | 28.5, 27.5, 28.3, 27.6         |    27.8 |   27.95 |      0.2 |    0.15 |   0.54% |
| probe-cold-EV-50-cancel        | sourceOnly       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | accepted         | 791.5, 778, 762.5, 783.5       | 766, 797.1, 766.9, 783.2       |  780.75 |  775.05 |     2.05 |    -5.7 |  -0.73% |
| probe-cold-EV-50-cancel        | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-cold-EV-50-cancel        | matched          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | unmatched        | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-cold-EV-50-cancel        | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | drain            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | duration         | 68.1, 67.9, 59.3, 54.8         | 56.4, 59.3, 54.9, 60.2         |    63.6 |   57.85 |     -6.5 |   -5.75 |  -9.04% |
| probe-cold-EV-50-cancel        | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | gap              | 67.9, 67.7, 59.1, 54.7         | 56.2, 59.1, 54.8, 60.1         |    63.4 |   57.65 |    -6.45 |   -5.75 |  -9.07% |
| probe-cold-EV-50-cancel        | up               | 859.4, 845.7, 821.6, 838.2     | 822.2, 856.2, 821.7, 843.3     |  841.95 |  832.75 |      2.6 |    -9.2 |  -1.09% |
| probe-cold-EV-50-cancel        | native           | 6907.7, 7341.8, 7553.1, 7440.3 | 6912.8, 6918.7, 6897.9, 6671.8 | 7391.05 | 6905.35 |  -539.15 |  -485.7 |  -6.57% |
| probe-cold-EV-50-cancel        | refine           | 6048.3, 6496.1, 6731.5, 6602.1 | 6090.6, 6062.5, 6076.2, 5828.5 |  6549.1 | 6069.35 |  -544.45 | -479.75 |  -7.33% |
| probe-cold-EV-50-cancel        | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | requests         | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-50-cancel        | writes           | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-50-cancel        | jobs             | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-50-cancel        | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-50-cancel        | ipc              | 266.36, 261.81, 217.13, 264.85 | 240.52, 262.27, 256.48, 274.51 |  263.33 |  259.38 |     5.06 |   -3.95 |   -1.5% |
| probe-cold-EV-50-cancel        | child            | 258.46, 254.16, 209.48, 257.18 | 232.85, 254.51, 248.76, 266.72 |  255.67 |  251.63 |     4.94 |   -4.04 |  -1.58% |
| probe-cold-EV-50-cancel        | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | first            | 759.7, 738, 750.7, 755.5       | 726.2, 729.1, 735, 732.1       |   753.1 |   730.6 |   -19.55 |   -22.5 |  -2.99% |
| probe-cold-EV-3000-release     | ready            | 759.7, 738, 750.7, 755.5       | 726.2, 729.1, 735, 732.1       |   753.1 |   730.6 |   -19.55 |   -22.5 |  -2.99% |
| probe-cold-EV-3000-release     | offer            | 726.9, 708.2, 715, 727.4       | 696.7, 699.7, 704.6, 701.9     |  720.95 |   700.8 |   -17.95 |  -20.15 |  -2.79% |
| probe-cold-EV-3000-release     | dispatch         | 27.2, 27.6, 26.6, 27.5         | 26.8, 26.6, 26.8, 27.7         |   27.35 |    26.8 |     -0.1 |   -0.55 |  -2.01% |
| probe-cold-EV-3000-release     | sourceOnly       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | accepted         | 794.5, 772.9, 777.3, 790.7     | 760.4, 763.9, 769.9, 766.9     |     784 |   765.4 |    -16.4 |   -18.6 |  -2.37% |
| probe-cold-EV-3000-release     | visible          | 1078.6, 1072.9, 1063, 1072.6   | 1017.1, 1030.4, 934.9, 1058.8  | 1072.75 | 1023.75 |      -52 |     -49 |  -4.57% |
| probe-cold-EV-3000-release     | delay            | 284.1, 300, 285.7, 281.9       | 256.7, 266.5, 165, 291.9       |   284.9 |   261.6 |   -30.45 |   -23.3 |  -8.18% |
| probe-cold-EV-3000-release     | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | events           | 6, 6, 6, 6                     | 6, 6, 6, 6                     |       6 |       6 |        0 |       0 |      0% |
| probe-cold-EV-3000-release     | matched          | 6, 6, 6, 6                     | 6, 6, 6, 6                     |       6 |       6 |        0 |       0 |      0% |
| probe-cold-EV-3000-release     | unmatched        | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | live             | 6, 6, 6, 6                     | 6, 6, 6, 6                     |       6 |       6 |        0 |       0 |      0% |
| probe-cold-EV-3000-release     | drain            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | duration         | 3000.5, 3000.2, 3001.6, 2999.8 | 2999.4, 3000.9, 3000, 2999.5   | 3000.35 | 2999.75 |     -0.7 |    -0.6 |  -0.02% |
| probe-cold-EV-3000-release     | rate             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-EV-3000-release     | gap              | 625.4, 587.1, 508, 632.3       | 509.2, 524.7, 521.7, 510.3     |  606.25 |     516 |    -89.3 |  -90.25 | -14.89% |
| probe-cold-EV-3000-release     | p50              | 169.55, 171.65, 171.75, 171.7  | 116.25, 129.5, 122.65, 129.2   |  171.68 |  125.92 |    -45.8 |  -45.76 | -26.65% |
| probe-cold-EV-3000-release     | p95              | 293.3, 300, 285.7, 291.2       | 256.7, 266.5, 165, 291.9       |  292.25 |   261.6 |   -35.05 |  -30.65 | -10.49% |
| probe-cold-EV-3000-release     | up               | 3794.9, 3772.9, 3778.7, 3790.3 | 3759.6, 3764.5, 3769.7, 3766.3 |  3784.5 |  3765.4 |    -16.5 |   -19.1 |   -0.5% |
| probe-cold-EV-3000-release     | final            | 3474.5, 3454.5, 3442.2, 3455.4 | 3376.2, 3420.6, 3397.6, 3391.4 | 3454.95 |  3394.5 |    -54.3 |  -60.45 |  -1.75% |
| probe-cold-EV-3000-release     | postRelease      | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | native           | 7693.6, 7711.8, 7571.2, 7617.8 | 7434, 7520.9, 7671.8, 7725     |  7655.7 | 7596.35 |   -45.15 |  -59.35 |  -0.78% |
| probe-cold-EV-3000-release     | refine           | 3898.7, 3938.9, 3792.5, 3827.5 | 3674.4, 3756.4, 3902.1, 3958.7 |  3863.1 | 3829.25 |   -36.45 |  -33.85 |  -0.88% |
| probe-cold-EV-3000-release     | replacement      | 3968, 3938.3, 3950.6, 3972.7   | 3926.3, 3929.1, 3951.5, 4247.8 |  3959.3 |  3940.3 |    -4.15 |     -19 |  -0.48% |
| probe-cold-EV-3000-release     | normal           | 7699.6, 7721.2, 7603.3, 7650   | 7442.7, 7548.6, 7703.8, 7733.9 |  7674.8 |  7626.2 |   -44.35 |   -48.6 |  -0.63% |
| probe-cold-EV-3000-release     | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-EV-3000-release     | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-EV-3000-release     | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-EV-3000-release     | jobs             | 6, 6, 6, 6                     | 6, 6, 6, 6                     |       6 |       6 |        0 |       0 |      0% |
| probe-cold-EV-3000-release     | valid            | 6, 6, 6, 6                     | 6, 6, 6, 6                     |       6 |       6 |        0 |       0 |      0% |
| probe-cold-EV-3000-release     | ipc              | 149.79, 154.66, 153.34, 153.31 | 100.24, 108.43, 106.15, 113.39 |  153.32 |  107.29 |   -46.71 |  -46.03 | -30.02% |
| probe-cold-EV-3000-release     | child            | 142.36, 147.25, 145.83, 145.85 | 92.94, 100.94, 98.79, 105.98   |  145.84 |   99.87 |   -46.67 |  -45.97 | -31.52% |
| probe-cold-EV-3000-release     | upload           | 0.3, 0.3, 0.3, 0.3             | 0.3, 0.6, 0.3, 0.3             |     0.3 |     0.3 |        0 |       0 |      0% |
| probe-cold-EV-3000-release     | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | first            | 750.7, 749, 749, 750.1         | 741.7, 725.8, 732.3, 747.4     |  749.55 |     737 |   -12.85 |  -12.55 |  -1.67% |
| probe-cold-WB-100-release      | ready            | 750.7, 749, 749, 750.1         | 741.7, 725.8, 732.3, 747.4     |  749.55 |     737 |   -12.85 |  -12.55 |  -1.67% |
| probe-cold-WB-100-release      | offer            | 721.3, 714.9, 718.8, 715.4     | 709.5, 693.4, 701.3, 717       |   717.1 |   705.4 |   -14.65 |   -11.7 |  -1.63% |
| probe-cold-WB-100-release      | dispatch         | 27.8, 26.6, 24.7, 24.3         | 25.6, 25.9, 26.6, 27.1         |   25.65 |   26.25 |      0.6 |     0.6 |   2.34% |
| probe-cold-WB-100-release      | sourceOnly       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | accepted         | 786.9, 775.4, 785.1, 784.8     | 776.7, 760.5, 767.3, 783.4     |  784.95 |     772 |   -12.55 |  -12.95 |  -1.65% |
| probe-cold-WB-100-release      | visible          | 1142.2, 1140.5, 1140.1, 1175.9 | 1086.7, 1077.7, 1083.3, 1106.7 | 1141.35 |    1085 |    -59.8 |  -56.35 |  -4.94% |
| probe-cold-WB-100-release      | delay            | 355.3, 365.1, 355, 391.1       | 310, 317.2, 316, 323.3         |   360.2 |   316.6 |    -46.6 |   -43.6 |  -12.1% |
| probe-cold-WB-100-release      | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-cold-WB-100-release      | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-WB-100-release      | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-cold-WB-100-release      | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-WB-100-release      | duration         | 101.1, 101.9, 100, 101.9       | 101.3, 101.8, 101.9, 101.6     |   101.5 |   101.7 |     0.05 |     0.2 |    0.2% |
| probe-cold-WB-100-release      | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | gap              | 100.6, 101.7, 99.5, 101.7      | 101.1, 101.7, 101.7, 101.5     |  101.15 |   101.6 |     0.25 |    0.45 |   0.44% |
| probe-cold-WB-100-release      | p50              | 274.8, 283.3, 275.1, 309.2     | 228.5, 235.4, 234.4, 241.6     |   279.2 |   234.9 |    -47.1 |   -44.3 | -15.87% |
| probe-cold-WB-100-release      | p95              | 274.8, 283.3, 275.1, 309.2     | 228.5, 235.4, 234.4, 241.6     |   279.2 |   234.9 |    -47.1 |   -44.3 | -15.87% |
| probe-cold-WB-100-release      | up               | 887.5, 877.1, 884.6, 886.5     | 877.8, 862.2, 869, 884.9       |  885.55 |   873.4 |    -12.3 |  -12.15 |  -1.37% |
| probe-cold-WB-100-release      | final            | 1142.2, 1140.5, 1140.1, 1175.9 | 1086.7, 1077.7, 1083.3, 1106.7 | 1141.35 |    1085 |    -59.8 |  -56.35 |  -4.94% |
| probe-cold-WB-100-release      | postRelease      | 254.7, 263.4, 255.5, 289.4     | 208.9, 215.5, 214.3, 221.8     |  259.45 |   214.9 |   -46.85 |  -44.55 | -17.17% |
| probe-cold-WB-100-release      | native           | 7730, 8367.8, 8149.5, 8310.9   | 7863.3, 7568.4, 7777.8, 7575.1 |  8230.2 | 7676.45 |  -553.75 | -553.75 |  -6.73% |
| probe-cold-WB-100-release      | refine           | 6842.5, 7490.7, 7264.9, 7424.4 | 6985.5, 6706.2, 6908.8, 6690.2 | 7344.65 |  6807.5 |  -545.15 | -537.15 |  -7.31% |
| probe-cold-WB-100-release      | replacement      | 1700.9, 1707.2, 1673.7, 1716.9 | 1641.7, 1626.1, 1648.7, 1671.9 | 1704.05 |  1645.2 |    -52.1 |  -58.85 |  -3.45% |
| probe-cold-WB-100-release      | normal           | 7763.1, 8372, 8156.4, 8317.4   | 7865.4, 7576, 7810.6, 7583     |  8236.9 |  7696.8 |   -540.1 |  -540.1 |  -6.56% |
| probe-cold-WB-100-release      | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-cold-WB-100-release      | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-WB-100-release      | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-WB-100-release      | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-cold-WB-100-release      | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-cold-WB-100-release      | ipc              | 165.36, 169.93, 165.12, 183.58 | 145.24, 148.83, 145.81, 149.65 |  167.65 |  147.32 |   -20.61 |  -20.33 | -12.13% |
| probe-cold-WB-100-release      | child            | 161.39, 166.08, 161.18, 179.78 | 141.44, 145.05, 141.96, 145.83 |  163.74 |   143.5 |   -20.49 |  -20.24 | -12.36% |
| probe-cold-WB-100-release      | upload           | 1.15, 1.15, 0.9, 0.75          | 1.1, 0.9, 0.9, 0.95            |    1.02 |    0.93 |    -0.03 |   -0.09 |  -8.82% |
| probe-cold-WB-100-release      | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | first            | 61.4, 64.1, 64, 60.7           | 63.4, 67, 64.3, 65.5           |    62.7 |    64.9 |     2.45 |     2.2 |   3.51% |
| probe-automatic-EV-100-release | ready            | 844.5, 824.9, 839.7, 827.4     | 838.3, 825.4, 841.1, 832.4     |  833.55 |  835.35 |     0.95 |     1.8 |   0.22% |
| probe-automatic-EV-100-release | dispatch         | 353, 353, 352, 351.7           | 350.6, 352.1, 350.6, 350.6     |   352.5 |   350.6 |    -1.25 |    -1.9 |  -0.54% |
| probe-automatic-EV-100-release | adopted          | 841.7, 822.1, 836.7, 823.7     | 834.8, 821.6, 834.2, 829.3     |   830.2 |  831.75 |     -1.5 |    1.55 |   0.19% |
| probe-automatic-EV-100-release | sourceOnly       | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-EV-100-release | accepted         | 870.9, 858.4, 875.8, 864.9     | 866.1, 853.9, 875.4, 859.2     |   867.9 |  862.65 |    -4.65 |   -5.25 |   -0.6% |
| probe-automatic-EV-100-release | visible          | 1220.8, 1205.7, 1230.9, 1227.5 | 1148.7, 1144.1, 1141.4, 1127.7 | 1224.15 | 1142.75 |    -80.8 |   -81.4 |  -6.65% |
| probe-automatic-EV-100-release | delay            | 349.9, 347.3, 355.1, 362.6     | 282.6, 290.2, 266, 268.5       |   352.5 |  275.55 |    -78.2 |  -76.95 | -21.83% |
| probe-automatic-EV-100-release | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-automatic-EV-100-release | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-EV-100-release | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-automatic-EV-100-release | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-EV-100-release | duration         | 101.7, 101.2, 100.3, 99        | 101.6, 100.7, 99.8, 100.1      |  100.75 |   100.4 |     -0.3 |   -0.35 |  -0.35% |
| probe-automatic-EV-100-release | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | gap              | 101.6, 101, 100.2, 98.8        | 101.4, 100.6, 99.7, 100        |   100.6 |   100.3 |     -0.3 |    -0.3 |   -0.3% |
| probe-automatic-EV-100-release | p50              | 265.9, 266.3, 275.2, 283.3     | 202.1, 210, 185.4, 186.7       |  270.75 |   194.4 |    -76.8 |  -76.35 |  -28.2% |
| probe-automatic-EV-100-release | p95              | 265.9, 266.3, 275.2, 283.3     | 202.1, 210, 185.4, 186.7       |  270.75 |   194.4 |    -76.8 |  -76.35 |  -28.2% |
| probe-automatic-EV-100-release | up               | 972.5, 959.4, 976, 963.7       | 967.5, 954.5, 975.1, 959.2     |   968.1 |  963.35 |     -4.7 |   -4.75 |  -0.49% |
| probe-automatic-EV-100-release | final            | 1220.8, 1205.7, 1230.9, 1227.5 | 1148.7, 1144.1, 1141.4, 1127.7 | 1224.15 | 1142.75 |    -80.8 |   -81.4 |  -6.65% |
| probe-automatic-EV-100-release | postRelease      | 248.3, 246.3, 254.9, 263.8     | 181.2, 189.6, 166.3, 168.5     |   251.6 |  174.85 |   -77.85 |  -76.75 |  -30.5% |
| probe-automatic-EV-100-release | native           | 8438.5, 8273.5, 8428.7, 8970.2 | 8165, 8028, 8188.4, 7683.7     |  8433.6 |  8096.5 |   -259.5 |  -337.1 |     -4% |
| probe-automatic-EV-100-release | refine           | 7466, 7314.1, 7452.7, 8006.5   | 7197.5, 7073.5, 7213.3, 6724.5 | 7459.35 |  7135.5 |  -254.55 | -323.85 |  -4.34% |
| probe-automatic-EV-100-release | replacement      | 2018.1, 2039.3, 2045.9, 2043.8 | 1938.8, 1967.2, 1964.3, 1924   | 2041.55 | 1951.55 |   -80.45 |     -90 |  -4.41% |
| probe-automatic-EV-100-release | normal           | 8472.9, 8298.8, 8438.9, 8977.1 | 8171.7, 8060.2, 8219.6, 7691   |  8455.9 | 8115.95 |   -269.9 | -339.95 |  -4.02% |
| probe-automatic-EV-100-release | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-EV-100-release | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-automatic-EV-100-release | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-EV-100-release | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-automatic-EV-100-release | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-EV-100-release | ipc              | 162.84, 160.53, 165.67, 170.23 | 131, 134.75, 121.86, 124.03    |  164.25 |  127.52 |   -37.83 |  -36.73 | -22.36% |
| probe-automatic-EV-100-release | child            | 158.81, 156.4, 161.62, 166.05  | 126.99, 130.69, 117.83, 119.91 |  160.22 |  123.45 |    -37.8 |  -36.77 | -22.95% |
| probe-automatic-EV-100-release | upload           | 1.25, 0.9, 1, 0.55             | 0.9, 0.85, 0.7, 0.8            |    0.95 |    0.82 |    -0.17 |   -0.13 | -13.68% |
| probe-automatic-EV-100-release | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | first            | 61.1, 59.8, 60.2, 63.7         | 60.1, 59.9, 60.5, 60.1         |   60.65 |    60.1 |    -0.45 |   -0.55 |  -0.91% |
| probe-automatic-WB-100-release | ready            | 846.3, 836.2, 828, 830.3       | 829, 826.7, 829.3, 834.8       |  833.25 |  829.15 |     -4.1 |    -4.1 |  -0.49% |
| probe-automatic-WB-100-release | dispatch         | 353.6, 350.7, 350.9, 349.9     | 349.1, 350.6, 348.9, 349.6     |   350.8 |  349.35 |    -1.15 |   -1.45 |  -0.41% |
| probe-automatic-WB-100-release | adopted          | 843.5, 830.1, 825.2, 826.8     | 824.8, 823.9, 823, 832         |  828.45 |  824.35 |     -4.2 |    -4.1 |  -0.49% |
| probe-automatic-WB-100-release | sourceOnly       | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-WB-100-release | accepted         | 881.3, 871, 863.8, 856.8       | 862.8, 854, 861.8, 863.8       |   867.4 |   862.3 |     -9.5 |    -5.1 |  -0.59% |
| probe-automatic-WB-100-release | visible          | 1219.6, 1210, 1203.9, 1230.4   | 1143.5, 1129.6, 1110.5, 1144.7 |  1214.8 | 1136.55 |   -83.05 |  -78.25 |  -6.44% |
| probe-automatic-WB-100-release | delay            | 338.3, 339, 340.1, 373.6       | 280.7, 275.6, 248.7, 280.9     |  339.55 |  278.15 |    -77.4 |   -61.4 | -18.08% |
| probe-automatic-WB-100-release | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-automatic-WB-100-release | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-WB-100-release | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-automatic-WB-100-release | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-WB-100-release | duration         | 98.9, 101.7, 101.5, 101.4      | 101.1, 100, 99.6, 101.3        |  101.45 |  100.55 |     -0.9 |    -0.9 |  -0.89% |
| probe-automatic-WB-100-release | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | gap              | 98.8, 101.6, 101.2, 101.2      | 100.9, 99.9, 99.4, 101.2       |   101.2 |   100.4 |    -0.85 |    -0.8 |  -0.79% |
| probe-automatic-WB-100-release | p50              | 256.1, 256.9, 258.1, 291.7     | 199.9, 194.3, 166.3, 201.4     |   257.5 |   197.1 |   -76.45 |   -60.4 | -23.46% |
| probe-automatic-WB-100-release | p95              | 256.1, 256.9, 258.1, 291.7     | 199.9, 194.3, 166.3, 201.4     |   257.5 |   197.1 |   -76.45 |   -60.4 | -23.46% |
| probe-automatic-WB-100-release | up               | 980.1, 972.6, 965, 958         | 963.7, 953.9, 961.2, 965       |   968.8 |  962.45 |    -10.1 |   -6.35 |  -0.66% |
| probe-automatic-WB-100-release | final            | 1219.6, 1210, 1203.9, 1230.4   | 1143.5, 1129.6, 1110.5, 1144.7 |  1214.8 | 1136.55 |   -83.05 |  -78.25 |  -6.44% |
| probe-automatic-WB-100-release | postRelease      | 239.5, 237.4, 238.9, 272.4     | 179.8, 175.7, 149.3, 179.7     |   239.2 |   177.7 |   -75.65 |   -61.5 | -25.71% |
| probe-automatic-WB-100-release | native           | 8355.9, 8276.3, 8394.9, 8613.5 | 8079.2, 7711.2, 7978, 7877.7   |  8375.4 | 7927.85 |     -491 | -447.55 |  -5.34% |
| probe-automatic-WB-100-release | refine           | 7375.8, 7303.7, 7429.9, 7655.5 | 7115.5, 6757.3, 7016.8, 6912.7 | 7402.85 | 6964.75 |  -479.75 |  -438.1 |  -5.92% |
| probe-automatic-WB-100-release | replacement      | 2051.3, 2034.9, 2017, 2080.3   | 1960.6, 1950.9, 1918.9, 1950.1 |  2043.1 |  1950.5 |    -94.4 |   -92.6 |  -4.53% |
| probe-automatic-WB-100-release | normal           | 8388.1, 8285.4, 8427.7, 8620.3 | 8084, 7716.5, 7985.4, 7884.9   |  8407.9 | 7935.15 |   -505.6 | -472.75 |  -5.62% |
| probe-automatic-WB-100-release | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-automatic-WB-100-release | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-automatic-WB-100-release | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-WB-100-release | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-automatic-WB-100-release | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-automatic-WB-100-release | ipc              | 157.95, 158.24, 157.96, 176.16 | 128.64, 126.02, 111.88, 127.31 |   158.1 |  126.66 |   -39.15 |  -31.44 | -19.89% |
| probe-automatic-WB-100-release | child            | 153.92, 154.09, 153.99, 172    | 124.75, 121.96, 107.83, 123.4  |  154.04 |  122.68 |   -39.14 |  -31.36 | -20.36% |
| probe-automatic-WB-100-release | upload           | 1.1, 1.25, 1, 0.6              | 1, 1.2, 1, 0.75                |    1.05 |       1 |    -0.03 |   -0.05 |  -4.76% |
| probe-automatic-WB-100-release | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | first            | 66.6, 68.4, 67.7, 59.9         | 59.6, 59.2, 66.2, 61           |   67.15 |    60.3 |    -4.25 |   -6.85 |  -10.2% |
| probe-disk-EV-100-release      | ready            | 1052.2, 1010, 1034.5, 1021.8   | 1009.5, 1010.1, 1009.1, 1003   | 1028.15 |  1009.3 |    -22.1 |  -18.85 |  -1.83% |
| probe-disk-EV-100-release      | dispatch         | 354.2, 354.8, 353.6, 350.6     | 352.4, 352.2, 351.6, 349       |   353.9 |   351.9 |     -1.9 |      -2 |  -0.57% |
| probe-disk-EV-100-release      | adopted          | 1047.8, 1006.6, 1031.7, 1019   | 1003.6, 1007.4, 1005.7, 1000.3 | 1025.35 | 1004.65 |   -22.35 |   -20.7 |  -2.02% |
| probe-disk-EV-100-release      | sourceOnly       | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-EV-100-release      | accepted         | 1087.1, 1038.4, 1062.9, 1053.9 | 1043.8, 1052.3, 1043.9, 1030.4 |  1058.4 | 1043.85 |   -21.25 |  -14.55 |  -1.37% |
| probe-disk-EV-100-release      | visible          | 1475, 1418.3, 1435.7, 1437.5   | 1317.6, 1344.7, 1348.5, 1338.4 |  1436.6 | 1341.55 |   -93.15 |  -95.05 |  -6.62% |
| probe-disk-EV-100-release      | delay            | 387.9, 379.9, 372.8, 383.6     | 273.8, 292.4, 304.6, 308       |  381.75 |   298.5 |   -81.55 |  -83.25 | -21.81% |
| probe-disk-EV-100-release      | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-disk-EV-100-release      | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-EV-100-release      | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-disk-EV-100-release      | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-EV-100-release      | duration         | 100, 99.9, 100.3, 100.4        | 101.2, 101, 100.5, 101.9       |  100.15 |   101.1 |     1.15 |    0.95 |   0.95% |
| probe-disk-EV-100-release      | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | gap              | 99.8, 99.6, 100.1, 100.3       | 101, 100.8, 100.3, 101.6       |   99.95 |   100.9 |      1.2 |    0.95 |   0.95% |
| probe-disk-EV-100-release      | p50              | 308, 298.3, 293.1, 301.3       | 189, 208.2, 222.7, 227.2       |   299.8 |  215.45 |    -82.1 |  -84.35 | -28.14% |
| probe-disk-EV-100-release      | p95              | 308, 298.3, 293.1, 301.3       | 189, 208.2, 222.7, 227.2       |   299.8 |  215.45 |    -82.1 |  -84.35 | -28.14% |
| probe-disk-EV-100-release      | up               | 1186.9, 1138, 1163, 1154.2     | 1144.8, 1153.1, 1144.2, 1132   |  1158.6 |  1144.5 |    -20.5 |   -14.1 |  -1.22% |
| probe-disk-EV-100-release      | final            | 1475, 1418.3, 1435.7, 1437.5   | 1317.6, 1344.7, 1348.5, 1338.4 |  1436.6 | 1341.55 |   -93.15 |  -95.05 |  -6.62% |
| probe-disk-EV-100-release      | postRelease      | 288.1, 280.3, 272.7, 283.3     | 172.8, 191.6, 204.3, 206.4     |   281.8 |  197.95 |    -82.8 |  -83.85 | -29.76% |
| probe-disk-EV-100-release      | native           | 8652.6, 8684.8, 8519.8, 9398.7 | 8466.3, 7953.5, 8286, 7934.6   |  8668.7 | 8119.75 |  -482.55 | -548.95 |  -6.33% |
| probe-disk-EV-100-release      | refine           | 7465.7, 7546.8, 7356.8, 8244.5 | 7321.5, 6800.4, 7141.8, 6802.6 | 7506.25 |  6972.2 |   -480.7 | -534.05 |  -7.11% |
| probe-disk-EV-100-release      | replacement      | 2299, 2260, 2251, 2319.3       | 2126.1, 2141.1, 2169.8, 2151.3 |  2279.5 |  2146.2 |  -143.45 |  -133.3 |  -5.85% |
| probe-disk-EV-100-release      | normal           | 8685.5, 8693.4, 8545.1, 9404   | 8492.9, 7963.2, 8315.4, 7944.1 | 8689.45 |  8139.3 |  -479.95 | -550.15 |  -6.33% |
| probe-disk-EV-100-release      | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-EV-100-release      | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-disk-EV-100-release      | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-EV-100-release      | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-disk-EV-100-release      | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-EV-100-release      | ipc              | 182.55, 178.26, 174.27, 179.75 | 124.76, 134.38, 140.65, 141.6  |     179 |  137.51 |   -41.02 |  -41.49 | -23.18% |
| probe-disk-EV-100-release      | child            | 178.17, 174.06, 170.13, 175.41 | 120.66, 130.02, 136.43, 137.72 |  174.74 |  133.23 |   -40.86 |  -41.51 | -23.76% |
| probe-disk-EV-100-release      | upload           | 1.55, 1.55, 1.65, 1.25         | 1.5, 1.55, 1.65, 1             |    1.55 |    1.52 |    -0.03 |   -0.03 |  -1.94% |
| probe-disk-EV-100-release      | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | first            | 60.3, 68.7, 61.7, 59.5         | 61.5, 61.7, 60.9, 61.4         |      61 |   61.45 |      0.2 |    0.45 |   0.74% |
| probe-disk-WB-100-release      | ready            | 1027.5, 1018.5, 1028.6, 1026.1 | 1011.3, 1020.3, 1019.3, 1022   |  1026.8 |  1019.8 |     -6.7 |      -7 |  -0.68% |
| probe-disk-WB-100-release      | dispatch         | 353.1, 352.9, 351.3, 348.7     | 353.4, 351.5, 351.8, 352.4     |   352.1 |   352.1 |      0.4 |       0 |      0% |
| probe-disk-WB-100-release      | adopted          | 1023.7, 1015.5, 1023.8, 1021.5 | 1005.7, 1013.8, 1014.1, 1013   |  1022.6 |  1013.4 |     -9.1 |    -9.2 |   -0.9% |
| probe-disk-WB-100-release      | sourceOnly       | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-WB-100-release      | accepted         | 1056.3, 1047, 1064.3, 1054.1   | 1037.9, 1057.3, 1048.3, 1054.3 |  1055.2 |  1051.3 |     -7.9 |    -3.9 |  -0.37% |
| probe-disk-WB-100-release      | visible          | 1427.5, 1412.9, 1428.1, 1437.5 | 1336.7, 1345.3, 1346, 1344.7   |  1427.8 |    1345 |   -86.45 |   -82.8 |   -5.8% |
| probe-disk-WB-100-release      | delay            | 371.2, 365.9, 363.8, 383.4     | 298.8, 288, 297.7, 290.4       |  368.55 |  294.05 |   -75.15 |   -74.5 | -20.21% |
| probe-disk-WB-100-release      | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-disk-WB-100-release      | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-WB-100-release      | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-disk-WB-100-release      | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-WB-100-release      | duration         | 102.2, 101.5, 100.5, 100.7     | 102.2, 99.8, 101.2, 102        |   101.1 |   101.6 |     0.35 |     0.5 |   0.49% |
| probe-disk-WB-100-release      | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | gap              | 102, 101.3, 100.4, 100.5       | 101.9, 99.6, 101, 101.8        |   100.9 |   101.4 |     0.25 |     0.5 |    0.5% |
| probe-disk-WB-100-release      | p50              | 291.3, 284.8, 281, 300.1       | 216.4, 208.6, 217.1, 208       |  288.05 |   212.5 |   -75.55 |  -75.55 | -26.23% |
| probe-disk-WB-100-release      | p95              | 291.3, 284.8, 281, 300.1       | 216.4, 208.6, 217.1, 208       |  288.05 |   212.5 |   -75.55 |  -75.55 | -26.23% |
| probe-disk-WB-100-release      | up               | 1158.3, 1148.3, 1164.7, 1154.6 | 1139.8, 1156.9, 1149.3, 1156.1 | 1156.45 |  1152.7 |    -6.95 |   -3.75 |  -0.32% |
| probe-disk-WB-100-release      | final            | 1427.5, 1412.9, 1428.1, 1437.5 | 1336.7, 1345.3, 1346, 1344.7   |  1427.8 |    1345 |   -86.45 |   -82.8 |   -5.8% |
| probe-disk-WB-100-release      | postRelease      | 269.2, 264.6, 263.4, 282.9     | 196.9, 188.4, 196.7, 188.6     |   266.9 |  192.65 |   -74.25 |  -74.25 | -27.82% |
| probe-disk-WB-100-release      | native           | 8671, 8506.6, 8803.5, 8725.3   | 7789.9, 7976.5, 8065.1, 7857   | 8698.15 | 7916.75 |  -803.35 |  -781.4 |  -8.98% |
| probe-disk-WB-100-release      | refine           | 7512.7, 7358.3, 7638.8, 7570.7 | 6650.1, 6819.6, 6915.8, 6700.9 |  7541.7 | 6760.25 |   -792.8 | -781.45 | -10.36% |
| probe-disk-WB-100-release      | replacement      | 2244.6, 2233.8, 2260, 2278.4   | 2153, 2169, 2150.8, 2161.5     |  2252.3 | 2157.25 |   -100.4 |  -95.05 |  -4.22% |
| probe-disk-WB-100-release      | normal           | 8705, 8513.4, 8812, 8755.6     | 7822.5, 7986.4, 8071.5, 7889.9 |  8730.3 | 7938.15 |   -803.1 | -792.15 |  -9.07% |
| probe-disk-WB-100-release      | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-disk-WB-100-release      | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-disk-WB-100-release      | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-WB-100-release      | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-disk-WB-100-release      | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-disk-WB-100-release      | ipc              | 172.95, 171.05, 168.24, 179.28 | 137.42, 131.93, 137.33, 132.66 |     172 |     135 |   -37.33 |     -37 | -21.51% |
| probe-disk-WB-100-release      | child            | 168.78, 166.84, 164.12, 175.08 | 133.22, 127.81, 133.28, 128.45 |  167.81 |  130.83 |    -37.3 |  -36.98 | -22.04% |
| probe-disk-WB-100-release      | upload           | 1.5, 1.15, 1.6, 1.15           | 1.55, 1.55, 1.65, 1.8          |    1.32 |     1.6 |     0.23 |    0.28 |  21.21% |
| probe-disk-WB-100-release      | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | first            | 37.3, 36.1, 43.7, 37.9         | 37.5, 37.9, 37.7, 46.7         |    37.6 |    37.8 |        1 |     0.2 |   0.53% |
| probe-gpu-EV-100-release       | ready            | 1063.6, 1062.8, 1078.6, 1087.9 | 679.4, 713.9, 674.3, 688.1     |  1071.1 |  683.75 |     -392 | -387.35 | -36.16% |
| probe-gpu-EV-100-release       | dispatch         | 24.2, 22.1, 28.2, 25.1         | 22.6, 22.4, 23, 31.1           |   24.65 |    22.8 |    -0.65 |   -1.85 |  -7.51% |
| probe-gpu-EV-100-release       | adopted          | 1059.7, 1055.6, 1076.2, 1079.9 | 671.6, 711.5, 671.8, 683.4     | 1067.95 |   677.6 |   -392.3 | -390.35 | -36.55% |
| probe-gpu-EV-100-release       | sourceOnly       | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-EV-100-release       | accepted         | 1097.8, 1097.1, 1120, 1113.8   | 715.8, 740.4, 706.7, 714.3     |  1105.8 |  715.05 |  -390.75 | -390.75 | -35.34% |
| probe-gpu-EV-100-release       | visible          | 1412.9, 1412.7, 1437.2, 1431.2 | 988.5, 1016.9, 971.3, 982.9    | 1422.05 |   985.7 |  -436.35 | -436.35 | -30.68% |
| probe-gpu-EV-100-release       | delay            | 315.1, 315.6, 317.2, 317.4     | 272.7, 276.5, 264.6, 268.6     |   316.4 |  270.65 |    -45.6 |  -45.75 | -14.46% |
| probe-gpu-EV-100-release       | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-gpu-EV-100-release       | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-EV-100-release       | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-gpu-EV-100-release       | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-EV-100-release       | duration         | 100.8, 101.9, 101.5, 101.9     | 101.6, 100.3, 101.9, 100       |   101.7 |  100.95 |     -0.6 |   -0.75 |  -0.74% |
| probe-gpu-EV-100-release       | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | gap              | 100.7, 101.9, 101.4, 101.9     | 101.5, 100.2, 101.9, 99.9      |  101.65 |  100.85 |     -0.6 |    -0.8 |  -0.79% |
| probe-gpu-EV-100-release       | p50              | 235.7, 235.7, 233.7, 233.5     | 194.2, 196.7, 189.6, 185.8     |   234.7 |   191.9 |    -42.8 |   -42.8 | -18.24% |
| probe-gpu-EV-100-release       | p95              | 235.7, 235.7, 233.7, 233.5     | 194.2, 196.7, 189.6, 185.8     |   234.7 |   191.9 |    -42.8 |   -42.8 | -18.24% |
| probe-gpu-EV-100-release       | up               | 1198.5, 1199, 1221.4, 1215.7   | 817.3, 840.6, 808.6, 814.2     | 1207.35 |  815.75 |  -391.35 |  -391.6 | -32.43% |
| probe-gpu-EV-100-release       | final            | 1412.9, 1412.7, 1437.2, 1431.2 | 988.5, 1016.9, 971.3, 982.9    | 1422.05 |   985.7 |  -436.35 | -436.35 | -30.68% |
| probe-gpu-EV-100-release       | postRelease      | 214.4, 213.7, 215.8, 215.5     | 171.2, 176.3, 162.7, 168.7     |  214.95 |  169.95 |      -45 |     -45 | -20.94% |
| probe-gpu-EV-100-release       | native           | 4837.9, 4923.7, 4829.2, 5005.9 | 4538.3, 4504.9, 4888.6, 4413.7 |  4880.8 |  4521.6 |   -359.2 |  -359.2 |  -7.36% |
| probe-gpu-EV-100-release       | refine           | 3639.4, 3724.7, 3607.8, 3790.2 | 3721, 3664.3, 4080, 3599.5     | 3682.05 | 3692.65 |     10.6 |    10.6 |   0.29% |
| probe-gpu-EV-100-release       | replacement      | 1878.2, 1859.5, 1892.1, 1895.4 | 1444.7, 1453, 1427.8, 1445.2   | 1885.15 | 1444.95 |  -441.85 |  -440.2 | -23.35% |
| probe-gpu-EV-100-release       | normal           | 4843.8, 4962.6, 4860.8, 5013.2 | 4544.3, 4512.8, 4919.1, 4420.8 |  4911.7 | 4528.55 |  -374.65 | -383.15 |   -7.8% |
| probe-gpu-EV-100-release       | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-EV-100-release       | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-gpu-EV-100-release       | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-EV-100-release       | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-gpu-EV-100-release       | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-EV-100-release       | ipc              | 146.89, 145.33, 146.19, 146.18 | 125.27, 128.1, 119.86, 123.14  |  146.19 |   124.2 |   -22.33 |  -21.99 | -15.04% |
| probe-gpu-EV-100-release       | child            | 142.76, 141.57, 142.24, 141.98 | 121.32, 123.9, 115.82, 119.02  |  142.11 |  120.17 |    -22.2 |  -21.94 | -15.44% |
| probe-gpu-EV-100-release       | upload           | 0.85, 1, 1.1, 1                | 1.1, 1, 2.1, 1.1               |       1 |     1.1 |     0.17 |     0.1 |     10% |
| probe-gpu-EV-100-release       | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | first            | 37.2, 43.2, 40, 36             | 36.6, 36.7, 37.4, 36.3         |    38.6 |   36.65 |     -1.6 |   -1.95 |  -5.05% |
| probe-gpu-WB-100-release       | ready            | 1070.8, 1037.1, 1046.4, 1019.5 | 688.4, 696.7, 706.2, 780.3     | 1041.75 |  701.45 |   -340.3 |  -340.3 | -32.67% |
| probe-gpu-WB-100-release       | dispatch         | 23.5, 27.2, 26.7, 26.4         | 22.4, 22.2, 25.2, 22.7         |   26.55 |   22.55 |     -2.6 |      -4 | -15.07% |
| probe-gpu-WB-100-release       | adopted          | 1067.4, 1033.5, 1039.4, 1012.2 | 685.9, 690.1, 697.6, 777.6     | 1036.45 |  693.85 |   -342.6 |  -342.6 | -33.06% |
| probe-gpu-WB-100-release       | sourceOnly       | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-WB-100-release       | accepted         | 1104.9, 1070.6, 1074, 1054.1   | 721.4, 729.7, 739.8, 813.3     |  1072.3 |  734.75 |  -337.55 | -337.55 | -31.48% |
| probe-gpu-WB-100-release       | visible          | 1420.5, 1384.8, 1383.2, 1363.3 | 986.9, 994.8, 1005.7, 1077.9   |    1384 | 1000.25 |  -383.75 | -383.75 | -27.73% |
| probe-gpu-WB-100-release       | delay            | 315.6, 314.2, 309.2, 309.2     | 265.5, 265.1, 265.9, 264.6     |   311.7 |   265.3 |   -46.85 |   -46.4 | -14.89% |
| probe-gpu-WB-100-release       | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-gpu-WB-100-release       | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-WB-100-release       | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-gpu-WB-100-release       | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-WB-100-release       | duration         | 100.2, 101.2, 101.6, 102.2     | 99.6, 100.2, 101.4, 99.5       |   101.4 |    99.9 |     -0.8 |    -1.5 |  -1.48% |
| probe-gpu-WB-100-release       | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | gap              | 100.1, 101.2, 101.5, 102       | 99.5, 100, 101.3, 99.3         |  101.35 |   99.75 |     -0.9 |    -1.6 |  -1.58% |
| probe-gpu-WB-100-release       | p50              | 234.9, 232.9, 227.8, 225.3     | 183.1, 183.1, 186.5, 182.9     |  230.35 |   183.1 |    -46.1 |  -47.25 | -20.51% |
| probe-gpu-WB-100-release       | p95              | 234.9, 232.9, 227.8, 225.3     | 183.1, 183.1, 186.5, 182.9     |  230.35 |   183.1 |    -46.1 |  -47.25 | -20.51% |
| probe-gpu-WB-100-release       | up               | 1205, 1171.8, 1175.5, 1156.1   | 820.9, 829.7, 841.1, 912.6     | 1173.65 |   835.4 |  -338.25 | -338.25 | -28.82% |
| probe-gpu-WB-100-release       | final            | 1420.5, 1384.8, 1383.2, 1363.3 | 986.9, 994.8, 1005.7, 1077.9   |    1384 | 1000.25 |  -383.75 | -383.75 | -27.73% |
| probe-gpu-WB-100-release       | postRelease      | 215.5, 213, 207.7, 207.2       | 166, 165.1, 164.6, 165.3       |  210.35 |   165.2 |    -45.5 |  -45.15 | -21.46% |
| probe-gpu-WB-100-release       | native           | 4688, 4936.1, 4684.4, 4918.6   | 4662.6, 4320.4, 4612.1, 4621.5 |  4803.3 |  4616.8 |   -184.7 |  -186.5 |  -3.88% |
| probe-gpu-WB-100-release       | refine           | 3483, 3764.3, 3508.9, 3762.5   | 3841.7, 3490.7, 3771, 3708.9   |  3635.7 | 3739.95 |   104.25 |  104.25 |   2.87% |
| probe-gpu-WB-100-release       | replacement      | 1862.2, 1826.6, 1838.1, 1826.3 | 1445.4, 1451.7, 1437.5, 1526.4 | 1832.35 | 1448.55 |  -387.75 |  -383.8 | -20.95% |
| probe-gpu-WB-100-release       | normal           | 4695.4, 4943.4, 4716.7, 4927.6 | 4671, 4328.9, 4620.6, 4626.5   | 4822.15 | 4623.55 |   -198.6 |  -198.6 |  -4.12% |
| probe-gpu-WB-100-release       | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-gpu-WB-100-release       | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-gpu-WB-100-release       | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-WB-100-release       | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-gpu-WB-100-release       | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-gpu-WB-100-release       | ipc              | 146.55, 145.29, 143.49, 143.44 | 120.32, 120.17, 120.69, 120.16 |  144.39 |  120.25 |    -24.2 |  -24.14 | -16.72% |
| probe-gpu-WB-100-release       | child            | 142.55, 141.29, 139.42, 139.37 | 116.2, 116.14, 116.58, 115.92  |  140.35 |  116.17 |    -24.3 |  -24.18 | -17.23% |
| probe-gpu-WB-100-release       | upload           | 1.1, 1.05, 1.05, 0.95          | 1.2, 1, 1.1, 1.1               |    1.05 |     1.1 |     0.08 |    0.05 |   4.76% |
| probe-gpu-WB-100-release       | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | first            | 739.7, 730, 740.8, 742.8       | 738.4, 748.5, 742, 741.9       |  740.25 |  741.95 |     0.15 |     1.7 |   0.23% |
| probe-late-EV-100-release      | ready            | 739.7, 730, 740.8, 742.8       | 738.4, 748.5, 742, 741.9       |  740.25 |  741.95 |     0.15 |     1.7 |   0.23% |
| probe-late-EV-100-release      | offer            | 703, 696.4, 709.3, 706.7       | 706.4, 716.1, 709.5, 708.2     |  704.85 |  708.85 |     2.45 |       4 |   0.57% |
| probe-late-EV-100-release      | dispatch         | 141.5, 140.8, 140.3, 139.6     | 140.2, 140.3, 138.1, 141.7     |  140.55 |  140.25 |     -0.9 |    -0.3 |  -0.21% |
| probe-late-EV-100-release      | sourceOnly       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | accepted         | 774.5, 758.1, 774.2, 777.8     | 774, 782.9, 768.8, 768.3       |  774.35 |   771.4 |    -2.95 |   -2.95 |  -0.38% |
| probe-late-EV-100-release      | visible          | 1074, 1067.8, 1075.4, 1086.9   | 1014.7, 1006.3, 1011.2, 1000   |  1074.7 | 1008.75 |   -62.85 |  -65.95 |  -6.14% |
| probe-late-EV-100-release      | delay            | 299.5, 309.7, 301.2, 309.1     | 240.7, 223.4, 242.4, 231.7     |  305.15 |   236.2 |    -68.1 |  -68.95 |  -22.6% |
| probe-late-EV-100-release      | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-late-EV-100-release      | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-late-EV-100-release      | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-late-EV-100-release      | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-late-EV-100-release      | duration         | 101.7, 100.1, 101, 101.3       | 101.4, 101.4, 100.8, 101.3     |  101.15 |  101.35 |     -0.1 |     0.2 |    0.2% |
| probe-late-EV-100-release      | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | gap              | 101.6, 100, 100.9, 101.1       | 101.2, 101.2, 100.6, 101.2     |     101 |   101.2 |     -0.1 |     0.2 |    0.2% |
| probe-late-EV-100-release      | p50              | 215.4, 227.5, 217.8, 226       | 158.9, 140.6, 158, 149.6       |   221.9 |   153.8 |    -68.1 |   -68.1 | -30.69% |
| probe-late-EV-100-release      | p95              | 215.4, 227.5, 217.8, 226       | 158.9, 140.6, 158, 149.6       |   221.9 |   153.8 |    -68.1 |   -68.1 | -30.69% |
| probe-late-EV-100-release      | up               | 876.1, 858.1, 875.1, 878.9     | 875.2, 884.1, 869.4, 869.5     |   875.6 |  872.35 |     -3.3 |   -3.25 |  -0.37% |
| probe-late-EV-100-release      | final            | 1074, 1067.8, 1075.4, 1086.9   | 1014.7, 1006.3, 1011.2, 1000   |  1074.7 | 1008.75 |   -62.85 |  -65.95 |  -6.14% |
| probe-late-EV-100-release      | postRelease      | 197.9, 209.7, 200.3, 208       | 139.5, 122.2, 141.8, 130.5     |  204.15 |     135 |      -68 |  -69.15 | -33.87% |
| probe-late-EV-100-release      | native           | 8292.8, 8276.6, 8268.2, 8302.3 | 7748.9, 7976.9, 7953.7, 7747.9 |  8284.7 |  7851.3 |   -429.2 |  -433.4 |  -5.23% |
| probe-late-EV-100-release      | refine           | 7416.7, 7418.5, 7393.1, 7423.4 | 6873.7, 7092.8, 7084.3, 6878.4 |  7417.6 | 6981.35 |  -434.35 | -436.25 |  -5.88% |
| probe-late-EV-100-release      | replacement      | 1897.8, 1881.7, 1897.9, 1916.2 | 1830.5, 1822.6, 1851.9, 1799.7 | 1897.85 | 1826.55 |    -63.2 |   -71.3 |  -3.76% |
| probe-late-EV-100-release      | normal           | 8331.2, 8306.6, 8278.2, 8308.7 | 7755.7, 8000, 7982.9, 7771.4   | 8307.65 | 7877.15 |  -421.95 |  -430.5 |  -5.18% |
| probe-late-EV-100-release      | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-EV-100-release      | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-late-EV-100-release      | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-late-EV-100-release      | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-late-EV-100-release      | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-late-EV-100-release      | ipc              | 139.77, 145.42, 140.59, 143.15 | 109.21, 99.15, 108.78, 102.88  |  141.87 |  105.83 |   -36.04 |  -36.04 |  -25.4% |
| probe-late-EV-100-release      | child            | 135.64, 141.35, 136.52, 138.95 | 105.13, 95.07, 104.56, 99.12   |  137.74 |  101.84 |   -35.89 |   -35.9 | -26.06% |
| probe-late-EV-100-release      | upload           | 0.8, 0.6, 0.95, 1.1            | 1.3, 0.85, 1.35, 1.15          |    0.88 |    1.23 |     0.33 |    0.35 |  39.77% |
| probe-late-EV-100-release      | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | first            | 736.9, 728.3, 745.6, 745.1     | 725.1, 727.5, 762.9, 736.4     |     741 |  731.95 |    -4.75 |   -9.05 |  -1.22% |
| probe-late-WB-100-release      | ready            | 736.9, 728.3, 745.6, 745.1     | 725.1, 727.5, 762.9, 736.4     |     741 |  731.95 |    -4.75 |   -9.05 |  -1.22% |
| probe-late-WB-100-release      | offer            | 705.4, 698.8, 708.5, 715       | 691, 697.6, 728.4, 703.4       |  706.95 |   700.5 |     -6.4 |   -6.45 |  -0.91% |
| probe-late-WB-100-release      | dispatch         | 137.6, 138.3, 139.3, 138       | 140.5, 137.7, 138.1, 138.4     |  138.15 |  138.25 |     -0.1 |     0.1 |   0.07% |
| probe-late-WB-100-release      | sourceOnly       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | accepted         | 771.7, 763.3, 780.5, 780.4     | 753.2, 762.8, 797.5, 771.3     |  776.05 |  767.05 |     -4.8 |      -9 |  -1.16% |
| probe-late-WB-100-release      | visible          | 1078.4, 1078.5, 1099.1, 1070.5 | 987.5, 1010.8, 1021.9, 994.8   | 1078.45 |  1002.8 |   -76.45 |  -75.65 |  -7.01% |
| probe-late-WB-100-release      | delay            | 306.7, 315.2, 318.6, 290.1     | 234.3, 248, 224.4, 223.5       |  310.95 |  229.35 |    -69.8 |   -81.6 | -26.24% |
| probe-late-WB-100-release      | refused          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | events           | 4, 4, 4, 4                     | 4, 4, 4, 4                     |       4 |       4 |        0 |       0 |      0% |
| probe-late-WB-100-release      | matched          | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-late-WB-100-release      | unmatched        | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |       0 |      0% |
| probe-late-WB-100-release      | live             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | drain            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-late-WB-100-release      | duration         | 99.9, 101.4, 99.2, 101.5       | 101.3, 99.9, 100.5, 98.7       |  100.65 |   100.2 |     -0.1 |   -0.45 |  -0.45% |
| probe-late-WB-100-release      | rate             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | gap              | 99.7, 101.3, 99.1, 101.4       | 101.1, 99.8, 100.4, 98.6       |   100.5 |   100.1 |     -0.1 |    -0.4 |   -0.4% |
| probe-late-WB-100-release      | p50              | 224.8, 231.4, 236.9, 208       | 150.4, 165.5, 141.5, 141.9     |   228.1 |  146.15 |   -70.25 |  -81.95 | -35.93% |
| probe-late-WB-100-release      | p95              | 224.8, 231.4, 236.9, 208       | 150.4, 165.5, 141.5, 141.9     |   228.1 |  146.15 |   -70.25 |  -81.95 | -35.93% |
| probe-late-WB-100-release      | up               | 871.4, 864.6, 879.6, 881.8     | 854.3, 862.6, 897.9, 869.9     |   875.5 |  866.25 |    -6.95 |   -9.25 |  -1.06% |
| probe-late-WB-100-release      | final            | 1078.4, 1078.5, 1099.1, 1070.5 | 987.5, 1010.8, 1021.9, 994.8   | 1078.45 |  1002.8 |   -76.45 |  -75.65 |  -7.01% |
| probe-late-WB-100-release      | postRelease      | 207, 213.9, 219.5, 188.7       | 133.2, 148.2, 124, 124.9       |  210.45 |  129.05 |   -69.75 |   -81.4 | -38.68% |
| probe-late-WB-100-release      | native           | 8132.3, 8472.3, 8188.2, 8245.2 | 7807.4, 7738.8, 7955.9, 7507.3 |  8216.7 |  7773.1 |   -529.2 |  -443.6 |   -5.4% |
| probe-late-WB-100-release      | refine           | 7260.9, 7607.7, 7308.6, 7363.4 | 6953.1, 6876.2, 7058, 6637.4   |    7336 | 6914.65 |   -516.9 | -421.35 |  -5.74% |
| probe-late-WB-100-release      | replacement      | 1912, 1903.1, 1944.1, 1920.6   | 1792, 1826.4, 1829.3, 1803     |  1916.3 |  1814.7 |   -116.2 |  -101.6 |   -5.3% |
| probe-late-WB-100-release      | normal           | 8160.7, 8506.1, 8194.1, 8273.1 | 7837, 7742.6, 7987.7, 7535.9   |  8233.6 |  7789.8 |  -530.45 |  -443.8 |  -5.39% |
| probe-late-WB-100-release      | missingDraft     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | wrongBeforeFirst | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | blankMs          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | maxBlankMs       | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | stale            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | rollback         | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | blank            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |
| probe-late-WB-100-release      | requests         | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-late-WB-100-release      | writes           | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-late-WB-100-release      | jobs             | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |       0 |      0% |
| probe-late-WB-100-release      | valid            | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |       0 |      0% |
| probe-late-WB-100-release      | ipc              | 141.52, 145.98, 148.5, 133.85  | 107.19, 111.7, 98.37, 99.87    |  143.75 |  103.53 |    -34.3 |  -40.22 | -27.98% |
| probe-late-WB-100-release      | child            | 137.41, 141.88, 144.43, 129.7  | 103.16, 107.76, 94.25, 95.84   |  139.64 |    99.5 |   -34.19 |  -40.14 | -28.75% |
| probe-late-WB-100-release      | upload           | 0.65, 1.05, 1.4, 0.8           | 0.9, 1.1, 1.35, 1              |    0.93 |    1.05 |     0.13 |    0.12 |   12.9% |
| probe-late-WB-100-release      | disk             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |       0 |       — |

</details>

<details>
<summary>Interrupting preview generation</summary>

Worker times are relative to the main-process foreground request. A negative value can mean that UI activity had already interrupted generation. `active` means the previous saved job was still active at the request. `reused` compares child identity. The selection clock starts on click.

| Case               | Metric      | B runs                                 | A runs                                 |        B |        A | Paired Δ |      Δ |     Δ % |
| ------------------ | ----------- | -------------------------------------- | -------------------------------------- | -------: | -------: | -------: | -----: | ------: |
| probe-offset-600   | first       | 632.9, 592.8, 630.2, 605.4             | 623.6, 601.4, 600.5, 608.3             |    617.8 |   604.85 |     -3.2 | -12.95 |   -2.1% |
| probe-offset-600   | native      | 5129.6, 5655.8, 4996.9, 5238.6         | 5105, 4904.9, 4913.1, 4904.1           |   5184.1 |     4909 |  -209.15 | -275.1 |  -5.31% |
| probe-offset-600   | active      | 0, 0, 0, 0                             | 0, 0, 0, 0                             |        0 |        0 |        0 |      0 |       — |
| probe-offset-600   | full        | 8.78, 8.52, 7.62, 11.34                | 7.74, 6.83, 7.65, 8.47                 |     8.65 |      7.7 |    -1.36 |  -0.95 | -10.98% |
| probe-offset-600   | workerFirst | 546.76, 515.5, 554.49, 532.9           | 542.72, 527.64, 516.21, 523.12         |   539.83 |   525.38 |    -6.91 | -14.45 |  -2.68% |
| probe-offset-1100  | first       | 689.1, 679, 681.5, 695.5               | 672.6, 664.9, 680.1, 666.4             |    685.3 |    669.5 |    -15.3 |  -15.8 |  -2.31% |
| probe-offset-1100  | native      | 4966.9, 5846.1, 5101.7, 5369.9         | 4934.2, 4930.8, 5057.2, 4898.9         |   5235.8 |   4932.5 |  -257.75 | -303.3 |  -5.79% |
| probe-offset-1100  | active      | 1, 1, 1, 1                             | 1, 1, 1, 1                             |        1 |        1 |        0 |      0 |      0% |
| probe-offset-1100  | cancel      | -20, -17.98, -19.04, -17.64            | -18.17, -19.02, -15.87, -18.63         |   -18.51 |    -18.4 |     0.42 |   0.11 |  -0.59% |
| probe-offset-1100  | drain       | 86.12, 85.56, 89.83, 75.26             | 91.16, 90.23, 90.56, 85.42             |    85.84 |     90.4 |     4.86 |   4.56 |   5.31% |
| probe-offset-1100  | full        | 91.12, 90.86, 94.48, 80.03             | 95.51, 94.99, 95.44, 90                |    90.99 |    95.22 |     4.26 |   4.23 |   4.65% |
| probe-offset-1100  | reused      | 1, 1, 1, 1                             | 1, 1, 1, 1                             |        1 |        1 |        0 |      0 |      0% |
| probe-offset-1100  | workerFirst | 613.34, 605.69, 613.89, 620.64         | 603.37, 595.58, 608.71, 599.54         |   613.62 |   601.45 |   -10.04 | -12.17 |  -1.98% |
| probe-offset-1100  | ack         | 86.12, 85.56, 89.83, 75.26             | 91.16, 90.23, 90.56, 85.42             |    85.84 |     90.4 |     4.86 |   4.56 |   5.31% |
| probe-offset-1100  | savedStart  | -120.34, -120.71, -121.08, -124.56     | -119.5, -122.07, -117.86, -121.09      |  -120.89 |   -120.3 |     2.03 |   0.59 |  -0.49% |
| probe-offset-12000 | first       | 74.6, 76.4, 72.2, 65.8                 | 69.6, 71.1, 71.5, 78.3                 |     73.4 |     71.3 |    -2.85 |   -2.1 |  -2.86% |
| probe-offset-12000 | native      | 5241.6, 6051.9, 5491.6, 6174.9         | 5613.8, 5101, 5554.1, 5037.1           |  5771.75 |  5327.55 |   -444.2 | -444.2 |   -7.7% |
| probe-offset-12000 | active      | 0, 0, 0, 0                             | 0, 0, 0, 0                             |        0 |        0 |        0 |      0 |       — |
| probe-offset-12000 | full        | 14.28, 17.87, 19.84, 18.63             | 18.19, 16.39, 18.81, 14.52             |    18.25 |    17.29 |    -1.25 |  -0.96 |  -5.26% |
| probe-offset-12000 | reused      | 1, 1, 1, 1                             | 1, 1, 1, 1                             |        1 |        1 |        0 |      0 |      0% |
| probe-offset-12000 | workerFirst | 374.77, 400.8, 382.89, 387.37          | 376.91, 379.85, 384.05, 378.52         |   385.13 |   379.19 |    -3.84 |  -5.94 |  -1.54% |
| probe-offset-12000 | savedStart  | -9490.56, -9407.08, -9512.41, -9501.33 | -9357.12, -9517.06, -9526.25, -9539.42 | -9495.94 | -9521.65 |   -25.97 | -25.71 |   0.27% |

</details>

<details>
<summary>Two cold eight-mask recipes</summary>

`range` is the separate generic enabled-range observation. `overhead` is the difference to the corresponding no-Fit control. `afterIpc` includes scheduling, upload and presentation after the reply. Draw counters can refer to a later cached draw. RAM and GPU are managed logical MiB, not physical VRAM. `mae` is mean absolute RGB byte error versus native in a center capture.

| Case           | Metric                            | B runs                             | A runs                             |       B |       A | Paired Δ |       Δ |     Δ % |
| -------------- | --------------------------------- | ---------------------------------- | ---------------------------------- | ------: | ------: | -------: | ------: | ------: |
| cold-fit       | first                             | 773.2, 766.9, 779.2, 783.9         | 776.2, 804.7, 777.5, 806.6         |   776.2 |   791.1 |    12.85 |    14.9 |   1.92% |
| cold-fit       | native                            | 7733.4, 7777.8, 8242.3, 7756.8     | 7215.4, 8292.1, 7253.3, 7278.9     |  7767.3 |  7266.1 |  -497.95 |  -501.2 |  -6.45% |
| cold-fit       | noFit                             | 7086.7, 6859.6, 6745.2, 6569.3     | 6383.6, 6453.8, 6175.3, 6505.3     |  6802.4 |  6418.7 |  -487.85 |  -383.7 |  -5.64% |
| cold-fit       | range                             | 7365.5, 7374.1, 7774.5, 7519.6     | 6798.2, 7794.7, 7198.9, 7205.2     | 7446.85 | 7202.05 |  -440.85 |  -244.8 |  -3.29% |
| cold-fit       | overhead                          | 646.7, 918.2, 1497.1, 1187.5       | 831.8, 1838.3, 1078, 773.6         | 1052.85 |   954.9 |   -114.4 |  -97.95 |   -9.3% |
| cold-fit       | mae                               | 1.25, 1.25, 1.25, 1.25             | 1.25, 1.25, 1.25, 1.25             |    1.25 |    1.25 |        0 |       0 |      0% |
| cold-fit       | afterIpc                          | 1568.6, 1612.08, 1658.24, 1484.53  | 1674.36, 1740.07, 1277.43, 1297.56 | 1590.34 | 1485.96 |    -40.6 | -104.38 |  -6.56% |
| cold-fit       | full                              | 907.17, 888.56, 953.98, 898.81     | 893.53, 945.37, 909.27, 918.12     |  902.99 |  913.69 |     2.83 |    10.7 |   1.18% |
| cold-fit       | detail-preview                    | 1780.45, 1780.58, 1763.12, 1861.79 | 1428.54, 1411.12, 1420.85, 1349.78 | 1780.51 | 1415.98 |  -360.69 | -364.53 | -20.47% |
| cold-fit       | crop-preview                      | 1123.84, 1118.48, 1224.05, 1229.73 | 914.75, 1303.73, 1108.93, 1359.39  | 1173.94 | 1206.33 |     7.27 |   32.39 |   2.76% |
| cold-fit       | mask-stack-working                | 2071.49, 2099.12, 2365.62, 1996.94 | 2024.1, 2614.89, 2255.29, 2073.18  |  2085.3 | 2164.23 |    14.42 |   78.93 |   3.79% |
| cold-fit       | workerDecoderOpenMs               | 15.65, 15.07, 16.39, 15.33         | 15.26, 15.63, 15.67, 15.79         |   15.49 |   15.65 |     0.04 |    0.16 |   1.03% |
| cold-fit       | workerUnpackMs                    | 104.62, 103.93, 105.52, 104.73     | 105.14, 107.1, 103.67, 103.58      |  104.68 |  104.41 |    -0.31 |   -0.27 |  -0.26% |
| cold-fit       | workerFitSampleMs                 | 7, 6.98, 5.92, 7.45                | 7.05, 7.45, 6.91, 7.23             |    6.99 |    7.14 |     0.26 |    0.15 |   2.15% |
| cold-fit       | workerFitDetailMs                 | 66.01, 65.97, 63.81, 67.13         | 55.21, 56.39, 52.39, 60.09         |   65.99 |    55.8 |   -10.19 |  -10.19 | -15.44% |
| cold-fit       | workerFitMasksMs                  | 184.79, 176.45, 184.02, 179.64     | 181.72, 179.66, 189.71, 194.19     |  181.83 |  185.72 |     4.45 |    3.89 |   2.14% |
| cold-fit       | workerFitDisplayMs                | 82.51, 76.12, 87.19, 81.81         | 84.67, 85.82, 90.07, 84.82         |   82.16 |   85.32 |     2.94 |    3.16 |   3.85% |
| cold-fit       | workerInteractiveFitMs            | 384.37, 368.23, 388.62, 379.48     | 374.52, 405.01, 384.99, 392.63     |  381.93 |  388.81 |     4.76 |    6.88 |    1.8% |
| cold-fit       | workerGpuTotalMs                  | 528.82, 522.89, 536.72, 532.29     | 522.04, 555.97, 533.83, 547.7      |  530.56 |  540.77 |     6.26 |   10.21 |   1.92% |
| cold-fit       | workerGpuReadbackMs               | 25.92, 24.65, 25.82, 25.59         | 25.18, 27.91, 25.7, 26.52          |    25.7 |   26.11 |     0.41 |    0.41 |    1.6% |
| cold-fit       | workerNativeWriteMs               | 5.37, 0.64, 51.37, 0.52            | 6.88, 24.65, 7.85, 6.59            |       3 |    7.37 |     3.79 |    4.37 | 145.67% |
| cold-fit       | workerNativeWholeHashMs           | 104.17, 102.06, 102.33, 101.86     | 102.54, 102.32, 102.99, 101.5      |  102.19 |  102.43 |    -0.05 |    0.24 |   0.23% |
| cold-fit       | workerNativeStripHashMs           | 103.56, 103.29, 100.9, 102.62      | 102.26, 99.74, 102.45, 101.34      |  102.96 |   101.8 |    -1.29 |   -1.16 |  -1.13% |
| cold-fit       | maskParentReadAndVerifyMs         | 283.95, 259.49, 270.09, 197.35     | 198.84, 271.9, 264.5, 279.15       |  264.79 |   268.2 |     3.41 |    3.41 |   1.29% |
| cold-fit       | maskOrderedCompositionMs          | 1488.21, 1481.49, 1505.86, 1496.14 | 1521.32, 1497.42, 1510.61, 1497.7  | 1492.18 | 1504.15 |    10.34 |   11.97 |    0.8% |
| cold-fit       | maskFieldMs                       | 692.37, 688.04, 697.18, 696.36     | 719.66, 688.62, 696.97, 696.6      |  694.37 |  696.79 |     0.41 |    2.42 |   0.35% |
| cold-fit       | maskPlaneHashMs                   | 111.56, 112.3, 112.17, 116.2       | 115.06, 113.41, 114.28, 111.6      |  112.23 |  113.84 |     1.61 |    1.61 |   1.43% |
| cold-fit       | maskPlaneWriteMs                  | 167.31, 230.38, 461.06, 171.7      | 168.8, 706.12, 343.72, 161.46      |  201.04 |  256.26 |    -4.38 |   55.22 |  27.47% |
| cold-fit       | maskStripProofMs                  | 230.48, 225.78, 225.5, 230.27      | 227.79, 223.04, 230.19, 224.29     |  228.03 |  226.04 |    -2.71 |   -1.99 |  -0.87% |
| cold-fit       | preparationMs                     | 6135.24, 6134.81, 6553.88, 6240.69 | 5510.11, 6522.16, 5946.02, 5950.95 | 6187.97 | 5948.49 |   -448.8 | -239.48 |  -3.87% |
| cold-fit       | draw.queueMs                      | 0.2, 0.3, 0.4, 0.3                 | 0.4, 0.3, 0.3, 0.4                 |     0.3 |    0.35 |     0.05 |    0.05 |  16.67% |
| cold-fit       | draw.planningMs                   | 0.8, 0.5, 0.6, 0.7                 | 0.6, 0.6, 0.6, 0.6                 |    0.65 |     0.6 |    -0.05 |   -0.05 |  -7.69% |
| cold-fit       | draw.tileSubmissionMs             | 0, 0, 0, 0                         | 0, 0, 0, 0                         |       0 |       0 |        0 |       0 |       — |
| cold-fit       | draw.tileFenceMs                  | 0, 0, 0, 0                         | 0, 0, 0, 0                         |       0 |       0 |        0 |       0 |       — |
| cold-fit       | draw.offscreenFenceMs             | 7.3, 3.8, 5.6, 2                   | 4.7, 4.7, 4.3, 4.4                 |     4.7 |    4.55 |     -0.2 |   -0.15 |  -3.19% |
| cold-fit       | draw.finalBlitFenceMs             | 2.1, 2.4, 2.1, 2.3                 | 2.9, 2.1, 2.1, 2.2                 |     2.2 |    2.15 |    -0.05 |   -0.05 |  -2.27% |
| cold-fit       | draw.totalMs                      | 15.6, 13.8, 13.8, 15.5             | 14.1, 14, 12.6, 13.4               |   14.65 |    13.7 |    -1.35 |   -0.95 |  -6.48% |
| cold-fit       | ipc                               | 6136.6, 6136.12, 6555.26, 6242.07  | 5511.44, 6523.53, 5947.37, 5952.14 | 6189.34 | 5949.76 |  -448.91 | -239.58 |  -3.87% |
| cold-fit       | fit.readyMs                       | 7388.1, 7385.7, 7795.4, 7542.6     | 6819.8, 7816.3, 7219.2, 7216.5     | 7465.35 | 7217.85 |   -447.2 |  -247.5 |  -3.32% |
| cold-fit       | fit.admissionMs                   | 20.5, 21.5, 21.7, 22.2             | 21.9, 21.4, 21.3, 21               |    21.6 |   21.35 |    -0.25 |   -0.25 |  -1.16% |
| cold-fit       | fit.requestMs                     | 28.2, 29.6, 28.8, 30.2             | 29.6, 28.5, 28.5, 29.2             |    29.2 |   28.85 |    -0.65 |   -0.35 |   -1.2% |
| cold-fit       | fit.compositionMs                 | 1488.21, 1481.49, 1505.86, 1496.14 | 1521.32, 1497.42, 1510.61, 1497.7  | 1492.18 | 1504.15 |    10.34 |   11.97 |    0.8% |
| cold-fit       | fit.preparationMs                 | 6135.24, 6134.81, 6553.88, 6240.69 | 5510.11, 6522.16, 5946.02, 5950.95 | 6187.97 | 5948.49 |   -448.8 | -239.48 |  -3.87% |
| cold-fit       | fit.load.readMs                   | 217.2, 220, 218.3, 218.6           | 216.1, 216.1, 218.5, 220.3         |  218.45 |   217.3 |    -0.45 |   -1.15 |  -0.53% |
| cold-fit       | fit.load.hashMs                   | 111.4, 110, 111.5, 111.5           | 110, 110.5, 111.2, 109.9           |  111.45 |  110.25 |    -0.85 |    -1.2 |  -1.08% |
| cold-fit       | fit.load.validateMs               | 37.8, 38.5, 37.6, 38.6             | 38, 39.2, 38.3, 38.1               |   38.15 |    38.2 |     0.45 |    0.05 |   0.13% |
| cold-fit       | fit.load.writeTextureMs           | 6.8, 7.7, 5.8, 6.3                 | 6.3, 6.2, 6.4, 6.5                 |    6.55 |    6.35 |    -0.15 |    -0.2 |  -3.05% |
| cold-fit       | fit.load.streamMs                 | 237.2, 246.7, 237.5, 240.9         | 235, 246.1, 239.4, 241.1           |   239.2 |  240.25 |     -0.2 |    1.05 |   0.44% |
| cold-fit       | fit.load.pipelinesMs              | 405.7, 401.8, 408.2, 412.9         | 411.3, 403.8, 403.3, 404.5         |  406.95 |  404.15 |    -1.45 |    -2.8 |  -0.69% |
| cold-fit       | control.readyMs                   | 7078.5, 6851.3, 6737.6, 6561.8     | 6375.8, 6446.2, 6167.1, 6497.7     | 6794.45 |    6411 |   -487.8 | -383.45 |  -5.64% |
| cold-fit       | control.admissionMs               | 22.3, 23.2, 22.3, 23               | 20.3, 22.6, 20.6, 22.1             |   22.65 |   21.35 |     -1.3 |    -1.3 |  -5.74% |
| cold-fit       | control.requestMs                 | 29.6, 30.2, 29.2, 30.8             | 28.8, 30.5, 27.9, 30.2             |    29.9 |    29.5 |     -0.7 |    -0.4 |  -1.34% |
| cold-fit       | control.compositionMs             | 1534.5, 1526.71, 1516.72, 1535.74  | 1544.76, 1535.37, 1544.98, 1535.05 | 1530.61 | 1540.07 |     9.46 |    9.46 |   0.62% |
| cold-fit       | control.preparationMs             | 5889.6, 5643.78, 5555.38, 5361.9   | 5196.66, 5259.18, 4968.94, 5300.12 | 5599.58 | 5227.92 |  -485.52 | -371.66 |  -6.64% |
| cold-fit       | control.load.readMs               | 215.2, 220.2, 216.5, 222.9         | 217.9, 218.9, 222.3, 220.2         |  218.35 |  219.55 |      0.7 |     1.2 |   0.55% |
| cold-fit       | control.load.hashMs               | 110.8, 112.1, 110.1, 111.3         | 110.1, 111.8, 112.6, 111.9         |  111.05 |  111.85 |     0.15 |     0.8 |   0.72% |
| cold-fit       | control.load.validateMs           | 38.1, 37.1, 38.1, 37.7             | 37.7, 37.3, 39.2, 36.8             |    37.9 |    37.5 |     -0.1 |    -0.4 |  -1.06% |
| cold-fit       | control.load.writeTextureMs       | 6.2, 6.7, 6, 6.4                   | 6.4, 7.2, 7.1, 6.9                 |     6.3 |       7 |      0.5 |     0.7 |  11.11% |
| cold-fit       | control.load.streamMs             | 238.8, 247.2, 236.6, 248.3         | 241, 241, 249.2, 243.5             |     243 |  242.25 |     -1.3 |   -0.75 |  -0.31% |
| cold-fit       | control.load.pipelinesMs          | 410.9, 409.1, 413.7, 412.5         | 405.5, 410.9, 422.1, 412.1         |   411.7 |   411.5 |      0.7 |    -0.2 |  -0.05% |
| cold-fit       | control.maskParentReadAndVerifyMs | 276.1, 223.95, 185.26, 205.43      | 179.91, 230.62, 219.42, 227.19     |  214.69 |  223.31 |    14.21 |    8.62 |   4.02% |
| cold-fit       | control.maskFieldMs               | 705.66, 704.27, 701.58, 706.75     | 715.85, 705.28, 713.81, 706.95     |  704.96 |  710.38 |      5.6 |    5.42 |   0.77% |
| cold-fit       | control.maskPlaneHashMs           | 113.27, 111.26, 115.34, 119.68     | 113.01, 110.41, 120.11, 111.14     |  114.31 |  112.08 |    -0.55 |   -2.23 |  -1.95% |
| cold-fit       | control.maskPlaneWriteMs          | 183.96, 153.87, 190.5, 182.68      | 234.25, 201.9, 169.28, 521.16      |  183.32 |  218.07 |    49.16 |   34.75 |  18.96% |
| cold-fit       | control.maskStripProofMs          | 231.79, 230.81, 227.3, 240.93      | 234.25, 226.1, 250.45, 233.17      |   231.3 |  233.71 |    -1.13 |    2.41 |   1.04% |
| cold-fit       | control.draw.totalMs              | 496.1, 508.5, 488.5, 495.7         | 491.9, 489.6, 486.8, 497.2         |   495.9 |  490.75 |    -2.95 |   -5.15 |  -1.04% |
| cold-fit       | control.draw.offscreenFenceMs     | 0, 0, 0, 0                         | 0, 0, 0, 0                         |       0 |       0 |        0 |       0 |       — |
| cold-fit       | control.draw.finalBlitFenceMs     | 5.9, 9.1, 5.7, 5.9                 | 5.7, 5.9, 7.5, 5.7                 |     5.9 |     5.8 |     -0.2 |    -0.1 |  -1.69% |
| cold-fit-depth | first                             | 959.5, 938.4, 942.5, 962.7         | 936.2, 926.8, 937.7, 937.1         |     951 |  936.65 |   -17.45 |  -14.35 |  -1.51% |
| cold-fit-depth | native                            | 5892.4, 5360.6, 5388.2, 5384       | 5356.9, 5341, 5362.5, 5348.5       |  5386.1 |  5352.7 |    -30.6 |   -33.4 |  -0.62% |
| cold-fit-depth | noFit                             | 4771.1, 4637.7, 4704.3, 4842.7     | 4445.7, 4949.4, 4953.7, 4454.4     |  4737.7 |  4701.9 |      -38 |   -35.8 |  -0.76% |
| cold-fit-depth | range                             | 5702.6, 5199.9, 4952.6, 4933.6     | 4872, 5145.6, 5234.2, 4865         | 5076.25 |  5008.8 |   -61.45 |  -67.45 |  -1.33% |
| cold-fit-depth | overhead                          | 1121.3, 722.9, 683.9, 541.3        | 911.2, 391.6, 408.8, 894.1         |   703.4 |  651.45 |   -242.6 |  -51.95 |  -7.39% |
| cold-fit-depth | mae                               | 2.99, 2.99, 2.99, 2.99             | 2.99, 2.99, 2.99, 2.99             |    2.99 |    2.99 |        0 |       0 |      0% |
| cold-fit-depth | afterIpc                          | 880.03, 846.46, 1133.18, 1141.36   | 1169.23, 895.46, 844.26, 1182      | 1006.61 | 1032.35 |    44.82 |   25.74 |   2.56% |
| cold-fit-depth | full                              | 1358.7, 1031.88, 1080.17, 1051.42  | 1039.88, 1261.66, 1048.66, 1071.06 |  1065.8 | 1059.86 |    -5.94 |   -5.94 |  -0.56% |
| cold-fit-depth | detail-preview                    | 1654.02, 1456.82, 1330.57, 1359.42 | 1347.45, 1303.52, 1402.27, 1338.67 | 1408.12 | 1343.06 |   -87.03 |  -65.06 |  -4.62% |
| cold-fit-depth | crop-preview                      | 923.56, 857.37, 823.06, 763.35     | 657.99, 847.35, 993.72, 663.75     |  840.21 |  755.55 |   -54.81 |  -84.66 | -10.08% |
| cold-fit-depth | mask-stack-working                | 878.14, 976.49, 826.93, 877.36     | 949.98, 841.33, 875.15, 898.42     |  877.75 |  886.78 |    34.64 |    9.03 |   1.03% |
| cold-fit-depth | workerDecoderOpenMs               | 15.43, 14.91, 15.45, 15.75         | 16.06, 15.08, 15.15, 15.34         |   15.44 |   15.25 |    -0.06 |   -0.19 |  -1.23% |
| cold-fit-depth | workerUnpackMs                    | 107.04, 106.31, 104.74, 106.03     | 107.71, 103.56, 103.9, 102.72      |  106.17 |  103.73 |    -1.79 |   -2.44 |   -2.3% |
| cold-fit-depth | workerFitSampleMs                 | 48.84, 46.02, 49.03, 50.54         | 49.27, 47.87, 50.56, 48.8          |   48.94 |   49.03 |     0.98 |    0.09 |   0.18% |
| cold-fit-depth | workerFitDetailMs                 | 52.52, 51.82, 53.07, 52.97         | 43.05, 42.3, 43.25, 42.16          |   52.75 |   42.67 |    -9.67 |  -10.08 | -19.11% |
| cold-fit-depth | workerFitMasksMs                  | 116.16, 109.61, 109.76, 110.47     | 104.26, 105.03, 110.55, 113.51     |  110.12 |  107.79 |     -1.9 |   -2.33 |  -2.12% |
| cold-fit-depth | workerFitDisplayMs                | 76.58, 76.39, 77.2, 76.82          | 85.12, 78.92, 85.6, 79.95          |    76.7 |   82.53 |     5.77 |    5.83 |    7.6% |
| cold-fit-depth | workerInteractiveFitMs            | 345.33, 326.09, 333.04, 333.99     | 323.62, 315.86, 335.87, 330.58     |  333.51 |   327.1 |    -6.82 |   -6.41 |  -1.92% |
| cold-fit-depth | workerGpuTotalMs                  | 147.07, 144.56, 147.95, 154.99     | 144.18, 148.82, 146.19, 147.7      |  147.51 |  146.94 |    -2.33 |   -0.57 |  -0.39% |
| cold-fit-depth | workerGpuReadbackMs               | 24.4, 24.05, 25.01, 24.97          | 24.28, 23.85, 24.36, 25.12         |   24.68 |   24.32 |    -0.16 |   -0.36 |  -1.46% |
| cold-fit-depth | workerNativeWriteMs               | 304.33, 0.8, 40.95, 0.8            | 9.28, 243.71, 0.97, 38.87          |   20.88 |   24.07 |    -0.95 |    3.19 |  15.28% |
| cold-fit-depth | workerNativeWholeHashMs           | 102.38, 102.79, 103.41, 103.92     | 103.27, 102.22, 104.55, 100.9      |   103.1 |  102.75 |     0.16 |   -0.35 |  -0.34% |
| cold-fit-depth | workerNativeStripHashMs           | 102.65, 102.24, 101.66, 103.25     | 102.42, 100.72, 105.53, 101.8      |  102.44 |  102.11 |    -0.84 |   -0.33 |  -0.32% |
| cold-fit-depth | maskParentReadAndVerifyMs         | 128.54, 145.87, 107.11, 147.37     | 154.16, 117.09, 111.59, 154.23     |   137.2 |  135.63 |     5.67 |   -1.57 |  -1.14% |
| cold-fit-depth | maskOrderedCompositionMs          | 580.59, 560.69, 552.8, 562.36      | 559.8, 556.64, 584.46, 568.79      |  561.53 |  564.29 |     1.19 |    2.76 |   0.49% |
| cold-fit-depth | maskFieldMs                       | 235.36, 233.56, 233.59, 234.04     | 237.88, 232.28, 240.55, 236.23     |  233.81 |  237.06 |     2.35 |    3.25 |   1.39% |
| cold-fit-depth | maskPlaneHashMs                   | 67.88, 65.97, 65.46, 67.28         | 65.84, 66.62, 70.13, 66.48         |   66.63 |   66.55 |    -0.08 |   -0.08 |  -0.12% |
| cold-fit-depth | maskPlaneWriteMs                  | 93.3, 199.13, 97.23, 96.83         | 166.11, 95.6, 105.09, 103.47       |   97.03 |  104.28 |     7.25 |    7.25 |   7.47% |
| cold-fit-depth | maskStripProofMs                  | 140.41, 133.08, 136.16, 136.26     | 136.09, 134.25, 147.26, 134.55     |  136.21 |  135.32 |    -0.27 |   -0.89 |  -0.65% |
| cold-fit-depth | preparationMs                     | 4980.76, 4482.58, 4221.91, 4213.54 | 4155.61, 4412.93, 4491.99, 4135.61 | 4352.24 | 4284.27 |   -73.79 |  -67.97 |  -1.56% |
| cold-fit-depth | draw.queueMs                      | 0.3, 0.3, 0.4, 0.4                 | 0.3, 0.3, 0.4, 0.4                 |    0.35 |    0.35 |        0 |       0 |      0% |
| cold-fit-depth | draw.planningMs                   | 0.7, 0.5, 0.5, 0.5                 | 1.1, 0.5, 0.5, 0.6                 |     0.5 |    0.55 |     0.05 |    0.05 |     10% |
| cold-fit-depth | draw.tileSubmissionMs             | 0, 0, 0, 0                         | 0, 0, 0, 0                         |       0 |       0 |        0 |       0 |       — |
| cold-fit-depth | draw.tileFenceMs                  | 0, 0, 0, 0                         | 0, 0, 0, 0                         |       0 |       0 |        0 |       0 |       — |
| cold-fit-depth | draw.offscreenFenceMs             | 1.4, 1.4, 1.3, 1.5                 | 1.5, 4.8, 4.3, 3.5                 |     1.4 |     3.9 |      2.5 |     2.5 | 178.57% |
| cold-fit-depth | draw.finalBlitFenceMs             | 14.4, 5.8, 20.9, 16.8              | 20.2, 20.2, 16.8, 15               |    15.6 |    18.5 |        2 |     2.9 |  18.59% |
| cold-fit-depth | draw.totalMs                      | 21.7, 13, 28.6, 24.1               | 28.1, 30.9, 27.7, 24.5             |    22.9 |    27.9 |      3.4 |       5 |  21.83% |
| cold-fit-depth | ipc                               | 4982.57, 4484.34, 4223.82, 4215.44 | 4157.37, 4414.74, 4493.94, 4137.5  | 4354.08 | 4286.06 |   -73.77 |  -68.02 |  -1.56% |
| cold-fit-depth | fit.readyMs                       | 5731.3, 5219.8, 4988.7, 4964.9     | 4907.7, 5174.7, 5260, 4887.5       | 5104.25 |  5041.2 |   -61.25 |  -63.05 |  -1.24% |
| cold-fit-depth | fit.admissionMs                   | 16.2, 22.4, 22.7, 14.6             | 22.4, 22.3, 10.9, 22               |    19.3 |   22.15 |     3.05 |    2.85 |  14.77% |
| cold-fit-depth | fit.requestMs                     | 29.8, 29.8, 31.2, 27.2             | 30.3, 30.8, 24.3, 29               |    29.8 |   29.65 |     0.75 |   -0.15 |   -0.5% |
| cold-fit-depth | fit.compositionMs                 | 580.59, 560.69, 552.8, 562.36      | 559.8, 556.64, 584.46, 568.79      |  561.53 |  564.29 |     1.19 |    2.76 |   0.49% |
| cold-fit-depth | fit.preparationMs                 | 4980.76, 4482.58, 4221.91, 4213.54 | 4155.61, 4412.93, 4491.99, 4135.61 | 4352.24 | 4284.27 |   -73.79 |  -67.97 |  -1.56% |
| cold-fit-depth | fit.load.readMs                   | 133.4, 127.8, 125.6, 131.4         | 129.5, 128, 129.7, 130.1           |   129.6 |   129.6 |    -0.55 |       0 |      0% |
| cold-fit-depth | fit.load.hashMs                   | 66.9, 65.6, 65.8, 66.3             | 66.3, 65.7, 67.1, 66.3             |   66.05 |    66.3 |     0.05 |    0.25 |   0.38% |
| cold-fit-depth | fit.load.validateMs               | 25.7, 25, 25.6, 25.8               | 26.5, 26.1, 25.5, 24.7             |   25.65 |    25.8 |     0.35 |    0.15 |   0.58% |
| cold-fit-depth | fit.load.writeTextureMs           | 44, 42.7, 43.8, 43.7               | 43.6, 43.2, 43.4, 44.1             |   43.75 |    43.5 |        0 |   -0.25 |  -0.57% |
| cold-fit-depth | fit.load.streamMs                 | 153.8, 150.6, 151.6, 148.5         | 151.2, 150.8, 155.1, 150.5         |   151.1 |     151 |      1.1 |    -0.1 |  -0.07% |
| cold-fit-depth | fit.load.pipelinesMs              | 269.6, 271.7, 279.3, 278.5         | 274.3, 276.2, 282.1, 274.4         |   275.1 |   275.3 |     3.65 |     0.2 |   0.07% |
| cold-fit-depth | control.readyMs                   | 4763.4, 4629.6, 4696.4, 4834.9     | 4437.8, 4941.6, 4929.6, 4447.1     |  4729.9 | 4688.35 |    -46.2 |  -41.55 |  -0.88% |
| cold-fit-depth | control.admissionMs               | 16.3, 22.3, 19.1, 22.5             | 22.7, 15.4, 17.4, 15               |    20.7 |    16.4 |     -4.3 |    -4.3 | -20.77% |
| cold-fit-depth | control.requestMs                 | 29.6, 30.6, 26.4, 30.7             | 31, 28.4, 25.6, 27.9               |    30.1 |   28.15 |     -1.5 |   -1.95 |  -6.48% |
| cold-fit-depth | control.compositionMs             | 611.24, 613.96, 643.34, 604.54     | 615.56, 619.56, 628.62, 607.72     |   612.6 |  617.56 |     3.75 |    4.96 |   0.81% |
| cold-fit-depth | control.preparationMs             | 4098.6, 3957.58, 4027.32, 4160.61  | 3761.24, 4281.99, 4258.22, 3776.04 | 4062.96 | 4017.13 |   -53.23 |  -45.83 |  -1.13% |
| cold-fit-depth | control.load.readMs               | 132, 130.1, 135.9, 130.4           | 136.8, 130.9, 136.2, 129.9         |   131.2 |  133.55 |     0.55 |    2.35 |   1.79% |
| cold-fit-depth | control.load.hashMs               | 65.7, 66.3, 66.5, 65.4             | 67.7, 66, 66.8, 65.7               |      66 |    66.4 |      0.3 |     0.4 |   0.61% |
| cold-fit-depth | control.load.validateMs           | 26, 24.6, 25, 25.8                 | 26.1, 25.2, 25.5, 24               |    25.4 |   25.35 |      0.3 |   -0.05 |   -0.2% |
| cold-fit-depth | control.load.writeTextureMs       | 43.4, 43.7, 42.9, 43.6             | 43.3, 43.8, 43.2, 43.4             |    43.5 |   43.35 |        0 |   -0.15 |  -0.34% |
| cold-fit-depth | control.load.streamMs             | 148.1, 153.4, 153.7, 148.8         | 158.2, 148.2, 156.5, 147.4         |   151.1 |  152.35 |      0.7 |    1.25 |   0.83% |
| cold-fit-depth | control.load.pipelinesMs          | 272.6, 276.1, 272, 278.7           | 270.2, 271, 272.7, 279             |  274.35 |  271.85 |    -1.05 |    -2.5 |  -0.91% |
| cold-fit-depth | control.maskParentReadAndVerifyMs | 155.02, 139.79, 214.39, 208.27     | 141.34, 108.07, 195.47, 175.07     |  181.65 |   158.2 |   -25.32 |  -23.45 | -12.91% |
| cold-fit-depth | control.maskFieldMs               | 239.53, 241.84, 245.88, 239.67     | 242.81, 242.02, 244.38, 240.33     |  240.75 |  242.42 |     0.42 |    1.67 |   0.69% |
| cold-fit-depth | control.maskPlaneHashMs           | 67.92, 64.38, 66.1, 65.12          | 65.35, 64.64, 67.44, 63.65         |   65.61 |      65 |     -0.6 |   -0.61 |  -0.93% |
| cold-fit-depth | control.maskPlaneWriteMs          | 97.46, 93.91, 98.07, 98.97         | 98.46, 363.25, 92.86, 88.98        |   97.76 |   95.66 |     -2.1 |    -2.1 |  -2.15% |
| cold-fit-depth | control.maskStripProofMs          | 136.9, 136.09, 142.55, 136.91      | 148.68, 134.92, 148.43, 135.41     |  136.91 |  141.92 |     2.35 |    5.01 |   3.66% |
| cold-fit-depth | control.draw.totalMs              | 199.6, 199.4, 201, 201.4           | 204.5, 198.6, 200.2, 204.3         |   200.3 |  202.25 |     1.05 |    1.95 |   0.97% |
| cold-fit-depth | control.draw.offscreenFenceMs     | 0, 0, 0, 0                         | 0, 0, 0, 0                         |       0 |       0 |        0 |       0 |       — |
| cold-fit-depth | control.draw.finalBlitFenceMs     | 6.1, 6.1, 5.9, 5.7                 | 6.1, 5.8, 6.3, 5.6                 |       6 |    5.95 |    -0.05 |   -0.05 |  -0.83% |

</details>

<details>
<summary>Warm controls, Depth and queueing</summary>

`D` is the feathered Sony RAW. Two reversing 48-input D drags per run. Rates and latency percentiles are medians of per-drag results; `gap` is the maximum silence. `controls` includes A–D, the local and mixed sweeps and Depth, not manual WB. `passed` requires ≥30 useful changes/s and p95 ≤33 ms. `backlog` is a requested-minus-completed serial span. `peakMiB` samples process working sets and can count shared pages more than once. WB 1 = 100%.

| Case     | Metric             | B runs                         | A runs                         |       B |       A | Paired Δ |      Δ |     Δ % |
| -------- | ------------------ | ------------------------------ | ------------------------------ | ------: | ------: | -------: | -----: | ------: |
| wb-fit   | inputs             | 32, 32, 32, 32                 | 32, 32, 32, 32                 |      32 |      32 |        0 |      0 |      0% |
| wb-fit   | paints             | 29, 31, 31, 31                 | 30, 29, 30, 31                 |      31 |      30 |     -0.5 |     -1 |  -3.23% |
| wb-fit   | unmatched          | 3, 1, 1, 1                     | 2, 3, 2, 1                     |       1 |       2 |      0.5 |      1 |    100% |
| wb-fit   | live               | 28, 29, 29, 29                 | 29, 28, 29, 29                 |      29 |      29 |        0 |      0 |      0% |
| wb-fit   | p50                | 54.9, 55.6, 53.4, 52.9         | 51.7, 53.4, 56.3, 59.2         |   54.15 |   54.85 |     0.35 |    0.7 |   1.29% |
| wb-fit   | p95                | 67.7, 64.5, 59.8, 66.2         | 63.6, 64.9, 65.8, 67.1         |   65.35 |   65.35 |     0.65 |      0 |      0% |
| wb-fit   | visibleAtRelease   | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| wb-fit   | firstFinal         | 24.6, 48.2, 35.1, 42.9         | 37.6, 28.9, 26.6, 45.8         |      39 |   33.25 |     -2.8 |  -5.75 | -14.74% |
| wb-fit   | release            | 33.1, 48.2, 35.1, 42.9         | 37.6, 37.4, 26.6, 45.8         |      39 |    37.5 |     -2.8 |   -1.5 |  -3.85% |
| wb-1     | inputs             | 32, 32, 32, 32                 | 32, 32, 32, 32                 |      32 |      32 |        0 |      0 |      0% |
| wb-1     | paints             | 32, 32, 32, 32                 | 32, 32, 32, 32                 |      32 |      32 |        0 |      0 |      0% |
| wb-1     | unmatched          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| wb-1     | live               | 31, 31, 31, 31                 | 31, 31, 31, 31                 |      31 |      31 |        0 |      0 |      0% |
| wb-1     | p50                | 29.45, 29.75, 31.75, 27.6      | 28.8, 30.8, 28.8, 30.65        |    29.6 |   29.73 |      0.2 |   0.13 |   0.44% |
| wb-1     | p95                | 35.2, 35.6, 38.9, 41.1         | 36.2, 40.7, 35.7, 36.4         |   37.25 |    36.3 |     -1.1 |  -0.95 |  -2.55% |
| wb-1     | visibleAtRelease   | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| wb-1     | firstFinal         | 8.2, 18.8, 8.3, 18             | 9, 18.2, 15.6, 12.4            |   13.15 |      14 |      0.1 |   0.85 |   6.46% |
| wb-1     | release            | 17.6, 18.8, 15.9, 18           | 15.6, 18.2, 15.6, 18.9         |    17.8 |    16.9 |    -0.45 |   -0.9 |  -5.06% |
| D        | drags              | 2, 2, 2, 2                     | 2, 2, 2, 2                     |       2 |       2 |        0 |      0 |      0% |
| D        | inputs             | 96, 96, 96, 96                 | 96, 96, 96, 96                 |      96 |      96 |        0 |      0 |      0% |
| D        | paints             | 45, 44, 46, 46                 | 46, 46, 46, 45                 |    45.5 |      46 |      0.5 |    0.5 |    1.1% |
| D        | unmatched          | 51, 52, 50, 50                 | 50, 50, 50, 51                 |    50.5 |      50 |     -0.5 |   -0.5 |  -0.99% |
| D        | passed             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | rate               | 28.4, 27.85, 28.9, 28.85       | 28.8, 28.8, 28.9, 28.2         |   28.63 |    28.8 |      0.2 |   0.17 |   0.59% |
| D        | p50                | 48.35, 47.8, 48.95, 46.35      | 45.9, 46.55, 48.15, 47.65      |   48.08 |    47.1 |    -1.02 |  -0.98 |  -2.04% |
| D        | p95                | 55.8, 55.75, 55, 55.05         | 52.55, 53.25, 49.8, 59         |    55.4 |    52.9 |    -2.88 |   -2.5 |  -4.51% |
| D        | gap                | 49.9, 65.8, 51.3, 51.5         | 51.4, 50.5, 49.3, 63.4         |    51.4 |   50.95 |    -0.25 |  -0.45 |  -0.88% |
| D        | reverse            | 51.65, 56.4, 43.95, 44.65      | 44.7, 42.3, 49.4, 54.45        |   48.15 |   47.05 |    -0.75 |   -1.1 |  -2.28% |
| D        | firstFinal         | 241.4, 265.35, 253.85, 261.05  | 251.2, 252, 259.45, 265.8      |  257.45 |  255.72 |     5.17 |  -1.73 |  -0.67% |
| D        | release            | 236.35, 260.5, 249.35, 256.4   | 246.3, 247, 253.7, 260.3       |  252.88 |  250.35 |     4.13 |  -2.53 |     -1% |
| D        | last               | 241.4, 265.35, 253.85, 261.05  | 251.2, 252, 259.45, 265.8      |  257.45 |  255.72 |     5.17 |  -1.73 |  -0.67% |
| D        | hidden             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | blankMs            | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | stale              | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | staleDraw          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | queueMs            | 6.7, 4.8, 8.7, 5.9             | 4.65, 4.8, 5.5, 7.45           |     6.3 |    5.15 |    -1.02 |  -1.15 | -18.25% |
| D        | planningMs         | 0.6, 0.65, 0.65, 0.65          | 0.6, 0.6, 0.65, 0.6            |    0.65 |     0.6 |    -0.03 |  -0.05 |  -7.69% |
| D        | tileSubmissionMs   | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | tileFenceMs        | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | tileFenceCount     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | offscreenFenceMs   | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | renderSubmissionMs | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| D        | finalBlitFenceMs   | 1.4, 1.55, 1.4, 1.6            | 1.35, 1.4, 1.4, 1.4            |    1.48 |     1.4 |     -0.1 |  -0.08 |  -5.41% |
| D        | totalMs            | 32.6, 32.75, 32.75, 32.45      | 32.15, 32.15, 32.8, 32.5       |   32.67 |   32.33 |     -0.2 |  -0.34 |  -1.04% |
| D        | backlog            | 5, 5, 5, 5                     | 5, 5, 4, 5                     |       5 |       5 |        0 |      0 |      0% |
| focus    | drags              | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |      0 |      0% |
| focus    | inputs             | 22, 22, 22, 22                 | 22, 22, 22, 22                 |      22 |      22 |        0 |      0 |      0% |
| focus    | paints             | 19, 20, 21, 21                 | 19, 20, 21, 20                 |    20.5 |      20 |        0 |   -0.5 |  -2.44% |
| focus    | unmatched          | 3, 2, 1, 1                     | 3, 2, 1, 2                     |     1.5 |       2 |        0 |    0.5 |  33.33% |
| focus    | passed             | 1, 1, 1, 1                     | 1, 1, 0, 1                     |       1 |       1 |        0 |      0 |      0% |
| focus    | rate               | 48.37, 51.07, 52.66, 52.45     | 47.31, 50.97, 52.83, 51.18     |   51.76 |   51.08 |    -0.58 |  -0.68 |  -1.31% |
| focus    | p50                | 17, 17, 17.1, 17               | 16.8, 17.3, 17, 17             |      17 |      17 |    -0.05 |      0 |      0% |
| focus    | p95                | 25.6, 24.7, 24.7, 25.4         | 25.3, 25.4, 33.2, 25.5         |   25.05 |   25.45 |      0.4 |    0.4 |    1.6% |
| focus    | gap                | 34.3, 34.9, 33.2, 33.2         | 42, 26.2, 42.8, 26.9           |   33.75 |   34.45 |      0.7 |    0.7 |   2.07% |
| focus    | reverse            | 25.3, 16.9, 16.9, 23.8         | 15.1, 25.2, 17.1, 17           |   20.35 |   17.05 |     -3.3 |   -3.3 | -16.22% |
| focus    | firstFinal         | 40.3, 49.3, 49.4, 49.9         | 49.6, 50.2, 41.7, 43.4         |   49.35 |    46.5 |     -2.8 |  -2.85 |  -5.78% |
| focus    | release            | 5437.1, 5039.7, 5223.2, 5223.3 | 5086.3, 5137, 5196.4, 5100.3   | 5223.25 | 5118.65 |    -74.9 | -104.6 |     -2% |
| focus    | last               | 5441.4, 5045.2, 5228.8, 5228.6 | 5091.4, 5143.6, 5201.2, 5105.4 |  5228.7 |  5124.5 |    -75.4 | -104.2 |  -1.99% |
| focus    | hidden             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| focus    | stale              | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| radius   | drags              | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |      0 |      0% |
| radius   | inputs             | 21, 21, 21, 21                 | 21, 21, 21, 21                 |      21 |      21 |        0 |      0 |      0% |
| radius   | paints             | 20, 19, 20, 18                 | 19, 19, 19, 19                 |    19.5 |      19 |     -0.5 |   -0.5 |  -2.56% |
| radius   | unmatched          | 1, 2, 1, 3                     | 2, 2, 2, 2                     |     1.5 |       2 |      0.5 |    0.5 |  33.33% |
| radius   | passed             | 1, 1, 1, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |      0 |      0% |
| radius   | rate               | 50.06, 47.77, 49.64, 45.4      | 47.37, 47.24, 47.38, 47.22     |    48.7 |    47.3 |     -1.4 |   -1.4 |  -2.87% |
| radius   | p50                | 19.5, 20, 20.1, 19.4           | 19.8, 20.1, 20.2, 19.9         |   19.75 |      20 |      0.2 |   0.25 |   1.27% |
| radius   | p95                | 21.3, 25, 20.8, 25.3           | 21.1, 21.8, 21, 28.5           |   23.15 |   21.45 |        0 |   -1.7 |  -7.34% |
| radius   | gap                | 37.8, 39.3, 36.9, 41.8         | 46.2, 45.7, 38, 37.1           |   38.55 |   41.85 |     3.75 |    3.3 |   8.56% |
| radius   | reverse            | 21.2, 22.9, 20.5, 19.4         | 21.1, 20.7, 21, 20.6           |   20.85 |   20.85 |      0.2 |      0 |      0% |
| radius   | firstFinal         | 41.6, 48.2, 41.3, 40.1         | 41.8, 41.1, 42.5, 41.5         |   41.45 |   41.65 |      0.7 |    0.2 |   0.48% |
| radius   | release            | 5714, 5137.5, 5606.6, 5329.2   | 5421.1, 5662.8, 5245.4, 5543.7 |  5467.9 |  5482.4 |    -39.2 |   14.5 |   0.27% |
| radius   | last               | 5719, 5142.7, 5612, 5333.6     | 5426.5, 5667.9, 5250.3, 5549   |  5472.8 | 5487.75 |   -38.55 |  14.95 |   0.27% |
| radius   | hidden             | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| radius   | stale              | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| controls | drags              | 42, 42, 42, 42                 | 42, 42, 42, 42                 |      42 |      42 |        0 |      0 |      0% |
| controls | inputs             | 1201, 1201, 1201, 1201         | 1201, 1201, 1201, 1201         |    1201 |    1201 |        0 |      0 |      0% |
| controls | paints             | 968, 959, 974, 966             | 961, 976, 962, 962             |     967 |     962 |     -5.5 |     -5 |  -0.52% |
| controls | unmatched          | 233, 242, 227, 235             | 240, 225, 239, 239             |     234 |     239 |      5.5 |      5 |   2.14% |
| controls | passed             | 32, 31, 31, 32                 | 32, 31, 29, 31                 |    31.5 |      31 |     -0.5 |   -0.5 |  -1.59% |
| controls | rate               | 50.46, 51.75, 52.29, 50.69     | 51.32, 51, 51.08, 52.53        |   51.22 |    51.2 |     0.05 |  -0.02 |  -0.04% |
| controls | p50                | 20.95, 23.4, 24, 23.95         | 23.15, 23.1, 24.1, 24.05       |   23.67 |    23.6 |      0.1 |  -0.07 |   -0.3% |
| controls | p95                | 25.9, 26.65, 26.55, 26.5       | 26.65, 26.85, 26.55, 26.6      |   26.52 |   26.63 |     0.15 |   0.11 |   0.41% |
| controls | gap                | 110, 113.5, 115.4, 156.1       | 116.6, 111.9, 113, 111.5       |  114.45 |  112.45 |       -2 |     -2 |  -1.75% |
| controls | reverse            | 24.4, 24.45, 23.7, 24.4        | 24.3, 23.95, 24.6, 24          |    24.4 |   24.15 |    -0.25 |  -0.25 |  -1.02% |
| controls | firstFinal         | 28.9, 30, 33.15, 31.7          | 26.95, 34.4, 27.15, 32         |   30.85 |   29.57 |    -0.82 |  -1.28 |  -4.15% |
| controls | release            | 245.5, 260.5, 254.6, 266.2     | 246.3, 247.4, 253.7, 260.3     |  257.55 |  250.55 |     -3.4 |     -7 |  -2.72% |
| controls | last               | 250.1, 265.35, 258.95, 270.55  | 251.2, 252.15, 259.55, 265.8   |  262.15 |  255.85 |    -2.08 |   -6.3 |   -2.4% |
| controls | hidden             | 37, 36, 37, 38                 | 36, 38, 39, 39                 |      37 |    38.5 |      1.5 |    1.5 |   4.05% |
| controls | stale              | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |
| controls | staleDraw          | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |      0 |       — |

</details>

<details>
<summary>Edited RAW browsing and mask visibility</summary>

Each rapid loop uses four 100 ms and three each 200/300 ms selections, 1900 ms total. `first` and `p95` use only hits. Rapid `held`, `stale`, `blank` and `correct` are durations. Longer visits count sampled frames. `bytes` is the returned IPC payload; `written` counts final Fit files including bins. Neither measures physical storage traffic. `native` is the final selected image only. Eye times end at the matching visible revision, not the later native-ready event.

| Case                | Metric      | B runs                           | A runs                          |       B |       A | Paired Δ |      Δ |     Δ % |
| ------------------- | ----------- | -------------------------------- | ------------------------------- | ------: | ------: | -------: | -----: | ------: |
| six-first           | n           | 6, 6, 6, 6                       | 6, 6, 6, 6                      |       6 |       6 |        0 |      0 |      0% |
| six-first           | first       | 742.3, 747.8, 758.45, 739.9      | 732.1, 743.9, 725.2, 731.05     |  745.05 |  731.58 |    -9.52 | -13.47 |  -1.81% |
| six-first           | p95         | 787.5, 871.2, 782.7, 799.6       | 788.8, 818.6, 797.9, 840        |  793.55 |  808.25 |     8.25 |   14.7 |   1.85% |
| six-first           | under100    | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| six-first           | hidden      | 518, 531, 527, 522               | 512, 524, 514, 521              |   524.5 |   517.5 |     -6.5 |     -7 |  -1.33% |
| six-first           | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| six-return          | n           | 6, 6, 6, 6                       | 6, 6, 6, 6                      |       6 |       6 |        0 |      0 |      0% |
| six-return          | first       | 59.85, 59.45, 63.8, 61           | 60, 68.55, 61.8, 59.25          |   60.42 |    60.9 |     -0.8 |   0.48 |   0.79% |
| six-return          | p95         | 68.2, 61.6, 68.4, 67.7           | 65.9, 69.2, 68.1, 61.3          |   67.95 |      67 |     -1.3 |  -0.95 |   -1.4% |
| six-return          | under100    | 6, 6, 6, 6                       | 6, 6, 6, 6                      |       6 |       6 |        0 |      0 |      0% |
| six-return          | hidden      | 35, 33, 37, 34                   | 32, 40, 37, 32                  |    34.5 |    34.5 |       -1 |      0 |      0% |
| six-return          | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| six-restart         | n           | 6, 6, 6, 6                       | 6, 6, 6, 6                      |       6 |       6 |        0 |      0 |      0% |
| six-restart         | first       | 68.15, 68.05, 67.35, 68.3        | 67.65, 67.95, 64.15, 68.25      |    68.1 |    67.8 |     -0.3 |   -0.3 |  -0.44% |
| six-restart         | p95         | 74.7, 73, 69.7, 75.4             | 69.1, 68.3, 68.2, 69.3          |   73.85 |    68.7 |    -5.15 |  -5.15 |  -6.97% |
| six-restart         | under100    | 6, 6, 6, 6                       | 6, 6, 6, 6                      |       6 |       6 |        0 |      0 |      0% |
| six-restart         | hidden      | 37, 37, 37, 38                   | 37, 36, 35, 38                  |      37 |    36.5 |     -0.5 |   -0.5 |  -1.35% |
| six-restart         | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| eye-interactive-fit | n           | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| eye-interactive-fit | visible     | 204.2, 209.75, 236.3, 208.5      | 207.05, 203.7, 217.55, 202.45   |  209.13 |  205.38 |    -6.05 |  -3.75 |  -1.79% |
| eye-interactive-fit | p95         | 238.1, 351.1, 277.1, 303.7       | 291.5, 317.2, 264, 311          |   290.4 |  301.25 |     -2.9 |  10.85 |   3.74% |
| eye-interactive-fit | native      | 2591.1, 2537.75, 2820.8, 2527.65 | 2458.9, 2693.1, 2800.6, 2943.05 | 2564.43 | 2746.85 |    67.58 | 182.42 |   7.11% |
| eye-interactive-fit | hidden      | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| eye-gpu             | n           | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| eye-gpu             | visible     | 24.5, 24.95, 25.05, 24.25        | 24.9, 24.1, 25.8, 26.55         |   24.73 |   25.35 |     0.57 |   0.62 |   2.51% |
| eye-gpu             | p95         | 52.9, 50.1, 72.9, 56.8           | 48.8, 50.1, 50.1, 57.7          |   54.85 |    50.1 |    -2.05 |  -4.75 |  -8.66% |
| eye-gpu             | native      | 1165.7, 1166.6, 1164.1, 1162.5   | 1162.4, 1156.9, 1196.1, 1154.5  |  1164.9 | 1159.65 |    -5.65 |  -5.25 |  -0.45% |
| eye-gpu             | hidden      | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| eye-fit-cache       | n           | 2, 2, 2, 2                       | 2, 2, 2, 2                      |       2 |       2 |        0 |      0 |      0% |
| eye-fit-cache       | visible     | 66.25, 65.05, 63.65, 73.25       | 81.2, 69.65, 70.7, 71.3         |   65.65 |      71 |     5.82 |   5.35 |   8.15% |
| eye-fit-cache       | p95         | 74.2, 75.2, 72.4, 90.6           | 90.2, 81.8, 74.1, 74.4          |    74.7 |    78.1 |     4.15 |    3.4 |   4.55% |
| eye-fit-cache       | hidden      | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-100      | n           | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-cold-100      | hits        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-100      | under100    | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-100      | miss        | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-cold-100      | held        | 10, 8.8, 14.8, 8.8               | 8.4, 10, 8.4, 8.4               |     9.4 |     8.4 |       -1 |     -1 | -10.64% |
| rapid-cold-100      | blank       | 390, 391.2, 385.2, 391.2         | 391.6, 390, 391.6, 391.6        |   390.6 |   391.6 |        1 |      1 |   0.26% |
| rapid-cold-100      | correct     | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-100      | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-200      | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-cold-200      | hits        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-200      | under100    | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-200      | miss        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-cold-200      | held        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-200      | blank       | 600, 600, 600, 600               | 600, 600, 600, 600              |     600 |     600 |        0 |      0 |      0% |
| rapid-cold-200      | correct     | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-200      | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-300      | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-cold-300      | hits        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-300      | under100    | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-300      | miss        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-cold-300      | held        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-300      | blank       | 900, 900, 900, 900               | 900, 900, 900, 900              |     900 |     900 |        0 |      0 |      0% |
| rapid-cold-300      | correct     | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold-300      | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold          | n           | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-cold          | hits        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold          | under100    | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold          | miss        | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-cold          | held        | 10, 8.8, 14.8, 8.8               | 8.4, 10, 8.4, 8.4               |     9.4 |     8.4 |       -1 |     -1 | -10.64% |
| rapid-cold          | blank       | 1890, 1891.2, 1885.2, 1891.2     | 1891.6, 1890, 1891.6, 1891.6    |  1890.6 |  1891.6 |        1 |      1 |   0.05% |
| rapid-cold          | correct     | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold          | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold          | starts      | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-cold          | releases    | 11, 11, 11, 11                   | 11, 11, 11, 11                  |      11 |      11 |        0 |      0 |      0% |
| rapid-cold          | predictions | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold          | reads       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-cold          | native      | 5038.3, 4971, 5543.8, 5002.1     | 5297.6, 5073, 5198.3, 5198.9    |  5020.2 |  5198.6 |    149.4 |  178.4 |   3.55% |
| rapid-preseeded-100 | n           | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-preseeded-100 | hits        | 4, 4, 3, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-preseeded-100 | under100    | 4, 4, 3, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-preseeded-100 | miss        | 0, 0, 1, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-preseeded-100 | first       | 53.4, 56.1, 60.9, 51.85          | 56.05, 58.95, 55.5, 54.6        |   54.75 |   55.77 |      2.7 |   1.02 |   1.86% |
| rapid-preseeded-100 | p95         | 63.6, 64.4, 66.1, 57.7           | 64.6, 64.6, 67.6, 64.1          |      64 |    64.6 |     1.25 |    0.6 |   0.94% |
| rapid-preseeded-100 | held        | 48.1, 49.1, 49.9, 46.9           | 46.4, 52.8, 47.5, 48.6          |    48.6 |   48.05 |        0 |  -0.55 |  -1.13% |
| rapid-preseeded-100 | blank       | 133.4, 133.2, 192.2, 125.1       | 137.2, 137.4, 140.7, 133.2      |   133.3 |   137.3 |        4 |      4 |      3% |
| rapid-preseeded-100 | correct     | 218.5, 217.7, 157.9, 228         | 216.4, 209.8, 211.8, 218.2      |   218.1 |   214.1 |       -5 |     -4 |  -1.83% |
| rapid-preseeded-100 | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-preseeded-200 | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-preseeded-200 | hits        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-preseeded-200 | under100    | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-preseeded-200 | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-preseeded-200 | first       | 50.8, 50.2, 50.1, 52.4           | 51.6, 50.2, 51.7, 51            |    50.5 |    51.3 |      0.4 |    0.8 |   1.58% |
| rapid-preseeded-200 | p95         | 51.1, 52.9, 50.8, 53             | 62.8, 51.3, 58.4, 51.7          |      52 |   55.05 |     3.15 |   3.05 |   5.87% |
| rapid-preseeded-200 | held        | 35.4, 32.6, 33.1, 35.2           | 28.5, 36.7, 31.4, 31.2          |   34.15 |    31.3 |    -2.85 |  -2.85 |  -8.35% |
| rapid-preseeded-200 | blank       | 92.3, 96.6, 92.7, 96.7           | 108.5, 90.5, 102.1, 96.4        |   94.65 |   99.25 |     4.55 |    4.6 |   4.86% |
| rapid-preseeded-200 | correct     | 472.3, 470.8, 474.2, 468.1       | 463, 472.8, 466.5, 472.4        |  471.55 |  469.45 |    -2.85 |   -2.1 |  -0.45% |
| rapid-preseeded-200 | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-preseeded-300 | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-preseeded-300 | hits        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-preseeded-300 | under100    | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-preseeded-300 | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-preseeded-300 | first       | 55.4, 56.6, 56.4, 57.7           | 57.3, 56.2, 57.6, 57.4          |    56.5 |   57.35 |     0.45 |   0.85 |    1.5% |
| rapid-preseeded-300 | p95         | 57.8, 57.7, 65.3, 58             | 57.4, 58.1, 58.9, 58.1          |    57.9 |    58.1 |    -0.15 |    0.2 |   0.35% |
| rapid-preseeded-300 | held        | 33.7, 34.7, 35.5, 33.3           | 33.2, 34.1, 34.9, 32.7          |    34.2 |   33.65 |     -0.6 |  -0.55 |  -1.61% |
| rapid-preseeded-300 | blank       | 110.5, 113.5, 119.1, 112.6       | 116.5, 113.7, 115.7, 115.4      |  113.05 |  115.55 |      1.5 |    2.5 |   2.21% |
| rapid-preseeded-300 | correct     | 755.8, 751.8, 745.4, 754.1       | 750.3, 752.2, 749.4, 751.9      |  752.95 |   751.1 |     -0.9 |  -1.85 |  -0.25% |
| rapid-preseeded-300 | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-preseeded     | n           | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-preseeded     | hits        | 10, 10, 9, 10                    | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-preseeded     | under100    | 10, 10, 9, 10                    | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-preseeded     | miss        | 0, 0, 1, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-preseeded     | first       | 52.25, 54.35, 56.2, 54.25        | 57.2, 56, 57.25, 53.75          |    54.3 |    56.6 |     1.35 |    2.3 |   4.24% |
| rapid-preseeded     | p95         | 63.6, 64.4, 66.1, 58             | 64.6, 64.6, 67.6, 64.1          |      64 |    64.6 |     1.25 |    0.6 |   0.94% |
| rapid-preseeded     | held        | 117.2, 116.4, 118.5, 115.4       | 108.1, 123.6, 113.8, 112.5      |   116.8 |  113.15 |     -3.8 |  -3.65 |  -3.12% |
| rapid-preseeded     | blank       | 336.2, 343.3, 404, 334.4         | 362.2, 341.6, 358.5, 345        |  339.75 |  351.75 |     4.45 |     12 |   3.53% |
| rapid-preseeded     | correct     | 1446.6, 1440.3, 1377.5, 1450.2   | 1429.7, 1434.8, 1427.7, 1442.5  | 1443.45 | 1432.25 |     -6.6 |  -11.2 |  -0.78% |
| rapid-preseeded     | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-preseeded     | starts      | 1, 1, 1, 1                       | 1, 1, 1, 1                      |       1 |       1 |        0 |      0 |      0% |
| rapid-preseeded     | releases    | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-preseeded     | predictions | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-preseeded     | reads       | 9, 9, 9, 9                       | 9, 9, 9, 9                      |       9 |       9 |        0 |      0 |      0% |
| rapid-preseeded     | native      | 719.2, 715.2, 725.6, 737.7       | 784, 766.6, 797.3, 776.1        |   722.4 |  780.05 |     58.1 |  57.65 |   7.98% |
| rapid-warm-100      | n           | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-warm-100      | hits        | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-warm-100      | under100    | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-warm-100      | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-warm-100      | first       | 54.65, 47.55, 56.5, 56           | 54.7, 58.15, 55.95, 58.2        |   55.33 |   57.05 |     1.13 |   1.72 |   3.11% |
| rapid-warm-100      | p95         | 64.2, 53.6, 63.7, 59.7           | 64.8, 64.6, 61.1, 66.4          |    61.7 |    64.7 |     3.65 |      3 |   4.86% |
| rapid-warm-100      | held        | 51.2, 40.6, 54.9, 51.3           | 47, 51.7, 50, 53.5              |   51.25 |   50.85 |       -1 |   -0.4 |  -0.78% |
| rapid-warm-100      | blank       | 134.9, 115.3, 131.7, 133.5       | 128.6, 133.1, 128.6, 140.2      |   132.6 |  130.85 |      1.8 |  -1.75 |  -1.32% |
| rapid-warm-100      | correct     | 213.9, 244.1, 213.4, 215.2       | 224.4, 215.2, 221.4, 206.3      |  214.55 |   218.3 |    -0.45 |   3.75 |   1.75% |
| rapid-warm-100      | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-warm-200      | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-warm-200      | hits        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-warm-200      | under100    | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-warm-200      | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-warm-200      | first       | 51.1, 51.9, 51.7, 51.5           | 50.3, 50.5, 50.5, 50.2          |    51.6 |    50.4 |    -1.25 |   -1.2 |  -2.33% |
| rapid-warm-200      | p95         | 51.1, 52.1, 53, 58.8             | 51.1, 51, 52.5, 50.5            |   52.55 |   51.05 |     -0.8 |   -1.5 |  -2.85% |
| rapid-warm-200      | held        | 32.6, 28.9, 33.4, 30.8           | 31.3, 29, 33.1, 31.2            |    31.7 |   31.25 |     -0.1 |  -0.45 |  -1.42% |
| rapid-warm-200      | blank       | 96.3, 98.3, 97.7, 104.8          | 98.1, 102.5, 97.3, 96.4         |      98 |    97.7 |      0.7 |   -0.3 |  -0.31% |
| rapid-warm-200      | correct     | 471.1, 472.8, 468.9, 464.4       | 470.6, 468.5, 469.6, 472.4      |     470 |   470.1 |      0.1 |    0.1 |   0.02% |
| rapid-warm-200      | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-warm-300      | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-warm-300      | hits        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-warm-300      | under100    | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-warm-300      | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-warm-300      | first       | 56.9, 51, 58, 57.2               | 55.6, 57.1, 57.3, 57.6          |   57.05 |    57.2 |    -0.15 |   0.15 |   0.26% |
| rapid-warm-300      | p95         | 57.4, 57.9, 65.5, 58.7           | 57.4, 57.6, 57.4, 65.1          |    58.3 |    57.5 |    -0.15 |   -0.8 |  -1.37% |
| rapid-warm-300      | held        | 33.6, 29.9, 34.5, 34.5           | 29.9, 34.5, 33.2, 33.5          |   34.05 |   33.35 |    -1.15 |   -0.7 |  -2.06% |
| rapid-warm-300      | blank       | 114.2, 105.1, 119.5, 113.1       | 114.1, 111.8, 113.2, 119.1      |  113.65 |  113.65 |     2.95 |      0 |      0% |
| rapid-warm-300      | correct     | 752.2, 765, 746, 752.4           | 756, 753.7, 753.6, 747.4        |   752.3 |  753.65 |     -0.6 |   1.35 |   0.18% |
| rapid-warm-300      | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-warm          | n           | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-warm          | hits        | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-warm          | under100    | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-warm          | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-warm          | first       | 54, 50.95, 55.2, 56              | 53.45, 54.5, 54.45, 55.85       |    54.6 |   54.48 |    -0.35 |  -0.12 |  -0.22% |
| rapid-warm          | p95         | 64.2, 57.9, 65.5, 59.7           | 64.8, 64.6, 61.1, 66.4          |   61.95 |    64.7 |     3.65 |   2.75 |   4.44% |
| rapid-warm          | held        | 117.4, 99.4, 122.8, 116.6        | 108.2, 115.2, 116.3, 118.2      |     117 |  115.75 |    -2.45 |  -1.25 |  -1.07% |
| rapid-warm          | blank       | 345.4, 318.7, 348.9, 351.4       | 340.8, 347.4, 339.1, 355.7      |  347.15 |   344.1 |    -0.15 |  -3.05 |  -0.88% |
| rapid-warm          | correct     | 1437.2, 1481.9, 1428.3, 1432     | 1451, 1437.4, 1444.6, 1426.1    |  1434.6 |    1441 |     3.95 |    6.4 |   0.45% |
| rapid-warm          | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-warm          | starts      | 1, 1, 1, 1                       | 1, 1, 1, 1                      |       1 |       1 |        0 |      0 |      0% |
| rapid-warm          | releases    | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-warm          | predictions | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-warm          | reads       | 9, 9, 9, 9                       | 9, 9, 9, 9                      |       9 |       9 |        0 |      0 |      0% |
| rapid-warm          | native      | 729.4, 726.5, 751.5, 728.2       | 790.4, 767, 787.2, 769.7        |   728.8 |  778.45 |       41 |  49.65 |   6.81% |
| rapid-predicted-100 | n           | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-predicted-100 | hits        | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-predicted-100 | under100    | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-predicted-100 | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-predicted-100 | first       | 55.85, 59.15, 59.05, 60.6        | 57.95, 60.65, 58.8, 58.1        |    59.1 |   58.45 |     0.63 |  -0.65 |   -1.1% |
| rapid-predicted-100 | p95         | 64.1, 65.5, 66.3, 65             | 63, 67, 73.3, 65.9              |   65.25 |   66.45 |      1.2 |    1.2 |   1.84% |
| rapid-predicted-100 | held        | 52.1, 56.8, 52.9, 54.7           | 48.5, 53.1, 47.7, 55.5          |    53.8 |    50.8 |    -3.65 |     -3 |  -5.58% |
| rapid-predicted-100 | blank       | 135.4, 134, 139.6, 138.7         | 139.9, 145.3, 144.5, 137.3      |  137.05 |   142.2 |      4.7 |   5.15 |   3.76% |
| rapid-predicted-100 | correct     | 212.5, 209.2, 207.5, 206.6       | 211.6, 201.6, 207.8, 207.2      |  208.35 |   207.5 |     -0.3 |  -0.85 |  -0.41% |
| rapid-predicted-100 | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-predicted-200 | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-predicted-200 | hits        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-predicted-200 | under100    | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-predicted-200 | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-predicted-200 | first       | 51.1, 50.6, 51.2, 51.4           | 51.8, 51, 50.3, 50.3            |   51.15 |   50.65 |    -0.25 |   -0.5 |  -0.98% |
| rapid-predicted-200 | p95         | 58.6, 50.9, 51.7, 51.6           | 52.7, 51.2, 51.2, 52.3          |   51.65 |   51.75 |     -0.1 |    0.1 |   0.19% |
| rapid-predicted-200 | held        | 32.1, 27, 28, 35.4               | 31.4, 35.4, 37.6, 27.3          |   30.05 |    33.4 |     3.85 |   3.35 |  11.15% |
| rapid-predicted-200 | blank       | 101.5, 98.5, 101.5, 94.2         | 101.3, 93.2, 93, 102.6          |     100 |   97.25 |    -2.75 |  -2.75 |  -2.75% |
| rapid-predicted-200 | correct     | 466.4, 474.5, 470.5, 470.4       | 467.3, 471.4, 469.4, 470.1      |  470.45 |  469.75 |     -0.7 |   -0.7 |  -0.15% |
| rapid-predicted-200 | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-predicted-300 | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-predicted-300 | hits        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-predicted-300 | under100    | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-predicted-300 | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-predicted-300 | first       | 58.3, 57.5, 57.4, 57.9           | 57.4, 57.9, 58.7, 57.3          |    57.7 |   57.65 |     -0.1 |  -0.05 |  -0.09% |
| rapid-predicted-300 | p95         | 58.4, 65.7, 58.5, 65.4           | 57.7, 58.1, 65.9, 57.7          |   61.95 |    57.9 |    -4.15 |  -4.05 |  -6.54% |
| rapid-predicted-300 | held        | 33.8, 35, 33.3, 35.1             | 34.2, 32.5, 31.2, 34.9          |    34.4 |   33.35 |    -1.15 |  -1.05 |  -3.05% |
| rapid-predicted-300 | blank       | 116.7, 120.2, 114.8, 121.2       | 115.4, 116.2, 126.4, 115.5      |  118.45 |  115.85 |    -2.65 |   -2.6 |   -2.2% |
| rapid-predicted-300 | correct     | 749.5, 744.8, 751.9, 743.7       | 750.4, 751.3, 742.4, 749.6      |  747.15 |     750 |      3.4 |   2.85 |   0.38% |
| rapid-predicted-300 | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-predicted     | n           | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-predicted     | hits        | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-predicted     | under100    | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-predicted     | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-predicted     | first       | 57.3, 54.85, 55.3, 56.85         | 56.95, 55.45, 56, 55.6          |   56.08 |    55.8 |     0.13 |  -0.28 |   -0.5% |
| rapid-predicted     | p95         | 64.1, 65.7, 66.3, 65.4           | 63, 67, 73.3, 65.9              |   65.55 |   66.45 |      0.9 |    0.9 |   1.37% |
| rapid-predicted     | held        | 118, 118.8, 114.2, 125.2         | 114.1, 121, 116.5, 117.7        |   118.4 |   117.1 |    -0.85 |   -1.3 |   -1.1% |
| rapid-predicted     | blank       | 353.6, 352.7, 355.9, 354.1       | 356.6, 354.7, 363.9, 355.4      |  353.85 |     356 |      2.5 |   2.15 |   0.61% |
| rapid-predicted     | correct     | 1428.4, 1428.5, 1429.9, 1420.7   | 1429.3, 1424.3, 1419.6, 1426.9  | 1428.45 |  1425.6 |    -1.65 |  -2.85 |   -0.2% |
| rapid-predicted     | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-predicted     | starts      | 1, 1, 1, 1                       | 1, 1, 1, 1                      |       1 |       1 |        0 |      0 |      0% |
| rapid-predicted     | releases    | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-predicted     | predictions | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-predicted     | reads       | 9, 9, 9, 9                       | 9, 9, 9, 9                      |       9 |       9 |        0 |      0 |      0% |
| rapid-predicted     | native      | 751.4, 745.5, 729.7, 742.9       | 788.2, 774.5, 782.6, 764        |   744.2 |  778.55 |     32.9 |  34.35 |   4.62% |
| idle-work           | starts      | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| idle-work           | releases    | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| idle-work           | predictions | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| idle-work           | reads       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| idle-work           | coverage    | 6, 6, 6, 6                       | 6, 6, 6, 6                      |       6 |       6 |        0 |      0 |      0% |
| idle-work           | files       | 6, 6, 6, 6                       | 6, 6, 6, 6                      |       6 |       6 |        0 |      0 |      0% |
| rapid-automatic-100 | n           | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-automatic-100 | hits        | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-automatic-100 | under100    | 4, 4, 4, 4                       | 4, 4, 4, 4                      |       4 |       4 |        0 |      0 |      0% |
| rapid-automatic-100 | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic-100 | first       | 66.3, 62.15, 65.3, 64.4          | 64.3, 64.25, 66.1, 61.75        |   64.85 |   64.28 |     -0.6 |  -0.57 |  -0.88% |
| rapid-automatic-100 | p95         | 71.1, 73.1, 76.2, 66             | 75.1, 71.6, 73.5, 76.1          |    72.1 |    74.3 |     1.25 |    2.2 |   3.05% |
| rapid-automatic-100 | held        | 59.9, 55.5, 60.6, 56.5           | 59, 61.8, 58.1, 58.6            |    58.2 |    58.8 |      0.6 |    0.6 |   1.03% |
| rapid-automatic-100 | blank       | 175.9, 159.9, 176.3, 169.1       | 168.8, 171.3, 176.2, 170.2      |   172.5 |  170.75 |      0.5 |  -1.75 |  -1.01% |
| rapid-automatic-100 | correct     | 164.2, 184.6, 163.1, 174.4       | 172.2, 166.9, 165.7, 171.2      |   169.3 |  169.05 |     -0.3 |  -0.25 |  -0.15% |
| rapid-automatic-100 | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic-200 | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-automatic-200 | hits        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-automatic-200 | under100    | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-automatic-200 | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic-200 | first       | 50.7, 56.1, 52.1, 49.5           | 56.7, 52.9, 50.2, 50.5          |    51.4 |    51.7 |    -0.45 |    0.3 |   0.58% |
| rapid-automatic-200 | p95         | 52.1, 57, 58.8, 59.1             | 58.8, 54.1, 58, 54.7            |    57.9 |   56.35 |    -1.85 |  -1.55 |  -2.68% |
| rapid-automatic-200 | held        | 29.6, 28.9, 28.3, 32.9           | 29.8, 27.8, 35.7, 32.2          |   29.25 |      31 |    -0.25 |   1.75 |   5.98% |
| rapid-automatic-200 | blank       | 101.7, 112.3, 105.3, 105.1       | 111.1, 104.1, 100.9, 100        |   105.2 |   102.5 |    -4.75 |   -2.7 |  -2.57% |
| rapid-automatic-200 | correct     | 468.7, 458.8, 466.4, 462         | 459.1, 468.1, 463.4, 467.8      |   464.2 |   465.6 |      1.4 |    1.4 |    0.3% |
| rapid-automatic-200 | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic-300 | n           | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-automatic-300 | hits        | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-automatic-300 | under100    | 3, 3, 3, 3                       | 3, 3, 3, 3                      |       3 |       3 |        0 |      0 |      0% |
| rapid-automatic-300 | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic-300 | first       | 57.1, 59, 57.9, 57.5             | 57.4, 56.8, 57.4, 57.1          |    57.7 |   57.25 |    -0.45 |  -0.45 |  -0.78% |
| rapid-automatic-300 | p95         | 57.2, 65.1, 58.7, 57.9           | 57.9, 57.3, 57.8, 58.2          |    58.3 |   57.85 |     -0.3 |  -0.45 |  -0.77% |
| rapid-automatic-300 | held        | 37.7, 38.6, 38.2, 37.5           | 36.4, 37.1, 36.8, 36.1          |   37.95 |    36.6 |     -1.4 |  -1.35 |  -3.56% |
| rapid-automatic-300 | blank       | 110, 118, 112.8, 113.5           | 113, 108.5, 110.9, 112.1        |  113.15 |   111.5 |    -1.65 |  -1.65 |  -1.46% |
| rapid-automatic-300 | correct     | 752.3, 743.4, 749, 749           | 750.6, 754.4, 752.3, 751.8      |     749 |  752.05 |     3.05 |   3.05 |   0.41% |
| rapid-automatic-300 | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic     | n           | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-automatic     | hits        | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-automatic     | under100    | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-automatic     | miss        | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic     | first       | 57.15, 58.75, 58.75, 58.5        | 58.35, 57.05, 57.9, 57.5        |   58.63 |    57.7 |    -0.93 |  -0.93 |  -1.59% |
| rapid-automatic     | p95         | 71.1, 73.1, 76.2, 66             | 75.1, 71.6, 73.5, 76.1          |    72.1 |    74.3 |     1.25 |    2.2 |   3.05% |
| rapid-automatic     | held        | 127.2, 123, 127.1, 126.9         | 125.2, 126.7, 130.6, 126.9      |     127 |   126.8 |     1.75 |   -0.2 |  -0.16% |
| rapid-automatic     | blank       | 387.6, 390.2, 394.4, 387.7       | 392.9, 383.9, 388, 382.3        |  388.95 |  385.95 |    -5.85 |     -3 |  -0.77% |
| rapid-automatic     | correct     | 1385.2, 1386.8, 1378.5, 1385.4   | 1381.9, 1389.4, 1381.4, 1390.8  |  1385.3 | 1385.65 |     2.75 |   0.35 |   0.03% |
| rapid-automatic     | stale       | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic     | starts      | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic     | releases    | 11, 11, 11, 11                   | 11, 11, 11, 11                  |      11 |      11 |        0 |      0 |      0% |
| rapid-automatic     | predictions | 0, 0, 0, 0                       | 0, 0, 0, 0                      |       0 |       0 |        0 |      0 |       — |
| rapid-automatic     | reads       | 10, 10, 10, 10                   | 10, 10, 10, 10                  |      10 |      10 |        0 |      0 |      0% |
| rapid-automatic     | native      | 4880.2, 5361.9, 5598.8, 5300.7   | 4679.9, 5291.5, 4903.1, 5036.3  |  5331.3 |  4969.7 |  -232.35 | -361.6 |  -6.78% |

</details>

<details>
<summary>Local MCP, parent reuse, retargeting and partial sources</summary>

The agent test uses real local tools, not an online model. `last` measures the last call to a matching paint, `fromStart` includes the ten-second driver, `manual` is the subsequent manual edit. `wins` counts faster authenticated parent reuse in the three new saves. Partial and single-stage controls need not produce a provisional Fit.

| Case           | Metric    | B runs                                 | A runs                                 |        B |        A | Paired Δ |       Δ |     Δ % |
| -------------- | --------- | -------------------------------------- | -------------------------------------- | -------: | -------: | -------: | ------: | ------: |
| mcp-chain      | calls     | 22, 22, 22, 22                         | 22, 22, 22, 22                         |       22 |       22 |        0 |       0 |      0% |
| mcp-chain      | paints    | 2, 2, 2, 2                             | 2, 2, 2, 2                             |        2 |        2 |        0 |       0 |      0% |
| mcp-chain      | last      | 2424, 2005.4, 2113.1, 2130.2           | 2025.1, 2366.5, 1934.4, 2305.6         |  2121.65 |  2165.35 |    -1.65 |    43.7 |   2.06% |
| mcp-chain      | manual    | 2397.5, 1985, 2356.8, 1859             | 1847.5, 1835.4, 1748.3, 1956.4         |   2170.9 |  1841.45 |   -349.8 | -329.45 | -15.18% |
| mcp-chain      | fromStart | 12879.13, 12408.53, 12369.77, 12389.03 | 12428.31, 12397.45, 12389.26, 12377.43 | 12398.78 | 12393.35 |   -11.34 |   -5.43 |  -0.04% |
| mcp-chain      | tool      | 10.53, 9.82, 10.29, 10.22              | 10.47, 9.99, 10.14, 9.81               |    10.25 |    10.07 |     -0.1 |   -0.18 |  -1.76% |
| partial-parent | first     | 621.6, 606.5, 658.4, 599.3             | 599.9, 599.3, 614.6, 614.8             |   614.05 |   607.25 |   -14.45 |    -6.8 |  -1.11% |
| partial-parent | native    | 5155.9, 4753.2, 5036.9, 5066.5         | 4657, 4854.6, 4656.5, 4679.8           |   5051.7 |   4668.4 |  -383.55 |  -383.3 |  -7.59% |
| partial-parent | noFit     | 4340.7, 4372.9, 4771.4, 4342.2         | 4089.7, 4047.7, 4614.2, 4543.5         |  4357.55 |   4316.6 |   -204.1 |  -40.95 |  -0.94% |
| point-only     | n         | 2, 2, 2, 2                             | 2, 2, 2, 2                             |        2 |        2 |        0 |       0 |      0% |
| point-only     | first     | 1046.15, 945.95, 961.65, 951.65        | 934.8, 942.7, 970.1, 943.15            |   956.65 |   942.92 |    -5.88 |  -13.73 |  -1.44% |
| point-only     | native    | 1046.15, 945.95, 961.65, 951.65        | 934.8, 942.7, 970.1, 943.15            |   956.65 |   942.92 |    -5.88 |  -13.73 |  -1.44% |
| point-only     | blank     | 247, 225, 228, 225                     | 221, 223, 229, 223                     |    226.5 |      223 |       -2 |    -3.5 |  -1.55% |
| blur-only      | n         | 2, 2, 2, 2                             | 2, 2, 2, 2                             |        2 |        2 |        0 |       0 |      0% |
| blur-only      | first     | 1181.65, 1130.75, 1220.35, 1131.95     | 1121.65, 1223.35, 1195, 1168           |   1156.8 |   1181.5 |     5.35 |    24.7 |   2.14% |
| blur-only      | native    | 1181.65, 1130.75, 1220.35, 1131.95     | 1121.65, 1223.35, 1195, 1168           |   1156.8 |   1181.5 |     5.35 |    24.7 |   2.14% |
| blur-only      | blank     | 281, 270, 290, 270                     | 266, 290, 285, 279                     |    275.5 |      282 |        2 |     6.5 |   2.36% |
| fit-transition | ms        | 194.6, 187.8, 164, 242.5               | 152.6, 198.3, 232.9, 182.6             |    191.2 |   190.45 |   -15.75 |   -0.75 |  -0.39% |
| fit-transition | blank     | 171.8, 166, 138.9, 221.2               | 134.1, 178.1, 212.1, 162.9             |    168.9 |    170.5 |    -12.8 |     1.6 |   0.95% |
| fit-transition | stale     | 0, 0, 0, 0                             | 0, 0, 0, 0                             |        0 |        0 |        0 |       0 |       — |
| fit-transition | requests  | 1, 1, 1, 1                             | 1, 1, 1, 1                             |        1 |        1 |        0 |       0 |      0% |
| consecutive    | n         | 2, 2, 2, 2                             | 2, 2, 2, 2                             |        2 |        2 |        0 |       0 |      0% |
| consecutive    | p95       | 25.6, 17, 16.5, 16.3                   | 16.3, 16.1, 26.3, 16.1                 |    16.75 |     16.2 |    -0.55 |   -0.55 |  -3.28% |
| consecutive    | stale     | 0, 0, 0, 0                             | 0, 0, 0, 0                             |        0 |        0 |        0 |       0 |       — |
| consecutive    | blank     | 0, 0, 0, 0                             | 0, 0, 0, 0                             |        0 |        0 |        0 |       0 |       — |
| consecutive    | restored  | 1, 1, 1, 1                             | 1, 1, 1, 1                             |        1 |        1 |        0 |       0 |      0% |
| depth-saves    | n         | 3, 3, 3, 3                             | 3, 3, 3, 3                             |        3 |        3 |        0 |       0 |      0% |
| depth-saves    | save      | 5.2, 5.3, 5.5, 5.1                     | 5.4, 5.3, 5.1, 5.1                     |     5.25 |      5.2 |        0 |   -0.05 |  -0.95% |
| depth-saves    | warm      | 660.3, 669.8, 681.7, 659.7             | 640.7, 614.2, 608.1, 610.4             |   665.05 |    612.3 |   -52.45 |  -52.75 |  -7.93% |
| depth-saves    | fresh     | 622.6, 618.3, 784.3, 640               | 619.5, 588.4, 583.3, 590.9             |    631.3 |   589.65 |    -39.5 |  -41.65 |   -6.6% |
| depth-saves    | wins      | 1, 0, 3, 0                             | 0, 1, 1, 1                             |      0.5 |        1 |        0 |     0.5 |    100% |
| depth-saves    | equal     | 3, 3, 3, 3                             | 3, 3, 3, 3                             |        3 |        3 |        0 |       0 |      0% |

</details>

<details>
<summary>HDR image and histogram</summary>

Each paced and continuous case has 40 opportunities. Pooled mode rows sum feedback and take medians of the case percentiles. The `hz` rows use the separate one-second equal-span trajectory, actual distinct inputs and independently deduplicated image and histogram updates. Late responses are outside that second.

| Case                        | Metric     | B runs                         | A runs                         |       B |       A | Paired Δ |     Δ |     Δ % |
| --------------------------- | ---------- | ------------------------------ | ------------------------------ | ------: | ------: | -------: | ----: | ------: |
| paced-fit-Exposure          | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Exposure          | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Exposure          | p50        | 42, 42.7, 44.15, 43            | 41.8, 42.75, 43.15, 42.35      |   42.85 |   42.55 |    -0.43 |  -0.3 |   -0.7% |
| paced-fit-Exposure          | p95        | 46.4, 46.8, 49.3, 50.2         | 44.1, 44.1, 49, 50.1           |   48.05 |   46.55 |     -1.3 |  -1.5 |  -3.12% |
| paced-fit-Exposure          | curve95    | 46.4, 46.8, 49.3, 50.2         | 44.1, 44.1, 49, 50.1           |   48.05 |   46.55 |     -1.3 |  -1.5 |  -3.12% |
| paced-fit-Exposure          | refine     | 16.9, 17.8, 26.2, 17.5         | 17.2, 17.7, 34.3, 17.1         |   17.65 |   17.45 |      0.1 |  -0.2 |  -1.13% |
| paced-fit-Exposure          | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-fit-Exposure     | images     | 11, 9, 10, 11                  | 10, 10, 10, 10                 |    10.5 |      10 |     -0.5 |  -0.5 |  -4.76% |
| continuous-fit-Exposure     | curves     | 11, 9, 10, 11                  | 10, 10, 10, 10                 |    10.5 |      10 |     -0.5 |  -0.5 |  -4.76% |
| continuous-fit-Exposure     | p50        | 56.1, 62.5, 58.05, 53.8        | 63.45, 54, 59.65, 55.45        |   57.08 |   57.55 |     1.63 |  0.47 |   0.82% |
| continuous-fit-Exposure     | p95        | 74.9, 83.2, 68.7, 84.5         | 74.5, 73.3, 71.5, 65.8         |   79.05 |    72.4 |    -5.15 | -6.65 |  -8.41% |
| continuous-fit-Exposure     | curve95    | 74.9, 83.2, 68.7, 84.5         | 74.5, 73.3, 71.5, 67.2         |   79.05 |    72.4 |    -5.15 | -6.65 |  -8.41% |
| continuous-fit-Exposure     | refine     | 10.1, 18.9, 15.5, 10.5         | 16.9, 17.9, 10.7, 16.8         |      13 |   16.85 |     2.65 |  3.85 |  29.62% |
| continuous-fit-Exposure     | drain      | 48.6, 37.9, 51.6, 61.2         | 60.9, 41.3, 58.9, 36.5         |    50.1 |    50.1 |     5.35 |     0 |      0% |
| continuous-fit-Exposure     | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-fit-Contrast          | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Contrast          | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Contrast          | p50        | 41.9, 42.1, 42.1, 42.1         | 42, 42.15, 42.75, 41.9         |    42.1 |   42.08 |     0.08 | -0.02 |  -0.05% |
| paced-fit-Contrast          | p95        | 43.9, 43.7, 43.7, 43.7         | 44, 47.6, 47.6, 43             |    43.7 |    45.8 |        2 |   2.1 |   4.81% |
| paced-fit-Contrast          | curve95    | 43.9, 43.7, 43.7, 43.7         | 44, 47.6, 47.6, 43             |    43.7 |    45.8 |        2 |   2.1 |   4.81% |
| paced-fit-Contrast          | refine     | 16.9, 17.5, 17.1, 15.2         | 17.2, 16.5, 15.4, 17.1         |      17 |    16.8 |    -0.35 |  -0.2 |  -1.18% |
| paced-fit-Contrast          | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-fit-Contrast     | images     | 10, 11, 11, 10                 | 10, 10, 10, 10                 |    10.5 |      10 |     -0.5 |  -0.5 |  -4.76% |
| continuous-fit-Contrast     | curves     | 10, 11, 11, 10                 | 10, 10, 10, 10                 |    10.5 |      10 |     -0.5 |  -0.5 |  -4.76% |
| continuous-fit-Contrast     | p50        | 53.4, 52.9, 54.8, 56.15        | 56, 55.1, 56.5, 52.05          |    54.1 |   55.55 |     1.95 |  1.45 |   2.68% |
| continuous-fit-Contrast     | p95        | 57.2, 81.7, 56.8, 81.7         | 83.3, 65, 71.9, 64             |   69.45 |   68.45 |     -0.8 |    -1 |  -1.44% |
| continuous-fit-Contrast     | curve95    | 57.2, 81.7, 56.8, 81.7         | 83.3, 65, 80.5, 75.8           |   69.45 |   78.15 |      8.9 |   8.7 |  12.53% |
| continuous-fit-Contrast     | refine     | 10.7, 17.4, 17.4, 17.9         | 10.1, 17.1, 17.5, 17.1         |    17.4 |    17.1 |    -0.45 |  -0.3 |  -1.72% |
| continuous-fit-Contrast     | drain      | 35.7, 60.7, 46.1, 47.4         | 51.1, 53.5, 54.7, 45.4         |   46.75 |    52.3 |      3.3 |  5.55 |  11.87% |
| continuous-fit-Contrast     | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-fit-Highlights        | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Highlights        | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Highlights        | p50        | 42.1, 42.1, 42, 42             | 42.15, 42, 42.1, 42            |   42.05 |   42.05 |     0.03 |     0 |      0% |
| paced-fit-Highlights        | p95        | 46, 46.6, 43.3, 43.7           | 44.2, 43.8, 43, 43.6           |   44.85 |    43.7 |    -1.05 | -1.15 |  -2.56% |
| paced-fit-Highlights        | curve95    | 46, 46.6, 43.3, 43.7           | 44.2, 43.8, 43, 43.6           |   44.85 |    43.7 |    -1.05 | -1.15 |  -2.56% |
| paced-fit-Highlights        | refine     | 26.9, 19.7, 25.7, 16.6         | 33.6, 16.7, 17.1, 16.7         |    22.7 |    16.9 |    -1.45 |  -5.8 | -25.55% |
| paced-fit-Highlights        | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-fit-Highlights   | images     | 10, 10, 10, 10                 | 11, 10, 11, 10                 |      10 |    10.5 |      0.5 |   0.5 |      5% |
| continuous-fit-Highlights   | curves     | 10, 10, 10, 10                 | 11, 10, 11, 10                 |      10 |    10.5 |      0.5 |   0.5 |      5% |
| continuous-fit-Highlights   | p50        | 55.25, 54.75, 55.4, 53.85      | 54.2, 54.75, 50.3, 51.6        |      55 |    52.9 |    -1.65 |  -2.1 |  -3.82% |
| continuous-fit-Highlights   | p95        | 73.1, 68, 65.3, 66             | 66.9, 67, 55.7, 55.7           |      67 |    61.3 |     -7.9 |  -5.7 |  -8.51% |
| continuous-fit-Highlights   | curve95    | 73.1, 68, 65.3, 66             | 66.9, 69.5, 59.1, 57.7         |      67 |      63 |     -6.2 |    -4 |  -5.97% |
| continuous-fit-Highlights   | refine     | 17.3, 18, 10.4, 10.6           | 16.7, 9.9, 16.9, 16.6          |   13.95 |   16.65 |      2.7 |   2.7 |  19.35% |
| continuous-fit-Highlights   | drain      | 54.5, 36.7, 53.1, 35.1         | 61.6, 45.6, 45.5, 36.9         |    44.9 |   45.55 |     4.45 |  0.65 |   1.45% |
| continuous-fit-Highlights   | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-fit-Shadows           | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Shadows           | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Shadows           | p50        | 42.2, 42, 42, 42               | 42.05, 41.95, 42.1, 42.1       |      42 |   42.08 |     0.03 |  0.08 |   0.19% |
| paced-fit-Shadows           | p95        | 44.1, 43.5, 43, 43.9           | 44.1, 50.4, 42.6, 43.2         |    43.7 |   43.65 |     -0.2 | -0.05 |  -0.11% |
| paced-fit-Shadows           | curve95    | 44.1, 43.5, 43, 43.9           | 44.1, 50.4, 42.6, 43.2         |    43.7 |   43.65 |     -0.2 | -0.05 |  -0.11% |
| paced-fit-Shadows           | refine     | 16.6, 18.2, 25.2, 16.5         | 25.4, 27.2, 16.2, 17.1         |    17.4 |   21.25 |      4.7 |  3.85 |  22.13% |
| paced-fit-Shadows           | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-fit-Shadows      | images     | 10, 10, 10, 10                 | 10, 10, 10, 10                 |      10 |      10 |        0 |     0 |      0% |
| continuous-fit-Shadows      | curves     | 10, 10, 10, 10                 | 10, 10, 10, 10                 |      10 |      10 |        0 |     0 |      0% |
| continuous-fit-Shadows      | p50        | 52.7, 55.1, 54.9, 52           | 55.5, 51.7, 52.6, 56.25        |    53.8 |   54.05 |     0.25 |  0.25 |   0.46% |
| continuous-fit-Shadows      | p95        | 55.5, 56.5, 83, 59.9           | 82.3, 63.8, 82.4, 78.3         |    58.2 |    80.3 |    12.85 |  22.1 |  37.97% |
| continuous-fit-Shadows      | curve95    | 55.5, 68.2, 83, 59.9           | 82.3, 63.8, 82.4, 78.3         |   64.05 |    80.3 |      8.9 | 16.25 |  25.37% |
| continuous-fit-Shadows      | refine     | 17.9, 17.2, 16.7, 16.8         | 12.9, 10.5, 16.5, 16.9         |      17 |    14.7 |     -2.6 |  -2.3 | -13.53% |
| continuous-fit-Shadows      | drain      | 36, 45.4, 42.6, 37.5           | 50.2, 44, 46.2, 55.6           |   40.05 |    48.2 |      8.9 |  8.15 |  20.35% |
| continuous-fit-Shadows      | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-fit-Whites            | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Whites            | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Whites            | p50        | 42, 42.1, 42.1, 42.05          | 42.1, 42.05, 42.1, 42          |   42.08 |   42.08 |    -0.03 |     0 |      0% |
| paced-fit-Whites            | p95        | 43.5, 43.6, 43.7, 43.4         | 44.9, 43.3, 43.9, 42.4         |   43.55 |    43.6 |    -0.05 |  0.05 |   0.11% |
| paced-fit-Whites            | curve95    | 43.5, 43.6, 43.7, 43.4         | 44.9, 43.3, 43.9, 42.4         |   43.55 |    43.6 |    -0.05 |  0.05 |   0.11% |
| paced-fit-Whites            | refine     | 16.5, 17.4, 16.6, 16.7         | 25.4, 15.7, 16.7, 24.8         |   16.65 |   20.75 |      4.1 |   4.1 |  24.62% |
| paced-fit-Whites            | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-fit-Whites       | images     | 11, 10, 10, 10                 | 10, 10, 10, 10                 |      10 |      10 |        0 |     0 |      0% |
| continuous-fit-Whites       | curves     | 11, 10, 10, 10                 | 10, 10, 10, 10                 |      10 |      10 |        0 |     0 |      0% |
| continuous-fit-Whites       | p50        | 50.3, 55.25, 54.5, 54.15       | 56.05, 54.5, 52.55, 54.7       |   54.33 |    54.6 |     -0.1 |  0.27 |    0.5% |
| continuous-fit-Whites       | p95        | 56.9, 67.5, 55.8, 55.3         | 59, 66.4, 54.8, 63.5           |   56.35 |   61.25 |     0.55 |   4.9 |    8.7% |
| continuous-fit-Whites       | curve95    | 56.9, 67.5, 55.8, 55.3         | 59, 66.4, 54.8, 63.5           |   56.35 |   61.25 |     0.55 |   4.9 |    8.7% |
| continuous-fit-Whites       | refine     | 16.4, 16.8, 17.6, 10.3         | 10.5, 16.2, 10.6, 17.1         |    16.6 |    13.4 |    -3.25 |  -3.2 | -19.28% |
| continuous-fit-Whites       | drain      | 45.5, 53.6, 36.6, 36.1         | 36.5, 45.6, 35.3, 45.6         |   41.05 |   41.05 |    -4.65 |     0 |      0% |
| continuous-fit-Whites       | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-fit-Blacks            | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Blacks            | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Blacks            | p50        | 42.1, 42, 42, 42.15            | 42, 42.1, 42, 42.1             |   42.05 |   42.05 |    -0.03 |     0 |      0% |
| paced-fit-Blacks            | p95        | 43.7, 43.5, 43.8, 45           | 43.6, 44.2, 43.4, 43.9         |   43.75 |   43.75 |    -0.25 |     0 |      0% |
| paced-fit-Blacks            | curve95    | 43.7, 43.5, 43.8, 45           | 43.6, 44.2, 43.4, 43.9         |   43.75 |   43.75 |    -0.25 |     0 |      0% |
| paced-fit-Blacks            | refine     | 16.6, 16.9, 17, 22             | 17.1, 15.4, 20.3, 16.7         |   16.95 |    16.9 |     -0.5 | -0.05 |  -0.29% |
| paced-fit-Blacks            | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-fit-Blacks       | images     | 10, 11, 10, 10                 | 10, 10, 10, 9                  |      10 |      10 |     -0.5 |     0 |      0% |
| continuous-fit-Blacks       | curves     | 10, 11, 9, 10                  | 10, 10, 10, 9                  |      10 |      10 |     -0.5 |     0 |      0% |
| continuous-fit-Blacks       | p50        | 49.7, 55.5, 54.35, 54          | 52.8, 55.2, 54.15, 55.4        |   54.17 |   54.67 |      0.6 |   0.5 |   0.92% |
| continuous-fit-Blacks       | p95        | 57.5, 77, 71.7, 56             | 84, 57.3, 55.6, 67             |    64.6 |   62.15 |    -2.55 | -2.45 |  -3.79% |
| continuous-fit-Blacks       | curve95    | 57.7, 77, 75.2, 56             | 84, 57.3, 55.6, 67             |   66.45 |   62.15 |     -4.3 |  -4.3 |  -6.47% |
| continuous-fit-Blacks       | refine     | 17.2, 17.2, 17.2, 16.8         | 15.7, 10.8, 17.1, 15.7         |    17.2 |    15.7 |     -1.3 |  -1.5 |  -8.72% |
| continuous-fit-Blacks       | drain      | 41, 50.2, 45, 36.8             | 45.8, 53, 36.8, 61.7           |      43 |    49.4 |      3.8 |   6.4 |  14.88% |
| continuous-fit-Blacks       | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-fit-Temperature       | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Temperature       | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Temperature       | p50        | 42.15, 41.9, 42, 42.15         | 41.7, 42.05, 42, 42.1          |   42.08 |   42.02 |    -0.03 | -0.06 |  -0.14% |
| paced-fit-Temperature       | p95        | 43.3, 43.6, 43.4, 43.7         | 43.9, 43.8, 43.7, 42.8         |    43.5 |   43.75 |     0.25 |  0.25 |   0.57% |
| paced-fit-Temperature       | curve95    | 43.3, 43.6, 43.4, 43.7         | 43.9, 43.8, 43.7, 42.8         |    43.5 |   43.75 |     0.25 |  0.25 |   0.57% |
| paced-fit-Temperature       | refine     | 17.9, 43.2, 17.6, 34.5         | 14.9, 26.8, 16.9, 34.8         |    26.2 |   21.85 |    -1.85 | -4.35 |  -16.6% |
| paced-fit-Temperature       | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-fit-Temperature  | images     | 10, 11, 10, 10                 | 10, 10, 10, 10                 |      10 |      10 |        0 |     0 |      0% |
| continuous-fit-Temperature  | curves     | 10, 11, 10, 10                 | 10, 10, 10, 10                 |      10 |      10 |        0 |     0 |      0% |
| continuous-fit-Temperature  | p50        | 47.55, 48, 47.8, 48.15         | 53.5, 47.35, 48.35, 47.35      |    47.9 |   47.85 |    -0.05 | -0.05 |   -0.1% |
| continuous-fit-Temperature  | p95        | 55.6, 56.5, 57.1, 64.8         | 59.2, 56.8, 55.4, 55.7         |    56.8 |   56.25 |     -0.7 | -0.55 |  -0.97% |
| continuous-fit-Temperature  | curve95    | 55.6, 56.5, 57.1, 64.8         | 59.2, 56.8, 58.1, 55.7         |    56.8 |   57.45 |     0.65 |  0.65 |   1.14% |
| continuous-fit-Temperature  | refine     | 17.2, 17.3, 16.1, 15.8         | 16.7, 16.7, 17.1, 16.4         |   16.65 |    16.7 |     0.05 |  0.05 |    0.3% |
| continuous-fit-Temperature  | drain      | 38.6, 49.1, 36.9, 39           | 55.3, 37.9, 36.7, 37.7         |    38.8 |    37.8 |    -0.75 |    -1 |  -2.58% |
| continuous-fit-Temperature  | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-fit-Tint              | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Tint              | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-fit-Tint              | p50        | 42.1, 42, 42.1, 42.1           | 42.05, 41.85, 41.95, 42        |    42.1 |   41.98 |    -0.13 | -0.12 |  -0.29% |
| paced-fit-Tint              | p95        | 43.8, 43, 42.5, 42.6           | 43.8, 43.9, 43.9, 43.4         |    42.8 |   43.85 |     0.85 |  1.05 |   2.45% |
| paced-fit-Tint              | curve95    | 43.8, 43, 42.5, 42.6           | 43.8, 43.9, 43.9, 43.4         |    42.8 |   43.85 |     0.85 |  1.05 |   2.45% |
| paced-fit-Tint              | refine     | 15.8, 16.8, 17.2, 16.9         | 16.5, 16.5, 15.7, 26.7         |   16.85 |    16.5 |      0.2 | -0.35 |  -2.08% |
| paced-fit-Tint              | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-fit-Tint         | images     | 10, 10, 10, 11                 | 10, 10, 10, 11                 |      10 |      10 |        0 |     0 |      0% |
| continuous-fit-Tint         | curves     | 10, 10, 10, 11                 | 10, 10, 10, 11                 |      10 |      10 |        0 |     0 |      0% |
| continuous-fit-Tint         | p50        | 53.65, 50.4, 52.1, 47.2        | 50.95, 47.25, 50.8, 47.7       |   51.25 |   49.25 |       -2 |    -2 |   -3.9% |
| continuous-fit-Tint         | p95        | 55, 55.4, 55.6, 65.7           | 86.8, 55.5, 66.4, 58.7         |    55.5 |   62.55 |     5.45 |  7.05 |   12.7% |
| continuous-fit-Tint         | curve95    | 55, 55.4, 55.6, 65.7           | 86.8, 55.5, 76.1, 58.7         |    55.5 |    67.4 |     10.3 |  11.9 |  21.44% |
| continuous-fit-Tint         | refine     | 16.9, 17.4, 17.2, 10.5         | 10.7, 17.1, 17, 17.5           |   17.05 |   17.05 |    -0.25 |     0 |      0% |
| continuous-fit-Tint         | drain      | 37.3, 37, 36.3, 61             | 38.6, 38.7, 38.2, 54.9         |   37.15 |   38.65 |      1.5 |   1.5 |   4.04% |
| continuous-fit-Tint         | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-100%-Exposure         | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Exposure         | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Exposure         | p50        | 33.7, 33.6, 33.7, 33.7         | 33.7, 33.7, 33.7, 33.7         |    33.7 |    33.7 |        0 |     0 |      0% |
| paced-100%-Exposure         | p95        | 34.4, 34.2, 35.3, 34.2         | 34.9, 34, 34.7, 34.9           |    34.3 |    34.8 |     0.15 |   0.5 |   1.46% |
| paced-100%-Exposure         | curve95    | 34.4, 34.2, 35.3, 34.2         | 34.9, 34, 34.7, 34.9           |    34.3 |    34.8 |     0.15 |   0.5 |   1.46% |
| paced-100%-Exposure         | refine     | 15.9, 17, 17.5, 16.1           | 18.2, 25.7, 16.8, 18.3         |   16.55 |   18.25 |     2.25 |   1.7 |  10.27% |
| paced-100%-Exposure         | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-100%-Exposure    | images     | 14, 14, 14, 14                 | 13, 14, 14, 14                 |      14 |      14 |        0 |     0 |      0% |
| continuous-100%-Exposure    | curves     | 14, 14, 13, 14                 | 13, 14, 14, 14                 |      14 |      14 |        0 |     0 |      0% |
| continuous-100%-Exposure    | p50        | 46.5, 46.8, 46.15, 46.25       | 47.1, 46.2, 46.8, 47.05        |   46.38 |   46.92 |     0.63 |  0.54 |   1.16% |
| continuous-100%-Exposure    | p95        | 55.1, 58.7, 57, 55             | 65, 64.1, 48.2, 47.9           |   56.05 |   56.15 |    -0.85 |   0.1 |   0.18% |
| continuous-100%-Exposure    | curve95    | 55.1, 58.7, 57, 55             | 65, 64.1, 48.2, 49             |   56.05 |   56.55 |     -0.3 |   0.5 |   0.89% |
| continuous-100%-Exposure    | refine     | 17.4, 17.5, 10.8, 16.9         | 17.2, 11, 17.1, 16.7           |   17.15 |    16.9 |     -0.2 | -0.25 |  -1.46% |
| continuous-100%-Exposure    | drain      | 28.1, 37.1, 36.1, 37.5         | 27.8, 35.7, 28.5, 29.2         |    36.6 |   28.85 |     -4.5 | -7.75 | -21.17% |
| continuous-100%-Exposure    | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-100%-Contrast         | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Contrast         | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Contrast         | p50        | 33.7, 33.75, 33.7, 33.7        | 33.6, 33.7, 33.7, 33.7         |    33.7 |    33.7 |    -0.03 |     0 |      0% |
| paced-100%-Contrast         | p95        | 35.3, 35.4, 34, 35.1           | 35, 35.2, 35.1, 35.4           |    35.2 |   35.15 |     0.05 | -0.05 |  -0.14% |
| paced-100%-Contrast         | curve95    | 35.3, 35.4, 34, 35.1           | 35, 35.2, 35.1, 35.4           |    35.2 |   35.15 |     0.05 | -0.05 |  -0.14% |
| paced-100%-Contrast         | refine     | 16.3, 17.6, 16.6, 41.3         | 16.9, 17.5, 17.5, 17           |    17.1 |   17.25 |     0.25 |  0.15 |   0.88% |
| paced-100%-Contrast         | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-100%-Contrast    | images     | 13, 14, 14, 14                 | 14, 14, 14, 14                 |      14 |      14 |        0 |     0 |      0% |
| continuous-100%-Contrast    | curves     | 11, 13, 14, 12                 | 11, 13, 13, 14                 |    12.5 |      13 |        0 |   0.5 |      4% |
| continuous-100%-Contrast    | p50        | 46.5, 44.5, 46.65, 46.65       | 47.05, 47.35, 46.1, 46.8       |   46.58 |   46.92 |     0.35 |  0.34 |   0.73% |
| continuous-100%-Contrast    | p95        | 69.1, 55.1, 47.9, 56.3         | 56.7, 63.4, 59.9, 54.6         |    55.7 |    58.3 |      3.3 |   2.6 |   4.67% |
| continuous-100%-Contrast    | curve95    | 61.7, 55.1, 47.9, 56.3         | 56.7, 63.4, 49.3, 54.6         |    55.7 |   55.65 |    -0.15 | -0.05 |  -0.09% |
| continuous-100%-Contrast    | refine     | 17.5, 17.7, 17.6, 17.8         | 16.8, 17.8, 16.2, 17.3         |   17.65 |   17.05 |     -0.6 |  -0.6 |   -3.4% |
| continuous-100%-Contrast    | drain      | 27.4, 38.2, 36.7, 28.5         | 27.1, 27.4, 32.4, 26.4         |    32.6 |   27.25 |     -3.2 | -5.35 | -16.41% |
| continuous-100%-Contrast    | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-100%-Highlights       | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Highlights       | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Highlights       | p50        | 33.7, 33.7, 33.7, 33.75        | 33.7, 33.7, 33.7, 33.7         |    33.7 |    33.7 |        0 |     0 |      0% |
| paced-100%-Highlights       | p95        | 35.4, 34.6, 35.2, 34.9         | 35.3, 34, 35.1, 33.9           |   35.05 |   34.55 |    -0.35 |  -0.5 |  -1.43% |
| paced-100%-Highlights       | curve95    | 35.4, 34.6, 35.2, 34.9         | 35.3, 34, 35.1, 33.9           |   35.05 |   34.55 |    -0.35 |  -0.5 |  -1.43% |
| paced-100%-Highlights       | refine     | 16.8, 15.1, 17.1, 16           | 17.7, 16.8, 16.9, 16.6         |    16.4 |   16.85 |     0.75 |  0.45 |   2.74% |
| paced-100%-Highlights       | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-100%-Highlights  | images     | 14, 14, 13, 14                 | 14, 15, 14, 13                 |      14 |      14 |      0.5 |     0 |      0% |
| continuous-100%-Highlights  | curves     | 14, 14, 13, 14                 | 14, 13, 13, 13                 |      14 |      13 |     -0.5 |    -1 |  -7.14% |
| continuous-100%-Highlights  | p50        | 45.95, 47.5, 46.8, 46.1        | 47.65, 46, 47.05, 47.2         |   46.45 |   47.13 |     0.68 |  0.68 |   1.46% |
| continuous-100%-Highlights  | p95        | 62.7, 58.4, 72.7, 48.2         | 64.2, 55.8, 48.2, 70.5         |   60.55 |      60 |    -0.55 | -0.55 |  -0.91% |
| continuous-100%-Highlights  | curve95    | 62.7, 58.4, 72.7, 48.2         | 64.2, 55.8, 50.4, 70.5         |   60.55 |      60 |    -0.55 | -0.55 |  -0.91% |
| continuous-100%-Highlights  | refine     | 17.8, 17.2, 17.1, 15.6         | 10.6, 17.9, 17.6, 17.9         |   17.15 |   17.75 |      0.6 |   0.6 |    3.5% |
| continuous-100%-Highlights  | drain      | 38, 28.2, 36.7, 29.6           | 36.3, 36.9, 28.4, 33.2         |   33.15 |   34.75 |     0.95 |   1.6 |   4.83% |
| continuous-100%-Highlights  | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-100%-Shadows          | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Shadows          | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Shadows          | p50        | 33.7, 33.7, 33.8, 33.7         | 33.65, 33.7, 33.7, 33.7        |    33.7 |    33.7 |    -0.03 |     0 |      0% |
| paced-100%-Shadows          | p95        | 35.4, 34.8, 34.2, 34.8         | 35, 34.8, 34.3, 35.3           |    34.8 |    34.9 |     0.05 |   0.1 |   0.29% |
| paced-100%-Shadows          | curve95    | 35.4, 34.8, 34.2, 34.8         | 35, 34.8, 34.3, 35.3           |    34.8 |    34.9 |     0.05 |   0.1 |   0.29% |
| paced-100%-Shadows          | refine     | 17.5, 17.8, 17.3, 17.1         | 17.5, 17.2, 16.8, 17           |    17.4 |    17.1 |     -0.3 |  -0.3 |  -1.72% |
| paced-100%-Shadows          | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-100%-Shadows     | images     | 15, 14, 14, 14                 | 15, 13, 14, 14                 |      14 |      14 |        0 |     0 |      0% |
| continuous-100%-Shadows     | curves     | 15, 13, 14, 14                 | 15, 11, 14, 14                 |      14 |      14 |        0 |     0 |      0% |
| continuous-100%-Shadows     | p50        | 46.2, 46.3, 46.95, 46.2        | 46.8, 47.3, 46.65, 46.65       |   46.25 |   46.72 |     0.53 |  0.47 |   1.02% |
| continuous-100%-Shadows     | p95        | 56.4, 48.8, 48.2, 66.1         | 55, 68.7, 74.8, 49.1           |    52.6 |   61.85 |     9.25 |  9.25 |  17.59% |
| continuous-100%-Shadows     | curve95    | 56.4, 48.8, 48.2, 66.1         | 55, 63.7, 74.8, 49.3           |    52.6 |   59.35 |     6.75 |  6.75 |  12.83% |
| continuous-100%-Shadows     | refine     | 17.2, 18, 10.9, 11.8           | 18.4, 17.1, 17.6, 16.1         |    14.5 |   17.35 |     2.75 |  2.85 |  19.66% |
| continuous-100%-Shadows     | drain      | 36.7, 29.7, 25.7, 35.9         | 35.8, 29.7, 37.8, 29.7         |    32.8 |   32.75 |    -0.45 | -0.05 |  -0.15% |
| continuous-100%-Shadows     | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-100%-Whites           | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Whites           | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Whites           | p50        | 33.7, 33.6, 33.7, 33.7         | 33.65, 33.7, 33.8, 33.7        |    33.7 |    33.7 |     0.05 |     0 |      0% |
| paced-100%-Whites           | p95        | 33.9, 34.8, 34.5, 34.8         | 34.8, 35.6, 34.9, 35.3         |   34.65 |    35.1 |     0.65 |  0.45 |    1.3% |
| paced-100%-Whites           | curve95    | 33.9, 34.8, 34.5, 34.8         | 34.8, 35.6, 34.9, 35.3         |   34.65 |    35.1 |     0.65 |  0.45 |    1.3% |
| paced-100%-Whites           | refine     | 16.8, 14.9, 17.4, 19.4         | 26.6, 16.5, 16, 16.6           |    17.1 |   16.55 |      0.1 | -0.55 |  -3.22% |
| paced-100%-Whites           | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-100%-Whites      | images     | 14, 14, 14, 14                 | 14, 14, 15, 14                 |      14 |      14 |        0 |     0 |      0% |
| continuous-100%-Whites      | curves     | 14, 14, 14, 13                 | 14, 14, 15, 14                 |      14 |      14 |      0.5 |     0 |      0% |
| continuous-100%-Whites      | p50        | 47.1, 46.85, 46.65, 47.15      | 43.3, 46.2, 46.1, 46.45        |   46.98 |   46.15 |    -0.68 | -0.83 |  -1.77% |
| continuous-100%-Whites      | p95        | 75.2, 73.6, 73, 48.1           | 61.6, 48, 56.6, 50.8           |    73.3 |    53.7 |      -15 | -19.6 | -26.74% |
| continuous-100%-Whites      | curve95    | 75.2, 73.6, 73, 48.1           | 61.6, 48, 56.6, 50.8           |    73.3 |    53.7 |      -15 | -19.6 | -26.74% |
| continuous-100%-Whites      | refine     | 16.2, 16.6, 16.5, 14.9         | 17.7, 14.7, 17.5, 14.2         |   16.35 |    16.1 |     0.15 | -0.25 |  -1.53% |
| continuous-100%-Whites      | drain      | 36.4, 29.6, 43.9, 29.8         | 35.4, 28.8, 37.5, 25           |    33.1 |    32.1 |     -2.9 |    -1 |  -3.02% |
| continuous-100%-Whites      | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-100%-Blacks           | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Blacks           | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Blacks           | p50        | 33.75, 33.6, 33.8, 33.7        | 33.6, 33.7, 33.7, 33.5         |   33.73 |   33.65 |    -0.13 | -0.08 |  -0.24% |
| paced-100%-Blacks           | p95        | 34.6, 35.3, 35.3, 35.1         | 34.3, 35.5, 34.6, 35.4         |    35.2 |      35 |    -0.05 |  -0.2 |  -0.57% |
| paced-100%-Blacks           | curve95    | 34.6, 35.3, 35.3, 35.1         | 34.3, 35.5, 34.6, 35.4         |    35.2 |      35 |    -0.05 |  -0.2 |  -0.57% |
| paced-100%-Blacks           | refine     | 15.3, 17.3, 17.7, 17.9         | 26.6, 16.9, 17.2, 41           |    17.5 |    21.9 |     5.45 |   4.4 |  25.14% |
| paced-100%-Blacks           | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-100%-Blacks      | images     | 14, 15, 14, 15                 | 14, 13, 13, 14                 |    14.5 |    13.5 |       -1 |    -1 |   -6.9% |
| continuous-100%-Blacks      | curves     | 13, 15, 13, 15                 | 14, 10, 13, 14                 |      14 |    13.5 |     -0.5 |  -0.5 |  -3.57% |
| continuous-100%-Blacks      | p50        | 46.7, 45.9, 46.75, 46.8        | 47.25, 46.9, 46.8, 46.7        |   46.73 |   46.85 |      0.3 |  0.12 |   0.26% |
| continuous-100%-Blacks      | p95        | 49.1, 47.5, 54.4, 63.6         | 49.4, 67, 73.5, 52.2           |   51.75 |    59.6 |      9.7 |  7.85 |  15.17% |
| continuous-100%-Blacks      | curve95    | 49.1, 47.5, 54.4, 63.6         | 50.3, 54.1, 73.5, 52.2         |   51.75 |   53.15 |      3.9 |   1.4 |   2.71% |
| continuous-100%-Blacks      | refine     | 17.7, 18.2, 18.2, 17.4         | 18.2, 17.9, 16.6, 17.6         |   17.95 |   17.75 |    -0.05 |  -0.2 |  -1.11% |
| continuous-100%-Blacks      | drain      | 28.5, 36.4, 28.3, 44.3         | 35.8, 27.7, 27.8, 25.4         |   32.45 |   27.75 |     -4.6 |  -4.7 | -14.48% |
| continuous-100%-Blacks      | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-100%-Temperature      | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Temperature      | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Temperature      | p50        | 33.6, 33.6, 33.45, 33.6        | 25.85, 33.6, 33.7, 33.7        |    33.6 |   33.65 |     0.05 |  0.05 |   0.15% |
| paced-100%-Temperature      | p95        | 34.1, 34.6, 35.3, 34           | 33.6, 34.4, 34.2, 34           |   34.35 |    34.1 |    -0.35 | -0.25 |  -0.73% |
| paced-100%-Temperature      | curve95    | 34.1, 34.6, 35.3, 34           | 33.6, 34.4, 34.2, 34           |   34.35 |    34.1 |    -0.35 | -0.25 |  -0.73% |
| paced-100%-Temperature      | refine     | 33.9, 41.5, 18.7, 33.4         | 41.5, 17.4, 33.7, 17           |   33.65 |   25.55 |     -4.4 |  -8.1 | -24.07% |
| paced-100%-Temperature      | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-100%-Temperature | images     | 14, 14, 14, 15                 | 14, 14, 15, 14                 |      14 |      14 |        0 |     0 |      0% |
| continuous-100%-Temperature | curves     | 14, 14, 14, 15                 | 14, 14, 15, 14                 |      14 |      14 |        0 |     0 |      0% |
| continuous-100%-Temperature | p50        | 46.55, 45.55, 45.35, 42.3      | 44.15, 46.55, 41.2, 43.8       |   45.45 |   43.97 |     -0.7 | -1.48 |  -3.26% |
| continuous-100%-Temperature | p95        | 47.1, 48.9, 47.6, 48.9         | 47.8, 50.6, 49.3, 48.3         |   48.25 |    48.8 |      1.2 |  0.55 |   1.14% |
| continuous-100%-Temperature | curve95    | 47.1, 50.2, 47.6, 50.4         | 51.7, 50.6, 49.4, 48.3         |    48.9 |      50 |      1.1 |   1.1 |   2.25% |
| continuous-100%-Temperature | refine     | 17, 17.7, 15.8, 17.9           | 18.9, 15.6, 17.4, 17.3         |   17.35 |   17.35 |      0.5 |     0 |      0% |
| continuous-100%-Temperature | drain      | 29, 28.3, 29.1, 38.1           | 29, 30.6, 43.7, 28.8           |   29.05 |    29.8 |     1.15 |  0.75 |   2.58% |
| continuous-100%-Temperature | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced-100%-Tint             | images     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Tint             | curves     | 40, 40, 40, 40                 | 40, 40, 40, 40                 |      40 |      40 |        0 |     0 |      0% |
| paced-100%-Tint             | p50        | 33.7, 33.7, 33.7, 33.75        | 33.7, 33.7, 33.7, 33.8         |    33.7 |    33.7 |        0 |     0 |      0% |
| paced-100%-Tint             | p95        | 34.5, 34.8, 35.4, 35.1         | 35.2, 34.4, 35.4, 35.2         |   34.95 |    35.2 |     0.05 |  0.25 |   0.72% |
| paced-100%-Tint             | curve95    | 34.5, 34.8, 35.4, 35.1         | 35.2, 34.4, 35.4, 35.2         |   34.95 |    35.2 |     0.05 |  0.25 |   0.72% |
| paced-100%-Tint             | refine     | 17.1, 17.7, 41.1, 18.8         | 18.4, 41.6, 17, 18.3           |   18.25 |   18.35 |      0.4 |   0.1 |   0.55% |
| paced-100%-Tint             | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous-100%-Tint        | images     | 13, 13, 14, 16                 | 15, 14, 15, 13                 |    13.5 |    14.5 |        1 |     1 |   7.41% |
| continuous-100%-Tint        | curves     | 13, 13, 14, 16                 | 15, 14, 15, 13                 |    13.5 |    14.5 |        1 |     1 |   7.41% |
| continuous-100%-Tint        | p50        | 46.9, 41.3, 46.4, 38.6         | 42, 41.35, 39.6, 45.1          |   43.85 |   41.67 |    -2.43 | -2.18 |  -4.97% |
| continuous-100%-Tint        | p95        | 67.1, 55.9, 63.4, 46.6         | 64.5, 47.7, 47.7, 62.9         |   59.65 |    55.3 |     -5.4 | -4.35 |  -7.29% |
| continuous-100%-Tint        | curve95    | 67.1, 55.9, 63.4, 46.6         | 64.5, 47.7, 50.2, 62.9         |   59.65 |   56.55 |     -5.4 |  -3.1 |   -5.2% |
| continuous-100%-Tint        | refine     | 14.8, 15.3, 17.8, 17.6         | 15.1, 16.5, 17.8, 18.1         |   16.45 |   17.15 |      0.4 |   0.7 |   4.26% |
| continuous-100%-Tint        | drain      | 28.6, 29.2, 28.8, 37           | 37.9, 28.5, 29.1, 29           |      29 |   29.05 |     -0.2 |  0.05 |   0.17% |
| continuous-100%-Tint        | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced                       | n          | 16, 16, 16, 16                 | 16, 16, 16, 16                 |      16 |      16 |        0 |     0 |      0% |
| paced                       | images     | 640, 640, 640, 640             | 640, 640, 640, 640             |     640 |     640 |        0 |     0 |      0% |
| paced                       | curves     | 640, 640, 640, 640             | 640, 640, 640, 640             |     640 |     640 |        0 |     0 |      0% |
| paced                       | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| paced                       | p95        | 39.35, 39.2, 38.95, 38.85      | 39.45, 39.45, 39, 38.9         |   39.08 |   39.23 |     0.08 |  0.15 |   0.38% |
| paced                       | curve95    | 39.35, 39.2, 38.95, 38.85      | 39.45, 39.45, 39, 38.9         |   39.08 |   39.23 |     0.08 |  0.15 |   0.38% |
| paced                       | refine     | 16.8, 17.55, 17.45, 17.3       | 17.95, 17.05, 16.9, 17.1       |   17.38 |   17.08 |    -0.35 |  -0.3 |  -1.73% |
| continuous                  | n          | 16, 16, 16, 16                 | 16, 16, 16, 16                 |      16 |      16 |        0 |     0 |      0% |
| continuous                  | images     | 193, 194, 192, 198             | 194, 191, 195, 190             |   193.5 |   192.5 |       -1 |    -1 |  -0.52% |
| continuous                  | curves     | 190, 192, 189, 195             | 191, 183, 193, 190             |     191 |   190.5 |       -2 |  -0.5 |  -0.26% |
| continuous                  | passed     | 0, 0, 0, 0                     | 0, 0, 0, 0                     |       0 |       0 |        0 |     0 |       — |
| continuous                  | p95        | 57.05, 57.45, 57.05, 58.1      | 64.35, 63.6, 56.15, 57.2       |   57.25 |    60.4 |     2.63 |  3.15 |    5.5% |
| continuous                  | curve95    | 57.05, 58.55, 57.05, 58.1      | 64.35, 60.35, 57.35, 58.2      |   57.58 |   59.28 |     1.05 |   1.7 |   2.95% |
| continuous                  | refine     | 17.2, 17.4, 16.9, 16.3         | 16.7, 16.6, 17.1, 17           |   17.05 |   16.85 |    -0.15 |  -0.2 |  -1.17% |
| hz60-fit                    | inputs     | 60, 60, 60, 60                 | 60, 60, 60, 60                 |      60 |      60 |        0 |     0 |      0% |
| hz60-fit                    | images     | 33, 33, 33, 33                 | 33, 33, 33, 32                 |      33 |      33 |        0 |     0 |      0% |
| hz60-fit                    | curves     | 33, 33, 33, 33                 | 33, 33, 33, 32                 |      33 |      33 |        0 |     0 |      0% |
| hz60-fit                    | lateImages | 1, 1, 2, 1                     | 1, 1, 1, 1                     |       1 |       1 |        0 |     0 |      0% |
| hz60-fit                    | lateCurves | 1, 1, 2, 1                     | 1, 0, 1, 1                     |       1 |       1 |     -0.5 |     0 |      0% |
| hz60-fit                    | drain      | 50.9, 33.6, 39.5, 49.2         | 25.3, 26.2, 50.4, 33.5         |   44.35 |   29.85 |   -11.55 | -14.5 | -32.69% |
| hz60-fit                    | release    | 1007.8, 1000.6, 1011.4, 1000.6 | 1000.8, 1008.6, 1000.4, 1009   |  1004.2 |  1004.7 |      0.5 |   0.5 |   0.05% |
| hz60-fit                    | firstEv    | -3, -3, -3, -3                 | -3, -3, -3, -3                 |      -3 |      -3 |        0 |     0 |      0% |
| hz60-fit                    | lastEv     | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |     0 |      0% |
| hz120-fit                   | inputs     | 90, 100, 95, 120               | 101, 93, 92, 99                |    97.5 |      96 |       -5 |  -1.5 |  -1.54% |
| hz120-fit                   | images     | 33, 32, 32, 32                 | 33, 32, 32, 32                 |      32 |      32 |        0 |     0 |      0% |
| hz120-fit                   | curves     | 33, 32, 32, 32                 | 33, 32, 32, 32                 |      32 |      32 |        0 |     0 |      0% |
| hz120-fit                   | lateImages | 2, 2, 3, 3                     | 2, 2, 2, 2                     |     2.5 |       2 |     -0.5 |  -0.5 |    -20% |
| hz120-fit                   | lateCurves | 2, 2, 3, 3                     | 2, 2, 2, 2                     |     2.5 |       2 |     -0.5 |  -0.5 |    -20% |
| hz120-fit                   | drain      | 58.7, 34.2, 58.8, 57.5         | 35.5, 41.8, 50.6, 41.2         |    58.1 |    41.5 |   -12.25 | -16.6 | -28.57% |
| hz120-fit                   | release    | 1000.3, 1000.6, 1000.7, 1002.3 | 1007.3, 1000.6, 1000.4, 1009.6 | 1000.65 | 1003.95 |      3.5 |   3.3 |   0.33% |
| hz120-fit                   | firstEv    | -3, -3, -3, -3                 | -3, -3, -3, -3                 |      -3 |      -3 |        0 |     0 |      0% |
| hz120-fit                   | lastEv     | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |     0 |      0% |
| hz60-100%                   | inputs     | 60, 60, 60, 60                 | 60, 60, 60, 60                 |      60 |      60 |        0 |     0 |      0% |
| hz60-100%                   | images     | 48, 47, 47, 47                 | 47, 47, 48, 48                 |      47 |    47.5 |      0.5 |   0.5 |   1.06% |
| hz60-100%                   | curves     | 48, 47, 47, 47                 | 47, 47, 48, 48                 |      47 |    47.5 |      0.5 |   0.5 |   1.06% |
| hz60-100%                   | lateImages | 2, 2, 2, 2                     | 1, 1, 1, 2                     |       2 |       1 |       -1 |    -1 |    -50% |
| hz60-100%                   | lateCurves | 2, 2, 2, 2                     | 1, 1, 1, 2                     |       2 |       1 |       -1 |    -1 |    -50% |
| hz60-100%                   | drain      | 25.8, 32.3, 32.6, 17.2         | 41.6, 17.9, 16.8, 34.7         |   29.05 |    26.3 |      0.7 | -2.75 |  -9.47% |
| hz60-100%                   | release    | 1007.7, 1001.3, 1001.6, 1008.9 | 1000.5, 1001.5, 1009.4, 1007.9 | 1004.65 |  1004.7 |     -0.4 |  0.05 |      0% |
| hz60-100%                   | firstEv    | -3, -3, -3, -3                 | -3, -3, -3, -3                 |      -3 |      -3 |        0 |     0 |      0% |
| hz60-100%                   | lastEv     | 3, 3, 3, 3                     | 3, 3, 3, 3                     |       3 |       3 |        0 |     0 |      0% |
| hz120-100%                  | inputs     | 90, 92, 95, 99                 | 115, 87, 89, 94                |    93.5 |    91.5 |       -5 |    -2 |  -2.14% |
| hz120-100%                  | images     | 48, 47, 47, 46                 | 45, 48, 47, 47                 |      47 |      47 |      0.5 |     0 |      0% |
| hz120-100%                  | curves     | 48, 47, 47, 46                 | 45, 48, 47, 47                 |      47 |      47 |      0.5 |     0 |      0% |
| hz120-100%                  | lateImages | 2, 3, 3, 2                     | 2, 2, 2, 2                     |     2.5 |       2 |     -0.5 |  -0.5 |    -20% |
| hz120-100%                  | lateCurves | 2, 3, 3, 2                     | 2, 2, 2, 2                     |     2.5 |       2 |     -0.5 |  -0.5 |    -20% |
| hz120-100%                  | drain      | 35.1, 33.2, 33.4, 32.2         | 33.2, 34.8, 42.2, 25           |    33.3 |      34 |    -0.15 |   0.7 |    2.1% |
| hz120-100%                  | release    | 1007.1, 1008.9, 1008.9, 1002.1 | 1002.2, 1007.6, 1000.8, 1009.4 |    1008 |  1004.9 |     -3.1 |  -3.1 |  -0.31% |
| hz120-100%                  | firstEv    | -3, -3, -3, -3                 | -3, -3, -3, -3                 |      -3 |      -3 |        0 |     0 |      0% |
| hz120-100%                  | lastEv     | 3, 3, 3, 3                     | 3, 3, 2.95, 3                  |       3 |       3 |        0 |     0 |      0% |

</details>

<details>
<summary>Original-size HDR export</summary>

Ten files per series per run. `first.` reports the first fresh worker, other stage times are medians. `gpuMiB` and `rssMiB` are the maximum managed GPU estimate and observed encoder RSS. The original source and full-size JPEG checks and hashing are outside the measured interval.

| Case                       | Metric                    | B runs                             | A runs                             |       B |       A | Paired Δ |      Δ |    Δ % |
| -------------------------- | ------------------------- | ---------------------------------- | ---------------------------------- | ------: | ------: | -------: | -----: | -----: |
| fresh-workers              | n                         | 10, 10, 10, 10                     | 10, 10, 10, 10                     |      10 |      10 |        0 |      0 |     0% |
| fresh-workers              | p50                       | 3029.87, 3047.49, 3040.42, 2977.95 | 3132.11, 3053.51, 3017.46, 3086.41 | 3035.14 | 3069.96 |    54.13 |  34.82 |  1.15% |
| fresh-workers              | p95                       | 3332.04, 3124.9, 3272.77, 3148.59  | 3270.09, 3372.03, 3075.93, 3342.04 | 3210.68 | 3306.07 |    65.75 |  95.39 |  2.97% |
| fresh-workers              | first                     | 3103.33, 3061.15, 3059.57, 3007.02 | 3270.09, 3069.42, 3040, 3342.04    | 3060.36 | 3169.76 |    87.52 |  109.4 |  3.57% |
| fresh-workers              | sourcePreparationMs       | 615.96, 622.3, 613.13, 616.13      | 634.01, 613.84, 613.57, 617.66     |  616.05 |  615.75 |     0.98 |   -0.3 | -0.05% |
| fresh-workers              | first.sourcePreparationMs | 631.54, 632.69, 625.97, 632.42     | 625.96, 613.75, 614.01, 840.64     |  631.98 |  619.99 |    -8.77 | -11.99 |  -1.9% |
| fresh-workers              | workerStartupMs           | 70.28, 71.83, 69.01, 69.6          | 75.31, 69.57, 69.42, 70.08         |   69.94 |   69.82 |     0.44 |  -0.12 | -0.17% |
| fresh-workers              | first.workerStartupMs     | 70.84, 73.24, 69.77, 72.71         | 66.56, 66.48, 68.91, 71.13         |   71.78 |   67.73 |    -2.93 |  -4.05 | -5.64% |
| fresh-workers              | gpuInitializeMs           | 52.19, 51.94, 51.86, 51.6          | 52.24, 52.65, 51.54, 52.51         |    51.9 |   52.38 |     0.38 |   0.48 |  0.92% |
| fresh-workers              | first.gpuInitializeMs     | 57.37, 54.36, 58.07, 51.7          | 52.46, 56.08, 53.4, 52.21          |   55.86 |   52.93 |    -2.08 |  -2.93 | -5.25% |
| fresh-workers              | gpuTilesMs                | 695.08, 699.67, 690.03, 692.95     | 710.54, 691.63, 693.27, 701.1      |  694.02 |  697.18 |      5.7 |   3.16 |  0.46% |
| fresh-workers              | first.gpuTilesMs          | 698.76, 708.72, 699.55, 685.28     | 700.96, 688.88, 701.66, 697.86     |  699.15 |  699.41 |     2.16 |   0.26 |  0.04% |
| fresh-workers              | gpuPackingMs              | 116.03, 130.11, 127.51, 116.41     | 118.32, 122.62, 137.6, 117.76      |  121.96 |  120.47 |     1.82 |  -1.49 | -1.22% |
| fresh-workers              | first.gpuPackingMs        | 136.84, 141.6, 137.18, 114.87      | 141.21, 118.09, 138.99, 113.72     |  137.01 |  128.54 |     0.33 |  -8.47 | -6.18% |
| fresh-workers              | renditionMs               | 875.55, 893.09, 883.97, 874.74     | 899.97, 885.05, 894.24, 894.66     |  879.76 |  894.45 |     15.1 |  14.69 |  1.67% |
| fresh-workers              | first.renditionMs         | 904.5, 917.1, 906.33, 863.37       | 906.14, 874.37, 905.64, 875.36     |  905.41 |   890.5 |     0.47 | -14.91 | -1.65% |
| fresh-workers              | hdrEncodeMs               | 1025.83, 1049.77, 1041.38, 1021.72 | 1115.72, 1067.73, 1052.04, 1059.78 | 1033.61 | 1063.76 |    28.01 |  30.15 |  2.92% |
| fresh-workers              | first.hdrEncodeMs         | 1075.17, 1065.59, 1045.77, 1028.06 | 1306.01, 1072.31, 1070.8, 1104.13  | 1055.68 | 1088.22 |    50.55 |  32.54 |  3.08% |
| fresh-workers              | sdrEncodeMs               | 419.92, 421.51, 419.91, 419.1      | 424.49, 417.94, 420.7, 420.58      |  419.92 |  420.64 |     1.14 |   0.72 |  0.17% |
| fresh-workers              | first.sdrEncodeMs         | 422.07, 426.54, 418.19, 419.38     | 416.67, 416.73, 422.71, 420.59     |  420.73 |  418.66 |     -2.1 |  -2.07 | -0.49% |
| fresh-workers              | publicationMs             | 143.59, 113.7, 139.96, 102         | 116.82, 143.18, 109.2, 154.11      |  126.83 |     130 |     1.36 |   3.17 |   2.5% |
| fresh-workers              | first.publicationMs       | 142.2, 101.75, 137.43, 114.3       | 99.98, 138.36, 107.78, 148.3       |  125.87 |  123.07 |     2.18 |   -2.8 | -2.22% |
| subsequent                 | n                         | 10, 10, 10, 10                     | 10, 10, 10, 10                     |      10 |      10 |        0 |      0 |     0% |
| subsequent                 | p50                       | 3064.22, 2981.09, 3036.99, 2953.15 | 3099.09, 3039.45, 2960.72, 3068.97 | 3009.04 | 3054.21 |    46.61 |  45.17 |   1.5% |
| subsequent                 | p95                       | 3217.78, 3101.58, 3396.16, 3061.87 | 3183.08, 3253.47, 3080.38, 3235.62 | 3159.68 | 3209.35 |    58.59 |  49.67 |  1.57% |
| subsequent                 | first                     | 3154.64, 3047.88, 3015.25, 2952.42 | 3068.44, 3120.6, 3080.38, 3059.78  | 3031.57 | 3074.41 |    68.92 |  42.84 |  1.41% |
| subsequent                 | sourcePreparationMs       | 619.1, 619.35, 611.81, 608.83      | 635.44, 609.04, 607.13, 621.04     |  615.45 |  615.04 |     3.77 |  -0.41 | -0.07% |
| subsequent                 | workerStartupMs           | 70.16, 69.14, 68.83, 68.43         | 75.26, 68.21, 67.53, 68.76         |   68.98 |   68.48 |     -0.3 |   -0.5 | -0.72% |
| subsequent                 | gpuInitializeMs           | 51.88, 51.92, 51.36, 52.04         | 52.23, 52.02, 51.38, 52.19         |    51.9 |   52.11 |     0.13 |   0.21 |   0.4% |
| subsequent                 | gpuTilesMs                | 700.99, 699.71, 687.18, 692.03     | 710.44, 690.97, 690.38, 701.89     |  695.87 |  696.43 |     6.32 |   0.56 |  0.08% |
| subsequent                 | gpuPackingMs              | 125.17, 125.32, 116.13, 138.13     | 118.86, 138.88, 118.94, 134.18     |  125.25 |  126.56 |    -0.57 |   1.31 |  1.05% |
| subsequent                 | renditionMs               | 887.53, 889.4, 872.67, 886.78      | 898.99, 892.85, 874.98, 899.71     |  887.15 |  895.92 |     7.46 |   8.77 |  0.99% |
| subsequent                 | hdrEncodeMs               | 1051.14, 1023.99, 1052.17, 1020.79 | 1082.88, 1071.58, 1037.09, 1073.89 | 1037.57 | 1072.74 |    39.66 |  35.17 |  3.39% |
| subsequent                 | sdrEncodeMs               | 419.69, 420.37, 417.45, 417.66     | 425.1, 418.23, 418.35, 421.27      |  418.68 |  419.81 |     2.25 |   1.13 |  0.27% |
| subsequent                 | publicationMs             | 152.44, 115.18, 141.59, 104.52     | 117.27, 138.93, 102.76, 142.27     |  128.38 |   128.1 |    -5.71 |  -0.28 | -0.22% |
| warm-working-source        | n                         | 10, 10, 10, 10                     | 10, 10, 10, 10                     |      10 |      10 |        0 |      0 |     0% |
| warm-working-source        | p50                       | 2713.89, 2601.61, 2634.55, 2582.94 | 2649.74, 2674.56, 2588.67, 2666.76 | 2618.08 | 2658.25 |    13.54 |  40.17 |  1.53% |
| warm-working-source        | p95                       | 2747.61, 2688.81, 3349.95, 2630.93 | 2740.47, 2808.83, 2614.23, 2887.14 | 2718.21 | 2774.65 |    56.44 |  56.44 |  2.08% |
| warm-working-source        | first                     | 2729.73, 2688.81, 2634.79, 2599.32 | 2664.58, 2743.97, 2596.74, 2661.79 |  2661.8 | 2663.18 |     8.55 |   1.38 |  0.05% |
| warm-working-source        | sourcePreparationMs       | 0.17, 0.16, 0.16, 0.17             | 0.16, 0.17, 0.16, 0.17             |    0.17 |    0.17 |        0 |      0 |     0% |
| warm-working-source        | workerStartupMs           | 78.59, 72.72, 71.21, 70.97         | 75.86, 72.04, 70.37, 72.07         |   71.97 |   72.06 |    -0.76 |   0.09 |  0.13% |
| warm-working-source        | gpuInitializeMs           | 53.29, 52.16, 52.39, 51.99         | 52.93, 52.56, 51.74, 52.32         |   52.27 |   52.44 |    -0.01 |   0.17 |  0.33% |
| warm-working-source        | gpuTilesMs                | 710.48, 702.88, 696.48, 696.5      | 709.88, 700.04, 697.43, 705.43     |  699.69 |  702.73 |     0.17 |   3.04 |  0.43% |
| warm-working-source        | gpuPackingMs              | 118.21, 134.01, 131.37, 138.15     | 123.13, 127.12, 128.83, 127.16     |  132.69 |  127.14 |    -4.71 |  -5.55 | -4.18% |
| warm-working-source        | renditionMs               | 897.11, 902.18, 896.49, 895.58     | 898.87, 892.86, 893.8, 899.81      |   896.8 |  896.34 |    -0.46 |  -0.46 | -0.05% |
| warm-working-source        | hdrEncodeMs               | 1050.71, 1023.74, 1022.47, 1015.25 | 1050.33, 1038.04, 1017.37, 1034.03 | 1023.11 | 1036.03 |     6.96 |  12.92 |  1.26% |
| warm-working-source        | sdrEncodeMs               | 426.75, 421.75, 418.89, 419.11     | 426.85, 422.26, 419.33, 421.43     |  420.43 |  421.85 |     0.47 |   1.42 |  0.34% |
| warm-working-source        | publicationMs             | 154.84, 100.71, 137.66, 100.01     | 99.84, 146.85, 99.84, 138.76       |  119.19 |   119.3 |     0.46 |   0.11 |  0.09% |
| retained-preparation-retry | n                         | 10, 10, 10, 10                     | 10, 10, 10, 10                     |      10 |      10 |        0 |      0 |     0% |
| retained-preparation-retry | p50                       | 3366.57, 3294.96, 3343.65, 3240.21 | 3376.42, 3324.35, 3289.27, 3326.4  | 3319.31 | 3325.38 |    19.62 |   6.07 |  0.18% |
| retained-preparation-retry | p95                       | 3705.3, 3380.32, 3619.16, 3286.67  | 3693.06, 3599.83, 3355.03, 3432.96 | 3499.74 | 3516.39 |    67.02 |  16.65 |  0.48% |
| retained-preparation-retry | first                     | 3528.2, 3243.18, 3376.35, 3260.99  | 3370.53, 3441.97, 3206.61, 3348.45 | 3318.67 | 3359.49 |    -35.1 |  40.82 |  1.23% |
| retained-preparation-retry | sourcePreparationMs       | 258.89, 256.78, 258.45, 258.12     | 259.85, 259.62, 258.09, 257.06     |  258.28 |  258.86 |      0.3 |   0.58 |  0.22% |
| retained-preparation-retry | workerStartupMs           | 75.51, 72.15, 70.84, 70.57         | 72.16, 69.73, 70.38, 70.97         |    71.5 |   70.67 |    -1.44 |  -0.83 | -1.16% |
| retained-preparation-retry | gpuInitializeMs           | 52.74, 52.18, 51.99, 51.79         | 52.46, 51.67, 51.93, 51.89         |   52.09 |   51.91 |    -0.17 |  -0.18 | -0.35% |
| retained-preparation-retry | gpuTilesMs                | 709.74, 702.63, 697.92, 693.69     | 708.79, 696.9, 696.6, 702.9        |  700.27 |   699.9 |    -1.14 |  -0.37 | -0.05% |
| retained-preparation-retry | gpuPackingMs              | 128.58, 133.01, 129.32, 115.29     | 125.08, 114.93, 123.28, 121.68     |  128.95 |  122.48 |    -4.77 |  -6.47 | -5.02% |
| retained-preparation-retry | renditionMs               | 902.78, 893.32, 891.83, 874.16     | 899.27, 877.76, 889.21, 886.39     |  892.58 |   887.8 |    -3.06 |  -4.78 | -0.54% |
| retained-preparation-retry | hdrEncodeMs               | 1059.8, 1040.87, 1052.95, 1024.79  | 1081.49, 1063.44, 1053.39, 1055.66 | 1046.91 | 1059.55 |    22.13 |  12.64 |  1.21% |
| retained-preparation-retry | sdrEncodeMs               | 423.49, 419.07, 418.57, 417.06     | 422.74, 417.56, 419.69, 418.98     |  418.82 |  419.34 |     0.19 |   0.52 |  0.12% |
| retained-preparation-retry | publicationMs             | 131.2, 101.27, 141.92, 103.81      | 146.68, 119.21, 102.5, 106.41      |   117.5 |  112.81 |     9.04 |  -4.69 | -3.99% |

</details>

<details>
<summary>Raster control sweeps</summary>

A–C are global raster Exposure controls. Active, neutral and ordered series use the indicated root counts. The 24 MP suffix is the number of Texture layers. These are not Sony RAW cases.

| Case                | Metric     | B runs                          | A runs                           |       B |       A | Paired Δ |       Δ |     Δ % |
| ------------------- | ---------- | ------------------------------- | -------------------------------- | ------: | ------: | -------: | ------: | ------: |
| A                   | drags      | 2, 2, 2, 2                      | 2, 2, 2, 2                       |       2 |       2 |        0 |       0 |      0% |
| A                   | inputs     | 96, 96, 96, 96                  | 96, 96, 96, 96                   |      96 |      96 |        0 |       0 |      0% |
| A                   | paints     | 83, 87, 94, 82                  | 91, 92, 89, 88                   |      85 |      90 |      5.5 |       5 |   5.88% |
| A                   | unmatched  | 13, 9, 2, 14                    | 5, 4, 7, 8                       |      11 |       6 |     -5.5 |      -5 | -45.45% |
| A                   | passed     | 2, 2, 2, 2                      | 2, 2, 2, 2                       |       2 |       2 |        0 |       0 |      0% |
| A                   | rate       | 52.25, 54.7, 59.15, 51.4        | 57.35, 57.9, 55.85, 55.35        |   53.48 |    56.6 |     3.58 |    3.12 |   5.83% |
| A                   | p50        | 16.85, 14.85, 18.9, 12.9        | 17.05, 18.9, 18.8, 16.7          |   15.85 |   17.93 |        2 |    2.08 |  13.12% |
| A                   | p95        | 21.25, 20, 19.9, 19.4           | 19.65, 19.75, 19.5, 19.55        |   19.95 |    19.6 |    -0.33 |   -0.35 |  -1.75% |
| A                   | gap        | 43.7, 36.7, 27.8, 40.4          | 43.7, 44.3, 40.2, 44.5           |   38.55 |      44 |     5.85 |    5.45 |  14.14% |
| A                   | reverse    | 16.1, 18.6, 13.6, 13.95         | 14.1, 13.6, 14.15, 9.6           |   15.03 |   13.85 |    -3.17 |   -1.18 |  -7.85% |
| A                   | firstFinal | 20.3, 18.25, 18.3, 17.05        | 18, 17.8, 17.2, 17.35            |   18.27 |   17.58 |    -0.78 |   -0.69 |  -3.78% |
| A                   | release    | 127.4, 132.5, 128.7, 128.4      | 123.55, 123.9, 128, 128.35       |  128.55 |  125.95 |    -2.27 |    -2.6 |  -2.02% |
| A                   | last       | 132.65, 138.2, 133.65, 133.45   | 128.45, 129.05, 132.6, 133.35    |  133.55 |  130.82 |    -2.63 |   -2.73 |  -2.04% |
| A                   | hidden     | 2, 2, 2, 2                      | 2, 2, 2, 2                       |       2 |       2 |        0 |       0 |      0% |
| A                   | blankMs    | 8.8, 6.9, 10.7, 2.8             | 8.5, 10.4, 10, 9.6               |    7.85 |     9.8 |      1.6 |    1.95 |  24.84% |
| A                   | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| A                   | staleDraw  | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| B                   | drags      | 2, 2, 2, 2                      | 2, 2, 2, 2                       |       2 |       2 |        0 |       0 |      0% |
| B                   | inputs     | 96, 96, 96, 96                  | 96, 96, 96, 96                   |      96 |      96 |        0 |       0 |      0% |
| B                   | paints     | 85, 70, 74, 82                  | 70, 84, 86, 80                   |      78 |      82 |        5 |       4 |   5.13% |
| B                   | unmatched  | 11, 26, 22, 14                  | 26, 12, 10, 16                   |      18 |      14 |       -5 |      -4 | -22.22% |
| B                   | passed     | 2, 2, 2, 2                      | 2, 2, 2, 2                       |       2 |       2 |        0 |       0 |      0% |
| B                   | rate       | 53.35, 43.95, 46.25, 51.35      | 43.8, 52.65, 53.85, 50.2         |    48.8 |   51.42 |     3.22 |    2.62 |   5.37% |
| B                   | p50        | 19, 18.3, 19.15, 19.3           | 19.05, 18.95, 19, 19             |   19.07 |      19 |    -0.05 |   -0.07 |  -0.37% |
| B                   | p95        | 20.55, 23.55, 24.2, 20.6        | 24.45, 20.5, 20.15, 20.7         |   22.08 |    20.6 |    -1.47 |   -1.48 |   -6.7% |
| B                   | gap        | 77.5, 95.3, 80.7, 66.2          | 93.1, 75.3, 77.1, 92.7           |    79.1 |    84.9 |        6 |     5.8 |   7.33% |
| B                   | reverse    | 19, 29.25, 25.85, 19.1          | 26.1, 19.65, 19.25, 18.85        |   22.48 |   19.45 |    -3.42 |   -3.03 | -13.48% |
| B                   | firstFinal | 22.15, 21.55, 17.55, 21.55      | 26.2, 17.7, 24.95, 22.5          |   21.55 |   23.73 |      2.5 |    2.18 |  10.12% |
| B                   | release    | 232.6, 207.55, 213.9, 234.55    | 224.05, 219.35, 227.85, 217.3    |  223.25 |   221.7 |     1.63 |   -1.55 |  -0.69% |
| B                   | last       | 239, 213.3, 220.95, 241.75      | 231.5, 226.1, 234.9, 224.3       |  229.97 |   228.8 |     2.65 |   -1.17 |  -0.51% |
| B                   | hidden     | 2, 2, 2, 2                      | 2, 2, 2, 2                       |       2 |       2 |        0 |       0 |      0% |
| B                   | blankMs    | 15.6, 15.6, 16, 15.5            | 15.6, 15.6, 15.7, 15.2           |    15.6 |    15.6 |    -0.15 |       0 |      0% |
| B                   | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| B                   | staleDraw  | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| C                   | drags      | 2, 2, 2, 2                      | 2, 2, 2, 2                       |       2 |       2 |        0 |       0 |      0% |
| C                   | inputs     | 96, 96, 96, 96                  | 96, 96, 96, 96                   |      96 |      96 |        0 |       0 |      0% |
| C                   | paints     | 90, 87, 84, 90                  | 89, 90, 87, 87                   |    88.5 |      88 |        1 |    -0.5 |  -0.56% |
| C                   | unmatched  | 6, 9, 12, 6                     | 7, 6, 9, 9                       |     7.5 |       8 |       -1 |     0.5 |   6.67% |
| C                   | passed     | 2, 2, 2, 2                      | 2, 2, 2, 2                       |       2 |       2 |        0 |       0 |      0% |
| C                   | rate       | 56.55, 54.75, 52.9, 56.55       | 55.95, 56.4, 54.6, 54.7          |   55.65 |   55.33 |     0.52 |   -0.32 |  -0.58% |
| C                   | p50        | 24.1, 24, 22.6, 24.2            | 24.25, 24.25, 24.1, 24.2         |   24.05 |   24.23 |      0.2 |    0.18 |   0.75% |
| C                   | p95        | 25.55, 27.2, 28.4, 25.3         | 25.8, 25.75, 25.65, 26.15        |   26.38 |   25.77 |     -0.6 |   -0.61 |  -2.31% |
| C                   | gap        | 44.7, 42.7, 66.5, 46            | 44.9, 45.4, 44.8, 45.2           |   45.35 |   45.05 |     -0.3 |    -0.3 |  -0.66% |
| C                   | reverse    | 23.65, 24.6, 22.55, 24.1        | 24.55, 24.5, 24.9, 24.2          |   23.88 |   24.52 |      0.5 |    0.64 |   2.68% |
| C                   | firstFinal | 24.85, 23.6, 28.7, 25.35        | 26.4, 28.9, 24.7, 24.5           |    25.1 |   25.55 |     0.35 |    0.45 |   1.79% |
| C                   | release    | 1378.05, 1408.8, 1475.7, 1438.9 | 1395.3, 1390.65, 1372.7, 1402.05 | 1423.85 | 1392.97 |    -27.5 |  -30.88 |  -2.17% |
| C                   | last       | 1382.65, 1413.4, 1480.9, 1443.7 | 1400.2, 1396, 1376.55, 1406.65   | 1428.55 |  1398.1 |   -27.22 |  -30.45 |  -2.13% |
| C                   | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| C                   | blankMs    | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| C                   | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| C                   | staleDraw  | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active1Exposure     | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active1Exposure     | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| active1Exposure     | paints     | 21, 23, 20, 19                  | 22, 21, 21, 20                   |    20.5 |      21 |        1 |     0.5 |   2.44% |
| active1Exposure     | unmatched  | 3, 1, 4, 5                      | 2, 3, 3, 4                       |     3.5 |       3 |       -1 |    -0.5 | -14.29% |
| active1Exposure     | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active1Exposure     | rate       | 53.8, 56.78, 51.02, 48.1        | 56.17, 53.54, 53.34, 50.71       |   52.41 |   53.44 |     2.34 |    1.03 |   1.97% |
| active1Exposure     | p50        | 19, 19.2, 18.3, 17.1            | 19, 19.4, 19.5, 20.4             |   18.65 |   19.45 |      0.7 |     0.8 |   4.29% |
| active1Exposure     | p95        | 26.9, 26.7, 25.8, 29            | 25.6, 25.7, 25.5, 26.2           |    26.8 |   25.65 |    -1.15 |   -1.15 |  -4.29% |
| active1Exposure     | gap        | 28.6, 28.6, 28, 51.1            | 29, 41.7, 29, 42.2               |    28.6 |   35.35 |      0.7 |    6.75 |   23.6% |
| active1Exposure     | reverse    | 26.9, 19.3, 36.2, 17.1          | 14.9, 19.3, 20.4, 19             |    23.1 |   19.15 |       -6 |   -3.95 |  -17.1% |
| active1Exposure     | firstFinal | 75.6, 75.3, 65.7, 75.6          | 67.3, 69.1, 65.6, 65.3           |   75.45 |   66.45 |    -7.25 |      -9 | -11.93% |
| active1Exposure     | release    | 222.2, 199.1, 256.3, 207.9      | 185.6, 204, 194.5, 185.9         |  215.05 |   190.2 |    -29.3 |  -24.85 | -11.56% |
| active1Exposure     | last       | 226.7, 206.5, 260.6, 216        | 189.9, 208.6, 198.9, 190.1       |  221.35 |   194.5 |   -31.35 |  -26.85 | -12.13% |
| active1Exposure     | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active1Exposure     | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active1Saturation   | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active1Saturation   | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| active1Saturation   | paints     | 22, 22, 21, 23                  | 21, 17, 21, 22                   |      22 |      21 |       -1 |      -1 |  -4.55% |
| active1Saturation   | unmatched  | 2, 2, 3, 1                      | 3, 7, 3, 2                       |       2 |       3 |        1 |       1 |     50% |
| active1Saturation   | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active1Saturation   | rate       | 54.96, 55.92, 52.64, 58.12      | 52.67, 42.5, 52.76, 55.21        |   55.44 |   52.72 |     -2.6 |   -2.72 |  -4.91% |
| active1Saturation   | p50        | 19.2, 19.7, 19.3, 19.1          | 19.1, 18, 19.7, 19.2             |   19.25 |   19.15 |        0 |    -0.1 |  -0.52% |
| active1Saturation   | p95        | 20.7, 28, 25.6, 20.3            | 24.5, 27.4, 25.9, 20.9           |   23.15 |    25.2 |     0.45 |    2.05 |   8.86% |
| active1Saturation   | gap        | 29.3, 33.4, 28.5, 26.5          | 39.4, 66.5, 34.2, 29             |    28.9 |    36.8 |      7.9 |     7.9 |  27.34% |
| active1Saturation   | reverse    | 19.4, 21.2, 19.1, 19            | 18.2, 15.5, 24.6, 20.8           |   19.25 |    19.5 |      0.3 |    0.25 |    1.3% |
| active1Saturation   | firstFinal | 66.1, 67.4, 73.7, 68.1          | 65.6, 65.8, 65.7, 65.3           |   67.75 |   65.65 |     -2.2 |    -2.1 |   -3.1% |
| active1Saturation   | release    | 200.3, 208.1, 192.4, 195.4      | 202.2, 219.4, 185.2, 209.8       |  197.85 |     206 |      6.6 |    8.15 |   4.12% |
| active1Saturation   | last       | 207, 216.2, 198.7, 201.7        | 208.5, 225.3, 189.7, 215.9       |  204.35 |   212.2 |      5.3 |    7.85 |   3.84% |
| active1Saturation   | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active1Saturation   | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active4Exposure     | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active4Exposure     | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| active4Exposure     | paints     | 19, 20, 20, 22                  | 20, 19, 21, 21                   |      20 |    20.5 |        0 |     0.5 |    2.5% |
| active4Exposure     | unmatched  | 5, 4, 4, 2                      | 4, 5, 3, 3                       |       4 |     3.5 |        0 |    -0.5 |  -12.5% |
| active4Exposure     | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active4Exposure     | rate       | 48.62, 50.54, 50.28, 55.15      | 50.3, 48.79, 52.41, 52.84        |   50.41 |   51.35 |    -0.04 |    0.94 |   1.86% |
| active4Exposure     | p50        | 19.3, 25.5, 19.5, 20.5          | 19.1, 19.7, 25.5, 25.3           |      20 |    22.5 |      2.3 |     2.5 |   12.5% |
| active4Exposure     | p95        | 28.2, 27.4, 26.8, 27            | 27.5, 28.5, 26.3, 27.3           |    27.2 |    27.4 |     -0.1 |     0.2 |   0.74% |
| active4Exposure     | gap        | 31.4, 44.4, 32.1, 28.6          | 33.3, 35.3, 27.3, 31.6           |   31.75 |   32.45 |    -1.45 |     0.7 |    2.2% |
| active4Exposure     | reverse    | 26.6, 26.3, 19.9, 25.5          | 20.5, 26.5, 25.8, 33.8           |    25.9 |   26.15 |     3.05 |    0.25 |   0.97% |
| active4Exposure     | firstFinal | 66.3, 67.9, 67.8, 75.4          | 67.1, 66.1, 64.1, 68.1           |   67.85 |    66.6 |    -2.75 |   -1.25 |  -1.84% |
| active4Exposure     | release    | 214, 212.6, 192.8, 193.6        | 196, 231.3, 194, 205.6           |   203.1 |   200.8 |      6.6 |    -2.3 |  -1.13% |
| active4Exposure     | last       | 218.8, 217.9, 199.5, 200.3      | 202.1, 236.1, 200.3, 211.8       |   209.1 |  206.95 |     6.15 |   -2.15 |  -1.03% |
| active4Exposure     | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active4Exposure     | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active4Saturation   | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active4Saturation   | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| active4Saturation   | paints     | 21, 21, 21, 20                  | 21, 22, 20, 22                   |      21 |    21.5 |      0.5 |     0.5 |   2.38% |
| active4Saturation   | unmatched  | 3, 3, 3, 4                      | 3, 2, 4, 2                       |       3 |     2.5 |     -0.5 |    -0.5 | -16.67% |
| active4Saturation   | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active4Saturation   | rate       | 52.49, 52.53, 52.45, 50.53      | 52.47, 55.39, 50.26, 55.47       |   52.47 |   53.93 |     1.42 |    1.46 |   2.78% |
| active4Saturation   | p50        | 25.2, 18.7, 19.6, 19.1          | 19, 19.4, 25.2, 23.7             |   19.35 |   21.55 |     2.65 |     2.2 |  11.37% |
| active4Saturation   | p95        | 26.9, 27.9, 28.2, 24.5          | 30.3, 26.9, 27, 26               |    27.4 |   26.95 |     0.25 |   -0.45 |  -1.64% |
| active4Saturation   | gap        | 32.6, 33.3, 27.5, 33.3          | 32.9, 34.5, 34.1, 26.3           |   32.95 |    33.5 |     0.75 |    0.55 |   1.67% |
| active4Saturation   | reverse    | 24.4, 18.6, 26.6, 18.3          | 28.2, 19.1, 25.6, 27             |    21.5 |    26.3 |     2.15 |     4.8 |  22.33% |
| active4Saturation   | firstFinal | 66.2, 75.7, 65.2, 68.4          | 66.3, 67.1, 67.8, 65.5           |    67.3 |    66.7 |     -1.4 |    -0.6 |  -0.89% |
| active4Saturation   | release    | 200.7, 193.8, 194, 197.1        | 200, 247.8, 245.3, 203.7         |  195.55 |   224.5 |    28.95 |   28.95 |   14.8% |
| active4Saturation   | last       | 208.7, 199.9, 200, 201.6        | 206.5, 252.1, 252.1, 208.2       |   200.8 |  230.15 |    29.35 |   29.35 |  14.62% |
| active4Saturation   | hidden     | 1, 0, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active4Saturation   | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active8Exposure     | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active8Exposure     | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| active8Exposure     | paints     | 18, 22, 22, 22                  | 22, 20, 19, 19                   |      22 |    19.5 |     -2.5 |    -2.5 | -11.36% |
| active8Exposure     | unmatched  | 6, 2, 2, 2                      | 2, 4, 5, 5                       |       2 |     4.5 |      2.5 |     2.5 |    125% |
| active8Exposure     | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active8Exposure     | rate       | 45.23, 55.49, 55.67, 56.09      | 55.03, 49.95, 47.83, 48.63       |   55.58 |   49.29 |     -6.5 |   -6.29 | -11.32% |
| active8Exposure     | p50        | 19.4, 25.5, 25.5, 25.6          | 24, 19, 25.4, 19.3               |    25.5 |   21.65 |     -3.2 |   -3.85 |  -15.1% |
| active8Exposure     | p95        | 25.5, 27.1, 26.7, 26.7          | 27.8, 28.2, 26.8, 29.2           |    26.7 |      28 |      1.7 |     1.3 |   4.87% |
| active8Exposure     | gap        | 43.7, 29, 28.2, 26.2            | 27.3, 48, 50.2, 31.4             |    28.6 |    39.7 |     12.1 |    11.1 |  38.81% |
| active8Exposure     | reverse    | 19.5, 25, 25.2, 25.6            | 24.4, 18.8, 25, 34               |    25.1 |    24.7 |     2.35 |    -0.4 |  -1.59% |
| active8Exposure     | firstFinal | 75.1, 73.9, 67.4, 66.6          | 74.1, 75.7, 67.6, 65.8           |   70.65 |   70.85 |     -0.3 |     0.2 |   0.28% |
| active8Exposure     | release    | 210, 203.5, 214, 203.6          | 204.2, 209.3, 202.2, 195.2       |   206.8 |   203.2 |     -7.1 |    -3.6 |  -1.74% |
| active8Exposure     | last       | 216.2, 210, 218.5, 208.6        | 210.5, 216.9, 207.3, 200         |   213.1 |   208.9 |    -7.15 |    -4.2 |  -1.97% |
| active8Exposure     | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active8Exposure     | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active8Saturation   | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active8Saturation   | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| active8Saturation   | paints     | 19, 19, 21, 19                  | 20, 21, 20, 21                   |      19 |    20.5 |      1.5 |     1.5 |   7.89% |
| active8Saturation   | unmatched  | 5, 5, 3, 5                      | 4, 3, 4, 3                       |       5 |     3.5 |     -1.5 |    -1.5 |    -30% |
| active8Saturation   | passed     | 1, 1, 1, 0                      | 0, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active8Saturation   | rate       | 47.9, 48.62, 52.64, 48.11       | 50.38, 52.45, 50.63, 52.38       |   48.36 |   51.51 |     3.16 |    3.15 |   6.51% |
| active8Saturation   | p50        | 25, 24.4, 19.2, 25.2            | 25.3, 19.2, 20.7, 25.9           |    24.7 |      23 |      0.5 |    -1.7 |  -6.88% |
| active8Saturation   | p95        | 26.9, 29.4, 26, 37.7            | 35.8, 28.4, 25.3, 26.9           |   28.15 |   27.65 |    -0.85 |    -0.5 |  -1.78% |
| active8Saturation   | gap        | 34.1, 33.3, 28.4, 34.2          | 34, 30, 33.4, 47.2               |    33.7 |    33.7 |     2.45 |       0 |      0% |
| active8Saturation   | reverse    | 23.7, 20.2, 19.1, 19.9          | 25.4, 18.8, 19.6, 26.7           |   20.05 |    22.5 |      1.1 |    2.45 |  12.22% |
| active8Saturation   | firstFinal | 66.8, 76.2, 67.2, 77.5          | 65.6, 75.5, 73.9, 67.4           |    71.7 |   70.65 |    -0.95 |   -1.05 |  -1.46% |
| active8Saturation   | release    | 246.9, 194.4, 203, 204.2        | 204, 201.8, 203, 208.4           |   203.6 |   203.5 |      2.1 |    -0.1 |  -0.05% |
| active8Saturation   | last       | 251.5, 199.4, 210.4, 208.9      | 208.6, 208.2, 207.3, 216.9       |  209.65 |   208.4 |     2.45 |   -1.25 |   -0.6% |
| active8Saturation   | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active8Saturation   | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active16Exposure    | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active16Exposure    | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| active16Exposure    | paints     | 15, 15, 15, 16                  | 15, 16, 15, 15                   |      15 |      15 |        0 |       0 |      0% |
| active16Exposure    | unmatched  | 9, 9, 9, 8                      | 9, 8, 9, 9                       |       9 |       9 |        0 |       0 |      0% |
| active16Exposure    | passed     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active16Exposure    | rate       | 37.93, 37.85, 37.96, 40.17      | 38.43, 39.81, 37.68, 37.68       |   37.95 |   38.05 |     0.11 |     0.1 |   0.26% |
| active16Exposure    | p50        | 25.4, 27, 25.2, 25.5            | 24.8, 25.8, 25.4, 25             |   25.45 |    25.2 |    -0.55 |   -0.25 |  -0.98% |
| active16Exposure    | p95        | 37.4, 38, 37.3, 36.5            | 44.7, 37.1, 36.9, 36.4           |   37.35 |      37 |    -0.25 |   -0.35 |  -0.94% |
| active16Exposure    | gap        | 45.6, 33.6, 34.5, 33.8          | 34.3, 34.5, 45.5, 33.5           |   34.15 |    34.4 |      0.3 |    0.25 |   0.73% |
| active16Exposure    | reverse    | 25.8, 25.4, 24.6, 25.4          | 36, 43.8, 36, 23.9               |    25.4 |      36 |     10.8 |    10.6 |  41.73% |
| active16Exposure    | firstFinal | 92.2, 83, 84, 92.5              | 65.4, 75.1, 73.8, 85.2           |    88.1 |   74.45 |    -9.05 |  -13.65 | -15.49% |
| active16Exposure    | release    | 228.5, 213.9, 221.6, 218.9      | 219.4, 209.6, 219.9, 220.7       |  220.25 |  219.65 |       -3 |    -0.6 |  -0.27% |
| active16Exposure    | last       | 234.7, 219, 226.6, 225.7        | 224.4, 218.4, 225.2, 226         |  226.15 |   224.8 |       -1 |   -1.35 |   -0.6% |
| active16Exposure    | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active16Exposure    | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active16Saturation  | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| active16Saturation  | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| active16Saturation  | paints     | 14, 14, 15, 16                  | 15, 16, 14, 15                   |    14.5 |      15 |        0 |     0.5 |   3.45% |
| active16Saturation  | unmatched  | 10, 10, 9, 8                    | 9, 8, 10, 9                      |     9.5 |       9 |        0 |    -0.5 |  -5.26% |
| active16Saturation  | passed     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| active16Saturation  | rate       | 35.27, 35.02, 37.82, 40.01      | 38.45, 40.1, 35.24, 37.69        |   36.55 |   38.07 |     0.43 |    1.52 |   4.16% |
| active16Saturation  | p50        | 24.4, 25.5, 25.1, 24.4          | 27.5, 27, 26.2, 25.3             |   24.75 |    26.6 |      1.3 |    1.85 |   7.47% |
| active16Saturation  | p95        | 41.3, 38.1, 38.1, 36.6          | 36.6, 43.7, 36.6, 36.2           |    38.1 |    36.6 |    -0.95 |    -1.5 |  -3.94% |
| active16Saturation  | gap        | 55.1, 49.5, 34.9, 33.1          | 45.5, 34.7, 39.4, 45.5           |    42.2 |   42.45 |    -2.55 |    0.25 |   0.59% |
| active16Saturation  | reverse    | 37.6, 43, 42.3, 42.3            | 35.9, 43.7, 42.2, 33.7           |    42.3 |   39.05 |     -0.9 |   -3.25 |  -7.68% |
| active16Saturation  | firstFinal | 92.6, 74.4, 85.8, 82.3          | 83.8, 82.6, 84.4, 72.8           |   84.05 |    83.2 |     -5.1 |   -0.85 |  -1.01% |
| active16Saturation  | release    | 227, 210.1, 213.6, 210.2        | 219.9, 212.1, 220.4, 216.2       |   211.9 |  218.05 |        4 |    6.15 |    2.9% |
| active16Saturation  | last       | 233.6, 217.1, 218.5, 216.9      | 224.7, 217.2, 225.5, 221.1       |   217.8 |   222.9 |     2.15 |     5.1 |   2.34% |
| active16Saturation  | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 0                       |       1 |       1 |        0 |       0 |      0% |
| active16Saturation  | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral1Exposure    | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral1Exposure    | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| neutral1Exposure    | paints     | 18, 17, 18, 19                  | 17, 17, 17, 17                   |      18 |      17 |       -1 |      -1 |  -5.56% |
| neutral1Exposure    | unmatched  | 6, 7, 6, 5                      | 7, 7, 7, 7                       |       6 |       7 |        1 |       1 |  16.67% |
| neutral1Exposure    | passed     | 1, 1, 1, 1                      | 1, 0, 0, 1                       |       1 |     0.5 |     -0.5 |    -0.5 |    -50% |
| neutral1Exposure    | rate       | 45.6, 42.71, 45.45, 48.38       | 42.85, 42.88, 43.03, 43.13       |   45.53 |   42.95 |    -2.58 |   -2.58 |  -5.67% |
| neutral1Exposure    | p50        | 19.1, 19.1, 19.3, 19.2          | 19.1, 19.3, 19.2, 19.2           |   19.15 |    19.2 |        0 |    0.05 |   0.26% |
| neutral1Exposure    | p95        | 20.9, 26.6, 25.1, 27.2          | 26.6, 36.3, 35.8, 25.7           |   25.85 |    31.2 |      7.7 |    5.35 |   20.7% |
| neutral1Exposure    | gap        | 110, 98.4, 98.2, 96.6           | 98.5, 110.2, 113, 100            |    98.3 |   105.1 |      7.6 |     6.8 |   6.92% |
| neutral1Exposure    | reverse    | 18.5, 19.4, 19, 20.8            | 21.1, 19.4, 19.3, 19.1           |    19.2 |   19.35 |     0.15 |    0.15 |   0.78% |
| neutral1Exposure    | firstFinal | 25.1, 30.1, 24.1, 24.4          | 24.9, 36.1, 25.9, 75.2           |   24.75 |      31 |      3.9 |    6.25 |  25.25% |
| neutral1Exposure    | release    | 206.1, 216.9, 210.6, 264.4      | 192.2, 219.6, 223.9, 213.9       |  213.75 |  216.75 |     -5.6 |       3 |    1.4% |
| neutral1Exposure    | last       | 210.5, 223, 216.9, 268.6        | 198.6, 225.7, 228.2, 218.5       |  219.95 |   222.1 |     -4.6 |    2.15 |   0.98% |
| neutral1Exposure    | hidden     | 1, 1, 1, 1                      | 0, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral1Exposure    | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral1Saturation  | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral1Saturation  | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| neutral1Saturation  | paints     | 23, 23, 21, 23                  | 21, 20, 22, 21                   |      23 |      21 |       -2 |      -2 |   -8.7% |
| neutral1Saturation  | unmatched  | 1, 1, 3, 1                      | 3, 4, 2, 3                       |       1 |       3 |        2 |       2 |    200% |
| neutral1Saturation  | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral1Saturation  | rate       | 58.08, 57.7, 52.59, 57.7        | 52.74, 51.03, 55.07, 52.68       |    57.7 |   52.71 |    -5.18 |   -4.99 |  -8.65% |
| neutral1Saturation  | p50        | 19.1, 19.1, 19.4, 19.2          | 19.3, 19, 19.3, 19.2             |   19.15 |   19.25 |    -0.05 |     0.1 |   0.52% |
| neutral1Saturation  | p95        | 20.6, 21.1, 20.5, 23.8          | 20.9, 28.1, 22.5, 20             |   20.85 |    21.7 |     1.15 |    0.85 |   4.08% |
| neutral1Saturation  | gap        | 29.1, 25.5, 33, 25.3            | 33.7, 30.7, 28.8, 33.4           |    27.3 |   32.05 |      4.9 |    4.75 |   17.4% |
| neutral1Saturation  | reverse    | 19, 21, 19.2, 19.1              | 18.9, 17.2, 19.3, 18.9           |   19.15 |    18.9 |    -0.15 |   -0.25 |  -1.31% |
| neutral1Saturation  | firstFinal | 68.4, 65.9, 73.7, 65.5          | 73.6, 66.4, 66.3, 67.4           |   67.15 |    66.9 |      1.2 |   -0.25 |  -0.37% |
| neutral1Saturation  | release    | 188.3, 210.3, 219.8, 201.4      | 202.3, 184.3, 203.3, 194.3       |  205.85 |   198.3 |    -11.8 |   -7.55 |  -3.67% |
| neutral1Saturation  | last       | 192.5, 216.8, 226.9, 207.6      | 208.4, 191.3, 209.9, 200.3       |   212.2 |  204.35 |   -12.15 |   -7.85 |   -3.7% |
| neutral1Saturation  | hidden     | 1, 1, 1, 0                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral1Saturation  | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral4Exposure    | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral4Exposure    | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| neutral4Exposure    | paints     | 18, 17, 16, 17                  | 14, 16, 16, 16                   |      17 |      16 |       -1 |      -1 |  -5.88% |
| neutral4Exposure    | unmatched  | 6, 7, 8, 7                      | 10, 8, 8, 8                      |       7 |       8 |        1 |       1 |  14.29% |
| neutral4Exposure    | passed     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral4Exposure    | rate       | 45.33, 43.17, 40.19, 42.65      | 35.58, 40.34, 40.26, 40.12       |   42.91 |   40.19 |    -2.68 |   -2.72 |  -6.34% |
| neutral4Exposure    | p50        | 19.3, 19.1, 19.4, 25.4          | 19.1, 25.6, 19.4, 25.5           |   19.35 |   22.45 |     0.05 |     3.1 |  16.02% |
| neutral4Exposure    | p95        | 36, 35.8, 34.6, 36.9            | 36.5, 36.3, 36.8, 36             |    35.9 |    36.4 |      0.5 |     0.5 |   1.39% |
| neutral4Exposure    | gap        | 101.8, 92.9, 115.4, 112.4       | 112.1, 111.9, 96.1, 109.4        |   107.1 |  110.65 |     3.65 |    3.55 |   3.31% |
| neutral4Exposure    | reverse    | 27.8, 19.8, 19.2, 24.7          | 26.7, 26.5, 36.3, 43.8           |   22.25 |    31.5 |     11.9 |    9.25 |  41.57% |
| neutral4Exposure    | firstFinal | 133.6, 124.9, 133.6, 133.9      | 135, 125.8, 126.4, 135.9         |   133.6 |   130.7 |     1.15 |    -2.9 |  -2.17% |
| neutral4Exposure    | release    | 229, 219.8, 217.3, 218.5        | 225.9, 228.8, 227.8, 241.2       |  219.15 |   228.3 |     9.75 |    9.15 |   4.18% |
| neutral4Exposure    | last       | 233.4, 225.2, 225.9, 225.4      | 234, 233.2, 232.6, 250           |  225.65 |   233.6 |     7.35 |    7.95 |   3.52% |
| neutral4Exposure    | hidden     | 7, 7, 6, 7                      | 7, 7, 7, 7                       |       7 |       7 |        0 |       0 |      0% |
| neutral4Exposure    | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral4Saturation  | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral4Saturation  | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| neutral4Saturation  | paints     | 20, 20, 23, 22                  | 22, 17, 21, 21                   |      21 |      21 |     -1.5 |       0 |      0% |
| neutral4Saturation  | unmatched  | 4, 4, 1, 2                      | 2, 7, 3, 3                       |       3 |       3 |      1.5 |       0 |      0% |
| neutral4Saturation  | passed     | 1, 1, 1, 1                      | 1, 0, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral4Saturation  | rate       | 50.63, 50.16, 57.99, 55.08      | 55.44, 43.3, 53.2, 53.25         |   52.86 |   53.23 |    -3.31 |    0.37 |    0.7% |
| neutral4Saturation  | p50        | 19.3, 19.1, 25.1, 19.5          | 19.5, 26.4, 19.5, 19.1           |    19.4 |    19.5 |     -0.1 |     0.1 |   0.52% |
| neutral4Saturation  | p95        | 26.9, 25.6, 26.5, 26.5          | 26.3, 43, 26, 28.3               |    26.5 |    27.3 |     0.65 |     0.8 |   3.02% |
| neutral4Saturation  | gap        | 33.7, 33.6, 28.1, 28.5          | 30.1, 42.2, 46.5, 29.6           |   31.05 |   36.15 |     4.85 |     5.1 |  16.43% |
| neutral4Saturation  | reverse    | 20.4, 18.3, 23.7, 26.8          | 18.9, 41.4, 19.3, 28.3           |   22.05 |    23.8 |        0 |    1.75 |   7.94% |
| neutral4Saturation  | firstFinal | 67.1, 75.6, 65.8, 65.9          | 65.5, 65.4, 67.6, 75.6           |    66.5 |   66.55 |      0.1 |    0.05 |   0.08% |
| neutral4Saturation  | release    | 206, 200.9, 195.6, 202.1        | 212.4, 193.6, 205.9, 199         |   201.5 |  202.45 |     1.65 |    0.95 |   0.47% |
| neutral4Saturation  | last       | 210.6, 207.2, 200.2, 209.4      | 217.1, 198.1, 210, 207.8         |   208.3 |   208.9 |     2.45 |     0.6 |   0.29% |
| neutral4Saturation  | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral4Saturation  | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral8Exposure    | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral8Exposure    | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| neutral8Exposure    | paints     | 18, 13, 18, 18                  | 19, 18, 15, 16                   |      18 |      17 |     -0.5 |      -1 |  -5.56% |
| neutral8Exposure    | unmatched  | 6, 11, 6, 6                     | 5, 6, 9, 8                       |       6 |       7 |      0.5 |       1 |  16.67% |
| neutral8Exposure    | passed     | 1, 0, 1, 1                      | 1, 1, 0, 0                       |       1 |     0.5 |     -0.5 |    -0.5 |    -50% |
| neutral8Exposure    | rate       | 45.18, 32.76, 45.06, 45.39      | 47.62, 45.09, 38.55, 40.09       |   45.12 |   42.59 |    -1.43 |   -2.53 |  -5.61% |
| neutral8Exposure    | p50        | 20.5, 25.3, 25.6, 25            | 25.6, 23.5, 20.2, 25.4           |   25.15 |   24.45 |     -0.7 |    -0.7 |  -2.78% |
| neutral8Exposure    | p95        | 31.2, 36.3, 26.7, 26.8          | 27.7, 26.9, 36.1, 35.9           |      29 |    31.8 |      2.8 |     2.8 |   9.66% |
| neutral8Exposure    | gap        | 92.9, 109.6, 100.5, 84.5        | 83.5, 82.8, 96.2, 111.5          |    96.7 |   89.85 |    -6.85 |   -6.85 |  -7.08% |
| neutral8Exposure    | reverse    | 18.1, 26.8, 25.6, 19.2          | 26.8, 24.9, 25.2, 24.4           |    22.4 |   25.05 |      2.4 |    2.65 |  11.83% |
| neutral8Exposure    | firstFinal | 134, 133.3, 125.7, 132.8        | 115.6, 142.3, 126.6, 132.6       |  133.05 |   129.6 |     0.35 |   -3.45 |  -2.59% |
| neutral8Exposure    | release    | 212.7, 226.2, 226.2, 221.3      | 209.2, 218.8, 221.6, 210.6       |  223.75 |   214.7 |       -6 |   -9.05 |  -4.04% |
| neutral8Exposure    | last       | 216.9, 232.9, 233.1, 225.6      | 215.5, 225.5, 226.2, 217.4       |  229.25 |  221.45 |    -7.15 |    -7.8 |   -3.4% |
| neutral8Exposure    | hidden     | 7, 7, 6, 7                      | 6, 7, 7, 8                       |       7 |       7 |      0.5 |       0 |      0% |
| neutral8Exposure    | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral8Saturation  | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral8Saturation  | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| neutral8Saturation  | paints     | 20, 22, 19, 20                  | 21, 20, 20, 22                   |      20 |    20.5 |        1 |     0.5 |    2.5% |
| neutral8Saturation  | unmatched  | 4, 2, 5, 4                      | 3, 4, 4, 2                       |       4 |     3.5 |       -1 |    -0.5 |  -12.5% |
| neutral8Saturation  | passed     | 1, 1, 0, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral8Saturation  | rate       | 50.29, 55.3, 47.92, 50.24       | 52.84, 50.33, 50.99, 54.81       |   50.27 |   51.92 |     2.81 |    1.65 |   3.28% |
| neutral8Saturation  | p50        | 25.5, 25.6, 25.7, 25.3          | 25.6, 25.5, 25.1, 25.5           |   25.55 |    25.5 |        0 |   -0.05 |   -0.2% |
| neutral8Saturation  | p95        | 27, 26.8, 37.3, 26.8            | 26.7, 27, 27, 29.4               |    26.9 |      27 |    -0.05 |     0.1 |   0.37% |
| neutral8Saturation  | gap        | 34.3, 27.9, 45, 33.7            | 32.9, 33.3, 47.4, 30.6           |      34 |    33.1 |      0.5 |    -0.9 |  -2.65% |
| neutral8Saturation  | reverse    | 24.9, 25.5, 26.3, 26.8          | 26.4, 25.8, 26.7, 25.6           |    25.9 |    26.1 |     0.35 |     0.2 |   0.77% |
| neutral8Saturation  | firstFinal | 74, 76.5, 66.2, 68.6            | 74.3, 75, 68.9, 74.3             |    71.3 |    74.3 |      1.5 |       3 |   4.21% |
| neutral8Saturation  | release    | 202.3, 202.4, 195.4, 200.9      | 193.6, 203, 223, 208.3           |   201.6 |  205.65 |        4 |    4.05 |   2.01% |
| neutral8Saturation  | last       | 207.5, 209.4, 200, 208.6        | 200.5, 209.6, 228.2, 217.1       |  208.05 |  213.35 |     4.35 |     5.3 |   2.55% |
| neutral8Saturation  | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral8Saturation  | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral16Exposure   | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral16Exposure   | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| neutral16Exposure   | paints     | 13, 11, 13, 13                  | 12, 13, 13, 12                   |      13 |    12.5 |     -0.5 |    -0.5 |  -3.85% |
| neutral16Exposure   | unmatched  | 11, 13, 11, 11                  | 12, 11, 11, 12                   |      11 |    11.5 |      0.5 |     0.5 |   4.55% |
| neutral16Exposure   | passed     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral16Exposure   | rate       | 32.68, 27.61, 32.52, 32.59      | 30.35, 32.39, 32.76, 30.06       |   32.56 |   31.37 |    -1.04 |   -1.19 |  -3.65% |
| neutral16Exposure   | p50        | 25.5, 26.6, 25.2, 25.4          | 25.4, 27.5, 26.2, 25.3           |   25.45 |    25.8 |      0.4 |    0.35 |   1.38% |
| neutral16Exposure   | p95        | 35.9, 37.2, 36.1, 36.2          | 36.5, 36.4, 37.9, 37.2           |   36.15 |   36.85 |      0.8 |     0.7 |   1.94% |
| neutral16Exposure   | gap        | 95.3, 113.5, 101.4, 94.9        | 116.6, 104.8, 97.5, 101.4        |   98.35 |   103.1 |      1.3 |    4.75 |   4.83% |
| neutral16Exposure   | reverse    | 25.5, 52.7, 37.4, 25.4          | 25.4, 27.6, 35.7, 43             |   31.45 |   31.65 |     -0.9 |     0.2 |   0.64% |
| neutral16Exposure   | firstFinal | 115.7, 124.7, 132.5, 134.9      | 143.1, 125.5, 143.1, 141         |   128.6 |  142.05 |     8.35 |   13.45 |  10.46% |
| neutral16Exposure   | release    | 219.9, 220.5, 224.8, 226.7      | 229.4, 216.7, 221.4, 226.8       |  222.65 |   224.1 |    -1.65 |    1.45 |   0.65% |
| neutral16Exposure   | last       | 225.1, 225.3, 231.7, 233.7      | 234.3, 223.7, 226.4, 233.7       |   228.5 |  230.05 |     -0.8 |    1.55 |   0.68% |
| neutral16Exposure   | hidden     | 6, 6, 8, 8                      | 7, 7, 8, 8                       |       7 |     7.5 |      0.5 |     0.5 |   7.14% |
| neutral16Exposure   | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral16Saturation | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral16Saturation | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| neutral16Saturation | paints     | 15, 16, 14, 14                  | 15, 16, 14, 15                   |    14.5 |      15 |        0 |     0.5 |   3.45% |
| neutral16Saturation | unmatched  | 9, 8, 10, 10                    | 9, 8, 10, 9                      |     9.5 |       9 |        0 |    -0.5 |  -5.26% |
| neutral16Saturation | passed     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| neutral16Saturation | rate       | 37.75, 40.05, 35.05, 35.34      | 37.53, 39.91, 35.25, 37.52       |   36.55 |   37.53 |     0.03 |    0.98 |   2.68% |
| neutral16Saturation | p50        | 25, 25.4, 25.5, 25.5            | 25.6, 25.2, 25.6, 25.6           |   25.45 |    25.6 |      0.1 |    0.15 |   0.59% |
| neutral16Saturation | p95        | 38.1, 36.9, 37.1, 36.6          | 37.1, 36.5, 37.1, 37             |      37 |   37.05 |     -0.2 |    0.05 |   0.14% |
| neutral16Saturation | gap        | 33.6, 33.2, 49.8, 45.5          | 33.6, 32.1, 59.9, 40.9           |   39.55 |   37.25 |    -0.55 |    -2.3 |  -5.82% |
| neutral16Saturation | reverse    | 42.5, 41.1, 43.7, 42.5          | 42.4, 36.4, 52.3, 43.8           |    42.5 |    43.1 |      0.6 |     0.6 |   1.41% |
| neutral16Saturation | firstFinal | 67.1, 84.3, 76.3, 75.6          | 83.8, 84.2, 67.1, 92.2           |   75.95 |      84 |     8.25 |    8.05 |   10.6% |
| neutral16Saturation | release    | 211.3, 207.6, 208.4, 214.4      | 217.6, 208.7, 212.7, 217.9       |  209.85 |  215.15 |      3.9 |     5.3 |   2.53% |
| neutral16Saturation | last       | 216.3, 215.9, 216, 219.3        | 224.8, 216.9, 217.7, 224.9       |  216.15 |  221.25 |     3.65 |     5.1 |   2.36% |
| neutral16Saturation | hidden     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| neutral16Saturation | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered1Exposure    | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered1Exposure    | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| ordered1Exposure    | paints     | 23, 22, 23, 23                  | 23, 21, 22, 22                   |      23 |      22 |       -1 |      -1 |  -4.35% |
| ordered1Exposure    | unmatched  | 1, 2, 1, 1                      | 1, 3, 2, 2                       |       1 |       2 |        1 |       1 |    100% |
| ordered1Exposure    | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered1Exposure    | rate       | 58.01, 55.65, 58.29, 58.35      | 58.04, 53.25, 55.78, 55.51       |   58.15 |   55.64 |    -2.46 |   -2.51 |  -4.32% |
| ordered1Exposure    | p50        | 19.8, 19.8, 24.5, 23.9          | 19.3, 23.1, 24.6, 20.1           |   21.85 |    21.6 |     -0.2 |   -0.25 |  -1.14% |
| ordered1Exposure    | p95        | 25.2, 25.1, 25.3, 26            | 20.2, 25.7, 25.2, 25.5           |   25.25 |   25.35 |     -0.3 |     0.1 |    0.4% |
| ordered1Exposure    | gap        | 29.2, 28.5, 28.6, 31.6          | 29.7, 29.6, 26.9, 29.8           |    28.9 |   29.65 |     -0.6 |    0.75 |    2.6% |
| ordered1Exposure    | reverse    | 19.4, 9.3, 23.5, 24.7           | 19, 24.2, 24.6, 19.3             |   21.45 |   21.75 |     0.35 |     0.3 |    1.4% |
| ordered1Exposure    | firstFinal | 16.7, 26.7, 16.6, 16.4          | 15.4, 22.4, 26.4, 16.7           |   16.65 |   19.55 |     -0.5 |     2.9 |  17.42% |
| ordered1Exposure    | release    | 1065.2, 1047.5, 1027.4, 1039.3  | 1038.9, 1003.3, 1056, 1017.5     |  1043.4 |  1028.2 |   -24.05 |   -15.2 |  -1.46% |
| ordered1Exposure    | last       | 1070.2, 1052.4, 1031.9, 1043.5  | 1043, 1008.3, 1060.3, 1022.6     | 1047.95 |  1032.8 |   -24.05 |  -15.15 |  -1.45% |
| ordered1Exposure    | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered1Exposure    | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered1Saturation  | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered1Saturation  | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| ordered1Saturation  | paints     | 21, 23, 23, 22                  | 21, 22, 23, 21                   |    22.5 |    21.5 |     -0.5 |      -1 |  -4.44% |
| ordered1Saturation  | unmatched  | 3, 1, 1, 2                      | 3, 2, 1, 3                       |     1.5 |     2.5 |      0.5 |       1 |  66.67% |
| ordered1Saturation  | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered1Saturation  | rate       | 52.92, 57.89, 57.7, 55.17       | 53.15, 55.35, 58.1, 52.7         |   56.44 |   54.25 |    -1.12 |   -2.19 |  -3.88% |
| ordered1Saturation  | p50        | 20.7, 24.5, 24.4, 17.5          | 19.3, 20.8, 18.8, 20.4           |   22.55 |   19.85 |    -2.55 |    -2.7 | -11.97% |
| ordered1Saturation  | p95        | 25.1, 25.2, 25.9, 26.4          | 24.6, 25.2, 21.9, 25.1           |   25.55 |   24.85 |     -0.9 |    -0.7 |  -2.74% |
| ordered1Saturation  | gap        | 29.4, 27.3, 33.2, 32.3          | 33, 26.9, 30.1, 33.8             |   30.85 |   31.55 |     0.55 |     0.7 |   2.27% |
| ordered1Saturation  | reverse    | 25, 23.5, 24.4, 15.2            | 19.2, 23.9, 20.1, 20.2           |   23.95 |   20.15 |    -1.95 |    -3.8 | -15.87% |
| ordered1Saturation  | firstFinal | 15, 16.5, 17.4, 17.1            | 16.9, 27.5, 16.4, 28.3           |    16.8 |    22.2 |     6.45 |     5.4 |  32.14% |
| ordered1Saturation  | release    | 1041.6, 1025.3, 1052, 1038.2    | 1038.9, 1030.8, 1046.8, 1179.4   |  1039.9 | 1042.85 |      1.4 |    2.95 |   0.28% |
| ordered1Saturation  | last       | 1045.8, 1030.3, 1057.4, 1042.9  | 1043, 1035.6, 1050.8, 1184.4     | 1044.35 |  1046.9 |     1.25 |    2.55 |   0.24% |
| ordered1Saturation  | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered1Saturation  | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered4Exposure    | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered4Exposure    | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| ordered4Exposure    | paints     | 22, 23, 22, 22                  | 22, 21, 20, 22                   |      22 |    21.5 |       -1 |    -0.5 |  -2.27% |
| ordered4Exposure    | unmatched  | 2, 1, 2, 2                      | 2, 3, 4, 2                       |       2 |     2.5 |        1 |     0.5 |     25% |
| ordered4Exposure    | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered4Exposure    | rate       | 55.7, 58.38, 55.46, 55.23       | 55.25, 52.63, 50.31, 55.58       |   55.58 |   53.94 |     -2.8 |   -1.64 |  -2.95% |
| ordered4Exposure    | p50        | 21.2, 20.2, 23, 24              | 24.5, 24.2, 17.9, 24.2           |    22.1 |    24.2 |     1.75 |     2.1 |    9.5% |
| ordered4Exposure    | p95        | 25.2, 24.7, 25.1, 25            | 25.4, 26.5, 27.1, 25.3           |   25.05 |   25.95 |     1.05 |     0.9 |   3.59% |
| ordered4Exposure    | gap        | 25, 26, 33, 25.2                | 33.5, 29, 28.2, 26.9             |    25.6 |    28.6 |     2.35 |       3 |  11.72% |
| ordered4Exposure    | reverse    | 26.2, 18.5, 18.9, 25            | 24.6, 24.3, 27.1, 24.6           |   21.95 |    24.6 |      2.7 |    2.65 |  12.07% |
| ordered4Exposure    | firstFinal | 27.5, 17.3, 27.6, 33.2          | 26, 26.7, 17.8, 26.7             |   27.55 |   26.35 |       -4 |    -1.2 |  -4.36% |
| ordered4Exposure    | release    | 1037.5, 1035.1, 1032.7, 1038.5  | 1121.8, 1036.9, 1082.5, 1037.1   |  1036.3 |  1059.8 |     25.8 |    23.5 |   2.27% |
| ordered4Exposure    | last       | 1043, 1039.8, 1038.1, 1043.1    | 1127.1, 1042.1, 1087.1, 1042.3   |  1041.4 |  1064.7 |    25.65 |    23.3 |   2.24% |
| ordered4Exposure    | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered4Exposure    | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered4Saturation  | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered4Saturation  | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| ordered4Saturation  | paints     | 22, 21, 22, 21                  | 20, 21, 22, 22                   |    21.5 |    21.5 |        0 |       0 |      0% |
| ordered4Saturation  | unmatched  | 2, 3, 2, 3                      | 4, 3, 2, 2                       |     2.5 |     2.5 |        0 |       0 |      0% |
| ordered4Saturation  | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered4Saturation  | rate       | 55.36, 52.43, 55.26, 52.72      | 50.19, 52.72, 55.3, 55.32        |   53.99 |   54.01 |     0.16 |    0.02 |   0.04% |
| ordered4Saturation  | p50        | 24.2, 23.4, 24.2, 23.7          | 19.8, 23.1, 23.7, 24.6           |   23.95 |    23.4 |     -0.4 |   -0.55 |   -2.3% |
| ordered4Saturation  | p95        | 25.9, 31.9, 28.5, 26.2          | 26, 26, 25.6, 25.3               |   27.35 |    25.8 |     -1.9 |   -1.55 |  -5.67% |
| ordered4Saturation  | gap        | 30.3, 35.8, 34.5, 46.2          | 36.3, 30.1, 31, 28.7             |   35.15 |   30.55 |     -4.6 |    -4.6 | -13.09% |
| ordered4Saturation  | reverse    | 24.4, 24.4, 23.5, 24.3          | 20, 20.8, 24.4, 24               |   24.35 |    22.4 |    -1.95 |   -1.95 |  -8.01% |
| ordered4Saturation  | firstFinal | 27.8, 24.9, 27.8, 28.2          | 26.3, 28, 24.6, 26.8             |    27.8 |   26.55 |    -1.45 |   -1.25 |   -4.5% |
| ordered4Saturation  | release    | 1038.2, 1033.1, 1046.1, 1027    | 1041.4, 1108.6, 1094.9, 1027.4   | 1035.65 | 1068.15 |       26 |    32.5 |   3.14% |
| ordered4Saturation  | last       | 1043, 1039.2, 1051.2, 1032      | 1046.3, 1113.4, 1099.1, 1032.3   |  1041.1 |  1072.7 |     25.6 |    31.6 |   3.04% |
| ordered4Saturation  | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered4Saturation  | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered8Exposure    | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered8Exposure    | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| ordered8Exposure    | paints     | 22, 22, 21, 22                  | 20, 21, 20, 22                   |      22 |    20.5 |       -1 |    -1.5 |  -6.82% |
| ordered8Exposure    | unmatched  | 2, 2, 3, 2                      | 4, 3, 4, 2                       |       2 |     3.5 |        1 |     1.5 |     75% |
| ordered8Exposure    | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered8Exposure    | rate       | 55.18, 55.22, 52.82, 55.26      | 50.19, 52.61, 51.16, 55.39       |    55.2 |   51.88 |    -2.13 |   -3.32 |  -6.01% |
| ordered8Exposure    | p50        | 24.2, 24.4, 23.4, 23.9          | 23.7, 24.4, 25, 24.8             |   24.05 |    24.6 |     0.45 |    0.55 |   2.29% |
| ordered8Exposure    | p95        | 25.8, 25.2, 26.6, 25.1          | 25.5, 25.6, 28.4, 25.2           |    25.5 |   25.55 |     0.25 |    0.05 |    0.2% |
| ordered8Exposure    | gap        | 30.4, 29.1, 33.6, 34.5          | 34.1, 51.3, 40.9, 32.8           |      32 |    37.5 |      5.5 |     5.5 |  17.19% |
| ordered8Exposure    | reverse    | 25.3, 24.5, 22.9, 24.5          | 21.8, 24, 28.1, 25.2             |    24.5 |    24.6 |      0.1 |     0.1 |   0.41% |
| ordered8Exposure    | firstFinal | 26.4, 24.4, 30.2, 27.3          | 27, 23.6, 17.1, 27.5             |   26.85 |    25.3 |     -0.3 |   -1.55 |  -5.77% |
| ordered8Exposure    | release    | 1256.6, 1028.7, 1043.6, 1059.1  | 1067.3, 1042.6, 1130.8, 1066.3   | 1051.35 |  1066.8 |    10.55 |   15.45 |   1.47% |
| ordered8Exposure    | last       | 1261.5, 1033.8, 1048.7, 1064.1  | 1072.2, 1047.6, 1135.3, 1071     |  1056.4 |  1071.6 |    10.35 |    15.2 |   1.44% |
| ordered8Exposure    | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered8Exposure    | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered8Saturation  | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered8Saturation  | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| ordered8Saturation  | paints     | 20, 20, 19, 20                  | 21, 22, 20, 18                   |      20 |    20.5 |        1 |     0.5 |    2.5% |
| ordered8Saturation  | unmatched  | 4, 4, 5, 4                      | 3, 2, 4, 6                       |       4 |     3.5 |       -1 |    -0.5 |  -12.5% |
| ordered8Saturation  | passed     | 1, 1, 0, 1                      | 1, 1, 0, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered8Saturation  | rate       | 50.05, 50.93, 48.06, 50.85      | 53.16, 55.17, 50.89, 45.71       |   50.45 |   52.02 |     2.97 |    1.57 |   3.11% |
| ordered8Saturation  | p50        | 23.2, 23.4, 24.5, 24.5          | 24.1, 23.9, 24.3, 23.9           |   23.95 |      24 |     0.15 |    0.05 |   0.21% |
| ordered8Saturation  | p95        | 28.4, 25.7, 36.7, 27.7          | 27.3, 28.7, 36.2, 32.8           |   28.05 |   30.75 |     1.25 |     2.7 |   9.63% |
| ordered8Saturation  | gap        | 43.7, 34.2, 47.4, 44.2          | 46.2, 34.8, 44.8, 41.7           |   43.95 |   43.25 |    -0.95 |    -0.7 |  -1.59% |
| ordered8Saturation  | reverse    | 23.4, 25.3, 24.1, 24.4          | 22.7, 24.2, 24.3, 16.7           |   24.25 |   23.45 |     -0.9 |    -0.8 |   -3.3% |
| ordered8Saturation  | firstFinal | 28, 27, 28.9, 23.8              | 22.6, 27.6, 25.3, 27.2           |    27.5 |   26.25 |     -1.5 |   -1.25 |  -4.55% |
| ordered8Saturation  | release    | 1114, 1063.9, 1262.8, 1063.7    | 1063.4, 1062.8, 1156.6, 1261.8   | 1088.95 |    1110 |   -25.85 |   21.05 |   1.93% |
| ordered8Saturation  | last       | 1119.9, 1068.8, 1268.1, 1069.4  | 1069.4, 1067.9, 1161.2, 1267     | 1094.65 |  1115.3 |    -25.7 |   20.65 |   1.89% |
| ordered8Saturation  | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered8Saturation  | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered16Exposure   | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered16Exposure   | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| ordered16Exposure   | paints     | 19, 18, 20, 16                  | 17, 18, 16, 17                   |    18.5 |      17 |       -1 |    -1.5 |  -8.11% |
| ordered16Exposure   | unmatched  | 5, 6, 4, 8                      | 7, 6, 8, 7                       |     5.5 |       7 |        1 |     1.5 |  27.27% |
| ordered16Exposure   | passed     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered16Exposure   | rate       | 47.91, 45.32, 50.11, 40.23      | 42.72, 45.15, 40.14, 42.74       |   46.61 |   42.73 |    -2.68 |   -3.88 |  -8.32% |
| ordered16Exposure   | p50        | 25.1, 23.9, 24.8, 25.3          | 25.2, 23.9, 24.5, 25.1           |   24.95 |    24.8 |     -0.1 |   -0.15 |   -0.6% |
| ordered16Exposure   | p95        | 36.7, 37, 35.9, 37.3            | 37, 38.8, 38.2, 36.9             |   36.85 |    37.6 |     1.05 |    0.75 |   2.04% |
| ordered16Exposure   | gap        | 44.7, 38.8, 33.9, 45.1          | 34.2, 33.9, 50.6, 34.1           |   41.75 |   34.15 |     -7.7 |    -7.6 |  -18.2% |
| ordered16Exposure   | reverse    | 25.9, 23.3, 36.9, 53.4          | 25.2, 41.1, 57.8, 41.7           |    31.4 |    41.4 |     8.55 |      10 |  31.85% |
| ordered16Exposure   | firstFinal | 32.1, 24.9, 33.7, 30.2          | 25.4, 28.8, 27.6, 35.2           |   31.15 |    28.2 |     -1.1 |   -2.95 |  -9.47% |
| ordered16Exposure   | release    | 1091.7, 1063.5, 1186.1, 1104.9  | 1122.6, 1129.5, 1097.5, 1077.2   |  1098.3 | 1110.05 |      1.6 |   11.75 |   1.07% |
| ordered16Exposure   | last       | 1097.7, 1069.1, 1192.1, 1110.6  | 1128, 1135, 1102.5, 1082.8       | 1104.15 | 1115.25 |     1.25 |    11.1 |   1.01% |
| ordered16Exposure   | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered16Exposure   | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered16Saturation | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| ordered16Saturation | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| ordered16Saturation | paints     | 14, 18, 17, 15                  | 16, 17, 13, 15                   |      16 |    15.5 |     -0.5 |    -0.5 |  -3.13% |
| ordered16Saturation | unmatched  | 10, 6, 7, 9                     | 8, 7, 11, 9                      |       8 |     8.5 |      0.5 |     0.5 |   6.25% |
| ordered16Saturation | passed     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered16Saturation | rate       | 35.27, 45.08, 43.21, 37.65      | 40.17, 43.01, 33.1, 37.6         |   40.43 |   38.89 |    -1.06 |   -1.54 |  -3.81% |
| ordered16Saturation | p50        | 25.1, 24.7, 24.2, 28.2          | 24.9, 25.1, 25.3, 25.4           |    24.9 |    25.2 |      0.1 |     0.3 |    1.2% |
| ordered16Saturation | p95        | 41.2, 37.4, 45.2, 45.3          | 40.2, 40.1, 43.1, 44.7           |    43.2 |   41.65 |     -0.8 |   -1.55 |  -3.59% |
| ordered16Saturation | gap        | 49.7, 31.1, 46.3, 51.5          | 49.8, 37.3, 66, 55.2             |      48 |    52.5 |     4.95 |     4.5 |   9.38% |
| ordered16Saturation | reverse    | 25, 35.1, 43.3, 40              | 41.5, 23.5, 56.6, 24.9           |   37.55 |    33.2 |     0.85 |   -4.35 | -11.58% |
| ordered16Saturation | firstFinal | 24.9, 26.3, 29.7, 35.4          | 24.9, 25.1, 28.9, 24.6           |      28 |      25 |       -1 |      -3 | -10.71% |
| ordered16Saturation | release    | 1095.6, 1137, 1187.1, 1095.6    | 1053.6, 1210.4, 1121.4, 1220.6   |  1116.3 |  1165.9 |     15.7 |    49.6 |   4.44% |
| ordered16Saturation | last       | 1101.1, 1141.9, 1192.1, 1100.7  | 1059.1, 1215.9, 1125.9, 1225.9   |  1121.5 |  1170.9 |       16 |    49.4 |    4.4% |
| ordered16Saturation | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| ordered16Saturation | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| amount4Texture      | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| amount4Texture      | inputs     | 25, 25, 25, 25                  | 25, 25, 25, 25                   |      25 |      25 |        0 |       0 |      0% |
| amount4Texture      | paints     | 22, 23, 22, 20                  | 22, 23, 22, 23                   |      22 |    22.5 |        0 |     0.5 |   2.27% |
| amount4Texture      | unmatched  | 3, 2, 3, 5                      | 3, 2, 3, 2                       |       3 |     2.5 |        0 |    -0.5 | -16.67% |
| amount4Texture      | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| amount4Texture      | rate       | 54.67, 56.9, 54.5, 49.6         | 54.59, 56.93, 54.51, 56.92       |   54.59 |   55.76 |     0.02 |    1.17 |   2.14% |
| amount4Texture      | p50        | 24.1, 21.5, 24.2, 20.3          | 22.6, 24.2, 24.2, 24.6           |    22.8 |    24.2 |     1.35 |     1.4 |   6.14% |
| amount4Texture      | p95        | 25.4, 25.9, 26.9, 25.5          | 25.4, 26.8, 25.5, 26.6           |    25.7 |   26.05 |     0.45 |    0.35 |   1.36% |
| amount4Texture      | gap        | 34.2, 33.2, 27.6, 33.5          | 28.2, 27.8, 32.7, 21.9           |   33.35 |      28 |     -5.7 |   -5.35 | -16.04% |
| amount4Texture      | reverse    | 25.1, 23.4, 24.5, 24.7          | 19.8, 24.3, 24.2, 24.7           |    24.6 |   24.25 |    -0.15 |   -0.35 |  -1.42% |
| amount4Texture      | firstFinal | 25.4, 23.6, 25.7, 25.6          | 25.3, 24.8, 24.1, 24.2           |    25.5 |    24.5 |    -0.75 |      -1 |  -3.92% |
| amount4Texture      | release    | 1113.1, 1087.2, 1107.4, 1121.6  | 1095.5, 1103.4, 1111.8, 1083     | 1110.25 | 1099.45 |     -6.6 |   -10.8 |  -0.97% |
| amount4Texture      | last       | 1117.9, 1092.8, 1112.5, 1127.3  | 1101.2, 1109.3, 1116.7, 1088.3   |  1115.2 | 1105.25 |    -6.25 |   -9.95 |  -0.89% |
| amount4Texture      | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| amount4Texture      | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| earlierExposure     | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| earlierExposure     | inputs     | 25, 25, 25, 25                  | 25, 25, 25, 25                   |      25 |      25 |        0 |       0 |      0% |
| earlierExposure     | paints     | 20, 18, 21, 22                  | 21, 22, 22, 18                   |    20.5 |    21.5 |        1 |       1 |   4.88% |
| earlierExposure     | unmatched  | 5, 7, 4, 3                      | 4, 3, 3, 7                       |     4.5 |     3.5 |       -1 |      -1 | -22.22% |
| earlierExposure     | passed     | 0, 0, 1, 1                      | 1, 1, 1, 0                       |     0.5 |       1 |      0.5 |     0.5 |    100% |
| earlierExposure     | rate       | 48.67, 44.28, 51.17, 53.59      | 51.14, 53.49, 53.65, 44.5        |   49.92 |   52.31 |     2.48 |    2.39 |   4.79% |
| earlierExposure     | p50        | 19.9, 23.9, 24.6, 24            | 25, 21.6, 24.6, 23.6             |   23.95 |    24.1 |     -0.2 |    0.15 |   0.63% |
| earlierExposure     | p95        | 36.3, 36.2, 30.2, 30            | 29.6, 24.9, 30.5, 44.6           |    33.2 |   30.05 |     -3.2 |   -3.15 |  -9.49% |
| earlierExposure     | gap        | 42.3, 64.7, 30.4, 33.2          | 29.7, 41.8, 30.6, 41.6           |   37.75 |    36.1 |     -6.2 |   -1.65 |  -4.37% |
| earlierExposure     | reverse    | 19.5, 26.9, 18.7, 25.2          | 25, 21.6, 19.6, 19.5             |   22.35 |    20.6 |     -2.2 |   -1.75 |  -7.83% |
| earlierExposure     | firstFinal | 25, 23.3, 25.2, 26.6            | 25.1, 24.7, 25.2, 24.8           |    25.1 |   24.95 |     0.05 |   -0.15 |   -0.6% |
| earlierExposure     | release    | 1238.6, 1137.5, 1109.2, 1158.4  | 1120.2, 1140.9, 1174.3, 1158.1   | 1147.95 |  1149.5 |     1.55 |    1.55 |   0.14% |
| earlierExposure     | last       | 1243.9, 1143.6, 1114.4, 1164.2  | 1126.3, 1146.9, 1178.6, 1163.7   |  1153.9 |  1155.3 |      1.4 |     1.4 |   0.12% |
| earlierExposure     | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| earlierExposure     | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| earlierSaturation   | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| earlierSaturation   | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| earlierSaturation   | paints     | 20, 22, 21, 22                  | 22, 22, 20, 21                   |    21.5 |    21.5 |     -0.5 |       0 |      0% |
| earlierSaturation   | unmatched  | 4, 2, 3, 2                      | 2, 2, 4, 3                       |     2.5 |     2.5 |      0.5 |       0 |      0% |
| earlierSaturation   | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| earlierSaturation   | rate       | 50.93, 55.21, 52.92, 55.87      | 55.26, 55.23, 50.3, 52.92        |   54.06 |   54.08 |     -1.3 |    0.02 |   0.04% |
| earlierSaturation   | p50        | 22.6, 23.5, 23.9, 24.4          | 24.8, 24, 24.6, 25               |    23.7 |    24.7 |     0.65 |       1 |   4.22% |
| earlierSaturation   | p95        | 25.7, 26.2, 26.5, 25.6          | 25.2, 26.4, 27.5, 25.3           |   25.95 |   25.85 |    -0.05 |    -0.1 |  -0.39% |
| earlierSaturation   | gap        | 33.2, 44.8, 47.6, 29.9          | 33.6, 34.1, 42.2, 44.9           |      39 |   38.15 |     -2.5 |   -0.85 |  -2.18% |
| earlierSaturation   | reverse    | 24.2, 25.1, 19.2, 24.4          | 24.9, 24.1, 24.9, 25             |    24.3 |    24.9 |     0.65 |     0.6 |   2.47% |
| earlierSaturation   | firstFinal | 26.7, 29.9, 25.4, 24.5          | 25, 24.3, 25.1, 25.4             |   26.05 |   25.05 |       -1 |      -1 |  -3.84% |
| earlierSaturation   | release    | 1146.1, 1158.7, 1158.4, 1156.6  | 1193.4, 1106.2, 1163.4, 1117.2   |  1157.5 |  1140.3 |    -17.2 |   -17.2 |  -1.49% |
| earlierSaturation   | last       | 1151.3, 1163.8, 1163.3, 1161.7  | 1199, 1111.2, 1167.8, 1122.1     |  1162.5 | 1144.95 |   -17.55 |  -17.55 |  -1.51% |
| earlierSaturation   | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| earlierSaturation   | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| laterExposure       | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| laterExposure       | inputs     | 24, 24, 24, 24                  | 24, 24, 24, 24                   |      24 |      24 |        0 |       0 |      0% |
| laterExposure       | paints     | 22, 20, 21, 22                  | 20, 20, 21, 21                   |    21.5 |    20.5 |     -0.5 |      -1 |  -4.65% |
| laterExposure       | unmatched  | 2, 4, 3, 2                      | 4, 4, 3, 3                       |     2.5 |     3.5 |      0.5 |       1 |     40% |
| laterExposure       | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| laterExposure       | rate       | 55.14, 50.45, 52.82, 55.71      | 50.19, 50.4, 52.7, 52.78         |   53.98 |   51.55 |    -1.53 |   -2.43 |   -4.5% |
| laterExposure       | p50        | 24.7, 21.7, 24.6, 24.5          | 23.9, 23.4, 24.3, 24.6           |   24.55 |    24.1 |     -0.1 |   -0.45 |  -1.83% |
| laterExposure       | p95        | 25.9, 25.1, 26.3, 26.1          | 27.5, 26.7, 25.2, 25.4           |      26 |   26.05 |     0.45 |    0.05 |   0.19% |
| laterExposure       | gap        | 34.5, 44.9, 35.2, 31.9          | 43.6, 31.1, 33.6, 34.6           |   34.85 |    34.1 |     0.55 |   -0.75 |  -2.15% |
| laterExposure       | reverse    | 24.2, 34.9, 23.7, 24.8          | 24.6, 19.5, 24.7, 23.7           |    24.5 |   24.15 |    -0.35 |   -0.35 |  -1.43% |
| laterExposure       | firstFinal | 25.4, 25.3, 25, 24.6            | 25, 34.9, 26, 25                 |   25.15 |    25.5 |      0.7 |    0.35 |   1.39% |
| laterExposure       | release    | 1118, 1146, 1113.4, 1155.7      | 1126.5, 1113.4, 1129.2, 1114.1   |    1132 |  1120.3 |   -12.05 |   -11.7 |  -1.03% |
| laterExposure       | last       | 1122.7, 1151.2, 1117.7, 1160.3  | 1131.3, 1118.6, 1133.6, 1119.2   | 1136.95 | 1125.25 |      -12 |   -11.7 |  -1.03% |
| laterExposure       | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| laterExposure       | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| laterSaturation     | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| laterSaturation     | inputs     | 25, 25, 25, 25                  | 25, 25, 25, 25                   |      25 |      25 |        0 |       0 |      0% |
| laterSaturation     | paints     | 19, 21, 22, 22                  | 21, 20, 22, 21                   |    21.5 |      21 |     -0.5 |    -0.5 |  -2.33% |
| laterSaturation     | unmatched  | 6, 4, 3, 3                      | 4, 5, 3, 4                       |     3.5 |       4 |      0.5 |     0.5 |  14.29% |
| laterSaturation     | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| laterSaturation     | rate       | 46.96, 52.42, 55.32, 55.32      | 53.04, 49.64, 55.33, 52.82       |   53.87 |   52.93 |    -1.25 |   -0.94 |  -1.74% |
| laterSaturation     | p50        | 20, 24.7, 24.5, 24.5            | 19.8, 19.9, 24.5, 20             |    24.5 |   19.95 |    -2.35 |   -4.55 | -18.57% |
| laterSaturation     | p95        | 31, 31.1, 25.6, 26.5            | 28.3, 27.2, 25.1, 26.6           |   28.75 |    26.9 |     -1.6 |   -1.85 |  -6.43% |
| laterSaturation     | gap        | 48.5, 31.1, 34.8, 28.8          | 36.3, 52.2, 29.7, 29.5           |   32.95 |      33 |     -2.2 |    0.05 |   0.15% |
| laterSaturation     | reverse    | 28.2, 35.8, 24.2, 24.2          | 24.4, 19.1, 24.5, 20.6           |    26.2 |    22.5 |     -3.7 |    -3.7 | -14.12% |
| laterSaturation     | firstFinal | 25.3, 24.9, 23.9, 24.7          | 25.9, 16.7, 25.2, 25.5           |    24.8 |   25.35 |      0.7 |    0.55 |   2.22% |
| laterSaturation     | release    | 1134.9, 1131.4, 1146.2, 1119.3  | 1126.5, 1137.3, 1164, 1131.8     | 1133.15 | 1134.55 |      9.2 |     1.4 |   0.12% |
| laterSaturation     | last       | 1140.3, 1136.5, 1150.5, 1124    | 1131.3, 1143, 1168.1, 1136.2     |  1138.4 |  1139.6 |     9.35 |     1.2 |   0.11% |
| laterSaturation     | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| laterSaturation     | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| 24mp1               | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| 24mp1               | inputs     | 25, 25, 25, 25                  | 25, 25, 25, 25                   |      25 |      25 |        0 |       0 |      0% |
| 24mp1               | paints     | 24, 22, 20, 20                  | 20, 22, 20, 23                   |      21 |      21 |        0 |       0 |      0% |
| 24mp1               | unmatched  | 1, 3, 5, 5                      | 5, 3, 5, 2                       |       4 |       4 |        0 |       0 |      0% |
| 24mp1               | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| 24mp1               | rate       | 59.75, 54.86, 49.85, 49.6       | 49.39, 54.79, 49.75, 57.36       |   52.36 |   52.27 |    -0.09 |   -0.09 |  -0.17% |
| 24mp1               | p50        | 19.5, 19.7, 23.3, 19.8          | 19.7, 19.6, 19.8, 19.6           |   19.75 |   19.65 |    -0.15 |    -0.1 |  -0.51% |
| 24mp1               | p95        | 21.6, 21.1, 25.3, 21.3          | 22.5, 25.5, 21.1, 21.9           |   21.45 |    22.2 |     0.75 |    0.75 |    3.5% |
| 24mp1               | gap        | 27.6, 33.7, 60.8, 66.9          | 50.1, 33.4, 50.5, 33.5           |   47.25 |    41.8 |     -5.3 |   -5.45 | -11.53% |
| 24mp1               | reverse    | 20, 21.1, 23.7, 19.9            | 19.6, 19.4, 20, 19.6             |   20.55 |    19.6 |    -1.05 |   -0.95 |  -4.62% |
| 24mp1               | firstFinal | 17.4, 18.4, 17.9, 16.8          | 26.9, 26.2, 16.4, 18.3           |   17.65 |   22.25 |     4.65 |     4.6 |  26.06% |
| 24mp1               | release    | 4081.5, 3935.5, 4304.5, 4054.4  | 4110.4, 4268.8, 3992.9, 3914.2   | 4067.95 | 4051.65 |   -55.65 |   -16.3 |   -0.4% |
| 24mp1               | last       | 4086.7, 3941.2, 4309.4, 4059.6  | 4115.2, 4273.3, 3998.3, 3919.4   | 4073.15 | 4056.75 |   -55.85 |   -16.4 |   -0.4% |
| 24mp1               | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| 24mp1               | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| 24mp2               | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| 24mp2               | inputs     | 25, 25, 25, 25                  | 25, 25, 25, 25                   |      25 |      25 |        0 |       0 |      0% |
| 24mp2               | paints     | 21, 22, 21, 21                  | 23, 22, 22, 21                   |      21 |      22 |      0.5 |       1 |   4.76% |
| 24mp2               | unmatched  | 4, 3, 4, 4                      | 2, 3, 3, 4                       |       4 |       3 |     -0.5 |      -1 |    -25% |
| 24mp2               | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| 24mp2               | rate       | 52.2, 55.22, 52.14, 51.98       | 57.13, 54.55, 54.58, 52.91       |   52.17 |   54.56 |     1.69 |    2.39 |   4.58% |
| 24mp2               | p50        | 19.5, 16.7, 23.7, 20.2          | 19.7, 19.8, 19.5, 23.4           |   19.85 |   19.75 |     1.65 |    -0.1 |   -0.5% |
| 24mp2               | p95        | 24.1, 25, 25.9, 27.8            | 28.4, 23.6, 25.4, 28.8           |   25.45 |    26.9 |     0.25 |    1.45 |    5.7% |
| 24mp2               | gap        | 51.8, 33.1, 78.4, 40.6          | 35, 52.6, 44.8, 37               |    46.2 |    40.9 |    -10.2 |    -5.3 | -11.47% |
| 24mp2               | reverse    | 54.5, 24.9, 23.7, 23.4          | 19.8, 19.3, 23.1, 16.7           |    24.3 |   19.55 |    -6.15 |   -4.75 | -19.55% |
| 24mp2               | firstFinal | 29.8, 31.5, 16.8, 15.1          | 17.7, 33.9, 25.3, 28.8           |    23.3 |   27.05 |     5.45 |    3.75 |  16.09% |
| 24mp2               | release    | 4247.7, 3979.4, 4367.8, 4353.4  | 4084.4, 4106.2, 4154.8, 4491     | 4300.55 |  4130.5 |   -18.25 | -170.05 |  -3.95% |
| 24mp2               | last       | 4252.6, 3983.1, 4372.2, 4358.2  | 4089.4, 4111, 4159.6, 4496       |  4305.4 |  4135.3 |   -17.65 |  -170.1 |  -3.95% |
| 24mp2               | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| 24mp2               | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| 24mp3               | drags      | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| 24mp3               | inputs     | 25, 25, 25, 25                  | 25, 25, 25, 25                   |      25 |      25 |        0 |       0 |      0% |
| 24mp3               | paints     | 21, 22, 23, 14                  | 21, 22, 20, 21                   |    21.5 |      21 |        0 |    -0.5 |  -2.33% |
| 24mp3               | unmatched  | 4, 3, 2, 11                     | 4, 3, 5, 4                       |     3.5 |       4 |        0 |     0.5 |  14.29% |
| 24mp3               | passed     | 1, 1, 1, 1                      | 1, 1, 1, 1                       |       1 |       1 |        0 |       0 |      0% |
| 24mp3               | rate       | 52.02, 54.54, 56.96, 35.18      | 52.98, 54.52, 49.36, 51.9        |   53.28 |   52.44 |     0.47 |   -0.84 |  -1.58% |
| 24mp3               | p50        | 23.3, 19.8, 19.9, 19.4          | 24.2, 19.8, 19.6, 20             |   19.85 |    19.9 |      0.3 |    0.05 |   0.25% |
| 24mp3               | p95        | 28.7, 24.6, 25.3, 28.3          | 25.3, 26.1, 28.2, 25.4           |    26.8 |   25.75 |     -0.7 |   -1.05 |  -3.92% |
| 24mp3               | gap        | 36.5, 28.4, 28.3, 156.1         | 29.2, 28.1, 59.4, 36.4           |   32.45 |    32.8 |     -3.8 |    0.35 |   1.08% |
| 24mp3               | reverse    | 20, 24.6, 18.7, 125             | 22.9, 19.8, 21.5, 18.6           |    22.3 |   20.65 |       -1 |   -1.65 |   -7.4% |
| 24mp3               | firstFinal | 26.6, 26.3, 35.3, 16.7          | 25.5, 16.5, 26.7, 16.6           |   26.45 |   21.05 |    -4.85 |    -5.4 | -20.42% |
| 24mp3               | release    | 4973, 4159.9, 4399.7, 4380.2    | 4336.9, 4227.3, 4432.3, 4276.6   | 4389.95 | 4306.75 |    -35.5 |   -83.2 |   -1.9% |
| 24mp3               | last       | 4978, 4165.4, 4405, 4384.8      | 4340.8, 4232.2, 4438, 4281.2     |  4394.9 |    4311 |    -35.3 |   -83.9 |  -1.91% |
| 24mp3               | hidden     | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |
| 24mp3               | stale      | 0, 0, 0, 0                      | 0, 0, 0, 0                       |       0 |       0 |        0 |       0 |       — |

</details>

<details>
<summary>Memory and transfer sizes across workloads</summary>

Size fields from all the above cases are collected here. `bytes`, `written`, `speculative` and `memoryBytes` use bytes. Working-set and managed allocation measures are distinct. See each workload for definitions.

| Case                           | Metric      | B runs                                     | A runs                                     |         B |         A | Paired Δ |      Δ |    Δ % |
| ------------------------------ | ----------- | ------------------------------------------ | ------------------------------------------ | --------: | --------: | -------: | -----: | -----: |
| probe-cold-EV-click-release    | peakMiB     | 1622.7, 1651.92, 1677.61, 1577.61          | 1635.41, 1658.02, 1643.47, 1633.92         |   1637.31 |   1639.44 |     9.41 |   2.13 |  0.13% |
| probe-cold-EV-click-release    | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-cold-EV-click-release    | memoryBytes | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-cold-EV-50-release       | peakMiB     | 1646.84, 1630.25, 1598.58, 1616.14         | 1682.13, 1679.73, 1659.08, 1596.64         |    1623.2 |    1669.4 |    42.38 |   46.2 |  2.85% |
| probe-cold-EV-50-release       | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-cold-EV-50-release       | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-cold-EV-100-release      | peakMiB     | 1649.97, 1673.73, 1604.69, 1596.84         | 1682.48, 1618.55, 1641.58, 1716.8          |   1627.33 |   1662.03 |     34.7 |   34.7 |  2.13% |
| probe-cold-EV-100-release      | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-cold-EV-100-release      | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-cold-EV-250-release      | peakMiB     | 1675.41, 1650.78, 1617.17, 1770.75         | 1661.03, 1734.92, 1663.73, 1704.11         |    1663.1 |   1683.92 |    16.09 |  20.82 |  1.25% |
| probe-cold-EV-250-release      | bytes       | 19493696, 19493696, 38987392, 38987392     | 38987392, 19493696, 38987392, 19493696     |  29240544 |  29240544 |        0 |      0 |     0% |
| probe-cold-EV-250-release      | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-cold-EV-50-cancel        | peakMiB     | 1603.06, 1608.77, 1609.25, 1658.13         | 1630.25, 1630.25, 1669.58, 1613.39         |   1609.01 |   1630.25 |    24.34 |  21.24 |  1.32% |
| probe-cold-EV-50-cancel        | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-cold-EV-50-cancel        | memoryBytes | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-cold-EV-3000-release     | peakMiB     | 1652, 1643.41, 1683.58, 1678.83            | 1619.11, 1571.67, 1636.16, 1655.25         |   1665.41 |   1627.63 |   -40.16 | -37.78 | -2.27% |
| probe-cold-EV-3000-release     | bytes       | 116962176, 116962176, 116962176, 116962176 | 116962176, 116962176, 116962176, 116962176 | 116962176 | 116962176 |        0 |      0 |     0% |
| probe-cold-EV-3000-release     | memoryBytes | 116962176, 116962176, 116962176, 116962176 | 116962176, 116962176, 116962176, 116962176 | 116962176 | 116962176 |        0 |      0 |     0% |
| probe-cold-WB-100-release      | peakMiB     | 1685.25, 1623.84, 1650.53, 1665.92         | 1642.94, 1588.48, 1673.59, 1634.78         |   1658.22 |   1638.86 |   -33.25 | -19.36 | -1.17% |
| probe-cold-WB-100-release      | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-cold-WB-100-release      | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-automatic-EV-100-release | peakMiB     | 1688.38, 1705.59, 1757.72, 1620.56         | 1619.16, 1686.16, 1665.58, 1767.3          |   1696.99 |   1675.87 |   -44.33 | -21.12 | -1.24% |
| probe-automatic-EV-100-release | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-automatic-EV-100-release | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-automatic-WB-100-release | peakMiB     | 1620.23, 1684.19, 1756.8, 1633.92          | 1691.36, 1671.23, 1664.2, 1618.73          |   1659.06 |   1667.72 |   -14.07 |   8.66 |  0.52% |
| probe-automatic-WB-100-release | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-automatic-WB-100-release | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-disk-EV-100-release      | peakMiB     | 1608.89, 1752.25, 1695.48, 1668.2          | 1590.56, 1732.67, 1613.42, 1716.11         |   1681.84 |   1664.76 |   -18.95 | -17.08 | -1.02% |
| probe-disk-EV-100-release      | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-disk-EV-100-release      | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-disk-WB-100-release      | peakMiB     | 1741.33, 1661.28, 1663.7, 1669.97          | 1727.09, 1693.41, 1670.39, 1703.09         |   1666.84 |   1698.25 |    19.41 |  31.41 |  1.88% |
| probe-disk-WB-100-release      | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-disk-WB-100-release      | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-gpu-EV-100-release       | peakMiB     | 1709.55, 1665.39, 1579.41, 1735.48         | 1545.55, 1726.75, 1623.27, 1628.09         |   1687.47 |   1625.68 |   -31.77 | -61.79 | -3.66% |
| probe-gpu-EV-100-release       | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-gpu-EV-100-release       | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-gpu-WB-100-release       | peakMiB     | 1525.28, 1608.83, 1618.72, 1716.23         | 1668.55, 1670.48, 1614.48, 1684.53         |   1613.78 |   1669.51 |     28.7 |  55.73 |  3.45% |
| probe-gpu-WB-100-release       | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-gpu-WB-100-release       | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-late-EV-100-release      | peakMiB     | 1723.39, 1749.95, 1746.53, 1749.81         | 1831.75, 1849.64, 1725.02, 1769.75         |   1748.17 |   1800.75 |    59.81 |  52.58 |  3.01% |
| probe-late-EV-100-release      | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-late-EV-100-release      | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| probe-late-WB-100-release      | peakMiB     | 1708.66, 1591.48, 1635.33, 1767.72         | 1663.03, 1650.2, 1708.09, 1810.67          |   1671.99 |   1685.56 |    50.84 |  13.57 |  0.81% |
| probe-late-WB-100-release      | bytes       | 19493696, 19493696, 19493696, 19493696     | 19493696, 19493696, 19493696, 19493696     |  19493696 |  19493696 |        0 |      0 |     0% |
| probe-late-WB-100-release      | memoryBytes | 38987392, 38987392, 38987392, 38987392     | 38987392, 38987392, 38987392, 38987392     |  38987392 |  38987392 |        0 |      0 |     0% |
| cold-fit                       | ramMiB      | 911.53, 911.53, 911.53, 911.53             | 911.53, 911.53, 911.53, 911.53             |    911.53 |    911.53 |        0 |      0 |     0% |
| cold-fit                       | gpuMiB      | 2195.62, 2195.62, 2195.62, 2195.62         | 2195.62, 2195.62, 2195.62, 2195.62         |   2195.62 |   2195.62 |        0 |      0 |     0% |
| cold-fit-depth                 | ramMiB      | 835.96, 835.96, 835.96, 835.96             | 835.96, 835.96, 835.96, 835.96             |    835.96 |    835.96 |        0 |      0 |     0% |
| cold-fit-depth                 | gpuMiB      | 1612.35, 1612.35, 1612.35, 1612.35         | 1612.35, 1612.35, 1612.35, 1612.35         |   1612.35 |   1612.35 |        0 |      0 |     0% |
| D                              | peakMiB     | 1274.56, 1286.36, 1266.06, 1275.22         | 1264.42, 1275.56, 1279.25, 1282.42         |   1274.89 |    1277.4 |    -1.47 |   2.51 |   0.2% |
| focus                          | peakMiB     | 1238.36, 1380.98, 1174.11, 1340.75         | 1172.13, 1245.41, 1301.86, 1278.11         |   1289.55 |   1261.76 |   -64.44 | -27.79 | -2.16% |
| radius                         | peakMiB     | 1388.17, 1374, 1318.38, 1160.06            | 1122.06, 1329.09, 1348.92, 1268.41         |   1346.19 |   1298.75 |    -7.18 | -47.44 | -3.52% |
| controls                       | peakMiB     | 3915.77, 4055.28, 3830.75, 4084.58         | 4025.83, 4152.08, 4023.81, 3891.3          |   3985.53 |   4024.82 |   103.43 |  39.29 |  0.99% |
| rapid-cold                     | bytes       | 0, 0, 0, 0                                 | 0, 0, 0, 0                                 |         0 |         0 |        0 |      0 |      — |
| rapid-cold                     | speculative | 0, 0, 0, 0                                 | 0, 0, 0, 0                                 |         0 |         0 |        0 |      0 |      — |
| rapid-preseeded                | bytes       | 175443264, 175443264, 175443264, 175443264 | 175443264, 175443264, 175443264, 175443264 | 175443264 | 175443264 |        0 |      0 |     0% |
| rapid-preseeded                | speculative | 0, 0, 0, 0                                 | 0, 0, 0, 0                                 |         0 |         0 |        0 |      0 |      — |
| rapid-warm                     | bytes       | 175443264, 175443264, 175443264, 175443264 | 175443264, 175443264, 175443264, 175443264 | 175443264 | 175443264 |        0 |      0 |     0% |
| rapid-warm                     | speculative | 0, 0, 0, 0                                 | 0, 0, 0, 0                                 |         0 |         0 |        0 |      0 |      — |
| rapid-predicted                | bytes       | 175443264, 175443264, 175443264, 175443264 | 175443264, 175443264, 175443264, 175443264 | 175443264 | 175443264 |        0 |      0 |     0% |
| rapid-predicted                | speculative | 0, 0, 0, 0                                 | 0, 0, 0, 0                                 |         0 |         0 |        0 |      0 |      — |
| idle-work                      | bytes       | 0, 0, 0, 0                                 | 0, 0, 0, 0                                 |         0 |         0 |        0 |      0 |      — |
| idle-work                      | speculative | 0, 0, 0, 0                                 | 0, 0, 0, 0                                 |         0 |         0 |        0 |      0 |      — |
| idle-work                      | written     | 116999040, 116999040, 116999040, 116999040 | 116999040, 116999040, 116999040, 116999040 | 116999040 | 116999040 |        0 |      0 |     0% |
| rapid-automatic                | bytes       | 194936960, 194936960, 194936960, 194936960 | 194936960, 194936960, 194936960, 194936960 | 194936960 | 194936960 |        0 |      0 |     0% |
| rapid-automatic                | speculative | 0, 0, 0, 0                                 | 0, 0, 0, 0                                 |         0 |         0 |        0 |      0 |      — |
| fresh-workers                  | bytes       | 43844411, 43844411, 43844411, 43844411     | 43844411, 43844411, 43844411, 43844411     |  43844411 |  43844411 |        0 |      0 |     0% |
| fresh-workers                  | gpuMiB      | 387.87, 387.87, 387.87, 387.87             | 387.87, 387.87, 387.87, 387.87             |    387.87 |    387.87 |        0 |      0 |     0% |
| fresh-workers                  | rssMiB      | 986.11, 986.09, 986.19, 986.22             | 986.2, 986.2, 986.17, 986.2                |    986.15 |     986.2 |     0.03 |   0.05 |  0.01% |
| subsequent                     | bytes       | 43844411, 43844411, 43844411, 43844411     | 43844411, 43844411, 43844411, 43844411     |  43844411 |  43844411 |        0 |      0 |     0% |
| subsequent                     | gpuMiB      | 387.87, 387.87, 387.87, 387.87             | 387.87, 387.87, 387.87, 387.87             |    387.87 |    387.87 |        0 |      0 |     0% |
| subsequent                     | rssMiB      | 986.19, 986.22, 986.22, 986.09             | 986.16, 986.08, 986.08, 986.2              |    986.21 |    986.12 |    -0.09 |  -0.09 | -0.01% |
| warm-working-source            | bytes       | 43844411, 43844411, 43844411, 43844411     | 43844411, 43844411, 43844411, 43844411     |  43844411 |  43844411 |        0 |      0 |     0% |
| warm-working-source            | gpuMiB      | 387.87, 387.87, 387.87, 387.87             | 387.87, 387.87, 387.87, 387.87             |    387.87 |    387.87 |        0 |      0 |     0% |
| warm-working-source            | rssMiB      | 986.22, 986.22, 986.09, 986.22             | 986.06, 986.06, 986.19, 986.22             |    986.22 |    986.13 |    -0.08 |  -0.09 | -0.01% |
| retained-preparation-retry     | bytes       | 43844411, 43844411, 43844411, 43844411     | 43844411, 43844411, 43844411, 43844411     |  43844411 |  43844411 |        0 |      0 |     0% |
| retained-preparation-retry     | gpuMiB      | 387.87, 387.87, 387.87, 387.87             | 387.87, 387.87, 387.87, 387.87             |    387.87 |    387.87 |        0 |      0 |     0% |
| retained-preparation-retry     | rssMiB      | 986.23, 986.22, 986.19, 986.22             | 986.08, 986.08, 986.17, 986.2              |    986.22 |    986.13 |    -0.08 |  -0.09 | -0.01% |
| A                              | peakMiB     | 1243.17, 1250, 1258.28, 1247.8             | 1223.38, 1262.03, 1271.48, 1252.53         |    1248.9 |   1257.28 |     8.38 |   8.38 |  0.67% |
| B                              | peakMiB     | 1394.53, 1396.53, 1387.53, 1351.98         | 1361.38, 1364.53, 1413.55, 1380.5          |   1391.03 |   1372.51 |    -2.99 | -18.52 | -1.33% |
| C                              | peakMiB     | 2107.69, 2018.25, 2068.28, 2043.44         | 2096.69, 2080.63, 1999.06, 2048.42         |   2055.86 |   2064.53 |    -3.01 |   8.67 |  0.42% |
| active1Exposure                | peakMiB     | 1380.69, 1366.25, 1308.28, 1346.34         | 1327.64, 1360.53, 1324.64, 1354.83         |    1356.3 |   1341.24 |     1.39 | -15.06 | -1.11% |
| active1Saturation              | peakMiB     | 1416.34, 1401.8, 1347.48, 1369.56          | 1378.09, 1388.23, 1397.72, 1430.09         |   1385.68 |   1392.97 |    18.34 |   7.29 |  0.53% |
| active4Exposure                | peakMiB     | 1441.98, 1448.58, 1392.23, 1424.8          | 1424.13, 1486.17, 1466.48, 1475.14         |   1433.39 |   1470.81 |    43.97 |  37.42 |  2.61% |
| active4Saturation              | peakMiB     | 1453.19, 1464.3, 1496.83, 1437.19          | 1461.23, 1493.84, 1525.16, 1466.56         |   1458.74 |    1480.2 |    28.85 |  21.46 |  1.47% |
| active8Exposure                | peakMiB     | 1536.73, 1528.13, 1535.48, 1542.41         | 1526.52, 1515.42, 1532.11, 1530.41         |   1536.11 |   1528.47 |   -11.11 |  -7.64 |  -0.5% |
| active8Saturation              | peakMiB     | 1697.56, 1632.3, 1602.64, 1610.59          | 1629.11, 1637.11, 1603.02, 1683.25         |   1621.44 |   1633.11 |     2.59 |  11.67 |  0.72% |
| active16Exposure               | peakMiB     | 1669.88, 1662.2, 1685.78, 1690.05          | 1663.7, 1645.38, 1677.02, 1687.23          |   1677.83 |   1670.36 |    -7.47 |  -7.47 | -0.45% |
| active16Saturation             | peakMiB     | 1679.77, 1669.41, 1668.61, 1697.56         | 1674.16, 1656.08, 1678.64, 1692.7          |   1674.59 |    1676.4 |    -5.24 |   1.81 |  0.11% |
| neutral1Exposure               | peakMiB     | 1332.88, 1304.86, 1315, 1328.81            | 1335.59, 1323.84, 1358.05, 1350.11         |    1321.9 |   1342.85 |    20.14 |  20.95 |  1.58% |
| neutral1Saturation             | peakMiB     | 1346.45, 1371.16, 1406.95, 1374.94         | 1349.56, 1335.42, 1370.53, 1361.45         |   1373.05 |   1355.51 |   -24.62 | -17.54 | -1.28% |
| neutral4Exposure               | peakMiB     | 1449.39, 1461.69, 1396.38, 1459.58         | 1453.03, 1428.33, 1444.11, 1438.55         |   1454.49 |   1441.33 |     -8.7 | -13.16 |  -0.9% |
| neutral4Saturation             | peakMiB     | 1459.72, 1487.53, 1396.75, 1476.52         | 1463.91, 1407.5, 1465.31, 1438.78          |   1468.12 |   1451.35 |   -16.78 | -16.77 | -1.14% |
| neutral8Exposure               | peakMiB     | 1548.38, 1536.47, 1535.06, 1557.8          | 1557.28, 1540.02, 1552.53, 1509.42         |   1542.43 |   1546.28 |     6.22 |   3.85 |  0.25% |
| neutral8Saturation             | peakMiB     | 1662.97, 1604.14, 1640.31, 1679.11         | 1631.5, 1592.03, 1671.75, 1626.19          |   1651.64 |   1628.85 |   -21.79 | -22.79 | -1.38% |
| neutral16Exposure              | peakMiB     | 1683.67, 1639.77, 1649.28, 1709.36         | 1680.78, 1661.02, 1695.33, 1673.27         |   1666.47 |   1677.03 |     9.18 |  10.56 |  0.63% |
| neutral16Saturation            | peakMiB     | 1707.84, 1664.22, 1642.75, 1694.69         | 1681.08, 1687.56, 1711.95, 1662.69         |   1679.45 |   1684.32 |    -1.71 |   4.87 |  0.29% |
| ordered1Exposure               | peakMiB     | 1657.06, 1655.5, 1681.73, 1628.98          | 1576.72, 1604.81, 1641.22, 1646.38         |   1656.28 |   1623.01 |    -45.6 | -33.27 | -2.01% |
| ordered1Saturation             | peakMiB     | 1656.53, 1676.86, 1654.3, 1716.72          | 1673.92, 1626.63, 1630.48, 1719.52         |   1666.69 |    1652.2 |   -10.51 | -14.49 | -0.87% |
| ordered4Exposure               | peakMiB     | 1656.48, 1671.89, 1693.58, 1658.19         | 1693.72, 1674.03, 1745.16, 1682.84         |   1665.04 |   1688.28 |    30.95 |  23.24 |   1.4% |
| ordered4Saturation             | peakMiB     | 1745.59, 1745.02, 1726.36, 1725.53         | 1742.78, 1741.69, 1738.03, 1700.56         |   1735.69 |   1739.86 |    -3.07 |   4.17 |  0.24% |
| ordered8Exposure               | peakMiB     | 1701.05, 1728.89, 1702.58, 1788.27         | 1779.56, 1722.88, 1749.86, 1796.41         |   1715.74 |   1764.71 |    27.71 |  48.97 |  2.85% |
| ordered8Saturation             | peakMiB     | 1724.13, 1777.61, 1771.5, 1759.33          | 1783.38, 1764.28, 1770.11, 1752.06         |   1765.41 |   1767.19 |    -4.33 |   1.78 |   0.1% |
| ordered16Exposure              | peakMiB     | 1772.02, 1801.72, 1820.13, 1770.02         | 1773.91, 1730.23, 1748.25, 1778.09         |   1786.87 |   1761.08 |    -34.8 | -25.79 | -1.44% |
| ordered16Saturation            | peakMiB     | 1785.58, 1770.91, 1815.22, 1774.3          | 1786.22, 1767.08, 1765.86, 1733.38         |   1779.94 |   1766.47 |   -22.38 | -13.47 | -0.76% |
| amount4Texture                 | peakMiB     | 1618.48, 1610.91, 1603.94, 1637.98         | 1624.39, 1590.72, 1616.8, 1645.97          |    1614.7 |    1620.6 |     6.95 |    5.9 |  0.37% |
| earlierExposure                | peakMiB     | 1672.53, 1665.42, 1658.27, 1704.45         | 1671.59, 1652.17, 1712.17, 1665.11         |   1668.97 |   1668.35 |    -7.09 |  -0.62 | -0.04% |
| earlierSaturation              | peakMiB     | 1634.28, 1668.95, 1636.81, 1666.63         | 1731.98, 1670.09, 1676, 1711.03            |   1651.72 |   1693.51 |     41.8 |  41.79 |  2.53% |
| laterExposure                  | peakMiB     | 1670.14, 1672.95, 1709.06, 1680.45         | 1703.67, 1697.69, 1667.34, 1717.25         |    1676.7 |   1700.68 |    29.13 |  23.98 |  1.43% |
| laterSaturation                | peakMiB     | 1717.95, 1740.55, 1734.98, 1769.56         | 1741.88, 1708.69, 1710.78, 1707.34         |   1737.76 |   1709.74 |   -28.03 | -28.02 | -1.61% |
| 24mp1                          | peakMiB     | 3124.94, 3306.64, 3234.7, 3235.47          | 3166.63, 3562.14, 3171.42, 3207.8          |   3235.09 |   3189.61 |     7.01 | -45.48 | -1.41% |
| 24mp2                          | peakMiB     | 3749.44, 3589.52, 3830.75, 4084.58         | 4025.83, 4099.81, 3951.17, 3891.3          |    3790.1 |    3988.5 |   198.41 |  198.4 |  5.23% |
| 24mp3                          | peakMiB     | 3915.77, 4055.28, 3817.31, 3934.73         | 3927.38, 4152.08, 4023.81, 3597.09         |   3925.25 |    3975.6 |     54.2 |  50.35 |  1.28% |

</details>
