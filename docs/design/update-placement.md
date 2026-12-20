# Optional updates — header design handoff

[Design issue #220](https://github.com/VaclavKlima/Irodori/issues/220) · [Update workflow #219](https://github.com/VaclavKlima/Irodori/issues/219)

**Selected on December 14, 2026: A — Header.** In Editor and Library, place
the outlined **Update** button immediately before Settings in the 48px header.
Show the button without opening a panel or taking focus. **Update ready**
opens the panel; it never grants permission to install.

**Private prototype, December 19 — [#235](https://github.com/VaclavKlima/Irodori/issues/235).**
For a routine managed release, the primary header button is **Update & restart**.
One activation starts the transfer and requests a restart after verification
and confirmed saves. The adjacent **Update details** chevron opens the
original panel without starting anything. Use it for highlights, size,
**Download** without restarting, **Later** or **Skip version**. Any intervening
format change keeps the original review and separate restart flow below.
Public offers still have **View instructions** only. The comparison HTML
shows the original design, not this private extension.

The header keeps save warnings and background tasks separate from updates.
In Editor, the panel opens over the inspector, clear of the photograph and
Console. In Library, it temporarily covers part of the grid. **B — Status bar**
remains a comparison only, not a preference or a second update button. Keep
the version button there for **About Irodori**, manual checks and release notes.

Open [the comparison](update-placement.html) from a Git checkout. Choose A or B
without changing the scenario, workspace or window size. Start with **First
notice**, then compare **Shared folders**, **Export running**, **Save
unconfirmed** and **Manual install**. At reduced scale the second, reading-size
panel is for review only. The comparison controls, measurements, simulated
progress and **Finish export** are not application UI.

## Interaction handoff

These are the review-first controls. On the one-click path, **Cancel download**
stops the transfer. **Keep editing**, dismissing the panel or returning to
other work cancels the planned restart but keeps a successful download. The
progress panel says whether Irodori will restart. After an interruption,
only a fresh **Restart & update** can use a ready package.

| Situation               | What the photographer sees and controls                                                                                                                                                                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Background check        | No dialog or focus change. No button while checking, offline or current. Offer only a newer compatible stable build. Checking does not download the app.                                                                                  |
| Update available        | **Update** opens the version, release highlights, size and applicable warnings. Closing leaves the button. **Later** hides it until the next eligible check. **Skip version** suppresses just that release.                               |
| About                   | The installed version opens **About Irodori**. **Check for updates** works with automatic checks off and can bring back a skipped release. A manual failure should explain why the check failed.                                          |
| Shared edits            | Warn before consent and again before restart if the upgrade crosses a format change. For example, 0.3.8 → 0.3.10 crosses 0.3.9; 0.3.9 → 0.3.10 does not. Older apps cannot read upgraded edits. Back up the entire shared folder or wait. |
| Manual install          | **View instructions**, not an in-app restart. Link to the exact qualified package and verification steps. Do not claim ownership of a portable installation or its downloads.                                                             |
| Download                | Only **Download** starts a transfer. Closing the panel keeps it running. **Cancel download** removes the partial file. Low space or a verification failure keeps the current app intact. **Try again** returns to the offer.              |
| Verified                | **Update ready** opens the panel, not the installer. **Discard download** removes the pending package. **Later** keeps it ready. Only **Restart & update** authorizes replacement; ordinary quit is not consent.                          |
| Busy or unsaved         | No restart while work is active or saving is unconfirmed. Keep working or **Retry saving**. Neither an export finishing nor a successful retry triggers a restart. Require a fresh explicit action.                                       |
| First successful launch | Show dismissible **What’s new** once, including applicable intervening releases. Reopen offline from About. Never show upgrade success on a fresh install or a failed launch.                                                             |

Use the [shared disclosure behavior](../../src/renderer/src/components/StatusDisclosures.tsx)
and [desktop input contract](../input-design.md#desktop-shortcuts-and-text-selection).
Enter or Space opens the focused control. Escape returns focus to the opener,
or the version button if the opener disappeared. An outside click dismisses
the panel and keeps its destination. Dismissal itself never changes photo
selection. Background progress must not take focus from an input or Console.
Use reported native control bounds, not the study’s example insets.

## Review evidence and limits

In the desktop browser on Apple Silicon, macOS 27.2.1, the study retained the
[Sunflower](../design-system.md#editor-geometry) 48px header and 27px status
bar across both placements, both workspaces, both sizes, Console open/closed,
left/right control reservations and 11 scenarios (352 combinations). No
header or status overflow, overlap with reserved buttons or panel intersection
with the Editor stage was observed.

| Content size | Editor stage with Console | Editor Console width | Library Console width |
| ------------ | ------------------------- | -------------------- | --------------------- |
| 1100 × 700   | 500 × 429                 | 852                  | 1100                  |
| 1440 × 1000  | 808 × 689                 | 1186                 | 1440                  |

At 1100 × 700 with 113px reserved on the right, the gap between the workspace
tabs and commands measured 224px with **Update**, 194px with **Update ready**
and 305px with placement B. These are illustrative layout measurements, not
native drag tests. The alternative reserves 80px on the left.

The study reuses the renderer styles, [Lato](../../assets/app/fonts/lato/OFL.txt),
[Little Jizō](../../assets/app/icons/README.md) and five [licensed study photographs](../../tests/fixtures/photos/CREDITS.md).
The [release examples](../../CHANGELOG.md) illustrate a future updater, not a
feature of those builds. No network checks, persistence, installation, cleanup
or migration run here. Verify native controls and keyboard focus with the
[application UI](https://github.com/VaclavKlima/Irodori/issues/222), and active-work
guards and packaged behavior with the [Linux](https://github.com/VaclavKlima/Irodori/issues/223)
and [macOS](https://github.com/VaclavKlima/Irodori/issues/224) installers.
