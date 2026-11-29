---
name: principle-follow-repo-conventions
description: "Apply before producing anything the repo may have rules for (commits, branches, PRs, style, tests, deps, structure). Discover the repo's conventions from local evidence and follow them over your defaults. The repo is ground truth; do not guess or reuse another project's habits."
user-invocable: false
---

# Follow Repo Conventions

Discover the repo's conventions before you produce anything it may have rules for, and follow them over your own defaults.

**Why:** Repos enforce conventions in CI and reviewers reject deviations. Your defaults and habits are not evidence of this repo's rules. Guessing costs a rejected commit, PR, or review round.

**Pattern:**
1. Discover before you produce. Read the local sources in this order.
   - `CONTRIBUTING.md`
   - `AGENTS.md`, `CLAUDE.md`, `README`
   - Machine-enforced config (`.editorconfig`, linters, formatters, `tsconfig`, CI workflows)
   - The nearest existing examples of the exact artifact you are about to make (recent commit subjects, merged PR titles, neighboring files)
2. Machine-enforced rules win. A lint or CI check defines what actually passes.
3. A **stated rule** beats your default and beats a pstack skill's example. A stated rule is a written instruction (CONTRIBUTING.md, AGENTS.md, a template, a commitlint/CI config). On conflict, follow the repo and state the conflict.
4. **Examples are evidence, not a rule.** Adopt an observed convention only when the examples show a deliberate, consistent pattern: many commits (roughly ten or more), applied to comparable changes, with a shared shape. A repo whose only commits are `Initial commit`, `Set up …`, `wip`, or a single dependency bump has **no** commit convention. Never let a few housekeeping commits override step 5.
5. When the repo states no rule and the examples do not establish one, fall back to **Conventional Commits** (https://www.conventionalcommits.org/en/v1.0.0/#summary) for commit messages and PR titles (`type(scope): subject`, e.g. `feat(ui): add dark mode`). For every other surface, pick a sane default and say which you used.
6. When a convention does apply, match it exactly: scope tags, capitalization, ordering, file layout, test structure.

**Anti-patterns:**
- Inventing a `feat:` prefix, or a legacy `[TAG]:` prefix, the repo does not use
- Replaying your trained example instead of the repo's
- Copying a sibling repo's convention
- Treating a couple of bare housekeeping commits (`Initial commit`, `Set up …`) as the repo's convention instead of using the Conventional Commits fallback
- Trusting a stale memory of the repo instead of reading it now

The `queue-drain` skill implements the commit and PR half as tiered discovery (CONTRIBUTING.md, then the branch-aware PR template, then past merged PRs).
