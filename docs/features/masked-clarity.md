# Masked Clarity

## Current status — November 16, 2026

[Issue #81](https://github.com/VaclavKlima/Irodori/issues/81) is **deferred by the
user and is no longer a priority**. Its first candidate failed the numerical
qualification gate. **Clarity remains unavailable in the application and MCP.**
No Clarity GPU computation or filtered photograph ran. Application settings,
history schema, preview/export policies and UI are unchanged. No further study
or application enablement is selected.

Finalization archives the candidate in
`scripts/research/masked-clarity/gpu.mjs`, using the existing common Dawn owner
and shared helpers. The production Texture implementation and declaration are
restored to their accepted pre-study versions. Clarity remains research-only;
the frozen method, oracle and source cases are unchanged.

The earlier selected delivery was a full masked adjustment, preceded by a fixed
numerical study and user photographic approval. The user chose a signed integer amount
−100…+100, neutral 0, fixed native-pixel scale and the same rule across tones.
Control feedback is immediate; exact photo processing begins on commit/release.
The user explicitly selected stopping for review after a failed fixed candidate.

## Frozen first candidate

The separate [protocol](../../assets/tests/references/masked-clarity/protocol.json)
and [input lock](../../assets/tests/references/masked-clarity/frozen-lock.json)
retain the original prospective method and thresholds. The archived research
implementation exposes `createClarityGpu` through the existing isolated Dawn
owner. It selects six pyramid levels and bands 3/4; its retained Texture
comparator uses four levels and bands 1/2. Both use signed `asinh(Y / 0.18)`,
actual-primary luminance, 97 anchors,
range sigma 0.2, alpha-weighted finite pyramids and one nonlinear coverage blend.
The Clarity reconstruction expands through the original finer alpha weights.
Additional pyramid/reconstruction allocations count against existing resource
policy and device limits; no CPU fallback or reduced-resolution recovery is added.

The independent scalar Float64 oracle processes only bounded procedural arrays,
with Float32 inputs and per-pass outputs. Its 41 cases include both primaries,
signed/above-white data, alpha/hidden RGB, neutral/coverage bypass, overlap,
frequency strips, noise, steps and support probes. Native frequency response uses
513-pixel strips and central indices `[128,384)`: 256 complete-period samples,
at least 128 pixels from either edge. This implements the protocol's edge
exclusion; the selection was fixed before reference generation.

## Numerical stop

The fixed method misses the required period-16 response in both axes:

| Native period | Clarity | Feature RMS gain | Required | Outcome |
| ------------- | ------- | ---------------: | -------: | ------- |
| 16 pixels     | −25     |         0.998800 |    ≤0.98 | Failed  |
| 16 pixels     | +25     |         1.001238 |    ≥1.02 | Failed  |
| 32 pixels     | −25     |         0.891789 |    ≤0.98 | Passed  |
| 32 pixels     | +25     |         1.108235 |    ≥1.02 | Passed  |

The owned preflight recomputed 26 response/noise/step gates from the independent
arrays: **22 passed, four failed**. It stopped with exit 1 in 0.04 seconds,
`gpuInitialized: false`, and no candidate/photo execution. Fine periods 2/4/8,
the noise screen and step screens passed. The reference's one-dimensional
support probes preserve words outside 128 pixels. These are independent-reference
findings; GPU precision, two-dimensional support, photographic benefit and
application integration remain unverified.

A static reread found no mismatch between the oracle and frozen reconstruction,
sampling or alpha contract. This supports the method rejection; it is not GPU
qualification. No method, threshold, source, strength or mask was retuned.

Local evidence:

- `artifacts/masked-clarity/2026-11-16-numeric-01/summary.md` and `details.md`
  retain the stopped owned run, frozen pins and clean worker exit.
- `artifacts/masked-clarity/2026-11-16-archived-preflight-01/summary.md`
  records the archived runner's finalization check: the same four expected
  period-16 failures, with `gpuInitialized: false`. No new candidate study ran.
- `artifacts/verification/2026-11-16T20-24-47.519Z-check-s88HNC/summary.md`
  records the explicit `masked-clarity-prototype` selection: 1,071 passes,
  one failed quality-screen case, 34 platform skips, 43.05 seconds. Type checking,
  lint and formatting passed. The target intentionally continues to report the
  unqualified method as failed; it is excluded from routine fast selections.
- `artifacts/verification/2026-11-16T20-27-11.704Z-check-3zlicB/summary.md`
  records the historical `masked-texture-production-gpu` regression selection
  for the candidate's then-shared refactor:
  all five production GPU cases passed in 9.95 seconds, including independent
  ordered/crop-grid pixels, generated/compound/edge coverage, worker refusal,
  frozen output and encoded round trips. Cheap Node checks, static checks and
  the application build also passed. Overall: 1,073 passes, zero failures,
  34 Linux-only skips, 55.47 seconds, exit 2 (incomplete). The unavailable Linux
  RAW contracts remain incomplete. This is historical refactor evidence, not a
  new production feature or cross-platform acceptance; finalization restores the
  accepted production Texture implementation and keeps the candidate in research.

## Source-only photographic preparation

The [separate source manifest](../../assets/tests/references/masked-clarity/photo-cases.json)
freezes the committed Wikimedia flamingo and Sony forest `DSC03277.ARW` /
ISO-12800 carpet `DSC03490.ARW`. Hashes, licensing/privacy notices, native regions,
partial manual masks and untouched controls are retained. The forest uses a
single tracked original, avoiding the earlier private merged-master dependency.

Neutral production preparation and source-only visual inspection completed on
the available Apple M4 Pro. The three source preparations took 0.90, 3.44 and
3.32 seconds; workers closed. Receipt pins cover the worker entry and named
processing sources, not every split build dependency. These observations establish
source-selection readiness only. They do not qualify Clarity or real HDR appearance.
The source-preparation CLI records fresh neutral output; it does not authenticate
that output against the historical proof hashes. The copied flamingo control
description retains its original Texture wording; its frozen geometry is shared
source-selection context and does not establish a Clarity result.
Ignored evidence lives under
`artifacts/masked-clarity/2026-11-16-neutral-sources-01/`.

## Deferral and resumption

Preserve v1's protocol, oracle, frozen inputs, failed receipts and source
selections as the completed research record. Do not tune this candidate, weaken
the 16-pixel requirement, repeat its studies or enable Clarity automatically.

Resume only when a specific photographic need demonstrates useful value beyond
the existing Texture and masked Contrast controls, and the user explicitly
reselects Clarity work. Any new candidate requires a separately versioned method
and prospective qualification; retain the rejected v1 unchanged. This deferral
does not select another study or an acceptance revision.

The earlier integration design remains context for such a future selection. It
uses the existing prepared-mask owner and bottom-to-top root order:
**Texture → Clarity → Balance → Light → Saturation → one coverage blend**.
Root-only settings, UI/API/MCP, complete history migration, restart, cancellation,
reset recovery, crop notices, original/Before taps and frozen SDR/HDR consumers
would remain required after numerical and user photographic qualification. Exact
HDR service statistics/pixels and native clipping retain the existing
spatial-stage refusal until separately qualified. Current-device acceptance and
linked other-device work would remain explicit. This local record claims no
feature delivery or remote publication.
