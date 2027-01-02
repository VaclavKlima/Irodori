"""Separate local trial entry; no public wrapper option can select this path."""
import json
from pathlib import Path
import plistlib
import runpy
import subprocess
import sys


def package(dist, cache, destination, version, pins, config):
    tools = Path(__file__).resolve().parents[1]
    # The public wrapper imports the adjacent download_checks module.
    sys.path.insert(0, str(tools))
    try:
        wrapper = runpy.run_path(str(tools / "package-macos.py"))
    finally:
        sys.path.pop(0)
    bundle = dist / "Irodori.app"
    module = bundle / "Contents/Resources/app"
    info = plistlib.loads((bundle / "Contents/Info.plist").read_bytes())
    metadata = json.loads((module / "package.json").read_bytes())
    admission = json.loads((module / "out/main/homebrew-admission.json").read_bytes())
    if (version not in ("0.251.1", "0.251.2", "0.251.3") or
            info["CFBundleIdentifier"] != "io.github.vaclavklima.Irodori.BrewTrial" or
            info["CFBundleExecutable"] != "Irodori" or info["CFBundleVersion"] != version or
            info["CFBundleShortVersionString"] != version or metadata["version"] != version or
            metadata["main"] != "out/main/index.js" or (dist / "version").read_text().strip() != "44.12.1" or
            admission != {"protocol": 1, **json.loads(pins.read_bytes()),
                          "discovery": json.loads(config.read_bytes())} or admission["trial"] is not True):
        raise ValueError("Not the expected private trial editor.")
    notice = destination.with_name(destination.name + ".md")
    original = (tools / "MACOS-README.md").read_text()
    base = json.loads((tools.parents[1] / "package.json").read_bytes())["version"]
    with notice.open("x") as out:
        out.write(f"# Private supervised trial {version} — never distribute\n\n"
                  f"Local derivative of the {base} editor. Use only the isolated trial instructions. "
                  "No public release, notarization or live feed. The links below identify the base "
                  "sources, not this trial's changes.\n\n")
        out.write(original[original.index("**Select Sky model:"):])
    wrapper["wrap_checked"](dist, cache, destination, version, notice)
    app = destination / "unpacked/Irodori.app"
    for path in [app, *sorted((app / "Contents/Frameworks").glob("*.framework")),
                 *sorted((app / "Contents/Frameworks").glob("*.app"))]:
        subprocess.run(["/usr/bin/codesign", "--verify", "--strict", "--arch", "arm64", path], check=True)


if __name__ == "__main__":
    _, source, inputs, output, number, policy, config = sys.argv
    package(Path(source), Path(inputs), Path(output), number, Path(policy), Path(config))
