#!/bin/sh
# Give compiler file names (including assembler sources and Rust panics) a
# neutral root at build time. Do not edit compiled bytes or bypass their hashes.
set -eu
if [ "$#" != 1 ] || [ "$(uname -sm)" != 'Linux x86_64' ]; then
  echo 'Usage on Linux x86-64: sh scripts/release/build-linux-helpers.sh CODEC_ARCHIVE_DIRECTORY' >&2
  exit 2
fi
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd -P)
archives=$(CDPATH= cd -- "$1" && pwd -P)
test -r "$archives/source.tar.gz"
test -r "$archives/jpeg.tar.gz"
# This is a build-path namespace for trusted project code, not an installer.
# The normal local build still works on systems without bubblewrap.
exec bwrap --die-with-parent --unshare-net --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp \
  --dir /tmp/home --dir /tmp/irodori --dir /tmp/codec-inputs \
  --bind "$root" /tmp/irodori --ro-bind "$archives" /tmp/codec-inputs \
  --clearenv --setenv PATH "$PATH" --setenv HOME /tmp/home --setenv LANG C.UTF-8 \
  --setenv IRODORI_CODEC_ARCHIVE_DIR /tmp/codec-inputs --chdir /tmp/irodori \
  -- /bin/sh -eu -c '
    node scripts/native-raw/build-linux.mjs
    node scripts/native-cpu-render/build-linux.mjs
    node scripts/ultrahdr/build-linux.mjs
  '
