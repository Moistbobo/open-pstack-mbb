---
name: authoring-a-ticket
description: Draft a GitHub issue, Linear ticket, or Jira story that follows the repo's issue template (when one exists under .github/ISSUE_TEMPLATE/) or the base template below. Use for "file a ticket", "open an issue", "draft a Jira/Linear ticket", "file a bug", "file a chore", "write a feature ticket", or any request that ends with a body of work to be tracked. For UI/UX tickets, also generate a self-contained HTML previs that matches the current app, upload it as a private GitHub Gist, and embed it via Hyouji.
---

# Authoring a ticket

A ticket is a lightweight spec. It states WHAT and WHY before HOW. The reader should know the type, the change, the reason, the evidence, and what is explicitly out, without scrolling past filler. Write the body so the first reviewer can act on it and the rest of the team can skim it.

## Steps

### 1. Detect the repo's template

Run from the repo root, in order:

1. `ls .github/ISSUE_TEMPLATE/ 2>/dev/null` — multi-template folder.
2. `ls .github/ISSUE_TEMPLATE.* 2>/dev/null` — single-file form.
3. `ls .gitlab/issue_templates/ 2>/dev/null` — GitLab form.
4. If none, use the base template in `references/base-template.md` of this skill.

If multiple templates match the detected folder, ask the user to pick one by filename (one `question` call, one question, the files as options). Don't guess.

If the user specifies a tracker (Linear, Jira, GitHub Issues) and a template format differs from GitHub Markdown, the structural sections (Type, What, Why, Acceptance, Out of scope) carry over; adapt the syntax (Linear and Jira use a different label and checkbox format). Keep section names; rewrite syntax.

**Template precedence.** The repo template is the scaffold; this skill's content requirements are authoritative. Keep the repo's front matter, section names, and order, and append any section this skill requires for the ticket type that the repo template lacks — do not drop a required section just because the repo omits it. Where repo placeholder content conflicts with a skill requirement, keep the heading and replace the body with the skill's content. A repo placeholder never satisfies a skill requirement: for example, the repo's meta-checklist under Acceptance criteria does not substitute for numbered `AC-1` scenarios.

### 2. Classify the type

Read the user's request and pick exactly one. The type drives which conditional sections of the template stay or go.

- **Bug** — a defect to reproduce, root-cause, and fix. Needs Steps to reproduce, Expected behavior, Environment, a Root cause hypothesis, and How we verify the fix.
- **Feature** — new or changed behavior. Needs User flow / behavior and Data / API changes. When the request covers more than one user journey, prioritize the journeys P1, P2, P3. Each must be independently testable so one can ship as a usable slice.
- **Chore / maintenance** — internal work with no user-visible behavior change. Needs Data / API changes only when relevant.
- **Refactor** — behavior-preserving restructure. Subsumes Chore when scope is a code-shape change; treat as Chore + a clear Out of scope that pins the user-visible behavior.
- **Docs** — documentation only. Subsumes Chore.
- **CI** — build, test, or release pipeline. Subsumes Chore.

The title prefix follows the type: `[FIX]`, `[FEAT]`, `[CHORE]`, `[REFACTOR]`, `[DOCS]`, `[CI]`. Use bracketed uppercase.

If the user's request doesn't fit any type, ask. Don't invent a type to avoid the question.

### 3. Gather evidence before writing

A ticket body without citations is a wish. Before drafting, pull:

- **For Bug**: the failing command, the error text, the file:line of the suspect code, the commit or version where it first appeared if known. Run the repro if the workspace supports it; if it doesn't, ask the user for the exact error string.
- **For Feature**: the user flow in plain prose, the data shape (entities, fields, relationships), the API surface if any, the existing patterns in the repo to mimic. Pull at least one file:line citation per "this should look like X" claim.
- **For Chore / Refactor / CI**: the file:line of the current code, the proposed target shape, the migration cost (callers, tests, config). Cite every site that changes.
- **Conventions**: read `AGENTS.md`, `CONTRIBUTING.md`, and the patterns nearest the change. Note any rule that materially constrains the work, such as a required library, a no-new-dependency policy, or a test requirement. This is the ticket's conformance check, and the repo already owns it. Do not author a separate principles file.

**Ambiguity rule.** When a detail is missing, do not guess silently. A soft gap becomes an inline `[NEEDS CLARIFICATION: <specific question>]` marker in the body plus one line in Assumptions. Ask the user a scoped question only when the gap is load-bearing, meaning it blocks the whole ticket. A missing repro for a Bug or a missing user flow for a Feature is load-bearing. Everything the repo can answer, read it there first.

### 4. Draft the body

Use the detected template's section names and order as the scaffold. Add any section this skill requires for the type that the repo template lacks; do not drop a required section because the repo template omits it. Where the repo template's placeholder body conflicts with this skill, keep the heading and replace the body. Fill only the conditional sections that match the type from step 2. Delete the rest of the conditional sections — leaving them as visible empty sections makes the body look unfinished.

Write the What section in two to four sentences. Lead with the user-visible behavior, not the implementation. "The export button ignores filters set in the search bar" beats "The `useExport` hook does not read the URL search params." Keep WHAT and WHY free of HOW. Technology choices belong under Data / API changes or a linked plan, not in the What section.

Write Acceptance criteria as numbered `Given / When / Then` scenarios, `AC-1`, `AC-2`, and so on. Each is independently verifiable and names the state, the action, and the observable outcome. Bad, "Works correctly." Good, "`AC-1` Given `/orders?status=shipped`, When the user clicks Export, Then the CSV contains only shipped orders and the header row order matches the on-screen columns." The number is a handle the verifier and the eventual PR cite.

**Cap at five.** Five is the ceiling, not a target, and three is usually enough. A person cannot review work against ten scenarios, so a long list gets skimmed and stops governing the change. Past five, merge the scenarios that one check proves, push the rest into Edge cases or Out of scope, or ask whether the ticket is really two tickets. Two scenarios that share a Given and a Then are one scenario.

Add an Assumptions section for defaults you took where the request was silent. It pairs with the markers. Markers are open questions that must resolve. Assumptions are reasonable defaults the reader can overturn.

For Bug and Feature, list Edge cases, one line each, so an implementer does not build the happy path only.

Write Out of scope as a short list, each item a noun phrase. "Refactor of the existing CSV writer." "New filter UI." The point is to bound the work so a future reader doesn't expand it. Cut speculative "might need" items rather than listing them. Any added layer, abstraction, or dependency needs a one-line justification in Constraints, or it does not belong in the ticket.

### 5. Previs for UI/UX tickets

When the ticket type is Feature or Bug, and the change touches a rendered surface (any change to a component, page, route, modal, layout, styling, or copy that the user sees), generate a previs.

**5a. Decide if a previs is warranted.** If the change is invisible to a user (a state shape, a refactor, an internal rename, a CI fix), skip the previs. Mark the "This ticket involves UI/UX" box unchecked and leave "Previs URL:" as a single dash.

**5b. Read the existing surface.** Before writing any HTML, the agent reads the current app's rendered surface: routes, components, design tokens, color variables, font stack, spacing scale. Pull from the repo, not from imagination. If the repo is not a UI app (CLI, library, backend), there is no surface to match; skip the previs.

**5c. Generate a single self-contained HTML file.** One `.html` file at `<workdir>/tmp/previs-<ticket-slug>.html`. Inlined CSS. Inlined images as data URIs when small, otherwise `<img src="">` placeholders with a comment naming the asset. Match the repo's design tokens as closely as possible. No external CDNs, no build step, no JavaScript beyond what the surface itself needs to render. The file must open correctly when double-clicked.

**5d. Upload as a private GitHub Gist.** Run `gh gist create --public=false <path>`. If `gh` is not authenticated, fall back: leave the "Previs URL:" as `-` and tell the user to upload manually with the gist path. If `gh` is not installed, the same fallback.

**5e. Embed via Hyouji.** The Previs URL in the ticket is the Hyouji URL, not the raw Gist URL. Format: `https://www.hyouji.moe/?gist=https://gist.github.com/<user>/<gist-id>`.

### 6. Title and labels

The title is `<[TYPE]>: <one-line summary>`. The summary is the user-visible change in plain English, not a paraphrase of the section headers. "Orders CSV export ignores search filters" beats "Fix export filter bug."

Labels follow the repo's convention. If `.github/ISSUE_TEMPLATE/config.yml` declares `labels:`, those are auto-applied and the agent does not duplicate them. If not, the agent suggests up to three labels in the body's "Notes" section for the user to apply; do not file the labels automatically.

### 7. Validate

Before handing the body back:

- The title starts with the bracketed type prefix.
- Every conditional section from the template is either filled or deleted; none are empty.
- Every section this skill requires for the type is present, even where the repo template omitted it. A repo placeholder body never satisfies a skill requirement (e.g. a meta-checklist is not numbered AC scenarios).
- Every claim that touches the code cites a `path:line`.
- No unresolved `[NEEDS CLARIFICATION]` markers remain. Each is either answered or moved to Assumptions with a stated default.
- Acceptance criteria are numbered scenarios, each independently verifiable and testable. No requirement is ambiguous. There are at most five; anything past five is merged or cut.
- Out of scope is non-empty for Feature and Refactor.
- Any repo convention that constrains the work is noted under Constraints / Conformance.
- Any added complexity carries its one-line justification, or it is cut.
- For UI/UX: the Previs URL is either a Hyouji URL or a literal `-` with a reason in Notes.

### 8. Hand-off

Return the ticket body as a single Markdown block, ready to paste. Include the suggested filename (`<type>-<kebab-slug>.md`) at the top in a fenced code block so the user can save it as a draft. Do not file the issue yourself; that's a write to a shared system and the user makes the call.

## Reply format

End with a short list, no preamble:

- **Type.** `<Type>` and the bracketed title prefix.
- **Template.** `repo template at <path>` or `base template (no .github/ISSUE_TEMPLATE found)`.
- **Evidence gaps.** One line per missing field, or "none".
- **Assumptions.** One line per default taken, or "none".
- **Unresolved clarifications.** One line per open marker, or "none".
- **Previs.** `<hyouji url>` or `skipped: <reason>` or `placeholder, gh not authenticated`.
- **Open decisions.** Anything the user still has to choose.
