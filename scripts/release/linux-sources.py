"""Acquire or verify the pinned source inputs for the Bazzite desktop audit.

This is a maintainer tool, never an app download step. Source archives remain
intact (including upstream notices). It does not publish or grant permission
to redistribute unrelated upstream test media.
"""

import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile
import tempfile
import tomllib


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def acquire(item, directory, offline):
    name = item["file"]
    if (not re.fullmatch(r"[A-Za-z0-9_.+-]+", name) or name in (".", "..") or
            not re.fullmatch(r"[0-9a-f]{64}", item["sha256"]) or not item["url"].startswith("https://")):
        raise ValueError(f"Invalid source lock entry: {name}")
    path = directory / name
    if path.is_symlink():
        raise ValueError(f"Refusing a linked source input: {name}")
    if not path.exists():
        if offline:
            raise FileNotFoundError(f"Missing offline source: {name}")
        fd, scratch = tempfile.mkstemp(prefix=".fetch-", dir=directory)
        os.close(fd)
        try:
            subprocess.run(["curl", "--fail", "--silent", "--show-error", "--location",
                            "--proto", "=https", "--proto-redir", "=https", "--retry", "2",
                            "--max-time", "180", "--max-filesize", str(item.get("bytes", 160 * 1024**2)),
                            "--output", scratch, item["url"]], check=True)
            if digest(Path(scratch)) != item["sha256"]:
                raise ValueError(f"Downloaded source did not match its pin: {name}")
            os.replace(scratch, path)
        finally:
            Path(scratch).unlink(missing_ok=True)
    if (not path.is_file() or ("bytes" in item and path.stat().st_size != item["bytes"]) or
            digest(path) != item["sha256"]):
        raise ValueError(f"Source integrity check failed: {path}")
    return path


def copy_notices(archive_path, destination):
    """Copy only regular, bounded legal texts. Never unpack the source/test tree into the app."""
    names = []
    with tarfile.open(archive_path) as archive:
        for member in archive:
            path = PurePosixPath(member.name)
            if not member.isfile() or not member.size or path.is_absolute() or ".." in path.parts:
                continue
            legal = re.fullmatch(r"(?:licen[cs]e|copying|notice|copyright|unlicense|authors|patents)"
                                 r"(?:[-._][\w.-]+)?|(?:README\.ijg|FTL\.TXT|OFL\.txt)", path.name, re.I)
            if not legal and not ("LICENSES" in path.parts and path.suffix == ".txt"):
                continue
            if member.size > 2 * 1024**2:
                raise ValueError(f"Oversized license text in {archive_path.name}: {path}")
            with archive.extractfile(member) as stream:
                data = stream.read()
            if b"\0" in data:
                raise ValueError(f"Not a license text: {archive_path.name}: {path}")
            target = destination.joinpath(*path.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as file:
                file.write(data)
            names.append(str(path))
    return sorted(names)


def run(directory, offline, notices):
    lock = json.loads(Path(__file__).with_name("linux-sources.lock.json").read_bytes())
    primary = directory / "archives"
    crates = directory / "crates"
    for target in (primary, crates):
        target.mkdir(parents=True, exist_ok=True)
        if target.is_symlink():
            raise ValueError("Source directories must not be symlinks.")
    inputs = lock["sources"]
    if len({s["file"] for s in inputs}) != len(inputs):
        raise ValueError("Duplicate source destination.")
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        files = list(pool.map(lambda item: acquire(item, primary, offline), inputs))
    # Upstream's tagged Linux CI records 'Locking 0 packages' after its
    # feature edits. Use the complete release lock, not just crate names
    # reconstructed from a stripped library or today's registry resolution.
    cargo = lock["librsvg"]
    with tarfile.open(primary / cargo["archive"]) as archive:
        with archive.extractfile(cargo["lockMember"]) as member:
            raw = member.read()
    if hashlib.sha256(raw).hexdigest() != cargo["lockSha256"]:
        raise ValueError("Unexpected librsvg Cargo.lock.")
    dependencies = []
    for package in tomllib.loads(raw.decode("utf-8"))["package"]:
        if "source" not in package:
            continue  # Workspace sources are already in the librsvg archive.
        if package["source"] != "registry+https://github.com/rust-lang/crates.io-index":
            raise ValueError(f"Unreviewed Rust source: {package['source']}")
        name = package["name"]
        file = f"{name}-{package['version']}.crate"
        dependencies.append({"file": file, "sha256": package["checksum"],
                             "url": f"https://static.crates.io/crates/{name}/{file}"})
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        crate_files = list(pool.map(lambda item: acquire(item, crates, offline), dependencies))
    print(f"Verified {len(files)} source archives/patches and {len(crate_files)} locked Rust crates.")
    if notices is not None:
        notices.mkdir(parents=True, exist_ok=False)
        index = []
        for item, path in zip(inputs + dependencies, files + crate_files):
            if path.suffix == ".patch":
                continue
            names = copy_notices(path, notices / path.name)
            record = {"source": item["url"], "sha256": item["sha256"],
                      "archive": path.name, "noticeFiles": names}
            if path.suffix == ".crate":
                with tarfile.open(path) as archive:
                    with archive.extractfile(f"{path.stem}/Cargo.toml") as stream:
                        meta = tomllib.loads(stream.read().decode())["package"]
                record["package"] = {k: meta[k] for k in ("name", "version", "authors", "license", "license-file")
                                     if k in meta}
            index.append(record)
        (notices / "index.json").write_text(json.dumps(index, indent=2) + "\n")
        print(f"Staged {sum(len(r['noticeFiles']) for r in index)} verbatim notice texts. "
              "Per-file terms remain in the corresponding sources.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--offline", action="store_true", help="verify present bytes; do not download")
    parser.add_argument("--notices", type=Path, help="copy upstream legal texts and provenance into a NEW directory")
    args = parser.parse_args()
    run(args.directory, args.offline, args.notices)
