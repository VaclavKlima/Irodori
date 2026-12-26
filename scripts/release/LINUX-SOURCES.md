# Sources for the desktop runtime

On the [v0.3.14 release page](https://github.com/VaclavKlima/Irodori/releases/tag/v0.3.14),
the app, `Irodori-0.3.14-linux-x64-sources.tar.zst`, `ffmpeg-2b68d2ba.tar.gz`
and `SHA256SUMS` are separate downloads. No source download is required to run the app.
The two source archives serve both the Mac and Linux builds. For Mac-specific
paths, targets and replacement instructions see `Contents/Resources/READ-ME-FIRST.md`
inside `Irodori.app`. The examples below use Linux paths.

The source companion includes `libraries/` (libvips and its copyleft library
sources), the exact sharp-libvips recipe and build patches in `archives/`, and
Electron's matching `DEPS`, FFmpeg patch series and build instructions in `electron/`.
These library trees contain original source files, not unrelated upstream test
photographs. To obtain the **complete pristine inputs**, including linked codec sources
and every locked Rust crate, extract the companion and run `python3 linux-sources.py .`
inside it with Python 3.11+ and curl. This fills `archives/` and `crates/` using
the public URLs and checksums from the lock. You can also copy the separately
published FFmpeg tarball into `archives/` first. The same verified tarball is
hosted alongside the application and at the v0.3.1 mirror recorded in the lock:
upstream's Gitiles archive compression can change even for identical source.
Check with `python3 linux-sources.py . --offline`.
Report an unavailable source on [the distribution issue](https://github.com/VaclavKlima/Irodori/issues/175).

The project license does not replace any component's terms. The application
keeps its libraries unpacked. In `resources/app`:

- `sources/libraw` contains both pristine RAW source archives, the native host,
  CDDL-covered GPU files, exact modification recipes, release pins and wrapper
  archive. See `sources/libraw/vendor/libraw/README.md`.
- `out/main/heic` contains the system adapter, checksum and Heifer MIT notice.
  The [adapter](https://github.com/VaclavKlima/Irodori/blob/v0.3.14/assets/app/heic/README.md)
  uses the system libheif and its plugins. No HEVC codec ships with it.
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
