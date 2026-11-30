# Updating from upstream

This fork (`Moistbobo/open-pstack-mbb`) tracks `ericlitman/open-pstack`. `main` stays mergeable with `upstream/main`. Our changes are the `plugins/mbb/` overlay, the fenced patches listed in `plugins/mbb/patches/patches.json`, and a few shared files. `plugins/mbb/MBB.md` describes the overlay. This file describes how to pull in upstream.

`UPSTREAM.md` is upstream's own record of how it syncs from Cursor's pstack. It does not apply to this process.

## What a sync touches

| Kind | Files | On conflict |
| --- | --- | --- |
| Upstream-owned | everything outside `plugins/mbb/` | Take upstream's side |
| Fenced patches | the `file` of each entry in `patches.json` | Take upstream's side, then rerun `apply` |
| Shared by hand | `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`, `package.json` | Merge both sides: keep upstream's changes and our `mbb` entry or `static` additions |
| Ours | `plugins/mbb/**`, `scripts/mbb-*`, this file | Upstream never touches them |

## Local divergences in upstream code

These edits are TypeScript and generated files, so no fence protects them. Expect a conflict when upstream touches the same lines, and keep our side of each.

| Area | Files | What and why |
| --- | --- | --- |
| OpenCode 2 | `runner/providers/opencode.ts`, `opencode.test.ts`, `fixtures/opencode/models-v2-opencode-go.txt`, `runner/run.test.ts` | Upstream targets OpenCode 1.19.1. OpenCode 2.4.2 rejects `models <provider>`, `--pure`, `--variant` and an uppercase `--log-level`, and routes a run through a shared background service that ignores the lane's config unless it gets `--standalone`. The adapter now lists all models, passes `--standalone` and `--log-level error`, takes the effort as a `#variant` model suffix (`effortIn: "model-id"`), and totals tokens itself when `tokens.total` is absent. |
| OpenCode Go models | `runner/registry/models.ts`, regenerated `references/model-catalog.md` | Four families, `opencode-go/gpt-6-luna`, `deepseek-v4.1-flash`, `glm-5.3-flash` and `qwen3.8-flash`, each with the `default` effort. Their released pairs sit at the end of `RELEASED_PAIRS`, because `registry.test.ts` hashes the first 20. |

After a sync, run `bun runner/registry/render.ts --write` from `plugins/pstack/skills/poteto-mode/scripts` to regenerate the catalog, then the gates. If upstream moves to OpenCode 2 itself, drop our side of the adapter and keep only the registry rows. The preflight fix is a candidate to send upstream.

## Before you start

1. Work from a clean tree. `mbb-sync.sh` refuses to run on a dirty one.
2. Branch off `main`: `git switch -c sync/upstream-YYYY-MM-DD`. The script merges into whatever branch is checked out, and a branch keeps a failed merge off `main`.
3. Read what is coming: `git fetch upstream && git log --oneline HEAD..upstream/main`. Note any change to `registry/models.ts`, `setup-pstack`, `poteto-mode/SKILL.md` or the playbooks, since those hold our fences.

## Run the sync

```sh
scripts/mbb-sync.sh
```

The script runs these steps in order and stops at the first failure:

1. Fetch `upstream` and merge `upstream/main`.
2. `python3 scripts/mbb-patch.py apply` writes each fence, replacing it in place or inserting it before its anchor. It is idempotent.
3. Commit `chore(mbb): reapply overlay after upstream merge` when `apply` changed anything.
4. Run `bun run test`, `bun run typecheck` and `bun run static`. `static` includes `mbb-patch.py check`.

## When it stops

**Merge conflict in a fenced file.** Take upstream's version, then reapply our fence:

```sh
git checkout --theirs <file>
python3 scripts/mbb-patch.py apply
git add <file>
```

Resolve every other conflict by hand, commit, then run the gates yourself:

```sh
bun run test && bun run typecheck && bun run static
```

**Conflict in a shared file.** Edit it by hand. Keep upstream's new content, our `mbb` entry in each marketplace file, and our `static` additions in `package.json`.

**`apply` reports an anchor found 0 or 2+ times.** Upstream moved or renamed the section. Pick a new `before` anchor for that entry in `patches/patches.json`, then rerun `apply`.

**`check` reports a fence that is missing, duplicated or out of date.** Run `apply`. Never edit text inside a fence. Change `patches/<id>.md` and run `apply`.

**`check` reports a skill collision or an `mbb:<name>` reference with no skill.** Upstream added a skill that now shares a name with one of ours, or a skill we reference was removed. Rename or drop ours under `plugins/mbb/skills/`.

**`bun run test` or `typecheck` fails.** Decide whether upstream broke it or our overlay did. Run the same gate on `upstream/main` in a clean checkout. If it fails there too, the failure is upstream's: note it in the PR and do not patch around it.

## After the gates pass

1. Bump `version` in `plugins/mbb/.claude-plugin/plugin.json` and in the `mbb` marketplace entry only when mbb content changed. Claude Code uses these versions to decide whether to update.
2. Merge the sync branch into `main` and push to `origin`.
3. Update the installed plugins. Claude Code loads them from `~/.claude/plugins/cache/`, not from this working tree, so refresh the `open-pstack` marketplace and update `pstack` and `mbb`, then restart.
4. Rerun `/setup-pstack`. A new upstream model catalog can change default models, add kept predecessors, or add roles. Setup normalizes the sheet, proposes any model replacements, re-probes your pairs, writes after your confirmation and runs the smoke panel. Your role map and efforts persist.
5. Exercise one changed behavior from the installed plugin. Pick the cheapest skill the upstream diff touched. Unit tests do not prove the installed plugin loads.

## Rolling back

An unfinished merge: `git merge --abort`. A merged sync that misbehaves: revert the merge commit on `main`, then refresh the installed plugins as above. Your `~/.claude/pstack-models.md` is outside the repo, so a revert does not touch it.
