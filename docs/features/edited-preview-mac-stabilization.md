# PR #252 · Final Mac stabilization

**The focused checks passed. Mac performance sign-off remains open.** This is a diagnostic addendum to [Round 8](edited-preview-round-8.md), not a replacement for its measurements or its display-target, warmed adjustment and HDR failures. [Review S1–S3](https://github.com/VaclavKlima/Irodori/pull/252#pullrequestreview-6509821708) · [#46](https://github.com/VaclavKlima/Irodori/issues/46).

The [measurements ZIP](https://github.com/VaclavKlima/Irodori/releases/download/evidence-pr252-r6-r8/irodori-pr252-benchmarks-r6-r8.zip)
covers Rounds 6–8, not the focused checks below. [Verify its SHA-256 and extract it](edited-preview-reuse.md#benchmark-archive)
outside the checkout to read `docs/features/edited-preview-round-8.json`.

Before `44c406b0e5e07f68b8e038cb1987147a05d419a3`; tested Git `src` tree `67dd45b4e0b2d69216cff7f10ca6f97a6fcaef3d`. The Before bundle matched Round 8. Apple M4 Pro, 24 GiB, macOS 27.2.1, AC, built-in Retina XDR, foreground Electron, Apple `metal-3`, no fallback adapter. Isolated profiles; [original `_DSC7969.ARW`](../../assets/tests/images/raw/sony-dslr-a900/README.md) verified against `SHA256SUMS`.

## S1 · Present image and graph together

With the 6144 MiB control, an injected ordering on real Metal reproduced **pixels / metadata / graph = 2 / 1 / 1**. After draft 1, the test delayed the completion callback for submission 2, saved serial 3 and held its conversion reply. Both the full RGBA16F drawing-buffer hash and a window sample changed while the three paths still represented 1. This is not a measurement of natural race frequency.

The renderer now submits to a hidden slot, rechecks ownership, display, geometry and the committed serial after the fence, then swaps visibility with the graph before reusing the old slot. The reservation covers an upload and two double-buffered canvases through teardown. Automatic and control each passed once: 1 / 1 / 1 until 3 / 3 / 3, no observed blank or intermediate 2, one write, correct native pixels and graph on reapplication, and Undo.

## S2 · Automatic memory

Before, the unmasked 6080 × 4048 image opened, but all four Automatic attempts (UI, Exposure, Temperature and pointer sequence) stopped at `Automatic policy refuses Texture buffers; no override or CPU fallback.` The 6 GiB control admitted 2,219,682,145 GPU bytes including concurrent owners. After reducing overlap, preview passed but export initially failed with `Texture stack exceeds resource policy`.

The Texture remap now borrows the unused output buffer. When necessary, final readback waits for the full input and output to retire. Reopened Fit conversions are bounded by remaining GPU space. A constrained SDR export can pin the matching full native parent, candidate and union instead of recomputing the displayed stack. The export validates its frozen recipe and hashes the streams. An incompatible or missing stack gets no reuse credit.

With untouched Automatic settings (6,442,450,944 RAM / 2,147,483,648 GPU bytes, unknown-GPU fallback), tile slots fell from 2,048 to 128. Peak tracked UI GPU bytes were 1,942,350,652; the pointer sequence's native stack peaked at 2,505,012,442 RAM / 2,104,820,905 GPU bytes including reservations. These are separate managed peaks, not physical residency. No budget increase, resolution reduction or CPU rendering fallback.

Four ordered masks, Texture +12 on the second: both live controls passed seven draft readbacks and graphs in total. The UI test passed native detail, edits, Undo, full-size quality-100 SDR export, explicit 6000 × 4000 crop and restart. All seven UI graph snapshots, published JPEG (`10c3ea35…3a8f`) and decoded RGB (`30dfff9d…1c99`) matched a separate four-mask 6144 MiB run.

## S3 · Repeated endpoints and the final-owner timeout

One real pointer sequence per row, reversing twice per drag and undoing each edit. Columns give **release → exact draft / normal** in ms. A dash means no exact final draft observed, not zero latency.

| Policy and build | +0.63 EV, serial 81 | Repeat +0.63, serial 81 | +1.05 EV, serial 87 |
| ---------------- | ------------------: | ----------------------: | ------------------: |
| Before, 6144 MiB |      140.4 / 2091.4 |              — / 1122.0 |      138.2 / 2099.4 |
| After, 6144 MiB  |       99.1 / 2008.1 |              — / 1028.0 |       99.6 / 2033.3 |
| After, Automatic |      134.2 / 2022.2 |              — / 1024.7 |      131.8 / 2049.4 |

Only the repeats hit the native cache. Each transitioned directly to the correct native result, without new stack composition. Final dispatch and conversion occurred in 8/9 drags; on the After 6144 MiB repeat the renderer retired before dispatching 81. Older submissions without a returned frame were 80 there and 78/84 on the two Automatic misses. All nine saved once, matched endpoint pixels and graph, restored the original on Undo and recorded zero blank/stale samples or 650 ms expiries. **The missing draft does not demonstrate a timeout.**

Separately, the injected service test reproduced an abandoned unsent owner surviving cleanup. Only explicit gesture retirement for that token now releases it immediately; ordinary preview release does not. Already dispatched, queued and in-flight work survives. Before: 2/3 passed. After: 3/3 plus 3/3 dispatch, retarget and deadline guards. The bounded 650 ms fallback remains.

## Focused reproduction

Clear inherited benchmark, profiling and test overrides. Build native prerequisites, check the accepted codec and run `npm run build` for each source. Before used the new test setup on unchanged production. Final Automatic: 5/5 GPU and 6/6 service; diagnostic control: 3/3 GPU. No skips. No benchmark or soak reruns.

```bash
export IRODORI_TEST_UI_MODE=foreground IRODORI_TEST_TRACE=0 IRODORI_A900_AUTOMATIC=1
gpu() { npx playwright test --project=raw-gpu --workers=1 --retries=0 "tests/$1.spec.ts" --grep "$2"; }
gpu sony-a900-ui 'A900 native Fit'
export IRODORI_LIVE_A900=1 IRODORI_COMPARE_MONITOR=1
gpu prepared-raw-live 'native prepared (Exposure|Temperature)'
gpu prepared-raw-live 'prepared Fit keeps the last image and histogram through a superseded fence(?: @\S+)*$'
gpu prepared-raw-live 'prepared Exposure repeats a saved endpoint then changes it after Undo(?: @\S+)*$'
npx playwright test --project=service --workers=1 --retries=0 tests/hdr-first-surface-service.spec.ts --grep 'only the saved Fit point can finish across a local acceptance: renderer (abandoned|in flight|queued)(?: @\S+)*$'
npx playwright test --project=service --workers=1 --retries=0 tests/hdr-first-surface-service.spec.ts --grep 'only the saved Fit point can finish across a local acceptance: (deadline|before dispatch|behind retarget)(?: @\S+)*$'
```

For the separate control unset `IRODORI_A900_AUTOMATIC`, set `IRODORI_LIVE_ROOTS=4`, and run the UI and two named handoff cases with the same monitor settings as above. Leaving both flags unset preserves the original one-region UI fixture. Static checks: `npm run typecheck`, changed-file ESLint and Prettier, and Git whitespace checks.
