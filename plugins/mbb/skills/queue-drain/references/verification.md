# Verification (run by the verifier subagent)

Every ticket is proven on the repo's real surface before the PR opens. There is
no deployed-preview step: previews are often behind auth and redirect to a login
page, so verification runs entirely on the worktree machine. No credentials, no
network access to the deployed app.

The verifier resolves verification with a **ladder**, stopping at the first tier
that applies. It never claims a check that did not run and never invents media.

## The ladder

### Tier 1: repo-declared verification

A project-local verification skill or a documented acceptance command. This is
the highest fidelity and the repo owns it.

- A `verify-*` skill at `.opencode/skills/verify-*/SKILL.md` or
  `.claude/skills/verify-*/SKILL.md` (or under another configured skills path). Read it and run its Launch, Doctor, Drive, and
  Evidence steps for the feature the ticket touches.
- Otherwise a documented verify/acceptance/e2e command in `CONTRIBUTING.md`,
  `README`, `AGENTS.md`, `CLAUDE.md`, `Makefile`, `justfile`, `Taskfile`,
  `package.json` scripts, or a CI workflow.

Follow it verbatim. If the repo's own skill exists, do not substitute a generic
smoke for it.

### Tier 2: surface-appropriate smoke

When the repo declares nothing, use the detected `surface`.

**web / Electron and mobile / Expo / RN.** Delegate to the **ui-evidence**
skill. It owns the web harness (`ui-capture.mjs`), the interaction-script
protocol, and the mobile driver (`agent-device`). Do not re-implement it here.

The verifier runs `ui-evidence` through the capture step only. It does not
attach anything to a PR, because no PR exists yet. It writes artifacts under
`tmp/ui-evidence/<slug>/` in the worktree, then copies them into
`<artifact-dir>/evidence/` and returns those paths.

Captions come from the same run, because the verifier saw the screen. Record
one per artifact in `verify.md`:

| File | Caption |
|---|---|
| `after.png` | After: the scanned code appears at the top of the list. |

One or two sentences that say what the screen shows and which state it is
(`before`, `after`, step 2 of 3). Describe the pixels, not what the media
proves; the body makes the claim. Never write a caption for media that was not
captured.

**cli / TUI.** Build the binary or entrypoint, run it in a PTY with real
arguments, and assert exit code plus stdout/stderr.

**api / service.** Start the service, call the changed endpoints, and assert
status plus response body.

**library.** Run the test suite plus a tiny consumer that imports and calls the
changed API.

### Tier 3: test suite fallback

Run the repo's `test` and `lint`/`typecheck` scripts from the plan. State
exactly what ran and what it does not cover.

## Verdict line

Exactly one line, nothing else:

- `VERIFY PASS <surface> <what-was-driven> evidence=<path> report=<path>`
- `VERIFY FAIL: <first error line or reason> report=<path>`

Examples:

- `VERIFY PASS web /worlds consoleErrors=0 evidence=.pstack/queue-drain/artifacts/acme/web/42-feat-worlds/evidence/after.png report=.../verify.md`
- `VERIFY PASS mobile ios scan-flow evidence=.../evidence/flow.webm report=.../verify.md`
- `VERIFY PASS cli "poke scan --json" exit=0 report=.../verify.md`
- `VERIFY PASS library vitest 42/42 report=.../verify.md`

The verdict is posted to the **issue** as a comment (`verify: PASS ...`) by the
parent. The parent attaches the evidence to the PR with `gh pr create --attach`
or a follow-up `gh pr comment --attach`. Attach only media that was captured.

## When to run it

After the implementer finishes the work in the worktree and before the PR. The parent spawns the verifier with the worktree root; the
verifier picks the route (or flow, or endpoint) relevant to the change from the
diff.

## Failure handling

Any failed assertion (nav error, empty title, empty root, console errors), a
thrown interaction-script error, or a failing tier command exits non-zero. The
verifier returns `VERIFY FAIL: <reason>`. The parent marks the issue
`needs-human`, keeps the worktree as evidence, and opens no PR. There is no
auto-retry on verify failure.
