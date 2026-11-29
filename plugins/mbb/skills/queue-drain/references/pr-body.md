# PR body rules (a subagent-safe extract of `opening-a-pr`)

This file owns only the PR body, title, and evidence rules for the queue. The
full **opening-a-pr** playbook lives at
`playbooks/opening-a-pr.md` in the `pstack:poteto-mode` skill. The queue does not
follow it verbatim because a depth-1 subagent cannot spawn `comment-sicko`, and
the parent opens the PR.

## Excluded steps and where they run

| Step | Runs where |
|---|---|
| `unslop` on the body | PR finisher. |
| `/no-comments` | Skipped in v1. The phase subagents cannot spawn `comment-sicko`. The implementer is told to avoid narrating comments, and the verifier reviews the diff. |
| `gh pr create` and `--attach` | Main session, after the PR finisher returns. |
| `babysit` | Not run by the queue. PRs sit until a human acts. |

## Title

Follow the repo's stated rule from the plan's tiered discovery. When no rule
exists, use Conventional Commits (`type(scope): subject`) and gate it with
`conventional-commit.mjs`. The title is returned by the PR finisher and passed
to `gh pr create --title`.

## Body

- The repo's PR template is authoritative. Fill every section. Keep a heading
  and state why when it does not apply.
- With no template, do not add `## Summary` or `## Test plan` boilerplate to a
  small PR. Do add `## How to test`.
- Lead with `CLOSES: <issue-url>`. Put it at the top of the body, not at the
  end.
- Verification claims come from `<dir>/verify.md`. Do not claim a check that
  did not run.
- Risk comes from the plan. Scope bullets come from the diff.
- Evidence references use the local paths under `<dir>/evidence/`. The parent
  passes them to `gh pr create --attach` so GitHub rewrites them to hosted URLs.
  Before attaching, downscale screenshots with
  `node "<skills-root>/ui-evidence/scripts/downscale.mjs" --in-place <files>`;
  GitHub never resizes, so an upload is as large as the file on disk.
  When the template has no evidence section, the parent posts them with
  `gh pr comment --attach` instead.
- Put a caption on the line directly under every image or video, taken from the
  table in `<dir>/verify.md`. One or two sentences: what the screen shows and
  which state it is. Italicize it with `*…*`. The `#alt` text from `--attach` is
  accessibility metadata and never renders as a caption, so it does not replace
  this line. Video has no alt text and still gets the line. Do not write a
  caption for media that was not captured.
- Load **unslop** before writing the final body. Keep the facts; cut the tells.

## Evidence

Capture proof when the diff changes a rendered surface. Put the media in the
template's evidence section when one exists, otherwise attach it as a PR
comment. Skip it only when the change has no rendered surface, and say why.
Never attach media that was not captured.
