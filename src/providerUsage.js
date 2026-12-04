'use strict';

const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const CACHE_TTL_MS = 60_000;
const MAX_LOG_BYTES = 2 * 1024 * 1024;
let cached = null;
let cachedAt = 0;

function clampPercent(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : null;
}

function windowValue(label, usedPercent, resetsAt, windowMinutes = 0) {
  const used = clampPercent(usedPercent);
  if (used === null) return null;
  const resetDate = resetsAt
    ? new Date(Number(resetsAt) < 10_000_000_000 ? Number(resetsAt) * 1000 : resetsAt)
    : null;
  return {
    label,
    usedPercent: used,
    remainingPercent: Math.max(0, 100 - used),
    resetsAt: resetDate && Number.isFinite(resetDate.getTime()) ? resetDate.toISOString() : '',
    windowMinutes: Number(windowMinutes || 0),
  };
}

async function newestJsonlFiles(root, depth = 0) {
  if (depth > 6) return [];
  let entries;
  try {
    entries = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const nested = await Promise.all(entries.map(async entry => {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) return newestJsonlFiles(target, depth + 1);
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) return [];
    try {
      const stat = await fsp.stat(target);
      return [{ file: target, mtimeMs: stat.mtimeMs, size: stat.size }];
    } catch {
      return [];
    }
  }));
  return nested.flat();
}

async function readTail(file, size) {
  const length = Math.min(Number(size || 0), MAX_LOG_BYTES);
  if (!length) return '';
  const handle = await fsp.open(file, 'r');
  try {
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, Math.max(0, size - length));
    return buffer.toString('utf8');
  } finally {
    await handle.close();
  }
}

function codexRateLimitObservation(text) {
  const lines = String(text || '').split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (!line.includes('"rate_limits"')) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    const limits = event?.payload?.rate_limits || event?.rate_limits;
    if (!limits) continue;
    return { limits, observedAt: event.timestamp || event.payload?.timestamp || '' };
  }
  return null;
}

function codexRateLimitsFromText(text) { return codexRateLimitObservation(text)?.limits || null; }

function codexUsageWindows(limits) {
  const windows = { shortWindow: null, weekly: null };
  for (const [index, value] of [limits?.primary, limits?.secondary].entries()) {
    if (!value) continue;
    const minutes = Number(value.window_minutes);
    const long = minutes >= 10080 || (!minutes && index === 1);
    const label = minutes === 10080 ? '주간 한도' : minutes === 300 ? '5시간 한도' : long ? '장기 한도' : '단기 한도';
    windows[long ? 'weekly' : 'shortWindow'] = windowValue(label, value.used_percent, value.resets_at, minutes);
  }
  return windows;
}

async function collectCodexUsage(home) {
  const roots = [
    path.join(home, '.codex', 'sessions'),
    path.join(home, '.codex', 'archived_sessions'),
  ];
  const files = (await Promise.all(roots.map(root => newestJsonlFiles(root))))
    .flat()
    .sort((left, right) => right.mtimeMs - left.mtimeMs)
    .slice(0, 24);
  for (const item of files) {
    let observation;
    try { observation = codexRateLimitObservation(await readTail(item.file, item.size)); } catch { observation = null; }
    if (!observation) continue;
    const { limits } = observation;
    return {
      provider: 'codex',
      available: true,
      source: 'codex-session',
      plan: String(limits.plan_type || ''),
      ...codexUsageWindows(limits),
      updatedAt: observation.observedAt && Number.isFinite(Date.parse(observation.observedAt)) ? new Date(observation.observedAt).toISOString() : '',
    };
  }
  return { provider: 'codex', available: false, source: 'codex-session', reason: 'usage-not-observed' };
}

function execFileText(file, args, timeout = 3000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { encoding: 'utf8', timeout, windowsHide: true }, (error, stdout) => {
      if (error) reject(error);
      else resolve(String(stdout || '').trim());
    });
  });
}

async function claudeAccessToken(home) {
  try {
    if (process.platform === 'darwin') {
      const raw = await execFileText('security', ['find-generic-password', '-s', 'Claude Code-credentials', '-w']);
      return JSON.parse(raw)?.claudeAiOauth?.accessToken || '';
    }
    const raw = await fsp.readFile(path.join(home, '.claude', '.credentials.json'), 'utf8');
    return JSON.parse(raw)?.claudeAiOauth?.accessToken || '';
  } catch {
    return '';
  }
}

// The account usage endpoint answers 429 when it is asked often (Claude Code
// and status lines ask it too). A failed read keeps the last good values,
// marked stale, and the endpoint is not asked again until the wait is over.
const CLAUDE_TTL_MS = 3 * 60_000;
const CLAUDE_RETRY_MS = 5 * 60_000;
const claudeState = { good: null, nextAt: 0, last: null, loaded: '' };
function retryAfterMs(response) {
  const raw = response?.headers?.get?.('retry-after');
  const seconds = Number(raw);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(raw || '') - Date.now();
  return Number.isFinite(ms) && ms > 0 ? Math.min(30 * 60_000, Math.max(60_000, ms)) : CLAUDE_RETRY_MS;
}
async function readClaudeUsage(home, fetchImpl = fetch, readToken = claudeAccessToken) {
  const token = await readToken(home);
  if (!token) return { result: { provider: 'claude', available: false, source: 'anthropic-oauth', reason: 'not-signed-in' }, wait: CLAUDE_RETRY_MS };
  try {
    const response = await fetchImpl('https://api.anthropic.com/api/oauth/usage', {
      method: 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        'anthropic-beta': 'oauth-2025-04-20',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return { result: { provider: 'claude', available: false, source: 'anthropic-oauth', reason: `http-${response.status}` }, wait: response.status === 429 ? retryAfterMs(response) : CLAUDE_RETRY_MS };
    }
    const usage = await response.json();
    return { result: {
      provider: 'claude',
      available: true,
      source: 'anthropic-oauth',
      plan: '',
      shortWindow: windowValue('5시간 한도', usage?.five_hour?.utilization, usage?.five_hour?.resets_at, 300),
      weekly: windowValue('주간 한도', usage?.seven_day?.utilization, usage?.seven_day?.resets_at, 10080),
      modelWindow: windowValue('Sonnet 주간 한도', usage?.seven_day_sonnet?.utilization, usage?.seven_day_sonnet?.resets_at, 10080),
      updatedAt: new Date().toISOString(),
    }, wait: CLAUDE_TTL_MS };
  } catch {
    return { result: { provider: 'claude', available: false, source: 'anthropic-oauth', reason: 'request-failed' }, wait: CLAUDE_RETRY_MS };
  }
}

// The last good values are also kept in a file, so an app that starts while the
// endpoint is busy still shows them (marked with their age).
async function loadGood(file) {
  if (!file || claudeState.loaded === file) return;
  claudeState.loaded = file;
  try {
    const saved = JSON.parse(await fsp.readFile(file, 'utf8'));
    if (saved?.provider === 'claude' && saved.available === true && Date.parse(saved.updatedAt) && !claudeState.good) claudeState.good = saved;
  } catch { /* nothing kept yet */ }
}
async function saveGood(file, value) {
  if (!file) return;
  try { await fsp.writeFile(`${file}.tmp`, JSON.stringify(value), { mode: 0o600 }); await fsp.rename(`${file}.tmp`, file); } catch { /* best effort */ }
}
async function collectClaudeUsage(home, { force = false, fetchImpl, readToken, now = Date.now(), cacheFile = '' } = {}) {
  await loadGood(cacheFile);
  if (force || now >= claudeState.nextAt || !claudeState.last) {
    const { result, wait } = await readClaudeUsage(home, fetchImpl, readToken);
    claudeState.nextAt = now + wait;
    if (result.available) { claudeState.good = result; await saveGood(cacheFile, result); }
    claudeState.last = result;
  }
  const last = claudeState.last;
  if (last.available || !claudeState.good) return last;
  // The last values read, with why they could not be refreshed.
  return { ...claudeState.good, stale: true, reason: last.reason };
}

async function collectProviderUsage(options = {}) {
  const force = Boolean(options.force);
  if (!force && cached && Date.now() - cachedAt < CACHE_TTL_MS) return cached;
  const home = os.homedir();
  const [claude, codex] = await Promise.all([
    collectClaudeUsage(home, { force, fetchImpl: options.fetchImpl, cacheFile: options.cacheFile }),
    collectCodexUsage(home),
  ]);
  cached = {
    generatedAt: new Date().toISOString(),
    providers: {
      claude,
      codex,
      gemini: { provider: 'gemini', available: false, source: 'provider', reason: 'usage-not-supported' },
      grok: { provider: 'grok', available: false, source: 'provider', reason: 'usage-not-supported' },
    },
  };
  cachedAt = Date.now();
  return cached;
}

module.exports = {
  clampPercent,
  windowValue,
  codexRateLimitsFromText,
  codexUsageWindows,
  collectProviderUsage,
  collectClaudeUsage,
  resetClaudeUsageForTest: () => Object.assign(claudeState, { good: null, nextAt: 0, last: null, loaded: '' }),
};
