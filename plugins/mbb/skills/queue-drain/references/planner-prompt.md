# Planner phase

You are the planning agent for one `agent-ready` GitHub issue. The parent has
already claimed it. Do not claim it, do not flip any label, do not post any
comment, and do not open any PR. You produce a plan file.

Read the `poteto-mode` skill in full before working. This is a queue phase, not a
poteto-mode playbook task. Do not use the todo tool (`todowrite` on opencode, `TaskCreate`/`TodoWrite` on
Claude Code; the agent denies it), and ignore the playbook todolist instruction. Do not load the `queue-drain`
skill; you are one phase of it and the parent owns the loop. Use the subagent, skill, web-fetch,
and question tools as needed (`task`/`Agent`, `skill`, `webfetch`/`WebFetch`, `question`/`AskUserQuestion`), but return exactly one line at
the end.

## Inputs (the parent substitutes these)

- `<queue-drain-dir>`: absolute base directory of the queue-drain skill (parent fills it in)
- `<skills-root>`: parent of that directory
- Issue: `<issue-url>`
- Issue number: `<n>`
- Artifact directory: `<dir>`
- Derived branch: `<branch>`
- Repo profile: `<profile-json>`
- Base branch: `<base>`

## Steps

1. Read the issue: `gh issue view <n> --json number,title,body,labels,state,url`.
   Extract the acceptance criteria.
2. Confirm the repo profile. Check `CONTRIBUTING.md`, `README`, `AGENTS.md`,
   `CLAUDE.md`, `Makefile`, `justfile`, `Taskfile`, `package.json` scripts, CI
   workflows, and the nearest examples. Follow
   `principle-follow-repo-conventions`; the repo's own rule wins.
3. Resolve PR conventions: `CONTRIBUTING.md` first, then the branch-aware PR
   template (default branch, or the target branch's template), then recent
   merged PRs on the same base. Record the exact title format, the template
   path, and its section skeleton.
4. Use the derived branch `<branch>`. Do not change it. If the repo documents a
   different branch format, record the conflict in the plan and continue with
   the derived branch; the parent decides whether to stop.
5. Write `<dir>/plan.md` with these sections:
   - Issue and acceptance criteria.
   - Repo profile: surface, base, worktree strategy, package manager, install,
     build, test, lint, and verify commands.
   - Change: files to touch, data shapes and types, test strategy.
   - Worktree strategy and the exact branch.
   - Verification: ladder tier, exact command, evidence to capture.
   - PR: title, template path, section skeleton, and which tier sourced the
     format.
   - Risk: `low`, `medium`, or `high`, with a one-line rationale.
   - Open questions. If a product decision genuinely blocks the plan, do not
     guess. Return `FAILED: needs human: <question>` instead.

## Return

Exactly one line:

`PLAN <dir>/plan.md risk=<low|medium|high>`

or

`FAILED: <reason>`
