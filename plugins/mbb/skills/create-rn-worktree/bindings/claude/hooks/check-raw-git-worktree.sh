#!/usr/bin/env bash
# PreToolUse hook (matcher: Bash).
#
# Enforces the create-rn-worktree contract for shell commands:
#   - package-manager install/add/remove from a worktree -> blocked, because it
#     would mutate the shared node_modules through the symlink.
set -euo pipefail

input="$(cat)"

printf '%s' "${input}" | /usr/bin/python3 -c '
import json, re, sys

def deny(message):
    sys.stderr.write(message.rstrip() + "\n")
    sys.exit(2)

try:
    payload = json.loads(sys.stdin.read())
except Exception:
    sys.exit(0)

tool_input = payload.get("tool_input", {}) or {}
command = tool_input.get("command", "") or ""
cwd = payload.get("cwd", "") or ""
if not command:
    sys.exit(0)

in_worktree = "_worktrees/" in cwd or "_worktrees/" in command

pm_mutation = re.search(
    r"(?:^|[;&|(\s])(?:pnpm|npm|yarn|bun)\s+(?:install|add|remove|i|rm|uninstall|ci)(?:\s|$)",
    command,
)
if pm_mutation and in_worktree:
    deny(
        "[worktree-guard] Blocked: package-manager mutation from a worktree.\n"
        "[worktree-guard] The worktree node_modules is a symlink to the main checkout,\n"
        "[worktree-guard] so this would change the main checkout dependencies.\n"
        "[worktree-guard] Run the install in the main checkout instead."
    )

sys.exit(0)
'
