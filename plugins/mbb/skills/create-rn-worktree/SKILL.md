---
name: create-rn-worktree
description: Manage Git worktrees for an Expo / React Native project. Each worktree gets its own Metro server on its own port, and the device's dev client switches between them by port. Use when asked to create, start, stop, list, or remove an RN/Expo worktree, or to run several branches in parallel.
metadata:
  author: pstack
  version: "2.0.0"
---

# create-rn-worktree

Run several branches of one Expo / React Native project side by side. Each worktree is a full checkout that serves its own JavaScript bundle through its own Metro server on its own port. The dev client on the device switches between servers by pointing at the port.

This skill is portable across repos and harnesses. The deterministic engine is `wt.sh` next to this file. The harness adapters live under `bindings/`. The normative rules and the harness capability matrix live in `CONTRACT.md`.

## Invocation

Run the script from the target project, or name it with `--repo`:

```bash
bash <skill-dir>/wt.sh <command> [args]
bash <skill-dir>/wt.sh --repo <project-root> <command> [args]
```

The script resolves the project from the current directory by default. It always resolves the **main checkout**, so running it from inside an existing worktree still targets the checkout that owns it. It refuses to run unless the resolved project is an Expo / React Native repo (a `package.json` declaring `expo` or `react-native`, or `app.json` plus `metro.config.js`). This keeps a stray working directory from managing the wrong repo. Set `WT_REPO` instead of `--repo` if you prefer an environment variable.

## Commands

- `create <branch-name> [--port N] [--share <path>]...` creates the worktree and a branch if needed, links the main checkout's `node_modules`, and starts Metro in the background.
- `start <branch-or-path> [--port N]` starts or restarts Metro for an existing worktree.
- `stop <branch-or-path>` stops Metro and clears the stored port and pid.
- `list` prints a table of worktrees with port, running status, branch, and path.
- `status [--running]` prints one compact line per worktree (`branch<TAB>path<TAB>port<TAB>running|stopped`) and is silent when none are tracked. The adapters call this.
- `remove <branch-or-path> [--force] [--delete-branch]` stops Metro, unlinks shared paths, and removes the worktree.
- `prune` drops registry entries whose directory is gone. `list`, `remove`, and `status` self-heal the same way.
- `dashboard [status|start|stop|port] [--port N]` manages the web dashboard. `status` prints `running<TAB>port<TAB>pid` or `stopped`, `port` prints just the port, and `start`/`stop` manage the server.

`create` and `start` print the worktree path and the actual port. They also ensure the web dashboard is running and print its URL. After creating or resuming a worktree, treat that path as the active project directory for subsequent file and shell work until the user asks to switch back. Use it as the `workdir` for tool calls.

## Layout

Worktrees live in a sister folder, never inside the repo:

```
<repo-parent>/<repo-name>_worktrees/<branch-with-slashes-as-dashes>/
```

A worktree inside the repo would be watched by the main Metro and trigger unwanted reloads. The sister folder avoids that. The registry at `<repo-parent>/<repo-name>_worktrees/.create-worktree.json` tracks branch, path, port, pid, and shared paths for that one repo. Each repo keeps its own registry, so many repos coexist.

If a requested `--port` is in use, `create` fails and asks for another port. `start` may auto-increment by one and records the port it used.

## Dependencies stay on the main checkout

A worktree has no lockfile install of its own. `create` symlinks the main checkout's `node_modules` into the worktree, so every worktree runs on the same installed dependencies and Metro resolves modules normally. `--share` adds more gitignored runtime files (for example `.env.local`) as symlinks from the main checkout.

Because the shared `node_modules` follows the main checkout, dependency changes are main-checkout-only. In a worktree:

- Do not add, remove, or re-pin packages. Change the lockfile on the main checkout instead.
- Do not edit `package.json` dependency maps, `packageManager`, or `engines`.
- A `package.json` version bump is fine, and so is any non-dependency field.
- Do not edit a lockfile (`pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `bun.lock`, `bun.lockb`).
- Do not run `pnpm`/`npm`/`yarn`/`bun` `install`/`add`/`remove` from a worktree. It would mutate the shared tree through the symlink.

Do not edit `metro.config.js` or `app.json` in a worktree either. Both must stay consistent across worktrees.

The harness adapters enforce these rules. See `bindings/` and `CONTRACT.md`.

## Dashboard

Each repo gets one web dashboard, served on port 4000 by default, that lists its worktrees. `create` and `start` ensure it is running; repeated calls reuse the healthy instance or adopt one already listening on the port, so they never spawn a duplicate. If 4000 is busy, the next free port is used. The URL and pid are printed as `dashboard: http://localhost:<port> (pid <pid>)`.

The console follows the system theme by default. A settings menu in the header offers light and dark themes and remembers the choice per browser.

The dashboard is optional. If `node` is missing or the server does not become healthy, `create` and `start` print a warning and continue. Set `WT_NO_DASHBOARD=1` to skip auto-start entirely, for example in CI or when an agent must not spawn background processes. The server survives the shell that started it and writes its log to `<wt-root>/dashboard.log`.

Inspect or manage it with `wt.sh dashboard`:

```bash
bash <skill-dir>/wt.sh dashboard status   # running<TAB>port<TAB>pid, or stopped
bash <skill-dir>/wt.sh dashboard port     # just the port; non-zero when stopped
bash <skill-dir>/wt.sh dashboard start
bash <skill-dir>/wt.sh dashboard stop
```

`stop` and `remove` leave the dashboard running. `status` never starts it.

## Workflow

1. Resolve the branch name and options from the request.
2. Run `wt.sh create` from the project root (or pass `--repo`). If `--port` is given and busy, report the error and ask for another port.
3. Read the printed path and port, then switch the active project directory to the worktree path.
4. Do the work in the worktree. Start or restart Metro with `wt.sh start` when needed.
5. Stop Metro with `wt.sh stop` when the session ends so ports and processes do not leak.
6. Remove the worktree with `wt.sh remove` when finished, adding `--delete-branch` only if the user asks.

## Bindings

The skill works on any harness that can load this file and run bash. The deterministic guards need an adapter:

- `bindings/claude/hooks/` wires Claude Code lifecycle hooks through a repo's `.claude/settings.json`.
- `bindings/opencode/plugin.js` is an opencode plugin that guards one project or many from a single global install.
- `bindings/install.sh --harness auto` wires the adapter for the harness it detects.

`CONTRACT.md` states the rules once and maps them to each harness.
