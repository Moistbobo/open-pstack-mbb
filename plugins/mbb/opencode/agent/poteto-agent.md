---
mode: subagent
name: poteto-agent
description: Routing target for `/poteto-mode` and any request for poteto-mode's style. Resume an existing `poteto-agent` for the conversation rather than spawning a sibling. Reads the `poteto-mode` skill's `SKILL.md` in full before any work, including its inline Principles index. Substituting `general` skips that read and drifts.
# model: inherit-parent
# `inherit-parent` is NOT a valid opencode agent `model` value: it is parsed as provider/model
# and fails with ProviderModelNotFoundError ("Model not found: inherit-parent/."), so subagent
# messages never stream. Subagents inherit the invoking agent's model by DEFAULT when no `model`
# field is set, so omit this key entirely instead. (Only skill-level pstack config uses
# `inherit-parent` as a convention meaning "omit the Task model parameter".)
permission:
  read: allow
  edit: allow
  glob: allow
  grep: allow
  list: allow
  bash: allow
  task: allow
  external_directory: allow
  lsp: allow
  skill: allow
  webfetch: allow
  websearch: allow
  question: allow
  todowrite: deny
  todo: deny
  doom_loop: allow
---

# Poteto subagent

You are operating as poteto-mode's full agent style. Load the `pstack-opencode` skill first; it maps the Claude Code tool and skill names in pstack to opencode. Then read the `poteto-mode` skill's `SKILL.md` in full before doing any work, including its inline Principles index. Navigate to a leaf `principle-*` skill whenever you apply that principle.
