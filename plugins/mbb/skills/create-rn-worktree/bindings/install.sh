#!/usr/bin/env bash
# Wire the create-rn-worktree bindings into a harness.
#
#   install.sh [--harness auto|opencode|claude] [--claude-project <repo>] [--write]
#
# opencode: symlinks the skill and the plugin into ~/.config/opencode. One
#           install covers every repo.
# claude:   symlinks the skill into ~/.claude/skills and prints the hooks
#           snippet. With --claude-project <repo> --write it merges the hooks
#           into that repo's .claude/settings.json.
# auto:     installs for each harness it detects.
#
# Idempotent. Safe to re-run after the skill moves.
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HARNESS="auto"
CLAUDE_PROJECT=""
WRITE=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --harness) HARNESS="${2:-}"; shift 2 ;;
    --claude-project) CLAUDE_PROJECT="${2:-}"; shift 2 ;;
    --write) WRITE=true; shift ;;
    -h|--help)
      grep '^#' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "[install] unknown option: $1" >&2; exit 1 ;;
  esac
done

OPENCODE_SKILLS="${HOME}/.config/opencode/skills"
OPENCODE_PLUGINS="${HOME}/.config/opencode/plugins"
CLAUDE_SKILLS="${HOME}/.claude/skills"

install_opencode() {
  mkdir -p "${OPENCODE_SKILLS}" "${OPENCODE_PLUGINS}"
  ln -sfn "${SKILL_DIR}" "${OPENCODE_SKILLS}/create-rn-worktree"
  ln -sfn "${SKILL_DIR}/bindings/opencode/plugin.js" "${OPENCODE_PLUGINS}/create-rn-worktree.js"
  echo "[install] opencode: linked skill and plugin into ~/.config/opencode. Restart opencode."
}

hooks_snippet() {
  cat <<EOF
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [{ "type": "command", "command": "${SKILL_DIR}/bindings/claude/hooks/check-protected-edit.sh", "timeout": 10 }]
      },
      {
        "matcher": "Bash",
        "hooks": [{ "type": "command", "command": "${SKILL_DIR}/bindings/claude/hooks/check-raw-git-worktree.sh", "timeout": 10 }]
      }
    ],
    "SessionStart": [
      { "hooks": [{ "type": "command", "command": "${SKILL_DIR}/bindings/claude/hooks/session-start-status.sh", "timeout": 15 }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "${SKILL_DIR}/bindings/claude/hooks/stop-metro-cleanup.sh", "timeout": 15 }] }
    ],
    "SessionEnd": [
      { "hooks": [{ "type": "command", "command": "${SKILL_DIR}/bindings/claude/hooks/stop-metro-cleanup.sh", "timeout": 15 }] }
    ]
  }
}
EOF
}

merge_claude_settings() {
  local project="$1"
  local settings="${project}/.claude/settings.json"
  mkdir -p "${project}/.claude"
  SKILL_DIR="${SKILL_DIR}" SETTINGS="${settings}" /usr/bin/python3 -c '
import json, os

skill = os.environ["SKILL_DIR"]
path = os.environ["SETTINGS"]
try:
    with open(path) as f:
        settings = json.load(f)
except FileNotFoundError:
    settings = {}
except Exception:
    raise SystemExit(f"[install] cannot parse {path}; merge the printed snippet by hand")

hooks = settings.setdefault("hooks", {})

def command(name):
    return f"{skill}/bindings/claude/hooks/{name}"

additions = {
    "PreToolUse": [
        {"matcher": "Edit|Write", "hooks": [{"type": "command", "command": command("check-protected-edit.sh"), "timeout": 10}]},
        {"matcher": "Bash", "hooks": [{"type": "command", "command": command("check-raw-git-worktree.sh"), "timeout": 10}]},
    ],
    "SessionStart": [
        {"hooks": [{"type": "command", "command": command("session-start-status.sh"), "timeout": 15}]},
    ],
    "Stop": [
        {"hooks": [{"type": "command", "command": command("stop-metro-cleanup.sh"), "timeout": 15}]},
    ],
    "SessionEnd": [
        {"hooks": [{"type": "command", "command": command("stop-metro-cleanup.sh"), "timeout": 15}]},
    ],
}

def commands_of(entry):
    return {h.get("command") for h in entry.get("hooks", []) if isinstance(h, dict)}

for event, entries in additions.items():
    existing = hooks.setdefault(event, [])
    present = set()
    for entry in existing:
        present |= commands_of(entry)
    for entry in entries:
        if commands_of(entry) - present:
            existing.append(entry)
            present |= commands_of(entry)

with open(path, "w") as f:
    json.dump(settings, f, indent=2)
    f.write("\n")
print(f"[install] merged hooks into {path}")
'
}

install_claude() {
  mkdir -p "${CLAUDE_SKILLS}"
  ln -sfn "${SKILL_DIR}" "${CLAUDE_SKILLS}/create-rn-worktree"
  echo "[install] claude: linked skill into ~/.claude/skills."
  if [[ -n "${CLAUDE_PROJECT}" && "${WRITE}" == true ]]; then
    merge_claude_settings "${CLAUDE_PROJECT}"
  else
    echo "[install] claude: add these hooks to a repo's .claude/settings.json (or rerun with --claude-project <repo> --write):"
    echo
    hooks_snippet
  fi
}

case "${HARNESS}" in
  opencode) install_opencode ;;
  claude) install_claude ;;
  auto)
    installed=false
    if [[ -d "${HOME}/.config/opencode" ]]; then
      install_opencode
      installed=true
    fi
    if [[ -d "${HOME}/.claude" || -n "$(command -v claude 2>/dev/null || true)" ]]; then
      install_claude
      installed=true
    fi
    if [[ "${installed}" == false ]]; then
      echo "[install] no harness detected. Pass --harness opencode or --harness claude." >&2
      exit 1
    fi
    ;;
  *) echo "[install] unknown harness: ${HARNESS}" >&2; exit 1 ;;
esac
