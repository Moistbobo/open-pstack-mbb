#!/usr/bin/env node
/**
 * Deterministic queue mechanics for queue-drain.
 *
 * GitHub labels are the mutex. The `in-progress` label on an issue means one
 * worker owns it. There is no local lock. `claim` re-reads the issue and
 * refuses if it is already claimed, then flips the labels.
 *
 * The agent owns judgment and subagent dispatch. This script owns the parts
 * that must not drift: the ready filter, the claim, stale-claim recovery,
 * label transitions, artifact paths, and atomic state writes.
 *
 * Usage:
 *   queue.mjs ready [--limit 100] [--human-window 30]
 *   queue.mjs next [--human-window 30]
 *   queue.mjs sweep [--ttl 120]
 *   queue.mjs claim <n> [--branch NAME] [--human-window 30]
 *   queue.mjs paths <n>
 *   queue.mjs inflight <n> [--session ID] [--url URL] [--worktree PATH] [--branch NAME] [--verdict TEXT]
 *   queue.mjs transition <n> <pr-open|needs-human|requeue|in-progress|agent-ready> [--comment TEXT]
 *   queue.mjs fail <n> --reason TEXT [--max 2]
 *   queue.mjs clear <n>
 *   queue.mjs clean <n>
 *   queue.mjs status [--with-queue]
 *   queue.mjs stop
 *   queue.mjs resume
 *
 * Global: --state PATH, --dry-run, --cwd PATH
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STATE_LABELS = ['agent-ready', 'in-progress', 'pr-open', 'needs-human'];
export const BLOCKING_LABELS = ['in-progress', 'pr-open', 'needs-human', 'do-not-pickup'];
export const QUEUE_COMMENT_PREFIXES = [
  'claimed at',
  'requeued:',
  'verify:',
  'pr-open:',
  'needs-human:',
  'failed attempt',
];

const VERB_LABELS = [
  ['fix', ['bug', 'bugfix', 'fix', 'regression']],
  ['feat', ['feature', 'enhancement', 'feat']],
  ['docs', ['docs', 'documentation']],
  ['test', ['test', 'tests', 'testing']],
  ['ci', ['ci', 'build']],
  ['perf', ['perf', 'performance']],
  ['refactor', ['refactor', 'tech-debt', 'tech debt']],
  ['chore', ['chore', 'maintenance']],
];

const VERB_TITLE = [
  [/^(fix|bug|repair|correct)\b/, 'fix'],
  [/^(add|implement|create|introduce|support|allow)\b/, 'feat'],
  [/^(refactor|restructure|extract|rename|move|split|simplify)\b/, 'refactor'],
  [/^(document|docs?|readme)\b/, 'docs'],
  [/^(test|tests?|testing)\b/, 'test'],
  [/^(ci|build|release|deploy)\b/, 'ci'],
  [/^(perf|performance|optimize|speed)\b/, 'perf'],
];

const TITLE_PREFIX = /^\s*\[?(feat|feature|fix|bug|bugfix|docs?|documentation|tests?|testing|ci|build|release|deploy|perf|performance|refactor|restructure|chore|maintenance|style)\]?\s*[:\-]\s*/i;

const PREFIX_VERB = {
  feat: 'feat',
  feature: 'feat',
  fix: 'fix',
  bug: 'fix',
  bugfix: 'fix',
  doc: 'docs',
  docs: 'docs',
  documentation: 'docs',
  test: 'test',
  tests: 'test',
  testing: 'test',
  ci: 'ci',
  build: 'ci',
  release: 'ci',
  deploy: 'ci',
  perf: 'perf',
  performance: 'perf',
  refactor: 'refactor',
  restructure: 'refactor',
  chore: 'chore',
  maintenance: 'chore',
  style: 'chore',
};

export function transitionFor(target) {
  if (target === 'requeue') {
    return {
      add: ['agent-ready'],
      remove: ['in-progress', 'pr-open', 'needs-human'],
    };
  }
  if (!STATE_LABELS.includes(target)) {
    throw new Error(`unknown target "${target}"; expected requeue or ${STATE_LABELS.join(', ')}`);
  }
  return {
    add: [target],
    remove: STATE_LABELS.filter((label) => label !== target),
  };
}

export function labelNames(issue) {
  return (issue.labels ?? []).map((label) => (typeof label === 'string' ? label : label.name));
}

export function isQueueComment(body = '') {
  const text = body.trimStart();
  return QUEUE_COMMENT_PREFIXES.some((prefix) => text.startsWith(prefix));
}

export function hasRecentHumanComment(comments = [], now = new Date(), windowMinutes = 30) {
  const cutoff = now.getTime() - windowMinutes * 60_000;
  return comments.some((comment) => {
    if (isQueueComment(comment.body)) return false;
    const at = new Date(comment.createdAt).getTime();
    return Number.isFinite(at) && at >= cutoff;
  });
}

export function isReady(issue, { now = new Date(), humanWindowMinutes = 30 } = {}) {
  const labels = new Set(labelNames(issue));
  if (!labels.has('agent-ready')) return false;
  if (BLOCKING_LABELS.some((label) => labels.has(label))) return false;
  return !hasRecentHumanComment(issue.comments, now, humanWindowMinutes);
}

export function readyIssues(issues, options = {}) {
  return issues
    .filter((issue) => isReady(issue, options))
    .sort((a, b) => a.number - b.number)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      url: issue.url ?? null,
    }));
}

export function claimedAt(comments = []) {
  let latest = null;
  for (const comment of comments) {
    const match = /^claimed at (\S+)/.exec((comment.body ?? '').trim());
    if (!match) continue;
    const at = new Date(match[1]);
    if (Number.isNaN(at.getTime())) continue;
    if (!latest || at > latest) latest = at;
  }
  return latest;
}

export function isStaleClaim(issue, { now = new Date(), ttlMinutes = 120 } = {}) {
  const labels = new Set(labelNames(issue));
  if (!labels.has('in-progress')) return false;
  const at = claimedAt(issue.comments);
  if (!at) return true;
  return now.getTime() - at.getTime() > ttlMinutes * 60_000;
}

export function emptyState() {
  return {
    profile: {},
    inFlight: {},
    lastTick: null,
    lastError: null,
    attempts: {},
    consecutiveFailures: 0,
    stopping: false,
  };
}

export function repoRoot(cwd = process.cwd()) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return cwd;
  }
}

export function queueDir(root) {
  const legacy = join(root, '.opencode/queue-drain');
  const current = join(root, '.pstack/queue-drain');
  return !existsSync(join(current, 'state.json')) && existsSync(join(legacy, 'state.json'))
    ? legacy
    : current;
}

export function defaultStatePath(cwd = process.cwd()) {
  return join(queueDir(repoRoot(cwd)), 'state.json');
}

export function loadState(path) {
  if (!existsSync(path)) return emptyState();
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  return { ...emptyState(), ...parsed };
}

export function saveState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(tmp, path);
}

export function slugifyTitle(title = '', maxLength = 50) {
  const words = String(title)
    .replace(TITLE_PREFIX, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 20);
  const picked = [];
  for (const word of words) {
    const candidate = [...picked, word].join('-');
    if (candidate.length > maxLength) break;
    picked.push(word);
  }
  if (picked.length === 0 && words.length > 0) {
    picked.push(words[0].slice(0, maxLength));
  }
  const slug = picked.join('-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return slug || 'ticket';
}

export function inferVerb(issue) {
  const rawTitle = String(issue.title ?? '');
  const prefix = TITLE_PREFIX.exec(rawTitle);
  if (prefix) {
    const verb = PREFIX_VERB[prefix[1].toLowerCase()];
    if (verb) return verb;
  }
  const labels = labelNames(issue).map((label) => label.toLowerCase());
  for (const [verb, names] of VERB_LABELS) {
    if (labels.some((label) => names.includes(label))) return verb;
  }
  const title = rawTitle.toLowerCase();
  for (const [pattern, verb] of VERB_TITLE) {
    if (pattern.test(title)) return verb;
  }
  return 'chore';
}

export function deriveTicket(issue, repo, root = process.cwd()) {
  const verb = inferVerb(issue);
  const slug = slugifyTitle(issue.title);
  const number = issue.number;
  const branch = `${verb}/${number}/${slug}`;
  const folder = `${number}-${verb}-${slug}`;
  const [owner, name] = String(repo).split('/');
  const relativeDir = join(relative(root, queueDir(root)), 'artifacts', owner ?? 'unknown', name ?? 'repo', folder);
  return {
    number,
    title: issue.title,
    url: issue.url ?? `https://github.com/${repo}/issues/${number}`,
    repo,
    verb,
    slug,
    branch,
    folder,
    relativeDir,
    dir: resolve(root, relativeDir),
  };
}

export function artifactPaths(dir) {
  const path = (name) => join(dir, name);
  return {
    dir,
    meta: path('meta.json'),
    plan: path('plan.md'),
    implement: path('implement.md'),
    verify: path('verify.md'),
    pr: path('pr.md'),
    evidence: path('evidence'),
  };
}

export function readMeta(dir) {
  const file = join(dir, 'meta.json');
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function writeMeta(dir, meta) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'meta.json');
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(meta, null, 2)}\n`);
  renameSync(tmp, file);
}

const BOOLEAN_FLAGS = new Set(['dry-run', 'with-queue', 'help']);

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const key = arg.slice(2);
    if (BOOLEAN_FLAGS.has(key)) {
      flags[key] = true;
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }
  return { flags, positional };
}

function numberFlag(value, fallback) {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`expected a number, got "${value}"`);
  return parsed;
}

function requirePositional(positional, count, usage) {
  if (positional.length < count) throw new Error(`usage: ${usage}`);
}

function issueNumber(value, usage) {
  const issue = Number(value);
  if (!Number.isInteger(issue) || issue <= 0) throw new Error(`usage: ${usage}`);
  return issue;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function isRateLimitError(message = '') {
  return /rate limit|429|secondary rate/i.test(message);
}

function defaultGh(cwd) {
  return (args) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return execFileSync('gh', args, { encoding: 'utf8', cwd });
      } catch (error) {
        const text = `${error.stderr ?? ''}\n${error.stdout ?? ''}\n${error.message ?? ''}`;
        if (attempt < 2 && isRateLimitError(text)) {
          sleep(2000 * 2 ** attempt);
          continue;
        }
        const stderr = String(error.stderr ?? '').trim();
        throw new Error(stderr || error.message);
      }
    }
    return '';
  };
}

export function createCli({
  cwd = process.cwd(),
  dryRun = false,
  ghRunner,
} = {}) {
  const gh = ghRunner ?? defaultGh(cwd);
  const dryRunActions = [];
  let activeDryRun = dryRun;
  const mutate = (args) => {
    if (activeDryRun) {
      dryRunActions.push(`gh ${args.join(' ')}`);
      return '';
    }
    return gh(args);
  };
  const json = (args) => JSON.parse(gh(args));
  const comment = (issue, body) => mutate(['issue', 'comment', String(issue), '--body', body]);
  const now = () => new Date();

  const applyTransition = (issue, target, body) => {
    const { add, remove } = transitionFor(target);
    const args = ['issue', 'edit', String(issue)];
    for (const label of add) args.push('--add-label', label);
    for (const label of remove) args.push('--remove-label', label);
    mutate(args);
    if (body) comment(issue, body);
    return { add, remove };
  };

  const detectRepo = () => {
    const data = json(['repo', 'view', '--json', 'nameWithOwner']);
    if (!data.nameWithOwner) throw new Error('could not detect the GitHub repo; is gh authenticated?');
    return data.nameWithOwner;
  };

  const loadIssue = (n) => json([
    'issue', 'view', String(n),
    '--json', 'number,title,url,state,labels,comments',
  ]);

  const commands = {
    ready(flags, positional, statePath) {
      const limit = numberFlag(flags.limit, 100);
      const humanWindow = numberFlag(flags['human-window'], 30);
      const issues = json([
        'issue', 'list', '--label', 'agent-ready', '--state', 'open',
        '--json', 'number,title,url,updatedAt,labels,comments',
        '--limit', String(limit),
      ]);
      return readyIssues(issues, { now: now(), humanWindowMinutes: humanWindow });
    },

    next(flags) {
      const humanWindow = numberFlag(flags['human-window'], 30);
      const issues = json([
        'issue', 'list', '--label', 'agent-ready', '--state', 'open',
        '--json', 'number,title,url,updatedAt,labels,comments',
        '--limit', '100',
      ]);
      return readyIssues(issues, { now: now(), humanWindowMinutes: humanWindow })[0] ?? null;
    },

    sweep(flags, positional, statePath) {
      const ttl = numberFlag(flags.ttl, 120);
      const issues = json([
        'issue', 'list', '--label', 'in-progress', '--state', 'open',
        '--json', 'number,labels,comments', '--limit', '100',
      ]);
      const stale = issues.filter((issue) => isStaleClaim(issue, { now: now(), ttlMinutes: ttl }));
      const state = loadState(statePath);
      for (const issue of stale) {
        applyTransition(issue.number, 'requeue', `requeued: claim expired at ${now().toISOString()}`);
        delete state.inFlight[issue.number];
      }
      if (!activeDryRun && stale.length) saveState(statePath, state);
      return { swept: stale.map((issue) => issue.number) };
    },

    claim(flags, positional, statePath) {
      requirePositional(positional, 2, 'queue.mjs claim <n>');
      const issue = issueNumber(positional[1], 'queue.mjs claim <n>');
      const humanWindow = numberFlag(flags['human-window'], 30);
      const state = loadState(statePath);
      const repo = state.profile.repo ?? detectRepo();
      const data = loadIssue(issue);
      const labels = new Set(labelNames(data));
      const at = now().toISOString();

      if (data.state !== 'OPEN') throw new Error(`issue ${issue} is not open`);
      if (!labels.has('agent-ready')) throw new Error(`issue ${issue} is not agent-ready`);
      const blockers = BLOCKING_LABELS.filter((label) => labels.has(label));
      if (blockers.length) {
        throw new Error(`issue ${issue} is already claimed (labels: ${blockers.join(', ')})`);
      }
      if (hasRecentHumanComment(data.comments ?? [], now(), humanWindow)) {
        throw new Error(`issue ${issue} has a human comment in the last ${humanWindow} minutes`);
      }

      const ticket = deriveTicket(data, repo, repoRoot(cwd));
      const meta = {
        number: ticket.number,
        title: ticket.title,
        url: ticket.url,
        repo: ticket.repo,
        branch: typeof flags.branch === 'string' ? flags.branch : ticket.branch,
        dir: ticket.dir,
        relativeDir: ticket.relativeDir,
        createdAt: at,
        worktree: null,
        verdict: null,
      };
      const branch = meta.branch;
      const body = `claimed at ${at} by queue-drain worker`;

      if (activeDryRun) {
        applyTransition(issue, 'in-progress', body);
        return { ...ticket, branch, dryRun: true };
      }

      const created = !existsSync(ticket.dir);
      writeMeta(ticket.dir, meta);
      try {
        applyTransition(issue, 'in-progress', body);
      } catch (error) {
        if (created) rmSync(ticket.dir, { recursive: true, force: true });
        throw error;
      }

      state.profile.repo = repo;
      state.inFlight[issue] = {
        startedAt: at,
        sessionId: null,
        url: ticket.url,
        branch,
        dir: ticket.dir,
        relativeDir: ticket.relativeDir,
        worktree: null,
        verdict: null,
      };
      state.lastTick = at;
      saveState(statePath, state);

      return { ...ticket, branch, dir: ticket.dir, relativeDir: ticket.relativeDir };
    },

    paths(flags, positional, statePath) {
      requirePositional(positional, 2, 'queue.mjs paths <n>');
      const issue = issueNumber(positional[1], 'queue.mjs paths <n>');
      const state = loadState(statePath);
      const entry = state.inFlight[issue];
      let dir = entry?.dir;
      let branch = entry?.branch;
      if (!dir) {
        const repo = state.profile.repo ?? detectRepo();
        const data = loadIssue(issue);
        const ticket = deriveTicket(data, repo, repoRoot(cwd));
        dir = ticket.dir;
        branch = ticket.branch;
      }
      return { ...artifactPaths(dir), branch };
    },

    inflight(flags, positional, statePath) {
      requirePositional(positional, 2, 'queue.mjs inflight <n> [--session ID] [--url URL] [--worktree PATH] [--branch NAME] [--verdict TEXT]');
      const issue = issueNumber(positional[1], 'queue.mjs inflight <n>');
      const state = loadState(statePath);
      const entry = state.inFlight[issue] ?? { startedAt: now().toISOString() };
      if (typeof flags.session === 'string') entry.sessionId = flags.session;
      if (typeof flags.url === 'string') entry.url = flags.url;
      if (typeof flags.worktree === 'string') entry.worktree = flags.worktree;
      if (typeof flags.branch === 'string') entry.branch = flags.branch;
      if (typeof flags.verdict === 'string') entry.verdict = flags.verdict;
      state.inFlight[issue] = entry;
      state.lastTick = now().toISOString();
      saveState(statePath, state);
      if (entry.dir && existsSync(entry.dir)) {
        const meta = readMeta(entry.dir) ?? {};
        writeMeta(entry.dir, {
          ...meta,
          worktree: entry.worktree ?? meta.worktree ?? null,
          branch: entry.branch ?? meta.branch ?? null,
          verdict: entry.verdict ?? meta.verdict ?? null,
        });
      }
      return entry;
    },

    transition(flags, positional, statePath) {
      requirePositional(positional, 3, 'queue.mjs transition <n> <target> [--comment TEXT]');
      const issue = issueNumber(positional[1], 'queue.mjs transition <n> <target> [--comment TEXT]');
      const target = positional[2];
      const result = applyTransition(issue, target, typeof flags.comment === 'string' ? flags.comment : undefined);
      const state = loadState(statePath);
      if (target === 'pr-open') {
        delete state.attempts[issue];
        state.consecutiveFailures = 0;
      }
      state.lastTick = now().toISOString();
      saveState(statePath, state);
      return { number: issue, target, ...result };
    },

    fail(flags, positional, statePath) {
      requirePositional(positional, 2, 'queue.mjs fail <n> --reason TEXT [--max 2]');
      const issue = issueNumber(positional[1], 'queue.mjs fail <n> --reason TEXT [--max 2]');
      const max = numberFlag(flags.max, 2);
      const reason = typeof flags.reason === 'string' ? flags.reason : 'unknown failure';
      const state = loadState(statePath);
      const attempts = (state.attempts[issue] ?? 0) + 1;
      state.attempts[issue] = attempts;
      state.consecutiveFailures = (state.consecutiveFailures ?? 0) + 1;
      const abort = state.consecutiveFailures >= 3;

      let action;
      if (attempts < max) {
        applyTransition(issue, 'requeue', `failed attempt ${attempts}/${max}: ${reason}`);
        action = 'requeued';
      } else {
        applyTransition(issue, 'needs-human', `needs-human: ${reason} (after ${attempts} attempts)`);
        action = 'needs-human';
      }
      delete state.inFlight[issue];
      state.lastError = reason;
      state.lastTick = now().toISOString();
      saveState(statePath, state);
      return { number: issue, attempts, max, action, consecutiveFailures: state.consecutiveFailures, abort };
    },

    clear(flags, positional, statePath) {
      requirePositional(positional, 2, 'queue.mjs clear <n>');
      const issue = issueNumber(positional[1], 'queue.mjs clear <n>');
      const state = loadState(statePath);
      delete state.inFlight[issue];
      saveState(statePath, state);
      return { cleared: issue };
    },

    clean(flags, positional, statePath) {
      requirePositional(positional, 2, 'queue.mjs clean <n>');
      const issue = issueNumber(positional[1], 'queue.mjs clean <n>');
      const state = loadState(statePath);
      if (state.inFlight[issue]) {
        throw new Error(`issue ${issue} is in flight; transition or clear it before cleaning`);
      }
      const repo = state.profile.repo ?? detectRepo();
      const data = loadIssue(issue);
      const ticket = deriveTicket(data, repo, repoRoot(cwd));
      if (activeDryRun) return { dryRun: true, wouldRemove: ticket.dir };
      rmSync(ticket.dir, { recursive: true, force: true });
      return { cleaned: ticket.dir };
    },

    status(flags, positional, statePath) {
      const state = loadState(statePath);
      const summary = {
        profile: state.profile,
        stopping: state.stopping,
        lastTick: state.lastTick,
        lastError: state.lastError,
        consecutiveFailures: state.consecutiveFailures,
        inFlight: state.inFlight,
        attempts: state.attempts,
      };
      if (flags['with-queue']) {
        const issues = json([
          'issue', 'list', '--label', 'agent-ready', '--state', 'open',
          '--json', 'number,title,url,labels,comments', '--limit', '100',
        ]);
        const ready = readyIssues(issues, { now: now() });
        summary.ready = { count: ready.length, lowest: ready[0]?.number ?? null };
      }
      return summary;
    },

    stop(flags, positional, statePath) {
      const state = loadState(statePath);
      state.stopping = true;
      saveState(statePath, state);
      return { stopping: true };
    },

    resume(flags, positional, statePath) {
      const state = loadState(statePath);
      state.stopping = false;
      saveState(statePath, state);
      return { stopping: false };
    },

    help() {
      return {
        usage: [
          'queue.mjs ready [--limit 100] [--human-window 30]',
          'queue.mjs next [--human-window 30]',
          'queue.mjs sweep [--ttl 120]',
          'queue.mjs claim <n> [--branch NAME] [--human-window 30]',
          'queue.mjs paths <n>',
          'queue.mjs inflight <n> [--session ID] [--url URL] [--worktree PATH] [--branch NAME] [--verdict TEXT]',
          'queue.mjs transition <n> <pr-open|needs-human|requeue|in-progress|agent-ready> [--comment TEXT]',
          'queue.mjs fail <n> --reason TEXT [--max 2]',
          'queue.mjs clear <n>',
          'queue.mjs clean <n>',
          'queue.mjs status [--with-queue]',
          'queue.mjs stop',
          'queue.mjs resume',
        ],
      };
    },
  };

  return (argv) => {
    dryRunActions.length = 0;
    const { flags, positional } = parseArgs(argv);
    activeDryRun = dryRun || flags['dry-run'] === true;
    const command = commands[positional[0]];
    if (!command) {
      throw new Error(
        `unknown command "${positional[0] ?? ''}"; expected ${Object.keys(commands).join(', ')}`,
      );
    }
    const statePath = flags.state
      ? resolve(cwd, String(flags.state))
      : defaultStatePath(cwd);
    const result = command(flags, positional, statePath);
    if (activeDryRun && result && typeof result === 'object' && !Array.isArray(result)) {
      return { ...result, actions: [...dryRunActions] };
    }
    return result;
  };
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const cwdFlag = argv.indexOf('--cwd');
  const cwd = cwdFlag === -1 ? process.cwd() : resolve(argv[cwdFlag + 1]);
  try {
    const result = createCli({ cwd, dryRun })(argv);
    if (result !== undefined) console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
