# Sony DSLR-A900 · 24 MP RAW fixture

`_DSC7969.ARW` is an unchanged outdoor photograph of a rusted farm implement in tall grass. Fine vegetation, angular edges, deep shadows and sky give this frame useful variation for testing RAW decoding, masks and rendering.

## Source and permission

- Source and credit — unnamed contributor to [raw.pixls.us](https://raw.pixls.us/), entry 5858 for Sony DSLR-A900, deposited 2022-08-14. The public catalogue does not give a photographer name for this entry.
- [Original file](https://raw.pixls.us/data/Sony/DSLR-A900/_DSC7969.ARW) · [Directory](https://raw.pixls.us/data/Sony/DSLR-A900/) · [Catalogue](https://raw.pixls.us/json/getrepository.php) · [Entry via download endpoint](https://raw.pixls.us/getfile.php/5858/nice/Sony%20-%20DSLR-A900%20-%2012bit%2012bit%20compressed%20%283:2%29.ARW)
- The archive’s submission form requires the contributor to hold the rights and dedicate the file to the public domain. Entry 5858 explicitly lists [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/). This permits copying, testing, benchmarking, modification and redistribution, including the original in a public Git repository. This dedication applies to the photograph. See the [legal code](https://creativecommons.org/publicdomain/zero/1.0/legalcode).
- Checked 2026-12-24. The catalogue checksum, original mirror download and entry download all agree. No bytes or metadata have been altered. The adjacent manifest records the file-specific evidence.

| Property                 | Value                                                              |
| ------------------------ | ------------------------------------------------------------------ |
| Original file            | `_DSC7969.ARW`                                                     |
| File size                | 37,933,568 bytes                                                   |
| SHA-256                  | `ac7c1532df77c321e8010aa1be60c1b9f245b1ac0db6f38fe617a73aae81af50` |
| Camera and mode observed | Sony DSLR-A900, 12-bit ARW, ISO 200                                |
| Stored and active image  | 6080 × 4048, 24,611,840 pixels                                     |
| Default crop             | 6048 × 4032, 24,385,536 pixels                                     |

From this directory, run `shasum -a 256 -c SHA256SUMS` on macOS to verify the original.

## Privacy check

The full sensor image was decoded at native resolution. Visual inspection covered the scene, the 1616 × 1080 embedded preview, the 160 × 120 thumbnail and the 40 × 30 metering image. No identifiable people, addresses, vehicle plates, personal documents or private screens were observed. ExifTool 13.68 inspection of EXIF, Sony maker notes and available XMP/IPTC fields and embedded previews revealed no personal name, contact information, GPS position or camera or lens serial number. ExifTool reported a minor empty PrintIM block. No generated preview or metadata dump is included.

On 2026-12-24 the Mac check independently matched the supplied bytes against
the public entry and its CC0 link, and checked the archive's contributor
declaration. It repeated the full 6080 × 4048 decode with the bundled LibRaw
WASM 0.22.3, reviewed the image and all three embedded images, and checked
the metadata including maker notes with the repository's ExifTool 13.59.
The same privacy findings and minor PrintIM warning applied.

## Reproduction and limits

A local native build of LibRaw 0.22.3 from the source archive pinned in `vendor/libraw/sources.json` opened, unpacked and rendered the full sensor frame. The observed normalized make and model were `Sony` and `DSLR-A900`. The loader was `packed_load_raw()`. The archive’s mode label includes “compressed”. Select the decoder path from validated sensor metadata and loader behavior. The observed 2 × 2 LibRaw CFA indices were `[0, 1, 3, 2]`, with three colors, square pixels, zero active margins, flip 0, black 128, white 4095 and as-shot multipliers `[2688, 1024, 1516, 1024]`. These are sample observations. Read each image’s own calibration.

The native check establishes file integrity and decoder compatibility on the inspection host. Validate the bundled Irodori decoder, camera profile, color, memory limits and actual Metal path separately on macOS. Report dimensions at each stage. The active area and default crop both exceed 24,000,000 pixels. Report full-image runs separately from any explicit 6000 × 4000 crop.
