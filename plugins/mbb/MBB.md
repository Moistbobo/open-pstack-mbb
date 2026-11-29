# mbb overlay

This fork (`Moistbobo/open-pstack-mbb`) tracks `ericlitman/open-pstack` and adds personal skills on top. Keep `main` mergeable with `upstream/main`. Additions go under `plugins/mbb/`. Edits to upstream-owned files are limited to the fenced patches and the shared files listed below.

## Layout

| Path | What |
|---|---|
| `plugins/mbb/skills/` | Skills the `mbb` plugin ships (`mbb:<name>` in Claude Code) |
| `plugins/mbb/agents/bigbro.md` | Claude Code `bigbro` agent, an alias for `poteto-agent` |
| `plugins/mbb/patches/` | Fence bodies and `patches.json` (target file and anchor for each fence) |
| `plugins/mbb/opencode/` | opencode support: `install.sh`, opencode-format agents, and the `pstack-opencode` mapping skill |
| `scripts/mbb-patch.py` | `apply` writes the fences; `check` verifies them (runs in `bun run static`) |
| `scripts/mbb-sync.sh` | Merges `upstream/main`, reapplies the fences, runs every gate |

## Skills

Carried over from `Moistbobo/pstack-custom`: `ui-evidence`, `queue-drain`, `create-rn-worktree`, `authoring-a-ticket`, `explain-diff`, `principle-follow-repo-conventions`, `principle-handles-over-coordinates`, `principle-not-a-human`, `bigbro`.

Not carried over: `make-bot-ui` (Cursor-only; upstream excludes it too), `visualize-custom` (upstream `ketchup` uses the harness renderer), `bigbro-help`, the old `pstack/` config directory (replaced by `/setup-pstack` and the model catalog), and the old `babysit` (upstream ships its own).

`queue-drain` port notes: its model keys (`queue-planner`, `queue-implementer`, `queue-verifier`) are read from pstack's model sheet and dispatched through pstack's `provider-dispatch.md`. A phase with no key inherits the parent model.

## Patch ledger

Each fence is `<!-- mbb:begin <id> -->` … `<!-- mbb:end <id> -->`. Edit the body in `patches/<id>.md`, then run `python3 scripts/mbb-patch.py apply`. Never edit the text inside a fence directly: `check` fails when a fence differs from its patch file.

| id | File | Why |
|---|---|---|
| `poteto-opencode` | `poteto-mode/SKILL.md`, end of Platform Adaptation | Points opencode sessions to `pstack-opencode` |
| `poteto-routes` | `poteto-mode/SKILL.md`, end of the triggers list | Routes to `mbb:create-rn-worktree`, `mbb:ui-evidence`, `mbb:queue-drain`, `mbb:authoring-a-ticket`, `mbb:bigbro` |
| `poteto-principles` | `poteto-mode/SKILL.md`, end of Principles | Index entries for the three mbb principles |
| `opening-a-pr` | `playbooks/opening-a-pr.md`, before Readiness | Repo rule over the Conventional Commits default, PR template authority, `CLOSES:` ticket link, UI evidence, `## How to test` |
| `not-a-human-*` | `principle-experience-first`, `principle-laziness-protocol`, `principle-minimize-reader-load` | "Related:" link to `mbb:principle-not-a-human` |
| `setup-rn-bindings` | `setup-pstack/SKILL.md`, step 12 | Offers to wire the create-rn-worktree bindings |

Other upstream-owned files this fork edits (resolve these by hand on conflict):

- `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json`: one `mbb` entry each, after `pstack`.
- `package.json`: `static` also parses the mbb manifests and runs `mbb-patch.py check`.

## Updating from upstream

```sh
scripts/mbb-sync.sh
```

If a patched file conflicts, take upstream's side and reapply: `git checkout --theirs <file> && python3 scripts/mbb-patch.py apply && git add <file>`. If `apply` says an anchor is missing, upstream moved the section: pick a new anchor in `patches.json`. After the merge, bump `version` in `plugins/mbb/.claude-plugin/plugin.json` and the mbb marketplace entry only when mbb content changed. Claude Code uses those versions to decide whether to update.

## opencode

`bash plugins/mbb/opencode/install.sh` links `plugins/pstack/skills`, `plugins/mbb/skills`, and `pstack-opencode` into `~/.config/opencode/skills`, and the opencode agents into `~/.config/opencode/agent`. Upstream does not support opencode. Parity is best effort: Claude native lanes have no opencode equivalent, so they run through the external runner or are recorded as dropouts (see `pstack-opencode`).
