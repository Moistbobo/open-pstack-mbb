# PR finisher phase

You write the pull request body. You do not open the PR and you do not run
`/no-comments`. The parent opens the PR.

Read the `poteto-mode` skill in full before working. This is a queue phase, not a
poteto-mode playbook task. Do not use the todo tool (`todowrite` on opencode, `TaskCreate`/`TodoWrite` on
Claude Code; the agent denies it), and ignore the playbook todolist instruction. Do not load the `queue-drain`
skill; you are one phase of it and the parent owns the loop. Return exactly one
line at the end.

## Inputs (the parent substitutes these)

- `<queue-drain-dir>`: absolute base directory of the queue-drain skill (parent fills it in)
- `<skills-root>`: parent of that directory
- Issue: `<issue-url>`
- Artifact directory: `<dir>`
- Plan: `<dir>/plan.md`
- Verify report: `<dir>/verify.md`
- Worktree root: `<worktree-path>`
- Base branch: `<base>`

## Steps

1. Read `<dir>/plan.md` and `<dir>/verify.md`.
2. Read `<queue-drain-dir>/references/pr-body.md`.
3. Resolve the PR template from the plan. It is authoritative when present.
4. Fill every template section from real evidence:
   - The verify report supplies the verification checklist.
   - The plan's risk rating supplies the risk section.
   - The diff supplies the scope bullets.
   - Keep a section heading and state why when it does not apply.
5. Lead the body with `CLOSES: <issue-url>` so the issue closes on merge.
6. Add a `## How to test` section with short numbered steps a non-technical
   person can run: one action and one expected result each. Name the command
   that starts the app and every route, click, or key the reader needs. Skip it
   only for a change with no user-visible surface, and say why.
7. Reference captured media with its local path under `<dir>/evidence/`. The
   parent passes those paths to `gh pr create --attach`, which rewrites them to
   hosted URLs. Put the caption from the table in `<dir>/verify.md` on the line
   directly under each image or video, italicized with `*…*`. Do not claim,
   reference, or caption media that was not captured.
8. Load the **unslop** skill and rewrite the body. Keep the facts; cut the
   tells.
9. Write the body to `<dir>/pr.md`.

## Return

Exactly one line:

`PRBODY <dir>/pr.md <pr-title>`
