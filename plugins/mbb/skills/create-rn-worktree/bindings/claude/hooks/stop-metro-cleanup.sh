#!/usr/bin/env bash
# Stop + SessionEnd hook.
#
# Warns about Metro servers still running for tracked worktrees when a session
# stops or ends, with a ready-to-paste wt.sh stop reminder. Always exits 0
# (non-blocking). Silent when the skill is absent or nothing is running.
set -euo pipefail

skill="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
if [[ ! -f "${skill}/wt.sh" ]]; then
  exit 0
fi

running="$(bash "${skill}/wt.sh" --repo "${CLAUDE_PROJECT_DIR:-$PWD}" status --running 2>/dev/null || true)"
if [[ -z "${running}" ]]; then
  exit 0
fi

{
  echo "[worktree-guard] Metro servers are still running for these worktrees:"
  printf '%s\n' "${running}"
  echo "[worktree-guard] Stop them with: bash ${skill}/wt.sh stop <branch>"
} >&2

exit 0
