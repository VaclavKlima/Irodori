"""Read-only privacy and redistribution preflight for an unpacked Linux candidate.

Passing these checks does not replace checking the final archive, companion
sources, upstream terms and a clean launch. Nothing is installed or published.
"""

import argparse
import hashlib
import json
from pathlib import Path
import sys

from download_checks import audit_tree, audit_sky_edition, check_native_checksum, check_system_heic


def audit(package, edition):
    root = package.resolve(strict=True)
    app = root / "resources/app"
    if not (root / "irodori").is_file() or not (app / "package.json").is_file():
        raise ValueError("Expected the unpacked Irodori Linux application.")
    failures = audit_tree(root)
    source_lock = json.loads((app / "sources/linux/linux-sources.lock.json").read_bytes())
    vips = source_lock["sharpLibvips"]
    vips_dir = app / "node_modules/@img/sharp-libvips-linux-x64"
    with (vips_dir / "lib" / vips["library"]).open("rb") as f:
        if (hashlib.file_digest(f, "sha256").hexdigest() != vips["librarySha256"] or
                json.loads((vips_dir / "package.json").read_bytes())["version"] != vips["packageVersion"]):
            failures.append("The release source inventory does not match the shipped libvips binary.")
    if not (app / "licenses/linux-components/index.json").is_file():
        failures.append("Missing Linux component notice index.")
    for directory in ("tests", "assets/tests"):
        if (app / directory).exists():
            failures.append(f"Test data must not be in the application: {directory}")
    check_system_heic(app)
    for helper in ("native-raw", "native-cpu-render", "ultrahdr/native"):
        directory = app / "out/main" / helper / "linux-x64"
        check_native_checksum(directory)
        manifest = json.loads((directory / "build-manifest.json").read_bytes())
        if any(key in manifest for key in ("root", "steps", "hostSourceSnapshot", "staged")):
            failures.append(f"Local build log staged as a public receipt: {helper}")
    failures += audit_sky_edition(app, root / "READ-ME-FIRST.md",
                                  Path(__file__).with_name("LINUX-README.md"), edition)
    return failures


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("--edition", choices=["general-use", "noncommercial-sky"], default="general-use")
    args = parser.parse_args()
    failures = audit(args.package, args.edition)
    if failures:
        sys.exit("\n".join(f"BLOCKED: {reason}" for reason in failures))
    print(f"Local package preflight passed for {args.edition}. No upload performed.")
