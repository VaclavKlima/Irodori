# Irodori's LibRaw distribution

The Linux native sensor helper and the WASM decoder use the **same upstream
LibRaw 0.22.3**. The private npm package `@irodori/libraw-wasm` is Irodori's
build of the [Colorhythm 1.1.1 wrapper](https://github.com/colorhythm/libraw-wasm/tree/9b0f59a5e0f6d3d12a8f6fa594015ef4f30a6e95).
It is a local tarball locked by integrity in `package-lock.json`, not an npm
registry dependency. Installing the application does not require Emscripten.

`sources/` contains the unmodified upstream archives. `sources.json` records
their revisions, download URLs and SHA-256 digests. The wrapper's own builder
adds its C API accessors; the included LibRaw archive replaces its old
submodule. `rebuild.sh` regenerates the WASM, JS loader, public bindings and
TypeScript declarations before packing. `package.json` and `NOTICE` are the
downstream packaging changes. The upstream wrapper license, LibRaw copyrights,
CDDL and LGPL texts are in the packed module and original sources.

## Reproduce the npm package

On Linux use GNU Make, tar, a working libclang, Emscripten **4.0.8** ([emsdk
revision](https://github.com/emscripten-core/emsdk/tree/419021fa040428bc69ef1559b325addb8e10211f)),
Node **24.23.0**, npm **11.21.3** and pnpm **10.17.1** on `PATH`. Set `SYSROOT`
to the SDK's `upstream/emscripten/cache/sysroot`. The wrapper's pnpm install
uses its own committed lockfile; it needs network access or a populated store.
The Node/npm versions matter to the final gzip bytes, not just the JS API.

```sh
out=$(mktemp -d)
sh vendor/libraw/rebuild.sh "$out"
cmp "$out/irodori-libraw-wasm-1.1.1-irodori.0.22.3.tgz" \
  vendor/libraw/irodori-libraw-wasm-1.1.1-irodori.0.22.3.tgz
```

For the native helper, `scripts/native-raw/build-linux.mjs` applies Irodori's
hash-verified Sony row-dispatch change to the same pristine archive and
builds the Rust/C++ host from `native/raw-source`. The desktop distribution
includes these sources and both recipes under `resources/app/sources/libraw`
(`Contents/Resources/app/sources/libraw` on macOS). From that source root use
the same commands; on Linux `node scripts/native-raw/build-linux.mjs` builds
the native helper without downloading another copy of LibRaw.
