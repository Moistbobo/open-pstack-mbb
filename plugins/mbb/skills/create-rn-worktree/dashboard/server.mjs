import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index > -1 && index + 1 < process.argv.length ? process.argv[index + 1] : undefined;
}

const PORT = argValue('--port') ? parseInt(argValue('--port'), 10) : 4000;
const BASE_OVERRIDE = argValue('--base');
const REPO_ARG = argValue('--repo');

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Resolve the main checkout for a directory. Uses the common git dir so a
// linked worktree resolves to the checkout that owns it, never to itself.
function mainRepoRoot(startDir) {
  try {
    const common = execSync(
      `git -C "${startDir}" rev-parse --path-format=absolute --git-common-dir`,
      { encoding: 'utf8', timeout: 10000 },
    ).trim();
    return common ? path.dirname(common) : null;
  } catch {
    return null;
  }
}

const REPO_ROOT = mainRepoRoot(REPO_ARG || process.cwd());
if (!REPO_ROOT) {
  console.error(
    `[dashboard] Error: not a git repository (run from a project, or pass --repo <path>)`,
  );
  process.exit(1);
}

const REPO_NAME = path.basename(REPO_ROOT);
const WT_ROOT = path.join(path.dirname(REPO_ROOT), `${REPO_NAME}_worktrees`);
const REGISTRY_PATH = path.join(WT_ROOT, '.create-worktree.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

function detectBaseBranch() {
  if (BASE_OVERRIDE) return BASE_OVERRIDE;
  try {
    const ref = execSync(
      `git -C "${REPO_ROOT}" symbolic-ref --quiet refs/remotes/origin/HEAD`,
      { encoding: 'utf8', timeout: 10000 },
    ).trim();
    if (ref) return ref.replace('refs/remotes/origin/', '');
  } catch {
    // fall through to local branch probing
  }
  for (const candidate of ['main', 'master']) {
    try {
      execSync(`git -C "${REPO_ROOT}" rev-parse --verify --quiet "${candidate}"`, {
        stdio: 'ignore',
        timeout: 10000,
      });
      return candidate;
    } catch {
      // try next
    }
  }
  return 'main';
}

const BASE_BRANCH = detectBaseBranch();

function readRegistry() {
  if (!fs.existsSync(REGISTRY_PATH)) {
    return { version: 1, worktrees: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
  } catch {
    return { version: 1, worktrees: [] };
  }
}

function pruneRegistryOnDisk() {
  const registry = readRegistry();
  const entries = registry.worktrees || [];
  const kept = entries.filter((entry) => fs.existsSync(entry.path));
  if (kept.length === entries.length) return;
  const next = { ...registry, worktrees: kept };
  try {
    fs.writeFileSync(REGISTRY_PATH, JSON.stringify(next, null, 2) + '\n');
  } catch {
    // Non-fatal: dashboard still serves a filtered view for this request.
  }
}

function runGit(worktreePath, args) {
  try {
    return execSync(`git -C "${worktreePath}" ${args}`, {
      encoding: 'utf8',
      timeout: 10000,
    }).trim();
  } catch {
    return null;
  }
}

function countChangedFilesFromBase(worktreePath) {
  const output = runGit(worktreePath, `diff --name-only ${BASE_BRANCH}..HEAD`);
  if (output === null) return null;
  if (output === '') return 0;
  return output.split('\n').length;
}

function daysSinceLastChange(worktreePath) {
  const timestampStr = runGit(worktreePath, 'log -1 --format=%ct');
  if (!timestampStr) return null;
  const timestamp = parseInt(timestampStr, 10) * 1000;
  if (Number.isNaN(timestamp)) return null;
  return Math.floor((Date.now() - timestamp) / (1000 * 60 * 60 * 24));
}

function lastChangeAt(worktreePath) {
  return runGit(worktreePath, 'log -1 --format=%cI');
}

function getBranch(worktreePath) {
  return runGit(worktreePath, 'rev-parse --abbrev-ref HEAD');
}

function isPortActive(port) {
  if (port == null) return false;
  try {
    execSync(`lsof -Pi :${port} -sTCP:LISTEN -t >/dev/null 2>&1`);
    return true;
  } catch {
    return false;
  }
}

function buildWorktreeData() {
  pruneRegistryOnDisk();
  const registry = readRegistry();
  const entries = registry.worktrees || [];
  return entries
    .filter((entry) => fs.existsSync(entry.path))
    .map((entry) => {
      const name = path.basename(entry.path);
      const exists = fs.existsSync(entry.path);
      return {
        name,
        path: entry.path,
        branch: exists ? getBranch(entry.path) : null,
        changedFiles: exists ? countChangedFilesFromBase(entry.path) : null,
        port: entry.port ?? null,
        pid: entry.pid ?? null,
        portActive: exists ? isPortActive(entry.port) : false,
        shared: entry.shared ?? [],
        daysSinceLastChange: exists ? daysSinceLastChange(entry.path) : null,
        lastChangeAt: exists ? lastChangeAt(entry.path) : null,
        exists,
        createdAt: entry.createdAt,
        isMain: false,
      };
    });
}

function serveStatic(filePath, res) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (url.pathname === '/api/worktrees') {
    const data = {
      repo: REPO_NAME,
      repoRoot: REPO_ROOT,
      baseBranch: BASE_BRANCH,
      skillDir: path.dirname(__dirname),
      worktrees: buildWorktreeData(),
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
    return;
  }

  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        repo: REPO_NAME,
        repoRoot: REPO_ROOT,
        baseBranch: BASE_BRANCH,
        wtRoot: WT_ROOT,
      }),
    );
    return;
  }

  const filePath = path.join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : url.pathname);

  fs.stat(filePath, (err, stats) => {
    const target = !err && stats.isDirectory() ? path.join(filePath, 'index.html') : filePath;
    serveStatic(target, res);
  });
});

server.listen(PORT, () => {
  console.log(`Worktree dashboard for ${REPO_NAME} running at http://localhost:${PORT}`);
  console.log(`Repo: ${REPO_ROOT}  Base: ${BASE_BRANCH}`);
});
