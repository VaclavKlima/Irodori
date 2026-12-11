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
- The Mac download carries the Electron and Chromium license files inside
  `Contents/Resources/app/licenses/electron`. Its `frameworks/` texts are
  verbatim from the [Electron 44.12.1 DEPS](https://github.com/electron/electron/blob/v44.12.1/DEPS)
  revisions of [Squirrel.Mac](https://github.com/Squirrel/Squirrel.Mac/blob/fffea30e4a339a7f7d69a3391314b72548d209bd/LICENSE),
  [Mantle](https://github.com/Mantle/Mantle/blob/2a8e2123a3931038179ee06105c9e6ec336b12ea/LICENSE.md),
  [ReactiveObjC](https://github.com/ReactiveCocoa/ReactiveObjC/blob/74ab5baccc6f7202c8ac69a8d1e152c29dc1ea76/LICENSE.md)
  and [Sparkle](https://github.com/sparkle-project/Sparkle/blob/79bc9e872948e47877e76f194cb0c8e0412b0b90/LICENSE)
  (including its binary delta code linked into Squirrel). See
  `Contents/Resources/READ-ME-FIRST.md` for Mac source and library replacement instructions.

The Linux sharp addon loads `libvips-cpp.so.8.18.8` as a separate library
from `node_modules/@img/sharp-libvips-linux-x64/lib/` in `resources/app`.
With the editor closed, users may replace this file with an ABI-compatible
build, including one they have modified, and restart. Keep the SONAME and
filename and the rest of the package layout unchanged. The application does
not sign, checksum-enforce or restore this library. Nothing in Irodori's
terms limits reverse engineering for debugging such modifications.
