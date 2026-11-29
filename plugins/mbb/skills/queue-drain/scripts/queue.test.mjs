import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  artifactPaths,
  claimedAt,
  createCli,
  defaultStatePath,
  deriveTicket,
  hasRecentHumanComment,
  inferVerb,
  isQueueComment,
  isRateLimitError,
  isReady,
  isStaleClaim,
  loadState,
  readyIssues,
  saveState,
  slugifyTitle,
  transitionFor,
} from './queue.mjs';

const labels = (...names) => names.map((name) => ({ name }));

const issue = (overrides = {}) => ({
  number: 1,
  title: 'Add a thing',
  url: 'https://github.com/acme/web/issues/1',
  state: 'OPEN',
  labels: labels('agent-ready'),
  comments: [],
  ...overrides,
});

function makeGh(seed) {
  const issues = new Map(seed.map((item) => [item.number, structuredClone(item)]));
  const calls = [];
  const runner = (args) => {
    calls.push(args.join(' '));
    if (args[0] === 'repo' && args[1] === 'view') {
      return JSON.stringify({ nameWithOwner: 'acme/web' });
    }
    if (args[0] === 'issue' && args[1] === 'list') {
      const labelIndex = args.indexOf('--label');
      const label = labelIndex === -1 ? null : args[labelIndex + 1];
      const list = [...issues.values()].filter(
        (item) => !label || item.labels.some((entry) => entry.name === label),
      );
      return JSON.stringify(list);
    }
    if (args[0] === 'issue' && args[1] === 'view') {
      const item = issues.get(Number(args[2]));
      if (!item) throw new Error(`no issue ${args[2]}`);
      return JSON.stringify(item);
    }
    if (args[0] === 'issue' && args[1] === 'edit') {
      const item = issues.get(Number(args[2]));
      if (!item) throw new Error(`no issue ${args[2]}`);
      for (let i = 3; i < args.length; i += 1) {
        if (args[i] === '--add-label') {
          const name = args[i + 1];
          if (!item.labels.some((entry) => entry.name === name)) item.labels.push({ name });
          i += 1;
        } else if (args[i] === '--remove-label') {
          const name = args[i + 1];
          item.labels = item.labels.filter((entry) => entry.name !== name);
          i += 1;
        }
      }
      return '';
    }
    if (args[0] === 'issue' && args[1] === 'comment') {
      const item = issues.get(Number(args[2]));
      const body = args[args.indexOf('--body') + 1];
      item.comments.push({ body, createdAt: new Date().toISOString() });
      return '';
    }
    throw new Error(`unexpected gh ${args.join(' ')}`);
  };
  return { runner, calls, issues };
}

function setup(seed) {
  const cwd = mkdtempSync(join(tmpdir(), 'queue-drain-'));
  const fake = makeGh(seed);
  const cli = createCli({ cwd, ghRunner: fake.runner });
  return {
    cwd,
    fake,
    cli,
    statePath: join(cwd, '.pstack/queue-drain/state.json'),
    cleanup: () => rmSync(cwd, { recursive: true, force: true }),
  };
}

test('claim keeps exactly one state label and never touches do-not-pickup', () => {
  assert.deepEqual(transitionFor('in-progress'), {
    add: ['in-progress'],
    remove: ['agent-ready', 'pr-open', 'needs-human'],
  });
});

test('pr-open strips agent-ready and in-progress', () => {
  assert.deepEqual(transitionFor('pr-open'), {
    add: ['pr-open'],
    remove: ['agent-ready', 'in-progress', 'needs-human'],
  });
});

test('requeue restores agent-ready and clears the other state labels', () => {
  assert.deepEqual(transitionFor('requeue'), {
    add: ['agent-ready'],
    remove: ['in-progress', 'pr-open', 'needs-human'],
  });
});

test('an unknown transition target throws', () => {
  assert.throws(() => transitionFor('merged'));
});

test('a plain agent-ready issue is ready', () => {
  assert.equal(isReady(issue()), true);
});

test('each blocking label removes the issue from the ready pool', () => {
  for (const blocker of ['in-progress', 'pr-open', 'needs-human', 'do-not-pickup']) {
    assert.equal(isReady(issue({ labels: labels('agent-ready', blocker) })), false);
  }
});

test('a recent human comment removes the issue from the ready pool', () => {
  const now = new Date('2026-01-01T12:00:00Z');
  const recent = { body: 'hold on', createdAt: '2026-01-01T11:45:00Z' };
  assert.equal(isReady(issue({ comments: [recent] }), { now }), false);
});

test('queue comments do not count as human comments', () => {
  const now = new Date('2026-01-01T12:00:00Z');
  const comment = { body: 'verify: PASS', createdAt: '2026-01-01T11:45:00Z' };
  assert.equal(isQueueComment(comment.body), true);
  assert.equal(hasRecentHumanComment([comment], now), false);
});

test('ready issues sort by number ascending and keep the url', () => {
  const ready = readyIssues([
    issue({ number: 9, url: 'https://example.test/9' }),
    issue({ number: 2, url: 'https://example.test/2' }),
    issue({ number: 5, labels: labels('agent-ready', 'pr-open') }),
    issue({ number: 7, labels: labels('in-progress') }),
  ]);
  assert.deepEqual(ready.map((item) => item.number), [2, 9]);
  assert.equal(ready[0].url, 'https://example.test/2');
});

test('a stale claim is detected from the claimed-at comment', () => {
  const now = new Date('2026-01-01T15:00:00Z');
  const stale = issue({
    labels: labels('in-progress'),
    comments: [{ body: 'claimed at 2026-01-01T12:00:00.000Z by queue-drain worker' }],
  });
  assert.equal(isStaleClaim(stale, { now }), true);
  assert.equal(claimedAt(stale.comments).toISOString(), '2026-01-01T12:00:00.000Z');
});

test('an in-progress issue with no claim comment is stale', () => {
  assert.equal(isStaleClaim(issue({ labels: labels('in-progress') })), true);
});

test('branch derivation prefers an explicit title prefix, then labels, then title verbs', () => {
  assert.equal(inferVerb(issue({ title: 'FEAT: Add scan success', labels: labels('agent-ready') })), 'feat');
  assert.equal(inferVerb(issue({ title: '[CHORE]: Add typecheck', labels: labels('agent-ready') })), 'chore');
  assert.equal(inferVerb(issue({ title: 'BUG: login loop', labels: labels('agent-ready') })), 'fix');
  assert.equal(inferVerb(issue({ labels: labels('bug') })), 'fix');
  assert.equal(inferVerb(issue({ labels: labels('agent-ready', 'enhancement') })), 'feat');
  assert.equal(inferVerb(issue({ labels: labels('agent-ready'), title: 'Add dark mode' })), 'feat');
  assert.equal(inferVerb(issue({ labels: labels('agent-ready'), title: 'Fix login loop' })), 'fix');
  assert.equal(inferVerb(issue({ labels: labels('agent-ready'), title: 'Something odd' })), 'chore');
});

test('the title slug strips the repo type prefix, is kebab-cased, bounded, and never empty', () => {
  assert.equal(slugifyTitle('Add dark mode toggle!'), 'add-dark-mode-toggle');
  assert.equal(slugifyTitle("FEAT: Add 'Scan success' screen"), 'add-scan-success-screen');
  assert.equal(slugifyTitle('[CHORE]: Add a typecheck script'), 'add-a-typecheck-script');
  assert.equal(
    slugifyTitle('[CHORE]: Add a typecheck script and run it in CI'),
    'add-a-typecheck-script-and-run-it-in-ci',
  );
  assert.equal(
    slugifyTitle('[DOCS]: Add a README with setup, scripts, and project layout'),
    'add-a-readme-with-setup-scripts-and-project-layout',
  );
  assert.equal(slugifyTitle('!!!'), 'ticket');
  assert.ok(slugifyTitle('a '.repeat(80)).length <= 50);
  assert.ok(!slugifyTitle('a '.repeat(80)).endsWith('-'));
  assert.ok(!slugifyTitle('one two three four five six seven eight nine ten', 20).endsWith('-'));
});

test('deriveTicket builds the branch, folder, and absolute dir', () => {
  const ticket = deriveTicket(
    issue({ number: 42, title: 'Add dark mode' }),
    'acme/web',
    '/tmp/repo',
  );
  assert.equal(ticket.branch, 'feat/42/add-dark-mode');
  assert.equal(ticket.relativeDir, '.pstack/queue-drain/artifacts/acme/web/42-feat-add-dark-mode');
  assert.equal(ticket.dir, '/tmp/repo/.pstack/queue-drain/artifacts/acme/web/42-feat-add-dark-mode');
});

test('deriveTicket honors a repo-style title prefix', () => {
  const ticket = deriveTicket(
    issue({ number: 1, title: "FEAT: Add 'Scan success' screen" }),
    'acme/web',
    '/tmp/repo',
  );
  assert.equal(ticket.branch, 'feat/1/add-scan-success-screen');
  assert.equal(ticket.relativeDir, '.pstack/queue-drain/artifacts/acme/web/1-feat-add-scan-success-screen');
});

test('artifactPaths returns every handoff path', () => {
  const paths = artifactPaths('/tmp/a');
  assert.equal(paths.plan, '/tmp/a/plan.md');
  assert.equal(paths.verify, '/tmp/a/verify.md');
  assert.equal(paths.pr, '/tmp/a/pr.md');
  assert.equal(paths.evidence, '/tmp/a/evidence');
});

test('the state path lives under the repo root', () => {
  assert.equal(
    defaultStatePath('/tmp/repo'),
    '/tmp/repo/.pstack/queue-drain/state.json',
  );
});

test('rate-limit errors are detected', () => {
  assert.equal(isRateLimitError('HTTP 429: rate limit exceeded'), true);
  assert.equal(isRateLimitError('secondary rate limit'), true);
  assert.equal(isRateLimitError('not found'), false);
});

test('claim creates the artifact folder, flips labels, and records state', () => {
  const ctx = setup([issue({ number: 42, title: 'Add dark mode' })]);
  try {
    const result = ctx.cli(['claim', '42']);
    assert.equal(result.branch, 'feat/42/add-dark-mode');
    assert.ok(existsSync(result.dir));
    const meta = JSON.parse(readFileSync(join(result.dir, 'meta.json'), 'utf8'));
    assert.equal(meta.number, 42);
    assert.equal(meta.branch, result.branch);
    assert.deepEqual(ctx.fake.issues.get(42).labels.map((entry) => entry.name), ['in-progress']);
    assert.match(ctx.fake.issues.get(42).comments[0].body, /^claimed at /);
    const state = loadState(ctx.statePath);
    assert.equal(state.inFlight['42'].branch, result.branch);
    assert.equal(state.inFlight['42'].dir, result.dir);
  } finally {
    ctx.cleanup();
  }
});

test('claim refuses an issue that is already in progress', () => {
  const ctx = setup([
    issue({ number: 42, labels: labels('agent-ready', 'in-progress') }),
  ]);
  try {
    assert.throws(() => ctx.cli(['claim', '42']), /already claimed/);
    assert.deepEqual(ctx.fake.issues.get(42).labels.map((entry) => entry.name), [
      'agent-ready',
      'in-progress',
    ]);
  } finally {
    ctx.cleanup();
  }
});

test('claim refuses an issue that is not agent-ready', () => {
  const ctx = setup([issue({ number: 42, labels: labels('do-not-pickup') })]);
  try {
    assert.throws(() => ctx.cli(['claim', '42']), /not agent-ready/);
  } finally {
    ctx.cleanup();
  }
});

test('a dry-run claim writes nothing and reports the actions', () => {
  const ctx = setup([issue({ number: 42, title: 'Add dark mode' })]);
  try {
    const result = ctx.cli(['--dry-run', 'claim', '42']);
    assert.equal(result.branch, 'feat/42/add-dark-mode');
    assert.equal(existsSync(join(ctx.cwd, '.pstack')), false);
    assert.deepEqual(ctx.fake.issues.get(42).labels.map((entry) => entry.name), ['agent-ready']);
    assert.ok(result.actions.some((action) => action.includes('--add-label in-progress')));
  } finally {
    ctx.cleanup();
  }
});

test('next returns only the lowest ready issue', () => {
  const ctx = setup([
    issue({ number: 9, url: 'https://example.test/9' }),
    issue({ number: 2, url: 'https://example.test/2' }),
    issue({ number: 5, labels: labels('agent-ready', 'in-progress') }),
  ]);
  try {
    assert.deepEqual(ctx.cli(['next']), {
      number: 2,
      title: 'Add a thing',
      url: 'https://example.test/2',
    });
  } finally {
    ctx.cleanup();
  }
});

test('fail requeues under the max and marks needs-human at the max', () => {
  const ctx = setup([issue({ number: 42, title: 'Add dark mode' })]);
  try {
    ctx.cli(['claim', '42']);
    const first = ctx.cli(['fail', '42', '--reason', 'boom', '--max', '2']);
    assert.equal(first.action, 'requeued');
    assert.equal(first.attempts, 1);
    assert.deepEqual(ctx.fake.issues.get(42).labels.map((entry) => entry.name), ['agent-ready']);
    assert.equal(loadState(ctx.statePath).inFlight['42'], undefined);

    ctx.cli(['claim', '42']);
    const second = ctx.cli(['fail', '42', '--reason', 'boom again', '--max', '2']);
    assert.equal(second.action, 'needs-human');
    assert.equal(second.attempts, 2);
    assert.deepEqual(ctx.fake.issues.get(42).labels.map((entry) => entry.name), ['needs-human']);
    assert.match(ctx.fake.issues.get(42).comments.at(-1).body, /^needs-human: /);
  } finally {
    ctx.cleanup();
  }
});

test('pr-open clears the attempt counter', () => {
  const ctx = setup([issue({ number: 42, title: 'Add dark mode' })]);
  try {
    ctx.cli(['claim', '42']);
    ctx.cli(['fail', '42', '--reason', 'boom', '--max', '3']);
    ctx.cli(['claim', '42']);
    ctx.cli(['transition', '42', 'pr-open', '--comment', 'pr-open: https://example.test/pr/1']);
    assert.deepEqual(loadState(ctx.statePath).attempts, {});
    assert.deepEqual(ctx.fake.issues.get(42).labels.map((entry) => entry.name), ['pr-open']);
  } finally {
    ctx.cleanup();
  }
});

test('paths returns the stored artifact paths', () => {
  const ctx = setup([issue({ number: 42, title: 'Add dark mode' })]);
  try {
    const claimed = ctx.cli(['claim', '42']);
    const paths = ctx.cli(['paths', '42']);
    assert.equal(paths.dir, claimed.dir);
    assert.equal(paths.plan, join(claimed.dir, 'plan.md'));
    assert.equal(paths.branch, claimed.branch);
  } finally {
    ctx.cleanup();
  }
});

test('clean refuses an in-flight issue and removes a cleared one', () => {
  const ctx = setup([issue({ number: 42, title: 'Add dark mode' })]);
  try {
    const claimed = ctx.cli(['claim', '42']);
    assert.throws(() => ctx.cli(['clean', '42']), /in flight/);
    ctx.cli(['clear', '42']);
    const cleaned = ctx.cli(['clean', '42']);
    assert.equal(cleaned.cleaned, claimed.dir);
    assert.equal(existsSync(claimed.dir), false);
  } finally {
    ctx.cleanup();
  }
});

test('sweep requeues a stale in-progress issue and clears its local entry', () => {
  const ctx = setup([
    issue({
      number: 42,
      labels: labels('in-progress'),
      comments: [{ body: 'claimed at 2020-01-01T00:00:00.000Z by queue-drain worker' }],
    }),
  ]);
  try {
    saveState(ctx.statePath, {
      inFlight: { 42: { startedAt: '2020-01-01T00:00:00.000Z', dir: '/tmp/x' } },
    });
    const result = ctx.cli(['sweep']);
    assert.deepEqual(result.swept, [42]);
    assert.deepEqual(ctx.fake.issues.get(42).labels.map((entry) => entry.name), ['agent-ready']);
    assert.equal(loadState(ctx.statePath).inFlight['42'], undefined);
  } finally {
    ctx.cleanup();
  }
});

test('the CLI runs when invoked through a symlink', () => {
  const dir = mkdtempSync(join(tmpdir(), 'queue-drain-link-'));
  try {
    const link = join(dir, 'queue.mjs');
    symlinkSync(fileURLToPath(new URL('./queue.mjs', import.meta.url)), link);
    const out = execFileSync(process.execPath, [link, 'help'], { encoding: 'utf8' });
    assert.match(out, /usage/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stop and resume flip the stopping flag', () => {
  const ctx = setup([]);
  try {
    assert.deepEqual(ctx.cli(['stop']), { stopping: true });
    assert.equal(loadState(ctx.statePath).stopping, true);
    assert.deepEqual(ctx.cli(['resume']), { stopping: false });
    assert.equal(loadState(ctx.statePath).stopping, false);
  } finally {
    ctx.cleanup();
  }
});

test('state falls back to the legacy .opencode dir only when it holds state.json', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'queue-drain-legacy-'));
  try {
    assert.equal(defaultStatePath(cwd), join(cwd, '.pstack/queue-drain/state.json'));
    mkdirSync(join(cwd, '.opencode/queue-drain'), { recursive: true });
    writeFileSync(join(cwd, '.opencode/queue-drain/state.json'), '{}');
    assert.equal(defaultStatePath(cwd), join(cwd, '.opencode/queue-drain/state.json'));
    mkdirSync(join(cwd, '.pstack/queue-drain'), { recursive: true });
    writeFileSync(join(cwd, '.pstack/queue-drain/state.json'), '{}');
    assert.equal(defaultStatePath(cwd), join(cwd, '.pstack/queue-drain/state.json'));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
