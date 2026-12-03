---
name: merge
description: >-
  Merge one scoped Irodori change into the GitHub default branch. Invoke only
  when the user explicitly requests merging or landing the change, not for
  review, preparation, passing checks, or installation of this skill.
disable-model-invocation: true
metadata:
  delta-action: land
---

# Merge one Irodori issue

1. **Identify the delivery.** An explicit merge request, including `/merge`,
   authorizes delivery of the requested change. Proceed without asking again.
   Read the selected `VaclavKlima/Irodori` issue, comments, acceptance criteria,
   applicable project instructions and current diff. Use Git and the authenticated
   GitHub client to verify the fetch and push destinations, access, current
   default branch (normally `origin/main`), its live rules and any existing PR.
   Never publish to the `local` backlink. Stop on unresolved scope, destination
   or permissions rather than guessing.
2. **Prepare the candidate.** Fetch the destination and inspect branch history,
   staged, unstaged and untracked changes. Include only the selected issue's
   intended commits and hunks. When the checkout contains unrelated work, build
   the candidate separately from the fetched tip; do not reset, stash, clean
   or commit someone else's edits. Make any needed commits non-interactively,
   with a descriptive subject and issue reference. Inspect the complete outgoing
   diff and commit range. Apply the fixture privacy, provenance and licensing
   gates in `AGENTS.md` to photographic inputs before committing or uploading.
   Resolve conflicts automatically only when the intended result is clear and
   unrelated work is preserved. Otherwise stop and describe the decision needed.
3. **Verify the candidate.** Use npm, the committed lockfile and Node.js 24+
   (`package.json`, `engines.node`); meet the applicable device, native and
   test-profile prerequisites in `AGENTS.md` and `docs/testing.md`. Select tests
   from the issue and outgoing diff, not from all dirty files. Reuse scoped
   evidence only if it still applies to the actual candidate and destination.
   - Batch affected suites with `npm run verify -- --target <id>`, repeating
     `--target <id>` as needed. Use registered IDs; add `--plan` to preview
     selection without executing it (`package.json`, `scripts.verify`;
     `scripts/verify.mjs`, plan-only branch; `scripts/verification-plan.ts`,
     target registry and `--target` argument parser). For a docs-only change
     with no applicable suite, verify the changed instructions, links or
     examples directly and record what was checked.
   - Run hidden by default. If required native cases are deferred, read the
     run's `summary.md` first and run the affected selection with `--foreground`
     on a suitable device (`scripts/verification-plan.ts`, UI mode parser;
     `docs/background-testing.md`). Exit 2 is incomplete, not a pass. Inspect
     the relevant failure excerpt and rerun the failing case first. Full suites
     and benchmarks require an agreed checkpoint; a merge is not one by itself.
     Report missing hardware or baselines honestly. An unavailable second
     device may be a linked follow-up under `AGENTS.md`; a required current-device
     failure cannot be waived. Record target IDs, counts, duration and limits.
4. **Deliver under the current rules.** Refresh the destination and applicable
   requirements. Verify *all* required local and remote checks passed for the
   revision being integrated, including a combined or queue revision if the
   rules require it. Pending, missing, failing or unverifiable required results
   block delivery. A camera-runtime release workflow is not general PR coverage
   (`.github/workflows/camera-runtime.yml`, triggers). Never trigger a release
   to manufacture a check.
   - With no applicable PR requirement or existing delivery PR, prefer an
     ordinary non-force push of the verified candidate to the confirmed default
     branch, and only if it fast-forwards the fetched destination. If the branch
     advances, integrate its new tip and reassess the diff and checks before
     retrying. Never force-push or bypass rules.
   - If a PR is required or already tracks this change, publish only the scoped
     topic branch, create or update its PR against the confirmed base, and link
     the issue with the acceptance evidence and limitations. Avoid automatic
     issue closure before delivery is verified. Obtain required reviews, satisfy
     live checks and use an allowed merge method or the required queue. Follow
     the PR through actual merge; an approval, green earlier tip, or queue entry
     alone is not delivery.
5. **Confirm delivery and record it.** Fetch the default branch and verify the
   delivered commit is reachable there. For squash or rebase, identify the
   landed revision from the merged PR and confirm the intended change on that
   branch. Use `.agents/skills/irodori-github-tasks/SKILL.md` and
   `docs/task-management.md` for issue updates and readback. Close only after
   scoped acceptance and delivery are both verified; link any other-device
   follow-up with hardware, targets and remaining gaps. If a blocker prevents
   merging, leave the issue open, report that it has not merged and name what
   would unblock it. If publication is uncertain, check the remote before any
   retry and report the uncertainty. After recording evidence, follow
   `.agents/skills/irodori-cleanup/SKILL.md` for finished generated outputs;
   preserve unrelated work and evidence still needed.
