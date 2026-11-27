# SDR Retouch quality trial

This research tool runs the installed Irodori Console model with its dedicated ChatGPT sign-in, photo instructions, and already trusted request hooks. Each case opens an ephemeral App Server thread with an empty, read-only workspace. A separate loopback hook receiver freezes one photograph for the turn. The MCP exposes four operations for context, inspection, preview and verdict. Candidate generation here means local sampling of an existing SDR photograph.

## Run a frozen case

Run commands from this directory with the project's Node 24 LTS runtime or newer. The signed-in Console must have its ordinary hooks configured and trusted. The gallery matrix, street fill, retained crosswalk and bridge directories are the private checkpoints indexed in the [Retouch brief](../../../docs/features/retouch.md). Use a fresh output directory for each run.

```sh
node prepare.mjs "$gallery_matrix" "$street_fill" "$crosswalk_checkpoint" "$bridge_fixture" "$research_parent"
node run.mjs account
node run.mjs live "$trial/inputs/boat.json" "$trial/boat"
```

Repeat the live command for pedestrian, crosswalk and bridge. Prepare loads the saved PNGs, places the native R8 coverage and Protect planes, and reproduces the retained street feather. The frame revision covers the photo identity, native grid and decoded hashes of the original, fill and both planes.

The model sees the original, overlaid mask and saved fill at Fit. Native requests address any part of the frozen photograph in pixels. A proposal gives a target polygon and clean source rectangle, optionally with a pavement slope or paired top and bottom stripe edges. The renderer snaps supported endpoints, follows band width through the repair, and estimates tone drift separately for each band or gap. Texture that exceeds the donor's width reflects at its boundary. Repeated or mirrored texture is a photographic failure to look for.

The first preview and the single permitted revision both start from the saved fill. A revision needs an explicit native inspection inside the previous proposal and an account of the remaining defects. The terminal verdict records the preferred inspected result or rejection. Each published PNG is decoded and compared with the original outside coverage and under full Protect, and with the saved fill outside the proposed change. The event log records the actual inspection windows and returned image hashes. A refused proposal never consumes a rendered preview.

## Compare and score

Keep hand-picked regions, approved checkpoints, measures and the bridge's clean reference outside the live manifest. After the signed-in verdict, run a single control with the same renderer. A private control JSON contains the case revision, the provenance of its hand-selected guides, and the same regions field accepted by the preview tool.

```sh
node control.mjs "$trial/inputs/boat.json" "$trial/boat" "$private_control"
node score-holdout.mjs "$trial/inputs/bridge.json" "$trial/bridge" "$bridge_fixture"
node score-crosswalk.mjs "$trial/inputs/crosswalk.json" "$trial/crosswalk" "$retained_edge_fits" "$street_fill/coverage.r8"
node review.mjs "$trial/review-plan.json" "$trial/blind"
node still-review.mjs "$trial/blind" "$trial/comparisons.html"
node serve-review.mjs "$trial/blind"
```

The private review plan has a cases array. Each entry specifies its title, manifest and session paths, comparison method name, optional control flag, optional named reference files, and named native detail centers as triples of label, x and y. Paths are relative to the plan. Pair-only entries set `pairOnly` to true. The retained November 27 plan is linked from the brief.

Open the printed loopback URL. The viewer serves the anonymous images and records explicit photographer submissions locally. The browser's download preserves the actual left and right letters for every verdict, including comparisons where the photographer changed the pair. Decode the download or the local photographer-verdicts.jsonl file using its matching review key.

```sh
node record-verdicts.mjs "$trial/blind/method-key.json" "$download" "$trial/photographer.json"
```

A browser that can read the entire local directory can also open `review.html` directly. A desktop file portal may give it access only to that HTML file. The loopback viewer supports those browsers. The self-contained comparisons file also opens directly and embeds the initial pairs at Fit and at each native detail center. The synthetic `retouch-trial` verification target exercises the actual stdio tools with active Protect, two rendered proposals and stale-request refusals.

## One marking from its visible ends

For a marking trial, add a `marking` object with `left` and `right` arrays to a copy of a frozen source manifest. Each array holds the native column, center row and full observed width. Select two exposed ends on the original and a native `detail` box around the join. Keep the clean reference with the operator.

The renderer reads transverse RGB profiles across clean columns at both ends. It aligns their paint edges and interpolates their signed differences from local pavement. Inside the selected strip it combines this profile with the saved pavement tone and fine texture. Crossing removal or Protect coverage while sampling either end invalidates the proposal. The Console can request one render and must inspect the whole detail box on the source, saved fill and candidate. The scoring scripts check the renderer, guides, frozen input, reviewed PNG and completed verdict before scoring.

```sh
node run.mjs live "$trial/bridge.json" "$trial/bridge"
node score-holdout.mjs "$trial/bridge.json" "$trial/bridge" "$bridge_fixture"
node marking-review.mjs "$trial/bridge.json" "$trial/bridge" "$trial/bridge-review.html" "$bridge_fixture/clean-reference.png"
```

The [November 27 protocol](../../../artifacts/research/generative-retouch/marking-sdr-BEcWSA/protocol.json) records the bridge continuation criteria. The [street protocol](../../../artifacts/research/generative-retouch/marking-sdr-BEcWSA/crosswalk-protocol.json) identifies the single measured stripe. After the bridge gate passes, use the same live and crosswalk scoring commands with the street manifest. Supply the private street review-context JSON to `marking-review.mjs` as its fourth argument to include the full original overview, the opposite join and the earlier B. Each HTML file embeds its own images.
