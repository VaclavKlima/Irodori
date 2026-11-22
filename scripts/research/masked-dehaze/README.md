# Masked Dehaze feasibility · issue #79

This study evaluates one signed Dehaze candidate on the tracked Sony fog RAW.
The fixed method, comparison strengths, independent oracle and acceptance
criteria are under `assets/tests/references/masked-dehaze/`. The study runs in
an isolated bundled Node worker on the common Dawn GPU backend. The independent
Python oracle generates small procedural references for numeric comparison.

From the repository root with the normal native prerequisites ready:

```sh
npm run verify -- --target masked-dehaze-prototype
node scripts/research/masked-dehaze/run.mjs --stage photo --output artifacts/masked-dehaze/my-review
```

The photo command uses a fresh output directory, validates the frozen input
hashes and passes the GPU/reference probes before decoding the source. Read
`summary.md` first. Source identities, measured device results, and proof paths
are in `result.json`. Review the Fit view and identical native crops before
deciding whether either signed direction warrants further work. Both directions
must pass for application integration under the current plan.

The atmospheric-scattering model and transmission estimate are adapted from
[Single Image Haze Removal](https://people.csail.mit.edu/kaiming/cvpr09/), with
guided coefficients evaluated on the native grid following [Fast Guided
Filter](https://arxiv.org/abs/1505.00996). The code independently implements the
research method. See [#79](https://github.com/VaclavKlima/Irodori/issues/79) for
delivery status and remaining acceptance.

## Mac study outcome · November 18, 2026

All 15 independent GPU probes passed on Apple M4 Pro (Metal, macOS 26.7).
The 5496 × 3672 photo run rendered all nine proofs in 17.70 seconds. It preserved
every zero-coverage SDR pixel and all protected working RGB and alpha words.
Neither ±25 proof added clipped SDR channels. The +100 stress proof introduced
9,875 newly clipped RGB channel values after SDR rendering.

At +25, the branches have slightly more separation, with little practical
advantage over masked Contrast +50 in the matched native crop. At −25, the
rock acquires a gray veil in the crop. Its isolated shape reads as uneven
brightening at Fit. The signed candidate fails the photographic gate and the
study ends at this prototype. The evidence applies to this scene and the two
frozen masks. Generated review boards and receipts are local under
`artifacts/masked-dehaze/2026-11-18-photo-02/`.
