"""Read-only privacy and redistribution preflight for an unpacked Linux candidate.

Passing these checks does not replace checking the final archive, companion
sources, upstream terms and a clean launch. Nothing is installed or published.
"""

import hashlib
import json
import os
from pathlib import Path
import sys


def audit(package):
    root = package.resolve(strict=True)
    app = root / "resources/app"
    if not (root / "irodori").is_file() or not (app / "package.json").is_file():
        raise ValueError("Expected the unpacked Irodori Linux application.")
    forbidden = {
        os.fsencode(p) + b"/"
        for p in (Path.home(), Path.home().resolve(), Path.cwd().resolve())
        if p != Path("/")
    }
    overlap = max((len(value) for value in forbidden), default=1) - 1
    failures = []
    count = 0
    for dirname, dirs, names in os.walk(root, followlinks=False):
        for name in dirs + names:
            path = Path(dirname) / name
            relative = path.relative_to(root)
            if path.is_symlink():
                if os.path.isabs(os.readlink(path)) or not path.resolve().is_relative_to(root):
                    failures.append(f"Nonportable link: {relative}")
                continue
            if path.stat().st_mode & 0o6022:
                failures.append(f"Group/world writable or set-id application entry: {relative}")
            if path.is_dir():
                continue
            if not path.is_file():
                failures.append(f"Unexpected special file: {relative}")
                continue
            count += 1
            suffix = b""
            with path.open("rb") as stream:
                while block := stream.read(1024 * 1024):
                    block = suffix + block
                    if any(value in block for value in forbidden):
                        failures.append(f"Workstation path in {relative}")
                        break
                    suffix = block[-overlap:] if overlap else b""
    print(f"Scanned {count} regular files for workstation paths and checked link destinations.")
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
    for helper in ("native-raw", "native-cpu-render", "ultrahdr/native"):
        directory = app / "out/main" / helper / "linux-x64"
        records = [line.split("  ", 1) for line in (directory / "SHA256SUMS").read_text().splitlines()
                   if line and not line.startswith("#")]
        if len(records) != 1 or len(records[0]) != 2 or Path(records[0][1]).name != records[0][1]:
            raise ValueError(f"Invalid native checksum manifest: {helper}")
        digest, name = records[0]
        with (directory / name).open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != digest:
                failures.append(f"Native executable changed: {helper}")
        manifest = json.loads((directory / "build-manifest.json").read_bytes())
        if any(key in manifest for key in ("root", "steps", "hostSourceSnapshot", "staged")):
            failures.append(f"Local build log staged as a public receipt: {helper}")
    # Never infer commercial clearance from an ONNX conversion's metadata or
    # turn a missing model into a silent feature change. Update this check only
    # alongside an approved and tested release model policy.
    models = app / "out/main/object-selection-model/automatic"
    components = json.loads((models / "manifest.json").read_bytes())["components"]
    for component in components:
        for part in component["parts"]:
            file = part["file"]
            if Path(file).name != file or not (models / file).is_file():
                failures.append(f"Missing declared model part: {component['name']}")
                continue
            with (models / file).open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != part["sha256"]:
                    failures.append(f"Model part does not match manifest: {file}")
    if any(
        component.get("sha256") == "2035d1c38fff88ee792d32002b269fe29f5c561009e9256200bdd9e3fbfb515f" or
        component.get("officialCheckpoint", {}).get("sha256") ==
        "97bb47771b1f679d0d8b2de75f2d48ce8ad53a60ab56d489c792d48ccb044500"
        for component in components
    ):
        failures.append("Select Sky contains Meta's CC BY-NC 4.0 weights; not cleared for a general-use download.")
    elif not any(component.get("name") == "sky" and component.get("parts") for component in components):
        failures.append("The current application advertises Select Sky but has no corresponding model.")
    return failures


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 scripts/release/check-linux-download.py UNPACKED_LINUX_PACKAGE")
    failures = audit(Path(sys.argv[1]))
    if failures:
        sys.exit("\n".join(f"BLOCKED: {reason}" for reason in failures))
    print("Local package preflight passed. No upload performed.")
