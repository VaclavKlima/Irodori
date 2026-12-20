# Offline update transaction fixture

This is the disposable transaction model for #226 and the Bazzite selector
research in #223. **Do not ship it.** The only entry point is `--fixture-v1`.
It makes no network requests and has no Electron integration or real installer. See
[desktop update research](../../docs/desktop-update-research.md) for the
delivery decisions.

Run `npm run verify -- --target desktop-update-helper` from the repository
root on a Unix host with Node 24, Rust 1.89+ and the locked Cargo dependencies
cached. The harness builds with `--locked --offline`. It supplies disposable
keys, a private installation, simulated process and clock observations, and
one bounded stdin/stdout conversation per invocation. The synthetic Win32
target tests the same policy, not Windows support.

## What the fixture checks

- **Stage:** Authenticate the signed offer and archive independently. Require
  the enrolled target, a forward version, freshness, space and a monotonic
  revision. Extract only four fixed text files into a reserved version
  directory. Nothing extracted is executed.
- **Switch:** `Later` keeps the candidate, not consent. Require a fresh
  `RestartAndUpdate` ticket, a successful first save and drain, and independent
  evidence of exclusive exit. Recheck both trees and atomically replace the
  `current` file under the installation lock.
- **Recover:** Reconcile the durable journal, selector, hashes and directory
  identities. Never replay a switch. Restore only after a definite launch
  failure before the data grant. Persist a separate guard before simulated
  migration; uncertain launch or interrupted migration requires manual recovery.
- **Clean up:** Retire the old tree only after a matching health receipt.
  Discard and interrupted cleanup may remove only verified inactive files.
  Unknown residue or a running copy stops cleanup. Ten successive upgrades
  are compared with clean installations, including file contents and modes.
