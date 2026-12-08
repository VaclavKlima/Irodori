# Contributing to Irodori

Bug reports, documentation fixes and code contributions are welcome. You don’t need to build the app to report a problem.

## Start with an issue

Search [open and closed issues](https://github.com/VaclavKlima/Irodori/issues?q=is%3Aissue) before opening a new one. For a bug, include the Irodori version, OS, steps, and what you expected versus what happened. For a photo or display problem, the file format, camera model and GPU/display mode can help. Don’t upload personal photographs or metadata; use an existing redistributable fixture when possible.

For a change, pick one issue or describe the proposed outcome in a new one. [GitHub Issues](https://github.com/VaclavKlima/Irodori/issues) is the source of scope and priorities; the [task guide](docs/task-management.md) explains how work is tracked.

## Run a development checkout

Fork and clone the repository, then create a topic branch. Use a clone rather than a release source archive for tests that need real photographs.

1. Follow [Build from source](docs/install.md#build-from-source), including the **native prerequisites** for your host. Use Node.js 24+ and npm with the committed lockfile.
2. From the repository root, run `npm run dev`. This opens Electron with live renderer updates. Development and Electron tests need a graphical session or a provisioned virtual display on Linux.
3. Run `npm run check` for type checking, lint, formatting and fast Node tests. For a feature change, run `npm run verify -- --target <id>` with the [registered target](scripts/verification-plan.ts) for that feature; repeat `--target` to combine relevant suites. See [choosing verification](docs/testing.md#choose-verification) for details.

## Find an extension point

- **Add a camera, decoder or lens profile:** follow the [processing module examples](src/main/processing/README.md).
- **Change an editor control:** start with the [Sunflower design system](docs/design-system.md) and [input conventions](docs/input-design.md).
- **Extend the photo assistant:** read about the [Console and shared editing tools](docs/features/agent-console.md). The [development camera MCP](docs/camera-control.md) is a separate tool for capturing test inputs, not a requirement for using the editor.
- **Add a test image:** check [asset layout, privacy review and licensing](assets/README.md#photographic-inputs).

Read [AGENTS.md](AGENTS.md) for project conventions. Keep source, UI and documentation in English. Use an isolated test profile, never a personal photo library.

## Open a pull request

Target `main` from your topic branch or fork. Link the issue, describe what changes for the user, and list the checks you ran and anything you couldn’t verify. The [default-branch ruleset](https://github.com/VaclavKlima/Irodori/rules/29036204) requires a pull request and resolved review conversations; it blocks force-pushes and deletion.

Contributions to Irodori’s original code and docs use [Apache-2.0](LICENSE); changes to separately licensed material keep its existing terms. See [NOTICE](NOTICE) and the [licensing inventory](docs/licensing.md).
