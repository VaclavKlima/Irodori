# Adjustment input design

Follow the shared [Sunflower design system](design-system.md) for semantic tokens,
typography, dimensions and reusable presentation components. This document owns
the behavior and contracts of its controls.

New inputs should be compact, neutral, and subtle. Use consistent spacing and typography, restrained hover feedback, and an unmistakable keyboard-focus outline. Numeric values use tabular digits and align to the right; units remain quieter than the value. Keep disabled controls visibly unavailable and errors readable without relying only on color.

Photo command menus follow the separate authoritative [menu design standard](menu-design.md): shared model/renderer, explicit targets, hidden structural mismatches, and concise accessible explanations for temporary blockers.

## Desktop shortcuts and text selection

Irodori is a desktop workspace. Interface text is not selectable by default:
navigation, headings, button/menu labels, collection rows, slider labels and
status chrome belong to controls. Selecting photographs is application state,
separate from selecting text. Keep accessible names, focus and keyboard activation.

Text fields, numeric values, search, textareas and editable content retain native
selection, clipboard and text Undo/Redo. Read-only fields still allow selection
and copy. Do not disable a field just to prevent selection. Console's xterm owns
its terminal selection and key handling; its header remains ordinary app chrome.

Useful read-only content is copyable: metadata values, filenames in information
and confirmation views, destination paths, task error details and display
diagnostics. Mark the smallest useful text region with `data-selectable-text`;
give a useful standalone region `tabIndex={0}` and an accessible name when needed.
Error text exposed through `role="alert"` is also selectable. Keep action controls
outside copyable regions where possible. Do not mark whole panels, collection
items, the app root or Console as selectable merely to make one value copyable.

The shared [input policy](../src/renderer/src/input-policy.ts) is installed by the
renderer entrypoint, alongside the global CSS defaults. Ctrl+A / Command+A never
selects the application document. Inside a text editor it keeps native behavior;
inside a focused copyable region it selects only that region. Outside these
owners it has no document-selection action. Native Edit → Select All must obey
the same boundary. Ordinary drag selection stays within one copyable region.
Preserve composition, native controls and the terminal; do not stop propagation
or blanket-cancel key, pointer or context-menu events.

In the status bar, the installed version in About, performance readings, and
individual save-failure details are copyable regions. Performance opens on
hover or focus; hover alone does not move keyboard focus. Escape closes the
disclosure and keeps or returns focus to its button when operated by keyboard.
Outside clicks retain their destination. Dismissing the last edit warning from
the keyboard returns focus to Console because the Details button disappears.

The [Update disclosure](design/update-placement.md) and About share this owner.
Enter or Space opens the focused button. Escape or Close returns focus there;
if the update button disappears while focused, use the status-bar version.
An outside pointer keeps its destination. Dismiss About and Update on the typed
native window blur, not a renderer-only blur. **What’s new** stays open across
app switches, whether shown after an upgrade or reopened from About. Background
checks and automatic notes do not take focus. Tab reaches the scrollable details,
selectable release text, verification command, digest and actions. Only an
explicit keyboard or pointer activation of a browser action opens the verified
destination.

In managed update tests, only routine offers have a separate **Update &
restart** header action. Enter, Space or a pointer click starts that one
attempt. The adjacent **Update details** disclosure is a separate Tab stop
and becomes the progress button, retaining focus on activation. New trusted
input, including Escape or a click outside, postpones restart without taking
the input away from its owner. Native window blur also postpones restart.
**Keep editing** leaves the transfer running; **Cancel download** stops it.
**Update ready** opens the disclosure; it never starts installation. For a
format change show warnings before **Download** and again before **Restart &
update**. **Later** on a ready package closes the panel and keeps the package.
A save retry has no restart authority. Public offers remain manual.

In the [workspace error banner](design-system.md#workspace-errors), Tab reaches
**Details** and **Dismiss**. The expanded diagnostic is a separate Tab stop:
Select All and Copy apply to its text, not the action labels. Explicit dismissal
returns focus to **Actions** in the header.

Use Ctrl on Linux/Windows and Command on macOS for the primary application
modifier. Define each new shortcut's owner, focus exclusions, modifier/repeat
behavior, availability, pending-edit/cancellation behavior and matching menu or
accessible hint. Prefer existing owners and handlers to a second global dispatcher.

| Shortcut / gesture                          | Owner and behavior                                                                                                                                                                |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary+A                                   | Native text editor; focused copyable text selects that region. App chrome has no Select All text action. Console retains terminal behavior.                                       |
| Primary+C/X/V and text Undo/Redo            | Focused text editor. Copyable text supports Copy. Console follows its own clipboard/interrupt contract below.                                                                     |
| Primary+Z; Primary+Shift+Z / Primary+Y      | Active photograph's shared Undo/Redo when focus is outside text entry and Console, subject to existing edit guards.                                                               |
| Delete / Backspace                          | Existing photo-deletion owner with its current platform rules, exclusions, frozen targets and Trash confirmation.                                                                 |
| Arrow, Home/End, Page Up/Down, Space, Enter | Focused collection/control owns navigation, selection or activation; preserve modifiers and range anchors.                                                                        |
| Preview `+` / `=`, `-`, `0`, `1`, arrows    | Focused preview zooms in/out, fits, selects 100%, or pans; Shift pans farther. Forms, menus and active tools retain their guards.                                                 |
| Preview `\`, `Y`, `J`                       | Focused preview toggles Before, split comparison, or clipping (both SDR endpoints; HDR canvas-channel clipping) when available. Active crop/picking tools retain their overrides. |
| Escape                                      | The active transient tool, menu or dialog owns cancellation and focus restoration.                                                                                                |
| Tab / Shift+Tab                             | Normal focus navigation; Console's Shift+Tab returns to its controls.                                                                                                             |

Use the repository [Irodori input skill](../.agents/skills/irodori-input/SKILL.md)
when adding or changing shortcuts or selectable text. Verify `desktop-input-ui`
and affected existing owners. Native clipboard, pointer selection and OS focus
cases require `--foreground`; do not replace them with synthetic passes.

In live **Split** view, grab the line anywhere along its 24px-wide hit area.
Pointer capture belongs to the divider until release, cancellation, lost capture,
or a change that invalidates the view. Moving the line itself never ends the drag
or pans the photo. The focused divider takes Left/Right for 1% steps and Home/End
for the edges. Its position is per-photo preview state, not an edit.

While [version comparison](features/edit-checkpoints.md) owns the preview, its
focused photograph maps `\` to A/B and `Y` to split. Zoom/pan retain their existing
keys; Escape ends comparison and restores live-preview focus when appropriate.
Forms, menus, native pickers and Console keep their input owners. Comparison
blocks photo authoring and Undo/Redo, while confirmed edits remain flushable for
Console request capture, restart and quit. Crop and other unfinished editing
tools retain their stronger flush guards.

Retouch shares the preview brush owner with Masks. When Paint or Erase is active,
arrow keys move the brush and Shift moves it farther. Space starts or finishes a
stroke and Escape cancels the unfinished stroke. The Current edit and Candidate
buttons retain the same zoom and pan and work with normal keyboard activation.

## Dropdowns and native picker stability

Use standard HTML `<select>` elements for ordinary single-choice dropdowns. These
controls in the main application document automatically inherit the shared Linux
Wayland refresh guard in [wayland-display.ts](../src/main/wayland-display.ts).
Future native selects need no per-control timer, refresh guard, IPC or registration.
The pinned Electron workaround checks actual `select:open` / `input:open` state
before refreshing native display information. It waits while a picker is open
and resumes after choice, Escape or outside dismissal. A closed select retaining
focus must allow normal monitor updates.

Preserve the control's DOM identity and open state during ordinary React updates.
Renderer-only blur can come from a native picker or display refresh; it does not
establish application deactivation. A transient editing session that cancels on
window deactivation should use the typed `window.irodori.onWindowBlur` notification,
as crop does, and retain its explicit Apply/Cancel and Escape behavior.

Custom dropdowns, popovers, command menus and controls inside shadow roots or other
documents/windows need their own open/dismissal and focus contracts. The native-picker
guard does not automatically detect their open state. Reuse the applicable shared component
and extend its owner when needed instead of duplicating the refresh workaround.

When changing picker, focus or window-refresh behavior, reuse `wayland-display`
and `professional-dropdown-native --foreground`; add affected crop/application
targets as appropriate. Verify the actual open popup across multiple refresh
periods and explicit choice/Escape/outside dismissal, including resumed refresh.
`selectOption()` alone exercises value changes, not popup lifetime. For a newly
added native select, test its own behavior through the shared path; the existing
guard does not require reimplementation or a full regression run. The
[native picker and crop record](hdr-processing.md#native-picker-and-crop-stability--2026-11-04)
retains the cause, implementation and scoped Linux/development evidence. Revalidate
the pinned workaround when upgrading Electron.

## Preview panning

Hold the mouse's scroll-wheel button and drag to pan a zoomed photograph. The
Editor routes this gesture before crop handles, comparison dividers and tone or
white-balance picking; it changes the view without editing the photograph. Merge
review uses the same pan controller. Fit remains constrained to its fitted view.
Mouse panning retains pointer lock, capture fallback and interruption cleanup.
Verify button ownership with `pan-drag` and native interaction with
`middle-pan --foreground`, using the isolated test launcher.

## Depth Blur focus range

Tab to either grip on the depth bar. Left/Down and Right/Up move that boundary by one point. Home and End take it to its available limits. Shift+Left/Right moves both boundaries at the same width. Drag the upper Far tab, the lower Near tab or the outlined interval between them. The grips and numbers follow the gesture immediately. Releasing the pointer or arrow key updates the depth draft once. Escape cancels a drag or held key. Far and Near also accept numeric entry on Enter or blur.

## Depth Blur brush

With a manual Depth Blur draft open, the Map and Overlay surfaces own primary-button drawing. The depth change follows the pointer with the selected size, feather and strength. Release queues one stroke and keeps its result visible while the next stroke can begin. Pointer cancellation discards the unfinished path. The middle button pans the complete overlay photograph. Tab to the map and use arrow keys to move one native grid pixel, or Shift+arrow to move ten. Space starts or finishes a stroke and activates the selected sampling or focus tool. Escape discards an unfinished keyboard stroke. Ctrl/Command+Z and Redo on the focused preview act on draft strokes. Fields and Console retain their editing shortcuts. Photo-wide history resumes after Apply or Cancel. [Depth Blur](features/depth-blur.md)

## Range-mask sampling

Color/Luminance range sampling owns primary clicks only while its explicit picker
is active. Middle-button pan retains precedence. The same confirmed crop/lens/flip
mapping handles pointer positions and keyboard Sample position fields; old geometry
cannot sample a newer view. Crop, brush/gradient, object selection, white-balance,
curve targeting and region inspection retain mutual tool ownership.

New masks and parts remain local previews until Create/Add/Replace. Escape,
Cancel, native window blur, photo/revision changes and navigation retire unfinished
sampling without publishing history. Cancel restores the previous confirmed mask
selection and originating control focus. Creation locks overlay inspection and
counts as a preview gesture, so confirmed HDR clipping cannot analyze temporary
coverage. Existing range inputs retain the shared numeric commit/cancel contract.
See [range controls and verification](features/mask-ranges.md).

## Numeric slider adjustments

Use `AdjustmentInput` for new numeric slider controls. It presents a label and borderless editable value above a full-width slider, with an optional unit. Number steppers are hidden; clicking or tabbing into the value allows direct entry. Preserve its shared CSS Module styling instead of adding per-adjustment field styling or inline sizes.

Supply the label, current draft value, limits, step, display precision, optional unit, disabled state, temporary busy state, and change/commit/cancel callbacks. Change `resetKey` when confirmed state replaces the gesture, such as a new edit revision. Key the owner by photo ID so text from one photograph cannot carry into another. Other new input types should use the same visual conventions with semantics appropriate to their control type.

Valid changes preview continuously. A drag or repeated slider-key gesture commits once on release; numeric typing commits on Enter or blur. Escape and pointer cancellation restore the starting state. Do not rewrite partial numeric text while the user types. Invalid or out-of-range values never persist; leaving invalid entry restores the confirmed value. Format the number to its configured precision outside active typing. Numeric fields retain normal text-editing shortcuts.

A pending save uses `busy`, rather than native `disabled`: numeric values become read-only and sliders expose `aria-disabled` while keeping their DOM focus. Busy inputs reject typing, stepping, pointer changes and additional commits/cancellation; rejected gestures are not queued for later. Tab navigation and normal text selection/copy remain available. Preserve the focused element when saving completes, without automatically refocusing a control the user has left. Reserve `disabled` for genuine unavailability, such as no supported photo or an unavailable preview.

## Console height divider

The focusable horizontal separator above Console owns its pointer gesture and
announces its current height and bounds. Dragging previews locally; release
commits one workspace preference. Escape, pointer cancellation, lost capture,
window blur, panel closure or a workspace change cancels the unfinished gesture.
Arrow Up/Down changes height by 10 pixels, Shift by 30; Home/End selects the
available bounds. Double-click restores the responsive default.

Reuse `useConsoleResize` and the existing workspace checkpoint owner. Clamp the
height to the available space, keep at least 240 pixels for the photograph area,
and preserve independent scrolling. Resizing must not remount xterm, restart
Codex, alter photograph settings or enter Undo/Redo. Verify `agent-console` and
`workspace-recovery`, with the native Console case explicitly in foreground at
1100 × 700. The [console brief](features/agent-console.md) records acceptance.

## Console text selection

Console copies selected plain text to the system clipboard when the primary
pointer is released, including word/line selection. Do not write intermediate
drag selections or clear the clipboard for an empty selection. Cancel pending
copy on pointer cancellation or window blur. Ctrl+C (Command+C on macOS) copies
a selection; without a selection, Ctrl+C retains its terminal interrupt behavior.
Clipboard access uses the specific typed bridge, validates the current terminal
session and caps selected UTF-8 text at 4 MiB. The foreground `agent-console` case
verifies the actual clipboard and native pointer selection; preserve and restore
its previous clipboard content.

## Ownership and history

Inputs own presentation and input gestures only. Their owner owns validation, drafts, persistence, conflicts, and errors. All photo adjustments use the versioned settings document and main-process edit service, including MCP updates. Adding an adjustment extends that document through an explicit schema migration; it does not create a separate history stack.

Undo/Redo belongs in the photograph toolbar and applies to the active photo's shared history. Do not duplicate history buttons, reset buttons, or permanent save-status rows beside each slider. Entering a neutral value resets that adjustment. Put preparation status beside the preview and save/history failures in the workspace error area.

## Verification

Check keyboard focus, natural negative/decimal typing, Enter/blur commit, Escape cancellation, invalid input, and external confirmed updates. Check mixed adjustment history and persistence when adding a new edit type. Inspect native window sizing at 1100 × 700 with the console open; browser viewport emulation does not resize Electron's OS window.
