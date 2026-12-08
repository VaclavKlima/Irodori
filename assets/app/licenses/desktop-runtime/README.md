# Desktop runtime notices

- `onnxruntime/` contains the MIT license and third-party notices for both
  `onnxruntime-node` and `onnxruntime-common` 1.31.1, from
  [Microsoft's exact source revision](https://github.com/microsoft/onnxruntime/tree/6af1a932e2286d5c58166085d24c68783033edee).
- `sharp-libvips/` contains the [libvips 8.18.8 distribution inventory](https://github.com/lovell/sharp-libvips/blob/2f980c03e4bdb18da89c4761bfd9828d6b4dd158/THIRD-PARTY-NOTICES.md)
  for sharp-libvips 1.3.5 and the full GNU LGPLv3 and GPLv3 texts. The
  inventory is not a substitute for the component copyrights or their
  corresponding source.
- `exiftool/` includes the Perl Artistic License and GPL text from the [Perl
  5.42.0 distribution](https://github.com/Perl/perl5/tree/v5.42.0).
  [ExifTool 13.59](https://github.com/exiftool/exiftool/blob/2200871d9cef988051d2a99d67df3bda6cbb30a8/README)
  is distributed under the same terms as Perl, independently of the npm
  wrapper's MIT license. The program and its Perl modules remain in
  `node_modules/exiftool-vendored.pl/bin` on Linux.

The Linux sharp addon loads `libvips-cpp.so.8.18.8` as a separate library
from `node_modules/@img/sharp-libvips-linux-x64/lib/` in `resources/app`.
With the editor closed, users may replace this file with an ABI-compatible
build, including one they have modified, and restart. Keep the SONAME and
filename and the rest of the package layout unchanged. The application does
not sign, checksum-enforce or restore this library. Nothing in Irodori's
terms limits reverse engineering for debugging such modifications.
