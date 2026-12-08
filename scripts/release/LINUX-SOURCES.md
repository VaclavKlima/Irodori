# Sources for the Linux desktop runtime

The project license does not replace any component's terms. The application
keeps its libraries unpacked. In `resources/app`:

- `sources/libraw` contains both pristine RAW source archives, the native host,
  CDDL-covered GPU files, exact modification recipes, release pins and wrapper
  archive. See `sources/libraw/vendor/libraw/README.md`.
- `licenses/desktop-runtime` contains ONNX Runtime, ExifTool/Perl, LGPL and GPL
  notices. `licenses/linux-components/index.json` associates extracted
  upstream notices and Rust package metadata with their exact source archives.
  Complete source archives also preserve file-specific notices. A crate locked
  for another platform or a development tool isn't necessarily linked on Linux.
- From this directory (`sources/linux`), run
  `python3 linux-sources.py /path/to/empty-cache` with Python 3.11+ and curl.
  No root access, registration or installation is required. The source URLs,
  byte counts and hashes are in `linux-sources.lock.json`. The retrieval tool
  verifies every input, including the crates against the original librsvg
  Cargo.lock. Recheck a retained copy with `--offline`.

**Rebuilding libvips:** use `archives/sharp-libvips-1.3.5.tar.gz` and the
[matching Linux x64 build recipe](https://github.com/lovell/sharp-libvips/tree/2f980c03e4bdb18da89c4761bfd9828d6b4dd158).
The upstream entry is `./build.sh linux-x64`; `build/posix.sh`, the platform
Dockerfile, toolchain files and `versions.properties` specify the build. Its
downloaded patches, configuration edits and library source archives are part
of the source set, not just pristine libvips. When mirroring inputs, preserve
the recorded bytes and apply the same changes. A networked build of upstream's
container also installs build tools; byte-for-byte reproduction of that
container from today's OS packages is not claimed.

To use a modified ABI-compatible build, close Irodori, keep a backup of
`resources/app/node_modules/@img/sharp-libvips-linux-x64/lib/libvips-cpp.so.8.18.8`,
replace that shared object, and restart. Irodori imposes no signature check
or restriction on debugging such a replacement. Restore the backup to undo it.

**Electron/FFmpeg:** the pinned Electron and Chromium FFmpeg sources are in
`archives/`. Use Electron 44.12.1's `DEPS` (Chromium 152.0.7977.169) and
the ordered patches in `patches/ffmpeg/.patches`. Follow Electron's
[build instructions](https://github.com/electron/electron/blob/v44.12.1/docs/development/build-instructions-gn.md)
for the version-matched checkout and GN configuration. The Electron MIT
license and full `LICENSES.chromium.html` remain next to the executable;
`libffmpeg.so` is a separate shared library. Node's own license is in its
`node-linux-x64` package. The Dawn Node wrapper, its pinned Dawn source and
ExifTool are identified separately in the source lock.
