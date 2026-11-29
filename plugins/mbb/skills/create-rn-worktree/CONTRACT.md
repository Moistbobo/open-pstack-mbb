# create-rn-worktree contract

The rules below are normative. The skill body (`SKILL.md`) and the `wt.sh`
engine are harness-neutral. The adapters under `bindings/` encode these rules
onto a specific harness. When a rule changes, change it here once and update the
adapters' mapping, not their rationale.

## Why these rules exist

A worktree has no install of its own. `create` symlinks the main checkout's
`node_modules` (and any `--share` paths) into the worktree, so every worktree
shares one dependency tree. Any dependency mutation inside a worktree would
drift that shared tree away from the branch's lockfile. Dependency changes are
therefore main-checkout-only, and the guards below enforce that invariant.

Two config files must stay identical across worktrees or Metro behavior splits.
`metro.config.js` and `app.json` are read by every worktree's bundler and must
not diverge per branch.

## Protected paths and fields

Inside a worktree:

- `metro.config.js` and `app.json` are read-only.
- `package.json` dependency-bearing keys are read-only: `dependencies`,
  `devDependencies`, `peerDependencies`, `optionalDependencies`,
  `bundledDependencies`, `overrides`, `resolutions` (including
  `pnpm.overrides`), `packageManager`, and `engines`.
- `package.json` fields outside that set are writable. A `version` bump is the
  common case and is allowed.
- Lockfiles are read-only: `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`,
  `bun.lock`, `bun.lockb`.
- Package-manager mutations are refused: `pnpm`, `npm`, `yarn`, or `bun` with
  `install`, `add`, `remove`, `i`, `rm`, or `uninstall`, run with a worktree
  working directory.

## Lifecycle events

Each adapter maps these events onto its harness. The event names are the
interface. No adapter may invent behavior outside this set.

| Event | Required behavior | Floor |
|---|---|---|
| `before-edit(filePath)` | Reject edits to protected paths and protected `package.json` fields under a worktree. Allow benign `package.json` edits. | block |
| `before-bash(command, cwd)` | Refuse package-manager installs from a worktree. | block |
| `on-session-start(projectRoot)` | Surface `wt.sh status`. | best-effort |
| `on-session-end(projectRoot)` | Surface `wt.sh status --running` so Metro does not leak. | best-effort |

"Floor" is the minimum a harness must achieve for the contract to hold. A
harness that cannot reach `block` must say so in the matrix and fall back to the
strongest available action.

## Dashboard

The web dashboard is a per-repo side effect of `create` and `start`, not a
lifecycle event. It is best-effort and must never fail a worktree operation.

- `create` and `start` ensure one dashboard is running for the repo, reusing a
  healthy recorded instance or adopting one already listening on the port.
  Repeated calls are no-ops; a second server is never spawned.
- `WT_NO_DASHBOARD=1` or `WT_NO_DASHBOARD=true` disables auto-start entirely.
  This is the escape hatch for CI and for harnesses that must not spawn
  background processes.
- `status` (including `wt.sh dashboard status`) is a side-effect-free probe. It
  never starts or adopts a server, so adapters that call it stay cheap.
- `stop` and `remove` do not start the dashboard and do not stop it. The user
  manages it with `wt.sh dashboard stop`.
- Adapters do not start or stop the dashboard. It is outside the lifecycle
  event set above, and no adapter may invent behavior outside that set.

## Capability matrix

| Event | Claude Code (`bindings/claude`) | opencode (`bindings/opencode/plugin.js`) |
|---|---|---|
| `before-edit` | block (`PreToolUse`, exit 2) | block (`tool.execute.before`, throw) |
| `before-bash` | block (exit 2) | block (throw) |
| `on-session-start` | `SessionStart` hook prints status | not available; `wt.sh status` is a skill step |
| `on-session-end` | `Stop` and `SessionEnd` hooks print running Metro | not available; `wt.sh stop` is a skill step |

opencode exposes no session-lifecycle or context-injection hook, so the two
lifecycle events degrade to skill steps. The two edit and bash guards hold at
the `block` floor in both harnesses.

## Adapter notes

- Claude hooks live in `bindings/claude/hooks/`. They are wired per repo through
  that repo's `.claude/settings.json`, with absolute paths to this skill and
  `--repo "$CLAUDE_PROJECT_DIR"` on the `wt.sh status` calls. Install with
  `bindings/install.sh --harness claude`.
- The opencode plugin lives at `bindings/opencode/plugin.js`. It receives the
  project directory per session, so one global install covers every repo. Install
  with `bindings/install.sh --harness opencode`, which symlinks it into
  `~/.config/opencode/plugins/`.
- `bindings/install.sh --harness auto` detects the harness.
