# Depth Blur

In the Editor, open **Blur** and choose **Generate depth map**. Purple marks the far end of this photograph’s relative depth scale (0). Yellow marks the near end (100). The outline on the bar marks the depth interval that stays in focus. Drag the upper **Far** tab or the lower **Near** tab to change a boundary. Drag inside the outline to move both boundaries at the same width. **Click to focus** centers the interval on a depth sampled from the photograph, within the ends of the scale.

The grips and the editable Far and Near values follow the drag. Release to refresh the photograph, or press Escape to cancel. Tab to a grip and use the arrow keys for one-point changes. Shift+Left/Right moves the whole interval. To enter an exact boundary, type its value and press Enter. Background blur affects the far side of the protected interval. Foreground blur affects the near side. Soft, Round bokeh, Six-blade bokeh and Directional motion share these controls. Motion angle rotates the directional kernel.

**Photo** shows the result using the Editor’s normal SDR or HDR presentation. **Map** shows the corrected depth in Viridis. **Overlay** mixes the map and the edited pre-blur SDR photograph equally. The three views share the same cropped pixel grid, pan and zoom. At 100%, one photo pixel occupies one CSS pixel. Use the scroll-wheel button to pan while drawing.

Switching views keeps the current image at the same pan and zoom until the selected view has drawn its first frame. Selecting Overlay prepares the pre-blur photograph. Later switches, zooms and pans reuse it within the draft.

Map and Overlay show the selected brush’s actual depth change as you draw, including its strength and feather. Releasing the pointer keeps the stroke visible. You can begin another stroke while the previous one is being accepted. Brush input resumes when the selected view is visible.

For a missed detail, sample a nearby surface in the same depth plane and select **Paint sampled depth**. Add and Subtract move depth by up to the selected Strength in percentage points. Restore pulls the stroke toward the original estimate. Brush diameter is measured in original oriented photo pixels. Feather softens the edge. Each freehand path affects a covered pixel once, including where the path crosses itself. Subsequent strokes accumulate and clamp to 0–100. Undo stroke and Redo stroke operate within the draft. **Apply** publishes one photo-history entry, and **Cancel** discards the pass. **Edit depth map** reopens the saved base and its ordered corrections.

## Model, registration and rendering

The bundled FP32 Depth Anything V2 Small graph runs in an owned Node worker with ONNX Runtime WebGPU and disabled CPU inference fallback. Generation verifies the source fingerprint, decodes an oriented neutral proof, resizes the longer edge to 700 using bicubic RGB, centers the shorter edge with replicated padding, and applies ImageNet normalization. Only the unpadded output participates in min/max normalization. The base stores unsigned little-endian 16-bit samples, native dimensions, model identity and SHA-256. The decoder, GPU model and weights run locally. The packaged compressed weights occupy 93,492,102 bytes. The weights and license travel with the application. [Model provenance and Apache 2.0 license](../../assets/app/depth-blur/NOTICE) · [Feasibility study](depth-blur-research.md)

The fixed input uses the pinned upstream FP32 export at revision `4472b7362082ad9968fee890ca0f1e5aca36b93d`. To reproduce the graph, specialize `pixel_values:1,3,700,700` with ONNXSlim 0.1.99 and ONNX 1.23.2, then serialize deterministically. The resulting 100,741,351 bytes have SHA-256 `b03c7da1e1a554b9513cd96e1fe1256afadb0bd069f976f9b200152208d1aae6`. The package manifest pins the graph and each compressed part. [Pinned model export](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d) · [Package manifest](../../assets/app/depth-blur/manifest.json)

The shared Dawn compositor bilinearly samples the base, maps crop and lens coordinates to the original oriented grid, and evaluates native brush segments there. The blur uses 192 samples in linear light with premultiplied alpha. It excludes sharp nearer surfaces from a farther surface’s gather and composites coverage from defocused nearer surfaces within their own footprint. It retains above-white RGB. Both strengths at zero bypass the compositor. The kernel uses up to 2.4% of the longer native edge, capped at 64 pixels. Banded dispatch bounds GPU allocations. The operation checks current RAM and VRAM admission and reports GPU failures so the user can retry.

The Editor’s WebGPU canvas shares the native depth and brush equations. It evaluates the visible area at display resolution, smooths brush edges across a display pixel, and includes the intermediate pointer samples supplied by the device. The frozen SDR overlay texture includes mip levels for zoomed-out viewing. Native inspections and exports continue to sample the stored path in the original photo grid.

Blur runs after accepted Retouch and before downstream detail, crop, tonal adjustments and output resizing. Sony RAW and merged scene-linear sources retain their working color space. An ISO gain-map JPEG supplies its own HDR working pixels and independent authored SDR primary. The photo folder’s settings database stores one verified base per content hash and photo, with immutable references from edit history and Versions. Preview-cache identity includes the edit. A frozen export retains its accepted map, strokes and controls even when the live photo changes.

## Managed Console

Open the frozen active Editor photo with `irodori_open_depth_blur`. The reply supplies the draft ID, expected revision, generation, grid identity and current cropped dimensions. Pass them back to draw, edit and inspect. Supply a UUID for each stroke and reuse it for an identical retry. Each later operation uses the generation in the returned draft. The Editor can display a Console-owned pass while the Console retains edit ownership.

`irodori_draw_depth_stroke` takes native photo pixel-edge coordinates. `irodori_edit_depth_blur` supports sampling, focus, controls, view selection, stroke Undo/Redo, Apply and Cancel. `irodori_inspect_depth_blur` returns matching Photo, Map or Overlay regions as SDR PNGs. Use a native region and a maximum edge at least as long as that region for 100% inspection. The image limit is 2048 pixels per side and 8 MiB encoded. Ending the request releases its draft. The editing guidance topic is `depth-blur`.

## Bazzite verification

Against the original study maps, the aspect-padded graph gave the following results on both Radeon adapters. Errors use the normalized 0–1 depth scale. [Flamingo and bicycle originals and attribution](../../assets/tests/images/raster/wikimedia/object-selection)

| Photograph           | Unpadded grid | Pearson correlation | Mean absolute difference |
| -------------------- | ------------- | ------------------: | -----------------------: |
| Two Andean flamingos | 700 × 516     |              0.9971 |                   0.0209 |
| Bicycle              | 514 × 700     |              0.9777 |                   0.0411 |

The checks cover native maps and brush math, source registration, both sides of an occlusion boundary, alpha and HDR processing, all four styles and motion angle. The Editor/Console case compares identical freehand paths, sample values and lossless native inspection pixels. It checks the minimum 1100 × 700 Console-open layout, draft and photo history, portable base bytes, checkpoints and restart. The source cases use a licensed SDR photograph, a Sony ZV-1A RAW, a newly published `sony-merge-v4` master and a synthetic authored gain-map JPEG. HDR and SDR exports freeze the edited source. The HDR chart’s four-times-reference-white patch survives re-encoding. The managed Console inspections are SDR.

At native size, the generated map softened the rear flamingo’s toes and broke up the bicycle’s horizontal spoke against the darker background. Add strokes around the ankles and toes recovered the webbed outline. A five-pixel sampled-depth stroke restored the continuity of the horizontal spoke while nearby unpainted spokes remained softer. Along both measured centerlines, the corrected RGB samples matched the source exactly. The corresponding generated-map-only renders differed from the source by more than 0.005 mean absolute linear RGB.

The automated Console test uses the managed hook, request gate and MCP stdio transport, with an isolated CLI fixture supplying the session. The HDR export test compares each encoding with its decoded input and checks independent reconstruction at two headrooms. On both adapters the nominal 4.0 patch measured 3.982421875 after input decoding, exactly 3.982421875 after native blur, and 3.939453125 after JPEG re-encoding. The independent JPEG reader uses Python 3 and libturbojpeg 3.2.0 discovered through `pkg-config`. [Independent JPEG test prerequisites](../../tests/jpeg-ycbcr-reference.md)

The initial November 29, 2026 checks passed all nine Depth Blur cases in background mode on both Bazzite GPUs. The four targets were `depth-blur-gpu`, `depth-blur-photographs`, `depth-blur-editor` and `depth-blur-sources`. Including the shared fast checks, the Radeon 610M run passed 1,145 cases in 262.45 seconds. The RX 7900 XTX run also covered two shared model-loader cases and passed 1,147 in 199.92 seconds. Both runs completed with zero failures or skips.

Two earlier 610M RAW and merge export tasks reported only an aggregate failure. Their individual reruns and both subsequent batches exported those files successfully. The test now records each file’s diagnostic if an export fails. The hidden Wayland window timed out during a screenshot attempt. The final layout check measured the photo, inspector and open Console bounds directly and verified pointer hits at 1100 × 700.

The November 30 drawing and navigation checks covered the Editor, native brush math and the two photographic subjects. The RX 7900 XTX batch passed 1,144 checks in 139.38 seconds. Its final brush, pan and 2× density check also passed (17.6 seconds). On the 610M, 1,136 fast checks and the Editor/Console replay passed before the Wayland session ended. The remaining seven cases passed after resuming in a hidden window (58.1 seconds).

At 400% zoom on both adapters, a 20-pixel brush at full feather produced 37 distinct changes in depth across its radius. The first stroke and a second stroke stayed visible while the first acknowledgement was held. At 100%, a 120-pixel keyboard pan and a 72-pixel middle-button drag revealed the resident overlay immediately, with one photograph request per draft and zero region requests during navigation. In the newly exposed patch, each mean RGB channel was within four 8-bit levels of a separate native inspection. The same Editor test checks that the canvas follows a simulated 2× display density. It exercises captured middle-button input in a hidden window. Physical pointer lock and Retina presentation require foreground checks.

Sources are limited to 32 megapixels and 8192 pixels per side. A pass accepts up to 256 strokes, 4096 points per stroke and 65,536 total points. Fine toes, spokes, hair, glass and reflections can require manual correction. The photographic checks qualify the inspected subjects and painted regions. Other scenes and physical HDR display appearance need their own evidence. [Implementation and device results](https://github.com/VaclavKlima/Irodori/issues/154) · [Apple Silicon verification](https://github.com/VaclavKlima/Irodori/issues/155)

## HDR view switching

Before the fix, switching from Photo to Map on the committed Sony ZV-1 RAW reproduced the GPU error on an Apple M4 Pro running macOS 26.7. The Editor now waits until the working frame matches the requested HDR asset URL, pixel hash and prepared-mask identity.

All nine `depth-blur-editor` and `crop-working-preview-ui` cases passed on this Mac. In an isolated HDR Display P3 window, the test switched from a pending Photo to Map and then Overlay. After releasing the Photo reply, the 4 × 4 Overlay pixel sample matched the earlier settled view. Zoom remained at 100%, background blur at 80 and the brush stroke was still undoable. The test used a 4 GiB GPU budget and automatic RAM after automatic admission refused depth-map generation with the full-size RAW open. [Regression](https://github.com/VaclavKlima/Irodori/issues/156) · [Bazzite verification](https://github.com/VaclavKlima/Irodori/issues/157)

Foreground compositor checks on December 1 captured 1,858 native window samples on the Sony RAW and 998 on the SDR flamingo JPEG. With Map or Overlay preparation deliberately held, the sampled region stayed on Photo and switched directly to the selected view. It also stayed on Map during a delayed return to Photo. Repeat switches and rapid selections preserved the final pixels, 100% zoom, a 40-pixel pan on each axis, background blur at 80 and one undoable stroke. The settled Map and Overlay samples matched independent inspections of the same region within 10 levels per 8-bit channel. Each draft requested the Overlay photograph once.

On the M4 Pro with macOS 26.7 and Electron 44.3.0, all six Depth Blur Editor and five crop working-preview cases passed in a foreground run reporting HDR Display P3. Including shared checks, the run took 132.60 seconds with 1,113 passes and zero failures. The runner reported incomplete for 34 Linux x64 native RAW checks. [Regression #156](https://github.com/VaclavKlima/Irodori/issues/156) · [Bazzite verification #157](https://github.com/VaclavKlima/Irodori/issues/157)

**Bazzite, December 4:** The foreground cases used the Sony RAW and SDR flamingo
on the LG monitor at 1×, GNOME Wayland in SDR, automatic RAM and 4096 MiB GPU.
The configured depth canvases reported RDNA 3 (RX 7900 XTX) and RDNA 2 (610M).
The direct Photo/Map/Overlay transitions passed on both: 957/681 compositor
samples on the XTX and 1,246/538 on the 610M (RAW/raster). The pan cases set a
1440 × 900 content area so the native-size photograph actually extends beyond
the viewport, including on an ultrawide desktop. XTX: 1,152 passed in 155.80 s.
610M: 1,151 passed, one brush-Undo assertion failed in 194.22 s; that exact
case passed unchanged in a 21.5 s invocation. With the final shared native
resize helper, the combined view-switch, crop working-preview and focus-range
targets then passed **1,154 cases, zero failures or skips on each adapter**:
158.32 s on XTX, 223.15 s on 610M. On the MSI monitor the RAW/raster cases
sampled 1,750/1,155 frames on XTX and 1,976/1,069 on 610M. These checks cover
HDR-source switching, not physical HDR presentation.

## Focus range bar

On December 1, 2026, the 24 px bar and its number fields fit the 1100 × 700 Editor with Console open on the M4 Pro. With background blur at 80 on the flamingo JPEG, dragging 40–60 to 55–75 sent zero depth updates and zero photo-frame requests during movement. Release sent one of each. The outline, grips and numbers held their released positions while the test delayed acknowledgement. The same 20-point interval stopped at 0–20 and 80–100. Both tabs remained independently draggable when they met at 20.

On December 4 the same foreground pointer, keyboard, number-entry, sampled-focus
and one-Undo checks passed on **both Bazzite Radeons**. The configured depth
canvas reported RDNA 3 on the RX 7900 XTX and RDNA 2 on the 610M; the native
workers used the corresponding PCI devices. The actual 1100 × 700 captures
showed the bar and grips above the open Console. On the MSI monitor at 1×,
GNOME 51.1 Wayland in SDR, `depth-focus-range` recorded 1,143 passes with
no skips on each adapter (83.55 s and 88.05 s). The harness now waits for
the restored Wayland bounds before accepting the resize. See [#159](https://github.com/VaclavKlima/Irodori/issues/159).

The foreground Editor checks covered Tab and held arrows, Shift+Left/Right, Escape, invalid and fractional number entry, and Click to focus in Photo view. Apply advanced photo history by one revision and Undo removed the pass. On macOS 26.7 with Electron 44.3.0, both `depth-focus-range` cases passed. Including shared checks, the target recorded 1,104 passes and zero failures in 66.67 seconds. The runner reported incomplete for 34 Linux x64 native RAW cases. [Focus range follow-up](https://github.com/VaclavKlima/Irodori/issues/158) · [Bazzite verification](https://github.com/VaclavKlima/Irodori/issues/159)
