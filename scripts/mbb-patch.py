#!/usr/bin/env python3
"""Apply or check the mbb overlay's fenced patches to upstream pstack files.

Each entry in plugins/mbb/patches/patches.json names a target file, a patch body
(plugins/mbb/patches/<id>.md) and an anchor. `apply` writes the body between
`<!-- mbb:begin <id> -->` and `<!-- mbb:end <id> -->`: it replaces the fenced
text when the fence exists, otherwise inserts the fence right before the anchor
(or at the end of the file when the anchor is null). Rerunning it is a no-op.

After an upstream merge that conflicts in a patched file, take upstream's side
of that file and rerun `apply`.

`check` fails when a fence is missing, duplicated, or out of date, when an
`mbb:<skill>` reference names no skill under plugins/mbb/skills/, or when an mbb
skill shares a name with a pstack skill.

    python3 scripts/mbb-patch.py apply
    python3 scripts/mbb-patch.py check
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PATCHES = ROOT / "plugins/mbb/patches"
MBB_SKILLS = ROOT / "plugins/mbb/skills"
PSTACK_SKILLS = ROOT / "plugins/pstack/skills"


def fence(pid, body):
    return f"<!-- mbb:begin {pid} -->\n{body.rstrip()}\n<!-- mbb:end {pid} -->\n"


def fence_re(pid):
    return re.compile(
        rf"<!-- mbb:begin {re.escape(pid)} -->\n.*?<!-- mbb:end {re.escape(pid)} -->\n",
        re.S,
    )


def load():
    entries = json.loads((PATCHES / "patches.json").read_text())
    for e in entries:
        e["body"] = (PATCHES / f"{e['id']}.md").read_text()
    return entries


def apply_one(text, e):
    block = fence(e["id"], e["body"])
    matches = fence_re(e["id"]).findall(text)
    if len(matches) > 1:
        raise SystemExit(f"{e['file']}: fence {e['id']} appears {len(matches)} times; fix by hand")
    if matches:
        return fence_re(e["id"]).sub(lambda _: block, text)
    anchor = e["before"]
    if anchor is None:
        return text.rstrip("\n") + "\n\n" + block
    if text.count(anchor) != 1:
        raise SystemExit(
            f"{e['file']}: anchor {anchor!r} for {e['id']} found {text.count(anchor)} times; "
            "pick a new anchor in patches.json"
        )
    i = text.index(anchor)
    return text[:i] + "\n" + block + text[i:]


def apply():
    for e in load():
        path = ROOT / e["file"]
        before = path.read_text()
        after = apply_one(before, e)
        if after != before:
            path.write_text(after)
            print(f"patched {e['file']} ({e['id']})")


def check():
    errors = []
    for e in load():
        text = (ROOT / e["file"]).read_text()
        found = fence_re(e["id"]).findall(text)
        if len(found) != 1:
            errors.append(f"{e['file']}: fence {e['id']} found {len(found)} times (want 1)")
        elif found[0] != fence(e["id"], e["body"]):
            errors.append(f"{e['file']}: fence {e['id']} differs from patches/{e['id']}.md; run apply")

    mbb = {p.parent.name for p in MBB_SKILLS.glob("*/SKILL.md")}
    pstack = {p.parent.name for p in PSTACK_SKILLS.glob("*/SKILL.md")}
    for name in sorted(mbb & pstack):
        errors.append(f"skill name collision: {name} exists in both mbb and pstack")

    scanned = list((ROOT / "plugins").rglob("*.md"))
    for path in scanned:
        if "node_modules" in path.parts:
            continue
        for ref in re.findall(r"\bmbb:([a-z0-9-]+)", path.read_text()):
            if ref not in mbb and ref not in {"begin", "end"}:
                errors.append(f"{path.relative_to(ROOT)}: mbb:{ref} names no skill in plugins/mbb/skills")

    for err in errors:
        print(err, file=sys.stderr)
    if errors:
        raise SystemExit(1)
    print(f"mbb overlay ok: {len(load())} fences, {len(mbb)} skills")


if __name__ == "__main__":
    {"apply": apply, "check": check}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: sys.exit(__doc__))()
