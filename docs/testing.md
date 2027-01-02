# Testing Irodori

Use explicit suite targets for routine feature verification. Comprehensive testing requires a user-requested or previously agreed checkpoint; completing a feature alone never triggers one. The shared Playwright runner retains platform-specific evidence and limitations below.

## Shutdown and development recovery

The [shutdown contract](shutdown.md) records ownership and platform limits.
`shutdown-model` covers flush tokens, renderer lifetime, synchronous preload
errors and serialized recovery choices. `shutdown-library` holds real accepted
edits, queued history/lens/group work, catalog publication and an isolated Trash
adapter. `development-launcher` exercises the actual launcher with bounded
process fixtures, including cancellation, Vite/connection loss, replacement
instances and descendant cleanup. `shutdown-ui` checks real Electron saving,
resource replies during draining, restart and child-process exit before teardown.

Ordinary Electron cases use the shared isolated launcher. The explicit-only
`development-stop-native` case is `@foreground` and requires one physical **Keep
open** choice. Run `IRODORI_NATIVE_DIALOG_MANUAL=1 npm run verify -- --foreground
--target development-stop-native` when ready to interact; otherwise selecting it
defers the case and remains incomplete. It starts real `npm run dev` with a
shared-bootstrap temporary profile, verifies Keep open retains Vite, then verifies
Electron, Vite, supervisor and npm disappearance. It never connects to or imports
into a user library. This desktop's native widget could not be operated through
the attempted automated accessibility drivers; retained failure evidence is
separate from the physical foreground pass. Automatic code restarts, OS forced
termination and the historical incident's root-cause diagnosis remain outside
these targets.

## Desktop updates

Use the [native prerequisites](install.md#native-prerequisites) and isolated
profiles. These checks do not install a release or use a live update service:

```sh
npm run verify -- --target desktop-releases --target desktop-updates --target desktop-updates-ui --target desktop-update-helper --target desktop-update-brew --target desktop-update-brew-ui --target shutdown-model --target shutdown-ui
```

`desktop-releases` and `desktop-updates` cover the signed feed, cumulative
notes, compatibility, preferences and consent. `desktop-updates-ui` uses
the hidden launcher with signed fixtures and an inert installer. The
explicit `desktop-update-brew-ui` test checks the actual editor, originals
and closed stores through two simulated managed restarts on Apple Silicon.
The harness supplies the next version, not Homebrew or LaunchServices.
`desktop-update-brew` checks transfer and cache refusals with local inputs.

For [resumable release preparation](../scripts/release/README.md#resumable-release-preparation),
run `npm run verify -- --target desktop-release-manager --target desktop-releases --target verification`.
`desktop-release-manager` uses disposable Git commits, synthetic archives and
local command doubles. It checks independent platform progress, delayed draft
and asset visibility, lost responses across CLI invocations, conflicting IDs,
source drift, tampering and interrupted private transfers. A stale list after
a retry must not cause another draft creation attempt. An independent sender
must pin the same draft before upload and refuse a replacement on retry. The manager tests
never contact GitHub, build a real package or sign anything. `desktop-releases`
does sign synthetic feeds with disposable test keys and checks trial rejection
at ordinary signing and Pages staging. Real Bazzite packaging
and hosted exchange require [separate verification](https://github.com/IrodoriApp/Irodori/issues/265).

The explicit Node target `desktop-update-helper` builds the [offline Rust
prototype](../native/irodori-update-helper/README.md) with locked, cached Cargo
dependencies. It uses disposable packages, simulated process and launch evidence
and no desktop, user profile or photo library. It does not qualify a real updater.

For the **manual** release path, use the [Mac rehearsal](../scripts/release/README.md#rehearse-a-manual-mac-upgrade)
and explicit `desktop-update-mac-manual --foreground` target alongside `desktop-package`.
It checks the public entry, native product version, local signed offer, legacy
catalog migration, original and backup hashes, checkpoint, Undo/Redo, display
preference and offline notes. No test-account enrollment, private helper,
production key or real browser download is involved.

### Homebrew registration

`npm run verify -- --target desktop-update-enrollment --target desktop-updates-ui`
checks [registration](desktop-update-research.md#homebrew-enrollment) separately
from transfers. On an active Apple Silicon desktop, it runs a temporary signed
copy of `/bin/cat` inside a disposable app structure with Homebrew 7.0.18-shaped
receipts. It verifies the actual process and bundle, signed recipe, consent,
changed receipts, profile isolation, refusal and removal. The unconfigured
hidden editor must have no registration command. This does not run Homebrew,
launch a packaged editor, test the native confirmation sheet or qualify a tap.

### Homebrew handoff

```sh
npm run verify -- --target desktop-update-handoff --target desktop-update-enrollment --target desktop-update-brew --target desktop-releases --target desktop-updates --target desktop-updates-ui --target shutdown-model --target shutdown-ui --target desktop-update-brew-ui
```

On an active Apple Silicon desktop with over 6 GiB free, the explicit
`desktop-update-handoff` target uses the [registration fixture](#homebrew-registration),
ephemeral signing keys, local streams and a private cache. It verifies
transition signing, cancellation, discard, interrupted transfer recovery,
refusal of replacement files and unknown residue, cache restoration, expiry,
confirmed saves, an exclusive watcher, real non-GUI process exit and
refusal on changed trust or uncertain installation. The cask operation
is simulated, including a false success with the old receipt. No host
Homebrew invocation, live download, Gatekeeper approval or relaunch.
See [private handoff and release limits](desktop-update-research.md#private-homebrew-handoff).

### Homebrew supervisor

```sh
npm run verify -- --target desktop-update-supervisor --target desktop-update-helper --target desktop-update-handoff --target desktop-update-enrollment --target desktop-update-brew --target desktop-releases --target desktop-updates --target desktop-updates-ui --target shutdown-model --target shutdown-ui --target desktop-update-brew-ui --target app-identity
```

In addition to the handoff prerequisites, use local APFS, Rust 1.89+ with
the locked dependencies cached, and an Apple SDK supporting macOS 26.
`desktop-update-supervisor` builds both the private native executable and
a separate non-GUI rehearsal. It runs the detached owner against ephemeral
signed fixtures, real process exit and Unix peer checks, APFS clones and
exchanges, a temporary profile, and simulated cask and launch results. It
interrupts final retirement on either side of the installation lock unlink
and checks that an unexplained or substituted lock still blocks recovery.
The ZIP and refusal fixtures use quarantine; the locally compiled process
used for admission and health does not request Gatekeeper approval.
No installed app, host cask, real photo library, external download or
LaunchServices call is part of this target. See the [limits and separate
disk trial](desktop-update-research.md#evidence-and-limits).

For the [HEIC-enabled native Setup trial](../scripts/release/rehearsal/README.md)
add `--target desktop-update-distribution --target heic --target native-hdr-mask-capability --target export-encoder-selection`
to the command above. The transfer target covers the exact local discovery,
signed refresh metadata and archive paths,
the final version, wrong URLs, missing and corrupt archives and separation
from the real changelog. The editor fixture edits the Sony RAW and checks
the 0.3.13 and 0.3.14 notes, saved history, checkpoint and Redo on restart.
It still simulates the installer. Do not run `desktop-package` on a trial:
that target supplies an isolated profile switch, which these builds must refuse.

### Private Homebrew integration

```sh
npm run verify -- --target desktop-update-brew-private
```

In addition to the [supervisor prerequisites](#homebrew-supervisor), use
the local Homebrew Git tags 7.0.18 and 7.0.22 in `/opt/homebrew`. Supply
the following read-only inputs under `~/Library/Caches/Homebrew` or set
`IRODORI_BREW_INPUTS` to another directory with the same structure.

- `portable-ruby-4.0.10.arm64_big_sur.bottle.tar.gz` matching the pinned SHA-256
- `api/internal/packages.arm64_golden_gate.jws.json` for macOS 27, or
  `api/internal/packages.arm64_tahoe.jws.json` for macOS 26, with a valid
  Homebrew signature and generation time less than seven days old

The Setup case packages the regular Mac installer with a signed non-GUI
fixture and disposable keys. A separate disposable Homebrew installs only
the [Setup cask](../scripts/release/MACOS-BREW-DISTRIBUTION.md#stage-the-one-command-setup-pilot)
from a local tap and offline cache. The test checks a tampered proof,
expiry, single-item trust, quarantine and the installed seal. It exercises
cancellation and an occupied destination, then installs into a fresh home
and one with only the previous editor's preferences. Removing the Setup
cask must leave the private editor and update settings intact. The test
calls the worker directly without opening the native confirmation dialog.

The recovery case reconstructs two independent checkouts and runs only
the pinned private Homebrew offline. It checks refusal before shutdown,
changes the other checkout during the upgrade, interrupts the native
watcher and resumes a partially completed rollback. The source receipt,
feed transport and launch refusal are fixtures. The target receipt, app
inventory, quarantine, process exit and APFS exchanges are real. No
installed editor, real library or host Homebrew command is used. See the
[recorded limits](macos-update-rollout.md#supervised-private-upgrade-and-recovery).

### Homebrew distribution staging

Add `--target desktop-update-distribution` to the [supervisor checks](#homebrew-supervisor).
On Apple Silicon this exercises the [offline publisher and verifier](../scripts/release/MACOS-BREW-DISTRIBUTION.md)
with disposable keys, an ad-hoc signed non-GUI test bundle, a real `ditto`
ZIP and an inert supervisor. It checks a first release and a signed forward
transition, stale and altered inputs, key separation, output isolation,
manual admission, first-install planning, collisions, migration warnings
and rejection of incomplete or replayed setup confirmations. It tests
the outer Setup signature with inert bytes and the runtime inventory
on a small disposable tree. `desktop-update-supervisor` also checks that
a failed runtime recheck after backup cannot start a cask writer. The handoff
target also checks metadata-only discovery, consented tap refresh, receipt
and registration continuity, stale trust, changed locks and ZIP refusal.
See the [separate disk rehearsal](../scripts/release/MACOS-BREW-DISTRIBUTION.md#private-setup-and-refresh-rehearsal).
The background selection does not evaluate
Ruby, run the kit, change a real profile or visit a release URL. The
`preflight` CLI additionally checks the real console user, OS, disk,
Gatekeeper and pinned Homebrew installation; use the isolated planning
fixture for automated tests, not a user's profile.

For the [manual Setup bridge](../scripts/release/MACOS-BREW-DISTRIBUTION.md#offline-manual-setup-bridge)
run `desktop-update-distribution`, `desktop-updates` and `desktop-updates-ui`
with `npm run verify` and one `--target` per ID. The distribution fixture
checks the three signatures, selected build, migration warnings, rollback
protection, changed profile, replaced ZIP, missing proof, mismatched embedded
trust and quarantine preservation. The hidden editor checks that the command
is absent without provisioning. Separately test a packaged bridge on an
approved account: cancel, verify, **Done**, **Show in Finder**, stale files
and macOS approval. Never run these private builds against a personal profile.

### First Mac download

`npm run verify -- --target desktop-update-bridge --target desktop-update-distribution --target desktop-releases --target verification`
exercises the [offline trust tools](../scripts/release/MACOS-BREW-DISTRIBUTION.md#authenticate-the-first-manual-download).
Use Node 24+, an active Apple Silicon Mac with command-line tools and
Playwright's matching headless Chromium installed. Disposable public pins,
an inert ad-hoc sealed bundle and a two-block ZIP exercise role and floor
checks, separate review and signing, replacement, expiry, cancellation and
an offline file picker. It does not use a real profile, launch Irodori,
contact production services or qualify Safari, the publisher's identity,
offline backup custody or Gatekeeper. Never use production keys for tests.

### Mac release key recovery

`npm run verify -- --target desktop-release-keys --target desktop-update-bridge --target desktop-update-distribution --target desktop-releases --target desktop-update-enrollment --target desktop-update-handoff --target verification`
also exercises disposable key creation, explicit approval, backup read-back,
loss of the original directory, restoration, public-only handoff from a
separate encrypted copy, and wrong-role, stale, corrupt or missing inputs.
The [owner's offline check](../scripts/release/MACOS-RELEASE-KEYS.md#prove-recovery-without-1password)
requires a separate terminal exercise. The vault is simulated. No live CLI authentication,
1Password account, Touch ID or real signing directory is used. Only the
owner should run the [separate disposable vault rehearsal](../scripts/release/MACOS-RELEASE-KEYS.md#rehearse-first).

### Desktop feed signer

Run `npm run verify -- --target desktop-feed-signer --target desktop-feed-upgrade --target desktop-release-keys --target desktop-releases --target desktop-updates --target desktop-release-manager --target verification`.
The [owner signer](../scripts/release/MACOS-FEED-SIGNER.md) tests use
disposable roles, simulated approvals and a fake vault. On Apple Silicon
with the macOS 26+ SDK they also compile the native reviewer, check the
launcher refuses piped input, read synthetic ZIP and Zstandard packages,
and verify signed additions, expiry and refresh. The direct handoff tests
check one-use selection, mismatched and stale inputs, display confirmation
and cancellation without even the local key file. The upgrade tests use
temporary kits and simulated signing records. `desktop-releases` checks
the post-deployment deadline against simulated HTTPS and Reminders, including
duplicate, conflicting and stale revisions. No real vault, Reminders data,
foreground prompt, deployment or installation. Separately, the owner runs the
[offline Finder practice](../scripts/release/MACOS-FEED-SIGNER.md#practice-before-setup)
in an isolated Standard account and the disposable vault rehearsal above in
a trusted signing session. Do not automate OS or credential approvals.

### Homebrew download only

This explicit **network** check needs the active non-root desktop user on
Apple Silicon macOS 27, Gatekeeper enabled, Homebrew 7.0.18 with portable Ruby
4.0.10, Node 24, Python 3.12, a private `DELTA_SCRATCH_DIR` and free space
for the archive plus 1 GiB. No editor launch or account switch is required.

```sh
node scripts/release/mac-brew-download.ts /private/desktop-v1.signed /trusted/desktop.json 0.3.11
```

Supply a local [signed inventory and independently provisioned public config](../scripts/release/README.md#signed-desktop-metadata-v1).
The version is an explicit **transport sample**, not an update selection.
The command verifies the feed, streams the exact Mac ZIP into a fresh private
cache, checks size and SHA-256, then runs `brew fetch --cask` there. It
expects a quarantined cache hit on the same file and no installation. It
also downloads the signed Homebrew OS catalog. The temporary prefix and
archive are removed on exit. This is not permission to publish the fixture
or use the legacy app with a current library.

## Processing consolidation targets — 2026-11-03

Use the [stage inventory](processing-stages.md) for current backend ownership and
retained evidence. `shared-rendering` covers raster/authored HDR GPU rendition;
`native-mask-portability` runs actual Electron synthetic and full-photographic
mask/mip references against the checksummed host; `native-hdr-mask-lifecycle`
covers close, source/receiver drainage, revision/target refusal and supersession.
`raster-presentation-lifecycle --foreground` covers GPU loss, draft flush, retry,
Undo/Redo and restart. Its native minimum-size resize requires live foreground
animation frames on Wayland; hidden runs defer it as incomplete. Ordinary hidden
editing coverage remains in `adjustment-input-decimal`, and
`raster-spatial-comparison` checks the presenter independently. Combine relevant
detail/crop/export/merge targets after shared changes.

On Linux, rebuild the mask host with `npm run build:cpu-native` before testing.
The Linux-only `creative-color-native-frame` cases require the explicit helper
path; select the checksummed host staged by this checkout:

```sh
IRODORI_NATIVE_CPU_RENDER_TEST_EXECUTABLE="$PWD/vendor/native-cpu-render/linux-x64/irodori-cpu-render" npm run verify -- --target creative-color-native-frame
```

Keep this setting when combining that target with other consolidation checks.
These cases fail when the helper setting is missing; a successful build alone
does not establish exact native mask agreement with Electron.

`processing-workflow-profile` is an explicit, bounded observation of import/open,
cached revisit, merge source preparation and actual ExportJobs publication. It is
not a benchmark grid, physical display claim or replacement for saved performance
baselines. The rejected `gpu-analysis-qualification` and macOS Rust codec-host
`export-native-fullsize` experiment are not routine acceptance. Record their
failed outcomes. Keep the original predicates and tolerances. Do not repeat optimization
experiments to obtain a pass. The latter requires an explicit candidate bundle on
macOS; the accepted C++ production host remains separate.

To qualify the **shipped** native HDR encoder, select
`--target export-native-production-fullsize`. It tests the checksummed helper
beside the built workers, not `IRODORI_NATIVE_CODEC_CANDIDATE_BUNDLE`. Both
targets use the same frozen Sony inputs, SDR primary, independent ISO sample
checks and memory limits. The research target retains exact reconstruction.
The production target reports native/WASM differences at headrooms 1, 1.5,
2 and 4, and compares each full HDR reconstruction to the **uncompressed
rendition**, not to the other encoder's rounding pattern. See the
[Q100 fidelity criteria and Mac measurements](../native/irodori-codec/README.md#apple-silicon-v3-qualification--december-7-2026).

`desktop-package --foreground` verifies isolated offline startup, real RAW import,
Maximum and Custom HDR Q100 against an independent SDR export, reopening the
exported HDR JPEG and HEIC after restart, and absence of retired presentation assets.
Before requesting HDR statistics, wait for the exact photo and revision to
report both `presented` and `nativeEditingReadyMs`. The SDR primary alone
can appear before the editing request that would cancel statistics. Package
only the selected native mask/codec hosts and current workers; independent scalar
references, experiment code and toolchains stay outside production bundles.

## Native RAW startup and retirement

For [issue #94](https://github.com/IrodoriApp/Irodori/issues/94), select
`native-raw-retirement`, `native-raw-source`, `native-raw-owner-lifecycle`,
`native-raw-pipe`, `native-raw-executable`, `native-raw-preparation` and
`desktop-package --foreground`. The explicit-only retirement target compiles
seven deterministic Rust unit cases without LibRaw or GPU work; it requires
`rustc` and stays outside default fast selections. Build the matching Linux
native RAW host and host-native package before the packaged case. The
[startup record](native-raw-startup.md) retains the original failure, source and
binary hashes, byte-exact sensor comparison and current-device acceptance.

## Choose verification

For native picker/crop stability (#10), select `wayland-display`, `crop-editor-ui`,
`crop-application-ui`, `inspector-navigation` and
`professional-dropdown-native --foreground`. The native target opens actual zoom
and aspect pickers, samples `select:open` across multiple timer periods, checks
refresh deferral/resumption and exercises choice, Escape and outside dismissal.
Crop tests distinguish renderer-only blur from the typed native window-blur event,
including pending contexts, history and canvas-owner transitions. Use an available
foreground desktop for native cases. Record activation/setup failures and stop
on unexpected focus loss. The [actual development-launch record](hdr-processing.md#native-picker-and-crop-stability--2026-11-04)
retains separate `npm run dev` evidence and its limits. Main/preload changes require
a fresh development launch before manual checking.

Automated Electron tests use the [shared background launcher](background-testing.md) by default. Compatible checks render in real hidden, nonfocusable windows without activating Irodori. Add `--foreground` explicitly for native focus, pointer lock, display integration and renderer presentation benchmarks. `--background` makes the default explicit; the two flags are mutually exclusive and work with target/scope selection, `--plan` and package aliases. Normal application, development and manual inspection launches remain visible.

For an already approved long foreground benchmark on GNOME, prefix the selected command with `gnome-session-inhibit --inhibit=idle --reason='Irodori foreground benchmark'`. This is a transient session-idle inhibitor for the wrapped command, not a change to idle/dimming preferences or brightness; end it with the agreed desktop window and record its cleanup. A retained Bazzite case changed HDR target headroom/generation during idle, and idle dimming was a plausible environmental risk; historical causation was not established. Keep native focus, visibility, monitor/target-generation and cadence guards strict. Inhibition does not turn a display-transition or focus-invalid case into a pass; record the failed attempt and require its valid exact rerun.

The [October 15 macOS migration acceptance](background-testing.md#local-migration-acceptance--2026-10-15) records focused case counts, native-window and activation evidence, cleanup, durations and deferred coverage. It does not replace an agreed comprehensive checkpoint or certify other platforms.

Selected native-only `@foreground` cases are deferred in background mode; compatible cases still run. Read the report for the explicit foreground rerun command. The verification runner reports **incomplete verification (exit 2)** for required deferred cases, even if every executed case passes. Direct Playwright reruns retain normal skipped-test exit semantics; inspect their summary rather than infer complete coverage from exit 0. The runner never switches to visible windows automatically. Node and service tests, assertions, worker limits and benchmark thresholds remain unchanged.

For continuous scrolling and recovery (#19), select `continuous-scroll-model`, `continuous-scroll-context`, `workspace-recovery`, `continuous-scroll-ui`, and `workspace-recovery-ui`. Follow [scrolling design](scrolling-design.md) for resource tiers, coherent chunks, ID anchoring, keyboard semantics, checkpoint cadence, and crash limits. Add affected collection/action/import/migration/MCP targets explicitly; no comprehensive checkpoint or processing benchmark is implied.

Library browsing targets are `all-photos-model` (Node), `all-photos` and `catalog-migration` (service), and `all-photos-ui` (Electron). They cover calendar-date grouping/search, section folding and session restoration, bounded virtual rows and photo-cache capacity across discontiguous expanded groups, shared selection across folded/unloaded results and workspace changes, queued deletion, persisted merge dates, current-catalog restart and unsupported-format preservation, keyboard focus and same-photo zoom restoration. Use isolated profiles and Trash adapters. See [Library browsing](all-photos.md).

Workspace sizing uses actual native minimum/content sizes, including dimensions larger than the physical work area; it never emulates a web viewport. Preview failure injection releases its test gate before awaiting import completion so it cannot hold an artificial foreground lease indefinitely. Warm-cache assertions wait for both validated frames before disabling further bitmap fetches.

For the current Sunflower workspace layout (#33–34), select `sunflower-fidelity`, `workspace`, `preview`, `full-preview-ui`, `comparison-ui`, `all-photos-ui`, and `photo-menu-ui` as affected by the change. Follow the [design system](design-system.md) and compare the final rendered prototype at matching content sizes. Cover native 1100 × 700, 1280 × 800, 1440 × 900 and 1920 × 1080 with Console closed/open, independent panel scrolling, native-pixel zoom and Fit, long metadata, empty/loading/failure states and keyboard-accessible retries. At 1100 × 700 with Console open, the stage is 500 × 429px and the photograph viewport is 474 × 403px. Display details must describe the matching presented frame and target. HDR GPU failures show their actual reason and **Retry GPU**, flush valid pending edits before controls disable, and preserve active authored HDR sources through capability loss. Follow [strict HDR recovery](gpu-processing.md#strict-hdr-presentation-and-retry--2026-11-01); legacy raster fallback remains separately scoped. Inspect the display badge and its options at minimum size through isolated `npm run dev`; no processing or benchmark checkpoint is implied. The dated #18 canvas evidence below retains its historical dimensions.

BRK grouping and merge compatibility (#11–12) have explicit targets: `brk-capture` (Node), `brk-library` and `brk-merge` (service), and `brk-raw` and `brk-ui` (RAW/GPU, one worker). The ignored private fixture manifest is `artifacts/fixtures/sony-brk/manifest.json`, overridable with `IRODORI_BRK_FIXTURES`. Missing fixtures leave camera acceptance incomplete. RAW cases use actual decoder dimensions and require Auto Align, every selected source, native review, byte-identical master publication, restart, unchanged originals, bounded memory and independent CPU native proof crops. The UI case covers partial-group extension, cover/expansion preservation, selection, preview zoom/pan and the 1100 × 700 console layout. Real capture metadata covers both continuous modes, complete/partial BRK and separate-trigger negatives; service negatives retain alignment, illumination and parallax failures. Combine affected import, deletion, stack, merge and bridge/MCP targets explicitly. These checks do not start a comprehensive checkpoint.

The BRK service suites also cover overlapping capture refresh/review creation, queued cancellation and shutdown; independent signal-dependent radiometry noise; surviving camera-channel registration with unchanged strict fusion masks; and clipping-boundary, insufficient-texture, repeated-pattern and parallax negatives. RAW agreement checks retain each source's lens tables and common crop, canonical RGB and per-channel clipping masks, checksummed channel evidence, and CPU/GPU accumulation under the same frozen recipe. Source confidence and fallback transitions remain within the versioned 64-native-pixel policy and the 95% affected-area limit. Covered pixels with no valid accumulated samples join the frozen fallback mask before dilation and tapering; output must not introduce untapered clipping seams. A clipped fallback reference uses the existing camera-stage highlight blend only for originally invalid reference pixels, with its own cache identity and measurements; it supplies no alignment, radiometry or fusion evidence. See [algorithm policies](merge-processing.md#algorithms-and-bounds).

Inspect both native corner/center proof pairs and the overview for discontinuities outside those fixed samples. Add independent native proof crops around any observed boundary, moving subject, fine edge or clipped highlight before claiming image quality. A successful review/publication test or matching CPU/GPU output alone does not certify those regions. Review the crops and diagnostics under `artifacts/verification/` and record the outcome of each attempt. Points #11–12 remain incomplete until the affected private brackets pass the required processing and visual gates.

For direct whole-group actions (#14), select `stack-group-actions` (service) and `stack-group-actions-ui` (Electron). Affected regressions are `stack-ui`, `stack-range-selection-ui`, `photo-actions`, `merge-ui`, `stack-library`, `deletion`, `merge-library`, `import-foreground-ui`, and `workspace` for the typed bridge and minimum layout. [Group acceptance](photo-stacks.md#focused-verification) records 233 distinct passing Linux cases, the 60.66/83.32-second final invocations, retained budget warnings and isolated visual inspection. These selections do not imply a comprehensive checkpoint or new RAW/platform certification.

| Command                                                    | Coverage                                                                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `npm run check`                                            | Static checks and fast Node tests; aim for under 15 seconds; no build, Electron, RAW decoding, GPU, or benchmarks  |
| `npm run verify -- --target adjustment-wiring`             | Cheap checks plus one explicit feature target; repeat `--target` to combine targets; aim for under 60 seconds      |
| `npm run verify -- ui`                                     | Deliberate broad UI regression scope; `adjustments`, `preview`, `library`, and `mcp` remain available              |
| `npm run verify -- --plan --target adjustment-wiring`      | Print deduplicated selection without executing, locking, or creating artifacts                                     |
| `npm run check:full -- --foreground`                       | All functional regressions and isolated MCP protocol verification                                                  |
| `npm run check:all -- --foreground`                        | All functional regressions, isolated MCP, and all benchmark families                                               |
| `npm run benchmark:adjustments -- --foreground highlights` | Only the named warmed RAW adjustment; accepts exposure, contrast, highlights, shadows, whites, blacks, temperature |
| `npm run benchmark:preview -- --foreground`                | Preview processing and actual Electron presentation only                                                           |
| `npm run benchmark:hdr -- --foreground`                    | HDR edit, cold selection, and cached native-resolution presentation                                                |
| `npm run benchmark:merge -- --foreground`                  | Prepared 2/9/32, cold RAW/publication 2/3/5/9, three-RAW stretch and visible HDR workflow measurements             |
| `npm run benchmark:export`                                 | Quality-100 original-size HDR export, twenty isolated complete library-job samples and a 4-second p95 target       |
| `npm run benchmark:all -- --foreground`                    | All preview, adjustment, HDR, merge and export measurements and existing regression gates                          |

Target IDs are defined in [verification-plan.ts](../scripts/verification-plan.ts), including `mcp-import` for the separate isolated import script. Every new spec must register one unique target and execution group and declare its desktop requirements; use the shared launcher and reasoned `@foreground` tags as described in [background testing](background-testing.md#writing-and-migrating-tests). Unknown IDs and mixed target/scope selections are rejected. Target selections always include cheap checks; broad scopes form a deduplicated union (`npm run verify -- ui library`). Neither mode examines the dirty working tree.

Standard enlargement uses `export-enlargement-model` (Node),
`export-enlargement` (exclusive service), `export-enlargement-ui` (hidden Electron),
and `export-enlargement-gpu` (8x6 synthetic input, one GPU worker). Combine
`export-model`, `export-resources`, `export-context`, `crop-export` and affected
edit/export consumers. The [resize record](features/upscaling.md) retains the
821-check/61.47-second focused checkpoint, independent Decimal80 2D convolution,
actual tiny SDR/HDR JPEGs, frozen job retry, resource refusal and keyboard/UI/MCP/
restart evidence. The routine budget warning remains recorded; no assertion or
quality gate is removed. These checks do not accept real RAW/merge photography,
foreground input, full-size resources or performance.

Public denoise/detail adoption uses `detail-edits` (Node), `detail-history` and
`detail-edit-export` (service), and `detail-application-ui` (hidden Electron).
Combine `catalog-migration` when changing settings/catalog versions and affected
comparison/working-preview targets when changing source handoffs. The application
fixture uses an original 19x17 PNG, production comparison IPC, UI/MCP history,
actual canvas pixels, deferred reply cancellation, keyboard gestures, native
minimum-size Console-open layout and restart. Export uses an actual 17x11 JPEG
worker with a cancellable gate to verify frozen settings through foreground retry.
Earlier checkpoint descriptions below are historical availability snapshots;
current public settings are 11/catalog 21. Real RAW/HDR application, photographic,
foreground-input and full-size performance acceptance remains pending.

The internal denoise/detail foundation uses `spatial-detail` and `detail-resources`
(Node), `detail-quality` (service), and `spatial-detail-gpu` and
`spatial-detail-owner` (tiny GPU, one worker). The bounded file/worker adapter uses
`detail-preparation` (service) and `detail-preparation-gpu` (tiny GPU, one worker).
Add `catalog-migration` when changing the public-settings rejection boundary. The
[detail record](features/detail-processing.md#focused-verification-2026-10-27)
retains the initial 766-case/47.77-second selection and failed candidates; its
[streamed adapter record](features/detail-processing.md#streamed-prepared-source-adapter-2026-10-27)
records 754 passing cases in 45.79 seconds. These overlapping focused selections
do not accept public controls, native 100% photographic quality, full-size
performance or preview/export integration.

`detail-placement` (service) runs the [predeclared order comparison](features/detail-processing.md#predeclared-placement-comparison-1)
on small known-truth fields and writes a complete candidate report before quality
assertions. It keeps
all four noise seeds, both primary domains, before/after WB and geometry, native
context/permutation checks and unchanged quality gates. Read its candidate metrics
as order evidence; it does not certify real photographic or full-size performance.

The in-memory detail adapter uses `detail-frame` (service) and `detail-frame-gpu`
(tiny GPU, one worker). Select `detail-resources` and the existing file targets
`detail-preparation`/`detail-preparation-gpu` when changing their shared band engine.
The [2026-10-28 checkpoint](features/detail-processing.md#authored-in-memory-adapter-2026-10-28)
passes 762 cases in 41.34 seconds, including overlapping shared cheap checks. An
earlier runner interruption has a separate observation note and preserved partial
logs; its stale lock was removed only after checking the exact recorded processes.

The prepared-preview path uses `detail-preview` (service) and `detail-preview-gpu`
(tiny GPU, one worker). Select `detail-resources` and `detail-preparation` when
changing its admission/identity handoff. The [preview record](features/detail-processing.md#prepared-preview-path-2026-10-28)
retains separate 759-case/45.56-second CPU/worker and 749-case/40.47-second hardware
selections, including overlapping shared checks. Source pixel and RGBA agreement,
revision/file validation, source-domain routing and cleanup are separate from
native/export and photographic/performance acceptance.

Application cache adoption uses `detail-preview-cache` (service) and
`detail-preview-cache-gpu` (tiny GPU, one worker). Combine affected
`crop-preview-cache`, `crop-context`, `full-previews`, `detail-preview` and
`detail-frame` targets as needed. The [cache record](features/detail-processing.md#application-cache-integration-2026-10-28)
retains the 800-case/51.56-second checkpoint, preceding GPU-diagnostics failure and
exact-case rerun. Coverage separates filter/output backend diagnostics, frozen
source identities, native crop ordering, unfiltered WB dispatch, corrupt-cache
recovery, legacy proof invalidation and independent leases. Synthetic HDR and tiny
GPU checks do not accept real-source, native desktop or full-size performance.

Private detail export uses `detail-export` (service) and `detail-export-gpu`
(tiny GPU, one worker). Select affected `export-context`, `crop-export`,
`detail-preview` and `detail-preview-cache` consumers explicitly. The
[export record](features/detail-processing.md#frozen-export-adapters-2026-10-28)
retains the 801-case/46.48-second checkpoint and later exact-file CPU-recovery
extension. Coverage separates source filtering from final rendering, frozen policy
and controls, retained variants and paired-domain behavior. Export allocation
models use `export-resources` (Node); exact GPU buffer limits and retirement use
`export-resources-gpu` (tiny GPU, one worker); native/WASM encoder admission uses
`export-resources-encoder` (service, 8x8). Their [resource checkpoint](features/detail-processing.md#export-resource-checkpoint-2026-10-28)
passes 801 overlapping checks in 55.09 seconds. Injected-budget worker boundaries
use `export-resources-integration` (service), with constrained real rendering in
`export-resources-gpu` and no-publication checks in `export-context`. Filtered raster
and paired authored cache reuse use `detail-export-cache` (service).
`detail-native-source` is an exclusive service target using the checked bundled
Linux x64 helper and a 19x17 prepared fixture; it needs no camera decode or display.
The [cache/native checkpoint](features/detail-processing.md#export-reuse-and-native-source-checkpoint-2026-10-28)
records 823 checks in 45.01 seconds and three later exact-selected cases in
1.61 seconds, with overlapping counts. Public spatial comparison/UI/API adoption,
real HDR JPEG round trips, native desktop and full-size resource/performance
acceptance remain open.

Prepared Before sources use `prepared-comparison` (Node capability validation) and
`detail-comparison` (service), combined with affected `detail-preview-cache`,
`full-previews` and `detail-native-source` targets. `detail-comparison-ui` (hidden
Electron child frames) verifies the real comparison/float hooks without photographs
or GPU dispatch; combine `crop-working-preview-ui` when changing the shared loader.
The [comparison foundation record](features/detail-processing.md#unfiltered-comparison-source-foundation-2026-10-28)
retains the 792-case service and 762-case hook checkpoints, overlapping counts and
the repaired initial ownership failure. This does not establish that the actual
Before/Split presenters or public spatial edit controls consume the new sources.

`raster-spatial-comparison` (hidden Electron) exercises the actual private raster
presenter and presentation worker with distinct 8x6 Float32 Before/After sources,
grading, transparency, Fit/100%/200%, stale replies, source reuse and retirement.
Combine `creative-color-presenter` when changing the shared programs/worker. The
[raster adapter checkpoint](features/detail-processing.md#raster-comparison-presenter-adapter-2026-10-28)
records 763 overlapping checks in 42.79 seconds. These tiny WebGL pixel checks
do not establish application hook wiring, HDR/native pairing, full-size resource
admission or performance acceptance. Public NR/detail tools remain unavailable.

`hdr-comparison-source` (Node) checks paired HDR domains and detached capabilities;
`hdr-spatial-comparison` (hidden Electron) exercises the actual HDR presenter with
distinct 8x6 sources, real upload validation/mips, grading, Before/Split histograms,
warm reuse, stale cancellation, budget/damage refusal and both recovery methods.
Combine `hdr-render-cache`, `hdr-presentation-cache`, `hdr-source-cache` and
`hdr-readback` for changes to these shared owners. The
[HDR comparison record](features/detail-processing.md#hdr-comparison-presenter-adapter-2026-10-28)
retains the 765-case checkpoint and final six-case refinement with overlapping counts.
Authored HDR uses its HDR rendition here; its SDR primary retains the raster path.
Application wiring, native CPU pairing, real-source/full-size/performance acceptance
and public NR/detail adoption remain open.

`native-cpu-comparison` (exclusive service) verifies real native Before/After
pixels/samples, exact prepared-cache lineage, bounded baseline reuse, corrupt
derived-output recovery and cancellation/stream ownership. `native-cpu-comparison-ui`
(hidden Electron) exercises the real client through a test transport, including
sample capability refusal and noninterruptible digest draining. Combine
`native-cpu-pure`, `native-cpu-controller`, `detail-native-source` and
`detail-comparison` for affected shared owners. The
[source-pair checkpoint](features/detail-processing.md#native-cpu-comparison-source-pairs-2026-10-28)
records 791 overlapping checks in 47.54 seconds. Native presenter/analysis and
application wiring, production IPC, real-source and performance acceptance remain
open; public NR/detail controls are unavailable.

`hdr-cpu-comparison-ui` (hidden Electron) verifies actual native and JavaScript CPU
presenters, original Before/Split pixels, source samples, range overlays, point-edit
reuse and aliases on 8x6 original arrays. `hdr-sample` (Node) covers paired observer
selection, stale publication and backing-buffer ownership; `hdr-source-cache`
also checks sample charges across retiring cache fences. Combine
`hdr-cpu-presenter`, `hdr-spatial-comparison`, `native-cpu-comparison-ui`,
`image-resource-owners` and `image-resource-query-ui` for changes to shared consumers.
The [paired-analysis checkpoint](features/detail-processing.md#cpu-presenters-and-paired-analysis-samples-2026-10-28)
records 780 overlapping checks in 47.94 seconds. Native Before mask and application
wiring, real-source/full-size/performance acceptance and public NR/detail adoption
remain open.

`detail-comparison-mask` (exclusive service) verifies original Before-mask lineage,
independent Before/After cache pins, source-pair acknowledgement and exact tiny
shipping-helper mask bytes. CPU/GPU comparison presenter cases also probe resource
admission for the actual selected source. Combine `detail-comparison`,
`native-hdr-mask-controller`, `native-cpu-comparison`, `hdr-cpu-comparison-ui` and
`hdr-spatial-comparison` for affected owners. The
[Before-mask checkpoint](features/detail-processing.md#native-before-clipping-masks-2026-10-28)
records 809 overlapping checks in 64.81 seconds, exceeding the 60-second routine aim
without removing assertions. Actual application wiring and real-source/native/
performance acceptance remain open; public NR/detail controls are unavailable.

Background import uses focused targets `work-scheduler` (Node), `import-pipeline` (service), `import-foreground-ui` (exclusive Electron), and `import-preparation-raw` (RAW/GPU). `import-performance` runs three isolated measurements with one service test worker and belongs to no broad regression scope. Its JSON includes copy throughput separately from preparation, first publication, CPU/RSS and staging peaks. See [scheduling and benchmark configuration](import-pipeline.md). Select `hdr-interaction-benchmark` and `hdr-slider-benchmark` with `IRODORI_BENCHMARK_IMPORT_ACTIVE=1` to retain the existing foreground latency gates during an accepted import.

Device import and progressive review use focused targets `device-discovery`, `device-directory-visibility`, `device-service`, `device-ui`, `progressive-review`, `progressive-review-ui`, and `raw-thumbnail`. Run `review-performance` explicitly for retained before/after discovery and visible-thumbnail timings; it uses one service worker and belongs to no broad regression scope. Thumbnail gate tests keep discovery, scrolling, and selection active while image work is held. Chronological fixtures verify newest-first ordering and stable choices as rows arrive. Windows attribute checks use a main-owned, cancellable worker with portable protocol fixtures. Hardware inspection uses a fresh temporary library; never import into the user library during automated verification.

Repeat device imports (#16) use `import-source-records` (Node), `import-missing` (service), and `import-missing-ui` (Electron). Select `device-service`, `device-ui`, `progressive-review`, `progressive-review-ui`, `import`, `background-import`, `import-pipeline`, `import-foreground-ui`, `library`, `deletion`, and `workspace` for affected regressions; select the registered catalog migration targets when changing the schema. Coverage distinguishes strong filesystem change observations from uncertain observations that require complete read-only hashing. Same-size changes with restored modification times, middle-block changes, cancellation, paused-read device validation, deletion/recovery, persisted collection counts, mode/selection queues, and the minimum console layout must remain covered. See [repeat-import behavior and acceptance](import-pipeline.md#repeat-device-imports).

For merge processing, `npm run verify -- --target merge-cpu-kernels --target merge-gpu-output` selects fast Node checks without RAW decoding or a GPU. SIMD coverage requires exact native Float32 bytes and unrounded Float64 luminance, all orientations, lens/clipping masks, partial strips, ordered reductions with per-update Float32 rounding, transactional recovery and the aggregate arena bound. Output coverage checks two-slot admission, immutable upload ownership, owned readback copies, release, cancellation, device/scoped failures, partial mappings and optional timestamps. Select `merge-gpu` separately for hardware CPU/GPU agreement, complete sequential/two-slot master and comparison equality, partial strips and in-flight failure recovery; `merge-engine` and `brk-merge` retain service behavior.

The optional SIMD binary is shipped with its manifest. Changes to its maintained C source require `IRODORI_EMCC=/path/to/emsdk-4.0.20/upstream/emscripten/emcc npm run build:merge-kernels` before verification; ordinary builds copy the versioned binary rather than rebuilding it. The pinned compiler, SIMD/strict floating-point flags, source/binary hashes, ABI and bounded borrowed-view lifetimes are documented in [merge processing](merge-processing.md#algorithms-and-bounds) and [the kernel build instructions](../vendor/merge-kernels/README.md). Compare `IRODORI_MERGE_CPU_KERNEL=scalar` with the optional `wasm` path and `IRODORI_MERGE_OUTPUT_SLOTS=1` with normal two-slot comparison output using the same source/recipe hashes. `IRODORI_MERGE_GPU_TIMESTAMPS=1` requests supported compute timestamps; record its status and measured batch count, keeping the diagnostic mode matched between trials. Host dispatch and map wait are not device compute measurements. These controls do not relax pixel, checksum, memory or complete-operation gates.

For merge viewport performance work, `npm run verify -- --foreground --target merge-preview-benchmark` measures warmed zoom, horizontal/vertical scrolling and mouse drag on a textured 3672 × 5496 native image at 100% and 800%, with deghost overlay off and on. Each of sixteen cases retains 60 samples after five warmups, dispatching four events every animation frame while earlier paints are pending. It measures through the following animation frame and posted paint task, requires continued presentations during input and retains p95 ≤33 ms. The isolated run records the WebGL renderer and verifies main-preview suspension. It measures browser presentation, excluding physical input delivery and RAW preparation. The merge benchmark family also includes this suite.

For HDR pan/zoom performance, `npm run verify -- --foreground --target hdr-interaction-benchmark` measures the real Sony fixture at 100% in a 1440 × 900 Electron window. The paced cases retain 40 samples per gesture after five warmups, wait for actual GPU completion, and require p95 ≤33 ms for keyboard pan, wheel zoom and mouse drag. Drag dispatches four movement events per frame after a real mouse press and checks release cleanup. Its complete diagonal path is prepared before the five warmups so smaller tiles cover intermediate corners. Additional uninterrupted cases send input every animation frame for mouse drag and scrolling on each axis, on warmed and cold tiles. Warmed cases require at least 30 presentations and p95 ≤33 ms; cold cases require at least 10 presentations spanning the input interval and observable drafts. Both require monotonic publication, an unchanged histogram, source-upload reuse and normal detail within 500 ms of movement settling. Native pixel density, backend, tile counts and cold timings are recorded. Physical input delivery and scanout remain outside these measurements. `hdr-render-cache-gpu` independently verifies the cached pixel math. Both benchmarks run in isolated temporary libraries.

For HDR slider performance, `npm run verify -- --foreground --target hdr-slider-benchmark` checks Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Temperature and Tint at Fit and 100% in an isolated 1440 × 900 Retina window. Each case retains 40 bursts after five warmups, with four input events per burst, followed by uninterrupted input every animation frame. Continuous cases verify monotonic publication, matching histogram serials and one history entry on release. It waits for actual GPU completion and the following animation frame, pairs histogram edit serials, requires p95 ≤33 ms for frames and histograms, and requires normal detail within 500 ms after release. Loader/visibility observations, one source upload and fixed sidebar geometry are recorded. `hdr-content`, `hdr-content-gpu` and `hdr-content-ui` cover content invariance, reference-proof mapping and history/visibility; independent CTL coverage includes Rec.2020 at peak 10. Physical nits, scanout and broader platform accuracy remain unverified.

`benchmark:preview` deliberately no longer bundles adjustment, HDR, or merge measurements. Use `benchmark:all` for the previous combined coverage, or `check:all` for the comprehensive checkpoint. Thresholds and sample counts are unchanged. Set `IRODORI_PREVIEW_BASELINE=/absolute/path/to/saved/benchmark.json` to enforce the existing 15% uncorrected CPU/GPU gates. The runner snapshots the baseline for stable assertions and records its original path, snapshot, content hash, sample, and medians. Missing/invalid baselines, missing reports, and selected tests skipped for required hardware or unsupplied real merge sequences mean **incomplete** verification (exit 2), never a complete checkpoint pass. Actual command failure exit codes are preserved; SIGINT/SIGTERM return 130/143.

Merge timing separates repeated-original calibration from distinct Sony sequences. Supply `IRODORI_MERGE_SONY_SEQUENCE` as a JSON array of unmodified compatible Sony RAW paths (at least nine to select all workloads), and optionally `IRODORI_MERGE_SONY_MODE=hdr` (default `noise`). Each 2/3/5/9 case selects distributed subsets and creates three fresh isolated libraries, with no preparation reuse before publication. RAW preparation, alignment, native review accumulation/comparison output and durable publication are timed; import copying/metadata inspection and human review are excluded. Every run must finish within 15 seconds. Reports separate native review preparation from publication; rendering before acceptance remains part of the cold total. The benchmark writes the first published master and per-run diagnostics for inspection. Repeated-file calibration never substitutes for distinct-sequence acceptance. Libraries and prepared synthetic scratch reside under the invocation's project-filesystem output, so publication uses the SSD rather than this machine's RAM-backed `/tmp`. Cold means fresh workers and preparation, not flushed OS file caches. Use `IRODORI_MERGE_BENCHMARK_NATIVE=1` for the separate 2/9/32 native prepared-input scaling measurements. Avoid competing GPU workloads during performance measurements and record any earlier failures.

The additional `merge-three-raw-benchmark` target uses the committed Sony manifest
directly and requires both the complete HDR bracket and three distinct distributed
noise-burst sources. Each mode has three fresh-library/worker operations, and
**every run must finish in less than five seconds**. The clock starts before review
creation and ends after durable publication and awaited scratch cleanup, using the
same frozen review revision. Native review generation, including PNG encoding,
and fresh managed capture verification are included. Import setup, human review,
browser decoding and renderer presentation are outside this service clock. Missing
or changed committed originals fail this target. Set
`IRODORI_MERGE_THREE_RAW_BASELINE=/path/to/report.json` to compare frozen geometry,
registration/masks and master/strip hashes; prepared manifests are compared when
the baseline includes them. Record source/master hashes, per-run
timings and earlier failures before cleanup. Run
`npm run verify -- --target merge-three-raw-benchmark` independently while iterating;
the full merge family retains the existing calibration and larger-count gates.
The [Mac report](mac-workability.md#follow-up-slider-latency-and-three-raw-processing)
records measured compliance and remaining gaps.

`merge-workflow-benchmark` adds the comparable foreground HDR clock. It uses the
committed three-RAW bracket in an isolated library, waits for native image decoding,
a real review draw, its GPU fence when applicable and a post-paint observation,
then accepts immediately. One uninterrupted renderer clock ends after task cleanup
and the final sharp editor frame's post-paint observation. Five fresh-preparation
operations require median ≤10 seconds and maximum ≤12 seconds; a separate
application-restart control also requires ≤12 seconds. Import, startup and human
review are excluded. The 15-second checkpoint is reported separately; the existing
five-second service stretch remains unchanged. `IRODORI_MERGE_WORKFLOW_RUNS=3` selects
a matched experiment series and explicitly records insufficient final acceptance
sample count. Use `npm run verify -- --foreground --target merge-workflow-benchmark`
or the sequential foreground merge family. Backend and every sample remain in the
report, including Canvas2D review fallback. Worker-relative timeline spans and
main-process publication/validation/sync/cleanup timings have separate clock labels;
parallel alignment and nested spans must not be summed into serial time.

The opt-in [GPU preparation follow-up](gpu-merge-preparation.md) has three focused
targets: `merge-gpu-preparation` (camera numerical/lifecycle),
`merge-gpu-reference` (reference conversion numerical/lifecycle), and
`merge-gpu-preparation-native` (complete isolated RAW operations through
publication). The native target uses three interleaved CPU/GPU pairs;
`IRODORI_MERGE_GPU_PREPARATION_PAIRS=1` is diagnostic only. Select
`IRODORI_MERGE_GPU_PREPARATION_STAGE=camera`, `reference`, or `both` to attribute
each candidate separately. These service comparisons exclude Electron
presentation and cannot replace the foreground workflow acceptance above.

The isolated [image-pipeline research](performance-research.md) adds `research-pipeline` and `research-resources` (fast Node graph/accounting proofs) and `research-native`, `research-measurements`, `research-libraries`, `research-gpu`, `research-wgpu`, `research-presentation`, `research-background`, `research-merge-gpu` (the exclusive `research` benchmark family). The latter are explicit targets or part of benchmark-all/check-all, excluded from full functional coverage. `research-merge-gpu` compares a separate GPU camera-evidence candidate with independent Float64 references and the maintained CPU writer, including orientations, lens masks, native strips and source integrity. It does not select that implementation for production or establish five-second acceptance. Research correctness failures and missing hardware remain visible; no existing gate is relaxed. Use `npm run research:pipeline`, `npm run research:measure`, or `npm run research:presentation -- --foreground`; select the merge study explicitly with `npm run verify -- --target research-merge-gpu`. The paired wgpu target needs its separately built pinned helper and an explicit shared adapter name. See the [Bazzite continuation brief](performance-research-bazzite.md) for Linux setup, committed Sony sequences, actual input cadence and remaining evidence.

1. Select the relevant target IDs and implement a coherent change. Reuse applicable completed evidence.
2. Batch the affected explicit targets in one invocation when ready.
3. Read `summary.md` first. On failure or a concrete unresolved concern, open only the linked detail section or relevant log excerpt. Rerun the exact failed case first, using the command in `details.md` if it does not fit in the summary. Reuse the build unless application code changed; retain `IRODORI_TEST_UI_MODE` from the reported command and add `IRODORI_TEST_TRACE=1` only for diagnostic functional tracing.
4. Stop after successful complete relevant checks unless a concrete concern remains. Every extra run must answer a concrete question or cover changed code; broader coverage repeats only when the fix affects it. Visual/native requirements above still apply. Extra GPU smoke checks and manual/MCP inspection remain purpose-driven.
5. At task completion, record the targets, outcomes, measurements and unresolved failures or limits in the issue, project record or handoff. After workers finish, remove generated untracked or ignored reports, screenshots, logs, benchmark baselines and their snapshots, and finished research outputs from every attempt, including failed, interrupted and superseded runs. Keep an output only while a specific pending check, comparison, review or requested delivery needs it. Clean it up once that use is complete. Follow the [Irodori cleanup skill](../.agents/skills/irodori-cleanup/SKILL.md).

Each invocation writes `summary.md` with at most **4096 UTF-8 bytes**. It retains status and exit code, case counts, duration, requested targets and UI mode, stage outcomes, baseline status, revision and evidence links. The first issue and its exact rerun appear only if they fit. `details.md` retains complete descriptions and rerun commands, full target selections, timings, worker counts, runtime/hardware, Git revision/dirty state, baseline provenance and links to diagnostic evidence. The full `result.json` and logs retain their existing content. Review only the necessary sections and linked logs or screenshots while investigating. Keep full result files, traces and accessibility trees out of the conversation.

Benchmark summaries show case outcomes, measurement-record counts and evidence links instead of measurement dumps. Record counts do not establish individual gate passes; use the linked evidence for a specific measurement or unresolved claim. Routine verification warns after 60 seconds, with the ten slowest tests in `details.md`; fast checks also warn above the 15 second target. Budgets never remove assertions or stop tests early.

The runner builds once and shares that output across functional, isolated MCP, and benchmark phases, with separate flags and artifact directories. Comprehensive runs continue independent suites after failures. A failed build blocks only work needing its output; Node tests still run. Interruptions stop new stages, clean up process groups, release the invocation lock, and retain a partial report. The lock at `artifacts/verification/.invocation-lock/owner.json` reports the active run's PID and location to a second invocation before it executes commands. After an uncatchable crash, check that the owner and its workers have exited before removing a stale lock. Direct Playwright case reruns reuse existing output; do not run them while another invocation rebuilds it.

Execution groups run sequentially. Files in `node`, `service`, and ordinary `electron` use two workers; tests inside each file stay sequential without retries. Desktop-sensitive suites carry an explicit exclusive flag, which controls scheduling independently of background compatibility. `preview` and `merge-preview-ui` run exclusively because native pointer lock owns the desktop cursor. RAW/GPU, isolated MCP, and benchmarks use one worker and run exclusively. All automated Electron launches use fresh harness-created profiles, verify the actual user-data path before interaction, close their processes, and remove profiles. No mutable profiles or test results are reused across invocations. Manual renderer inspection is reserved for visual changes or unresolved UI problems. `test:e2e` remains all functional groups without static checks or the separate UI MCP script.

General MCP protocol, authentication, revision, light-edit, statistics, and restart checks use JPEG fixtures. Dedicated RAW cases retain combined white-balance/lens/light patches, shared history, RAW statistics, and processing upgrades. Broad light-history/restart coverage uses JPEG; mixed light/lens history and checkbox restoration retain the real RAW. Only two read-only HDR correction checks share one immutable GPU preparation within a worker invocation; their CPU reference is independently prepared and the shared assets are cleaned up. Cold decoding, corruption/recovery, cancellation, import compatibility, and benchmark preparation stay fresh. Fixture licensing is unchanged.

### October 2, 2026 workflow acceptance

Local Linux verification used Node 24.20, Electron 44.3, Ryzen 9 7900X3D, and Radeon RX 7900 XTX. The existing merge work, fixtures, assertions, benchmark thresholds, and sample counts were preserved.

| Selection                                                           | Result                                                                             | Duration |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------: |
| Runner target plus cheap checks                                     | 60 passed, no failures/skips                                                       |    7.8 s |
| Concurrent library / preview service files                          | 20 passed with two workers                                                         |    6.8 s |
| Concurrent workspace, preview, inputs, JPEG history and editing MCP | 20 passed with two workers                                                         |   32.3 s |
| RAW history / editing MCP / shared HDR preparation                  | 7 passed with one worker                                                           |   73.9 s |
| Agreed `check:all` checkpoint                                       | 207 assertions passed, 2 external-sequence cases skipped; reporter errors retained |  865.1 s |
| Four affected helper targets after reporter repair                  | 68 passed, no failures/skips; includes new reporter regression                     |   75.1 s |
| Final `npm run check`                                               | 61 passed with type, lint and formatting checks; no failures/skips                 |    7.8 s |

The first comprehensive run exposed reporter failures for tests declared in shared helper files. The reporter now resolves the owning file suite while retaining the actual declaration location and exact nested-case rerun. The first affected JPEG case passed before the four affected helper targets were repeated. The original checkpoint remains failed in its immutable `result.json`; its `summary.md` links the successful focused follow-up. No second comprehensive run was performed. Two real Sony bracket cases require explicitly supplied external sequences, so the checkpoint remains incomplete coverage rather than a complete pass.

All 13 benchmarks and isolated MCP passed. Uncorrected CPU/GPU presentation changed **−1.87% / +2.28%** against the saved passing Sony baseline, inside the unchanged 15% limits. The baseline path/hash and invocation snapshot are in the result. Warmed HDR edit p95 was **7.1 ms**; cold native HDR selection median **1723 ms**, cached revisit p95 **679.5 ms**. Merge measurements retain 2/9/32 frames and fresh preparation; the 32-frame case took **159.5 s** and remains a comprehensive benchmark cost.

Compared with the September 30 functional checkpoint, the service stage changed **40.7 → 49.9 s**, ordinary Electron **152.6 → 80.2 s**, and RAW/GPU **371.9 → 335.0 s**. Service coverage now includes additional native merge alignment cases, and two external bracket cases were unavailable; these are stage observations across changed coverage, not a controlled speedup claim. The functional/MCP portion took about **514 s**; all benchmark families added about **351 s**. Routine verification avoids those comprehensive costs through explicit targets.

Runner acceptance covers selection, deduplication, artifact-free plans, one shared build, independent failure collection, build blocking, reports and exact reruns, baseline validation/snapshots, benchmark isolation, budget warnings, invocation locking, interruption, and descendant cleanup. A second real CLI invocation was rejected with the active checkpoint location. Concurrent Electron validation retained keyboard focus, pointer capture/release, minimum console layout, restart, and profile cleanup; no ordinary file demonstrated a need for exclusive execution. The RAW-focused follow-up exceeded 60 seconds and emitted the required warning without cutting work short. Production behavior and physical HDR/platform limitations are unchanged.

Evidence remains under `artifacts/verification/`: checkpoint `2026-10-02T06-58-59.780Z-checkpoint-Ccfx1u/`, focused repair `2026-10-02T07-14-51.229Z-check-kDFUO9/`, final fast checks `2026-10-02T14-52-54.130Z-check-ToZW7Y/`, runner acceptance `2026-10-02T06-56-35.761Z-check-bOXwur/`, concurrent service `playwright-1790923772576-b19f6155-bf72-4f11-89b0-6c1b52ede23c/`, concurrent Electron `playwright-1790923878082-8d30cdf0-f55b-401d-ada5-5c298faf07f7/`, and RAW hotspots `playwright-1790923954410-a9296a96-1a75-43dc-9522-5e9d9610bb01/`. First-run failures and diagnostic reruns are preserved. Final cleanup found no invocation lock, recent test profiles, shared HDR preparations, or merge scratch directories; the checkpoint produced no trace archives.

### Earlier local refactor measurements

September 18, 2026, on the development Linux machine (Node 26.7 test runner, bundled Node 24.20 preview runtime):

| Command                                       | Result                                                   | Elapsed |
| --------------------------------------------- | -------------------------------------------------------- | ------- |
| `npm run check`                               | 23 tests plus type, lint, and formatting checks passed   | 3.2 s   |
| `npm run verify -- ui`                        | 40 tests and all static checks passed                    | 49.0 s  |
| `npm run check:full`                          | 104 tests plus isolated UI MCP passed; no skips          | 299.0 s |
| `npm run benchmark:adjustments -- highlights` | Exactly one benchmark passed                             | 8.2 s   |
| `npm run benchmark:preview`                   | All four benchmarks passed with the saved baseline gates | 77.5 s  |

The complete benchmark used `artifacts/verification/highlights/benchmark.json` as its baseline. Uncorrected CPU/GPU medians changed by +1.4%/+7.5%, inside the 15% limits. Exposure, contrast, highlights, shadows, whites, and blacks each measured about 7.1 ms p95. These are local measurements, not cross-platform guarantees. The CLI's dry-run selection was also verified with Node 24.20.

Acceptance checks cover exact spec assignment, scope unions, invalid inputs, dry runs without artifacts, shared builds, nonzero command and test-stage propagation, retained logs, unique artifact directories, occupied-port rejection, profile isolation/removal, and child-process cleanup. Disabling routine traces exposed two existing test timing assumptions: workspace bounds now wait for xterm's asynchronous fit, and photo-switch gestures wait for the control to finish saving and display the draft. Both retained their assertions and passed focused reruns and the complete suite.

Generated evidence remains under `artifacts/verification/`: the successful fast run is `2026-09-18T16-17-22.152Z-check-VJP8FD`, UI run `2026-09-18T16-25-21.971Z-check-RuxluE`, milestone run `2026-09-18T16-17-43.201Z-check-1DE8ND`, named benchmark `2026-09-18T16-23-14.330Z-benchmark-2poipj`, and complete benchmark `2026-09-18T16-23-41.163Z-benchmark-PS2B5y`. Later commands preserved earlier reports, and routine/benchmark runs produced no trace archives.

## Camera repeat-import verification

Select `camera-recognition`, `camera-import`, and `camera-review-ui` for the Fast/Full feature. Device, progressive-review, import, background/foreground import, library, deletion, stack and migration targets remain separate regression selections. Strict legacy-observation tests explicitly choose Full; new dialogs default to Fast.

`camera-import-performance` runs with one worker and an isolated library. Its 1,000-original fixture records bootstrap and restarted repeat-review timings separately, and asserts zero content reads, source thumbnail reads, hashes and staging copies for recognized originals through Fast acceptance. JSON byte counts and timings stay in the invocation directory under `artifacts/verification/`. Hardware-card comparisons must use isolated profiles; these local fixtures do not establish physical exFAT throughput or native Windows/macOS discovery.

## Automated Electron coverage

Electron downloads its runtime on first use if needed. Run `npm run setup:electron` after `npm ci` to complete this download explicitly before an offline test run.

The shared launcher uses [Playwright's Electron API](https://playwright.dev/docs/api/class-electron) to launch the built application, inspect its real renderer and preload bridge, and close its Electron process. Background mode applies its window policy before application startup; initial painting, unthrottled rendering, GPU acceleration and production security settings remain enabled. Native capture stays hidden. See [background testing](background-testing.md) for launch, visibility guards and test-author requirements. Files use the selected worker policy without retries and Electron still needs a graphical session or a provisioned virtual display on Linux; tests within each file remain sequential. No separate browser download is needed. Each test runs with its browser context offline; test user data is isolated from normal launches and removed after cleanup.

The suite checks empty startup, the isolated bridge, source selection, recursive folders, review/deselection, duplicate detection, exact original copies, persistence after restart and source removal, real Sony ZV-1 ARW import, keyboard access, and layout at 1280 × 800 and 1920 × 1080 (including the minimum 1100 × 700 console layout). Background-import tests slow the real copy stream after review and cover immediate dialog closure, byte progress, browsing during copying, renderer reload, cancellation, retained errors, success dismissal, quit choices, reduced motion, and the compact loader at 1100 × 700. The test harness supplies native confirmation responses; the real quit and cleanup paths run. Library tests also cover fixed task totals, bounded error retention after staging disposal, selection navigation after collection shifts, failed writes, changed/missing sources, interrupted staging recovery, orientation, corrupt files, and the real RAW decoder fallback.

Slow-copy instrumentation runs through Playwright’s main-process debugger and is absent from the application API. Photo-action tests cover modifier selection, ranges across loaded and unloaded records, keyboard and context menus, modal focus, deletion through the background task UI, failures, cancellation, and quit handling. Deletion-service tests cover byte preservation, v1 schema migration, and recovery before/after a Trash move. Automated deletion uses an injected move into each test profile’s `test-trash/` directory, never the user’s normal Trash.

Native picker return values are supplied using Playwright's Electron main-process API. The renderer, preload, scanner, preview process, filesystem copies, and database remain real. Native OS picker interaction itself requires a manual check. No test-only filesystem access is exposed by the production preload bridge.

Each invocation creates a unique directory under `artifacts/verification/`. It contains `summary.md`, `result.json`, stage logs, and group `summary.json`, `results/`, and `report/` directories under `functional/` or `benchmarks/`. Failures retain `failure.png` and Electron diagnostics. Tracing is disabled normally and always disabled for benchmarks; `IRODORI_TEST_TRACE=1` records `electron-N.zip` traces for diagnostic failures. Open a report with `npx playwright show-report <run>/functional/<project>/report`. These directories are ignored by Git and scoped to individual invocations. Apply the task-completion cleanup above after recording results.

The real Electron Trash API was also checked separately on the Linux home filesystem with a uniquely named disposable bundle; contents were verified and the fixture restored and cleaned up. The host's `/tmp` uses tmpfs, where that native Trash check failed. The failure leaves the library photo intact; see Electron's [tmpfs Trash issue](https://github.com/electron/electron/issues/28045).

Preview tests cover scrolling on both axes without zoom, Shift-wheel mapping, unchanged Fit scrolling, pointer-centered pinch/Ctrl-scroll without browser zoom, native image sizing, bounded drag and capture cleanup, keyboard controls, context menus and deletion, photo switching, resize behavior, small/portrait images, and the compact toolbar with the console at 1100 × 700. Both previews accumulate complete scroll/pinch bursts into one animation-frame presentation, with matching overlays, unchanged overlay dimensions and no second queued draw. Geometry tests check fit, zoom limits, pointer anchoring, pan bounds, pixel/line/page delta normalization, zero deltas, physical Ctrl-wheel scale (`scale × 1.1^(-normalizedDelta / 120)`) and exact pinch scale (`scale × exp(-deltaY / 100)`, matching [Chromium's native conversion](https://chromium.googlesource.com/chromium/src/+/refs/tags/126.0.6443.1/content/common/input/touchpad_pinch_event_queue.cc)). Shared Electron checks establish Control using keyboard/pointer events, preserve it across loading, retry and same-photo catalog updates, and clear it on key release or blur/visibility changes. Mouse zoom integrates normalized distance without a per-event cap: split high-resolution bursts and coalesced events produce identical scales and preserve pointer anchoring. Recorded 15/30/75-pixel G502 fragments have regression coverage. Zoom-out from maximum zoom restores exact centered Fit, including arbitrary Fit scales below 10%, and subsequent resize retains Fit behavior. A 2% mouse-only snap zone catches a recorded 135-pixel zoom-in followed by a 120-pixel zoom-out; touchpad pinch remains continuous above Fit. Explicit toolbar scales below Fit remain available. The Wayland display refresh pauses while physical Control is held, preventing its hide/show cycle from clearing modifier evidence mid-gesture; native view blur, actual window loss, release and observer cleanup have Node coverage. The [wheel recorder](preview-wheel-debugging.md) provides opt-in physical-input and requested/presented-view logs. Consecutive wheel events still present once per animation frame without a settling delay. Both preview suites verify native mouse locking, relative motion beyond cursor boundaries, hidden cursor state, and release on mouse up, Escape and blur. Mouse release adds a 120 ms cubic ease-out capped at 24 CSS pixels, using applied movement from the last 60 ms and a 0.05 px/ms minimum speed. Node and Electron cases cover bounds, stationary releases, reduced motion, interruptions, duplicate release/unlock cleanup and captured fallback. The `pan-drag` Node target also covers delayed grants after cancellation or disposal, denied locks, touch/pen capture, and cleanup. Test gates delay full-frame requests and invalidate frame metadata to verify neutral loading, disabled controls, ignored gestures, errors, and retry states. Photo-action tests send native Electron Delete and Backspace events for single and multiple selections, editable fields, the console, modifiers, repeated keys and already-handled events; confirmation still starts on Cancel and uses isolated Trash. Physical macOS touchpad delivery and responsiveness require a separate manual check in an isolated profile.

Full-resolution checks decode the real Sony RAW to 5496 × 3672 uncorrected pixels; verified automatic lens corrections produce a 5422 × 3622 crop. Production full previews use linear Rec.2020 HDR preparation and an ACES SDR proof. CPU checks compare the complete proof against the analytic reference and retain original, working-strip and frame hashes, alpha, dimensions and exact matching placeholders. Direct decoder GPU checks separately compare AHD output against LibRaw and exercise synthetic neutral bars, black levels, highlights, stripe boundaries, all flip orientations, and device loss. A simulated GPU failure verifies CPU fallback and a matching placeholder. Raster checks cover orientation, profiles, native dimensions, and alpha. Cache tests cover restart, LRU, stream leases, version cleanup, interrupted writes, cancellation, removal, and shutdown. Electron tests verify neutral first loading, matching blurred placeholders, native canvas dimensions, rapid navigation, imports during loading, and repair of corrupted RGBA frames. GPU tests skip only when no hardware adapter is available; this is reported separately from a hardware pass. [Mac workability](mac-workability.md) records the focused repairs, measured performance failures and remaining platform gaps.

Lens-correction module contracts, schema migration, independent-table coverage, and the extended correction benchmark are documented in [RAW processing](raw-processing.md). Lens UI tests cover default availability, rapid independent changes, cached variants, native zoom, restart persistence, and the minimum console layout. MCP additionally imports the real Sony RAW, changes distortion, reloads the renderer to verify persistence, captures the correction controls, and deletes the photo through isolated Trash.

Run `npm run gpu:check` for a native compute/readback smoke check. Run `npm run benchmark:preview -- --foreground` for four measurements each of CPU/PNG, CPU/RGBA fallback, and GPU/RGBA using the same Sony fixture, bundled Node worker, streamed files, and real Electron canvas presentation. The benchmark requires a hardware GPU, includes integrity checking and two animation frames, aligns presentation starts to a frame boundary, samples eight cached revisits per rendered frame, reports generation/presentation separately, and fails if first display is slower or cached presentation regresses by more than 15%. It is opt-in rather than a timing-sensitive ordinary test. Reports go to the unique benchmark run directory under `artifacts/verification/`; later checks preserve them. Set `IRODORI_PREVIEW_DIAGNOSTICS=1` to log per-frame backend and stage timings; `IRODORI_PREVIEW_BACKEND=cpu` forces fallback. The local Sony fixture benchmark on Radeon RX 7900 XTX measured median first presentation at 3449 ms for CPU/PNG and 749 ms for GPU/RGBA; warm presentation was 12 ms and 8 ms respectively. Four samples include cold GPU initialization once. These are fixture measurements, not a guarantee for other cameras or hardware. The renderer bitmap cache is bounded to 256 MiB and has LRU/lease/identity tests. The tested renderer remains SDR. Windows/macOS hardware and packaging are not covered by the local Linux run.

### Additional camera samples

The GPU eligibility regression covers the **ZV-1A** model name as well as ZV-1. Ten local ZV-1A ARWs were separately compared against LibRaw at full resolution, including portrait orientation and different white balances. All passed the same pixel tolerances as the checked-in ZV-1 fixture. These local photographs are not repository fixtures. On the same Radeon RX 7900 XTX, a ZV-1A sample measured 2586 ms median for CPU/RGBA fallback versus 717 ms for GPU/RGBA, including worker generation, streamed loading, integrity validation, and Electron canvas presentation. Cached GPU presentation measured 14 ms across 32 revisits. These isolated measurements exclude React selection handling and are not a guarantee for every photograph.

To repeat comparisons using local files, set `IRODORI_RAW_TEST_FILES` to a JSON array of absolute paths and run `npx playwright test tests/gpu-preview.spec.ts`. To benchmark one of those files through the bundled worker and Electron presentation, set `IRODORI_RAW_BENCHMARK_FILE` to its absolute path and run `npm run benchmark:preview -- --foreground`. Both commands read source files and write only isolated test output; the benchmark does not touch the existing library. Comparison images and reports appear in that invocation’s `artifacts/verification/` directory.

## Canvas layout

Local macOS acceptance on October 14, 2026 passed [237 cases across the six selected targets](../artifacts/verification/2026-10-14T06-00-26.917Z-check-Due8BC/summary.md), including static checks, the build and cheap Node coverage. The 109.35-second run retains its routine budget warning; no assertions were removed or cut short.

After the resolution-tooltip and accessible display-state fixes, the final [`workspace` and `full-preview-ui` run](../artifacts/verification/2026-10-14T06-11-56.485Z-check-mpqKbH/summary.md) passed 214 cases in 42.68 seconds, including static checks and the build. The cases overlap the six-target run; they do not add to the 237 distinct cases.

[Isolated development inspection](../artifacts/verification/2026-10-14T06-10-34.605Z-canvas-dev-mcp-1vpLb0/summary.md) used actual Playwright MCP protocol calls against `dev:mcp`, verified the temporary profile before importing, and inspected native 1100 × 700, 1440 × 900 and 1920 × 1080 layouts. With Console open, measured viewports were 628 × 338, 914 × 502 and 1346 × 682 pixels respectively. The minimum-size canvas has approximately 49% more area than the prior 600 × 237 layout. Landscape, portrait, small-native Fit, long filenames/metadata, fallback details and full-resolution error/retry states fit without footer overlap. Screenshots were visually reviewed; long metadata and fallback presentation used isolated contract fixtures. Temporary profiles and development processes were removed. This verifies local layout and interaction, without certifying HDR hardware, other platforms, native pickers, a comprehensive checkpoint or benchmarks.

## Continuous scrolling and workspace recovery

The [scrolling design acceptance](scrolling-design.md#local-acceptance--2026-10-14) records five new targets, affected Library/stack/range/group/action/merge/import/device/thumbnail/deletion/workspace/migration/editing-MCP regressions, and isolated native minimum-size inspection. Consolidated focused evidence has 437 distinct passing cases; the final model/UI group passes 240 in 58.14 seconds. Recovery cases cover committed normal and abrupt-exit checkpoints, empty selections, deleted references, independent workspace state, automatic resumption after development Strict Mode cleanup, save failure/retry, and authoritative zoom restoration. Native 1100 × 700, 1280 × 800 and 1440 × 900 inspection includes Console, thumbnail readiness and 125 readable task errors. Profiles and owned processes were removed. No full checkpoint or benchmark was selected.

## Photo menus

The [menu design standard](menu-design.md) defines eligibility, target deduplication, labels, temporary blockers and interaction. Run `npm run verify -- --target photo-menu-model --target photo-menu-context --target photo-menu-ui`, then the affected `photo-actions`, `stack-group-actions`, `stack-group-actions-ui`, `stack-ui`, `stack-range-selection-ui`, `merge-ui`, `all-photos-ui`, `workspace`, and `editor-mcp` targets. Node covers the pure menu model; service covers bulk metadata-only reads and admission; Electron covers presentation, keyboard/pointer use, focus, asynchronous updates and stale targets. Old Delete labels and initial Delete focus are intentionally replaced by Move to Trash and enabled non-destructive focus.

Inspect representative menus in a harness-created isolated `npm run dev` profile at native 1100 × 700 with Console open. Verify profile isolation before interaction, use isolated Trash adapters, review the screenshots and logs, and remove profiles/processes afterwards. Record the local OS; this does not verify Linux native select dropdowns (#10), real OS Trash integration, processing, benchmarks, or a comprehensive checkpoint.

## Test through MCP

For repeatable import testing, run:

```sh
npm run mcp:test
```

This builds and launches an isolated hidden Electron instance with a temporary library and an ephemeral loopback debugging port, then uses actual MCP tools to import fixtures, verify a neutral loading state, wait for full resolution, then zoom and drag the native-resolution canvas, reset Fit, detect duplicates, select multiple photos, confirm deletion into isolated test Trash, open the console, and capture screenshots. The full-resolution zoomed preview is saved as `<run>/mcp/preview-zoom.png`. It closes its processes and removes the temporary library afterwards. It does not modify your normal library. Add `-- --foreground` to `mcp:test` only when explicitly inspecting a visible automated run.

For an isolated development inspection, pass Electron's profile argument through the launcher:

```sh
npm run dev -- -- --user-data-dir=/absolute/temporary/profile
```

The first `--` belongs to npm; the second forwards the profile argument to Electron through electron-vite. Do not rely on `ELECTRON_CLI_ARGS`: the electron-vite CLI replaces that environment variable while parsing arguments.

For intentional manual inspection of the isolated development window:

1. Start the application and keep it running:

   ```sh
   npm run dev -- -- --user-data-dir=/absolute/temporary/profile
   ```

2. In another terminal, verify the actual MCP connection:

   ```sh
   npm run mcp:check
   ```

The check starts the locally installed MCP server over stdio, initializes the protocol, discovers tools, and uses those tools to inspect the app, select a photo (or open the empty-library import dialog), open the console, and capture a screenshot. A successful check establishes that the server can operate the renderer even if the current Codex session has not loaded its tools yet.

`npm run dev` exposes Electron's Chrome DevTools Protocol endpoint at `http://127.0.0.1:9222`; `npm run dev:mcp` is an alias. The local, version-pinned Playwright MCP server connects to that endpoint using the separate `npm run mcp:ui` stdio server. This follows [Playwright MCP's support for Electron over CDP](https://playwright.dev/mcp/configuration/browser-extension). Neither a browser extension nor a separately installed Chrome is needed for this connection.

Production launches do not enable the debug endpoint. Stop the development process when finished. Run one Irodori development instance at a time because the debugging port is fixed.

Both `npm run dev` and `npm run dev:mcp` automatically try the next available renderer development port if port `5173` is occupied. To choose a different starting port, use `IRODORI_DEV_PORT=5180 npm run dev`. Electron uses the selected Vite port; the MCP debugging endpoint remains bound to `127.0.0.1:9222`.

### Register the server in Codex

The repository's [`.codex/config.toml`](../.codex/config.toml) already registers
only `irodori_camera`. Trust the checkout and refresh Codex after the
[per-machine camera setup](camera-control.md#one-time-prerequisites-per-machine).
It starts automatically without Electron. Registration is shared; dependencies,
USB permissions and the native macOS helper remain machine-local.

For optional renderer inspection, use the `irodori_ui` table in
[mcp-config.example.toml](mcp-config.example.toml) in your local Codex configuration.
Preserve existing settings and do not duplicate the shared camera table. The
tracked configuration remains camera-only. The project configuration directory
may require a separately permitted write in managed environments.

The `irodori_ui` server runs `npm run --silent mcp:ui`. All example tables use
`cwd = "."`; launch Codex in this checkout or a subdirectory so npm discovers
the package root. No absolute checkout path is needed. Codex supports project-scoped
MCP configuration for trusted projects. See the
[official Codex MCP documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).

Restart or reload the Codex client's MCP connection after registration. A server added during a conversation may not appear in that conversation's tool catalog until the client reconnects. Use the client's MCP settings or `/mcp` where available to confirm that `irodori_ui` is connected.

Once connected, ask the agent to inspect the Irodori window, select an imported photograph, open the console, and take a screenshot. Use fresh accessibility snapshots to identify controls before interacting with them. The MCP connection can inspect rendered controls, screenshots, and renderer console messages; native operating-system dialogs are outside this renderer connection and need separate verification.

Do not use MCP `browser_resize` or Playwright `page.setViewportSize()` for Electron layout checks. They emulate the web viewport without resizing the native window, which can leave flickering empty areas outside the content. In direct MCP inspection, evaluate `window.resizeTo(1100, 700)` and wait for `innerWidth` and `innerHeight` to settle; verify that the OS frame also changed. Automated tests use Electron's `BrowserWindow.setContentSize(1100, 700)`. If viewport emulation was already enabled, restart the isolated development window before native resizing.

### Troubleshooting

| Symptom                                        | Check                                                                                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| MCP cannot connect to port 9222                | Start `npm run dev`, wait for the window, and confirm no other application owns port 9222.                                                        |
| Server starts but no tools appear in Codex     | Verify project trust, launch inside the intended checkout, inspect `codex mcp get <server-name> --json`, and reload the MCP connection.           |
| `mcp:ui` waits without displaying an interface | This is a stdio server intended for an MCP client. Use `mcp:check` to exercise it from a terminal.                                                |
| Electron cannot open a window                  | Run from a graphical Linux session and check the reported missing display or system library. A browser-only run does not verify Electron startup. |
| First launch cannot download Electron          | Allow the required network access, then run `npm run setup:electron`. Keep the committed dependency versions.                                     |

## Platform and milestone limits

Historical milestone verification includes local Linux runs; later feature evidence records macOS runs explicitly. Background feasibility is currently verified on macOS only; Linux and Windows background behavior remain unverified. Manual native-picker interaction, distribution installers, CI and broader platform certification remain separate checks. Additional adjustments, HDR output, and native terminal execution are not implemented. Exposure, contrast, highlights, shadows, whites, blacks, shared history, and the dedicated editing MCP API are covered below.

The RAW fixture is a Sony ZV-1 12-bit compressed ARW. See [fixture provenance](../tests/fixtures/README.md). The fallback test disables embedded extraction through dependency injection while running the real LibRaw decoder. Native decoding must run with the bundled Node process, because Electron's Linux GLib exports conflict with sharp; see [runtime dependencies](runtime-dependencies.md).

Report automated checks and MCP protocol checks separately from direct Codex tool invocation. A passed MCP script does not establish that a particular Codex conversation has loaded the registered server.

## Development camera MCP server

Development USB camera control has separate Node targets `camera-runtime`,
`camera-control-model`, `camera-control-service`, and `camera-control-mcp`, with
fake providers and no hardware. Use `npm run verify -- --target camera-runtime --target camera-control-model --target camera-control-service --target camera-control-mcp`.
The runtime target checks installation, offline reuse, failed/interrupted updates,
integrity, archive safety, supported platforms, executable resolution and explicit
acceptance selectors. The [camera runtime workflow](../.github/workflows/camera-runtime.yml)
separately builds and relocates actual macOS/Linux distributions, checks private
libraries/modules and SDK discovery without physical Linux hardware.
The MCP target initializes SDK clients, checks all seven tools and read-only
discovery with an unavailable backend, and verifies root/subdirectory startup,
relocated paths with spaces and checkout-local artifacts without hardware.
The relocated test copies only the server, its source and package manifest and
shares installed dependencies; it does not certify fresh dependency installation.
Validate project discovery separately with `codex mcp get irodori_camera --json`
from the trusted checkout and a subdirectory; this parses the shared TOML but
does not establish that the current Codex conversation has reloaded its tools.
The separately invoked `npm run camera:acceptance` command defaults to discovery
only; capture requires `-- --run --serial <exact-USB-serial>`. See
[complete workflow, recipes, acceptance and platform limits](camera-control.md).
Physical Bazzite/Linux acceptance and Windows camera support remain unverified.
It never imports into
the user library and is excluded from unattended verification.

## Dedicated editing MCP server

Start Irodori with `npm start` or `npm run dev`. Run `npm run --silent mcp:editor` as a separate stdio MCP server; this interface does not need CDP and also works with production launches. It uses the installed [MCP SDK stdio transport](https://ts.sdk.modelcontextprotocol.io/server#stdio).

The server offers `irodori_list_photos`, `irodori_get_edits`, `irodori_get_edit_capabilities`, `irodori_update_edits`, `irodori_get_edit_history`, `irodori_undo_edit`, `irodori_redo_edit`, `irodori_get_photo_statistics` and `irodori_get_photo_pixel`, alongside stack, merge, task and display operations. Use photo IDs from the list operation, then read the current revision before committing a patch or navigating history. An exposure patch looks like `{ "exposureEv": 1.25 }`; contrast accepts integers from −100 to +100, for example `{ "contrast": 35 }`. Shadows, Whites, Blacks, and Highlights accept integers from −100 to +100, for example `{ "highlights": -60 }`. A combined `{ "exposureEv": 1.25, "contrast": 35, "highlights": -60, "shadows": 65, "whites": -35, "blacks": 20, "lens": { "distortion": false } }` patch makes one history entry. Lens patches use `{ "lens": { "distortion": false } }`. Revision conflicts require another read. Each update creates one entry in the same history used by the UI.

Mixer and grading accept partial nested patches, such as
`{ "colorMixer": { "ranges": { "blue": { "hue": -30 } } }, "colorGrading": { "tones": { "shadows": { "hue": 234.5, "saturation": 25 } }, "balance": 10 } }`.
Unmentioned ranges, tones and amounts remain unchanged. Read
`irodori_get_edit_capabilities` for algorithm versions, domains, stage order, range
definitions, units and numeric bounds; the typed UI API returns the same contract.
The `creative-color-edits`, `creative-color-history`, `catalog-migration`,
`creative-color-raster` and `creative-color-ui` targets cover settings 10/catalog 20,
history/rollback, small-PNG proof/export and hidden UI/MCP restoration. Tiny synthetic
RAW proof and native fallback have separate `creative-color-raw-proof` and
`creative-color-native-frame` targets. This evidence does not substitute for the
deferred real-source, native visual/input or source-matched performance gates.

Real native-helper tests require an explicit verified executable; omission fails
before computation rather than silently skipping coverage. After building/staging
the helper, select its small creative-color cases with:

```sh
IRODORI_NATIVE_CPU_RENDER_TEST_EXECUTABLE="$PWD/vendor/native-cpu-render/linux-x64/irodori-cpu-render" npm run verify -- --target creative-color-native-frame
```

For a committed HDR pixel, call `irodori_get_photo_pixel` with `{ "photoId": "<id>", "expectedRevision": 4, "x": 100, "y": 100, "domain": "working-hdr" }`. Coordinates are integer native-image positions, independent of zoom/pan; the result reports authoritative decoded/corrected dimensions. Output sampling additionally selects `target: "sdr"` or `"current"`; current requires `targetGeneration` from display state and follows SDR presentation fallback. Linear channels, alpha, relative luminance and stops are returned; stops are `null` at zero/negative luminance. Raster and legacy processing are unsupported. The `hdr-pixel` service target covers independent samples, strip/coordinate boundaries, alpha, corruption/truncation, committed revisions, target conflicts, cancellation and merged masters. Lens UI automation must expand **Lens corrections** before interacting with checkboxes, including after reload/restart; collapsing the section keeps edits and subscriptions mounted.

The application listens on an ephemeral port bound only to `127.0.0.1`. A random authentication token and port are published atomically at `<profile>/editor/connection.json`, with directory mode 0700 and file mode 0600 on Unix, and removed during shutdown. Requests with browser origins, incorrect hosts, missing authentication, or unknown operations are rejected. Only the application opens SQLite. The stdio server reads the connection file again per request, so it reconnects after a normal application restart.

For an isolated profile, launch Electron with `--user-data-dir=/absolute/test/profile` and set `IRODORI_PROFILE=/absolute/test/profile` in the MCP server environment. The default profile follows Electron's Irodori configuration directory. Register a server named `irodori_editor` using command `npm`, arguments `["run", "--silent", "mcp:editor"]`, and this repository as its working directory. Set `IRODORI_PROFILE` when using a nondefault profile. Keep `irodori_ui` registered separately for development renderer inspection.

Run `npm run mcp:editor:test` to exercise the real stdio protocol against an isolated Electron profile, including shared UI Undo/Redo, conflicts, authentication, file permissions, and restart. `npm run verify -- adjustments`, `npm run verify -- mcp`, and `npm run check:full` include the editing protocol tests. Run `npm run benchmark:adjustments -- --foreground <name>` or `npm run benchmark:all -- --foreground` separately from other GPU workloads; `exposure-latency.json`, `contrast-latency.json`, and `highlights-latency.json`, `shadows-latency.json`, `whites-latency.json`, and `blacks-latency.json` report warmed RAW slider presentation, targeting p95 ≤33 ms on the verified Radeon setup. Set `IRODORI_PREVIEW_BASELINE` to a saved pre-change benchmark JSON to enforce the 15% uncorrected regression gate.

Adjustment coverage is shared where behavior is shared: `adjustment-input-decimal.spec.ts` and `adjustment-input-integer.spec.ts` exercise shared input gestures, cancellation, control switching, conflicts, shutdown, and minimum layout; `adjustment-wiring.spec.ts` checks each adjustment's connection to history and the preview. Curve and validation tests stay in `contrast.spec.ts`, `highlights.spec.ts`, `tonal-adjustments.spec.ts`, and `edits.spec.ts`. Curve sweeps report the first failing sample instead of thousands of separate assertions.

`catalog-migration` now checks current schema/settings reopening and explicit unsupported older/unknown formats before writes or recovery cleanup; it preserves catalog rows, originals, staging evidence and journals. Upgrade-only contrast/highlights/tonal/white-balance/HDR suites have been retired. Active atomic history, rollback, conflicts, redo, revisions and shutdown races remain in `edit-history`, with renderer behavior in `adjustment-history-ui`. Shared parameterized engine and renderer tests use small synthetic/raster cases and separate representative Sony RAW cases, preserving CPU/native/WebGL agreement, neutral output, combined edits, alpha, texture reuse, and stale fallback coalescing. Lens corrections, original-byte preservation, cancellation, deletion recovery, and real embedded/decoder-fallback compatibility retain their own tests. Editing MCP still checks combined patches, draft replacement, invalid values, and revision conflicts.

## White balance and analysis verification

Choose explicit white-balance/analysis targets from the registry. Use `npm run verify -- ui adjustments preview mcp` only for a deliberate broader regression; Sony import and embedded-preview-failure targets are `import-raw` and `library-raw`. New coverage includes `white-balance.spec.ts`, `white-balance-raw.spec.ts`, `white-balance-ui.spec.ts`, `statistics.spec.ts`, comparison interaction and statistics scheduling/cancellation in the existing preview service suite.

`irodori_get_photo_statistics` takes `{ "photoId": "<id>", "expectedRevision": 4 }`. Its `rgb` arrays contain exact integer counts, excluding alpha-zero pixels; the UI histogram is sampled. A stale revision returns a conflict. A new foreground preview can interrupt background statistics, in which case request them again after presentation settles. The MCP timeout accommodates full RAW generation. Combined editing patches may include `{ "whiteBalance": { "mode": "custom", "kelvin": 8000, "tint": 25 }, "highlights": -50 }`; `{ "whiteBalance": { "mode": "as-shot" } }` resets both controls in one history entry.

Capture `npm run benchmark:preview -- --foreground` before implementation, then set `IRODORI_PREVIEW_BASELINE` to its `benchmark.json` for the post-change run. The 15% uncorrected-preview gate is unchanged. `npm run benchmark:adjustments -- --foreground temperature` measures warmed white-balance gestures with the histogram and both clipping overlays enabled, retaining the 33 ms p95 target. Keep evidence under ignored `artifacts/verification/` and report the actual hardware and platform limitations.

## JPEG export

The round-trip follow-up adds `hdr-jpeg` (RAW/processing) and `hdr-jpeg-ui` (hidden Electron). It checks relative-white and 4×-white anchors without compensating decoder values, independent JPEG/gain readers, authored HDR without a second ACES transform, SDR preservation on re-export, orientation, malformed-map fallback, existing-record recognition, history and restart. `hdr-content-gpu` covers both RAW rendering and authored-HDR bypass through the production shader. Native macOS reader limitations are recorded in the [compatibility matrix](features/hdr-file-support.md#native-macos-reader-follow-up); detecting a gain map alone is not a reader appearance pass.

Select `export-model`, `export-context`, `export-rendering` and `export-ui` explicitly. `export-jpeg` verifies primary coding and metadata identity; `export-gpu` compares both renditions against independent Float64 CTL and checks complete CPU recovery after a failed tile; `export-native` checks best-quality native encoding, independent reconstruction at qualities 100/90/80, checksum failures and the WASM fallback. `npm run benchmark:export` measures ten fresh-worker and ten subsequent quality-100 original-size RAW exports through durable publication, requiring hardware GPU/native backends and p95 ≤4 seconds in each series. No Electron window is needed for this benchmark. Every file prepares the managed original in fresh workers, without foreground preview-cache input. Node covers preset/options validation, naming/geometry and menu equivalence. Service covers immutable acceptance and Custom persistence, complete 125-photo order, source leases, collision/publication failures, cancellation and interruption recovery. RAW/processing covers linear resizing, orientation/alpha, current edit operators, real Sony sensor preparation, durable master input, codec packaging/heap bounds, primary preservation and ISO reconstruction. Electron uses the shared hidden harness for picker cancellation/reuse, Custom/Last custom and restart, minimum Console layout, complete pending/filtered selections and editing MCP parity.

The independent Float64 oracle has its own ISO packet parser, JPEG-primary/gain-map extraction and sRGB-to-Rec.2020 conversion. It uses sharp as the independent JPEG reader and compares against both the pinned decoder and the reference HDR rendition in relative SDR-white units at partial/full headroom. Original CC0 algebraic vectors cover offsets, differing channels and gamma; chart interiors require relative error within 3% / 5% / 10% at JPEG quality 100 / 90 / 80. The real Sony fixture and a full-size 5496 × 3672 encoder case retain memory evidence. No display-brightness claim follows from a numerical/file pass.

Inspect the chooser and Custom dialog in a harness-created isolated `npm run dev` profile at native 1100 × 700 with Console open and a larger window, verifying the actual profile before any imports. Review screenshots and logs in the ignored artifacts directory and remove owned processes/profiles. Native pickers, OS HDR viewers, Linux/Windows, installers and physical luminance need separate evidence; automated picker adapters exercise application behavior only. Do not run comprehensive checkpoints or presentation benchmarks as an automatic export completion step.

### Local JPEG export acceptance — 2026-10-15

The later HDR round-trip correction has **329 distinct passing focused cases**, with no unresolved test failures or skips. Selected targets include JPEG import/UI, export, authored/RAW GPU rendering, history/migrations, source/cache analysis, background import, workspace and editing MCP. The final export/HDR run passed 264 cases in 85.5 seconds (real Sony export: 56.9 seconds); the background-compatible RAW editor subset passed three cases in 96.5 seconds; the final export-dialog run passed 250 in 27.7 seconds. Evidence is `artifacts/verification/hdr-jpeg-fixed-N5rFoO/summary.md`. A corrected export of the reported photograph was compared across 59,340 sampled channels against the source rendition and independent oracle; originals were verified unchanged. Isolated `dev:mcp`/`irodori_ui` inspection passed at 1100 × 700 and 1440 × 900 with Console open; `artifacts/mcp/hdr-jpeg-1792063841038/` retains evidence. Native macOS decoded the corrected photo as HDR with 2.067× content headroom. Native alternate-gamut appearance, physical luminance, other platforms and the broader HDR roadmap remain open. No comprehensive checkpoint or benchmark was run.

On macOS 25.6 / Apple M4 Pro, Node 24.20.0 and Electron 44.3.0, the selected export and affected menu, selection, editing MCP, task, deletion, import, workspace, migration and processing checks have **415 distinct passing cases**, with no unresolved failures or skips. This includes an explicit foreground photo-actions run for native deletion keys. The final hidden export/Library/import/RAW run passed 286 cases in 152.4 seconds; its real Sony two-process export took 54.7 seconds. The final quality-input cancellation UI run passed 250 cases in 30.8 seconds. Routine-budget warnings retain every assertion. Consolidated evidence is `artifacts/verification/jpeg-export-completion-E8NaL2/summary.md`, with per-run paths and resolved attempts in `completion.json`.

The full 5496 × 3672 encoder fixture used 809,304,064 bytes of WASM heap, below the 2 GiB cap. The independent ISO reader/oracle passes the quality-specific chart tolerances and confirms the supplied SDR primary's decoded pixels. Gain-map code values bypass ICC conversion: the auxiliary profile identifies reconstruction primaries rather than photographic gain-map pixel colors. Camera/copyright, copyright-only and no-metadata outputs preserve their declared allowlists and required ICC data while excluding location and serials.

Isolated `npm run dev:mcp` inspection through the `irodori_ui` stdio capabilities passed at native content sizes 1100 × 700 and 1440 × 900 with Console open. Chooser, Custom scrolling, fixed footer actions and keyboard traversal fit; no renderer errors were recorded. Evidence is under `artifacts/mcp/jpeg-export-1792056625540/`. Owned processes and temporary profiles were removed and port 9222 closed. Native folder-picker interaction, OS HDR viewers, Linux/Windows, installers and physical luminance remain unverified. No comprehensive checkpoint or presentation benchmark was selected; the broader HDR roadmap remains open.

### Export performance — 2026-10-16

On the Apple M4 Pro (12 CPU cores, 24 GiB), the accelerated quality-100 original-size HDR export uses GPU RAW preparation and analytic SDR/HDR rendering, followed by native CPU JPEG/gain-map encoding. The edited Sony fixture exports at 5422 × 3622 with baseline sRGB 4:4:4 primary and full-resolution three-channel gain map. The prior CPU profile spent 62.8 seconds after source preparation. A twenty-file complete library-job rerun measured 3.62–3.78 seconds, with p95 **3.75 seconds** for fresh workers and **3.78 seconds** for subsequent exports. Every sample still decodes the managed original in new processes. An initial invocation after rebuilding reached **4.39 seconds** and failed the unchanged 4-second gate; first-launch compliance is therefore not consistent. These measurements do not promise a cold OS cache or other image sizes.

The twelve selected export, HDR math/content, independent display-reference and real RAW targets passed **297 cases**, with no failures or skips, in **88.8 seconds**, including type checking, lint and formatting. Coverage retains Float64 CTL tolerances, independent ISO/JPEG reconstruction at qualities 100/90/80, exact decoded-primary preservation, GPU/CPU recovery, corrupted-source rejection, native checksums/WASM fallback, cancellation and process-tree cleanup, frozen edits and hidden export UI/MCP parity. GPU allocation was approximately 388 MiB and native encoder peak process RSS approximately 854 MiB. Generated mathematical constants reproduce exactly and retain identical binary32 bytes after source formatting changes.

Functional evidence: `artifacts/verification/2026-10-16T08-13-44.523Z-check-FXkYMy/summary.md`. Passing benchmark rerun: `artifacts/verification/playwright-1792138078498-12d72b69-c86e-46fe-b388-4bc3deec289f/`; the initial first-launch gate failure remains under `artifacts/verification/2026-10-16T08-05-08.468Z-benchmark-RYI6oi/summary.md`. Native encoding is currently macOS arm64 only; other platforms retain WASM. Installer, external HDR reader and physical luminance certification remain open.

The separate foreground preview comparison completed all four sample sets on its traced diagnostic rerun. Uncorrected CPU/GPU medians changed **+4.22% / +0.81%** against the saved baseline, passing both unchanged 15% regression limits. The overall preview suite still failed its existing GPU-versus-legacy-PNG gate: **3.319 seconds versus 2.505 seconds**; the saved baseline also fails that comparison (**3.293 versus 2.347 seconds**). Corrected GPU remained faster than corrected CPU, and cached presentation stayed within its limit. The initial attempt lost its Electron window before producing measurements. Both attempts, the export measurements and the focused checks are consolidated in `artifacts/verification/export-performance-completion-1GcL1P/summary.md`. No comprehensive checkpoint was run.

## Integrated Codex console

See [the console brief](features/agent-console.md) for dedicated sign-in, hook
trust, session/target ownership and preview limits. The production build includes
the editing MCP server and hook entrypoints; neither requires CDP or a global
MCP registration.

```sh
npm run verify -- --target agent-session --target agent-console --target agent-photo-preview --target editor-mcp --target workspace-recovery --target sunflower-fidelity
```

Use the shared hidden launcher by default. Rerun selected deferred native cases
explicitly with foreground mode. PTY transport tests use a deterministic local
CLI stand-in; the configuration test also validates the installed supported
Codex without sign-in or model calls. Console cases cover drag cancellation,
keyboard height adjustment and restoration across workspaces/restart without
changing photo history. The native case covers exact sign-in link/copy controls,
clipboard paste, terminal focus and resizing at 1100 × 700.
It also checks copy on pointer release, unchanged clipboard while dragging,
Ctrl+C selection copy versus no-selection interruption and rejection of stale
terminal selection IDs. The preview target includes a two-RAW browsing regression
at the unchanged 2 GiB GPU budget; `hdr` retains exact admission-boundary checks.
Authenticated live edit/Undo, missing
editing capability and unsupported communication behavior are separate bounded
exercises in an isolated profile after its dedicated sign-in. Never copy the
coding profile's credentials. Keep sign-in output, conversations and preview
images in ignored/private evidence, and close owned test processes afterward.
