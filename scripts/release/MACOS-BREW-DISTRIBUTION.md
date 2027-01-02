# Mac distribution preparation

**Private, local review only.** [Staging #257](https://github.com/IrodoriApp/Irodori/issues/257)
and [setup and refresh #258](https://github.com/IrodoriApp/Irodori/issues/258)
do not enable distribution. The existing [manual ZIP](../../docs/install.md#macos-download)
and Linux download are unchanged. Mac releases through 0.3.16 cannot enroll.
Do not rebuild a public tag for deployment, publish these candidates, or add
a live tap. The [offline trial](rehearsal/README.md) is a different channel.

## Operator sequence

1. Review the [public rollout requirements](#public-release-gates) and
   [trust and recovery procedure](#trust-and-keys) first.
2. To bootstrap a manual installation, [authenticate the manual bridge](#authenticate-the-first-manual-download).
   The bridge is offline and cannot register a Homebrew copy.
3. For managed builds, [prepare the shared ZIP](#prepare-one-shared-candidate)
   and [review, sign and stage](#sign-and-stage) the matching files.
4. For a first installation, [review the destination](#first-install-review)
   and [authenticate Setup](#authenticate-setup-before-opening). For the
   [one-command pilot](#stage-the-one-command-setup-pilot), then stage the
   separate Setup cask. For an already registered installation, use
   [authenticated refresh](#authenticated-tap-refresh).

[Historical rehearsal results](#local-evidence--december-26-2026) are not
instructions or approval to launch, install or publish.

The [publisher](mac-brew-distribution.ts) stages three separate trees. The
first two are previews of the intended GitHub repositories, **not** a single
directory to publish. The ZIP and its matching sources belong to the versioned
release, not the tap, Pages or supervisor.

| Output              | Contents                                                                                                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pages/`            | Signed manual v1 feed at `updates/desktop-v1.signed`, matching signed Mac evidence in `updates/homebrew-v1.json` and the [project site](README.md#github-distribution) files                  |
| `homebrew-irodori/` | Private editor tap tree: one `Casks/irodori.rb`, retained signed identities, explicitly signed forward transitions if any, Git byte-preservation rules                                        |
| `first-install/`    | Independent `first-install.signed` and the external, pinned `supervisor/` kit. No trust file, registration, installation or activation. Keep private pending distribution and license review. |

## Trust and keys

The examples below use an offline signing host. For the owner's **online**
Mac alternative, use [1Password signing and recovery](MACOS-RELEASE-KEYS.md)
instead of the offline key creation, restore and private-key pipes. Both
paths require reviewed tooling and **three independently generated Ed25519
key pairs**. The discovery signer describes
releases. The enrollment signer identifies the cask and code, approves
individual upgrades and signs first-install reviews. The Setup signer
authenticates the **outer installer ZIP** before any code from it runs.
None of these keys grants user consent or Apple notarization.

The owner supplies encrypted private storage outside any checkout, staging
tree, shell history, chat or CI. For example, on an offline host with
OpenSSL 3, create each key once in a **new private directory** on encrypted
storage; use distinct passphrases at the interactive prompts. Use separate
backups and verify restoration and fingerprints before use. Never put a
passphrase on the command line. In these examples `SECURE`, `TRUST`, `WORK`
and `OUT` are separate absolute paths, not secrets; `TRUST` contains only
independently reviewed public inputs. Use a shell with `pipefail`, no tracing.

```sh
set -eu -o pipefail
umask 077
mkdir "$SECURE" "$TRUST"
for role in desktop enrollment setup; do
  openssl genpkey -algorithm ED25519 -aes-256-cbc -out "$SECURE/$role.pem"
  openssl pkey -in "$SECURE/$role.pem" -pubout -outform DER -out "$TRUST/$role.der"
  shasum -a 256 "$TRUST/$role.der"
done
```

Create `desktop.json` once from the agreed positive `FLOOR` on that host.
The [first-download tool](mac-bridge-trust.ts) requires **one** discovery
pin for this first transition. Do not mix in a rotation set. Check the
three named fingerprints against the three DER hashes above and confirm
the floor. The policy digest binds the roles and floor together; changing
even one role or the floor requires another review.

```sh
node scripts/release/desktop-feed.ts config "$FLOOR" "$TRUST/desktop.der" "$TRUST/desktop.json"
tool=scripts/release/mac-bridge-trust.ts
node "$tool" pins "$TRUST"
```

Keep the original fingerprints, **Policy SHA-256** and highest signed revision/digest off the
distribution hosts. Compare all three fingerprints over a second trusted channel
before building or verifying. Never bootstrap trust from a tap, feed, ZIP,
or downloaded kit. Only the signing commands below consume unencrypted
PKCS#8, via stdin. Never use a rehearsal key for production.

### Prove recovery before signing

The owner, not a build agent, must do this on the offline machine. Keep
the three encrypted files and the passphrases separately, with a second
encrypted backup on independently secured media. Restore the backup to
a new private directory `RESTORED` on encrypted storage. Set `POLICY_SHA256`
from the **independent record**, not by running `pins` again. For each
restored key, check internal consistency and export **only** the public
component for comparison. Supply passphrases only at OpenSSL's local
prompts. No private bytes go to `check-key`. Keep `pipefail` enabled.

```sh
for role in desktop enrollment setup; do
  openssl pkey -in "$RESTORED/$role.pem" -check -noout
  openssl pkey -in "$RESTORED/$role.pem" -pubout -outform DER |
    node "$tool" check-key "$TRUST" "$POLICY_SHA256" "$role"
done
```

Record the date, operator, confirmed roles, public policy digest and
restoration result, not private file contents or passphrases. Stop on any
failure or uncertainty about who controlled the host or backup. Do not
silently regenerate missing keys and reuse a previous policy or version.
Transfer only reviewed public files to the build machine. Keep private
storage disconnected from build and distribution hosts.

For planned [discovery rotation](README.md#sign-verify-then-publish) use a
bridge build. Enrollment and supervisor pins are single-policy: do not
silently replace them or rotate them via the feed. Stop managed offers and
require an independently authenticated setup change for a different kit or
enrollment key. Distribute a new Setup pin independently of the downloads,
not through a signed update. On compromise stop signing and distribution,
retain evidence and require trusted out-of-band replacement. Do not lower
revision floors.

## Offline manual Setup bridge

The [transitional build #261](https://github.com/IrodoriApp/Irodori/issues/261)
is a **separate manual editor**, not the shared or trial build. Existing
downloads cannot authenticate it. A future rollout needs a new, reviewed
release **before** the first managed version. Include both in the signed
history and qualify the forward path from the bridge. Do not replace the
ZIP of any published release. The steps below are for local rehearsal only.

Use the [Mac build prerequisites](README.md#apple-silicon-download) and
the [independently reviewed public inputs](#trust-and-keys), including
the original `desktop.json`. The [offline backup check](MACOS-RELEASE-KEYS.md#prove-recovery-without-1password)
can reconstruct these public inputs for the attended Mac workflow.
Compare the policy digest on the build host with the offline record;
never copy private keys to that host.
Use the **same** policy and key set for the subsequent signed Setup.
Leave all other update variables unset. Use a verified source cache and
new build and output directories:

```sh
IRODORI_PRIVATE_SETUP_BRIDGE="$TRUST" \
  npm run package:desktop -- --mac-candidate "$WORK/bridge-build"
python3.12 -B scripts/release/mac-setup-bridge.py \
  "$WORK/bridge-build/Irodori-darwin-arm64" "$WORK/cache" "$WORK/bridge" "$TRUST"
```

Only `desktop.json`, `enrollment.der` and `setup.der` supply trust. The
build rejects reused keys and mixed channels. It embeds the public policy
in main, **not** in the renderer or preload. `out/main/setup-bridge.json`
is a packaging cross-check, not a runtime configuration file. The
[private wrapper](mac-setup-bridge.py) checks the policy before and after
the standard sealing and extraction checks. The public wrapper rejects
this channel. Rebuild normally before reusing `out/`.

**First trust decision:** use the [independently supplied first-download
checker](#authenticate-the-first-manual-download) **before opening this
ZIP**. A checksum on the same release page, the app's own claim or an
ad-hoc code seal cannot establish publisher identity. Never disable
Gatekeeper or clear quarantine.

### Authenticate the first manual download

**Local preparation, not release authorization.** The owner must designate
a distribution channel independent of the GitHub release credentials,
repository, Pages and build pipeline. For a private trial, hand the
checker to an identified operator in person on trusted media. For wider
use, prefer an established, independently administered HTTPS site whose
address users already know. No such site or identity is configured here.
A link from GitHub alone is not independent. If the checker itself can
be replaced, so can its public key, instructions and success message.
Do not use a checker obtained from the ZIP or alongside it on GitHub.

1. **Review the final ZIP.** Use the sealed bridge wrapper output above,
   an assigned stable `VERSION` newer than 0.3.16 (not a trial version),
   the original `POLICY_SHA256` and the `ZIP_SHA256` from independent
   package qualification. This command checks the exact bytes, strict
   arm64 code seal, version, extraction inventory, compiled public keys
   and manual-only marker. It does not launch the app. It writes one new
   `.bridge.review` beside the ZIP.

   ```sh
   tool=scripts/release/mac-bridge-trust.ts
   name="Irodori-$VERSION-macos-arm64.zip"
   node "$tool" review "$TRUST" "$POLICY_SHA256" "$WORK/bridge" "$VERSION" "$ZIP_SHA256"
   ```

2. **Approve and sign offline.** Examine the exact review independently:
   version and GitHub asset URL, policy, ZIP digest and size, CDHash,
   inventory and UTC validity (at most 30 days). The timestamps are Unix
   milliseconds. Record its approved
   `REVIEW_SHA256` separately. Never pipe a printed digest straight into
   signing. Transfer only `$name.bridge.review` into a fresh `RECORDS`
   directory on the offline signing host. Use an independently verified
   copy of this tool, the offline public policy and the **desktop** key.
   The signed record uses `irodori-manual-bridge-macos-arm64-v1`, not a
   discovery feed, managed-install proof or Setup signature. No new key
   role or automatic installation permission is introduced.

   ```sh
   openssl pkey -in "$SECURE/desktop.pem" |
     node "$tool" sign "$TRUST" "$POLICY_SHA256" "$RECORDS" "$VERSION" "$REVIEW_SHA256"
   ```

3. **Stage separately.** Return only `$name.bridge.signed` to the review
   machine. Place it beside the exact ZIP in `DOWNLOAD`. Stage in a new
   file outside both `DOWNLOAD` and `TRUST`. Compare the resulting checker
   digest with an independent staging run using the reviewed source and
   approved inputs. Keep the approved checker and expiry in the release
   record. Never distribute the unprovisioned HTML template or private
   rehearsal checker.

   ```sh
   node "$tool" stage "$TRUST" "$POLICY_SHA256" "$DOWNLOAD" "$VERSION" \
     "$REVIEW_SHA256" "$WORK/check-irodori.html"
   ```

   Staging verifies the signature, canonical review, whole ZIP and
   ordered 8 MiB block hashes. The self-contained HTML embeds the public
   discovery key and signed record. The browser checks the signature and
   exact approval before enabling the picker. It checks every block with
   Web Crypto without loading the entire ZIP into memory. The page has no
   external dependencies, form submission, upload or automatic download.
   Its content policy limits execution to the generated script; that policy
   **does not authenticate the page**. For HTTPS use a dedicated origin
   without third-party scripts or service workers, `Cache-Control: no-store`
   and a `frame-ancestors 'none'` response policy. Check the served bytes
   from a second device. Do not use the GitHub Pages update host for this.

4. **Recipient, no Terminal:** obtain the checker through the trusted
   channel **first**. Confirm the current version and checker source.
   Turn off automatic ZIP expansion. In a current browser with Ed25519
   Web Crypto, open the independent checker and choose the named,
   unexpanded ZIP. Stop if the checker is disabled or expired, the ZIP
   does not match, the browser already extracted it or the file changes
   afterwards. A successful result applies only
   to those bytes, not a similarly named copy or an already expanded app.
   It does not detect your Mac model or authenticate Apple approval. Only
   after separate approval and backups, use the normal manual installation
   and [later Setup verification](#verify-a-later-setup-download).

On expiry, re-review and sign a fresh record on the offline host and
replace the independently delivered checker. Never change the bytes
behind a published tag. A disconnected checker cannot learn of revocation
or a superseding release: withdraw compromised copies immediately, notify
users independently and restart trust provisioning. Do not treat GitHub
release immutability or an adjacent checksum as publisher authentication.

### Verify a later Setup download

1. In a designated test account only, use the authenticated manual bridge
   at `~/Applications/Irodori.app` with its standard profile. No managed
   installation or pending transaction may already own the profile.
2. Keep the [original Setup ZIP and signature](#authenticate-setup-before-opening)
   together, with their original names. Disable automatic browser extraction.
   Do not open the ZIP or any expanded app. Choose **Irodori → Verify Irodori
   Setup…**, select the ZIP and choose **Verify**. Canceling the picker
   does nothing. No Terminal, separate Node installation or network is needed.
3. If verification fails, **do not open Setup**. Get a fresh matching pair
   for this macOS major and check the clock. On success review the version
   and migration warnings. **Done** is the default. **Show in Finder**
   rechecks the files and profile before revealing the ZIP, not the app.
   This is a point-in-time check: verify again if either file changes or
   the review expires. It is not notarization or permission to install.
4. Only for a separately approved [first installation](#recipient-workflow-for-an-approved-private-trial),
   back up folders, quit the editor and use the exact verified ZIP. Setup
   repeats its preflight. Installation, macOS approval and manual registration
   of the **new** copy remain separate decisions.

The [main-process verifier](../../src/main/desktop-updates/setup/verify.ts) authenticates
the signature and streams the whole ZIP against its signed size and SHA-256
before inspecting any member. The system ZIP reader receives a checked
descriptor and reads six fixed, bounded metadata entries into memory. No
entry is written to disk or run. The signed release list must select a newer
compatible build. The independently signed first-install review, cask identity,
discovery digest, runtime pins, validity window and embedded policy must all
agree. Only the normal revision, digest and expiry barrier can advance, not
the launch marker, opt-out, skip or registration. No online check starts.
This does not test the installed Homebrew runtime or guarantee the package
will install; those checks belong to Setup.

## Prepare one shared candidate

Use the [Apple Silicon prerequisites](README.md#apple-silicon-download),
Node 24+, Python 3.12, Xcode tools, cached locked Rust dependencies and a
clean, independently reviewed source tree. Use an assigned, newer stable
`VERSION`, a complete changelog and matching source links. For a rehearsal
use a disposable **copy** of the source tree, disposable keys and synthetic
version and notes, not an actual tag. Never use `0.251.1`–`0.251.3`.
`FLOOR` is the minimum trusted revision for this build; `REVISION` is
the new signing revision, strictly above the last signed one and at least
`FLOOR`. Leave all unrelated update variables unset.

```sh
mkdir "$WORK"
node scripts/release/mac-bridge-trust.ts pins "$TRUST"
node scripts/release/mac-brew-supervisor.ts "$TRUST/desktop.json" "$TRUST/enrollment.der" "$WORK/kit"
shasum -a 256 "$WORK/kit/node" "$WORK/kit/owner.mjs" "$WORK/kit/irodori-brew"
```

**Stop and review** the three binaries/scripts and hashes against the
independent build record. After approval, copy the exact reviewed
`pins.json` to a new `$TRUST/pins.json`. Do not take this file from a
recipient's kit. Reuse the approved kit across compatible builds; a changed
owner, Node or native binary needs a new provisioning decision.

```sh
python3.12 scripts/release/linux-sources.py "$WORK/cache"
IRODORI_DESKTOP_UPDATE_CONFIG="$TRUST/desktop.json" \
IRODORI_HOMEBREW_PUBLIC_KEY="$TRUST/enrollment.der" \
IRODORI_PRIVATE_BREW_SUPERVISOR="$TRUST/pins.json" \
IRODORI_PRIVATE_BREW_SHARED=1 \
  npm run package:desktop -- --mac-candidate "$WORK/build"
INPUT="$WORK/input"
python3.12 -B scripts/release/mac-brew-candidate.py "$WORK/build/Irodori-darwin-arm64" \
  "$WORK/cache" "$INPUT" "$TRUST/desktop.json" "$TRUST/pins.json"
cp -R "$WORK/kit" "$INPUT/kit"
chmod 700 "$INPUT/kit"
```

The [private wrapper](mac-brew-candidate.py) shares the ordinary package
identity, source, notice, signature and extraction checks. The public wrapper
still rejects supervisor builds. The extra build switch allows manual use
only at `~/Applications/Irodori.app` with a normal profile and no managed
state. The exact `~/Applications/Irodori (Homebrew)/Irodori.app` path still
requires supervisor admission before opening application data. A moved
copy, isolated profile, missing kit or pending transaction must not bypass
that gate. Never open a rehearsal against a real profile. Rebuild normally
before reusing `out/`.

For a limited pilot, append `--pilot` to the `mac-brew-candidate.py`
command above. This selects a distinct pilot notice and rechecks the
extracted shared editor. The default private notice is intentionally
ineligible for the Finder signer. Keep the offline trial, Setup bridge and
ordinary manual wrapper separate. Staging grants no publication permission.

## Sign and stage

For an authorized pilot on the configured Mac, use the
[attended publication command](README.md#review-and-publish-the-mac-pilot).
It automates the sequence below, with separate approval for the public tag
and downloads, signing each payload, and activating the two public feeds.
The default review mode stops before all three. Setup and the public tap
remain separate.

Complete the [release checks](README.md#prepare-and-qualify) separately.
Review the exact ZIP SHA-256, arm64 CDHash, minimum macOS version, migration
floor, licensing, sources and bundle inventory. Do not infer qualification
from a checksum next to a download. For private rehearsal use local bytes
only. Keep `unpacked/Irodori.app`, the **complete** `inventory.json` with
`REVISION` and every listed archive in `INPUT`. The newest Mac entry must
be this ZIP; older manual and Linux entries stay intact. The cask currently
requires Apple Silicon and macOS 26.0. Stop on any discrepancy.

**Configured Finder signer.** Use the [pilot kit](MACOS-FEED-SIGNER.md#upgrade-a-configured-kit)
and keep all desktop revisions on that signer. Before requesting the desktop
signature, have the enrollment owner [approve the exact ZIP and arm64 CDHash](MACOS-RELEASE-KEYS.md#sign-a-reviewed-release)
with `mac-brew-enrollment.ts`. This produces `$INPUT/tap/Identities/$VERSION.signed`
independently of discovery. The signer needs this file only for a new shared
download. Prepare and [review the complete request](MACOS-FEED-SIGNER.md#new-downloads)
with every historical archive. Copy the verified `desktop-rN.signed` to a
new `$INPUT/desktop-v1.signed`. Skip the three offline commands below and
continue with the transition checks. Never sign the same revision twice.

**Separate offline rehearsal with disposable keys only.** Use the following
commands only when there is no configured desktop signer for the policy.

```sh
openssl pkey -in "$SECURE/desktop.pem" | node scripts/release/desktop-feed.ts sign \
  "$INPUT/inventory.json" "$TRUST/desktop.der" "$INPUT/desktop-v1.signed"
node scripts/release/desktop-feed.ts verify "$INPUT/desktop-v1.signed" "$TRUST/desktop.json" "$INPUT"
openssl pkey -in "$SECURE/enrollment.pem" | node scripts/release/mac-brew-enrollment.ts \
  "$TRUST/desktop.json" "$TRUST/enrollment.der" "$VERSION" "$ZIP_SHA256" "$ARM64_CDHASH" "$INPUT/tap"
```

For the **first** release there is no upgrade signature. For later releases
restore prior immutable `Identities/*.signed` from the last approved private
record, not from GitHub. Compare the full set before signing. For each
approved managed `FROM`, separately run the [transition signer](README.md#homebrew-upgrade-authorization)
using `$INPUT/tap`, `$INPUT` as the archives directory, and the same
enrollment key pipe. Do not copy stale `Upgrades` files. Refreshes need
a higher revision, fresh transitions and a new first-install review, even
when the ZIP is unchanged. The feed alone never authorizes a restart.

```sh
tool=scripts/release/mac-brew-distribution.ts
node "$tool" review "$TRUST" "$INPUT" "$VERSION"
```

Review the **printed record**, including the exact feed digest and expiry,
version, URL, ZIP, CDHash, inventory, keys, runtime pins and every tap path
and digest. Compare the approved source versions and migration warnings.
Set `REVIEW_SHA256` from that independent review, not an automatic pipe.

```sh
openssl pkey -in "$SECURE/enrollment.pem" | node "$tool" sign \
  "$TRUST" "$INPUT" "$VERSION" "$REVIEW_SHA256"
node "$tool" stage "$TRUST" "$INPUT" "$VERSION" "$OUT"
node "$tool" verify "$TRUST" "$INPUT" "$VERSION" "$OUT"
```

Each publisher step reconstructs the record and checks the signed inputs
again. The [inventory check](mac-brew-inventory.py) compares every ZIP
entry with the strictly signed extraction: relative path, type, link target,
executable bit and content hash. It rejects missing parents, escaping links,
case collisions and unsafe modes. The first-install signer covers the exact
record, not a command, secret or local path. `stage` requires a new output
directory and writes the signed completion file last. Discard incomplete
output; never merge it into an existing directory. `verify` only needs the
exact Mac ZIP in `INPUT`, the independent public trust set and all three
staged trees, with original private modes. It checks the archive without
extracting it and never runs downloaded code.

## First-install review

This is an operator procedure for a future approved test, **not a shipping
installer**. Use trusted tools independently of the files under review.
Finish saving, quit all copies, back up the entire photo folder and review
[shared edits](../../docs/install.md#before-upgrading) on all devices.
Supply the current manual version explicitly, or `new` only if no prior
copy or profile exists. Review copies outside the standard location manually.

```sh
node "$tool" preflight "$TRUST" "$INPUT" "$VERSION" "$OUT" "$CURRENT"
```

This repeats `verify`, then checks the console user, product OS version,
space, Gatekeeper, unused private runtime location, destinations, profile
locks and recorded version/revision. The printed plan identifies the pinned
[runtime](#runtime-inventory). Setup also checks the bundled files and tools.
The plan is a preview,
not consent. A newer manual app may never have opened the profile; both must
qualify and the plan includes changes since the last successful launch when
known. Review every intervening migration warning and the exact
destination. A refusal leaves the ZIP copy, settings and Homebrew untouched.
Never use a blind `brew tap`, `brew install`, `curl | sh` or a tap-wide trust
decision to bootstrap an installation.

### Runtime inventory

The [reviewed pins](../../src/main/desktop-updates/homebrew/runtime-pins.ts)
are part of the signed first-install record. The editor and supervisor
reject a refresh with different pins. Rebuild and re-review the owner and
Setup when changing them. Do not learn new pins from the recipient’s machine.

To reproduce the inventory, export `bin/brew` and `Library/Homebrew` from
the exact pinned 7.0.18 commit into a fresh private `PREFIX`. Verify the
arm64 bottle SHA-256 against both `rubyDigest` and that commit’s
`Library/Homebrew/vendor/portable-ruby-arm64-darwin` before unpacking it in
`$PREFIX/Library/Homebrew/vendor`. Create `portable-ruby/current` there as
a relative link to `4.0.10`. With an absolute, canonical prefix, run:

```sh
/usr/bin/python3 -IB scripts/release/mac-brew-inventory.py "$PREFIX" --runtime 4.0.10
```

Compare the count and hash with `brewRuntimePins.inventory`. The check
reads the wrapper, Homebrew sources, vendored code and selected Ruby tree,
including Git-ignored files. It hashes paths, entry types, owner permission
bits, literal link targets and file contents. Group/world writes, special
files and hard-linked files are refused, including admin-writable `bin`
and Caskroom directories. Inactive versioned
Ruby directories and unrelated packages are not inputs.

Setup checks before and after consent. Setup and the worker check before
probing Homebrew and again before install, fetch or upgrade. They use a
system-only PATH and decline a Homebrew-provided Git or curl that the pinned
version would probe separately. A mismatch stops the operation; **do not**
uninstall tools or reset the user's prefix. Use the manual path if no
transaction has started. Otherwise preserve the lock and follow the
[recovery rules](../../docs/desktop-update-research.md#private-homebrew-supervisor).
This is a point-in-time comparison, not a lock on a mutable prefix, an
audit of other taps, Git configuration, caches or system tools, or permission
to redistribute the runtime.

### Rehearse a runtime change offline

On Apple Silicon, use an unprivileged account with both Homebrew tags and
their objects already available in `/opt/homebrew`. Supply the original
arm64 portable Ruby bottle. For example, from the project root:

```sh
node scripts/release/rehearsal/mac-brew-runtime.ts \
  "$HOME/Library/Caches/Homebrew/portable-ruby-4.0.10.arm64_big_sur.bottle.tar.gz"
```

The [rehearsal](rehearsal/mac-brew-runtime.ts) checks both commits and the
bottle digest against the reviewed inputs, reconstructs the trees in fresh
temporary directories and compares the full inventories. It runs neither
Homebrew nor Ruby. A candidate digest in this tool grants no install authority.

On December 31, 2026, macOS 27.2.1 arm64 produced the following results with
Ruby 4.0.10. Bytes cover regular files. Times are single inventory calls,
excluding extraction.

| Homebrew | Entries |      Bytes |   Time | Runtime policy |
| -------- | ------: | ---------: | -----: | -------------- |
| 7.0.18   |   5,751 | 53,834,091 | 291 ms | Approved       |
| 7.0.22   |   6,010 | 54,303,520 | 335 ms | Refused        |

The original 6,000-entry limit rejected the clean second tree. The new
8,192-entry limit leaves room for growth while retaining the 6,000-child
directory limit, 16 MiB file limit, 64 MiB total and full digest comparison.
The boundary test changes the last file and rejects entry 8,193.

A separate disposable cask exercise installed an inert 1.2.3 fixture with
7.0.18, changed the checkout to 7.0.22 and confirmed the production verifier
refused it. A direct offline Homebrew upgrade to fixture 1.2.4 then passed
receipt, bundle seal, inventory and quarantine checks. This exercise used a
local tap, cached archives and temporary keys. It did not qualify the editor,
supervisor handoff, relaunch or an online upgrade.

For the [supervised private test](../../docs/testing.md#private-homebrew-integration),
the [Setup provisioner](mac-brew-runtime-media.ts) builds a fresh checkout
from the reviewed Git pack and Ruby bottle. The detached owner rechecks
the Git paths as well as the runtime inventory before running Homebrew.
The [interruption results](../../docs/macos-update-rollout.md#supervised-private-upgrade-and-recovery)
cover a real offline cask upgrade and a simulated launch refusal. Native
Setup uses this same provisioner after confirmation.

## Private Setup app

The [packager](mac-brew-setup-package.ts) builds a **separate, offline**
`Irodori Setup.app`. It does not install or open it. Build on the target
macOS major version with Swift and the pinned Homebrew Git tag available in
the builder's `/opt/homebrew`. Its working tree may be at another revision.
Supply the original pinned portable Ruby bottle as `$INPUT/ruby.tar.gz`.
In addition to the signed stage, supply the original Homebrew **signed**
catalog for this OS in `INPUT`, not a parsed cache or payload sidecar.
Use `arm64_tahoe` for 26 or `arm64_golden_gate` for 27. Use an empty
destination. For example, on macOS 27:

```sh
catalog=packages.arm64_golden_gate.jws.json
test ! -e "$INPUT/ruby.tar.gz" &&
  cp "$HOME/Library/Caches/Homebrew/portable-ruby-4.0.10.arm64_big_sur.bottle.tar.gz" "$INPUT/ruby.tar.gz"
test ! -e "$INPUT/$catalog" &&
  curl -q --fail --proto '=https' --max-time 90 --max-filesize 40000000 --compressed \
    "https://formulae.brew.sh/api/internal/$catalog" -o "$INPUT/$catalog"
node scripts/release/mac-brew-setup-package.ts \
  "$TRUST" "$INPUT" "$VERSION" "$OUT" "$REVIEW_SHA256" "$WORK/setup"
```

The builder copies only named public trust files, verified stage files,
the exact Mac ZIP, catalog, independently built verifier and runtime, app
icon and notices. The [runtime packager](mac-brew-runtime-media.ts) exports
only the reviewed Git commit, trees and blobs, the verified bottle, the
catalog public key and runtime notices. It embeds both the pack
digest and approved review digest, ad-hoc signs Setup,
archives it, then verifies the extracted seal and embedded distribution.
The [installer](mac-brew-setup.ts) verifies the Homebrew JWS against the
pinned `homebrew-1` key, OS tag and a seven-day age limit. The earlier of
catalog or feed expiry limits setup. A refresh of either requires rebuilding
and rechecking the installer. This is **not Apple notarization**. Never
distribute the build tree.

The packager extracts Homebrew's license and Ruby's COPYING from the pinned
inputs. The [source list](../../assets/app/licenses/mac-setup/SOURCES.txt)
identifies the supplemental notices, including the BSDL and LEGAL files
referenced by Ruby. Setup checks the exact file list and each SHA-256
before provisioning. It keeps the verified texts and source list under
`~/.irodori-updates/homebrew/share/irodori-notices` so they survive removal
of the external Setup cask. Recheck the component inventory, notices, sources
and redistribution terms whenever updating the runtime. These packaging
checks do not establish redistribution approval.

### Authenticate Setup before opening

The shared packager writes `Irodori-Setup-VERSION-private.zip.review`
after rechecking the extracted seal, distribution and signed catalog.
Review the **outer** ZIP and this record independently: exact SHA-256,
byte count, version, macOS major, first-install `REVIEW_SHA256`, discovery
revision and the overlap of feed and catalog validity. Neither the trial
channel nor the manual ZIP is eligible. The [signing tool](mac-brew-setup-signature.ts)
checks the approved record and archive bytes, not the contents of the
installer. Do not automatically pipe the packager's digest to it.

On the matching OS and architecture, set `SETUP_REVIEW_SHA256` from that
separate approval. Use an independently verified checkout and Node 24+:

```sh
tool=scripts/release/mac-brew-setup-signature.ts
openssl pkey -in "$SECURE/setup.pem" | node "$tool" sign \
  "$TRUST" "$WORK/setup" "$VERSION" "$REVIEW_SHA256" "$SETUP_REVIEW_SHA256"
```

Only the exact ZIP and adjacent `.zip.signed` file travel to a private
`DOWNLOAD` directory. The latter is a 64-byte signature followed by the
canonical `irodori-setup-macos-arm64-v1` record. **Before extracting
or opening anything**, use the [trusted bridge](#verify-a-later-setup-download)
or this independent CLI check. For the CLI, separately obtain the verifier,
approved version, first-install review digest and public `TRUST` directory
(`desktop.json`, `enrollment.der`, `setup.der`). Never take these from the
download or the embedded media. Disable automatic extraction in the browser.

```sh
node scripts/release/mac-brew-setup-signature.ts verify \
  "$TRUST" "$DOWNLOAD" "$VERSION" "$REVIEW_SHA256"
```

The verifier checks the separate Setup signature before decoding, rejects
an expired record or a revision below the trusted floor, and checks the
exact file without extracting or launching it. Stop on any error or if
the archive changes afterwards. Never clear quarantine. This is a private
operator check, not an automatic Finder check or an established public
channel for delivering the verifier or publisher identity.

### Stage the one-command Setup pilot

**Local only. No public tap or Setup release exists.** For people who already
have Homebrew, a separate tap can deliver **Irodori Setup**. Its only app
artifact is the installer. Never publish the internal `Casks/irodori.rb` for
this purpose. Installing the editor directly with system Homebrew would
give that installation control over the editor and omit the private runtime,
supervisor and registered receipt.

After verifying the signed Setup ZIP above, use the two independently
approved review digests. Give the tool a new directory outside the trust
and download trees, with an existing canonical parent.

```sh
node scripts/release/mac-brew-setup-signature.ts stage-cask \
  "$TRUST" "$DOWNLOAD" "$VERSION" "$REVIEW_SHA256" "$SETUP_REVIEW_SHA256" \
  "$WORK/setup-tap"
```

The tool checks the key, signature, canonical review, approved target,
minimum revision, lifetime and archive bytes. It writes one
`Casks/irodori-setup.rb` and prints the proposed immutable asset URL.
The tag includes the editor version, macOS major and ZIP digest. Keep
these assets separate from editor releases and out of the latest-release
selector. Each catalog renewal needs a fresh review, signature, URL and
cask version. Withdraw stale offers. A renewal must advance the issue time.

**Approve the tap independently before using it.** A tap can execute Ruby
as the user. Someone who can replace it can replace its verification code
and key. Require a separately administered distribution channel and compare
the exact generated file and key against an independent build. A repository
under the same release credentials alone is insufficient. Leave the manual
bridge available until this route qualifies. Staging never pushes, signs,
taps, approves macOS prompts or runs the installer.

The generated cask checks the embedded Setup signature and approved review
digest when Homebrew loads it. It disables installation outside the signed
time window and requires Apple Silicon and the exact catalog OS major.
Homebrew verifies the ZIP with the signed SHA-256 before extraction.
Setup rechecks the signed media and catalog before installation. Preserve
quarantine. Check the actual served file against the approved bytes before
offering the command.

The **future** command has the form
`brew install --cask --appdir="$HOME/Applications" irodoriapp/apps/irodori-setup`.
The [qualified name](https://docs.brew.sh/Tap-Trust#installing-from-a-tap)
limits Homebrew trust to this item. A short name on a fresh machine would
require [official catalog acceptance](https://docs.brew.sh/Acceptable-Casks#platform-compatibility-and-macos-security-protections).
No such acceptance is assumed. A Mac without Homebrew can use independently
verified Setup directly. Both routes require Apple's command-line tools.

Open **Irodori Setup** and follow the steps below. The command never
consents to installation, registration or future updates. Removing the
Setup cask later leaves the editor and updater intact.

### Recipient workflow for an approved private trial

This section describes the **shared editor ZIP** for manual and managed users.
The private runtime belongs to one account. The separate [offline Setup trial](rehearsal/README.md)
uses its own profile, bundle identity and local transport.

1. Use only a designated Apple Silicon test account with local APFS, the
   Apple Command Line Tools (including Git, Python and the matching macOS SDK),
   Gatekeeper and enough
   space for setup, the ZIP and a 6 GiB reserve. After the operator's
   [independent verification](#authenticate-setup-before-opening), the
   Setup app itself needs no external Node, Homebrew or Terminal. It runs as
   the active user. Installing the Apple tools and approving the initial
   launch may require an administrator. Keep synthetic releases isolated.
2. Verify the installer independently, back up shared folders and quit
   Irodori everywhere. Open **Irodori Setup** and review the current and
   offered versions, location, cask and warnings. Setup checks the normal
   `~/Applications/Irodori.app` and last successful profile launch; if it
   cannot establish a supported starting version, stop. Check any other
   manual copies separately. **Cancel** is the default. Only **Install**
   answers this review. A closed pipe, stale or partial response is not consent.
3. Setup repeats verification and takes the installation lock. It creates
   `~/.irodori-updates/homebrew` under a fresh, owner-only parent. It verifies
   the extracted Homebrew 7.0.18 and portable Ruby 4.0.10 tree before use.
   An existing parent, including a link, stops Setup. No fallback to a
   system installation is allowed. Setup creates a local tap without a remote. The only trust
   entry is `irodoriapp/irodori/irodori` in the supervisor's private XDG
   configuration. It checks the recipe and cache before invoking Homebrew
   with auto-update and network transports disabled, keeping Homebrew's own
   extraction sandbox. It verifies the receipt, strict seal, supervisor
   admission, quarantine and signed inventory before retiring the setup ZIP
   from its private cache. It never writes the enrollment or launch marker.
   The manual copy is not moved, adopted or replaced.
4. On success, open **only** `~/Applications/Irodori (Homebrew)/Irodori.app`
   and respect macOS approval. Use **Irodori → Homebrew registration… →
   Register this copy** separately. Check the library and edits. The user
   can then move the old manual `~/Applications/Irodori.app` to the Trash.
   Keep the managed app, Application Support, photo folders and their edits.
   If the old bundle is already gone, Setup uses the saved last launch
   and revision. Never clear a profile to get past a failed check.
   If setup stops after acquiring the lock,
   keep the lock, private runtime, tap, profile, cache and receipt for review. Do not retry
   blindly, remove the lock or launch a partially installed app.

## Authenticated tap refresh

For each new signed discovery revision stage both Pages files together.
After a separately approved deployment, verify the live pair with the
approved stage and all corresponding release archives still available.

```sh
node scripts/release/desktop-feed.ts verify-published \
  "$INPUT/desktop-v1.signed" "$TRUST/desktop.json" "$INPUT" --managed "$TRUST" "$OUT"
```

The verifier authenticates the local proofs, compares both HTTPS responses
byte for byte and only then schedules the desktop feed reminder. Setup's
shorter catalog lifetime still needs its own renewal. A desktop-only check
cannot establish that a managed release is available.

Only the **registered shared build**, after selecting a compatible,
non-skipped offer, requests the second file. The endpoint is fixed and
identical across versions. It is not a Git pull, `brew update` or a request
for an archive. The bounded JSON is only a container: the [verifier](../../src/main/desktop-updates/homebrew/feed.ts)
checks the independent signed review, target identity, exact discovery
digest and lifetime, supervisor and runtime pins, file hashes and detached
authorization from the installed identity. No stale recipe fallback for a
failed refresh. A managed installation reports a verification failure and
allows another check, never a manual download into an incompatible profile.
Ordinary manual installations still use the v1 ZIP instructions.

Only after a user action and ZIP verification does the editor recheck
registration, saved revision and tap identity, acquire the installation
lock, store the immutable identity and digest-named evidence, then atomically
rename the reconstructed cask into place. It never replaces the registered
directory, accepts arbitrary Ruby or invokes Git. The local Git HEAD stays
at the setup snapshot; the working recipe advances independently. Homebrew
may warn that this local tap has no `origin`. Do not add a remote, reset
the tap, run a separate upgrade or modify its working files. Canceling a
download after publication can leave verified metadata, not permission to
install. The offline owner rechecks evidence and the signed installed
inventory before relaunch and admission. No pending download implies restart.

## Public release gates

**Stop here.** [Mac qualification #224](https://github.com/IrodoriApp/Irodori/issues/224)
still requires the following before a public rollout:

1. Establish publisher identity and independent authentication of the first
   [manual bridge](#offline-manual-setup-bridge). Qualify the independent
   checker channel and key recovery with the owner. Review supervisor
   redistribution, external tool and cache inputs, the private API catalog
   and concurrent changes to the runtime.
   A signed ZIP and a matching runtime inventory do not establish these.
2. Qualify the actual downloaded Setup app, native confirmation, cancellation,
   OS approval and [registration](../../docs/desktop-update-research.md#homebrew-enrollment)
   with a designated operator. Verify the published digest, permissions,
   migration warnings, conflict handling and profile preservation.
3. Qualify the two-file HTTPS service, runtime and catalog changes, concurrent
   Homebrew activity and recovery from an interrupted setup or tap refresh.
4. Test two actual forward HTTPS upgrades, restart and health, What's New,
   migration, interruption, recovery and bounded cleanup. No silent install
   on quit. No release, live service or launch is authorized by staging.

---

## Local evidence — December 26, 2026

Historical results only. Return to the [operator sequence](#operator-sequence)
for current commands. These results predate the final cleanup and retry fixes.

Apple M4 Pro, macOS 27.2.1 (26B131), Gatekeeper enabled. Local integration
`95b5d1b` combines `57899c2` (0.3.14) and `5be5c2a` (updater and trial).
No product or lockfile version change. The normal candidate passed the
Mac wrapper; the default main bundle had no discovery pins, registration,
trial transport or supervisor. The wrapper rejected the shared candidate.

- A disposable source copy used **synthetic** `0.257.1` with local notes
  and two in-memory keys. The private wrapper checked 26 arm64 binaries
  (maximum minimum OS 26.0), the nested seal, 14,039 regular files, helper
  checksums, model, notices and sources. HEIC and native mask probes passed.
  The ZIP was 821,359,303 bytes. Revision 27, recipe, identity, supervisor,
  first-install review, stage and verification passed. Verification from a
  ZIP-only input directory also passed after the signing process exited.
- A disposable harness used the read-only plan, staged files, a new local
  tap and the verified cache in an isolated Homebrew 7.0.18 / Ruby 4.0.10
  prefix. The first attempt stopped at a nested sandbox denial before
  installation. After checking both destinations were empty and rechecking
  the inputs, the cask installed with Homebrew’s own extraction sandbox
  in 12.975 s. Receipt, CDHash, admission, non-link quarantine and installed
  inventory matched `16625:b48fa9867992d59f7abb49f5143a6306a60ebd70516719a6874736d78960341f`.
  This was **not** the host preflight, a deployed installer, a launch or
  registration. The synthetic version, signatures and URLs are not releases.
- `npm run verify` with the [supervisor targets](../../docs/testing.md#homebrew-supervisor)
  plus `desktop-update-distribution`, `heic`, `native-hdr-mask-capability`,
  `export-encoder-selection`, `saved-fit-queue`, `fit-reopen` and
  `resource-settings`: all ten stages passed, 1,322 passed, 0 failed in
  181.55 s; exit 2 for 36 [Linux-only](https://github.com/IrodoriApp/Irodori/issues/223)
  `native-raw-executable` skips. The first attempt lacked process inspection
  and used a symlinked temporary path; all five failures passed individually
  with `ps` available and a canonical temporary path before the combined
  rerun. The hidden editor checked two simulated restarts with a real Sony
  RAW, restored edits and both releases’ notes. After tightening profile
  migration and curl checks, all six distribution cases, typecheck, focused
  lint, formatting and verification of the full staged ZIP passed again.

### Private setup and refresh rehearsal

Same Mac, no public deployment. Two synthetic editor builds `0.258.1` and
`0.258.2` used disposable in-memory keys and revisions 28 and 29. Both
passed the private wrapper; the public wrapper refused both. A first
rehearsal copy with a 0755 kit was rejected; restoring 0700 passed review.

- The real setup operation with extracted media and a harness confirmation
  installed the first 821,361,903-byte ZIP in a fresh private home and prefix.
  Review took 2.501 s and the confirmed operation 22.746 s, including the
  second review, receipt, admission, seal, quarantine and signed 16,625-entry
  inventory. Cancel left the destinations empty; a repeated install was
  refused. No editor launch, registration or change to the host Homebrew.
- The signed 3,465-byte refresh authorized the 821,361,908-byte second ZIP.
  A local disk harness supplied the response streams and wrote the verified
  tap contents without a Git update. Real pinned Homebrew used the cache
  (`fetch` 0.939 s, `upgrade` 16.288 s). The directory identity remained
  stable and the new receipt, seal, quarantine, admission and 16,625-entry
  inventory matched. These are command timings, not click-to-ready timings.
- The [13-target background selection](../../docs/testing.md#homebrew-distribution-staging)
  passed all seven stages, including actual automatic refresh on a signed
  non-GUI fixture with simulated Homebrew and two hidden editor restarts
  with simulated installation. 1,299 passed, 0 failed in 159.41 s; exit 2
  for 36 Linux-only RAW skips. After tightening the setup reply and profile
  recheck, all seven distribution cases passed, the 900,953,932-byte Setup
  ZIP passed extraction and verification, and cancel and changed-profile
  refusal preserved an isolated 0.3.14 manual copy and opt-out.
  No foreground Setup UI, LaunchServices, real account or HTTPS upgrade
  was exercised. The private releases are not for use or publication.

### Setup signature and runtime rehearsal

[Local verification #260](https://github.com/IrodoriApp/Irodori/issues/260),
M4 Pro, macOS 27.2.1 (26B131), APFS, Gatekeeper enabled:

- The tagged 7.0.18 sources and verified 4.0.10 arm64 bottle produced
  5,751 entries (53,834,091 file bytes). The inventory matched an independent
  reconstruction from the Git objects and bottle, the disposable checkout
  and a read-only scan of the active host runtime. Only the disposable
  prefix ran Homebrew. It rejected a changed script, extra Ruby library
  and new `brew.env`. Changing the runtime during Setup confirmation
  stopped the install before any profile, tap or receipt was created.
- A real Swift Setup bundle carried an **inert** 1.2.4 editor and owner,
  disposable keys and the signed macOS 27 catalog. A separate verifier
  checked the 45,587,208-byte ZIP with just its signature and independent
  trust inputs before extraction. The seal, first-install digest, revision
  6 and validity interval matched. With harness confirmation, the real
  cask installation took 5.531 s including review. The 13-entry fixture,
  quarantine, receipt, admission, cache cleanup and runtime recheck passed.
  No launch or registration. The real detached owner was built and its
  pins and embedded inventory checked separately.
- `npm run verify` with `desktop-update-distribution`, `desktop-update-handoff`,
  `desktop-update-supervisor`, `desktop-update-enrollment`, `desktop-update-brew`,
  `desktop-releases` and `desktop-updates` passed all four stages in 87.77 s:
  1,263 passed, 0 failed, 36 [Linux-only RAW skips](https://github.com/IrodoriApp/Irodori/issues/223)
  (exit 2). The supervisor refusal after backup preserved the old receipt
  without starting a writer. These checks do not qualify a downloaded
  installer, a production signer or two live HTTPS upgrades.

### Offline bridge rehearsal

[Bridge #261](https://github.com/IrodoriApp/Irodori/issues/261), same Mac,
Gatekeeper enabled. A private derivative of the 0.3.14 tree used three
disposable public pins and a revision floor of 5. No version, tag, public
ZIP, installed app or Homebrew change.

- The private wrapper sealed and re-extracted the 821,354,375-byte manual
  ZIP. It checked 26 arm64 binaries (maximum minimum OS 26.0), 14,039
  regular files, helper checksums, sources and notices. Pins matched in
  main and were absent from preload and renderer. The ordinary wrapper
  refused the bridge; a different trust floor failed private packaging.
  The normal rebuild had no private menu, pins or Setup ZIP reader.
- The standalone CLI and the bridge verifier accepted the same quarantined
  45,587,097-byte Swift Setup ZIP for **synthetic** 1.2.4, revision 8,
  with an inert editor and owner and the signed macOS 27 catalog. The menu
  harness used test doubles for Electron and Finder. Cancel, Done, one
  reveal on concurrent clicks and refusal after a file swap passed.
  No visible launch, actual Finder selection, installation or registration.
- `npm run verify` with the seven [#260 targets](#setup-signature-and-runtime-rehearsal)
  plus `desktop-updates-ui`, `app-identity`, `desktop-integration` and
  `sunflower-fidelity`: 110/110 requested cases passed. Including routine
  checks, all six stages passed in 122.24 s, 1,278 passed, zero failures.
  Exit 2 for 36 [Linux-only RAW skips](https://github.com/IrodoriApp/Irodori/issues/223).
  The [first download and attended checks](#public-release-gates) are still open.

### First-download rehearsal

[Local preparation #262](https://github.com/IrodoriApp/Irodori/issues/262),
Apple M4 Pro, macOS 27.2.1 (26B131), Gatekeeper enabled:

- OpenSSL 4.1.0 restored three disposable encrypted PKCS#8 keys in memory.
  The consistency and public-role comparisons matched the independent
  policy. No real signing keys or private key files were created.
- A disposable source copy built **synthetic** 0.262.1 with separate
  test pins and floor 12. The initial copy lacked the native mask reference;
  restoring that tracked input fixed the build. The private wrapper checked
  26 arm64 binaries and 14,039 regular files. The 16,625-entry inventory
  matched. The signed review covered the 821,354,430-byte ZIP in 98 blocks.
  Re-staging produced an identical checker.
- Offline headless Chromium 159 accepted the full ZIP without external
  requests. A changed signature disabled the picker even with a recomputed
  script policy. Inspected initial, success and narrow error states. The
  [four-target background check](../../docs/testing.md#first-mac-download)
  passed 51/51 requested cases. All four stages passed in 66.13 s with
  1,219 passes, 0 failures and 36 Linux-only RAW skips (exit 2).
- No independent public site, physical backup, production identity,
  Safari or first-launch acceptance. Neither app was launched. Do not
  distribute this rehearsal or use its credentials.
