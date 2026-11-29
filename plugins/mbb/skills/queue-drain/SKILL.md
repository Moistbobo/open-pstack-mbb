---
name: queue-drain
description: "Drain a repo's `agent-ready` GitHub issues: plan → implement → verify → PR. One ticket at a time. The `in-progress` label is the claim; there is no local lock. Use for `/queue-drain`, `start the ticket queue`, `drain the queue`, `check queue status`, or `stop the ticket queue`."
---

# queue-drain

Drains a GitHub repo's `agent-ready` issues one at a time. The main session
schedules. Each phase is a `poteto-agent` subagent with a fresh context. The files
under `.pstack/queue-drain/` are the handoff; the parent holds paths, branch
names, verdicts, and URLs, not payloads.

The loop is: poll, claim, plan, implement, verify, review, PR, next. It keeps
going until the queue is empty, `--once` is set, `stopping` is set, or the error
budget fires.

## Ownership and the claim

- **The GitHub label is the mutex.** `in-progress` means one worker owns the
  issue. There is no local lock file. Before claiming, the script re-reads the
  issue and refuses if any of `in-progress`, `pr-open`, `needs-human`, or
  `do-not-pickup` is present.
- The parent (the queue session) owns every GitHub mutation: claims, label
  flips, comments, and PR creation. The subagents plan, build, verify, and write
  the PR body; they never flip labels, comment, or open a PR.
- A stale claim is recovered by `queue.mjs sweep` after the TTL.

Throughout this file, `queue.mjs` means:

```bash
node "$QD/scripts/queue.mjs"
```

`$QD` is this skill's base directory (printed when the skill loads); `$UE` is
`<skills-root>/ui-evidence`. Shell state does not persist between calls, so
substitute the literal paths. `<skills-root>` is the parent of `$QD`: the mbb
plugin's `skills/` directory, which also holds `ui-evidence`. pstack's own
skills (`poteto-mode`, `unslop`, `babysit`) live in the pstack plugin; load
them by name (`pstack:<skill>`) instead of by path.

## Invocation

```
/queue-drain                  # live run: loop until the queue drains
/queue-drain --dry-run        # list what would be claimed; no mutations
/queue-drain --once           # one ticket, then exit
/queue-drain --ticket <n>     # claim one specific issue, then exit
/queue-drain-status           # cap, in-flight, ready queue
/queue-drain-stop             # finish the in-flight ticket, then exit
```

`/queue-tickets-v2` remains as an alias and loads this skill.

## Repo profile

Before the first tick, detect a small profile and pass it to the planner:

```bash
gh repo view --json nameWithOwner,defaultBranchRef \
  --jq '{repo: .nameWithOwner, base: .defaultBranchRef.name}'
```

- **Surface.** `web | mobile | cli | api | library | other`.
- **Worktree.** `rn-worktree` for Expo/RN, else `git-worktree`.
- **Commands.** Install, build, test, lint, and verify, from `CONTRIBUTING.md`,
  `README`, `AGENTS.md`, `CLAUDE.md`, `Makefile`, `justfile`, `Taskfile`,
  `package.json` scripts, and CI workflows.
- **Verification tier.** A project-local `verify-*` skill, a documented
  verify/acceptance command, a surface smoke, or the test suite.
- **PR template.** The branch-aware template path.

The repo's own statement wins over any guess. When nothing states a rule, follow
`principle-follow-repo-conventions`, then fall back to Conventional Commits for
the commit and PR title. The planner confirms the profile and records it in
`plan.md`; the implementer and verifier inherit it.

## Artifact layout

`queue.mjs claim` derives the branch and creates the folder. Do not build these
paths by hand; use the `dir` in the claim result or `queue.mjs paths <n>`.

```
.pstack/queue-drain/
  state.json
  artifacts/<owner>/<repo>/<issue>-<verb>-<slug>/
    meta.json
    plan.md
    implement.md
    verify.md
    pr.md
    evidence/
```

- Branch: `<verb>/<issue>/<slug>` (for example `feat/42/add-dark-mode`).
- Folder: `<issue>-<verb>-<slug>`.
- The folder is keyed by issue, so a branch change never moves it.
- `meta.json` is written by the script. The phase files are written by the
  phase that owns them.
- The artifact tree is local and ignored by git.

## The loop

Repeat until a terminal condition fires.

1. **Poll.** `queue.mjs next` returns the lowest ready issue as
   `{number,title,url}`, or `null`. If it is `null` and nothing is in flight,
   the queue is drained. If it is `null` but something is in flight, wait and
   poll again.
2. **Claim.** `queue.mjs claim <n>` returns
   `{number,title,url,branch,dir,relativeDir}`. The claim is the mutex. If it
   exits non-zero, another worker owns the issue or a human just touched it;
   take the next candidate.
3. **Plan.** Spawn a `poteto-agent` with
   `references/planner-prompt.md` and the issue URL, issue number, `dir`,
   `branch`, profile JSON, and base branch. Expect
   `PLAN <path> risk=<low|medium|high>`. Verify the plan file exists and is
   non-empty before continuing.
4. **Implement.** Spawn a `poteto-agent` with
   `references/implementer-prompt.md` and the issue URL, `dir`, plan path,
   branch, base branch, and worktree strategy. Expect
   `DONE <worktree> <branch>`. Verify `<dir>/implement.md` exists.
5. **Verify.** Spawn a `poteto-agent` with `references/verifier-prompt.md` and the
   issue URL, `dir`, plan path, worktree, base branch, and the plan's
   verification approach. Expect `VERIFY PASS ... report=<path>` or
   `VERIFY FAIL: <reason> report=<path>`.
6. **PR body.** On `VERIFY PASS`, spawn a `poteto-agent` with
   `references/pr-finisher-prompt.md` and the issue URL, `dir`, plan, verify
   report, worktree, and base branch. Expect `PRBODY <path> <title>`. On
   `VERIFY FAIL`, run
   `queue.mjs transition <n> needs-human --comment "verify: FAIL: <reason>"`,
   then `queue.mjs clear <n>`, and take the next ticket. Do not retry a verify
   failure.
7. **Open the PR.** Run `gh pr create` with the title, body file, base, head,
   and one `--attach` per evidence file. Capture the PR URL. If it was not
   printed, run `gh pr list --head <branch> --json url --jq '.[0].url'`. Then:
   ```bash
   queue.mjs inflight <n> --url <pr-url>
   queue.mjs transition <n> pr-open --comment "pr-open: <pr-url>"
   queue.mjs clear <n>
   ```
8. **Next tick.** Sleep about 60 seconds, then poll again. `--once` and
   `--ticket <n>` exit after the ticket. With `--ticket <n>`, skip the poll and
   claim `<n>` directly; if the claim refuses, report and exit. `--dry-run`
   never claims or spawns.

After each spawn, record it:
`queue.mjs inflight <n> --session <task-id> --url <issue-url>`. After the
implementer, add `--worktree <path> --branch <branch>`. After the verifier, add
`--verdict "VERIFY PASS ..."`.

### Models

Read pstack's model sheet, `pstack-models.md` in the harness config home
(pstack's `poteto-mode/references/codex-tools.md#harness-config-homes`). When it
has `queue-planner`, `queue-implementer`, or `queue-verifier` lines, dispatch
that phase per pstack's `poteto-mode/references/provider-dispatch.md`. A phase
with no line inherits the parent model natively. An unavailable model is a named
dropout, as provider-dispatch says; do not substitute another slug. The PR
finisher uses the planner's model.

### `--dry-run`

Run `queue.mjs ready`, then `queue.mjs claim <first> --dry-run`. Print the
derived branch, folder, and the label flip that would happen. Do not create the
folder, write state, flip labels, or spawn a subagent.

## Handoffs

| Phase | Parent sends | Subagent returns |
|---|---|---|
| Planner | issue URL, `dir`, branch, profile, base | `PLAN <dir>/plan.md risk=<low\|medium\|high>` |
| Implementer | issue URL, `dir`, plan path, branch, base, strategy | `DONE <worktree> <branch>` |
| Verifier | issue URL, `dir`, plan path, worktree, base, verify approach | `VERIFY PASS ... report=<path>` or `VERIFY FAIL: <reason> report=<path>` |
| PR finisher | issue URL, `dir`, plan, verify, worktree, base | `PRBODY <dir>/pr.md <title>` |

Every phase writes its own file. The parent checks that the file exists and is
non-empty before it spawns the next phase.

## PR

- `/no-comments` is deliberately skipped in v1. The phase subagents cannot spawn
  `comment-sicko`. The implementer avoids narrating comments and the verifier
  checks the diff; `references/pr-body.md` records the deviation.
- The PR finisher writes `<dir>/pr.md` and returns the title. The parent opens
  the PR.
- `gh pr create --title "<title>" --body-file "<dir>/pr.md" --base "<base>"
  --head "<branch>"`, plus `--attach <path>` for each file under
  `<dir>/evidence/`. Run
  `node "$UE/scripts/downscale.mjs" --in-place <dir>/evidence/*.png`
  first: GitHub does not resize, and phone screenshots are 1280 px wide and
  render about 2000 px tall. `--in-place` keeps the body paths valid, since
  `--attach` rewrites paths by exact match.
- Every attached image or video keeps its caption on the next body line, from
  the caption table in `<dir>/verify.md`. One or two sentences, italicized.
  Alt text passed as `#alt` is not a caption: GitHub never renders it.
- When the repo template has no evidence section, post the media with
  `gh pr comment --attach` after the PR exists. The comment carries the captions
  too.
- After creation, record the URL with `inflight`, flip the label with
  `transition pr-open`, and `clear` the in-flight entry. Do this in that order,
  so a failed label flip can be retried without losing the PR URL.
- If `gh pr create` fails, mark `needs-human` and keep the worktree. Do not
  auto-retry into a duplicate PR.

## Failure handling

| Event | Action |
|---|---|
| `claim` refuses | Another worker owns it, or a human just commented. Take the next candidate. |
| `gh` 429 | The script retries with exponential backoff. If it still fails, stop and surface it. |
| Planner or implementer `FAILED` | `queue.mjs fail <n> --reason "<reason>" --max 2`. Under the max, it requeues; at the max, `needs-human`. |
| Verify FAIL | `needs-human`; keep the worktree; no retry. |
| Three consecutive subagent failures | The `fail` result has `abort: true`. Stop the loop and report. |
| Parent crash | `queue.mjs sweep` requeues the stale claim after the TTL. |
| `gh pr create` fails | `needs-human`; keep the worktree and `pr.md`. |

## Pause, status, and stop

If `pauseOnHerdr` is true and `HERDR_SOCKET_PATH` is set, query the pane state
per `references/herdr.md`. Skip dispatch when it reports `working` or `blocked`;
let in-flight work continue.

- `queue.mjs status --with-queue` prints profile, in-flight, attempts, stopping,
  and the ready count and lowest ID.
- `queue.mjs stop` sets `stopping: true`. The loop finishes the current ticket
  and exits.
- `queue.mjs resume` clears the flag.

## Reply format

End with a tight summary:

- **Mode.** `live`, `dry-run`, `once`, or `ticket <n>`.
- **Repo.** `owner/repo`. **Surface.** detected surface.
- **Claimed this tick.** issue numbers, or `-`.
- **In-flight.** count.
- **Ready queue.** count, lowest ID.
- **Loop state.** `drained`, `paused`, `stopped`, `error budget hit`, or
  `continuing`.
- **Errors.** one line per error, or `none`.
