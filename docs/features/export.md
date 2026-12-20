# SDR and HDR JPEG and HEIC export

## Status and scope

Individual and batch **JPEG export** is implemented for the current managed-library sources. Quick presets produce ISO 21496-1 HDR JPEG for verified HDR Sony RAWs and durable merge masters and supported ISO HDR JPEGs, and SDR JPEG for ordinary raster photographs. Platform and reader evidence is recorded in [testing](../testing.md#jpeg-export). This bounded delivery does not complete the [full HDR roadmap](README.md#full-hdr-completion-checklist).

Custom also exports [SDR or ISO gain-map HEIC](hdr-file-support.md#heic-gain-maps). Quick presets remain JPEG, including for HEIC inputs. Last custom retains the chosen format. Additional formats, broader HDR file import, watermarks and named export presets remain planned. [Output sharpening](output-sharpening.md) adds export-only Off/Low/Standard/High choices; its acceptance status is recorded separately.

HEIC export and output preview require a system encoder **and** decoder. Check `heic.available` in export capabilities and report `heic.reason` if unavailable. A saved HEIC preset stays disabled until support returns; it never silently writes a JPEG.

## User workflow

Use **Export** in Editor or Library, or **Export this photo…** / **Export selected photos…** in the shared photo menu. Header export waits for pending selection operations and uses the entire selection, including unloaded and filtered-out records. With no selection, it uses Editor's active photograph or Library's focused photograph. Equivalent menu targets are deduplicated.

The chooser displays the photo count, expected HDR/SDR counts and remembered destination. Choose a destination the first time. Later quick exports start immediately in the displayed folder. **Change folder…** replaces that grant; cancelling the picker preserves the previous one. Missing, inaccessible or replaced folders require another explicit choice and never redirect automatically.

| Action          |               JPEG quality | Size              | Output         |
| --------------- | -------------------------: | ----------------- | -------------- |
| Maximum quality |                        100 | Full working size | Auto per photo |
| High quality    |                         90 | Full working size | Auto per photo |
| Smaller file    |                         80 | Full working size | Auto per photo |
| Last custom     |                      Saved | Saved             | Saved          |
| Custom…         | Integer 1–100 (default 90) | Configurable      | Configurable   |

JPEG quality 100 is lossy. Quick presets retain original basenames, rename collisions automatically, and keep camera/copyright metadata without location or private camera identifiers. Last custom is saved atomically with acceptance of a Custom job; cancelling the dialog or picker and using quick presets do not replace it.

Custom offers Auto, SDR, or HDR (gain map) in the selected file format. API and MCP requests may set `format: "heic"` or `format: "jpeg"`; omitted means JPEG. **Full working size** uses each photo's committed dimensions. **Longest edge** and **Fit within** reduce larger working images and preserve the aspect ratio. Set the working resolution in **Editor → Upscaling**. Last custom retains its sizing maxima and other preferences when opening settings from an older release. The accepted manifest freezes each photo's working settings and final size policy. Names, metadata and collision options apply to the entire selection. Explicit HDR reports how many selected sources are unsupported.

Progress and retained results use Background tasks: exported, skipped, failed and cancelled counts, per-file errors, cancellation, dismissal and **Show in folder**. Accepted jobs protect their sources from Trash until each file finishes. Editing, browsing, organization and background import remain available. Cancelling preserves completed output and waits for publication in progress. Quit uses the existing task confirmation and cleanup.

The [standard enlargement brief](upscaling.md) records the frozen method, resource
limits and focused evidence. Output edges remain limited to 32768 and the existing
floating-point image limit permits at most 33,554,432 output pixels; RAM/VRAM and
encoder admission may refuse smaller requests. Refusal never reduces requested
dimensions or substitutes a method. Output sharpening uses final output pixels;
the optional FSR decision remains separate backlog work. [Final-size proof](output-proof.md)
is implemented as Output preview in Custom export and through the shared Console API.

Custom export expands into settings beside an independently scrolling proof
canvas. **Preview output** encodes and decodes a temporary JPEG or HEIC without choosing
a destination. Pixel changes require **Update preview**; the previous proof stays
visible with an out-of-date label. Native output-pixel inspection, frozen batch
navigation, local HDR/SDR choice, ownership and limits are documented in the
[output-proof brief](output-proof.md). Export acceptance remains independent of
proofing and always uses the current validated settings.

**Output sharpening** offers Off, Low, Standard and High at original or resized
dimensions, initially Off. The setting is shared by Output preview and Console,
frozen into accepted jobs and retained by Last custom. Quick exports remain Off.
Changing strength marks a displayed proof out of date. The [operator contract](output-sharpening.md)
records placement, quality gates, resource handling and native/client limits.

## Rendering and metadata

Export reads managed originals or durable merge masters with immutable committed processing settings. It has a separate Node worker and temporary working directory, independent of preview requests and display headroom. A matching prepared HDR working asset can be reused from the main-owned preview cache after validating its preparation identity, descriptor, dimensions, byte count and complete hash. The lease pins that immutable asset until the isolated worker exits; a missing, mismatched or damaged cache entry falls back to original decoding. Committed Light edits remain frozen independently of reusable source preparation. Metadata, source identity, revisions, output settings and processing/codec versions belong to the accepted manifest. Export makes no history entries or browsing revisions.

HDR sources use the existing white balance, lens preparation, Light operators and versioned ACES 2 direct SDR / fixed Rec.2020 HDR renditions. The HDR rendition is applied once. Raster inputs use their authored color-managed SDR appearance with the implemented Light operators. Orientation is normalized once. Transparency is flattened onto white in linear light. Original-size exports stream directly into encoder buffers without a float rendition scratch file or identity resize. Actual resizes retain separable Lanczos3 in linear light, preserving identical output geometry. The gain map is generated after resizing; no 8-bit preview supplies HDR values.

SDR is baseline JPEG, sRGB ICC and 4:4:4 chroma. HDR uses the same controlled SDR JPEG as its primary plus a full-resolution three-channel gain map, with alternate Rec.2020 color signaling. The supplied SDR primary must decode identically before and after HDR packaging. Color/reconstruction information survives every metadata policy. ISO-aware readers can reconstruct HDR; ordinary readers display the supplied SDR image. Gain-map XMP is disabled: the pinned encoder cannot represent both alternate gamut and independent channel metadata in that mode. See the [format matrix](hdr-file-support.md#enabled-export-variants).

**Maximum quality HDR ([#164](https://github.com/VaclavKlima/Irodori/issues/164)).** At JPEG quality 100 the gain map uses one log-gain scale, three independent RGB gain values, equal `1/64` ISO offsets, serpentine rounding-error diffusion and optimized Huffman tables. This reduces broad color and brightness steps in smooth gradients; it does not blur or dither the source photograph. The SDR primary, gamut, headroom and metadata policy are unchanged. Qualities 1–99 retain the previous map encoding. Selection is by the resolved HDR output and quality, not by action name or camera, so Custom, Last custom and Output preview use the same rule as Maximum quality. The codec identity changes in the frozen export and Output preview, not in the RAW preview, edit history or previously exported files.

The [v3 Bazzite qualification](../../native/irodori-codec/README.md#v3-correction-and-bazzite-acceptance)
verified full-size native/WASM equality and corrected a color error on exact
unity-gain regions. The [Apple Silicon qualification](../../native/irodori-codec/README.md#apple-silicon-v3-qualification--december-7-2026)
verified the native upgrade against previous Mac output and the uncompressed
HDR target. Exact SDR-primary preservation is required on both; identical
rounding noise across different lossy encoders is not. Older native helper
manifests are refused; this does not change existing JPEG files.

Scene-linear RAW and merge renditions use bounded native Dawn compute in the isolated export worker. White balance and Light edits share the preview operators, and both full-precision ACES targets share source uploads. Authored HDR JPEGs preserve their independent primary and bypass a second ACES transform. Raster/authored-HDR rendition and explicit CPU diagnostics remain separately scoped legacy routes under the [GPU-only migration](../gpu-processing.md). Default/automatic scene-linear GPU failures discard partial tile results, retire resources and fail explicitly; a later GPU retry retains the frozen settings and prepared source without CPU rerendering.

Export retains the analytic ACES transform and compensated two-float arithmetic. Its logarithm and exponential range reduction uses generated high/low constants, with polynomial remainders below that arithmetic's precision; these are mathematical constants rather than sampled photographic transforms. Independent Float64 CTL comparisons retain the existing tolerances. Native-size HDR exports can retain a bounded five-float intermediate per pixel so CPU primary-JPEG encoding overlaps the remaining GPU HDR computation. The retained workspace is admitted only within the device limits and a 1 GiB GPU allocation budget; larger inputs use the same full-quality single-pass tiles. A failed HDR stage drains early JPEG work, closes the GPU owner and propagates the error without CPU recovery. Every source strip and the complete source hash are validated before early encoding begins.

The bundled encoder is **libultrahdr 2.0.2**, linked with libjpeg-turbo 3.1.0. On Bazzite Linux x64, export uses the checksummed Rust codec host; on macOS arm64, the existing native helper uses ARM NEON. Both retain at most four upstream encoder threads, accurate integer DCT and the explicit best-quality preset. The full-resolution multichannel gain map, ISO metadata and supplied 4:4:4 SDR primary retain their existing settings. Linux x64 requires its native helper and reports missing/corrupt/non-executable helpers before accepting HDR export; helper execution failures fail the job. Other platforms retain their separate Emscripten 4.0.20 single-threaded Node-only WASM recovery. The explicit WASM encoder setting remains a diagnostic control, and the WASM decoder remains the production HDR JPEG import path. Irodori checks executable SHA-256 hashes before execution or loading. RAW preparation exits before the encoder is loaded. Linear Rec.2020 binary16 input preserves values relative to SDR white. Irodori's nominal 100-nit reference describes its renderer, while gain-map reconstruction is relative to the primary's white. The codec uses 203-nit units. Its target argument is 203 times the actual maximum HDR channel after resizing (bounded to 1.01×–10× white). This metadata lets a capable reader apply the full gain map whenever the content fits its display. It does not alter pixel values, normalize exposure, depend on a monitor, or change Irodori's fixed nominal 1000/100 renderer. Scaling pixels by `100/203` incorrectly dims the exported HDR rendition and is no longer used. The WASM heap is capped at 2 GiB; native admission retains the same conservative allocation estimate and checks measured peak process RSS against 2 GiB, and the existing 512 MiB floating-point source bound remains. Unsupported allocations fail explicitly without changing requested dimensions. Reproducible build instructions and full notices are in [vendor/ultrahdr](../../vendor/ultrahdr/README.md).

Metadata is constructed from an allowlist before HDR packaging, never copied wholesale. Camera/copyright keeps Make, Model, LensModel, capture date, aperture, shutter time, ISO, focal length, Artist and Copyright when present. Copyright only retains Artist/Copyright. None retains required color/reconstruction information. GPS, serial numbers, camera thumbnails, MakerNotes, descriptions and internal paths are excluded. Derived merges do not fabricate camera/exposure EXIF or infer copyright from unrelated sources.

## Persistence, admission and recovery

Catalog migration **17** creates versioned preferences, persistent opaque destination grants, immutable accepted jobs, and per-file publication records transactionally. The renderer and editing MCP pass photo/preparation/destination IDs and validated options; they cannot grant arbitrary write paths. Only the main-owned native folder picker creates grants. Directory realpath, device/inode identity and access are revalidated before writing/publication and after restart.

Preparation captures target order and committed revisions without long-lived leases. Before acceptance, pending editor changes are flushed, every target/revision is revalidated and the manifest plus accepted Custom preferences are committed atomically. Subsequent edits cannot change output. One exporter processes one photograph at a time. Scheduler admission drains import preparation before expensive export work; foreground preview/edit/merge demand cancels and retries unfinished isolated rendering. Completed original decoding is retained in a separate main-owned preparation directory, with an identity and descriptor written only after the decoder has exited. A retry validates that descriptor and all prepared bytes before reuse; disposable rendition and encoder output is cleared separately. Decoder and encoder WASM heaps never coexist in one process. Working-asset leases and owned preparation are released after success, failure, cancellation and shutdown; restart recovery removes interrupted owned scratch without resuming encoding. Normal import preparation parallelism is unchanged when export is inactive.

Each destination file begins as a uniquely named, exclusively created owned partial in that filesystem. Irodori validates, hashes and syncs the bytes, records publication intent, then uses an exclusive hard link for atomic publication without replacement. Filesystems that cannot support this operation fail explicitly. Directory synchronization is performed on Unix; Node does not provide equivalent directory fsync on Windows. Cancellation does not interrupt publication already in progress.

After an abrupt exit, running jobs are retained as interrupted. Publication intent is reconciled only when the recorded output inode and content hash match. Cleanup removes recorded partials only when their file identity still matches; foreign replacements and completed files are preserved. Missing destinations retain the interrupted evidence. Encoding and unfinished publication never resume automatically. Installer durability, network filesystems and platform-specific power-loss guarantees require separate verification.

## API and verification

The typed bridge exposes capabilities, preferences, destination choice, prepare/dispose/start, results and Show in folder. Editing MCP exposes `irodori_get_export_capabilities`, `irodori_get_export_preferences`, `irodori_prepare_export`, `irodori_dispose_export_preparation`, `irodori_start_export` and `irodori_get_export_results`; existing task tools cancel/status/dismiss. UI and MCP use the same application validator and job service. An application-authorized destination ID is required; MCP cannot supply a new path.

Internal per-file diagnostics retain actual renderer/encoder backends, source preparation provenance (decoded, preview cache, retained retry or managed master), fallback reasons, admission/retry counts, source validation, rendering, encoding and durable publication timings. `IRODORI_EXPORT_DIAGNOSTICS=1` also logs them. `IRODORI_EXPORT_BACKEND=cpu` and `IRODORI_EXPORT_ENCODER=wasm` force the portable paths for diagnostics; `gpu` and `native` require those accelerators rather than accepting failure fallback. These settings do not change quality, dimensions or edits.

Targets are `export-model` and `export-jpeg` (Node), `export-gpu` and `export-native` (RAW/processing), `export-context` (service), `export-rendering` (RAW/processing) and `export-ui` (hidden Electron). Coverage includes complete selection, settings persistence, source leases, revisions, collisions, failures, cancellation/publication boundaries, restart reconciliation, metadata, orientation/alpha, linear resize, real Sony decoding, durable master input and independent gain-map reconstruction. The Float64 oracle and ISO parser use a separate JPEG reader and licensed synthetic vectors. Chart interiors require relative errors within 3% / 5% / 10% at quality 100 / 90 / 80. File correctness does not certify physical HDR display brightness. Keep broader HDR import, all-platform reader and full-roadmap acceptance open.

`npm run benchmark:export` measures twenty quality-100 original-size Sony RAW exports through the real library job service: ten fresh-worker samples followed by ten subsequent samples. Every file decodes the managed original in fresh workers; subsequent samples may use OS and driver caches. Acceptance, source hashing, encoder execution, publication hashes, fsync and scratch cleanup are included. The p95 gate is 4 seconds for each series on the measured M4 Pro. The benchmark reads JPEG sampling factors directly and requires the GPU renderer and native encoder; fallback timings cannot pass as hardware evidence. Libraries, destination files and codec scratch are isolated and cleaned. Native installers, other platforms, physical HDR luminance and other image sizes require separate evidence.

A separate benchmark case measures ten exports with a validated warm working source and ten exports interrupted once after complete original preparation. Warm-source p95 retains the four-second limit; the retry series reports end-to-end interruption overhead separately. Neither series substitutes for the unchanged cold original-decode gate. Both require full original dimensions, GPU/native backends, bounded memory, 4:4:4 output and durable publication, and the retry series requires evidence that the completed preparation was retained.
