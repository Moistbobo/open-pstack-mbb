#!/usr/bin/env bash
# SessionStart hook.
#
# Prints a compact status of tracked React Native worktrees so a session begins
# with worktree awareness. Silent when the skill is absent, the project is not
# an RN repo, or no worktrees are tracked.
set -euo pipefail

skill="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
if [[ ! -f "${skill}/wt.sh" ]]; then
  exit 0
fi

out="$(bash "${skill}/wt.sh" --repo "${CLAUDE_PROJECT_DIR:-$PWD}" status 2>/dev/null || true)"
if [[ -z "${out}" ]]; then
  exit 0
fi

echo "Tracked React Native worktrees (branch, path, port, status):"
printf '%s\n' "${out}"
exit 0
