# System HEIC adapter

Irodori ships **no HEVC encoder or decoder** for HEIC. The isolated
[adapter](../../../native/heic) uses ImageIO and Core Image on Apple Silicon,
or dynamically links the system `libheif.so.1` on Linux x86-64. The latter
loads the distribution's own plugins. It needs an HEVC decoder for import
and both a decoder and an encoder for validated export and proofing.

[Heifer 1.7.0](https://github.com/HarpeLm/Heifer/tree/v1.7.0) with **all
default features off** and `heifer-isobmff` supply container metadata,
Apple EXIF parsing and HEIF writing only, under their [MIT license](LICENSE-MIT).
Do not enable `heic` or `encoder`. `cargo tree --locked -e features
--manifest-path native/heic/Cargo.toml` should show only those two dependencies.
Keep the license with the adapter. This is not a patent clearance statement.

The desktop build runs [the helper build](../../../scripts/build-heic.mjs)
automatically. To stage just the host adapter, run `npm run build:heic` with
Rust 1.88+, Cargo, a C compiler and the [host prerequisites](../../../docs/install.md#native-prerequisites).
Only `irodori-heic`, `SHA256SUMS` and `LICENSE-MIT` belong in `out/main/heic/`.
No runtime download, PATH lookup or fallback codec is used. Change
`HEIC_CODEC_VERSION` and the helper's probe together if the pixel contract changes.
