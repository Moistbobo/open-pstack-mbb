#!/usr/bin/env bash
# Link open-pstack's skills, the mbb skills, and the opencode agents into ~/.config/opencode.
# Idempotent. Re-points links that an older checkout (such as ~/WebstormProjects/pstack) left behind.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../.." && pwd)"
oc_root="${OPENCODE_CONFIG_DIR:-$HOME/.config/opencode}"

link_dir_children() { # <src-glob-dir> <dest>
  mkdir -p "$2"
  for d in "$1"/*/; do
    [ -f "$d/SKILL.md" ] || continue
    ln -sfn "${d%/}" "$2/$(basename "$d")"
  done
}

link_dir_children "$repo/plugins/pstack/skills" "$oc_root/skills"
link_dir_children "$repo/plugins/mbb/skills" "$oc_root/skills"
link_dir_children "$here/skills" "$oc_root/skills"

mkdir -p "$oc_root/agent"
for f in "$here"/agent/*.md; do
  ln -sfn "$f" "$oc_root/agent/$(basename "$f")"
done

# Report links into $oc_root that still point outside this checkout.
stale=0
for l in "$oc_root"/skills/* "$oc_root"/agent/*; do
  [ -L "$l" ] || continue
  case "$(readlink "$l")" in "$repo"/*) ;; *) echo "not from this checkout: $l -> $(readlink "$l")"; stale=1 ;; esac
done
echo "opencode: linked open-pstack + mbb skills and agents into $oc_root"
[ $stale -eq 0 ] || echo "remove the links listed above if they came from the retired pstack repo"
