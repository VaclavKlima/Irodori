"""Check the signed editor inventory and the separate, pinned Homebrew runtime."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import zipfile


def fingerprint(rows):
    return f"{len(rows)}:{hashlib.sha256(json.dumps(rows).encode()).hexdigest()}"


def file_hash(stream):
    digest = hashlib.sha256()
    while block := stream.read(1024 * 1024):
        digest.update(block)
    return digest.hexdigest()


def runtime_inventory(prefix, ruby):
    """Measure files on disk, including ignored code, without loading Git, Ruby or brew."""
    if not prefix.is_absolute() or prefix.resolve(strict=True) != prefix:
        raise ValueError("Expected the canonical Homebrew prefix.")
    digest = hashlib.sha256()
    count = total = 0
    portable = "Library/Homebrew/vendor/portable-ruby"
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    device = prefix.lstat().st_dev

    def check(info):
        if (info.st_uid != os.getuid() or info.st_dev != device or
                not stat.S_ISLNK(info.st_mode) and info.st_mode & 0o7022):
            raise ValueError("Unsafe Homebrew runtime ownership or permissions.")

    def unchanged(before, after):
        if not os.path.samestat(before, after) or before.st_ctime_ns != after.st_ctime_ns:
            raise ValueError("Homebrew runtime changed during inspection.")

    def emit(*row):
        digest.update((json.dumps(row, separators=(",", ":")) + "\n").encode())

    def visit(parent, name, path):
        nonlocal count, total
        count += 1
        # Homebrew 7.0.22 with portable Ruby 4.0.10 has 6,010 entries.
        # Bound the full walk separately from the per-directory listing below.
        if count > 8192 or len(path) > 512 or path.count("/") > 32:
            raise ValueError("Oversized Homebrew runtime.")
        info = os.stat(name, dir_fd=parent, follow_symlinks=False)
        check(info)
        mode = info.st_mode
        if stat.S_ISLNK(mode):
            target = os.readlink(name, dir_fd=parent)
            # Never follow a runtime link. The pin covers the literal target.
            resolved = os.path.normpath(os.path.join(os.path.dirname(path), target))
            if (not target.isascii() or not target.isprintable() or os.path.isabs(target) or
                    not resolved.startswith("Library/Homebrew/")):
                raise ValueError("Unsafe Homebrew runtime link.")
            if path == portable + "/current" and target != ruby:
                raise ValueError("Unexpected portable Ruby selection.")
            emit(path, "link", target)
        elif stat.S_ISDIR(mode):
            fd = os.open(name, flags | os.O_DIRECTORY, dir_fd=parent)
            try:
                unchanged(info, os.fstat(fd))
                emit(path, "dir", mode & 0o700)
                children = []
                with os.scandir(fd) as entries:
                    for child in entries:
                        if (not child.name.isascii() or not child.name.isprintable() or
                                len(children) >= 6000):
                            raise ValueError("Unexpected Homebrew runtime entry.")
                        children.append(child.name)
                for child in sorted(children):
                    # A normal prefix retains older bottles. Only the exact
                    # current link and its selected version may supply code.
                    if path == portable and child not in (ruby, "current"):
                        old = os.stat(child, dir_fd=fd, follow_symlinks=False)
                        check(old)
                        if not stat.S_ISDIR(old.st_mode) or not re.fullmatch(r"\d+\.\d+\.\d+(_\d+)?", child):
                            raise ValueError("Unexpected portable Ruby entry.")
                        continue
                    visit(fd, child, path + "/" + child)
            finally:
                os.close(fd)
        elif stat.S_ISREG(mode) and info.st_nlink == 1:
            total += info.st_size
            if info.st_size > 16 * 1024**2 or total > 64 * 1024**2:
                raise ValueError("Oversized Homebrew runtime file.")
            with os.fdopen(os.open(name, flags, dir_fd=parent), "rb") as stream:
                unchanged(info, os.fstat(stream.fileno()))
                data = stream.read(info.st_size + 1)
                if len(data) != info.st_size:
                    raise ValueError("Homebrew runtime file changed size.")
                emit(path, "file", mode & 0o700, hashlib.sha256(data).hexdigest())
        else:
            raise ValueError("Unsupported Homebrew runtime entry.")
        unchanged(info, os.stat(name, dir_fd=parent, follow_symlinks=False))

    # Never inventory the user's other installed formulae, taps or casks.
    check(prefix.lstat())
    for container, name in (("bin", "brew"), ("Library", "Homebrew")):
        path = prefix / container
        info = path.lstat()
        check(info)
        fd = os.open(path, flags | os.O_DIRECTORY)
        try:
            unchanged(info, os.fstat(fd))
            visit(fd, name, container + "/" + name)
        finally:
            os.close(fd)
        unchanged(info, path.lstat())
    return f"{count}:{digest.hexdigest()}"


def archive_inventory(path):
    """Read the publisher's ZIP without extracting or following any member."""
    rows = {}
    seen = set()
    total = 0
    with zipfile.ZipFile(path) as archive:
        for item in archive.infolist():
            name = item.filename.removesuffix("/")
            mode = item.external_attr >> 16
            total += item.file_size
            if (item.orig_filename != item.filename or
                    not name.isascii() or not name.isprintable() or
                    any(c in name for c in "\\:") or name.split("/")[0] != "Irodori.app" or
                    any(part in ("", ".", "..") for part in name.split("/")) or
                    name.lower() in seen or len(rows) >= 60000 or total > 3 * 1024**3 or
                    item.create_system != 3 or item.flag_bits & 1 or
                    item.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)):
                raise ValueError("Invalid or oversized Mac ZIP inventory.")
            seen.add(name.lower())
            relative = Path(name).relative_to("Irodori.app")
            if stat.S_ISDIR(mode) and item.is_dir() and not item.file_size and not mode & 0o6022:
                row = ["directory"]
            elif stat.S_ISLNK(mode) and not item.is_dir() and 0 < item.file_size <= 1024:
                target = archive.read(item).decode("ascii")
                if (not target.isprintable() or any(c in target for c in "\\:") or
                        any(p in ("", ".", "..") for p in target.split("/"))):
                    raise ValueError("Unsafe Mac ZIP link.")
                row = ["link", target]
            elif stat.S_ISREG(mode) and not item.is_dir() and not mode & 0o6022:
                with archive.open(item) as stream:
                    row = ["file", bool(mode & 0o100), file_hash(stream)]
            else:
                raise ValueError("Unsupported Mac ZIP entry.")
            rows[relative] = row
    if not rows or any(rows.get(p.parent) != ["directory"] for p in rows):
        raise ValueError("Missing or linked Mac ZIP parent.")
    return fingerprint([[str(path), *row] for path, row in sorted(rows.items())])


def inventory(root, installed):
    if not root.is_dir() or root.is_symlink() or root.resolve(strict=True) != root.absolute():
        raise ValueError("Expected a real, unlinked bundle directory.")
    root = root.absolute()
    rows = []
    getxattr = ctypes.CDLL(None).getxattr
    for path in [root, *sorted(root.rglob("*"))]:
        info = path.lstat()
        name = str(path.relative_to(root))
        if info.st_uid != os.getuid() or len(rows) >= 60000:
            raise ValueError(f"Unexpected ownership or oversized inventory: {name}")
        if stat.S_ISLNK(info.st_mode):
            target = os.readlink(path)
            if os.path.isabs(target) or root not in path.resolve(strict=True).parents:
                raise ValueError(f"Unsafe link: {name}")
            rows.append([name, "link", target])
            continue
        if info.st_mode & 0o6022:
            raise ValueError(f"Unsafe permissions: {name}")
        if installed:
            data = ctypes.create_string_buffer(4096)
            length = getxattr(os.fsencode(path), b"com.apple.quarantine", data, len(data), 0, 1)
            mark = data.raw[:length] if length > 0 else b""
            match = re.fullmatch(rb"([0-9a-f]{4});[0-9a-f]+;[^;\r\n]*;[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", mark, re.I)
            if not match or not int(match.group(1), 16) & 1:
                raise ValueError(f"Unconfirmed quarantine: {name}")
        if stat.S_ISDIR(info.st_mode):
            rows.append([name, "directory"])
        elif stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
            with path.open("rb") as stream:
                rows.append([name, "file", bool(info.st_mode & 0o100), file_hash(stream)])
        else:
            raise ValueError(f"Unexpected entry: {name}")
    return fingerprint(rows)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[2] == "--runtime":
        print(runtime_inventory(Path(sys.argv[1]), sys.argv[3]))
    elif sys.argv[2:] == ["--zip"]:
        print(archive_inventory(Path(sys.argv[1])))
    elif len(sys.argv) > 1 and sys.argv[2:] in ([], ["--installed"]):
        print(inventory(Path(sys.argv[1]), len(sys.argv) == 3))
    else:
        raise SystemExit("Expected APP [--installed], ARCHIVE --zip or PREFIX --runtime RUBY_VERSION")
