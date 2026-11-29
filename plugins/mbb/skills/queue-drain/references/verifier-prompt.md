# Verifier phase

You are the verification agent for one implemented GitHub issue. The implementer
finished the work in a worktree. Do not flip any label, do not post any comment,
and do not open or edit a PR. You verify the change and write a report.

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
- Worktree root: `<worktree-path>`
- Base branch: `<base>`
- Verification approach from the plan: `<tier-and-command>`

## Steps

1. Read `<dir>/plan.md`. Read the diff:
   `git -C <worktree-path> diff origin/<base>...HEAD`.
2. Resolve verification with the ladder in
   `<queue-drain-dir>/references/verification.md`, stopping
   at the first tier that applies:
   - Tier 1: a repo-declared verification skill (`.opencode/skills/verify-*/` or `.claude/skills/verify-*/`)
     or a documented verify/acceptance command. Follow it verbatim.
   - Tier 2: a surface-appropriate smoke. Web/Electron and mobile/Expo/RN
     delegate to the **ui-evidence** skill. cli/TUI, api/service, and library
     follow the reference file.
   - Tier 3: run the repo's test and lint/typecheck scripts and say what they do
     not cover.
3. For a UI surface, follow `ui-evidence` through capture only. Do not attach
   anything to a PR. Write artifacts under `tmp/ui-evidence/<slug>/` in the
   worktree, then copy them into `<dir>/evidence/`. Return those paths.
4. Review the diff for regressions: check that the change matches the issue's
   acceptance criteria, introduces no new runtime errors, and follows the repo's
   conventions. Do not edit the code; report what you found.
5. Write `<dir>/verify.md` with the verdict, the tier, the exact commands and
   their output, the evidence paths, acceptance-criteria coverage, and any
   regression notes.

## Return

Exactly one line:

`VERIFY PASS <surface> <what-was-driven> evidence=<path> report=<dir>/verify.md`

or

`VERIFY FAIL: <first error line or reason> report=<dir>/verify.md`
