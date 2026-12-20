"""Checks shared by the public desktop downloads, independent of the archive format."""

import hashlib
import json
import os
from pathlib import Path


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def audit_tree(root):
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
                if path.readlink().is_absolute() or not path.exists() or not path.resolve().is_relative_to(root):
                    failures.append(f"Nonportable link: {relative}")
                continue
            if path.stat().st_mode & 0o6022:
                failures.append(f"Group/world writable or set-id application entry: {relative}")
            if path.is_dir():
                continue
            if not path.is_file():
                failures.append(f"Unexpected special file: {relative}")
                continue
            if name.startswith(("libx265.", "libde265.", "libheif.", "libheif-")) and (
                    ".so" in name or name.endswith((".a", ".dylib", ".wasm"))):
                failures.append(f"Unexpected bundled system HEIF library: {relative}")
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
    return failures


def check_native_checksum(directory):
    records = [line.split("  ", 1) for line in (directory / "SHA256SUMS").read_text().splitlines()
               if line and not line.startswith("#")]
    if len(records) != 1 or len(records[0]) != 2 or Path(records[0][1]).name != records[0][1]:
        raise ValueError(f"Invalid native checksum manifest: {directory}")
    expected, name = records[0]
    if sha256(directory / name) != expected:
        raise ValueError(f"Native executable changed: {name}")


def check_system_heic(app):
    directory = app / "out/main/heic"
    expected = {"irodori-heic", "LICENSE-MIT", "SHA256SUMS"}
    if {p.name for p in directory.iterdir()} != expected or any(
            p.is_symlink() or not p.is_file() for p in directory.iterdir()):
        raise ValueError("Only the system HEIC adapter, checksum and notice may ship.")
    if (directory / "SHA256SUMS").read_text() != f"{sha256(directory / 'irodori-heic')}  irodori-heic\n":
        raise ValueError("Unexpected system HEIC adapter checksum.")


def audit_sky_edition(app, notice, original_notice, edition):
    # This decision belongs to this exact pair of graphs, their provenance,
    # credits and modification notices. A different manifest needs review.
    models = app / "out/main/object-selection-model/automatic"
    failures = []
    for file, digest in {
        "manifest.json": "fa985ad31afa94197a01afd488ddbcc52e980497754676ea8c014998391c5ad8",
        "NOTICE": "16c644f4da8497c9e5fd567e6212ad85b54cba68d4a067173a8c1c08a420d4ee",
        "LICENSE-Mask2Former-weights-CC-BY-NC-4.0.txt":
            "41003d4a74749c0220e33dd415042164b5a1093ed401f36277234f772d22d3d0",
    }.items():
        path = models / file
        if not path.is_file() or sha256(path) != digest:
            failures.append(f"Missing or unreviewed automatic model metadata or terms: {file}")
    text = notice.read_bytes() if notice.is_file() else b""
    if (text != original_notice.read_bytes() or
            b"Select Sky model: noncommercial use only (CC BY-NC 4.0)." not in text):
        failures.append("The user-facing Select Sky notice and source directions are missing or changed.")
    if failures:
        return failures
    for component in json.loads((models / "manifest.json").read_bytes())["components"]:
        for part in component["parts"]:
            file = part["file"]
            if Path(file).name != file or not (models / file).is_file():
                failures.append(f"Missing declared model part: {component['name']}")
            elif sha256(models / file) != part["sha256"]:
                failures.append(f"Model part does not match manifest: {file}")
    if edition != "noncommercial-sky":
        failures.append("Select Sky contains Meta's CC BY-NC 4.0 weights; not cleared for a general-use download.")
    return failures
