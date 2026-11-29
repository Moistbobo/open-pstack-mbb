---
name: pstack-opencode
description: Load this first whenever a pstack or mbb skill runs in opencode (poteto-mode, bigbro, arena, swarm, how, why, setup-pstack, and the rest). Maps the Claude Code and Codex tool, skill, and subagent names that pstack uses to their opencode equivalents. Not needed in Claude Code, Codex, or Grok.
---

# pstack on opencode

open-pstack is written for Claude Code, Codex, and Grok. Its harness mappings live in the `poteto-mode` skill's `references/codex-tools.md`. This skill adds opencode, which upstream does not support. When a pstack skill names a Claude tool, use the opencode column below. Where a skill gives a Codex-only rule, ignore it.

## Names

- `pstack:<skill>` and `mbb:<skill>` are plugin-namespaced names. In opencode every skill sits flat in `~/.config/opencode/skills/`, so load `<skill>` by its bare name.
- "Bundled skills live at `../<name>/SKILL.md`" holds in opencode for pstack and mbb skills alike, because `install.sh` links both into one directory.
- `<config-home>` (see `codex-tools.md#harness-config-homes`) is `~/.config/opencode`. The model sheet goes in `~/.config/opencode/pstack-models.md`, and "your instructions file" means `AGENTS.md` (project root, plus `~/.config/opencode/AGENTS.md`).

## Tools

| pstack / Claude Code | opencode |
|---|---|
| `Agent` (spawn a subagent) | `Task` |
| `subagent_type: "poteto-agent"` / `"comment-sicko"` | the `poteto-agent` / `comment-sicko` agents in `~/.config/opencode/agent/` |
| `general-purpose`, `Explore` | `general` |
| `Agent` with `isolation: "worktree"` | create one with `git worktree add` and give the subagent its path |
| `run_in_background: true` | opencode `Task` calls run concurrently when issued in one message; wait on their results |
| `AskUserQuestion` | `question` |
| `Bash`, `Read`, `Edit`, `Write`, `Grep`, `Glob` | `bash`, `read`, `edit`, `write`, `grep`, `glob` |
| `WebFetch`, `WebSearch` | `webfetch`, `websearch` |
| `TaskCreate` / `TodoWrite` | `todowrite` (the poteto agents deny it, as upstream does) |
| `/loop`, `ScheduleWakeup`, `Monitor` | the opencode-loop plugin (ByBrawe/opencode-loop) when installed; otherwise run the step again yourself and say so |
| `Skill` tool / `/command` | the `skill` tool |
| `run`, `verify` built-ins | drive the app yourself: `bash` for CLIs, playwright or chrome-devtools MCP for UIs |
| `plugin-dev:skill-development` | the `customize-opencode` skill |

## Models

- The `Agent` `model` values `sonnet`, `opus`, `haiku`, `fable` and the `pstack-<family>-<effort>` lane agents do not exist in opencode. Pass an opencode `provider/model-id` slug as the `Task` model, or omit it to inherit the parent.
- Never put `model: inherit-parent` in an opencode agent file. opencode reads it as a provider and fails with `ProviderModelNotFoundError`. Omit the key.
- Provider dispatch (`references/provider-dispatch.md`) and the Bun `pstack-runner` still work for the `codex:` and `grok:` lanes when those CLIs are installed, because the runner runs them as external commands through `bash`. A `claude:` native lane has no opencode equivalent. Run it through the external runner if the Claude CLI is installed; otherwise record it as a named dropout, as provider-dispatch says. Do not swap in another model without saying so.

## Limits

This mapping is maintained in the mbb fork, not upstream, so parity is best effort. When a pstack step depends on a Claude-only primitive that this table does not cover, say so in the report instead of skipping it silently.
