# Edited RAW previews on Apple Silicon — Round 5

[PR #252](https://github.com/VaclavKlima/Irodori/pull/252) · [review and seven threads](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6468794130) · [task #46](https://github.com/VaclavKlima/Irodori/issues/46)

Measured December 22–23, 2026 on one M4 Pro Mac. The numbers below are for the checked-in Sony fixtures, not a private catalog or a comparison against another application.

## What changed for a photographer

**You can start adjusting a heavy Sony RAW before full resolution arrives.** On the ordinary cold open, the first trusted Exposure input was accepted at **0.742 s** and the first visible change arrived at **1.134 s**. Before, the slider was disabled at Fit in all three trials. The driver had to wait for native, with first input at **8.645 s**. The control never produced a qualifying early paint. There is no percentage claim for a missing baseline.

After a batch of edits, the application now prepares a bounded set of previews without selecting the photos. Following the same 12-second idle window the candidate filled all six slots in each trial and showed the right photo in **30 of 30** brief selections, all under 100 ms. Before, none hit. With no preparation at all, **both still missed 30 of 30**. A cached image is a navigation aid, not a RAW editing source.

**Storage cost:** the six previews and their histograms used 116,999,040 bytes (111.58 MiB) per catalog, inside the existing preview budget. At this size the cache traded about 18.6 MiB per photo for a 52 ms median return. It can evict older entries. It does not prepare an entire folder, and the 12 seconds is the observation window, not a measured time to fill all six slots.

**Interruption cost:** in a [separate test](#selecting-a-raw-while-a-saved-preview-is-being-generated), selecting an unprepared RAW just as generation was running took 752 ms to show the edited preview instead of 638 ms on the old build. The gains apply most clearly after the background job has had time to finish.

| Three matched pairs on the same Mac                      |             Before |              After |    Absolute change |  Relative change |
| -------------------------------------------------------- | -----------------: | -----------------: | -----------------: | ---------------: |
| Selection → accepted Exposure, ordinary                  |          8645.2 ms |           741.6 ms |         −7903.6 ms |          −91.42% |
| Selection → first matching Exposure paint, ordinary      |        unavailable |          1133.5 ms |                  — |                — |
| Same paint with original native reply held               |            blocked |          1129.2 ms |                  — |                — |
| Temperature paint on the saved-Depth recipe, native held |            blocked |          1232.9 ms |                  — |                — |
| Eight masks, first correct Fit                           |           785.7 ms |           753.1 ms |           −32.6 ms |           −4.15% |
| Eight masks, native                                      |          8681.8 ms |          7421.0 ms |         −1260.8 ms |          −14.52% |
| Different eight masks and saved Depth, first correct Fit |           936.2 ms |           913.2 ms |           −23.0 ms |           −2.46% |
| Same saved-Depth recipe, native                          |          6339.2 ms |          5080.8 ms |         −1258.4 ms |          −19.85% |
| Mask visibility change, newly computed Fit               |          229.65 ms |          219.75 ms |           −9.90 ms |           −4.31% |
| Mask visibility change, GPU reuse                        |           24.60 ms |           25.55 ms |           +0.95 ms |           +3.86% |
| Mask visibility change, disk Fit reuse                   |           72.45 ms |           72.65 ms |           +0.20 ms |           +0.28% |
| Masked RAW Exposure D, useful updates/s                  |              23.90 |              28.90 |              +5.00 |          +20.92% |
| D, input → visible p50 / p95                             |   54.90 / 61.80 ms |   44.25 / 54.90 ms |  −10.65 / −6.90 ms | −19.40 / −11.17% |
| 100% WB, release → first final value                     |            16.4 ms |             9.7 ms |            −6.7 ms |          −40.85% |
| Depth focus / radius, release → normal                   | 5772.3 / 5710.5 ms | 5208.4 / 5368.3 ms | −563.9 / −342.2 ms |   −9.77 / −5.99% |
| Last local agent call → matched normal paint             |          2323.3 ms |          2039.7 ms |          −283.6 ms |          −12.21% |
| Following manual change                                  |          2172.9 ms |          1948.2 ms |          −224.7 ms |          −10.34% |
| Continuous HDR Fit Exposure, images / 40                 |                  7 |                 10 |                 +3 |          +42.86% |
| Continuous HDR Fit Exposure, p95                         |            99.3 ms |            68.7 ms |           −30.6 ms |          −30.82% |
| Fresh full-size HDR export, median of ten-file p95s      |         3155.05 ms |         3133.87 ms |          −21.18 ms |           −0.67% |

These are paired-series medians, not historical comparisons. The full [measurements](#matched-measurements) show every pair. [Review status](#review-dispositions) · [diagnostics](#reliability-and-diagnostic-measurements) · [verification](#registered-verification) · [reproduction](#reproduction-and-identities) · [machine-readable summary](#machine-readable-summary).

### Acceptance and regressions

- **Stable matched runs:** 19/19 core cases in each of six runs (114/114). Across all 30 cases per arm per pair, Before passed 75/90 and After 87/90. No paired skips. Each control missed automatic coverage, all three early-edit cases and the HDR slider test. Each candidate missed the HDR slider test. All 18 isolated retries of those paired failures also failed. The failures remain in the denominators. These were B→A, A→B, B→A; OS/driver cache state and the overnight interruption are not controlled. Three pairs are not a confidence interval.
- **Interaction is still not instantaneous.** The baseline ordinary arm eventually accepted 12 changes after native; the early observer recorded no matched visible change before its deadline. Both held controls accepted zero. The candidate matched 6/12 changes per scenario (18/36 altogether), including the released value, with no timeouts. First-input-to-first-paint median was 391.8 ms ordinary. Early editing still superseded native work: after actually committing new Exposure the final result was at 8473.4 ms on the ordinary path, not the 7421.0 ms for opening the saved recipe unchanged.
- **Native still misses the 3 s goal.** The non-Depth savings were 2406.8, 892.5 and 1254.9 ms; the Depth savings 1197.8, 1138.0 and 1258.4 ms. Across the three runs, nearest-rank p95 went 9229.5 → 7789.3 ms and 6357.6 → 5159.8 ms respectively. Both cold Fits still exceed 300 ms. Detail 2249.82 → 1725.09 ms (−23.32%), crop 1731.43 → 1107.04 (−36.06%), ordered mask composition 1624.33 → 1585.75 (−2.38%) and reply-to-native 1395.80 → 1306.17 (−6.42%) explain more than any decoder change. The mask worker as a whole barely changed, 2153.09 → 2149.09 ms, and **rose** 978.70 → 997.20 ms on the Depth recipe. Storage and validation still matter. The within-run native-minus-no-Fit median grew 324.5 → 707.2 ms and 147.4 → 272.0 ms. Negative differences in individual runs are noise, not a negative cost.
- **RAW and raster are not interchangeable.** RAW D delivered 115 → 137 responses out of 288 (173 → 151 unmatched), but **0/6** drags per build met both 30/s and p95 ≤33 ms. The queue median fell 8.60 → 4.85 ms (−43.60%), total frame time 39.60 → 32.45 (−18.06%), worst-gap median 60.90 → 53.30 ms (−12.48%) and reversal 57.40 → 53.35 (−7.06%). Across all 126 drags per arm the total went **2888 → 2879 of 3603**, unmatched 715 → 724; 90 → 89 met both targets. Hidden observations rose 113 → 117; stale observations and stale Texture draws were zero. Raster four-root Texture improved 51.86 → 57.00/s (+9.91%), but ordered 16-root Exposure fell 47.98 → 43.05/s (−10.28%) and active eight-root Exposure 53.10 → 47.60/s (−10.36%). The largest sampled process peak was 4107.03 → 4142.20 MiB.
- **WB and Depth:** useful Fit WB changes rose 71 → 86 of 96; 100% stayed 93/96. None had the final value visible at release. The 100% first-final improvement was mixed (−6.7, +6.9, −9.0 ms); 100% canonical settlement worsened 17.0 → 18.1 ms (+6.47%). Fit release worsened 37.1 → 39.4 ms (+6.20%). Depth focus matched 59 → 62 of 66, radius 58/63 on both. All six held late moves worked on each build, including Escape restoration; final normal detail remains well above 1.5 s. On three new saves × three runs, parent reuse won only 2/9 before and **0/9** after. Reuse 637.9 → 653.0 ms (+2.37%), fresh 589.3 → 605.6 (+2.77%). This does not justify forcing reuse on every source.
- **Browsing:** at 100/200/300 ms, automatic hits were 0/12, 0/9, 0/9 → 12/12, 9/9, 9/9. Across 5700 ms aggregate dwell, blank 5689.7 → 1179.6 ms, held 10.3 → 31.9, correct 0 → 4488.5, stale 0 → 0. Pooled hit median/p95 52.15/75.20 ms. Automatic reads increased from 0 to 584,810,880 returned pixel bytes, with no speculative pixel reads. The pilot’s coverage is not free: normal foreground requests still start, and the worker has to yield to them. Explicit preseed and warm hit 30/30 each on both builds; warm p95 rose 53.0 → 58.6 ms. Long-dwell six-photo return also regressed 60.40 → 68.15 ms (+12.83%). The workload after an idle period does **not** isolate the cost of interrupting an active background job.
- **HDR interaction remains red.** From 1920 opportunities per mode per arm, continuous delivered 492 → 587 images and 482 → 581 matching curves. Paced delivered 1920/1920 of each, but p95 remained high. Zero of 48 cases per mode on either build passed every gate. The separate one-second Fit diagnostics improved 26 → 33 images at requested 60 Hz and 26 → 32 at 120 Hz. These are not substitutes for the continuous test; actual dispatched slots vary. Native user events were used for the photo controls; the burst and fixed-rate tests use scripted DOM input.
- **Export:** median packing fell 170.60 → 134.30 ms (−21.28%), but full-size median only 3079.89 → 3063.07 ms (−0.55%). Per-launch fresh p95 differences were +263.90, −79.96 and −21.18 ms. Pooled fresh p95 (30 files per side) 3328.76 → 3283.94 ms, worst 3340.63 → 3604.53 ms. All matched series stayed under 4 s. The untouched registered 4029.30 ms failure remains a failure. The codec, process startup, disk flush and GPU initialization remain inside acceptance. “Fresh” means a new process and source preparation; it does not mean an empty Metal driver cache.

### What still costs time and memory

**Comparing a mask on and off:** the eight-mask physical-monitor test changed visibility 30 times per build, including rapid reversals. Neither build showed a sampled blank. The 12 GPU hits and six disk Fit hits per build were already quick. The other 12 changes still needed a new Fit, with a median around 220 ms on the candidate. GPU-hit p95 worsened from 55.1 to 67.5 ms. The timer here ends at the first visible matching revision, not the later native-ready event. The test verifies all ten history snapshots per run and the restored settings. This is not a claim that arbitrary mask combinations are instant.

The largest gains on the eight-mask RAW came from Detail and crop, **not** faster storage. The new plane-write interval includes hashing; the old counters were sequential. Comparing the old per-run sum to the new enclosing interval gives 248.90 / 204.85 / 195.38 → 216.85 / 485.63 / 172.75 ms without Depth, and 127.07 / 111.64 / 114.67 → 127.90 / 124.25 / 107.18 ms with Depth. These are approximate stage comparisons: the old hash timer also included constructing and validating the key. Neither median improved. The write path retains bounded cancellation and avoids the extra plane copy. Do not interpret the raw write counter as independent disk throughput.

Managed cold-frame RAM stayed at 911.53 MiB without Depth and 835.96 MiB with it. The corresponding GPU estimates fell from 2261.28 to 2195.62 MiB and 1678.01 to 1612.35 MiB. On this unified-memory Mac these counters are neither additive nor process-wide peaks. The optional live Fit reservation is 768 MiB RAM / 512 MiB GPU; it is not six times that amount for six cached photos.

The next responsiveness problem is the delay **after** the first supported input: 391.8 ms to see it and 618.7 ms p95 across matched changes in the ordinary early drag. The 54.9 ms masked Exposure p95 is for an already open image, not this first edit. Likewise, a quick cached return does not imply that mask editing or native inspection is ready.

### Image quality

**183/183 cross-build checks matched** in the three pairs, 61 per pair: 40 settled control digests, eight heavy RAW source/parent/candidate/union digests, four single-stage captures, three newly saved Depth results, two sequence exports and four sets of full-size export digests. The prepared stack’s recipe key is checked within each same-catalog pair, not used as a pixel hash across independent Depth IDs. The two heavy recipes also require exact no-Fit native center capture equality, five internal identities and no retained provisional file in the native directory. Provisional mean absolute RGB error was unchanged at 1.25 and 2.99 byte levels against a limit of 8. These are sampled comparisons, not full-frame perceptual validation or calibrated display measurements.

Every one of the **240** paired quality-100 ISO HDR JPEG publications had SHA-256 `d740e9f8ae7ce5f9988efae72c4c93670e028ecde85c8eafd1c7142c7a6d5394`. The export test verifies original dimensions, sampling and publication; hashing is after timing. The optional HDR-to-SDR transition experiment is reported separately. It is not counted in the 183 matches.

## Review dispositions

The changes below address the Mac review. “Improved” is not a pass against a latency limit. The supported production arithmetic remains reference ACES. There is no new CPU fallback, precision change, smaller native image or threshold override.

**Status:** R1, R3 and R4 passed their targeted regressions. R2 passed the delayed-native replacements and no longer showed the sampled blank, but the physical screenshot discrepancy remains open with R12. R5–R8 corrected the observers and passed their negative controls. R9 enables early Exposure and WB, not general editing on every preview. R10–R12 improved specific timings but missed interaction, full-detail or display targets.

| Review                                                                             | Status on this Mac                          | What changed                                                                                                                                                                                                                                                                                                                                                                                                        | Regression coverage and limits                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [R1](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5024173969)       | Passed                                      | Give mandatory Texture priority. A conservative overlap bound controls retention, not the native allocation limit. On pressure remove the option to borrow, wait for the active display operation **and** the worker’s disposal receipt or actual exit, then re-read the renderer reservation and policy. A warm mask job budgets retention in the worker itself.                                                   | `mandatory native Texture admission`, `Fit release waits`, `constrained native Texture finishes`. The model uses 5472 × 3648 and a 64 MiB renderer with 3072/6144 MiB limits, spare room, cancellation, no lease, idle and busy conversion. The Sony comparison checks parent, candidate and union, not only readiness.                                                                                                    |
| [R2](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5024173982)       | Partial: capture open                       | Version the viewport and DPR with the display generation. Follow scale-only events as well as layout. Reproject the finest admitted reduced linear grid, with at most one conversion and one latest extent, never an old bitmap stretch. Reject obsolete replies. A RAW source does not depend on monitor mode; authored gain-map source selection still does.                                                      | `pending RAW Fit follows resize`, `profile transition replaces`, `late simulated Retina`, `strict RAW Retry GPU`, physical sequence below. A headroom-only report can preserve an already fenced equivalent SDR paint and content bins, never authorize a new stale offer, exact cache hit, or native report. A real primaries change still requires reconversion.                                                         |
| [R3](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5024173999)       | Passed                                      | Classify ENOENT only at the indexed working file’s lookup/open and final pathname check. A POSIX handle can read a deleted file. Invalidate the pinned object, release that pin and retry once without a parent using the same frozen request.                                                                                                                                                                      | `a generated HDR file removed`, `only a typed missing Depth parent`, `a missing generated Depth parent`, `same-size corrupt Depth`. Unrelated source, permission, device, memory and cancellation errors are not cache misses. Corruption invalidates the entry but remains a visible integrity error.                                                                                                                     |
| [R4](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5024174014)       | Passed                                      | Keep one pending supplier, not another pixel plane. Once both the debounce and prior write finish, reacquire the exact recovery serial under current identity, dimensions, DPR and RAM limits.                                                                                                                                                                                                                      | `a busy preview save` covers A → B → C, no redraw, failed A, cancellation and reduced live budget. Original lost C.                                                                                                                                                                                                                                                                                                        |
| [R5](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5024174026)       | Observer corrected                          | Freeze the visible elements, source, revision, generation, geometry and serial **before** the click. Only that unchanged presentation is held. A different wrong photo is stale even when the main URL still points to A.                                                                                                                                                                                           | `only the unchanged presentation` counts both C samples in A → C → C → B and accepts the A → B control. Blank, held, stale and correct integrate sampled dwell up to the deadline. Misses are counts, not timeouts entered as observations.                                                                                                                                                                                |
| [R6](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6468794130) | Observer corrected                          | Confirm the same Fit on the next paint with the matching worker receipt, revision, physical extent, output and all three projected histogram paths. Separately time the actual named Exposure slider using trusted input.                                                                                                                                                                                           | `cold Fit shows`, `cold Fit includes`, `early RAW adjustment` held, ordinary, Temperature and cancel. A refusal is not a zero-latency result. History, Undo, Escape, switch and the delayed old native reply are checked. The enabled-range milestone remains separate.                                                                                                                                                    |
| [R7](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5024174046)       | Observer corrected                          | Number the control changes. Bind a submission receipt to its input before GPU completion, never search backward by displayed value. A later draw may settle the same input but cannot earn a second live response.                                                                                                                                                                                                  | `a late 26`, `trusted photo timeline`, `a fresh Photo request carrying the penultimate` and direct control sweeps. The 26 → 27 → 26 trace gives the first 26 its 40 ms, not the returning one 6 ms. Exposure sweeps separately assert unique values.                                                                                                                                                                       |
| [R8](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5024174062)       | Observer corrected                          | Score distinct inputs for image and curve separately; use a −3 to +3 EV one-second trajectory at both rates. Do not replay missed input slots.                                                                                                                                                                                                                                                                      | `fixed-duration HDR scores one live change` and `all eight HDR sliders`. Late results, drain and refinement do not buy a live update. The 40-opportunity paced and continuous assertions stay in place.                                                                                                                                                                                                                    |
| R9                                                                                 | Exposure and WB only                        | Reapply Exposure or white balance to the reduced linear data with calibrated WB, Detail, saved Depth and the ordered local stack. The separate provisional canvas and histogram do not enter native or exact cache state. The original edit service owns the single history commit. An interruptible after-save job processes at most eight queued photo IDs, latest recipe per ID, with a one-second quiet period. | `early RAW adjustment`, `automatic edited RAW coverage`, `rapid edited RAW`, `six edited RAWs`, `ten seconds of frozen RAW edits`. Only a supported live lease enables these controls early. A disk-only display, unsupported source, missing coverage or tight memory is not promoted to an editable source. Other controls, point sampling, geometry, masks and Depth control editing still require their normal owners. |
| R10                                                                                | Latency gate missed                         | Coalesce synchronous changes before taking the active slot; keep only the latest pending change behind a running frame. On Mac dispatch up to 512 tiles per batch and use the final completion fence for interactive reference frames. An abandoned submission drains before reuse. Edge padding copies the exact clamped answer rather than evaluating the transform repeatedly.                                   | RAW D, named WB Fit/100%, local/ordered controls, live focus/radius, `both projection and native held`, timestamp build and canonical settlement. Queue lag, mismatches and refinement remain separate.                                                                                                                                                                                                                    |
| R11                                                                                | Faster, above goal                          | Use the admitted crop input as the verified strip destination. Validate four channels together; retain signed and over-white RGB. Reuse bounded windows, verify strips while writing immutable bytes, and remove a duplicate F32 plane copy. Overlap independent mask writes with hashing. Batch prepared uploads within the three-strip allowance.                                                                 | `wide Detail bands`, `wide subpixel crop`, `linear validation`, native hash and capture comparisons, `three new RAW blur saves`, `Depth reuses the authenticated`. No change to native filter weights, mask order, geometry, stored precision or final sample count.                                                                                                                                                       |
| R12                                                                                | Export passed; interaction and capture open | Preserve an equivalent SDR surface and its preview graph across a headroom ramp; keep generation-dependent native analysis separate. The HDR scheduling changes also apply to continuous drags. Intersect export rows with the output region once per strip; do not change the codec or move startup outside the clock.                                                                                             | HDR → SDR and cold SDR alone, paced/continuous and time-normalized traces, `quality 100 original-size HDR export` and `quality 100 warm working-source`. Failures and profile-specific limits are retained below.                                                                                                                                                                                                          |

### Decisions from the trials

- On the untouched worker the edited Fit was usable for viewing but not for editing. A display-space gain would not reproduce white balance or masked processing, so the editable lease retains the reduced **pre-point** samples and projected recipe. The browser only requests the two supported point controls. Its input path has one active request and one replaceable value. A late reply cannot supply the next photograph, and the original fenced view remains available on Escape.
- The first implementation made the ordinary Exposure change visible at 1238.4 ms. Bounded coverage reuse and spatial work brought that exploratory trial to 1031.9 ms, with 4 accepted inputs, 2 visible changes and final native at 8858.6 ms. These are diagnostics, not the paired result. Native finalization remains the long pole; a saved edit may supersede the original native job.
- An initial idle implementation required free space without reclaiming old entries. It produced 0/6 twice. Geometry probes alone can fill that space. Use the existing protected LRU, not a second cache. The intermediate working version produced 6/6 but also wrote and discarded a native linear file per RAW. The measured implementation uses a distinct saved-Fit terminal and skips those native files. It generates only for supported saved RAW recipes, not unedited folder contents. The same verified lookup is used on return. No new disk-only predictor or background history write.
- Generation needs an observed viewport, an eligible HDR working path and a current source and revision. It skips the active photo, Retouch and upscaled sources, authored gain maps, existing working assets and range-dependent masks. A new interactive request interrupts the background job. Cleanup of already submitted work can still delay the foreground result. The preview is optional: cancellation or eviction can leave a cold miss.
- A reference-kernel microbenchmark on Metal compared padded duplicate computation with border scatter. Median sRGB 29.49 → 25.79 ms, P3 29.51 → 25.88, Rec.2020 29.42 → 25.58. Padded words agreed. A 32-thread group and constant-width variant showed no useful additional gain. A short pilot moved RAW D from 23.85 to 28.85 updates/s and reduced per-frame CPU-observed elapsed time from 40.2 to 32.6 ms. It still missed 33 ms end-to-end.
- First-sheet Detail dropped from 2434 to 1598 ms in a pilot, but crop moved from 1364 to 1583 ms. On Mac the next experiment grouped 64-row windows, sharing halo work while retaining the same square allocation limits. Three adjacent Detail windows plus maximal halo fit in 794 × 90 texels; a straight crop can use a 1024 × 64 output instead of four small submissions. Rotated crops retain the bounded general path. Wide signed/HDR and transparent-seam reference tests passed. A live Depth pilot saw 16 of 22 focus changes and no replacement receipt; its isolated rerun passed. That miss remains a failure.

## What was measured

The primary clock starts on selection. A correct Fit is a visible edited canvas with the requested photo, revision, request, output, viewport, physical backing, DPR, completed presentation and corresponding three-channel preview histogram. The observer retains the receipt across a second animation frame; neither the first DOM mutation nor a disappearing frame counts. A painted edit needs a **trusted** event on the named control and matching visible pixels after GPU completion. An enabled generic range is a different milestone. A GPU-completed paint opportunity is not scanout, luminance or a calibrated display measurement.

The two eight-mask recipes are different workloads. The first uses a 0.88 crop, five Texture layers and several edge operations. The second uses a smaller off-center crop, saved Depth strokes, three Texture layers and different Detail parameters. Never subtract one from the other to estimate Depth time. The no-Fit control suppresses just the viewport hint, not any native stage.

The M4 Pro (Mac16,8, 24 GiB, arm64) ran macOS 27.2.1 (26B131), on AC, power mode 0. The export worker identified `apple apple-m4-pro (Metal driver on macOS Version 27.2.1 (Build 26B131))`. Built-in 3024 × 1964 Retina XDR only. No external monitor, physical cross-screen move, simulated AMD result or Linux acceptance. Node 24.8.0, npm 11.19.1. Foreground, one benchmark worker, fresh isolated catalogs, trace off, no OS, Metal or filesystem cache purge. The 1440 × 900 cases use DPR 2. Maximized, fixture-specific sizes, profile injection and simulated DPR are separate from physical display transitions.

## Untouched PR head

Before production work, two clean builds agreed byte for byte on the recorded bundles, helper and codec list. The original harness digest matched Round 4. Used the unmodified tests in a detached checkout for these invocations. Counts include repeated cheap checks. `2` means incomplete, not success. Each failure was kept even after a successful isolated rerun.

| Selection                                                 | Passed / failed / skipped | Seconds | Exit | Observation                                                                                                                                          |
| --------------------------------------------------------- | ------------------------: | ------: | ---: | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| masked-navigation-native + masked-preview-confirmation-ui |             1223 / 1 / 36 |  727.72 |    1 | Depth Photo midpoint 50 instead of 81. Isolated pass. Now wait for the requested submitted recipe before fencing, still compare the actual captures. |
| hdr-slider-benchmark                                      |             1185 / 1 / 36 |  113.00 |    1 | Paced Fit Exposure p95 51.9 ms. Continuous Fit Exposure 6 images and 6 curves. Retry 51.6 ms and 8/8, not 30.                                        |
| hdr-interaction-benchmark                                 |             1188 / 0 / 36 |   75.44 |    2 | Native RAW executable skips also apply to both rows above.                                                                                           |
| benchmark:adjustments exposure                            |                 0 / 1 / 0 |   11.80 |    1 | 51.3 ms vs 33; retry failed.                                                                                                                         |
| benchmark:adjustments temperature                         |                 0 / 1 / 0 |   12.01 |    1 | 51.4 ms vs 33; retry failed.                                                                                                                         |
| benchmark:export                                          |                 1 / 1 / 0 |  139.74 |    1 | First of ten fresh workers set p95 at 4029.30 ms. Isolated retry passed.                                                                             |
| benchmark:preview                                         |                 1 / 0 / 0 |  383.90 |    2 | Saved baseline, as intended no earlier baseline supplied.                                                                                            |

Fresh workers had median 3276.96 ms, subsequent workers 3270.01, warm 2771.74 and retained retry 3610.51. The first fresh file spent 460.73 ms on GPU initialization, 1356.71 ms on rendition (including initialization), 1475.15 ms on HDR encoding and 203.75 ms on publication. They are nested stage times, not additive. The first cold RAW showed Fit at 759.8 ms by the **old** clock, native at 9020.7 ms. Detail, crop and mask worker took 2275, 1755 and 2324 ms. Its mask composition took 1598.59 ms, plane writes 214.26 ms, plane hashing 115.76 ms and the parent read and verification 266.25 ms. The Depth recipe showed Fit at 909.7 and native at 6411.5 ms. Masked RAW Exposure delivered 23.8 and 23.9 updates/s. These observations informed the implementation, not the matched analysis.

Both original and isolated runs failed the experimental Float32 sample 407 (SDR red channel 0 vs reference 0.279499789, encoded error 0.56494140625 vs 0.0009765625). The ordinary reference calculation was 0.279499799. The original gain-map JPEG check and retry failed at decoded 4.02734375, working 3.999876499, exported 3.92578125. These failures predate this round. The independent forward transform, mask halo and retouch checks passed. The three selected recovery cases passed.

The new negative tests on unchanged source reproduced the 3072 MiB limit failure (3669172224 bytes including the probe's 2 MiB allowance vs 3221225472), missing-parent retry failure and lost newest save (serial 1 persisted, not 3). The injected identity, cadence and reversal controls are deterministic observer tests, not evidence that the hardware displayed a wrong photograph.

The original six-photo HDR run passed. Immediately following it with the cold SDR case produced a 165.2 ms blank: sRGB generation 2 at 1853.3, loader without any curves at 9706.1, generation 3 at 9871.3, exact at 10777.8 on that page's clock. Both the isolated retry and the separate stable run passed. In the new delayed-native test, none of four geometry replacements arrived. With the constrained policy, the real no-Fit control completed in 3468.7 ms and the Fit case timed out with the ordered Texture resource refusal. The missing-parent case failed at `lstat`. The process fixture returned in 0.034 ms rather than waiting for its 100 ms disposal acknowledgment.

Before any production edits the corrected observer saw a confirmed Fit at 755.9 ms but no trusted Exposure events or painted edits with native held. No generated entries appeared in two 12-second idle windows. Cold and automatic browsing both missed all ten dwells; preseeded, warm and predicted each hit all ten in that pilot. The corrected six-case selection (Exposure D, Texture amount, trusted WB, Depth and two cold recipes) passed.

## Reliability and diagnostic measurements

**Interrupted comparison, not discarded evidence.** The desktop locked partway through the first A2 attempt. Both `window` and `contents` native focus were false and the physical session reported locked. The 19-case run took 2092.94 s with 12 passes and 7 failures: local Texture, ordered controls, 24 MP, live Depth, single-stage point, cold Fit and cold Fit with Depth. Isolated retries passed only cold Fit (1/7). I excluded this entire non-comparable arm, not just its failures. No hidden or synthetic run stands in for an unlocked foreground comparison.

These are separate from the matched runs. The **first candidate**, `75bd50a`, no longer required disabling the optional offer in the pressure case: no-Fit native 2632.5 ms, with Fit 2737.7 ms, same source and native Texture candidate and union. The missing-parent request recovered inside the same call in 811.3 ms. The delayed-IPC resize sequence had **four misses before, four replacements on this candidate**, one native request. At widths/scales 1512/2, 1512/1, 1440/1.25 and 1512/2 the new fenced offers took 162.3, 188.8, 263.7 and 305.3 ms. The last two included profile reversals. These are simulated scale changes on the connected panel, not a second monitor. All three separate recovery cases passed on each ordinary build.

The physical six-photo HDR run passed on both builds. Original forced sRGB then lost the image and histogram for 165.2 ms. During development the first attempt preserved the image but briefly lost the graph **after** native; the retry showed GPU unavailable. The next revision preserved the native handoff and graph, and passed the sequence and isolated cold run. On `75bd50a` the handoff again had only “Loading full detail…” → “Full resolution”, with image and three curves in both states. **The same test failed its separate capture equality assertion**: source, parent, stack key, candidate and union matched no-Fit, but the center `capturePage` did not compare byte-identical across launches. The isolated retry and independent cold launch passed, both with provisional MAE 1.2542 RGB byte levels. The original failed capture was not saved for a pixel diff. Its cause is unresolved, not evidence that the compositor or shader was necessarily responsible. No tolerance or retry was substituted for equality.

The initial, otherwise complete A1 on `75bd50a` passed all 19 core cases. Non-Depth native 7194.7 ms; Depth native 4930.3 ms; first ordinary Exposure paint 1118.3 ms. All six idle entries hit, 10/10 rapid selections. Fresh export p95 3435.49 ms. Continuous Fit Exposure had only 10 images and curves, p95 64.8 ms. Two additional checks identified **real regressions**, so those figures are not mixed into the final paired comparison:

- The wide partition had reached sharpening-only export; the >1000 GPU tile assertion failed twice. Limit widening to the expensive noise search, keeping the original tile partition for the output sharpeners. The unchanged full-size Sony test passed after the fix.
- The warm mask callback was charging 940,595,595 bytes even when no lease was published (required below 160 MiB). Plan for overlap, but carry the display reservation into composition only on actual publication. The original assertion now passes, and an additional positive control checks the exact 768/512 MiB charges and unchanged mask pixels.

### Recheck on the measured candidate

After unlock, rechecked the same panel, power, build hashes, control file, helpers and observer digest before restarting the **entire candidate series** at A1. The first implementation’s A1 was archived. B1 was complete before the interruption and its immutable control did not change.

The final cancellation/switch test passed. The constrained allocation test passed: 2944.4 ms with the hint suppressed and 2623.2 ms with Fit offered; identical source, candidate and union. Do not infer a 321 ms causal saving from one paired control. The missing-parent rebuild took 805.3 ms. All four viewport/DPR replacements arrived in 221, 89, 264 and 322 ms rounded, one native request. Recovery tests: 3/3.

The physical HDR run passed; on the immediate forced-sRGB launch, both handoff phases again had an image, three curves and the correct SDR label, with no sampled loading gap. **The cross-launch screenshot assertion failed again**, after all file identity checks passed, at `masked-preview-confirmation-ui.spec.ts:2017`. The isolated rerun and independent stable control both passed. The selected display remained at SDR/sRGB peak 1, generation 2 at the native receipt on that failing launch. This is separate from changing the profile while IPC is held, and from the stable-profile checks in the paired series.

The separate timestamp run passed the cold RAW but timed out waiting for Exposure revision 4 after recording history. It was **not** counted as a pass. The isolated retry passed with 25 complete, presented queries. Relative to the 20 complete control samples, D tile GPU 32.80 → 27.20 ms (−5.60, −17.07%), offscreen 9.04 → 27.33 (+18.29, +202.32%), status mapping 9.70 → 29.20 (+19.50, +201.03%), blit 0.13 → 0.13. Same mip, 88 jobs, 1,487,200 logical texels, zero dropped passes in the compared samples. On the cold image, tile/overlay/offscreen/blit/status map were 29.29/11.40/48.37/0.20/157.30 ms. The two builds show a real shift in where work waits; the larger offscreen and map values remain a cost.

Retouch warm/fresh rerun: 852.06/729.99, 831.46/724.74, 863.44/760.28 ms. Warm won **0/3**, images and strips matched 3/3. Against Before, warm median 849.47 → 852.06 (+2.59, +0.30%) and fresh 736.26 → 729.99 (−6.27, −0.85%). Reuse is not assumed to be a speedup.

### Distinguishing rendered data from desktop captures

I ran a separate diagnostic on each unmodified build: the same six-photo physical HDR predecessor, then the forced-sRGB cold test. This is not a timing sample. I observed `GPUBuffer.getMappedRange()` on `irodori-hdr-recovery-readback`, hashing 600 × 368 centered RGBA16F texels. Row pitch is `ceil(width * 8 / 256) * 256`; the observer copies each unpadded row **before** unmap and associates it with `normalCanvasSubmittedSerial`. The canvas was 2284 × 1884. I also repeated the ordinary 300 × 184 CSS px `capturePage` immediately and after 3 s of RAFs **before navigating away**, then compared with no-Fit on a new launch. The existing native equality assertion stayed in place. The first draft of the extra probe sampled after switching photos and its control used two Playwright installations; neither is usable evidence. The corrected probe used the same generated test and one local Playwright per checkout.

On **both builds** the immediate capture matched no-Fit. The headroom report then changed from 3.998 to 1 (generation 2 → 3); the new process reported 1.2. All six mapped samples, including both no-Fit controls, had SHA-256 `68210d2e02cdbffbf1d41ad4ef8fc2172e6b8ad6434b7358477907ec35f361fc`. Yet on both builds, the later desktop capture differed from the immediate one in **177,818 bytes**, maximum 2 codes, mean 0.2014 across all bytes. That demonstrates a capture change downstream of identical rendered source samples. It does not prove the cause of the earlier uninstrumented failure or establish physical scanout accuracy. The unchanged standalone comparison passed. No bytes were remapped, ignored or given a new tolerance.

### Isolated Metal timing on the first candidate

`VITE_IRODORI_HDR_GPU_TIMINGS=1`, hardware queries available on both builds. In two D sweeps per build there were 20/21 and 25/25 complete, presented query samples, not one query per event. Median 88 tile jobs and 1,487,200 dispatched texels per measured frame on both. Ordinary presentation rates below do not use this instrumented build.

| Metric (ms)                          | Before |  After |       Δ |       Δ % |
| ------------------------------------ | -----: | -----: | ------: | --------: |
| Exposure D tile GPU                  |  32.80 |  27.85 |   −4.95 |   −15.09% |
| D offscreen GPU                      |   9.04 |  28.05 |  +19.01 |  +210.29% |
| D blit GPU                           |   0.13 |   0.13 |       0 |        0% |
| D status map                         |   9.70 |  29.50 |  +19.80 |  +204.12% |
| Cold eight-mask first frame tile GPU |  40.76 |  28.77 |  −11.99 |   −29.42% |
| Cold overlay GPU                     |  11.73 |  11.27 |   −0.46 |    −3.92% |
| Cold offscreen GPU                   |   4.59 |  46.27 |  +41.68 |  +908.06% |
| Cold status map                      |   6.50 | 163.10 | +156.60 | +2409.23% |

Fewer fences did not make the entire pipeline faster by the reduction in tile time. D went from five measured passes to three; the cold frame went from eight to four. Status mapping is host elapsed, not additional GPU time. Query intervals can include concurrent work; do not add them. The cold observation is one frame each, not a stable latency estimate.

### Pre-Depth source trade-off on the first candidate

On the matching source checkouts `Depth reuses the authenticated` used a real Retouch parent. Warm versus freshly built pairs, ms: Before 791.41/818.03, 849.47/736.26, 863.24/730.18; After 917.02/844.10, 880.20/731.07, 861.53/797.85. Warm won **1/3 → 0/3**. Warm median 849.47 → 880.20 (+30.73, +3.62%); fresh median 736.26 → 797.85 (+61.59, +8.37%). All six matched the corresponding fresh pixels and strips. Parent verification and reading are real work. Do not speculatively create a parent just to reuse it. The separate three-save control in each pair below has no Retouch; the recipes are not interchangeable.

### Selecting a RAW while a saved preview is being generated

The 12-second browsing workload measures coverage after idle, not foreground interference. In a separate test I selected the sixth RAW **before** the one-second quiet period ended (600 ms) or **during** expected generation (1100 ms). Twelve independent launches, six per build; same order as the matched runs, reversing the delay order in pair 2. Same SDR setting on the physical monitor, fresh profiles, six edited RAWs, no restart between the saves and this selection. The clock starts on selection, not at the last save. `fit` requires the confirmed interactive Fit and graph; `native` requires the selected photo and revision 2 ready to edit.

| Delay from last save | Clock (ms) | Before 1 / 2 / 3         | After 1 / 2 / 3          | Before median | After median |       Δ |     Δ % |
| -------------------- | ---------- | ------------------------ | ------------------------ | ------------: | -----------: | ------: | ------: |
| 600 ms               | fit        | 741.9 / 637.7 / 645.1    | 601.5 / 593 / 608.1      |         645.1 |        601.5 |   -43.6 |  -6.76% |
| 600 ms               | native     | 7029.2 / 6519.6 / 6661.4 | 5120.2 / 5348.8 / 5381   |        6661.4 |       5348.8 | -1312.6 |  -19.7% |
| 1100 ms              | fit        | 639.6 / 636.8 / 637.5    | 709.7 / 757.3 / 751.6    |         637.5 |        751.6 |   114.1 |   17.9% |
| 1100 ms              | native     | 6536.6 / 6483.3 / 6481.7 | 5266.6 / 5293.1 / 5503.7 |        6483.3 |       5293.1 | -1190.2 | -18.36% |

All 12 selections produced the correct interactive Fit and reached native. A saved-Fit temporary directory existed just before **3/3** candidate clicks at 1100 ms and none of the other nine. All three directories were gone by the confirmed Fit. This establishes overlap at selection and cleanup by the next useful frame, not the exact instant of cancellation.

On the candidate, selecting during generation rather than before it cost **108.2 / 164.3 / 143.5 ms** in the three pairs. The difference of the two medians is +150.1 ms (+24.95%); the same comparison on Before is −7.6 ms. At 1100 ms the candidate was **114.1 ms slower** than Before for the first Fit, despite faster final rendering. These are small samples at one offset, not a distribution of real user pauses. The bounded queue is retained for the demonstrated six-photo coverage and 30/30 short returns after idle. Faster cancellation of work already underway remains a priority; raising the queue depth would not fix this delay.

<details>
<summary>Reproduce the foreground interference probe</summary>

Use a disposable copy of the corrected test checkout on each build. In `checkNavigation` in `tests/masked-preview-confirmation-ui.spec.ts`, replace just `if (automatic) return rapidRaw(irodori, photos, info, irodori.userDataDir)` with the block below. The resulting spec SHA-256 before resolving relative imports was `7192c24c9e221039cf7ca176eb6c86529530e24ab62a4ec462e1bc30827c2bcc`. This diagnostic ran from a separate generated copy using the matching shared launcher. It did not replace the ordinary automatic-coverage test or modify the application.

<!-- prettier-ignore -->
```ts
  if (automatic) {
    const root = join(irodori.userDataDir, 'folder-library-v1/cache/previews', PREVIEW_ASSET_VERSION)
    const work = async () => (await readdir(root)).filter(name => name.startsWith('.saved-fit-'))
    const target = photos[5]
    const main = page.getByTestId('main-preview')
    const delay = Number(process.env.INTERRUPT_MS)
    await new Promise(resolve => setTimeout(resolve, delay))
    const running = await work()
    const frame = await selectColdFit(select(target.filename), target.id, '2')
    const after = await work()
    await expect(main).toHaveAttribute('aria-label', target.filename)
    await expect(main).toHaveAttribute('data-presented-settings-revision', '2', {timeout: 60000})
    await expect(main).toHaveAttribute('data-editing', 'ready', {timeout: 60000})
    const native = await main.evaluate((c,start) => Number(c.dataset.nativeEditingReadyAt)-start, frame.started)
    const remaining = running.filter(name => after.includes(name)).length
    const result = {delay, running:running.length, remaining, fit:frame.firstMs, native}
    info.annotations.push({type:'foreground-yield', description:JSON.stringify(result)})
    console.log('FOREGROUND-YIELD',JSON.stringify(result))
    expect(remaining).toBe(0)
    expect(native).toBeGreaterThan(frame.firstMs)
    return
  }
```

Use the `testcase` function and `masked` variable from [the common series](#common-corrected-series) with new run IDs. Run each delay in a separate process, for example:

```bash
IRODORI_COMPARE_MONITOR=1 INTERRUPT_MS=600 testcase pre raw-gpu 'automatic edited RAW' "$masked"
IRODORI_COMPARE_MONITOR=1 INTERRUPT_MS=1100 testcase during raw-gpu 'automatic edited RAW' "$masked"
```

</details>

## Registered verification

F = foreground; `check` is background. Counts are passes / failures / skips / interruptions including repeated cheap checks. These are not distinct tests summed across invocations. 1 = failed, 2 = incomplete even when every executed case passed. The arrow shows the separate isolated rerun, not a replacement. `resume` means an earlier stage stopped the original invocation. `check`, `service` and `gpu-only` including its resumes were on `75bd50a`. The focused `partition` group and subsequent verification used the measured candidate. The original source groups are regrouped by display dependency.

| Selection (F except check) |     P / F / S / I | Seconds | Exit | Failure → isolated result                                                                                                             |
| -------------------------- | ----------------: | ------: | ---: | ------------------------------------------------------------------------------------------------------------------------------------- |
| check (measured)           | 1190 / 0 / 36 / 0 |   57.30 |    2 | —                                                                                                                                     |
| check                      | 1190 / 0 / 36 / 0 |   62.09 |    2 | —                                                                                                                                     |
| desktop-blur               | 1204 / 1 / 36 / 0 |  184.93 |    1 | `depth-blur-sources` → failed                                                                                                         |
| desktop-blur-resume        | 1191 / 0 / 36 / 0 |   60.89 |    2 | —                                                                                                                                     |
| desktop-display            | 1217 / 0 / 45 / 0 |  119.99 |    2 | —                                                                                                                                     |
| desktop-raw                | 1210 / 1 / 42 / 0 |  205.41 |    1 | `interactive-preview-gpu` → failed                                                                                                    |
| desktop-raw-resume         | 1190 / 0 / 37 / 0 |   59.27 |    2 | —                                                                                                                                     |
| export                     |     2 / 0 / 0 / 0 |  136.51 |    0 | —                                                                                                                                     |
| exposure                   |     0 / 1 / 0 / 0 |   12.40 |    1 | `adjustment-benchmark` → failed                                                                                                       |
| gpu-only                   | 1188 / 2 / 36 / 0 | 1997.10 |    1 | `hdr-presentation-cache` → passed; `import-source-records` → passed                                                                   |
| gpu-only-resume            | 1264 / 4 / 36 / 0 | 5055.30 |    1 | `export-output-sharpening-gpu` → failed; `full-previews-raw` → failed; `retouch-composite-gpu` → passed; `white-balance-raw` → failed |
| gpu-only-resume-resume     | 1231 / 1 / 36 / 0 |  103.11 |    1 | `masked-texture-production-gpu` → failed                                                                                              |
| hdr-interaction            | 1193 / 0 / 36 / 0 |   79.96 |    2 | —                                                                                                                                     |
| hdr-slider                 | 1190 / 1 / 36 / 0 |  113.97 |    1 | `hdr-slider-benchmark` → failed                                                                                                       |
| nav                        | 1237 / 0 / 36 / 0 |  795.74 |    2 | —                                                                                                                                     |
| partition                  | 1272 / 0 / 36 / 0 |  126.41 |    2 | —                                                                                                                                     |
| preview                    |     1 / 0 / 0 / 0 |  400.93 |    0 | —                                                                                                                                     |
| raw-proof                  | 1195 / 0 / 36 / 0 |  365.82 |    2 | —                                                                                                                                     |
| service                    | 1284 / 0 / 36 / 0 |   76.08 |    2 | —                                                                                                                                     |
| temperature                |     0 / 1 / 0 / 0 |   12.22 |    1 | `adjustment-benchmark` → failed                                                                                                       |

### Independent registered clocks

The registered control predates observer corrections. Do not mix the HDR slider summary here with the matched distribution. The separate preview comparison uses exactly the frozen control file. The slider rows below are Fit Exposure only.

| Command         | Metric                         |   Before |    After |       Δ |     Δ % |
| --------------- | ------------------------------ | -------: | -------: | ------: | ------: |
| preview         | legacy                         |  2294.95 |  2347.32 |   52.37 |   2.28% |
| preview         | cpu                            | 43518.72 | 45913.93 | 2395.21 |    5.5% |
| preview         | gpu                            |  2056.02 |  1766.96 | -289.06 | -14.06% |
| preview         | cpu-corrected                  |  43525.7 | 45479.76 | 1954.06 |   4.49% |
| preview         | gpu-corrected                  |  1985.19 |  1595.71 | -389.48 | -19.62% |
| preview         | legacy-cached                  |     16.8 |     16.7 |    -0.1 |   -0.6% |
| preview         | cpu-cached                     |     16.7 |    16.75 |    0.05 |    0.3% |
| preview         | gpu-cached                     |     12.8 |     13.1 |     0.3 |   2.34% |
| preview         | cpu-corrected-cached           |     16.7 |    16.85 |    0.15 |    0.9% |
| preview         | gpu-corrected-cached           |     13.2 |     13.4 |     0.2 |   1.52% |
| hdr-interaction | panP95Ms                       |     18.4 |     18.5 |     0.1 |   0.54% |
| hdr-interaction | zoomP95Ms                      |     18.9 |     18.7 |    -0.2 |  -1.06% |
| hdr-interaction | drag.p95Ms                     |     17.8 |     18.4 |     0.6 |   3.37% |
| hdr-interaction | horizontal-warm.p95Ms          |     15.6 |     15.8 |     0.2 |   1.28% |
| hdr-interaction | horizontal-warm.presentations  |       40 |       40 |       0 |      0% |
| hdr-interaction | horizontal-warm.refinementMs   |     16.4 |     16.2 |    -0.2 |  -1.22% |
| hdr-interaction | vertical-warm.p95Ms            |     15.9 |     16.3 |     0.4 |   2.52% |
| hdr-interaction | vertical-warm.presentations    |       40 |       40 |       0 |      0% |
| hdr-interaction | vertical-warm.refinementMs     |       18 |     15.5 |    -2.5 | -13.89% |
| hdr-interaction | drag-warm.p95Ms                |     15.8 |     15.7 |    -0.1 |  -0.63% |
| hdr-interaction | drag-warm.presentations        |       43 |       43 |       0 |      0% |
| hdr-interaction | drag-warm.refinementMs         |     15.1 |       17 |     1.9 |  12.58% |
| hdr-interaction | horizontal-cold.p95Ms          |     18.7 |     18.8 |     0.1 |   0.53% |
| hdr-interaction | horizontal-cold.presentations  |       40 |       40 |       0 |      0% |
| hdr-interaction | horizontal-cold.refinementMs   |     16.8 |     16.8 |       0 |      0% |
| hdr-interaction | vertical-cold.p95Ms            |     19.2 |     16.8 |    -2.4 |  -12.5% |
| hdr-interaction | vertical-cold.presentations    |       40 |       40 |       0 |      0% |
| hdr-interaction | vertical-cold.refinementMs     |     15.9 |     16.6 |     0.7 |    4.4% |
| hdr-interaction | drag-cold.p95Ms                |     20.2 |     19.6 |    -0.6 |  -2.97% |
| hdr-interaction | drag-cold.presentations        |       40 |       40 |       0 |      0% |
| hdr-interaction | drag-cold.refinementMs         |     16.7 |     16.3 |    -0.4 |   -2.4% |
| exposure        | p95                            |     51.3 |     50.2 |    -1.1 |  -2.14% |
| temperature     | p95                            |     51.4 |     50.1 |    -1.3 |  -2.53% |
| hdr-slider      | paced.images                   |       40 |       40 |       0 |      0% |
| hdr-slider      | paced.curves                   |       40 |       40 |       0 |      0% |
| hdr-slider      | paced.p95                      |     51.9 |     47.9 |      -4 |  -7.71% |
| hdr-slider      | paced.curve95                  |     51.9 |     47.9 |      -4 |  -7.71% |
| hdr-slider      | continuous.images              |        6 |       11 |       5 |  83.33% |
| hdr-slider      | continuous.curves              |        6 |       11 |       5 |  83.33% |
| hdr-slider      | continuous.p95                 |    129.3 |     76.9 |   -52.4 | -40.53% |
| hdr-slider      | continuous.curve95             |    129.3 |     76.9 |   -52.4 | -40.53% |
| export          | fresh-workers.p95              |   4029.3 |  3767.93 | -261.37 |  -6.49% |
| export          | subsequent.p95                 |  3340.54 |  3367.69 |   27.15 |   0.81% |
| export          | fresh-workers.p50              |  3276.96 |  3283.92 |    6.96 |   0.21% |
| export          | first                          |   4029.3 |  3767.93 | -261.37 |  -6.49% |
| export          | first.workerStartupMs          |    69.48 |     71.5 |    2.02 |   2.91% |
| export          | first.gpuInitializeMs          |   460.73 |    52.78 | -407.95 | -88.54% |
| export          | first.sourcePreparationMs      |   626.88 |   749.44 |  122.56 |  19.55% |
| export          | first.renditionMs              |  1356.71 |   917.45 | -439.26 | -32.38% |
| export          | first.gpuTilesMs               |   718.17 |   707.76 |  -10.41 |  -1.45% |
| export          | first.gpuPackingMs             |   164.37 |   144.98 |  -19.39 |  -11.8% |
| export          | first.hdrEncodeMs              |  1475.15 |  1552.41 |   77.26 |   5.24% |
| export          | first.sdrEncodeMs              |   423.13 |   423.68 |    0.55 |   0.13% |
| export          | first.publicationMs            |   203.75 |   195.54 |   -8.21 |  -4.03% |
| export          | subsequent.p50                 |  3270.01 |   3217.3 |  -52.71 |  -1.61% |
| export          | warm-working-source.p95        |  3096.42 |   2934.7 | -161.72 |  -5.22% |
| export          | retained-preparation-retry.p95 |  3876.59 |  3623.19 |  -253.4 |  -6.54% |
| export          | warm-working-source.p50        |  2771.74 |  2691.67 |  -80.07 |  -2.89% |
| export          | retained-preparation-retry.p50 |  3610.51 |  3379.03 | -231.48 |  -6.41% |

### Reading the failures

The original and corrected controls, development candidates and measured candidate are not interchangeable. The two numerical failures below reproduced both before and after the application changes:

- The experimental f32 path still returns 0 instead of approximately 0.2795 for sample 407. The physical Mac policy remains **reference**, not f32. The reference WGSL test and all six masked/unmasked Metal diagnostic digests (sRGB, P3 and Rec.2020) agreed in the separate shader pilot. Six interactive lifecycle cases were skipped by the existing platform policy; no such skip is counted as a pass.
- The original gain-map JPEG check still measured input 4.02734375, working 3.9998764991760254 and output 3.92578125. Its absolute output discrepancy 0.07409525 exceeds the original 0.05 bound. The isolated rerun also failed. This is separate from the identical Sony RAW exports.

`native-raw-executable` accounts for 36 repeated Linux-only skips in fast suites. The lifecycle (6), source-admission (1) and first-surface (9) UI skips bring the total to 52 distinct platform skips, not 52 per invocation. No Linux, Bazzite or AMD acceptance is claimed.

The `gpu-only` invocations spanned desktop suspension. Two timed-out Node cases (overlapping saves and import hash cancellation) passed in isolation. The first resumed group failed full-preview CPU reference, WB and Retouch on timeouts. Retouch passed in isolation; the other two failed their immediate reruns and passed on the unlocked `raw-proof` rerun. The real output-sharpening and unused-lease regressions failed in isolation before their respective fixes. On the measured build `partition` passed all executed checks, including 9/9 output-sharpening, 11/11 production masked-Texture and 21/21 preview lifecycle cases, without modifying either existing assertion.

On the unlocked Mac, `raw-proof` passed all five RAW and WB cases. The three local agent cases, six Depth editor cases, four mask-Texture UI cases, compound mask rerun and Sunflower check passed. The registered navigation run passed 19/19 `masked-navigation-native` and 28/28 `masked-preview-confirmation-ui` cases. These 47 cases are **not** the matched 19-case filter. Native manual interaction with an external monitor and an online agent were not tested.

The registered slider run still failed: paced Fit Exposure 47.9 ms p95 (48.8 on retry), continuous Fit Exposure 11/40 images and 11/40 matching curves, 76.9 ms p95. The independent warmed RAW Exposure and Temperature p95s were 50.2 and 50.1 ms; isolated reruns 50.3 and 50.1. All exceed 33 ms. The separate HDR interaction invocation passed every executed case but remained incomplete.

The candidate passed both registered export cases. Fresh-worker p95 was 3767.93 ms, below 4000 ms. As on the untouched build, the first file was the slowest. GPU initialization went from 460.73 to 52.78 ms, whereas HDR encoding rose from 1475.15 to 1552.41 ms. The first file is sensitive to launch conditions. The much smaller paired change is the better estimate of the end-to-end benefit; it would be misleading to attribute the full registered difference to the new packing code.

The foreground preview benchmark passed against the byte-verified Before JSON. The uncorrected CPU median rose 5.50% and GPU fell 14.06%, both inside the unchanged 15% regression limit. The corrected GPU median fell 19.62%. Cached GPU took 13.10 ms compared with 12.80 ms. The candidate results file had SHA-256 `978cb744f5011f66d74408373726b15d2ec63e95f72a06bbcd7be6604114318b`.

The blocked stages were resumed separately. “Incomplete” is not a green run. The two strong numerical failures above, the timed burst and adjustment gates, any failed first capture and all platform skips are retained rather than removed from the report.

## Reproduction and identities

| Input                                                 | Git object                                                                                   |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Before production and original tests                  | `98275805e8a469424a34a4883e96ecc094108067`                                                   |
| Before `src`, `tests`                                 | `b028c0d304d3ceb195c2cd1df8ba9d9cb1c31ed9`, `fe0f785951c3632ad02f7b060b83f4d12ad96bde`       |
| Corrected control, same `src` and `scripts` as Before | `30e45b8cb7382a42880d2104b999e02b074871b4`, tests `03894e9990077fb299ee9706f61fd837a647e843` |
| Measured After                                        | `a4ffe85f79ffd0edd7c2a39613107cacfba146d8`                                                   |
| After `src`, `tests`                                  | `0445d0ff249ce6f653e590947839c45198395f92`, `eb279506c6ada02db4209911108aa3b4bc29d745`       |
| Both `assets/tests/images`, `tests/fixtures`          | `57ff8ddd2c085f84dbdbb332716cda185bd3fdf8`, `22c3e28f11a4fda748d2743a462a2a089eaaadf0`       |

These are `git rev-parse COMMIT[:path]`, **not** tests-tree guesses from a neighbouring revision. `205a0c6:tests` is `b43b01622d77a7242677d90b41aba179e0a63291`; `ca708e9b058d46c95501ebb88bc2f70b061208de` was `ce9c57c:tests`. Corrected in the [Round 4 table](edited-preview-round-4.md#L605).

SHA-256 of the original 14-line observer manifest: `2097365fc1a3fc87a5b0d7ee19e984ece43bbc8f6e4a9a63a6dbbf40baa3c547`. Corrected 17-line manifest on **both** builds: `c402635d7c6f7d918dd3b9dc4b0f1681f68ccf2b7768fb843fe6f8c408cfade2`. No special measurement patch to the production control. The control was built with the original tests before switching its detached checkout to the test-only revision. Registration and source-dependent tests run from their matching checkout. Policy lookups use that checkout’s production policy (reference precision on both). Fingerprints were checked before each invocation, after rebuild and after restoring the non-instrumented builds.

```bash
# Separate clean checkouts. Start on 9827580 with its own tests.
export TMPDIR="$(realpath "$TMPDIR")"
unset VITE_IRODORI_HDR_GPU_TIMINGS IRODORI_COMPARE_MONITOR IRODORI_PREVIEW_BASELINE
node --version
npm ci --include=optional
npm run setup:electron
npm run build:cpu-native
(cd vendor/ultrahdr/native/darwin-arm64 && shasum -a 256 -c SHA256SUMS)
npm run build
shasum -a 256 out/renderer/assets/index-*.js out/main/index.js out/main/preview-worker.js \
  out/main/export-worker.js out/preload/index.* vendor/ultrahdr/native/darwin-arm64/SHA256SUMS \
  vendor/native-cpu-render/darwin-arm64/irodori-cpu-render package-lock.json
shasum -a 256 tests/{electron.fixture,photo-feedback.helpers,masked-controls.helpers,masked-exposure.helpers,masked-navigation-native.helpers,masked-navigation-native.spec,masked-preview-confirmation-ui.spec,rapid-raw.helpers,raw-timeline.helpers,editor-mcp-raw.spec,hdr-slider-benchmark.spec,hdr-paint.helpers,adjustment-benchmark.spec,retouch-composite-gpu.spec}.ts > "$TMPDIR/harness.sha"
# Original: hash the 14 lines above only. Corrected: append these three.
shasum -a 256 tests/{fit-paint,early-edit}.helpers.ts tests/export-benchmark.spec.ts >> "$TMPDIR/harness.sha"
shasum -a 256 "$TMPDIR/harness.sha"
```

### Registered commands

Follow [the original protocol](https://github.com/VaclavKlima/Irodori/blob/98275805e8a469424a34a4883e96ecc094108067/docs/features/edited-preview-round-4.md#L632) on an unlocked desktop, fresh isolated catalogs, one foreground invocation at a time. Preserve nonzero results and read each short `summary.md`. Use the recorded `rerun` for a failed case and resume blocked targets separately. The absolute path below is a **verified copy** of the original preview measurement, SHA-256 `54e63454809f2dd0835c9110e827a89571f10b91f21a99c6f38b4b0fa0d91820`. Replace with the absolute path and digest of your new control when repeating. Do not mix the `VITE_IRODORI_HDR_GPU_TIMINGS=1` build into either ordinary series.

```bash
unset IRODORI_COMPARE_MONITOR IRODORI_PREVIEW_BASELINE VITE_IRODORI_HDR_GPU_TIMINGS
export IRODORI_TEST_TRACE=0
npm run verify -- --plan --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target hdr-slider-benchmark
npm run verify -- --foreground --target hdr-interaction-benchmark
npm run benchmark:adjustments -- exposure --foreground
npm run benchmark:adjustments -- temperature --foreground
npm run benchmark:export -- --foreground
# Control only
npm run benchmark:preview -- --foreground
# Candidate only
IRODORI_PREVIEW_BASELINE="${BEFORE_JSON:?Absolute control benchmark.json}" npm run benchmark:preview -- --foreground
```

```bash
npm run check
verify() {
  local args=() id
  for id; do args+=(--target "$id"); done
  npm run verify -- --foreground "${args[@]}"
}
# Same functional targets, regrouped to separate tests that need a live desktop.
verify hdr-presentation-cache hdr-source-cache hdr-first-surface-service full-previews preview-process-lifecycle \
  hdr-navigation-snapshot edit-gesture-commit mask-edge-service mask-ranges-service hdr-readback hdr-render-cache \
  generated-mask-bases mask-texture-service
verify full-previews-raw white-balance-raw hdr-first-surface-orientation-gpu hdr-render-cache-gpu \
  hdr-histogram-lifecycle hdr-gesture-handoff depth-blur-gpu masked-texture-production-gpu masked-texture-preview-gpu \
  mask-edge-gpu mask-ranges-gpu export-gpu export-proof-rendering export-resources-gpu export-rendering hdr-content-gpu \
  detail-preview-cache-gpu display-rendering-reference retouch-composite-gpu retouch-hdr-blend-gpu export-output-sharpening-gpu \
  export-resize-gpu spatial-detail-owner detail-preparation-gpu detail-frame-gpu crop-filter-gpu crop-frame-gpu crop-preparation-gpu
verify import-raw hdr-source-cache-admission-ui hdr-presentation-cache-ui hdr-content-ui interactive-preview-gpu \
  interactive-preview-lifecycle preview-pixels-ui editor-mcp-raw
verify depth-blur-sources depth-blur-editor masked-texture-raster-webgl mask-compound-webgl
verify mask-texture-ui masks-webgl depth-focus-range hdr-jpeg-ui sunflower-fidelity raster-presentation-lifecycle \
  detail-comparison-ui raster-spatial-comparison hdr-first-surface-ui
# Focused rechecks on the measured build after the two fixes and desktop suspension:
verify export-output-sharpening-gpu masked-texture-production-gpu masked-texture-preview-gpu \
  detail-preparation-gpu detail-frame-gpu preview-process-lifecycle full-previews
verify full-previews-raw white-balance-raw
```

### Common corrected series

The order is **B1 → A1, A2 → B2, B3 → A3**. B denotes Before, A After. Each label below is one fresh run in the corresponding checkout; use a different label for each isolated retry. The core filter must find 19 cases. The benchmark project has its own explicit HDR setting. `IRODORI_COMPARE_MONITOR=1` selects the physical profile on the core, rapid and early selections, not on forced-profile or registered checks. `rapid` explicitly requests SDR processing on that monitor; it is not the six-photo HDR case.

```bash
# Bash. RUN is b1 / a1 / a2 / b2 / b3 / a3 or another unused diagnostic ID.
export IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0
testcase() {
  local tag="${RUN:?Choose a new ID}-$1" project="$2" pattern="$3"
  shift 3
  IRODORI_VERIFICATION_DIR="$PWD/artifacts/verification/playwright-r5-$tag" \
  PLAYWRIGHT_JSON_OUTPUT_NAME="$PWD/artifacts/$tag.json" \
    npx playwright test --project="$project" --workers=1 "$@" --grep "$pattern" --reporter=list,json
}
masked=tests/masked-preview-confirmation-ui.spec.ts
raw=("$masked" tests/masked-navigation-native.spec.ts tests/editor-mcp-raw.spec.ts)
export IRODORI_COMPARE_MONITOR=1
testcase core raw-gpu 'masked Exposure [ABCD]|local controls at warm|local Texture amount|ordered local controls|24 MP raster Fit|live Depth Blur|eight masks: physical monitor|six edited RAWs reuse Fit|cold Fit (shows|includes)|single-stage RAW|ten seconds of frozen RAW|trusted RAW white balance' "${raw[@]}"
testcase browsing raw-gpu 'rapid edited RAW|automatic edited RAW' "$masked"
testcase adjust raw-gpu 'early RAW adjustment on an eight-mask Fit: (held|ordinary|temperature)' "$masked"
unset IRODORI_COMPARE_MONITOR
IRODORI_PREVIEW_BENCHMARK=1 testcase burst benchmark 'all eight HDR sliders' tests/hdr-slider-benchmark.spec.ts
IRODORI_PREVIEW_BENCHMARK=1 testcase export benchmark 'quality 100 original-size HDR export|quality 100 warm working-source' tests/export-benchmark.spec.ts
testcase blocked raw-gpu 'profile transition replaces|both projection and native held|three new RAW blur' "$masked"
```

Separate controls, not additional paired samples:

```bash
IRODORI_COMPARE_MONITOR=1 testcase early raw-gpu 'early RAW adjustment' "$masked"
testcase red raw-gpu 'pending RAW Fit follows|missing generated Depth|constrained native Texture' "$masked"
testcase hdr raw-gpu 'six edited RAWs reuse Fit' "$masked"
testcase switch raw-gpu 'cold Fit shows' "$masked" # immediately after hdr
testcase stable raw-gpu 'cold Fit shows' "$masked" # separate cold launch
testcase recovery electron 'late simulated Retina|strict RAW Retry GPU' tests/raw-half-recovery-ui.spec.ts
testcase retouch raw-gpu 'Depth reuses the authenticated' tests/retouch-composite-gpu.spec.ts
testcase color raw-gpu 'full-coverage exposure|actual forward WGSL|interactive Float32 ACES|native texture on a scaled fill' \
  tests/{hdr-render-cache-gpu,display-rendering-reference,interactive-preview-gpu,retouch-composite-gpu}.spec.ts
testcase gain electron 'original gain-map JPEG' tests/depth-blur-sources.spec.ts
VITE_IRODORI_HDR_GPU_TIMINGS=1 npm run build
IRODORI_COMPARE_MONITOR=1 testcase stamps raw-gpu 'masked Exposure D|cold Fit shows' "${raw[@]}"
npm run build # restore and compare the ordinary manifest before continuing
```

### Build and input manifests

SHA-256 of the eight-line build manifests including relative paths: Before `1c7767e510fce8ba2b1e22b7c03f74ac54bbc255b318d8e995071e33fa574c89`, After `fa175974b5a7e23bf9a3d21ab881529b91d4dcd847ef24eba25c8323bc7100b7`. The lockfile and installed native helper and codec list match. The input manifest hashes to `56b6398cd3e73484086c52795500edf9889f480a91300f772f3f4358cfffcb09`. All photographed originals already existed in Git.

<details>
<summary>Bundle, helper and fixture SHA-256 values</summary>

```text
Before
deb390ea4ea476cdf06782aa0cdf5de7d1d6ffeb4ad3f1f2e9570ccb5b43b896  out/renderer/assets/index-Bh5X3DGz.js
3e98ed9a45e13e9dd325a4ecee84ad602f7312d651e40acc7a540700c26c95ef  out/main/index.js
54321e44f0807279ef206f02b8e13450a478c0db7b409cbea428462193a8d33e  out/main/preview-worker.js
40c3bfd1f40a2219d9de89a72678074131cbd842c8f17af003717a7820fbecb0  out/main/export-worker.js
2dd76fecad15ac29f9647851a0a1f96862238fa6b3ccb42af1c8cd41c0e6dd96  out/preload/index.cjs
79d44c2c54f2ec324685e76398a33fe1a20c3f13536b30d825bd1149e5753e05  vendor/ultrahdr/native/darwin-arm64/SHA256SUMS
cd01a9efb79c7e30d321dc4f73fecba95712efec52588fa8ee85847d722c458f  vendor/native-cpu-render/darwin-arm64/irodori-cpu-render
7baf88c058ff5043f650eac6051aa0b28effedf30c0cf081db0e73a8d594cb1c  package-lock.json

After
d147c01bdf14e6aba127b545809c2906b26b10a595d0a3edacaacaf4c44ec34c  out/renderer/assets/index-DuZWpQ2v.js
836df9826d41f5bdfe48a1735b74b67665fcc15c3c1b7a947dc6bce147b4921e  out/main/index.js
c8813e36f5b2e2c4a2f9d4132417995d74b82896bee6fa04b089bb233f6ae0f3  out/main/preview-worker.js
1b46dc3f60be26f64da52669a978bf4c64baaf2ce1cbfe31af437904f23a4fb4  out/main/export-worker.js
3e379fdf9ebc768aa20e0f90dc5ef544d89e5746305fe05f39497b1c3a9b9b73  out/preload/index.cjs
79d44c2c54f2ec324685e76398a33fe1a20c3f13536b30d825bd1149e5753e05  vendor/ultrahdr/native/darwin-arm64/SHA256SUMS
cd01a9efb79c7e30d321dc4f73fecba95712efec52588fa8ee85847d722c458f  vendor/native-cpu-render/darwin-arm64/irodori-cpu-render
7baf88c058ff5043f650eac6051aa0b28effedf30c0cf081db0e73a8d594cb1c  package-lock.json

Inputs
7baf88c058ff5043f650eac6051aa0b28effedf30c0cf081db0e73a8d594cb1c  package-lock.json
14c9d2912584a3ccc5cf10f554fbe495fc960c36758a14d7d858b36ac5ca88e2  tests/fixtures/sony-zv1.ARW
dead1a70a02909faf8458119fcc8f7067733b756978fd26921710e3008364605  assets/tests/images/raw/sony-zv-1a/fog-dogs/originals/DSC03280.ARW
159e5461fceddede2dc9903cb080caf63dcd2e4dc9ef70881b35f1fc65bd91db  assets/tests/images/raw/sony-zv-1a/forest-bracket/originals/DSC03277.ARW
d3f8954afbe5f9d1d61ca5bea39d25a04a18143eb8fa1f6360960c4e0cbb1578  assets/tests/images/raw/sony-zv-1a/forest-bracket/originals/DSC03278.ARW
e17e3c0ab859945212e031e35e13c241224ed1ccb0f1335de4c0f1fc4dc90f3c  assets/tests/images/raw/sony-zv-1a/forest-bracket/originals/DSC03279.ARW
7e6e048962eacf890ef8bfb04fcadb5ac42e578bc5b67aa7912f08281975569f  assets/tests/images/raw/sony-zv-1a/carpet-high-iso/originals/DSC03483.ARW
d825bcd7c121e2998f8506bdb6ac02f6992c604443c4d0ecf4dde0c96b66be64  assets/tests/images/raw/sony-zv-1a/carpet-high-iso/originals/DSC03489.ARW
89e121a64b47c1e0ce04192dea6da19db0827f89ebca8971a4dfccd020a7011d  assets/tests/images/raw/sony-zv-1a/carpet-high-iso/originals/DSC03490.ARW
f349334517fad6132a107581a7d524160782b18d97fe423c9d277540e74dd081  tests/fixtures/photos/alpine-lake.jpg
3b87780172e91a6986610d6632babda98bf6ab24ab6e03cdff50bd70e33db5c6  assets/tests/images/raster/wikimedia/flamingo-reflection/originals/Flamant_rose_Salines_de_Thyna.jpg
```

</details>

## Matched measurements

All times in ms unless noted. Each cell lists the first run for pairs 1 / 2 / 3. No isolated retry contributes. Before and After are medians of the available run-level values; Δ = After − Before, Δ % = 100 × Δ / Before. A positive timing change is slower. Counts in the paired tables are also per-run medians; pooled denominators are stated separately. A dash is unavailable, including percentages with zero baseline. Run summaries are rounded to hundredths before comparison. Percentiles use the recorded observer or nearest rank. With three observations p95 across runs is the maximum. A median of three p95s is not a pooled p95.

<details>
<summary>Selection to an actual edit</summary>

| Case             | Metric     |            Before 1 / 2 / 3 |          After 1 / 2 / 3 |  Before |  After |       Δ |     Δ % |
| ---------------- | ---------- | --------------------------: | -----------------------: | ------: | -----: | ------: | ------: |
| edit-held        | first      |       780.6 / 761.3 / 766.8 |    733.3 / 716.1 / 721.4 |   766.8 |  721.4 |   -45.4 |  -5.92% |
| edit-held        | disabled   |                   1 / 1 / 1 |                0 / 0 / 0 |       1 |      0 |      -1 |   -100% |
| edit-held        | accepted   |                   — / — / — |      751.6 / 743 / 748.6 |       — |  748.6 |       — |       — |
| edit-held        | visible    |                   — / — / — | 1141.2 / 1098.3 / 1129.2 |       — | 1129.2 |       — |       — |
| edit-held        | inputs     |                   0 / 0 / 0 |                4 / 4 / 4 |       0 |      4 |      +4 |       — |
| edit-held        | paints     |                   0 / 0 / 0 |                2 / 2 / 2 |       0 |      2 |      +2 |       — |
| edit-held        | unmatched  |                   0 / 0 / 0 |                2 / 2 / 2 |       0 |      2 |      +2 |       — |
| edit-held        | fitEdits   |                   0 / 0 / 0 |                2 / 2 / 2 |       0 |      2 |      +2 |       — |
| edit-held        | timeout    |                   1 / 1 / 1 |                0 / 0 / 0 |       1 |      0 |      -1 |   -100% |
| edit-held        | firstDelay |                   — / — / — |    389.6 / 355.3 / 380.6 |       — |  380.6 |       — |       — |
| edit-held        | p50        |                   — / — / — | 503.35 / 469.35 / 498.45 |       — | 498.45 |       — |       — |
| edit-held        | p95        |                   — / — / — |    617.1 / 583.4 / 616.3 |       — |  616.3 |       — |       — |
| edit-held        | release    |    3333.5 / 3305.6 / 3312.3 | 1407.3 / 1366.1 / 1405.4 |  3312.3 | 1405.4 | -1906.9 | -57.57% |
| edit-held        | native     |                   — / — / — |   8895 / 8681.9 / 8683.1 |       — | 8683.1 |       — |       — |
| edit-held        | refine     |                   — / — / — | 7487.7 / 7315.8 / 7277.7 |       — | 7315.8 |       — |       — |
| edit-held        | requests   |                   — / — / — |                2 / 2 / 2 |       — |      2 |       — |       — |
| edit-ordinary    | first      |       803.4 / 743.1 / 741.1 |    730.2 / 698.8 / 725.5 |   743.1 |  725.5 |   -17.6 |  -2.37% |
| edit-ordinary    | disabled   |                   1 / 1 / 1 |                0 / 0 / 0 |       1 |      0 |      -1 |   -100% |
| edit-ordinary    | accepted   |    9666.9 / 8645.2 / 8627.9 |    746.2 / 717.3 / 741.6 |  8645.2 |  741.6 | -7903.6 | -91.42% |
| edit-ordinary    | visible    |                   — / — / — |   1138 / 1092.2 / 1133.5 |       — | 1133.5 |       — |       — |
| edit-ordinary    | inputs     |                   4 / 4 / 4 |                4 / 4 / 4 |       4 |      4 |       0 |      0% |
| edit-ordinary    | paints     |                   0 / 0 / 0 |                2 / 2 / 2 |       0 |      2 |      +2 |       — |
| edit-ordinary    | unmatched  |                   4 / 4 / 4 |                2 / 2 / 2 |       4 |      2 |      -2 |    -50% |
| edit-ordinary    | fitEdits   |                   0 / 0 / 0 |                2 / 2 / 2 |       0 |      2 |      +2 |       — |
| edit-ordinary    | timeout    |                   1 / 1 / 1 |                0 / 0 / 0 |       1 |      0 |      -1 |   -100% |
| edit-ordinary    | firstDelay |                   — / — / — |    391.8 / 374.9 / 391.9 |       — |  391.8 |       — |       — |
| edit-ordinary    | p50        |                   — / — / — |     508.25 / 496 / 505.3 |       — |  505.3 |       — |       — |
| edit-ordinary    | p95        |                   — / — / — |    624.7 / 617.1 / 618.7 |       — |  618.7 |       — |       — |
| edit-ordinary    | release    | 12208.3 / 11189.1 / 11209.6 |   1404.6 / 1375 / 1399.4 | 11209.6 | 1399.4 | -9810.2 | -87.52% |
| edit-ordinary    | native     |                   — / — / — | 8473.4 / 8327.8 / 8801.3 |       — | 8473.4 |       — |       — |
| edit-ordinary    | refine     |                   — / — / — | 7068.8 / 6952.8 / 7401.9 |       — | 7068.8 |       — |       — |
| edit-ordinary    | requests   |                   — / — / — |                2 / 2 / 2 |       — |      2 |       — |       — |
| edit-temperature | first      |       926.3 / 905.8 / 880.2 |    890.4 / 866.9 / 900.7 |   905.8 |  890.4 |   -15.4 |   -1.7% |
| edit-temperature | disabled   |                   1 / 1 / 1 |                0 / 0 / 0 |       1 |      0 |      -1 |   -100% |
| edit-temperature | accepted   |                   — / — / — |    907.8 / 884.2 / 918.1 |       — |  907.8 |       — |       — |
| edit-temperature | visible    |                   — / — / — | 1232.9 / 1199.8 / 1258.7 |       — | 1232.9 |       — |       — |
| edit-temperature | inputs     |                   0 / 0 / 0 |                4 / 4 / 4 |       0 |      4 |      +4 |       — |
| edit-temperature | paints     |                   0 / 0 / 0 |                2 / 2 / 2 |       0 |      2 |      +2 |       — |
| edit-temperature | unmatched  |                   0 / 0 / 0 |                2 / 2 / 2 |       0 |      2 |      +2 |       — |
| edit-temperature | fitEdits   |                   0 / 0 / 0 |                2 / 2 / 2 |       0 |      2 |      +2 |       — |
| edit-temperature | timeout    |                   1 / 1 / 1 |                0 / 0 / 0 |       1 |      0 |      -1 |   -100% |
| edit-temperature | firstDelay |                   — / — / — |    325.1 / 315.6 / 340.6 |       — |  325.1 |       — |       — |
| edit-temperature | p50        |                   — / — / — |     416 / 403.7 / 424.75 |       — |    416 |       — |       — |
| edit-temperature | p95        |                   — / — / — |    506.9 / 491.8 / 508.9 |       — |  506.9 |       — |       — |
| edit-temperature | release    |      3480 / 3451.6 / 3431.9 | 1457.8 / 1408.9 / 1467.9 |  3451.6 | 1457.8 | -1993.8 | -57.76% |
| edit-temperature | native     |                   — / — / — | 5887.4 / 5915.2 / 6235.8 |       — | 5915.2 |       — |       — |
| edit-temperature | refine     |                   — / — / — | 4429.6 / 4506.3 / 4767.9 |       — | 4506.3 |       — |       — |
| edit-temperature | requests   |                   — / — / — |                2 / 2 / 2 |       — |      2 |       — |       — |

`accepted` is the first trusted change, `visible` the first matched GPU-completed opportunity and `release` the selection-relative pointer-up. The driver deliberately waits for a matched final or 2500 ms before releasing; do not report the control timeout as a rendering speedup. If a visibility assertion exits before the later native probe, that probe is missing, never zero.

</details>

<details>
<summary>Cold Sony RAW</summary>

| Case           | Metric                    |            Before 1 / 2 / 3 |             After 1 / 2 / 3 |  Before |   After |       Δ |      Δ % |
| -------------- | ------------------------- | --------------------------: | --------------------------: | ------: | ------: | ------: | -------: |
| cold-fit       | first                     |       785.7 / 768.5 / 787.4 |       758.6 / 747.6 / 753.1 |   785.7 |   753.1 |   -32.6 |   -4.15% |
| cold-fit       | native                    |    9229.5 / 8681.8 / 8675.9 |      6822.7 / 7789.3 / 7421 |  8681.8 |    7421 | -1260.8 |  -14.52% |
| cold-fit       | noFit                     |    9465.8 / 7711.3 / 8351.4 |    7064.5 / 7082.1 / 6592.9 |  8351.4 |  7064.5 | -1286.9 |  -15.41% |
| cold-fit       | overhead                  |      -236.3 / 970.5 / 324.5 |      -241.8 / 707.2 / 828.1 |   324.5 |   707.2 |  +382.7 | +117.94% |
| cold-fit       | range                     |    9255.3 / 8691.5 / 8687.7 |    6806.5 / 7768.2 / 7397.8 |  8691.5 |  7397.8 | -1293.7 |  -14.88% |
| cold-fit       | ramMiB                    |    911.53 / 911.53 / 911.53 |    911.53 / 911.53 / 911.53 |  911.53 |  911.53 |       0 |       0% |
| cold-fit       | gpuMiB                    | 2261.28 / 2261.28 / 2261.28 | 2195.62 / 2195.62 / 2195.62 | 2261.28 | 2195.62 |  -65.66 |    -2.9% |
| cold-fit       | mae                       |          1.25 / 1.25 / 1.25 |          1.25 / 1.25 / 1.25 |    1.25 |    1.25 |       0 |       0% |
| cold-fit       | full                      |     907.81 / 886.64 / 909.6 |     872.55 / 871.22 / 869.3 |  907.81 |  871.22 |  -36.59 |   -4.03% |
| cold-fit       | workerInteractiveFitMs    |    391.59 / 377.65 / 392.45 |    348.29 / 348.72 / 353.12 |  391.59 |  348.72 |  -42.87 |  -10.95% |
| cold-fit       | workerFitSampleMs         |          7.04 / 6.97 / 6.74 |          7.43 / 6.53 / 7.61 |    6.97 |    7.43 |   +0.46 |    +6.6% |
| cold-fit       | workerFitDetailMs         |       93.13 / 94.22 / 95.33 |       66.33 / 69.32 / 66.01 |   94.22 |   66.33 |  -27.89 |   -29.6% |
| cold-fit       | workerFitMasksMs          |    189.41 / 180.07 / 193.12 |    183.77 / 180.83 / 187.67 |  189.41 |  183.77 |   -5.64 |   -2.98% |
| cold-fit       | workerFitDisplayMs        |       92.32 / 88.51 / 91.22 |       82.28 / 84.14 / 84.27 |   91.22 |   84.14 |   -7.08 |   -7.76% |
| cold-fit       | detail-preview            | 2368.65 / 2249.82 / 2186.15 | 1360.19 / 1725.09 / 1768.59 | 2249.82 | 1725.09 | -524.73 |  -23.32% |
| cold-fit       | crop-preview              | 1626.25 / 1751.27 / 1731.43 |  855.98 / 1194.53 / 1107.04 | 1731.43 | 1107.04 | -624.39 |  -36.06% |
| cold-fit       | mask-stack-working        | 2251.91 / 2137.19 / 2153.09 | 2149.09 / 2391.97 / 2108.58 | 2153.09 | 2149.09 |      -4 |   -0.19% |
| cold-fit       | maskParentReadAndVerifyMs |    239.27 / 225.02 / 203.69 |          212 / 202 / 217.26 |  225.02 |     212 |  -13.02 |   -5.79% |
| cold-fit       | maskOrderedCompositionMs  |  1629.9 / 1577.25 / 1624.33 | 1587.35 / 1571.94 / 1585.75 | 1624.33 | 1585.75 |  -38.58 |   -2.38% |
| cold-fit       | maskFieldMs               |    709.27 / 692.06 / 713.89 |    709.09 / 694.56 / 693.21 |  709.27 |  694.56 |  -14.71 |   -2.07% |
| cold-fit       | maskPlaneWriteMs          |       127.85 / 89.19 / 78.6 |    216.85 / 485.63 / 172.75 |   89.19 |  216.85 | +127.66 | +143.13% |
| cold-fit       | maskPlaneHashMs           |    121.05 / 115.66 / 116.78 |    111.22 / 114.04 / 116.47 |  116.78 |  114.04 |   -2.74 |   -2.35% |
| cold-fit       | maskStripProofMs          |    270.45 / 245.97 / 248.76 |     223.8 / 246.31 / 233.54 |  248.76 |  233.54 |  -15.22 |   -6.12% |
| cold-fit       | afterIpc                  |  1750.56 / 1358.65 / 1395.8 | 1308.75 / 1306.17 / 1281.45 |  1395.8 | 1306.17 |  -89.63 |   -6.42% |
| cold-fit       | draw                      |       903.8 / 586.6 / 609.9 |            18.3 / 14 / 16.2 |   609.9 |    16.2 |  -593.7 |  -97.34% |
| cold-fit       | plan                      |       615.3 / 458.6 / 460.4 |             0.6 / 0.6 / 0.7 |   460.4 |     0.6 |  -459.8 |  -99.87% |
| cold-fit       | load                      |       575.7 / 518.2 / 520.7 |       411.8 / 403.8 / 412.6 |   520.7 |   411.8 |  -108.9 |  -20.91% |
| cold-fit       | validate                  |            44.5 / 43.4 / 44 |            39.1 / 38 / 38.8 |      44 |    38.8 |    -5.2 |  -11.82% |
| cold-fit       | map                       |             9.3 / 9.6 / 5.2 |               2.3 / 2 / 9.4 |     9.3 |     2.3 |      -7 |  -75.27% |
| cold-fit-depth | first                     |       982.6 / 934.2 / 936.2 |         918.5 / 900 / 913.2 |   936.2 |   913.2 |     -23 |   -2.46% |
| cold-fit-depth | native                    |      6357.6 / 6021 / 6339.2 |      5159.8 / 4883 / 5080.8 |  6339.2 |  5080.8 | -1258.4 |  -19.85% |
| cold-fit-depth | noFit                     |    6210.2 / 5952.8 / 6072.3 |      4887.8 / 4838.5 / 4490 |  6072.3 |  4838.5 | -1233.8 |  -20.32% |
| cold-fit-depth | overhead                  |        147.4 / 68.2 / 266.9 |          272 / 44.5 / 590.8 |   147.4 |     272 |  +124.6 |  +84.53% |
| cold-fit-depth | range                     |    6367.2 / 6029.1 / 6365.6 |    5121.9 / 4873.9 / 5049.6 |  6365.6 |  5049.6 |   -1316 |  -20.67% |
| cold-fit-depth | ramMiB                    |    835.96 / 835.96 / 835.96 |    835.96 / 835.96 / 835.96 |  835.96 |  835.96 |       0 |       0% |
| cold-fit-depth | gpuMiB                    | 1678.01 / 1678.01 / 1678.01 | 1612.35 / 1612.35 / 1612.35 | 1678.01 | 1612.35 |  -65.66 |   -3.91% |
| cold-fit-depth | mae                       |          2.99 / 2.99 / 2.99 |          2.99 / 2.99 / 2.99 |    2.99 |    2.99 |       0 |       0% |
| cold-fit-depth | full                      | 1070.17 / 1025.73 / 1030.79 |   1017.49 / 996.79 / 1004.2 | 1030.79 |  1004.2 |  -26.59 |   -2.58% |
| cold-fit-depth | workerInteractiveFitMs    |    345.76 / 322.37 / 320.08 |    306.73 / 294.97 / 300.26 |  322.37 |  300.26 |  -22.11 |   -6.86% |
| cold-fit-depth | workerFitSampleMs         |       53.16 / 46.97 / 49.26 |       47.31 / 45.89 / 46.52 |   49.26 |   46.52 |   -2.74 |   -5.56% |
| cold-fit-depth | workerFitDetailMs         |        72.1 / 71.47 / 68.98 |        52.24 / 52.66 / 53.1 |   71.47 |   52.66 |  -18.81 |  -26.32% |
| cold-fit-depth | workerFitMasksMs          |    127.02 / 111.58 / 111.08 |     113.1 / 110.19 / 107.24 |  111.58 |  110.19 |   -1.39 |   -1.25% |
| cold-fit-depth | workerFitDisplayMs        |       83.76 / 86.57 / 82.74 |       85.58 / 78.44 / 85.51 |   83.76 |   85.51 |   +1.75 |   +2.09% |
| cold-fit-depth | workerDepthMs             |    199.93 / 191.98 / 191.86 |    191.03 / 192.47 / 190.05 |  191.98 |  191.03 |   -0.95 |   -0.49% |
| cold-fit-depth | detail-preview            |  2228.13 / 2107.8 / 2186.25 | 1321.67 / 1363.13 / 1336.09 | 2186.25 | 1336.09 | -850.16 |  -38.89% |
| cold-fit-depth | crop-preview              |    942.07 / 927.3 / 1145.54 |    855.04 / 652.86 / 833.67 |  942.07 |  833.67 |  -108.4 |  -11.51% |
| cold-fit-depth | mask-stack-working        |     973.1 / 978.7 / 1012.91 |    1040.51 / 967.19 / 997.2 |   978.7 |   997.2 |   +18.5 |   +1.89% |
| cold-fit-depth | maskParentReadAndVerifyMs |    148.75 / 181.64 / 206.61 |    210.98 / 167.76 / 212.42 |  181.64 |  210.98 |  +29.34 |  +16.15% |
| cold-fit-depth | maskOrderedCompositionMs  |       631 / 620.59 / 625.48 |    628.49 / 607.95 / 608.22 |  625.48 |  608.22 |  -17.26 |   -2.76% |
| cold-fit-depth | maskFieldMs               |    239.28 / 236.13 / 237.24 |    241.82 / 235.64 / 235.34 |  237.24 |  235.64 |    -1.6 |   -0.67% |
| cold-fit-depth | maskPlaneWriteMs          |       54.69 / 41.52 / 44.22 |     127.9 / 124.25 / 107.18 |   44.22 |  124.25 |  +80.03 | +180.98% |
| cold-fit-depth | maskPlaneHashMs           |       72.38 / 70.12 / 70.45 |       64.43 / 65.48 / 66.46 |   70.45 |   65.48 |   -4.97 |   -7.05% |
| cold-fit-depth | maskStripProofMs          |    152.95 / 143.53 / 144.47 |    135.43 / 134.81 / 135.16 |  144.47 |  135.16 |   -9.31 |   -6.44% |
| cold-fit-depth | afterIpc                  |    933.99 / 779.57 / 763.84 |    731.21 / 712.28 / 718.03 |  779.57 |  718.03 |  -61.54 |   -7.89% |
| cold-fit-depth | draw                      |       382.9 / 265.7 / 263.8 |          29.9 / 11.3 / 24.6 |   265.7 |    24.6 |  -241.1 |  -90.74% |
| cold-fit-depth | plan                      |       140.4 / 122.5 / 121.4 |             0.6 / 0.6 / 0.6 |   122.5 |     0.6 |  -121.9 |  -99.51% |
| cold-fit-depth | load                      |         381 / 348.8 / 338.7 |         273 / 272.8 / 268.9 |   348.8 |   272.8 |     -76 |  -21.79% |
| cold-fit-depth | validate                  |          30.3 / 30.8 / 30.4 |          24.5 / 25.2 / 25.1 |    30.4 |    25.1 |    -5.3 |  -17.43% |
| cold-fit-depth | map                       |             7.6 / 5.9 / 4.7 |               21 / 3.8 / 17 |     5.9 |      17 |   +11.1 | +188.14% |

`first` is the confirmed edited Fit. `native` is the native-ready timestamp and `range` the generic enabled-range observation. `noFit` suppresses only the viewport hint. RAM/GPU figures are managed logical bytes in MiB; they are not physical VRAM. `mae` is the mean absolute RGB byte error of the provisional versus settled center capture. Worker intervals include nested work. In After, plane write spans hash work; Before timed the write and hash separately. `afterIpc` includes renderer scheduling, transport, upload and draw after the original request reply. `draw` and its children are the published frame receipt at sampling, which can be a later cache-only redraw; they are **not** necessarily the first draw. Do not sum those fields.

</details>

<details>
<summary>Partial and single-stage controls</summary>

| Case               | Metric |         Before 1 / 2 / 3 |          After 1 / 2 / 3 | Before |  After |       Δ |     Δ % |
| ------------------ | ------ | -----------------------: | -----------------------: | -----: | -----: | ------: | ------: |
| partial-parent     | first  |    655.1 / 637.8 / 649.6 |    600.5 / 608.3 / 611.6 |  649.6 |  608.3 |   -41.3 |  -6.36% |
| partial-parent     | native | 6007.6 / 5968.9 / 5928.4 | 4854.1 / 4938.9 / 4806.3 | 5968.9 | 4854.1 | -1114.8 | -18.68% |
| partial-parent     | noFit  | 5942.6 / 5431.1 / 5373.4 | 4643.1 / 4593.7 / 4329.2 | 5431.1 | 4593.7 |  -837.4 | -15.42% |
| point-only-hint    | first  |      975.4 / 971 / 968.5 |      964 / 965.9 / 963.8 |    971 |    964 |      -7 |  -0.72% |
| point-only-hint    | native |      975.4 / 971 / 968.5 |      964 / 965.9 / 963.8 |    971 |    964 |      -7 |  -0.72% |
| point-only-hint    | blank  |          116 / 115 / 115 |          114 / 115 / 114 |    115 |    114 |      -1 |  -0.87% |
| point-only-control | first  |    953.7 / 934.4 / 925.2 |    939.6 / 939.3 / 940.8 |  934.4 |  939.6 |    +5.2 |  +0.56% |
| point-only-control | native |    953.7 / 934.4 / 925.2 |    939.6 / 939.3 / 940.8 |  934.4 |  939.6 |    +5.2 |  +0.56% |
| point-only-control | blank  |          113 / 111 / 110 |          111 / 111 / 111 |    111 |    111 |       0 |      0% |
| blur-only-hint     | first  | 1134.1 / 1158.4 / 1163.5 |   1183.7 / 1135 / 1160.6 | 1158.4 | 1160.6 |    +2.2 |  +0.19% |
| blur-only-hint     | native | 1134.1 / 1158.4 / 1163.5 |   1183.7 / 1135 / 1160.6 | 1158.4 | 1160.6 |    +2.2 |  +0.19% |
| blur-only-hint     | blank  |          135 / 138 / 139 |          141 / 135 / 139 |    138 |    139 |      +1 |  +0.72% |
| blur-only-control  | first  | 1114.4 / 1115.4 / 1107.6 | 1138.9 / 1103.8 / 1116.3 | 1114.4 | 1116.3 |    +1.9 |  +0.17% |
| blur-only-control  | native | 1114.4 / 1115.4 / 1107.6 | 1138.9 / 1103.8 / 1116.3 | 1114.4 | 1116.3 |    +1.9 |  +0.17% |
| blur-only-control  | blank  |          132 / 132 / 131 |          135 / 131 / 132 |    132 |    132 |       0 |      0% |
| depth-parent       | first  |    179.9 / 198.3 / 204.4 |    181.4 / 192.6 / 170.6 |  198.3 |  181.4 |   -16.9 |  -8.52% |
| depth-parent       | native | 1649.5 / 1575.8 / 1590.2 | 1506.5 / 1460.9 / 1395.4 | 1590.2 | 1460.9 |  -129.3 |  -8.13% |

The single-stage cases record the first visible frame (which can be native), not an inferred Fit. Their blanks are sampled frames. `partial-parent` starts with an existing upstream asset; `depth-parent` is a downstream Exposure edit on the already blurred linear parent.

</details>

<details>
<summary>Controls and queue</summary>

| Case     | Metric            |            Before 1 / 2 / 3 |             After 1 / 2 / 3 |  Before |   After |      Δ |     Δ % |
| -------- | ----------------- | --------------------------: | --------------------------: | ------: | ------: | -----: | ------: |
| controls | drags             |                42 / 42 / 42 |                42 / 42 / 42 |      42 |      42 |      0 |      0% |
| controls | inputs            |          1201 / 1201 / 1201 |          1201 / 1201 / 1201 |    1201 |    1201 |      0 |      0% |
| controls | paints            |             952 / 955 / 981 |             957 / 959 / 963 |     955 |     959 |     +4 |  +0.42% |
| controls | unmatched         |             249 / 246 / 220 |             244 / 242 / 238 |     246 |     242 |     -4 |  -1.63% |
| controls | passed            |                29 / 30 / 31 |                29 / 29 / 31 |      30 |      29 |     -1 |  -3.33% |
| controls | hidden            |                38 / 38 / 37 |                39 / 39 / 39 |      38 |      39 |     +1 |  +2.63% |
| controls | stale             |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| controls | staleDraw         |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| D        | drags             |                   2 / 2 / 2 |                   2 / 2 / 2 |       2 |       2 |      0 |      0% |
| D        | inputs            |                96 / 96 / 96 |                96 / 96 / 96 |      96 |      96 |      0 |      0% |
| D        | paints            |                38 / 38 / 39 |                46 / 46 / 45 |      38 |      46 |     +8 | +21.05% |
| D        | unmatched         |                58 / 58 / 57 |                50 / 50 / 51 |      58 |      50 |     -8 | -13.79% |
| D        | rate              |         23.9 / 23.9 / 24.45 |        28.95 / 28.9 / 28.35 |    23.9 |    28.9 |     +5 | +20.92% |
| D        | p50               |              54.9 / 55 / 54 |        44.25 / 47.4 / 43.65 |    54.9 |   44.25 | -10.65 |  -19.4% |
| D        | p95               |         60.8 / 61.8 / 65.25 |          53.3 / 54.9 / 55.2 |    61.8 |    54.9 |   -6.9 | -11.17% |
| D        | gap               |          60.2 / 60.9 / 62.3 |          53.3 / 53.2 / 63.4 |    60.9 |    53.3 |   -7.6 | -12.48% |
| D        | reverse           |         71.6 / 57.4 / 57.35 |       53.35 / 54.35 / 49.35 |    57.4 |   53.35 |  -4.05 |  -7.06% |
| D        | preview           |         254.9 / 264.7 / 260 |     228.4 / 241.45 / 246.05 |     260 |  241.45 | -18.55 |  -7.13% |
| D        | release           |           250 / 259.5 / 254 |     223.75 / 236.9 / 241.35 |     254 |   236.9 |  -17.1 |  -6.73% |
| D        | last              |         254.9 / 264.7 / 260 |      228.4 / 241.45 / 246.1 |     260 |  241.45 | -18.55 |  -7.13% |
| D        | passed            |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| D        | hidden            |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| D        | stale             |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| D        | staleDraw         |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| D        | queue             |              8.75 / 8.6 / 8 |           4.85 / 7.75 / 4.4 |     8.6 |    4.85 |  -3.75 |  -43.6% |
| D        | queue95           |          13.9 / 13.9 / 19.6 |            12 / 12.3 / 11.9 |    13.9 |      12 |   -1.9 | -13.67% |
| D        | plan              |            0.7 / 0.75 / 0.7 |            0.65 / 0.6 / 0.7 |     0.7 |    0.65 |  -0.05 |  -7.14% |
| D        | tileFence         |          25.2 / 24.9 / 24.7 |                   0 / 0 / 0 |    24.9 |       0 |  -24.9 |   -100% |
| D        | fences            |                   2 / 2 / 2 |                   0 / 0 / 0 |       2 |       0 |     -2 |   -100% |
| D        | offscreen         |             0.1 / 0.3 / 0.2 |                   0 / 0 / 0 |     0.2 |       0 |   -0.2 |   -100% |
| D        | readback          |            0.85 / 0.8 / 0.8 |             1.3 / 1.5 / 1.3 |     0.8 |     1.3 |   +0.5 |  +62.5% |
| D        | blit              |             0.9 / 0.8 / 0.8 |             1.3 / 1.5 / 1.3 |     0.8 |     1.3 |   +0.5 |  +62.5% |
| D        | render            |         39.6 / 39.75 / 38.3 |         32.4 / 32.45 / 32.5 |    39.6 |   32.45 |  -7.15 | -18.06% |
| D        | backlog           |                   5 / 5 / 5 |                   4 / 4 / 5 |       5 |       4 |     -1 |    -20% |
| D        | peakMiB           | 1277.14 / 1292.56 / 1278.72 | 1277.56 / 1250.31 / 1260.94 | 1278.72 | 1260.94 | -17.78 |  -1.39% |
| focus    | drags             |                   1 / 1 / 1 |                   1 / 1 / 1 |       1 |       1 |      0 |      0% |
| focus    | inputs            |                22 / 22 / 22 |                22 / 22 / 22 |      22 |      22 |      0 |      0% |
| focus    | paints            |                19 / 20 / 20 |                21 / 21 / 20 |      20 |      21 |     +1 |     +5% |
| focus    | unmatched         |                   3 / 2 / 2 |                   1 / 1 / 2 |       2 |       1 |     -1 |    -50% |
| focus    | rate              |        48.4 / 51.16 / 49.91 |       52.94 / 52.78 / 50.68 |   49.91 |   52.78 |  +2.87 |  +5.75% |
| focus    | p50               |          16.9 / 16.9 / 17.3 |            16.8 / 17 / 16.8 |    16.9 |    16.8 |   -0.1 |  -0.59% |
| focus    | p95               |          33.8 / 25.3 / 25.8 |          17.5 / 25.1 / 23.6 |    25.8 |    23.6 |   -2.2 |  -8.53% |
| focus    | gap               |          38.3 / 30.1 / 32.4 |          33.5 / 25.5 / 37.7 |    32.4 |    33.5 |   +1.1 |   +3.4% |
| focus    | reverse           |            16.9 / 24 / 16.9 |            15.3 / 25 / 18.5 |    16.9 |    18.5 |   +1.6 |  +9.47% |
| focus    | preview           |          25.3 / 19.5 / 25.3 |          25.4 / 25.5 / 25.2 |    25.3 |    25.4 |   +0.1 |   +0.4% |
| focus    | release           |    6023.6 / 5772.3 / 5519.2 |    5208.4 / 5148.1 / 5327.4 |  5772.3 |  5208.4 | -563.9 |  -9.77% |
| focus    | last              |      6027.9 / 5776.4 / 5525 |    5213.6 / 5152.6 / 5331.3 |  5776.4 |  5213.6 | -562.8 |  -9.74% |
| focus    | passed            |                   0 / 1 / 1 |                   1 / 1 / 1 |       1 |       1 |      0 |      0% |
| focus    | hidden            |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| focus    | stale             |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| focus    | peakMiB           |  1255.5 / 1333.84 / 1241.53 | 1204.27 / 1288.17 / 1244.17 |  1255.5 | 1244.17 | -11.33 |   -0.9% |
| radius   | drags             |                   1 / 1 / 1 |                   1 / 1 / 1 |       1 |       1 |      0 |      0% |
| radius   | inputs            |                21 / 21 / 21 |                21 / 21 / 21 |      21 |      21 |      0 |      0% |
| radius   | paints            |                20 / 19 / 19 |                19 / 19 / 20 |      19 |      19 |      0 |      0% |
| radius   | unmatched         |                   1 / 2 / 2 |                   2 / 2 / 1 |       2 |       2 |      0 |      0% |
| radius   | rate              |       50.16 / 47.13 / 47.25 |        47.31 / 47.2 / 49.73 |   47.25 |   47.31 |  +0.06 |  +0.13% |
| radius   | p50               |            19 / 17.8 / 20.2 |          20.1 / 19.7 / 19.6 |      19 |    19.7 |   +0.7 |  +3.68% |
| radius   | p95               |          21.7 / 29.7 / 24.9 |            25.1 / 22.1 / 22 |    24.9 |    22.1 |   -2.8 | -11.24% |
| radius   | gap               |            40.1 / 38.7 / 38 |          36.8 / 44.1 / 39.3 |    38.7 |    39.3 |   +0.6 |  +1.55% |
| radius   | reverse           |          21.7 / 15.9 / 20.5 |          20.6 / 20.5 / 23.1 |    20.5 |    20.6 |   +0.1 |  +0.49% |
| radius   | preview           |          41.8 / 41.8 / 41.6 |            50 / 41.7 / 49.7 |    41.8 |    49.7 |   +7.9 |  +18.9% |
| radius   | release           |    6144.3 / 5710.5 / 5446.3 |    5368.3 / 5403.3 / 5268.6 |  5710.5 |  5368.3 | -342.2 |  -5.99% |
| radius   | last              |      6148.4 / 5716 / 5451.1 |    5373.8 / 5408.9 / 5274.4 |    5716 |  5373.8 | -342.2 |  -5.99% |
| radius   | passed            |                   1 / 1 / 1 |                   1 / 1 / 1 |       1 |       1 |      0 |      0% |
| radius   | hidden            |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| radius   | stale             |                   0 / 0 / 0 |                   0 / 0 / 0 |       0 |       0 |      0 |       — |
| radius   | peakMiB           | 1217.48 / 1257.64 / 1230.67 | 1138.89 / 1244.53 / 1297.56 | 1230.67 | 1244.53 | +13.86 |  +1.13% |
| wb-fit   | inputs            |                32 / 32 / 32 |                32 / 32 / 32 |      32 |      32 |      0 |      0% |
| wb-fit   | paints            |                25 / 23 / 23 |                29 / 28 / 29 |      23 |      29 |     +6 | +26.09% |
| wb-fit   | unmatched         |                   7 / 9 / 9 |                   3 / 4 / 3 |       9 |       3 |     -6 | -66.67% |
| wb-fit   | p50               |            59.8 / 59 / 59.1 |         58.6 / 58.75 / 51.9 |    59.1 |    58.6 |   -0.5 |  -0.85% |
| wb-fit   | p95               |              75 / 68.3 / 74 |          68.2 / 68.2 / 62.7 |      74 |    68.2 |   -5.8 |  -7.84% |
| wb-fit   | firstAfterRelease |          54.2 / 28.3 / 37.1 |          44.9 / 34.5 / 39.4 |    37.1 |    39.4 |   +2.3 |   +6.2% |
| wb-fit   | normal            |            54.2 / 37 / 37.1 |          44.9 / 34.5 / 39.4 |    37.1 |    39.4 |   +2.3 |   +6.2% |
| wb-1     | inputs            |                32 / 32 / 32 |                32 / 32 / 32 |      32 |      32 |      0 |      0% |
| wb-1     | paints            |                31 / 31 / 31 |                31 / 31 / 31 |      31 |      31 |      0 |      0% |
| wb-1     | unmatched         |                   1 / 1 / 1 |                   1 / 1 / 1 |       1 |       1 |      0 |      0% |
| wb-1     | p50               |            33.6 / 32 / 32.4 |            29 / 28.3 / 28.3 |    32.4 |    28.3 |   -4.1 | -12.65% |
| wb-1     | p95               |          36.6 / 35.6 / 35.5 |          35.1 / 35.4 / 36.1 |    35.6 |    35.4 |   -0.2 |  -0.56% |
| wb-1     | firstAfterRelease |            16.4 / 12.2 / 17 |              9.7 / 19.1 / 8 |    16.4 |     9.7 |   -6.7 | -40.85% |
| wb-1     | normal            |              16.4 / 19 / 17 |            18.1 / 19.1 / 15 |      17 |    18.1 |   +1.1 |  +6.47% |

`controls` aggregates Exposure A–D, all local sweeps and Depth, excluding manual WB. `queue` is elapsed before rendering, `plan` CPU planning, `fences` intermediate tile fences, `blit` the final completion wait, `render` total CPU-observed elapsed and `backlog` the largest requested-minus-completed serial span, **not** the number of frames in flight. `peakMiB` is a process sample. The live score requires both ≥30 useful changes/s and p95 ≤33 ms. Misses remain in the input count. Latencies describe observed matches. `gap` is the maximum silence including the drag boundaries. `reverse` runs from the direction change to the first response in that direction. `last` is last-input-to-normal for controls; `release` starts at pointer-up. WB `firstAfterRelease` uses visible final minus pointer-up; `normal` is the canonical result. For Exposure D, each rate/percentile is the median of two trusted 48-input sweeps and the gap the worse of the two.

</details>

<details>
<summary>Browsing</summary>

| Case                | Metric      |                  Before 1 / 2 / 3 |                   After 1 / 2 / 3 |    Before |     After |          Δ |      Δ % |
| ------------------- | ----------- | --------------------------------: | --------------------------------: | --------: | --------: | ---------: | -------: |
| idle-work           | coverage    |                         0 / 0 / 0 |                         6 / 6 / 6 |         0 |         6 |         +6 |        — |
| idle-work           | written     |                         0 / 0 / 0 | 116999040 / 116999040 / 116999040 |         0 | 116999040 | +116999040 |        — |
| idle-work           | files       |                         0 / 0 / 0 |                         6 / 6 / 6 |         0 |         6 |         +6 |        — |
| idle-work           | starts      |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| idle-work           | reads       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| idle-work           | bytes       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| idle-work           | speculative |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| six-first           | count       |                         6 / 6 / 6 |                         6 / 6 / 6 |         6 |         6 |          0 |       0% |
| six-first           | median      |           756.05 / 749.55 / 742.7 |          727.75 / 723.35 / 708.35 |    749.55 |    723.35 |      -26.2 |    -3.5% |
| six-first           | p95         |             784.1 / 790.4 / 794.4 |             776.3 / 753.9 / 763.3 |     790.4 |     763.3 |      -27.1 |   -3.43% |
| six-first           | under100    |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| six-first           | blank       |                   525 / 524 / 524 |                   512 / 503 / 496 |       524 |       503 |        -21 |   -4.01% |
| six-first           | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| six-return          | count       |                         6 / 6 / 6 |                         6 / 6 / 6 |         6 |         6 |          0 |       0% |
| six-return          | median      |              60.4 / 68.35 / 60.15 |                67 / 68.15 / 68.25 |      60.4 |     68.15 |      +7.75 |  +12.83% |
| six-return          | p95         |                  65.6 / 69 / 68.1 |                67.9 / 68.8 / 68.5 |      68.1 |      68.5 |       +0.4 |   +0.59% |
| six-return          | under100    |                         6 / 6 / 6 |                         6 / 6 / 6 |         6 |         6 |          0 |       0% |
| six-return          | blank       |                      35 / 38 / 32 |                      35 / 36 / 37 |        35 |        36 |         +1 |   +2.86% |
| six-return          | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| six-restart         | count       |                         6 / 6 / 6 |                         6 / 6 / 6 |         6 |         6 |          0 |       0% |
| six-restart         | median      |              68.2 / 68.05 / 62.95 |                66.5 / 67.6 / 68.2 |     68.05 |      67.6 |      -0.45 |   -0.66% |
| six-restart         | p95         |                  76 / 68.4 / 69.6 |                68.6 / 68.3 / 69.7 |      69.6 |      68.6 |         -1 |   -1.44% |
| six-restart         | under100    |                         6 / 6 / 6 |                         6 / 6 / 6 |         6 |         6 |          0 |       0% |
| six-restart         | blank       |                      37 / 37 / 36 |                      36 / 36 / 37 |        37 |        36 |         -1 |    -2.7% |
| six-restart         | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-100      | n           |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-cold-100      | hits        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-100      | miss        |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-cold-100      | under100    |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-100      | blank       |             397.5 / 397.8 / 397.7 |                 397.7 / 400 / 400 |     397.7 |       400 |       +2.3 |   +0.58% |
| rapid-cold-100      | held        |                   2.5 / 2.2 / 2.3 |                       2.3 / 0 / 0 |       2.3 |         0 |       -2.3 |    -100% |
| rapid-cold-100      | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-100      | correct     |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-200      | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-cold-200      | hits        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-200      | miss        |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-cold-200      | under100    |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-200      | blank       |                   600 / 600 / 600 |                   600 / 600 / 600 |       600 |       600 |          0 |       0% |
| rapid-cold-200      | held        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-200      | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-200      | correct     |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-300      | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-cold-300      | hits        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-300      | miss        |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-cold-300      | under100    |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-300      | blank       |                   900 / 900 / 900 |                   900 / 900 / 900 |       900 |       900 |          0 |       0% |
| rapid-cold-300      | held        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-300      | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold-300      | correct     |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold          | hits        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold          | miss        |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-cold          | under100    |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold          | blank       |          1897.5 / 1897.8 / 1897.7 |              1897.7 / 1900 / 1900 |    1897.7 |      1900 |       +2.3 |   +0.12% |
| rapid-cold          | held        |                   2.5 / 2.2 / 2.3 |                       2.3 / 0 / 0 |       2.3 |         0 |       -2.3 |    -100% |
| rapid-cold          | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold          | correct     |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold          | starts      |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-cold          | reads       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold          | bytes       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold          | speculative |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-cold          | native      |            6536.4 / 6444 / 6327.2 |          8131.1 / 5633.2 / 5160.6 |      6444 |    5633.2 |     -810.8 |  -12.58% |
| rapid-preseeded-100 | n           |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-preseeded-100 | hits        |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-preseeded-100 | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-preseeded-100 | first       |               49.2 / 51.85 / 49.4 |                48.65 / 51 / 51.85 |      49.4 |        51 |       +1.6 |   +3.24% |
| rapid-preseeded-100 | p95         |                51.7 / 52.8 / 52.5 |                  52.2 / 52 / 52.1 |      52.5 |      52.1 |       -0.4 |   -0.76% |
| rapid-preseeded-100 | under100    |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-preseeded-100 | blank       |             111.3 / 125.2 / 125.7 |             119.3 / 114.9 / 124.3 |     125.2 |     119.3 |       -5.9 |   -4.71% |
| rapid-preseeded-100 | held        |                       2.1 / 0 / 0 |                     2.3 / 7.4 / 0 |         0 |       2.3 |       +2.3 |        — |
| rapid-preseeded-100 | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-preseeded-100 | correct     |             286.6 / 274.8 / 274.3 |             278.4 / 277.7 / 275.7 |     274.8 |     277.7 |       +2.9 |   +1.06% |
| rapid-preseeded-200 | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-preseeded-200 | hits        |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-preseeded-200 | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-preseeded-200 | first       |                  52 / 52.2 / 52.2 |                  52.1 / 51.6 / 51 |      52.2 |      51.6 |       -0.6 |   -1.15% |
| rapid-preseeded-200 | p95         |                  52 / 52.3 / 52.3 |                53.1 / 51.9 / 51.7 |      52.3 |      51.9 |       -0.4 |   -0.76% |
| rapid-preseeded-200 | under100    |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-preseeded-200 | blank       |              107.8 / 91.4 / 106.1 |             106.3 / 105.7 / 108.9 |     106.1 |     106.3 |       +0.2 |   +0.19% |
| rapid-preseeded-200 | held        |                       0 / 5.1 / 0 |                     2.8 / 2.7 / 0 |         0 |       2.7 |       +2.7 |        — |
| rapid-preseeded-200 | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-preseeded-200 | correct     |             492.2 / 503.5 / 493.9 |             490.9 / 491.6 / 491.1 |     493.9 |     491.1 |       -2.8 |   -0.57% |
| rapid-preseeded-300 | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-preseeded-300 | hits        |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-preseeded-300 | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-preseeded-300 | first       |                53.1 / 44.6 / 50.8 |                  52.8 / 52 / 51.7 |      50.8 |        52 |       +1.2 |   +2.36% |
| rapid-preseeded-300 | p95         |                    53.2 / 45 / 53 |                52.9 / 52.8 / 53.7 |        53 |      52.9 |       -0.1 |   -0.19% |
| rapid-preseeded-300 | under100    |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-preseeded-300 | blank       |              104.7 / 97.7 / 103.6 |             108.7 / 104.8 / 104.4 |     103.6 |     104.8 |       +1.2 |   +1.16% |
| rapid-preseeded-300 | held        |                         0 / 0 / 0 |                       0 / 0 / 2.2 |         0 |         0 |          0 |        — |
| rapid-preseeded-300 | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-preseeded-300 | correct     |             795.3 / 802.3 / 796.4 |             791.3 / 795.2 / 793.4 |     796.4 |     793.4 |         -3 |   -0.38% |
| rapid-preseeded     | hits        |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-preseeded     | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-preseeded     | first       |              51.7 / 48.25 / 52.15 |              52.15 / 51.55 / 51.7 |      51.7 |      51.7 |          0 |       0% |
| rapid-preseeded     | p95         |                  53.2 / 52.8 / 53 |                53.1 / 52.8 / 53.7 |        53 |      53.1 |       +0.1 |   +0.19% |
| rapid-preseeded     | under100    |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-preseeded     | blank       |             323.8 / 314.3 / 335.4 |             334.3 / 325.4 / 337.6 |     323.8 |     334.3 |      +10.5 |   +3.24% |
| rapid-preseeded     | held        |                     2.1 / 5.1 / 0 |                  5.1 / 10.1 / 2.2 |       2.1 |       5.1 |         +3 | +142.86% |
| rapid-preseeded     | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-preseeded     | correct     |          1574.1 / 1580.6 / 1564.6 |          1560.6 / 1564.5 / 1560.2 |    1574.1 |    1560.6 |      -13.5 |   -0.86% |
| rapid-preseeded     | starts      |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-preseeded     | reads       |                         9 / 9 / 9 |                         9 / 9 / 9 |         9 |         9 |          0 |       0% |
| rapid-preseeded     | bytes       | 175443264 / 175443264 / 175443264 | 175443264 / 175443264 / 175443264 | 175443264 | 175443264 |          0 |       0% |
| rapid-preseeded     | speculative |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-preseeded     | native      |             875.1 / 864.3 / 873.6 |             727.3 / 708.9 / 738.5 |     873.6 |     727.3 |     -146.3 |  -16.75% |
| rapid-warm-100      | n           |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-warm-100      | hits        |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-warm-100      | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-warm-100      | first       |               49.05 / 51.3 / 51.2 |               51.7 / 54.65 / 50.6 |      51.2 |      51.7 |       +0.5 |   +0.98% |
| rapid-warm-100      | p95         |                52.3 / 51.9 / 52.5 |                  58 / 63.7 / 52.3 |      52.3 |        58 |       +5.7 |   +10.9% |
| rapid-warm-100      | under100    |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-warm-100      | blank       |               114 / 113.9 / 122.2 |             125.2 / 129.9 / 122.8 |       114 |     125.2 |      +11.2 |   +9.82% |
| rapid-warm-100      | held        |                   2.3 / 2.8 / 2.3 |                   5.2 / 5.3 / 2.6 |       2.3 |       5.2 |       +2.9 | +126.09% |
| rapid-warm-100      | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-warm-100      | correct     |             283.7 / 283.3 / 275.5 |             269.6 / 264.8 / 274.6 |     283.3 |     269.6 |      -13.7 |   -4.84% |
| rapid-warm-200      | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-warm-200      | hits        |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-warm-200      | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-warm-200      | first       |                52.4 / 51.2 / 51.8 |                51.1 / 51.5 / 52.8 |      51.8 |      51.5 |       -0.3 |   -0.58% |
| rapid-warm-200      | p95         |                  52.6 / 52.6 / 52 |                  52.4 / 52 / 53.8 |      52.6 |      52.4 |       -0.2 |   -0.38% |
| rapid-warm-200      | under100    |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-warm-200      | blank       |             107.6 / 100.7 / 102.5 |             106.2 / 105.4 / 103.8 |     102.5 |     105.4 |       +2.9 |   +2.83% |
| rapid-warm-200      | held        |                       0 / 2.4 / 0 |                       0 / 0 / 5.5 |         0 |         0 |          0 |        — |
| rapid-warm-200      | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-warm-200      | correct     |             492.4 / 496.9 / 497.5 |             493.8 / 494.6 / 490.7 |     496.9 |     493.8 |       -3.1 |   -0.62% |
| rapid-warm-300      | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-warm-300      | hits        |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-warm-300      | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-warm-300      | first       |                52.9 / 52.2 / 52.8 |                51.5 / 52.2 / 53.1 |      52.8 |      52.2 |       -0.6 |   -1.14% |
| rapid-warm-300      | p95         |                  53 / 53.1 / 52.9 |                52.8 / 52.7 / 53.2 |        53 |      52.8 |       -0.2 |   -0.38% |
| rapid-warm-300      | under100    |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-warm-300      | blank       |               103.4 / 104.9 / 104 |               111.3 / 107.5 / 103 |       104 |     107.5 |       +3.5 |   +3.37% |
| rapid-warm-300      | held        |                     2.2 / 2.1 / 0 |                       0 / 0 / 2.2 |       2.1 |         0 |       -2.1 |    -100% |
| rapid-warm-300      | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-warm-300      | correct     |                 794.4 / 793 / 796 |             788.7 / 792.5 / 794.8 |     794.4 |     792.5 |       -1.9 |   -0.24% |
| rapid-warm          | hits        |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-warm          | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-warm          | first       |              52.35 / 51.55 / 51.9 |              51.3 / 51.75 / 51.75 |      51.9 |     51.75 |      -0.15 |   -0.29% |
| rapid-warm          | p95         |                  53 / 53.1 / 52.9 |                  58 / 63.7 / 53.8 |        53 |        58 |         +5 |   +9.43% |
| rapid-warm          | under100    |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-warm          | blank       |               325 / 319.5 / 328.7 |             342.7 / 342.8 / 329.6 |       325 |     342.7 |      +17.7 |   +5.45% |
| rapid-warm          | held        |                   4.5 / 7.3 / 2.3 |                  5.2 / 5.3 / 10.3 |       4.5 |       5.3 |       +0.8 |  +17.78% |
| rapid-warm          | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-warm          | correct     |            1570.5 / 1573.2 / 1569 |          1552.1 / 1551.9 / 1560.1 |    1570.5 |    1552.1 |      -18.4 |   -1.17% |
| rapid-warm          | starts      |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-warm          | reads       |                         9 / 9 / 9 |                         9 / 9 / 9 |         9 |         9 |          0 |       0% |
| rapid-warm          | bytes       | 175443264 / 175443264 / 175443264 | 175443264 / 175443264 / 175443264 | 175443264 | 175443264 |          0 |       0% |
| rapid-warm          | speculative |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-warm          | native      |               868 / 850.8 / 854.4 |               743 / 713.5 / 722.2 |     854.4 |     722.2 |     -132.2 |  -15.47% |
| rapid-predicted-100 | n           |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-predicted-100 | hits        |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-predicted-100 | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted-100 | first       |                50.2 / 51.4 / 49.3 |                 52 / 51.45 / 51.1 |      50.2 |     51.45 |      +1.25 |   +2.49% |
| rapid-predicted-100 | p95         |                  52.2 / 52.8 / 52 |                55.2 / 61.3 / 51.6 |      52.2 |      55.2 |         +3 |   +5.75% |
| rapid-predicted-100 | under100    |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-predicted-100 | blank       |               121 / 118.6 / 115.1 |             128.7 / 125.1 / 115.4 |     118.6 |     125.1 |       +6.5 |   +5.48% |
| rapid-predicted-100 | held        |                   2.3 / 2.4 / 4.6 |                   5.2 / 5.4 / 4.9 |       2.4 |       5.2 |       +2.8 | +116.67% |
| rapid-predicted-100 | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted-100 | correct     |               276.7 / 279 / 280.3 |             266.1 / 269.5 / 279.7 |       279 |     269.5 |       -9.5 |   -3.41% |
| rapid-predicted-200 | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-predicted-200 | hits        |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-predicted-200 | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted-200 | first       |                53.3 / 52.2 / 52.5 |                52.1 / 52.1 / 52.4 |      52.5 |      52.1 |       -0.4 |   -0.76% |
| rapid-predicted-200 | p95         |                53.8 / 52.6 / 52.9 |                52.6 / 52.5 / 52.5 |      52.9 |      52.5 |       -0.4 |   -0.76% |
| rapid-predicted-200 | under100    |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-predicted-200 | blank       |              107.2 / 96.6 / 104.3 |               108.8 / 105 / 106.9 |     104.3 |     106.9 |       +2.6 |   +2.49% |
| rapid-predicted-200 | held        |                       0 / 0 / 2.5 |                       0 / 2.4 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted-200 | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted-200 | correct     |             492.8 / 503.4 / 493.2 |             491.2 / 492.6 / 493.1 |     493.2 |     492.6 |       -0.6 |   -0.12% |
| rapid-predicted-300 | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-predicted-300 | hits        |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-predicted-300 | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted-300 | first       |                51.6 / 51.8 / 50.9 |                52.8 / 53.3 / 53.2 |      51.6 |      53.2 |       +1.6 |    +3.1% |
| rapid-predicted-300 | p95         |                  53 / 53.3 / 51.3 |                53.3 / 53.3 / 53.4 |        53 |      53.3 |       +0.3 |   +0.57% |
| rapid-predicted-300 | under100    |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-predicted-300 | blank       |               98.8 / 103.8 / 96.2 |             108.7 / 109.2 / 108.8 |      98.8 |     108.8 |        +10 |  +10.12% |
| rapid-predicted-300 | held        |                     2.2 / 0 / 6.4 |                         0 / 0 / 0 |       2.2 |         0 |       -2.2 |    -100% |
| rapid-predicted-300 | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted-300 | correct     |               799 / 796.2 / 797.4 |             791.3 / 790.8 / 791.2 |     797.4 |     791.2 |       -6.2 |   -0.78% |
| rapid-predicted     | hits        |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-predicted     | miss        |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted     | first       |                51.75 / 52 / 50.85 |                  52.4 / 52.7 / 52 |     51.75 |      52.4 |      +0.65 |   +1.26% |
| rapid-predicted     | p95         |                53.8 / 53.3 / 52.9 |                55.2 / 61.3 / 53.4 |      53.3 |      55.2 |       +1.9 |   +3.56% |
| rapid-predicted     | under100    |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-predicted     | blank       |                 327 / 319 / 315.6 |             346.2 / 339.3 / 331.1 |       319 |     339.3 |      +20.3 |   +6.36% |
| rapid-predicted     | held        |                  4.5 / 2.4 / 13.5 |                   5.2 / 7.8 / 4.9 |       4.5 |       5.2 |       +0.7 |  +15.56% |
| rapid-predicted     | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted     | correct     |          1568.5 / 1578.6 / 1570.9 |            1548.6 / 1552.9 / 1564 |    1570.9 |    1552.9 |        -18 |   -1.15% |
| rapid-predicted     | starts      |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-predicted     | reads       |                         9 / 9 / 9 |                         9 / 9 / 9 |         9 |         9 |          0 |       0% |
| rapid-predicted     | bytes       | 175443264 / 175443264 / 175443264 | 175443264 / 175443264 / 175443264 | 175443264 | 175443264 |          0 |       0% |
| rapid-predicted     | speculative |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-predicted     | native      |             875.4 / 857.4 / 851.1 |             731.3 / 714.6 / 735.1 |     857.4 |     731.3 |     -126.1 |  -14.71% |
| rapid-automatic-100 | n           |                         4 / 4 / 4 |                         4 / 4 / 4 |         4 |         4 |          0 |       0% |
| rapid-automatic-100 | hits        |                         0 / 0 / 0 |                         4 / 4 / 4 |         0 |         4 |         +4 |        — |
| rapid-automatic-100 | miss        |                         4 / 4 / 4 |                         0 / 0 / 0 |         4 |         0 |         -4 |    -100% |
| rapid-automatic-100 | first       |                         — / — / — |             52.15 / 51.15 / 55.15 |         — |     52.15 |          — |        — |
| rapid-automatic-100 | p95         |                         — / — / — |                79.9 / 75.2 / 66.8 |         — |      75.2 |          — |        — |
| rapid-automatic-100 | under100    |                         0 / 0 / 0 |                         4 / 4 / 4 |         0 |         4 |         +4 |        — |
| rapid-automatic-100 | blank       |             396.5 / 396.5 / 396.7 |             165.9 / 162.1 / 160.8 |     396.5 |     162.1 |     -234.4 |  -59.12% |
| rapid-automatic-100 | held        |                   3.5 / 3.5 / 3.3 |                   7.3 / 6.9 / 4.7 |       3.5 |       6.9 |       +3.4 |  +97.14% |
| rapid-automatic-100 | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-automatic-100 | correct     |                         0 / 0 / 0 |               226.8 / 231 / 234.5 |         0 |       231 |       +231 |        — |
| rapid-automatic-200 | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-automatic-200 | hits        |                         0 / 0 / 0 |                         3 / 3 / 3 |         0 |         3 |         +3 |        — |
| rapid-automatic-200 | miss        |                         3 / 3 / 3 |                         0 / 0 / 0 |         3 |         0 |         -3 |    -100% |
| rapid-automatic-200 | first       |                         — / — / — |                51.7 / 52.2 / 57.5 |         — |      52.2 |          — |        — |
| rapid-automatic-200 | p95         |                         — / — / — |                60.7 / 67.2 / 59.9 |         — |      60.7 |          — |        — |
| rapid-automatic-200 | under100    |                         0 / 0 / 0 |                         3 / 3 / 3 |         0 |         3 |         +3 |        — |
| rapid-automatic-200 | blank       |                   600 / 600 / 600 |             119.8 / 123.4 / 117.7 |       600 |     119.8 |     -480.2 |  -80.03% |
| rapid-automatic-200 | held        |                         0 / 0 / 0 |                     2.6 / 0 / 3.2 |         0 |       2.6 |       +2.6 |        — |
| rapid-automatic-200 | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-automatic-200 | correct     |                         0 / 0 / 0 |             477.6 / 476.6 / 479.1 |         0 |     477.6 |     +477.6 |        — |
| rapid-automatic-300 | n           |                         3 / 3 / 3 |                         3 / 3 / 3 |         3 |         3 |          0 |       0% |
| rapid-automatic-300 | hits        |                         0 / 0 / 0 |                         3 / 3 / 3 |         0 |         3 |         +3 |        — |
| rapid-automatic-300 | miss        |                         3 / 3 / 3 |                         0 / 0 / 0 |         3 |         0 |         -3 |    -100% |
| rapid-automatic-300 | first       |                         — / — / — |                  51.8 / 50.2 / 53 |         — |      51.8 |          — |        — |
| rapid-automatic-300 | p95         |                         — / — / — |                  52 / 52.2 / 59.5 |         — |      52.2 |          — |        — |
| rapid-automatic-300 | under100    |                         0 / 0 / 0 |                         3 / 3 / 3 |         0 |         3 |         +3 |        — |
| rapid-automatic-300 | blank       |                   900 / 900 / 900 |             106.8 / 103.3 / 119.8 |       900 |     106.8 |     -793.2 |  -88.13% |
| rapid-automatic-300 | held        |                         0 / 0 / 0 |                     2.3 / 4.9 / 0 |         0 |       2.3 |       +2.3 |        — |
| rapid-automatic-300 | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-automatic-300 | correct     |                         0 / 0 / 0 |             790.9 / 791.8 / 780.2 |         0 |     790.9 |     +790.9 |        — |
| rapid-automatic     | hits        |                         0 / 0 / 0 |                      10 / 10 / 10 |         0 |        10 |        +10 |        — |
| rapid-automatic     | miss        |                      10 / 10 / 10 |                         0 / 0 / 0 |        10 |         0 |        -10 |    -100% |
| rapid-automatic     | first       |                         — / — / — |              51.9 / 51.15 / 55.25 |         — |      51.9 |          — |        — |
| rapid-automatic     | p95         |                         — / — / — |                79.9 / 75.2 / 66.8 |         — |      75.2 |          — |        — |
| rapid-automatic     | under100    |                         0 / 0 / 0 |                      10 / 10 / 10 |         0 |        10 |        +10 |        — |
| rapid-automatic     | blank       |          1896.5 / 1896.5 / 1896.7 |             392.5 / 388.8 / 398.3 |    1896.5 |     392.5 |      -1504 |   -79.3% |
| rapid-automatic     | held        |                   3.5 / 3.5 / 3.3 |                 12.2 / 11.8 / 7.9 |       3.5 |      11.8 |       +8.3 | +237.14% |
| rapid-automatic     | stale       |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-automatic     | correct     |                         0 / 0 / 0 |          1495.3 / 1499.4 / 1493.8 |         0 |    1495.3 |    +1495.3 |        — |
| rapid-automatic     | starts      |                      10 / 10 / 10 |                      10 / 10 / 10 |        10 |        10 |          0 |       0% |
| rapid-automatic     | reads       |                         0 / 0 / 0 |                      10 / 10 / 10 |         0 |        10 |        +10 |        — |
| rapid-automatic     | bytes       |                         0 / 0 / 0 | 194936960 / 194936960 / 194936960 |         0 | 194936960 | +194936960 |        — |
| rapid-automatic     | speculative |                         0 / 0 / 0 |                         0 / 0 / 0 |         0 |         0 |          0 |        — |
| rapid-automatic     | native      |              6663 / 6186 / 6346.6 |            4498 / 4180.4 / 4979.9 |    6346.6 |      4498 |    -1848.6 |  -29.13% |

Each rapid mode uses the same ten selections: four at 100, three at 200 and three at 300 ms, 1900 ms total. `first` and `p95` condition on hits. Rapid dwell columns sum ms; the longer six-photo tests count hidden or stale frames instead. `written` is final Fit files including bins, `bytes` the returned pixel payload, not physical storage traffic or IPC copies. The idle counter covers foreground API calls, not internal saved-Fit worker jobs. `native` is for the last selected RAW only. The predicted case is the existing predictor, not the rejected 65 ms trial.

</details>

<details>
<summary>Revisions and retargeting</summary>

| Case                | Metric    |               Before 1 / 2 / 3 |                After 1 / 2 / 3 |   Before |    After |       Δ |     Δ % |
| ------------------- | --------- | -----------------------------: | -----------------------------: | -------: | -------: | ------: | ------: |
| depth-saves         | warm      |          631.6 / 642.4 / 637.9 |            652.7 / 656.7 / 653 |    637.9 |      653 |   +15.1 |  +2.37% |
| depth-saves         | fresh     |            598 / 589.3 / 587.5 |          605.8 / 595.9 / 605.6 |    589.3 |    605.6 |   +16.3 |  +2.77% |
| depth-saves         | wins      |                      1 / 0 / 1 |                      0 / 0 / 0 |        1 |        0 |      -1 |   -100% |
| depth-saves         | equal     |                      3 / 3 / 3 |                      3 / 3 / 3 |        3 |        3 |       0 |      0% |
| depth-saves         | save      |                4.7 / 5.5 / 4.5 |                4.7 / 5.4 / 5.3 |      4.7 |      5.3 |    +0.6 | +12.77% |
| consecutive         | blank     |                      0 / 0 / 0 |                      0 / 0 / 0 |        0 |        0 |       0 |       — |
| consecutive         | stale     |                      0 / 0 / 0 |                      0 / 0 / 0 |        0 |        0 |       0 |       — |
| consecutive         | p95       |             16.3 / 16.9 / 16.2 |               24 / 16.7 / 16.6 |     16.3 |     16.7 |    +0.4 |  +2.45% |
| consecutive         | responses |                      2 / 2 / 2 |                      2 / 2 / 2 |        2 |        2 |       0 |      0% |
| consecutive         | restored  |                      1 / 1 / 1 |                      1 / 1 / 1 |        1 |        1 |       0 |      0% |
| consecutive         | sources   |                      1 / 1 / 1 |                      1 / 1 / 1 |        1 |        1 |       0 |      0% |
| mcp-chain           | calls     |                   22 / 22 / 22 |                   22 / 22 / 22 |       22 |       22 |       0 |      0% |
| mcp-chain           | paints    |                      2 / 2 / 2 |                      2 / 2 / 2 |        2 |        2 |       0 |      0% |
| mcp-chain           | tool      |          11.57 / 10.69 / 11.25 |          10.61 / 10.45 / 11.39 |    11.25 |    10.61 |   -0.64 |  -5.69% |
| mcp-chain           | last      |       2479.5 / 2323.3 / 2283.7 |       2039.7 / 2030.7 / 2329.2 |   2323.3 |   2039.7 |  -283.6 | -12.21% |
| mcp-chain           | fromStart | 12902.92 / 12377.35 / 12378.88 | 12439.25 / 12431.42 / 12377.93 | 12378.88 | 12431.42 |  +52.54 |  +0.42% |
| mcp-chain           | manual    |       2172.9 / 2187.8 / 2007.5 |         1948.2 / 1869 / 2177.3 |   2172.9 |   1948.2 |  -224.7 | -10.34% |
| fit-transition      | ms        |              229.1 / 243 / 224 |          211.3 / 174.2 / 176.9 |    229.1 |    176.9 |   -52.2 | -22.78% |
| fit-transition      | blank     |            206.2 / 221.2 / 201 |          190.8 / 152.2 / 155.3 |    206.2 |    155.3 |   -50.9 | -24.68% |
| fit-transition      | stale     |                      0 / 0 / 0 |                      0 / 0 / 0 |        0 |        0 |       0 |       — |
| eye-interactive-fit | n         |                      4 / 4 / 4 |                      4 / 4 / 4 |        4 |        4 |       0 |      0% |
| eye-interactive-fit | visible   |         229.65 / 222.8 / 230.9 |         219.75 / 228.6 / 214.3 |   229.65 |   219.75 |    -9.9 |  -4.31% |
| eye-interactive-fit | p95       |          247.1 / 304.6 / 264.2 |          277.2 / 260.7 / 253.6 |    264.2 |    260.7 |    -3.5 |  -1.32% |
| eye-interactive-fit | native    |     2798.9 / 2784.05 / 2837.65 |     2852.9 / 2688.95 / 2644.05 |   2798.9 |  2688.95 | -109.95 |  -3.93% |
| eye-gpu             | n         |                      4 / 4 / 4 |                      4 / 4 / 4 |        4 |        4 |       0 |      0% |
| eye-gpu             | visible   |             24.7 / 24.6 / 23.9 |           25.55 / 23.75 / 28.7 |     24.6 |    25.55 |   +0.95 |  +3.86% |
| eye-gpu             | p95       |             82.2 / 55.1 / 54.6 |             67.5 / 77.4 / 51.6 |     55.1 |     67.5 |   +12.4 |  +22.5% |
| eye-gpu             | native    |       1360.4 / 1336.4 / 1350.4 |         1236.1 / 1163 / 1162.3 |   1350.4 |     1163 |  -187.4 | -13.88% |
| eye-fit-cache       | n         |                      2 / 2 / 2 |                      2 / 2 / 2 |        2 |        2 |       0 |      0% |
| eye-fit-cache       | visible   |          75.05 / 66.15 / 72.45 |           72.65 / 66.65 / 83.3 |    72.45 |    72.65 |    +0.2 |  +0.28% |
| eye-fit-cache       | p95       |             77.6 / 70.8 / 72.7 |             75.8 / 75.5 / 98.2 |     72.7 |     75.8 |    +3.1 |  +4.26% |

`mcp-chain` uses the real local MCP transport, not a hosted model. `last` is final revision call to matching normal paint, `fromStart` the chain to final native including its ten-second driver, `manual` the following manual edit. `consecutive` holds both late dependencies. `fit-transition` changes the profile while native is held; blank measures the replacement interval and never counts a wrong-profile paint as a success.

</details>

<details>
<summary>Reference HDR</summary>

| Case                    | Metric     |     Before 1 / 2 / 3 |       After 1 / 2 / 3 | Before | After |     Δ |     Δ % |
| ----------------------- | ---------- | -------------------: | --------------------: | -----: | ----: | ----: | ------: |
| continuous              | n          |         16 / 16 / 16 |          16 / 16 / 16 |     16 |    16 |     0 |      0% |
| continuous              | passed     |            0 / 0 / 0 |             0 / 0 / 0 |      0 |     0 |     0 |       — |
| continuous              | images     |      157 / 166 / 169 |       194 / 196 / 197 |    166 |   196 |   +30 | +18.07% |
| continuous              | curves     |      157 / 159 / 166 |       192 / 192 / 197 |    159 |   192 |   +33 | +20.75% |
| continuous              | p95        | 81.25 / 72.65 / 72.4 | 58.95 / 62.25 / 60.75 |  72.65 | 60.75 | -11.9 | -16.38% |
| continuous              | curve95    |  84.6 / 73.45 / 72.4 |  58.95 / 58.1 / 60.75 |  73.45 | 58.95 | -14.5 | -19.74% |
| continuous              | refine     |   17.15 / 16.65 / 17 |  17.3 / 17.25 / 16.95 |     17 | 17.25 | +0.25 |  +1.47% |
| continuous              | drain      |  46.85 / 45.1 / 44.8 |    38.1 / 37.7 / 36.8 |   45.1 |  37.7 |  -7.4 | -16.41% |
| paced                   | n          |         16 / 16 / 16 |          16 / 16 / 16 |     16 |    16 |     0 |      0% |
| paced                   | passed     |            0 / 0 / 0 |             0 / 0 / 0 |      0 |     0 |     0 |       — |
| paced                   | images     |      640 / 640 / 640 |       640 / 640 / 640 |    640 |   640 |     0 |      0% |
| paced                   | curves     |      640 / 640 / 640 |       640 / 640 / 640 |    640 |   640 |     0 |      0% |
| paced                   | p95        |  42.7 / 42.9 / 42.95 | 38.85 / 39.05 / 38.95 |   42.9 | 38.95 | -3.95 |  -9.21% |
| paced                   | curve95    |  42.7 / 42.9 / 42.95 | 38.85 / 39.05 / 38.95 |   42.9 | 38.95 | -3.95 |  -9.21% |
| paced                   | refine     |  17.25 / 17.9 / 16.7 |     17.85 / 17 / 17.6 |  17.25 |  17.6 | +0.35 |  +2.03% |
| continuous-fit-Exposure | passed     |            0 / 0 / 0 |             0 / 0 / 0 |      0 |     0 |     0 |       — |
| continuous-fit-Exposure | images     |            7 / 7 / 7 |          10 / 10 / 11 |      7 |    10 |    +3 | +42.86% |
| continuous-fit-Exposure | curves     |            7 / 7 / 7 |          10 / 10 / 11 |      7 |    10 |    +3 | +42.86% |
| continuous-fit-Exposure | p95        |    99.3 / 89 / 109.3 |    62.2 / 72.5 / 68.7 |   99.3 |  68.7 | -30.6 | -30.82% |
| continuous-fit-Exposure | curve95    |    99.3 / 89 / 109.3 |    62.2 / 81.8 / 68.7 |   99.3 |  68.7 | -30.6 | -30.82% |
| continuous-fit-Exposure | refine     |   15.4 / 16.3 / 16.4 |    16.4 / 17.2 / 10.9 |   16.3 |  16.4 |  +0.1 |  +0.61% |
| continuous-fit-Exposure | drain      |   61.4 / 54.1 / 61.5 |    37.7 / 52.8 / 58.2 |   61.4 |  52.8 |  -8.6 | -14.01% |
| hz60-fit                | inputs     |         60 / 60 / 60 |          60 / 60 / 60 |     60 |    60 |     0 |      0% |
| hz60-fit                | images     |         27 / 26 / 26 |          33 / 33 / 33 |     26 |    33 |    +7 | +26.92% |
| hz60-fit                | curves     |         27 / 26 / 26 |          33 / 33 / 33 |     26 |    33 |    +7 | +26.92% |
| hz60-fit                | lateImages |            1 / 2 / 2 |             1 / 2 / 1 |      2 |     1 |    -1 |    -50% |
| hz60-fit                | lateCurves |            1 / 2 / 2 |             1 / 2 / 1 |      2 |     1 |    -1 |    -50% |
| hz60-fit                | p95        |   62.2 / 65.9 / 68.5 |    52.9 / 57.5 / 60.1 |   65.9 |  57.5 |  -8.4 | -12.75% |
| hz60-fit                | curve95    |   62.2 / 68.9 / 68.5 |    52.9 / 57.5 / 60.1 |   68.5 |  57.5 |   -11 | -16.06% |
| hz60-fit                | drain      |   50.5 / 33.8 / 42.1 |    33.7 / 40.4 / 58.7 |   42.1 |  40.4 |  -1.7 |  -4.04% |
| hz120-fit               | inputs     |         92 / 87 / 86 |        115 / 119 / 94 |     87 |   115 |   +28 | +32.18% |
| hz120-fit               | images     |         26 / 26 / 26 |          32 / 32 / 33 |     26 |    32 |    +6 | +23.08% |
| hz120-fit               | curves     |         26 / 26 / 26 |          32 / 32 / 33 |     26 |    32 |    +6 | +23.08% |
| hz120-fit               | lateImages |            2 / 2 / 2 |             3 / 2 / 1 |      2 |     2 |     0 |      0% |
| hz120-fit               | lateCurves |            2 / 2 / 2 |             3 / 2 / 1 |      2 |     2 |     0 |      0% |
| hz120-fit               | p95        |   60.5 / 61.1 / 60.9 |    44.7 / 52.8 / 52.1 |   60.9 |  52.1 |  -8.8 | -14.45% |
| hz120-fit               | curve95    |   60.5 / 61.1 / 60.9 |    44.7 / 52.8 / 52.1 |   60.9 |  52.1 |  -8.8 | -14.45% |
| hz120-fit               | drain      |       42 / 48.4 / 42 |    58.6 / 43.3 / 33.5 |     42 |  43.3 |  +1.3 |   +3.1% |
| hz60-100%               | inputs     |         60 / 60 / 60 |          60 / 60 / 60 |     60 |    60 |     0 |      0% |
| hz60-100%               | images     |         44 / 43 / 44 |          48 / 47 / 48 |     44 |    48 |    +4 |  +9.09% |
| hz60-100%               | curves     |         44 / 43 / 44 |          48 / 46 / 48 |     44 |    48 |    +4 |  +9.09% |
| hz60-100%               | lateImages |            1 / 2 / 2 |             2 / 2 / 1 |      2 |     2 |     0 |      0% |
| hz60-100%               | lateCurves |            1 / 1 / 1 |             2 / 2 / 1 |      1 |     2 |    +1 |   +100% |
| hz60-100%               | p95        |   51.7 / 43.8 / 51.7 |    43.7 / 51.1 / 43.5 |   51.7 |  43.7 |    -8 | -15.47% |
| hz60-100%               | curve95    |   51.7 / 43.8 / 51.7 |    43.7 / 51.1 / 43.5 |   51.7 |  43.7 |    -8 | -15.47% |
| hz60-100%               | drain      |   17.7 / 33.8 / 25.5 |    24.7 / 25.1 / 17.5 |   25.5 |  24.7 |  -0.8 |  -3.14% |
| hz120-100%              | inputs     |       95 / 116 / 115 |          94 / 97 / 94 |    115 |    94 |   -21 | -18.26% |
| hz120-100%              | images     |         42 / 40 / 41 |          47 / 48 / 48 |     41 |    48 |    +7 | +17.07% |
| hz120-100%              | curves     |         42 / 40 / 41 |          47 / 48 / 48 |     41 |    48 |    +7 | +17.07% |
| hz120-100%              | lateImages |            3 / 2 / 2 |             3 / 2 / 2 |      2 |     2 |     0 |      0% |
| hz120-100%              | lateCurves |            3 / 2 / 2 |             3 / 2 / 2 |      2 |     2 |     0 |      0% |
| hz120-100%              | p95        |   43.9 / 51.2 / 44.9 |    43.4 / 43.6 / 43.6 |   44.9 |  43.6 |  -1.3 |   -2.9% |
| hz120-100%              | curve95    |   43.9 / 51.2 / 44.9 |    43.4 / 43.9 / 43.6 |   44.9 |  43.6 |  -1.3 |   -2.9% |
| hz120-100%              | drain      |   41.9 / 33.8 / 41.2 |    35.1 / 33.7 / 33.7 |   41.2 |  33.7 |  -7.5 |  -18.2% |

Each run includes eight controls × two zooms × two modes. Paced requires all 40, continuous ≥30 images and ≥30 curves. Both require p95 ≤33 ms for each stream, refinement ≤500 ms and all original policy, stability and history checks. Counts sum across the 16 cases; latency fields for those rows are medians across the cases. The original continuous window includes pre-release drain. Separate `hz` rows use the fixed one-second Exposure trace; inputs are actually dispatched distinct slots, not the requested rate. Live image and curve counts are independently deduplicated and exclude the late columns.

</details>

<details>
<summary>Full size quality 100 HDR</summary>

| Case                       | Metric                    |            Before 1 / 2 / 3 |             After 1 / 2 / 3 |  Before |   After |       Δ |     Δ % |
| -------------------------- | ------------------------- | --------------------------: | --------------------------: | ------: | ------: | ------: | ------: |
| fresh-workers              | n                         |                10 / 10 / 10 |                10 / 10 / 10 |      10 |      10 |       0 |      0% |
| fresh-workers              | p50                       |  3208.31 / 3079.89 / 3063.1 | 3167.62 / 3007.66 / 3063.07 | 3079.89 | 3063.07 |  -16.82 |  -0.55% |
| fresh-workers              | p95                       | 3340.63 / 3144.01 / 3155.05 | 3604.53 / 3064.05 / 3133.87 | 3155.05 | 3133.87 |  -21.18 |  -0.67% |
| fresh-workers              | first                     | 3340.63 / 3090.63 / 3109.72 |  3604.53 / 3051.9 / 3099.61 | 3109.72 | 3099.61 |  -10.11 |  -0.33% |
| fresh-workers              | first.sourcePreparationMs |    653.91 / 624.88 / 630.72 |     890.33 / 620.52 / 619.9 |  630.72 |  620.52 |   -10.2 |  -1.62% |
| fresh-workers              | first.gpuInitializeMs     |        53.26 / 52.84 / 53.1 |       53.54 / 56.86 / 58.42 |    53.1 |   56.86 |   +3.76 |  +7.08% |
| fresh-workers              | first.renditionMs         |     954.98 / 941.13 / 941.6 |    909.13 / 887.29 / 898.82 |   941.6 |  898.82 |  -42.78 |  -4.54% |
| fresh-workers              | first.hdrEncodeMs         | 1218.55 / 1059.74 / 1047.34 | 1285.83 / 1033.53 / 1038.96 | 1059.74 | 1038.96 |  -20.78 |  -1.96% |
| fresh-workers              | sourcePreparationMs       |    635.82 / 624.75 / 618.03 |    646.47 / 616.59 / 620.85 |  624.75 |  620.85 |    -3.9 |  -0.62% |
| fresh-workers              | gpuInitializeMs           |          52 / 52.54 / 52.33 |       52.76 / 52.48 / 53.15 |   52.33 |   52.76 |   +0.43 |  +0.82% |
| fresh-workers              | renditionMs               |    957.67 / 951.89 / 962.96 |    907.06 / 903.55 / 898.12 |  957.67 |  903.55 |  -54.12 |  -5.65% |
| fresh-workers              | gpuTilesMs                |     718.7 / 719.41 / 709.93 |     711.9 / 702.49 / 699.02 |   718.7 |  702.49 |  -16.21 |  -2.26% |
| fresh-workers              | gpuPackingMs              |     170.6 / 167.79 / 188.36 |      119.88 / 138.6 / 134.3 |   170.6 |   134.3 |   -36.3 | -21.28% |
| fresh-workers              | hdrEncodeMs               | 1110.23 / 1028.96 / 1034.87 | 1116.13 / 1015.98 / 1026.16 | 1034.87 | 1026.16 |   -8.71 |  -0.84% |
| fresh-workers              | sdrEncodeMs               |    422.65 / 420.21 / 420.99 |    422.67 / 421.22 / 420.55 |  420.99 |  421.22 |   +0.23 |  +0.05% |
| fresh-workers              | publicationMs             |    126.28 / 122.86 / 110.45 |     117.38 / 143.8 / 176.44 |  122.86 |   143.8 |  +20.94 | +17.04% |
| fresh-workers              | gpuMiB                    |    387.87 / 387.87 / 387.87 |    387.87 / 387.87 / 387.87 |  387.87 |  387.87 |       0 |      0% |
| fresh-workers              | rssMiB                    |    986.19 / 986.22 / 986.22 |      986.2 / 986.2 / 986.22 |  986.22 |   986.2 |   -0.02 |      0% |
| subsequent                 | n                         |                10 / 10 / 10 |                10 / 10 / 10 |      10 |      10 |       0 |      0% |
| subsequent                 | p50                       | 3131.92 / 3058.58 / 3111.44 | 3125.47 / 2998.15 / 3049.28 | 3111.44 | 3049.28 |  -62.16 |     -2% |
| subsequent                 | p95                       | 3418.02 / 3071.22 / 3415.33 | 3229.78 / 3017.85 / 3055.06 | 3415.33 | 3055.06 | -360.27 | -10.55% |
| subsequent                 | first                     | 3120.04 / 3057.14 / 3065.82 | 3122.76 / 3009.44 / 3024.38 | 3065.82 | 3024.38 |  -41.44 |  -1.35% |
| subsequent                 | first.sourcePreparationMs |     627.37 / 618.6 / 617.82 |    639.71 / 615.53 / 622.13 |   618.6 |  622.13 |   +3.53 |  +0.57% |
| subsequent                 | first.gpuInitializeMs     |       51.93 / 52.41 / 51.66 |       52.02 / 52.12 / 52.14 |   51.93 |   52.12 |   +0.19 |  +0.37% |
| subsequent                 | first.renditionMs         |     951.53 / 954.4 / 974.44 |    885.87 / 894.06 / 870.45 |   954.4 |  885.87 |  -68.53 |  -7.18% |
| subsequent                 | first.hdrEncodeMs         |  1058.1 / 1021.87 / 1023.12 | 1100.28 / 1017.71 / 1019.31 | 1023.12 | 1019.31 |   -3.81 |  -0.37% |
| subsequent                 | sourcePreparationMs       |    627.66 / 618.27 / 618.87 |    639.83 / 616.71 / 622.29 |  618.87 |  622.29 |   +3.42 |  +0.55% |
| subsequent                 | gpuInitializeMs           |        52.42 / 52.7 / 51.82 |       52.62 / 52.06 / 52.46 |   52.42 |   52.46 |   +0.04 |  +0.08% |
| subsequent                 | renditionMs               |    969.05 / 967.53 / 967.59 |     886.69 / 890.6 / 886.35 |  967.59 |  886.69 |   -80.9 |  -8.36% |
| subsequent                 | gpuTilesMs                |    719.09 / 719.41 / 715.97 |    705.66 / 698.57 / 704.81 |  719.09 |  704.81 |  -14.28 |  -1.99% |
| subsequent                 | gpuPackingMs              |    189.04 / 184.05 / 188.05 |    115.19 / 127.56 / 119.85 |  188.05 |  119.85 |   -68.2 | -36.27% |
| subsequent                 | hdrEncodeMs               | 1063.58 / 1023.88 / 1037.72 |  1100.78 / 1016.3 / 1028.59 | 1037.72 | 1028.59 |   -9.13 |  -0.88% |
| subsequent                 | sdrEncodeMs               |     422.22 / 420.74 / 421.2 |    421.13 / 421.66 / 421.72 |   421.2 |  421.66 |   +0.46 |  +0.11% |
| subsequent                 | publicationMs             |    113.54 / 113.71 / 145.23 |     112.6 / 140.33 / 154.26 |  113.71 |  140.33 |  +26.62 | +23.41% |
| subsequent                 | gpuMiB                    |    387.87 / 387.87 / 387.87 |    387.87 / 387.87 / 387.87 |  387.87 |  387.87 |       0 |      0% |
| subsequent                 | rssMiB                    |    986.22 / 986.09 / 986.19 |    986.22 / 986.22 / 986.17 |  986.19 |  986.22 |   +0.03 |      0% |
| warm-working-source        | n                         |                10 / 10 / 10 |                10 / 10 / 10 |      10 |      10 |       0 |      0% |
| warm-working-source        | p50                       | 2728.33 / 2687.49 / 2746.78 | 2728.87 / 2682.35 / 2646.15 | 2728.33 | 2682.35 |  -45.98 |  -1.69% |
| warm-working-source        | p95                       | 2871.98 / 2722.72 / 2864.12 | 2810.19 / 2753.48 / 2789.61 | 2864.12 | 2789.61 |  -74.51 |   -2.6% |
| warm-working-source        | first                     |    2871.98 / 2696.41 / 2747 |  2720.39 / 2690.81 / 2708.7 |    2747 |  2708.7 |   -38.3 |  -1.39% |
| warm-working-source        | first.sourcePreparationMs |           0.16 / 0.16 / 0.2 |          0.17 / 0.17 / 0.17 |    0.16 |    0.17 |   +0.01 |  +6.25% |
| warm-working-source        | first.gpuInitializeMs     |       55.89 / 53.59 / 54.57 |       54.74 / 53.57 / 52.61 |   54.57 |   53.57 |      -1 |  -1.83% |
| warm-working-source        | first.renditionMs         |    966.73 / 971.91 / 978.78 |    930.76 / 882.87 / 909.79 |  971.91 |  909.79 |  -62.12 |  -6.39% |
| warm-working-source        | first.hdrEncodeMs         | 1151.32 / 1036.01 / 1042.33 | 1091.83 / 1049.71 / 1027.12 | 1042.33 | 1049.71 |   +7.38 |  +0.71% |
| warm-working-source        | sourcePreparationMs       |          0.16 / 0.16 / 0.17 |          0.17 / 0.17 / 0.17 |    0.16 |    0.17 |   +0.01 |  +6.25% |
| warm-working-source        | gpuInitializeMs           |       53.12 / 52.77 / 52.78 |        54.03 / 53.34 / 52.5 |   52.78 |   53.34 |   +0.56 |  +1.06% |
| warm-working-source        | renditionMs               |    962.24 / 971.93 / 970.96 |     907.3 / 906.84 / 903.65 |  970.96 |  906.84 |  -64.12 |   -6.6% |
| warm-working-source        | gpuTilesMs                |    725.34 / 719.54 / 718.87 |    713.54 / 706.13 / 705.63 |  719.54 |  706.13 |  -13.41 |  -1.86% |
| warm-working-source        | gpuPackingMs              |     168.55 / 182.63 / 178.5 |    123.48 / 133.34 / 126.06 |   178.5 |  126.06 |  -52.44 | -29.38% |
| warm-working-source        | hdrEncodeMs               | 1049.55 / 1028.94 / 1031.23 | 1111.95 / 1034.35 / 1030.37 | 1031.23 | 1034.35 |   +3.12 |   +0.3% |
| warm-working-source        | sdrEncodeMs               |    422.44 / 422.68 / 423.41 |    423.26 / 424.17 / 423.38 |  422.68 |  423.38 |    +0.7 |  +0.17% |
| warm-working-source        | publicationMs             |     114.9 / 111.49 / 151.94 |     112.35 / 156.69 / 114.6 |   114.9 |   114.6 |    -0.3 |  -0.26% |
| warm-working-source        | gpuMiB                    |    387.87 / 387.87 / 387.87 |    387.87 / 387.87 / 387.87 |  387.87 |  387.87 |       0 |      0% |
| warm-working-source        | rssMiB                    |    986.22 / 986.09 / 986.22 |     986.2 / 986.06 / 986.17 |  986.22 |  986.17 |   -0.05 |  -0.01% |
| retained-preparation-retry | n                         |                10 / 10 / 10 |                10 / 10 / 10 |      10 |      10 |       0 |      0% |
| retained-preparation-retry | p50                       | 3342.03 / 3363.36 / 3495.14 | 3373.66 / 3348.14 / 3325.99 | 3363.36 | 3348.14 |  -15.22 |  -0.45% |
| retained-preparation-retry | p95                       | 3392.58 / 3403.54 / 3709.54 |  3398.07 / 3442.16 / 3376.8 | 3403.54 | 3398.07 |   -5.47 |  -0.16% |
| retained-preparation-retry | first                     |  3392.58 / 3367.3 / 3657.77 |  3354.02 / 3442.16 / 3313.3 | 3392.58 | 3354.02 |  -38.56 |  -1.14% |
| retained-preparation-retry | first.sourcePreparationMs |    259.21 / 258.79 / 257.15 |    258.15 / 259.51 / 267.11 |  258.79 |  259.51 |   +0.72 |  +0.28% |
| retained-preparation-retry | first.gpuInitializeMs     |       52.13 / 52.94 / 55.81 |       53.27 / 52.47 / 52.94 |   52.94 |   52.94 |       0 |      0% |
| retained-preparation-retry | first.renditionMs         |    978.28 / 980.94 / 969.82 |     898.5 / 893.93 / 878.23 |  978.28 |  893.93 |  -84.35 |  -8.62% |
| retained-preparation-retry | first.hdrEncodeMs         | 1055.61 / 1042.98 / 1275.98 | 1069.06 / 1117.08 / 1054.78 | 1055.61 | 1069.06 |  +13.45 |  +1.27% |
| retained-preparation-retry | sourcePreparationMs       |       260.34 / 258.34 / 263 |     260.37 / 257.59 / 261.6 |  260.34 |  260.37 |   +0.03 |  +0.01% |
| retained-preparation-retry | gpuInitializeMs           |        52.31 / 52.4 / 52.43 |       53.05 / 52.97 / 52.45 |    52.4 |   52.97 |   +0.57 |  +1.09% |
| retained-preparation-retry | renditionMs               |    972.35 / 970.21 / 952.42 |     893.7 / 885.07 / 907.42 |  970.21 |   893.7 |  -76.51 |  -7.89% |
| retained-preparation-retry | gpuTilesMs                |    717.51 / 718.38 / 718.17 |    703.64 / 704.81 / 706.44 |  718.17 |  704.81 |  -13.36 |  -1.86% |
| retained-preparation-retry | gpuPackingMs              |    189.23 / 188.52 / 168.37 |    123.94 / 115.29 / 132.11 |  188.52 |  123.94 |  -64.58 | -34.26% |
| retained-preparation-retry | hdrEncodeMs               | 1026.81 / 1042.66 / 1102.65 |  1084.07 / 1050.9 / 1048.81 | 1042.66 |  1050.9 |   +8.24 |  +0.79% |
| retained-preparation-retry | sdrEncodeMs               |    422.17 / 420.82 / 424.09 |    420.51 / 420.74 / 421.18 |  422.17 |  420.74 |   -1.43 |  -0.34% |
| retained-preparation-retry | publicationMs             |    108.08 / 105.63 / 152.05 |    111.86 / 155.51 / 114.55 |  108.08 |  114.55 |   +6.47 |  +5.99% |
| retained-preparation-retry | gpuMiB                    |    387.87 / 387.87 / 387.87 |    387.87 / 387.87 / 387.87 |  387.87 |  387.87 |       0 |      0% |
| retained-preparation-retry | rssMiB                    |    986.22 / 986.22 / 986.08 |     986.22 / 986.2 / 986.16 |  986.22 |   986.2 |   -0.02 |      0% |

The fresh and subsequent series use fresh isolated workers. `first.*` is the first file in each new launch. Stage medians include overlapping work; GPU initialization, tiles and packing are inside rendition. `rssMiB` is the recorded encoder peak, not whole-machine resident memory. Files are hashed outside the elapsed interval. Each 10-file p95 is that series’ maximum. A retained-preparation retry is deliberately induced, not a way to replace a slow first file.

Exposure A–C are the bird JPEG, D the Sony luminance-range RAW. The four-root Texture and local/ordered controls and 24 MP controls below are raster, **not** RAW editing evidence.

</details>

<details>
<summary>Raster controls</summary>

| Case                | Metric    |            Before 1 / 2 / 3 |             After 1 / 2 / 3 |  Before |   After |       Δ |     Δ % |
| ------------------- | --------- | --------------------------: | --------------------------: | ------: | ------: | ------: | ------: |
| A                   | inputs    |                96 / 96 / 96 |                96 / 96 / 96 |      96 |      96 |       0 |      0% |
| A                   | paints    |                93 / 80 / 93 |                93 / 79 / 92 |      93 |      92 |      -1 |  -1.08% |
| A                   | unmatched |                  3 / 16 / 3 |                  3 / 17 / 4 |       3 |       4 |      +1 | +33.33% |
| A                   | rate      |        58.25 / 50.25 / 58.5 |         58.6 / 49.3 / 57.55 |   58.25 |   57.55 |    -0.7 |   -1.2% |
| A                   | p50       |        18.35 / 13.6 / 18.75 |         18.7 / 13.9 / 18.45 |   18.35 |   18.45 |    +0.1 |  +0.54% |
| A                   | p95       |        19.9 / 19.35 / 19.55 |         19.5 / 19.4 / 19.55 |   19.55 |    19.5 |   -0.05 |  -0.26% |
| A                   | gap       |          36.1 / 40.6 / 43.9 |          29.9 / 41.9 / 33.1 |    40.6 |    33.1 |    -7.5 | -18.47% |
| A                   | reverse   |        14.3 / 15.05 / 19.05 |        14.05 / 16.2 / 13.95 |   15.05 |   14.05 |      -1 |  -6.64% |
| A                   | preview   |          17.8 / 17.1 / 17.7 |         17.2 / 17.35 / 16.6 |    17.7 |    17.2 |    -0.5 |  -2.82% |
| A                   | release   |      135.9 / 123.7 / 124.35 |       131.75 / 139.45 / 128 |  124.35 |  131.75 |    +7.4 |  +5.95% |
| A                   | peakMiB   |  1241.28 / 1274.5 / 1261.08 | 1245.38 / 1250.42 / 1266.36 | 1261.08 | 1250.42 |  -10.66 |  -0.85% |
| B                   | inputs    |                96 / 96 / 96 |                96 / 96 / 96 |      96 |      96 |       0 |      0% |
| B                   | paints    |                79 / 82 / 89 |                76 / 82 / 87 |      82 |      82 |       0 |      0% |
| B                   | unmatched |                 17 / 14 / 7 |                 20 / 14 / 9 |      14 |      14 |       0 |      0% |
| B                   | rate      |         49.45 / 51.4 / 55.9 |         47.7 / 51.5 / 54.55 |    51.4 |    51.5 |    +0.1 |  +0.19% |
| B                   | p50       |        19.15 / 19.05 / 18.9 |            19.1 / 19.2 / 19 |   19.05 |    19.1 |   +0.05 |  +0.26% |
| B                   | p95       |        23.85 / 21.05 / 20.2 |        24.4 / 20.35 / 20.25 |   21.05 |   20.35 |    -0.7 |  -3.33% |
| B                   | gap       |          92.8 / 67.4 / 60.2 |            95.5 / 75.2 / 92 |    67.4 |      92 |   +24.6 |  +36.5% |
| B                   | reverse   |        17.75 / 19.8 / 18.75 |         19.1 / 36.45 / 18.6 |   18.75 |    19.1 |   +0.35 |  +1.87% |
| B                   | preview   |         17.9 / 21.35 / 18.7 |        21.5 / 20.75 / 21.85 |    18.7 |    21.5 |    +2.8 | +14.97% |
| B                   | release   |    223.25 / 235.55 / 226.85 |    217.85 / 235.65 / 226.25 |  226.85 |  226.25 |    -0.6 |  -0.26% |
| B                   | peakMiB   |    1400 / 1347.83 / 1382.95 | 1400.77 / 1362.33 / 1434.58 | 1382.95 | 1400.77 |  +17.82 |  +1.29% |
| C                   | inputs    |                96 / 96 / 96 |                96 / 96 / 96 |      96 |      96 |       0 |      0% |
| C                   | paints    |                86 / 90 / 89 |                88 / 88 / 84 |      89 |      88 |      -1 |  -1.12% |
| C                   | unmatched |                  10 / 6 / 7 |                  8 / 8 / 12 |       7 |       8 |      +1 | +14.29% |
| C                   | rate      |             54 / 56.65 / 56 |         55.25 / 55.2 / 52.7 |      56 |    55.2 |    -0.8 |  -1.43% |
| C                   | p50       |         24.2 / 24.25 / 24.4 |         24.2 / 24.3 / 24.35 |   24.25 |    24.3 |   +0.05 |  +0.21% |
| C                   | p95       |         25.65 / 25.5 / 26.9 |        25.25 / 26.05 / 28.5 |   25.65 |   26.05 |    +0.4 |  +1.56% |
| C                   | gap       |          50.1 / 41.8 / 43.5 |          44.5 / 50.3 / 54.6 |    43.5 |    50.3 |    +6.8 | +15.63% |
| C                   | reverse   |         21.9 / 24.6 / 25.75 |         24.4 / 23.65 / 25.4 |    24.6 |    24.4 |    -0.2 |  -0.81% |
| C                   | preview   |        26.1 / 24.65 / 24.85 |          28.7 / 23.2 / 25.6 |   24.85 |    25.6 |   +0.75 |  +3.02% |
| C                   | release   |     1473.25 / 1432 / 1454.9 |  1411.6 / 1416.65 / 1424.75 |  1454.9 | 1416.65 |  -38.25 |  -2.63% |
| C                   | peakMiB   | 2116.09 / 2058.73 / 2023.63 | 2016.27 / 2046.08 / 2085.89 | 2058.73 | 2046.08 |  -12.65 |  -0.61% |
| active1Exposure     | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| active1Exposure     | paints    |                21 / 22 / 22 |                19 / 20 / 21 |      22 |      20 |      -2 |  -9.09% |
| active1Exposure     | unmatched |                   3 / 2 / 2 |                   5 / 4 / 3 |       2 |       4 |      +2 |   +100% |
| active1Exposure     | rate      |        52.5 / 55.78 / 55.82 |       48.46 / 50.96 / 52.71 |   55.78 |   50.96 |   -4.82 |  -8.64% |
| active1Exposure     | p50       |          19.5 / 19.2 / 19.3 |          19.1 / 20.6 / 19.1 |    19.3 |    19.1 |    -0.2 |  -1.04% |
| active1Exposure     | p95       |          25.5 / 25.1 / 25.7 |          26.3 / 26.5 / 19.7 |    25.5 |    26.3 |    +0.8 |  +3.14% |
| active1Exposure     | gap       |          32.2 / 27.3 / 27.3 |          30.9 / 33.4 / 34.1 |    27.3 |    33.4 |    +6.1 | +22.34% |
| active1Exposure     | reverse   |          19.6 / 19.2 / 19.3 |          18.6 / 18.4 / 18.8 |    19.3 |    18.6 |    -0.7 |  -3.63% |
| active1Exposure     | preview   |          75.4 / 75.4 / 74.3 |          65.3 / 67.2 / 75.5 |    75.4 |    67.2 |    -8.2 | -10.88% |
| active1Exposure     | release   |       226.9 / 204.4 / 212.2 |         212.8 / 188.5 / 194 |   212.2 |     194 |   -18.2 |  -8.58% |
| active1Exposure     | peakMiB   | 1376.89 / 1366.98 / 1358.59 |  1384.3 / 1352.23 / 1385.94 | 1366.98 |  1384.3 |  +17.32 |  +1.27% |
| active1Saturation   | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| active1Saturation   | paints    |                21 / 22 / 22 |                23 / 23 / 22 |      22 |      23 |      +1 |  +4.55% |
| active1Saturation   | unmatched |                   3 / 2 / 2 |                   1 / 1 / 2 |       2 |       1 |      -1 |    -50% |
| active1Saturation   | rate      |       52.92 / 55.19 / 55.81 |       57.72 / 57.85 / 55.11 |   55.19 |   57.72 |   +2.53 |  +4.58% |
| active1Saturation   | p50       |          19.4 / 19.1 / 19.3 |          19.1 / 19.3 / 19.6 |    19.3 |    19.3 |       0 |      0% |
| active1Saturation   | p95       |            25.6 / 28 / 26.2 |          19.9 / 25.8 / 25.5 |    26.2 |    25.5 |    -0.7 |  -2.67% |
| active1Saturation   | gap       |            28.5 / 29.2 / 27 |          27.9 / 27.2 / 27.4 |    28.5 |    27.4 |    -1.1 |  -3.86% |
| active1Saturation   | reverse   |          18.8 / 17.2 / 19.1 |          19.2 / 19.3 / 19.3 |    18.8 |    19.3 |    +0.5 |  +2.66% |
| active1Saturation   | preview   |          75.9 / 76.7 / 75.3 |            65.9 / 72 / 73.8 |    75.9 |      72 |    -3.9 |  -5.14% |
| active1Saturation   | release   |       202.6 / 195.1 / 195.8 |       202.2 / 211.9 / 200.6 |   195.8 |   202.2 |    +6.4 |  +3.27% |
| active1Saturation   | peakMiB   |  1387.64 / 1401.44 / 1371.7 | 1395.08 / 1380.16 / 1398.16 | 1387.64 | 1395.08 |   +7.44 |  +0.54% |
| active4Exposure     | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| active4Exposure     | paints    |                21 / 22 / 22 |                23 / 21 / 20 |      22 |      21 |      -1 |  -4.55% |
| active4Exposure     | unmatched |                   3 / 2 / 2 |                   1 / 3 / 4 |       2 |       3 |      +1 |    +50% |
| active4Exposure     | rate      |       53.34 / 55.65 / 55.65 |       57.77 / 52.72 / 50.18 |   55.65 |   52.72 |   -2.93 |  -5.27% |
| active4Exposure     | p50       |          19.9 / 24.6 / 25.3 |          25.4 / 19.3 / 24.3 |    24.6 |    24.3 |    -0.3 |  -1.22% |
| active4Exposure     | p95       |          25.7 / 25.6 / 26.6 |          26.4 / 26.8 / 26.2 |    25.7 |    26.4 |    +0.7 |  +2.72% |
| active4Exposure     | gap       |            28 / 28.1 / 26.2 |          26.2 / 33.4 / 32.7 |      28 |    32.7 |    +4.7 | +16.79% |
| active4Exposure     | reverse   |          21.2 / 24.2 / 25.4 |            25.5 / 19.2 / 37 |    24.2 |    25.5 |    +1.3 |  +5.37% |
| active4Exposure     | preview   |          75.7 / 75.1 / 65.7 |            90.6 / 74 / 74.5 |    75.1 |    74.5 |    -0.6 |   -0.8% |
| active4Exposure     | release   |         203.4 / 202 / 205.7 |       217.2 / 202.2 / 212.7 |   203.4 |   212.7 |    +9.3 |  +4.57% |
| active4Exposure     | peakMiB   | 1482.61 / 1452.25 / 1473.36 | 1444.05 / 1474.94 / 1428.83 | 1473.36 | 1444.05 |  -29.31 |  -1.99% |
| active4Saturation   | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| active4Saturation   | paints    |                21 / 22 / 22 |                23 / 20 / 20 |      22 |      20 |      -2 |  -9.09% |
| active4Saturation   | unmatched |                   3 / 2 / 2 |                   1 / 4 / 4 |       2 |       4 |      +2 |   +100% |
| active4Saturation   | rate      |       52.79 / 55.21 / 55.22 |       57.72 / 50.34 / 50.19 |   55.21 |   50.34 |   -4.87 |  -8.82% |
| active4Saturation   | p50       |          19.2 / 25.4 / 25.3 |            19 / 24.8 / 25.2 |    25.3 |    24.8 |    -0.5 |  -1.98% |
| active4Saturation   | p95       |          25.3 / 26.2 / 25.7 |            20 / 26.3 / 26.5 |    25.7 |    26.3 |    +0.6 |  +2.33% |
| active4Saturation   | gap       |          44.2 / 26.2 / 28.2 |          28.2 / 44.5 / 44.7 |    28.2 |    44.5 |   +16.3 |  +57.8% |
| active4Saturation   | reverse   |          18.8 / 25.4 / 25.2 |            19.1 / 19 / 25.5 |    25.2 |    19.1 |    -6.1 | -24.21% |
| active4Saturation   | preview   |            73.9 / 67.2 / 76 |          82.3 / 74.6 / 74.4 |    73.9 |    74.6 |    +0.7 |  +0.95% |
| active4Saturation   | release   |       208.8 / 202.1 / 193.7 |         210.5 / 206 / 196.2 |   202.1 |     206 |    +3.9 |  +1.93% |
| active4Saturation   | peakMiB   | 1546.38 / 1460.16 / 1494.59 | 1470.36 / 1484.59 / 1508.52 | 1494.59 | 1484.59 |     -10 |  -0.67% |
| active8Exposure     | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| active8Exposure     | paints    |                21 / 21 / 22 |                22 / 17 / 19 |      21 |      19 |      -2 |  -9.52% |
| active8Exposure     | unmatched |                   3 / 3 / 2 |                   2 / 7 / 5 |       3 |       5 |      +2 | +66.67% |
| active8Exposure     | rate      |        52.88 / 53.1 / 55.18 |        55.77 / 43.08 / 47.6 |    53.1 |    47.6 |    -5.5 | -10.36% |
| active8Exposure     | p50       |          25.6 / 25.4 / 25.1 |          25.1 / 25.6 / 23.7 |    25.4 |    25.1 |    -0.3 |  -1.18% |
| active8Exposure     | p95       |          26.7 / 25.6 / 26.2 |          26.2 / 27.2 / 29.3 |    26.2 |    27.2 |      +1 |  +3.82% |
| active8Exposure     | gap       |          33.2 / 27.4 / 27.9 |          24.3 / 58.9 / 35.1 |    27.9 |    35.1 |    +7.2 | +25.81% |
| active8Exposure     | reverse   |          25.6 / 25.4 / 26.8 |          25.5 / 25.6 / 27.8 |    25.6 |    25.6 |       0 |      0% |
| active8Exposure     | preview   |          73.9 / 76.3 / 91.5 |          75.7 / 75.8 / 67.1 |    76.3 |    75.7 |    -0.6 |  -0.79% |
| active8Exposure     | release   |       261.9 / 210.8 / 210.1 |       202.1 / 201.7 / 197.1 |   210.8 |   201.7 |    -9.1 |  -4.32% |
| active8Exposure     | peakMiB   | 1587.33 / 1519.36 / 1550.52 | 1538.16 / 1553.45 / 1545.44 | 1550.52 | 1545.44 |   -5.08 |  -0.33% |
| active8Saturation   | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| active8Saturation   | paints    |                20 / 20 / 20 |                22 / 20 / 21 |      20 |      21 |      +1 |     +5% |
| active8Saturation   | unmatched |                   4 / 4 / 4 |                   2 / 4 / 3 |       4 |       3 |      -1 |    -25% |
| active8Saturation   | rate      |       50.35 / 50.57 / 50.06 |       55.46 / 50.57 / 53.37 |   50.35 |   53.37 |   +3.02 |     +6% |
| active8Saturation   | p50       |          24.5 / 25.5 / 23.1 |          25.6 / 24.2 / 24.2 |    24.5 |    24.2 |    -0.3 |  -1.22% |
| active8Saturation   | p95       |          27.1 / 26.4 / 28.5 |          26.9 / 26.3 / 26.3 |    27.1 |    26.3 |    -0.8 |  -2.95% |
| active8Saturation   | gap       |          32.4 / 39.6 / 44.6 |            28.6 / 33 / 30.1 |    39.6 |    30.1 |    -9.5 | -23.99% |
| active8Saturation   | reverse   |          18.1 / 25.5 / 27.1 |          25.9 / 26.2 / 23.7 |    25.5 |    25.9 |    +0.4 |  +1.57% |
| active8Saturation   | preview   |            73.9 / 74.9 / 76 |            75 / 82.3 / 73.8 |    74.9 |      75 |    +0.1 |  +0.13% |
| active8Saturation   | release   |         203 / 202.4 / 194.9 |       203.9 / 220.5 / 197.1 |   202.4 |   203.9 |    +1.5 |  +0.74% |
| active8Saturation   | peakMiB   | 1664.64 / 1649.33 / 1569.42 | 1639.22 / 1630.61 / 1609.09 | 1649.33 | 1630.61 |  -18.72 |  -1.14% |
| active16Exposure    | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| active16Exposure    | paints    |                16 / 16 / 15 |                14 / 15 / 15 |      16 |      15 |      -1 |  -6.25% |
| active16Exposure    | unmatched |                   8 / 8 / 9 |                  10 / 9 / 9 |       8 |       9 |      +1 |  +12.5% |
| active16Exposure    | rate      |         40.2 / 40.42 / 37.9 |       35.46 / 37.87 / 38.24 |    40.2 |   37.87 |   -2.33 |   -5.8% |
| active16Exposure    | p50       |          25.5 / 25.4 / 25.6 |          25.7 / 27.4 / 25.4 |    25.5 |    25.7 |    +0.2 |  +0.78% |
| active16Exposure    | p95       |          37.2 / 36.8 / 36.7 |              38 / 37.1 / 37 |    36.8 |    37.1 |    +0.3 |  +0.82% |
| active16Exposure    | gap       |          34.1 / 33.3 / 43.5 |          35.2 / 39.8 / 35.7 |    34.1 |    35.7 |    +1.6 |  +4.69% |
| active16Exposure    | reverse   |          43.5 / 36.9 / 36.8 |            43 / 23.4 / 29.6 |    36.9 |    29.6 |    -7.3 | -19.78% |
| active16Exposure    | preview   |          92.3 / 85.5 / 94.2 |          80.6 / 83.3 / 83.5 |    92.3 |    83.3 |      -9 |  -9.75% |
| active16Exposure    | release   |         226 / 220.4 / 219.9 |         219 / 218.2 / 222.2 |   220.4 |     219 |    -1.4 |  -0.64% |
| active16Exposure    | peakMiB   | 1695.56 / 1628.44 / 1594.92 | 1673.05 / 1667.45 / 1694.17 | 1628.44 | 1673.05 |  +44.61 |  +2.74% |
| active16Saturation  | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| active16Saturation  | paints    |                14 / 15 / 13 |                15 / 14 / 17 |      14 |      15 |      +1 |  +7.14% |
| active16Saturation  | unmatched |                 10 / 9 / 11 |                  9 / 10 / 7 |      10 |       9 |      -1 |    -10% |
| active16Saturation  | rate      |         35.7 / 37.8 / 32.78 |       37.93 / 35.62 / 42.31 |    35.7 |   37.93 |   +2.23 |  +6.25% |
| active16Saturation  | p50       |          25.2 / 25.5 / 25.5 |          25.1 / 25.1 / 26.1 |    25.5 |    25.1 |    -0.4 |  -1.57% |
| active16Saturation  | p95       |              37 / 37.2 / 38 |          36.5 / 36.3 / 45.2 |    37.2 |    36.5 |    -0.7 |  -1.88% |
| active16Saturation  | gap       |          45.5 / 33.5 / 66.3 |          41.1 / 60.3 / 36.2 |    45.5 |    41.1 |    -4.4 |  -9.67% |
| active16Saturation  | reverse   |          41.7 / 26.1 / 42.7 |          34.3 / 24.4 / 33.7 |    41.7 |    33.7 |      -8 | -19.18% |
| active16Saturation  | preview   |         92.2 / 100.6 / 84.2 |          88.6 / 91.8 / 91.9 |    92.2 |    91.8 |    -0.4 |  -0.43% |
| active16Saturation  | release   |       229.4 / 227.6 / 210.7 |       225.5 / 220.8 / 217.9 |   227.6 |   220.8 |    -6.8 |  -2.99% |
| active16Saturation  | peakMiB   | 1682.02 / 1649.48 / 1655.61 |  1679.16 / 1673.44 / 1684.5 | 1655.61 | 1679.16 |  +23.55 |  +1.42% |
| neutral1Exposure    | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| neutral1Exposure    | paints    |                17 / 18 / 18 |                16 / 18 / 18 |      18 |      18 |       0 |      0% |
| neutral1Exposure    | unmatched |                   7 / 6 / 6 |                   8 / 6 / 6 |       6 |       6 |       0 |      0% |
| neutral1Exposure    | rate      |       42.93 / 45.43 / 45.44 |       40.49 / 45.31 / 45.64 |   45.43 |   45.31 |   -0.12 |  -0.26% |
| neutral1Exposure    | p50       |          19.3 / 20.9 / 19.1 |          24.9 / 19.4 / 18.6 |    19.3 |    19.4 |    +0.1 |  +0.52% |
| neutral1Exposure    | p95       |          26.8 / 35.6 / 25.3 |          26.6 / 35.1 / 25.1 |    26.8 |    26.6 |    -0.2 |  -0.75% |
| neutral1Exposure    | gap       |         98.5 / 109.2 / 98.8 |           98.3 / 110.4 / 99 |    98.8 |      99 |    +0.2 |   +0.2% |
| neutral1Exposure    | reverse   |            19.2 / 25.4 / 19 |          23.8 / 19.3 / 17.6 |    19.2 |    19.3 |    +0.1 |  +0.52% |
| neutral1Exposure    | preview   |            32.3 / 32 / 32.6 |            32.9 / 33 / 34.8 |    32.3 |      33 |    +0.7 |  +2.17% |
| neutral1Exposure    | release   |       210.5 / 217.1 / 219.1 |         220 / 208.7 / 211.7 |   217.1 |   211.7 |    -5.4 |  -2.49% |
| neutral1Exposure    | peakMiB   | 1348.75 / 1366.75 / 1324.53 | 1358.45 / 1348.98 / 1325.61 | 1348.75 | 1348.98 |   +0.23 |  +0.02% |
| neutral1Saturation  | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| neutral1Saturation  | paints    |                19 / 22 / 22 |                21 / 22 / 23 |      22 |      22 |       0 |      0% |
| neutral1Saturation  | unmatched |                   5 / 2 / 2 |                   3 / 2 / 1 |       2 |       2 |       0 |      0% |
| neutral1Saturation  | rate      |       47.99 / 55.18 / 55.42 |       52.88 / 55.25 / 58.27 |   55.18 |   55.25 |   +0.07 |  +0.13% |
| neutral1Saturation  | p50       |          19.8 / 19.1 / 19.1 |          19.2 / 19.2 / 19.1 |    19.1 |    19.2 |    +0.1 |  +0.52% |
| neutral1Saturation  | p95       |          26.5 / 25.2 / 25.8 |          21.9 / 26.5 / 24.3 |    25.8 |    24.3 |    -1.5 |  -5.81% |
| neutral1Saturation  | gap       |            45.7 / 28 / 27.3 |          44.3 / 28.1 / 26.9 |      28 |    28.1 |    +0.1 |  +0.36% |
| neutral1Saturation  | reverse   |          54.5 / 17.8 / 36.2 |          20.4 / 21.3 / 19.1 |    36.2 |    20.4 |   -15.8 | -43.65% |
| neutral1Saturation  | preview   |          90.3 / 65.4 / 73.8 |          74.9 / 73.8 / 75.5 |    73.8 |    74.9 |    +1.1 |  +1.49% |
| neutral1Saturation  | release   |       216.1 / 208.2 / 193.9 |       217.2 / 219.1 / 212.9 |   208.2 |   217.2 |      +9 |  +4.32% |
| neutral1Saturation  | peakMiB   | 1375.95 / 1386.22 / 1410.73 | 1369.14 / 1399.55 / 1391.31 | 1386.22 | 1391.31 |   +5.09 |  +0.37% |
| neutral4Exposure    | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| neutral4Exposure    | paints    |                16 / 16 / 19 |                16 / 16 / 17 |      16 |      16 |       0 |      0% |
| neutral4Exposure    | unmatched |                   8 / 8 / 5 |                   8 / 8 / 7 |       8 |       8 |       0 |      0% |
| neutral4Exposure    | rate      |       40.51 / 40.94 / 47.71 |       40.23 / 40.57 / 42.84 |   40.94 |   40.57 |   -0.37 |   -0.9% |
| neutral4Exposure    | p50       |          25.3 / 24.2 / 19.4 |          19.1 / 25.7 / 25.4 |    24.2 |    25.4 |    +1.2 |  +4.96% |
| neutral4Exposure    | p95       |          37.3 / 35.2 / 27.7 |              36 / 36.3 / 27 |    35.2 |      36 |    +0.8 |  +2.27% |
| neutral4Exposure    | gap       |        111.1 / 98.3 / 102.1 |           110.9 / 111 / 116 |   102.1 |     111 |    +8.9 |  +8.72% |
| neutral4Exposure    | reverse   |              27 / 28 / 18.6 |          18.8 / 24.2 / 24.4 |      27 |    24.2 |    -2.8 | -10.37% |
| neutral4Exposure    | preview   |       116.8 / 133.7 / 135.7 |       142.3 / 125.2 / 134.7 |   133.7 |   134.7 |      +1 |  +0.75% |
| neutral4Exposure    | release   |       220.3 / 229.5 / 232.6 |       219.6 / 230.5 / 218.2 |   229.5 |   219.6 |    -9.9 |  -4.31% |
| neutral4Exposure    | peakMiB   | 1442.45 / 1450.45 / 1443.06 | 1435.42 / 1427.17 / 1449.02 | 1443.06 | 1435.42 |   -7.64 |  -0.53% |
| neutral4Saturation  | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| neutral4Saturation  | paints    |                21 / 22 / 19 |                21 / 22 / 22 |      21 |      22 |      +1 |  +4.76% |
| neutral4Saturation  | unmatched |                   3 / 2 / 5 |                   3 / 2 / 2 |       3 |       2 |      -1 | -33.33% |
| neutral4Saturation  | rate      |       52.94 / 55.74 / 47.35 |         52.99 / 55.5 / 55.4 |   52.94 |    55.4 |   +2.46 |  +4.65% |
| neutral4Saturation  | p50       |          25.4 / 25.3 / 25.2 |          19.2 / 25.2 / 24.9 |    25.3 |    24.9 |    -0.4 |  -1.58% |
| neutral4Saturation  | p95       |            27.3 / 26.2 / 26 |              25.1 / 27 / 26 |    26.2 |      26 |    -0.2 |  -0.76% |
| neutral4Saturation  | gap       |          43.2 / 25.8 / 34.2 |          32.5 / 24.4 / 27.3 |    34.2 |    27.3 |    -6.9 | -20.18% |
| neutral4Saturation  | reverse   |            26.5 / 25.5 / 26 |          19.1 / 25.5 / 25.4 |      26 |    25.4 |    -0.6 |  -2.31% |
| neutral4Saturation  | preview   |          75.5 / 65.5 / 83.7 |          75.7 / 66.9 / 67.1 |    75.5 |    67.1 |    -8.4 | -11.13% |
| neutral4Saturation  | release   |         210.7 / 194.6 / 208 |       202.1 / 213.7 / 195.9 |     208 |   202.1 |    -5.9 |  -2.84% |
| neutral4Saturation  | peakMiB   | 1442.11 / 1423.03 / 1425.97 | 1443.13 / 1442.19 / 1443.22 | 1425.97 | 1443.13 |  +17.16 |   +1.2% |
| neutral8Exposure    | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| neutral8Exposure    | paints    |                14 / 15 / 16 |                16 / 17 / 14 |      15 |      16 |      +1 |  +6.67% |
| neutral8Exposure    | unmatched |                  10 / 9 / 8 |                  8 / 7 / 10 |       9 |       8 |      -1 | -11.11% |
| neutral8Exposure    | rate      |       35.59 / 37.82 / 40.28 |        40.69 / 43.22 / 35.6 |   37.82 |   40.69 |   +2.87 |  +7.59% |
| neutral8Exposure    | p50       |          25.3 / 25.6 / 25.3 |          25.5 / 25.5 / 25.1 |    25.3 |    25.5 |    +0.2 |  +0.79% |
| neutral8Exposure    | p95       |          35.8 / 38.4 / 36.3 |          41.9 / 36.3 / 49.5 |    36.3 |    41.9 |    +5.6 | +15.43% |
| neutral8Exposure    | gap       |       111.7 / 113.8 / 111.8 |        114.3 / 98.5 / 103.1 |   111.8 |   103.1 |    -8.7 |  -7.78% |
| neutral8Exposure    | reverse   |          25.3 / 25.7 / 25.5 |          25.8 / 18.6 / 23.4 |    25.5 |    23.4 |    -2.1 |  -8.24% |
| neutral8Exposure    | preview   |       142.4 / 135.3 / 124.4 |       134.5 / 133.5 / 140.6 |   135.3 |   134.5 |    -0.8 |  -0.59% |
| neutral8Exposure    | release   |       230.8 / 229.2 / 218.4 |       211.4 / 218.4 / 219.3 |   229.2 |   218.4 |   -10.8 |  -4.71% |
| neutral8Exposure    | peakMiB   | 1485.98 / 1541.86 / 1516.92 |  1534.17 / 1533.2 / 1483.84 | 1516.92 |  1533.2 |  +16.28 |  +1.07% |
| neutral8Saturation  | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| neutral8Saturation  | paints    |                20 / 19 / 20 |                20 / 21 / 20 |      20 |      20 |       0 |      0% |
| neutral8Saturation  | unmatched |                   4 / 5 / 4 |                   4 / 3 / 4 |       4 |       4 |       0 |      0% |
| neutral8Saturation  | rate      |       50.49 / 47.93 / 49.98 |       49.71 / 53.48 / 50.05 |   49.98 |   50.05 |   +0.07 |  +0.14% |
| neutral8Saturation  | p50       |          25.6 / 25.3 / 19.2 |          25.6 / 25.6 / 25.5 |    25.3 |    25.6 |    +0.3 |  +1.19% |
| neutral8Saturation  | p95       |            36 / 37.9 / 29.9 |            28 / 27.1 / 27.3 |      36 |    27.3 |    -8.7 | -24.17% |
| neutral8Saturation  | gap       |            41.6 / 45.8 / 35 |          36.2 / 32.6 / 33.5 |    41.6 |    33.5 |    -8.1 | -19.47% |
| neutral8Saturation  | reverse   |          25.5 / 27.1 / 25.1 |          25.6 / 26.3 / 27.3 |    25.5 |    26.3 |    +0.8 |  +3.14% |
| neutral8Saturation  | preview   |          82.9 / 83.9 / 74.5 |          83.5 / 76.1 / 82.4 |    82.9 |    82.4 |    -0.5 |   -0.6% |
| neutral8Saturation  | release   |       226.5 / 210.7 / 209.4 |       218.5 / 204.1 / 209.1 |   210.7 |   209.1 |    -1.6 |  -0.76% |
| neutral8Saturation  | peakMiB   |  1619.52 / 1659.44 / 1626.5 | 1632.33 / 1608.39 / 1623.55 |  1626.5 | 1623.55 |   -2.95 |  -0.18% |
| neutral16Exposure   | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| neutral16Exposure   | paints    |                11 / 13 / 12 |                12 / 13 / 12 |      12 |      12 |       0 |      0% |
| neutral16Exposure   | unmatched |                13 / 11 / 12 |                12 / 11 / 12 |      12 |      12 |       0 |      0% |
| neutral16Exposure   | rate      |       27.35 / 32.94 / 30.32 |       30.08 / 32.72 / 30.14 |   30.32 |   30.14 |   -0.18 |  -0.59% |
| neutral16Exposure   | p50       |          25.6 / 25.1 / 25.4 |          25.1 / 26.2 / 25.7 |    25.4 |    25.7 |    +0.3 |  +1.18% |
| neutral16Exposure   | p95       |          38.2 / 37.3 / 36.5 |            35.7 / 46.1 / 37 |    37.3 |      37 |    -0.3 |   -0.8% |
| neutral16Exposure   | gap       |          115.3 / 97.5 / 111 |       117.1 / 112.4 / 100.9 |     111 |   112.4 |    +1.4 |  +1.26% |
| neutral16Exposure   | reverse   |          25.6 / 24.2 / 19.7 |              19 / 26.8 / 26 |    24.2 |      26 |    +1.8 |  +7.44% |
| neutral16Exposure   | preview   |       149.2 / 142.6 / 143.4 |         142 / 141.2 / 141.6 |   143.4 |   141.6 |    -1.8 |  -1.26% |
| neutral16Exposure   | release   |       242.5 / 229.7 / 229.9 |         234.4 / 234 / 226.2 |   229.9 |     234 |    +4.1 |  +1.78% |
| neutral16Exposure   | peakMiB   | 1649.03 / 1671.83 / 1643.36 |  1663.97 / 1643.58 / 1683.2 | 1649.03 | 1663.97 |  +14.94 |  +0.91% |
| neutral16Saturation | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| neutral16Saturation | paints    |                14 / 14 / 16 |                13 / 14 / 14 |      14 |      14 |       0 |      0% |
| neutral16Saturation | unmatched |                 10 / 10 / 8 |                11 / 10 / 10 |      10 |      10 |       0 |      0% |
| neutral16Saturation | rate      |       34.98 / 35.24 / 40.19 |       32.99 / 35.54 / 35.09 |   35.24 |   35.09 |   -0.15 |  -0.43% |
| neutral16Saturation | p50       |              33 / 26.3 / 25 |          26.1 / 25.4 / 25.5 |    26.3 |    25.5 |    -0.8 |  -3.04% |
| neutral16Saturation | p95       |          42.1 / 40.2 / 36.2 |          41.1 / 37.3 / 41.7 |    40.2 |    41.1 |    +0.9 |  +2.24% |
| neutral16Saturation | gap       |          51.1 / 49.1 / 33.4 |          47.7 / 40.6 / 50.5 |    49.1 |    47.7 |    -1.4 |  -2.85% |
| neutral16Saturation | reverse   |            36 / 36.9 / 36.2 |          48.8 / 41.9 / 58.7 |    36.2 |    48.8 |   +12.6 | +34.81% |
| neutral16Saturation | preview   |         99.3 / 90.7 / 100.9 |          72.4 / 92.1 / 82.4 |    99.3 |    82.4 |   -16.9 | -17.02% |
| neutral16Saturation | release   |         233 / 226.5 / 234.3 |       207.8 / 234.4 / 217.3 |     233 |   217.3 |   -15.7 |  -6.74% |
| neutral16Saturation | peakMiB   | 1633.17 / 1679.08 / 1647.91 | 1669.72 / 1650.63 / 1679.27 | 1647.91 | 1669.72 |  +21.81 |  +1.32% |
| ordered1Exposure    | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| ordered1Exposure    | paints    |                22 / 22 / 21 |                19 / 23 / 20 |      22 |      20 |      -2 |  -9.09% |
| ordered1Exposure    | unmatched |                   2 / 2 / 3 |                   5 / 1 / 4 |       2 |       4 |      +2 |   +100% |
| ordered1Exposure    | rate      |       55.74 / 55.39 / 52.63 |       48.52 / 58.05 / 50.08 |   55.39 |   50.08 |   -5.31 |  -9.59% |
| ordered1Exposure    | p50       |          24.2 / 19.9 / 21.4 |          24.3 / 19.7 / 19.8 |    21.4 |    19.8 |    -1.6 |  -7.48% |
| ordered1Exposure    | p95       |            25.1 / 26 / 25.3 |          28.4 / 24.3 / 25.4 |    25.3 |    25.4 |    +0.1 |   +0.4% |
| ordered1Exposure    | gap       |          28.6 / 30.3 / 33.5 |          43.2 / 32.9 / 34.3 |    30.3 |    34.3 |      +4 |  +13.2% |
| ordered1Exposure    | reverse   |          23.2 / 19.9 / 19.5 |          15.3 / 19.8 / 16.5 |    19.9 |    16.5 |    -3.4 | -17.09% |
| ordered1Exposure    | preview   |          26.9 / 25.1 / 22.9 |            25.9 / 28 / 25.4 |    25.1 |    25.9 |    +0.8 |  +3.19% |
| ordered1Exposure    | release   |    1118.1 / 1107.1 / 1087.4 |    1041.3 / 1051.8 / 1059.1 |  1107.1 |  1051.8 |   -55.3 |     -5% |
| ordered1Exposure    | peakMiB   |    1674 / 1642.77 / 1669.91 | 1660.27 / 1628.91 / 1650.22 | 1669.91 | 1650.22 |  -19.69 |  -1.18% |
| ordered1Saturation  | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| ordered1Saturation  | paints    |                21 / 22 / 21 |                22 / 21 / 22 |      21 |      22 |      +1 |  +4.76% |
| ordered1Saturation  | unmatched |                   3 / 2 / 3 |                   2 / 3 / 2 |       3 |       2 |      -1 | -33.33% |
| ordered1Saturation  | rate      |       53.06 / 55.26 / 52.76 |       55.42 / 53.11 / 55.21 |   53.06 |   55.21 |   +2.15 |  +4.05% |
| ordered1Saturation  | p50       |            24 / 24.5 / 19.9 |          24.5 / 21.4 / 19.7 |      24 |    21.4 |    -2.6 | -10.83% |
| ordered1Saturation  | p95       |          25.4 / 25.1 / 24.8 |          25.7 / 25.1 / 24.8 |    25.1 |    25.1 |       0 |      0% |
| ordered1Saturation  | gap       |          34.5 / 28.5 / 50.3 |          27.1 / 45.6 / 27.9 |    34.5 |    27.9 |    -6.6 | -19.13% |
| ordered1Saturation  | reverse   |          23.4 / 24.9 / 23.8 |          24.5 / 24.9 / 19.5 |    23.8 |    24.5 |    +0.7 |  +2.94% |
| ordered1Saturation  | preview   |          26.4 / 28.1 / 30.2 |            27 / 16.7 / 23.7 |    28.1 |    23.7 |    -4.4 | -15.66% |
| ordered1Saturation  | release   |    1096.8 / 1074.6 / 1076.1 |    1053.6 / 1314.2 / 1020.7 |  1076.1 |  1053.6 |   -22.5 |  -2.09% |
| ordered1Saturation  | peakMiB   | 1761.41 / 1703.84 / 1738.52 | 1628.06 / 1662.67 / 1655.64 | 1738.52 | 1655.64 |  -82.88 |  -4.77% |
| ordered4Exposure    | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| ordered4Exposure    | paints    |                21 / 20 / 20 |                19 / 22 / 18 |      20 |      19 |      -1 |     -5% |
| ordered4Exposure    | unmatched |                   3 / 4 / 4 |                   5 / 2 / 6 |       4 |       5 |      +1 |    +25% |
| ordered4Exposure    | rate      |        51.8 / 49.74 / 49.91 |       47.55 / 55.58 / 45.03 |   49.91 |   47.55 |   -2.36 |  -4.73% |
| ordered4Exposure    | p50       |          20.4 / 23.6 / 24.8 |          24.1 / 23.8 / 23.3 |    23.6 |    23.8 |    +0.2 |  +0.85% |
| ordered4Exposure    | p95       |              27.6 / 29 / 28 |          35.6 / 25.4 / 34.6 |      28 |    34.6 |    +6.6 | +23.57% |
| ordered4Exposure    | gap       |          28.4 / 33.1 / 41.9 |          45.6 / 25.9 / 49.9 |    33.1 |    45.6 |   +12.5 | +37.76% |
| ordered4Exposure    | reverse   |          17.4 / 23.7 / 16.7 |            24.7 / 25 / 24.6 |    17.4 |    24.7 |    +7.3 | +41.95% |
| ordered4Exposure    | preview   |            25 / 24.7 / 24.5 |            23 / 25.1 / 27.6 |    24.7 |    25.1 |    +0.4 |  +1.62% |
| ordered4Exposure    | release   |    1175.3 / 1110.9 / 1126.5 |    1061.2 / 1092.2 / 1092.5 |  1126.5 |  1092.2 |   -34.3 |  -3.04% |
| ordered4Exposure    | peakMiB   |  1780.28 / 1766.7 / 1751.45 | 1722.67 / 1718.86 / 1733.33 |  1766.7 | 1722.67 |  -44.03 |  -2.49% |
| ordered4Saturation  | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| ordered4Saturation  | paints    |                21 / 21 / 23 |                19 / 20 / 21 |      21 |      20 |      -1 |  -4.76% |
| ordered4Saturation  | unmatched |                   3 / 3 / 1 |                   5 / 4 / 3 |       3 |       4 |      +1 | +33.33% |
| ordered4Saturation  | rate      |       52.87 / 52.82 / 57.66 |        47.71 / 50.2 / 52.88 |   52.87 |    50.2 |   -2.67 |  -5.05% |
| ordered4Saturation  | p50       |          24.2 / 23.6 / 24.5 |          24.3 / 23.7 / 24.3 |    24.2 |    24.3 |    +0.1 |  +0.41% |
| ordered4Saturation  | p95       |          25.3 / 25.5 / 25.4 |          36.1 / 26.7 / 25.3 |    25.4 |    26.7 |    +1.3 |  +5.12% |
| ordered4Saturation  | gap       |          44.6 / 44.1 / 30.4 |          43.7 / 43.7 / 33.8 |    44.1 |    43.7 |    -0.4 |  -0.91% |
| ordered4Saturation  | reverse   |          24.2 / 23.3 / 24.5 |          24.6 / 23.2 / 24.3 |    24.2 |    24.3 |    +0.1 |  +0.41% |
| ordered4Saturation  | preview   |          27.2 / 23.5 / 27.6 |          16.7 / 25.9 / 28.1 |    27.2 |    25.9 |    -1.3 |  -4.78% |
| ordered4Saturation  | release   |    1141.1 / 1113.8 / 1129.8 |    1088.2 / 1080.4 / 1096.1 |  1129.8 |  1088.2 |   -41.6 |  -3.68% |
| ordered4Saturation  | peakMiB   | 1782.86 / 1756.78 / 1782.34 | 1760.03 / 1740.19 / 1732.14 | 1782.34 | 1740.19 |  -42.15 |  -2.36% |
| ordered8Exposure    | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| ordered8Exposure    | paints    |                22 / 16 / 22 |                22 / 19 / 21 |      22 |      21 |      -1 |  -4.55% |
| ordered8Exposure    | unmatched |                   2 / 8 / 2 |                   2 / 5 / 3 |       2 |       3 |      +1 |    +50% |
| ordered8Exposure    | rate      |       55.75 / 40.04 / 55.53 |       55.47 / 48.17 / 52.76 |   55.53 |   52.76 |   -2.77 |  -4.99% |
| ordered8Exposure    | p50       |          24.4 / 19.6 / 24.7 |          24.3 / 24.8 / 24.5 |    24.4 |    24.5 |    +0.1 |  +0.41% |
| ordered8Exposure    | p95       |          25.2 / 28.3 / 25.2 |          25.2 / 35.3 / 25.9 |    25.2 |    25.9 |    +0.7 |  +2.78% |
| ordered8Exposure    | gap       |          32.3 / 42.2 / 27.6 |          31.8 / 55.7 / 34.6 |    32.3 |    34.6 |    +2.3 |  +7.12% |
| ordered8Exposure    | reverse   |          24.3 / 16.5 / 24.4 |          22.7 / 25.2 / 19.4 |    24.3 |    22.7 |    -1.6 |  -6.58% |
| ordered8Exposure    | preview   |          28.7 / 24.3 / 25.6 |            23.9 / 25.4 / 25 |    25.6 |      25 |    -0.6 |  -2.34% |
| ordered8Exposure    | release   |    1172.6 / 1174.9 / 1134.2 |    1091.7 / 1105.3 / 1112.4 |  1172.6 |  1105.3 |   -67.3 |  -5.74% |
| ordered8Exposure    | peakMiB   |  1801.28 / 1777.5 / 1775.69 | 1761.16 / 1755.28 / 1758.61 |  1777.5 | 1758.61 |  -18.89 |  -1.06% |
| ordered8Saturation  | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| ordered8Saturation  | paints    |                20 / 21 / 19 |                20 / 21 / 22 |      20 |      21 |      +1 |     +5% |
| ordered8Saturation  | unmatched |                   4 / 3 / 5 |                   4 / 3 / 2 |       4 |       3 |      -1 |    -25% |
| ordered8Saturation  | rate      |        50.05 / 53.3 / 48.16 |       50.63 / 53.18 / 55.35 |   50.05 |   53.18 |   +3.13 |  +6.25% |
| ordered8Saturation  | p50       |            21.1 / 24.7 / 24 |          24.3 / 23.5 / 24.4 |      24 |    24.3 |    +0.3 |  +1.25% |
| ordered8Saturation  | p95       |            28.4 / 25.9 / 37 |          29.6 / 27.6 / 25.2 |    28.4 |    27.6 |    -0.8 |  -2.82% |
| ordered8Saturation  | gap       |          42.9 / 33.8 / 46.4 |          45.4 / 32.5 / 33.5 |    42.9 |    33.5 |    -9.4 | -21.91% |
| ordered8Saturation  | reverse   |              20 / 23.4 / 24 |          23.1 / 27.6 / 24.3 |    23.4 |    24.3 |    +0.9 |  +3.85% |
| ordered8Saturation  | preview   |          24.9 / 24.4 / 23.7 |          28.6 / 32.8 / 25.9 |    24.4 |    28.6 |    +4.2 | +17.21% |
| ordered8Saturation  | release   |      1166.4 / 1216.1 / 1186 |      1106.9 / 1108 / 1105.1 |    1186 |  1106.9 |   -79.1 |  -6.67% |
| ordered8Saturation  | peakMiB   | 1785.14 / 1787.03 / 1822.28 | 1761.41 / 1722.19 / 1785.33 | 1787.03 | 1761.41 |  -25.62 |  -1.43% |
| ordered16Exposure   | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| ordered16Exposure   | paints    |                20 / 15 / 19 |                17 / 17 / 18 |      19 |      17 |      -2 | -10.53% |
| ordered16Exposure   | unmatched |                   4 / 9 / 5 |                   7 / 7 / 6 |       5 |       7 |      +2 |    +40% |
| ordered16Exposure   | rate      |       50.24 / 37.99 / 47.98 |       43.05 / 42.62 / 45.29 |   47.98 |   43.05 |   -4.93 | -10.28% |
| ordered16Exposure   | p50       |          24.8 / 25.5 / 24.8 |          25.1 / 24.9 / 24.8 |    24.8 |    24.9 |    +0.1 |   +0.4% |
| ordered16Exposure   | p95       |            36 / 38.1 / 36.6 |            36.6 / 37 / 36.2 |    36.6 |    36.6 |       0 |      0% |
| ordered16Exposure   | gap       |          34.1 / 45.4 / 33.4 |          45.3 / 34.4 / 33.1 |    34.1 |    34.4 |    +0.3 |  +0.88% |
| ordered16Exposure   | reverse   |          24.8 / 25.1 / 23.7 |            25.8 / 41 / 42.3 |    24.8 |      41 |   +16.2 | +65.32% |
| ordered16Exposure   | preview   |            24.5 / 27.1 / 25 |            25 / 34.6 / 37.3 |      25 |    34.6 |    +9.6 |  +38.4% |
| ordered16Exposure   | release   |    1301.9 / 1186.9 / 1245.9 |    1204.2 / 1212.4 / 1312.3 |  1245.9 |  1212.4 |   -33.5 |  -2.69% |
| ordered16Exposure   | peakMiB   |    1813.31 / 1799.25 / 1737 | 1795.23 / 1749.19 / 1785.59 | 1799.25 | 1785.59 |  -13.66 |  -0.76% |
| ordered16Saturation | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| ordered16Saturation | paints    |                18 / 16 / 16 |                15 / 18 / 15 |      16 |      15 |      -1 |  -6.25% |
| ordered16Saturation | unmatched |                   6 / 8 / 8 |                   9 / 6 / 9 |       8 |       9 |      +1 |  +12.5% |
| ordered16Saturation | rate      |       45.23 / 40.31 / 40.24 |       37.95 / 45.28 / 37.72 |   40.31 |   37.95 |   -2.36 |  -5.85% |
| ordered16Saturation | p50       |            24.9 / 25.1 / 25 |            25 / 24.6 / 25.2 |      25 |      25 |       0 |      0% |
| ordered16Saturation | p95       |          38.6 / 41.6 / 41.9 |          41.4 / 41.3 / 38.2 |    41.6 |    41.3 |    -0.3 |  -0.72% |
| ordered16Saturation | gap       |              33 / 50 / 50.8 |          48.2 / 49.9 / 47.3 |      50 |    48.2 |    -1.8 |   -3.6% |
| ordered16Saturation | reverse   |            24.9 / 41.1 / 25 |            23.6 / 24.8 / 25 |      25 |    24.8 |    -0.2 |   -0.8% |
| ordered16Saturation | preview   |          34.7 / 25.1 / 37.5 |          25.2 / 24.1 / 24.1 |    34.7 |    24.1 |   -10.6 | -30.55% |
| ordered16Saturation | release   |    1237.8 / 1183.9 / 1206.4 |    1209.6 / 1220.7 / 1176.8 |  1206.4 |  1209.6 |    +3.2 |  +0.27% |
| ordered16Saturation | peakMiB   |  1735.08 / 1838.09 / 1822.3 |  1770.5 / 1769.23 / 1801.09 |  1822.3 |  1770.5 |   -51.8 |  -2.84% |
| amount4Texture      | inputs    |                25 / 25 / 25 |                25 / 25 / 25 |      25 |      25 |       0 |      0% |
| amount4Texture      | paints    |                19 / 23 / 21 |                23 / 22 / 23 |      21 |      23 |      +2 |  +9.52% |
| amount4Texture      | unmatched |                   6 / 2 / 4 |                   2 / 3 / 2 |       4 |       2 |      -2 |    -50% |
| amount4Texture      | rate      |       47.48 / 56.99 / 51.86 |          57 / 54.37 / 57.03 |   51.86 |      57 |   +5.14 |  +9.91% |
| amount4Texture      | p50       |          24.4 / 24.3 / 24.3 |          24.8 / 24.5 / 22.8 |    24.3 |    24.5 |    +0.2 |  +0.82% |
| amount4Texture      | p95       |          27.6 / 25.8 / 25.3 |            26.3 / 26 / 25.4 |    25.8 |      26 |    +0.2 |  +0.78% |
| amount4Texture      | gap       |          38.7 / 22.9 / 44.6 |            23.4 / 28 / 22.9 |    38.7 |    23.4 |   -15.3 | -39.53% |
| amount4Texture      | reverse   |          24.8 / 25.1 / 19.2 |          17.9 / 19.8 / 19.4 |    24.8 |    19.4 |    -5.4 | -21.77% |
| amount4Texture      | preview   |          24.9 / 24.6 / 24.3 |          26.1 / 24.2 / 25.9 |    24.6 |    25.9 |    +1.3 |  +5.28% |
| amount4Texture      | release   |    1217.6 / 1178.9 / 1180.7 |    1126.6 / 1149.6 / 1115.3 |  1180.7 |  1126.6 |   -54.1 |  -4.58% |
| amount4Texture      | peakMiB   | 1576.81 / 1630.16 / 1621.83 | 1582.52 / 1599.58 / 1625.23 | 1621.83 | 1599.58 |  -22.25 |  -1.37% |
| earlierExposure     | inputs    |                25 / 25 / 25 |                25 / 25 / 25 |      25 |      25 |       0 |      0% |
| earlierExposure     | paints    |                19 / 21 / 19 |                22 / 22 / 20 |      19 |      22 |      +3 | +15.79% |
| earlierExposure     | unmatched |                   6 / 4 / 6 |                   3 / 3 / 5 |       6 |       3 |      -3 |    -50% |
| earlierExposure     | rate      |       46.02 / 51.41 / 46.68 |        53.46 / 53.5 / 48.56 |   46.68 |   53.46 |   +6.78 | +14.52% |
| earlierExposure     | p50       |            25.2 / 24.7 / 25 |          24.8 / 24.9 / 21.5 |      25 |    24.8 |    -0.2 |   -0.8% |
| earlierExposure     | p95       |            49 / 26.6 / 37.9 |            30 / 26.7 / 29.6 |    37.9 |    29.6 |    -8.3 |  -21.9% |
| earlierExposure     | gap       |          33.3 / 56.1 / 55.4 |            30.1 / 41.3 / 33 |    55.4 |      33 |   -22.4 | -40.43% |
| earlierExposure     | reverse   |          26.2 / 24.8 / 25.1 |          19.5 / 25.1 / 21.5 |    25.1 |    21.5 |    -3.6 | -14.34% |
| earlierExposure     | preview   |            26.7 / 26.5 / 23 |          26.4 / 24.8 / 24.2 |    26.5 |    24.8 |    -1.7 |  -6.42% |
| earlierExposure     | release   |    1230.5 / 1204.9 / 1220.7 |    1163.1 / 1197.8 / 1149.5 |  1220.7 |  1163.1 |   -57.6 |  -4.72% |
| earlierExposure     | peakMiB   | 1636.97 / 1653.56 / 1704.16 | 1681.88 / 1679.41 / 1653.97 | 1653.56 | 1679.41 |  +25.85 |  +1.56% |
| earlierSaturation   | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| earlierSaturation   | paints    |                21 / 21 / 23 |                21 / 19 / 22 |      21 |      21 |       0 |      0% |
| earlierSaturation   | unmatched |                   3 / 3 / 1 |                   3 / 5 / 2 |       3 |       3 |       0 |      0% |
| earlierSaturation   | rate      |       52.88 / 52.92 / 57.76 |       52.63 / 47.79 / 55.26 |   52.92 |   52.63 |   -0.29 |  -0.55% |
| earlierSaturation   | p50       |          24.8 / 24.5 / 24.2 |          24.1 / 24.5 / 24.8 |    24.5 |    24.5 |       0 |      0% |
| earlierSaturation   | p95       |            26 / 25.9 / 25.2 |          28.3 / 35.8 / 25.5 |    25.9 |    28.3 |    +2.4 |  +9.27% |
| earlierSaturation   | gap       |          46.8 / 34.6 / 34.2 |          31.2 / 46.1 / 34.1 |    34.6 |    34.1 |    -0.5 |  -1.45% |
| earlierSaturation   | reverse   |          24.6 / 19.8 / 23.9 |          25.3 / 25.1 / 25.6 |    23.9 |    25.3 |    +1.4 |  +5.86% |
| earlierSaturation   | preview   |            25 / 22.9 / 24.8 |          24.8 / 25.1 / 24.8 |    24.8 |    24.8 |       0 |      0% |
| earlierSaturation   | release   |    1229.8 / 1202.2 / 1214.6 |      1162.3 / 1149 / 1118.7 |  1214.6 |    1149 |   -65.6 |   -5.4% |
| earlierSaturation   | peakMiB   |  1705.92 / 1729.78 / 1670.5 | 1657.36 / 1682.09 / 1663.83 | 1705.92 | 1663.83 |  -42.09 |  -2.47% |
| laterExposure       | inputs    |                24 / 24 / 24 |                24 / 24 / 24 |      24 |      24 |       0 |      0% |
| laterExposure       | paints    |                22 / 20 / 21 |                21 / 20 / 20 |      21 |      20 |      -1 |  -4.76% |
| laterExposure       | unmatched |                   2 / 4 / 3 |                   3 / 4 / 4 |       3 |       4 |      +1 | +33.33% |
| laterExposure       | rate      |       55.58 / 50.24 / 52.82 |       52.86 / 50.25 / 50.48 |   52.82 |   50.48 |   -2.34 |  -4.43% |
| laterExposure       | p50       |          24.8 / 24.1 / 24.8 |          23.5 / 24.9 / 21.3 |    24.8 |    23.5 |    -1.3 |  -5.24% |
| laterExposure       | p95       |          25.3 / 26.3 / 25.2 |          25.5 / 25.8 / 26.1 |    25.3 |    25.8 |    +0.5 |  +1.98% |
| laterExposure       | gap       |            32.6 / 34 / 34.3 |          33.1 / 38.8 / 33.2 |      34 |    33.2 |    -0.8 |  -2.35% |
| laterExposure       | reverse   |            24.4 / 25 / 24.9 |            24.3 / 25 / 21.3 |    24.9 |    24.3 |    -0.6 |  -2.41% |
| laterExposure       | preview   |          25.1 / 23.6 / 25.1 |          24.1 / 24.8 / 24.6 |    25.1 |    24.6 |    -0.5 |  -1.99% |
| laterExposure       | release   |    1202.9 / 1184.4 / 1199.8 |    1135.8 / 1139.5 / 1132.7 |  1199.8 |  1135.8 |     -64 |  -5.33% |
| laterExposure       | peakMiB   | 1709.75 / 1696.72 / 1697.56 | 1672.77 / 1698.94 / 1673.08 | 1697.56 | 1673.08 |  -24.48 |  -1.44% |
| laterSaturation     | inputs    |                25 / 25 / 25 |                25 / 25 / 25 |      25 |      25 |       0 |      0% |
| laterSaturation     | paints    |                20 / 22 / 23 |                22 / 22 / 15 |      22 |      22 |       0 |      0% |
| laterSaturation     | unmatched |                   5 / 3 / 2 |                  3 / 3 / 10 |       3 |       3 |       0 |      0% |
| laterSaturation     | rate      |        49.55 / 55.4 / 57.51 |       55.36 / 55.07 / 38.03 |    55.4 |   55.07 |   -0.33 |   -0.6% |
| laterSaturation     | p50       |          23.9 / 24.7 / 24.5 |          23.6 / 24.3 / 19.5 |    24.5 |    23.6 |    -0.9 |  -3.67% |
| laterSaturation     | p95       |          29.7 / 28.5 / 25.2 |          27.1 / 26.5 / 36.4 |    28.5 |    27.1 |    -1.4 |  -4.91% |
| laterSaturation     | gap       |          33.3 / 32.3 / 34.5 |          35.2 / 29.3 / 44.5 |    33.3 |    35.2 |    +1.9 |  +5.71% |
| laterSaturation     | reverse   |            29.7 / 25.2 / 25 |          26.7 / 23.5 / 25.8 |    25.2 |    25.8 |    +0.6 |  +2.38% |
| laterSaturation     | preview   |          26.3 / 24.9 / 22.1 |          24.6 / 23.2 / 18.1 |    24.9 |    23.2 |    -1.7 |  -6.83% |
| laterSaturation     | release   |    1167.8 / 1227.1 / 1207.7 |    1150.6 / 1119.4 / 1164.9 |  1207.7 |  1150.6 |   -57.1 |  -4.73% |
| laterSaturation     | peakMiB   | 1732.98 / 1717.06 / 1724.02 | 1692.28 / 1715.44 / 1702.31 | 1724.02 | 1702.31 |  -21.71 |  -1.26% |
| 24mp1               | inputs    |                25 / 25 / 25 |                25 / 25 / 25 |      25 |      25 |       0 |      0% |
| 24mp1               | paints    |                20 / 24 / 23 |                19 / 21 / 21 |      23 |      21 |      -2 |   -8.7% |
| 24mp1               | unmatched |                   5 / 1 / 2 |                   6 / 4 / 4 |       2 |       4 |      +2 |   +100% |
| 24mp1               | rate      |        49.38 / 59.7 / 56.78 |       47.25 / 52.37 / 52.21 |   56.78 |   52.21 |   -4.57 |  -8.05% |
| 24mp1               | p50       |          18.1 / 19.3 / 19.7 |          19.7 / 19.7 / 19.7 |    19.3 |    19.7 |    +0.4 |  +2.07% |
| 24mp1               | p95       |          21.5 / 19.9 / 28.5 |            20.6 / 24.9 / 21 |    21.5 |      21 |    -0.5 |  -2.33% |
| 24mp1               | gap       |          68.6 / 21.7 / 33.1 |          63.9 / 43.8 / 33.5 |    33.1 |    43.8 |   +10.7 | +32.33% |
| 24mp1               | reverse   |            17.9 / 19.2 / 20 |          19.5 / 19.9 / 19.3 |    19.2 |    19.5 |    +0.3 |  +1.56% |
| 24mp1               | preview   |          14.7 / 16.2 / 16.5 |            16.4 / 17 / 31.8 |    16.2 |      17 |    +0.8 |  +4.94% |
| 24mp1               | release   |    4152.6 / 4364.5 / 4339.7 |    4017.4 / 4156.8 / 4395.5 |  4339.7 |  4156.8 |  -182.9 |  -4.21% |
| 24mp1               | peakMiB   | 3235.66 / 3341.78 / 2961.06 |  3155.7 / 3117.95 / 3131.16 | 3235.66 | 3131.16 |  -104.5 |  -3.23% |
| 24mp2               | inputs    |                25 / 25 / 25 |                25 / 25 / 25 |      25 |      25 |       0 |      0% |
| 24mp2               | paints    |                23 / 23 / 22 |                19 / 24 / 23 |      23 |      23 |       0 |      0% |
| 24mp2               | unmatched |                   2 / 2 / 3 |                   6 / 1 / 2 |       2 |       2 |       0 |      0% |
| 24mp2               | rate      |       57.04 / 57.29 / 54.51 |        47.04 / 59.3 / 56.96 |   57.04 |   56.96 |   -0.08 |  -0.14% |
| 24mp2               | p50       |          19.6 / 19.6 / 19.5 |          19.6 / 19.7 / 19.9 |    19.6 |    19.7 |    +0.1 |  +0.51% |
| 24mp2               | p95       |          23.3 / 24.4 / 26.1 |          33.1 / 25.7 / 25.7 |    24.4 |    25.7 |    +1.3 |  +5.33% |
| 24mp2               | gap       |          23.4 / 33.5 / 34.9 |          38.8 / 29.6 / 33.3 |    33.5 |    33.3 |    -0.2 |   -0.6% |
| 24mp2               | reverse   |          19.6 / 18.6 / 19.5 |          41.7 / 25.5 / 20.6 |    19.5 |    25.5 |      +6 | +30.77% |
| 24mp2               | preview   |            16 / 26.9 / 30.5 |          16.7 / 16.4 / 29.1 |    26.9 |    16.7 |   -10.2 | -37.92% |
| 24mp2               | release   |    4580.9 / 4464.1 / 4291.1 |      4376.7 / 4144.2 / 4113 |  4464.1 |  4144.2 |  -319.9 |  -7.17% |
| 24mp2               | peakMiB   | 3815.09 / 3403.48 / 4107.03 |   3269.05 / 4142.2 / 3764.5 | 3815.09 |  3764.5 |  -50.59 |  -1.33% |
| 24mp3               | inputs    |                25 / 25 / 25 |                25 / 25 / 25 |      25 |      25 |       0 |      0% |
| 24mp3               | paints    |                21 / 20 / 19 |                18 / 20 / 19 |      20 |      19 |      -1 |     -5% |
| 24mp3               | unmatched |                   4 / 5 / 6 |                   7 / 5 / 6 |       5 |       6 |      +1 |    +20% |
| 24mp3               | rate      |        52.8 / 50.58 / 46.91 |       44.52 / 49.48 / 47.03 |   50.58 |   47.03 |   -3.55 |  -7.02% |
| 24mp3               | p50       |          19.8 / 21.8 / 19.9 |            18 / 19.6 / 19.9 |    19.9 |    19.6 |    -0.3 |  -1.51% |
| 24mp3               | p95       |          26.3 / 25.1 / 29.5 |          28.7 / 28.7 / 29.8 |    26.3 |    28.7 |    +2.4 |  +9.13% |
| 24mp3               | gap       |          28.4 / 54.2 / 36.6 |            44 / 53.7 / 46.8 |    36.6 |    46.8 |   +10.2 | +27.87% |
| 24mp3               | reverse   |          14.6 / 19.4 / 20.1 |            20 / 23.9 / 16.8 |    19.4 |      20 |    +0.6 |  +3.09% |
| 24mp3               | preview   |          28.7 / 25.4 / 28.2 |            25 / 27.1 / 29.7 |    28.2 |    27.1 |    -1.1 |   -3.9% |
| 24mp3               | release   |    4647.2 / 4545.8 / 4484.3 |    4413.9 / 4329.2 / 4390.4 |  4545.8 |  4390.4 |  -155.4 |  -3.42% |
| 24mp3               | peakMiB   | 3792.81 / 3569.28 / 3957.91 |  3850.97 / 4025.78 / 3936.2 | 3792.81 |  3936.2 | +143.39 |  +3.78% |

</details>

## Machine-readable summary

Compact JSON. Each `values` array follows `order` (B = Before, A = After). For example, `series.D.values[1]` is the first After sweep pair, with fields named by `series.D.columns`. The independent 60/120 Hz diagnostics and full deltas are in the tables above. No user-data paths, pixels, screenshots, session IDs or raw traces are embedded.

<!-- prettier-ignore -->
```json
{"order":["b1","a1","a2","b2","b3","a3"],
"units":"ms unless count, rate/s, MiB, bytes or MAE (RGB byte); null is unavailable",
"outcomes":["passed","failed","skipped","seconds"],
"groups":[{"core":[19,0,0,420.89],"browsing":[1,1,0,58.79],"adjust":[0,3,0,47.01],"burst":[0,1,0,57.56],"export":[2,0,0,131.42],"blocked":[3,0,0,49.26]},{"core":[19,0,0,356.39],"browsing":[2,0,0,59.13],"adjust":[3,0,0,43.81],"burst":[0,1,0,54.86],"export":[2,0,0,130.34],"blocked":[3,0,0,46.22]},{"core":[19,0,0,353.43],"browsing":[2,0,0,56.05],"adjust":[3,0,0,42.87],"burst":[0,1,0,54.37],"export":[2,0,0,127.1],"blocked":[3,0,0,45.08]},{"core":[19,0,0,365.45],"browsing":[1,1,0,57.65],"adjust":[0,3,0,43.34],"burst":[0,1,0,57.48],"export":[2,0,0,127.8],"blocked":[3,0,0,47.16]},{"core":[19,0,0,365.05],"browsing":[1,1,0,57.56],"adjust":[0,3,0,43.16],"burst":[0,1,0,57.14],"export":[2,0,0,130.25],"blocked":[3,0,0,50.04]},{"core":[19,0,0,350.91],"browsing":[2,0,0,57.6],"adjust":[3,0,0,43.74],"burst":[0,1,0,54.54],"export":[2,0,0,126.3],"blocked":[3,0,0,44.35]}],
"qualityMatches":[[61,61],[61,61],[61,61]],
"series":{"edit-held":{"columns":["first","disabled","accepted","visible","inputs","paints","release","native","timeout"],"values":[[780.6,1,null,null,0,0,3333.5,null,1],[733.3,0,751.6,1141.2,4,2,1407.3,8895,0],[716.1,0,743,1098.3,4,2,1366.1,8681.9,0],[761.3,1,null,null,0,0,3305.6,null,1],[766.8,1,null,null,0,0,3312.3,null,1],[721.4,0,748.6,1129.2,4,2,1405.4,8683.1,0]]},
"edit-ordinary":{"columns":["first","disabled","accepted","visible","inputs","paints","release","native","timeout"],"values":[[803.4,1,9666.9,null,4,0,12208.3,null,1],[730.2,0,746.2,1138,4,2,1404.6,8473.4,0],[698.8,0,717.3,1092.2,4,2,1375,8327.8,0],[743.1,1,8645.2,null,4,0,11189.1,null,1],[741.1,1,8627.9,null,4,0,11209.6,null,1],[725.5,0,741.6,1133.5,4,2,1399.4,8801.3,0]]},
"edit-temperature":{"columns":["first","disabled","accepted","visible","inputs","paints","release","native","timeout"],"values":[[926.3,1,null,null,0,0,3480,null,1],[890.4,0,907.8,1232.9,4,2,1457.8,5887.4,0],[866.9,0,884.2,1199.8,4,2,1408.9,5915.2,0],[905.8,1,null,null,0,0,3451.6,null,1],[880.2,1,null,null,0,0,3431.9,null,1],[900.7,0,918.1,1258.7,4,2,1467.9,6235.8,0]]},
"cold-fit":{"columns":["first","native","noFit","range","ramMiB","gpuMiB","mae"],"values":[[785.7,9229.5,9465.8,9255.3,911.53,2261.28,1.25],[758.6,6822.7,7064.5,6806.5,911.53,2195.62,1.25],[747.6,7789.3,7082.1,7768.2,911.53,2195.62,1.25],[768.5,8681.8,7711.3,8691.5,911.53,2261.28,1.25],[787.4,8675.9,8351.4,8687.7,911.53,2261.28,1.25],[753.1,7421,6592.9,7397.8,911.53,2195.62,1.25]]},
"cold-fit-depth":{"columns":["first","native","noFit","range","ramMiB","gpuMiB","mae"],"values":[[982.6,6357.6,6210.2,6367.2,835.96,1678.01,2.99],[918.5,5159.8,4887.8,5121.9,835.96,1612.35,2.99],[900,4883,4838.5,4873.9,835.96,1612.35,2.99],[934.2,6021,5952.8,6029.1,835.96,1678.01,2.99],[936.2,6339.2,6072.3,6365.6,835.96,1678.01,2.99],[913.2,5080.8,4490,5049.6,835.96,1612.35,2.99]]},
"controls":{"columns":["drags","inputs","paints","passed"],"values":[[42,1201,952,29],[42,1201,957,29],[42,1201,959,29],[42,1201,955,30],[42,1201,981,31],[42,1201,963,31]]},
"D":{"columns":["inputs","paints","rate","p50","p95","gap","reverse","release","passed"],"values":[[96,38,23.9,54.9,60.8,60.2,71.6,250,0],[96,46,28.95,44.25,53.3,53.3,53.35,223.75,0],[96,46,28.9,47.4,54.9,53.2,54.35,236.9,0],[96,38,23.9,55,61.8,60.9,57.4,259.5,0],[96,39,24.45,54,65.25,62.3,57.35,254,0],[96,45,28.35,43.65,55.2,63.4,49.35,241.35,0]]},
"wb-1":{"columns":["inputs","paints","p50","p95","firstAfterRelease","normal"],"values":[[32,31,33.6,36.6,16.4,16.4],[32,31,29,35.1,9.7,18.1],[32,31,28.3,35.4,19.1,19.1],[32,31,32,35.6,12.2,19],[32,31,32.4,35.5,17,17],[32,31,28.3,36.1,8,15]]},
"wb-fit":{"columns":["inputs","paints","p50","p95","firstAfterRelease","normal"],"values":[[32,25,59.8,75,54.2,54.2],[32,29,58.6,68.2,44.9,44.9],[32,28,58.75,68.2,34.5,34.5],[32,23,59,68.3,28.3,37],[32,23,59.1,74,37.1,37.1],[32,29,51.9,62.7,39.4,39.4]]},
"focus":{"columns":["inputs","paints","rate","p95","release"],"values":[[22,19,48.4,33.8,6023.6],[22,21,52.94,17.5,5208.4],[22,21,52.78,25.1,5148.1],[22,20,51.16,25.3,5772.3],[22,20,49.91,25.8,5519.2],[22,20,50.68,23.6,5327.4]]},
"radius":{"columns":["inputs","paints","rate","p95","release"],"values":[[21,20,50.16,21.7,6144.3],[21,19,47.31,25.1,5368.3],[21,19,47.2,22.1,5403.3],[21,19,47.13,29.7,5710.5],[21,19,47.25,24.9,5446.3],[21,20,49.73,22,5268.6]]},
"depth-saves":{"columns":["warm","fresh","wins","equal"],"values":[[631.6,598,1,3],[652.7,605.8,0,3],[656.7,595.9,0,3],[642.4,589.3,0,3],[637.9,587.5,1,3],[653,605.6,0,3]]},
"idle-work":{"columns":["coverage","files","written"],"values":[[0,0,0],[6,6,116999040],[6,6,116999040],[0,0,0],[0,0,0],[6,6,116999040]]},
"eye-interactive-fit":{"columns":["n","visible","p95","native"],"values":[[4,229.65,247.1,2798.9],[4,219.75,277.2,2852.9],[4,228.6,260.7,2688.95],[4,222.8,304.6,2784.05],[4,230.9,264.2,2837.65],[4,214.3,253.6,2644.05]]},
"eye-gpu":{"columns":["n","visible","p95","native"],"values":[[4,24.7,82.2,1360.4],[4,25.55,67.5,1236.1],[4,23.75,77.4,1163],[4,24.6,55.1,1336.4],[4,23.9,54.6,1350.4],[4,28.7,51.6,1162.3]]},
"eye-fit-cache":{"columns":["n","visible","p95"],"values":[[2,75.05,77.6],[2,72.65,75.8],[2,66.65,75.5],[2,66.15,70.8],[2,72.45,72.7],[2,83.3,98.2]]},
"mcp-chain":{"columns":["calls","paints","last","manual"],"values":[[22,2,2479.5,2172.9],[22,2,2039.7,1948.2],[22,2,2030.7,1869],[22,2,2323.3,2187.8],[22,2,2283.7,2007.5],[22,2,2329.2,2177.3]]},
"continuous":{"columns":["n","passed","images","curves","p95","curve95","refine"],"values":[[16,0,157,157,81.25,84.6,17.15],[16,0,194,192,58.95,58.95,17.3],[16,0,196,192,62.25,58.1,17.25],[16,0,166,159,72.65,73.45,16.65],[16,0,169,166,72.4,72.4,17],[16,0,197,197,60.75,60.75,16.95]]},
"paced":{"columns":["n","passed","images","curves","p95","curve95","refine"],"values":[[16,0,640,640,42.7,42.7,17.25],[16,0,640,640,38.85,38.85,17.85],[16,0,640,640,39.05,39.05,17],[16,0,640,640,42.9,42.9,17.9],[16,0,640,640,42.95,42.95,16.7],[16,0,640,640,38.95,38.95,17.6]]},
"fresh-workers":{"columns":["n","p50","p95","first"],"values":[[10,3208.31,3340.63,3340.63],[10,3167.62,3604.53,3604.53],[10,3007.66,3064.05,3051.9],[10,3079.89,3144.01,3090.63],[10,3063.1,3155.05,3109.72],[10,3063.07,3133.87,3099.61]]},
"subsequent":{"columns":["n","p50","p95","first"],"values":[[10,3131.92,3418.02,3120.04],[10,3125.47,3229.78,3122.76],[10,2998.15,3017.85,3009.44],[10,3058.58,3071.22,3057.14],[10,3111.44,3415.33,3065.82],[10,3049.28,3055.06,3024.38]]},
"warm-working-source":{"columns":["n","p50","p95","first"],"values":[[10,2728.33,2871.98,2871.98],[10,2728.87,2810.19,2720.39],[10,2682.35,2753.48,2690.81],[10,2687.49,2722.72,2696.41],[10,2746.78,2864.12,2747],[10,2646.15,2789.61,2708.7]]},
"retained-preparation-retry":{"columns":["n","p50","p95","first"],"values":[[10,3342.03,3392.58,3392.58],[10,3373.66,3398.07,3354.02],[10,3348.14,3442.16,3442.16],[10,3363.36,3403.54,3367.3],[10,3495.14,3709.54,3657.77],[10,3325.99,3376.8,3313.3]]},
"rapid-cold":{"columns":["hits","miss","under100","first","p95","blank","held","stale","correct","bytes"],"values":[[0,10,0,null,null,1897.5,2.5,0,0,0],[0,10,0,null,null,1897.7,2.3,0,0,0],[0,10,0,null,null,1900,0,0,0,0],[0,10,0,null,null,1897.8,2.2,0,0,0],[0,10,0,null,null,1897.7,2.3,0,0,0],[0,10,0,null,null,1900,0,0,0,0]]},
"rapid-automatic":{"columns":["hits","miss","under100","first","p95","blank","held","stale","correct","bytes"],"values":[[0,10,0,null,null,1896.5,3.5,0,0,0],[10,0,10,51.9,79.9,392.5,12.2,0,1495.3,194936960],[10,0,10,51.15,75.2,388.8,11.8,0,1499.4,194936960],[0,10,0,null,null,1896.5,3.5,0,0,0],[0,10,0,null,null,1896.7,3.3,0,0,0],[10,0,10,55.25,66.8,398.3,7.9,0,1493.8,194936960]]},
"rapid-preseeded":{"columns":["hits","miss","under100","first","p95","blank","held","stale","correct","bytes"],"values":[[10,0,10,51.7,53.2,323.8,2.1,0,1574.1,175443264],[10,0,10,52.15,53.1,334.3,5.1,0,1560.6,175443264],[10,0,10,51.55,52.8,325.4,10.1,0,1564.5,175443264],[10,0,10,48.25,52.8,314.3,5.1,0,1580.6,175443264],[10,0,10,52.15,53,335.4,0,0,1564.6,175443264],[10,0,10,51.7,53.7,337.6,2.2,0,1560.2,175443264]]},
"rapid-warm":{"columns":["hits","miss","under100","first","p95","blank","held","stale","correct","bytes"],"values":[[10,0,10,52.35,53,325,4.5,0,1570.5,175443264],[10,0,10,51.3,58,342.7,5.2,0,1552.1,175443264],[10,0,10,51.75,63.7,342.8,5.3,0,1551.9,175443264],[10,0,10,51.55,53.1,319.5,7.3,0,1573.2,175443264],[10,0,10,51.9,52.9,328.7,2.3,0,1569,175443264],[10,0,10,51.75,53.8,329.6,10.3,0,1560.1,175443264]]},
"rapid-predicted":{"columns":["hits","miss","under100","first","p95","blank","held","stale","correct","bytes"],"values":[[10,0,10,51.75,53.8,327,4.5,0,1568.5,175443264],[10,0,10,52.4,55.2,346.2,5.2,0,1548.6,175443264],[10,0,10,52.7,61.3,339.3,7.8,0,1552.9,175443264],[10,0,10,52,53.3,319,2.4,0,1578.6,175443264],[10,0,10,50.85,52.9,315.6,13.5,0,1570.9,175443264],[10,0,10,52,53.4,331.1,4.9,0,1564,175443264]]}},
"exportMs":[{"fresh-workers":[3340.63,3270.17,3221.77,3328.76,3269.87,3194.86,3146.7,3131.48,3125.94,3093.52],"subsequent":[3120.04,3118.82,3120.07,3138.09,3164.94,3124.03,3135.32,3128.53,3418.02,3264.21],"warm-working-source":[2871.98,2763.24,2732.46,2674.97,2692.2,2716.89,2724.21,2790.46,2745.1,2687.87],"retained-preparation-retry":[3392.58,3330.9,3324.51,3369.77,3335.15,3367.85,3332.82,3343.7,3340.35,3346.94]},{"fresh-workers":[3604.53,3192.06,3283.94,3184.23,3172.04,3119.99,3118.09,3076.1,3108.26,3163.19],"subsequent":[3122.76,3128.17,3140.96,3155.85,3136.66,3121.06,3116.39,3109.76,3229.78,3097.65],"warm-working-source":[2720.39,2810.19,2719.28,2800.56,2682.66,2675.87,2739.31,2712.07,2737.34,2789.58],"retained-preparation-retry":[3354.02,3370.48,3376.83,3390.64,3364.92,3398.07,3367.97,3380.91,3392.03,3344.79]},{"fresh-workers":[3051.9,3005.97,2994.84,3040.21,3064.05,3009.34,2997.34,3021.89,2999.03,2990.58],"subsequent":[3009.44,3017.85,2996.19,2995.78,2991.6,2998.87,3006.1,2997.43,2995.63,2998.88],"warm-working-source":[2690.81,2753.48,2699.65,2677.09,2655.05,2647.64,2632.62,2687.62,2668.93,2718.29],"retained-preparation-retry":[3442.16,3329.92,3339.98,3319.81,3406.67,3376.88,3349.52,3339.22,3373.28,3346.76]},{"fresh-workers":[3090.63,3088.73,3041.91,3065.16,3144.01,3074.2,3079.83,3084.55,3074.15,3079.94],"subsequent":[3057.14,3071.22,3069.77,3045.04,3054.69,3066.88,3052.05,3038.33,3060.02,3062.69],"warm-working-source":[2696.41,2722.72,2669.26,2689.74,2710.28,2673.29,2663.47,2685.23,2690.32,2670.02],"retained-preparation-retry":[3367.3,3333.94,3372.76,3353.46,3359.41,3346.44,3382.76,3403.54,3354.38,3400.31]},{"fresh-workers":[3109.72,3064.45,3069.76,3072.5,3155.05,3047.31,3040.8,3048.82,3051.91,3061.74],"subsequent":[3065.82,3063.74,3109.85,3415.33,3121.75,3080.92,3133.57,3181.76,3113.02,3080.43],"warm-working-source":[2747,2727.77,2710.42,2764.01,2716.12,2757.37,2864.12,2753.93,2746.56,2715.25],"retained-preparation-retry":[3657.77,3496.51,3484.92,3537.3,3442.01,3709.54,3637.37,3493.78,3449.86,3436.5]},{"fresh-workers":[3099.61,3064.09,3062.04,3078.53,3133.87,3020.45,3053.62,3041.68,3068.15,3023.64],"subsequent":[3024.38,3054.57,3038.38,3046.93,3025.71,3052.7,3055.06,3048.01,3052.54,3050.55],"warm-working-source":[2708.7,2789.61,2649.56,2613.37,2653.82,2615.77,2660.7,2642.74,2637.21,2614.37],"retained-preparation-retry":[3313.3,3324.57,3291.06,3283.88,3376.8,3366.97,3325.73,3333.26,3326.24,3328.14]}],
"depthWarmFreshMs":[[[647.8,593.8],[631.6,598],[599.4,618.4]],[[801.1,707.2],[652.7,605.8],[606.5,589.1]],[[746.8,671.1],[656.7,595.9],[597.5,571.6]],[[642.4,589.3],[644.7,593.5],[601.2,579]],[[637.9,587.5],[700.5,775.1],[603.1,572.8]],[[750.2,666.3],[653,605.6],[600.9,595.7]]],
"hdrCases":["images","curves","p95","curve95","refine","passed"],
"hdr":{"paced-fit-Exposure":[[40,40,51.4,51.4,17.6,0],[40,40,49.4,49.4,31.5,0],[40,40,50.9,50.9,16.5,0],[40,40,50.7,50.7,17.6,0],[40,40,52,52,17.8,0],[40,40,48.2,48.2,44.6,0]],
"continuous-fit-Exposure":[[7,7,99.3,99.3,15.4,0],[10,10,62.2,62.2,16.4,0],[10,10,72.5,81.8,17.2,0],[7,7,89,89,16.3,0],[7,7,109.3,109.3,16.4,0],[11,11,68.7,68.7,10.9,0]],
"paced-fit-Contrast":[[40,40,51.6,51.6,26.8,0],[40,40,43.6,43.6,16.7,0],[40,40,42.6,42.6,25.1,0],[40,40,51.8,51.8,18.2,0],[40,40,50.7,50.7,15.5,0],[40,40,46.5,46.5,25.7,0]],
"continuous-fit-Contrast":[[8,8,100.1,100.1,17.2,0],[11,11,80.2,80.2,16.8,0],[11,11,56.8,56.8,17.3,0],[8,8,73.8,73.8,10.7,0],[8,8,71.3,71.3,17,0],[11,11,82.4,82.4,10,0]],
"paced-fit-Highlights":[[40,40,51.3,51.3,17.1,0],[40,40,45.8,45.8,18.8,0],[40,40,46.4,46.4,14.9,0],[40,40,50.4,50.4,16.8,0],[40,40,51.7,51.7,17.9,0],[40,40,43.8,43.8,16.3,0]],
"continuous-fit-Highlights":[[8,8,81.9,81.9,17.2,0],[10,10,56.5,56.5,18.2,0],[10,8,67.2,57.3,16.8,0],[8,8,73.1,73.1,17.5,0],[7,7,97.2,97.2,17.4,0],[10,10,65.3,65.3,17.3,0]],
"paced-fit-Shadows":[[40,40,51.9,51.9,17.1,0],[40,40,43.9,43.9,18.3,0],[40,40,47.1,47.1,16.2,0],[40,40,51.9,51.9,16.9,0],[40,40,51.7,51.7,16.6,0],[40,40,43.8,43.8,17.7,0]],
"continuous-fit-Shadows":[[7,7,112.7,112.7,17.4,0],[10,10,65.1,65.1,17.4,0],[10,10,58.4,58.4,18.4,0],[8,8,81.3,81.3,16.9,0],[9,9,73.7,73.7,16.8,0],[10,10,56.4,58.4,17.1,0]],
"paced-fit-Whites":[[40,40,51.1,51.1,16.5,0],[40,40,43.1,43.1,15.1,0],[40,40,44.1,44.1,17,0],[40,40,52,52,25.1,0],[40,40,51.5,51.5,17.1,0],[40,40,42.5,42.5,17,0]],
"continuous-fit-Whites":[[8,8,72.8,84.2,16.9,0],[10,10,56.4,56.4,17.5,0],[10,10,65.3,65.3,16.6,0],[8,8,72.2,72.2,16.4,0],[8,8,96.8,96.8,16.5,0],[10,10,56,56,16.8,0]],
"paced-fit-Blacks":[[40,40,51.2,51.2,16.2,0],[40,40,42.7,42.7,16.2,0],[40,40,44,44,18.2,0],[40,40,51.9,51.9,18.2,0],[40,40,51.9,51.9,16.2,0],[40,40,43.6,43.6,18.9,0]],
"continuous-fit-Blacks":[[8,8,80,80,17.2,0],[10,10,80.4,80.4,16.3,0],[10,10,81.6,81.6,17.3,0],[7,7,105.9,105.9,16.6,0],[8,8,71.8,71.8,17,0],[10,10,63.6,63.6,16.9,0]],
"paced-fit-Temperature":[[40,40,50.1,50.1,17.4,0],[40,40,43.7,43.7,17.8,0],[40,40,42.9,42.9,33.4,0],[40,40,50.5,50.5,31.7,0],[40,40,50.7,50.7,33.4,0],[40,40,43.8,43.8,18.1,0]],
"continuous-fit-Temperature":[[7,7,103.8,103.8,17.2,0],[10,10,56.2,56.2,16.9,0],[10,10,55.8,55.8,16,0],[9,9,64.9,75.2,16.9,0],[8,8,76.2,76.2,17.6,0],[11,11,71.1,71.1,18,0]],
"paced-fit-Tint":[[40,40,51.7,51.7,16.8,0],[40,40,42.2,42.2,18.3,0],[40,40,44,44,16.4,0],[40,40,51.9,51.9,18.7,0],[40,40,51.7,51.7,15.9,0],[40,40,43.8,43.8,17.4,0]],
"continuous-fit-Tint":[[9,9,75.1,75.1,17.7,0],[10,10,54.7,54.7,17.3,0],[11,11,59.2,59.2,18,0],[9,9,73.9,73.9,15.2,0],[9,9,67.3,67.3,17,0],[11,11,59.3,59.3,16.5,0]],
"paced-100%-Exposure":[[40,40,35.1,35.1,17.9,0],[40,40,34,34,15.4,0],[40,40,35.4,35.4,16.7,0],[40,40,35.2,35.2,17.6,0],[40,40,35.2,35.2,16.2,0],[40,40,34.5,34.5,17.1,0]],
"continuous-100%-Exposure":[[12,12,64.8,64.8,16.6,0],[14,14,64.9,64.9,17.2,0],[15,14,65.7,57.8,14.9,0],[12,12,57.1,57.1,16.5,0],[14,13,56.9,56.9,16.9,0],[14,14,56.3,56.3,16.6,0]],
"paced-100%-Contrast":[[40,40,35.1,35.1,17.6,0],[40,40,35.5,35.5,26,0],[40,40,35.1,35.1,16.4,0],[40,40,33.9,33.9,18.2,0],[40,40,35.2,35.2,16.8,0],[40,40,35,35,17,0]],
"continuous-100%-Contrast":[[11,11,88.5,95.7,17.2,0],[14,14,59.3,59.3,17.6,0],[14,14,48,48,17.8,0],[13,12,55.5,55.5,16.6,0],[14,14,55.8,55.8,18.2,0],[14,14,56.1,56.1,18.2,0]],
"paced-100%-Highlights":[[40,40,35,35,18.9,0],[40,40,35.2,35.2,17.7,0],[40,40,35.3,35.3,18.7,0],[40,40,35.1,35.1,16.8,0],[40,40,35,35,19.5,0],[40,40,35.4,35.4,41.5,0]],
"continuous-100%-Highlights":[[12,12,57.2,57.7,17.1,0],[14,13,58.6,58.6,17.9,0],[14,14,72.6,72.6,15.3,0],[13,10,55.5,60.1,16.7,0],[12,11,90.3,90.3,17.3,0],[14,14,73.2,73.2,17.6,0]],
"paced-100%-Shadows":[[40,40,34.7,34.7,16.3,0],[40,40,34.8,34.8,41.7,0],[40,40,35.5,35.5,17,0],[40,40,35,35,15.6,0],[40,40,35.1,35.1,15.5,0],[40,40,35.4,35.4,33.2,0]],
"continuous-100%-Shadows":[[12,12,90.1,90.1,15.1,0],[14,14,67.2,67.2,18.7,0],[15,14,48.7,48.7,17.6,0],[12,11,79.9,79.9,17.7,0],[13,13,56.4,56.4,17.7,0],[14,14,55.9,55.9,17,0]],
"paced-100%-Whites":[[40,40,35.3,35.3,15.1,0],[40,40,34.1,34.1,41.6,0],[40,40,35.4,35.4,19.2,0],[40,40,33.9,33.9,26.6,0],[40,40,34,34,17.1,0],[40,40,34.6,34.6,17.2,0]],
"continuous-100%-Whites":[[12,12,56.2,56.2,11.1,0],[14,14,47.6,47.6,17.3,0],[14,14,70.5,70.5,17.1,0],[14,13,55.7,55.7,17.7,0],[12,12,76.4,86.9,15.5,0],[14,14,62.2,62.2,17.4,0]],
"paced-100%-Blacks":[[40,40,34.5,34.5,18.1,0],[40,40,34.5,34.5,17.4,0],[40,40,35.2,35.2,17,0],[40,40,35.4,35.4,16.4,0],[40,40,35.1,35.1,14.5,0],[40,40,35,35,17.5,0]],
"continuous-100%-Blacks":[[12,12,83.7,91,16.5,0],[14,14,70.9,70.9,14.7,0],[14,14,47.5,47.5,17.3,0],[11,10,91.8,91.8,16.6,0],[13,13,55.4,55.4,17.2,0],[14,14,48.3,48.3,14.9,0]],
"paced-100%-Temperature":[[40,40,33.9,33.9,16.8,0],[40,40,34.2,34.2,17.9,0],[40,40,34.1,34.1,23.8,0],[40,40,35.4,35.4,39.8,0],[40,40,33.8,33.8,15,0],[40,40,34.2,34.2,35.4,0]],
"continuous-100%-Temperature":[[12,12,56.3,56.3,16.9,0],[15,14,48.8,48.8,16.7,0],[14,14,48.8,48.8,17,0],[13,13,56.2,56.2,18.6,0],[14,14,48.1,48.1,17.8,0],[15,15,47.1,47.1,17.9,0]],
"paced-100%-Tint":[[40,40,35,35,18.2,0],[40,40,34,34,16.1,0],[40,40,35.5,35.5,17,0],[40,40,35.1,35.1,16.7,0],[40,40,35,35,18.2,0],[40,40,35.3,35.3,17.3,0]],
"continuous-100%-Tint":[[12,12,80.6,85,17.8,0],[14,14,48,48,17.4,0],[14,14,65.6,65.6,17.8,0],[14,14,55.2,55.2,17.4,0],[13,12,73,73,16.9,0],[14,14,62.8,62.8,16.1,0]]}}
```
