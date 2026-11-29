# Base issue template

Use this when the repo has no `.github/ISSUE_TEMPLATE/` and no `.github/ISSUE_TEMPLATE.*` and no `.gitlab/issue_templates/`. The agent fills only the conditional sections that match the ticket type; delete the rest of the conditional sections before pasting.

Mark any detail you cannot resolve with an inline `[NEEDS CLARIFICATION: <question>]` marker. Do not guess silently. Defaults you take where the request is silent go under Assumptions.

```markdown
---
name: Ticket
about: File a bug, feature request, or chore/maintenance task
title: '[CHORE/FEAT/FIX/DOCS/CI/REFACTOR]: '
labels: ''
assignees: ''
---

## Type

- [ ] Bug
- [ ] Feature
- [ ] Chore / maintenance

## What

<!-- Describe the bug, feature, or chore in two to four sentences. Lead with user-visible behavior, not implementation. What is happening or what should be done? -->

## Why (Bug / Feature only)

<!-- Why is this bug worth fixing, or why is this feature needed? -->

## Steps to reproduce (Bug only)

1. Go to '...'
2. Click on '...'
3. Scroll down to '...'
4. See error

## Expected behavior (Bug only)

<!-- What did you expect to happen? -->

## Root cause hypothesis (Bug only)

<!-- The suspected cause and the file:line where it lives. Mark [NEEDS CLARIFICATION: ...] if unknown. -->

## How we verify the fix (Bug only)

<!-- The command, test, or manual check that proves the original symptom is gone. -->

## Environment (Bug only)

- OS / device:
- Browser (if applicable):
- App version / commit (if known):

## User flow / behavior (Feature only)

<!-- How should the feature behave from the user's perspective? If the request covers more than one journey, order them P1, P2, P3 and give each an independent test. -->

## Edge cases (Bug / Feature only)

<!-- One line each. Boundary conditions and error paths the implementation must handle. -->

## Data / API changes (Feature / Chore only)

<!-- Outline any backend, schema, config, or dependency changes. -->

## Previs

<!-- For UI/UX tickets, provide a visual prototype that looks as close as possible to the current app. -->

- [ ] This ticket involves UI/UX.

If checked, generate a self-contained HTML previs that visually matches the current app:

1. Create a single `.html` file with inlined CSS and (optionally) inlined images.
2. Upload it as a secret or public [GitHub Gist](https://gist.github.com).
3. Embed it in the issue using the Hyouji HTML renderer:
   `https://www.hyouji.moe/?gist=https://gist.github.com/<user>/<gist-id>`

**Previs URL:**

## Acceptance criteria

<!-- Numbered Given / When / Then scenarios. Each independently verifiable. The number is the handle the PR and the verifier cite. -->

- **AC-1**: Given <initial state>, When <action>, Then <observable outcome>.
- **AC-2**: Given <initial state>, When <action>, Then <observable outcome>.

## Assumptions

<!-- Defaults taken where the request was silent. Markers are open questions that must resolve. Assumptions are defaults a reader can overturn. -->

- <Assumption, or "None.">

## Constraints / Conformance

<!-- Only when a repo convention materially constrains the work, such as a required library or a no-new-dependency rule. Otherwise delete this section. -->

## Out of scope

<!-- What is explicitly not part of this ticket? Cut speculative "might need" items. Any added layer, abstraction, or dependency is justified here or removed. -->

## Notes

<!-- Any extra context, references, or related issues. -->
```
