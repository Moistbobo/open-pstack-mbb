'use strict';

/* global fetch */

const THEME_KEY = 'wt-dashboard-theme';
const API_URL = '/api/worktrees';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const state = {
  data: null,
  loading: true,
  error: null,
  sortKey: 'port',
  sortDir: 1,
  filter: 'all',
  query: '',
};

const el = {
  brandName: $('#brandName'),
  brandSub: $('#brandSub'),
  livePill: $('#livePill'),
  liveCount: $('#liveCount'),
  checkedAt: $('#checkedAt'),
  refreshBtn: $('#refreshBtn'),
  refreshLabel: $('#refreshBtn .btn-label'),
  metaRoot: $('#metaRoot'),
  metaBase: $('#metaBase'),
  cAll: $('#cAll'),
  cRunning: $('#cRunning'),
  cStopped: $('#cStopped'),
  filterChips: $('#filterChips'),
  searchInput: $('#searchInput'),
  sortSelect: $('#sortSelect'),
  tbody: $('#tbody'),
  cards: $('#cards'),
  tableWrap: $('#tableWrap'),
  emptyState: $('#emptyState'),
  emptyTitle: $('#emptyTitle'),
  emptyBody: $('#emptyBody'),
  emptyCommand: $('#emptyCommand'),
  emptyCmd: $('#emptyCmd'),
  loadingState: $('#loadingState'),
  errorState: $('#errorState'),
  errorStateText: $('#errorStateText'),
  errorBanner: $('#errorBanner'),
  errorBannerText: $('#errorBannerText'),
  retryBtn: $('#retryBtn'),
  errorRetryBtn: $('#errorRetryBtn'),
  footCount: $('#footCount'),
  liveRegion: $('#liveRegion'),
  settingsWrap: $('#settingsWrap'),
  settingsBtn: $('#settingsBtn'),
  settingsPanel: $('#settingsPanel'),
  settingsClose: $('#settingsClose'),
};

/* ——— utilities ——— */

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function announce(message) {
  el.liveRegion.textContent = '';
  requestAnimationFrame(() => { el.liveRegion.textContent = message; });
}

function clock() {
  return new Date().toTimeString().slice(0, 8);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fmtDateShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return d.getUTCFullYear() + '-' + mm + '-' + dd;
}

function fmtLocalDay(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + dd;
}

function worktrees() {
  return state.data && Array.isArray(state.data.worktrees) ? state.data.worktrees : [];
}

/* ——— filtering and sorting ——— */

function visibleRows() {
  let rows = worktrees().slice();
  if (state.filter === 'running') rows = rows.filter((w) => w.portActive);
  if (state.filter === 'stopped') rows = rows.filter((w) => !w.portActive);

  const q = state.query.trim().toLowerCase();
  if (q) {
    rows = rows.filter((w) =>
      String(w.name || '').toLowerCase().includes(q) ||
      String(w.branch || '').toLowerCase().includes(q) ||
      String(w.path || '').toLowerCase().includes(q));
  }

  rows.sort(compareRows);
  return rows;
}

function compareRows(a, b) {
  const dir = state.sortDir;
  switch (state.sortKey) {
    case 'status': {
      const av = a.portActive ? 0 : 1;
      const bv = b.portActive ? 0 : 1;
      return (av - bv) * dir || compareNullable(a.port, b.port, 1);
    }
    case 'name':
      return String(a.name || '').localeCompare(String(b.name || '')) * dir;
    case 'changedFiles':
      return compareNullable(a.changedFiles, b.changedFiles, dir);
    case 'port':
      return compareNullable(a.port, b.port, dir);
    case 'daysSinceLastChange':
      return compareNullable(a.daysSinceLastChange, b.daysSinceLastChange, dir);
    case 'createdAt':
      return compareNullable(
        a.createdAt ? new Date(a.createdAt).getTime() : null,
        b.createdAt ? new Date(b.createdAt).getTime() : null,
        dir,
      );
    default:
      return 0;
  }
}

function compareNullable(a, b, dir) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return (a < b ? -1 : a > b ? 1 : 0) * dir;
}

/* ——— fragments ——— */

const COPY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const CHECK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

function copyBtn(text, label) {
  return '<button type="button" class="icon-btn" data-copy="' + esc(text) + '" aria-label="' + esc(label) + '" title="Copy">' + COPY_ICON + '</button>';
}

function portHtml(w) {
  const running = Boolean(w.portActive);
  const bars = '<span class="bars' + (running ? '' : ' idle') + '" aria-hidden="true"><span></span><span></span><span></span><span></span></span>';
  let pid;
  if (running) pid = 'pid ' + w.pid + ' · listening';
  else if (w.pid == null) pid = 'no pid · never started';
  else pid = 'pid ' + w.pid + ' · not listening';
  const port = w.port == null ? '—' : w.port;
  return '<div><div class="port-cell' + (running ? '' : ' stopped') + '">' + bars + '<span class="port-num">' + esc(port) + '</span></div>' +
    '<div class="pid-sub' + (running ? '' : ' never') + '">' + esc(pid) + '</div></div>';
}

function signalHtml(w) {
  if (w.portActive) {
    return '<span class="signal"><span class="signal-dot running" aria-hidden="true"></span><span class="signal-text running">Running</span></span>';
  }
  return '<span class="signal"><span class="signal-dot stopped" aria-hidden="true"></span><span class="signal-text stopped">Stopped</span></span>';
}

function branchHtml(w) {
  if (!w.branch) return '<span class="branch"><span class="branch-name">—</span></span>';
  return '<span class="branch"><span class="branch-name" title="' + esc(w.branch) + '">' + esc(w.branch) + '</span>' +
    copyBtn(w.branch, 'Copy branch ' + w.branch) + '</span>';
}

/* ——— render ——— */

function render() {
  renderMeta();
  if (!state.data) {
    el.brandSub.textContent = state.error ? 'dashboard API unreachable' : 'connecting to dashboard API…';
  }
  renderCounts();

  const rows = visibleRows();
  const hasRows = rows.length > 0;
  const total = worktrees().length;
  const loadingWithoutData = state.loading && !state.data;

  el.tbody.innerHTML = rows.map((w) => {
    const running = Boolean(w.portActive);
    return '<tr class="' + (running ? 'row-running' : 'row-stopped') + '">' +
      '<td>' + signalHtml(w) + '</td>' +
      '<td><div class="cell-main">' + esc(w.name) + '</div><div class="cell-sub" title="' + esc(w.path) + '">' + esc(w.path) + '</div></td>' +
      '<td>' + branchHtml(w) + '</td>' +
      '<td class="td-num"><span class="changed num">' + (w.changedFiles == null ? '—' : esc(w.changedFiles)) +
        (w.changedFiles == null ? '' : ' <small>files</small>') + '</span></td>' +
      '<td>' + portHtml(w) + '</td>' +
      '<td><span class="date num" title="' + esc(w.lastChangeAt) + '">' + fmtLocalDay(w.lastChangeAt) + '</span></td>' +
      '<td><span class="date num" title="' + esc(w.createdAt) + '">' + fmtDateShort(w.createdAt) + '</span></td>' +
      '</tr>';
  }).join('');

  el.cards.innerHTML = rows.map((w) => {
    return '<article class="card' + (w.portActive ? ' is-running' : '') + '">' +
      '<div class="card-top"><span class="wt-name">' + esc(w.name) + '</span>' + signalHtml(w) + '</div>' +
      '<div class="card-path"><span title="' + esc(w.path) + '">' + esc(w.path) + '</span>' + copyBtn(w.path, 'Copy path ' + w.path) + '</div>' +
      '<div class="card-grid">' +
        '<div class="card-field"><div class="k">Branch</div><div class="v">' + branchHtml(w) + '</div></div>' +
        '<div class="card-field"><div class="k">Port · PID</div><div class="v mono num">' + esc(w.port == null ? '—' : w.port) +
          (w.pid == null ? ' · no pid' : ' · pid ' + esc(w.pid)) + '</div></div>' +
        '<div class="card-field"><div class="k">Changed files</div><div class="v num">' +
          (w.changedFiles == null ? '—' : esc(w.changedFiles) + ' file' + (w.changedFiles === 1 ? '' : 's') + ' vs ' + esc(state.data && state.data.baseBranch ? state.data.baseBranch : 'base')) + '</div></div>' +
        '<div class="card-field"><div class="k">Last updated</div><div class="v mono num">' + fmtLocalDay(w.lastChangeAt) + '</div></div>' +
        '<div class="card-field"><div class="k">Created</div><div class="v mono num">' + fmtDateShort(w.createdAt) + '</div></div>' +
        '<div class="card-field"><div class="k">Shared</div><div class="v mono">' +
          (w.shared && w.shared.length ? esc(w.shared.join(', ')) : '—') + '</div></div>' +
      '</div></article>';
  }).join('');

  el.tableWrap.hidden = !hasRows;
  el.cards.hidden = !hasRows;
  el.loadingState.hidden = !loadingWithoutData;

  const showErrorState = Boolean(state.error) && !state.data && !state.loading;
  el.errorState.hidden = !showErrorState;
  if (showErrorState) el.errorStateText.textContent = state.error;

  el.errorBanner.hidden = !(state.error && state.data);
  if (state.error && state.data) el.errorBannerText.textContent = state.error;

  const showEmpty = !hasRows && !loadingWithoutData && !showErrorState;
  el.emptyState.hidden = !showEmpty;
  if (showEmpty) {
    const repoEmpty = state.data && total === 0;
    el.emptyTitle.textContent = repoEmpty ? 'No worktrees yet.' : 'No worktrees match.';
    el.emptyBody.textContent = repoEmpty
      ? 'Create one with the skill, then refresh:'
      : 'Try clearing the search or choosing a different filter.';
    el.emptyCommand.hidden = !repoEmpty;
    if (repoEmpty) {
      const skillDir = state.data && state.data.skillDir ? state.data.skillDir : '<skill-dir>';
      el.emptyCmd.textContent = 'bash ' + skillDir + '/wt.sh create <branch>';
    }
  }

  el.footCount.textContent = hasRows ? rows.length + ' of ' + total + ' shown' : '';
  updateSortIndicators();
}

function renderMeta() {
  const data = state.data;
  if (!data) return;

  const repo = data.repo || 'repo';
  el.brandName.textContent = repo + ' · Worktree Observability';
  el.brandSub.innerHTML = 'repo <span class="mono">' + esc(repo) + '</span>' +
    ' · base <span class="mono">' + esc(data.baseBranch || '—') + '</span>' +
    ' · <span class="mono">' + worktrees().length + '</span> worktree' + (worktrees().length === 1 ? '' : 's');

  el.metaRoot.textContent = data.repoRoot || '—';
  el.metaRoot.title = data.repoRoot || '';
  el.metaBase.textContent = data.baseBranch || '—';

  document.title = 'Worktrees — ' + repo;
}

function renderCounts() {
  const ws = worktrees();
  const running = ws.filter((w) => w.portActive);

  el.liveCount.textContent = running.length + ' live signal' + (running.length === 1 ? '' : 's');
  el.livePill.classList.toggle('is-idle', running.length === 0);
  const pillDot = el.livePill.querySelector('.signal-dot');
  if (pillDot) {
    pillDot.classList.toggle('running', running.length > 0);
    pillDot.classList.toggle('stopped', running.length === 0);
  }

  el.cAll.textContent = ws.length;
  el.cRunning.textContent = running.length;
  el.cStopped.textContent = ws.length - running.length;
}

function updateSortIndicators() {
  $$('th[data-sort]').forEach((th) => {
    const key = th.getAttribute('data-sort');
    if (key === state.sortKey) th.setAttribute('aria-sort', state.sortDir === 1 ? 'ascending' : 'descending');
    else th.setAttribute('aria-sort', 'none');
  });
  const value = state.sortKey + '-' + (state.sortDir === 1 ? 'asc' : 'desc');
  if (Array.from(el.sortSelect.options).some((o) => o.value === value)) el.sortSelect.value = value;
}

/* ——— data ——— */

let inFlight = false;

async function load(options) {
  const silent = Boolean(options && options.silent);
  if (inFlight) return;
  inFlight = true;
  state.loading = true;
  state.error = null;
  if (!silent) {
    el.refreshBtn.disabled = true;
    el.refreshBtn.classList.add('spinning');
    if (el.refreshLabel) el.refreshLabel.textContent = 'Checking…';
  }
  render();

  const started = Date.now();
  try {
    const res = await fetch(API_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    state.data = await res.json();
  } catch (err) {
    state.error = err && err.message ? err.message : 'request failed';
  } finally {
    const elapsed = Date.now() - started;
    if (!silent && elapsed < 350) await delay(350 - elapsed);
    inFlight = false;
    state.loading = false;
    el.refreshBtn.disabled = false;
    el.refreshBtn.classList.remove('spinning');
    if (el.refreshLabel) el.refreshLabel.textContent = 'Refresh';
    if (state.data) el.checkedAt.textContent = 'Checked ' + clock();
    render();
    if (!silent) announce(state.error ? 'Refresh failed: ' + state.error : 'Status refreshed at ' + clock());
  }
}

/* Refresh quietly when the window regains focus. Window focus and tab
   visibility can both fire on the same transition, so debounce them. */
let lastFocusPoll = 0;

function pollOnFocus() {
  if (document.hidden) return;
  const now = Date.now();
  if (now - lastFocusPoll < 1000) return;
  lastFocusPoll = now;
  load({ silent: true });
}

/* ——— events ——— */

function bindEvents() {
  $$('.th-sort').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-key');
      if (state.sortKey === key) state.sortDir *= -1;
      else {
        state.sortKey = key;
        state.sortDir = 1;
      }
      render();
      announce('Sorted by ' + key + ' ' + (state.sortDir === 1 ? 'ascending' : 'descending'));
    });
  });

  el.sortSelect.addEventListener('change', () => {
    const index = el.sortSelect.value.lastIndexOf('-');
    state.sortKey = el.sortSelect.value.slice(0, index);
    state.sortDir = el.sortSelect.value.slice(index + 1) === 'desc' ? -1 : 1;
    render();
  });

  el.filterChips.addEventListener('click', (event) => {
    const btn = event.target.closest('.chip');
    if (!btn) return;
    state.filter = btn.getAttribute('data-filter');
    $$('.chip').forEach((chip) => chip.setAttribute('aria-pressed', String(chip === btn)));
    render();
  });

  el.searchInput.addEventListener('input', () => {
    state.query = el.searchInput.value;
    render();
  });

  el.refreshBtn.addEventListener('click', () => { load(); });
  el.retryBtn.addEventListener('click', () => { load(); });
  el.errorRetryBtn.addEventListener('click', () => { load(); });

  window.addEventListener('focus', pollOnFocus);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) pollOnFocus();
  });

  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-copy]');
    if (btn) copyText(btn.getAttribute('data-copy'), btn);
  });

  bindSettings();
}

async function copyText(text, btn) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (err) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch (err2) {
      ok = false;
    }
  }

  if (!ok) {
    announce('Copy failed. Text: ' + text);
    return;
  }

  const original = btn.innerHTML;
  btn.classList.add('copied');
  btn.innerHTML = CHECK_ICON;
  btn.title = 'Copied';
  announce('Copied to clipboard: ' + text);
  setTimeout(() => {
    btn.classList.remove('copied');
    btn.innerHTML = original;
    btn.title = 'Copy';
  }, 1600);
}

/* ——— settings ——— */

function applyTheme(theme, persist) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  if (persist) {
    try { localStorage.setItem(THEME_KEY, next); } catch (err) { /* ignore */ }
  }
  syncThemeInputs();
  announce('Theme set to ' + next);
}

function syncThemeInputs() {
  const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  $$('input[name="theme"]').forEach((input) => {
    input.checked = input.value === current;
  });
}

function openSettings() {
  el.settingsPanel.hidden = false;
  el.settingsBtn.setAttribute('aria-expanded', 'true');
  el.settingsPanel.focus();
}

function closeSettings(returnFocus) {
  if (el.settingsPanel.hidden) return;
  el.settingsPanel.hidden = true;
  el.settingsBtn.setAttribute('aria-expanded', 'false');
  if (returnFocus) el.settingsBtn.focus();
}

function bindSettings() {
  el.settingsBtn.addEventListener('click', () => {
    if (el.settingsPanel.hidden) openSettings();
    else closeSettings(true);
  });

  el.settingsClose.addEventListener('click', () => closeSettings(true));

  $$('input[name="theme"]').forEach((input) => {
    input.addEventListener('change', () => {
      if (input.checked) applyTheme(input.value, true);
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !el.settingsPanel.hidden) {
      event.preventDefault();
      closeSettings(true);
    }
  });

  document.addEventListener('click', (event) => {
    if (!el.settingsPanel.hidden && !el.settingsWrap.contains(event.target)) closeSettings(false);
  });
}

/* ——— boot ——— */

syncThemeInputs();
bindEvents();
render();
load();
