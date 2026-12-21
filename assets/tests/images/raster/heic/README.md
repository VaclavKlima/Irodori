# HEIC primary-image chart

`primary-p3.heic` is an original synthetic test chart (Apache-2.0), not a
photograph. SHA-256: `38d244d4e8292a374e281ce4b1b9c6e71a475a10e0175d402c7caff9296ecd01`.
Both images were visually reviewed. The file has no thumbnails, personal data,
XMP or IPTC; its only EXIF fields are orientation. Keep it out of app packages.

The **second** item is primary. Both have a 2688 × 896 coded image, HEIF
rotation 3 and matching EXIF orientation 6. The displayed primary is 896 × 2688,
blue above orange; the first item has the opposite order. The NCLX profile
specifies Display P3 primaries, sRGB transfer and full-range BT.601 YCbCr.
The sRGB interiors should be near `[0, 142, 205]` and `[216, 81, 0]` after
conversion and clipping, not the coded P3 values.

Generation recipe (Pillow 11.3.0, pillow-heif 1.1.1, libheif 1.20.2 and x265
4.1 on Apple Silicon; not required to run tests):

```py
from PIL import Image
import pillow_heif

pillow_heif.register_heif_opener()
image = Image.new("RGB", (2688, 896), (200, 90, 30))
image.paste((50, 140, 200), (1344, 0, 2688, 896))
exif = Image.Exif()
exif[274] = 6
image.info["exif"] = exif.tobytes()
image.save("primary-p3.heic", quality=100, save_all=True,
           append_images=[image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)],
           primary_index=1, color_primaries=12, transfer_characteristic=13,
           matrix_coefficients=6, full_range_flag=1)
```

## HDR charts

Both are original synthetic 192 × 128 charts under the project license, not
photographs. Both primary images and maps were checked; no thumbnails or
personal information are present. Metadata contains only color and geometry,
and in the Apple-layout case the generated gain-map fields. No camera or
physical-display acceptance is implied.

- `iso-p3.heic` (SHA-256 `ae4deac798b04c6a52aa070a4221e46720d4c049501be5b438d84fb63f5df734`):
  generated on macOS 27.2.1 with Core Image `HEIFRepresentationOfImage`,
  Display P3, RGBA8, quality 1, `kCIImageRepresentationHDRGainMapAsRGB` true.
  Two equal-width neutral patches have linear SDR levels 0.25 and 1; the
  `kCIImageRepresentationHDRImage` uses levels 0.25 and 4, headroom 4.
  Core Image's explicit gain-map application measured 0.2502 and 3.998.
- `apple.heic` (SHA-256 `9212a6a33e8721d3cd78543a3473b3c0871b6568a9e0e1adaf3912b5db193067`):
  white primary and a 96 × 64 legacy Apple auxiliary with two stops of
  headroom. Generated separately with Heifer 1.7.0 at quality 100. The
  auxiliary has black and white halves, `urn:com:apple:photo:2020:aux:hdrgainmap`,
  XMP version 65536, and Apple MakerNote rationals 33 = 0 and 48 = −0.01.
  ImageIO recognized the Apple auxiliary, not ISO; Core Image measured 1
  and 4 at full gain. No encoder is needed to reproduce the **read** test.
