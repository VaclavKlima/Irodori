"""Read-only privacy and redistribution preflight for an unpacked Linux candidate.

Passing these checks does not replace checking the final archive, companion
sources, upstream terms and a clean launch. Nothing is installed or published.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import sys


def audit(package, edition):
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
    # This decision belongs to this exact pair of graphs, their provenance,
    # credits and modification notices. A different manifest needs review,
    # not a more permissive default or a different command-line spelling.
    models = app / "out/main/object-selection-model/automatic"
    model_failures = []
    for file, digest in {
        "manifest.json": "fa985ad31afa94197a01afd488ddbcc52e980497754676ea8c014998391c5ad8",
        "NOTICE": "16c644f4da8497c9e5fd567e6212ad85b54cba68d4a067173a8c1c08a420d4ee",
        "LICENSE-Mask2Former-weights-CC-BY-NC-4.0.txt":
            "41003d4a74749c0220e33dd415042164b5a1093ed401f36277234f772d22d3d0",
    }.items():
        path = models / file
        if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            model_failures.append(f"Missing or unreviewed automatic model metadata or terms: {file}")
    notice = root / "READ-ME-FIRST.md"
    text = notice.read_bytes() if notice.is_file() else b""
    if (text != Path(__file__).with_name("LINUX-README.md").read_bytes() or
            b"Select Sky model: noncommercial use only (CC BY-NC 4.0)." not in text):
        failures.append("The user-facing Select Sky notice and source directions are missing or changed.")
    if model_failures:
        return failures + model_failures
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
    if edition != "noncommercial-sky":
        failures.append("Select Sky contains Meta's CC BY-NC 4.0 weights; not cleared for a general-use download.")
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
