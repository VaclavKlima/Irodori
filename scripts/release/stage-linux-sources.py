"""Stage the Linux source companion from the verified cache. Never copy a checkout or test corpus."""

import argparse
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tarfile


# Library code, build files and notices from the exact upstream revisions.
# The complete original archives (including ancillary tests/docs) remain
# independently retrievable via the lock. Don't rehost third-party photo sets.
LIBRARIES = {
    "vips": "libvips cplusplus completions man po tools",
    "proxy-libintl": "",
    "glib": "LICENSES build-aux gio girepository glib gmodule gobject gthread m4macros po subprojects tools",
    "exif": "auto-m4 libexif m4m po",
    "heif": "cmake heifio libheif scripts third-party",
    "fribidi": "bin gen.tab lib m4",
    "cairo": "boilerplate meson-cc-tests src subprojects",
    "pango": "build-aux pango subprojects tools",
    "rsvg": "gdk-pixbuf-loader include librsvg-c librsvg-rebind meson rsvg tools",
}


def copy_tree(archive, destination, selected):
    with tarfile.open(archive) as source:
        for member in source:
            path = PurePosixPath(member.name)
            if path.is_absolute() or ".." in path.parts or len(path.parts) < 2:
                continue
            relative = PurePosixPath(*path.parts[1:])  # Upstream wraps the tree in its revision directory.
            if not selected(relative) or not (member.isfile() or member.issym() or member.islnk()):
                continue
            # Resolve archive links (e.g. COPYING) to their contents, never
            # install a symlink into the writable staging tree.
            target = destination / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            with source.extractfile(member) as original, target.open("xb") as file:
                shutil.copyfileobj(original, file)
            target.chmod(0o755 if member.mode & 0o111 and member.isfile() else 0o644)


def library_file(path, directories):
    if re.fullmatch(r"(?i)(license|licence|copying|notice|copyright|authors)([-._].*)?", path.name):
        return True
    if any(part.lower() in {"test", "tests", "fixtures", "examples", "test-data",
                            "testsuite", "reference", "benchmarks"} for part in path.parts[:-1]):
        return False
    return len(path.parts) == 1 or path.parts[0] in directories


def stage(cache, destination):
    tools = Path(__file__).resolve().parent
    subprocess.run([sys.executable, tools / "linux-sources.py", cache, "--offline"], check=True)
    destination.mkdir(exist_ok=False)
    archives = destination / "archives"
    archives.mkdir()
    for name in ("linux-sources.py", "linux-sources.lock.json", "LINUX-SOURCES.md"):
        shutil.copyfile(tools / name, destination / name)
    items = json.loads((tools / "linux-sources.lock.json").read_bytes())["sources"]
    for item in items:
        name, component = item["file"], item["component"]
        archive = cache / "archives" / name
        if component == "recipe" or name.endswith(".patch"):
            shutil.copyfile(archive, archives / name)
        elif component == "electron":
            copy_tree(archive, destination / "electron",
                      lambda p: str(p) in {"DEPS", "LICENSE", "docs/development/build-instructions-gn.md"}
                      or p.parts[:2] == ("patches", "ffmpeg"))
        elif component in LIBRARIES:
            directories = set(LIBRARIES[component].split())
            copy_tree(archive, destination / "libraries" / component,
                      lambda p: library_file(p, directories))
    print(f"Staged library sources, recipes and patches in {destination}. "
          "Publish the locked ffmpeg archive separately beside this companion.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("new_directory", type=Path)
    args = parser.parse_args()
    stage(args.cache, args.new_directory)
