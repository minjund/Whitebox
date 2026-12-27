'use strict';

const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { ClaudeProfileUsage } = require('./claudeProfileUsage');
const { clampPercent, windowValue } = require('./usageWindow');

const CACHE_TTL_MS = 60_000;
const MAX_LOG_BYTES = 2 * 1024 * 1024;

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

// Codex's limits come from walking its session logs: read at most once a minute.
let codex = null;
function cachedCodexUsage(home) {
  if (!codex || Date.now() - codex.at > CACHE_TTL_MS) codex = { at: Date.now(), value: collectCodexUsage(home) };
  return codex.value;
}

let claude = null;
function claudeProfileUsage(cacheFile = '') {
  // The app may not have the PATH of the person's shell, where their commands are.
  const shellPath = async () => (await require('./chatProviders').loginShellCommands(require('./terminalManager').resolvePosixShell()))?.path;
  claude ||= new ClaudeProfileUsage({ home: os.homedir(), cacheFile, shellPath });
  return claude;
}
async function collectProviderUsage({ cacheFile = '' } = {}) {
  const home = os.homedir();
  const [claudeUsage, codexUsage] = await Promise.all([claudeProfileUsage(cacheFile).collect(), cachedCodexUsage(home)]);
  return {
    generatedAt: new Date().toISOString(),
    providers: {
      claude: claudeUsage,
      codex: codexUsage,
      gemini: { provider: 'gemini', available: false, source: 'provider', reason: 'usage-not-supported' },
      grok: { provider: 'grok', available: false, source: 'provider', reason: 'usage-not-supported' },
    },
  };
}

module.exports = {
  clampPercent,
  windowValue,
  codexRateLimitsFromText,
  codexUsageWindows,
  claudeProfileUsage,
  collectProviderUsage,
};
