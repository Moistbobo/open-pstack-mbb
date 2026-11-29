# Web harness protocol

In the command below, `$UE` is this skill's base directory.

The bundled `scripts/ui-capture.mjs` builds a web app, serves it against a local
mock API, drives a route in headless Chromium, and captures evidence. It runs
entirely on the worktree machine: no deployed URL, no credentials, no network
access to the deployed app.

## Invocation

Run from the worktree root:

```bash
node "$UE/scripts/ui-capture.mjs" [route] \
  [--framework <name>] [--build-cmd <cmd>] [--out-dir <dir>] [--serve-cmd <cmd>] \
  [--fixtures <file>] [--script <file>] [--screenshot <file>] [--record <file>] [--port <n>]
```

- `route` — route to load, default `/`.
- `--framework` — `vite | next | cra | astro | svelte-kit | nuxt | custom`.
- `--build-cmd` — override the build command (implies `custom` when alone).
- `--out-dir` — static output directory to serve.
- `--serve-cmd` — start a server framework; mocks `/api/*` in the browser.
- `--fixtures` — JSON file mapping `"/api/<prefix>"` to a body (or `"fn: ..."`).
- `--script` — JS file exporting `default async (page) => {...}`; drives the UI.
- `--screenshot` — PNG path for the final-state screenshot.
- `--record` — video path (`.webm`) for the driven flow.
- `--port` — port for the capture, default `9878`.

Exit code `0` is pass, `1` is fail, `2` means the repo is not a web app or setup
failed.

## What it does

1. Reads `package.json` and detects the build: an explicit `build` script, or a
   known framework (`vite`, `next`, `react-scripts`, `nuxt`, `svelte-kit`,
   `astro`). `--framework <name>` overrides detection.
2. Builds a production bundle pointed at the local mock API. For Vite it sets
   `VITE_API_BASE_URL`; for other frameworks it sets `SMOKE_API_BASE_URL` and
   any framework-specific public env the profile names.
3. Serves the build plus a mock API on one port (same-origin, so no CORS
   preflight). `/_vercel/*` analytics requests are stubbed so they do not fail
   as parse errors.
4. Loads the route in headless Chromium (Playwright, resolved from the
   worktree's `node_modules`) and asserts: no navigation error, non-empty
   `document.title`, a rendered root (`#root`, `#__next`, `#app`, or non-empty
   `body`), and **zero console errors** (`console` + `pageerror`).
5. If `--script <file>` is given, imports its default async `(page) => {...}`
   export, runs it on the same page, and fails on a throw.
6. Captures `--screenshot` (full page, after the interaction) and `--record`
   (the flow, via Playwright context video) when either is set.
7. Cleans up the build output, prints a report, and exits `0` on pass, `1` on
   fail. Evidence artifacts are kept; build output is not.

The script exits with a clear message when the repo is not a web app or when
Playwright is absent, so it never crashes on the wrong repo type.

## Fixtures

Default mocks are intentionally empty and generic (`/api/*` returns
`{ error: 'not mocked' }` unless a fixture provides it). Pass `--fixtures <file>`
for routes the change needs. The file is a JSON object mapping `/api/<prefix>`
(or an exact path) to a response body, or to a stringified function
`"fn: (url) => {...}"` for dynamic responses. Exact paths win over prefixes;
longer prefixes win over shorter ones.

## Interaction scripts

The render pass alone does not click new UI elements. When a change adds or
changes interactive behavior, write a temporary interaction script and run it
with `--script`.

- Location in the worktree: `scripts/smoke/<n>-<slug>.mjs` (created on demand).
- Shape: an ES module exporting a default async function that receives the
  Playwright `page`:

  ```js
  export default async (page) => {
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByText('created').waitFor({ timeout: 3000 });
  };
  ```

- The script runs on the same local server as the render pass, so `--fixtures`
  still apply. It may click, fill, and assert on text. It must not navigate away
  from the local origin or hit the network.
- The script is a temporary aid for the run, not a repo deliverable. Delete it
  after the run (`rm scripts/smoke/<file>`).
- A thrown error makes the run fail and is printed as `interaction: <error>`.

## Evidence

`--screenshot` writes the final state after the interaction; `--record` writes
the whole flow. For before/after, run once against the base commit and once
against the change, same route and viewport. Write artifacts under
`tmp/ui-evidence/<slug>/` so they are easy to find and attach.
