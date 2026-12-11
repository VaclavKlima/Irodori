"""Wrap the tagged Apple Silicon app as a private release candidate. Never install or upload it."""

import argparse
import json
from pathlib import Path
import platform
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile

from download_checks import audit_sky_edition, audit_tree, check_native_checksum, sha256


TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parents[1]


def package(dist, cache, destination):
    if sys.platform != "darwin" or platform.machine() != "arm64":
        raise ValueError("Build and verify the download on an Apple Silicon Mac.")
    version = json.loads((ROOT / "package.json").read_bytes())["version"]
    info = plistlib.loads((dist / "Irodori.app/Contents/Info.plist").read_bytes())
    if (info["CFBundleIdentifier"] != "io.github.vaclavklima.Irodori" or
            info["CFBundleShortVersionString"] != version or
            (dist / "version").read_text().strip() != "44.12.1"):
        raise ValueError("Expected the matching Irodori package and reviewed Electron runtime.")

    destination.mkdir(exist_ok=False)
    archive = destination / f"Irodori-{version}-macos-arm64.zip"
    with tempfile.TemporaryDirectory(dir=destination) as stage:
        bundle = Path(stage) / "Irodori.app"
        # Don't carry workstation metadata into the ZIP. Recipients retain normal Gatekeeper checks.
        ditto = ["/usr/bin/ditto", "--norsrc", "--noextattr", "--noacl"]
        subprocess.run([*ditto, dist / bundle.name, bundle], check=True)
        resources = bundle / "Contents/Resources"
        app = resources / "app"
        frameworks = bundle / "Contents/Frameworks"
        vips = app / "node_modules/@img/sharp-libvips-darwin-arm64"
        if (sha256(vips / "lib/libvips-cpp.8.18.8.dylib") !=
                "0aaeafbb19b24bf98807ce6e850b22bfb8bc3c118bd251ba01a896f5e8e6722b" or
                sha256(vips / "versions.json") != "d0211cc39f91a017b11f9fca1a963265d4a9be514c24a2d14f68a6034e5a9222" or
                sha256(frameworks / "Electron Framework.framework/Libraries/libffmpeg.dylib") !=
                "47b92906520ee8c5ad36ac54c9cb6813a2b25bf946a80265af4c146d24efd0e6"):
            raise ValueError("Review corresponding library sources before distributing these binaries.")
        # Electron's own minimum is 13; the bundled Dawn arm64 slice sets the real floor.
        dawn = app / "node_modules/webgpu/dist/darwin-universal/dawn.node"
        load_commands = subprocess.check_output(["xcrun", "vtool", "-arch", "arm64", "-show-build", dawn], text=True)
        if not re.search(r"^\s*minos 26\.0$", load_commands, re.M):
            raise ValueError("Recheck the macOS deployment target for the shipped GPU runtime.")
        subprocess.run(["/usr/bin/plutil", "-replace", "LSMinimumSystemVersion", "-string", "26.0",
                        bundle / "Contents/Info.plist"], check=True)

        # Electron places these *beside* the .app. They must travel with the installed copy.
        licenses = app / "licenses"
        electron = licenses / "electron"
        electron.mkdir()
        # Pin the upstream texts as well as the runtime. Missing a license in a
        # partial checkout must not silently produce a smaller, apparently valid ZIP.
        framework_texts = ROOT / "assets/app/licenses/desktop-runtime/macos-frameworks"
        (electron / "frameworks").mkdir()
        for origin, target, digest in [
            (dist, "LICENSE", "5154e165bd6c2cc0cfbcd8916498c7abab0497923bafcd5cb07673fe8480087d"),
            (dist, "LICENSES.chromium.html", "b1bac1d5a44b7da252514919fdc635f3dfae490022472157169d0026b0ecb20c"),
            (framework_texts, "frameworks/Squirrel.txt", "f58f48614330755c5dde8672ed8fc49b1c2261718e7c1429112b5f00923d8ae4"),
            (framework_texts, "frameworks/Mantle.txt", "285eede6f638adc9c352be7d66134611e5ea95044095a84de9867fb864e66eab"),
            (framework_texts, "frameworks/ReactiveObjC.txt", "095fec1a3d6ad029fe0661fa6092a272d50af016b1771992e0bba9b2a73e7763"),
            (framework_texts, "frameworks/Sparkle.txt", "389a4e4e9a32f059775b13a06e25a591445ba229d2838d26dd3e7c0c45127cfe"),
        ]:
            source = origin / Path(target).name
            if sha256(source) != digest:
                raise ValueError(f"Unexpected Electron license text: {target}")
            shutil.copyfile(source, electron / target)
        # Both release platforms use the same libvips recipe, source archives and librsvg lock.
        sources = app / "sources/runtime"
        sources.mkdir()
        for name in ("linux-sources.py", "linux-sources.lock.json"):
            shutil.copyfile(TOOLS / name, sources / name)
        subprocess.run([sys.executable, sources / "linux-sources.py", cache, "--offline",
                        "--notices", licenses / "components"], check=True)
        shutil.copyfile(TOOLS / "MACOS-README.md", resources / "READ-ME-FIRST.md")

        # Seal nested code inside-out, not with --deep --force: don't re-sign or change
        # Irodori's checksummed helpers, worker Node, or replaceable libraries in Resources.
        for path in [*sorted(frameworks.glob("*.framework")), *sorted(frameworks.glob("*.app")), bundle]:
            subprocess.run(["/usr/bin/codesign", "--force", "--sign", "-", "--timestamp=none", path], check=True)
        subprocess.run([*ditto, "-c", "-k", "--keepParent", bundle, archive], check=True)

    # Check what a recipient gets, including framework symlinks and the resource seal.
    unpacked = destination / "unpacked"
    subprocess.run(["/usr/bin/ditto", "-x", "-k", archive, unpacked], check=True)
    bundle = (unpacked / "Irodori.app").resolve(strict=True)
    subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", bundle], check=True)
    resources = bundle / "Contents/Resources"
    app = resources / "app"
    for helper in ["native-cpu-render", "ultrahdr/native"]:
        check_native_checksum(app / "out/main" / helper / "darwin-arm64")
    failures = audit_tree(bundle)
    failures += audit_sky_edition(app, resources / "READ-ME-FIRST.md", TOOLS / "MACOS-README.md", "noncommercial-sky")
    for excluded in ("tests", "assets/tests", "assets/readme", "out/main/native-raw", "node_modules/electron"):
        if (app / excluded).exists():
            failures.append(f"Unexpected content in the Mac package: {excluded}")
    if failures:
        raise ValueError("\n".join(failures))
    archive.with_suffix(".zip.sha256").write_text(f"{sha256(archive)}  {archive.name}\n")
    print(f"Private candidate: {archive}\nRun desktop-package --foreground against {bundle}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dist", type=Path, help="directory containing the tagged Irodori.app and Electron licenses")
    parser.add_argument("cache", type=Path, help="verified desktop source cache")
    parser.add_argument("destination", type=Path, help="a NEW output directory")
    args = parser.parse_args()
    package(args.dist, args.cache, args.destination)
