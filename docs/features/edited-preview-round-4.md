# Edited RAW feedback on the M4 Pro — PR #252, round 4

**Hold the merge.** The biggest win is getting back to full-resolution editing sooner. On the heavier of the two eight-mask Sony RAWs, the normal, editable image arrived **2.44 s earlier**. Moving Exposure over a feathered range mask gave 19 more matching updates in the same 288 changes. Once the delayed Depth projection arrived, the next radius adjustment was visible without waiting for native replacement. At 100–300 ms per unfamiliar RAW the editor still missed every departure.

The forced P3 → sRGB change now produced the right edited image and histogram in **215–474 ms**, before native release, instead of missing the two-second observation window. That is not seamless. The two physical post-HDR diagnostics still failed continuous handoff with **150 and 223 ms blank**. The first full-size HDR export also missed its gate, and the continuous HDR slider test is still far below its image and curve requirements.

Measured on 22 December 2026 on one Mac. Before: [`e4ffedb`](https://github.com/VaclavKlima/Irodori/commit/e4ffedbaffcf4e317ffea5e02ad53945ddd50813). Measured production code and matched observer: [`205a0c6`](https://github.com/VaclavKlima/Irodori/commit/205a0c6146b7cb3b7429f075e6f0d6f1a0c9b208). Later commits concern separate functional tests and documentation; they do not change the measured application or benchmark observers. [PR](https://github.com/VaclavKlima/Irodori/pull/252) · [Review](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6464885616) · [Scope](https://github.com/VaclavKlima/Irodori/issues/46)

[Seven findings](#review-dispositions) · [Native work](#native-preparation-and-cache-trade-offs-a) · [Profile and Depth trials](#profile-continuity-and-cold-depth-handoff) · [Image quality](#image-quality-and-identity) · [HDR burst](#hdr-input-gates) · [Independent benchmarks](#independent-benchmark-gates) · [Verification](#verification-and-open-failures) · [Reproduce](#reproduction-on-a-mac) · [Paired data](#matched-foreground-series)

## What changed for a photographer

Times are milliseconds; lower is better except for throughput and counts. These are differences of medians unless noted. [The detailed comparisons](#matched-foreground-series) give the sample ranges and **each paired difference** separately. D, for example, gained 3.70 updates/s by the first measure, 3.80 by the median of the three paired changes. Product goals are not substitutes for the benchmark gates.

| Workload and metric                           |  Before |   After | Absolute | Relative | Interpretation                 |
| --------------------------------------------- | ------: | ------: | -------: | -------: | ------------------------------ |
| Sony RAW D, matching Exposure updates/s       |   20.10 |   23.80 |    +3.70 |  +18.41% | 6.20/s below 30                |
| D, input to visible p50                       |   59.90 |   55.25 |    −4.65 |   −7.76% | Matching inputs only           |
| D, input to visible p95                       |   74.85 |   61.85 |   −13.00 |  −17.37% | 28.85 over 33                  |
| D, reversal                                   |   85.35 |   66.85 |   −18.50 |  −21.68% | All three pairs better         |
| D, worst gap                                  |    75.0 |    78.4 |     +3.4 |   +4.53% | Worse maximum; median gap fell |
| D, last input to normal                       |   263.6 |   267.2 |     +3.6 |   +1.37% | Mixed                          |
| WB, Fit input to visible p50                  |   66.65 |   58.70 |    −7.95 |  −11.93% | More matches as well           |
| WB, 100% input to visible p50                 |   34.70 |   32.60 |    −2.10 |   −6.05% | p95 still 40.7                 |
| WB, 100% release to first final               |    12.5 |    21.3 |     +8.8 |  +70.40% | Slower in every pair           |
| New eye combination, first correct Fit        |   235.1 |   216.3 |    −18.8 |   −8.00% | Not native                     |
| Known eye, exact GPU                          |   25.15 |   24.30 |    −0.85 |   −3.38% | Mixed                          |
| Six edited RAWs, first correct HDR Fit        |  764.00 |  742.65 |   −21.35 |   −2.79% | 242.65 over 500                |
| Six edited RAWs, warm HDR return              |   68.30 |   60.35 |    −7.95 |  −11.64% | 27.35 over 33                  |
| Rapid SDR, cold correct before departure      |    0/30 |    0/30 |        0 |      N/A | Still blocked by preparation   |
| Rapid SDR, warm correct before departure      |   30/30 |   30/30 |        0 |       0% | Latency went up 1.4 ms         |
| Eight masks, first correct Fit                |   788.7 |   797.6 |     +8.9 |   +1.13% | 297.6 over 500                 |
| Same edit, native publication                 | 11295.8 |  8859.9 |  −2435.9 |  −21.56% | 6859.9 over 2000               |
| Different eight masks with saved Depth, Fit   |   936.9 |   929.1 |     −7.8 |   −0.83% | 429.1 over 500                 |
| Same saved Depth edit, native publication     |  7713.1 |  6264.8 |  −1448.3 |  −18.78% | 4264.8 over 2000               |
| Depth focus, last input to normal             |  6924.3 |  5800.4 |  −1123.9 |  −16.23% | 3800.4 over 2000               |
| Depth radius, last input to normal            |  6812.2 |  5741.6 |  −1070.6 |  −15.72% | 3741.6 over 2000               |
| Ordered 16, local Exposure to normal          |  1227.6 |  1332.4 |   +104.8 |   +8.54% | Slower in every pair           |
| 24 MP raster, three Texture layers to normal  |  5974.5 |  4687.7 |  −1286.8 |  −21.54% | Final feedback 16.8 → 25.2     |
| MCP, last call to visible normal              |  2628.6 |  2339.9 |   −288.7 |  −10.98% | Not a tool round trip          |
| Prepared SDR agent export                     | 5605.42 | 4965.94 |  −639.47 |  −11.41% | Identical file                 |
| Independent GPU RAW preview, uncorrected      | 2272.82 | 2102.14 |  −170.68 |   −7.51% | 15% gate passed                |
| Independent GPU RAW preview, lens corrections | 2081.44 | 1866.00 |  −215.45 |  −10.35% | Faster than corrected CPU      |
| Original-size HDR, fresh-worker median        | 3165.61 | 3393.71 |  +228.10 |   +7.21% | Regression                     |
| Original-size HDR, fresh-worker p95           |  3849.0 |  4540.0 |   +691.0 |  +17.95% | 540 over the gate              |
| HDR Fit Exposure, continuous images / curves  |   7 / 7 |   7 / 7 |    0 / 0 |       0% | Each 23 short of 30            |
| HDR Fit Exposure, paced image p95             |    60.3 |    51.0 |     −9.3 |  −15.42% | 18 over 33                     |

### How to read the trade-offs

- **D improved; the whole drag population did not.** For D the slowest new drag (22.6/s) beat the fastest old one (20.2/s). The live count rose 94 → 113. Four → six of six cleared 20/s with gaps under 100 ms; zero met 30/s with p95 ≤33 ms. The same 88 tiles, 1,487,200 computed texels and mip 2 were used. Median completed-frame duration fell 48.0 → 39.8 ms, but observed queue delay rose 4.3 → 8.1 ms. The independent pass timings below help separate work from waiting.
- **Do not extrapolate D to other controls.** D plus focus and radius moved 214 → 228 matches out of 417. Across all 126 drags per build, including 114 raster cases, the count fell 2908 → 2860 of 3603, and the number meeting both 30/s and 33 ms fell 93 → 91. The 20/s and 100 ms count rose 117 → 118. C passed all six drags on both builds; worst silence increased 46.1 → 83.1 ms. No stale samples in these drags. Hidden samples were not zero on A, B and the active and neutral raster sweeps. C and D had zero measured blank time. For Depth, radius p95 rose 21.6 → 22.4 ms, focus throughput fell 52.98 → 51.24/s and peak sampled focus working sets rose 181.84 MiB. The benefit there is earlier native completion, not a general increase in live speed.
- **Fit buys visibility, not free processing.** The non-Depth worker spent 398 ms on the candidate Fit. Versus its own no-hint run, native completion was 434.0, 591.5 and 684.2 ms later. With saved blur the costs were 933.8, 312.8 and 190.5 ms. The first enabled range after native moved 11305.9 → 8871.2 and 7737.9 → 6273.8 ms. The two recipes are not interchangeable. On the heavier stack, request reply to native actually **grew** 1371.6 → 1478.9 ms, including a 611.7 → 692.2 ms draw. Most of the win happened **before** the reply.
- **The critical path is still full-size processing.** Non-Depth Detail, crop and mask worker medians fell by 367, 821 and 1373 ms. Sensor unpack was 103 → 107 ms. The field step evaluated 140 anchors across five Texture roots instead of a fixed 485; the other recipe used 80 across three instead of 291. Neither cold path depended on a warm field hit. On the 16-root local edit both arms hit the field and missed the prefix. Plane writes went from 41.8 to 148.5 ms while composition changed 224.5 → 215.8 ms. The slower write coincides with the 105 ms normal-quality regression, but that is not proof of cause. No disk or driver cache was flushed.
- **Release clocks matter.** None of the twelve WB sweeps already had the final value visible at release. Fit live matches went from 58/96 to 67/96; 1:1 stayed at 93/96. Final value 8250 K, saved revision 1 in both zooms, generation 3; the second sweep ended on the existing value. At 1:1 the +8.8 ms initial-final regression was larger than the +1.2 ms change to normal. The old polling-based release estimate is not comparable.
- **An agent action is not a displayed frame.** Each chain had 22 timed local calls, cursor 13 at revision 23, a rejected stale write and a manual change to revision 24. Only revisions 1 and 23 were observed as matching normal presentations during the chain in each run, not all intermediate writes. The median tool plus read was 22.81 → 22.34 ms. Read p95 worsened 33.13 → 35.59 ms. Final manual input to native was 2444.5 → 2145.1 ms. All six warm and six forced-fresh resized SDR files matched.

## What changed and why

The expensive operation isn't always the one under the pointer. A control can commit, the next control can receive input and the photo can still be waiting for its last full-resolution source. This round uses three different clocks: a matching image **during** input, the first visible **final** value and the normal, editable result. A photograph that was merely held on screen is not a new update.

### First results and rejected integration

The initial paired build, `f77dbb599b67422633233078246bd40aaf6dcfe2`, passed 18 of 19 in **each** of `trial-g1`, `trial-g2`, `trial-g3`; `base-g1`–`base-g3` passed 19 each. All six rapid runs (`base-r1` through `trial-r3`) passed. The new combined Depth race passed in development but the ordinary focus drag failed the earlier-feedback gate and counted 722, 670 and 684 stale samples. All three isolated reruns also failed. On acknowledgment the hook issued a new gesture identity even though the submitted controls had not changed. The accepted recipe now keeps its existing receipt until new live input or native replacement. This is a production fix, not a change to the observer. Those six first runs are excluded from the final comparison and the whole series was repeated.

The first profile trial (`p4-display`) replaced the target in 238.6 ms. It also persisted an intervening HDR ramp result, changing the expected first post-ramp lookup to a disk hit (`p4-hdr`, also in isolation). Retargeted frames are now expressly transient. `p5-hdr` and the forced eye test then passed. A post-HDR `p5-sdr` diagnostic still saw 196.9 ms without the image during a capability change and failed the stricter continuous-handoff and capture checks. The independent physical-profile control passed. These failures are not counted as passes or pooled with the final cold samples.

In the preceding `p4-sdr` test the old target was P3 and the new one sRGB. About 135 ms elapsed without either canvas, then the image returned before the curves. The transition therefore failed even though it was shorter than the multi-second symptom. In `p5-sdr` the profile stayed sRGB but the generation changed. The provisional-eye pilot `p2-lookup` timed out before it established a speculative request. The controlled two-root case with explicit selection and the live editor reached the lookup in `p3-lookup`. A timeout before the lookup does not demonstrate that the lookup did no work.

### Review dispositions

| Thread                                                                                          | Reproduction on `e4ffedb`                                                                                                                                                                                                  | Change and verification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [1. Profile continuity](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5021046126) | `before-hdr` → `before-switch` lost image and curves; `before-stable` passed. Holding the only native reply left the new target absent at the two-second observation limit.                                                | `gpu/interactive-fit.ts`, `preview-worker.ts`, `preview-process.ts`, `full-previews.ts` and `index.ts` separate monitor conversion from the native job. Retain the already composed reduced linear texture briefly. Replace only the target conversion, histogram and blit. Revalidate source, token, revision, target generation, byte count and hash. `useEditedView.ts` keeps transient redisplays off disk. The forced test verifies actual canvas configuration and graph visibility with native independently gated. See the transition table.                |
| [2. Consecutive Depth](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5021046138)  | The warm control passed and the old cold control waited 7.84 s. With both waits held, neither radius move drew. Escape returned no image. The first run counted 1,017 blank samples and the isolated repeat counted 1,077. | `useDepthPhotoDraft.ts` captures normal source identity before projection setup completes. Its lifetime follows photo, draft, grid, revision, corrected strokes and geometry, processing and display. An old generation cannot draw. The control-only successor may project the accepted recipe while the native reply is missing. `masked-preview-confirmation-ui.spec.ts` requires both fenced moves, restoration to the accepted radius and the last request surviving the late reply.                                                                           |
| [3. Backing extent](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5021046153)     | `red-cache` accepted inconsistent metadata. `base-recovery` logged a failed edited-view save when the measured DPR changed during the held native readback.                                                                | `hdr-presenter.ts` snapshots viewport, DPR, physical backing and target; it rejects stale submissions and enqueues a redraw when no newer one is waiting. `hdr-presentation-cache.ts` checks actual texture dimensions on transfer and acquisition. Simulated 1142×647 controls include 1, 1.25 and 2×, both bad directions and real fenced GPU readback in a 1142×942 window. No external monitor result is inferred.                                                                                                                                              |
| [4. Damaged parent](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5021046161)     | A single byte replaced in the same-length `linear.f32` failed both the request **and** the retry, including in isolation.                                                                                                  | `working-assets.ts` and `processing/hdr-processing.ts` distinguish proven content damage from resource, I/O and GPU faults. A typed worker reply is accepted only for that full job’s pre-Depth key. `withDepthParent` quarantines the selected entry while existing leases drain. No automatic retry or second equivalent backend. The test keeps a pin, checks a valid sibling, performs another edit and compares the rebuilt chain to a fresh sensor render.                                                                                                    |
| [5. Opposite eye](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5021046172)       | `red-look` received `null` for both a provisional entry and a true miss. That let speculation start an idle job.                                                                                                           | The serialized `EditedViewCache` lookup distinguishes a metadata hit before opening the body. `usePreviewLookahead.ts` stops before texture creation, coverage or idle processing. No speculative body bytes or upload, no LRU promotion. An actual read still verifies the file. `full-previews.spec.ts` exercises unavailable files, replacement, exact and absent entries; `hdr-presentation-cache-ui.spec.ts` exercises the consuming hook with a real selected eye and an injected provisional metadata reply. No wall-clock saving inferred from a job count. |
| [6. Browsing](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5021046183)           | Cold 100–300 ms dwell was shorter than the first useful edited view. The original pressure case did not say what would happen with files already visited.                                                                  | `rapid-raw.helpers.ts` separates cold, preseeded, warm and prediction-permitted laps, direction reversals, actual viewport limits and 1:1 inspection. It includes a real-screen branch at and over 48 MiB. This Mac cannot enter it: 1800×1063 logical work area, 658×121 consumed by panels and bars. The 1536×1024 and 1537×1024 at 2× results are deterministic geometry checks only. Scaled views remain provisional. See the rejected trial below.                                                                                                             |
| [7. White balance](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5021046198)      | The previous stop time included Playwright’s polling delay. Repeating a sweep at 100% can be a no-op, not another revision.                                                                                                | `editor-mcp-raw.spec.ts` records the first matching final after the GPU queue and a visible RAF, checking source, target, serial, value and revision. It separates already visible, first visible final and normal; compares the saved state; then checks that an additional 250 ms before reading changes **nothing**.                                                                                                                                                                                                                                             |

### Native preparation and cache trade-offs (A)

The `base-observe` non-Depth timeline had a 1,162 ms full-source round trip (including Fit), 2,629 ms Detail, 2,336 ms crop and 3,637 ms ordered worker job. Ordered composition accounted for 3,048 ms of that last job. Total preparation was 10,044 ms; the renderer published native at 11,597 ms. The clocks locate the priority much more precisely than a single “RAW decode” label.

- `masked-texture.mjs` first reduces the support of the two bands that actually interpolate the 97 reference anchors. Each workgroup ORs a four-word bitset. It includes guard anchors on both sides of each pair. The existing status readback supplies the union. Only anchors with **zero contribution everywhere** can be skipped. The contributing passes retain the original arithmetic, order, whole-plane halo and cancellation checkpoints. A root still sees the entire preceding result, including point, inversion, edge and range controls. No spatial bounding box is inferred from a gradient or from the visible crop.
- One Metal microtest used the production Texture owner, fixed −28 amount, 0.8 coverage, signed samples and varying alpha. For the 4771×3622 positive input the full 97-anchor preparation took 448.27, 449.10, 448.20 and 444.88 ms; the 22-anchor case 133.61, 143.52, 131.45 and 135.47 ms. On the 1537×1023 signed input 55 anchors were needed. All four outputs in both arms of each size, including a 137×53 sparse case, matched byte for byte. These generated inputs isolate the operator; they are **not** opening times. Real cold runs report evaluated anchors and inclusive field work. Changes of amount can still reuse a validated field. A changed entering prefix cannot.
- `compensated-scalar-wgsl.ts` retains the established subnormal decomposition and passes normal and signed-zero binary32 values through a bit-observable boundary. In isolated Metal tests of 32 repeated 256² crop dispatches, median 46.53 → 16.60, 46.80 → 16.69 and 59.17 → 21.50 ms (seven samples each). The integer guard preserved all compared words. An alternative runtime-zero XOR took only 2.76, 2.78 and 3.52 ms, but **changed 18 words** on the rotated partial-alpha case. Rejected.
- Detail still validates the original source and the detached tile’s required layout, but no longer scans that unchanged copy a second time when packing the noise pass. A trial mapped four 64-row tile results at a time in the existing staging allocation. The independent seams, partial widths and alpha checks passed. However, the observed Detail spans of 2.95, 2.78 and 2.77 s did not beat the single-tile controls (2.53–2.68 s in the preceding trials). Removed. This was not a randomized comparison.
- Verified HDR parent reads now go directly into the admitted destination, authenticating each 64-row strip and the complete digest. The pre-Depth hit still pays full native file I/O, hash verification and GPU upload. No extra full-resolution image is saved on a cold miss. The source-stage table compares reuse against **that same arm’s** fresh render.

### Display and native ownership

The worker holds at most one composited reduced Float32 texture (≤32 MiB), not a full-resolution frame. A random lease names it until presentation, departure, replacement, worker shutdown or a 20 s expiry. The target change can arrive before the first offer. Main checks the current generation on receipt as well as on display change and allows one conversion in flight; only the latest pending generation follows it. A new monitor pass uses an isolated Dawn device so concurrent RAW/mask error scopes remain unambiguous. The temporary file is charged to the preview budget and removed after transfer. A texture is retained only with spare policy headroom. The optional redisplay envelope is bounded at 768 MiB host and 512 MiB GPU, including the borrowed plane, padded staging, target surface, queue and bridge allowances; it is a conservative admission charge, **not** measured use. A target-specific GPU/disk lookup remains available on a miss. Without a usable lease or an authorized cached view the editor must wait for native rather than use wrong-profile pixels. The cache and display projection never supply analysis, export, the 1:1 source or a camera JPEG.

The existing `useFullPreview` source cycle already excludes same-mode primaries changes. The worker now handles the missed one-shot offer. `matchingFit` in the renderer also checks the viewport, DPR, profile, generation, peak, headroom and output policy before accepting a replacement. A change that actually requires a different source mode is outside this same-mode fix. The deliberate test counts wrong photo or revision immediately; for the retiring display generation it allows the original 50 ms notification window. It checks the three graph paths on the authorized 65,536-sample preview and the GPU canvas profile, not a second independent calculation of all the histogram bins.

### Reference Metal work (B)

Case D changes global Exposure over a feathered range mask. It has **no prepared Texture overlay**. The production variant keeps `linear64`, the selected mip, original tile checkpoints, the existing signed-zero/subnormal rounding guard and the compensated reference equations. `scripts/generate-aces.py` now emits an exact shortcut for a product residual. When both operands are normal and the product unit is normal, the signed residual fits exactly in 24 bits. Its binary scale can move the exponent directly. The full integer/subnormal path covers the rest. The experimental interactive approximation is not enabled.

Using 88 jobs of 130×130 texels on native Dawn Metal, the original masked kernel took 34.97 ms at the sRGB median, the new residual 29.67 ms (−5.30 ms, −15.16%). Nine post-warmup samples ranged from 34.74 to 35.19 and 29.33 to 30.03 ms. P3 medians were 35.05 → 29.51; Rec.2020 34.83 → 29.40 (three each). The corresponding output hashes agreed. Removing the transform entirely in an **unshipped diagnostic** took 0.44 ms at sRGB; the unmasked reference took 35.15 ms. This points to transform arithmetic, not a measurement of bus bandwidth. Rewriting the existing rounding branch alone took 35.18 ms, a shorter residual packing branch 33.90 ms and combining both optimizations 29.70 ms. Only the better single change shipped. New programs can have expensive first compilation; steady tile time is not startup time.

For prepared Texture, a prototype selected parent or composed linear RGB before a single display transform, with a coverage stripe over about 35% of the grid, preserving the original halo coordinates and status checks. It took 47.59 → 35.05 ms in sRGB, 47.51 → 34.87 ms in P3, and 47.28 → 34.93 ms in Rec.2020. **All three hashes changed.** This failed the exact compatibility requirement even though the timings were promising. The production two-pass selection, zero-union behavior, alpha, Before/Split, clipping and histogram, validation status and rollback were retained. No credit for this experiment is assigned to D.

### Directional trial (C)

`p6-rapid`, `p6-rapid2` and `p6-rapid3` tried one cancellable adjacent lookup after 65 ms of confirmed selection instead of waiting for native and then 1,100 ms. The trial could borrow a bounded, authenticated provisional body for 400 ms under the exact output key. It never synthesized an unverified photo. The warm control showed all ten photos in each lap. Enabling the trial also showed ten. Per lap, nonempty reads increased from 9 to 14 and transferred bytes from 175,443,264 to 272,911,744 (+97,468,480, +55.56%). Reversals and evictions made much of that work redundant. **Rejected:** no additional visible photos and a clear transfer cost. A disk-only predictor cannot create a missing RAW rendition in 100 ms. The ordinary adjacent path remains conservative and exact only.

### Benchmark, color and recovery (D)

- The forced-profile eye test failed on the untouched build and its isolated retry. Chromium exposed physical P3 even with `--force-color-profile=srgb`. Explicit forced sRGB now limits the reported target; ordinary monitor probes still use actual capabilities. The real-profile eye experiment remains separate.
- The old Exposure driver required `webgl2` even when the real RAW was `webgpu-hdr`. Temperature waited on a removed “Shadow clipping” button. The new driver selects the actual color tool and waits for the current route’s visible completion. The original latency ceiling stays 33 ms. The WebGL path still has its own check.
- At neutral sample 407, the independent SDR red reference was 0.2794997890. Canonical Float32 gave 0.2794997990; the experimental path gave zero. The experimental check and failure are retained. The compensated path and independent color gate are separate.
- The gain-map JPEG is not a constant decoded plateau on this codec. There were four red levels from 3.908203125 to 4.08984375 in the aperture; the center was 4.02734375. A direct, independent 192-tap integration of the decoded footprint gave 3.9998766571 and the GPU 3.9998764992. The exact equality assertion still fails. Continuing past that failure also exposed a re-encoded value of 3.92578125, outside the existing tolerance. No policy was changed to silently flatten the signal or accept that error.
- The scaled Retouch test found 1.000000238418579 instead of 1 in a fully covered solid red channel. `gpu/retouch.ts` preserves the exact SDR transfer endpoint. This is not a clamp of signed or HDR values. The pixel identity changes for affected SDR repairs, independently of the persisted repair schema. The original exact check and protected-word checks remain.
- The stable Retry GPU control passed originally; changing the target during recovery triggered “HDR presentation resource policy is already frozen.” `PhotoPreview.tsx` now binds the policy once per presenter, including when its first bind is an independently admitted source. Real device destruction still produces an explicit error and Retry GPU. The separate historical CPU recovery proposal is not the shipped behavior.

### Agent and export (E)

The isolated ten-second MCP test sends local tool calls against the same frozen Sony ID while navigating to a raster and back. It checks stale-revision rejection, Undo/Redo, revision, cursor, final settings and a later manual edit. A tool return, reading state and a visible matching normal application are separate observations. Superseded intermediate revisions and edits on an unselected photo need not present individually. There is no model/network timing here. Each sequence exports a quality-100 SDR JPEG, 640 px longest edge, without metadata, from the warm source and again after restart and cache removal.

The original fresh-worker run’s first GPU setup was 431.97 ms versus a 57.36 ms series median; the earlier review’s 1,454 ms setup was not the control. `point-renderer.ts` now overlaps independent table preparation with compilation after admission. Both must settle before error cleanup or use. There is no persistent export child, cross-job texture, speculative prewarm or change to the encoder. “Fresh” means a fresh worker, not a guarantee of cold OS or Metal caches. See the first-file and all-file rows separately.

**This did not fix cold HDR export.** On the first candidate file, GPU initialization rose 432 → 858 ms, rendition 1462 → 1758 ms, and encoding 1388 → 1610 ms. Even over ten files median HDR encoding rose 1070 → 1332 ms. Median GPU setup and tile times fell 57.36 → 52.41 ms and 835 → 716 ms. The two measured p95 values are each the slowest of ten. The isolated retry at 3218.61 ms p95 (first GPU setup 50.52 ms, HDR encode 1108.04 ms) **does not replace 4540.00 ms**. The first run may include compilation of a new Metal program. Cache state was not controlled below the application and the codec’s time varied without a codec change. Neither effect can be apportioned reliably from one first file. A full-size working-source hit helped the median, not the p95. All twenty fresh-series files across both builds were 43,844,411 bytes, 5422×3622, non-progressive, 4:4:4. Equal lengths are not a claim of byte equality.

A separate Metal experiment compared compiling the two deferred point entry points one after another vs issuing both requests together. Four new device owners per arm, order ABBA ABBA, no image dispatch, unique diagnostic bounds above the real strip capacity to avoid a trivial cache hit. From pipeline request to both pipelines available: sequential 735, 616, 603, 601 ms; together 594, 595, 593, 596 ms. Median 609.5 → 594.5 ms (−15.0, −2.46%). This small compile-only difference cannot explain or close a 540 ms miss. I did not add more concurrency or overlap working-source creation with speculative allocations in a second process: the latter would require a new combined admission and cancellation contract. No startup cost was moved outside acceptance.

## Profile continuity and cold Depth handoff

For the physical sequence each arm launches a new SDR process immediately after its own six-file physical HDR lap. Build order is reversed for the second pair. These are transient-display diagnostics, not the matched stable SDR comparison. “Blank” sums the sampled intervals with neither main nor early surface visible between first Fit and native. The observer sees coarse phase changes, not continuously sampled luminance.

**The original continuous-handoff assertion still failed in both orders.** The previous build launched with P3 despite the forced sRGB switch, then changed to sRGB. It lost both canvases for 3113.7 and 3289.4 ms, and failed the native capture equality check across the transition. The candidate started and ended in sRGB but received a new capability generation. Both the edited Fit and its graph returned after 223 and 150 ms respectively, 459 and 219 ms before the transition to full resolution. Both native capture comparisons passed. Isolated stable launches had no observed handoff blank. Because the starting targets differ, a percentage speedup here would be misleading. A generation change still retires the former view; no pixels are relabelled to pass the check.

| Run            | HDR / SDR test  | First Fit ms | Native ms | Profile and generation      | Blank ms |
| -------------- | --------------- | -----------: | --------: | --------------------------- | -------: |
| trial-switch-b | passed / failed |        759.8 |    8806.9 | srgb 2 → srgb 3             |      223 |
| base-switch-b  | passed / failed |        788.6 |   11313.1 | display-p3 2 → srgb 3       |   3113.7 |
| base-stable-b  | passed          |        780.1 |   10844.3 | display-p3 2 → display-p3 2 |        0 |
| trial-stable-b | passed          |        770.3 |      8540 | srgb 2 → srgb 2             |        0 |
| base-switch-a  | passed / failed |        802.4 |   11374.5 | display-p3 2 → srgb 3       |   3289.4 |
| trial-switch-a | passed / failed |        781.2 |    8650.4 | srgb 2 → srgb 3             |      150 |

Deliberate foreground transitions independently withhold the native IPC reply. A missing new profile is a censored miss, not a 2000 ms completion. Depth starts the clock after focus acknowledgment and includes projection setup, polling and driver overhead. In this combined test the earlier reply stays held through the next two moves, Escape, another drag and the replacement; the stamp must survive a GPU fence and the next RAF.

The three matched P3 → sRGB changes each used one RAW request. Before: no authorized replacement in any window, repeated in isolation. After: all three matched the actual sRGB canvas at generation 3 and the histogram before release, 386.4 ms median to correct Fit, 367.3 ms median blank. Separately, zero of six requested radius updates completed on the frozen build. All six completed on the candidate in 14.7–17.0 ms (median 15.9) after projection setup. Every Escape restored the accepted value 14. No candidate blank or stale samples during these Depth gestures.

| Run          | Forced target     | New Fit ms | Blank ms | Requests / stale | Radius start ms | Visible moves                | Escape | Blank / stale samples |
| ------------ | ----------------- | ---------: | -------: | ---------------- | --------------: | ---------------------------- | ------ | --------------------- |
| base-delay1  | display-p3 → srgb |          — |   2009.3 | 1 / 0            |          908.87 | miss, miss                   | miss   | 1083 / 0              |
| trial-delay1 | display-p3 → srgb |      215.4 |    195.6 | 1 / 0            |          896.58 | 76 in 14.7 ms, 27 in 15 ms   | 14     | 0 / 0                 |
| base-delay2  | display-p3 → srgb |          — |   2005.7 | 1 / 0            |          895.29 | miss, miss                   | miss   | 1102 / 0              |
| trial-delay2 | display-p3 → srgb |      473.9 |    452.7 | 1 / 0            |          396.54 | 76 in 17 ms, 27 in 16.5 ms   | 14     | 0 / 0                 |
| base-delay3  | display-p3 → srgb |          — |   2007.4 | 1 / 0            |          916.25 | miss, miss                   | miss   | 1030 / 0              |
| trial-delay3 | display-p3 → srgb |      386.4 |    367.3 | 1 / 0            |          394.96 | 76 in 16.1 ms, 27 in 15.7 ms | 14     | 0 / 0                 |

### Pre-Depth source and forced-fresh controls

In each cell the timings compare verified parent and forced sensor path **on the same build**. A positive warm-minus-fresh difference means reuse was slower. These timings include blur completion and the rest of the source job, not just the parent read. The Retouch probe uses a real Sony sensor source with an isolated, generated repair. It is separate from the no-retouch case.

All 24 warm/fresh comparisons matched both the complete hash and all 57 strip hashes. Reuse avoids sensor work but does not reliably win on this fixture. Without Retouch, parent validation fell 235.35 → 230.12 ms. Parent median fell 8.9 ms (1.37%), but the new parent path beat its own fresh route only 2/9 times. The median of the nine warm-minus-fresh paired changes was +45.9 → +32.5 ms. With Retouch the **difference of medians** favors the new parent by 34.36 ms, yet its three direct differences were +70.35, +57.37 and −122.33 ms. The older three were +194.31, +26.21 and +62.63 ms. Do not infer a consistent reuse win from the one large saving.

| Workload        | Arm   | Parent median ms | Fresh median ms | Warm minus fresh / % | N and parent range | Parent validation ms | Equal complete / strip hashes |
| --------------- | ----- | ---------------: | --------------: | -------------------- | ------------------ | -------------------: | ----------------------------- |
| Depth           | base  |            650.1 |           601.4 | +48.7 / +8.1%        | 9: 604–689.6       |               235.35 | 9/9                           |
| Depth           | trial |            641.2 |           607.9 | +33.3 / +5.48%       | 9: 597.9–870.7     |               230.12 | 9/9                           |
| Retouch + Depth | base  |          1046.17 |          914.16 | +132.01 / +14.44%    | 3: 800.11–1108.47  |               268.94 | 3/3                           |
| Retouch + Depth | trial |          1129.29 |         1163.65 | -34.36 / -2.95%      | 3: 1063–1234       |               266.76 | 3/3                           |

## Image quality and identity

`base-color` and `final-raw` run the same `hdr-render-cache-gpu` witness against each source tree. The 67 × 17 native grid includes tile boundaries, black and near-black, negative and high-chroma values, varying alpha, the adjusted neutral from sample 407 and the committed regression inputs. Full coverage applies one local stop; Before uses the unmasked input. Each RGB result is checked against the independent Float64 CTL adapter built with `scripts/aces-reference.py`. The table shows maximum absolute error divided by `2e-6 + 2e-5 × abs(reference)` (limit 1), and the SHA-256 of all read-back Float32 RGBA words of the grid. Alpha must be exact. The separate outer/inner halo, nonfinite, prepared alpha and rollback checks still run.

| Display    | Peak | Masked | Max fraction before → after | Same RGBA SHA-256                                                  |
| ---------- | ---: | ------ | --------------------------- | ------------------------------------------------------------------ |
| srgb       |    1 | No     | 0.03341 → 0.03341           | `dd07a81062113b5e3b15e4e9d652918602a90c8a646d2341be49dc11eb330a55` |
| srgb       |    1 | Yes    | 0.05993 → 0.05993           | `bf9f5d31287a1e9934312e463047288b69297469d809300e0eb2af7c318332f1` |
| display-p3 |    1 | No     | 0.01852 → 0.01852           | `8c918a94e3067d02809701cae4aeb84a9d231b17a344d8fb255974483cd446b3` |
| display-p3 |    1 | Yes    | 0.07093 → 0.07093           | `b51f2c83c468b2e03ee18c3b774afc4829a6217e3725bc581ecd1a98e5f2a4ef` |
| rec2020    |   10 | No     | 0.06371 → 0.06371           | `f3536007966606abbbfc92e89b5bd86aaca57e309f1d0250da10c9a446336391` |
| rec2020    |   10 | Yes    | 0.26076 → 0.26076           | `03a5c82cf95d7ee38ad15174518594836ae944191b2cba65a9ef1a3de16b0006` |

The following are complete file or plane witnesses for the cold, edited RAWs. Each SHA-256 was identical across all six observations for that recipe. A derived cache key is not a pixel hash. The saved-Depth stack key varied across the six isolated catalogs; none of those keys was treated as a matching image. The source, parent, candidate and union content digests were invariant.

| Recipe         | Data          | SHA-256                                                            |
| -------------- | ------------- | ------------------------------------------------------------------ |
| cold-fit       | Source linear | `b73b85dbb484be2af6e2171544085544992fd111f0f7269c90ba1a28640a2382` |
| cold-fit       | Parent        | `bd7c5f45e4e8088a9865d7d5179b3923eb8e5683ea8794f12abdd346d322c9f2` |
| cold-fit       | Candidate     | `0bd7b88d6804fd84bc4144597ad49c6c9c98e526fd97ce7a6e3047fb853e74b6` |
| cold-fit       | Union         | `49ee3e1dda9431be4a1a68fdadac11a70ba88c6d145e18c1fbf6d42d31fa314f` |
| cold-fit-depth | Source linear | `7c88c4cf015d7eb5cf65d8b769206b40e618b5985a7e7256839aa01936bdd073` |
| cold-fit-depth | Parent        | `f3d39e16715c1474520f303b959fe7b66c6de0b823bddbf739e98b5b7ccf103a` |
| cold-fit-depth | Candidate     | `e2817f1c53915565c3ebe47181b0010b0523dba8b505b799a5e061fe01d07a61` |
| cold-fit-depth | Union         | `8237b85b86a17c8f97f85720813c6d6a2b1b7457e72180059ce644a4ef756fae` |

The two reduced-to-native RGB comparisons were 1.25 → 1.25 and 2.99 → 2.99 mean absolute capture codes, both below the existing limit of 8. This does **not** make the reduced image an exact source. The repeated drags produced 120/120 matching settled pixel witnesses, plus the separate focus and radius hashes. They do not prove every pixel in every workflow. The gain-map aperture and experimental precision failures below remain failures.

## Separate GPU timing run

Timestamp queries are diagnostic only. Both outputs were rebuilt with `VITE_IRODORI_HDR_GPU_TIMINGS=1`. Query pairs measure GPU passes; final tile is a subset of tile. The status mapping clock includes CPU scheduling and is not pure GPU validation time. Missing and dropped queries do not count as zero. Each row gives the median of available per-frame observations, N and spread; one diagnostic session per build, no confidence interval.

`base-timestamps` recorded 19 D queries, 17 complete and presented, last cumulative skipped-frame counter 17. `final-timestamps` recorded 20, all complete and presented, last counter 21. Neither reported dropped passes. D tile time fell from 38.21 to 32.08 ms. That leaves under 1 ms of a 33 ms budget before considering the offscreen pass, scheduling or visible presentation. No prepared overlay ran on D. The 32-tile cancellation checkpoints, source mip and amount of work did not change.

The prepared case is the first native presentation of the non-Depth eight-mask RAW. One complete presented frame and eight measured passes per arm, no reported skips or dropped passes. Serial, source and generation matched the native receipt. The base tile pass went 40.44 → 34.54 ms; the separate overlay went 13.83 → 11.80 ms. For diagnostics only, a read-only handle to the matching `mask-union.f32` was held from catalog publication and read after the test. The complete SHA-256 matched the ordinary union on each arm. **7,654,064 / 17,280,562 (44.29%)** weights were positive at 4771×3622. Two 2×2 maximum reductions, using the floor extents and absolute bits in `preparedMaskUnionMipShader`, gave **480,013 / 1,078,760 (44.50%)** at the selected 1192×905 mip. This measures union support, not a count of successful stores: alpha, Before and validation still apply. The 1,352,000 dispatched texels include halos and padding.

Diagnostic renderer SHA-256: `3bbb1f33f829ce6a70cd2ba5863fbc3ae441b03f1823e223f3f3fec22650f375` → `4f345f1ca0474bd85b169aee7e011ea7a98c648a76e3ab421c2949698701ee7c`. The ordinary build was restored and rechecked against its pre-run manifest.

| Case     | Metric         |  Before |   After | Δ / %           | N: min–max                                |
| -------- | -------------- | ------: | ------: | --------------- | ----------------------------------------- |
| D        | tileGpuMs      |   38.21 |   32.08 | -6.13 / -16.04% | 17: 37.55–51.51 → 20: 31.46–44.89         |
| D        | finalTileGpuMs |   10.29 |    8.55 | -1.74 / -16.91% | 17: 10.03–10.81 → 20: 8.45–9.31           |
| D        | overlayGpuMs   |       0 |       0 | 0 / N/A         | 17: 0–0 → 20: 0–0                         |
| D        | offscreenGpuMs |   10.62 |    8.62 | -2 / -18.83%    | 17: 10.16–10.94 → 20: 8.39–9.37           |
| D        | blitGpuMs      |    0.07 |    0.13 | +0.06 / +85.71% | 17: 0.07–0.2 → 20: 0.07–0.59              |
| D        | statusMapMs    |    11.2 |    9.35 | -1.85 / -16.52% | 17: 10.4–13.9 → 20: 8.8–13.9              |
| D        | jobs           |      88 |      88 | 0 / 0%          | 17: 88–88 → 20: 88–88                     |
| D        | texels         | 1487200 | 1487200 | 0 / 0%          | 17: 1487200–1487200 → 20: 1487200–1487200 |
| D        | sourceMip      |       2 |       2 | 0 / 0%          | 17: 2–2 → 20: 2–2                         |
| Prepared | tileGpuMs      |   40.44 |   34.54 | -5.9 / -14.59%  | 1: 40.44–40.44 → 1: 34.54–34.54           |
| Prepared | finalTileGpuMs |    7.08 |    5.83 | -1.25 / -17.66% | 1: 7.08–7.08 → 1: 5.83–5.83               |
| Prepared | overlayGpuMs   |   13.83 |    11.8 | -2.03 / -14.68% | 1: 13.83–13.83 → 1: 11.8–11.8             |
| Prepared | offscreenGpuMs |    5.64 |     3.6 | -2.04 / -36.17% | 1: 5.64–5.64 → 1: 3.6–3.6                 |
| Prepared | blitGpuMs      |     0.2 |     0.2 | 0 / 0%          | 1: 0.2–0.2 → 1: 0.2–0.2                   |
| Prepared | statusMapMs    |     7.7 |     6.3 | -1.4 / -18.18%  | 1: 7.7–7.7 → 1: 6.3–6.3                   |
| Prepared | jobs           |      80 |      80 | 0 / 0%          | 1: 80–80 → 1: 80–80                       |
| Prepared | texels         | 1352000 | 1352000 | 0 / 0%          | 1: 1352000–1352000 → 1: 1352000–1352000   |
| Prepared | sourceMip      |       2 |       2 | 0 / 0%          | 1: 2–2 → 1: 2–2                           |

## HDR input gates

The untouched driver stopped at the first continuous gate (Fit Exposure 7 images / 7 histograms, 6 / 6 in isolation). For the complete comparison the corrected driver ran on the frozen application (`before-burst`) and in the first registered candidate suite (`final-hdr-slider`). Same 45 opportunities, four inputs per RAF, five warmup opportunities, **30 images AND 30 histograms out of 40**, each p95 ≤33 ms, refinement ≤500 ms. A count of 30 is not a 30 FPS test. The negative control submitted serials 1 and 2 before a single paint, then 3 with a stale curve and 4 hidden. Only images 2 and 3, and only curve 2, were counted.

All times in ms. The two counts are images and curves. Image and histogram columns show median / p95, with changes for the p95. The last three clocks are timed input, last input to release, and release to normal. For the unpaced stream the original driver drains to the final value before it releases the slider. That drain is not live throughput. Each cell represents one run per arm; raw input cadence and matched sample counts differ.

| Zoom and control | Driver     | Matches       | Image p50/p95          | Δ p95 / %       | Curve p50/p95          | Δ p95 / %       | Timed input   | Drain       | Normal      | Gate        |
| ---------------- | ---------- | ------------- | ---------------------- | --------------- | ---------------------- | --------------- | ------------- | ----------- | ----------- | ----------- |
| fit Exposure     | paced      | 40/40 → 40/40 | 58.75/60.3 → 50.4/51   | -9.3 / -15.42%  | 58.75/60.3 → 50.4/51   | -9.3 / -15.42%  | —             | —           | 18 → 42     | Fail → Fail |
| fit Exposure     | continuous | 7/7 → 7/7     | 72.6/75.8 → 74.3/113.8 | +38 / +50.13%   | 72.6/75.8 → 74.3/113.8 | +38 / +50.13%   | 334.1 → 329.7 | 50.3 → 54.3 | 16.2 → 17.4 | Fail → Fail |
| fit Contrast     | paced      | 40/40 → 40/40 | 58.5/59.3 → 50.25/51   | -8.3 / -14%     | 58.5/59.3 → 50.25/51   | -8.3 / -14%     | —             | —           | 17.5 → 16   | Fail → Fail |
| fit Contrast     | continuous | 7/7 → 8/8     | 71.5/98.9 → 71/71.8    | -27.1 / -27.4%  | 71.5/98.9 → 71/71.8    | -27.1 / -27.4%  | 330.4 → 330   | 62 → 62.4   | 17.6 → 17.6 | Fail → Fail |
| fit Highlights   | paced      | 40/40 → 40/40 | 58.4/58.9 → 50.1/51.1  | -7.8 / -13.24%  | 58.4/58.9 → 50.1/51.1  | -7.8 / -13.24%  | —             | —           | 15.7 → 17.8 | Fail → Fail |
| fit Highlights   | continuous | 8/8 → 7/7     | 71.3/83.4 → 64.1/65    | -18.4 / -22.06% | 71.3/83.4 → 64.1/65    | -18.4 / -22.06% | 329.6 → 329.6 | 79.2 → 46   | 17.1 → 16   | Fail → Fail |
| fit Shadows      | paced      | 40/40 → 40/40 | 58.5/59.3 → 50/51      | -8.3 / -14%     | 58.5/59.3 → 50/51      | -8.3 / -14%     | —             | —           | 16.6 → 16   | Fail → Fail |
| fit Shadows      | continuous | 8/8 → 8/8     | 70.9/83.1 → 68.55/81.5 | -1.6 / -1.93%   | 70.9/83.1 → 68.55/81.5 | -1.6 / -1.93%   | 330.1 → 332   | 78.4 → 61.3 | 17.8 → 17.4 | Fail → Fail |
| fit Whites       | paced      | 40/40 → 40/40 | 58.2/59.3 → 50/50.9    | -8.4 / -14.17%  | 58.2/59.3 → 50/50.9    | -8.4 / -14.17%  | —             | —           | 15.7 → 17.2 | Fail → Fail |
| fit Whites       | continuous | 8/8 → 8/8     | 71.55/89.9 → 73/74.9   | -15 / -16.69%   | 71.55/89.9 → 73/74.9   | -15 / -16.69%   | 331.8 → 331   | 85.5 → 61.3 | 17.6 → 16.7 | Fail → Fail |
| fit Blacks       | paced      | 40/40 → 40/40 | 58.4/59.3 → 50.2/50.9  | -8.4 / -14.17%  | 58.4/59.3 → 50.2/50.9  | -8.4 / -14.17%  | —             | —           | 16.7 → 17.2 | Fail → Fail |
| fit Blacks       | continuous | 8/8 → 8/8     | 72.2/83.1 → 64.4/87.7  | +4.6 / +5.54%   | 72.2/83.1 → 64.4/87.7  | +4.6 / +5.54%   | 330.3 → 329.1 | 78.6 → 56.1 | 17.2 → 16.9 | Fail → Fail |
| fit Temperature  | paced      | 40/40 → 40/40 | 50.4/51.2 → 43.6/50.7  | -0.5 / -0.98%   | 50.4/51.2 → 43.6/50.7  | -0.5 / -0.98%   | —             | —           | 33.2 → 27   | Fail → Fail |
| fit Temperature  | continuous | 8/8 → 8/8     | 71.1/75.9 → 63.75/65.1 | -10.8 / -14.23% | 71.1/75.9 → 63.75/65.1 | -10.8 / -14.23% | 329.1 → 328.8 | 71.8 → 55.2 | 16.2 → 19.7 | Fail → Fail |
| fit Tint         | paced      | 40/40 → 40/40 | 58.2/58.8 → 50.05/50.6 | -8.2 / -13.95%  | 58.2/58.8 → 50.05/50.6 | -8.2 / -13.95%  | —             | —           | 17.3 → 18.2 | Fail → Fail |
| fit Tint         | continuous | 8/8 → 9/9     | 64.15/72.6 → 63.1/67.5 | -5.1 / -7.02%   | 64.15/72.6 → 63.1/67.5 | -5.1 / -7.02%   | 328.1 → 330.1 | 63.7 → 62.7 | 17.8 → 16.8 | Fail → Fail |
| 100% Exposure    | paced      | 40/40 → 40/40 | 41.5/42 → 33.6/34.1    | -7.9 / -18.81%  | 41.5/42 → 33.6/34.1    | -7.9 / -18.81%  | —             | —           | 16.4 → 17.3 | Fail → Fail |
| 100% Exposure    | continuous | 12/12 → 11/11 | 47.85/65.5 → 47.8/79.1 | +13.6 / +20.76% | 47.85/65.5 → 47.8/86.2 | +20.7 / +31.6%  | 331.7 → 330.8 | 44.1 → 28.7 | 17.3 → 17.1 | Fail → Fail |
| 100% Contrast    | paced      | 40/40 → 40/40 | 34/42.1 → 33.6/34.6    | -7.5 / -17.81%  | 34/42.1 → 33.6/34.6    | -7.5 / -17.81%  | —             | —           | 17.6 → 15.4 | Fail → Fail |
| 100% Contrast    | continuous | 11/11 → 14/14 | 48.6/91.2 → 47.1/54.5  | -36.7 / -40.24% | 48.6/91.2 → 47.1/54.5  | -36.7 / -40.24% | 328.9 → 331.3 | 38.3 → 44.4 | 17.4 → 17.4 | Fail → Fail |
| 100% Highlights  | paced      | 40/40 → 40/40 | 41.5/42.1 → 33.5/34.7  | -7.4 / -17.58%  | 41.5/42.1 → 33.5/34.7  | -7.4 / -17.58%  | —             | —           | 25.5 → 17.2 | Fail → Fail |
| 100% Highlights  | continuous | 13/13 → 12/12 | 46.7/55.1 → 47.6/55.7  | +0.6 / +1.09%   | 46.7/55.1 → 47.6/55.7  | +0.6 / +1.09%   | 329.5 → 330.9 | 37.6 → 36.6 | 18.4 → 17.7 | Fail → Fail |
| 100% Shadows     | paced      | 40/40 → 40/40 | 33.8/42.1 → 33.55/34.1 | -8 / -19%       | 33.8/42.1 → 33.55/34.1 | -8 / -19%       | —             | —           | 41.5 → 16.4 | Fail → Fail |
| 100% Shadows     | continuous | 12/12 → 14/14 | 47.05/90.8 → 46.9/49.6 | -41.2 / -45.37% | 47.05/90.8 → 46.9/49.6 | -41.2 / -45.37% | 332.1 → 330.5 | 43.8 → 44.4 | 16.6 → 17.4 | Fail → Fail |
| 100% Whites      | paced      | 40/40 → 40/40 | 40.75/42 → 33.6/34.7   | -7.3 / -17.38%  | 40.75/42 → 33.6/34.7   | -7.3 / -17.38%  | —             | —           | 41.2 → 18.5 | Fail → Fail |
| 100% Whites      | continuous | 13/13 → 12/12 | 47.8/54.8 → 47.4/78.5  | +23.7 / +43.25% | 47.8/54.8 → 47.4/85.2  | +30.4 / +55.47% | 330 → 330.2   | 46 → 29.2   | 17.5 → 17.1 | Fail → Fail |
| 100% Blacks      | paced      | 40/40 → 40/40 | 34.6/42 → 33.6/34.1    | -7.9 / -18.81%  | 34.6/42 → 33.6/34.1    | -7.9 / -18.81%  | —             | —           | 17.5 → 16.5 | Fail → Fail |
| 100% Blacks      | continuous | 13/13 → 13/13 | 47.7/49.9 → 47.4/49.8  | -0.1 / -0.2%    | 47.7/49.9 → 47.4/49.8  | -0.1 / -0.2%    | 330.7 → 329.7 | 37.3 → 29.4 | 17.1 → 17.5 | Fail → Fail |
| 100% Temperature | paced      | 40/40 → 40/40 | 33.7/34.5 → 33.6/34.1  | -0.4 / -1.16%   | 33.7/34.5 → 33.6/34.1  | -0.4 / -1.16%   | —             | —           | 16.7 → 17   | Fail → Fail |
| 100% Temperature | continuous | 12/12 → 14/14 | 47.55/54.4 → 47.5/55.1 | +0.7 / +1.29%   | 47.55/54.4 → 47.5/55.1 | +0.7 / +1.29%   | 331 → 331.6   | 36.3 → 44.6 | 17.2 → 17.3 | Fail → Fail |
| 100% Tint        | paced      | 40/40 → 40/40 | 41.45/42.1 → 33.45/34  | -8.1 / -19.24%  | 41.45/42.1 → 33.45/34  | -8.1 / -19.24%  | —             | —           | 25.3 → 16.5 | Fail → Fail |
| 100% Tint        | continuous | 12/12 → 13/13 | 47.85/78.9 → 46.5/65   | -13.9 / -17.62% | 47.85/78.9 → 46.5/65   | -13.9 / -17.62% | 330.1 → 330.8 | 37.8 → 27.9 | 17.2 → 15.3 | Fail → Fail |

In both continuous series, for every control the number of unique image serials equalled the image count. Each counted curve had its own matching image serial. All continuous gestures made one history entry. Fit Exposure’s first 40 timed opportunities took about one third of a second; the subsequent drain is included in the matches, not in the timed-input column.

The following independent one-second Exposure traces schedule at most one new value per available animation frame. A missed slot is not replayed later. Requested cadence, actual opportunities and distinct submissions differ. Post-release drain ends at normal presentation. Counts include the observed final drain, unlike an estimate of instantaneous FPS.

| Zoom | Requested | RAF opportunities | Input values | Images / curves | Drain ms    | Δ ms / %        | Image p50 / p95            | Curve p50 / p95            |
| ---- | --------: | ----------------- | ------------ | --------------- | ----------- | --------------- | -------------------------- | -------------------------- |
| fit  |     60 Hz | 121 → 120         | 60 → 60      | 24/24 → 28/27   | 66.5 → 49   | -17.5 / -26.32% | 60.35 / 77.5 → 55.7 / 65.9 | 60.35 / 77.5 → 53 / 61     |
| fit  |    120 Hz | 121 → 120         | 91 → 107     | 24/24 → 27/27   | 59.9 → 59   | -0.9 / -1.5%    | 60.15 / 68.9 → 52 / 66.2   | 60.15 / 68.9 → 52.1 / 66.2 |
| 100% |     60 Hz | 120 → 121         | 60 → 60      | 41/40 → 45/45   | 40.7 → 34.6 | -6.1 / -14.99%  | 35.8 / 52.8 → 36.8 / 49.9  | 35.8 / 52.8 → 36.8 / 49.9  |
| 100% |    120 Hz | 121 → 121         | 82 → 97      | 41/41 → 43/42   | 32.2 → 33.6 | +1.4 / +4.35%   | 35.5 / 43.7 → 35.5 / 44.2  | 35.5 / 43.7 → 35.5 / 44.2  |

## Independent benchmark gates

These use the first registered invocation of each arm, separate from the repeated gestures. The two corrected adjustment rows per control pair the new observer on the untouched build with the first registered candidate run; the original broken drivers cannot supply a comparable baseline. Singleton timings have one paired delta. No confidence interval is implied. Smaller is better for time and memory. Child timings can overlap and are not additive.

| Workload, cache              | Metric                |   Before |    After |       Δ |     Δ % | Before → after N: min–max                   | Verdict         |
| ---------------------------- | --------------------- | -------: | -------: | ------: | ------: | ------------------------------------------- | --------------- |
| Preview legacy               | Median ms             |  2298.71 |  2397.51 |   +98.8 |   +4.3% | 4: 2284.18–2337.08 → 4: 2308.24–2416.14     | Higher          |
| Preview cpu                  | Median ms             | 43567.23 | 44430.72 | +863.49 |  +1.98% | 4: 43260.85–43773.88 → 4: 43516.79–45264.31 | 15% pass        |
| Preview gpu                  | Median ms             |  2272.82 |  2102.14 | -170.68 |  -7.51% | 4: 2187.03–2321.05 → 4: 2019.06–2326.41     | 15% pass        |
| Preview cpu-corrected        | Median ms             | 43388.09 | 44424.79 | +1036.7 |  +2.39% | 4: 43210.79–43587.62 → 4: 43921.25–45130.79 | Higher          |
| Preview gpu-corrected        | Median ms             |  2081.44 |     1866 | -215.45 | -10.35% | 4: 2061.7–2094.64 → 4: 1730.88–2103.1       | Lower           |
| Preview legacy-cached        | Median ms             |    16.75 |     16.7 |   -0.05 |   -0.3% | 32: 11.4–22.4 → 32: 15.9–17.5               | Lower           |
| Preview cpu-cached           | Median ms             |     16.7 |     16.8 |    +0.1 |   +0.6% | 32: 16.5–18.7 → 32: 16.6–17.8               | Higher          |
| Preview gpu-cached           | Median ms             |     12.8 |     13.2 |    +0.4 |  +3.13% | 32: 8.1–16.7 → 32: 9.5–17.7                 | Higher          |
| Preview cpu-corrected-cached | Median ms             |     16.7 |    16.85 |   +0.15 |   +0.9% | 32: 15.6–20.5 → 32: 15.9–18.6               | Higher          |
| Preview gpu-corrected-cached | Median ms             |    13.15 |    13.25 |    +0.1 |  +0.76% | 32: 7.5–16.8 → 32: 8.9–17.8                 | Higher          |
| HDR navigation #1            | panP95Ms              |       23 |     18.7 |    -4.3 |  -18.7% | 1: 23–23 → 1: 18.7–18.7                     | Lower           |
| HDR navigation #1            | zoomP95Ms             |     18.5 |     18.1 |    -0.4 |  -2.16% | 1: 18.5–18.5 → 1: 18.1–18.1                 | Lower           |
| HDR pointer lock #2          | p95Ms                 |       18 |     19.1 |    +1.1 |  +6.11% | 1: 18–18 → 1: 19.1–19.1                     | Higher          |
| HDR horizontal warm #3       | p95Ms                 |     15.5 |     16.1 |    +0.6 |  +3.87% | 1: 15.5–15.5 → 1: 16.1–16.1                 | Higher          |
| HDR horizontal warm #3       | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat            |
| HDR horizontal warm #3       | refinementMs          |     16.8 |     16.2 |    -0.6 |  -3.57% | 1: 16.8–16.8 → 1: 16.2–16.2                 | Lower           |
| HDR vertical warm #4         | p95Ms                 |     15.2 |     17.6 |    +2.4 | +15.79% | 1: 15.2–15.2 → 1: 17.6–17.6                 | Higher          |
| HDR vertical warm #4         | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat            |
| HDR vertical warm #4         | refinementMs          |     16.5 |       16 |    -0.5 |  -3.03% | 1: 16.5–16.5 → 1: 16–16                     | Lower           |
| HDR drag warm #5             | p95Ms                 |     15.9 |     16.7 |    +0.8 |  +5.03% | 1: 15.9–15.9 → 1: 16.7–16.7                 | Higher          |
| HDR drag warm #5             | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat            |
| HDR drag warm #5             | refinementMs          |     16.7 |     18.3 |    +1.6 |  +9.58% | 1: 16.7–16.7 → 1: 18.3–18.3                 | Higher          |
| HDR horizontal cold #6       | p95Ms                 |     25.9 |     20.1 |    -5.8 | -22.39% | 1: 25.9–25.9 → 1: 20.1–20.1                 | Lower           |
| HDR horizontal cold #6       | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat            |
| HDR horizontal cold #6       | refinementMs          |     16.6 |     17.7 |    +1.1 |  +6.63% | 1: 16.6–16.6 → 1: 17.7–17.7                 | Higher          |
| HDR vertical cold #7         | p95Ms                 |     17.8 |     18.8 |      +1 |  +5.62% | 1: 17.8–17.8 → 1: 18.8–18.8                 | Higher          |
| HDR vertical cold #7         | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat            |
| HDR vertical cold #7         | refinementMs          |     16.8 |     17.1 |    +0.3 |  +1.79% | 1: 16.8–16.8 → 1: 17.1–17.1                 | Higher          |
| HDR drag cold #8             | p95Ms                 |     19.8 |     20.7 |    +0.9 |  +4.55% | 1: 19.8–19.8 → 1: 20.7–20.7                 | Higher          |
| HDR drag cold #8             | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat            |
| HDR drag cold #8             | refinementMs          |     16.8 |     16.8 |       0 |      0% | 1: 16.8–16.8 → 1: 16.8–16.8                 | Flat            |
| Corrected exposure           | Median ms             |     58.6 |     50.3 |    -8.3 | -14.16% | 60: 15–60.7 → 60: 16.6–51.8                 | One run per arm |
| Corrected exposure           | p95 ms                |     60.3 |       51 |    -9.3 | -15.42% | 60: 15–60.7 → 60: 16.6–51.8                 | ≤33 FAIL        |
| Corrected temperature        | Median ms             |     58.4 |     50.2 |    -8.2 | -14.04% | 60: 56.4–60.2 → 60: 48.3–52                 | One run per arm |
| Corrected temperature        | p95 ms                |       60 |     51.3 |    -8.7 |  -14.5% | 60: 56.4–60.2 → 60: 48.3–52                 | ≤33 FAIL        |

### Original size HDR export

Quality 100 original size, native encoder, no resizing or output sharpening in this workload. Ten files per series per build when complete. File p95 is nearest-rank; other rows are medians. `processMs` includes preparation and the worker; worker startup uses Node process age at job entry and is not the same as the parent’s OS spawn interval. `gpuMemoryBytes` is a logical allocation estimate. Encoder peak is process RSS, not system or GPU memory.

| Workload, cache            | Metric               |  Before |   After |       Δ |      Δ % | Before → after N: min–max                 | Verdict    |
| -------------------------- | -------------------- | ------: | ------: | ------: | -------: | ----------------------------------------- | ---------- |
| fresh-workers              | File p95 ms          |    3849 |    4540 |    +691 |  +17.95% | 10: 3117.43–3849 → 10: 3299.64–4540       | ≤4000 FAIL |
| fresh-workers              | File median ms       | 3165.61 | 3393.71 |  +228.1 |   +7.21% | 10: 3117.43–3849 → 10: 3299.64–4540       | Higher     |
| fresh-workers              | First file ms        |    3849 |    4540 |    +691 |  +17.95% | 1: 3849–3849 → 1: 4540–4540               | Higher     |
| fresh-workers              | First GPU setup ms   |  431.97 |     858 | +426.03 |  +98.63% | 1: 431.97–431.97 → 1: 858–858             | Higher     |
| fresh-workers              | sourcePreparationMs  |  610.03 |  617.37 |   +7.34 |    +1.2% | 10: 589.43–628.04 → 10: 611.64–626.78     | Higher     |
| fresh-workers              | sourceValidationMs   |    9.63 |     9.4 |   -0.23 |   -2.34% | 10: 8.94–17.35 → 10: 9.11–14.85           | Lower      |
| fresh-workers              | workerSpawnMs        |    0.81 |    0.86 |   +0.05 |   +5.61% | 10: 0.78–1 → 10: 0.79–0.93                | Higher     |
| fresh-workers              | workerStartupMs      |   70.25 |   70.44 |   +0.19 |   +0.27% | 10: 68.81–77.47 → 10: 66.49–76.52         | Higher     |
| fresh-workers              | processMs            | 3007.13 | 3191.66 | +184.53 |   +6.14% | 10: 2965.26–3691 → 10: 3074.36–4301.14    | Higher     |
| fresh-workers              | workerMs             | 2317.76 | 2490.04 | +172.28 |   +7.43% | 10: 2263.89–3009.96 → 10: 2370.82–3588.75 | Higher     |
| fresh-workers              | renditionMs          | 1078.31 |   965.7 | -112.61 |  -10.44% | 10: 1068.66–1462.16 → 10: 940.53–1757.52  | Lower      |
| fresh-workers              | gpuInitializeMs      |   57.36 |   52.41 |   -4.96 |   -8.64% | 10: 56.53–431.97 → 10: 51.27–858          | Lower      |
| fresh-workers              | gpuTilesMs           |  835.14 |  715.65 | -119.49 |  -14.31% | 10: 824.71–866.51 → 10: 708.32–760.69     | Lower      |
| fresh-workers              | gpuPackingMs         |  175.29 |  173.15 |   -2.14 |   -1.22% | 10: 162.05–188.03 → 10: 164.37–196.36     | Lower      |
| fresh-workers              | resizeMs             |    0.02 |    0.02 |       0 |   -1.32% | 10: 0.02–0.02 → 10: 0.02–0.02             | Flat       |
| fresh-workers              | outputSharpeningMs   |       0 |       0 |       0 |      N/A | 10: 0–0 → 10: 0–0                         | Flat       |
| fresh-workers              | metadataMs           |  182.14 |  196.43 |  +14.29 |   +7.85% | 10: 174.87–193.01 → 10: 175.18–209.37     | Higher     |
| fresh-workers              | sdrEncodeMs          |  416.56 |  419.88 |   +3.32 |    +0.8% | 10: 409.68–419.61 → 10: 417.12–430.29     | Higher     |
| fresh-workers              | hdrEncodeMs          | 1070.08 | 1331.61 | +261.53 |  +24.44% | 10: 1019.01–1387.52 → 10: 1220.5–1610.33  | Higher     |
| fresh-workers              | primaryValidationMs  |   23.02 |   23.73 |   +0.71 |   +3.09% | 10: 22.52–23.73 → 10: 23.5–24.15          | Higher     |
| fresh-workers              | validationAndWriteMs |   36.59 |   37.31 |   +0.72 |   +1.98% | 10: 36.14–37.87 → 10: 36.8–43.71          | Higher     |
| fresh-workers              | publicationMs        |  105.26 |  159.26 |     +54 |   +51.3% | 10: 97.98–140.37 → 10: 139.17–184.34      | Higher     |
| fresh-workers              | GPU plan MiB         |  387.87 |  387.87 |       0 |       0% | 10: 387.87–387.87 → 10: 387.87–387.87     | Flat       |
| fresh-workers              | Encoder peak MiB     |  986.07 |  986.03 |   -0.04 |       0% | 10: 986.03–986.22 → 10: 985.09–986.2      | Lower      |
| subsequent                 | File p95 ms          | 3283.22 | 3431.54 | +148.32 |   +4.52% | 10: 3165.27–3283.22 → 10: 3119.08–3431.54 | ≤4000 pass |
| subsequent                 | File median ms       | 3246.72 | 3203.35 |  -43.37 |   -1.34% | 10: 3165.27–3283.22 → 10: 3119.08–3431.54 | Lower      |
| subsequent                 | First file ms        | 3212.76 | 3362.63 | +149.87 |   +4.66% | 1: 3212.76–3212.76 → 1: 3362.63–3362.63   | Higher     |
| subsequent                 | First GPU setup ms   |   56.97 |   51.71 |   -5.26 |   -9.24% | 1: 56.97–56.97 → 1: 51.71–51.71           | Lower      |
| subsequent                 | sourcePreparationMs  |  626.55 |  621.72 |   -4.83 |   -0.77% | 10: 609.12–641.2 → 10: 607.34–663.52      | Lower      |
| subsequent                 | sourceValidationMs   |    9.85 |    9.78 |   -0.07 |   -0.73% | 10: 9.2–11.95 → 10: 9.43–12.58            | Lower      |
| subsequent                 | workerSpawnMs        |    0.85 |    0.85 |       0 |   +0.52% | 10: 0.79–1.06 → 10: 0.79–1.1              | Flat       |
| subsequent                 | workerStartupMs      |   72.01 |   68.23 |   -3.78 |   -5.24% | 10: 67.1–76 → 10: 67.2–75.47              | Lower      |
| subsequent                 | processMs            | 3084.82 | 3027.08 |  -57.74 |   -1.87% | 10: 2979.47–3128.1 → 10: 2955.67–3226.39  | Lower      |
| subsequent                 | workerMs             | 2358.17 | 2311.98 |  -46.19 |   -1.96% | 10: 2281.17–2391.02 → 10: 2241.6–2469.66  | Lower      |
| subsequent                 | renditionMs          | 1109.08 |  956.57 | -152.51 |  -13.75% | 10: 1066.8–1134.38 → 10: 930.64–974.05    | Lower      |
| subsequent                 | gpuInitializeMs      |   58.93 |   51.71 |   -7.22 |  -12.25% | 10: 56.97–59.65 → 10: 50.68–53.31         | Lower      |
| subsequent                 | gpuTilesMs           |  855.58 |  712.58 |    -143 |  -16.71% | 10: 820.14–881.32 → 10: 700.23–718.78     | Lower      |
| subsequent                 | gpuPackingMs         |  176.74 |  177.77 |   +1.03 |   +0.58% | 10: 174.66–183.12 → 10: 163.02–191.39     | Higher     |
| subsequent                 | resizeMs             |    0.02 |    0.02 |       0 |   -9.33% | 10: 0.02–0.02 → 10: 0.02–0.02             | Flat       |
| subsequent                 | outputSharpeningMs   |       0 |       0 |       0 |      N/A | 10: 0–0 → 10: 0–0                         | Flat       |
| subsequent                 | metadataMs           |  186.06 |  194.14 |   +8.08 |   +4.34% | 10: 177.1–194.9 → 10: 184.8–202.79        | Higher     |
| subsequent                 | sdrEncodeMs          |  423.85 |  420.13 |   -3.72 |   -0.88% | 10: 419.04–426.47 → 10: 417.32–426.15     | Lower      |
| subsequent                 | hdrEncodeMs          | 1096.64 | 1154.06 |  +57.43 |   +5.24% | 10: 1027.01–1111.92 → 10: 1079.88–1307.2  | Higher     |
| subsequent                 | primaryValidationMs  |   24.02 |   23.99 |   -0.03 |   -0.12% | 10: 23.43–24.91 → 10: 23.78–25.33         | Lower      |
| subsequent                 | validationAndWriteMs |   38.69 |   38.29 |    -0.4 |   -1.05% | 10: 37.21–40.24 → 10: 37.81–39.8          | Lower      |
| subsequent                 | publicationMs        |  113.88 |  116.97 |   +3.09 |   +2.71% | 10: 98.25–138.12 → 10: 103.69–181.55      | Higher     |
| subsequent                 | GPU plan MiB         |  387.87 |  387.87 |       0 |       0% | 10: 387.87–387.87 → 10: 387.87–387.87     | Flat       |
| subsequent                 | Encoder peak MiB     |  986.05 |  986.03 |   -0.02 |       0% | 10: 986.05–986.08 → 10: 986.02–986.06     | Lower      |
| warm-working-source        | File p95 ms          |  3215.8 | 3354.04 | +138.24 |    +4.3% | 10: 2749.35–3215.8 → 10: 2685.1–3354.04   | ≤4000 pass |
| warm-working-source        | File median ms       |    2864 | 2701.83 | -162.17 |   -5.66% | 10: 2749.35–3215.8 → 10: 2685.1–3354.04   | Lower      |
| warm-working-source        | First file ms        |  3215.8 | 3354.04 | +138.24 |    +4.3% | 1: 3215.8–3215.8 → 1: 3354.04–3354.04     | Higher     |
| warm-working-source        | First GPU setup ms   |   331.4 |  671.85 | +340.45 | +102.73% | 1: 331.4–331.4 → 1: 671.85–671.85         | Higher     |
| warm-working-source        | sourcePreparationMs  |    0.17 |    0.16 |       0 |   -0.21% | 10: 0.13–0.2 → 10: 0.13–0.24              | Flat       |
| warm-working-source        | sourceValidationMs   |  269.92 |  268.52 |    -1.4 |   -0.52% | 10: 264.57–276.5 → 10: 263.45–270.08      | Lower      |
| warm-working-source        | workerSpawnMs        |    1.59 |    1.64 |   +0.05 |   +3.41% | 10: 1.51–1.68 → 10: 1.56–1.81             | Higher     |
| warm-working-source        | workerStartupMs      |   75.73 |   71.63 |    -4.1 |   -5.42% | 10: 73.43–78.27 → 10: 69.09–75.43         | Lower      |
| warm-working-source        | processMs            | 2462.06 |  2298.7 | -163.36 |   -6.64% | 10: 2366.84–2795.19 → 10: 2289.18–2964.7  | Lower      |
| warm-working-source        | workerMs             | 2362.28 | 2207.51 | -154.77 |   -6.55% | 10: 2271.34–2694.28 → 10: 2195.76–2872.01 | Lower      |
| warm-working-source        | renditionMs          | 1127.62 |  974.25 | -153.37 |   -13.6% | 10: 1082.83–1358.65 → 10: 946.3–1576.15   | Lower      |
| warm-working-source        | gpuInitializeMs      |   59.61 |   52.75 |   -6.86 |  -11.51% | 10: 57.46–331.4 → 10: 52.26–671.85        | Lower      |
| warm-working-source        | gpuTilesMs           |  875.63 |  719.81 | -155.82 |   -17.8% | 10: 835.74–877.84 → 10: 712.32–723.1      | Lower      |
| warm-working-source        | gpuPackingMs         |  178.16 |  177.68 |   -0.48 |   -0.27% | 10: 172.16–191.46 → 10: 166.17–190.77     | Lower      |
| warm-working-source        | resizeMs             |    0.02 |    0.02 |       0 |   +1.61% | 10: 0.02–0.02 → 10: 0.02–0.02             | Flat       |
| warm-working-source        | outputSharpeningMs   |       0 |       0 |       0 |      N/A | 10: 0–0 → 10: 0–0                         | Flat       |
| warm-working-source        | metadataMs           |  184.15 |  198.41 |  +14.25 |   +7.74% | 10: 178.01–195.97 → 10: 179.93–206.85     | Higher     |
| warm-working-source        | sdrEncodeMs          |   424.5 |  422.35 |   -2.15 |   -0.51% | 10: 419.02–434.53 → 10: 420.11–425.71     | Lower      |
| warm-working-source        | hdrEncodeMs          |  1058.1 | 1042.21 |  -15.89 |    -1.5% | 10: 1017.79–1161.78 → 10: 1028.13–1156.81 | Lower      |
| warm-working-source        | primaryValidationMs  |   24.24 |   23.86 |   -0.38 |   -1.56% | 10: 23.59–25.94 → 10: 23.64–24.29         | Lower      |
| warm-working-source        | validationAndWriteMs |   38.42 |   37.36 |   -1.06 |   -2.77% | 10: 37.16–41.36 → 10: 36.99–38.4          | Lower      |
| warm-working-source        | publicationMs        |  104.94 |  113.27 |   +8.33 |   +7.94% | 10: 96.33–130.4 → 10: 99.57–124.78        | Higher     |
| warm-working-source        | GPU plan MiB         |  387.87 |  387.87 |       0 |       0% | 10: 387.87–387.87 → 10: 387.87–387.87     | Flat       |
| warm-working-source        | Encoder peak MiB     |  986.06 |  986.05 |   -0.01 |       0% | 10: 986.05–986.22 → 10: 986.03–986.2      | Lower      |
| retained-preparation-retry | File p95 ms          | 3741.05 | 3500.09 | -240.96 |   -6.44% | 10: 3438.85–3741.05 → 10: 3373.54–3500.09 | Diagnostic |
| retained-preparation-retry | File median ms       |    3559 |  3396.8 |  -162.2 |   -4.56% | 10: 3438.85–3741.05 → 10: 3373.54–3500.09 | Lower      |
| retained-preparation-retry | First file ms        | 3477.65 | 3462.02 |  -15.62 |   -0.45% | 1: 3477.65–3477.65 → 1: 3462.02–3462.02   | Lower      |
| retained-preparation-retry | First GPU setup ms   |   57.93 |   50.71 |   -7.23 |  -12.47% | 1: 57.93–57.93 → 1: 50.71–50.71           | Lower      |
| retained-preparation-retry | sourcePreparationMs  |  259.12 |  256.82 |    -2.3 |   -0.89% | 10: 257.24–268.31 → 10: 252.85–262.33     | Lower      |
| retained-preparation-retry | sourceValidationMs   |   20.59 |   20.42 |   -0.17 |   -0.85% | 10: 18.18–21.82 → 10: 17.79–24.66         | Lower      |
| retained-preparation-retry | workerSpawnMs        |    1.34 |    1.43 |   +0.09 |   +6.73% | 10: 1.2–1.5 → 10: 1.29–1.66               | Higher     |
| retained-preparation-retry | workerStartupMs      |    72.5 |   72.55 |   +0.06 |   +0.08% | 10: 71.11–77.94 → 10: 69.73–74.55         | Higher     |
| retained-preparation-retry | processMs            | 2705.55 | 2575.83 | -129.72 |   -4.79% | 10: 2620.59–2826.27 → 10: 2544.31–2675.31 | Lower      |
| retained-preparation-retry | workerMs             | 2345.98 | 2222.94 | -123.05 |   -5.25% | 10: 2267.13–2464.77 → 10: 2200.09–2318.97 | Lower      |
| retained-preparation-retry | renditionMs          | 1081.94 |  975.22 | -106.72 |   -9.86% | 10: 1067.51–1100.04 → 10: 946.66–994.44   | Lower      |
| retained-preparation-retry | gpuInitializeMs      |   58.84 |   52.39 |   -6.45 |  -10.97% | 10: 57.74–60.69 → 10: 50.71–52.78         | Lower      |
| retained-preparation-retry | gpuTilesMs           |  837.38 |  721.45 | -115.92 |  -13.84% | 10: 830.76–845.03 → 10: 714.4–740.03      | Lower      |
| retained-preparation-retry | gpuPackingMs         |  176.29 |  188.83 |  +12.54 |   +7.11% | 10: 163.28–179.99 → 10: 166.31–191.16     | Higher     |
| retained-preparation-retry | resizeMs             |    0.02 |    0.02 |       0 |   -2.26% | 10: 0.02–0.02 → 10: 0.02–0.02             | Flat       |
| retained-preparation-retry | outputSharpeningMs   |       0 |       0 |       0 |      N/A | 10: 0–0 → 10: 0–0                         | Flat       |
| retained-preparation-retry | metadataMs           |  183.68 |   193.1 |   +9.42 |   +5.13% | 10: 175.97–194.78 → 10: 179.07–204.07     | Higher     |
| retained-preparation-retry | sdrEncodeMs          |  420.82 |  421.25 |   +0.43 |    +0.1% | 10: 417.3–426.41 → 10: 415.98–425.27      | Higher     |
| retained-preparation-retry | hdrEncodeMs          | 1080.91 | 1055.01 |   -25.9 |    -2.4% | 10: 1017.96–1193.51 → 10: 1039.43–1144.46 | Lower      |
| retained-preparation-retry | primaryValidationMs  |   23.76 |   23.94 |   +0.18 |   +0.75% | 10: 23.63–25.3 → 10: 23.68–25.15          | Higher     |
| retained-preparation-retry | validationAndWriteMs |   37.54 |   37.78 |   +0.24 |   +0.63% | 10: 36.93–39.38 → 10: 36.81–38.46         | Higher     |
| retained-preparation-retry | publicationMs        |  110.77 |  106.71 |   -4.06 |   -3.66% | 10: 97.56–174.63 → 10: 102.64–116         | Lower      |
| retained-preparation-retry | GPU plan MiB         |  387.87 |  387.87 |       0 |       0% | 10: 387.87–387.87 → 10: 387.87–387.87     | Flat       |
| retained-preparation-retry | Encoder peak MiB     |  986.05 |  986.03 |   -0.02 |       0% | 10: 986.03–986.22 → 10: 986.03–986.09     | Lower      |

## Verification and open failures

The ledger counts invocations, including repeated Node checks. An exit of 2 is **incomplete**, not a pass. The plan was run independently before the navigation targets on each build. Direct runs use unique IDs under `playwright-r4-…`. The registered runner summaries were read first, followed by selected case details and isolated replays. The report retains the original failures even when subsequent work fixed them.

### Measurements, pilots and correction history

1. `base-*` registered selections ran in the detached `e4ffedb` checkout before the first production edit. Both clean setups completed with byte-identical ordinary application and helper digests. The control explicitly had no older baseline (preview exit 2). The absolute baseline JSON was copied and verified against that specific run, then verified again for the candidate. This is not a “latest” pointer. The command block below uses a path variable rather than publishing a personal path.
2. `base-nav` failed the forced profile and so did its isolated replay. `base-hdr-slider` failed before all controls could be measured; its isolated retry did too. The old Exposure and Temperature failures also reproduced in isolation. `base-hdr-interaction` ran the selected hardware checks but was incomplete. `base-export` passed both tests. The corrected baseline `base-exposure-web` and `base-temper-web` first failed the **actual** 33 ms p95 gate rather than a backend or locator assertion.
3. Before production, `red-cache` and `red-look` reproduced scale and metadata errors. The test-only `base-observe` pilot passed four of five, including the negative curve control and both cold recipes, but mishandled the second WB sweep’s unchanged final value. `base-extra` passed four of eight: forced transition, preseed control, simultaneous Depth waits and damaged-parent retry failed. A native hit while preseeding is not a reason to require a second, obsolete quick canvas. The initial paced observer could lose a replacement serial. `base-wb2`, `base-rapid2` and `before-burst` exercised the corrected cases. The final paired series repeats the affected cases against both application builds. `before-burst` and the corrected adjustment controls use the same respective measurement code as the candidate; the later monitor opt-in was not set for those commands.
4. `base-color` passed the CTL and masked checks and failed experimental precision and scaled Retouch; `base-gain` failed the decoded highlight check. `base-recovery` passed only the stable-target strict retry. `before-hdr` followed by `before-switch` failed the SDR handoff; `before-stable` passed. The first implementation series and superseded observer results are not substitutes for the measurements below.
5. After correcting the focus receipt, `post-ack` passed in isolation and all six `m` runs (57/57 per arm) plus the six `q` runs passed. `final-check` then exposed four Node fixture failures. Three capture tests had no browser scale and one memory test described a large surface with a tiny mock texture. All four failed individually. `final-nav` had already entered its cheap checks with those fixtures; its GPU stage did not run. `ce9c57c` supplies a temporary 2× browser at submission, asserts the detached backing dimensions, and sizes mock textures independently of receipt metadata. All 55 navigation and presentation-cache Node cases passed together and the four navigation-run replays passed. The real mismatch tests and memory limits remain in force. `ae8ae27` adds a separate delayed-projection hook control. Neither commit edits production code or a performance observer.
6. `final-hdr-slider` and its retry both failed. The complete candidate run kept one source upload, zero loaders or hidden input samples, zero draft or policy violations, no backwards serials, one history entry per continuous case and a maximum 42 ms release-to-normal time. The 16 continuous tests delivered only 7–14 visible images each, so **none** met the count requirement. Fit Exposure continuous p95 worsened from 75.8 to 113.8 ms despite the improved paced p95. `final-hdr-interaction` completed both hardware tests but exited 2. Exposure and Temperature still failed the 33 ms limit in isolation. No per-control target profile was recorded by these two legacy-derived drivers, so interpret them as same launch conditions rather than proof of identical primaries across a transition. `final-export` failed fresh-worker p95; the isolated retry passed. See the first-file breakdown above.
7. `final-preview` passed all five comparisons. Uncorrected CPU +1.98% and GPU −7.51% were both within the 15% limit. The current uncorrected GPU median (2102.14 ms) also beat its legacy (2397.51) and CPU (44430.72) controls. Corrected GPU was 1866.00 vs CPU 44424.79. Cached GPU rose 12.8 → 13.2 ms, still below 115% of the current 16.7 ms legacy value. Independent preview measures generation plus presentation, **not** opening an edited RAW, and does not replace the first useful Fit timing.
8. `depth-owner` ran the actual hook in an isolated Electron frame, with its GPU and IPC completions controlled independently of the real RAW measurements. A compatible gesture could draw after its deferred projection. Changing the corrected map, grid, display, tool, photo, expected revision, processing parameters or draft revoked the anchor. All eight invalidations and the compatible control passed. This is a deterministic lifecycle test, not an additional hardware latency sample.

### Functional selections

- `final-fixed-check`: 1185 passed, zero failed, 36 skipped, exit 2. `final-fixed-nav`: all 19 navigation and 20 confirmation cases passed, including forced sRGB on the eye path, rapid reversal, cold pressure, restored coverage and the original C gate. The same 36 native RAW executable checks were inapplicable on the Mac; the selection was incomplete. The changed-owner control above is additional to the real GPU checks.
- In the registered forced transition the editor issued one request. The replacement reached the sRGB canvas at generation 3 in 272.4 ms including 250.3 ms blank, zero stale samples. The warm Depth control started radius 12.3 ms after acknowledgment. The original cold control still waited 6326.9 ms. With both waits held it started in 904.1 ms, completed the moves in 23.4 and 16.7 ms and restored 14 on Escape before the previous reply. No sampled blank or stale frame across any of these three gestures. The independently damaged-parent request failed explicitly and its retry completed in 777.2 ms. Re-selecting the sibling returned the original digest and the next edit matched a forced fresh render.
- `final-raw`: the only failure was the experimental Float32 check. All eleven `hdr-presentation-cache-ui` cases passed, including the speculative provisional control; all three `editor-mcp-raw`, four `hdr-render-cache-gpu`, three `hdr-content-ui`, three `full-previews-raw` and the RAW import case passed. The six experimental interaction lifecycle cases were skipped by the ordinary Mac policy, not counted as passes. `final-raw-resume` exercised the two blocked targets: orientation passed, and the source-cache admission case requires a native RAW provider unavailable here.
- `final-blur`: the gain-map equality and follow-on output checks failed as on the control. `final-blur-resume` ran all nine blocked targets, including production Texture, mask coverage and edge cases, Depth, export proof and GPU resource checks. No new failure; the repeated 36 skips still make that invocation incomplete. The free-space guard paused verification **between** selections before `dependent`. Completed capture directories were reclaimed after review; summaries, annotations, commands and benchmark records were preserved. No measurement was dropped for space.
- `final-dependent`: 1314 passed, 36 skipped, no failures. This includes the presenter, source and admission checks, all three focus-range tests, Sunflower fidelity and detail comparison. `final-extra`: 1222 passed, 36 skipped, no failures, including the independent display reference, all eight Retouch composite cases (scaled fill included) and 12 export resize cases. `final-geometry`: 1198 passed, 45 skipped, no failures. The nine additional native first-surface cases were unavailable on this Mac.
- **Distinct registered functional cases**, keyed by target and title across the candidate runs, including cheap checks but not the benchmark targets: **1494 passed at least once, two failed without a pass, 52 skipped without a pass**. The two failures are sample 407 and the gain-map case, both reproduced in isolation and on the control. The 52 are 36 platform executable, nine first-surface and one source admission case requiring the other provider, plus six disabled experimental interaction cases. All blocked groups were resumed. This is not a full-suite result. The command ledger retains the earlier fixture failures.

### Separate device loss and recovery

`final-recovery` passed 3/3 in 12.94 s. With DPR changed during the held native readback and target notification delayed, a fixed 1142×942 CSS viewport presented 1142×942 at serial 7 and 2284×1884 at serial 9, both generation 3. The application published the corresponding new recovery snapshots, not the held readback. This is **simulated DPR with actual WebGPU work**, not a physical monitor swap. In the 1142×647 deterministic test a 2284×1294 backing cannot be retained or acquired at a charge of 5,910,992 instead of 23,643,968 bytes. Stable 1×, 1.25× and 2× controls retain only at their actual extent.

Both real device destructions showed the alert, disabled editing and returned via Retry GPU to the selected backend, revision, source and current generation. The stable SDR preference went from generation 3 to 6 through the re-probe; deliberate SDR → HDR went from 3 to 12. Both reused the original source identity. The separate tests do not claim a CPU recovery path, physical external-display verification, or acceptance of the disabled experimental policy.

### Registered evidence ledger

Run IDs locate invocations, not permanent public artifacts. Exit 2 is incomplete. Repeated cheap checks are not additional distinct tests. Durations in seconds include the registered runner’s stages; isolated reruns are separate.

| Label                 | Run ID                                    | Seconds | Passed | Failed | Skipped | Interrupted | Exit |
| --------------------- | ----------------------------------------- | ------: | -----: | -----: | ------: | ----------: | ---: |
| base-nav              | 2026-12-22T17-27-10.299Z-check-QDQmdS     |  708.99 |   1218 |      1 |      36 |           0 |    1 |
| base-hdr-slider       | 2026-12-22T17-39-36.704Z-benchmark-Oq6s6k |   62.95 |   1184 |      1 |      36 |           0 |    1 |
| base-hdr-interaction  | 2026-12-22T17-40-46.906Z-benchmark-ETEbHK |   73.67 |   1187 |      0 |      36 |           0 |    2 |
| base-exposure         | 2026-12-22T17-42-00.769Z-benchmark-S7zIv1 |   11.77 |      0 |      1 |       0 |           0 |    1 |
| base-temperature      | 2026-12-22T17-42-20.439Z-benchmark-4L6p5w |   37.69 |      0 |      1 |       0 |           0 |    1 |
| base-export           | 2026-12-22T17-43-32.808Z-benchmark-qKMzhX |  137.64 |      2 |      0 |       0 |           0 |    0 |
| base-preview          | 2026-12-22T17-45-50.639Z-benchmark-FxIL3Y |  384.56 |      1 |      0 |       0 |           0 |    2 |
| final-check           | 2026-12-22T19-54-51.915Z-check-cqbEpr     |    54.3 |   1181 |      4 |      36 |           0 |    1 |
| final-nav             | 2026-12-22T19-55-50.863Z-check-BfkrtB     |   55.63 |   1181 |      4 |      36 |           0 |    1 |
| final-hdr-slider      | 2026-12-22T19-56-51.169Z-benchmark-OytYbN |  113.87 |   1185 |      1 |      36 |           0 |    1 |
| final-hdr-interaction | 2026-12-22T19-59-43.198Z-benchmark-qMLvHx |   75.68 |   1188 |      0 |      36 |           0 |    2 |
| final-exposure        | 2026-12-22T20-00-59.208Z-benchmark-DU1JPq |   12.86 |      0 |      1 |       0 |           0 |    1 |
| final-temperature     | 2026-12-22T20-01-20.165Z-benchmark-kcwwZK |   12.45 |      0 |      1 |       0 |           0 |    1 |
| final-export          | 2026-12-22T20-01-40.900Z-benchmark-64BUAn |   139.3 |      1 |      1 |       0 |           0 |    1 |
| final-preview         | 2026-12-22T20-05-05.845Z-benchmark-aZb8lO |  392.47 |      1 |      0 |       0 |           0 |    0 |
| final-fixed-check     | 2026-12-22T20-12-01.957Z-check-moEEof     |   53.73 |   1185 |      0 |      36 |           0 |    2 |
| final-fixed-nav       | 2026-12-22T20-12-56.006Z-check-EXAoj0     |   744.1 |   1224 |      0 |      36 |           0 |    2 |
| final-raw             | 2026-12-22T20-25-20.624Z-check-gqzKLF     |  527.26 |   1214 |      1 |      42 |           0 |    1 |
| final-raw-resume      | 2026-12-22T20-34-10.579Z-check-TBXrpC     |   56.51 |   1186 |      0 |      37 |           0 |    2 |
| final-blur            | 2026-12-22T20-35-07.388Z-check-7YC8sr     |  186.48 |   1199 |      1 |      36 |           0 |    1 |
| final-blur-resume     | 2026-12-22T20-38-19.664Z-check-Xptxgm     |  118.36 |   1232 |      0 |      36 |           0 |    2 |
| final-dependent       | 2026-12-22T20-41-03.503Z-check-O2kAPX     |  139.52 |   1314 |      0 |      36 |           0 |    2 |
| final-extra           | 2026-12-22T20-43-23.348Z-check-RGe7rz     |   126.4 |   1222 |      0 |      36 |           0 |    2 |
| final-geometry        | 2026-12-22T20-45-30.077Z-check-bNA6m0     |   59.59 |   1198 |      0 |      45 |           0 |    2 |

### Direct and diagnostic checks

The following IDs are separate from registered groups, the two 19-case series and their companion rapid runs. Order is by start time. P/F/S means passed/failed/skipped. Timings are whole-test seconds, not performance samples. A repeat column lists the one-based case number following `-retry` and its result. Early development failures were not included as successful samples.

| ID                | P/F/S | Seconds | Isolated replays (case: P/F/S)         |
| ----------------- | ----- | ------: | -------------------------------------- |
| red-cache         | 0/1/0 |    1.16 | —                                      |
| red-look          | 0/1/0 |    2.66 | —                                      |
| base-observe      | 4/1/0 |  120.80 | 1: 0/1/0                               |
| base-extra        | 4/4/0 |  159.57 | 1: 0/1/0; 2: 0/1/0; 5: 0/1/0; 6: 0/1/0 |
| base-burst        | 0/1/0 |    3.93 | —                                      |
| base-exposure-web | 0/1/0 |    8.31 | —                                      |
| base-temper-web   | 0/1/0 |    8.51 | —                                      |
| base-color        | 2/2/0 |    8.45 | 3: 0/1/0; 4: 0/1/0                     |
| base-gain         | 0/1/0 |    5.57 | —                                      |
| base-recovery     | 1/2/0 |   80.40 | 1: 0/1/0; 3: 0/1/0                     |
| base-wb2          | 1/0/0 |    7.03 | —                                      |
| base-rapid2       | 1/0/0 |   34.69 | —                                      |
| before-hdr        | 1/0/0 |   63.59 | —                                      |
| before-switch     | 0/1/0 |   17.81 | —                                      |
| before-stable     | 1/0/0 |   29.85 | —                                      |
| before-burst      | 0/1/0 |   61.46 | —                                      |
| control-stamps    | 2/0/0 |   40.39 | —                                      |
| control-sdr       | 1/0/0 |   28.43 | —                                      |
| p1-focus          | 1/0/0 |   27.29 | —                                      |
| p1-red-cache      | 1/0/0 |    0.95 | —                                      |
| p2-recovery       | 3/0/0 |   12.24 | —                                      |
| p2-depth          | 4/0/0 |   90.31 | —                                      |
| p2-red-look       | 1/0/0 |    2.00 | —                                      |
| p2-lookup         | 0/1/0 |   14.73 | —                                      |
| p3-gpu            | 8/0/0 |   10.60 | —                                      |
| p3-color          | 2/2/0 |    8.44 | 3: 0/1/0; 4: 0/1/0                     |
| p3-live           | 3/0/0 |   31.95 | —                                      |
| p3-cold           | 3/0/0 |   68.01 | —                                      |
| p3-lookup         | 1/0/0 |    9.68 | —                                      |
| p4-display        | 1/0/0 |   14.77 | —                                      |
| p4-hdr            | 0/1/0 |   21.29 | —                                      |
| p4-sdr            | 0/1/0 |   26.74 | —                                      |
| p4-first-retry    | 0/1/0 |   21.58 | —                                      |
| p4-switch-retry   | 0/1/0 |   25.66 | —                                      |
| p5-display        | 1/0/0 |   15.34 | —                                      |
| p5-hdr            | 1/0/0 |   55.65 | —                                      |
| p5-sdr            | 0/1/0 |   27.08 | —                                      |
| p5-clean          | 1/0/0 |   27.26 | —                                      |
| p5-real           | 1/0/0 |   27.93 | —                                      |
| p6-rapid          | 1/0/0 |   32.64 | —                                      |
| p6-detail         | 2/0/0 |    1.18 | —                                      |
| p6-rapid2         | 1/0/0 |   30.54 | —                                      |
| p6-rapid3         | 1/0/0 |   30.94 | —                                      |
| p6-real           | 1/0/0 |   26.33 | —                                      |
| p7-retouch        | 3/0/0 |    3.02 | —                                      |
| p8-depth          | 4/0/0 |   84.84 | —                                      |
| post-ack          | 1/0/0 |   31.67 | —                                      |
| depth-owner       | 1/0/0 |    1.17 | —                                      |
| final-recovery    | 3/0/0 |   12.94 | —                                      |
| base-delay1       | 1/2/0 |   56.37 | 1: 0/1/0; 2: 0/1/0                     |
| trial-delay1      | 3/0/0 |   50.17 | —                                      |
| base-delay2       | 1/2/0 |   57.14 | 1: 0/1/0; 2: 0/1/0                     |
| trial-delay2      | 3/0/0 |   48.78 | —                                      |
| base-delay3       | 1/2/0 |   55.53 | 1: 0/1/0; 2: 0/1/0                     |
| trial-delay3      | 3/0/0 |   48.35 | —                                      |
| trial-hdr-b       | 1/0/0 |   53.83 | —                                      |
| trial-switch-b    | 0/1/0 |   25.59 | —                                      |
| base-hdr-b        | 1/0/0 |   58.28 | —                                      |
| base-switch-b     | 0/1/0 |   30.47 | —                                      |
| base-stable-b     | 1/0/0 |   28.55 | —                                      |
| trial-stable-b    | 1/0/0 |   24.14 | —                                      |
| base-hdr-a        | 1/0/0 |   57.32 | —                                      |
| base-switch-a     | 0/1/0 |   30.64 | —                                      |
| trial-hdr-a       | 1/0/0 |   54.93 | —                                      |
| trial-switch-a    | 0/1/0 |   25.97 | —                                      |
| final-timestamps  | 2/0/0 |   33.70 | —                                      |
| base-timestamps   | 2/0/0 |   37.42 | —                                      |

### Registered failures and isolated replays

Each entry is the first result for the named registered invocation. The last column refers to a separate test run, not to the result of the entire selection. The repeated Node results from `final-nav` below used the corrected fixtures. The earlier `final-check` replay used the original ones.

| Invocation        | Target                         | Case                                                                                                               | Replay ID                | Outcome |
| ----------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------ | ------- |
| base-exposure     | adjustment-benchmark           | benchmarks warmed RAW exposure gestures through the actual editor                                                  | base-exposure-retry1     | failed  |
| base-hdr-slider   | hdr-slider-benchmark           | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input       | base-hdr-slider-retry1   | failed  |
| base-nav          | masked-preview-confirmation-ui | eight masks: unpredicted eye changes and rapid reversals preserve each edit and restore the original stack         | base-nav-retry1          | failed  |
| base-temperature  | adjustment-benchmark           | benchmarks warmed RAW temperature gestures through the actual editor                                               | base-temperature-retry1  | failed  |
| final-blur        | depth-blur-sources             | keeps the original gain-map JPEG and renders the same accepted depth across restart and frozen HDR and SDR exports | final-blur-retry1        | failed  |
| final-check       | hdr-navigation-snapshot        | navigation reuses one detached parameter snapshot and actual input changes replace it                              | final-check-retry1       | failed  |
| final-check       | hdr-navigation-snapshot        | warmed global drafts and navigation reuse detached coverage, packing and atlas validation                          | final-check-retry2       | failed  |
| final-check       | hdr-navigation-snapshot        | mutable callers and same-hash replacements cannot bypass PNG validation or reuse stale layers                      | final-check-retry3       | failed  |
| final-check       | hdr-presentation-cache         | two native-size retained surfaces and the active source fit independent RAM and GPU limits                         | final-check-retry4       | failed  |
| final-export      | export-benchmark               | quality 100 original-size HDR export measures acceptance through durable publication                               | final-export-retry1      | passed  |
| final-exposure    | adjustment-benchmark           | benchmarks warmed RAW exposure gestures through the actual editor                                                  | final-exposure-retry1    | failed  |
| final-hdr-slider  | hdr-slider-benchmark           | all eight HDR sliders at Fit and 100% measure completed GPU frames and matching histograms under burst input       | final-hdr-slider-retry1  | failed  |
| final-nav         | hdr-navigation-snapshot        | navigation reuses one detached parameter snapshot and actual input changes replace it                              | final-nav-retry1         | passed  |
| final-nav         | hdr-navigation-snapshot        | warmed global drafts and navigation reuse detached coverage, packing and atlas validation                          | final-nav-retry2         | passed  |
| final-nav         | hdr-navigation-snapshot        | mutable callers and same-hash replacements cannot bypass PNG validation or reuse stale layers                      | final-nav-retry3         | passed  |
| final-nav         | hdr-presentation-cache         | two native-size retained surfaces and the active source fit independent RAM and GPU limits                         | final-nav-retry4         | passed  |
| final-raw         | interactive-preview-gpu        | interactive Float32 ACES retains source detail within an explicit preview-only display budget                      | final-raw-retry1         | failed  |
| final-temperature | adjustment-benchmark           | benchmarks warmed RAW temperature gestures through the actual editor                                               | final-temperature-retry1 | failed  |

## Reproduction on a Mac

The [round-four review](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6464885616) and its seven inline threads cover the PR head at `e4ffedb`. The earlier numbers in [round three](edited-preview-round-3.md) are historical, not the control here. Issue [#46](https://github.com/VaclavKlima/Irodori/issues/46) provides task context. No separate maximized-refresh study, hardware changes, issue operations or tuning for another OS were included.

### Environment and inputs

- Mac16,8, Apple M4 Pro, 24 GiB unified memory, macOS 27.2.1 (26B131), AC power, power mode 0. One built-in Liquid Retina XDR panel (3024×1964 physical), 3600×2338 render resolution at 1800×1169 logical, DPR 2, reported 120 Hz. Actual input and paint rates are not inferred from that nominal rate. No external display was attached.
- Node 24.8.0, npm 11.19.1, Electron production builds and isolated profiles. The ordinary editor policy on this Mac is compensated reference arithmetic, 32-tile checkpoints, separate fence, and the original source mip. No f32 opt-in or software device. Electron WebGPU reports `apple` / `metal-3`; ANGLE WebGL reports `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)`. The Mac uses bundled WASM LibRaw for the verified Sony fixture, not a camera JPEG.
- Native Dawn separately identified `apple apple-m4-pro (Metal driver on macOS Version 27.2.1 (Build 26B131))`. Full-size HDR used the native codec. Each arm checked CPU helper and codec hashes, used the lockfile unchanged, and ran from verified output rather than a development server. No local optional probe file accompanied the brief; the source cases are exercised in repository tests.
- The main gestures use Fit at 1440×900 content, 2× and SDR with Console closed. WB includes native 1:1. Repeated A–D and the local fixtures come from `tests/masked-navigation-native.spec.ts`. The 6000×4000 control is a 24 MP **raster**, not a RAW. The eight-root RAW without saved blur has five non-neutral Texture amounts, off-center-sensitive fractional crop and native Detail. The saved-blur stack has different settings and three non-neutral Texture amounts. Compare each to itself, never subtract them to infer the cost of Depth.
- `checkNavigation` uses six tracked Sony ZV-1A originals: `DSC03280`, `DSC03277`, `DSC03278`, `DSC03279`, `DSC03483`, `DSC03489` under `assets/tests/images/raw/sony-zv-1a`. In the isolated profile the GPU limit is 6144 MiB; the presentation budget remains 96 MiB. The physical HDR sequence and the separate rapid SDR probes do not share timings or cached views. The workspace and application bytes were checked on both arms; no OS file-cache or Metal driver-cache purge.

### Build identities

| Item                                                               | Identifier                                                                                                                              |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Before                                                             | `e4ffedbaffcf4e317ffea5e02ad53945ddd50813`                                                                                              |
| Measured                                                           | `205a0c6146b7cb3b7429f075e6f0d6f1a0c9b208`                                                                                              |
| Baseline source and tests trees                                    | `06c191c5dc8fadd1f41e4825da68f0f502e6d127`, `b5613699b06628f5edd6235b79e9c96cc795ea44`                                                  |
| Measured source and tests trees                                    | `b028c0d304d3ceb195c2cd1df8ba9d9cb1c31ed9`, `ca708e9b058d46c95501ebb88bc2f70b061208de`                                                  |
| Additional functional tests, same production and benchmark harness | `ae8ae27b51b747d9bd5df138921e87d3703060d9`                                                                                              |
| Common harness digest                                              | `2097365fc1a3fc87a5b0d7ee19e984ece43bbc8f6e4a9a63a6dbbf40baa3c547`                                                                      |
| Earlier diagnostic harness                                         | `90ba3ea2079a4da6d854b1fd4ea9976afde170cb6b45722afc491f8dafdb35f8`                                                                      |
| Lockfile                                                           | `7baf88c058ff5043f650eac6051aa0b28effedf30c0cf081db0e73a8d594cb1c`                                                                      |
| Fixture trees `assets/tests/images`, `tests/fixtures`              | `57ff8ddd2c085f84dbdbb332716cda185bd3fdf8`, `22c3e28f11a4fda748d2743a462a2a089eaaadf0`                                                  |
| `tests/fixtures/sony-zv1.ARW`                                      | `14c9d2912584a3ccc5cf10f554fbe495fc960c36758a14d7d858b36ac5ca88e2`                                                                      |
| `alpine-lake.jpg`                                                  | `f349334517fad6132a107581a7d524160782b18d97fe423c9d277540e74dd081`                                                                      |
| `DSC03280.ARW`                                                     | `dead1a70a02909faf8458119fcc8f7067733b756978fd26921710e3008364605`                                                                      |
| `DSC03277.ARW`                                                     | `159e5461fceddede2dc9903cb080caf63dcd2e4dc9ef70881b35f1fc65bd91db`                                                                      |
| `DSC03278.ARW`                                                     | `d3f8954afbe5f9d1d61ca5bea39d25a04a18143eb8fa1f6360960c4e0cbb1578`                                                                      |
| `DSC03279.ARW`                                                     | `e17e3c0ab859945212e031e35e13c241224ed1ccb0f1335de4c0f1fc4dc90f3c`                                                                      |
| `DSC03483.ARW`                                                     | `7e6e048962eacf890ef8bfb04fcadb5ac42e578bc5b67aa7912f08281975569f`                                                                      |
| `DSC03489.ARW`                                                     | `d825bcd7c121e2998f8506bdb6ac02f6992c604443c4d0ecf4dde0c96b66be64`                                                                      |
| `DSC03490.ARW` (additional control)                                | `89e121a64b47c1e0ce04192dea6da19db0827f89ebca8971a4dfccd020a7011d`                                                                      |
| `Flamant_rose_Salines_de_Thyna.jpg`                                | `3b87780172e91a6986610d6632babda98bf6ab24ab6e03cdff50bd70e33db5c6`                                                                      |
| Enlarged control                                                   | `e0ae37c12c32d7a4ab232bfa90555bf6653c26bf6e4a72eca48bf00972da74f3`                                                                      |
| Native CPU helper, codec checksum list                             | `cd01a9efb79c7e30d321dc4f73fecba95712efec52588fa8ee85847d722c458f`, `79d44c2c54f2ec324685e76398a33fe1a20c3f13536b30d825bd1149e5753e05`  |
| Renderer                                                           | `f40c27a91e8858380aea940ad7287a4a00e3505d83e229d2b2deca41174e46e2` → `deb390ea4ea476cdf06782aa0cdf5de7d1d6ffeb4ad3f1f2e9570ccb5b43b896` |
| Main                                                               | `7ffe0c14c7a58e33b54edf5946a50bf1cb9494b27841feffb1011a561ec9e716` → `3e98ed9a45e13e9dd325a4ecee84ad602f7312d651e40acc7a540700c26c95ef` |
| Preview worker                                                     | `7fecdf21ce68e30ec6614bef514a6d403d41f35b2b004bffbc96135b04f5e91d` → `54321e44f0807279ef206f02b8e13450a478c0db7b409cbea428462193a8d33e` |
| Export worker                                                      | `1e485e14aa7c326c69ad427eb3bf30a89a1c36bae693d37d6b7a8338754e7892` → `40c3bfd1f40a2219d9de89a72678074131cbd842c8f17af003717a7820fbecb0` |
| Preload                                                            | `2dd76fecad15ac29f9647851a0a1f96862238fa6b3ccb42af1c8cd41c0e6dd96` → `2dd76fecad15ac29f9647851a0a1f96862238fa6b3ccb42af1c8cd41c0e6dd96` |
| Preview baseline JSON                                              | `eb3e1f90e8ff4eef761055611b69c6c300d13384d46b8899bfd66648a62326a4`                                                                      |

### Commands

Use separate clean Git worktrees. Run on an unlocked Apple Silicon desktop, one foreground invocation at a time. Build the unchanged PR head and measure it with its own tests before changing production code. Do not mix the optional timestamp build with the ordinary comparison.

```bash
set -e
node --version
npm ci --include=optional
npm run setup:electron
npm run build:cpu-native
(cd vendor/ultrahdr/native/darwin-arm64 && shasum -a 256 -c SHA256SUMS)
npm run build
```

Run each command independently. Inspect `summary.md` first for each invocation. Preserve its exit status, rerun failures in isolation before targeted changes, and resume any blocked stages separately.

```bash
npm run verify -- --plan --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target hdr-slider-benchmark
npm run verify -- --foreground --target hdr-interaction-benchmark
npm run benchmark:adjustments -- exposure --foreground
npm run benchmark:adjustments -- temperature --foreground
npm run benchmark:export -- --foreground
# Baseline only:
(unset IRODORI_PREVIEW_BASELINE; npm run benchmark:preview -- --foreground)
# Candidate only, with the verified absolute path to this baseline's benchmark.json:
IRODORI_PREVIEW_BASELINE="${BEFORE_JSON:?Set the verified baseline JSON path}" npm run benchmark:preview -- --foreground
```

For the matched series, use the same test checkout on both arms. Exchange only the verified production outputs, with identical helper digests. Use a fresh `RUN`, fresh catalog and one worker. Check that the core selection discovers 19 cases every time. The ordinary test observer records a GPU-completed paint opportunity, not physical scanout.

```bash
shasum -a 256 tests/{electron.fixture,photo-feedback.helpers,masked-controls.helpers,masked-exposure.helpers,masked-navigation-native.helpers,masked-navigation-native.spec,masked-preview-confirmation-ui.spec,rapid-raw.helpers,raw-timeline.helpers,editor-mcp-raw.spec,hdr-slider-benchmark.spec,hdr-paint.helpers,adjustment-benchmark.spec,retouch-composite-gpu.spec}.ts | shasum -a 256
(
export IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0 IRODORI_COMPARE_MONITOR=1
export IRODORI_VERIFICATION_DIR="$PWD/artifacts/verification/playwright-r4-${RUN:?Choose a new ID}"
export PLAYWRIGHT_JSON_OUTPUT_NAME="$PWD/artifacts/round-4-$RUN.json"
npx playwright test --project=raw-gpu --workers=1 \
  tests/masked-navigation-native.spec.ts tests/masked-preview-confirmation-ui.spec.ts tests/editor-mcp-raw.spec.ts \
  --grep 'masked Exposure [ABCD]|local controls at warm|local Texture amount|ordered local controls|24 MP raster Fit|live Depth Blur|eight masks: physical monitor|six edited RAWs reuse Fit|cold Fit (shows|includes)|single-stage RAW|ten seconds of frozen RAW|trusted RAW white balance' \
  --reporter=list,json
)
```

`IRODORI_COMPARE_MONITOR=1` sets the test fixture's default to the physical monitor on **both** arms. It removes Playwright’s forced sRGB switch without changing production settings. This matters because the control did not reliably honor the switch. Use the same environment for `--grep 'rapid edited RAW'`. Unset it for registered checks and the separate forced-profile experiments. Run `--grep 'profile transition replaces|both projection and native held|three new RAW blur'` and separately `--grep 'Depth reuses the authenticated'` in `tests/retouch-composite-gpu.spec.ts`. The latter runs source directly and must use the corresponding source checkout, not just exchanged Electron builds. For the physical transition use only `six edited RAWs reuse Fit`, followed immediately by `cold Fit shows` in a new foreground launch. Keep HDR first in both build orders; run `cold Fit shows` without that predecessor for the stable control. For diagnostics only, use `VITE_IRODORI_HDR_GPU_TIMINGS=1 npm run build`, then `--grep 'masked Exposure D|cold Fit shows'` on the physical profile. Restore the ordinary outputs and verify them before resuming.

Functional selections and separate recovery:

```bash
npm run check
npm run verify -- --foreground \
  --target import-raw --target full-previews-raw --target white-balance-raw \
  --target hdr-source-cache-admission-ui --target hdr-presentation-cache-ui \
  --target hdr-first-surface-orientation-gpu --target hdr-render-cache-gpu \
  --target hdr-content-ui --target hdr-histogram-lifecycle --target hdr-gesture-handoff \
  --target interactive-preview-gpu --target interactive-preview-lifecycle \
  --target preview-pixels-ui --target editor-mcp-raw
npm run verify -- --foreground \
  --target depth-blur-sources --target depth-blur-editor --target depth-blur-gpu \
  --target masked-texture-production-gpu --target masked-texture-preview-gpu \
  --target masked-texture-raster-webgl --target mask-compound-webgl \
  --target mask-edge-gpu --target mask-ranges-gpu --target export-gpu \
  --target export-proof-rendering --target export-resources-gpu
npm run verify -- --foreground \
  --target hdr-presentation-cache --target hdr-source-cache --target hdr-first-surface-service \
  --target full-previews --target preview-process-lifecycle --target mask-texture-ui \
  --target masks-webgl --target hdr-navigation-snapshot --target edit-gesture-commit \
  --target depth-focus-range --target export-rendering --target hdr-jpeg-ui \
  --target hdr-content-gpu --target sunflower-fidelity --target detail-preview-cache-gpu \
  --target raster-presentation-lifecycle --target mask-edge-service --target mask-ranges-service \
  --target detail-comparison-ui
npm run verify -- --foreground \
  --target hdr-readback --target hdr-render-cache --target generated-mask-bases \
  --target mask-texture-service --target display-rendering-reference \
  --target retouch-composite-gpu --target retouch-hdr-blend-gpu \
  --target export-output-sharpening-gpu --target export-resize-gpu --target raster-spatial-comparison
IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0 npx playwright test --project=electron --workers=1 \
  tests/raw-half-recovery-ui.spec.ts --grep 'late simulated Retina|strict RAW Retry GPU'
npm run verify -- --foreground --target spatial-detail-owner --target detail-preparation-gpu \
  --target detail-frame-gpu --target crop-filter-gpu --target crop-frame-gpu \
  --target crop-preparation-gpu --target hdr-first-surface-ui
```

## Matched foreground series

[Live response](#live-raw-and-raster-response) · [Per-control totals and misses](#all-gestures-and-integrity) · [Held and coalesced samples](#held-coalesced-and-pending-samples) · [Native timeline](#selection-and-native-pipeline) · [Six edited RAWs](#six-file-browsing) · [Transfers and agent actions](#rendering-transfers-and-agent-actions)

A pair is an original followed by the candidate, one worker at a time. Units are milliseconds unless marked. Main before and after columns are pooled medians unless marked maximum, total or p95. For per-drag p50 and p95 each observation is already a percentile; WB instead pools matching input samples. Δ uses the two pooled values before rounding. The last numeric column reports each within-pair change, then its median. These can disagree. Better/worse gives direction, not statistical significance. Visibility is a paint opportunity, not scanout.

| Run      | Cases | Seconds | Drags | Matches / inputs | D plus Depth | ≥20/s and gap ≤100 ms | ≥30/s and p95 ≤33 ms | Hidden / stale |
| -------- | ----- | ------: | ----: | ---------------- | ------------ | --------------------- | -------------------- | -------------- |
| base-m1  | 19/19 |  402.39 |    42 | 975/1201         | 70/139       | 38                    | 31                   | 39 / 0         |
| trial-m1 | 19/19 |  379.91 |    42 | 970/1201         | 75/139       | 39                    | 33                   | 37 / 0         |
| base-m2  | 19/19 |  396.65 |    42 | 980/1201         | 73/139       | 39                    | 30                   | 38 / 0         |
| trial-m2 | 19/19 |  370.11 |    42 | 961/1201         | 74/139       | 40                    | 28                   | 39 / 0         |
| base-m3  | 19/19 |   399.5 |    42 | 953/1201         | 71/139       | 40                    | 32                   | 37 / 0         |
| trial-m3 | 19/19 |  371.06 |    42 | 929/1201         | 79/139       | 39                    | 30                   | 39 / 0         |

### Live RAW and raster response

D is Sony RAW; A (unmasked), B (four masks, Texture zero), C (four masks, Texture +25), and the ordered, neutral and active sweeps use raster fixtures. Numbers following a variant are root counts. The 24 MP suffix is the number of Texture layers. “First correct final” is relative to the **last input**, not pointer-up. WB 1 is 100% zoom. Sampled working sets sum process reports and can double-count shared pages. They are not dedicated GPU memory.

| Workload and cache    | Metric                 |  Before |   After |       Δ |     Δ % | N, min–max before → after               | Δ by pair; median Δ                | Verdict  |
| --------------------- | ---------------------- | ------: | ------: | ------: | ------: | --------------------------------------- | ---------------------------------- | -------- |
| A                     | Changed inputs/s       |   60.28 |   60.42 |   +0.14 |  +0.23% | 6: 59.99–60.38 → 6: 60.32–60.49         | +0.07, +0.15, +0.26; +0.15         | Observed |
| A                     | Updates/s              |      59 |      58 |      -1 |  -1.69% | 6: 52.5–59.1 → 6: 57.8–59.1             | +0.05, -1.05, +2.1; +0.05          | Worse    |
| A                     | Image p50              |   18.95 |    18.9 |   -0.05 |  -0.26% | 6: 17.5–19.1 → 6: 17.1–19               | -0.9, -0.2, +0.7; -0.2             | Better   |
| A                     | Image p95              |    19.5 |    19.3 |    -0.2 |  -1.03% | 6: 19.3–19.7 → 6: 19.1–20               | -0.3, -0.2, +0.2; -0.2             | Better   |
| A                     | Longest silence        |   27.85 |    35.5 |   +7.65 | +27.47% | 6: 27.5–34.4 → 6: 27.9–43.9             | +0.15, +8.5, +8.6; +8.5            | Worse    |
| A                     | Reversal               |      12 |    18.8 |    +6.8 | +56.67% | 6: 8.2–19.2 → 6: 8.6–19.1               | +1.05, +5.2, +1.6; +1.6            | Worse    |
| A                     | First correct final    |    17.5 |      17 |    -0.5 |  -2.86% | 6: 15.3–18.2 → 6: 16.9–19.8             | +0.9, -1.15, +0.75; +0.75          | Better   |
| A                     | Release → normal       |   127.5 |  132.75 |   +5.25 |  +4.12% | 6: 120.2–128.9 → 6: 120.7–146.7         | +5.1, +4.4, +9.55; +5.1            | Worse    |
| A                     | Last input → normal    |   132.6 |  137.55 |   +4.95 |  +3.73% | 6: 125.4–133.6 → 6: 125–151.6           | +4.85, +4.05, +9.05; +4.85         | Worse    |
| A                     | Working sets max MiB   |  1272.3 | 1271.02 |   -1.28 |   -0.1% | 6: 1137.78–1272.3 → 6: 1136.33–1271.02  | +8.59, +38.63, -17.13; +8.59       | Better   |
| B                     | Changed inputs/s       |   60.18 |   60.15 |   -0.03 |  -0.04% | 6: 59.72–60.51 → 6: 59.87–60.28         | -0.23, +0.05, +0.06; +0.05         | Observed |
| B                     | Updates/s              |   54.55 |   53.85 |    -0.7 |  -1.28% | 6: 41.1–56.7 → 6: 36.2–54               | -1.45, -1.85, -3.1; -1.85          | Worse    |
| B                     | Image p50              |   18.95 |    18.9 |   -0.05 |  -0.26% | 6: 18.9–19.1 → 6: 18.8–19.1             | -0.1, -0.1, +0.05; -0.1            | Better   |
| B                     | Image p95              |    19.6 |   20.55 |   +0.95 |  +4.85% | 6: 19.3–28.1 → 6: 19.5–27.9             | +1.2, +0.65, -0.05; +0.65          | Worse    |
| B                     | Longest silence        |    54.6 |    77.5 |   +22.9 | +41.94% | 6: 33.7–94.5 → 6: 66.6–92.8             | +4.05, +21.3, +26.2; +21.3         | Worse    |
| B                     | Reversal               |    19.1 |   18.85 |   -0.25 |  -1.31% | 6: 18.8–40.6 → 6: 17.8–27.9             | -0.05, -0.65, -6.5; -0.65          | Better   |
| B                     | First correct final    |   19.25 |   25.35 |    +6.1 | +31.69% | 6: 17.3–26.2 → 6: 18.8–25.8             | +7.4, +3.55, -3.15; +3.55          | Worse    |
| B                     | Release → normal       |  223.45 |  219.05 |    -4.4 |  -1.97% | 6: 201.7–235.5 → 6: 209.5–234.3         | -0.45, +4.05, +0.4; +0.4           | Better   |
| B                     | Last input → normal    |  230.05 |  225.95 |    -4.1 |  -1.78% | 6: 208.6–241.6 → 6: 216.8–241.9         | +0.25, +3.6, +1.15; +1.15          | Better   |
| B                     | Working sets max MiB   | 1380.44 |  1399.7 |  +19.27 |   +1.4% | 6: 1325.55–1380.44 → 6: 1304.72–1399.7  | +18.55, +7.86, +21.73; +18.55      | Worse    |
| C                     | Changed inputs/s       |   60.27 |   60.37 |    +0.1 |  +0.16% | 6: 60.07–60.51 → 6: 60.2–60.51          | -0.13, +0.1, +0.31; +0.1           | Observed |
| C                     | Updates/s              |   55.25 |   56.55 |    +1.3 |  +2.35% | 6: 54.2–57.8 → 6: 47.9–56.7             | +1.15, +1.35, -5.4; +1.15          | Better   |
| C                     | Image p50              |      22 |   24.35 |   +2.35 | +10.68% | 6: 19.7–24.5 → 6: 24.2–25               | +4.5, +2.15, +0.85; +2.15          | Worse    |
| C                     | Image p95              |   25.55 |   25.45 |    -0.1 |  -0.39% | 6: 25.3–26.1 → 6: 25.1–30               | +0.2, -0.3, +1.85; +0.2            | Better   |
| C                     | Longest silence        |    44.7 |   42.45 |   -2.25 |  -5.03% | 6: 30.8–46.1 → 6: 33.3–83.1             | -5.4, -2.5, +24.15; -2.5           | Better   |
| C                     | Reversal               |    21.8 |    24.1 |    +2.3 | +10.55% | 6: 19.6–24.2 → 6: 23.1–25               | +3.75, +2.55, +0.4; +2.55          | Worse    |
| C                     | First correct final    |    25.5 |   25.45 |   -0.05 |   -0.2% | 6: 24.6–30.1 → 6: 24.6–32.2             | +3.3, -0.7, -1.25; -0.7            | Better   |
| C                     | Release → normal       |    1565 |  1468.9 |   -96.1 |  -6.14% | 6: 1558–1597.8 → 6: 1450.1–1491.4       | -89.9, -97.15, -115.5; -97.15      | Better   |
| C                     | Last input → normal    |  1569.6 |  1473.7 |   -95.9 |  -6.11% | 6: 1562.4–1602.4 → 6: 1454.5–1496       | -89.65, -97.15, -115.4; -97.15     | Better   |
| C                     | Working sets max MiB   | 2113.84 |  2119.7 |   +5.86 |  +0.28% | 6: 1978.81–2113.84 → 6: 1947.67–2119.7  | +29.73, -17.06, -52.92; -17.06     | Worse    |
| D                     | Changed inputs/s       |   60.31 |   60.28 |   -0.03 |  -0.06% | 6: 60.22–60.72 → 6: 60.07–60.4          | +0.1, -0.33, -0.03; -0.03          | Observed |
| D                     | Updates/s              |    20.1 |    23.8 |    +3.7 | +18.41% | 6: 18.8–20.2 → 6: 22.6–23.9             | +3.8, +3.65, +4.4; +3.8            | Better   |
| D                     | Image p50              |    59.9 |   55.25 |   -4.65 |  -7.76% | 6: 59–61.7 → 6: 54.4–56.2               | -4.6, -5.85, -3.5; -4.6            | Better   |
| D                     | Image p95              |   74.85 |   61.85 |     -13 | -17.37% | 6: 70.2–77.6 → 6: 61–70.7               | -5.95, -9, -15.4; -9               | Better   |
| D                     | Longest silence        |    66.9 |    63.8 |    -3.1 |  -4.63% | 6: 61.1–75 → 6: 59.9–78.4               | -0.7, +3.7, -4.6; -0.7             | Better   |
| D                     | Reversal               |   85.35 |   66.85 |   -18.5 | -21.68% | 6: 72.1–92.4 → 6: 54.3–76.1             | -25.15, -13.15, -15.65; -15.65     | Better   |
| D                     | First correct final    |   263.6 |   267.2 |    +3.6 |  +1.37% | 6: 258–285.2 → 6: 253.1–278.9           | -9.3, +0.4, +1.95; +0.4            | Worse    |
| D                     | Release → normal       |   257.9 |   261.1 |    +3.2 |  +1.24% | 6: 252.9–278.6 → 6: 248–273             | -8.95, -0.7, +2.3; -0.7            | Worse    |
| D                     | Last input → normal    |   263.6 |   267.2 |    +3.6 |  +1.37% | 6: 258–285.2 → 6: 253.1–278.9           | -9.3, +0.4, +1.95; +0.4            | Worse    |
| D                     | Working sets max MiB   | 1284.16 | 1290.56 |   +6.41 |   +0.5% | 6: 1233.27–1284.16 → 6: 1228.47–1290.56 | -14.16, +31.2, +0.19; +0.19        | Worse    |
| Active 1 Exposure     | Changed inputs/s       |   60.71 |   60.44 |   -0.28 |  -0.45% | 3: 59.64–60.94 → 3: 59.96–60.82         | -0.51, +0.11, +0.31; +0.11         | Observed |
| Active 1 Exposure     | Updates/s              |   53.12 |   52.46 |   -0.66 |  -1.25% | 3: 52.19–55.87 → 3: 48.15–52.88         | -2.98, -4.97, +0.27; -2.98         | Worse    |
| Active 1 Exposure     | Image p50              |    19.2 |    19.3 |    +0.1 |  +0.52% | 3: 18.9–19.5 → 3: 19.2–19.3             | +0.1, -0.3, +0.4; +0.1             | Worse    |
| Active 1 Exposure     | Image p95              |    25.5 |    26.4 |    +0.9 |  +3.53% | 3: 20.1–29 → 3: 26.3–26.7               | +6.2, +1.2, -2.6; +1.2             | Worse    |
| Active 1 Exposure     | Longest silence        |    41.7 |    39.5 |    -2.2 |  -5.28% | 3: 37.7–42.7 → 3: 30.1–41.8             | -3.2, +0.1, -7.6; -3.2             | Better   |
| Active 1 Exposure     | Reversal               |    19.5 |      25 |    +5.5 | +28.21% | 3: 18.4–23.9 → 3: 15.5–42               | +23.6, -4, +1.1; +1.1              | Worse    |
| Active 1 Exposure     | First correct final    |    75.2 |    73.6 |    -1.6 |  -2.13% | 3: 73.6–75.3 → 3: 65.9–75               | -0.2, -9.4, 0; -0.2                | Better   |
| Active 1 Exposure     | Release → normal       |   193.3 |   210.9 |   +17.6 |  +9.11% | 3: 193.2–195.5 → 3: 201.8–227.2         | +31.7, +17.7, +8.5; +17.7          | Worse    |
| Active 1 Exposure     | Last input → normal    |   199.9 |   217.1 |   +17.2 |   +8.6% | 3: 199.6–200.6 → 3: 208–233.4           | +32.8, +17.5, +8.1; +17.5          | Worse    |
| Active 1 Exposure     | Working sets max MiB   | 1386.55 | 1383.63 |   -2.92 |  -0.21% | 3: 1370.38–1386.55 → 3: 1376.38–1383.63 | +6, +6.8, -9.75; +6                | Better   |
| Active 1 Saturation   | Changed inputs/s       |   60.53 |   60.26 |   -0.27 |  -0.45% | 3: 60.38–61.02 → 3: 60.21–60.27         | -0.32, -0.11, -0.77; -0.32         | Observed |
| Active 1 Saturation   | Updates/s              |   52.96 |    57.7 |   +4.74 |  +8.95% | 3: 50.85–55.35 → 3: 52.72–57.76         | +4.74, +2.41, +1.87; +2.41         | Better   |
| Active 1 Saturation   | Image p50              |      19 |    19.1 |    +0.1 |  +0.53% | 3: 19–19.3 → 3: 19.1–19.1               | +0.1, -0.2, +0.1; +0.1             | Worse    |
| Active 1 Saturation   | Image p95              |    24.8 |    20.6 |    -4.2 | -16.94% | 3: 20.1–27.7 → 3: 20.5–25.4             | +0.5, -7.2, +0.6; +0.5             | Better   |
| Active 1 Saturation   | Longest silence        |    28.9 |      28 |    -0.9 |  -3.11% | 3: 27.6–31.6 → 3: 27.5–33.5             | +0.4, -1.4, +1.9; +0.4             | Better   |
| Active 1 Saturation   | Reversal               |    19.8 |    19.8 |       0 |      0% | 3: 19.5–20.9 → 3: 18.5–19.9             | -1.3, +0.4, -1.1; -1.1             | Flat     |
| Active 1 Saturation   | First correct final    |    67.1 |    67.4 |    +0.3 |  +0.45% | 3: 65.6–67.8 → 3: 65.5–75.7             | -2.3, +0.3, +10.1; +0.3            | Worse    |
| Active 1 Saturation   | Release → normal       |   204.6 |   193.7 |   -10.9 |  -5.33% | 3: 204.3–228.5 → 3: 185.6–226.7         | -34.8, -19, +22.4; -19             | Better   |
| Active 1 Saturation   | Last input → normal    |   209.2 |   200.1 |    -9.1 |  -4.35% | 3: 208.9–233.1 → 3: 191.9–233.4         | -33, -17.3, +24.5; -17.3           | Better   |
| Active 1 Saturation   | Working sets max MiB   | 1432.34 | 1438.53 |   +6.19 |  +0.43% | 3: 1407.77–1432.34 → 3: 1386.72–1438.53 | -45.63, -11.08, +19.36; -11.08     | Worse    |
| Active 4 Exposure     | Changed inputs/s       |   60.77 |   60.64 |   -0.14 |  -0.23% | 3: 60.24–61.49 → 3: 60.53–60.99         | +0.29, -0.85, +0.22; +0.22         | Observed |
| Active 4 Exposure     | Updates/s              |    53.8 |   53.06 |   -0.75 |  -1.39% | 3: 48.11–55.22 → 3: 52.96–55.91         | -2.26, -0.75, +7.8; -0.75          | Worse    |
| Active 4 Exposure     | Image p50              |    25.4 |    24.8 |    -0.6 |  -2.36% | 3: 25.2–25.5 → 3: 19.2–25.5             | -0.4, -6.3, +0.1; -0.4             | Better   |
| Active 4 Exposure     | Image p95              |    27.4 |    26.6 |    -0.8 |  -2.92% | 3: 26–28.4 → 3: 26.3–26.7               | +0.3, -1.7, -0.8; -0.8             | Better   |
| Active 4 Exposure     | Longest silence        |    31.1 |    33.1 |      +2 |  +6.43% | 3: 28.5–32.7 → 3: 24.5–34.1             | +4.6, +3, -8.2; +3                 | Worse    |
| Active 4 Exposure     | Reversal               |    25.2 |    25.8 |    +0.6 |  +2.38% | 3: 24.6–25.4 → 3: 17.1–25.9             | +0.7, -7.5, +0.4; +0.4             | Worse    |
| Active 4 Exposure     | First correct final    |    67.4 |    67.2 |    -0.2 |   -0.3% | 3: 66.1–74.6 → 3: 66.5–75.1             | -8.1, +1.1, +7.7; +1.1             | Better   |
| Active 4 Exposure     | Release → normal       |   202.3 |   205.7 |    +3.4 |  +1.68% | 3: 193.5–203.8 → 3: 203.5–213.3         | +11, +1.9, +10; +10                | Worse    |
| Active 4 Exposure     | Last input → normal    |   208.2 |   210.4 |    +2.2 |  +1.06% | 3: 199.8–208.3 → 3: 208–217.8           | +9.5, +2.2, +8.2; +8.2             | Worse    |
| Active 4 Exposure     | Working sets max MiB   | 1455.23 | 1479.95 |  +24.72 |   +1.7% | 3: 1441.89–1455.23 → 3: 1433.06–1479.95 | +38.06, -13.64, -22.17; -13.64     | Worse    |
| Active 4 Saturation   | Changed inputs/s       |   60.68 |   60.59 |   -0.09 |  -0.15% | 3: 60.08–61.65 → 3: 60.54–61.52         | +0.47, -0.13, -0.09; -0.09         | Observed |
| Active 4 Saturation   | Updates/s              |   51.37 |   51.27 |   -0.11 |  -0.21% | 3: 50.57–55.07 → 3: 50.45–55.54         | -4.61, -0.11, +4.97; -0.11         | Worse    |
| Active 4 Saturation   | Image p50              |    19.3 |    24.7 |    +5.4 | +27.98% | 3: 18.9–25.4 → 3: 19.1–25.4             | +0.2, +5.4, 0; +0.2                | Worse    |
| Active 4 Saturation   | Image p95              |    27.6 |    27.1 |    -0.5 |  -1.81% | 3: 27–27.9 → 3: 26.5–27.2               | -1.1, -0.7, +0.1; -0.7             | Better   |
| Active 4 Saturation   | Longest silence        |    29.4 |    33.6 |    +4.2 | +14.29% | 3: 28.7–30.9 → 3: 26.5–44.8             | +15.4, -4.4, +4.9; +4.9            | Worse    |
| Active 4 Saturation   | Reversal               |    17.1 |    27.1 |     +10 | +58.48% | 3: 16.3–26 → 3: 25.5–37.3               | +21, +8.4, +1.1; +8.4              | Worse    |
| Active 4 Saturation   | First correct final    |    67.5 |    67.1 |    -0.4 |  -0.59% | 3: 66.1–67.7 → 3: 66–67.5               | +1, -1.7, 0; 0                     | Better   |
| Active 4 Saturation   | Release → normal       |   210.2 |   202.5 |    -7.7 |  -3.66% | 3: 193.2–212.6 → 3: 196.2–205           | +3, -7.6, -7.7; -7.6               | Better   |
| Active 4 Saturation   | Last input → normal    |   216.3 |   207.2 |    -9.1 |  -4.21% | 3: 199.3–217.2 → 3: 200.5–209.2         | +1.2, -8, -9.1; -8                 | Better   |
| Active 4 Saturation   | Working sets max MiB   | 1533.56 | 1476.67 |  -56.89 |  -3.71% | 3: 1466.81–1533.56 → 3: 1453.48–1476.67 | +7.58, -52.53, -80.08; -52.53      | Better   |
| Active 8 Exposure     | Changed inputs/s       |    60.3 |   60.27 |   -0.03 |  -0.05% | 3: 60.02–61.73 → 3: 60.09–60.96         | +0.95, -1.64, -0.03; -0.03         | Observed |
| Active 8 Exposure     | Updates/s              |   52.76 |   50.08 |   -2.69 |   -5.1% | 3: 51.44–55.01 → 3: 47.71–53.34         | -1.67, -1.37, -5.05; -1.67         | Worse    |
| Active 8 Exposure     | Image p50              |    19.4 |    25.3 |    +5.9 | +30.41% | 3: 19–25.1 → 3: 20.8–25.4               | +6.4, +5.9, -4.3; +5.9             | Worse    |
| Active 8 Exposure     | Image p95              |    27.9 |    26.9 |      -1 |  -3.58% | 3: 26.4–33.7 → 3: 26.8–36.7             | -1, -6.9, +10.3; -1                | Better   |
| Active 8 Exposure     | Longest silence        |    32.3 |    34.1 |    +1.8 |  +5.57% | 3: 27.4–32.9 → 3: 26.5–39.5             | -6.4, +12.1, +1.8; +1.8            | Worse    |
| Active 8 Exposure     | Reversal               |    25.2 |    23.8 |    -1.4 |  -5.56% | 3: 17–28.3 → 3: 19.7–35.9               | +2.7, -4.5, +10.7; +2.7            | Better   |
| Active 8 Exposure     | First correct final    |    67.7 |      74 |    +6.3 |  +9.31% | 3: 67.3–75.4 → 3: 74–75.2               | -1.4, +6.3, +7.9; +6.3             | Worse    |
| Active 8 Exposure     | Release → normal       |   202.8 |   208.3 |    +5.5 |  +2.71% | 3: 195.7–210.4 → 3: 203.6–209.5         | -6.8, +12.6, +6.7; +6.7            | Worse    |
| Active 8 Exposure     | Last input → normal    |     209 |   215.1 |    +6.1 |  +2.92% | 3: 199.8–216.8 → 3: 208–215.7           | -8.8, +15.3, +6.7; +6.7            | Worse    |
| Active 8 Exposure     | Working sets max MiB   | 1575.38 | 1550.72 |  -24.66 |  -1.57% | 3: 1531.56–1575.38 → 3: 1523.02–1550.72 | -8.55, -15.67, -37.13; -15.67      | Better   |
| Active 8 Saturation   | Changed inputs/s       |   59.94 |   60.15 |   +0.21 |  +0.35% | 3: 59.93–60.32 → 3: 59.9–60.27          | +0.21, -0.42, +0.35; +0.21         | Observed |
| Active 8 Saturation   | Updates/s              |   52.78 |   50.13 |   -2.65 |  -5.02% | 3: 49.94–57.44 → 3: 45.2–54.9           | -7.32, +2.13, -4.73; -4.73         | Worse    |
| Active 8 Saturation   | Image p50              |    24.6 |    20.6 |      -4 | -16.26% | 3: 24.5–24.8 → 3: 19.6–25.2             | -4, +0.4, -4.9; -4                 | Better   |
| Active 8 Saturation   | Image p95              |    28.9 |    32.7 |    +3.8 | +13.15% | 3: 27.8–33.6 → 3: 27.1–35.6             | +4.9, -6.5, +6.7; +4.9             | Worse    |
| Active 8 Saturation   | Longest silence        |    32.6 |    33.9 |    +1.3 |  +3.99% | 3: 25.4–49.5 → 3: 33.2–34.1             | +8.7, +0.6, -15.6; +0.6            | Worse    |
| Active 8 Saturation   | Reversal               |    25.5 |    24.6 |    -0.9 |  -3.53% | 3: 24.6–36.4 → 3: 19.1–24.8             | 0, -0.7, -17.3; -0.7               | Better   |
| Active 8 Saturation   | First correct final    |    74.8 |    74.1 |    -0.7 |  -0.94% | 3: 67–75.5 → 3: 73.9–74.8               | -1.4, +7.8, -0.9; -0.9             | Better   |
| Active 8 Saturation   | Release → normal       |   203.7 |   202.8 |    -0.9 |  -0.44% | 3: 202.4–215.7 → 3: 201–219.1           | +0.4, -2.7, +3.4; +0.4             | Better   |
| Active 8 Saturation   | Last input → normal    |   208.6 |   210.3 |    +1.7 |  +0.81% | 3: 208.5–224.2 → 3: 209–225.4           | +0.4, +1.8, +1.2; +1.2             | Worse    |
| Active 8 Saturation   | Working sets max MiB   | 1657.66 | 1632.98 |  -24.67 |  -1.49% | 3: 1646.89–1657.66 → 3: 1622.8–1632.98  | -24.67, -24.09, -24.75; -24.67     | Better   |
| Active 16 Exposure    | Changed inputs/s       |   60.36 |   60.24 |   -0.12 |   -0.2% | 3: 60.17–61.32 → 3: 60.12–60.48         | -0.83, -0.24, +0.08; -0.24         | Observed |
| Active 16 Exposure    | Updates/s              |   37.73 |   37.65 |   -0.08 |   -0.2% | 3: 37.6–38.32 → 3: 35.07–40.32          | +2, -2.66, +0.05; +0.05            | Worse    |
| Active 16 Exposure    | Image p50              |    26.2 |    25.4 |    -0.8 |  -3.05% | 3: 25.5–34 → 3: 25.2–28.4               | -8.6, -0.3, +2.2; -0.3             | Better   |
| Active 16 Exposure    | Image p95              |    42.2 |      38 |    -4.2 |  -9.95% | 3: 37.1–44.5 → 3: 36.8–44               | +1.8, -7.7, +0.9; +0.9             | Better   |
| Active 16 Exposure    | Longest silence        |    33.4 |    35.3 |    +1.9 |  +5.69% | 3: 33.1–39.8 → 3: 34.1–45.8             | +1, +12.4, -4.5; +1                | Worse    |
| Active 16 Exposure    | Reversal               |    33.1 |    32.1 |      -1 |  -3.02% | 3: 24.8–44.9 → 3: 23.6–42.7             | -2.2, -1.2, -1; -1.2               | Better   |
| Active 16 Exposure    | First correct final    |      76 |      76 |       0 |      0% | 3: 70.4–83.7 → 3: 74.8–84.5             | -8.9, +14.1, 0; 0                  | Flat     |
| Active 16 Exposure    | Release → normal       |   210.8 |   220.6 |    +9.8 |  +4.65% | 3: 206.8–211.8 → 3: 218.9–229.8         | +18, +12.1, +9.8; +12.1            | Worse    |
| Active 16 Exposure    | Last input → normal    |   215.8 |   225.4 |    +9.6 |  +4.45% | 3: 211.8–216.8 → 3: 225.2–234.6         | +17.8, +13.4, +9.6; +13.4          | Worse    |
| Active 16 Exposure    | Working sets max MiB   | 1692.83 | 1655.78 |  -37.05 |  -2.19% | 3: 1632.86–1692.83 → 3: 1640.09–1655.78 | +7.23, -26.69, -51.78; -26.69      | Better   |
| Active 16 Saturation  | Changed inputs/s       |   60.06 |   60.12 |   +0.06 |   +0.1% | 3: 59.9–60.74 → 3: 59.3–60.26           | -0.49, +0.23, -0.76; -0.49         | Observed |
| Active 16 Saturation  | Updates/s              |   37.43 |   35.15 |   -2.29 |   -6.1% | 3: 35.43–42.54 → 3: 34.59–40.08         | -0.28, +2.65, -7.95; -0.28         | Worse    |
| Active 16 Saturation  | Image p50              |    27.7 |    25.7 |      -2 |  -7.22% | 3: 25.6–27.8 → 3: 25.1–25.8             | +0.1, -2.6, -2; -2                 | Better   |
| Active 16 Saturation  | Image p95              |    44.5 |    37.4 |    -7.1 | -15.96% | 3: 37.2–44.5 → 3: 37.2–41.7             | +4.5, -7.3, -7.1; -7.1             | Better   |
| Active 16 Saturation  | Longest silence        |    35.8 |    40.2 |    +4.4 | +12.29% | 3: 35.5–39.9 → 3: 34.4–49.7             | +9.8, -1.1, +4.4; +4.4             | Worse    |
| Active 16 Saturation  | Reversal               |    33.7 |    36.5 |    +2.8 |  +8.31% | 3: 23.7–42.7 → 3: 35.7–43.1             | -7, +2.8, +19.4; +2.8              | Worse    |
| Active 16 Saturation  | First correct final    |    84.3 |    90.4 |    +6.1 |  +7.24% | 3: 70.3–92.3 → 3: 73.8–92.1             | +21.8, -10.5, -1.9; -1.9           | Worse    |
| Active 16 Saturation  | Release → normal       |   215.2 |   222.2 |      +7 |  +3.25% | 3: 209.6–237 → 3: 218.2–226             | +10.8, +8.6, -14.8; +8.6           | Worse    |
| Active 16 Saturation  | Last input → normal    |   220.2 |   232.9 |   +12.7 |  +5.77% | 3: 217.8–241.9 → 3: 225.1–233.5         | +12.7, +7.3, -8.4; +7.3            | Worse    |
| Active 16 Saturation  | Working sets max MiB   | 1701.39 | 1662.16 |  -39.23 |  -2.31% | 3: 1669.09–1701.39 → 3: 1645.34–1662.16 | -12.81, -26.81, -56.05; -26.81     | Better   |
| Neutral 1 Exposure    | Changed inputs/s       |   60.53 |   60.77 |   +0.25 |  +0.41% | 3: 60.41–60.67 → 3: 60.47–60.84         | +0.17, -0.06, +0.37; +0.17         | Observed |
| Neutral 1 Exposure    | Updates/s              |    45.4 |   43.09 |    -2.3 |  -5.08% | 3: 40.27–45.5 → 3: 43.05–45.35          | -2.41, -0.05, +2.78; -0.05         | Worse    |
| Neutral 1 Exposure    | Image p50              |    19.2 |    19.1 |    -0.1 |  -0.52% | 3: 19.2–19.5 → 3: 19.1–19.2             | 0, -0.1, -0.4; -0.1                | Better   |
| Neutral 1 Exposure    | Image p95              |    25.1 |      27 |    +1.9 |  +7.57% | 3: 24.2–34.7 → 3: 25.1–27.3             | -7.7, +0.9, +2.2; +0.9             | Worse    |
| Neutral 1 Exposure    | Longest silence        |    99.1 |    99.4 |    +0.3 |   +0.3% | 3: 98.7–109.3 → 3: 97.5–115.7           | +6.4, +0.7, -1.6; +0.7             | Worse    |
| Neutral 1 Exposure    | Reversal               |    19.1 |    19.4 |    +0.3 |  +1.57% | 3: 17.6–19.2 → 3: 19.1–19.8             | 0, +0.6, +1.8; +0.6                | Worse    |
| Neutral 1 Exposure    | First correct final    |      33 |    34.9 |    +1.9 |  +5.76% | 3: 31.5–35.3 → 3: 32.8–75.3             | +42.3, -0.4, +1.3; +1.3            | Worse    |
| Neutral 1 Exposure    | Release → normal       |   227.8 |   210.1 |   -17.7 |  -7.77% | 3: 217.6–228.1 → 3: 192.4–235.9         | +8.1, -35.7, -7.5; -7.5            | Better   |
| Neutral 1 Exposure    | Last input → normal    |   231.7 |   216.1 |   -15.6 |  -6.73% | 3: 224.3–234.5 → 3: 198.5–239.9         | +8.2, -36, -8.2; -8.2              | Better   |
| Neutral 1 Exposure    | Working sets max MiB   | 1362.89 | 1366.59 |    +3.7 |  +0.27% | 3: 1327.3–1362.89 → 3: 1329.89–1366.59  | +2.59, +0.56, +3.7; +2.59          | Worse    |
| Neutral 1 Saturation  | Changed inputs/s       |   60.24 |   60.38 |   +0.14 |  +0.23% | 3: 60.12–60.51 → 3: 60.12–60.96         | +0.72, +0.26, -0.39; +0.26         | Observed |
| Neutral 1 Saturation  | Updates/s              |   55.22 |   57.62 |   +2.39 |  +4.34% | 3: 55.11–57.99 → 3: 55.35–58.42         | +3.2, +0.24, -0.38; +0.24          | Better   |
| Neutral 1 Saturation  | Image p50              |    19.1 |    19.1 |       0 |      0% | 3: 19–19.2 → 3: 19.1–25                 | -0.1, +5.9, +0.1; +0.1             | Flat     |
| Neutral 1 Saturation  | Image p95              |    20.2 |    26.1 |    +5.9 | +29.21% | 3: 20.2–25.5 → 3: 25.1–28.1             | +7.9, +5.9, -0.4; +5.9             | Worse    |
| Neutral 1 Saturation  | Longest silence        |    31.8 |    27.3 |    -4.5 | -14.15% | 3: 26.9–32.8 → 3: 26.7–30               | -1.8, -6.1, +0.4; -1.8             | Better   |
| Neutral 1 Saturation  | Reversal               |    19.4 |      19 |    -0.4 |  -2.06% | 3: 18.7–20.2 → 3: 17.8–25.4             | -2.4, +6, +0.3; +0.3               | Better   |
| Neutral 1 Saturation  | First correct final    |    66.8 |    74.4 |    +7.6 | +11.38% | 3: 66.2–83.8 → 3: 67.3–75.1             | -9.4, +1.1, +8.3; +1.1             | Worse    |
| Neutral 1 Saturation  | Release → normal       |     201 |   201.8 |    +0.8 |   +0.4% | 3: 187.6–227.1 → 3: 194–215.7           | -11.4, -7, +14.2; -7               | Worse    |
| Neutral 1 Saturation  | Last input → normal    |   207.4 |   208.3 |    +0.9 |  +0.43% | 3: 191.7–233.4 → 3: 200.4–223.8         | -9.6, -7, +16.6; -7                | Worse    |
| Neutral 1 Saturation  | Working sets max MiB   | 1390.33 | 1415.98 |  +25.66 |  +1.85% | 3: 1358.45–1390.33 → 3: 1376.92–1415.98 | +43.3, -13.41, +48.98; +43.3       | Worse    |
| Neutral 4 Exposure    | Changed inputs/s       |   60.85 |    61.3 |   +0.45 |  +0.74% | 3: 59.82–61.1 → 3: 60.15–61.51          | +0.41, +0.33, +0.45; +0.41         | Observed |
| Neutral 4 Exposure    | Updates/s              |   43.28 |   42.61 |   -0.67 |  -1.55% | 3: 43.1–44.87 → 3: 40.87–43.57          | +0.29, -2.26, -2.23; -2.23         | Worse    |
| Neutral 4 Exposure    | Image p50              |    19.4 |    19.2 |    -0.2 |  -1.03% | 3: 18.9–25.3 → 3: 19.1–24.4             | -6.2, +0.3, +5; +0.3               | Better   |
| Neutral 4 Exposure    | Image p95              |    36.7 |    32.1 |    -4.6 | -12.53% | 3: 25.3–37.1 → 3: 28.5–35.4             | -4.6, -1.7, +3.2; -1.7             | Better   |
| Neutral 4 Exposure    | Longest silence        |   105.8 |     115 |    +9.2 |   +8.7% | 3: 98.5–106.7 → 3: 95.3–118             | +11.3, -10.5, +16.5; +11.3         | Worse    |
| Neutral 4 Exposure    | Reversal               |    19.6 |    28.6 |      +9 | +45.92% | 3: 18.4–25.7 → 3: 16–35.4               | +2.9, +17, -3.6; +2.9              | Worse    |
| Neutral 4 Exposure    | First correct final    |   125.3 |   132.7 |    +7.4 |  +5.91% | 3: 123.9–144.2 → 3: 116–135.2           | -9.3, +8.8, -9; -9                 | Worse    |
| Neutral 4 Exposure    | Release → normal       |   237.2 |   219.7 |   -17.5 |  -7.38% | 3: 216.8–252.4 → 3: 219.2–237.1         | -32.7, +2.4, -0.1; -0.1            | Better   |
| Neutral 4 Exposure    | Last input → normal    |   241.8 |   225.3 |   -16.5 |  -6.82% | 3: 222.8–258.5 → 3: 224–241.7           | -34.5, +2.5, -0.1; -0.1            | Better   |
| Neutral 4 Exposure    | Working sets max MiB   | 1470.97 | 1447.19 |  -23.78 |  -1.62% | 3: 1420.02–1470.97 → 3: 1430.06–1447.19 | -40.91, +1.63, +27.17; +1.63       | Better   |
| Neutral 4 Saturation  | Changed inputs/s       |   60.39 |    60.3 |   -0.09 |  -0.15% | 3: 60.06–60.74 → 3: 60.26–60.48         | -0.44, +0.2, +0.09; +0.09          | Observed |
| Neutral 4 Saturation  | Updates/s              |   55.36 |    50.4 |   -4.96 |  -8.95% | 3: 55.06–55.68 → 3: 50.21–55.28         | -0.41, -4.84, -4.96; -4.84         | Worse    |
| Neutral 4 Saturation  | Image p50              |    25.2 |    19.2 |      -6 | -23.81% | 3: 19–25.4 → 3: 18.9–25.3               | -0.1, -0.1, -6; -0.1               | Better   |
| Neutral 4 Saturation  | Image p95              |    26.5 |    27.4 |    +0.9 |   +3.4% | 3: 25.9–27.7 → 3: 26.6–28.4             | +1.5, +0.7, +0.1; +0.7             | Worse    |
| Neutral 4 Saturation  | Longest silence        |    32.7 |    34.5 |    +1.8 |   +5.5% | 3: 27.2–33.6 → 3: 28.5–42.5             | -4.2, +0.9, +15.3; +0.9            | Worse    |
| Neutral 4 Saturation  | Reversal               |    25.3 |      24 |    -1.3 |  -5.14% | 3: 18.9–25.4 → 3: 19.2–25.3             | -1.3, +6.4, -6.2; -1.3             | Better   |
| Neutral 4 Saturation  | First correct final    |    67.5 |    75.4 |    +7.9 |  +11.7% | 3: 65.4–74.4 → 3: 68–75.5               | +0.5, +1, +10.1; +1                | Worse    |
| Neutral 4 Saturation  | Release → normal       |   201.9 |   209.9 |      +8 |  +3.96% | 3: 201.9–220.1 → 3: 195.7–228.1         | +8, -6.2, +8; +8                   | Worse    |
| Neutral 4 Saturation  | Last input → normal    |   208.2 |   216.6 |    +8.4 |  +4.03% | 3: 208.2–225 → 3: 199.9–234.4           | +9.4, -8.3, +8.4; +8.4             | Worse    |
| Neutral 4 Saturation  | Working sets max MiB   | 1449.31 | 1474.13 |  +24.81 |  +1.71% | 3: 1419.11–1449.31 → 3: 1455.63–1474.13 | +55.02, +7.2, +35.34; +35.34       | Worse    |
| Neutral 8 Exposure    | Changed inputs/s       |    60.3 |   60.33 |   +0.03 |  +0.05% | 3: 60.29–60.73 → 3: 60.2–60.58          | +0.27, +0.05, -0.53; +0.05         | Observed |
| Neutral 8 Exposure    | Updates/s              |   45.21 |   40.13 |   -5.08 | -11.24% | 3: 40.49–45.23 → 3: 37.71–42.91         | -2.32, -7.51, -0.36; -2.32         | Worse    |
| Neutral 8 Exposure    | Image p50              |    25.5 |    25.3 |    -0.2 |  -0.78% | 3: 25.5–25.6 → 3: 19.3–25.6             | +0.1, -0.2, -6.3; -0.2             | Better   |
| Neutral 8 Exposure    | Image p95              |    27.1 |      36 |    +8.9 | +32.84% | 3: 26.3–41.8 → 3: 25.6–36.1             | -5.7, +9.7, -1.5; -1.5             | Worse    |
| Neutral 8 Exposure    | Longest silence        |   100.8 |   109.4 |    +8.6 |  +8.53% | 3: 83.7–100.9 → 3: 101.3–112.5          | +8.5, +11.7, +17.6; +11.7          | Worse    |
| Neutral 8 Exposure    | Reversal               |    26.4 |    19.1 |    -7.3 | -27.65% | 3: 26–26.8 → 3: 17.2–25.9               | -0.5, -8.8, -7.7; -7.7             | Better   |
| Neutral 8 Exposure    | First correct final    |     133 |   126.1 |    -6.9 |  -5.19% | 3: 116.6–134 → 3: 125.7–142.1           | -7.9, -7.3, +25.5; -7.3            | Better   |
| Neutral 8 Exposure    | Release → normal       |   221.8 |     219 |    -2.8 |  -1.26% | 3: 219.7–235.2 → 3: 209.6–227.5         | -10.1, -16.2, +5.7; -10.1          | Better   |
| Neutral 8 Exposure    | Last input → normal    |   226.5 |   223.7 |    -2.8 |  -1.24% | 3: 226.2–241.3 → 3: 216.4–233.9         | -9.8, -17.6, +7.4; -9.8            | Better   |
| Neutral 8 Exposure    | Working sets max MiB   | 1542.86 | 1565.39 |  +22.53 |  +1.46% | 3: 1534.97–1542.86 → 3: 1537.34–1565.39 | +18.59, -5.52, +30.42; +18.59      | Worse    |
| Neutral 8 Saturation  | Changed inputs/s       |   60.27 |   60.82 |   +0.55 |  +0.91% | 3: 60.15–60.3 → 3: 60.15–60.94          | -0.15, +0.79, +0.55; +0.55         | Observed |
| Neutral 8 Saturation  | Updates/s              |   50.25 |   50.13 |   -0.13 |  -0.25% | 3: 50.23–55.14 → 3: 45.71–53.22         | -0.13, -9.43, +2.99; -0.13         | Worse    |
| Neutral 8 Saturation  | Image p50              |    19.2 |      25 |    +5.8 | +30.21% | 3: 19.1–25.1 → 3: 20.1–25.2             | +0.1, +0.9, +5.9; +0.9             | Worse    |
| Neutral 8 Saturation  | Image p95              |      28 |    26.4 |    -1.6 |  -5.71% | 3: 26.2–28.3 → 3: 26.2–33.5             | +0.2, +5.5, -2.1; +0.2             | Better   |
| Neutral 8 Saturation  | Longest silence        |    33.4 |    44.6 |   +11.2 | +33.53% | 3: 28.7–34.7 → 3: 28.6–60.2             | +15.9, +25.5, -4.8; +15.9          | Worse    |
| Neutral 8 Saturation  | Reversal               |    18.8 |    25.5 |    +6.7 | +35.64% | 3: 17.1–26.2 → 3: 19–26                 | -0.7, +8.9, +0.2; +0.2             | Worse    |
| Neutral 8 Saturation  | First correct final    |    75.5 |    75.2 |    -0.3 |   -0.4% | 3: 75.3–75.6 → 3: 74.3–83.3             | +7.8, -0.1, -1.3; -0.1             | Better   |
| Neutral 8 Saturation  | Release → normal       |   203.1 |   209.2 |    +6.1 |     +3% | 3: 203–211.5 → 3: 203.2–210.3           | -1.2, +6.2, +0.1; +0.1             | Worse    |
| Neutral 8 Saturation  | Last input → normal    |   209.3 |   217.4 |    +8.1 |  +3.87% | 3: 207.7–216.8 → 3: 208.2–217.4         | +0.6, +8.1, +0.5; +0.6             | Worse    |
| Neutral 8 Saturation  | Working sets max MiB   | 1633.52 | 1658.98 |  +25.47 |  +1.56% | 3: 1609.63–1633.52 → 3: 1589.66–1658.98 | +24.28, -19.97, +25.47; +24.28     | Worse    |
| Neutral 16 Exposure   | Changed inputs/s       |   60.59 |   60.41 |   -0.18 |   -0.3% | 3: 60.05–61.02 → 3: 59.07–60.48         | -0.98, -0.61, -0.11; -0.61         | Observed |
| Neutral 16 Exposure   | Updates/s              |    30.3 |   30.24 |   -0.05 |  -0.18% | 3: 30.02–30.51 → 3: 30.2–32             | +1.97, -0.31, -0.05; -0.05         | Worse    |
| Neutral 16 Exposure   | Image p50              |    25.6 |    25.4 |    -0.2 |  -0.78% | 3: 25.3–35 → 3: 25.4–25.6               | -9.4, +0.1, -0.2; -0.2             | Better   |
| Neutral 16 Exposure   | Image p95              |    36.6 |      37 |    +0.4 |  +1.09% | 3: 36.6–40.7 → 3: 36.8–44.4             | +7.8, +0.2, -3.7; +0.2             | Worse    |
| Neutral 16 Exposure   | Longest silence        |   108.2 |   111.7 |    +3.5 |  +3.23% | 3: 95.7–114 → 3: 97.5–114.2             | +1.8, +3.5, +0.2; +1.8             | Worse    |
| Neutral 16 Exposure   | Reversal               |    25.4 |    25.6 |    +0.2 |  +0.79% | 3: 24.6–36.3 → 3: 25.5–33.7             | -2.6, +0.9, +0.2; +0.2             | Worse    |
| Neutral 16 Exposure   | First correct final    |   141.5 |   152.5 |     +11 |  +7.77% | 3: 140.8–142.7 → 3: 141.9–156.7         | +14, +0.4, +11.7; +11.7            | Worse    |
| Neutral 16 Exposure   | Release → normal       |   228.8 |   228.6 |    -0.2 |  -0.09% | 3: 226.3–243.1 → 3: 226–246.6           | +3.5, -0.2, -0.3; -0.2             | Better   |
| Neutral 16 Exposure   | Last input → normal    |   233.9 |   233.5 |    -0.4 |  -0.17% | 3: 233.7–249.9 → 3: 232.9–258.1         | +8.2, -0.4, -0.8; -0.4             | Better   |
| Neutral 16 Exposure   | Working sets max MiB   | 1675.33 | 1693.03 |   +17.7 |  +1.06% | 3: 1624.64–1675.33 → 3: 1645.53–1693.03 | +17.7, +11.03, +49.59; +17.7       | Worse    |
| Neutral 16 Saturation | Changed inputs/s       |   60.47 |   60.61 |   +0.14 |  +0.23% | 3: 60.2–61.63 → 3: 60.45–60.68          | -1.18, +0.14, +0.49; +0.14         | Observed |
| Neutral 16 Saturation | Updates/s              |   37.79 |   35.35 |   -2.44 |  -6.45% | 3: 35.11–38.52 → 3: 35.26–35.4          | -3.26, -2.44, +0.28; -2.44         | Worse    |
| Neutral 16 Saturation | Image p50              |    27.9 |    25.2 |    -2.7 |  -9.68% | 3: 25.2–34.6 → 3: 25.2–25.4             | -9.4, -2.7, +0.2; -2.7             | Better   |
| Neutral 16 Saturation | Image p95              |    42.1 |    36.4 |    -5.7 | -13.54% | 3: 37–42.3 → 3: 34.9–36.7               | -5.6, -2.1, -5.7; -5.6             | Better   |
| Neutral 16 Saturation | Longest silence        |    45.5 |    50.2 |    +4.7 | +10.33% | 3: 38.1–50.7 → 3: 49.7–60.1             | +11.6, -0.5, +14.6; +11.6          | Worse    |
| Neutral 16 Saturation | Reversal               |    32.9 |      52 |   +19.1 | +58.05% | 3: 27.9–37.9 → 3: 42–52.2               | +19.3, +14.1, +14.1; +14.1         | Worse    |
| Neutral 16 Saturation | First correct final    |    84.9 |    79.6 |    -5.3 |  -6.24% | 3: 84.1–84.9 → 3: 75.6–84.7             | -9.3, -5.3, +0.6; -5.3             | Better   |
| Neutral 16 Saturation | Release → normal       |   212.8 |   211.7 |    -1.1 |  -0.52% | 3: 211.6–220.4 → 3: 210–221.2           | -8.7, -2.8, +9.6; -2.8             | Better   |
| Neutral 16 Saturation | Last input → normal    |   217.6 |   216.5 |    -1.1 |  -0.51% | 3: 216.9–225 → 3: 215.1–225.9           | -8.5, -2.5, +9; -2.5               | Better   |
| Neutral 16 Saturation | Working sets max MiB   | 1666.16 | 1683.38 |  +17.22 |  +1.03% | 3: 1637.38–1666.16 → 3: 1618.58–1683.38 | +8.34, -18.8, +30.8; +8.34         | Worse    |
| Ordered 1 Exposure    | Changed inputs/s       |   60.59 |   60.67 |   +0.08 |  +0.13% | 3: 60.54–60.79 → 3: 60.26–60.88         | +0.29, +0.12, -0.53; +0.12         | Observed |
| Ordered 1 Exposure    | Updates/s              |   55.72 |   55.23 |   -0.49 |  -0.88% | 3: 55.5–58.07 → 3: 50.74–55.61          | -7.33, +0.11, -0.49; -0.49         | Worse    |
| Ordered 1 Exposure    | Image p50              |    24.6 |    20.4 |    -4.2 | -17.07% | 3: 19.8–24.8 → 3: 19.6–24.2             | -5.2, +0.6, -0.4; -0.4             | Better   |
| Ordered 1 Exposure    | Image p95              |    25.2 |    25.1 |    -0.1 |   -0.4% | 3: 25.1–25.4 → 3: 25.1–25.8             | -0.1, 0, +0.4; 0                   | Better   |
| Ordered 1 Exposure    | Longest silence        |    32.9 |    29.1 |    -3.8 | -11.55% | 3: 31.9–34 → 3: 27.2–48.6               | +15.7, -6.8, -2.8; -2.8            | Better   |
| Ordered 1 Exposure    | Reversal               |    24.4 |    24.6 |    +0.2 |  +0.82% | 3: 9.2–25.2 → 3: 18.2–25                | -0.6, +9, +0.6; +0.6               | Worse    |
| Ordered 1 Exposure    | First correct final    |    26.4 |    16.1 |   -10.3 | -39.02% | 3: 16.6–26.8 → 3: 15.2–26.7             | -1.4, -10.7, +0.3; -1.4            | Better   |
| Ordered 1 Exposure    | Release → normal       |  1116.4 |  1110.5 |    -5.9 |  -0.53% | 3: 1103.1–1125.3 → 3: 1104.3–1136.8     | +11.5, +1.2, -5.9; +1.2            | Better   |
| Ordered 1 Exposure    | Last input → normal    |  1120.7 |  1115.2 |    -5.5 |  -0.49% | 3: 1107.9–1130.2 → 3: 1109.5–1142       | +11.8, +1.6, -5.5; +1.6            | Better   |
| Ordered 1 Exposure    | Working sets max MiB   | 1674.55 |  1664.2 |  -10.34 |  -0.62% | 3: 1601.88–1674.55 → 3: 1655.02–1664.2  | +62.33, +6.02, -19.53; +6.02       | Better   |
| Ordered 1 Saturation  | Changed inputs/s       |   60.32 |   60.29 |   -0.03 |  -0.05% | 3: 60.27–60.36 → 3: 60.09–60.29         | -0.27, -0.03, +0.02; -0.03         | Observed |
| Ordered 1 Saturation  | Updates/s              |   55.33 |   50.08 |   -5.26 |   -9.5% | 3: 47.71–57.8 → 3: 45.21–55.26          | -5.26, -2.54, -2.5; -2.54          | Worse    |
| Ordered 1 Saturation  | Image p50              |    19.8 |    19.6 |    -0.2 |  -1.01% | 3: 19.7–24.3 → 3: 19.5–20.3             | -4.8, +0.5, -0.1; -0.1             | Better   |
| Ordered 1 Saturation  | Image p95              |    25.1 |    27.7 |    +2.6 | +10.36% | 3: 25.1–27.1 → 3: 25.1–28.4             | +2.6, -2, +3.3; +2.6               | Worse    |
| Ordered 1 Saturation  | Longest silence        |    44.4 |    34.3 |   -10.1 | -22.75% | 3: 28.9–44.7 → 3: 28.1–61.3             | -10.4, -0.8, +16.9; -0.8           | Better   |
| Ordered 1 Saturation  | Reversal               |    19.6 |      19 |    -0.6 |  -3.06% | 3: 19.3–24.5 → 3: 9.6–24.4              | -5.5, -9.7, +4.8; -5.5             | Better   |
| Ordered 1 Saturation  | First correct final    |    26.1 |    16.9 |    -9.2 | -35.25% | 3: 17.1–26.7 → 3: 16.7–17.3             | -0.2, -10, -8.8; -8.8              | Better   |
| Ordered 1 Saturation  | Release → normal       |  1088.6 |    1110 |   +21.4 |  +1.97% | 3: 1079.4–1139 → 3: 1092–1118           | -29, +12.6, +29.4; +12.6           | Worse    |
| Ordered 1 Saturation  | Last input → normal    |  1093.3 |  1114.9 |   +21.6 |  +1.98% | 3: 1083.9–1143.9 → 3: 1097.4–1123       | -29, +13.5, +29.7; +13.5           | Worse    |
| Ordered 1 Saturation  | Working sets max MiB   | 1730.72 | 1728.59 |   -2.13 |  -0.12% | 3: 1645.13–1730.72 → 3: 1650.83–1728.59 | +5.7, -2.13, -9.66; -2.13          | Better   |
| Ordered 4 Exposure    | Changed inputs/s       |   60.56 |   60.21 |   -0.35 |  -0.58% | 3: 60.53–60.71 → 3: 60.14–60.36         | -0.17, -0.42, -0.5; -0.42          | Observed |
| Ordered 4 Exposure    | Updates/s              |   55.65 |   50.11 |   -5.54 |  -9.96% | 3: 55.49–58.04 → 3: 47.67–55.33         | -0.15, -7.92, -7.99; -7.92         | Worse    |
| Ordered 4 Exposure    | Image p50              |    24.4 |    23.9 |    -0.5 |  -2.05% | 3: 19.8–24.5 → 3: 23.6–24.5             | 0, +4.1, -0.8; 0                   | Better   |
| Ordered 4 Exposure    | Image p95              |    25.1 |      28 |    +2.9 | +11.55% | 3: 20.8–25.9 → 3: 25.4–28.2             | -0.5, +7.2, +3.1; +3.1             | Worse    |
| Ordered 4 Exposure    | Longest silence        |    27.1 |    30.6 |    +3.5 | +12.92% | 3: 26.8–29.6 → 3: 28.4–41.9             | +1.6, +1, +14.8; +1.6              | Worse    |
| Ordered 4 Exposure    | Reversal               |      23 |    19.4 |    -3.6 | -15.65% | 3: 20.8–23.4 → 3: 16.3–24.5             | +1.1, -4.5, -3.6; -3.6             | Better   |
| Ordered 4 Exposure    | First correct final    |    26.6 |    27.8 |    +1.2 |  +4.51% | 3: 26.1–27.3 → 3: 26.4–28.4             | +1.1, +0.3, +1.2; +1.1             | Worse    |
| Ordered 4 Exposure    | Release → normal       |  1104.9 |  1131.6 |   +26.7 |  +2.42% | 3: 1101.7–1105.5 → 3: 1115.4–1154.7     | +29.9, +9.9, +49.8; +29.9          | Worse    |
| Ordered 4 Exposure    | Last input → normal    |  1109.9 |  1136.7 |   +26.8 |  +2.41% | 3: 1106.9–1110.4 → 3: 1120.5–1159.7     | +29.8, +10.1, +49.8; +29.8         | Worse    |
| Ordered 4 Exposure    | Working sets max MiB   | 1721.44 | 1728.39 |   +6.95 |   +0.4% | 3: 1708.44–1721.44 → 3: 1718.59–1728.39 | -2.28, +7.09, +10.16; +7.09        | Worse    |
| Ordered 4 Saturation  | Changed inputs/s       |   60.54 |   60.35 |    -0.2 |  -0.33% | 3: 60.29–61.59 → 3: 60.2–60.9           | -0.2, -0.69, -0.09; -0.2           | Observed |
| Ordered 4 Saturation  | Updates/s              |   52.98 |   50.75 |   -2.23 |  -4.21% | 3: 52.75–53.89 → 3: 42.64–52.8          | -0.17, -3.14, -10.11; -3.14        | Worse    |
| Ordered 4 Saturation  | Image p50              |    24.3 |    24.4 |    +0.1 |  +0.41% | 3: 19.8–24.4 → 3: 19.8–24.7             | +0.4, +4.6, -4.6; +0.4             | Worse    |
| Ordered 4 Saturation  | Image p95              |    25.3 |    28.8 |    +3.5 | +13.83% | 3: 25.2–27.7 → 3: 27.8–33.1             | +2.6, +5.4, +3.5; +3.5             | Worse    |
| Ordered 4 Saturation  | Longest silence        |    43.7 |    38.5 |    -5.2 |  -11.9% | 3: 29.3–45.6 → 3: 34.2–46.9             | -9.5, +9.2, +1.3; +1.3             | Better   |
| Ordered 4 Saturation  | Reversal               |      25 |    41.7 |   +16.7 |  +66.8% | 3: 20.6–25 → 3: 24.8–42                 | -0.2, +21.1, +17; +17              | Worse    |
| Ordered 4 Saturation  | First correct final    |    26.5 |    24.8 |    -1.7 |  -6.42% | 3: 25.2–27.1 → 3: 24.7–29.2             | -2.3, +2.7, -0.5; -0.5             | Better   |
| Ordered 4 Saturation  | Release → normal       |  1125.1 |  1133.7 |    +8.6 |  +0.76% | 3: 1119.3–1129.7 → 3: 1112.6–1171.2     | +4, -6.7, +46.1; +4                | Worse    |
| Ordered 4 Saturation  | Last input → normal    |  1129.8 |  1138.3 |    +8.5 |  +0.75% | 3: 1124.5–1134.7 → 3: 1117.6–1176       | +3.6, -6.9, +46.2; +3.6            | Worse    |
| Ordered 4 Saturation  | Working sets max MiB   | 1780.14 | 1836.39 |  +56.25 |  +3.16% | 3: 1728.58–1780.14 → 3: 1763.19–1836.39 | +34.61, +67.28, -2.98; +34.61      | Worse    |
| Ordered 8 Exposure    | Changed inputs/s       |   60.56 |   60.53 |   -0.03 |  -0.05% | 3: 60.33–60.88 → 3: 59.67–60.82         | -1.21, +0.49, -0.03; -0.03         | Observed |
| Ordered 8 Exposure    | Updates/s              |   52.99 |   55.49 |    +2.5 |  +4.71% | 3: 50.28–53.27 → 3: 54.7–55.75          | +1.43, +5.48, +2.5; +2.5           | Better   |
| Ordered 8 Exposure    | Image p50              |    24.6 |    24.3 |    -0.3 |  -1.22% | 3: 24.5–25.2 → 3: 24.3–24.4             | -0.3, -0.1, -0.9; -0.3             | Better   |
| Ordered 8 Exposure    | Image p95              |    25.4 |    25.5 |    +0.1 |  +0.39% | 3: 25.2–25.9 → 3: 25.4–28.3             | +3.1, 0, -0.4; 0                   | Worse    |
| Ordered 8 Exposure    | Longest silence        |    42.8 |    30.7 |   -12.1 | -28.27% | 3: 33.3–54.3 → 3: 29.5–31.5             | -1.8, -23.6, -13.3; -13.3          | Better   |
| Ordered 8 Exposure    | Reversal               |    24.5 |    24.6 |    +0.1 |  +0.41% | 3: 24.3–25.6 → 3: 22.9–26.8             | +2.5, +0.1, -2.7; +0.1             | Worse    |
| Ordered 8 Exposure    | First correct final    |    28.8 |    27.1 |    -1.7 |   -5.9% | 3: 24.6–33.7 → 3: 23.1–28               | -10.6, -1.7, +3.4; -1.7            | Better   |
| Ordered 8 Exposure    | Release → normal       |  1160.1 |  1150.6 |    -9.5 |  -0.82% | 3: 1141.8–1172.4 → 3: 1145.4–1172.1     | -27, -9.5, +30.3; -9.5             | Better   |
| Ordered 8 Exposure    | Last input → normal    |  1165.8 |  1155.7 |   -10.1 |  -0.87% | 3: 1147.5–1177.4 → 3: 1151.2–1177.2     | -26.2, -10.1, +29.7; -10.1         | Better   |
| Ordered 8 Exposure    | Working sets max MiB   | 1815.33 | 1808.86 |   -6.47 |  -0.36% | 3: 1742.58–1815.33 → 3: 1740.09–1808.86 | -75.23, +12.02, +55.7; +12.02      | Better   |
| Ordered 8 Saturation  | Changed inputs/s       |   60.35 |   60.41 |   +0.06 |   +0.1% | 3: 60.29–60.88 → 3: 60.17–61.24         | -0.48, -0.18, +0.95; -0.18         | Observed |
| Ordered 8 Saturation  | Updates/s              |   53.27 |   50.14 |   -3.13 |  -5.88% | 3: 47.73–55.32 → 3: 43.38–50.34         | -2.93, -5.18, -4.35; -4.35         | Worse    |
| Ordered 8 Saturation  | Image p50              |    24.7 |    24.1 |    -0.6 |  -2.43% | 3: 24.5–24.9 → 3: 23.6–24.7             | -0.6, +0.2, -1.3; -0.6             | Better   |
| Ordered 8 Saturation  | Image p95              |      26 |    29.4 |    +3.4 | +13.08% | 3: 25.9–36.3 → 3: 26.4–36.1             | +3.4, +0.5, -0.2; +0.5             | Worse    |
| Ordered 8 Saturation  | Longest silence        |    37.5 |    45.3 |    +7.8 |  +20.8% | 3: 33.1–45.4 → 3: 38.7–46.4             | +1.2, +12.2, +1; +1.2              | Worse    |
| Ordered 8 Saturation  | Reversal               |    24.3 |    23.4 |    -0.9 |   -3.7% | 3: 23.6–25 → 3: 21.3–24.1               | -0.2, -2.3, -1.6; -1.6             | Better   |
| Ordered 8 Saturation  | First correct final    |    27.4 |    24.5 |    -2.9 | -10.58% | 3: 25.2–27.7 → 3: 23.6–29.6             | +4.4, -3.8, -3.2; -3.2             | Better   |
| Ordered 8 Saturation  | Release → normal       |  1159.7 |  1188.7 |     +29 |   +2.5% | 3: 1149.1–1179.1 → 3: 1145.4–1195.2     | +29, -3.7, +16.1; +16.1            | Worse    |
| Ordered 8 Saturation  | Last input → normal    |  1164.7 |  1193.6 |   +28.9 |  +2.48% | 3: 1154.5–1184.8 → 3: 1150.5–1200.6     | +28.9, -4, +15.8; +15.8            | Worse    |
| Ordered 8 Saturation  | Working sets max MiB   |  1811.2 | 1828.08 |  +16.88 |  +0.93% | 3: 1785.59–1811.2 → 3: 1795.48–1828.08  | +5.78, -15.11, +42.48; +5.78       | Worse    |
| Ordered 16 Exposure   | Changed inputs/s       |   60.09 |   60.32 |   +0.23 |  +0.38% | 3: 60.08–60.18 → 3: 60.21–60.41         | +0.23, +0.14, +0.23; +0.23         | Observed |
| Ordered 16 Exposure   | Updates/s              |   42.56 |   42.79 |   +0.22 |  +0.53% | 3: 42.55–47.64 → 3: 42.72–47.67         | +0.16, +5.11, -4.85; +0.16         | Better   |
| Ordered 16 Exposure   | Image p50              |      25 |    24.9 |    -0.1 |   -0.4% | 3: 24.8–28.6 → 3: 24.9–25               | -3.6, -0.1, +0.1; -0.1             | Better   |
| Ordered 16 Exposure   | Image p95              |      37 |    37.6 |    +0.6 |  +1.62% | 3: 36.7–41.9 → 3: 37–39.8               | -2.1, 0, +0.9; 0                   | Worse    |
| Ordered 16 Exposure   | Longest silence        |    34.1 |    38.8 |    +4.7 | +13.78% | 3: 30.1–34.5 → 3: 33.6–40.2             | +10.1, -0.5, +4.3; +4.3            | Worse    |
| Ordered 16 Exposure   | Reversal               |    25.1 |    36.7 |   +11.6 | +46.22% | 3: 24.6–28.4 → 3: 25.2–43.6             | +15.2, +0.6, +11.6; +11.6          | Worse    |
| Ordered 16 Exposure   | First correct final    |    25.5 |    24.6 |    -0.9 |  -3.53% | 3: 25.1–33.8 → 3: 23.8–25.8             | -1.7, -8, -0.5; -1.7               | Better   |
| Ordered 16 Exposure   | Release → normal       |  1221.8 |    1327 |  +105.2 |  +8.61% | 3: 1207.5–1228.8 → 3: 1257.4–1367.9     | +105.2, +49.9, +139.1; +105.2      | Worse    |
| Ordered 16 Exposure   | Last input → normal    |  1227.6 |  1332.4 |  +104.8 |  +8.54% | 3: 1213.7–1234.5 → 3: 1263.2–1373.7     | +104.8, +49.5, +139.2; +104.8      | Worse    |
| Ordered 16 Exposure   | Working sets max MiB   | 1827.33 | 1845.63 |   +18.3 |     +1% | 3: 1771.06–1827.33 → 3: 1770.42–1845.63 | -10.11, +74.56, -29.03; -10.11     | Worse    |
| Ordered 16 Saturation | Changed inputs/s       |   60.32 |   60.32 |       0 |      0% | 3: 60.21–60.61 → 3: 60.3–60.56          | -0.05, 0, +0.09; 0                 | Flat     |
| Ordered 16 Saturation | Updates/s              |    37.7 |   37.69 |   -0.01 |  -0.03% | 3: 35.35–42.65 → 3: 35.18–40.37         | +5.02, -2.51, -4.96; -2.51         | Worse    |
| Ordered 16 Saturation | Image p50              |      25 |    25.3 |    +0.3 |   +1.2% | 3: 25–28.1 → 3: 24.8–25.3               | -0.2, -2.8, +0.3; -0.2             | Worse    |
| Ordered 16 Saturation | Image p95              |    41.9 |    38.7 |    -3.2 |  -7.64% | 3: 36.8–43.9 → 3: 35.7–43.2             | -6.2, -5.2, +6.4; -5.2             | Better   |
| Ordered 16 Saturation | Longest silence        |    41.6 |    52.3 |   +10.7 | +25.72% | 3: 29.7–48.7 → 3: 46.8–61.2             | +12.5, +10.7, +17.1; +12.5         | Worse    |
| Ordered 16 Saturation | Reversal               |    36.5 |    55.2 |   +18.7 | +51.23% | 3: 24.4–49.6 → 3: 41.3–68.7             | +32.2, +5.6, +16.9; +16.9          | Worse    |
| Ordered 16 Saturation | First correct final    |    25.7 |    24.2 |    -1.5 |  -5.84% | 3: 25.3–27.6 → 3: 24.1–35.1             | -1.5, -3.5, +9.8; -1.5             | Better   |
| Ordered 16 Saturation | Release → normal       |  1250.6 |  1261.8 |   +11.2 |   +0.9% | 3: 1229.2–1319.9 → 3: 1245.8–1411.2     | +91.3, -4.8, +32.6; +32.6          | Worse    |
| Ordered 16 Saturation | Last input → normal    |  1255.6 |    1267 |   +11.4 |  +0.91% | 3: 1235–1325.8 → 3: 1251.4–1416.8       | +91, -4.2, +32; +32                | Worse    |
| Ordered 16 Saturation | Working sets max MiB   | 1823.64 | 1812.08 |  -11.56 |  -0.63% | 3: 1792.25–1823.64 → 3: 1796.09–1812.08 | +19.83, -20.83, -23.19; -20.83     | Better   |
| Texture amount        | Changed inputs/s       |   62.03 |   62.03 |       0 |      0% | 3: 61.82–62.14 → 3: 61.94–62.17         | +0.12, 0, +0.03; +0.03             | Flat     |
| Texture amount        | Updates/s              |   54.69 |   54.59 |   -0.09 |  -0.17% | 3: 54.4–57.07 → 3: 52.03–54.71          | -2.37, -2.48, +0.03; -2.37         | Worse    |
| Texture amount        | Image p50              |    24.7 |    22.2 |    -2.5 | -10.12% | 3: 19.8–25.1 → 3: 20.5–23.9             | +0.7, -2.5, -1.2; -1.2             | Better   |
| Texture amount        | Image p95              |    25.7 |    26.3 |    +0.6 |  +2.33% | 3: 23.5–25.9 → 3: 25.4–26.4             | +2.8, -0.3, +0.5; +0.5             | Worse    |
| Texture amount        | Longest silence        |    27.7 |    30.9 |    +3.2 | +11.55% | 3: 23.2–32.6 → 3: 28.3–31.2             | +3.2, +8, -4.3; +3.2               | Worse    |
| Texture amount        | Reversal               |    24.7 |    20.1 |    -4.6 | -18.62% | 3: 19.9–25.1 → 3: 20–23.6               | +0.1, -4.6, -1.5; -1.5             | Better   |
| Texture amount        | First correct final    |    24.6 |    24.9 |    +0.3 |  +1.22% | 3: 24.3–25.9 → 3: 24.7–25.3             | +0.4, -0.6, +0.3; +0.3             | Worse    |
| Texture amount        | Release → normal       |    1197 |  1199.8 |    +2.8 |  +0.23% | 3: 1189.9–1211.8 → 3: 1182.6–1212.9     | +2.8, -7.3, +1.1; +1.1             | Worse    |
| Texture amount        | Last input → normal    |  1202.5 |  1205.1 |    +2.6 |  +0.22% | 3: 1194.4–1217.2 → 3: 1187.6–1217.7     | +2.6, -6.8, +0.5; +0.5             | Worse    |
| Texture amount        | Working sets max MiB   |  1637.3 | 1707.23 |  +69.94 |  +4.27% | 3: 1606.86–1637.3 → 3: 1658.73–1707.23  | +100.38, +21.44, +43.2; +43.2      | Worse    |
| earlier Exposure      | Changed inputs/s       |   61.65 |   60.81 |   -0.84 |  -1.36% | 3: 60.81–61.87 → 3: 60.72–60.92         | -0.09, -0.95, -0.84; -0.84         | Observed |
| earlier Exposure      | Updates/s              |   51.97 |   51.01 |   -0.96 |  -1.85% | 3: 51.79–53.51 → 3: 48.65–51.17         | -2.51, -0.8, -3.14; -2.51          | Worse    |
| earlier Exposure      | Image p50              |    24.4 |    24.1 |    -0.3 |  -1.23% | 3: 24.3–24.6 → 3: 23.9–24.3             | -0.4, -0.5, -0.1; -0.4             | Better   |
| earlier Exposure      | Image p95              |    35.3 |    32.8 |    -2.5 |  -7.08% | 3: 32.8–40.2 → 3: 29.6–33.3             | -3.2, -6.9, -2.5; -3.2             | Better   |
| earlier Exposure      | Longest silence        |    35.4 |    32.3 |    -3.1 |  -8.76% | 3: 33.2–40.3 → 3: 30.2–42.1             | -0.9, -10.1, +6.7; -0.9            | Better   |
| earlier Exposure      | Reversal               |    25.1 |    19.9 |    -5.2 | -20.72% | 3: 17–27.3 → 3: 19.7–24.9               | +7.9, -7.6, -5.2; -5.2             | Better   |
| earlier Exposure      | First correct final    |    24.4 |    25.9 |    +1.5 |  +6.15% | 3: 24.4–25.1 → 3: 25.3–26.6             | +1.5, +1.5, +0.9; +1.5             | Worse    |
| earlier Exposure      | Release → normal       |  1331.4 |  1217.6 |  -113.8 |  -8.55% | 3: 1319.4–1355.6 → 3: 1214.9–1229       | -102.4, -104.5, -138; -104.5       | Better   |
| earlier Exposure      | Last input → normal    |  1336.7 |  1222.6 |  -114.1 |  -8.54% | 3: 1324.6–1361.1 → 3: 1220–1234.8       | -101.9, -104.6, -138.5; -104.6     | Better   |
| earlier Exposure      | Working sets max MiB   | 1744.14 | 1710.08 |  -34.06 |  -1.95% | 3: 1673.61–1744.14 → 3: 1668.16–1710.08 | -30.17, +36.47, -75.98; -30.17     | Better   |
| earlier Saturation    | Changed inputs/s       |   60.87 |   60.39 |   -0.47 |  -0.78% | 3: 60.45–61.41 → 3: 60.29–61.24         | -0.58, -0.06, -0.17; -0.17         | Observed |
| earlier Saturation    | Updates/s              |   53.26 |   47.81 |   -5.45 | -10.23% | 3: 52.9–53.74 → 3: 43.38–55.26          | +2, -5.09, -10.36; -5.09           | Worse    |
| earlier Saturation    | Image p50              |    24.5 |    24.4 |    -0.1 |  -0.41% | 3: 19.4–24.9 → 3: 23.7–24.8             | -0.1, -0.1, +4.3; -0.1             | Better   |
| earlier Saturation    | Image p95              |    25.7 |    32.6 |    +6.9 | +26.85% | 3: 24.7–31.8 → 3: 25.2–36               | -6.6, +6.9, +11.3; +6.9            | Worse    |
| earlier Saturation    | Longest silence        |    44.4 |    44.7 |    +0.3 |  +0.68% | 3: 34.4–44.5 → 3: 32.3–45.8             | -2.1, +0.2, +1.4; +0.2             | Worse    |
| earlier Saturation    | Reversal               |    25.1 |    24.6 |    -0.5 |  -1.99% | 3: 20.2–25.3 → 3: 24–27.7               | -0.5, -1.3, +7.5; -0.5             | Better   |
| earlier Saturation    | First correct final    |    24.5 |    24.6 |    +0.1 |  +0.41% | 3: 17.5–24.8 → 3: 24–26                 | -0.8, +1.5, +7.1; +1.5             | Worse    |
| earlier Saturation    | Release → normal       |  1347.5 |  1204.6 |  -142.9 |  -10.6% | 3: 1279.2–1354.7 → 3: 1202.4–1213.7     | -133.8, -76.8, -150.1; -133.8      | Better   |
| earlier Saturation    | Last input → normal    |  1352.7 |  1209.4 |  -143.3 | -10.59% | 3: 1283.7–1358.9 → 3: 1207.2–1220.1     | -132.6, -76.5, -149.5; -132.6      | Better   |
| earlier Saturation    | Working sets max MiB   | 1731.19 | 1735.14 |   +3.95 |  +0.23% | 3: 1654.17–1731.19 → 3: 1690.86–1735.14 | -25.83, +3.95, +68.53; +3.95       | Worse    |
| later Exposure        | Changed inputs/s       |   60.44 |   60.27 |   -0.17 |  -0.28% | 3: 60.29–60.9 → 3: 60.26–60.47          | -0.43, -0.17, -0.03; -0.17         | Observed |
| later Exposure        | Updates/s              |   52.88 |   47.71 |   -5.17 |  -9.77% | 3: 50.24–53.29 → 3: 47.7–50.39          | -2.9, -5.17, -2.54; -2.9           | Worse    |
| later Exposure        | Image p50              |    24.6 |    23.2 |    -1.4 |  -5.69% | 3: 20–25.1 → 3: 21.2–24.3               | -3.9, -0.3, +3.2; -0.3             | Better   |
| later Exposure        | Image p95              |    25.9 |    29.4 |    +3.5 | +13.51% | 3: 25.2–26.1 → 3: 25.5–36.6             | +0.3, +10.5, +3.5; +3.5            | Worse    |
| later Exposure        | Longest silence        |    34.1 |      39 |    +4.9 | +14.37% | 3: 30.9–44.7 → 3: 34.2–67.9             | +3.3, +23.2, +4.9; +4.9            | Worse    |
| later Exposure        | Reversal               |    24.1 |    23.1 |      -1 |  -4.15% | 3: 20.8–25.1 → 3: 20.1–23.7             | -5, -1, +2.9; -1                   | Better   |
| later Exposure        | First correct final    |    25.1 |    24.7 |    -0.4 |  -1.59% | 3: 24.5–25.1 → 3: 24.6–26.5             | -0.4, -0.5, +2; -0.4               | Better   |
| later Exposure        | Release → normal       |  1327.3 |  1223.1 |  -104.2 |  -7.85% | 3: 1308.5–1330.6 → 3: 1212.8–1242.9     | -84.4, -95.7, -107.5; -95.7        | Better   |
| later Exposure        | Last input → normal    |  1332.3 |  1228.2 |  -104.1 |  -7.81% | 3: 1313.7–1335.6 → 3: 1217.4–1247.5     | -84.8, -96.3, -107.4; -96.3        | Better   |
| later Exposure        | Working sets max MiB   | 1734.61 | 1710.23 |  -24.38 |  -1.41% | 3: 1674.56–1734.61 → 3: 1675.91–1710.23 | +1.34, -41.72, -2.97; -2.97        | Better   |
| later Saturation      | Changed inputs/s       |   62.78 |   62.78 |       0 |      0% | 3: 62.58–63.18 → 3: 62.72–62.8          | -0.38, 0, +0.14; 0                 | Flat     |
| later Saturation      | Updates/s              |   55.25 |   52.75 |    -2.5 |  -4.52% | 3: 55.07–55.6 → 3: 52.68–55.25          | -2.85, 0, -2.38; -2.38             | Worse    |
| later Saturation      | Image p50              |    23.6 |    24.4 |    +0.8 |  +3.39% | 3: 21–24.5 → 3: 24.3–24.8               | +0.3, +0.8, +3.3; +0.8             | Worse    |
| later Saturation      | Image p95              |    25.4 |    27.8 |    +2.4 |  +9.45% | 3: 25.2–25.6 → 3: 26.8–28.9             | +3.5, +1.2, +2.6; +2.6             | Worse    |
| later Saturation      | Longest silence        |      29 |    34.1 |    +5.1 | +17.59% | 3: 28.8–33.7 → 3: 32.7–34.2             | +0.4, +3.7, +5.4; +3.7             | Worse    |
| later Saturation      | Reversal               |    25.1 |    25.2 |    +0.1 |   +0.4% | 3: 24.4–25.2 → 3: 24.1–26.2             | +0.1, -0.3, +1; +0.1               | Worse    |
| later Saturation      | First correct final    |      25 |    23.9 |    -1.1 |   -4.4% | 3: 24.4–25.9 → 3: 23.5–24.4             | -2, -0.6, -0.9; -0.9               | Better   |
| later Saturation      | Release → normal       |  1308.3 |  1211.6 |   -96.7 |  -7.39% | 3: 1279.5–1315.4 → 3: 1201.6–1223.8     | -91.6, -77.9, -96.7; -91.6         | Better   |
| later Saturation      | Last input → normal    |  1313.4 |  1216.3 |   -97.1 |  -7.39% | 3: 1284.7–1320.1 → 3: 1206.3–1228.4     | -91.7, -78.4, -97.1; -91.7         | Better   |
| later Saturation      | Working sets max MiB   | 1769.89 | 1777.89 |      +8 |  +0.45% | 3: 1737.34–1769.89 → 3: 1770.28–1777.89 | +11.3, +0.39, +40.55; +11.3        | Worse    |
| 24 MP ×1              | Changed inputs/s       |   61.85 |   62.05 |    +0.2 |  +0.32% | 3: 61.8–62.22 → 3: 61.88–62.16          | -0.17, +0.03, +0.35; +0.03         | Observed |
| 24 MP ×1              | Updates/s              |   51.92 |   52.21 |    +0.3 |  +0.57% | 3: 47.29–54.43 → 3: 49.64–56.93         | +2.35, +2.5, +0.3; +2.35           | Better   |
| 24 MP ×1              | Image p50              |    19.5 |    19.6 |    +0.1 |  +0.51% | 3: 18.9–19.8 → 3: 19.4–19.6             | -0.4, +0.1, +0.7; +0.1             | Worse    |
| 24 MP ×1              | Image p95              |      26 |    22.8 |    -3.2 | -12.31% | 3: 20.5–28.1 → 3: 20.1–28.3             | -3.2, +7.8, -8; -3.2               | Better   |
| 24 MP ×1              | Longest silence        |    43.6 |    35.4 |    -8.2 | -18.81% | 3: 35.4–49.8 → 3: 34–61.5               | -15.8, -8.2, +26.1; -8.2           | Better   |
| 24 MP ×1              | Reversal               |    20.5 |    19.8 |    -0.7 |  -3.41% | 3: 18.6–25.2 → 3: 19.6–28.4             | +1.2, +7.9, -5.6; +1.2             | Better   |
| 24 MP ×1              | First correct final    |    16.6 |    16.1 |    -0.5 |  -3.01% | 3: 16.6–16.9 → 3: 15–26.8               | +9.9, -1.6, -0.5; -0.5             | Better   |
| 24 MP ×1              | Release → normal       |  4665.9 |  4427.8 |  -238.1 |   -5.1% | 3: 4586.5–4691.1 → 3: 4254.8–4438.2     | -238.1, -252.9, -331.7; -252.9     | Better   |
| 24 MP ×1              | Last input → normal    |  4671.3 |  4432.9 |  -238.4 |   -5.1% | 3: 4591.7–4695.8 → 3: 4259.6–4443       | -238.4, -252.8, -332.1; -252.8     | Better   |
| 24 MP ×1              | Working sets max MiB   | 3277.86 |  3340.3 |  +62.44 |   +1.9% | 3: 3098.28–3277.86 → 3: 3043.42–3340.3  | +46.14, -135.64, +242.02; +46.14   | Worse    |
| 24 MP ×2              | Changed inputs/s       |   62.02 |   61.99 |   -0.03 |  -0.05% | 3: 61.93–63.07 → 3: 61.93–63.04         | +0.06, -1.14, +1.02; +0.06         | Observed |
| 24 MP ×2              | Updates/s              |    54.5 |   55.47 |   +0.98 |  +1.79% | 3: 50.45–54.58 → 3: 54.5–59.51          | +5.01, +4.04, +0.89; +4.04         | Better   |
| 24 MP ×2              | Image p50              |    19.5 |    19.7 |    +0.2 |  +1.03% | 3: 19.4–19.6 → 3: 16.9–19.7             | +0.1, -2.6, +0.3; +0.1             | Worse    |
| 24 MP ×2              | Image p95              |    25.9 |    26.2 |    +0.3 |  +1.16% | 3: 25.1–28.1 → 3: 22.6–28.1             | -3.3, +3, -1.9; -1.9               | Worse    |
| 24 MP ×2              | Longest silence        |    33.8 |    28.2 |    -5.6 | -16.57% | 3: 33.7–39.1 → 3: 28.2–33.1             | -5.6, -10.9, -0.6; -5.6            | Better   |
| 24 MP ×2              | Reversal               |    19.5 |    16.5 |      -3 | -15.38% | 3: 19.2–21 → 3: 15–16.5                 | -4.5, -3, -4.2; -4.2               | Better   |
| 24 MP ×2              | First correct final    |    25.6 |    16.6 |      -9 | -35.16% | 3: 17.7–34 → 3: 16.5–17.2               | -9.1, -17.4, -0.5; -9.1            | Better   |
| 24 MP ×2              | Release → normal       |  5321.4 |  4586.5 |  -734.9 | -13.81% | 3: 5236.1–5325.1 → 3: 4340.1–4931.7     | -896, -738.6, -389.7; -738.6       | Better   |
| 24 MP ×2              | Last input → normal    |  5326.5 |  4590.6 |  -735.9 | -13.82% | 3: 5241.2–5329.8 → 3: 4344.8–4936.2     | -896.4, -739.2, -390.3; -739.2     | Better   |
| 24 MP ×2              | Working sets max MiB   | 3957.61 | 3855.09 | -102.52 |  -2.59% | 3: 3054.27–3957.61 → 3: 3585.39–3855.09 | +623.14, -102.52, +531.13; +531.13 | Better   |
| 24 MP ×3              | Changed inputs/s       |   62.13 |    62.1 |   -0.03 |  -0.05% | 3: 61.8–62.85 → 3: 61.62–62.63          | +0.29, +0.5, -1.22; +0.29          | Observed |
| 24 MP ×3              | Updates/s              |   54.67 |   55.11 |   +0.44 |   +0.8% | 3: 51.92–55.3 → 3: 49.68–56.69          | -2.24, +0.44, +1.39; +0.44         | Better   |
| 24 MP ×3              | Image p50              |    19.6 |      20 |    +0.4 |  +2.04% | 3: 19.3–20.6 → 3: 19.9–24.2             | -0.6, +0.3, +4.9; +0.3             | Worse    |
| 24 MP ×3              | Image p95              |    27.2 |    25.5 |    -1.7 |  -6.25% | 3: 20.3–28.1 → 3: 25.3–27.9             | +0.7, -2.8, +5.2; +0.7             | Better   |
| 24 MP ×3              | Longest silence        |    35.5 |    34.4 |    -1.1 |   -3.1% | 3: 33.3–36.2 → 3: 27.7–49.9             | +16.6, -1.8, -7.8; -1.8            | Better   |
| 24 MP ×3              | Reversal               |      19 |    23.2 |    +4.2 | +22.11% | 3: 18.5–19.1 → 3: 19.3–27.9             | +8.8, +0.3, +4.7; +4.7             | Worse    |
| 24 MP ×3              | First correct final    |    16.8 |    25.2 |    +8.4 |    +50% | 3: 16.6–16.9 → 3: 23.2–29.3             | +12.7, +8.4, +6.3; +8.4            | Worse    |
| 24 MP ×3              | Release → normal       |  5970.3 |  4682.8 | -1287.5 | -21.57% | 3: 5957.3–6086.2 → 3: 4589–4730.7       | -1355.5, -1274.5, -1381.3; -1355.5 | Better   |
| 24 MP ×3              | Last input → normal    |  5974.5 |  4687.7 | -1286.8 | -21.54% | 3: 5961.6–6091 → 3: 4593.1–4735.5       | -1355.5, -1273.9, -1381.4; -1355.5 | Better   |
| 24 MP ×3              | Working sets max MiB   | 3916.28 | 3882.69 |  -33.59 |  -0.86% | 3: 3782.22–3916.28 → 3: 3751.78–3882.69 | +100.47, -147.61, -137.28; -137.28 | Better   |
| focus                 | Changed inputs/s       |    55.5 |   55.99 |   +0.49 |  +0.89% | 3: 55.39–55.71 → 3: 54.89–56.37         | +0.28, +0.98, -0.61; +0.28         | Observed |
| focus                 | Updates/s              |   52.98 |   51.24 |   -1.73 |  -3.27% | 3: 52.87–53.18 → 3: 48.36–52.4          | -4.82, -1.63, -0.58; -1.63         | Worse    |
| focus                 | Image p50              |      17 |    16.9 |    -0.1 |  -0.59% | 3: 16.8–17.3 → 3: 16.9–17.1             | -0.1, -0.4, +0.3; -0.1             | Better   |
| focus                 | Image p95              |    32.6 |    25.4 |    -7.2 | -22.09% | 3: 24.7–32.8 → 3: 25.2–31.8             | -7.4, -7.4, +7.1; -7.4             | Better   |
| focus                 | Longest silence        |    40.6 |    35.1 |    -5.5 | -13.55% | 3: 34–42.7 → 3: 33.7–39.2               | -5.5, -9, +5.2; -5.5               | Better   |
| focus                 | Reversal               |    17.7 |      17 |    -0.7 |  -3.95% | 3: 17–23.7 → 3: 16.8–18.9               | +1.9, -6.7, -0.9; -0.9             | Better   |
| focus                 | First correct final    |    24.4 |    23.8 |    -0.6 |  -2.46% | 3: 24–25.4 → 3: 23.5–24.2               | -0.2, -1.9, -0.2; -0.2             | Better   |
| focus                 | Release → normal       |  6919.7 |  5795.2 | -1124.5 | -16.25% | 3: 6828.7–7046.7 → 3: 5759.4–6684       | -362.7, -1124.5, -1069.3; -1069.3  | Better   |
| focus                 | Last input → normal    |  6924.3 |  5800.4 | -1123.9 | -16.23% | 3: 6833.5–7051.6 → 3: 5764.9–6688.5     | -363.1, -1123.9, -1068.6; -1068.6  | Better   |
| focus                 | Working sets max MiB   | 1248.75 | 1430.59 | +181.84 | +14.56% | 3: 1150.41–1248.75 → 3: 969.73–1430.59  | -279.02, +40.97, +204.75; +40.97   | Worse    |
| radius                | Changed inputs/s       |   52.34 |   52.54 |    +0.2 |  +0.38% | 3: 52.15–52.4 → 3: 52.21–53.29          | +0.39, +0.89, -0.13; +0.39         | Observed |
| radius                | Updates/s              |   47.36 |   47.54 |   +0.18 |  +0.38% | 3: 44.7–49.9 → 3: 40.6–49.73            | +2.84, -9.3, +2.37; +2.37          | Better   |
| radius                | Image p50              |    19.8 |    18.8 |      -1 |  -5.05% | 3: 17.7–19.9 → 3: 16.7–20               | +1.1, -3.2, +0.2; +0.2             | Better   |
| radius                | Image p95              |    21.6 |    22.4 |    +0.8 |   +3.7% | 3: 21.3–21.6 → 3: 21.8–28.7             | +0.2, +7.1, +1.1; +1.1             | Worse    |
| radius                | Longest silence        |    45.6 |    37.8 |    -7.8 | -17.11% | 3: 37.5–46.3 → 3: 37.5–39               | -7.8, -8.8, +1.5; -7.8             | Better   |
| radius                | Reversal               |    20.9 |    20.7 |    -0.2 |  -0.96% | 3: 17.6–21.6 → 3: 16.1–21.8             | +4.2, -5.5, -0.2; -0.2             | Better   |
| radius                | First correct final    |    41.5 |    41.7 |    +0.2 |  +0.48% | 3: 41.4–49.7 → 3: 41.6–48               | +0.2, -8, +6.5; +0.2               | Worse    |
| radius                | Release → normal       |  6807.3 |  5736.4 | -1070.9 | -15.73% | 3: 6721.6–6968.4 → 3: 5736–6387.7       | -580.7, -985.2, -1071.3; -985.2    | Better   |
| radius                | Last input → normal    |  6812.2 |  5741.6 | -1070.6 | -15.72% | 3: 6726.1–6973.5 → 3: 5741.3–6392.1     | -581.4, -984.8, -1070.6; -984.8    | Better   |
| radius                | Working sets max MiB   | 1263.81 | 1233.89 |  -29.92 |  -2.37% | 3: 1149.64–1263.81 → 3: 896.64–1233.89  | -367.17, -62.31, +11.88; -62.31    | Better   |
| WB fit                | Image p50              |   66.65 |    58.7 |   -7.95 | -11.93% | 64: 49–78.5 → 71: 42.2–85.6             | -7.35, -7.85, -8.15; -7.85         | Better   |
| WB fit                | Image p95              |    76.4 |    73.5 |    -2.9 |   -3.8% | 64: 49–78.5 → 71: 42.2–85.6             | +0.3, -10.6, -8.4; -8.4            | Better   |
| WB fit                | Live matches, total    |      58 |      67 |      +9 | +15.52% | 3: 18–20 → 3: 21–23                     | +5, +3, +1; +3                     | Better   |
| WB fit                | Already visible, total |       0 |       0 |       0 |     N/A | 3: 0–0 → 3: 0–0                         | 0, 0, 0; 0                         | Flat     |
| WB fit                | Release → final        |    45.4 |    36.9 |    -8.5 | -18.72% | 3: 44.9–46 → 3: 36.2–53.9               | +7.9, -9.2, -8; -8                 | Better   |
| WB fit                | Release → normal       |    45.4 |    36.9 |    -8.5 | -18.72% | 3: 44.9–46 → 3: 36.2–53.9               | +7.9, -9.2, -8; -8                 | Better   |
| WB 1                  | Image p50              |    34.7 |    32.6 |    -2.1 |  -6.05% | 96: 32.7–53.5 → 96: 24.8–43.1           | -1.2, -1.8, -7.2; -1.8             | Better   |
| WB 1                  | Image p95              |    42.2 |    40.7 |    -1.5 |  -3.55% | 96: 32.7–53.5 → 96: 24.8–43.1           | +0.2, -6.7, -1.5; -1.5             | Better   |
| WB 1                  | Live matches, total    |      93 |      93 |       0 |      0% | 3: 31–31 → 3: 31–31                     | 0, 0, 0; 0                         | Flat     |
| WB 1                  | Already visible, total |       0 |       0 |       0 |     N/A | 3: 0–0 → 3: 0–0                         | 0, 0, 0; 0                         | Flat     |
| WB 1                  | Release → final        |    12.5 |    21.3 |    +8.8 |  +70.4% | 3: 10.3–12.5 → 3: 17.6–21.5             | +8.8, +7.3, +9; +8.8               | Worse    |
| WB 1                  | Release → normal       |    20.1 |    21.3 |    +1.2 |  +5.97% | 3: 19.1–27.3 → 3: 17.6–21.5             | +1.2, -9.7, +2.4; +1.2             | Worse    |

### All gestures and integrity

Before → after, with worst individual gap and reversal, peak sampled working set in MiB. The rate and latency columns use per-drag medians. Last input → final and last input → normal are different milestones.

| Workload              | Matches / changed | Updates/s     | p50/p95                  | Worst gap     | Worst reversal | Final         | Normal          | Hidden/stale | Peak        |
| --------------------- | ----------------- | ------------- | ------------------------ | ------------- | -------------- | ------------- | --------------- | ------------ | ----------- |
| A                     | 277/288 → 278/288 | 59 → 58       | 18.95/19.5 → 18.9/19.3   | 34.4 → 43.9   | 19.2 → 19.1    | 17.5 → 17     | 132.6 → 137.55  | 6/0 → 6/0    | 1272 → 1271 |
| B                     | 253/288 → 243/288 | 54.55 → 53.85 | 18.95/19.6 → 18.9/20.55  | 94.5 → 92.8   | 40.6 → 27.9    | 19.25 → 25.35 | 230.05 → 225.95 | 5/0 → 6/0    | 1380 → 1400 |
| C                     | 267/288 → 262/288 | 55.25 → 56.55 | 22/25.55 → 24.35/25.45   | 46.1 → 83.1   | 24.2 → 25      | 25.5 → 25.45  | 1569.6 → 1473.7 | 0/0 → 0/0    | 2114 → 2120 |
| D                     | 94/288 → 113/288  | 20.1 → 23.8   | 59.9/74.85 → 55.25/61.85 | 75 → 78.4     | 92.4 → 76.1    | 263.6 → 267.2 | 263.6 → 267.2   | 0/0 → 0/0    | 1284 → 1291 |
| Active 1 Exposure     | 64/72 → 61/72     | 53.12 → 52.46 | 19.2/25.5 → 19.3/26.4    | 42.7 → 41.8   | 23.9 → 42      | 75.2 → 73.6   | 199.9 → 217.1   | 3/0 → 3/0    | 1387 → 1384 |
| Active 1 Saturation   | 63/72 → 67/72     | 52.96 → 57.7  | 19/24.8 → 19.1/20.6      | 31.6 → 33.5   | 20.9 → 19.9    | 67.1 → 67.4   | 209.2 → 200.1   | 3/0 → 3/0    | 1432 → 1439 |
| Active 4 Exposure     | 62/72 → 64/72     | 53.8 → 53.06  | 25.4/27.4 → 24.8/26.6    | 32.7 → 34.1   | 25.4 → 25.9    | 67.4 → 67.2   | 208.2 → 210.4   | 3/0 → 3/0    | 1455 → 1480 |
| Active 4 Saturation   | 62/72 → 62/72     | 51.37 → 51.27 | 19.3/27.6 → 24.7/27.1    | 30.9 → 44.8   | 26 → 37.3      | 67.5 → 67.1   | 216.3 → 207.2   | 3/0 → 3/0    | 1534 → 1477 |
| Active 8 Exposure     | 63/72 → 60/72     | 52.76 → 50.08 | 19.4/27.9 → 25.3/26.9    | 32.9 → 39.5   | 28.3 → 35.9    | 67.7 → 74     | 209 → 215.1     | 3/0 → 3/0    | 1575 → 1551 |
| Active 8 Saturation   | 64/72 → 60/72     | 52.78 → 50.13 | 24.6/28.9 → 20.6/32.7    | 49.5 → 34.1   | 36.4 → 24.8    | 74.8 → 74.1   | 208.6 → 210.3   | 3/0 → 3/0    | 1658 → 1633 |
| Active 16 Exposure    | 45/72 → 45/72     | 37.73 → 37.65 | 26.2/42.2 → 25.4/38      | 39.8 → 45.8   | 44.9 → 42.7    | 76 → 76       | 215.8 → 225.4   | 3/0 → 3/0    | 1693 → 1656 |
| Active 16 Saturation  | 46/72 → 44/72     | 37.43 → 35.15 | 27.7/44.5 → 25.7/37.4    | 39.9 → 49.7   | 42.7 → 43.1    | 84.3 → 90.4   | 220.2 → 232.9   | 3/0 → 3/0    | 1701 → 1662 |
| Neutral 1 Exposure    | 52/72 → 52/72     | 45.4 → 43.09  | 19.2/25.1 → 19.1/27      | 109.3 → 115.7 | 19.2 → 19.8    | 33 → 34.9     | 231.7 → 216.1   | 3/0 → 3/0    | 1363 → 1367 |
| Neutral 1 Saturation  | 67/72 → 68/72     | 55.22 → 57.62 | 19.1/20.2 → 19.1/26.1    | 32.8 → 30     | 20.2 → 25.4    | 66.8 → 74.4   | 207.4 → 208.3   | 3/0 → 3/0    | 1390 → 1416 |
| Neutral 4 Exposure    | 52/72 → 50/72     | 43.28 → 42.61 | 19.4/36.7 → 19.2/32.1    | 106.7 → 118   | 25.7 → 35.4    | 125.3 → 132.7 | 241.8 → 225.3   | 21/0 → 20/0  | 1471 → 1447 |
| Neutral 4 Saturation  | 66/72 → 62/72     | 55.36 → 50.4  | 25.2/26.5 → 19.2/27.4    | 33.6 → 42.5   | 25.4 → 25.3    | 67.5 → 75.4   | 208.2 → 216.6   | 3/0 → 3/0    | 1449 → 1474 |
| Neutral 8 Exposure    | 52/72 → 48/72     | 45.21 → 40.13 | 25.5/27.1 → 25.3/36      | 100.9 → 112.5 | 26.8 → 25.9    | 133 → 126.1   | 226.5 → 223.7   | 20/0 → 21/0  | 1543 → 1565 |
| Neutral 8 Saturation  | 62/72 → 59/72     | 50.25 → 50.13 | 19.2/28 → 25/26.4        | 34.7 → 60.2   | 26.2 → 26      | 75.5 → 75.2   | 209.3 → 217.4   | 3/0 → 3/0    | 1634 → 1659 |
| Neutral 16 Exposure   | 36/72 → 37/72     | 30.3 → 30.24  | 25.6/36.6 → 25.4/37      | 114 → 114.2   | 36.3 → 33.7    | 141.5 → 152.5 | 233.9 → 233.5   | 23/0 → 23/0  | 1675 → 1693 |
| Neutral 16 Saturation | 44/72 → 42/72     | 37.79 → 35.35 | 27.9/42.1 → 25.2/36.4    | 50.7 → 60.1   | 37.9 → 52.2    | 84.9 → 79.6   | 217.6 → 216.5   | 3/0 → 3/0    | 1666 → 1683 |
| Ordered 1 Exposure    | 67/72 → 64/72     | 55.72 → 55.23 | 24.6/25.2 → 20.4/25.1    | 34 → 48.6     | 25.2 → 25      | 26.4 → 16.1   | 1120.7 → 1115.2 | 0/0 → 0/0    | 1675 → 1664 |
| Ordered 1 Saturation  | 64/72 → 60/72     | 55.33 → 50.08 | 19.8/25.1 → 19.6/27.7    | 44.7 → 61.3   | 24.5 → 24.4    | 26.1 → 16.9   | 1093.3 → 1114.9 | 0/0 → 0/0    | 1731 → 1729 |
| Ordered 4 Exposure    | 67/72 → 61/72     | 55.65 → 50.11 | 24.4/25.1 → 23.9/28      | 29.6 → 41.9   | 23.4 → 24.5    | 26.6 → 27.8   | 1109.9 → 1136.7 | 0/0 → 0/0    | 1721 → 1728 |
| Ordered 4 Saturation  | 63/72 → 58/72     | 52.98 → 50.75 | 24.3/25.3 → 24.4/28.8    | 45.6 → 46.9   | 25 → 42        | 26.5 → 24.8   | 1129.8 → 1138.3 | 0/0 → 0/0    | 1780 → 1836 |
| Ordered 8 Exposure    | 62/72 → 66/72     | 52.99 → 55.49 | 24.6/25.4 → 24.3/25.5    | 54.3 → 31.5   | 25.6 → 26.8    | 28.8 → 27.1   | 1165.8 → 1155.7 | 0/0 → 0/0    | 1815 → 1809 |
| Ordered 8 Saturation  | 62/72 → 57/72     | 53.27 → 50.14 | 24.7/26 → 24.1/29.4      | 45.4 → 46.4   | 25 → 24.1      | 27.4 → 24.5   | 1164.7 → 1193.6 | 0/0 → 0/0    | 1811 → 1828 |
| Ordered 16 Exposure   | 53/72 → 53/72     | 42.56 → 42.79 | 25/37 → 24.9/37.6        | 34.5 → 40.2   | 28.4 → 43.6    | 25.5 → 24.6   | 1227.6 → 1332.4 | 0/0 → 0/0    | 1827 → 1846 |
| Ordered 16 Saturation | 46/72 → 45/72     | 37.7 → 37.69  | 25/41.9 → 25.3/38.7      | 48.7 → 61.2   | 49.6 → 68.7    | 25.7 → 24.2   | 1255.6 → 1267   | 0/0 → 0/0    | 1824 → 1812 |
| Texture amount        | 67/75 → 65/75     | 54.69 → 54.59 | 24.7/25.7 → 22.2/26.3    | 32.6 → 31.2   | 25.1 → 23.6    | 24.6 → 24.9   | 1202.5 → 1205.1 | 0/0 → 0/0    | 1637 → 1707 |
| earlier Exposure      | 64/75 → 62/75     | 51.97 → 51.01 | 24.4/35.3 → 24.1/32.8    | 40.3 → 42.1   | 27.3 → 24.9    | 24.4 → 25.9   | 1336.7 → 1222.6 | 0/0 → 0/0    | 1744 → 1710 |
| earlier Saturation    | 63/72 → 58/72     | 53.26 → 47.81 | 24.5/25.7 → 24.4/32.6    | 44.5 → 45.8   | 25.3 → 27.7    | 24.5 → 24.6   | 1352.7 → 1209.4 | 0/0 → 0/0    | 1731 → 1735 |
| later Exposure        | 62/72 → 58/72     | 52.88 → 47.71 | 24.6/25.9 → 23.2/29.4    | 44.7 → 67.9   | 25.1 → 23.7    | 25.1 → 24.7   | 1332.3 → 1228.2 | 0/0 → 0/0    | 1735 → 1710 |
| later Saturation      | 66/75 → 64/75     | 55.25 → 52.75 | 23.6/25.4 → 24.4/27.8    | 33.7 → 34.2   | 25.2 → 26.2    | 25 → 23.9     | 1313.4 → 1216.3 | 0/0 → 0/0    | 1770 → 1778 |
| 24 MP ×1              | 62/75 → 64/75     | 51.92 → 52.21 | 19.5/26 → 19.6/22.8      | 49.8 → 61.5   | 25.2 → 28.4    | 16.6 → 16.1   | 4671.3 → 4432.9 | 0/0 → 0/0    | 3278 → 3340 |
| 24 MP ×2              | 64/75 → 68/75     | 54.5 → 55.47  | 19.5/25.9 → 19.7/26.2    | 39.1 → 33.1   | 21 → 16.5      | 25.6 → 16.6   | 5326.5 → 4590.6 | 0/0 → 0/0    | 3958 → 3855 |
| 24 MP ×3              | 65/75 → 65/75     | 54.67 → 55.11 | 19.6/27.2 → 20/25.5      | 36.2 → 49.9   | 19.1 → 27.9    | 16.8 → 25.2   | 5974.5 → 4687.7 | 0/0 → 0/0    | 3916 → 3883 |
| focus                 | 63/66 → 60/66     | 52.98 → 51.24 | 17/32.6 → 16.9/25.4      | 42.7 → 39.2   | 23.7 → 18.9    | 24.4 → 23.8   | 6924.3 → 5800.4 | 0/0 → 0/0    | 1249 → 1431 |
| radius                | 57/63 → 55/63     | 47.36 → 47.54 | 19.8/21.6 → 18.8/22.4    | 46.3 → 39     | 21.6 → 21.8    | 41.5 → 41.7   | 6812.2 → 5741.6 | 0/0 → 0/0    | 1264 → 1234 |

120 matching and 0 different settled pixel witnesses. Depth is checked independently. The matching fraction is not a measure of renderer speed.

One-based drag numbers missing each threshold. C has hard rate and gap gates. On D these remain diagnostics. A dash means no misses.

| Case                  | <20/s    | Gap >100 ms    | <30/s                               | p95 >33 ms or absent                | Final missing or no earlier than normal |
| --------------------- | -------- | -------------- | ----------------------------------- | ----------------------------------- | --------------------------------------- |
| A                     | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| B                     | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| C                     | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| D                     | 1, 5 → — | — → —          | 1, 2, 3, 4, 5, 6 → 1, 2, 3, 4, 5, 6 | 1, 2, 3, 4, 5, 6 → 1, 2, 3, 4, 5, 6 | 1, 2, 3, 4, 5, 6 → 1, 2, 3, 4, 5, 6     |
| Active 1 Exposure     | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Active 1 Saturation   | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Active 4 Exposure     | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Active 4 Saturation   | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Active 8 Exposure     | — → —    | — → —          | — → —                               | 2 → 3                               | — → —                                   |
| Active 8 Saturation   | — → —    | — → —          | — → —                               | 2 → 3                               | — → —                                   |
| Active 16 Exposure    | — → —    | — → —          | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Active 16 Saturation  | — → —    | — → —          | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Neutral 1 Exposure    | — → —    | 1 → 1          | — → —                               | 1 → —                               | — → —                                   |
| Neutral 1 Saturation  | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Neutral 4 Exposure    | — → —    | 1, 2 → 1, 3    | — → —                               | 1, 2 → 2                            | — → —                                   |
| Neutral 4 Saturation  | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Neutral 8 Exposure    | — → —    | 1, 2 → 1, 2, 3 | — → —                               | 1 → 1, 2                            | — → —                                   |
| Neutral 8 Saturation  | — → —    | — → —          | — → —                               | — → 2                               | — → —                                   |
| Neutral 16 Exposure   | — → —    | 2, 3 → 2, 3    | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Neutral 16 Saturation | — → —    | — → —          | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Ordered 1 Exposure    | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Ordered 1 Saturation  | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Ordered 4 Exposure    | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Ordered 4 Saturation  | — → —    | — → —          | — → —                               | — → 2                               | — → —                                   |
| Ordered 8 Exposure    | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| Ordered 8 Saturation  | — → —    | — → —          | — → —                               | 3 → 3                               | — → —                                   |
| Ordered 16 Exposure   | — → —    | — → —          | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Ordered 16 Saturation | — → —    | — → —          | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Texture amount        | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| earlier Exposure      | — → —    | — → —          | — → —                               | 2, 3 → 2                            | — → —                                   |
| earlier Saturation    | — → —    | — → —          | — → —                               | — → 3                               | — → —                                   |
| later Exposure        | — → —    | — → —          | — → —                               | — → 2                               | — → —                                   |
| later Saturation      | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| 24 MP ×1              | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| 24 MP ×2              | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| 24 MP ×3              | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| focus                 | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |
| radius                | — → —    | — → —          | — → —                               | — → —                               | — → —                                   |

### Held, coalesced and pending samples

The Exposure observer records all four paths. Counts across the six drags include the last pending value, and do not imply that every CPU submission reached scanout. Held and handoff samples are observations, not new matching images.

| Case | Changed   | Fenced    | Visible before release | Coalesced/pending | Held      | Handoff   | Loader | Placeholder |
| ---- | --------- | --------- | ---------------------- | ----------------- | --------- | --------- | ------ | ----------- |
| A    | 288 → 288 | 282 → 282 | 277 → 278              | 0 → 0             | 0 → 0     | 0 → 0     | 0 → 0  | 0 → 0       |
| B    | 288 → 288 | 282 → 282 | 253 → 243              | 0 → 0             | 0 → 0     | 0 → 0     | 0 → 0  | 0 → 0       |
| C    | 288 → 288 | 273 → 275 | 267 → 262              | 13 → 13           | 726 → 651 | 969 → 893 | 0 → 0  | 0 → 0       |
| D    | 288 → 288 | 96 → 113  | 94 → 113               | 192 → 175         | 0 → 0     | 0 → 0     | 0 → 0  | 0 → 0       |

### Selection and native pipeline

The cold clocks are from the selection to the next visible Fit and to native publication on that renderer’s clock. No Fit uses the same source and edit with just the viewport hint suppressed. Each process contributes durations, never an absolute timestamp subtracted from another process. A worker job is a round trip observed by main. Preparation includes these jobs, and a new Fit can be inside the RAW job. None of the nested spans should be added to its enclosing total.

`rawTimeline` observes the main process’s preview IPC and the serialized worker messages. All 12 request IDs matched the renderer’s native receipt. The following offsets are in ms from IPC entry, not from click. Each row is one actual request, not a reconstruction from medians. `full` includes the Fit message. The other columns are start–end intervals. Native publication is `nativeEditingReadyAt`, not the test runner’s later successful poll. The enabled range is the first visible enabled range sampled once the native editor reported ready, not a timing for submitting another edit.

| Recipe         | Run      | Full         | Fit message | Detail / noise  | Crop            | Mask worker     | IPC end |
| -------------- | -------- | ------------ | ----------: | --------------- | --------------- | --------------- | ------: |
| cold-fit       | base-m1  | 6.54–922.96  |      687.73 | 927–3978.83     | 3982.3–5509.83  | 5512.31–9224.48 | 9494.53 |
| cold-fit       | trial-m1 | 6.9–942.47   |      698.19 | 946.55–3357.38  | 3360.99–5270.59 | 5273.09–7755.8  |  8036.5 |
| cold-fit       | base-m2  | 6.18–923.74  |      684.49 | 927.86–3575.02  | 3578.43–6032.91 | 6035.42–9634.98 | 9896.16 |
| cold-fit       | trial-m2 | 6.55–939.06  |      700.24 | 944.05–3238.17  | 3241.48–4834.56 | 4837.1–7090.67  | 7349.91 |
| cold-fit       | base-m3  | 6.69–955.96  |      712.95 | 960.07–3621.15  | 3624.43–6038.5  | 6041.06–9679.53 | 9946.76 |
| cold-fit       | trial-m3 | 6.15–910.82  |      674.32 | 914.85–3160.27  | 3163.76–4659.23 | 4661.8–6927.73  | 7185.13 |
| cold-fit-depth | base-m1  | 9.78–1033.98 |      822.26 | 1037.85–3530.54 | 3534.27–5176.49 | 5179.05–6629.05 | 6788.33 |
| cold-fit-depth | trial-m1 | 10.1–1171.93 |      847.21 | 1176.23–3466.45 | 3470.52–4743.61 | 4746.27–5825.27 | 5992.38 |
| cold-fit-depth | base-m2  | 9.57–1054.65 |      841.95 | 1058.68–3611.85 | 3615.55–5281.31 | 5283.83–6786.37 | 6944.59 |
| cold-fit-depth | trial-m2 | 9.74–1020.97 |      811.16 | 1024.81–3217.85 | 3222.18–4226.59 | 4229.2–5276.36  | 5429.34 |
| cold-fit-depth | base-m3  | 9.56–1089.03 |      858.21 | 1093.19–3635.77 | 3640.15–5258.77 | 5261.45–6729.12 | 6896.79 |
| cold-fit-depth | trial-m3 | 9.47–1038.39 |      828.67 | 1042.47–3216.01 | 3219.64–4366.27 | 4368.77–5310.71 | 5464.58 |

| Workload and cache    | Metric                                 |  Before |   After |        Δ |     Δ % | N, min–max before → after               | Δ by pair; median Δ                    | Verdict |
| --------------------- | -------------------------------------- | ------: | ------: | -------: | ------: | --------------------------------------- | -------------------------------------- | ------- |
| cold-fit              | First correct Fit                      |   788.7 |   797.6 |     +8.9 |  +1.13% | 3: 779.9–807.6 → 3: 776.3–803.5         | +8.9, +23.6, -31.3; +8.9               | Worse   |
| cold-fit              | Selection → admission                  |    20.3 |    22.5 |     +2.2 | +10.84% | 3: 17.9–20.5 → 3: 19.2–22.6             | -1.3, +2.2, +4.7; +2.2                 | Worse   |
| cold-fit              | Selection → source request             |      28 |    31.1 |     +3.1 | +11.07% | 3: 25.3–28.2 → 3: 27.3–31.1             | -0.9, +3.1, +5.8; +3.1                 | Worse   |
| cold-fit              | First worker queue                     |    6.54 |    6.55 |    +0.01 |  +0.12% | 3: 6.18–6.69 → 3: 6.15–6.9              | +0.36, +0.37, -0.54; +0.36             | Worse   |
| cold-fit              | Main IPC                               | 9896.16 | 7349.91 | -2546.25 | -25.73% | 3: 9494.53–9946.76 → 3: 7185.13–8036.5  | -1458.03, -2546.25, -2761.63; -2546.25 | Better  |
| cold-fit              | Preparation                            | 9894.79 | 7348.57 | -2546.22 | -25.73% | 3: 9493.18–9945.51 → 3: 7183.76–8034.94 | -1458.24, -2546.22, -2761.74; -2546.22 | Better  |
| cold-fit              | full                                   |  917.56 |  932.51 |   +14.95 |  +1.63% | 3: 916.42–949.27 → 3: 904.67–935.56     | +19.15, +14.95, -44.6; +14.95          | Worse   |
| cold-fit              | detail-preview                         | 2661.08 | 2294.12 |  -366.96 | -13.79% | 3: 2647.16–3051.83 → 3: 2245.42–2410.82 | -641.01, -353.04, -415.66; -415.66     | Better  |
| cold-fit              | crop-preview                           | 2414.07 | 1593.07 |     -821 | -34.01% | 3: 1527.53–2454.48 → 3: 1495.47–1909.6  | +382.07, -861.41, -918.6; -861.41      | Better  |
| cold-fit              | mask-stack-working                     | 3638.48 | 2265.94 | -1372.54 | -37.72% | 3: 3599.56–3712.17 → 3: 2253.58–2482.72 | -1229.45, -1345.98, -1372.54; -1345.98 | Better  |
| cold-fit              | workerDecoderOpenMs                    |   15.55 |   15.32 |    -0.23 |  -1.45% | 3: 15.35–15.66 → 3: 15.03–15.67         | -0.52, +0.32, -0.34; -0.34             | Better  |
| cold-fit              | workerUnpackMs                         |  102.88 |  106.67 |    +3.78 |  +3.68% | 3: 102.52–103.81 → 3: 106.04–109.62     | +3.52, +2.86, +6.74; +3.52             | Worse   |
| cold-fit              | workerGpuUploadMs                      |    7.59 |    7.68 |    +0.09 |  +1.23% | 3: 7.46–7.64 → 3: 7.53–8                | -0.11, +0.41, +0.21; +0.21             | Worse   |
| cold-fit              | workerGpuProcessingMs                  |  507.69 |  513.85 |    +6.16 |  +1.21% | 3: 506.27–536.09 → 3: 490.99–518.76     | +6.16, +12.49, -45.1; +6.16            | Worse   |
| cold-fit              | workerGpuReadbackMs                    |   23.75 |   23.45 |     -0.3 |  -1.27% | 3: 23.32–23.98 → 3: 23.43–24.06         | +0.74, -0.53, -0.32; -0.32             | Better  |
| cold-fit              | workerGpuReadbackMapMs                 |    3.68 |    3.73 |    +0.06 |  +1.55% | 3: 3.66–3.78 → 3: 3.61–3.77             | +0.06, +0.11, -0.17; +0.06             | Worse   |
| cold-fit              | workerGpuOrientationCopyMs             |   19.67 |   19.56 |    -0.11 |  -0.57% | 3: 19.35–20.05 → 3: 19.36–20.02         | +0.67, -0.69, -0.11; -0.11             | Better  |
| cold-fit              | workerFitSampleMs                      |    7.37 |    7.53 |    +0.16 |  +2.14% | 3: 6.85–7.48 → 3: 6.47–9.93             | +2.45, +0.16, -0.38; +0.16             | Worse   |
| cold-fit              | workerFitDetailMs                      |  110.23 |   92.83 |    -17.4 | -15.78% | 3: 105.38–115.47 → 3: 91.38–96.74       | -8.64, -17.4, -24.1; -17.4             | Better  |
| cold-fit              | workerFitMasksMs                       |  187.73 |  193.87 |    +6.13 |  +3.27% | 3: 177.89–194.53 → 3: 185.32–201.92     | +6.13, +24.03, -9.21; +6.13            | Worse   |
| cold-fit              | workerFitDisplayMs                     |   95.51 |   89.96 |    -5.55 |  -5.81% | 3: 91.5–103.91 → 3: 89.7–101.9          | -1.8, +6.38, -13.95; -1.8              | Better  |
| cold-fit              | workerInteractiveFitMs                 |  400.19 |  398.18 |    -2.01 |   -0.5% | 3: 399.3–429.77 → 3: 384.66–413.9       | -1.11, +13.7, -45.11; -1.11            | Better  |
| cold-fit              | workerPreparationMs                    |  915.69 |   930.5 |   +14.81 |  +1.62% | 3: 914.52–947.38 → 3: 902.74–933.5      | +18.99, +14.81, -44.63; +14.81         | Worse   |
| cold-fit              | maskParentReadAndVerifyMs              |  223.28 |  297.23 |   +73.95 | +33.12% | 3: 219.74–298.98 → 3: 281.35–298.23     | -0.75, +61.61, +73.95; +61.61          | Worse   |
| cold-fit              | maskOrderedCompositionMs               | 3061.26 | 1625.06 |  -1436.2 | -46.92% | 3: 3049.62–3064.87 → 3: 1606.56–1800.47 | -1264.4, -1443.05, -1436.2; -1436.2    | Better  |
| cold-fit              | maskPlaneWriteMs                       |    95.6 |   96.99 |    +1.39 |  +1.45% | 3: 90.48–107.15 → 3: 89.73–112.62       | +17.02, +6.51, -17.42; +6.51           | Worse   |
| cold-fit              | maskPlaneHashMs                        |  117.49 |  116.73 |    -0.76 |  -0.65% | 3: 117.43–117.93 → 3: 116.6–130.01      | +12.08, -0.69, -0.89; -0.69            | Better  |
| cold-fit              | maskStripProofMs                       |  260.86 |  252.94 |    -7.92 |  -3.04% | 3: 255–263.69 → 3: 251.22–273.17        | +9.48, -2.06, -9.64; -2.06             | Better  |
| cold-fit              | maskFieldMs                            |       — |  704.74 |        — |     N/A | — → 3: 693.07–733.46                    | —, —, —; —                             | No pair |
| cold-fit              | maskEvaluatedAnchors                   |       — |     140 |        — |     N/A | — → 3: 140–140                          | —, —, —; —                             | No pair |
| cold-fit              | Outside native jobs within preparation |  282.61 |  275.28 |    -7.32 |  -2.59% | 3: 276.03–285.23 → 3: 272.27–296.23     | +11, -0.74, -10.34; -0.74              | Better  |
| cold-fit              | readMs                                 |   231.5 |   238.9 |     +7.4 |   +3.2% | 3: 228.6–237.6 → 3: 228.6–258.3         | +20.7, +10.3, -2.9; +10.3              | Worse   |
| cold-fit              | validateMs                             |    43.7 |    43.3 |     -0.4 |  -0.92% | 3: 43–44 → 3: 43.2–45.4                 | +2.4, -0.5, -0.7; -0.5                 | Better  |
| cold-fit              | hashMs                                 |   111.6 |   112.7 |     +1.1 |  +0.99% | 3: 111.1–112.4 → 3: 111.4–123.6         | +11.2, +1.6, -0.2; +1.6                | Worse   |
| cold-fit              | writeTextureMs                         |     6.5 |       7 |     +0.5 |  +7.69% | 3: 6.3–6.9 → 3: 6.2–9.2                 | +2.7, +0.7, -0.7; +0.7                 | Worse   |
| cold-fit              | streamMs                               |   251.6 |   249.9 |     -1.7 |  -0.68% | 3: 241.3–251.7 → 3: 248.5–287.3         | +35.7, +7.2, -1.8; +7.2                | Better  |
| cold-fit              | pipelinesMs                            |   507.9 |     527 |    +19.1 |  +3.76% | 3: 503–509.6 → 3: 517.8–617.7           | +108.1, +19.1, +14.8; +19.1            | Worse   |
| cold-fit              | Draw totalMs                           |   611.7 |   692.2 |    +80.5 | +13.16% | 3: 564.4–621.2 → 3: 674.3–729           | +107.8, +80.5, +109.9; +107.8          | Worse   |
| cold-fit              | Draw renderedTiles                     |      80 |      80 |        0 |      0% | 3: 80–80 → 3: 80–80                     | 0, 0, 0; 0                             | Flat    |
| cold-fit              | Draw tileFenceMs                       |   126.2 |   164.8 |    +38.6 | +30.59% | 3: 79.3–190.2 → 3: 147.6–168.5          | -42.6, +42.3, +85.5; +42.3             | Worse   |
| cold-fit              | Draw offscreenFenceMs                  |     0.1 |     0.1 |        0 |      0% | 3: 0–0.1 → 3: 0–0.1                     | 0, 0, 0; 0                             | Flat    |
| cold-fit              | Draw finalBlitFenceMs                  |     5.3 |     6.9 |     +1.6 | +30.19% | 3: 5–5.8 → 3: 5.5–10.2                  | +1.1, +4.9, +0.5; +1.1                 | Worse   |
| cold-fit              | Draw retainedMapMs                     |     5.1 |     6.7 |     +1.6 | +31.37% | 3: 4.9–5.6 → 3: 5.3–10                  | +1.1, +4.9, +0.4; +1.1                 | Worse   |
| cold-fit              | Request reply → published (residual)   | 1371.64 | 1478.89 |  +107.25 |  +7.82% | 3: 1329.64–1392.37 → 3: 1452.47–1651.5  | +259.13, +107.25, +122.83; +122.83     | Worse   |
| cold-fit              | Native publication                     | 11295.8 |  8859.9 |  -2435.9 | -21.56% | 3: 10915.1–11301.7 → 3: 8668.7–9715.3   | -1199.8, -2435.9, -2633; -2435.9       | Better  |
| cold-fit              | First enabled range after native       | 11305.9 |  8871.2 |  -2434.7 | -21.53% | 3: 10931.7–11315.9 → 3: 8683.2–9725.9   | -1205.8, -2434.7, -2632.7; -2434.7     | Better  |
| cold-fit              | Managed ram MiB                        |  911.53 |  911.53 |        0 |      0% | 3: 911.53–911.53 → 3: 911.53–911.53     | 0, 0, 0; 0                             | Flat    |
| cold-fit              | Managed gpu MiB                        | 2261.28 | 2261.28 |        0 |      0% | 3: 2261.28–2261.28 → 3: 2261.28–2261.28 | 0, 0, 0; 0                             | Flat    |
| cold-fit              | Managed ramLimit MiB                   |    6144 |    6144 |        0 |      0% | 3: 6144–6144 → 3: 6144–6144             | 0, 0, 0; 0                             | Flat    |
| cold-fit              | Managed gpuLimit MiB                   |    6144 |    6144 |        0 |      0% | 3: 6144–6144 → 3: 6144–6144             | 0, 0, 0; 0                             | Flat    |
| cold-fit              | No Fit: native                         | 10901.1 |  8268.4 |  -2632.7 | -24.15% | 3: 10542.1–10957.2 → 3: 7984.5–9281.3   | -1619.8, -2273.7, -2972.7; -2273.7     | Better  |
| cold-fit              | Native with Fit − no Fit               |   344.5 |   591.5 |     +247 |  +71.7% | 3: 14–753.7 → 3: 434–684.2              | +420, -162.2, +339.7; +339.7           | Worse   |
| cold-fit              | Fit/native mean RGB error (codes)      |    1.25 |    1.25 |        0 |      0% | 3: 1.25–1.25 → 3: 1.25–1.25             | 0, 0, 0; 0                             | Flat    |
| cold-fit-depth        | First correct Fit                      |   936.9 |   929.1 |     -7.8 |  -0.83% | 3: 914.7–956.6 → 3: 904.6–942.3         | +27.6, -32.3, -27.5; -27.5             | Better  |
| cold-fit-depth        | Selection → admission                  |    14.7 |    15.8 |     +1.1 |  +7.48% | 3: 13.1–22.5 → 3: 15.1–18.3             | +5.2, -7.4, +1.1; +1.1                 | Worse   |
| cold-fit-depth        | Selection → source request             |      28 |    28.2 |     +0.2 |  +0.71% | 3: 26.1–29.9 → 3: 25.5–28.9             | -0.6, -1.7, +0.9; -0.6                 | Worse   |
| cold-fit-depth        | First worker queue                     |    9.57 |    9.74 |    +0.17 |   +1.8% | 3: 9.56–9.78 → 3: 9.47–10.1             | +0.32, +0.17, -0.09; +0.17             | Worse   |
| cold-fit-depth        | Main IPC                               | 6896.79 | 5464.58 | -1432.21 | -20.77% | 3: 6788.33–6944.59 → 3: 5429.34–5992.38 | -795.95, -1515.26, -1432.21; -1432.21  | Better  |
| cold-fit-depth        | Preparation                            | 6895.01 |  5462.7 |  -1432.3 | -20.77% | 3: 6786.6–6942.62 → 3: 5427.52–5990.42  | -796.18, -1515.1, -1432.3; -1432.3     | Better  |
| cold-fit-depth        | full                                   | 1045.08 | 1028.92 |   -16.15 |  -1.55% | 3: 1024.2–1079.47 → 3: 1011.23–1161.83  | +137.63, -33.84, -50.55; -33.84        | Better  |
| cold-fit-depth        | detail-preview                         | 2542.59 | 2193.04 |  -349.55 | -13.75% | 3: 2492.69–2553.17 → 3: 2173.54–2290.22 | -202.47, -360.13, -369.05; -360.13     | Better  |
| cold-fit-depth        | crop-preview                           | 1642.22 | 1146.62 |   -495.6 | -30.18% | 3: 1618.62–1665.76 → 3: 1004.41–1273.09 | -369.13, -661.35, -471.99; -471.99     | Better  |
| cold-fit-depth        | mask-stack-working                     | 1467.67 | 1047.17 |   -420.5 | -28.65% | 3: 1450–1502.54 → 3: 941.94–1078.99     | -371, -455.37, -525.73; -455.37        | Better  |
| cold-fit-depth        | workerDecoderOpenMs                    |   15.13 |   15.54 |    +0.42 |  +2.76% | 3: 14.68–15.4 → 3: 14.82–16.08          | +0.14, +0.42, +0.68; +0.42             | Worse   |
| cold-fit-depth        | workerUnpackMs                         |  103.16 |  103.93 |    +0.77 |  +0.74% | 3: 103.06–103.61 → 3: 102.82–107.12     | +0.87, -0.34, +3.5; +0.87              | Worse   |
| cold-fit-depth        | workerGpuUploadMs                      |    7.84 |    7.69 |    -0.15 |  -1.94% | 3: 7.49–7.86 → 3: 7.63–9.55             | +1.71, -0.17, +0.14; +0.14             | Better  |
| cold-fit-depth        | workerGpuProcessingMs                  |  106.47 |  105.46 |    -1.01 |  -0.95% | 3: 106.31–108.06 → 3: 102.37–109.92     | +3.61, -4.1, -2.6; -2.6                | Better  |
| cold-fit-depth        | workerGpuReadbackMs                    |   24.65 |   23.97 |    -0.68 |  -2.76% | 3: 24.52–24.85 → 3: 23.73–25.03         | +0.18, -0.92, -0.55; -0.55             | Better  |
| cold-fit-depth        | workerGpuReadbackMapMs                 |    4.65 |    4.51 |    -0.13 |  -2.81% | 3: 4.38–4.88 → 3: 4.34–4.96             | +0.59, -0.13, -0.54; -0.13             | Better  |
| cold-fit-depth        | workerGpuOrientationCopyMs             |   19.55 |   19.35 |     -0.2 |  -1.02% | 3: 19.37–20.18 → 3: 18.95–19.76         | -0.42, -0.6, -0.02; -0.42              | Better  |
| cold-fit-depth        | workerDepthMs                          |  191.78 |  189.86 |    -1.92 |     -1% | 3: 187.7–193.26 → 3: 187.45–196.02      | +8.32, -1.92, -5.8; -1.92              | Better  |
| cold-fit-depth        | workerFitSampleMs                      |   48.79 |   47.76 |    -1.03 |  -2.12% | 3: 45.88–49.91 → 3: 46.37–51.18         | +5.3, -3.54, -1.03; -1.03              | Better  |
| cold-fit-depth        | workerFitDetailMs                      |      81 |   68.69 |   -12.31 | -15.19% | 3: 76.38–81.32 → 3: 65.86–70.73         | -10.27, -10.52, -12.63; -10.52         | Better  |
| cold-fit-depth        | workerFitMasksMs                       |  114.51 |  112.37 |    -2.14 |  -1.87% | 3: 105.06–116.38 → 3: 105.95–115.35     | +10.29, -10.43, -2.14; -2.14           | Better  |
| cold-fit-depth        | workerFitDisplayMs                     |   83.62 |   84.16 |    +0.55 |  +0.65% | 3: 82.92–88.47 → 3: 83.73–84.47         | +1.24, +0.86, -4.74; +0.86             | Worse   |
| cold-fit-depth        | workerInteractiveFitMs                 |  334.81 |  322.72 |   -12.08 |  -3.61% | 3: 322.6–346.31 → 3: 313.35–330.05      | +7.45, -21.46, -23.59; -21.46          | Better  |
| cold-fit-depth        | workerPreparationMs                    | 1041.54 | 1025.61 |   -15.94 |  -1.53% | 3: 1020.76–1075.98 → 3: 1007.68–1158.61 | +137.85, -33.87, -50.37; -33.87        | Better  |
| cold-fit-depth        | maskParentReadAndVerifyMs              |  132.72 |  213.14 |   +80.42 |  +60.6% | 3: 126.69–189.37 → 3: 124.01–228.88     | +80.42, +39.51, -2.68; +39.51          | Worse   |
| cold-fit-depth        | maskOrderedCompositionMs               |  1133.3 |  622.66 |  -510.64 | -45.06% | 3: 1132.41–1145.8 → 3: 620.8–657.75     | -475.55, -509.75, -525; -509.75        | Better  |
| cold-fit-depth        | maskPlaneWriteMs                       |   49.15 |   63.02 |   +13.87 | +28.23% | 3: 47.21–52.8 → 3: 58.37–66.98          | +19.76, +9.22, +10.22; +10.22          | Worse   |
| cold-fit-depth        | maskPlaneHashMs                        |   71.59 |   71.31 |    -0.27 |  -0.38% | 3: 71.39–74.9 → 3: 70.95–74.55          | +2.96, -0.07, -3.96; -0.07             | Better  |
| cold-fit-depth        | maskStripProofMs                       |  152.61 |  147.05 |    -5.56 |  -3.64% | 3: 151.45–160.95 → 3: 146.06–160.1      | +7.5, -5.39, -13.9; -5.39              | Better  |
| cold-fit-depth        | maskFieldMs                            |       — |  236.03 |        — |     N/A | — → 3: 233.83–244.93                    | —, —, —; —                             | No pair |
| cold-fit-depth        | maskEvaluatedAnchors                   |       — |      80 |        — |     N/A | — → 3: 80–80                            | —, —, —; —                             | No pair |
| cold-fit-depth        | Outside native jobs within preparation |  177.49 |  171.68 |    -5.81 |  -3.27% | 3: 176.07–186.66 → 3: 171.68–186.28     | +8.79, -4.39, -14.98; -4.39            | Better  |
| cold-fit-depth        | readMs                                 |   144.3 |   143.1 |     -1.2 |  -0.83% | 3: 142.1–146.1 → 3: 142.1–145.9         | +3.8, -1.2, -4; -1.2                   | Better  |
| cold-fit-depth        | validateMs                             |    31.4 |    30.4 |       -1 |  -3.18% | 3: 29.8–31.8 → 3: 30.4–30.5             | +0.7, -1, -1.4; -1                     | Better  |
| cold-fit-depth        | hashMs                                 |    66.6 |    66.8 |     +0.2 |   +0.3% | 3: 66.6–67.3 → 3: 66.7–67.3             | +0.7, +0.2, -0.6; +0.2                 | Worse   |
| cold-fit-depth        | writeTextureMs                         |    43.7 |    43.2 |     -0.5 |  -1.14% | 3: 43.4–44.4 → 3: 43.2–43.4             | -0.5, 0, -1.2; -0.5                    | Better  |
| cold-fit-depth        | streamMs                               |   152.8 |     155 |     +2.2 |  +1.44% | 3: 151.3–158 → 3: 153.6–160             | +8.7, +2.2, -4.4; +2.2                 | Worse   |
| cold-fit-depth        | pipelinesMs                            |   341.6 |   341.4 |     -0.2 |  -0.06% | 3: 337.4–343.5 → 3: 340.7–377           | +33.5, -0.2, +3.3; +3.3                | Better  |
| cold-fit-depth        | Draw totalMs                           |   277.5 |   266.2 |    -11.3 |  -4.07% | 3: 276.2–283 → 3: 261.5–355.7           | +79.5, -16, -16.8; -16                 | Better  |
| cold-fit-depth        | Draw renderedTiles                     |     176 |     176 |        0 |      0% | 3: 176–176 → 3: 176–176                 | 0, 0, 0; 0                             | Flat    |
| cold-fit-depth        | Draw tileFenceMs                       |   138.2 |   127.1 |    -11.1 |  -8.03% | 3: 137.8–139.5 → 3: 124.4–199.1         | +60.9, -13.4, -12.4; -12.4             | Better  |
| cold-fit-depth        | Draw offscreenFenceMs                  |     0.1 |       0 |     -0.1 |   -100% | 3: 0–0.1 → 3: 0–0.1                     | 0, 0, -0.1; 0                          | Better  |
| cold-fit-depth        | Draw finalBlitFenceMs                  |     4.7 |     4.4 |     -0.3 |  -6.38% | 3: 4.4–5.1 → 3: 4.3–7.5                 | +3.1, -0.7, -0.4; -0.4                 | Better  |
| cold-fit-depth        | Draw retainedMapMs                     |     4.5 |     4.2 |     -0.3 |  -6.67% | 3: 4.2–4.8 → 3: 4.1–7.2                 | +3, -0.6, -0.4; -0.4                   | Better  |
| cold-fit-depth        | Request reply → published (residual)   |  783.61 |  771.32 |   -12.28 |  -1.57% | 3: 780.87–788.31 → 3: 767.86–902.72     | +121.85, -15.74, -16.99; -15.74        | Better  |
| cold-fit-depth        | Native publication                     |  7713.1 |  6264.8 |  -1448.3 | -18.78% | 3: 7595.3–7758.1 → 3: 6225.4–6920.6     | -674.7, -1532.7, -1448.3; -1448.3      | Better  |
| cold-fit-depth        | First enabled range after native       |  7737.9 |  6273.8 |  -1464.1 | -18.92% | 3: 7603.2–7785.1 → 3: 6251.1–6951.6     | -651.6, -1534, -1464.1; -1464.1        | Better  |
| cold-fit-depth        | Managed ram MiB                        |  835.96 |  835.96 |        0 |      0% | 3: 835.96–835.96 → 3: 835.96–835.96     | 0, 0, 0; 0                             | Flat    |
| cold-fit-depth        | Managed gpu MiB                        | 1678.01 | 1678.01 |        0 |      0% | 3: 1678.01–1678.01 → 3: 1678.01–1678.01 | 0, 0, 0; 0                             | Flat    |
| cold-fit-depth        | Managed ramLimit MiB                   |    6144 |    6144 |        0 |      0% | 3: 6144–6144 → 3: 6144–6144             | 0, 0, 0; 0                             | Flat    |
| cold-fit-depth        | Managed gpuLimit MiB                   |    6144 |    6144 |        0 |      0% | 3: 6144–6144 → 3: 6144–6144             | 0, 0, 0; 0                             | Flat    |
| cold-fit-depth        | No Fit: native                         |  7240.9 |  5986.8 |  -1254.1 | -17.32% | 3: 6777.8–7290.7 → 3: 5912.6–6074.3     | -1254.1, -865.2, -1216.4; -1216.4      | Better  |
| cold-fit-depth        | Native with Fit − no Fit               |   422.4 |   312.8 |   -109.6 | -25.95% | 3: 354.4–980.3 → 3: 190.5–933.8         | +579.4, -667.5, -231.9; -231.9         | Better  |
| cold-fit-depth        | Restore → fence                        |  1017.6 |  1002.7 |    -14.9 |  -1.46% | 3: 1009.6–1029.8 → 3: 1002.4–1016.7     | -0.9, -7.2, -27.1; -7.2                | Better  |
| cold-fit-depth        | Fit/native mean RGB error (codes)      |    2.99 |    2.99 |        0 |      0% | 3: 2.99–2.99 → 3: 2.99–2.99             | 0, 0, 0; 0                             | Flat    |
| point-only            | Hint firstMs                           |   976.2 |   969.2 |       -7 |  -0.72% | 3: 971–976.4 → 3: 965.7–974.3           | -5.3, -7, -2.1; -5.3                   | Better  |
| point-only            | Hint nativeMs                          |   976.2 |   969.2 |       -7 |  -0.72% | 3: 971–976.4 → 3: 965.7–974.3           | -5.3, -7, -2.1; -5.3                   | Better  |
| point-only            | Hint blank                             |     116 |     115 |       -1 |  -0.86% | 3: 115–116 → 3: 114–115                 | -1, -1, -1; -1                         | Better  |
| point-only            | No hint firstMs                        |     947 |   943.2 |     -3.8 |   -0.4% | 3: 932.6–947.4 → 3: 939.7–949.8         | -3.8, +7.1, +2.4; +2.4                 | Better  |
| point-only            | No hint nativeMs                       |     947 |   943.2 |     -3.8 |   -0.4% | 3: 932.6–947.4 → 3: 939.7–949.8         | -3.8, +7.1, +2.4; +2.4                 | Better  |
| point-only            | No hint blank                          |     112 |     112 |        0 |      0% | 3: 110–112 → 3: 111–112                 | 0, +1, 0; 0                            | Flat    |
| blur-only             | Hint firstMs                           |  1154.1 |    1149 |     -5.1 |  -0.44% | 3: 1137.9–1161.5 → 3: 1145–1158.2       | -5.1, -16.5, +20.3; -5.1               | Better  |
| blur-only             | Hint nativeMs                          |  1154.1 |    1149 |     -5.1 |  -0.44% | 3: 1137.9–1161.5 → 3: 1145–1158.2       | -5.1, -16.5, +20.3; -5.1               | Better  |
| blur-only             | Hint blank                             |     137 |     138 |       +1 |  +0.73% | 3: 137–138 → 3: 137–139                 | 0, +1, +1; +1                          | Worse   |
| blur-only             | No hint firstMs                        |  1123.9 |  1119.4 |     -4.5 |   -0.4% | 3: 1114.1–1127.7 → 3: 1095.8–1126.4     | -8.3, +12.3, -28.1; -8.3               | Better  |
| blur-only             | No hint nativeMs                       |  1123.9 |  1119.4 |     -4.5 |   -0.4% | 3: 1114.1–1127.7 → 3: 1095.8–1126.4     | -8.3, +12.3, -28.1; -8.3               | Better  |
| blur-only             | No hint blank                          |     134 |     133 |       -1 |  -0.75% | 3: 132–134 → 3: 130–134                 | -1, +2, -4; -1                         | Better  |
| Eye interactive-fit   | Save                                   |    25.1 |    22.9 |     -2.2 |  -8.76% | 12: 13.9–44.3 → 12: 12.6–42.4           | -0.2, -0.3, -0.15; -0.2                | Better  |
| Eye interactive-fit   | First correct                          |   235.1 |   216.3 |    -18.8 |     -8% | 12: 174.2–283.4 → 12: 173.6–283.1       | -19.5, -24.35, -7.1; -19.5             | Better  |
| Eye interactive-fit   | Native p95                             |  4465.5 |  3041.2 |  -1424.3 |  -31.9% | 6: 3490–4465.5 → 6: 2591–3041.2         | -1424.3, -1395.2, -1349; -1395.2       | Better  |
| Eye interactive-fit   | Hidden samples                         |       0 |       0 |        0 |     N/A | 12: 0–0 → 12: 0–0                       | 0, 0, 0; 0                             | Flat    |
| Eye gpu               | Save                                   |    15.7 |   15.65 |    -0.05 |  -0.32% | 12: 14–42.3 → 12: 14.6–60.4             | -2.65, -0.15, +1; -0.15                | Better  |
| Eye gpu               | First correct                          |   25.15 |    24.3 |    -0.85 |  -3.38% | 12: 23.6–69.5 → 12: 23.3–89             | -3.1, -0.95, +0.15; -0.95              | Better  |
| Eye gpu               | Native p95                             |    1389 |    1375 |      -14 |  -1.01% | 9: 1309.3–1389 → 9: 1283.3–1375         | +12.3, -45.5, -10.6; -10.6             | Better  |
| Eye gpu               | Hidden samples                         |       0 |       0 |        0 |     N/A | 12: 0–0 → 12: 0–0                       | 0, 0, 0; 0                             | Flat    |
| Eye fit-cache         | Save                                   |    25.6 |    25.1 |     -0.5 |  -1.95% | 6: 20.1–26.7 → 6: 20–26.1               | +2.2, -0.45, -2.65; -0.45              | Better  |
| Eye fit-cache         | First correct                          |    68.9 |   69.05 |    +0.15 |  +0.22% | 6: 59.9–73.9 → 6: 56.1–73.5             | +3.2, -12.7, +3.6; +3.2                | Worse   |
| Eye fit-cache         | Hidden samples                         |       0 |       0 |        0 |     N/A | 6: 0–0 → 6: 0–0                         | 0, 0, 0; 0                             | Flat    |
| Saved blur + Exposure | fitMs                                  |   208.3 |   202.1 |     -6.2 |  -2.98% | 3: 200.1–211.4 → 3: 175–232.9           | +24.6, -9.3, -25.1; -9.3               | Better  |
| Saved blur + Exposure | nativeMs                               |  2105.7 |    1618 |   -487.7 | -23.16% | 3: 2101.5–2309.4 → 3: 1602.6–1865       | -444.4, -487.7, -498.9; -487.7         | Better  |
| partial-parent        | Early Fit                              |   669.2 |   660.4 |     -8.8 |  -1.32% | 3: 667.1–673.7 → 3: 638.8–663           | -13.3, -4.1, -30.4; -13.3              | Better  |
| partial-parent        | Native                                 |  6957.9 |  6204.8 |   -753.1 | -10.82% | 3: 6742.6–7338.7 → 3: 5937.8–6670.9     | -1133.9, -71.7, -1020.1; -1020.1       | Better  |
| partial-parent        | No-Fit native                          |  6978.3 |    5506 |  -1472.3 |  -21.1% | 3: 6939.5–7047.2 → 3: 5359.7–5519.8     | -1472.3, -1419.7, -1687.5; -1472.3     | Better  |

### Six-file browsing

Each of the three six-photo laps matched on mode, color space, peak and headroom for every corresponding selection. All used HDR Display P3. First selection: peak and headroom 1.2000, generation 2; then 4.3707, generation 13 (14 on trial-m2) and generation 2 after restart. Generation numbers are local to the process and checked against the displayed target, not compared as physical quantities across launches. First visits were 18/18 interactive Fits on each build. The intervening display-transition series had three new Fits and 15 disk hits on each. All 18 warm returns and all 18 restart results per arm were provisional disk views, **not** exact GPU hits. Blank counts are samples at RAF, not milliseconds. The original pressure test still scored 0/30 on both arms.

| Workload and cache     | Metric                  | Before |  After |      Δ |     Δ % | N, min–max before → after         | Δ by pair; median Δ             | Verdict |
| ---------------------- | ----------------------- | -----: | -----: | -----: | ------: | --------------------------------- | ------------------------------- | ------- |
| Six first              | Correct display         |    764 | 742.65 | -21.35 |  -2.79% | 18: 675.7–810.4 → 18: 661–781.4   | -17.4, -14.75, -20.05; -17.4    | Better  |
| Six first              | hiddenFrames            |     90 |   87.5 |   -2.5 |  -2.78% | 18: 79–96 → 18: 77–92             | -2, -1.5, -2.5; -2              | Better  |
| Six first              | priorFrames             |      0 |      0 |      0 |     N/A | 18: 0–1 → 18: 0–1                 | 0, 0, 0; 0                      | Flat    |
| Six first              | staleFrames             |      0 |      0 |      0 |     N/A | 18: 0–0 → 18: 0–0                 | 0, 0, 0; 0                      | Flat    |
| Six display-transition | Correct display         |  61.65 |  66.15 |   +4.5 |   +7.3% | 18: 59.9–797.6 → 18: 60.1–776.3   | +1.4, +6.5, -1.2; +1.4          | Worse   |
| Six display-transition | hiddenFrames            |      6 |      6 |      0 |      0% | 18: 5–94 → 18: 6–91               | 0, +0.5, 0; 0                   | Flat    |
| Six display-transition | priorFrames             |      0 |      0 |      0 |     N/A | 18: 0–1 → 18: 0–1                 | 0, 0, -0.5; 0                   | Flat    |
| Six display-transition | staleFrames             |      0 |      0 |      0 |     N/A | 18: 0–0 → 18: 0–0                 | 0, 0, 0; 0                      | Flat    |
| Six return             | Correct display         |   68.3 |  60.35 |  -7.95 | -11.64% | 18: 59.2–69 → 18: 58.4–68.7       | -8.05, -3.75, -2.5; -3.75       | Better  |
| Six return             | hiddenFrames            |      6 |      6 |      0 |      0% | 18: 5–7 → 18: 5–7                 | -1, +0.5, 0; 0                  | Flat    |
| Six return             | priorFrames             |      0 |      0 |      0 |     N/A | 18: 0–1 → 18: 0–1                 | 0, -1, 0; 0                     | Flat    |
| Six return             | staleFrames             |      0 |      0 |      0 |     N/A | 18: 0–0 → 18: 0–0                 | 0, 0, 0; 0                      | Flat    |
| Six restore-fence      | Restore fence           |    244 |  242.6 |   -1.4 |  -0.57% | 3: 236.7–249.2 → 3: 237.5–256.1   | +12.1, +5.9, -11.7; +5.9        | Better  |
| Six restart            | Correct display         |   68.3 |  67.95 |  -0.35 |  -0.51% | 18: 64.3–69.7 → 18: 58.6–76.7     | +0.1, +0.15, -8.1; +0.1         | Better  |
| Six restart            | hiddenFrames            |      6 |      6 |      0 |      0% | 18: 6–7 → 18: 5–7                 | 0, +1, -1; 0                    | Flat    |
| Six restart            | priorFrames             |      0 |      0 |      0 |     N/A | 18: 0–1 → 18: 0–1                 | +0.5, -0.5, 0; 0                | Flat    |
| Six restart            | staleFrames             |      0 |      0 |      0 |     N/A | 18: 0–0 → 18: 0–0                 | 0, 0, 0; 0                      | Flat    |
| Six pressure           | 100 ms dwell: blank     |     13 |     13 |      0 |      0% | 12: 12–13 → 12: 12–13             | 0, 0, 0; 0                      | Flat    |
| Six pressure           | 100 ms dwell: elapsed   |  103.3 | 103.35 |  +0.05 |  +0.05% | 12: 100.3–108 → 12: 100.5–105.1   | -0.05, -0.05, -0.1; -0.05       | Worse   |
| Six pressure           | 200 ms dwell: blank     |     25 |     25 |      0 |      0% | 9: 25–25 → 9: 25–25               | 0, 0, 0; 0                      | Flat    |
| Six pressure           | 200 ms dwell: elapsed   |  202.6 |  202.4 |   -0.2 |   -0.1% | 9: 202.1–203.3 → 9: 202–204.3     | 0, -0.3, -0.2; -0.2             | Better  |
| Six pressure           | 300 ms dwell: blank     |     37 |     37 |      0 |      0% | 9: 37–37 → 9: 37–37               | 0, 0, 0; 0                      | Flat    |
| Six pressure           | 300 ms dwell: elapsed   |  303.7 |  303.5 |   -0.2 |  -0.07% | 9: 301.5–304.1 → 9: 301.7–304     | -0.3, -0.1, +0.1; -0.1          | Better  |
| Six pressure           | Last selection → native | 7415.9 | 6461.7 | -954.2 | -12.87% | 3: 7150.1–7456 → 3: 6169.4–6504.5 | -645.6, -994.3, -1246.5; -994.3 | Better  |

### Independent 1440 × 900 reversal series

One fresh six-file profile per run. Ten timed transitions per condition, order 1,2,3,4,5,4,3,2,1,0. A match needs two consecutive visible samples with the same receipt and the selected photo and revision within the nominal dwell, not the longer observed interval. Blanks are elapsed intervals ending in a blank sample. “Prior” includes an unchanged earlier or held surface. Reads are nonempty edited-view IPC replies; releases are requests, not measured GPU cancellations. The cold final selection reaches native before seeding the five other photos and returning to zero. Preseeded and warm are visits after that setup. “Allowed” permits normal speculation; it does not mean speculation succeeded.

| Condition | Dwell | Correct / N   | Median matched ms | Δ ms / %       | Blank ms median | Worst blank   | Prior / stale samples |
| --------- | ----: | ------------- | ----------------- | -------------- | --------------- | ------------- | --------------------- |
| cold      |   100 | 0/12 → 0/12   | — → —             | N/A            | 102.6 → 102.85  | 104.3 → 107.5 | 2 / 0 → 2 / 0         |
| cold      |   200 | 0/9 → 0/9     | — → —             | N/A            | 201.9 → 202.3   | 202.8 → 204   | 0 / 0 → 0 / 0         |
| cold      |   300 | 0/9 → 0/9     | — → —             | N/A            | 302.8 → 302.7   | 304.7 → 303.7 | 0 / 0 → 0 / 0         |
| cold      |   all | 0/30 → 0/30   | — → —             | N/A            | 201.2 → 201.75  | 304.7 → 303.7 | 2 / 0 → 2 / 0         |
| preseeded |   100 | 12/12 → 12/12 | 49.7 → 48.35      | -1.35 / -2.72% | 32.45 → 33.15   | 37.3 → 36.5   | 4 / 0 → 5 / 0         |
| preseeded |   200 | 9/9 → 9/9     | 52.5 → 52.4       | -0.1 / -0.19%  | 36 → 35.9       | 36.7 → 37     | 0 / 0 → 0 / 0         |
| preseeded |   300 | 9/9 → 9/9     | 53 → 52.4         | -0.6 / -1.13%  | 36.4 → 35.6     | 37.9 → 36.7   | 0 / 0 → 1 / 0         |
| preseeded |   all | 30/30 → 30/30 | 52.1 → 51.6       | -0.5 / -0.96%  | 36 → 35.3       | 37.9 → 37     | 4 / 0 → 6 / 0         |
| warm      |   100 | 12/12 → 12/12 | 50.85 → 52        | +1.15 / +2.26% | 34.4 → 34.5     | 37 → 36.5     | 2 / 0 → 3 / 0         |
| warm      |   200 | 9/9 → 9/9     | 52.7 → 52.7       | 0 / 0%         | 35.1 → 36.2     | 35.9 → 38.1   | 1 / 0 → 1 / 0         |
| warm      |   300 | 9/9 → 9/9     | 45.1 → 51.8       | +6.7 / +14.86% | 32 → 35.2       | 37.1 → 36.7   | 1 / 0 → 0 / 0         |
| warm      |   all | 30/30 → 30/30 | 50.95 → 52.35     | +1.4 / +2.75%  | 34.4 → 35.55    | 37.1 → 38.1   | 4 / 0 → 4 / 0         |
| Allowed   |   100 | 12/12 → 12/12 | 51.85 → 52.15     | +0.3 / +0.58%  | 35.25 → 35.7    | 38.1 → 37.4   | 1 / 0 → 1 / 0         |
| Allowed   |   200 | 9/9 → 9/9     | 52.3 → 52.2       | -0.1 / -0.19%  | 36 → 36.4       | 37.4 → 37.3   | 0 / 0 → 1 / 0         |
| Allowed   |   300 | 9/9 → 9/9     | 51.2 → 53         | +1.8 / +3.52%  | 32.5 → 36.2     | 36.5 → 37.6   | 2 / 0 → 0 / 0         |
| Allowed   |   all | 30/30 → 30/30 | 51.85 → 52.25     | +0.4 / +0.77%  | 35.2 → 36.1     | 38.1 → 37.6   | 3 / 0 → 2 / 0         |

| Workload and cache | Metric        | Before |  After |      Δ |     Δ % | N, min–max before → after           | Δ by pair; median Δ            | Verdict |
| ------------------ | ------------- | -----: | -----: | -----: | ------: | ----------------------------------- | ------------------------------ | ------- |
| rapid-cold         | Blank ms      |  201.2 | 201.75 |  +0.55 |  +0.27% | 30: 101.9–304.7 → 30: 99.5–303.7    | +0.65, -0.25, +0.6; +0.6       | Worse   |
| rapid-cold         | Last → native | 7345.2 | 6562.4 | -782.8 | -10.66% | 3: 7220.7–7428.1 → 3: 6414.9–6656.7 | -805.8, -688.5, -865.7; -805.8 | Better  |
| rapid-cold         | Starts        |     10 |     10 |      0 |      0% | 3: 10–10 → 3: 10–10                 | 0, 0, 0; 0                     | Flat    |
| rapid-cold         | Releases      |     11 |     11 |      0 |      0% | 3: 11–11 → 3: 11–11                 | 0, 0, 0; 0                     | Flat    |
| rapid-cold         | Read MiB      |      0 |      0 |      0 |     N/A | 3: 0–0 → 3: 0–0                     | 0, 0, 0; 0                     | Flat    |
| rapid-preseeded    | First correct |   52.1 |   51.6 |   -0.5 |  -0.96% | 30: 26.9–53.4 → 30: 27.4–53.2       | -4.05, -0.35, +1.35; -0.35     | Better  |
| rapid-preseeded    | Blank ms      |     36 |   35.3 |   -0.7 |  -1.94% | 30: 12.4–37.9 → 30: 12–37           | -2.4, -0.55, +2.15; -0.55      | Better  |
| rapid-preseeded    | Last → native |  892.2 |  891.2 |     -1 |  -0.11% | 3: 876.8–909.6 → 3: 884.4–899.8     | +7.6, -1, -9.8; -1             | Better  |
| rapid-preseeded    | Starts        |     10 |     10 |      0 |      0% | 3: 10–10 → 3: 10–10                 | 0, 0, 0; 0                     | Flat    |
| rapid-preseeded    | Releases      |     10 |     10 |      0 |      0% | 3: 10–10 → 3: 10–10                 | 0, 0, 0; 0                     | Flat    |
| rapid-preseeded    | Read MiB      | 167.32 | 167.32 |      0 |      0% | 3: 167.32–167.32 → 3: 167.32–167.32 | 0, 0, 0; 0                     | Flat    |
| rapid-warm         | First correct |  50.95 |  52.35 |   +1.4 |  +2.75% | 30: 26.9–53 → 30: 28–54.2           | +3.45, +0.95, +0.65; +0.95     | Worse   |
| rapid-warm         | Blank ms      |   34.4 |  35.55 |  +1.15 |  +3.34% | 30: 13–37.1 → 30: 11.7–38.1         | +0.15, +1.45, +0.8; +0.8       | Worse   |
| rapid-warm         | Last → native |  877.4 |  874.3 |   -3.1 |  -0.35% | 3: 853.6–890 → 3: 860.3–882         | +6.7, -3.1, -8; -3.1           | Better  |
| rapid-warm         | Starts        |     10 |     10 |      0 |      0% | 3: 10–10 → 3: 10–10                 | 0, 0, 0; 0                     | Flat    |
| rapid-warm         | Releases      |     10 |     10 |      0 |      0% | 3: 10–10 → 3: 10–10                 | 0, 0, 0; 0                     | Flat    |
| rapid-warm         | Read MiB      | 167.32 | 167.32 |      0 |      0% | 3: 167.32–167.32 → 3: 167.32–167.32 | 0, 0, 0; 0                     | Flat    |
| rapid-predicted    | First correct |  51.85 |  52.25 |   +0.4 |  +0.77% | 30: 26.7–54.8 → 30: 26.3–54.2       | +2, -0.15, +1.1; +1.1          | Worse   |
| rapid-predicted    | Blank ms      |   35.2 |   36.1 |   +0.9 |  +2.56% | 30: 12.2–38.1 → 30: 13.6–37.6       | +1.75, +0.65, +0.9; +0.9       | Worse   |
| rapid-predicted    | Last → native |  869.6 |  867.6 |     -2 |  -0.23% | 3: 867.6–876.8 → 3: 866.3–886       | -3.3, 0, +9.2; 0               | Better  |
| rapid-predicted    | Starts        |     10 |     10 |      0 |      0% | 3: 10–10 → 3: 10–10                 | 0, 0, 0; 0                     | Flat    |
| rapid-predicted    | Releases      |     10 |     10 |      0 |      0% | 3: 10–10 → 3: 10–10                 | 0, 0, 0; 0                     | Flat    |
| rapid-predicted    | Read MiB      | 167.32 | 167.32 |      0 |      0% | 3: 167.32–167.32 → 3: 167.32–167.32 | 0, 0, 0; 0                     | Flat    |

`base-q1`, `trial-q1`, `base-q2`, `trial-q2`, `base-q3`, `trial-q3` all passed. All probes used SDR Display P3, peak 1, headroom 1.2000, generation 2. For each non-cold condition per arm, 27 of 30 came from the disk Fit and three from GPU. Normal speculation made **zero** adjacent requests in these short intervals. There were nine nonempty reads and 175,443,264 transferred bytes per seeded lap; the cold path had none. Nine of the ten selections per lap were superseded before the final native wait. The API counts bound wasted requests, not wasted GPU milliseconds.

### Rendering, transfers and agent actions

| Workload and cache  | Metric                      |    Before |     After |       Δ |      Δ % | N, min–max before → after                       | Δ by pair; median Δ                  | Verdict  |
| ------------------- | --------------------------- | --------: | --------: | ------: | -------: | ----------------------------------------------- | ------------------------------------ | -------- |
| D                   | totalMs                     |        48 |      39.8 |    -8.2 |  -17.08% | 96: 42.3–59.9 → 113: 36.1–58                    | -9.3, -6.4, -8.4; -8.4               | Better   |
| D                   | queueMs                     |       4.3 |       8.1 |    +3.8 |  +88.37% | 96: 0–20 → 113: 0–16.6                          | +5.1, +2.5, +4.2; +4.2               | Worse    |
| D                   | tileFenceMs                 |      30.6 |      25.3 |    -5.3 |  -17.32% | 96: 28–43.7 → 113: 23.8–37.8                    | -5.5, -5.3, -4.9; -5.3               | Better   |
| D                   | offscreenFenceMs            |       0.1 |       0.1 |       0 |       0% | 96: 0–3.4 → 113: 0–4.9                          | -0.1, +0.15, 0; 0                    | Flat     |
| D                   | finalBlitFenceMs            |      1.25 |       0.9 |   -0.35 |     -28% | 96: 0.5–11.6 → 113: 0.5–5.2                     | -3.5, -0.3, -0.3; -0.3               | Better   |
| D                   | retainedMapMs               |       1.3 |       0.9 |    -0.4 |  -30.77% | 96: 0.7–11.6 → 113: 0.6–5.2                     | -3.5, -0.3, -0.3; -0.3               | Better   |
| D                   | unattributedMs              |      11.6 |       9.9 |    -1.7 |  -14.66% | 96: 10.7–15.9 → 113: 8.9–17.2                   | -1.7, -1.3, -1.8; -1.7               | Better   |
| D                   | renderedTiles               |        88 |        88 |       0 |       0% | 96: 88–88 → 113: 88–88                          | 0, 0, 0; 0                           | Flat     |
| D                   | computedTexels              |   1487200 |   1487200 |       0 |       0% | 96: 1487200–1487200 → 113: 1487200–1487200      | 0, 0, 0; 0                           | Flat     |
| D                   | sourceMip                   |         2 |         2 |       0 |       0% | 96: 2–2 → 113: 2–2                              | 0, 0, 0; 0                           | Flat     |
| D                   | readMs                      |     252.7 |     251.4 |    -1.3 |   -0.51% | 3: 250.3–253.1 → 3: 248.6–252.6                 | -4.5, -1.3, +2.3; -1.3               | Better   |
| D                   | hashMs                      |       126 |     125.4 |    -0.6 |   -0.48% | 3: 125.7–126.5 → 3: 125.1–126.7                 | -0.9, -0.3, +0.2; -0.3               | Better   |
| D                   | validateMs                  |      47.7 |      47.5 |    -0.2 |   -0.42% | 3: 46.8–48.3 → 3: 46.8–47.6                     | -1.5, -0.1, +0.7; -0.1               | Better   |
| D                   | writeTextureMs              |       7.7 |       7.9 |    +0.2 |    +2.6% | 3: 6.4–8.1 → 3: 7.1–8.2                         | -0.2, +0.5, +0.7; +0.5               | Worse    |
| D                   | streamMs                    |     271.6 |     270.7 |    -0.9 |   -0.33% | 3: 269.9–271.8 → 3: 269.5–270.8                 | -1.1, -0.8, -0.4; -0.8               | Better   |
| D                   | pipelinePreparationMs       |      14.5 |      14.2 |    -0.3 |   -2.07% | 3: 14.2–35.7 → 3: 13.9–14.3                     | -21.8, +0.1, -0.3; -0.3              | Better   |
| D                   | pipelineWaitMs              |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| A                   | Blank ms                    |      4.15 |         6 |   +1.85 |  +44.58% | 6: 0.8–7.6 → 6: 1.4–7.4                         | +1.25, -1.7, +3.2; +1.25             | Worse    |
| A                   | Release → history event     |       5.2 |      4.55 |   -0.65 |   -12.5% | 6: 4–6.3 → 6: 3.5–5.3                           | -0.8, -1, -0.4; -0.8                 | Better   |
| A                   | edits:update                |      4.41 |      3.63 |   -0.78 |  -17.59% | 6: 3.27–5.44 → 6: 3.08–4.16                     | -0.84, -0.88, -0.62; -0.84           | Better   |
| A                   | edits:get                   |      0.14 |      0.14 |       0 |   +0.12% | 6: 0.12–0.15 → 6: 0.11–0.16                     | +0.01, -0.02, 0; 0                   | Flat     |
| A                   | preview:hdr                 |      1.25 |      1.18 |   -0.07 |   -5.49% | 6: 1.14–1.37 → 6: 1–1.48                        | -0.1, +0.01, -0.05; -0.05            | Better   |
| B                   | Blank ms                    |       7.7 |       7.6 |    -0.1 |    -1.3% | 6: 0–8 → 6: 7.5–7.8                             | 0, 0, +3.55; 0                       | Better   |
| B                   | Release → history event     |       7.8 |      5.55 |   -2.25 |  -28.85% | 6: 4.7–9 → 6: 4.7–8.7                           | -2.75, -1.85, +1.7; -1.85            | Better   |
| B                   | masks:coverage              |     12.89 |     13.27 |   +0.38 |   +2.91% | 6: 11.82–17.98 → 6: 11.39–18.54                 | +0.43, -1.48, +1.91; +0.43           | Worse    |
| B                   | edits:update                |      5.21 |      5.15 |   -0.07 |    -1.3% | 6: 4.62–5.51 → 6: 4.73–5.86                     | +0.22, -0.28, +0.44; +0.22           | Better   |
| B                   | edits:get                   |      0.49 |      0.36 |   -0.13 |   -26.4% | 6: 0.34–0.57 → 6: 0.3–0.43                      | -0.23, -0.09, +0.03; -0.09           | Better   |
| B                   | preview:hdr                 |       3.5 |      3.46 |   -0.04 |   -1.06% | 6: 3.08–3.64 → 6: 2.88–4.03                     | +0.49, -0.57, +0.02; +0.02           | Better   |
| C                   | Blank ms                    |         0 |         0 |       0 |      N/A | 6: 0–0 → 6: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| C                   | Release → history event     |      7.05 |         7 |   -0.05 |   -0.71% | 6: 6.5–7.4 → 6: 6.5–8                           | +0.4, -0.15, -0.1; -0.1              | Better   |
| C                   | masks:coverage              |     12.14 |     12.12 |   -0.03 |   -0.21% | 6: 11.34–12.77 → 6: 11.48–12.8                  | -0.19, +0.89, -0.36; -0.19           | Better   |
| C                   | edits:update                |      6.68 |      6.65 |   -0.03 |   -0.52% | 6: 6.4–6.93 → 6: 5.71–7.48                      | +0.3, -0.45, 0; 0                    | Better   |
| C                   | edits:get                   |      0.45 |      0.45 |       0 |   -0.19% | 6: 0.43–0.46 → 6: 0.39–0.56                     | -0.05, +0.07, +0.01; +0.01           | Flat     |
| C                   | preview:hdr                 |      7.83 |      5.61 |   -2.22 |  -28.33% | 6: 3.64–9.17 → 6: 3.05–9.48                     | -0.45, -1.53, -0.36; -0.45           | Better   |
| D                   | Blank ms                    |         0 |         0 |       0 |      N/A | 6: 0–0 → 6: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| D                   | Release → history event     |      5.05 |      4.85 |    -0.2 |   -3.96% | 6: 4.5–5.6 → 6: 3.9–5.2                         | -0.5, -0.4, -0.15; -0.4              | Better   |
| D                   | masks:coverage              |     13.77 |     13.28 |    -0.5 |   -3.62% | 6: 11.13–14.28 → 6: 11.29–16.92                 | +1.13, -2.64, +2.73; +1.13           | Better   |
| D                   | edits:update                |      3.18 |       3.3 |   +0.12 |   +3.79% | 6: 2.72–3.71 → 6: 3.17–3.54                     | +0.17, -0.01, +0.23; +0.17           | Worse    |
| D                   | edits:get                   |      0.21 |      0.19 |   -0.02 |   -8.69% | 6: 0.14–0.3 → 6: 0.17–0.22                      | -0.01, +0.01, -0.06; -0.01           | Better   |
| D                   | preview:hdr                 |      2.42 |      2.58 |   +0.16 |   +6.68% | 6: 2.15–4.32 → 6: 2.26–2.92                     | -0.72, -0.35, +0.45; -0.35           | Worse    |
| Active 16 Exposure  | active glUploads            |        16 |        16 |       0 |       0% | 3: 16–17 → 3: 16–17                             | 0, +1, -1; 0                         | Flat     |
| Active 16 Exposure  | active uploadBytes          |       256 |       256 |       0 |       0% | 3: 256–272 → 3: 256–272                         | 0, +16, -16; 0                       | Flat     |
| Active 16 Exposure  | active bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| Active 16 Exposure  | refine glUploads            |         3 |         3 |       0 |       0% | 3: 3–3 → 3: 3–3                                 | 0, 0, 0; 0                           | Flat     |
| Active 16 Exposure  | refine uploadBytes          |     65552 |     65552 |       0 |       0% | 3: 65552–65552 → 3: 65552–65552                 | 0, 0, 0; 0                           | Flat     |
| Active 16 Exposure  | refine bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| Neutral 16 Exposure | active glUploads            |        20 |        20 |       0 |       0% | 3: 20–21 → 3: 20–22                             | +1, 0, 0; 0                          | Flat     |
| Neutral 16 Exposure | active uploadBytes          |     32960 |     32960 |       0 |       0% | 3: 32960–32976 → 3: 32960–32992                 | +16, 0, 0; 0                         | Flat     |
| Neutral 16 Exposure | active bitmapBytes          |  25390208 |  25390208 |       0 |       0% | 3: 25390208–25390208 → 3: 25390208–25390208     | 0, 0, 0; 0                           | Flat     |
| Neutral 16 Exposure | refine glUploads            |        10 |        10 |       0 |       0% | 3: 10–10 → 3: 10–10                             | 0, 0, 0; 0                           | Flat     |
| Neutral 16 Exposure | refine uploadBytes          |     98304 |     98304 |       0 |       0% | 3: 98304–98304 → 3: 98304–98304                 | 0, 0, 0; 0                           | Flat     |
| Neutral 16 Exposure | refine bitmapBytes          |  25390208 |  25390208 |       0 |       0% | 3: 25390208–25390208 → 3: 25390208–25390208     | 0, 0, 0; 0                           | Flat     |
| Ordered 16 Exposure | active glUploads            |        18 |        20 |      +2 |  +11.11% | 3: 18–20 → 3: 19–20                             | +1, +2, 0; +1                        | Worse    |
| Ordered 16 Exposure | active uploadBytes          |       288 |       320 |     +32 |  +11.11% | 3: 288–320 → 3: 304–320                         | +16, +32, 0; +16                     | Worse    |
| Ordered 16 Exposure | active bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| Ordered 16 Exposure | refine glUploads            |        42 |        42 |       0 |       0% | 3: 42–42 → 3: 42–42                             | 0, 0, 0; 0                           | Flat     |
| Ordered 16 Exposure | refine uploadBytes          |  93675536 |  93675536 |       0 |       0% | 3: 93675536–93675536 → 3: 93675536–93675536     | 0, 0, 0; 0                           | Flat     |
| Ordered 16 Exposure | refine bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| later Exposure      | active glUploads            |        22 |        22 |       0 |       0% | 3: 22–22 → 3: 22–23                             | +1, 0, 0; 0                          | Flat     |
| later Exposure      | active uploadBytes          |       352 |       352 |       0 |       0% | 3: 352–352 → 3: 352–368                         | +16, 0, 0; 0                         | Flat     |
| later Exposure      | active bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| later Exposure      | refine glUploads            |        11 |        11 |       0 |       0% | 3: 11–11 → 3: 11–11                             | 0, 0, 0; 0                           | Flat     |
| later Exposure      | refine uploadBytes          |  19226640 |  19226640 |       0 |       0% | 3: 19226640–19226640 → 3: 19226640–19226640     | 0, 0, 0; 0                           | Flat     |
| later Exposure      | refine bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| Texture amount      | active glUploads            |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| Texture amount      | active uploadBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| Texture amount      | active bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| Texture amount      | refine glUploads            |        41 |        41 |       0 |       0% | 3: 41–41 → 3: 41–41                             | 0, 0, 0; 0                           | Flat     |
| Texture amount      | refine uploadBytes          |  93634560 |  93634560 |       0 |       0% | 3: 93634560–93634560 → 3: 93634560–93634560     | 0, 0, 0; 0                           | Flat     |
| Texture amount      | refine bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| 24 MP ×3            | active glUploads            |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| 24 MP ×3            | active uploadBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| 24 MP ×3            | active bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| 24 MP ×3            | refine glUploads            |       141 |       141 |       0 |       0% | 3: 141–141 → 3: 141–141                         | 0, 0, 0; 0                           | Flat     |
| 24 MP ×3            | refine uploadBytes          | 864020480 | 864020480 |       0 |       0% | 3: 864020480–864020480 → 3: 864020480–864020480 | 0, 0, 0; 0                           | Flat     |
| 24 MP ×3            | refine bitmapBytes          |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| 24 MP ×3            | maskParentReadAndVerifyMs   |     158.5 |    146.35 |  -12.14 |   -7.66% | 3: 145.78–205.55 → 3: 139.82–181.32             | -65.73, +35.54, -12.14; -12.14       | Better   |
| 24 MP ×3            | maskOrderedCompositionMs    |    2217.5 |     881.6 | -1335.9 |  -60.24% | 3: 2199.18–2221.03 → 3: 854.3–883.66            | -1335.9, -1315.51, -1366.73; -1335.9 | Better   |
| 24 MP ×3            | maskPlaneWriteMs            |    148.17 |     249.3 | +101.13 |  +68.26% | 3: 125.5–151.09 → 3: 187.03–270                 | +101.13, +35.95, +144.5; +101.13     | Worse    |
| 24 MP ×3            | maskPlaneHashMs             |     156.2 |    155.85 |   -0.35 |   -0.22% | 3: 156.04–158.67 → 3: 154.13–156.53             | -2.14, -1.91, -0.35; -1.91           | Better   |
| 24 MP ×3            | maskStripProofMs            |    361.33 |    352.56 |   -8.76 |   -2.43% | 3: 360.15–371.42 → 3: 351.15–371.33             | -0.09, -10.18, -7.59; -7.59          | Better   |
| 24 MP ×3            | maskRasterProofMs           |   1081.71 |   1072.33 |   -9.37 |   -0.87% | 3: 1075.11–1088.61 → 3: 1044.29–1090.67         | -30.81, -16.28, +8.96; -16.28        | Better   |
| 24 MP ×3            | maskPrefixHit               |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| 24 MP ×3            | maskFieldHit                |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| Ordered 16 Exposure | maskParentReadAndVerifyMs   |     38.31 |      39.6 |   +1.29 |   +3.37% | 3: 38.21–38.42 → 3: 38.49–39.94                 | +1.73, +1.29, +0.06; +1.29           | Worse    |
| Ordered 16 Exposure | maskOrderedCompositionMs    |     224.5 |    215.77 |   -8.73 |   -3.89% | 3: 212.01–226.33 → 3: 213.28–238.49             | +1.27, +12.16, -8.73; +1.27          | Better   |
| Ordered 16 Exposure | maskPlaneWriteMs            |     41.76 |     148.5 | +106.74 | +255.59% | 3: 39.53–42.63 → 3: 48.76–151.56                | +108.92, +9.23, +106.74; +106.74     | Worse    |
| Ordered 16 Exposure | maskPlaneHashMs             |     41.54 |     44.97 |   +3.43 |   +8.26% | 3: 40.87–41.84 → 3: 41.11–47.04                 | +3.43, -0.72, +6.16; +3.43           | Worse    |
| Ordered 16 Exposure | maskStripProofMs            |     93.94 |     94.35 |   +0.41 |   +0.43% | 3: 93.77–95.7 → 3: 91.63–95.16                  | -2.13, +0.41, -0.54; -0.54           | Worse    |
| Ordered 16 Exposure | maskRasterProofMs           |     411.2 |    421.85 |  +10.65 |   +2.59% | 3: 396.5–412.63 → 3: 395.64–432.34              | -16.99, +25.34, +21.14; +21.14       | Worse    |
| Ordered 16 Exposure | maskPrefixHit               |         0 |         0 |       0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                           | Flat     |
| Ordered 16 Exposure | maskFieldHit                |         1 |         1 |       0 |       0% | 3: 1–1 → 3: 1–1                                 | 0, 0, 0; 0                           | Flat     |
| mcp-chain           | End of inputs               |  10051.03 |  10039.49 |  -11.54 |   -0.11% | 3: 10038.4–10054.03 → 3: 10037.57–10041.4       | -11.54, -12.62, -0.83; -11.54        | Observed |
| mcp-chain           | Final wait after inputs     |   2840.49 |   2346.14 | -494.35 |   -17.4% | 3: 2830.74–2841.99 → 3: 2344.61–2857.32         | -486.13, -494.35, +15.33; -486.13    | Better   |
| mcp-chain           | toolMs median               |      11.2 |     10.97 |   -0.23 |   -2.07% | 66: 6.57–1985.69 → 66: 6.09–1030.56             | -1.88, +0.34, +0.19; +0.19           | Better   |
| mcp-chain           | toolMs p95                  |     52.21 |     47.92 |   -4.29 |   -8.22% | 66: 6.57–1985.69 → 66: 6.09–1030.56             | +5.35, +7.25, -18.16; +5.35          | Better   |
| mcp-chain           | readMs median               |     11.29 |     10.32 |   -0.97 |   -8.59% | 66: 3.47–39.47 → 66: 2.8–39.52                  | -3.41, -2.15, +3.93; -2.15           | Better   |
| mcp-chain           | readMs p95                  |     33.13 |     35.59 |   +2.45 |    +7.4% | 66: 3.47–39.47 → 66: 2.8–39.52                  | +6.19, +1.73, -3.47; +1.73           | Worse    |
| mcp-chain           | ms median                   |     22.81 |     22.34 |   -0.46 |   -2.03% | 66: 13.21–1995.37 → 66: 12.72–1038.57           | -3.05, -0.39, +2.18; -0.39           | Better   |
| mcp-chain           | ms p95                      |     90.29 |      87.1 |    -3.2 |   -3.54% | 66: 13.21–1995.37 → 66: 12.72–1038.57           | +4.63, +7.74, -16.49; +4.63          | Better   |
| mcp-chain           | Visible normal revisions    |         6 |         6 |       0 |       0% | 3: 2–2 → 3: 2–2                                 | 0, 0, 0; 0                           | Flat     |
| mcp-chain           | Final call → visible normal |    2628.6 |    2339.9 |  -288.7 |  -10.98% | 3: 2620.3–2721.5 → 3: 2315.8–2397.2             | -405.7, -280.4, -231.4; -280.4       | Better   |
| mcp-chain           | Manual edit → native        |    2444.5 |    2145.1 |  -299.4 |  -12.25% | 3: 2394.9–2523.8 → 3: 2079.5–2195.9             | -327.9, -315.4, -299.4; -315.4       | Better   |
| SDR sequence warm   | fileMs                      |   5605.42 |   4965.94 | -639.47 |  -11.41% | 3: 5530.25–6045.61 → 3: 4932.89–5039.23         | -1006.38, -639.47, -597.36; -639.47  | Better   |
| SDR sequence warm   | sourcePreparationMs         |      0.25 |      0.25 |       0 |   +0.22% | 3: 0.24–0.26 → 3: 0.24–0.25                     | 0, +0.01, -0.02; 0                   | Flat     |
| SDR sequence warm   | renditionMs                 |   3831.24 |    3284.6 | -546.64 |  -14.27% | 3: 3764.32–4226.87 → 3: 3254.18–3371.57         | -855.3, -577.06, -479.72; -577.06    | Better   |
| SDR sequence warm   | resizeMs                    |   1061.11 |    963.46 |  -97.65 |    -9.2% | 3: 1058.27–1083.68 → 3: 928.8–986.04            | -120.21, -75.08, -129.47; -120.21    | Better   |
| SDR sequence warm   | sdrEncodeMs                 |      8.91 |      9.03 |   +0.12 |   +1.39% | 3: 8.84–9.14 → 3: 8.88–11.14                    | -0.26, +2.29, +0.12; +0.12           | Worse    |
| SDR sequence warm   | validationAndWriteMs        |      1.14 |      1.39 |   +0.25 |  +21.64% | 3: 1.1–1.32 → 3: 1.33–3.7                       | +0.07, +0.24, +2.55; +0.24           | Worse    |
| SDR sequence fresh  | fileMs                      |   6322.81 |   5746.45 | -576.36 |   -9.12% | 3: 6067.17–6512.58 → 3: 5515.37–5807            | -705.57, -551.81, -576.36; -576.36   | Better   |
| SDR sequence fresh  | sourcePreparationMs         |    814.17 |    838.46 |  +24.28 |   +2.98% | 3: 808.08–830.94 → 3: 813.99–950.17             | -0.18, +7.52, +142.09; +7.52         | Worse    |
| SDR sequence fresh  | renditionMs                 |   3483.72 |   3057.56 | -426.16 |  -12.23% | 3: 3455.22–3843.38 → 3: 2958.96–3287.62         | -555.75, -496.26, -426.16; -496.26   | Better   |
| SDR sequence fresh  | resizeMs                    |    931.65 |    797.36 | -134.29 |  -14.41% | 3: 852.9–1071.6 → 3: 783.84–805.2               | -147.81, -47.71, -274.23; -147.81    | Better   |
| SDR sequence fresh  | sdrEncodeMs                 |      8.89 |      8.86 |   -0.03 |   -0.35% | 3: 8.86–8.93 → 3: 8.77–8.87                     | -0.07, -0.02, -0.09; -0.07           | Better   |
| SDR sequence fresh  | validationAndWriteMs        |      1.13 |      1.14 |   +0.02 |   +1.65% | 3: 1.09–1.15 → 3: 1.14–1.15                     | -0.01, +0.04, +0.03; +0.03           | Worse    |

- focus: 6 observations, one SHA-256 `4f5195c1858f21061a9fd9e5a192effebba04e34bf0a4b05a97a7fcf04d2f863`.
- radius: 6 observations, one SHA-256 `47170d65063d40b9e162eccf105b42c61291da4247e2b723d475d6b19ac8e302`.
- sequence-export: 12 observations, one SHA-256 `4b531ecf9361dbfe91f9855213885bfe47b1d1edd5368648dcc1847c2a8b93b7`.

## Recommendation

Keep the PR open. Preserve the reference color path, earlier editable native results and ownership fixes. Do not waive the continuous image and curve counts, the 33 ms limits or the cold HDR export p95. The next performance decisions should address the time to the first correctly targeted view, time in the native mask and Detail jobs, and the first export’s compilation and encode costs. Treat the gain-map output discrepancy as a separate image-quality failure; do not make a plateau assertion pass by changing the photo. The experimental precision path stays disabled. No conclusion about an external display or another platform follows from this Mac.
