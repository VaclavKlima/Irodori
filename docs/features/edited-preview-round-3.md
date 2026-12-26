# Edited Photo feedback — PR #252, round 3

Next: [Round 4 — Mac RAW editing, native preparation, profile changes and recovery](edited-preview-round-4.md). The measurements below are the original round-three results.

**Hold the merge.** The Sony RAW reacts noticeably faster when you move Exposure or white balance. You can move directly from Depth focus to radius without waiting for full resolution. Repeated mask comparisons can be quick, but a new combination or a different edited RAW still takes perceptible time. This is not instant browsing or evidence of Lightroom parity.

[Before and after](#matched-gestures) · [Navigation and mask visibility](#selection-visibility-toggles-and-cold-opens) · [Native publication](#separating-native-publication-from-assertion-latency) · [Review checklist](#review-checklist) · [Benchmarks](#independent-benchmarks) · [Verification](#verification-notes) · [Reproduction](#reproduction-and-platform-status)

## What a photographer can expect on this M4 Pro

| Workload                                                               |          PR head | Measured build |          Change |
| ---------------------------------------------------------------------- | ---------------: | -------------: | --------------: |
| Sony RAW, global Exposure through a feathered range, matching images/s |             10.0 |           19.5 |          +95.0% |
| Same drag, input → visible p50 / p95                                   | 104.2 / 116.3 ms | 59.7 / 76.8 ms | −42.8% / −33.9% |
| Direction reversal, same RAW                                           |         111.3 ms |        76.2 ms |          −31.5% |
| White balance at 1:1, median input → visible                           |          61.9 ms |        34.3 ms |          −44.7% |
| Cold uncorrected GPU preview, independent benchmark                    |        2836.8 ms |      1886.8 ms |          −33.5% |
| Four masks with Texture, global Exposure final value                   |          25.0 ms |        25.4 ms |           +1.6% |
| Local Texture amount, last input → normal                              |        1575.3 ms |      1225.1 ms |          −22.2% |
| Local Exposure, 16 ordered masks, last input → normal                  |        1562.0 ms |      1258.7 ms |          −19.4% |
| 24 MP raster, three Texture layers, last input → normal                |        6178.8 ms |      6009.9 ms |           −2.7% |
| Depth focus, last input → normal                                       |        7383.5 ms |      6941.7 ms |           −6.0% |
| Depth radius, last input → normal                                      |        7332.3 ms |      7361.8 ms |           +0.4% |
| Unseen visibility combination, first edited Fit                        |         270.8 ms |       235.6 ms |          −13.0% |
| Already prepared GPU eye comparison                                    |          24.9 ms |        24.1 ms |           −3.2% |
| Saved blur, Detail, crop, eight masks, first correct view              |        1013.0 ms |       957.9 ms |           −5.4% |
| Same saved blur, native confirmed by test                              |        8471.9 ms |      7901.6 ms |           −6.7% |
| Saved blur, direct native publication (separate pairs)                 |        7877.1 ms |      7169.7 ms |           −9.0% |
| Without blur, direct native publication (separate pairs)               |       11783.1 ms |     11443.1 ms |           −2.9% |
| Six edited RAWs, first view on matched targets                         |         803.0 ms |       763.6 ms |           −4.9% |
| Six edited RAWs, warm return on matched targets                        |          60.3 ms |        63.7 ms |           +5.6% |
| Agent sequence, same resized SDR export from validated preparation     |        6974.7 ms |      5738.2 ms |          −17.7% |
| Full-size HDR export, fresh-worker median                              |        4235.8 ms |      3105.1 ms |          −26.7% |
| Full-size HDR export, fresh-worker p95                                 |        4756.6 ms |      4896.7 ms |           +2.9% |

The three alternating `g` pairs produced **57/57 passing cases per arm**, 126 drags per build and **120/120 matching settled witnesses**, plus separate Depth, cold-window and file comparisons below. Across this particular mix, 2,772 → 2,808 of 3,603 changed inputs had matching active feedback. This is not a universal speedup. Some inputs are deliberately coalesced. The proportion of drags satisfying both the 20/s and 100 ms goals was 111/126 → 113/126. The stricter 30/s and 33 ms pair rose from 82/126 to 89/126.

**Why hold:** The independent continuous HDR test delivered 7 matching images and histograms, short of 30. Fresh-process export missed its 4 s p95 limit. A real display-profile change could leave the photo blank for several seconds on **both** builds. Four functional checks, the adjustment benchmarks, the separate recovery experiments and Radeon verification remain unresolved. The cold GPU benchmark now beats legacy and passes both 15% cross-build gates. None of the other failures is waived by that result.

- **Reference RAW rendering is the clearest live win.** Case D produced 48 → 93 matching images out of 288 changes. Median completed frame cost fell from 90.75 to 47.70 ms. Worst gap fell from 114.3 to 74.5 ms, worst reversal from 116.5 to 90.6 ms. Three of six directions reached 20/s; the others ran at 18.8/s. No D drag met 30/s and p95 ≤33 ms. The final normal result still took 271 ms. No mip, policy, source resolution or benchmark denominator was changed.
- **Local work ends sooner but not every drag is faster.** All six C drags met the rate and gap gates, with no hidden or stale samples. One candidate drag had p95 above 33 ms. The 16-mask local Exposure median rate fell from 45.85 to 40.38/s; the median paired change was +0.22/s, so it is not a consistent gain or loss. That control transferred 228.5 → 93.7 MB of typed GL arguments at release; later-root Exposure transferred 228.5 → 19.2 MB. Smaller arguments are not proof of lower physical bus traffic.
- **Full-quality processing is still expensive.** The 24 MP case still sends about 864 MB at release. The 20,480-byte draft descriptor moves from active input to setup; total typed argument volume across those two intervals does not fall. The three-root job spends a median 2.20 s in ordered composition plus 1.09 s in the raster proof alone. The maximum Electron working-set sample for this case increased 3,806 → 3,978 MiB (+4.5%). The Depth radius median rate fell 47.2 → 44.8/s; final-value feedback took 46.4 → 49.4 ms. Its normal-quality change was small and mixed. The new ability to continue editing while the first result is outstanding is more important than a claim about finishing faster.
- **Not all held or blank intervals are solved.** The final runs reported 116 → 113 hidden samples and zero observed stale samples. C, D, the ordered cases, 24 MP and Depth were not the source of those hidden samples. The ordinary A/B handoff and point-only controls, especially first neutral activation, still need attention. There was no correct new preview inside the 100–300 ms cold pressure intervals. Each pressure lap measures real rapid selections, not ten completed native renders.
- **Navigation depends on display and cache state.** With six edited RAWs, first correct display was 807 → 766 ms, warm return 60 → 68 ms and restart 67 → 68 ms. These are the pooled main-series observations, **not all matched for HDR peak**; see [repeat controls](#repeat-browsing-and-cold-open-controls) for the matched values in the opening table. Warm return still recorded six blank samples at the median. On the SDR eight-mask recipe without saved blur the first picture came sooner but the median time until Playwright confirmed the native image rose 10.85 → 11.81 s in the main series. The separate saved-blur recipe reached this milestone sooner in all three pairs. See the [direct presenter comparison](#separating-native-publication-from-assertion-latency) before attributing these changes to the renderer. No cold result here meets the 500 ms aim.
- **Agents are not faster across the board.** The post-sequence normal wait changed 2845 → 3346 ms with a median paired change of −5 ms. Median application time per action rose 21.77 → 25.14 ms. No confirmed edit was dropped, and warm and fresh exports matched. A future optimization should target actual foreground scheduling and the costs of ordered preparation, not remove revision guards.

### How to read the timing tables

The observer uses trusted drags, rendered recipes, GPU completion and a subsequent visible animation-frame opportunity. This is not a physical scanout measurement. An already visible photo, label or repeated serial cannot earn a match. Histogram, clipping, delivery, input acceptance and normal readiness are separate milestones. Local controls, Depth and raster counters use the real renderer and worker handoff. The working-set peak is sampled at 100 ms and sums Electron processes: it can miss spikes, count shared pages twice and omit native and isolated Node allocations. It is not physical VRAM. Individual counter spans can overlap. No physical traffic, per-instruction occupancy, per-photo power or OS-cache flush is inferred.

## Scope and evidence

This is the third review of [PR #252](https://github.com/VaclavKlima/Irodori/pull/252), under [#46](https://github.com/VaclavKlima/Irodori/issues/46). The starting point is the open PR's [reviewed head](https://github.com/VaclavKlima/Irodori/commit/9a2b5b90d823417419c0cc437777cd02bbb3d952), **not** the starting point of [round two](edited-preview-round-2.md) or a global benchmark result. The [review](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6459241330) and its eight inline findings were checked before implementation. This is not the separate maximized 120 Hz investigation.

The [product performance policy](../performance-decisions.md#commercial-references-and-fair-measurements) distinguishes a responsive control from a long-running calculation. That is also the useful comparison with Lightroom here: can a photographer inspect the effect, reverse it and move to the next control while the editor is still calculating? There is no matched Lightroom timing. The bounded experiments prioritized the roughly 90 ms D frame and 6–7 s native waits from round two. A geometric shortcut that could not preserve the rendered recipe was not worth the risk.

The workload letters are separate from the inline review IDs. In the timing tables **A** is the unmasked bird JPEG, **B** the masked bird without Texture, **C** the four-mask Texture recipe and **D** Sony RAW with a feathered range. “Neutral” means the first activation. “Texture 16” means sixteen roots with one active Texture root, **not** sixteen expensive Texture passes. The large raster comparison uses one, two or three actual Texture layers.

### Where time goes

| Stage                 | What the editor actually does                                                                                                                                                                                                                                                                                                                                           | When it has to run again                                                                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Folder and import     | Portable edit history and referenced source; browse thumbnail, including an eligible embedded JPEG, stays separate. `preview-engine.ts` can open a file to inspect sensor metadata before a later full decode.                                                                                                                                                          | File replacement, stale metadata or changed source identity. Changing a slider is not a new import.                                                                                     |
| RAW intake            | The tracked Sony ZV-1 ARW on this Mac is handled by the bundled WASM LibRaw path. Unpack and extract the mosaic; use the verified camera matrix, black levels, normalization, as-shot gains and sensor highlight policy. Dawn runs AHD and the lens plan, reads oriented Float32 strips and works in scene-linear Rec.2020. Custom editable WB is not another AHD pass. | Original/processing, decoder, camera and calibration identities, lens settings, rotation or grid changes. Never a camera JPEG in the large preview. No claim for an unqualified camera. |
| Full uncropped source | Upstream enabled retouch, then the actual saved Depth map, corrections and blur on the full grid, including contributions outside the eventual crop. Point edits downstream cannot change this result.                                                                                                                                                                  | Use the post-Depth entry first. For a new blur use an existing matching pre-Depth parent if present; a miss stays fused. No blanket duplicate source on disk.                           |
| Detail and geometry   | Native noise reduction and sharpening operate on their admitted working grid. The ordinary path applies Detail before committed crop; a scale/grid variant has separate lineage. The display-only edited Fit projection is not a full-resolution Detail input.                                                                                                          | Detail settings, geometry and any upstream identity. A view change is not a crop.                                                                                                       |
| Ordered processing    | Global point/WB and local roots in processing order. A Texture root consumes its entering prefix; changes before it can affect the complete later suffix. Generated coverage, feather/range, grid and active operands are inputs. The prepared candidate and union are distinct from the original linear photo.                                                         | Exact prefix, coverage and parent identity are required. No bounding-box guess for inversion, range, global edits or Texture support.                                                   |
| Display and analysis  | Editor source upload and mips, tile cache, prepared overlay, status validation, offscreen and visible blit. The presenter publishes the completed serial. Histogram and clipping have their own input keys and lifetimes. Fit feedback may arrive before editing readiness; an already painted buffer may be held between them.                                         | Content, target, viewport or mode as appropriate. Display-only backing dimensions never change the definition of 1:1, and a draft is not an authoritative readback.                     |
| Export                | `export/process.ts` resolves the frozen source, with validated preview-cache, decoded or retained-retry preparation. A separate child owns rendition, resize, optional output sharpening, metadata, encoding, validation and write. The parent publishes the result.                                                                                                    | Revalidate job identity and original; never feed the display cache or draft to export. The current native HDR codec and isolated process boundary are unchanged.                        |

### Review checklist

| Item                                                                         | Implementation, checks and conclusion                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [M1](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5016595706) | `photo-feedback.helpers.ts` observes the resolved preview reply or the matching service-authenticated Depth surface. The normal receipt joins the request, URL, source, stack, revision, target, control, actual value and completed serial. No substitution from the last input. `hdr-navigation-snapshot` rejects a new ID with the penultimate value.                                                                                                                                                                                                                                                                                                                                                                                                            |
| [M2](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5016595721) | `masked-exposure.helpers.ts` samples connected visible surfaces across canvas changes, including ancestor opacity/display, the handoff, retained canvas, loader and placeholder. Negative control in `masked-navigation-native` hides the parent for two RAFs, replaces the surface and injects another source. Earlier A/B/D visibility is unavailable, not zero.                                                                                                                                                                                                                                                                                                                                                                                                  |
| [M3](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5016595735) | Measurements precede scoring. C requires ≥20 distinct matching updates/s and ≤100 ms maximum gap including both boundaries on **each** drag. Supported slow local, 24 MP and Depth cases require live and final feedback before normal. Zero matches have zero rate, no latency and full-duration silence. The HDR and preview gates remain independent.                                                                                                                                                                                                                                                                                                                                                                                                            |
| [A](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5016595627)  | `useDepthPhotoDraft.ts` keeps an authorized source anchor on the current GPU surface while the old native canvas retires. New control generations supersede old gestures. Escape can restore the preceding accepted controls while that native result is still blocked. Real delayed-reply test checks the next radius drag within 100 ms of save, stale completion and visibility.                                                                                                                                                                                                                                                                                                                                                                                 |
| [B](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5016595643)  | `depth-blur/service.ts` allows the pre-Depth source reader to follow a newer generation of the same visible draft. A native frame still requires the exact generation. Slot, abort, revision, view, grid and token checks remain. Changing corrected map content, geometry, processing or display retires the surface. Cold-gate test uses a single projection fetch, not a retry loop.                                                                                                                                                                                                                                                                                                                                                                             |
| [C](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5016595655)  | `presenter.ts` retains the newest draft callback until submission. The real atlas completion can replay a held or released value only for the same gesture, base view, live draft and context. `masked-texture-raster-webgl` delays PNG decode for one move, early release, reversal, cancellation, departure and decode error.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| [D](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5016595672)  | Separate mutable draft packet, share only an already verified immutable atlas. Rebind the confirmed source, values and coverage at every clipping strip. The interrupted zero / +1 EV / Escape test compares every pixel and digest against a fresh zero-EV result with the point mask outside the Texture union.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| [E](https://github.com/VaclavKlima/Irodori/pull/252#discussion_r5016595691)  | The optional band, descriptors and private atlas retire as a unit. The ownership ledger charges outstanding use through the GL fence and atlas drain; resize waits before allocating. Same 6000×4000 photo, 3840×2160 viewport, 28,176,000-byte atlas and 1,180 MiB available: the original refused at 1,190 MiB after activation. New check admits before and after cancellation but refuses if the confirmed path alone exceeds the budget.                                                                                                                                                                                                                                                                                                                       |
| R1                                                                           | `hdr-render-cache.ts` tracks newly written slots through the complete masked operation, including the SDR range variant. `finally` discards every unvalidated write on an early exit or error, not just unsubmitted slots. Untouched authorized hits survive. Node tests cover cancellation checkpoints, slot recycling and exceptions. `hdr-render-cache-gpu` runs real WGSL with injected nonfinite RGB and mismatched prepared alpha, cancels after submission and clears status before re-requesting the recipe.                                                                                                                                                                                                                                                |
| R2                                                                           | `full-previews.ts` pins an uncropped, pre-Detail, matching `workingSourceIdentity` only during derivation. `processing/hdr-processing.ts` has a distinct `rawDepthParent` route and verifies the parent, every strip and whole digest into an owned buffer before blur. No plain `workingAsset` shortcut. A private child goes through the cold path's same native writer, restoration and post-Depth cache. `depth-blur/gpu.ts` uses worker-local device identity for lazy map and blur programs. Standalone callers still own/close a device; in-place callers retain their contract. `raw-renderer.ts` no longer compiles unrelated AHD, display or lens pipelines for a bare borrower.                                                                          |
| R3                                                                           | `hdr-presenter.ts` defers unmasked creative compilation and reads both status flags with one mapping when both exist. `hdr-shader.ts` clamps mask and source coordinates at the same outer image boundary, not at each tile. The real odd 67×17 transparent full-coverage test found 1,335 mismatches before and zero after. `scripts/generate-aces.py` generates the compensated reference fast path described below. `hdr-gpu-timings.ts` adds optional job, texel, mip, last chunk, overlay, target, map, publication and skipped-frame diagnostics.                                                                                                                                                                                                             |
| R4                                                                           | `mask-store.ts` makes one synchronous validated snapshot per consumer. History and recipe checks on current metadata no longer instantiate pixel-bearing processing options. The speculative bridge is exact-only before I/O, hashing or LRU promotion. `usePreviewLookahead.ts` reserves RAM/GPU space through the fence; a cold adjacent miss does not start speculative RAW rendering. `useEditedView.ts` can transfer an already uploaded exact hit without eviction. `edited-view.ts` separates logical size and DPR from the bounded Fit backing, keys both, and excludes scaled surfaces from exact persistence/presentation. Real monitor, restart, pressure and both sides of the capacity boundary are exercised.                                         |
| R5                                                                           | `gpu/hdr-readback.ts` and `raw-renderer.ts` use two reusable padded strip slots, retire in order, and await outstanding mappings even on failure. `hdr-processing.ts` overlaps an immutable strip write with hashing, joining before reuse/close. `workerNativeWriteMs` now measures only the remaining wait. The serialized preview worker lends its own device to ordered point processing. `useWorkingPreview.ts` and `prepared-raster-overlay.ts` can reuse authenticated raster pixels and GL storage across an eligible local replacement. Only independently verified changed strips upload; cancellation discards the entire unpublished destination. A test changes just row 70, requires one write at row 64, then corrupts a supposedly unchanged strip. |
| R6                                                                           | `processing/decoders/libraw.ts` uses the just-read, exclusively owned exact span; pooled, offset and shared input gets a private copy. `editor-mcp-raw` runs a real local MCP client against a frozen photo, Depth changes, mask and WB/point changes, direction reversal, Undo/Redo, mid-job navigation, rejection of a stale revision, a manual edit and restart. It checks the accepted export revision and Depth and compares a cached and a forced-fresh resized SDR file byte for byte. Export diagnostics now separate OS spawn from child entry. No remote model/network latency is included.                                                                                                                                                               |

### What was tried and rejected

- **Reference color.** A direct `gamma → cusp` index would pick the wrong bracket for 322,445 of 1,083,249 samples across sRGB and Display P3 at 100 nits and Rec.2020 at 1,000. The checked interval and two predecessors with binary fallback got every sampled index right (`hdr-render-cache`), but the native Metal kernel was 76.72 vs 76.62 ms. Not shipped. Disabling the output transform in the isolated kernel cost about 0.47 ms: mask evaluation, bandwidth and lookup alone did not explain D. D changes global EV; the range input and all adjusted output can change. No partial tile or unproven coverage shortcut, reduced mip or display draft was substituted. Prior reversal and sample-407 failures still matter.
- **Compensation.** Nine warmed native dispatches of the same 88 tiles, 130×130 including halos, synthetic signed RGB, local gradient and reference output: 76.67 ms (76.44–77.45) vs 35.63 (35.39–36.12). The selected path observes the binary32 magnitude bits, returns already representable normal values and signed zero, and retains the original `frexp`/`ldexp` for subnormals. It preserves the residual terms, operations and precision. No mismatching channels in the three target sweeps. Simpler 13–17 ms barriers changed millions of samples; a 14.01 ms unpack variant even exceeded the error bound on four HDR components. Rejected. The independent Float64 CTL check initially bound 176 bytes to a 192-byte uniform on both builds; after aligning the test buffer and parameter count, the real GPU check passed (maximum normalized error 0.906, limit 1). The separate experimental macOS f32 check still produced red 0 vs ~0.2795 at sRGB sample 407 on both builds. It is not the selected Mac policy.
- **Transfers.** A first synthetic test requested a 322,900,992-byte Dawn upload through a default 256 MiB device. That invalid run was discarded. With the actual renderer's negotiated device, 5496×3672 RGBA32F, 88,064-byte padded row pitch, 58 strips and five samples: sequential readback 38.01 ms (34.10–38.71), ring 9.94 (9.52–10.62), 11,272,192 bytes of staging. Same logical SHA-256 `8dc44b5c32788ed26f7c89da21235d27bf6accac90ee2ff4720233ccbf3a07b6`. This cannot accelerate an earlier pre-readback Fit directly. Three-upload groups 41.68 ms (39.18–43.44) vs credits 41.50 (38.20–44.85) overlapped; kept grouped backpressure and final drain. The 21,484,544-byte exact-span Sony read avoided one copy measured at 1.37 ms (0.47–2.11, 11 samples). This does not remove a separate metadata open or LibRaw's own WASM ingest.
- **Cold alternative.** With only point/gradient edits or only saved blur, an experimental Fit at the first missing stage was compared to suppressing the hint on the same recipe. These are development trials, not final timings. In order (`trial-parent-retry2/3`, `trial-overlay`, `trial-aces`), point-only first/native/no-hint native ms were 1126/3344/1076, 531/1265/1047 and 485/4394/1125. Blur-only, always post-Depth: 769/1429/1237, 761/1413/1224 and 713/1348/1132. Startup compilation was not controlled across variants. The earlier picture could cost hundreds of ms or more at native quality. Rejected both expansions; the final point-only and blur-only controls still qualify as native, not early Fit. The 500 ms first-correct-view target remains an aim, not a passed gate.
- **Replacement under pressure.** Reuse without retaining the GL owner still sent 864,000,000 typed bytes on the 24 MP release. Indiscriminate retention lost C's final-value handoff and caused an Automatic budget refusal on the 24 MP Texture worker. Neither that policy nor an alternate observer for a held canvas was retained. The final path keeps the established handoff for global changes and requires space for both the current surface and a new native job. It declines retention without spare room; it does not raise an allocation cap or lower resolution. The existing bounded ordered prefix and reconstructed field still invalidate on changed entering dependencies; generated or range inputs are not treated as cheaply interchangeable. Large files can still require complete readback, verification and replacement.
- **Isolated fixes.** The first split packet waited on a deliberately stalled clipping fence; sharing the already authorized atlas fixed that without sharing mutable values. A first input still made one GL allocation; priming the admitted packet before input restored C's zero-upload requirement. The first lazy RAW pipeline trial missed an unused corrected display bind group, failing six cases before drawing. The corrected group is built only for a display run; all six passed their isolated reruns. A constant infinity was rejected by WGSL at compile time in the first fault injector; injecting at runtime now verifies the real status word. The original and candidate both explicitly refused simultaneous full-resolution Texture export with this RAW still active under Automatic. The matched export test navigates away to retire the editor surface first, without changing budgets. That pass is **not** evidence that the larger concurrent workload fits.
- **Rejected handoff, even with correct final pixels.** The `base-f1`/`trial-f1` through `base-f3`/`trial-f3` series at `0906675` had 19/19 baseline and 18/19 candidate cases each. All 120 settled witnesses matched. Nevertheless, eight of 24 ordered local drags had no witnessed final-value preview before normal quality (3, 3 and 2). The case failed again in all three isolated retries. The catalog could acknowledge the revision before the last draw's fence. The final change in `PhotoPreview.tsx` keeps that receipt on the retained canvas only for the matching successor. `retained-final` and `trial-retain2` passed. The same change set also corrected a detached-viewport observer in the pressure lap and preserved the original stack timing record when the editing request reopens an already prepared entry. No timing from this superseded series is used in the final matched tables.

### Consecutive Depth and three new saves

The original cold-source request could fail as stale, and the held-native experiment recorded 151 blank observations and no radius response. In the registered candidate run (`final-nav`), the next radius gesture began 11.3 ms after acknowledgment, before the held focus reply. Both delayed cases produced two observed updates, one projection request and no blank observations. The cold setup check waits for normal readiness after releasing the intentionally blocked projection; its 7.25 s wait is **not** a consecutive-gesture latency. The held test also checks Escape and only the latest returned frame. Ordinary drag timings below are independent.

`base-eye` and `final-nav` ran the three previously unseen saves against the same source. The original implementation had no parent-hit timing field, so the control is a full sensor preparation. The candidate performed zero additional sensor preparations on each verified hit. All three native SHA-256 digests, 57 individual strips per image and render IDs matched forced-fresh rendering; the working digests also matched across builds. The pre-Depth hash remained `b73b85dbb484be2af6e2171544085544992fd111f0f7269c90ba1a28640a2382`. These are **source** timings, not the longer eight-mask native presentation times.

| Far / background | Before warm request ms | After warm request ms |   Δ ms |    Δ % | Forced fresh before → after ms | Read + proof ms | Blur ms | New map/blur programs | Child SHA-256 prefix |
| ---------------- | ---------------------: | --------------------: | -----: | -----: | ------------------------------ | --------------: | ------: | --------------------: | -------------------- |
| 37 / 19          |                  937.6 |                 674.2 | -263.4 | -28.1% | 884.9 → 604.0                  |           237.8 |     196 |                     2 | `b7d67288bf99`       |
| 37 / 32          |                  882.8 |                 684.9 | -197.9 | -22.4% | 703.1 → 611.4                  |           240.1 |     206 |                     0 | `c5277a79602c`       |
| 28 / 21          |                  663.2 |                 607.5 |  -55.7 |  -8.4% | 887.0 → 592.5                  |           224.8 |     164 |                     0 | `fcd1f99730dc`       |

Interpretation: warm median 882.8 → 674.2 ms (−208.6 ms, −23.6%; median of per-recipe changes −197.9 ms). Sampled peak 920.0 → 942.1 MiB. No new standalone Depth renderer in this sequence. **On this Mac the optimized forced-fresh route actually beat the parent by 15–74 ms** in this small isolated run. The two hashes on the input alone cost about as much as unpack, extraction and GPU preparation. The path avoids repeating upstream work, including any retouch, but the before/after improvement cannot be credited to that hit alone. The shared child writer, device and transfer changes also benefit a miss. No extra permanent full-frame cache was added to chase this gap. On the candidate, hashing the child cost about 103 ms each for strip and full proofs. The nominal write counter excludes the overlapping hashing interval. The eight-mask case additionally compares inode, modification time and digest of an existing post-Depth parent during a downstream change.

### Transfer and cache checks

The local-control counters wrap WebGL `texImage2D`, `texSubImage2D` and `readPixels`. The first column includes allocation calls; typed and bitmap writes count recognized arguments, not necessarily different DMA operations. Each cell below is the median of three matched gestures at release. The common harness counted no JSON serialization containing an encoded PNG during any of 96 active local/raster intervals per arm, but still detected a structured clone containing encoded material in 12 per arm. These counts do not measure main-process CPU time.

| Control                     | All GL upload calls before → after | Typed writes | Bitmap writes | GL reads |
| --------------------------- | ---------------------------------: | -----------: | ------------: | -------: |
| 16 ordered, local Exposure  |                           108 → 42 |      89 → 42 |         7 → 0 |    1 → 1 |
| Later Exposure              |                           115 → 11 |      89 → 11 |        14 → 0 |    1 → 1 |
| Texture amount              |                           114 → 41 |      88 → 41 |        14 → 0 |    1 → 1 |
| 24 MP, three Texture layers |                          140 → 141 |    127 → 128 |         0 → 0 |    1 → 1 |

The 24 MP prefix alone would need 480,000,000 bytes for the candidate and union, exceeding the 384 MiB checkpoint cap. Its half-resolution field alone takes 48,000,000 bytes, over the 32 MiB field cap. The large case therefore cannot be assumed to have the field hits seen on the smaller image. In the exact-only disk regression, the provisional body is deliberately unavailable for the speculative lookup, then restored for a verified foreground read. An extra exact entry forces eviction and proves the speculative miss did not promote the provisional entry.

In the separate registered `base-nav` and `final-nav` checks, the first Texture eye edit fenced in 236.3 → 197.2 ms and reached native publication in 2076.4 → 1767.1 ms. The no-hint controls took 1916.7 → 1675.1 ms. One observation per build, not a population estimate. All 30 eye actions per arm in the repeated physical-monitor workload had zero hidden samples. The separate Depth Photo draft versus native crop comparison returned a mean absolute error of 2.5733 codes on each build (limit 8).

### Isolated counters and interpretation

The SQLite probe used the actual `PhotoLibrary` and `MaskContentStore` methods with cached metadata and 512×384 generated PNGs. One warm-up, seven observations per size. Each distinct PNG occupied 197,120 bytes; package sizes below are JSON byte counts, not a measurement of Electron IPC traffic. A new snapshot rechecks hashes and PNG CRCs; a corrupted base must still fail. These wall times include synchronous work on the calling thread, not a trace of event-loop stalls.

| Bases | `getEdits` SELECTs before → after | PNG bytes before → after | Reply bytes | `getEdits` median ms before → after | `getEditHistory` SELECTs |
| ----: | --------------------------------- | ------------------------ | ----------: | ----------------------------------- | ------------------------ |
|     0 | 0 → 0                             | 0 → 0                    |       1,614 | 0.04 → 0.01                         | 0 → 0                    |
|     1 | 4 → 1                             | 788,480 → 197,120        |     265,013 | 7.22 → 1.76                         | 2 → 0                    |
|     4 | 16 → 4                            | 3,153,920 → 788,480      |   1,055,216 | 29.24 → 7.10                        | 8 → 0                    |
|     8 | 32 → 8                            | 6,307,840 → 1,576,960    |   2,108,820 | 58.09 → 14.68                       | 16 → 0                   |

Diagnostic builds used `VITE_IRODORI_HDR_GPU_TIMINGS=1 npm run build` **separately**. `before-stamps` and `after-stamps` are two D drags each. Timestamp queries produced 11 and 18 records; 9 and 16 reported publication. No incomplete records among those collected. The candidate's cumulative busy/readback drop counter reached 17. These are not observations for every input. Median tile GPU time was 82.25 → 38.01 ms, offscreen 22.61 → 10.62, blit 0.13 → 0.07. Candidate median last tile chunk was 10.26 ms, status submit-to-map 11.30 ms (16 samples); no prepared pass in D. These stages can overlap. Do not sum GPU timestamps, host waits, `processingMs`, correction or Fit callbacks. Histogram submit/map are host boundaries rather than additional GPU timers. Diagnostic completed-frame medians were 90.85 and 47.60 ms; compare with ordinary D totals, not with input-to-RAF time. No Metal debugger capture or register-occupancy claim.

The instrumented renderer hashes were `cebfa7b98abc9c8c38d174639cff5cf28ddebaa0c7ab5b1d72e1e7532b3c867a` and `598b7e0294fba183bab7882d75b3f2b525420ae6eab90fab699a1a0899c88dce`. The latter precedes the final local raster receipt and pressure-observer repair, which does not change D's WebGPU render path. Ordinary D medians were 90.75 and 47.70 ms. The apparent +0.10 / −0.10 ms differences are smaller than the run spread, not a proof of zero observer cost. A full measured D draw used 88 tiles, 1,487,200 texels at source mip 2. Host intermediate fence time fell from 62.7 to 31.0 ms; the unassigned host residual fell from 24.25 to 11.5 ms. Status mapping includes time waiting for the last submitted work. It is not an extra 11 ms of shader computation.

### Run-level checks

Times in ms. A pair is a baseline run followed by the candidate, not two simultaneous windows. Counts exclude separate diagnostic and isolated retries.

| Run      | Cases passed / run | Duration s | Drags | Matches / inputs | ≥20/s and gap ≤100 ms | ≥30/s and p95 ≤33 ms | Hidden / stale samples |
| -------- | ------------------ | ---------- | ----- | ---------------- | --------------------- | -------------------- | ---------------------- |
| base-g1  | 19 / 19            | 432.6      | 42    | 905 / 1201       | 36                    | 29                   | 39 / 0                 |
| trial-g1 | 19 / 19            | 404        | 42    | 917 / 1201       | 38                    | 31                   | 38 / 0                 |
| base-g2  | 19 / 19            | 428.2      | 42    | 929 / 1201       | 37                    | 27                   | 39 / 0                 |
| trial-g2 | 19 / 19            | 405.6      | 42    | 950 / 1201       | 37                    | 29                   | 37 / 0                 |
| base-g3  | 19 / 19            | 422.3      | 42    | 938 / 1201       | 38                    | 26                   | 38 / 0                 |
| trial-g3 | 19 / 19            | 405.7      | 42    | 941 / 1201       | 38                    | 29                   | 38 / 0                 |

### Cold Fit versus suppressing the viewport hint

Milliseconds, one selection per row. The no-hint control exercises the same recipe and retains actual saved blur. The right column is an **in-build** difference, not a change from the PR head. In the first two recipes the original Fit-side measurement includes locator assertion latency, whereas the no-hint clock ends after a RAF. A negative difference means an earlier observation, not necessarily an earlier render. See [the common-clock comparison](#separating-native-publication-from-assertion-latency).

| Run      | Recipe         | First correct |  Native | Native without Fit | Native with minus without Fit |
| -------- | -------------- | ------------: | ------: | -----------------: | ----------------------------: |
| base-g1  | cold-fit       |         852.2 | 11854.4 |            11161.8 |                         692.6 |
| trial-g1 | cold-fit       |         818.2 | 11300.9 |            10895.1 |                         405.8 |
| base-g2  | cold-fit       |           839 | 10851.9 |            11148.9 |                          -297 |
| trial-g2 | cold-fit       |         803.5 | 11808.3 |            11088.7 |                         719.6 |
| base-g3  | cold-fit       |         836.7 | 10838.6 |            10843.8 |                          -5.2 |
| trial-g3 | cold-fit       |           804 |   11819 |            11060.4 |                         758.6 |
| base-g1  | cold-fit-depth |          1013 |  8471.9 |             7574.9 |                           897 |
| trial-g1 | cold-fit-depth |         957.9 |    7905 |             7395.6 |                         509.4 |
| base-g2  | cold-fit-depth |          1034 |  8025.8 |             7215.2 |                         810.6 |
| trial-g2 | cold-fit-depth |         972.5 |  7901.6 |             7451.1 |                         450.5 |
| base-g3  | cold-fit-depth |          1013 |  8486.9 |             7349.8 |                        1137.1 |
| trial-g3 | cold-fit-depth |         943.5 |  7880.8 |             7566.3 |                         314.5 |
| base-g1  | partial-parent |         713.8 |    6949 |             7180.7 |                        -231.7 |
| trial-g1 | partial-parent |         670.6 |  7372.1 |             7427.2 |                         -55.1 |
| base-g2  | partial-parent |         712.2 |  7790.7 |             7492.9 |                         297.8 |
| trial-g2 | partial-parent |         674.8 |  7074.6 |             7152.6 |                           -78 |
| base-g3  | partial-parent |         697.4 |  7437.9 |             7439.6 |                          -1.7 |
| trial-g3 | partial-parent |         677.1 |  7152.9 |             7259.3 |                        -106.4 |
| base-g1  | point-only     |        1138.2 |  1138.2 |             1090.3 |                          47.9 |
| trial-g1 | point-only     |         980.2 |   980.2 |              944.9 |                          35.3 |
| base-g2  | point-only     |        1158.7 |  1158.7 |             1108.2 |                          50.5 |
| trial-g2 | point-only     |         971.9 |   971.9 |              935.3 |                          36.6 |
| base-g3  | point-only     |        1128.3 |  1128.3 |             1047.2 |                          81.1 |
| trial-g3 | point-only     |         979.8 |   979.8 |             1157.5 |                        -177.7 |
| base-g1  | blur-only      |        1300.8 |  1300.8 |             1293.7 |                           7.1 |
| trial-g1 | blur-only      |        1127.2 |  1127.2 |             1138.8 |                         -11.6 |
| base-g2  | blur-only      |        1301.5 |  1301.5 |             1319.6 |                         -18.1 |
| trial-g2 | blur-only      |        1126.6 |  1126.6 |             1117.2 |                           9.4 |
| base-g3  | blur-only      |        1252.8 |  1252.8 |               1273 |                         -20.2 |
| trial-g3 | blur-only      |        1135.7 |  1135.7 |             1131.9 |                           3.8 |

### Separate integrity witnesses

- focus: 3/3 paired normal source hashes and observed recipe values matched. SHA-256 `4f5195c1858f21061a9fd9e5a192effebba04e34bf0a4b05a97a7fcf04d2f863`. This compares the linear working source and control, not a hash of the fast draft. Each run also requires its own prepared stack and canvas serial; authored IDs vary across temporary catalogs.
- radius: 3/3 paired normal source hashes and observed recipe values matched. SHA-256 `47170d65063d40b9e162eccf105b42c61291da4247e2b723d475d6b19ac8e302`. This compares the linear working source and control, not a hash of the fast draft. Each run also requires its own prepared stack and canvas serial; authored IDs vary across temporary catalogs.
- point-only: 3/3 matched viewport crop digests across builds, in addition to the within-build native/no-hint checks.
- blur-only: 3/3 matched viewport crop digests across builds, in addition to the within-build native/no-hint checks.
- Agent sequence: 12 resized SDR exports, 1 distinct file hash(es). SHA-256 `4b531ecf9361dbfe91f9855213885bfe47b1d1edd5368648dcc1847c2a8b93b7`. preview-cache: 6; decoded: 6.

### Matched gestures

Each A–D pair contributes two directions; the other controls have one drag per pair. Before and after are medians over all observations except where marked total, p95 or maximum. For image p50 and p95, each observation is already a per-drag percentile. Δ is after minus before, calculated before rounding. The last numeric column gives the change in each pair and then its median; that median need not equal Δ. Percentages use the before value. Direction is descriptive, not a significance test. Threshold misses are listed separately.

| Workload and cache    | Metric and unit         |  Before |   After |       Δ |     Δ % | N and min–max before → after            | Δ by pair; median                  | Verdict  |
| --------------------- | ----------------------- | ------: | ------: | ------: | ------: | --------------------------------------- | ---------------------------------- | -------- |
| A                     | Updates/s               |   58.95 |      59 |   +0.05 |  +0.08% | 6: 49.3–59.1 → 6: 47.4–59.1             | -0.9, -2.5, 0; -0.9                | Improved |
| A                     | Image p50 ms            |    18.9 |    18.9 |       0 |      0% | 6: 18.6–19.2 → 6: 8.9–19.2              | -1.5, -5.1, +0.3; -1.5             | Flat     |
| A                     | Image p95 ms            |    19.8 |   19.55 |   -0.25 |  -1.26% | 6: 19.3–20.8 → 6: 19.1–21.2             | -0.15, -0.3, -0.15; -0.15          | Improved |
| A                     | Longest silence ms      |    29.2 |      28 |    -1.2 |  -4.11% | 6: 28–42.3 → 6: 27.3–45.5               | +0.8, -0.9, -0.7; -0.7             | Improved |
| A                     | Reversal ms             |    19.3 |    14.6 |    -4.7 | -24.35% | 6: 16.6–19.7 → 6: 8.5–19.2              | -4.3, -5.4, -4.65; -4.65           | Improved |
| A                     | Final value ms          |   17.35 |   15.85 |    -1.5 |  -8.65% | 6: 16.8–18.3 → 6: 15.3–17.4             | -1.4, -1.8, -0.65; -1.4            | Improved |
| A                     | Release to normal ms    |   136.4 |  125.05 |  -11.35 |  -8.32% | 6: 128.3–136.7 → 6: 120.3–136.7         | +3.55, -11.55, -11.75; -11.55      | Improved |
| A                     | Last input to normal ms |   140.9 |  129.55 |  -11.35 |  -8.06% | 6: 133.6–142.1 → 6: 125.1–141.9         | +3.6, -11.8, -12.05; -11.8         | Improved |
| A                     | Working sets MiB, max   | 1255.06 | 1235.45 |  -19.61 |  -1.56% | 6: 1130.58–1255.06 → 6: 1140.03–1235.45 | -18.81, -37.47, -29.91; -29.91     | Improved |
| B                     | Updates/s               |    50.9 |    49.6 |    -1.3 |  -2.55% | 6: 45.2–56.5 → 6: 39.1–56.4             | -8.85, +0.05, +2.95; +0.05         | Worse    |
| B                     | Image p50 ms            |    18.9 |   19.15 |   +0.25 |  +1.32% | 6: 18.9–19.1 → 6: 18.9–19.3             | +0.05, +0.3, +0.2; +0.2            | Worse    |
| B                     | Image p95 ms            |   20.35 |   24.35 |      +4 | +19.66% | 6: 19.8–20.8 → 6: 19.7–28.3             | +7.85, +3.9, -0.1; +3.9            | Worse    |
| B                     | Longest silence ms      |   56.85 |    56.3 |   -0.55 |  -0.97% | 6: 33.5–74.4 → 6: 44.3–79.8             | +6.2, +3.25, +11.1; +6.2           | Improved |
| B                     | Reversal ms             |    19.3 |   19.95 |   +0.65 |  +3.37% | 6: 18.8–59.1 → 6: 19.1–40.4             | +12.75, -19.8, +0.9; +0.9          | Worse    |
| B                     | Final value ms          |   19.05 |   19.35 |    +0.3 |  +1.57% | 6: 17.8–25 → 6: 17.5–25.5               | -2.85, +6.9, -3.45; -2.85          | Worse    |
| B                     | Release to normal ms    |  242.55 |   227.3 |  -15.25 |  -6.29% | 6: 227.1–243.3 → 6: 203.3–244.9         | -22.55, -24.05, +0.4; -22.55       | Improved |
| B                     | Last input to normal ms |  249.25 |     234 |  -15.25 |  -6.12% | 6: 233.5–250.1 → 6: 208.6–252.1         | -22.35, -24.9, +0.95; -22.35       | Improved |
| B                     | Working sets MiB, max   | 1355.75 | 1388.17 |  +32.42 |  +2.39% | 6: 1269.45–1355.75 → 6: 1334.11–1388.17 | +30.23, +57.77, -18.86; +30.23     | Worse    |
| C                     | Updates/s               |    54.8 |    55.8 |      +1 |  +1.82% | 6: 47.5–57.8 → 6: 45.1–56.7             | +0.75, -0.2, -3.05; -0.2           | Improved |
| C                     | Image p50 ms            |   24.45 |    23.8 |   -0.65 |  -2.66% | 6: 22.6–24.9 → 6: 22.5–24.4             | -0.45, -0.4, -0.75; -0.45          | Improved |
| C                     | Image p95 ms            |   25.35 |    26.1 |   +0.75 |  +2.96% | 6: 25.2–36.8 → 6: 25.1–35.6             | -1.95, +0.05, +1.05; +0.05         | Worse    |
| C                     | Longest silence ms      |   41.85 |    44.3 |   +2.45 |  +5.85% | 6: 31.5–56 → 6: 41.2–46.7               | +0.85, +7.2, +1.4; +1.4            | Worse    |
| C                     | Reversal ms             |    24.7 |   23.95 |   -0.75 |  -3.04% | 6: 16.5–34.8 → 6: 19.6–30               | -0.85, -0.1, -1.4; -0.85           | Improved |
| C                     | Final value ms          |      25 |    25.4 |    +0.4 |   +1.6% | 6: 22.2–27.2 → 6: 24–26.6               | +1.85, -0.2, -0.2; -0.2            | Worse    |
| C                     | Release to normal ms    | 1636.95 |  1578.7 |  -58.25 |  -3.56% | 6: 1599.1–1681.6 → 6: 1558.9–1617.2     | -85.75, -83.95, +5; -83.95         | Improved |
| C                     | Last input to normal ms |  1641.6 |  1583.2 |   -58.4 |  -3.56% | 6: 1603.6–1686.6 → 6: 1563.3–1621.7     | -86.1, -84.05, +5.25; -84.05       | Improved |
| C                     | Working sets MiB, max   | 2102.19 | 2067.33 |  -34.86 |  -1.66% | 6: 1824.7–2102.19 → 6: 1985.52–2067.33  | +63, -34.86, -52.78; -34.86        | Improved |
| D                     | Updates/s               |      10 |    19.5 |    +9.5 |    +95% | 6: 10–10.1 → 6: 18.8–20.2               | +9.5, +9.5, +9.45; +9.5            | Improved |
| D                     | Image p50 ms            |   104.2 |   59.65 |  -44.55 | -42.75% | 6: 103.6–106.1 → 6: 59.1–60.9           | -44.95, -44.4, -44.55; -44.55      | Improved |
| D                     | Image p95 ms            |  116.25 |    76.8 |  -39.45 | -33.94% | 6: 111.8–117.5 → 6: 70.3–78             | -39.45, -39.35, -38.75; -39.35     | Improved |
| D                     | Longest silence ms      |     110 |    63.9 |   -46.1 | -41.91% | 6: 103.5–114.3 → 6: 59.3–74.5           | -46.15, -48.5, -39.75; -46.15      | Improved |
| D                     | Reversal ms             |   111.3 |    76.2 |   -35.1 | -31.54% | 6: 105.3–116.5 → 6: 72.8–90.6           | -27.75, -36.6, -31; -31            | Improved |
| D                     | Final value ms          |  310.85 |     271 |  -39.85 | -12.82% | 6: 302.3–327 → 6: 261.8–293             | -38.55, -44.05, -35.8; -38.55      | Improved |
| D                     | Release to normal ms    |  305.25 |  265.15 |   -40.1 | -13.14% | 6: 297–321.3 → 6: 255.6–288.2           | -38.65, -43.8, -36.05; -38.65      | Improved |
| D                     | Last input to normal ms |  310.85 |     271 |  -39.85 | -12.82% | 6: 302.4–327 → 6: 261.9–293             | -38.5, -44, -35.8; -38.5           | Improved |
| D                     | Working sets MiB, max   | 1273.33 | 1294.38 |  +21.05 |  +1.65% | 6: 813.48–1273.33 → 6: 1246.8–1294.38   | +59.53, +352.77, +21.05; +59.53    | Worse    |
| Active 1 Exposure     | Updates/s               |   50.75 |   47.71 |   -3.03 |  -5.98% | 3: 50.65–50.88 → 3: 43.07–49.89         | -0.99, -7.68, -2.93; -2.93         | Worse    |
| Active 1 Saturation   | Updates/s               |   52.83 |    53.2 |   +0.37 |  +0.71% | 3: 52.63–55.22 → 3: 50.08–55.68         | +3.05, +0.37, -5.15; +0.37         | Improved |
| Active 4 Exposure     | Updates/s               |   55.64 |    55.7 |   +0.06 |   +0.1% | 3: 50.43–57.79 → 3: 48.1–55.74          | +0.06, +5.31, -9.69; +0.06         | Improved |
| Active 4 Saturation   | Updates/s               |   52.71 |   55.39 |   +2.68 |  +5.08% | 3: 50.31–52.75 → 3: 50.84–55.6          | +0.52, +2.68, +2.85; +2.68         | Improved |
| Active 8 Exposure     | Updates/s               |   50.44 |   55.06 |   +4.61 |  +9.15% | 3: 42.45–55.25 → 3: 52.99–55.51         | +2.55, +12.61, +0.26; +2.55        | Improved |
| Active 8 Saturation   | Updates/s               |   52.78 |   47.55 |   -5.23 |  -9.91% | 3: 47.83–53.14 → 3: 47.5–52.76          | -0.37, -5.28, -0.29; -0.37         | Worse    |
| Active 16 Exposure    | Updates/s               |   37.89 |   37.62 |   -0.27 |   -0.7% | 3: 37.75–38.47 → 3: 37.5–37.97          | -0.85, -0.25, +0.08; -0.25         | Worse    |
| Active 16 Saturation  | Updates/s               |   37.45 |   35.33 |   -2.13 |  -5.68% | 3: 35.73–37.5 → 3: 35.22–38.32          | +0.87, -2.17, -0.51; -0.51         | Worse    |
| Neutral 1 Exposure    | Updates/s               |   42.94 |   43.08 |   +0.14 |  +0.33% | 3: 42.62–45.26 → 3: 42.84–45.21         | -0.1, +0.46, -0.05; -0.05          | Improved |
| Neutral 1 Saturation  | Updates/s               |   55.46 |   55.21 |   -0.25 |  -0.45% | 3: 55.21–58.05 → 3: 53.93–55.6          | +0.14, 0, -4.12; 0                 | Worse    |
| Neutral 4 Exposure    | Updates/s               |   40.33 |   35.43 |   -4.91 | -12.17% | 3: 40.26–40.72 → 3: 35.18–40.52         | -5.55, +0.25, -4.91; -4.91         | Worse    |
| Neutral 4 Saturation  | Updates/s               |   52.79 |   47.92 |   -4.87 |  -9.23% | 3: 47.67–52.99 → 3: 42.59–50.14         | +0.25, -10.21, -2.85; -2.85        | Worse    |
| Neutral 8 Exposure    | Updates/s               |    40.4 |   42.56 |   +2.16 |  +5.35% | 3: 40.31–47.49 → 3: 37.63–45.7          | +5.29, +2.25, -9.86; +2.25         | Improved |
| Neutral 8 Saturation  | Updates/s               |   47.58 |   50.92 |   +3.33 |  +7.01% | 3: 45.86–50.51 → 3: 50.51–55.57         | +9.71, +0.41, +2.92; +2.92         | Improved |
| Neutral 16 Exposure   | Updates/s               |    32.7 |    30.4 |    -2.3 |  -7.04% | 3: 30.67–32.78 → 3: 30.32–32.81         | -0.36, -2.38, +0.11; -0.36         | Worse    |
| Neutral 16 Exposure   | Image p50 ms            |    27.3 |    25.6 |    -1.7 |  -6.23% | 3: 25.3–28.4 → 3: 25.5–25.7             | -2.7, +0.2, -1.7; -1.7             | Improved |
| Neutral 16 Exposure   | Image p95 ms            |    37.1 |    37.8 |    +0.7 |  +1.89% | 3: 36.9–45.3 → 3: 37.5–38.4             | -6.9, +0.6, +0.7; +0.6             | Worse    |
| Neutral 16 Exposure   | Longest silence ms      |   107.3 |   112.3 |      +5 |  +4.66% | 3: 96.7–111.3 → 3: 100.3–113.1          | +5.8, +1, +3.6; +3.6               | Worse    |
| Neutral 16 Exposure   | Reversal ms             |    36.3 |    26.8 |    -9.5 | -26.17% | 3: 33.2–36.5 → 3: 25.1–41.5             | -8.1, -9.7, +5.2; -8.1             | Improved |
| Neutral 16 Exposure   | Final value ms          |   150.9 |   140.8 |   -10.1 |  -6.69% | 3: 142.1–151.7 → 3: 137.1–151.4         | -0.3, -13.8, -1.3; -1.3            | Improved |
| Neutral 16 Exposure   | Release to normal ms    |   253.4 |   236.2 |   -17.2 |  -6.79% | 3: 245.6–261.5 → 3: 229.2–237.4         | -32.3, -17.2, -8.2; -17.2          | Improved |
| Neutral 16 Exposure   | Last input to normal ms |   258.4 |   241.3 |   -17.1 |  -6.62% | 3: 250–266.8 → 3: 234.3–242.2           | -32.5, -17.1, -7.8; -17.1          | Improved |
| Neutral 16 Exposure   | Working sets MiB, max   | 1640.42 | 1676.05 |  +35.63 |  +2.17% | 3: 1454.98–1640.42 → 3: 1646.94–1676.05 | +202.16, +6.52, +120.17; +120.17   | Worse    |
| Neutral 16 Saturation | Updates/s               |   35.31 |   38.09 |   +2.78 |  +7.88% | 3: 35.28–35.51 → 3: 32.66–40.46         | +4.94, +2.78, -2.63; +2.78         | Improved |
| Texture 1 Exposure    | Updates/s               |   53.64 |   55.92 |   +2.28 |  +4.26% | 3: 52.72–55.97 → 3: 52.66–56.07         | -0.04, +3.34, -0.98; -0.04         | Improved |
| Texture 1 Saturation  | Updates/s               |   51.43 |   52.82 |   +1.39 |   +2.7% | 3: 50.19–55.3 → 3: 50.24–55.61          | +1.39, +0.31, +0.05; +0.31         | Improved |
| Texture 4 Exposure    | Updates/s               |   55.36 |   55.56 |    +0.2 |  +0.35% | 3: 48.28–57.69 → 3: 47.7–55.95          | +0.2, +7.67, -9.98; +0.2           | Improved |
| Texture 4 Saturation  | Updates/s               |   52.79 |   53.33 |   +0.54 |  +1.02% | 3: 52.61–53.44 → 3: 53.18–55.53         | +0.39, +2.09, +0.72; +0.72         | Improved |
| Texture 8 Exposure    | Updates/s               |   53.44 |   53.08 |   -0.35 |  -0.66% | 3: 53.16–58.14 → 3: 52.79–53.16         | -0.27, -0.37, -5.06; -0.37         | Worse    |
| Texture 8 Saturation  | Updates/s               |   50.72 |    53.3 |   +2.58 |  +5.08% | 3: 44.98–53.56 → 3: 50.31–55.78         | +5.34, +2.58, +2.22; +2.58         | Improved |
| Texture 16 Exposure   | Updates/s               |   45.85 |   40.38 |   -5.46 | -11.92% | 3: 40.16–47.86 → 3: 38.2–47.93          | +0.22, -9.66, +2.08; +0.22         | Worse    |
| Texture 16 Exposure   | Image p50 ms            |    24.5 |    24.9 |    +0.4 |  +1.63% | 3: 24.4–25.1 → 3: 24.8–25.1             | 0, +0.4, +0.4; +0.4                | Worse    |
| Texture 16 Exposure   | Image p95 ms            |      37 |    38.5 |    +1.5 |  +4.05% | 3: 36.8–37.3 → 3: 37.8–39.3             | +1.7, +0.5, +2.3; +1.7             | Worse    |
| Texture 16 Exposure   | Longest silence ms      |    33.4 |    38.7 |    +5.3 | +15.87% | 3: 33.3–44.7 → 3: 32.8–55.3             | -6, +22, -0.6; -0.6                | Worse    |
| Texture 16 Exposure   | Reversal ms             |    41.4 |    36.2 |    -5.2 | -12.56% | 3: 24.5–57.7 → 3: 23.7–36.8             | -21.5, -17.7, +12.3; -17.7         | Improved |
| Texture 16 Exposure   | Final value ms          |    24.3 |    28.6 |    +4.3 |  +17.7% | 3: 23.9–26.6 → 3: 24.8–33.6             | +9.3, +4.7, -1.8; +4.7             | Worse    |
| Texture 16 Exposure   | Release to normal ms    |  1556.9 |  1253.8 |  -303.1 | -19.47% | 3: 1550.1–1664.7 → 3: 1236–1304.1       | -410.9, -252.8, -314.1; -314.1     | Improved |
| Texture 16 Exposure   | Last input to normal ms |    1562 |  1258.7 |  -303.3 | -19.42% | 3: 1555.5–1669.6 → 3: 1241.2–1308.9     | -410.9, -253.1, -314.3; -314.3     | Improved |
| Texture 16 Exposure   | Working sets MiB, max   | 2115.61 |  1832.2 | -283.41 |  -13.4% | 3: 2011.77–2115.61 → 3: 1780.84–1832.2  | -200.61, -257.06, -334.77; -257.06 | Improved |
| Texture 16 Saturation | Updates/s               |   39.72 |   37.83 |   -1.89 |  -4.76% | 3: 38.23–45.21 → 3: 37.66–42.69         | -0.57, -7.38, +2.97; -0.57         | Worse    |
| C amount              | Updates/s               |   54.36 |   54.37 |   +0.01 |  +0.02% | 3: 51.93–54.64 → 3: 49.74–54.47         | +0.01, -2.19, -0.18; -0.18         | Improved |
| C amount              | Image p50 ms            |    24.4 |    24.6 |    +0.2 |  +0.82% | 3: 19.6–24.6 → 3: 24–25                 | +4.4, 0, +0.6; +0.6                | Worse    |
| C amount              | Image p95 ms            |    26.2 |    25.6 |    -0.6 |  -2.29% | 3: 25.2–28.4 → 3: 25.4–26.9             | -1.5, -0.6, +0.2; -0.6             | Improved |
| C amount              | Longest silence ms      |    27.9 |    27.7 |    -0.2 |  -0.72% | 3: 27.6–31.1 → 3: 27.5–33.9             | +0.1, +2.8, -0.4; +0.1             | Improved |
| C amount              | Reversal ms             |    25.3 |    24.9 |    -0.4 |  -1.58% | 3: 16.8–26.2 → 3: 19.2–25.1             | +2.4, -1.3, -0.2; -0.2             | Improved |
| C amount              | Final value ms          |    24.7 |    25.7 |      +1 |  +4.05% | 3: 22.8–25.7 → 3: 24.8–26.2             | +2.9, +0.1, +0.5; +0.5             | Worse    |
| C amount              | Release to normal ms    |  1569.7 |  1220.1 |  -349.6 | -22.27% | 3: 1546.2–1582.2 → 3: 1205.2–1237       | -362.1, -332.7, -341; -341         | Improved |
| C amount              | Last input to normal ms |  1575.3 |  1225.1 |  -350.2 | -22.23% | 3: 1550.9–1587 → 3: 1210.5–1241.8       | -361.9, -333.5, -340.4; -340.4     | Improved |
| C amount              | Working sets MiB, max   | 1975.72 | 1612.58 | -363.14 | -18.38% | 3: 1912.02–1975.72 → 3: 1606.77–1612.58 | -363.14, -305.25, -351.89; -351.89 | Improved |
| earlier Exposure      | Updates/s               |   51.51 |   51.14 |   -0.36 |  -0.71% | 3: 42.12–52.08 → 3: 48.69–53.91         | -2.82, +1.83, +9.02; +1.83         | Worse    |
| earlier Saturation    | Updates/s               |   50.92 |   55.39 |   +4.47 |  +8.78% | 3: 33.25–53.44 → 3: 42.97–55.64         | +4.72, +1.95, +9.72; +4.72         | Improved |
| later Exposure        | Updates/s               |   52.83 |   52.78 |   -0.05 |   -0.1% | 3: 50.81–55.46 → 3: 50.19–55.33         | -2.64, +4.52, -2.68; -2.64         | Worse    |
| later Saturation      | Updates/s               |   50.34 |   50.35 |   +0.01 |  +0.03% | 3: 44.63–55.23 → 3: 49.7–57.11          | -5.53, +6.77, +5.72; +5.72         | Improved |
| 24 MP ×1              | Updates/s               |   47.11 |   52.01 |   +4.89 | +10.39% | 3: 44.92–54.35 → 3: 49.47–52.23         | +7.08, +5.11, -4.88; +5.11         | Improved |
| 24 MP ×2              | Updates/s               |   50.21 |   49.41 |   -0.81 |  -1.61% | 3: 46.94–57 → 3: 48.04–50.49            | -0.81, +1.1, -6.51; -0.81          | Worse    |
| 24 MP ×3              | Updates/s               |   47.16 |    52.8 |   +5.65 | +11.97% | 3: 45.27–52.9 → 3: 50.4–56.78           | +5.65, +3.88, +5.13; +5.13         | Improved |
| 24 MP ×3              | Image p50 ms            |    19.8 |    19.8 |       0 |      0% | 3: 17.6–20 → 3: 19.2–24                 | +4.2, -0.2, +1.6; +1.6             | Flat     |
| 24 MP ×3              | Image p95 ms            |    28.9 |    26.2 |    -2.7 |  -9.34% | 3: 28.6–35.4 → 3: 25.3–27.6             | -7.8, -3.6, -2.4; -3.6             | Improved |
| 24 MP ×3              | Longest silence ms      |    36.5 |    29.1 |    -7.4 | -20.27% | 3: 35.5–36.7 → 3: 27.9–29.7             | -5.8, -8.6, -7.6; -7.6             | Improved |
| 24 MP ×3              | Reversal ms             |    24.8 |      20 |    -4.8 | -19.35% | 3: 16.5–39.8 → 3: 18.3–24.1             | -0.7, +3.5, -21.5; -0.7            | Improved |
| 24 MP ×3              | Final value ms          |    29.1 |    16.7 |   -12.4 | -42.61% | 3: 17–29.3 → 3: 16.7–28.1               | -1.2, -0.3, -12.4; -1.2            | Improved |
| 24 MP ×3              | Release to normal ms    |  6173.9 |  6005.3 |  -168.6 |  -2.73% | 3: 5945.7–6323.4 → 3: 5987.9–6141.9     | -318.1, -32, +42.2; -32            | Improved |
| 24 MP ×3              | Last input to normal ms |  6178.8 |  6009.9 |  -168.9 |  -2.73% | 3: 5950.9–6328.7 → 3: 5993–6146.8       | -318.8, -32, +42.1; -32            | Improved |
| 24 MP ×3              | Working sets MiB, max   | 3805.52 | 3977.69 | +172.17 |  +4.52% | 3: 2966.31–3805.52 → 3: 3865.73–3977.69 | +1011.38, +74.8, +220.14; +220.14  | Worse    |
| focus                 | Updates/s               |   50.28 |   52.91 |   +2.63 |  +5.24% | 3: 47.97–50.49 → 3: 45.78–53.1          | -4.71, +2.63, +5.13; +2.63         | Improved |
| focus                 | Image p50 ms            |    25.3 |    16.9 |    -8.4 |  -33.2% | 3: 25.3–25.4 → 3: 16.8–17.1             | -8.4, -8.2, -8.6; -8.4             | Improved |
| focus                 | Image p95 ms            |    33.4 |    24.9 |    -8.5 | -25.45% | 3: 26.2–35.3 → 3: 24.9–41.7             | +15.5, -8.5, -10.4; -8.5           | Improved |
| focus                 | Longest silence ms      |    33.9 |    34.8 |    +0.9 |  +2.65% | 3: 33.8–42.9 → 3: 34.4–38.3             | +4.4, -8.5, +1; +1                 | Worse    |
| focus                 | Reversal ms             |      25 |      17 |      -8 |    -32% | 3: 24.9–26.7 → 3: 16.7–25.7             | +0.8, -8, -10; -8                  | Improved |
| focus                 | Final value ms          |    25.5 |    24.8 |    -0.7 |  -2.75% | 3: 25.4–32.9 → 3: 24.4–26               | +0.5, -8.1, -1; -1                 | Improved |
| focus                 | Release to normal ms    |  7378.7 |  6936.9 |  -441.8 |  -5.99% | 3: 7276.5–7513.1 → 3: 6877.6–7204       | -309.1, -398.9, -441.8; -398.9     | Improved |
| focus                 | Last input to normal ms |  7383.5 |  6941.7 |  -441.8 |  -5.98% | 3: 7281.8–7517.9 → 3: 6881.6–7209.5     | -308.4, -400.2, -441.8; -400.2     | Improved |
| focus                 | Working sets MiB, max   | 1323.86 | 1261.02 |  -62.84 |  -4.75% | 3: 1210.48–1323.86 → 3: 1218.02–1261.02 | -71.25, +7.53, -26.94; -26.94      | Improved |
| radius                | Updates/s               |    47.2 |   44.81 |    -2.4 |  -5.07% | 3: 46.31–47.79 → 3: 43.18–49.75         | -2.98, +3.44, -4.02; -2.98         | Worse    |
| radius                | Image p50 ms            |    24.1 |    18.1 |      -6 |  -24.9% | 3: 23.9–24.3 → 3: 17.5–20.3             | -6, -4, -6.4; -6                   | Improved |
| radius                | Image p95 ms            |    26.7 |    27.1 |    +0.4 |   +1.5% | 3: 26–33.3 → 3: 21–28.3                 | +2.3, -5.7, -6.2; -5.7             | Worse    |
| radius                | Longest silence ms      |    34.1 |    36.8 |    +2.7 |  +7.92% | 3: 33.3–34.5 → 3: 35.5–37.1             | +3.5, +3, +1; +3                   | Worse    |
| radius                | Reversal ms             |    23.5 |    16.6 |    -6.9 | -29.36% | 3: 21.3–24.8 → 3: 12.9–20.5             | -11.9, -0.8, -6.9; -6.9            | Improved |
| radius                | Final value ms          |    46.4 |    49.4 |      +3 |  +6.47% | 3: 41.3–49.2 → 3: 41.9–50               | +0.8, +3, +0.6; +0.8               | Worse    |
| radius                | Release to normal ms    |  7327.4 |  7357.2 |   +29.8 |  +0.41% | 3: 7229.7–7415.8 → 3: 7020.3–7399.8     | +170.1, -395.5, +29.8; +29.8       | Worse    |
| radius                | Last input to normal ms |  7332.3 |  7361.8 |   +29.5 |   +0.4% | 3: 7234.3–7421.1 → 3: 7025.9–7404.4     | +170.1, -395.2, +29.5; +29.5       | Worse    |
| radius                | Working sets MiB, max   | 1151.22 |  1310.2 | +158.98 | +13.81% | 3: 1090.05–1151.22 → 3: 1094.88–1310.2  | +153.77, +158.98, +4.83; +153.77   | Worse    |

### Response and visibility audit

Before → after. Latencies are medians of the per-drag p50 / p95. Gap and reversal columns are worst individual observations. Time in ms. Hidden/stale counts are animation-frame observations, not physical scanout. Peak is the sampled sum of Electron working sets, in MiB.

| Control               | Matches / changed | Latency                   | Max gap       | Worst reversal | Final preview | Normal          | Hidden / stale | Peak        |
| --------------------- | ----------------- | ------------------------- | ------------- | -------------- | ------------- | --------------- | -------------- | ----------- |
| A                     | 273/288 → 268/288 | 18.9/19.8 → 18.9/19.55    | 42.3 → 45.5   | 19.7 → 19.2    | 17.35 → 15.85 | 140.9 → 129.55  | 6/0 → 6/0      | 1255 → 1235 |
| B                     | 241/288 → 232/288 | 18.9/20.35 → 19.15/24.35  | 74.4 → 79.8   | 59.1 → 40.4    | 19.05 → 19.35 | 249.25 → 234    | 5/0 → 6/0      | 1356 → 1388 |
| C                     | 259/288 → 255/288 | 24.45/25.35 → 23.8/26.1   | 56 → 46.7     | 34.8 → 30      | 25 → 25.4     | 1641.6 → 1583.2 | 0/0 → 0/0      | 2102 → 2067 |
| D                     | 48/288 → 93/288   | 104.2/116.25 → 59.65/76.8 | 114.3 → 74.5  | 116.5 → 90.6   | 310.85 → 271  | 310.85 → 271    | 0/0 → 0/0      | 1273 → 1294 |
| Active 1 Exposure     | 60/72 → 56/72     | 19.3/26.2 → 18.5/26.3     | 44.1 → 61.6   | 21.5 → 19      | 75.6 → 76.6   | 218.8 → 226.9   | 3/0 → 2/0      | 1367 → 1375 |
| Active 1 Saturation   | 64/72 → 63/72     | 19.4/25.2 → 19.1/21.5     | 28.9 → 33     | 26.7 → 20.6    | 73.9 → 73.8   | 233.5 → 216.8   | 3/0 → 3/0      | 1413 → 1414 |
| Active 4 Exposure     | 65/72 → 63/72     | 19.5/27.1 → 19.5/25.8     | 33.1 → 50.4   | 25.4 → 19.4    | 74.5 → 75.7   | 217.5 → 211.1   | 3/0 → 3/0      | 1476 → 1483 |
| Active 4 Saturation   | 62/72 → 64/72     | 19.1/27.4 → 25.4/26.8     | 43.2 → 34.8   | 26.5 → 29      | 75.4 → 74.3   | 216.6 → 208.8   | 3/0 → 3/0      | 1491 → 1474 |
| Active 8 Exposure     | 59/72 → 65/72     | 25.1/26.8 → 25.7/26.7     | 45 → 44.1     | 25.1 → 26.9    | 76.1 → 74.5   | 225.8 → 225.2   | 3/0 → 3/0      | 1532 → 1558 |
| Active 8 Saturation   | 61/72 → 59/72     | 25.4/26.5 → 23.8/42.6     | 49.6 → 42.6   | 35.4 → 24.7    | 76.5 → 75.3   | 233.3 → 211.4   | 3/0 → 3/0      | 1635 → 1656 |
| Active 16 Exposure    | 45/72 → 45/72     | 26.9/37.2 → 25.4/36.7     | 43.9 → 58.9   | 37.1 → 26.4    | 84.2 → 84.1   | 234.3 → 231.9   | 2/0 → 3/0      | 1711 → 1698 |
| Active 16 Saturation  | 44/72 → 43/72     | 26.5/41.9 → 25.8/37.4     | 51 → 49.4     | 43.3 → 52.5    | 92.2 → 92.9   | 241.6 → 233.6   | 3/0 → 3/0      | 1680 → 1673 |
| Neutral 1 Exposure    | 52/72 → 52/72     | 19.2/25.1 → 19.1/25.7     | 115.5 → 110.2 | 19.4 → 36.6    | 25.3 → 31.6   | 243 → 216.6     | 3/0 → 3/0      | 1352 → 1371 |
| Neutral 1 Saturation  | 67/72 → 65/72     | 19.2/25.6 → 19.2/26.7     | 28.6 → 34.7   | 25.4 → 27.8    | 74.7 → 73.3   | 241.1 → 209.7   | 3/0 → 3/0      | 1354 → 1391 |
| Neutral 4 Exposure    | 48/72 → 44/72     | 19.4/34.4 → 19.4/35.8     | 115.7 → 111.5 | 25.6 → 36.5    | 133.5 → 123.9 | 250.1 → 249.4   | 22/0 → 20/0    | 1449 → 1459 |
| Neutral 4 Saturation  | 61/72 → 56/72     | 25.4/27.1 → 19.4/26.2     | 45 → 55.2     | 28 → 37.4      | 75.6 → 75.7   | 236.9 → 225.5   | 3/0 → 3/0      | 1453 → 1467 |
| Neutral 8 Exposure    | 51/72 → 50/72     | 24.7/37.6 → 25.1/27.2     | 110.4 → 100.2 | 25.7 → 36.4    | 135.4 → 140.8 | 245.5 → 240.2   | 21/0 → 22/0    | 1507 → 1572 |
| Neutral 8 Saturation  | 57/72 → 62/72     | 24.9/36.1 → 25.3/26.9     | 49.5 → 48.3   | 25.4 → 26.4    | 82.3 → 75.4   | 249.1 → 209.7   | 3/0 → 3/0      | 1605 → 1654 |
| Neutral 16 Exposure   | 38/72 → 37/72     | 27.3/37.1 → 25.6/37.8     | 111.3 → 113.1 | 36.5 → 41.5    | 150.9 → 140.8 | 258.4 → 241.3   | 24/0 → 21/0    | 1640 → 1676 |
| Neutral 16 Saturation | 42/72 → 44/72     | 25.6/37.3 → 25.2/36.9     | 50 → 61.2     | 52.2 → 52.8    | 84.9 → 92.9   | 243.6 → 242.3   | 3/0 → 3/0      | 1632 → 1697 |
| Texture 1 Exposure    | 64/72 → 65/72     | 23.5/25.2 → 22.1/25.4     | 33.3 → 34.5   | 25 → 24.4      | 16.9 → 17.9   | 1398.1 → 1130.7 | 0/0 → 0/0      | 2012 → 1682 |
| Texture 1 Saturation  | 62/72 → 63/72     | 19.9/25.1 → 24.1/25.2     | 50.8 → 44.3   | 25.4 → 24.5    | 17.2 → 24.1   | 1476.6 → 1123.9 | 0/0 → 0/0      | 2056 → 1710 |
| Texture 4 Exposure    | 64/72 → 63/72     | 24.2/25.6 → 24.2/25.4     | 44.6 → 43.9   | 25.4 → 27.9    | 24.3 → 26.9   | 1433.4 → 1155.2 | 0/0 → 0/0      | 2067 → 1773 |
| Texture 4 Saturation  | 63/72 → 64/72     | 24.1/26.9 → 24/25.4       | 40.9 → 44.5   | 25.4 → 25.1    | 29 → 25       | 1427.9 → 1145.3 | 0/0 → 0/0      | 2120 → 1792 |
| Texture 8 Exposure    | 65/72 → 63/72     | 24.3/25.4 → 24.4/25.4     | 37 → 48.7     | 44.9 → 21.3    | 30.5 → 27.8   | 1584.9 → 1209.5 | 0/0 → 0/0      | 2169 → 1815 |
| Texture 8 Saturation  | 59/72 → 63/72     | 23.9/34.2 → 24.2/27       | 46.4 → 45.3   | 36.1 → 24.6    | 26.7 → 27.8   | 1517 → 1193.3   | 0/0 → 0/0      | 2201 → 1801 |
| Texture 16 Exposure   | 53/72 → 50/72     | 24.5/37 → 24.9/38.5       | 44.7 → 55.3   | 57.7 → 36.8    | 24.3 → 28.6   | 1562 → 1258.7   | 0/0 → 0/0      | 2116 → 1832 |
| Texture 16 Saturation | 49/72 → 47/72     | 24.4/37.2 → 25/37.1       | 46 → 66.7     | 41.7 → 52.8    | 23.3 → 27.6   | 1629.9 → 1309.8 | 0/0 → 0/0      | 2116 → 1812 |
| C amount              | 65/75 → 64/75     | 24.4/26.2 → 24.6/25.6     | 31.1 → 33.9   | 26.2 → 25.1    | 24.7 → 25.7   | 1575.3 → 1225.1 | 0/0 → 0/0      | 1976 → 1613 |
| earlier Exposure      | 59/75 → 63/75     | 24.9/32.9 → 24.5/36       | 55.6 → 39.5   | 26.7 → 24.7    | 25.2 → 25.1   | 1789.6 → 1338.9 | 0/0 → 0/0      | 2082 → 1674 |
| earlier Saturation    | 54/72 → 61/72     | 24.4/28.9 → 24.9/25.3     | 50.5 → 54.3   | 43.4 → 25.1    | 23.9 → 25.4   | 1720.9 → 1352.3 | 0/0 → 0/0      | 2158 → 1763 |
| later Exposure        | 63/72 → 63/72     | 24.4/26.3 → 24.4/25.8     | 34.5 → 34.9   | 24.3 → 24.4    | 24.3 → 25.3   | 1680.8 → 1339.2 | 0/0 → 0/0      | 2227 → 1735 |
| later Saturation      | 60/75 → 63/75     | 23.2/25.6 → 23.8/29.3     | 41.3 → 42.4   | 44.4 → 23.9    | 25.5 → 25     | 1687 → 1353.1   | 0/0 → 0/0      | 2271 → 1753 |
| 24 MP ×1              | 59/75 → 62/75     | 20.2/25.1 → 19.6/21       | 66.8 → 50.1   | 21.6 → 19.5    | 29.9 → 17.3   | 4753.9 → 4837.9 | 0/0 → 0/0      | 3823 → 3268 |
| 24 MP ×2              | 62/75 → 59/75     | 19.6/27.7 → 19.8/28.5     | 50 → 52.9     | 36.2 → 24.6    | 14.7 → 25     | 5642.8 → 5197.4 | 0/0 → 0/0      | 3877 → 3837 |
| 24 MP ×3              | 58/75 → 64/75     | 19.8/28.9 → 19.8/26.2     | 36.7 → 29.7   | 39.8 → 24.1    | 29.1 → 16.7   | 6178.8 → 6009.9 | 0/0 → 0/0      | 3806 → 3978 |
| focus                 | 59/66 → 60/66     | 25.3/33.4 → 16.9/24.9     | 42.9 → 38.3   | 26.7 → 25.7    | 25.5 → 24.8   | 7383.5 → 6941.7 | 0/0 → 0/0      | 1324 → 1261 |
| radius                | 57/63 → 55/63     | 24.1/26.7 → 18.1/27.1     | 34.5 → 37.1   | 24.8 → 20.5    | 46.4 → 49.4   | 7332.3 → 7361.8 | 0/0 → 0/0      | 1151 → 1310 |

120 matching and 0 different settled pixel witnesses. Depth is checked independently. The matching fraction is not a measure of renderer speed.

### Drag-level thresholds

One-based drag numbers before → after. A dash means no misses. C has hard rate and gap gates. On D the same limits are diagnostic. The stricter pair is a separate responsiveness goal; an absent latency cannot meet it.

| Case                  | <20/s                      | Gap >100 ms          | <30/s                               | p95 >33 ms or absent                | Final missing or no earlier than normal |
| --------------------- | -------------------------- | -------------------- | ----------------------------------- | ----------------------------------- | --------------------------------------- |
| A                     | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| B                     | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| C                     | — → —                      | — → —                | — → —                               | 1 → 1                               | — → —                                   |
| D                     | 1, 2, 3, 4, 5, 6 → 1, 3, 5 | 1, 2, 3, 4, 5, 6 → — | 1, 2, 3, 4, 5, 6 → 1, 2, 3, 4, 5, 6 | 1, 2, 3, 4, 5, 6 → 1, 2, 3, 4, 5, 6 | 1, 3, 4, 5, 6 → 3, 5, 6                 |
| Active 1 Exposure     | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| Active 1 Saturation   | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| Active 4 Exposure     | — → —                      | — → —                | — → —                               | 2 → —                               | — → —                                   |
| Active 4 Saturation   | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| Active 8 Exposure     | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| Active 8 Saturation   | — → —                      | — → —                | — → —                               | — → 2, 3                            | — → —                                   |
| Active 16 Exposure    | — → —                      | — → —                | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Active 16 Saturation  | — → —                      | — → —                | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Neutral 1 Exposure    | — → —                      | 1, 3 → 1, 2, 3       | — → —                               | — → 2                               | — → —                                   |
| Neutral 1 Saturation  | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| Neutral 4 Exposure    | — → —                      | 1, 2, 3 → 1, 2, 3    | — → —                               | 2, 3 → 2, 3                         | — → —                                   |
| Neutral 4 Saturation  | — → —                      | — → —                | — → —                               | — → 1                               | — → —                                   |
| Neutral 8 Exposure    | — → —                      | 1, 2 → 2             | — → —                               | 1, 2, 3 → 3                         | — → —                                   |
| Neutral 8 Saturation  | — → —                      | — → —                | — → —                               | 1, 3 → —                            | — → —                                   |
| Neutral 16 Exposure   | — → —                      | 1, 2 → 1, 2, 3       | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Neutral 16 Saturation | — → —                      | — → —                | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Texture 1 Exposure    | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| Texture 1 Saturation  | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| Texture 4 Exposure    | — → —                      | — → —                | — → —                               | 2 → —                               | — → —                                   |
| Texture 4 Saturation  | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| Texture 8 Exposure    | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| Texture 8 Saturation  | — → —                      | — → —                | — → —                               | 1, 2 → —                            | — → —                                   |
| Texture 16 Exposure   | — → —                      | — → —                | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| Texture 16 Saturation | — → —                      | — → —                | — → —                               | 1, 2, 3 → 1, 2, 3                   | — → —                                   |
| C amount              | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| earlier Exposure      | — → —                      | — → —                | — → —                               | 3 → 2, 3                            | — → —                                   |
| earlier Saturation    | — → —                      | — → —                | — → —                               | 3 → 3                               | — → —                                   |
| later Exposure        | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| later Saturation      | — → —                      | — → —                | — → —                               | 3 → —                               | — → —                                   |
| 24 MP ×1              | — → —                      | — → —                | — → —                               | — → —                               | — → —                                   |
| 24 MP ×2              | — → —                      | — → —                | — → —                               | 2 → 2                               | — → —                                   |
| 24 MP ×3              | — → —                      | — → —                | — → —                               | 1 → —                               | — → —                                   |
| focus                 | — → —                      | — → —                | — → —                               | 2, 3 → 1                            | — → —                                   |
| radius                | — → —                      | — → —                | — → —                               | 3 → —                               | — → —                                   |

### Selection, visibility toggles and cold opens

| Workload and cache     | Metric and unit          |  Before |   After |       Δ |     Δ % | N and min–max before → after            | Δ by pair; median                  | Verdict  |
| ---------------------- | ------------------------ | ------: | ------: | ------: | ------: | --------------------------------------- | ---------------------------------- | -------- |
| Six first              | Correct display ms       |   806.7 |   765.6 |   -41.1 |  -5.09% | 18: 722.8–856 → 18: 682.2–807.9         | -29.7, -30.2, -44.9; -30.2         | Improved |
| Six first              | Blank samples            |      95 |      90 |      -5 |  -5.26% | 18: 84–101 → 18: 80–95                  | -4, -3.5, -5.5; -4                 | Improved |
| Six first              | Prior samples            |       0 |       0 |       0 |     N/A | 18: 0–1 → 18: 0–0                       | 0, 0, 0; 0                         | Flat     |
| Six first              | Stale samples            |       0 |       0 |       0 |     N/A | 18: 0–0 → 18: 0–0                       | 0, 0, 0; 0                         | Flat     |
| Six display-transition | Correct display ms       |   65.45 |    66.4 |   +0.95 |  +1.45% | 18: 59.1–839.5 → 18: 60–797.3           | +2, -6.45, +2.35; +2               | Worse    |
| Six display-transition | Blank samples            |       6 |       6 |       0 |      0% | 18: 5–99 → 18: 6–94                     | +0.5, 0, 0; 0                      | Flat     |
| Six display-transition | Prior samples            |       0 |       0 |       0 |     N/A | 18: 0–1 → 18: 0–1                       | 0, 0, 0; 0                         | Flat     |
| Six display-transition | Stale samples            |       0 |       0 |       0 |     N/A | 18: 0–0 → 18: 0–0                       | 0, 0, 0; 0                         | Flat     |
| Six return             | Correct display ms       |    60.2 |    67.6 |    +7.4 | +12.29% | 18: 58.4–68.7 → 18: 59.9–69.1           | +7.85, 0, +0.15; +0.15             | Worse    |
| Six return             | Blank samples            |       6 |       6 |       0 |      0% | 18: 5–7 → 18: 5–7                       | +0.5, 0, +0.5; +0.5                | Flat     |
| Six return             | Prior samples            |       0 |       0 |       0 |     N/A | 18: 0–1 → 18: 0–1                       | 0, -0.5, -1; -0.5                  | Flat     |
| Six return             | Stale samples            |       0 |       0 |       0 |     N/A | 18: 0–0 → 18: 0–0                       | 0, 0, 0; 0                         | Flat     |
| Six restore-fence      | Restore fence ms         |   235.8 |   235.4 |    -0.4 |  -0.17% | 3: 235–247.3 → 3: 232.9–248.5           | -0.4, +1.2, -2.1; -0.4             | Improved |
| Six restart            | Correct display ms       |   67.25 |    68.1 |   +0.85 |  +1.26% | 18: 60–68.8 → 18: 60.1–69               | -1.9, +0.35, +4.2; +0.35           | Worse    |
| Six restart            | Blank samples            |       6 |       6 |       0 |      0% | 18: 5–7 → 18: 6–7                       | 0, +0.5, 0; 0                      | Flat     |
| Six restart            | Prior samples            |       0 |       0 |       0 |     N/A | 18: 0–1 → 18: 0–1                       | 0, -0.5, 0; 0                      | Flat     |
| Six restart            | Stale samples            |       0 |       0 |       0 |     N/A | 18: 0–0 → 18: 0–0                       | 0, 0, 0; 0                         | Flat     |
| point-only             | Offered firstMs          |  1138.2 |   979.8 |  -158.4 | -13.92% | 3: 1128.3–1158.7 → 3: 971.9–980.2       | -158, -186.8, -148.5; -158         | Improved |
| point-only             | Offered nativeMs         |  1138.2 |   979.8 |  -158.4 | -13.92% | 3: 1128.3–1158.7 → 3: 971.9–980.2       | -158, -186.8, -148.5; -158         | Improved |
| point-only             | Offered blank            |     135 |     116 |     -19 | -14.07% | 3: 134–137 → 3: 115–116                 | -19, -22, -18; -19                 | Improved |
| point-only             | No hint firstMs          |  1090.3 |   944.9 |  -145.4 | -13.34% | 3: 1047.2–1108.2 → 3: 935.3–1157.5      | -145.4, -172.9, +110.3; -145.4     | Improved |
| point-only             | No hint nativeMs         |  1090.3 |   944.9 |  -145.4 | -13.34% | 3: 1047.2–1108.2 → 3: 935.3–1157.5      | -145.4, -172.9, +110.3; -145.4     | Improved |
| point-only             | No hint blank            |     129 |     112 |     -17 | -13.18% | 3: 124–131 → 3: 111–137                 | -17, -20, +13; -17                 | Improved |
| blur-only              | Offered firstMs          |  1300.8 |  1127.2 |  -173.6 | -13.35% | 3: 1252.8–1301.5 → 3: 1126.6–1135.7     | -173.6, -174.9, -117.1; -173.6     | Improved |
| blur-only              | Offered nativeMs         |  1300.8 |  1127.2 |  -173.6 | -13.35% | 3: 1252.8–1301.5 → 3: 1126.6–1135.7     | -173.6, -174.9, -117.1; -173.6     | Improved |
| blur-only              | Offered blank            |     155 |     134 |     -21 | -13.55% | 3: 149–155 → 3: 134–136                 | -21, -21, -13; -21                 | Improved |
| blur-only              | No hint firstMs          |  1293.7 |  1131.9 |  -161.8 | -12.51% | 3: 1273–1319.6 → 3: 1117.2–1138.8       | -154.9, -202.4, -141.1; -154.9     | Improved |
| blur-only              | No hint nativeMs         |  1293.7 |  1131.9 |  -161.8 | -12.51% | 3: 1273–1319.6 → 3: 1117.2–1138.8       | -154.9, -202.4, -141.1; -154.9     | Improved |
| blur-only              | No hint blank            |     154 |     134 |     -20 | -12.99% | 3: 152–157 → 3: 133–135                 | -19, -24, -18; -19                 | Improved |
| Eye interactive-fit    | Commit event ms          |    21.9 |   24.35 |   +2.45 | +11.19% | 12: 14.9–26 → 12: 13.8–41.7             | +3.35, +2.2, +1.6; +2.2            | Worse    |
| Eye interactive-fit    | First correct ms         |   270.8 |   235.6 |   -35.2 |    -13% | 12: 214.1–300.8 → 12: 172.1–287.5       | -25.05, -30.75, -55.6; -30.75      | Improved |
| Eye interactive-fit    | Native p95 ms            |  4867.6 |  4580.9 |  -286.7 |  -5.89% | 6: 3704.6–4867.6 → 6: 3515.3–4580.9     | -212, -391, -286.7; -286.7         | Improved |
| Eye gpu                | Commit event ms          |   15.35 |   15.05 |    -0.3 |  -1.95% | 12: 13.7–786.1 → 12: 13.3–46.6          | -0.45, -0.4, -0.1; -0.4            | Improved |
| Eye gpu                | First correct ms         |    24.9 |    24.1 |    -0.8 |  -3.21% | 12: 21.7–811.2 → 12: 23.4–76.8          | -0.8, -0.4, -1.2; -0.8             | Improved |
| Eye gpu                | Native p95 ms            |  2196.6 |  1405.5 |  -791.1 | -36.01% | 9: 1368.4–2196.6 → 9: 1312.1–1405.5     | -74.1, -825.2, -44.9; -74.1        | Improved |
| Eye fit-cache          | Commit event ms          |    23.8 |    23.5 |    -0.3 |  -1.26% | 6: 20.4–44.9 → 6: 19.7–28               | -8.2, -1.95, -0.55; -1.95          | Improved |
| Eye fit-cache          | First correct ms         |      66 |   65.45 |   -0.55 |  -0.83% | 6: 56.4–74.8 → 6: 57.3–74.1             | -1.05, -1.3, +1.1; -1.05           | Improved |
| Saved blur + Exposure  | nativeMs                 |  2227.8 |  2183.9 |   -43.9 |  -1.97% | 3: 2220.3–2258.3 → 3: 2091.7–2199.7     | -128.6, -74.4, -28.1; -74.4        | Improved |
| Saved blur + Exposure  | fitMs                    |   212.2 |   201.5 |   -10.7 |  -5.04% | 3: 210.3–240.7 → 3: 186.9–207.6         | -23.4, -33.1, -10.7; -23.4         | Improved |
| cold-fit               | firstMs                  |     839 |     804 |     -35 |  -4.17% | 3: 836.7–852.2 → 3: 803.5–818.2         | -34, -35.5, -32.7; -34             | Improved |
| cold-fit               | fenceMs                  |     820 |   784.4 |   -35.6 |  -4.34% | 3: 813.7–832.6 → 3: 781.3–793.2         | -39.4, -38.7, -29.3; -38.7         | Improved |
| cold-fit               | nativeMs                 | 10851.9 | 11808.3 |  +956.4 |  +8.81% | 3: 10838.6–11854.4 → 3: 11300.9–11819   | -553.5, +956.4, +980.4; +956.4     | Worse    |
| cold-fit               | controlMs                | 11148.9 | 11060.4 |   -88.5 |  -0.79% | 3: 10843.8–11161.8 → 3: 10895.1–11088.7 | -266.7, -60.2, +216.6; -60.2       | Improved |
| cold-fit               | workerFitMasksMs         |  183.04 |   190.5 |   +7.46 |  +4.08% | 3: 181.2–189.46 → 3: 181.95–191.63      | +1.04, +10.43, -1.09; +1.04        | Worse    |
| cold-fit               | workerFitDisplayMs       |   141.6 |    99.4 |  -42.21 | -29.81% | 3: 138.1–144.54 → 3: 90.21–99.66        | -45.15, -41.94, -47.89; -45.15     | Improved |
| cold-fit               | workerInteractiveFitMs   |  447.55 |  415.32 |  -32.23 |   -7.2% | 3: 439.2–462.12 → 3: 405.45–416.94      | -46.8, -30.61, -33.75; -33.75      | Improved |
| cold-fit               | workerPreparationMs      | 1086.52 |  939.71 | -146.81 | -13.51% | 3: 1043.13–1095.5 → 3: 937.61–946.65    | -148.86, -148.91, -103.42; -148.86 | Improved |
| cold-fit-depth         | firstMs                  |    1013 |   957.9 |   -55.1 |  -5.44% | 3: 1013–1034 → 3: 943.5–972.5           | -55.1, -61.5, -69.5; -61.5         | Improved |
| cold-fit-depth         | fenceMs                  |   996.2 |   934.5 |   -61.7 |  -6.19% | 3: 995.2–1013.6 → 3: 919.8–954.6        | -61.7, -59, -75.4; -61.7           | Improved |
| cold-fit-depth         | nativeMs                 |  8471.9 |  7901.6 |  -570.3 |  -6.73% | 3: 8025.8–8486.9 → 3: 7880.8–7905       | -566.9, -124.2, -606.1; -566.9     | Improved |
| cold-fit-depth         | controlMs                |  7349.8 |  7451.1 |  +101.3 |  +1.38% | 3: 7215.2–7574.9 → 3: 7395.6–7566.3     | -179.3, +235.9, +216.5; +216.5     | Worse    |
| cold-fit-depth         | restoredRequestToFenceMs |  1092.8 |  1030.4 |   -62.4 |  -5.71% | 3: 1085.1–1110.5 → 3: 1024.8–1034.2     | -62.4, -76.3, -60.3; -62.4         | Improved |
| cold-fit-depth         | workerFitMasksMs         |  115.87 |   117.6 |   +1.73 |  +1.49% | 3: 113.58–117.35 → 3: 112.97–121.75     | +1.73, +8.17, -4.39; +1.73         | Worse    |
| cold-fit-depth         | workerFitDisplayMs       |  107.96 |   85.35 |  -22.61 | -20.95% | 3: 107–110.42 → 3: 81.78–85.81          | -25.23, -25.07, -22.15; -25.07     | Improved |
| cold-fit-depth         | workerInteractiveFitMs   |  351.74 |  343.64 |    -8.1 |   -2.3% | 3: 348.49–353.63 → 3: 333.17–356.77     | -8.1, +3.14, -15.32; -8.1          | Improved |
| cold-fit-depth         | workerPreparationMs      | 1181.19 | 1076.62 | -104.57 |  -8.85% | 3: 1156.42–1220.18 → 3: 1073.4–1340.08  | -107.78, -143.57, +183.66; -107.78 | Improved |

### Work and transfers

| Workload and cache  | Metric and unit            |    Before |     After |          Δ |      Δ % | N and min–max before → after                    | Δ by pair; median                              | Verdict  |
| ------------------- | -------------------------- | --------: | --------: | ---------: | -------: | ----------------------------------------------- | ---------------------------------------------- | -------- |
| D                   | totalMs                    |     90.75 |      47.7 |     -43.05 |  -47.44% | 48: 86.9–96.7 → 95: 42.1–55.5                   | -44.25, -42.05, -43.75; -43.75                 | Improved |
| D                   | queueMs                    |      5.05 |       4.2 |      -0.85 |  -16.83% | 48: 0–22 → 95: 0–21.8                           | -0.7, -3.9, -0.2; -0.7                         | Improved |
| D                   | tileFenceMs                |      62.7 |        31 |      -31.7 |  -50.56% | 48: 59.9–68.1 → 95: 28.3–36.7                   | -31.15, -31.95, -31.85; -31.85                 | Improved |
| D                   | offscreenFenceMs           |       0.2 |       0.1 |       -0.1 |     -50% | 48: 0–1 → 95: 0–4.1                             | -0.2, -0.05, -0.05; -0.05                      | Improved |
| D                   | finalBlitFenceMs           |       0.9 |         1 |       +0.1 |  +11.11% | 48: 0.5–5.4 → 95: 0.3–11.1                      | +0.15, +0.05, +0.15; +0.15                     | Worse    |
| D                   | retainedMapMs              |       0.9 |         1 |       +0.1 |  +11.11% | 48: 0.7–5.4 → 95: 0.6–11.1                      | +0.15, +0.15, +0.25; +0.15                     | Worse    |
| D                   | unattributedMs             |     24.25 |      11.5 |     -12.75 |  -52.58% | 48: 23–27.5 → 95: 10.8–16.2                     | -13.15, -12.35, -12.85; -12.85                 | Improved |
| D                   | readMs                     |     252.2 |     255.3 |       +3.1 |   +1.23% | 3: 250.5–255.1 → 3: 253.6–259.6                 | +4.8, +4.5, +1.4; +4.5                         | Worse    |
| D                   | hashMs                     |     127.4 |     127.9 |       +0.5 |   +0.39% | 3: 125.1–127.9 → 3: 125.7–129.3                 | +2.8, +1.9, -2.2; +1.9                         | Worse    |
| D                   | validateMs                 |        47 |      47.1 |       +0.1 |   +0.21% | 3: 47–48 → 3: 47.1–48.9                         | +0.1, +0.9, +0.1; +0.1                         | Worse    |
| D                   | writeTextureMs             |       7.3 |       7.1 |       -0.2 |   -2.74% | 3: 7.3–7.4 → 3: 7–7.4                           | -0.4, +0.1, -0.2; -0.2                         | Improved |
| D                   | streamMs                   |     273.5 |     272.2 |       -1.3 |   -0.48% | 3: 270.1–275.1 → 3: 271.9–278.6                 | +2.1, +5.1, -3.2; +2.1                         | Improved |
| D                   | pipelinePreparationMs      |      14.5 |      14.4 |       -0.1 |   -0.69% | 3: 14.2–15.1 → 3: 14–15.3                       | +0.2, +0.8, -1.1; +0.2                         | Improved |
| D                   | pipelineWaitMs             |         0 |         0 |          0 |      N/A | 3: 0–0.1 → 3: 0–0.1                             | 0, 0, 0; 0                                     | Flat     |
| A                   | Blank ms                   |      2.55 |       4.8 |      +2.25 |  +88.24% | 6: 0.9–7.2 → 6: 3.3–7.5                         | +4.05, +2, -0.7; +2                            | Worse    |
| A                   | Release → history event ms |         5 |       4.4 |       -0.6 |     -12% | 6: 4.1–6.3 → 6: 2.9–6.4                         | -0.1, -1.6, +0.15; -0.1                        | Improved |
| A                   | edits:update ms            |      4.16 |      3.81 |      -0.34 |   -8.22% | 6: 3.27–5.49 → 6: 2.51–5.62                     | +0.11, -1.07, -0.13; -0.13                     | Improved |
| A                   | edits:get ms               |      0.34 |      0.15 |      -0.19 |     -57% | 6: 0.29–0.42 → 6: 0.12–0.15                     | -0.17, -0.25, -0.17; -0.17                     | Improved |
| A                   | preview:hdr ms             |      1.31 |      1.18 |      -0.13 |   -9.94% | 6: 1.1–1.64 → 6: 1.11–1.33                      | -0.22, -0.1, 0; -0.1                           | Improved |
| B                   | Blank ms                   |       7.7 |       7.6 |       -0.1 |    -1.3% | 6: 0–7.9 → 6: 7.5–7.8                           | +3.6, 0, -0.05; 0                              | Improved |
| B                   | Release → history event ms |      8.25 |       7.1 |      -1.15 |  -13.94% | 6: 5.2–8.9 → 6: 5.3–8.9                         | -0.4, -2.95, +1.4; -0.4                        | Improved |
| B                   | masks:coverage ms          |     17.74 |     15.27 |      -2.47 |  -13.94% | 6: 16.69–20.52 → 6: 12.32–18.2                  | -4.66, -1.67, -2.01; -2.01                     | Improved |
| B                   | edits:update ms            |      5.92 |      5.36 |      -0.56 |   -9.45% | 6: 5.17–6.62 → 6: 5.03–6.07                     | -0.56, -0.86, +0.02; -0.56                     | Improved |
| B                   | edits:get ms               |      0.84 |      0.42 |      -0.42 |   -49.9% | 6: 0.76–0.93 → 6: 0.34–0.59                     | -0.27, -0.47, -0.47; -0.47                     | Improved |
| B                   | preview:hdr ms             |       5.8 |      3.46 |      -2.35 |  -40.43% | 6: 3.65–10.29 → 6: 3.12–8.92                    | -3.25, -3.42, +0.35; -3.25                     | Improved |
| C                   | Blank ms                   |         0 |         0 |          0 |      N/A | 6: 0–0 → 6: 0–0                                 | 0, 0, 0; 0                                     | Flat     |
| C                   | Release → history event ms |      7.35 |         7 |      -0.35 |   -4.76% | 6: 5.9–7.9 → 6: 5.3–7.3                         | +0.05, -1.3, +0.05; +0.05                      | Improved |
| C                   | masks:coverage ms          |     14.98 |     12.11 |      -2.87 |  -19.15% | 6: 13.26–16.88 → 6: 9.92–13.51                  | -3.51, -2.98, -2.94; -2.98                     | Improved |
| C                   | edits:update ms            |       6.9 |      6.51 |       -0.4 |   -5.74% | 6: 5.62–7.25 → 6: 5.13–6.97                     | -0.1, -1.22, +0.16; -0.1                       | Improved |
| C                   | edits:get ms               |      1.01 |      0.43 |      -0.58 |  -57.63% | 6: 0.92–1.17 → 6: 0.37–0.55                     | -0.61, -0.55, -0.58; -0.58                     | Improved |
| C                   | preview:hdr ms             |      9.68 |      8.49 |      -1.19 |  -12.26% | 6: 4.64–11.62 → 6: 6.95–11.01                   | +2.43, -1.33, -2.35; -1.33                     | Improved |
| D                   | Blank ms                   |         0 |         0 |          0 |      N/A | 6: 0–0 → 6: 0–0                                 | 0, 0, 0; 0                                     | Flat     |
| D                   | Release → history event ms |       5.3 |      5.15 |      -0.15 |   -2.83% | 6: 4.9–6.1 → 6: 3.8–5.4                         | -0.35, -0.55, -0.3; -0.35                      | Improved |
| D                   | masks:coverage ms          |     15.72 |     14.23 |      -1.49 |   -9.49% | 6: 14.04–17.52 → 6: 13.23–19.02                 | +0.8, -3.84, +1.02; +0.8                       | Improved |
| D                   | edits:update ms            |      3.79 |      3.58 |      -0.21 |   -5.41% | 6: 3.24–5.38 → 6: 2.78–4.49                     | -0.68, -0.67, +0.05; -0.67                     | Improved |
| D                   | edits:get ms               |      0.43 |      0.19 |      -0.24 |  -55.74% | 6: 0.35–0.52 → 6: 0.17–0.3                      | -0.14, -0.24, -0.31; -0.24                     | Improved |
| D                   | preview:hdr ms             |      2.53 |       2.6 |      +0.07 |   +2.61% | 6: 2.39–2.71 → 6: 2.2–2.9                       | -0.09, +0.06, +0.19; +0.06                     | Worse    |
| Pressure 100 ms     | Blank samples              |        13 |        13 |          0 |       0% | 12: 12–13 → 12: 12–14                           | 0, 0, 0; 0                                     | Flat     |
| Pressure 100 ms     | elapsed ms                 |     102.9 |     103.4 |       +0.5 |   +0.49% | 12: 101.1–108.1 → 12: 101.2–107.9               | -0.15, +0.95, +0.65; +0.65                     | Worse    |
| Pressure 200 ms     | Blank samples              |        25 |        25 |          0 |       0% | 9: 25–25 → 9: 25–25                             | 0, 0, 0; 0                                     | Flat     |
| Pressure 200 ms     | elapsed ms                 |     202.6 |     202.7 |       +0.1 |   +0.05% | 9: 201.2–204.2 → 9: 202.3–203.4                 | +0.1, +0.4, +0.2; +0.2                         | Worse    |
| Pressure 300 ms     | Blank samples              |        37 |        37 |          0 |       0% | 9: 37–37 → 9: 37–37                             | 0, 0, 0; 0                                     | Flat     |
| Pressure 300 ms     | elapsed ms                 |     303.4 |     303.4 |          0 |       0% | 9: 301.8–305.3 → 9: 302.5–303.7                 | +0.1, -0.3, +0.2; +0.1                         | Flat     |
| Six pressure        | Last selection → native ms |    7593.1 |    7491.8 |     -101.3 |   -1.33% | 3: 7354.3–7722.1 → 3: 7300–7599.2               | -122.9, -293.1, +137.5; -122.9                 | Improved |
| partial-parent      | Early Fit ms               |     712.2 |     674.8 |      -37.4 |   -5.25% | 3: 697.4–713.8 → 3: 670.6–677.1                 | -43.2, -37.4, -20.3; -37.4                     | Improved |
| partial-parent      | Native ms                  |    7437.9 |    7152.9 |       -285 |   -3.83% | 3: 6949–7790.7 → 3: 7074.6–7372.1               | +423.1, -716.1, -285; -285                     | Improved |
| partial-parent      | No-Fit native ms           |    7439.6 |    7259.3 |     -180.3 |   -2.42% | 3: 7180.7–7492.9 → 3: 7152.6–7427.2             | +246.5, -340.3, -180.3; -180.3                 | Improved |
| WB fit              | Release → final ms         |     133.4 |       132 |       -1.4 |   -1.05% | 3: 131.2–134 → 3: 130–132.4                     | -1.6, -1.2, -1.4; -1.4                         | Improved |
| WB fit              | median input → frame ms    |    101.15 |     59.95 |      -41.2 |  -40.73% | 32: 91.3–125.4 → 64: 50–84.3                    | -39.75, -39.85, -49.4; -39.85                  | Improved |
| WB fit              | p95 input → frame ms       |     125.1 |      68.9 |      -56.2 |  -44.92% | 32: 91.3–125.4 → 64: 50–84.3                    | -56.7, -48.1, -56.3; -56.3                     | Improved |
| WB fit              | Live responses             |        29 |        61 |        +32 | +110.34% | 3: 9–10 → 3: 19–21                              | +11, +9, +12; +11                              | Improved |
| WB 1                | Release → final ms         |     117.5 |      18.4 |      -99.1 |  -84.34% | 3: 116.1–118.3 → 3: 16.2–18.8                   | -99.9, -101.3, -97.3; -99.9                    | Improved |
| WB 1                | median input → frame ms    |      61.9 |     34.25 |     -27.65 |  -44.67% | 55: 50.9–83.8 → 96: 27.7–49                     | -25.15, -34.1, -26.15; -26.15                  | Improved |
| WB 1                | p95 input → frame ms       |      78.8 |      36.3 |      -42.5 |  -53.93% | 55: 50.9–83.8 → 96: 27.7–49                     | -42.4, -41.9, -42.8; -42.4                     | Improved |
| WB 1                | Live responses             |        52 |        93 |        +41 |  +78.85% | 3: 16–19 → 3: 31–31                             | +14, +12, +15; +14                             | Improved |
| mcp-chain           | End of inputs ms           |  10049.58 |  10047.32 |      -2.26 |   -0.02% | 3: 10043.37–10049.61 → 3: 10045.39–10052.12     | +2.02, +2.54, -2.29; +2.02                     | Improved |
| mcp-chain           | Final wait ms              |   2845.41 |   3346.39 |    +500.98 |  +17.61% | 3: 2843.21–3351.51 → 3: 2830.98–3346.89         | -14.43, -5.12, +503.68; -5.12                  | Worse    |
| mcp-chain           | App median ms              |     21.77 |     25.14 |      +3.36 |  +15.43% | 66: 12.23–2267.79 → 66: 13.33–2023.84           | +2.69, +0.55, +4.17; +2.69                     | Worse    |
| mcp-chain           | App p95 ms                 |     65.63 |     66.54 |      +0.91 |   +1.39% | 66: 12.23–2267.79 → 66: 13.33–2023.84           | -0.9, +1.86, +0.52; +0.52                      | Worse    |
| Sequence SDR warm   | fileMs                     |    6974.7 |    5738.2 |    -1236.5 |  -17.73% | 3: 6709.3–7003.32 → 3: 5677.96–5807.28          | -971.1, -1296.74, -1196.04; -1196.04           | Improved |
| Sequence SDR warm   | sourcePreparationMs        |      0.25 |      0.24 |      -0.01 |   -3.18% | 3: 0.24–0.26 → 3: 0.24–0.25                     | -0.01, 0, -0.01; -0.01                         | Improved |
| Sequence SDR warm   | renditionMs                |   5190.94 |   3937.81 |   -1253.13 |  -24.14% | 3: 4926.29–5197.72 → 3: 3932.98–4241            | -988.49, -1257.96, -956.71; -988.49            | Improved |
| Sequence SDR warm   | resizeMs                   |   1076.62 |   1050.62 |        -26 |   -2.41% | 3: 1058.46–1095.32 → 3: 817.58–1059.24          | +0.78, -44.7, -259.04; -44.7                   | Improved |
| Sequence SDR warm   | sdrEncodeMs                |      9.01 |       9.1 |       +0.1 |   +1.06% | 3: 8.96–9.16 → 3: 9–12                          | +0.1, +3.04, -0.16; +0.1                       | Worse    |
| Sequence SDR warm   | validationAndWriteMs       |      1.76 |      1.39 |      -0.36 |  -20.73% | 3: 1.21–1.97 → 3: 1.07–1.57                     | -0.36, -0.4, -0.14; -0.36                      | Improved |
| Sequence SDR fresh  | fileMs                     |   7552.68 |   6297.36 |   -1255.32 |  -16.62% | 3: 7338.38–7595.48 → 3: 6236.82–6351.36         | -1201.31, -1101.56, -1298.12; -1201.31         | Improved |
| Sequence SDR fresh  | sourcePreparationMs        |     908.5 |    822.48 |     -86.03 |   -9.47% | 3: 903.54–954.16 → 3: 818.74–832.17             | -89.76, -121.99, -81.07; -89.76                | Improved |
| Sequence SDR fresh  | renditionMs                |   4623.41 |   3547.95 |   -1075.46 |  -23.26% | 3: 4616.97–4675.98 → 3: 3490.5–3621.62          | -1069.02, -1001.79, -1185.49; -1069.02         | Improved |
| Sequence SDR fresh  | resizeMs                   |   1062.51 |   1050.37 |     -12.14 |   -1.14% | 3: 815.41–1066.33 → 3: 860.48–1057.98           | -8.35, +45.07, -12.14; -8.35                   | Improved |
| Sequence SDR fresh  | sdrEncodeMs                |      8.74 |       8.9 |      +0.16 |   +1.83% | 3: 8.72–9.19 → 3: 8.73–9.17                     | +0.01, -0.29, +0.43; +0.01                     | Worse    |
| Sequence SDR fresh  | validationAndWriteMs       |      1.27 |      1.05 |      -0.21 |  -16.72% | 3: 1.11–1.92 → 3: 1.05–1.09                     | -0.06, -0.21, -0.83; -0.21                     | Improved |
| Active 16 Exposure  | active uploadBytes         |       256 |       256 |          0 |       0% | 3: 256–256 → 3: 256–272                         | 0, +16, 0; 0                                   | Flat     |
| Active 16 Exposure  | active bitmapBytes         |         0 |         0 |          0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                                     | Flat     |
| Active 16 Exposure  | refine uploadBytes         |     65552 |     65552 |          0 |       0% | 3: 65552–65552 → 3: 65552–65552                 | 0, 0, 0; 0                                     | Flat     |
| Active 16 Exposure  | refine bitmapBytes         |         0 |         0 |          0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                                     | Flat     |
| Neutral 16 Exposure | active uploadBytes         |     32960 |     32960 |          0 |       0% | 3: 32960–32976 → 3: 32960–32960                 | 0, 0, -16; 0                                   | Flat     |
| Neutral 16 Exposure | active bitmapBytes         |  25390208 |  25390208 |          0 |       0% | 3: 25390208–25390208 → 3: 25390208–25390208     | 0, 0, 0; 0                                     | Flat     |
| Neutral 16 Exposure | refine uploadBytes         |     98304 |     98304 |          0 |       0% | 3: 98304–98304 → 3: 98304–98304                 | 0, 0, 0; 0                                     | Flat     |
| Neutral 16 Exposure | refine bitmapBytes         |  25390208 |  25390208 |          0 |       0% | 3: 25390208–25390208 → 3: 25390208–25390208     | 0, 0, 0; 0                                     | Flat     |
| Texture 16 Exposure | active uploadBytes         |       320 |       304 |        -16 |      -5% | 3: 304–336 → 3: 288–320                         | -16, -32, 0; -16                               | Improved |
| Texture 16 Exposure | active bitmapBytes         |         0 |         0 |          0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                                     | Flat     |
| Texture 16 Exposure | refine uploadBytes         | 228544656 |  93675536 | -134869120 |  -59.01% | 3: 228544656–228544656 → 3: 93675520–93675536   | -134869136, -134869120, -134869120; -134869120 | Improved |
| Texture 16 Exposure | refine bitmapBytes         |  25390208 |         0 |  -25390208 |    -100% | 3: 25390208–25390208 → 3: 0–0                   | -25390208, -25390208, -25390208; -25390208     | Improved |
| C amount            | active uploadBytes         |         0 |         0 |          0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                                     | Flat     |
| C amount            | active bitmapBytes         |         0 |         0 |          0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                                     | Flat     |
| C amount            | refine uploadBytes         | 228524160 |  93634560 | -134889600 |  -59.03% | 3: 228524160–228524160 → 3: 93634560–93634560   | -134889600, -134889600, -134889600; -134889600 | Improved |
| C amount            | refine bitmapBytes         |  50780416 |         0 |  -50780416 |    -100% | 3: 50780416–50780416 → 3: 0–0                   | -50780416, -50780416, -50780416; -50780416     | Improved |
| 24 MP ×3            | active uploadBytes         |     20480 |         0 |     -20480 |    -100% | 3: 20480–20480 → 3: 0–0                         | -20480, -20480, -20480; -20480                 | Improved |
| 24 MP ×3            | active bitmapBytes         |         0 |         0 |          0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                                     | Flat     |
| 24 MP ×3            | refine uploadBytes         | 864000000 | 864020480 |     +20480 |       0% | 3: 864000000–864000000 → 3: 864020480–864020480 | +20480, +20480, +20480; +20480                 | Worse    |
| 24 MP ×3            | refine bitmapBytes         |         0 |         0 |          0 |      N/A | 3: 0–0 → 3: 0–0                                 | 0, 0, 0; 0                                     | Flat     |
| earlier Exposure    | Refine GL typed bytes      | 228524176 | 101585424 | -126938752 |  -55.55% | 3: 228524176–228524176 → 3: 101585408–101585424 | -126938752, -126938768, -126938752; -126938752 | Improved |
| later Exposure      | Refine GL typed bytes      | 228524176 |  19226640 | -209297536 |  -91.59% | 3: 228524176–228524176 → 3: 19226640–19226640   | -209297536, -209297536, -209297536; -209297536 | Improved |
| 24 MP ×1            | Refine GL typed bytes      | 864000000 | 864008192 |      +8192 |       0% | 3: 864000000–864000000 → 3: 864008192–864008192 | +8192, +8192, +8192; +8192                     | Worse    |
| 24 MP ×2            | Refine GL typed bytes      | 864000000 | 864016384 |     +16384 |       0% | 3: 864000000–864000000 → 3: 864016384–864016384 | +16384, +16384, +16384; +16384                 | Worse    |
| Texture 1 Exposure  | Refine GL typed bytes      | 228515984 |  93618176 | -134897808 |  -59.03% | 3: 228515968–228515984 → 3: 93618176–93618192   | -134897808, -134897776, -134897808; -134897808 | Improved |
| Texture 4 Exposure  | Refine GL typed bytes      | 228520080 |  93626384 | -134893696 |  -59.03% | 3: 228520080–228520080 → 3: 93626384–93626384   | -134893696, -134893696, -134893696; -134893696 | Improved |
| Texture 8 Exposure  | Refine GL typed bytes      | 228528272 |  93642768 | -134885504 |  -59.02% | 3: 228528256–228528272 → 3: 93642752–93642768   | -134885504, -134885504, -134885504; -134885504 | Improved |

### Inside an eight-mask cold open

These are ordinary production worker spans, not the isolated synthetic map comparison. Times are ms. The GPU processing and correction times can include the pre-readback Fit callback when there is no blur. With saved blur the Fit instead runs on post-Depth pixels. Neither these rows nor the separate mask/display counters above should be added together. The original worker did not report a separate blur span. Native write timing changed from the entire write to the remaining wait after concurrent hashing, so it is shown as two different counters.

| Workload and cache | Metric and unit                                | Before |  After |      Δ |     Δ % | N and min–max before → after        | Δ by pair; median              | Verdict        |
| ------------------ | ---------------------------------------------- | -----: | -----: | -----: | ------: | ----------------------------------- | ------------------------------ | -------------- |
| cold-fit           | DecoderOpen ms                                 |  16.14 |  15.15 |  -0.99 |  -6.11% | 3: 15.89–16.17 → 3: 14.58–16.47     | +0.58, -1.56, -1.01; -1.01     | Improved       |
| cold-fit           | Unpack ms                                      | 104.04 | 103.09 |  -0.94 |  -0.91% | 3: 101.47–105.94 → 3: 102.66–103.34 | -0.7, +1.19, -2.85; -0.7       | Improved       |
| cold-fit           | SensorSource ms                                |  29.81 |  28.38 |  -1.43 |   -4.8% | 3: 29.46–30.69 → 3: 27.72–28.59     | -0.86, -2.09, -2.31; -2.09     | Improved       |
| cold-fit           | CorrectionPlan ms                              |   8.46 |    7.7 |  -0.76 |  -9.01% | 3: 8.37–8.46 → 3: 7.51–7.89         | -0.76, -0.86, -0.57; -0.76     | Improved       |
| cold-fit           | GpuInitialize ms                               |  10.24 |   5.88 |  -4.36 | -42.54% | 3: 10.09–11.03 → 3: 5.48–6.44       | -5.54, -4.21, -3.81; -4.21     | Improved       |
| cold-fit           | GpuUpload ms                                   |   7.59 |   7.57 |  -0.02 |   -0.2% | 3: 7.48–8.3 → 3: 7.47–8.08          | +0.5, -0.73, 0; 0              | Improved       |
| cold-fit           | GpuProcessing ms                               | 555.75 | 530.49 | -25.26 |  -4.54% | 3: 546.15–570.91 → 3: 528.83–533.42 | -37.49, -26.92, -15.65; -26.92 | Improved       |
| cold-fit           | GpuCorrection ms                               |  85.87 |  92.18 |  +6.32 |  +7.36% | 3: 85.34–87.02 → 3: 89.16–102.37    | +6.32, +2.14, +17.03; +6.32    | Worse          |
| cold-fit           | GpuReadback ms                                 |  58.46 |  25.15 | -33.31 | -56.98% | 3: 57.55–59.01 → 3: 23.97–28.1      | -35.04, -32.4, -30.36; -32.4   | Improved       |
| cold-fit           | GpuReadbackMap ms                              |  19.57 |   4.66 | -14.91 | -76.19% | 3: 19.35–20.7 → 3: 4.34–7.01        | -15.23, -14.69, -13.69; -14.69 | Improved       |
| cold-fit           | GpuOrientationCopy ms                          |  34.06 |  20.12 | -13.94 | -40.92% | 3: 33.88–34.95 → 3: 19.36–20.78     | -15.59, -13.94, -13.1; -13.94  | Improved       |
| cold-fit           | FitSample ms                                   |   7.58 |   7.28 |   -0.3 |  -3.95% | 3: 7.49–7.72 → 3: 6.83–7.44         | -0.21, -0.89, -0.14; -0.21     | Improved       |
| cold-fit           | FitDetail ms                                   | 107.52 | 109.62 |   +2.1 |  +1.95% | 3: 103.14–111.61 → 3: 108.23–118.41 | -2, +0.72, +15.26; +0.72       | Worse          |
| cold-fit           | NativeWholeHash ms                             | 103.26 | 108.72 |  +5.46 |  +5.29% | 3: 102.47–103.28 → 3: 103.97–110.61 | +7.33, +5.46, +1.5; +5.46      | Worse          |
| cold-fit           | NativeStripHash ms                             | 103.21 | 104.62 |  +1.41 |  +1.36% | 3: 102.09–103.25 → 3: 104.44–104.71 | +1.37, +1.5, +2.35; +1.5       | Worse          |
| cold-fit           | Write ms                                       |  80.09 |      — |      — |     N/A | 3: 52.4–89.75 → —                   | —, —, —; —                     | Not comparable |
| cold-fit           | Remaining write wait ms                        |      — |   1.21 |      — |     N/A | — → 3: 0.8–1.27                     | —, —, —; —                     | Not comparable |
| cold-fit           | First vs native mean absolute RGB error, codes |   1.25 |   1.25 |      0 |      0% | 3: 1.25–1.25 → 3: 1.25–1.25         | 0, 0, 0; 0                     | Flat           |
| cold-fit-depth     | DecoderOpen ms                                 |  16.23 |  15.54 |  -0.69 |  -4.25% | 3: 15.7–16.27 → 3: 15.49–15.82      | -0.45, -0.21, -0.69; -0.45     | Improved       |
| cold-fit-depth     | Unpack ms                                      | 105.92 |  104.7 |  -1.21 |  -1.15% | 3: 104.29–106.6 → 3: 104.4–105.86   | +1.57, -1.51, -1.9; -1.51      | Improved       |
| cold-fit-depth     | SensorSource ms                                |  29.45 |  29.96 |  +0.51 |  +1.73% | 3: 29.14–30.04 → 3: 27.95–32.71     | -1.19, +2.67, +0.51; +0.51     | Worse          |
| cold-fit-depth     | CorrectionPlan ms                              |   8.23 |   7.59 |  -0.64 |  -7.79% | 3: 8.22–8.46 → 3: 7.38–8.45         | -1.08, +0.23, -0.64; -0.64     | Improved       |
| cold-fit-depth     | GpuInitialize ms                               |  10.33 |   5.91 |  -4.42 | -42.79% | 3: 10.33–10.33 → 3: 5.91–6.24       | -4.42, -4.09, -4.42; -4.42     | Improved       |
| cold-fit-depth     | GpuUpload ms                                   |   7.67 |   7.43 |  -0.24 |  -3.17% | 3: 7.48–9.31 → 3: 7.42–7.6          | -0.24, -1.9, +0.12; -0.24      | Improved       |
| cold-fit-depth     | GpuProcessing ms                               | 109.54 | 111.11 |  +1.57 |  +1.43% | 3: 107.67–110.42 → 3: 108.61–111.9  | -1.81, +2.36, +3.44; +2.36     | Worse          |
| cold-fit-depth     | GpuCorrection ms                               |  86.77 |  89.19 |  +2.42 |  +2.79% | 3: 85.11–88.43 → 3: 87.99–89.74     | +2.88, +0.77, +2.97; +2.88     | Worse          |
| cold-fit-depth     | GpuReadback ms                                 |  52.94 |  24.86 | -28.08 | -53.04% | 3: 52.68–55.03 → 3: 24.38–25.31     | -27.37, -30.17, -28.56; -28.56 | Improved       |
| cold-fit-depth     | GpuReadbackMap ms                              |  18.72 |   4.81 | -13.91 | -74.31% | 3: 18.24–18.96 → 3: 4.48–4.88       | -13.76, -13.84, -14.15; -13.84 | Improved       |
| cold-fit-depth     | GpuOrientationCopy ms                          |  29.42 |  19.63 |   -9.8 | -33.29% | 3: 29.1–29.52 → 3: 19.28–20.58      | -8.95, -9.8, -9.82; -9.8       | Improved       |
| cold-fit-depth     | Depth ms                                       |      — | 194.27 |      — |     N/A | — → 3: 186.94–195.56                | —, —, —; —                     | Not comparable |
| cold-fit-depth     | FitSample ms                                   |     38 |  49.47 | +11.47 | +30.19% | 3: 36.71–39.29 → 3: 47.52–51.88     | +12.76, +12.59, +9.52; +12.59  | Worse          |
| cold-fit-depth     | FitDetail ms                                   |  80.78 |  84.08 |   +3.3 |  +4.08% | 3: 77.71–83.61 → 3: 75.45–84.12     | +0.52, +3.3, -2.25; +0.52      | Worse          |
| cold-fit-depth     | NativeWholeHash ms                             | 104.71 | 105.64 |  +0.93 |  +0.88% | 3: 104.61–105.94 → 3: 104.81–110.73 | +0.09, -0.3, +6.12; +0.09      | Worse          |
| cold-fit-depth     | NativeStripHash ms                             | 103.44 | 105.35 |  +1.91 |  +1.85% | 3: 103.32–104.08 → 3: 103.07–110.06 | +1.27, -0.37, +6.73; +1.27     | Worse          |
| cold-fit-depth     | Write ms                                       |  63.78 |      — |      — |     N/A | 3: 41.88–89.7 → —                   | —, —, —; —                     | Not comparable |
| cold-fit-depth     | Remaining write wait ms                        |      — |  17.84 |      — |     N/A | — → 3: 0.66–288.78                  | —, —, —; —                     | Not comparable |
| cold-fit-depth     | First vs native mean absolute RGB error, codes |   2.99 |   2.99 |      0 |      0% | 3: 2.99–2.99 → 3: 2.99–2.99         | 0, 0, 0; 0                     | Flat           |

### Browsing provenance and pressure

In the three main-series laps on each arm, all 18 first views used a new worker Fit. During display transitions, three used new Fits and 15 used the provisional disk cache. All 18 returns and all 18 restarts per arm used the provisional cache, **not** an exact GPU hit. Every one of these 72 views per arm had preview histogram data. The separate eye comparisons above include exact GPU restorations. An eye reversal before native completion contributes to first-visible counts, not a fictional native time.

The larger pressure run used 1800×1063 content, a 1142×942 photo viewport and DPR 2. At 34,424,448 bytes per half-float backing, six distinct views do not fit the 96 MiB presentation budget. Each run selected ten times across six distinct files including a reversal. There were zero new matching views inside the 30 dwell intervals per arm. The final selection was then allowed to reach native detail. The blank rows count RAF observations. They are not dropped GPU jobs. No byte-accurate total of cancelled work or total speculative I/O can be inferred from them.

### Native ordered worker spans

Candidate-only elapsed ms, sampled after the gesture. These fields did not exist in the original binary. The parent span includes verification; composition includes GPU and host waits. Counts are medians, not separate workload timings. A missing span means unavailable, not zero.

| Control               | Parent | Compose | Write  | Hash   | Strip proof | Raster proof | Roots | Texture jobs | Prefix hit | Field hit |
| --------------------- | ------ | ------- | ------ | ------ | ----------- | ------------ | ----- | ------------ | ---------- | --------- |
| Texture 1 Exposure    | 40.35  | 126.97  | 38.05  | 42.26  | 99.51       | 393.41       | 1     | 1            | 0          | 1         |
| Texture 1 Saturation  | 39.57  | 132.53  | 35.63  | 42.45  | 99.75       | 395.06       | 1     | 1            | 0          | 1         |
| Texture 4 Exposure    | 39.43  | 153.49  | 38.74  | 42.5   | 100.4       | 400.07       | 4     | 1            | 0          | 1         |
| Texture 4 Saturation  | 39.8   | 150.66  | 46.29  | 42.32  | 101.2       | 405.52       | 4     | 1            | 0          | 1         |
| Texture 8 Exposure    | 39.55  | 176.43  | 41.48  | 42.42  | 100.76      | 417.07       | 8     | 1            | 0          | 1         |
| Texture 8 Saturation  | 40.1   | 175.68  | 38.83  | 42.47  | 99.83       | 414          | 8     | 1            | 0          | 1         |
| Texture 16 Exposure   | 39.58  | 222.05  | 53.38  | 42.29  | 101.04      | 413.04       | 16    | 1            | 0          | 1         |
| Texture 16 Saturation | 39.3   | 229.45  | 69.99  | 42.78  | 100.29      | 426.44       | 16    | 1            | 0          | 1         |
| C amount              | 40.82  | 161.99  | 35.48  | 42.21  | 100.79      | 423.85       | 4     | 1            | 0          | 1         |
| earlier Exposure      | 38.89  | 313.02  | 38.88  | 42.22  | 99.78       | 401.29       | 4     | 1            | 0          | 0         |
| earlier Saturation    | 39.08  | 316.25  | 35.85  | 42.46  | 99          | 405.48       | 4     | 1            | 0          | 0         |
| later Exposure        | 39.89  | 318.19  | 34.78  | 42.32  | 99.61       | 413.19       | 4     | 1            | 0          | 0         |
| later Saturation      | 39.44  | 322.11  | 37.25  | 42.13  | 100.31      | 410.47       | 4     | 1            | 0          | 0         |
| 24 MP ×1              | 143.95 | 945.45  | 150.14 | 156.8  | 364.28      | 1097.75      | 1     | 1            | 0          | 0         |
| 24 MP ×2              | 158.51 | 1556.69 | 195.91 | 157.8  | 360.76      | 1082.59      | 2     | 2            | 0          | 0         |
| 24 MP ×3              | 158.56 | 2198.94 | 174.72 | 156.26 | 361.17      | 1085.65      | 3     | 3            | 0          | 0         |

### Repeat browsing and cold-open controls

The six-file runs keep the same physical display, target policy, DPR and profile, but macOS negotiates changing HDR headroom. It began near 1.20 before ramping. During the main series it settled near 4.369 / 4.369, 4.369 / 3.998 and 3.998 / 4.414 (before / after). An entry from another headroom is a miss. The pooled six-file results above therefore describe the observed workflow, not an identical-target speedup. Additional consecutive pairs (`base-browseN`, `trial-browseN`) were run to isolate the target and to investigate slower native readiness without saved blur. No run was silently replaced.

| Pair    | Settled peak before → after | Exact output matches, first / return / restart | First median ms | Return median ms | Restart median ms | No blur native ms | No hint native ms |
| ------- | --------------------------- | ---------------------------------------------- | --------------- | ---------------- | ----------------- | ----------------- | ----------------- |
| g1      | 4.369 → 4.369               | 6 / 6 / 6                                      | 803.7 → 774     | 60.25 → 68.1     | 66.15 → 64.25     | 11854.4 → 11300.9 | 11161.8 → 10895.1 |
| g2      | 4.369 → 3.998               | 1 / 0 / 0                                      | 809.7 → 779.5   | 64.1 → 64.1      | 68.05 → 68.4      | 10851.9 → 11808.3 | 11148.9 → 11088.7 |
| g3      | 3.998 → 4.414               | 1 / 0 / 0                                      | 798.25 → 753.35 | 60.15 → 60.3     | 63.65 → 67.85     | 10838.6 → 11819   | 10843.8 → 11060.4 |
| browse1 | 4.414 → 4.414               | 6 / 6 / 6                                      | 808.9 → 759.75  | 60.15 → 67.5     | 61.5 → 66.15      | 11383.8 → —       | 11252.6 → —       |
| browse2 | 4.414 → 4.414               | 6 / 6 / 6                                      | 796.3 → 754.65  | 64.2 → 59.9      | 67.1 → 67.95      | 11835.7 → —       | 11193.9 → —       |
| browse3 | 4.414 → 4.414               | 6 / 6 / 6                                      | 800.9 → 754.4   | 63.8 → 59.65     | 63.4 → 67.8       | 10866.7 → —       | 10310 → —         |

- six-first: 4 whole laps with identical per-photo output (g1, browse1, browse2, browse3), 24 images per build. Median 802.95 → 763.55 ms (Δ -39.4 ms, -4.91%). Pair changes -29.7, -49.15, -41.65, -46.5 ms; median -44.07 ms.
- six-return: 4 whole laps with identical per-photo output (g1, browse1, browse2, browse3), 24 images per build. Median 60.3 → 63.7 ms (Δ 3.4 ms, 5.64%). Pair changes 7.85, 7.35, -4.3, -4.15 ms; median 1.6 ms.
- six-restart: 4 whole laps with identical per-photo output (g1, browse1, browse2, browse3), 24 images per build. Median 66 → 67.8 ms (Δ 1.8 ms, 2.73%). Pair changes -1.9, 4.65, 0.85, 4.4 ms; median 2.63 ms.

All six supplemental six-file laps passed. In contrast, the three supplemental candidate **cold** cases and all three immediate isolated retries failed the continuity assertion before emitting the cold record. A dash in those rows is not zero. Do not compare six baseline cold cases with three candidate cases. Only the complete main-series cold pairs enter the following statistics:

- No blur nativeMs: 3 per build. Median 10851.9 → 11808.3 ms (Δ 956.4 ms, 8.81%). Changes -553.5, 956.4, 980.4 ms; median 956.4 ms.
- No blur controlMs: 3 per build. Median 11148.9 → 11060.4 ms (Δ -88.5 ms, -0.79%). Changes -266.7, -60.2, 216.6 ms; median -60.2 ms.

**Why the cold assertion failed.** In the supplemental order, each candidate cold selection immediately followed the baseline’s physical HDR browsing test. Reversing the predecessor made the _baseline_ fail too. In separate diagnostics we logged the existing handoff phases and queried the actual display target at each transition. With stable SDR (`trial-monitora`, `base-monitora`), both passed with Display P3, generation 2 and reported headroom 1.20. With the HDR lap first (`trial-beforeb` → `base-monitorb`, `base-beforeb` → `trial-monitorb`), **both failed**. The selection, request and 1142×942 viewport stayed fixed, but SDR Display P3 generation 2, headroom 4.414, changed to SDR sRGB generation 3, headroom 1. The old Fit and its histogram became invalid. Neither visible canvas was present for about 3.14 s before and 3.76 s after in those two diagnostics, until the new-target native result arrived. These are single phase intervals, not a paired latency estimate. The old-target surface was not reauthorized to hide the failure. There is still a real blank on this transition; the stable-target results do not cover it.

### Separating native publication from assertion latency

First, three isolated SDR pairs in reverse arm order (`trial-coldN`, then `base-coldN`) with the unchanged cold observer and no intervening HDR browsing. All six cases passed. Medians, three observations per arm. The first-view improvement repeated but the reported native delay still had mixed signs.

| Recipe   | Milestone, ms           |  Before |   After |  Δ ms |    Δ % | Range before → after              | Δ by pair; median              |
| -------- | ----------------------- | ------: | ------: | ----: | -----: | --------------------------------- | ------------------------------ |
| cold-fit | First edited view       |   839.9 |   790.3 | -49.6 | -5.91% | 828.7–851.4 → 782.1–813.5         | -38.4, -37.9, -57.8; -38.4     |
| cold-fit | Native after assertions | 11373.5 | 11828.9 | 455.4 |     4% | 11366.7–12374 → 11326.7–11841.1   | 467.6, 462.2, -1047.3; 462.2   |
| cold-fit | No Fit after RAF        |   11273 |   11018 |  -255 | -2.26% | 10054.8–11444.1 → 10843.5–11246.5 | -429.5, 1191.7, -426.1; -426.1 |

The original Fit-side `nativeMs` is taken after Playwright resolves several assertions. The no-hint `controlMs` instead uses the next animation frame. A locator can back off between checks. Their difference is **not** a pure measure of the cost of enabling Fit. In a separate test-only follow-up, `checkColdFit` also reads the same `nativeEditingReadyAt` from each completed normal presenter, measured against that selection’s own start. This is native publication, not scanout. Read the confirmed source, revision, target, serial and worker counters after the timed interval. The tests still require the original handoff sequence, pixel, hash and no-hint assertions. No original timing was replaced.

Three further alternating pairs (`base-readyN`, then `trial-readyN`) on unchanged binaries. Both recipes include the same eight masks within each pair, but different mask settings **between** recipes. Do not subtract the two rows to estimate the cost of blur. Preparation includes upstream work. Composition is only available from a matching candidate diagnostics record. Three samples per available cell.

| Recipe         | Milestone, ms                   |   Before |   After |    Δ ms |     Δ % | Range before → after                | Δ by pair; median                 |
| -------------- | ------------------------------- | -------: | ------: | ------: | ------: | ----------------------------------- | --------------------------------- |
| cold-fit       | First edited view               |    840.3 |   787.4 |   -52.9 |   -6.3% | 833.5–851 → 777.4–800.3             | -40, -63.6, -56.1; -56.1          |
| cold-fit       | Native after assertions         |  11865.1 | 11829.4 |   -35.7 |   -0.3% | 11851.5–11927 → 11792–11869.5       | -135, -35.7, 18; -35.7            |
| cold-fit       | No Fit after RAF                |    10908 |   10928 |      20 |   0.18% | 9957.8–11119.4 → 9937.4–11020.3     | -1182, 20, 1062.5; 20             |
| cold-fit       | Fit: native publication         |  11783.1 | 11443.1 |    -340 |  -2.89% | 11410.8–11842.1 → 11341.9–11531.1   | -500.2, 120.3, -340; -340         |
| cold-fit       | Fit: preparation                | 10156.17 | 9845.75 | -310.42 |  -3.06% | 9824.94–10176.27 → 9714.44–10056.13 | -441.73, 231.19, -330.52; -330.52 |
| cold-fit       | Fit: ordered composition        |        — | 3040.52 |       — |     N/A | — → 3036.94–3075.17                 | —, —, —; —                        |
| cold-fit       | No Fit: native publication      |  10898.5 |   10916 |    17.5 |   0.16% | 9948.1–11110.6 → 9929.4–11012.5     | -1181.2, 17.5, 1064.4; 17.5       |
| cold-fit       | No Fit: preparation             |  9437.91 | 9543.85 |  105.94 |   1.12% | 8499.01–9663.29 → 8514.09–9591.02   | -1149.2, 105.94, 1092.01; 105.94  |
| cold-fit       | No Fit: ordered composition     |        — | 3108.15 |       — |     N/A | — → 3103.16–3146.74                 | —, —, —; —                        |
| cold-fit       | Locator delay after publication |     84.9 |   426.4 |   341.5 | 402.24% | 68.4–454.3 → 298.3–450.1            | 365.2, -156, 358; 358             |
| cold-fit-depth | First edited view               |   1016.9 |   942.2 |   -74.7 |  -7.35% | 1008.8–1021.2 → 938.8–946.4         | -66.6, -78.1, -74.8; -74.8        |
| cold-fit-depth | Native after assertions         |   7972.2 |  7392.7 |  -579.5 |  -7.27% | 7952.3–8470.6 → 7380.4–7906.6       | -45.7, -579.5, -1090.2; -579.5    |
| cold-fit-depth | No Fit after RAF                |     7491 |  7348.4 |  -142.6 |   -1.9% | 6958.6–7698.3 → 6941.2–7457.7       | -33.3, -17.4, -349.9; -33.3       |
| cold-fit-depth | Fit: native publication         |   7877.1 |  7169.7 |  -707.4 |  -8.98% | 7470.6–8212.7 → 7111.6–7871.8       | -5.3, -359, -1043; -359           |
| cold-fit-depth | Fit: preparation                |  6915.66 | 6352.79 | -562.87 |  -8.14% | 6494.39–7236.54 → 6290.37–7050.19   | 134.53, -204.02, -883.75; -204.02 |
| cold-fit-depth | Fit: ordered composition        |        — | 1162.13 |       — |     N/A | — → 1127.33–1173.87                 | —, —, —; —                        |
| cold-fit-depth | No Fit: native publication      |   7458.2 |  7340.9 |  -117.3 |  -1.57% | 6951–7675.2 → 6918.3–7431.2         | -27, -32.7, -334.3; -32.7         |
| cold-fit-depth | No Fit: preparation             |  6565.39 | 6557.93 |   -7.46 |  -0.11% | 6051.8–6787.18 → 6157.98–6665       | 99.61, 106.18, -229.26; 99.61     |
| cold-fit-depth | No Fit: ordered composition     |        — | 1195.26 |       — |     N/A | — → 1192.65–1196.04                 | —, —, —; —                        |
| cold-fit-depth | Locator delay after publication |    257.9 |   210.7 |   -47.2 |  -18.3% | 75.2–501.6 → 34.8–281.1             | -40.4, -220.5, -47.2; -47.2       |

All 12 follow-up cases passed. All 24 publications were normal, serial 1 on SDR Display P3 at peak 1. The source hash matched across arms for each recipe. The prepared key, parent, candidate and union hashes and the native crop had to match the no-hint run **within the same catalog**. The saved-blur key varies across catalogs: the authored strokes use fresh UUIDs. It is not a cross-run pixel witness.

The common clock does not reproduce a consistent 956 ms regression without blur. The three direct differences are −500, +120 and −340 ms. The candidate still takes 11.44 s to become editable, and its original locator observation lagged publication by 298–450 ms in these runs. With saved blur, the native milestone improved in all three pairs, by just 5 ms in one of them. The 500 ms first-view goal is still missed.

The earlier picture has a cost. Subtracting no-hint publication from Fit publication **within each run**, the no-blur differences were +732, +512, +1835 ms before and +1413, +615, +431 ms after. With blur they were +419, +520, +538 ms before and +441, +193, −171 ms after. Fit wins seconds of viewing time, not seconds of native processing time. That trade-off is why the attempted expansion to less expensive recipes was rejected.

### Independent benchmarks

The following are separate registered invocations, not the three gesture pairs. For singleton measurements, the change in the reported statistics is the only paired delta. No confidence interval is implied. Smaller is better for time and memory. Child timings can overlap and are not additive.

| Workload and cache           | Metric and unit       |   Before |    After |       Δ |     Δ % | Before → after N: min–max                   | Verdict               |
| ---------------------------- | --------------------- | -------: | -------: | ------: | ------: | ------------------------------------------- | --------------------- |
| Preview legacy               | Median ms             |  2297.17 |     2311 |  +13.82 |   +0.6% | 4: 2283.47–2378.91 → 4: 2303.26–2319.89     | Higher                |
| Preview cpu                  | Median ms             |    44099 | 43370.42 | -728.58 |  -1.65% | 4: 43919.24–44835.04 → 4: 43153.85–43462.79 | 15% pass              |
| Preview gpu                  | Median ms             |   2836.8 |  1886.82 | -949.98 | -33.49% | 4: 2606.63–2877.82 → 4: 1873.64–2494.61     | 15% pass              |
| Preview cpu-corrected        | Median ms             | 43546.13 | 43421.48 | -124.64 |  -0.29% | 4: 43397.19–44867.93 → 4: 43152.8–43830.21  | Lower                 |
| Preview gpu-corrected        | Median ms             |  2497.53 |  1757.15 | -740.38 | -29.64% | 4: 2401.2–2626.87 → 4: 1720.32–1788.31      | Lower                 |
| Preview legacy-cached        | Median ms             |     16.8 |     16.7 |    -0.1 |   -0.6% | 32: 11.4–24.7 → 32: 8.6–19.5                | Lower                 |
| Preview cpu-cached           | Median ms             |     16.7 |     16.8 |    +0.1 |   +0.6% | 32: 15–20.2 → 32: 14.7–20.6                 | Higher                |
| Preview gpu-cached           | Median ms             |    13.35 |     13.3 |   -0.05 |  -0.37% | 32: 10.9–15.8 → 32: 9–17.7                  | Lower                 |
| Preview cpu-corrected-cached | Median ms             |    16.75 |     16.7 |   -0.05 |   -0.3% | 32: 16.4–19.5 → 32: 14.7–20.5               | Lower                 |
| Preview gpu-corrected-cached | Median ms             |     13.2 |     13.3 |    +0.1 |  +0.76% | 32: 8.6–17.5 → 32: 7.5–17.2                 | Higher                |
| HDR navigation #1            | panP95Ms              |     18.1 |     18.6 |    +0.5 |  +2.76% | 1: 18.1–18.1 → 1: 18.6–18.6                 | Higher                |
| HDR navigation #1            | zoomP95Ms             |     18.1 |     18.3 |    +0.2 |   +1.1% | 1: 18.1–18.1 → 1: 18.3–18.3                 | Higher                |
| HDR pointer lock #2          | p95Ms                 |     17.4 |     18.8 |    +1.4 |  +8.05% | 1: 17.4–17.4 → 1: 18.8–18.8                 | Higher                |
| HDR horizontal warm #3       | p95Ms                 |       15 |       15 |       0 |      0% | 1: 15–15 → 1: 15–15                         | Flat                  |
| HDR horizontal warm #3       | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat                  |
| HDR horizontal warm #3       | refinementMs          |     16.5 |     16.5 |       0 |      0% | 1: 16.5–16.5 → 1: 16.5–16.5                 | Flat                  |
| HDR vertical warm #4         | p95Ms                 |     15.2 |       16 |    +0.8 |  +5.26% | 1: 15.2–15.2 → 1: 16–16                     | Higher                |
| HDR vertical warm #4         | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat                  |
| HDR vertical warm #4         | refinementMs          |     16.4 |     16.4 |       0 |      0% | 1: 16.4–16.4 → 1: 16.4–16.4                 | Flat                  |
| HDR drag warm #5             | p95Ms                 |     19.6 |     15.7 |    -3.9 |  -19.9% | 1: 19.6–19.6 → 1: 15.7–15.7                 | Lower                 |
| HDR drag warm #5             | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat                  |
| HDR drag warm #5             | refinementMs          |     16.7 |     16.7 |       0 |      0% | 1: 16.7–16.7 → 1: 16.7–16.7                 | Flat                  |
| HDR horizontal cold #6       | p95Ms                 |     22.2 |     24.4 |    +2.2 |  +9.91% | 1: 22.2–22.2 → 1: 24.4–24.4                 | Higher                |
| HDR horizontal cold #6       | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat                  |
| HDR horizontal cold #6       | refinementMs          |     17.2 |     16.5 |    -0.7 |  -4.07% | 1: 17.2–17.2 → 1: 16.5–16.5                 | Lower                 |
| HDR vertical cold #7         | p95Ms                 |       22 |     18.7 |    -3.3 |    -15% | 1: 22–22 → 1: 18.7–18.7                     | Lower                 |
| HDR vertical cold #7         | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat                  |
| HDR vertical cold #7         | refinementMs          |     16.6 |     16.6 |       0 |      0% | 1: 16.6–16.6 → 1: 16.6–16.6                 | Flat                  |
| HDR drag cold #8             | p95Ms                 |     33.1 |     19.2 |   -13.9 | -41.99% | 1: 33.1–33.1 → 1: 19.2–19.2                 | Lower                 |
| HDR drag cold #8             | presentationShortfall |        0 |        0 |       0 |     N/A | 1: 0–0 → 1: 0–0                             | Flat                  |
| HDR drag cold #8             | refinementMs          |     16.7 |     17.3 |    +0.6 |  +3.59% | 1: 16.7–16.7 → 1: 17.3–17.3                 | Higher                |
| Adjustment exposure          | p95 ms                |     94.8 |     51.7 |   -43.1 | -45.46% | 1: 94.8–94.8 → 1: 51.7–51.7                 | See eligibility below |

### Full-size HDR export

Quality 100 original size, native encoder, no resizing or output sharpening in this workload. Ten files per series per build when complete. File p95 is nearest-rank; other rows are medians. `processMs` includes preparation and the worker; worker startup uses Node process age at job entry and is not the same as the parent’s OS spawn interval. `gpuMemoryBytes` is a logical allocation estimate. Encoder peak is process RSS, not system or GPU memory.

| Workload and cache         | Metric and unit      |  Before |   After |        Δ |     Δ % | Before → after N: min–max                 | Verdict    |
| -------------------------- | -------------------- | ------: | ------: | -------: | ------: | ----------------------------------------- | ---------- |
| fresh-workers              | File p95 ms          | 4756.65 | 4896.75 |   +140.1 |  +2.95% | 10: 4197.95–4756.65 → 10: 3087.21–4896.75 | ≤4000 FAIL |
| fresh-workers              | File median ms       | 4235.81 | 3105.11 | -1130.69 | -26.69% | 10: 4197.95–4756.65 → 10: 3087.21–4896.75 | Lower      |
| fresh-workers              | sourcePreparationMs  |  717.47 |     607 |  -110.47 |  -15.4% | 10: 689.94–785.61 → 10: 598.32–609.71     | Lower      |
| fresh-workers              | sourceValidationMs   |    9.84 |    9.78 |    -0.06 |  -0.56% | 10: 9.58–16.01 → 10: 9.32–12.16           | Lower      |
| fresh-workers              | workerSpawnMs        |       — |    0.82 |        — |     N/A | — → 10: 0.73–0.87                         | No pair    |
| fresh-workers              | workerStartupMs      |       — |   68.89 |        — |     N/A | — → 10: 65.76–70.95                       | No pair    |
| fresh-workers              | processMs            | 4058.58 |  2956.6 | -1101.98 | -27.15% | 10: 4031.25–4583.81 → 10: 2933–4732.55    | Lower      |
| fresh-workers              | workerMs             | 3257.61 | 2258.54 |  -999.07 | -30.67% | 10: 3218.61–3709.97 → 10: 2244.49–4038.58 | Lower      |
| fresh-workers              | renditionMs          | 2146.15 | 1069.48 | -1076.67 | -50.17% | 10: 2138.67–2382.31 → 10: 1059.04–2463.14 | Lower      |
| fresh-workers              | gpuInitializeMs      |   68.82 |    57.5 |   -11.32 | -16.45% | 10: 67.28–301.42 → 10: 56.52–1454.23      | Lower      |
| fresh-workers              | gpuTilesMs           | 1903.02 |  823.69 | -1079.34 | -56.72% | 10: 1899.67–1960.05 → 10: 817.74–849      | Lower      |
| fresh-workers              | gpuPackingMs         |  159.01 |  174.53 |   +15.52 |  +9.76% | 10: 157.63–175.16 → 10: 163.87–176.96     | Higher     |
| fresh-workers              | resizeMs             |    0.02 |    0.02 |        0 |  +5.31% | 10: 0.02–0.02 → 10: 0.02–0.02             | Flat       |
| fresh-workers              | outputSharpeningMs   |       0 |       0 |        0 |     N/A | 10: 0–0 → 10: 0–0                         | Flat       |
| fresh-workers              | metadataMs           |  147.83 |   189.7 |   +41.88 | +28.33% | 10: 145.4–151.13 → 10: 178.34–197.94      | Higher     |
| fresh-workers              | sdrEncodeMs          |  419.67 |   418.5 |    -1.17 |  -0.28% | 10: 411.08–421.44 → 10: 413.95–427.82     | Lower      |
| fresh-workers              | hdrEncodeMs          |  1047.1 | 1017.69 |    -29.4 |  -2.81% | 10: 1016.4–1267.07 → 10: 1007.58–1408.29  | Lower      |
| fresh-workers              | primaryValidationMs  |   23.44 |   23.09 |    -0.35 |   -1.5% | 10: 22.5–23.95 → 10: 22.1–23.53           | Lower      |
| fresh-workers              | validationAndWriteMs |   37.35 |   36.98 |    -0.37 |     -1% | 10: 36.31–42.67 → 10: 35.86–37.77         | Lower      |
| fresh-workers              | publicationMs        |  113.36 |  108.76 |     -4.6 |  -4.06% | 10: 103.85–158.55 → 10: 103.89–133.77     | Lower      |
| fresh-workers              | GPU plan MiB         |  387.87 |  387.87 |        0 |      0% | 10: 387.87–387.87 → 10: 387.87–387.87     | Flat       |
| fresh-workers              | Encoder peak MiB     |  986.09 |  986.07 |    -0.02 |      0% | 10: 986.05–986.22 → 10: 986.03–986.2      | Lower      |
| subsequent                 | File p95 ms          | 4281.27 | 3143.25 | -1138.02 | -26.58% | 10: 4199.66–4281.27 → 10: 3105.87–3143.25 | ≤4000 pass |
| subsequent                 | File median ms       |  4236.4 | 3127.25 | -1109.16 | -26.18% | 10: 4199.66–4281.27 → 10: 3105.87–3143.25 | Lower      |
| subsequent                 | sourcePreparationMs  |  706.37 |  615.62 |   -90.75 | -12.85% | 10: 698.69–744.3 → 10: 607.37–622.07      | Lower      |
| subsequent                 | sourceValidationMs   |    9.57 |   10.06 |    +0.48 |  +5.06% | 10: 9.33–12.08 → 10: 9.48–11.84           | Higher     |
| subsequent                 | workerSpawnMs        |       — |    0.83 |        — |     N/A | — → 10: 0.75–0.96                         | No pair    |
| subsequent                 | workerStartupMs      |       — |   70.06 |        — |     N/A | — → 10: 68.77–72.53                       | No pair    |
| subsequent                 | processMs            | 4070.94 | 2973.36 | -1097.58 | -26.96% | 10: 4044.8–4115.37 → 10: 2963.64–3003.6   | Lower      |
| subsequent                 | workerMs             | 3261.79 |  2267.1 |  -994.68 |  -30.5% | 10: 3237.49–3319 → 10: 2260.53–2285.03    | Lower      |
| subsequent                 | renditionMs          | 2149.72 | 1070.77 | -1078.95 | -50.19% | 10: 2138.92–2163.1 → 10: 1056.44–1081.77  | Lower      |
| subsequent                 | gpuInitializeMs      |   70.44 |   58.46 |   -11.97 |    -17% | 10: 68.64–72.31 → 10: 57.06–60.4          | Lower      |
| subsequent                 | gpuTilesMs           | 1905.86 |  825.09 | -1080.77 | -56.71% | 10: 1895.4–1915.51 → 10: 819.76–832.03    | Lower      |
| subsequent                 | gpuPackingMs         |  160.31 |  174.36 |   +14.06 |  +8.77% | 10: 159.52–164.52 → 10: 164.05–179.29     | Higher     |
| subsequent                 | resizeMs             |    0.02 |    0.02 |        0 |  -0.81% | 10: 0.02–0.02 → 10: 0.02–0.02             | Flat       |
| subsequent                 | outputSharpeningMs   |       0 |       0 |        0 |     N/A | 10: 0–0 → 10: 0–0                         | Flat       |
| subsequent                 | metadataMs           |  148.15 |   191.1 |   +42.94 | +28.99% | 10: 146.88–153.34 → 10: 183.44–193.47     | Higher     |
| subsequent                 | sdrEncodeMs          |   421.8 |  421.34 |    -0.46 |  -0.11% | 10: 418.6–423 → 10: 418.2–423.5           | Lower      |
| subsequent                 | hdrEncodeMs          | 1050.47 | 1024.16 |   -26.31 |   -2.5% | 10: 1026.88–1094.61 → 10: 1011.66–1037.35 | Lower      |
| subsequent                 | primaryValidationMs  |   23.85 |   23.75 |    -0.11 |  -0.45% | 10: 23.55–24.34 → 10: 23.43–25.36         | Lower      |
| subsequent                 | validationAndWriteMs |    38.5 |   37.72 |    -0.78 |  -2.02% | 10: 36.86–40.22 → 10: 36.72–39.73         | Lower      |
| subsequent                 | publicationMs        |   101.2 |  110.47 |    +9.27 |  +9.16% | 10: 96.8–111.47 → 10: 100.19–114.78       | Higher     |
| subsequent                 | GPU plan MiB         |  387.87 |  387.87 |        0 |      0% | 10: 387.87–387.87 → 10: 387.87–387.87     | Flat       |
| subsequent                 | Encoder peak MiB     |  986.05 |  986.03 |    -0.02 |      0% | 10: 986.05–986.22 → 10: 986.03–986.2      | Lower      |
| warm-working-source        | File p95 ms          | 3941.48 | 3945.56 |    +4.07 |   +0.1% | 10: 3701.6–3941.48 → 10: 2731.3–3945.56   | Diagnostic |
| warm-working-source        | File median ms       | 3726.15 | 2776.82 |  -949.33 | -25.48% | 10: 3701.6–3941.48 → 10: 2731.3–3945.56   | Lower      |
| warm-working-source        | sourcePreparationMs  |    0.16 |    0.16 |        0 |  -0.91% | 10: 0.16–0.21 → 10: 0.15–0.22             | Flat       |
| warm-working-source        | sourceValidationMs   |  267.37 |  266.59 |    -0.78 |  -0.29% | 10: 263.86–274.55 → 10: 262.92–268.33     | Lower      |
| warm-working-source        | workerSpawnMs        |       — |    1.66 |        — |     N/A | — → 10: 1.59–1.71                         | No pair    |
| warm-working-source        | workerStartupMs      |       — |   70.44 |        — |     N/A | — → 10: 68.14–73.86                       | No pair    |
| warm-working-source        | processMs            | 3342.94 |  2368.2 |  -974.74 | -29.16% | 10: 3318.41–3543.47 → 10: 2352.02–3552.82 | Lower      |
| warm-working-source        | workerMs             | 3250.13 | 2276.41 |  -973.72 | -29.96% | 10: 3226.09–3449.11 → 10: 2262–3455.66    | Lower      |
| warm-working-source        | renditionMs          | 2148.91 | 1078.45 | -1070.46 | -49.81% | 10: 2141.14–2333.38 → 10: 1064.19–2242.61 | Lower      |
| warm-working-source        | gpuInitializeMs      |   70.35 |   58.98 |   -11.37 | -16.16% | 10: 69.03–253.41 → 10: 57.91–1220.25      | Lower      |
| warm-working-source        | gpuTilesMs           | 1903.49 |  829.64 | -1073.85 | -56.41% | 10: 1900.97–1906.48 → 10: 822.95–833.1    | Lower      |
| warm-working-source        | gpuPackingMs         |  160.17 |  174.64 |   +14.47 |  +9.04% | 10: 157.05–169.02 → 10: 169.17–178.01     | Higher     |
| warm-working-source        | resizeMs             |    0.02 |    0.02 |        0 |  +1.18% | 10: 0.02–0.02 → 10: 0.02–0.02             | Flat       |
| warm-working-source        | outputSharpeningMs   |       0 |       0 |        0 |     N/A | 10: 0–0 → 10: 0–0                         | Flat       |
| warm-working-source        | metadataMs           |  148.11 |  179.69 |   +31.58 | +21.32% | 10: 146.36–148.96 → 10: 177.28–191.69     | Higher     |
| warm-working-source        | sdrEncodeMs          |  421.28 |  420.99 |    -0.29 |  -0.07% | 10: 418.16–424.26 → 10: 418.68–425.97     | Lower      |
| warm-working-source        | hdrEncodeMs          | 1031.01 | 1019.75 |   -11.27 |  -1.09% | 10: 1017.69–1089.09 → 10: 1016.09–1264.77 | Lower      |
| warm-working-source        | primaryValidationMs  |   23.66 |   23.66 |        0 |  +0.01% | 10: 23.45–25.06 → 10: 23.25–25.11         | Flat       |
| warm-working-source        | validationAndWriteMs |   37.46 |   37.15 |    -0.31 |  -0.82% | 10: 36.81–38.59 → 10: 36.79–38.59         | Lower      |
| warm-working-source        | publicationMs        |  104.51 |  122.27 |   +17.75 | +16.98% | 10: 95.55–118.46 → 10: 100.95–128.7       | Higher     |
| warm-working-source        | GPU plan MiB         |  387.87 |  387.87 |        0 |      0% | 10: 387.87–387.87 → 10: 387.87–387.87     | Flat       |
| warm-working-source        | Encoder peak MiB     |  986.05 |  986.05 |    +0.01 |      0% | 10: 986.03–986.22 → 10: 986.03–986.2      | Higher     |
| retained-preparation-retry | File p95 ms          |  4637.4 | 3637.89 |  -999.51 | -21.55% | 10: 4485.43–4637.4 → 10: 3426.03–3637.89  | Diagnostic |
| retained-preparation-retry | File median ms       | 4510.07 | 3469.24 | -1040.83 | -23.08% | 10: 4485.43–4637.4 → 10: 3426.03–3637.89  | Lower      |
| retained-preparation-retry | sourcePreparationMs  |  258.59 |  255.62 |    -2.97 |  -1.15% | 10: 254.05–265.38 → 10: 249.13–260.06     | Lower      |
| retained-preparation-retry | sourceValidationMs   |   21.62 |   21.01 |     -0.6 |   -2.8% | 10: 18.32–25.33 → 10: 18.58–24.78         | Lower      |
| retained-preparation-retry | workerSpawnMs        |       — |     1.4 |        — |     N/A | — → 10: 1.33–1.47                         | No pair    |
| retained-preparation-retry | workerStartupMs      |       — |   70.52 |        — |     N/A | — → 10: 68.02–72.99                       | No pair    |
| retained-preparation-retry | processMs            | 3600.78 |  2664.5 |  -936.28 |    -26% | 10: 3580.82–3683.28 → 10: 2630.23–2791.46 | Lower      |
| retained-preparation-retry | workerMs             | 3247.26 | 2314.52 |  -932.74 | -28.72% | 10: 3234.36–3331.91 → 10: 2286.78–2443.99 | Lower      |
| retained-preparation-retry | renditionMs          | 2147.55 | 1075.31 | -1072.24 | -49.93% | 10: 2142.32–2157.91 → 10: 1056.36–1082.57 | Lower      |
| retained-preparation-retry | gpuInitializeMs      |   70.08 |   58.34 |   -11.74 | -16.75% | 10: 68.41–71.64 → 10: 56.73–60.11         | Lower      |
| retained-preparation-retry | gpuTilesMs           | 1903.42 |  830.17 | -1073.25 | -56.39% | 10: 1900.86–1909.13 → 10: 821.49–836.7    | Lower      |
| retained-preparation-retry | gpuPackingMs         |  159.99 |  173.51 |   +13.52 |  +8.45% | 10: 158.13–168.08 → 10: 162.17–178.66     | Higher     |
| retained-preparation-retry | resizeMs             |    0.02 |    0.02 |        0 |  +1.26% | 10: 0.02–0.03 → 10: 0.02–0.02             | Flat       |
| retained-preparation-retry | outputSharpeningMs   |       0 |       0 |        0 |     N/A | 10: 0–0 → 10: 0–0                         | Flat       |
| retained-preparation-retry | metadataMs           |  148.42 |  184.11 |   +35.69 | +24.05% | 10: 146.41–149.28 → 10: 175.73–194.62     | Higher     |
| retained-preparation-retry | sdrEncodeMs          |   420.3 |  419.42 |    -0.88 |  -0.21% | 10: 417.58–422.64 → 10: 415.51–424.08     | Lower      |
| retained-preparation-retry | hdrEncodeMs          | 1034.83 | 1069.58 |   +34.75 |  +3.36% | 10: 1024.21–1127.36 → 10: 1031.47–1198.63 | Higher     |
| retained-preparation-retry | primaryValidationMs  |   23.59 |   23.63 |    +0.04 |  +0.16% | 10: 23.39–24.33 → 10: 23.48–25.12         | Higher     |
| retained-preparation-retry | validationAndWriteMs |   37.94 |   37.23 |    -0.71 |  -1.87% | 10: 37.02–45.01 → 10: 36.71–38.93         | Lower      |
| retained-preparation-retry | publicationMs        |  104.91 |  111.79 |    +6.88 |  +6.56% | 10: 97.45–120.76 → 10: 103.82–144.51      | Higher     |
| retained-preparation-retry | GPU plan MiB         |  387.87 |  387.87 |        0 |      0% | 10: 387.87–387.87 → 10: 387.87–387.87     | Flat       |
| retained-preparation-retry | Encoder peak MiB     |  986.22 |  986.04 |    -0.18 |  -0.02% | 10: 986.09–986.22 → 10: 986.03–986.2      | Lower      |

### Registered evidence ledger

Run IDs locate invocations, not permanent public artifacts. Exit 2 is incomplete. Repeated cheap checks are not additional distinct tests. Durations in seconds include the registered runner’s stages; isolated reruns are separate.

| Label                 | Run ID                                    | Seconds | Passed | Failed | Skipped | Interrupted | Exit |
| --------------------- | ----------------------------------------- | ------: | -----: | -----: | ------: | ----------: | ---: |
| base-nav              | 2026-12-22T12-33-43.663Z-check-fzGTxu     |  614.88 |   1206 |      0 |      36 |           0 |    2 |
| base-hdr-slider       | 2026-12-22T12-43-58.747Z-benchmark-2bID14 |   65.43 |   1178 |      1 |      36 |           0 |    1 |
| base-hdr-interaction  | 2026-12-22T12-45-13.743Z-benchmark-Ixkecp |   73.91 |   1181 |      0 |      36 |           0 |    2 |
| base-exposure         | 2026-12-22T12-46-27.842Z-benchmark-GdZLyC |   14.26 |      0 |      1 |       0 |           0 |    1 |
| base-temperature      | 2026-12-22T12-46-53.204Z-benchmark-pmIY7w |   37.78 |      0 |      1 |       0 |           0 |    1 |
| base-export           | 2026-12-22T12-48-05.701Z-benchmark-Lg2F3P |  177.78 |      1 |      1 |       0 |           0 |    1 |
| base-preview          | 2026-12-22T12-52-30.909Z-benchmark-YtXqs1 |  392.94 |      0 |      1 |       0 |           0 |    1 |
| final-check           | 2026-12-22T13-55-06.265Z-check-2yKYik     |   52.97 |   1184 |      0 |      36 |           0 |    2 |
| measured-check        | 2026-12-22T14-43-06.254Z-check-9JtCj1     |   53.36 |   1184 |      0 |      36 |           0 |    2 |
| final-nav             | 2026-12-22T14-44-00.016Z-check-dXHIeA     |  701.15 |   1218 |      1 |      36 |           0 |    1 |
| final-hdr-slider      | 2026-12-22T15-39-03.593Z-benchmark-nB6Won |   65.07 |   1184 |      1 |      36 |           0 |    1 |
| final-hdr-interaction | 2026-12-22T15-40-16.027Z-benchmark-00kCwI |   72.92 |   1187 |      0 |      36 |           0 |    2 |
| final-exposure        | 2026-12-22T15-41-29.181Z-benchmark-uwgrWX |    12.3 |      0 |      1 |       0 |           0 |    1 |
| final-temperature     | 2026-12-22T15-41-50.143Z-benchmark-mm4qU7 |   38.85 |      0 |      1 |       0 |           0 |    1 |
| final-export          | 2026-12-22T15-43-03.829Z-benchmark-WMPmM7 |  137.15 |      1 |      1 |       0 |           0 |    1 |
| final-preview         | 2026-12-22T15-46-25.943Z-benchmark-Q6gVCX |  381.94 |      1 |      0 |       0 |           0 |    0 |
| final-raw             | 2026-12-22T15-53-03.040Z-check-IJCw5x     |  539.12 |   1209 |      3 |      42 |           0 |    1 |
| final-resume          | 2026-12-22T16-04-02.516Z-check-PxVut9     |  174.71 |   1198 |      0 |      37 |           0 |    2 |
| final-blur            | 2026-12-22T16-07-58.080Z-check-Ar8K8W     |  190.13 |   1198 |      1 |      36 |           0 |    1 |
| final-gpu             | 2026-12-22T16-11-39.489Z-check-t4OAAH     |  120.46 |   1231 |      0 |      36 |           0 |    2 |
| final-dependent       | 2026-12-22T16-14-17.763Z-check-jVtnuC     |   57.01 |   1183 |      1 |      36 |           0 |    1 |
| final-rest            | 2026-12-22T16-16-28.627Z-check-Q8ZZTp     |   138.1 |   1312 |      0 |      36 |           0 |    2 |
| final-extra           | 2026-12-22T16-19-02.954Z-check-Yf4vMC     |   131.2 |   1216 |      1 |      36 |           0 |    1 |
| final-retouch         | 2026-12-22T16-21-41.662Z-check-5mt3bF     |   58.27 |   1187 |      0 |      36 |           0 |    2 |
| post-check            | 2026-12-22T16-50-51.225Z-check-DLkPaY     |   52.88 |   1184 |      0 |      36 |           0 |    2 |

## Verification notes

Across registered candidate selections and resumed targets, **1,470 distinct functional tests passed at least once, 43 skipped, and four had no passing result**. Deduplication is by target and title, counting a later pass once. The ten applicable functional runs took 2,163.5 s including repeated shared setup and checks. This excludes benchmark cases, the preliminary checkpoint, profiling, direct pairs and the separate recovery experiment. The four unresolved checks are the forced-profile eye test, experimental f32, the gain-map chart and the scaled Retouch fill. The skips cover 36 Linux executable-contract cases, six Linux interactive lifecycle cases and one native Linux RAW source-cache admission case. No requested stage was silently dropped after a failed batch.

- `npm run check` on the measured SHA: typecheck, lint, formatting and 1,184 fast cases passed. The runner returned **2**, not success, because 36 native Linux cases could not run here. `final-check` in the ledger was the earlier checkpoint at `0906675`; `measured-check` is the applicable result.
- `post-check` repeated `npm run check` on `b3e1373` after the two test-only follow-ups, with only the pending report and its backlink outside the commit. Typecheck, lint and format passed; 1,184 fast cases passed, 36 Linux cases skipped, exit 2 in 52.88 s. The affected cold-open cases were also rerun on both production builds, not inferred from the fast checks.
- Foreground plan confirmed both masked targets. `final-nav` ran all 19 navigation and 16 confirmation cases: **34 passed, one failed**, with the independent cheap checks listed in the ledger. The original forced-sRGB eye case saw `display-p3` (with matching generation, revision, completed serial and visible normal quality). Its isolated retry failed the same way. The mismatch was also present on the unchanged application (`base-corrected`, `base-corrected-retry3`, `base-monitor`, `base-eye`). The original unmodified suite had passed it earlier; this is a reproducible profile/host limitation, not a claim that the gate is obsolete. The added physical-monitor case passed without changing the existing assertion.
- The original `initial` and `base-corrected` pilots also exposed a bad WB increment in a new driver, a normal-paint timeout on one neutral activation (passed alone), and a profile-dependent cold screenshot mismatch. The current driver uses supported steps, observes a paint opportunity **after** the timed interval, compares actual profile and source, and keeps missing normal responses as failures. Old pilot numbers are excluded.
- The negative regressions use the registered suites, not external files. The temporary profiling tools measured development alternatives; neither their logs nor arbitrary user files are runtime or acceptance dependencies. All application output, traces, temporary profiles and benchmark inputs generated by the tests are excluded from Git.
- The unchanged HDR slider gate still failed at the continuous Fit Exposure step: **5 matching images / 5 histograms → 7 / 7**, isolated retries **4 / 4 → 7 / 7**. The first requirement is ≥30 of each, before scoring ≤33 ms p95 and ≤500 ms refinement. Later sliders and zoom cases in that invocation cannot be called passed. Image and histogram counts track one another; the measured D workload still takes 47.7 ms per completed frame with no queue or precision shortcut. This is not a failure fixed by skipping the histogram.
- `benchmark:preview` **passed** with the verified control. Both independent 15% cross-build tests passed: CPU −1.65%, GPU −33.49%. Cold uncorrected GPU 1,886.82 ms now beats same-run legacy 2,311.00 ms (the original measurement was 2,836.80 vs 2,297.17 ms). Cached GPU 13.3 ms also passed its legacy comparison. These are separate from heavily edited Photo navigation. Candidate JSON SHA-256 `20bd5093016b9afc89e7454a4a0dc1dc38955278a8c27bf5a670bf7eb05951f9`. The initial baseline invocation had no prior comparison by design and failed the legacy comparison; it is itself the paired control, not a result selected from multiple attempts.
- HDR interaction gave all eight records and zero presentation shortfall for the continuous navigation cases. Both invocations returned 2 because of platform skips. The older adjustment benchmarks failed on both builds, also in isolation: Exposure requires `webgl2` but recorded `webgpu-hdr`, and Temperature timed out looking for `Shadow clipping`. The recorded Exposure p95 is descriptive only, and the 33 ms limit has not been removed. The working RAW WB and A–D tests are additional measurements, not substitutions for a pass.
- `benchmark:export` **failed its first fresh-worker p95 gate** (4,756.65 → 4,896.75 ms, limit 4,000). In a ten-sample series p95 is the worst file. The first candidate file had 1,454 ms in GPU initialization; the next nine took 57–61 ms there. Node process age at entry for that first file was only 69 ms. Fresh median improved by 26.7%, but startup remains a risk. The original isolated rerun still failed at 4,297.40 ms. The candidate isolated rerun passed at 3,145.36 ms fresh / 3,139.62 ms subsequent, with the driver already exercised. Neither rerun replaces the registered result. No change to precision, encoder, thresholds or process isolation was made to turn this green.
- `final-raw`: three failures. The old combined MCP check searched for the Exposure field on the Geometry tab after Undo; this failed on both builds, including the candidate's isolated retry. The test-only follow-up `bb82ef4` opens Light and then Lens corrections to check both values, preserving the original assertions. Both isolated controls passed (`base-combined2`, `trial-combined2`). This case is **not part of the timed selection**. The unchanged unconfirmed-revision cache case timed out and then passed in isolation. The experimental interactive f32 test failed again, including its isolated retry. `interactive-preview-lifecycle` skipped six Linux-only cases. The exclusive stage with orientation and source-cache admission was initially blocked.
- Resumed with `npm run verify -- --foreground --target editor-mcp-raw --target hdr-presentation-cache-ui --target hdr-first-surface-orientation-gpu --target hdr-source-cache-admission-ui`. All three MCP cases, all ten cache UI cases and the orientation GPU case passed. The native Linux RAW admission case skipped. The three-line test follow-up changed neither measured application bytes nor the workloads in the paired selection.
- `final-blur`: the Sony RAW and v4 merge Depth restart and frozen export cases passed. The authored gain-map JPEG exact-plateau assertion failed, including the isolated retry and the frozen `base-blur-plateau` control, with the **same values**: 4.02734375 before blur, 3.9998764991760254 after. Decoding the generated input through the ordinary `renderHdrJpeg` path showed that the supposedly constant patch is not constant after encoding. The 185 integer locations within 7.704 px of (224,32) contain four distinct red values, from 3.908203125 to 4.08984375. A weighted blur cannot in general reproduce the center sample of that signal. No tolerance changed. This check stops before its own restart/export assertions, which remain unverified for this chart. The skipped GPU stages were explicitly reselected.
- `final-gpu`: all nine blocked targets ran, including five Depth GPU cases, ordered Texture, mask edges/ranges, WebGL, proof and export resources. The separate linear HDR peak, foreground protection, crop/rotation/lens registration and composed-Fit checks passed. 1,231 cases including shared checks passed, 36 Linux-only skips.
- `final-dependent`: the `retouch-provider` cancellation check missed a `late-candidate` marker in the fake provider log. It passed in isolation and in the navigation, GPU, blur and resume selections. The failure stopped the shared Node stage; the remaining 15 targets were reselected as `final-rest` (1,312 passed, no failures, 36 Linux-only skips).
- `final-extra`: the additional Retouch composite test for a scaled fill expected exactly 1 and got 1.000000238418579 in red, two binary32 steps above 1. The isolated retry and the frozen `base-retouch-gpu` check returned the identical value. The Retouch shader is unchanged. The Sony RAW Retouch, independent display CTL, resized export and output-sharpening cases ran. All three `retouch-hdr-blend-gpu` cases passed in `final-retouch`, the separate invocation for the blocked exclusive stage. This mismatch has not been rounded away or marked resolved.
- **Experimental recovery, separate from the registered counts:** `base-loss-SDR` and `trial-loss-SDR` both destroyed the actual device. The float16 CPU snapshot materialized, but `retained-preview` stayed hidden at the 30 s visibility assertion. Neither reached the recovery-image comparison or Retry. `base-loss-HDR` and `trial-loss-HDR` failed **before** destruction: the original target generation 4, peak 1.20 became generation 8, peak 1.92 on the baseline and generation 6, peak 1.52 on the candidate between sampling and zoom. This is not a successful loss test. Both probes were isolated, with the original assertions. Do not mix the proposed emergency policy with normal presentation, or take an unchanged failure as evidence of correct recovery.

### Inside the failed HDR slider benchmark

The runner saved partial results before throwing. Fit Exposure on the reference path is the only completed paced measurement. The continuous burst issued four changes per animation frame for 45 frames, of which the last 40 are timed. The first-to-last input span was 366.5 → 366.6 ms. These are the original observations, not the D drag or an alternative workload. Each before/after pair below is a single registered invocation. Percentiles use the benchmark's nearest-rank rule.

| Fit Exposure                                   | Before | After |     Δ |    Δ % | Samples and range before → after | Gate              |
| ---------------------------------------------- | -----: | ----: | ----: | -----: | -------------------------------- | ----------------- |
| Paced frame p95 ms                             |  100.6 |  52.2 | −48.4 | −48.1% | 40: 17.7–101.1 → 40: 17.4–52.9   | ≤33 missed        |
| Paced histogram p95 ms                         |   96.9 |  58.6 | −38.3 | −39.5% | 40: 25.7–99.0 → 40: 24.8–59.2    | ≤33 missed        |
| Paced refinement ms                            |   33.3 |  17.6 | −15.7 | −47.1% | 1 per arm                        | ≤500 within limit |
| Continuous matched images and histograms, each |      5 |     7 |    +2 |   +40% | 40 timed opportunities per arm   | ≥30 failed        |
| Continuous frame p95 ms, descriptive only      |  125.6 | 124.1 |  −1.5 |  −1.2% | 5: 47.2–125.6 → 7: 66.8–124.1    | Too few; also >33 |
| Continuous histogram p95 ms, descriptive only  |  122.1 | 118.2 |  −3.9 |  −3.2% | 5: 47.2–122.1 → 7: 66.2–118.2    | Too few; also >33 |

In the final failure snapshots, the histogram serial equalled the analysis serial (370 → 373), analysis was not pending, and its key matched the displayed key. All observed policies were normal reference; no continuous drafts or policy failures. The count assertion fires before release, so **continuous refinement was not measured**. The isolated retries still missed: paced frame/histogram p95 100.2/95.7 → 51.9/58.5 ms, continuous 141.8/136.4 → 89.4/91.7 ms on only 4 → 7 matched observations. The candidate cannot consistently process 30 such frames within this burst at the measured cost per frame.

### Remaining work before merge

1. Meet the unchanged continuous image **and** histogram gate on the reference path. D now spends about 38 ms on the GPU tiles alone. A 33 ms end-to-end budget cannot be met by deleting the intervening wait. There is no independent color and aliasing qualification for a lower-resolution gesture mode. No local-only tile optimization was enabled: the implementation still retires all adjusted HDR tiles on a changed pixel key. The strip optimization is for authenticated raster replacements, not a proof of bounded support for a range or inverted mask.
2. Keep the correct photo visible across a real target transition without reauthorizing pixels for another profile. Resolve the recovery and forced-profile failures above. Recheck the first-use wait, the normal wait without blur, ordered field/prefix hit rates at 24 MP, and neutral mask activation. Retain the unedited-image prohibition even under pressure.
3. Resolve the experimental f32, synthetic gain-map and Retouch checks without changing their thresholds. Run the existing adjustments and fresh-process export gates successfully, including first use, not just a warmed repeat.
4. Repeat on the missing adapters. The functional checks exercise cancellation, source integrity, retry and admission, but not every combination of corrupted parent, simultaneous eviction, device destruction, changed strokes, target and out-of-order completion. Physical bandwidth, stall attribution per cancelled job, independent clipping latency on every drag, driver occupancy and every display/scale combination remain unmeasured. The synthetic and live checks are not a substitute for that coverage.

## Reproduction and platform status

### Machine and byte identities

- Apple M4 Pro, 24 GiB unified memory, macOS 27.2.1 (26B131), AC, power mode 0, built-in 3600×2338 display at 1800×1169 logical, DPR 2, reported 120 Hz. Node 24.8.0, locked npm install. Ordinary feature tests use isolated profiles. No software adapter, unsafe switch, refresh-rate override or synthetic focus was used to claim a hardware result.
- Electron WebGPU: `apple`, `metal-3` (name/description redacted by Chromium); WebGL: `ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)`; native Dawn: `apple apple-m4-pro (Metal driver on macOS Version 27.2.1 (Build 26B131))`. These are separate processes/contexts. The selected Mac editor policy remains compensated reference, 32-tile checkpoints and separate fence. No production f32 opt-in. The Linux native LibRaw route is ineligible on this Mac.
- A–D use the round-two recipes: unmasked bird, masked bird without Texture, four-mask bird with Texture, and Sony RAW with feathered range. Mirrored EV sweeps have 48 changes each. Local controls use trusted sweeps and the actual generated root, neutral activation, one through sixteen roots and earlier/later positions. The 24 MP workload is a 6000×4000 enlarged **JPEG**, not a 24 MP camera RAW. The eight-mask RAW includes Detail, off-center crop and optional saved Depth. See `prepareFixture`, `prepareEightMasks` and `checkNavigation` for values and order.
- Fit at 1440×900 content, Console closed where specified. The WB driver also uses 1:1. The six-file HDR sequence uses the actual monitor, an explicit 6144 MiB GPU limit, its own larger pressure lap, 100/200/300 ms requests and reversals. The single-stage controls compare the same SDR recipe, monitor profile and viewport. On this Mac `force-color-profile=srgb` can coexist with a reported Display P3 target; the original strict forced-profile eye test remains separate. Matched eye runs use the physical monitor variant. Working surfaces, profile generation and display intent must agree, not just filenames.
- The production application was first built clean at the reviewed SHA in a detached worktree and run with its original tests. Observer commits preceded production edits. New negative cases were run against the original where applicable. Corrected pilots `initial`, `base-corrected`, `base-chain`, `base-size`, `base-monitor`, `base-eye`, `base-p1` and `base-seq2` are not pooled with the final series. The paired harness is the measured commit's test code for **both** arms. Only application outputs are exchanged; the current tests do not become part of the older installed app. Per-arm output digests were checked. No earlier benchmark JSON was substituted.

| Item                                                                          | Identifier                                                                                                                              |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Before                                                                        | `9a2b5b90d823417419c0cc437777cd02bbb3d952`                                                                                              |
| Measured                                                                      | `0d9400584e4394186ea447e239b44e0ae4fa1bc5`                                                                                              |
| After src / measured tests trees                                              | `06c191c5dc8fadd1f41e4825da68f0f502e6d127` / `36b7468cf68067893542a9e441b4da2e768b6b8d`                                                 |
| Follow-up MCP test only, same production binaries                             | `bb82ef41a460cbdd09f9cc995d96d1b94c81515b`                                                                                              |
| Follow-up cold publication receipts only, same production binaries            | `b3e1373630d8fcd5fa187e9673fbf4df3d7a8efb`                                                                                              |
| Before src / tests trees                                                      | `a2acaf81ddf373b1d2b9a63591006ce570913091` / `379cfe96628ed47b36da0e117e5d8bac9493da06`                                                 |
| Lockfile SHA-256                                                              | `7baf88c058ff5043f650eac6051aa0b28effedf30c0cf081db0e73a8d594cb1c`                                                                      |
| `assets/tests/images` / `tests/fixtures` Git trees on both arms               | `57ff8ddd2c085f84dbdbb332716cda185bd3fdf8` / `22c3e28f11a4fda748d2743a462a2a089eaaadf0`                                                 |
| Sony `tests/fixtures/sony-zv1.ARW`                                            | `14c9d2912584a3ccc5cf10f554fbe495fc960c36758a14d7d858b36ac5ca88e2`                                                                      |
| `Flamant_rose_Salines_de_Thyna.jpg`                                           | `3b87780172e91a6986610d6632babda98bf6ab24ab6e03cdff50bd70e33db5c6`                                                                      |
| Resized input                                                                 | `e0ae37c12c32d7a4ab232bfa90555bf6653c26bf6e4a72eca48bf00972da74f3`                                                                      |
| CPU mask host / accepted HDR codec checksum list                              | `cd01a9efb79c7e30d321dc4f73fecba95712efec52588fa8ee85847d722c458f` / `79d44c2c54f2ec324685e76398a33fe1a20c3f13536b30d825bd1149e5753e05` |
| Renderer, before → after                                                      | `23332d14cebf3e96ba991015d22df788369c47c6f882dba24c8317d2dd0d364e` → `f40c27a91e8858380aea940ad7287a4a00e3505d83e229d2b2deca41174e46e2` |
| Main, before → after                                                          | `bc0bc0a572674fb8a498ed44e6babb20a5ab8a87b8beaa8a7844214f8d2951f5` → `7ffe0c14c7a58e33b54edf5946a50bf1cb9494b27841feffb1011a561ec9e716` |
| Preview worker, before → after                                                | `922300d13dd4bfcc4f7711d466d9a72eff959d223f1622565a82f55bc89e0958` → `7fecdf21ce68e30ec6614bef514a6d403d41f35b2b004bffbc96135b04f5e91d` |
| Candidate export worker                                                       | `1e485e14aa7c326c69ad427eb3bf30a89a1c36bae693d37d6b7a8338754e7892`                                                                      |
| Combined paired harness SHA-256 (ordered command below)                       | `06ba6271499b31d7560980b8ff0f9bf11aeffd8e02e30cc6998ad3e47e6bfc30`                                                                      |
| Same command after opening two Inspector tabs in the separate older MCP check | `4ebe0f9197324f96dca0cf8c7a5d56e03ae2ba3ad62aca2a509a2dfe5452be17`                                                                      |
| Same command with the supplemental native clock on both builds                | `9b1569e0cb20c7f984cbcaacc54cf260b8f74ed234c5001c24a75b585d91f76d`                                                                      |
| Fresh round-three preview control                                             | `3df911259e8b8601e6dffa3b149954f630be80adc417bec58048d0e6167721d4`                                                                      |

### Commands

In separate clean Git worktrees with the tracked inputs, run the following per arm. See `docs/install.md` for the two pinned source archives on Linux. Keep releases and profiles isolated; the foreground runs take control of the test window.

```bash
set -e
node --version
npm ci --include=optional
npm run setup:electron
npm run build:cpu-native
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)
    (cd vendor/ultrahdr/native/darwin-arm64 && shasum -a 256 -c SHA256SUMS)
    ;;
  Linux-x86_64)
    npm run build:raw-native
    IRODORI_CODEC_ARCHIVE_DIR="$PWD/artifacts/release-inputs" npm run build:export-native
    ;;
esac
npm run build
```

Run each verification separately, retain its exit status, read its own `summary.md` first and isolate any failure. A nonzero exit is not permission to drop later work. Before production changes, run the preview command without an override. Archive the resulting `benchmarks/preview/results/*/benchmark.json` from **that invocation** outside the runner's output tree. Verify the SHA before using the absolute path for the same adapter's candidate.

```bash
npm run verify -- --plan --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target masked-navigation-native --target masked-preview-confirmation-ui
npm run verify -- --foreground --target hdr-slider-benchmark
npm run verify -- --foreground --target hdr-interaction-benchmark
npm run benchmark:adjustments -- exposure --foreground
npm run benchmark:adjustments -- temperature --foreground
npm run benchmark:export -- --foreground
# baseline
npm run benchmark:preview -- --foreground
# candidate
IRODORI_PREVIEW_BASELINE="${BEFORE_JSON:?Set the verified baseline JSON for this adapter}" npm run benchmark:preview -- --foreground
```

Use the common test checkout at `0d94005` and the selected arm's verified `out` directory for repeated measurements. Do not copy candidate production helpers into the baseline application. Each `RUN` below is unique: `base-g1`, `trial-g1`, `base-g2`, `trial-g2`, `base-g3`, `trial-g3`. The list and JSON reporters use the same Playwright cases and one worker. Count 19 cases per run. Use the same command with `--grep 'consecutive Depth gestures|three new RAW blur|photo observer sees'` for the negative and parent cases. A pre-fix failure after data capture is expected for the new defects. The original forced-profile test remains in the registered target.

```bash
shasum -a 256 tests/{photo-feedback.helpers,masked-controls.helpers,masked-exposure.helpers,masked-navigation-native.helpers,masked-navigation-native.spec,masked-preview-confirmation-ui.spec,editor-mcp-raw.spec}.ts | shasum -a 256
(
export IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0
export IRODORI_VERIFICATION_DIR="$PWD/artifacts/verification/playwright-r3-${RUN:?Choose a new arm and repetition}"
export PLAYWRIGHT_JSON_OUTPUT_NAME="$PWD/artifacts/$RUN.json"
npx playwright test --project=raw-gpu --workers=1 \
  tests/masked-navigation-native.spec.ts tests/masked-preview-confirmation-ui.spec.ts tests/editor-mcp-raw.spec.ts \
  --grep 'masked Exposure [ABCD]|local controls at warm|local Texture amount|ordered local controls|24 MP raster Fit|live Depth Blur|eight masks: physical monitor|six edited RAWs reuse Fit|cold Fit (shows|includes)|single-stage RAW|ten seconds of frozen RAW|trusted RAW white balance' \
  --reporter=list,json
)
```

For profiling alone, build with `VITE_IRODORI_HDR_GPU_TIMINGS=1 npm run build`, select `masked Exposure D` with the same foreground driver, then rebuild ordinarily and recheck digests. Retain the query availability, serial and epoch; queue completion alone is not shader timing. No timing build is an acceptance build.

The supplemental browsing comparison uses the same command with `--grep 'six edited RAWs reuse Fit|cold Fit shows'`. To reproduce the target transition, run just `--grep 'six edited RAWs reuse Fit'` on the physical HDR monitor, then immediately run `--grep 'cold Fit shows'` on the other arm. Reverse the order of the builds, not the two tests. The diagnostic-only logging did not change either application and was removed before timing the isolated SDR controls. For those, run `--grep 'cold Fit shows'` without the HDR predecessor, in order `trial-cold1`, `base-cold1`, `trial-cold2`, `base-cold2`, `trial-cold3`, `base-cold3`. The two independent recovery experiments use the matching ordinary output from each build:

```bash
IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0 npx playwright test \
  --project=electron tests/raw-half-recovery-ui.spec.ts --workers=1 \
  --grep 'SDR P3 real-photo raw-half recovery'
IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0 npx playwright test \
  --project=electron tests/raw-half-recovery-ui.spec.ts --workers=1 \
  --grep 'HDR P3 real-photo raw-half recovery'
```

For the [native clock comparison](#separating-native-publication-from-assertion-latency), use the `b3e1373` test checkout on both builds and `--grep 'cold Fit (shows|includes)'`. This is a separate two-case selection. Use `base-ready1`, `trial-ready1`, `base-ready2`, `trial-ready2`, `base-ready3`, `trial-ready3`. `nativeMs` remains the original observation; `ready.readyMs` and `noFit.readyMs` are relative to the corresponding selection in each window.

Functional verification:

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
```

For the GPU stages blocked by the first Depth source run:

```bash
npm run verify -- --foreground --target depth-blur-gpu --target export-gpu \
  --target export-proof-rendering --target export-resources-gpu \
  --target mask-compound-webgl --target mask-edge-gpu --target mask-ranges-gpu \
  --target masked-texture-preview-gpu --target masked-texture-production-gpu
```

The dependent selection stopped once during the shared Node checks. Its remaining targets were resumed explicitly:

```bash
npm run verify -- --foreground --target full-previews --target hdr-first-surface-service \
  --target mask-edge-service --target mask-ranges-service --target preview-process-lifecycle \
  --target detail-comparison-ui --target hdr-jpeg-ui --target raster-presentation-lifecycle \
  --target depth-focus-range --target mask-texture-ui --target masks-webgl \
  --target sunflower-fidelity --target detail-preview-cache-gpu --target export-rendering \
  --target hdr-content-gpu
npm run verify -- --foreground --target retouch-hdr-blend-gpu
```

### Unverified platforms

No Bazzite or Radeon host was available. The [older Linux task #253](https://github.com/VaclavKlima/Irodori/issues/253) has a different baseline and remains open. On the RX 7900 XTX, run the entire sequence above against the exact two revisions, including the three pairs, on the same display and power settings. Record kernel, Mesa, RADV/Vulkan or actual fallback, Wayland/X11 compositor, DPR, scaling, refresh rate and ultrawide geometry. Confirm Electron WebGPU, ANGLE and native Dawn independently, and record native LibRaw admission or the reason for fallback. Qualify eligible f32/512/final-fence and ordinary reference policies separately. Check loss/retry, memory pressure, CTL, exact outputs, the 15% cross-build checks and the inherited HDR and legacy gates. Capture supported Mesa traces separately. Repeat independently for the 610M if available; do not aggregate mixed GPUs. No Mac number in this report is Linux evidence.
