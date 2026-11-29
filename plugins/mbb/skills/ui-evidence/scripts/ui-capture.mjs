#!/usr/bin/env node
/**
 * Local web UI evidence capture.
 *
 * Builds a web app's production bundle against a local mock API, serves it,
 * loads a route in headless Chromium, and asserts the page renders with zero
 * console errors. Optionally drives the changed UI via an interaction script
 * and captures a screenshot and/or a video of the flow for a PR. Runs entirely
 * on the worktree machine: no deployed URL, no credentials, no network access
 * to the deployed app.
 *
 * Framework-agnostic: it detects the build from package.json (or takes
 * --framework), then serves a static output same-origin with the mocks, or
 * starts a server framework and mocks /api/* via request interception.
 *
 * Usage (run from the WORKTREE root):
 *   node <skill-base-dir>/scripts/ui-capture.mjs [route] \
 *     [--framework <name>] [--build-cmd <cmd>] [--out-dir <dir>] [--serve-cmd <cmd>] \
 *     [--fixtures <file>] [--script <file>] [--screenshot <file>] [--record <file>] [--port <n>]
 *
 *   route         route to load, default '/'
 *   --framework   vite | next | cra | astro | svelte-kit | nuxt | custom
 *   --build-cmd   override the build command (implies custom when alone)
 *   --out-dir     static output directory to serve
 *   --serve-cmd   start a server framework; mocks /api/* in the browser
 *   --fixtures    JSON file mapping "/api/<prefix>" -> body (or "fn: ...")
 *   --script      JS file exporting default async (page) => {...}; drives UI
 *   --screenshot  PNG path to write the final-state screenshot to
 *   --record      video path to write the driven flow to (.webm)
 *   --port        port for the capture, default 9878
 *
 * Exit code 0 = CAPTURE PASS, 1 = CAPTURE FAIL, 2 = not a web repo / setup error.
 */
import { execSync, spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = process.cwd();
const args = process.argv.slice(2);

function flag(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const route = (args.find((a) => !a.startsWith('--')) ?? '/');
const frameworkFlag = flag('--framework', null);
const buildCmdFlag = flag('--build-cmd', null);
const outDirFlag = flag('--out-dir', null);
const serveCmdFlag = flag('--serve-cmd', null);
const fixturesPath = flag('--fixtures', null);
const scriptPath = flag('--script', null);
const screenshotPath = flag('--screenshot', null);
const recordPath = flag('--record', null);
const port = Number(flag('--port', '9878'));

const TEMP_OUT = '.smoke-dist';

function bin(name) {
  return path.join('node_modules', '.bin', name);
}

// Public env vars apps commonly read for the API base. All point at the mock.
const API_BASE_ENV_KEYS = [
  'VITE_API_BASE_URL',
  'PUBLIC_API_BASE_URL',
  'NUXT_PUBLIC_API_BASE_URL',
  'REACT_APP_API_BASE_URL',
  'NEXT_PUBLIC_API_BASE_URL',
  'ASTRO_PUBLIC_API_BASE_URL',
  'SMOKE_API_BASE_URL',
];

function apiEnv(base) {
  return Object.fromEntries(API_BASE_ENV_KEYS.map((k) => [k, base]));
}

// framework -> { kind, dep, out, build(base) }
const FRAMEWORKS = {
  vite: {
    kind: 'static',
    dep: 'vite',
    out: TEMP_OUT,
    build: () => `${bin('vite')} build --outDir ${TEMP_OUT} --emptyOutDir`,
  },
  astro: {
    kind: 'static',
    dep: 'astro',
    out: TEMP_OUT,
    build: () => `${bin('astro')} build --outDir ${TEMP_OUT}`,
  },
  'svelte-kit': {
    kind: 'static',
    dep: '@sveltejs/kit',
    out: 'build',
    build: () => `${bin('vite')} build`,
  },
  nuxt: {
    kind: 'static',
    dep: 'nuxt',
    out: path.join('.output', 'public'),
    build: () => `${bin('nuxt')} generate`,
  },
  cra: {
    kind: 'static',
    dep: 'react-scripts',
    out: 'build',
    build: () => `${bin('react-scripts')} build`,
  },
  next: {
    kind: 'server',
    dep: 'next',
    build: () => `${bin('next')} build`,
    serve: (p) => `${bin('next')} start -p ${p}`,
  },
};

function readPackage() {
  return fs
    .readFile(path.join(ROOT, 'package.json'), 'utf8')
    .then(JSON.parse)
    .catch(() => null);
}

function hasDep(pkg, dep) {
  return Boolean(pkg.dependencies?.[dep] || pkg.devDependencies?.[dep]);
}

function detectFramework(pkg) {
  if (frameworkFlag) return frameworkFlag;
  for (const [name, fw] of Object.entries(FRAMEWORKS)) {
    if (hasDep(pkg, fw.dep)) return name;
  }
  if (buildCmdFlag || serveCmdFlag) return 'custom';
  return null;
}

function loadPlaywright() {
  try {
    return createRequire(path.join(ROOT, 'package.json'))('playwright');
  } catch {
    return null;
  }
}

const DEFAULT_MOCKS = {};

function resolveMock(mocks, url) {
  if (url in mocks) return mocks[url];
  const prefixes = Object.keys(mocks)
    .filter((p) => url.startsWith(p))
    .sort((a, b) => b.length - a.length);
  for (const prefix of prefixes) {
    const mock = mocks[prefix];
    if (typeof mock === 'function') {
      const response = mock(url);
      if (response !== undefined) return response;
      continue;
    }
    return mock;
  }
  return { error: 'not mocked' };
}

async function startMockServer(mocks, serveDir) {
  const server = http.createServer(async (req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    if (url.startsWith('/_vercel/')) {
      if (url.endsWith('.js')) {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end('');
      } else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end('{}');
      }
      return;
    }
    if (url.startsWith('/api/')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/json');
      res.writeHead(200);
      res.end(JSON.stringify(resolveMock(mocks, url)));
      return;
    }
    if (!serveDir) {
      res.writeHead(404);
      res.end('');
      return;
    }
    const filePath = path.join(serveDir, url === '/' ? 'index.html' : url);
    try {
      const stat = await fs.stat(filePath);
      const content = await fs.readFile(stat.isDirectory() ? path.join(filePath, 'index.html') : filePath);
      const contentType =
        {
          '.html': 'text/html',
          '.js': 'application/javascript',
          '.mjs': 'application/javascript',
          '.css': 'text/css',
          '.svg': 'image/svg+xml',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.webp': 'image/webp',
          '.json': 'application/json',
          '.ico': 'image/x-icon',
          '.woff': 'font/woff',
          '.woff2': 'font/woff2',
        }[path.extname(filePath)] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    } catch {
      const html = await fs.readFile(path.join(serveDir, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(html);
    }
  });
  await new Promise((resolve) => server.listen(port, resolve));
  return server;
}

function waitForPort(p, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = http
        .get({ host: 'localhost', port: p, path: '/' }, () => {
          socket.destroy();
          resolve();
        })
        .on('error', () => {
          socket.destroy();
          if (Date.now() > deadline) reject(new Error(`server on port ${p} did not start`));
          else setTimeout(attempt, 300);
        });
    };
    attempt();
  });
}

async function main() {
  const pkg = await readPackage();
  if (!pkg) {
    console.error('FAIL: no package.json in current directory. Run from the worktree root.');
    process.exit(2);
  }

  const framework = detectFramework(pkg);
  if (!framework) {
    console.error('FAIL: no web framework detected. Not a web repo; use the mobile, cli, api, or test-suite verification path.');
    process.exit(2);
  }

  const fw = FRAMEWORKS[framework] ?? { kind: serveCmdFlag ? 'server' : 'static' };
  const kind = serveCmdFlag ? 'server' : fw.kind ?? 'static';
  const outDir = path.resolve(ROOT, outDirFlag ?? fw.out ?? TEMP_OUT);
  const mockBase = `http://localhost:${port}`;
  const appPort = kind === 'server' ? port + 1 : port;
  const appBase = `http://localhost:${appPort}`;

  const playwright = loadPlaywright();
  if (!playwright) {
    console.error('FAIL: `playwright` is not installed in this repo. Install it (e.g. `npm i -D playwright`) or use another verification tier.');
    process.exit(2);
  }

  // 1. Build.
  const buildCmd = buildCmdFlag ?? (fw.build ? fw.build(mockBase) : null);
  if (!buildCmd) {
    console.error(`FAIL: no build command for framework "${framework}". Pass --build-cmd.`);
    process.exit(2);
  }
  console.log(`Building with framework=${framework}: ${buildCmd}`);
  execSync(buildCmd, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...apiEnv(mockBase) } });

  // 2. Serve.
  const mocks = { ...DEFAULT_MOCKS };
  if (fixturesPath) {
    Object.assign(mocks, JSON.parse(await fs.readFile(fixturesPath, 'utf8')));
  }
  const server = await startMockServer(mocks, kind === 'static' ? outDir : null);
  let child = null;
  if (kind === 'server') {
    const serveCmd = serveCmdFlag ?? fw.serve(appPort);
    child = spawn(serveCmd, { cwd: ROOT, shell: true, stdio: 'inherit', env: { ...process.env, ...apiEnv(mockBase), PORT: String(appPort) } });
    await waitForPort(appPort).catch((e) => {
      console.error(`FAIL: ${e.message}`);
      child?.kill();
      server.close();
      process.exit(1);
    });
  }

  // 3. Load the route and assert render + zero console errors.
  const browser = await playwright.chromium.launch({ headless: true });
  const absScreenshot = screenshotPath ? path.resolve(ROOT, screenshotPath) : null;
  const absRecord = recordPath ? path.resolve(ROOT, recordPath) : null;
  if (absScreenshot) await fs.mkdir(path.dirname(absScreenshot), { recursive: true });
  if (absRecord) await fs.mkdir(path.dirname(absRecord), { recursive: true });
  const context = await browser.newContext(
    absRecord ? { recordVideo: { dir: path.dirname(absRecord) } } : {},
  );
  if (kind === 'server') {
    await context.route('**/api/**', async (r) => {
      const url = new URL(r.request().url()).pathname;
      await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resolveMock(mocks, url)) });
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const loc = m.location();
      errors.push(loc?.url ? `${m.text()} @ ${loc.url}:${loc.lineNumber ?? '?'}` : m.text());
    }
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', async (res) => {
    const url = res.url();
    const ct = res.headers()['content-type'] ?? '';
    if (url.includes('/api/') && !ct.includes('application/json')) {
      errors.push(`non-JSON /api response: ${res.status()} ${url} (${ct})`);
    }
    if ((url.endsWith('.js') || url.endsWith('.css') || url.endsWith('.svg') || url.endsWith('.png')) && ct.includes('text/html')) {
      errors.push(`asset served as HTML (SPA fallback leak): ${res.status()} ${url}`);
    }
  });

  let navError = null;
  try {
    await page.goto(appBase + route, { waitUntil: 'load', timeout: 20000 });
  } catch (e) {
    navError = String(e);
  }
  await page.waitForTimeout(2000);

  const title = (await page.title()).trim();
  const rootChildren = await page.evaluate(
    () => document.querySelector('#root, #__next, #app, main')?.children.length ?? 0,
  );
  const bodyLength = (await page.evaluate(() => document.body.innerText)).trim().length;

  let interactionError = null;
  let interactionRan = false;
  if (scriptPath) {
    const abs = path.isAbsolute(scriptPath) ? scriptPath : path.join(ROOT, scriptPath);
    const run = (await import(pathToFileURL(abs).href)).default;
    try {
      await run(page);
      interactionRan = true;
    } catch (e) {
      interactionError = String(e);
    }
  }

  if (absScreenshot) {
    await page.screenshot({ path: absScreenshot, fullPage: true });
  }
  if (absRecord) {
    await page.close();
    const video = page.video();
    if (video) {
      const src = await video.path().catch(() => null);
      await video.saveAs(absRecord);
      if (src && path.resolve(src) !== absRecord) await fs.rm(src, { force: true }).catch(() => {});
    }
  }

  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  child?.kill();
  if (outDir.endsWith(TEMP_OUT) || path.basename(outDir) === TEMP_OUT) {
    await fs.rm(outDir, { recursive: true, force: true }).catch(() => {});
  }

  const ok =
    !navError &&
    title.length > 0 &&
    (rootChildren > 0 || bodyLength > 0) &&
    errors.length === 0 &&
    !interactionError;

  console.log(`framework: ${framework} (${kind})`);
  console.log(`route: ${route}`);
  console.log(`title: ${JSON.stringify(title)}`);
  console.log(`root children: ${rootChildren}`);
  console.log(`console errors: ${errors.length}`);
  errors.slice(0, 10).forEach((e) => console.log(`  - ${e}`));
  if (navError) console.log(`navigation: ${navError}`);
  if (scriptPath) console.log(`interaction script: ${scriptPath} (${interactionRan ? 'ran' : 'loaded'})`);
  if (interactionError) console.log(`interaction: ${interactionError}`);
  if (absScreenshot) console.log(`screenshot: ${path.relative(ROOT, absScreenshot)}`);
  if (absRecord) console.log(`record: ${path.relative(ROOT, absRecord)}`);
  console.log(ok ? 'CAPTURE PASS' : 'CAPTURE FAIL');
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(`CAPTURE FAIL: ${e}`);
  process.exit(1);
});
