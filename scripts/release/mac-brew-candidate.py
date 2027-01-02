"""Stage a shared editor for private review or an explicitly selected Mac pilot."""
import argparse
import json
from pathlib import Path
import re
import runpy


def unique_fields(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("Duplicate field in the shared editor policy.")
    return fields


def check_pilot(version, policy, discovery):
    # Match the stable release floor and reserved trial versions in homebrew/proof.ts.
    if (not re.fullmatch(r"(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}", version) or
            tuple(map(int, version.split("."))) < (0, 3, 17) or
            version in {"0.251.1", "0.251.2", "0.251.3"}):
        raise ValueError("Expected a stable, non-trial Mac pilot version newer than 0.3.16.")
    if (set(policy) != {"key", "hashes"} or
            set(policy["hashes"]) != {"node", "owner.mjs", "irodori-brew"} or
            not all(re.fullmatch(r"[a-f0-9]{64}", digest) for digest in policy["hashes"].values()) or
            set(discovery) != {"minimumRevision", "installation", "publicKeys"} or
            discovery["installation"] != "manual" or type(discovery["minimumRevision"]) is not int or
            not 1 <= discovery["minimumRevision"] < 2**53 or
            not isinstance(discovery["publicKeys"], list) or len(discovery["publicKeys"]) != 1 or
            policy["key"] == discovery["publicKeys"][0] or
            not all(isinstance(key, str) and len(key) == 60 for key in [policy["key"], *discovery["publicKeys"]])):
        raise ValueError("Expected distinct discovery and enrollment keys and the reviewed supervisor pins.")


def check_shared(module, policy, discovery):
    main = module / "out/main"
    admission = main / "homebrew-admission.json"
    bridge = main / "setup-bridge.json"
    if (bridge.exists() or bridge.is_symlink() or
            any(b"verify-irodori-setup" in path.read_bytes() for path in main.rglob("*.js"))):
        raise ValueError("A Setup bridge cannot be a shared editor.")
    if (set(policy) != {"key", "hashes"} or admission.is_symlink() or not admission.is_file() or
            json.loads(admission.read_bytes(), object_pairs_hook=unique_fields) !=
            {"protocol": 1, **policy, "discovery": discovery}):
        raise ValueError("Expected a shared candidate with the reviewed non-trial supervisor and discovery pins.")
    entry = (main / "index.js").read_text()
    if not all(value in entry for value in [
            "homebrew-supervisor", policy["key"], *policy["hashes"].values(), *discovery["publicKeys"]]):
        raise ValueError("The compiled main entry does not contain the expected pins.")


def package(dist, cache, destination, config, pins, *, pilot=False):
    tools = Path(__file__).resolve().parent
    wrapper = runpy.run_path(str(tools / "package-macos.py"))
    version, module = wrapper["check_candidate"](dist)
    policy = json.loads(pins.read_bytes(), object_pairs_hook=unique_fields)
    discovery = json.loads(config.read_bytes(), object_pairs_hook=unique_fields)
    if pilot:
        check_pilot(version, policy, discovery)
    check_shared(module, policy, discovery)
    notice = destination.with_name(destination.name + ".md")
    original = (tools / "MACOS-README.md").read_text(encoding="utf-8")
    with notice.open("x", encoding="utf-8") as out:
        if pilot:
            out.write(f"# Irodori {version} · Mac update pilot\n\n"
                      "For designated pilot testing only. This editor requires Apple Silicon (arm64) "
                      "and macOS 26 or later. It has an ad-hoc signature and no Apple notarization. "
                      "Keep quarantine and Gatekeeper enabled. Stop if macOS refuses to open it.\n\n"
                      "Verify the download and back up your photo folders before upgrading. Quit Irodori "
                      "on all devices that share those folders. For a manual installation, place the "
                      "whole app at `~/Applications/Irodori.app`. This copy can check for updates, "
                      "but you install them manually.\n\n"
                      "For managed updates, use the separately approved Irodori Setup for your macOS "
                      "version. Open the copy it installs and choose **Register this copy**. "
                      "Do not move a manual copy into the managed folder.\n\n")
        else:
            out.write(f"# Private shared candidate {version} — never distribute\n\n"
                      "Apple Silicon, macOS 26+. Ad-hoc signed, not notarized. Keep quarantine and Gatekeeper. "
                      "This candidate can check for updates online. Manual installation in ~/Applications does "
                      "not register the editor. Only a separately verified first install can prepare a managed "
                      "copy. Follow the private review instructions before any launch. Back up shared folders "
                      "before upgrading. The source links below identify the base version.\n\n")
        out.write(original[original.index("**Select Sky model:"):])
    wrapper["wrap_checked"](dist, cache, destination, version, notice)
    if pilot:
        resources = destination / "unpacked/Irodori.app/Contents/Resources"
        check_shared(resources / "app", policy, discovery)
        if (resources / "READ-ME-FIRST.md").read_bytes() != notice.read_bytes():
            raise ValueError("The extracted pilot notice does not match the reviewed notice.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--pilot", action="count", default=0, help="stage for limited Mac pilot review")
    for name in ("dist", "cache", "destination", "config", "pins"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    if args.pilot > 1:
        parser.error("Choose --pilot only once.")
    package(args.dist, args.cache, args.destination, args.config, args.pins, pilot=args.pilot == 1)
