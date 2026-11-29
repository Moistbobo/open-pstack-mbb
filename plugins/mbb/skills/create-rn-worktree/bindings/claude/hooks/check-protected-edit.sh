#!/usr/bin/env bash
# PreToolUse hook (matcher: Edit|Write).
#
# Enforces the create-rn-worktree contract for files inside a *_worktrees/ path:
#   - metro.config.js / app.json       -> blocked (must stay consistent)
#   - lockfiles                        -> blocked (deps are main-checkout-only)
#   - package.json protected keys      -> blocked (deps, pins, toolchain)
#   - package.json benign fields       -> allowed (for example a version bump)
# Anything in the main checkout passes through untouched.
set -euo pipefail

input="$(cat)"

printf '%s' "${input}" | /usr/bin/python3 -c '
import json, sys

PROTECTED = (
    "dependencies", "devDependencies", "peerDependencies", "optionalDependencies",
    "bundledDependencies", "overrides", "resolutions", "packageManager", "engines",
)
LOCKFILES = ("pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb")

def deny(message):
    sys.stderr.write(message.rstrip() + "\n")
    sys.exit(2)

try:
    payload = json.loads(sys.stdin.read())
except Exception:
    sys.exit(0)

tool_input = payload.get("tool_input", {}) or {}
file_path = tool_input.get("file_path", "") or ""
if not file_path:
    sys.exit(0)

if "_worktrees/" not in file_path:
    sys.exit(0)

base = file_path.rsplit("/", 1)[-1]

if base in ("metro.config.js", "app.json"):
    deny(
        f"[worktree-guard] Blocked: editing {base} inside a worktree ({file_path}).\n"
        "[worktree-guard] Metro and Expo config must stay consistent across worktrees.\n"
        "[worktree-guard] Make this change in the main checkout instead."
    )

if base in LOCKFILES:
    deny(
        f"[worktree-guard] Blocked: editing {base} inside a worktree ({file_path}).\n"
        "[worktree-guard] Dependencies are owned by the main checkout and shared by symlink.\n"
        "[worktree-guard] Change dependencies and the lockfile in the main checkout instead."
    )

if base != "package.json":
    sys.exit(0)

def parse(text):
    return json.loads(text)

def protected_state(data):
    state = {}
    for key in PROTECTED:
        state[key] = data.get(key)
    pnpm = data.get("pnpm") or {}
    state["pnpm.overrides"] = pnpm.get("overrides") if isinstance(pnpm, dict) else None
    return state

old_text = None
import os
if os.path.isfile(file_path):
    try:
        with open(file_path) as f:
            old_text = f.read()
    except Exception:
        old_text = None

new_text = None
if "content" in tool_input and tool_input.get("content") is not None:
    new_text = tool_input.get("content")
elif "old_string" in tool_input and "new_string" in tool_input:
    if old_text is None:
        new_text = None
    else:
        old = tool_input.get("old_string", "")
        new = tool_input.get("new_string", "")
        if tool_input.get("replace_all"):
            new_text = old_text.replace(old, new)
        else:
            new_text = old_text.replace(old, new, 1)
else:
    sys.exit(0)

if old_text is None or new_text is None:
    deny(
        f"[worktree-guard] Blocked: cannot evaluate the package.json edit in {file_path}.\n"
        "[worktree-guard] Package.json changes are safest on the main checkout."
    )

try:
    old_data = parse(old_text)
    new_data = parse(new_text)
except Exception:
    deny(
        f"[worktree-guard] Blocked: package.json edit produces invalid JSON in {file_path}.\n"
        "[worktree-guard] Make the change in the main checkout."
    )

if protected_state(old_data) != protected_state(new_data):
    deny(
        f"[worktree-guard] Blocked: dependency, pin, or toolchain change in {file_path}.\n"
        "[worktree-guard] Worktrees share the main checkout node_modules by symlink.\n"
        "[worktree-guard] Add, remove, or re-pin packages in the main checkout instead.\n"
        "[worktree-guard] A version bump and other non-dependency fields are allowed."
    )

sys.exit(0)
'
