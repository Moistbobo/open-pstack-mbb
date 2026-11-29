---
name: ui-evidence
description: "Capture visual evidence for a UI/UX change and attach it to the PR. Drives the changed flow on its real surface, saves screenshots and an optional video, then uploads them into the PR with `gh --attach`. Use to prove a UI change, capture before/after screenshots, or record a flow for review. Reusable by queue-drain, the opening-a-pr playbook, and visual-parity."
---

# ui-evidence

Drive a UI change the way a user does, capture proof, and attach that proof to the PR.

In commands below, `$UE` is this skill's base directory (printed when the skill loads); substitute the literal path. Script comments write it `<base>`.

## When to use

- A UI/UX diff needs visual proof before review.
- A reviewer asks for the before/after, or for a recording of the flow.
- Another skill or playbook needs screenshots or a video for a PR: the `queue-drain` verify phase, the **opening-a-pr** playbook, and **visual-parity** all call this.

## Procedure

1. **Run the app.** Use the repo's dev command. For a web app, the bundled script builds and serves a production bundle against a local mock API, so you get a stable URL with no dev server and no network.
2. **Drive the changed flow.** An interaction script for web, `agent-device` for mobile. Both are deterministic, so the run is reproducible.
3. **Capture.** One screenshot per changed state; a video when motion or a multi-step flow is the point. Write artifacts under `tmp/ui-evidence/<slug>/` in the worktree, with a caption for each in `captions.md`.
4. **Attach.** Downscale screenshots first, then upload to the PR with `gh` and let it inline the hosted URL. Put each caption on the line under its media.
5. **Report.** The PR link plus the artifact paths.

## Captions

Write `captions.md` beside the artifacts as you capture, one line per file:

```markdown
- `before.png`: Before: the empty scan list on first launch.
- `after.png`: After: the scanned code appears at the top of the list.
- `flow.webm`: Adding a code with the camera, then the list updating.
```

One or two sentences. Say what the screen shows and which state it is (`before`, `after`, step 2 of 3). Describe the pixels, not the conclusion; the PR body carries the claim. Present tense, no "successfully", no exclamation.

In the PR body or comment, put the caption on the line directly under the media:

```markdown
![After: the scanned code appears at the top of the list](tmp/ui-evidence/<slug>/after.png)

*After: the scanned code appears at the top of the list.*
```

GitHub shows `#alt` text only as accessibility metadata, never as a visible caption, so the line under the image is the caption. Reuse a short clause of the caption as the `#alt` suffix when attaching. Video takes no alt text and still gets the line.

## Web

Run from the worktree root:

```bash
node "$UE/scripts/ui-capture.mjs" /route \
  --script scripts/smoke/<n>-<slug>.mjs \
  --screenshot tmp/ui-evidence/<slug>/after.png \
  --record tmp/ui-evidence/<slug>/flow.webm
```

The script builds, serves, loads the route in headless Chromium, and asserts the page renders with zero console errors. Then it runs the interaction script, takes the screenshot, and writes the video. Exit code 0 is pass, 1 is fail, 2 means not a web repo or a setup error. Pass `--framework <name>` when detection fails and `--fixtures <file>` for `/api` routes the defaults do not cover. `--serve-cmd <cmd>` starts a server framework instead of serving static output.

An interaction script exports a default async function that receives the Playwright `page`:

```js
export default async (page) => {
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByText('created').waitFor({ timeout: 3000 });
};
```

It runs after the render assertions, on the same local server and fixtures. It must not navigate off the local origin. Write it to `scripts/smoke/<n>-<slug>.mjs` (created on demand) and **delete it after the run**. It is a temporary driver, not a repo deliverable. The build output is cleaned up automatically; the screenshot and video are not.

See [references/web-harness.md](references/web-harness.md) for the full flag list, the fixtures format, and the interaction-script protocol.

**Before and after.** Capture the "before" from the base commit or the pre-change branch, then the "after" from the branch under test, same route and viewport. One slide per state if you want to walk a reviewer through a flow.

**Already-running app.** The playwright MCP (`playwright_browser_*` on opencode, `mcp__playwright__browser_*` on Claude Code) can screenshot an app you are driving interactively. Reach for the script when the flow must be reproducible or you need a video, since video capture only works through the script.

## Mobile / RN

Use the **create-rn-worktree** skill to get Metro plus the simulator or emulator. Then drive with `agent-device` when it is installed. Check it with `agent-device doctor --platform android` (or `ios`). It returns a small accessibility snapshot with stable refs, so the flow reduces to `open`, `snapshot`, `press <ref> --settle`, and `screenshot`, which is faster and cheaper than reading a raw UI dump. Fall back to raw `adb` only when `agent-device` is absent, and keep `adb` for device config (`wm size`, `install`, `reverse`). Save screenshots and the recording under `tmp/ui-evidence/<slug>/`.

## Attach to the PR

GitHub stores the uploaded bytes as-is and never resizes server-side, so a 1280×2856 phone screenshot stays that size and renders about 2000 px tall. Downscale to half width before upload; the height follows:

```bash
node "$UE/scripts/downscale.mjs" --out tmp/ui-evidence/<slug>/attach tmp/ui-evidence/<slug>/*.png
```

Attach the printed paths. Keep the full-resolution originals beside them for anyone who needs to zoom into a detail. `--scale <pct>`, `--width <px>`, and `--in-place` (writes `<name>.orig.png` first) are also available.

`gh pr create`, `gh pr edit`, `gh pr comment`, and `gh issue comment` all accept `--attach <path>`. GitHub uploads the file to its CDN and rewrites a matching local Markdown path in the body to the hosted URL, inline. There is no public upload API, so `--attach` is the supported path and no custom uploader is needed.

```bash
gh pr edit <n> --body-file tmp/pr-body.md \
  --attach 'tmp/ui-evidence/<slug>/before.png#before' \
  --attach 'tmp/ui-evidence/<slug>/after.png#after' \
  --attach tmp/ui-evidence/<slug>/flow.webm
```

Add alt text after a `#` on the path. Video takes no alt text. If the PR body already references the same local path, `gh` rewrites it in place instead of appending a second copy, so write the Markdown with local paths and let `--attach` swap in the URLs. Keep the caption line beneath each image; the rewrite touches the path only.

To attach without rewriting the PR body, post a comment instead: `gh pr comment <n> --attach …`. Use this when the repo's PR template owns the body and has no evidence section, so the template stays authoritative.

## Rules

- Never claim or attach media that was not captured.
- Prefer grounded evidence over a polished story. Exercise the real user path, not an internal setter or a test-only endpoint.
- Capture the action and the resulting state, not only the final screen. Verify side effects (a row inserted, a file written, a message sent) alongside what is visible.
- Mock only where a production boundary already isolates the external system.
- Evidence stays in `tmp/ui-evidence/<slug>/` and survives cleanup. Temporary interaction scripts and build output do not.
