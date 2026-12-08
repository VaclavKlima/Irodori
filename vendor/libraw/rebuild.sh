#!/bin/sh
# Maintainer tool: build into a fresh directory, never publish or patch an npm install.
set -eu
if [ "$#" != 1 ] || [ ! -d "$1" ]; then
  echo 'Usage: sh vendor/libraw/rebuild.sh EXISTING_OUTPUT_DIRECTORY' >&2
  exit 2
fi
output=$(CDPATH= cd -- "$1" && pwd)
vendor=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
archive=irodori-libraw-wasm-1.1.1-irodori.0.22.3.tgz
if [ -e "$output/$archive" ] || [ -L "$output/$archive" ]; then
  echo "Output already exists: $output/$archive" >&2
  exit 1
fi
: "${SYSROOT:?Set SYSROOT to the Emscripten 4.0.8 cache/sysroot directory.}"
if [ "$(node --version)" != v24.23.0 ] || [ "$(npm --version)" != 11.21.3 ] ||
   [ "$(pnpm --version)" != 10.17.1 ] || ! emcc --version | grep -Eq ' 4\.0\.8 '; then
  echo 'Rebuilding requires Node 24.23.0, npm 11.21.3, pnpm 10.17.1 and Emscripten 4.0.8.' >&2
  exit 1
fi
temp=$(mktemp -d "${TMPDIR:-/tmp}/irodori-libraw.XXXXXXXX")
trap 'rm -rf -- "$temp"' EXIT
cd "$vendor"
node --input-type=module - "$temp" <<'JS'
import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
const pins = JSON.parse(readFileSync('sources.json', 'utf8'))
const wrapper = join(process.argv[2], 'wrapper')
for (const [source, target] of [
  [pins.wrapper, wrapper],
  [pins.libraw, join(wrapper, 'packages/libraw.wasm/LibRaw')],
]) {
  const file = join('sources', source.archive)
  if (createHash('sha256').update(readFileSync(file)).digest('hex') !== source.sha256)
    throw new Error(`Unexpected source: ${file}`)
  mkdirSync(target, { recursive: true })
  execFileSync('tar', ['-xzf', file, '-C', target, '--strip-components=1'])
}
JS
cd "$temp/wrapper"
pnpm --filter @colorhythm/libraw-wasm install --frozen-lockfile
cd packages/libraw.wasm
MAKEFLAGS=-j4 node scripts/build.mjs
pnpm run build:bindings
pnpm run build:ts
node scripts/verify-package.mjs
mkdir -p "$temp/package/LibRaw"
cp -R dist LICENSE README.md CHANGELOG.md "$temp/package/"
cp LibRaw/COPYRIGHT LibRaw/LICENSE.CDDL LibRaw/LICENSE.LGPL "$temp/package/LibRaw/"
cp "$vendor/package.json" "$vendor/NOTICE" "$temp/package/"
cd "$temp/package"
npm pack --ignore-scripts --pack-destination "$output"
