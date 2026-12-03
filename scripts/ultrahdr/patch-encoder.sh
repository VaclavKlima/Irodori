#!/bin/sh
set -eu
# All callers extract the checksummed libultrahdr 2.0.2 archive first.
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
patch -f -F 0 -p1 -d "$1" < "$here/maximum-quality.patch"
cp "$here/maximum-quality.h" "$1/lib/src/irodori-maximum-quality.h"
