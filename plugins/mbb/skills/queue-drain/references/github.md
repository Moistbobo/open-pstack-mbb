# GitHub CLI recipes for queue-drain

The queue's GitHub mechanics live in `scripts/queue.mjs`. Use the script. These
are the underlying commands for debugging or for porting the protocol by hand.

All commands assume `gh` is authenticated and run from the repo root.
In `queue.mjs` commands, `$QD` is the queue-drain skill's base directory.

## Detect repo

```bash
gh repo view --json nameWithOwner --jq .nameWithOwner
```

## List ready candidates (lowest ticket ID first)

```bash
node "$QD/scripts/queue.mjs" ready
node "$QD/scripts/queue.mjs" next
```

The raw call:

```bash
gh issue list \
  --label agent-ready \
  --state open \
  --json number,title,url,updatedAt,labels,comments \
  --limit 100
```

The script filters these per the ready rules, then sorts by issue `number`
ascending. `next` returns only the lowest candidate.

## Claim

The GitHub label is the mutex. There is no local lock.

```bash
node "$QD/scripts/queue.mjs" claim <n>
```

The script:

1. Reads the issue with `gh issue view`, including labels and comments.
2. Refuses if the issue is closed, is not `agent-ready`, already has
   `in-progress`, `pr-open`, `needs-human`, or `do-not-pickup`, or has a human
   comment in the last 30 minutes.
3. Derives the branch and artifact folder.
4. Creates the artifact folder and `meta.json`.
5. Runs `gh issue edit <n> --add-label in-progress` while removing the other
   state labels.
6. Posts `claimed at <iso> by queue-drain worker`.
7. Records the claim in `state.json` and returns
   `{number,title,url,branch,dir,relativeDir}`.

If step 5 fails because another worker won the race, the claim is refused and
the parent takes the next candidate. The artifact folder created by the loser is
removed.

## Artifact paths

```bash
node "$QD/scripts/queue.mjs" paths <n>
```

Returns `dir`, `meta`, `plan`, `implement`, `verify`, `review`, `pr`, and
`evidence`. Use this instead of building paths by hand.

## Record the spawn and verdict

```bash
node "$QD/scripts/queue.mjs" inflight <n> \
  --session <task-id> --url <issue-url>
node "$QD/scripts/queue.mjs" inflight <n> \
  --worktree <path> --branch <branch> --verdict "VERIFY PASS ..."
```

## Mark done

Run by the parent only after the verifier passes and the PR is created.

```bash
node "$QD/scripts/queue.mjs" inflight <n> --url <pr-url>
node "$QD/scripts/queue.mjs" transition <n> pr-open \
  --comment "pr-open: <pr-url>"
node "$QD/scripts/queue.mjs" clear <n>
```

`transition pr-open` adds `pr-open`, strips `agent-ready`, `in-progress`, and
`needs-human` in the same call, and clears the attempt counter.

## Mark verify-fail

The worktree stays as evidence; there is no auto-retry.

```bash
node "$QD/scripts/queue.mjs" transition <n> needs-human \
  --comment "verify: FAIL: <reason>"
node "$QD/scripts/queue.mjs" clear <n>
```

## Retry a failed planner or implementer

```bash
node "$QD/scripts/queue.mjs" fail <n> \
  --reason "<short reason>" --max 2
```

Under the max, the script posts `failed attempt k/max: <reason>`, restores
`agent-ready`, strips `in-progress`, and clears the in-flight entry. At the max,
it posts `needs-human: <reason>` and applies the `needs-human` label. The return
value includes `abort: true` after three consecutive subagent failures.

## Stale claim recovery

```bash
node "$QD/scripts/queue.mjs" sweep
```

For each open issue with `in-progress`, it finds the most recent `claimed at`
comment. Past the TTL (default 120 minutes) it restores `agent-ready`, strips
`in-progress`, and posts `requeued: claim expired at <iso>`. An `in-progress`
issue with no claim comment is treated as stale.

## Clean up

```bash
node "$QD/scripts/queue.mjs" clear <n>
node "$QD/scripts/queue.mjs" clean <n>
```

`clear` removes the local in-flight entry. `clean` removes the artifact folder
after the issue is no longer in flight. It does not remove the worktree; remove
that by hand after the PR merges.

## Status and stop

```bash
node "$QD/scripts/queue.mjs" status --with-queue
node "$QD/scripts/queue.mjs" stop
node "$QD/scripts/queue.mjs" resume
```

## Rate limits

`gh` uses your GitHub token; default scopes are 5000 requests/hour. The script
retries a 429 up to three times with exponential backoff and records the last
error in state. If it still fails, stop the loop and surface the error.
