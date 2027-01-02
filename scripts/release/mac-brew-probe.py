"""Fetch-only #238 probe. Never unpack or open the release ZIP."""
from contextlib import contextmanager
import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tarfile
import time

if not __debug__ or not sys.flags.isolated or not sys.dont_write_bytecode:
    raise SystemExit("Use python3.12 -IB with assertions enabled")

SYSTEM = "/usr/bin:/bin:/usr/sbin:/sbin"
BREW_COMMIT = "17fbd1a26be5a232c38ce78383adb3dd67c6eb13"
BREW_SHA256 = "3bd47c09df93566aa7f46c93cffe2c06b5b5ee3c5ffbae7f99babc55217bad39"
RUBY = "4.0.10"
VENDOR = Path("Library/Homebrew/vendor/portable-ruby")
CATALOG = "packages.arm64_golden_gate.jws.json"
DIRECTORIES = ("home", "tmp", "xdg", "apps", "logs", "cache", "cache/downloads", "cache/api/internal")


def directory(path, private=False):
    entry = path.lstat()
    assert stat.S_ISDIR(entry.st_mode) and entry.st_uid == os.getuid()
    assert not entry.st_mode & 0o022 and path.resolve(strict=True) == path
    if private:
        assert stat.S_IMODE(entry.st_mode) == 0o700


@contextmanager
def regular(path, entry=None):
    if entry is None:
        entry = path.lstat()
    assert stat.S_ISREG(entry.st_mode) and entry.st_nlink == 1 and not entry.st_mode & 0o022
    # Refuse symlinks in every component and inspect the descriptor we actually read.
    flags = os.O_RDONLY | os.O_NOFOLLOW_ANY | os.O_NONBLOCK
    with os.fdopen(os.open(path, flags), "rb") as stream:
        opened = os.fstat(stream.fileno())
        assert os.path.samestat(entry, opened) and opened.st_mode == entry.st_mode
        assert opened.st_uid == os.getuid() and opened.st_nlink == 1 and opened.st_size == entry.st_size
        yield stream
        assert os.path.samestat(entry, path.lstat())


def verify_file(path, entry, size, expected, *, quarantined=False):
    assert entry.st_size == size
    with regular(path, entry) as stream:
        assert hashlib.file_digest(stream, "sha256").hexdigest() == expected
        if quarantined:
            data = ctypes.create_string_buffer(4096)
            n = ctypes.CDLL(None).fgetxattr(stream.fileno(), b"com.apple.quarantine", data, len(data), 0, 0)
            assert n > 0, "Missing download quarantine"


def run(env, *args):
    return subprocess.check_output(args, env=env, stdin=subprocess.DEVNULL, timeout=60, text=True).strip()


def environment(root):
    return dict(
        HOME=str(root / "home"), CFFIXED_USER_HOME=str(root / "home"),
        XDG_CONFIG_HOME=str(root / "xdg"), PATH=SYSTEM, TMPDIR=str(root / "tmp") + "/",
        LANG="en_US.UTF-8", LC_ALL="en_US.UTF-8",
        GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL="/dev/null", GIT_TERMINAL_PROMPT="0",
        GIT_OPTIONAL_LOCKS="0", GIT_NO_REPLACE_OBJECTS="1", GIT_NO_LAZY_FETCH="1",
    )


def prepare(root, env):
    """Stage only the pinned tools, not the owner's checkout, taps, cache or configuration."""
    assert not any(root.iterdir())
    for name in DIRECTORIES:
        (root / name).mkdir(parents=True)
    source = Path("/opt/homebrew")
    directory(source)
    git = ("/usr/bin/git", "--no-replace-objects", "-C", source)
    assert run(env, *git, "rev-parse", "refs/tags/7.0.18^{commit}") == BREW_COMMIT
    brew = root / "brew.tar"
    run(env, *git, "archive", "--format=tar", f"--output={brew}", BREW_COMMIT, "--",
        "Library/Homebrew", "bin", "completions", "docs", "manpages", "LICENSE.txt", "README.md")
    with regular(brew) as stream:
        assert hashlib.file_digest(stream, "sha256").hexdigest() == BREW_SHA256
    vendor = source / VENDOR
    directory(vendor / RUBY)
    assert (vendor / "current").resolve(strict=True) == vendor / RUBY
    run(env, "/usr/bin/codesign", "--verify", "--strict", vendor / RUBY / "bin/ruby")
    run(env, "/usr/bin/tar", "--no-mac-metadata", "-cf", root / "ruby.tar", "-C", vendor, RUBY)
    # Homebrew consumes its signed OS catalog from the private cache during the offline probe.
    run(env, "/usr/bin/curl", "-q", "--fail", "--silent", "--show-error", "--location",
        "--max-redirs", "3", "--proto", "=https", "--proto-redir", "=https", "--max-time", "60",
        "--max-filesize", "40000000", "--compressed", f"https://formulae.brew.sh/api/internal/{CATALOG}",
        "-o", root / "cache/api/internal" / CATALOG)


def tool_entry(entry, destination):
    assert not Path(entry.name).is_absolute() and ".." not in Path(entry.name).parts
    assert entry.isfile() or entry.isdir() or entry.issym()
    # Also refuse links escaping the extraction root, including via earlier links.
    return tarfile.data_filter(entry, destination)


def prepare_prefix(root, env):
    prefix = root / "prefix"
    vendor = prefix / VENDOR
    for name, dest in [("brew.tar", prefix), ("ruby.tar", vendor)]:
        dest.mkdir(exist_ok=dest == vendor)
        with regular(root / name) as stream:
            if name == "brew.tar":
                # The release transfer ran since preflight. Recheck the archive we unpack.
                assert hashlib.file_digest(stream, "sha256").hexdigest() == BREW_SHA256
                stream.seek(0)
            with tarfile.open(fileobj=stream, mode="r:") as archive:
                archive.extractall(dest, filter=tool_entry)
        (root / name).unlink()
    (vendor / "current").symlink_to(RUBY)
    for name in ("Cellar", "Caskroom", "var/homebrew/locks", "etc/homebrew", "opt", "sbin",
                 "lib", "share/man", "bin", "include", "var/homebrew/linked"):
        (prefix / name).mkdir(parents=True, exist_ok=True)
    for path in prefix.rglob("*"):
        assert path.lstat().st_uid == os.getuid() and path.resolve().is_relative_to(prefix)
        assert path.is_symlink() or not path.stat().st_mode & 0o022
    run(env, "/usr/bin/codesign", "--verify", "--strict", vendor / RUBY / "bin/ruby")
    return prefix


def fetch(root, env, build):
    version, digest = build["version"], build["sha256"]
    assert re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version) and re.fullmatch("[a-f0-9]{64}", digest)
    assert build["platform"] == "darwin" and build["arch"] == "arm64" and build["packageType"] == "zip"
    assert build["requirements"] == {"minimumMacOS": "26.0"} and build["installation"] == "manual"
    assert 0 < build["size"] <= 1536 * 1024**2
    filename = f"Irodori-{version}-macos-arm64.zip"
    # Homebrew keys its cache by the URL in the signed record. The TypeScript
    # downloader uses the current organization for the network transfer.
    owner = "VaclavKlima" if version in ("0.3.14", "0.3.15", "0.3.16") else "IrodoriApp"
    url = f"https://github.com/{owner}/Irodori/releases/download/v{version}/{filename}"
    assert build["url"] == url
    downloads = root / "cache/downloads"
    archive = downloads / f"{hashlib.sha256(url.encode()).hexdigest()}--{filename}"
    assert list(downloads.iterdir()) == [archive]
    identity = archive.lstat()
    verify_file(archive, identity, build["size"], digest)

    prefix = prepare_prefix(root, env)
    token = "irodori-transport"
    item = "irodori/local/" + token
    casks = prefix / "Library/Taps/irodori/homebrew-local/Casks"
    casks.mkdir(parents=True)
    env.update(
        PATH=str(prefix / "bin") + ":" + SYSTEM,
        HOMEBREW_TEMP=str(root / "tmp"), HOMEBREW_CACHE=str(root / "cache"),
        HOMEBREW_LOGS=str(root / "logs"), HOMEBREW_CASK_OPTS="--appdir=" + str(root / "apps"),
        HOMEBREW_NO_SUDO="1", HOMEBREW_NO_AUTO_UPDATE="1", HOMEBREW_NO_ANALYTICS="1",
        HOMEBREW_NO_INSTALL_CLEANUP="1", HOMEBREW_NO_AUTOREMOVE="1",
        HOMEBREW_NO_ENV_HINTS="1", HOMEBREW_NO_BOOTSNAP="1", HOMEBREW_NO_GITHUB_API="1",
        HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK="1", HOMEBREW_CURL_RETRIES="1",
        HTTPS_PROXY="http://127.0.0.1:1", https_proxy="http://127.0.0.1:1", http_proxy="http://127.0.0.1:1",
    )

    def brew(*args):
        for path in ("/etc/homebrew/brew.env", prefix / "etc/homebrew/brew.env",
                     root / "xdg/homebrew/brew.env", root / "home/.homebrew/brew.env"):
            assert not os.path.lexists(path)
        return run(env, prefix / "bin/brew", *args)

    for flag, expected in [("--prefix", prefix), ("--repository", prefix), ("--cache", root / "cache"),
                           ("--cellar", prefix / "Cellar"), ("--caskroom", prefix / "Caskroom")]:
        directory(expected, private=True)
        assert brew(flag) == str(expected)
    assert not any(json.loads(brew("trust", "--json=v1")).values())
    directory(casks, private=True)
    with (casks / (token + ".rb")).open("x") as f:
        f.write(f'''cask "{token}" do
  version "{version}"
  sha256 "{digest}"
  url "{url}"
  name "Irodori"
  desc "Private release transport check, not for installation"
  homepage "https://github.com/IrodoriApp/Irodori"
  depends_on arch: :arm64
  depends_on macos: :tahoe
  app "Irodori.app"
end
''')
    brew("trust", "--cask", item)
    with regular(root / "xdg/homebrew/trust.json") as stream:
        assert os.fstat(stream.fileno()).st_size <= 65536
        assert json.load(stream) == {"trustedcasks": [item]}
    start = time.monotonic()
    brew("fetch", "--cask", item)
    elapsed = round((time.monotonic() - start) * 1000)
    shortcut = root / "cache/Cask" / f"{token}--{version}.zip"
    assert shortcut.is_symlink() and shortcut.resolve(strict=True) == archive
    assert list(downloads.iterdir()) == [archive]
    verify_file(archive, identity, build["size"], digest, quarantined=True)
    assert all(not any(p.iterdir()) for p in (prefix / "Cellar", prefix / "Caskroom", root / "apps"))
    print(f"Homebrew fetched {version} from the verified cache in {elapsed} ms. Quarantined; not installed.")


def main():
    os.umask(0o077)
    assert sys.version_info[:2] == (3, 12) and sys.platform == "darwin" and os.uname().machine == "arm64"
    assert 0 < os.getuid() == os.geteuid() == Path("/dev/console").stat().st_uid
    assert not os.path.lexists("/etc/homebrew/brew.env")
    assert run({"PATH": SYSTEM}, "/usr/sbin/spctl", "--status") == "assessments enabled"
    assert run({"PATH": SYSTEM}, "/usr/bin/sw_vers", "-productVersion").startswith("27.")
    root = Path.cwd()
    assert root.parent == Path(os.environ["DELTA_SCRATCH_DIR"]).resolve(strict=True)
    assert re.fullmatch("brew-download-[A-Za-z0-9]{6}", root.name)
    directory(root.parent)
    directory(root, private=True)
    env = environment(root)
    if sys.argv[1:] == ["prepare"]:
        prepare(root, env)
    else:
        assert sys.argv[1:] == ["fetch"]
        for name in DIRECTORIES:
            directory(root / name, private=True)
        fetch(root, env, json.load(sys.stdin))


if __name__ == "__main__":
    main()
