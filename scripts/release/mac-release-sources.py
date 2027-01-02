"""Prepare both shared source downloads for a Mac-first release, entirely offline."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import tarfile
import tempfile

from download_checks import sha256


TOOLS = Path(__file__).resolve().parent


def source_assets():
    version = json.loads((TOOLS.parents[1] / "package.json").read_bytes())["version"]
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}", version):
        raise ValueError("Expected a stable release version.")
    companion = f"Irodori-{version}-linux-x64-sources.tar.zst"
    sources = json.loads((TOOLS / "linux-sources.lock.json").read_bytes())["sources"]
    ffmpeg, = (item for item in sources if item["component"] == "chromium-ffmpeg")
    name = ffmpeg["file"]
    if not re.fullmatch(r"ffmpeg-[a-f0-9]+\.tar\.gz", name):
        raise ValueError("Unexpected FFmpeg archive name.")

    repo = "https://github.com/IrodoriApp/Irodori"
    downloads = f"{repo}/releases/download/v{version}"
    adapter = f"{repo}/blob/v{version}/assets/app/heic/README.md"
    guides = {
        "MACOS-README.md": [f"{repo}/tree/v{version}", adapter, f"{downloads}/{companion}", f"{downloads}/{name}"],
        "LINUX-SOURCES.md": [f"{repo}/releases/tag/v{version}", adapter, f"`{companion}`", f"`{name}`"],
    }
    for guide, references in guides.items():
        text = (TOOLS / guide).read_text(encoding="utf-8")
        if not all(reference in text for reference in references):
            raise ValueError(f"Review the {version} source links in {guide}.")
    return companion, ffmpeg


def normalize(entry):
    if not (entry.isfile() or entry.isdir()):
        raise ValueError(f"Unexpected source entry: {entry.name}")
    entry.uid = entry.gid = entry.mtime = 0
    entry.uname = entry.gname = ""
    entry.mode = 0o755 if entry.isdir() or entry.mode & 0o111 else 0o644
    return entry


def pack(tree, destination):
    # Python's tar writer sorts entries and omits Finder metadata and extended attributes.
    raw = tree.parent / "sources.tar"
    with tarfile.open(raw, "x") as archive:
        archive.add(tree, arcname=tree.name, filter=normalize)
    with destination.open("xb") as output:
        subprocess.run(["zstd", "-q", "-T1", "-c", raw], stdout=output, check=True)
    with raw.open("wb") as output:
        subprocess.run(["zstd", "-q", "-dc", destination], stdout=output, check=True)

    # Read each file back from the compressed result without unpacking a second tree.
    expected = {p.relative_to(tree.parent).as_posix(): p for p in (tree, *tree.rglob("*"))}
    with tarfile.open(raw, "r:") as archive:
        for member in archive:
            path = expected.pop(member.name)
            if member.isdir() and path.is_dir():
                continue
            if not member.isfile() or not path.is_file():
                raise ValueError(f"Unexpected source type: {member.name}")
            with archive.extractfile(member) as content:
                if hashlib.file_digest(content, "sha256").hexdigest() != sha256(path):
                    raise ValueError(f"Source mismatch: {member.name}")
    if expected:
        raise ValueError("Source companion is incomplete.")


def prepare(cache, destination):
    companion, ffmpeg = source_assets()
    destination.mkdir(mode=0o700, exist_ok=False)
    try:
        with tempfile.TemporaryDirectory(dir=destination) as work:
            tree = Path(work) / companion.removesuffix(".tar.zst")
            runpy.run_path(str(TOOLS / "stage-linux-sources.py"))["stage"](cache, tree)
            pack(tree, destination / companion)
            target = destination / ffmpeg["file"]
            shutil.copyfile(cache / "archives" / target.name, target)
            if target.stat().st_size != ffmpeg["bytes"] or sha256(target) != ffmpeg["sha256"]:
                raise ValueError("FFmpeg source differs from the release lock.")
    except BaseException:
        shutil.rmtree(destination)
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("new_directory", type=Path)
    args = parser.parse_args()
    prepare(args.cache, args.new_directory)
