# MBB setup: default model sheet

This file is the portable source of truth for my pstack model configuration. `/setup-pstack` seeds a new device from the sheet below when the mbb plugin is installed. It replaces the upstream role defaults in the catalog. It never overwrites a sheet that already exists.

## Default sheet

`/setup-pstack` writes this sheet to `<config-home>/pstack-models.md` on a first run, and uses it to fill any role row a device's sheet lacks. Edit the block here to change the defaults, then follow [Updating the defaults](#updating-the-defaults).

```markdown
# pstack model configuration

Provider-qualified per-role choices. Read the installed pstack provider-dispatch reference before dispatching a configured role. Every documented role remains present. `inherit-parent` and `auto` use the parent model natively and still count as one panel lane.

feature, refactoring: claude:sonnet@high
bug-fix: claude:sonnet@high
perf-issue: claude:sonnet@high
hillclimb: claude:sonnet@high
judgment and prose: claude:opus@medium
hardest tasks: claude:opus@medium
how explorer: claude:claude-haiku-5-5@high
how explainer: claude:opus@medium
why investigators, synthesizer: inherit-parent
reflect tooling, judgment, divergent, synthesizer: inherit-parent
arena runners: claude:opus@medium, claude:sonnet@high
arena cross-judge pool: opencode:opencode-go/deepseek-v4.1-flash@default, opencode:opencode-go/glm-5.3-flash@default, opencode:opencode-go/qwen3.8-flash@default, opencode:opencode-go/gpt-6-luna@default
swarm workers: claude:sonnet@high
architect runners: claude:opus@medium, claude:sonnet@high
interrogate reviewers: claude:opus@medium, claude:sonnet@high
```

## What each choice is for

| Roles | Model | Why |
| --- | --- | --- |
| Writer roles: `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `swarm workers` | `claude:sonnet@high` | Native Claude lane, so no external CLI and no writer-sandbox setting |
| `judgment and prose`, `hardest tasks`, `how explainer` | `claude:opus@medium` | Native Claude lane for the work that needs the most judgment |
| `how explorer` | `claude:claude-haiku-5-5@high` | Cheap, fast read-only exploration |
| Panels: `arena runners`, `architect runners`, `interrogate reviewers` | `claude:opus@medium`, `claude:sonnet@high` | Two native lanes per panel |
| `why …`, `reflect …` | `inherit-parent` | These roles need the parent's live MCP surface, which the external runner omits |
| `arena cross-judge pool` | Four OpenCode Go models, `gpt-6-luna` last | Arena runs one judge and tries only providers other than the parent's, in list order. All four are free to run and need only an OpenCode login |

## Requirements on a new device

- Claude Code with the `pstack` and `mbb` plugins installed from the `open-pstack` marketplace (`Moistbobo/open-pstack-mbb`), at the versions that ship this file.
- OpenCode 2.4.2 or later, logged in to OpenCode Go (`opencode models` must list `opencode-go/gpt-6-luna`, `deepseek-v4.1-flash`, `glm-5.3-flash` and `qwen3.8-flash`). Without it, the cross-judge probes fail and setup writes nothing. Pick native-only judges when setup offers that choice.

## How setup uses this file

1. Setup finds this file at the root of the installed mbb plugin, then reads the sheet above.
2. No sheet on the device: the sheet above replaces the catalog's role defaults as the seed. Setup still probes every family, asks for confirmation, runs the smoke panel and writes with a snapshot and readback.
3. A sheet exists: it wins. To adopt these defaults on that device, say "use MBB-SETUP.md" when you run `/setup-pstack`. Setup treats every row that differs as a change you named, shows the differences, and asks before it writes.

## Updating the defaults

1. Edit the sheet block above. Keep every documented role, one line per role, and `<provider>:<model>@<effort>` descriptors.
2. Bump `version` in `plugins/mbb/.claude-plugin/plugin.json`, `plugins/mbb/.codex-plugin/plugin.json` and the `mbb` entry in `.claude-plugin/marketplace.json`, so installed copies update.
3. On each device, update the plugin from `/plugin`, restart, and run `/setup-pstack`.
