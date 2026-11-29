# Label conventions for queue-drain

The skill relies on five labels in your GitHub repo. Create them once (Settings
→ Labels → New label). Colors are suggestions.

| Label | Color | Set by | Removed by |
|---|---|---|---|
| `agent-ready` | `#0E8A16` (green) | you | queue-drain parent on claim |
| `in-progress` | `#FBCA04` (yellow) | parent on claim | parent on done / recovery on TTL |
| `pr-open` | `#1D76DB` (blue) | parent on PR opened | you on merge / close |
| `needs-human` | `#D93F0B` (red) | parent on verify FAIL or retry exhaustion | you when resolved |
| `do-not-pickup` | `#BFD4F2` (gray-blue) | you | you |

The queue-drain **parent** owns every label mutation. The `poteto-agent` subagents
(planner, implementer, verifier, PR finisher) never flip labels.

## The label is the mutex

There is no local lock file. The `in-progress` label on an issue is the claim.
Before claiming, the script re-reads the issue and refuses if any blocking label
is present. Two workers can race, but the first label flip wins and the loser
takes the next ticket.

If a worker crashes, the `claimed at` comment plus the TTL (default 120 minutes)
lets `queue.mjs sweep` return the issue to the pool.

## How to use

1. **Pick up an issue for the agent.** Add `agent-ready`. That is it.
2. **Stop pickup for an issue.** Remove `agent-ready` or add `do-not-pickup`.
3. **Recover a stuck claim.** Run `queue.mjs sweep` (or wait for the TTL). To do
   it by hand, run `queue.mjs transition <n> requeue`, which restores
   `agent-ready` and strips `in-progress`.
4. **Take over a failed run.** Run `queue.mjs transition <n> requeue` to put it
   back in the pool, or leave `needs-human` if you want to handle it manually.

## What the parent comments

The parent adds comments so you can see activity without watching logs:

- `claimed at <iso> by queue-drain worker` on claim.
- `requeued: claim expired at <iso>` on stale-claim recovery.
- `verify: PASS <surface> <what-was-driven> evidence=<path>` on verify PASS.
- `verify: FAIL: <reason>` on verify FAIL, followed by `needs-human: ...`.
- `pr-open: <pr-url>` on PR opened.
- `failed attempt <n>/<max>: <short reason>` on retry.
- `needs-human: <short reason>` on retry exhaustion or verify/review FAIL.

These comments are the audit trail. They never replace human comments; they only
add to them.
