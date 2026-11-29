#!/usr/bin/env node
/**
 * Conventional Commits gate for repos with no stated commit/PR-title rule.
 *
 * Validates commit subjects and PR titles against the Conventional Commits
 * spec (https://www.conventionalcommits.org/en/v1.0.0/#summary). Use it only
 * after the tiered discovery finds no stated rule and no deliberate convention;
 * when the repo has its own rule, that rule wins and this gate does not apply.
 *
 * Usage:
 *   node conventional-commit.mjs "feat(ui): add dark mode" "fix: null check"
 *   git log --format=%s origin/main..HEAD | node conventional-commit.mjs
 *
 * Reads subjects from argv, or one per line from stdin when argv is empty.
 * Exit code 0 = all valid, 1 = one or more invalid.
 */
import { readFileSync } from 'node:fs';

const TYPES = 'build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test';
const RE = new RegExp(`^(${TYPES})(\\([^()]+\\))?!?: .+$`);

const fromArgv = process.argv.slice(2);
const subjects = (fromArgv.length ? fromArgv : readFileSync(0, 'utf8').split('\n')).map((s) => s.trim()).filter(Boolean);

if (subjects.length === 0) {
  console.error('FAIL: no subjects given (pass them as args or on stdin)');
  process.exit(1);
}

const bad = subjects.filter((s) => !RE.test(s));
for (const s of subjects) {
  const ok = RE.test(s);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${s}`);
}

if (bad.length) {
  console.error(
    `\nFAIL: ${bad.length} subject(s) are not Conventional Commits. ` +
      `Use \`type(scope): subject\` with a lowercase type from ${TYPES.replaceAll('|', ', ')}. ` +
      `Example: feat(ui): add dark mode`,
  );
  process.exit(1);
}

console.log(`\nPASS: ${subjects.length} subject(s) follow Conventional Commits`);
