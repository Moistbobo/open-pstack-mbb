#!/usr/bin/env bash
# Merge upstream open-pstack into the current branch, reapply the mbb overlay, and run every gate.
# Stops at the first failure and leaves the merge for you to resolve or `git merge --abort`.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

git remote get-url upstream >/dev/null 2>&1 || git remote add upstream https://github.com/ericlitman/open-pstack.git
if [ -n "$(git status --porcelain)" ]; then
  echo "working tree is dirty; commit or stash first" >&2
  exit 1
fi

git fetch upstream
if ! git merge --no-edit upstream/main; then
  echo >&2
  echo "merge conflicts. For a conflict in a file listed in plugins/mbb/patches/patches.json:" >&2
  echo "  git checkout --theirs <file> && python3 scripts/mbb-patch.py apply && git add <file>" >&2
  echo "Resolve the rest by hand, commit, then rerun the gates: bun run test && bun run typecheck && bun run static" >&2
  exit 1
fi

python3 scripts/mbb-patch.py apply
if [ -n "$(git status --porcelain)" ]; then
  git add -A plugins/pstack
  git commit -m "chore(mbb): reapply overlay after upstream merge"
fi

bun run test
bun run typecheck
bun run static
echo "upstream merged and all gates passed; push when ready"
