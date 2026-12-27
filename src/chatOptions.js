'use strict';
// What a new chat can be started with beyond its model: reasoning effort, speed
// and Claude's Code Mode. Everything is read; no settings file is written.
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { reviewModelCatalog } = require('./terminalReviewSettings');

const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
// Claude's fast mode is asked for on the one Opus that has it; the `opus` alias
// is a newer model without it.
const CLAUDE_FAST = { model: 'claude-opus-5-5', runsOn: 'Opus 5.5' };
// Turning it on switches the model by itself, so it is offered from every one.
// Turned on or off in a running chat, it is saved for new sessions too.
const CLAUDE_FAST_SPEED = { id: 'fast', label: 'Fast', times: '', extraCost: true, runsOn: CLAUDE_FAST.runsOn };
const CODE_MODE_SINCE = [2, 1, 323];
// Beside the effort, not one of its levels: Claude plans dynamic workflows and
// keeps the level. Offered with the models that have xhigh.
const ULTRACODE_SINCE = [2, 1, 203];
const NONE = { efforts: [], defaultEffort: '', speeds: [] };
const MAX_BYTES = 2 * 1024 * 1024;
const VERSION_TIMEOUT_MS = 5_000;

async function read(file) {
  try { return (await fs.stat(file)).size > MAX_BYTES ? '' : await fs.readFile(file, 'utf8'); } catch { return ''; }
}
async function readJson(file) {
  try { return JSON.parse(await read(file)) || {}; } catch { return {}; }
}

// Settings an administrator put on this computer; they win over a person's own.
const MANAGED = { darwin: '/Library/Application Support/ClaudeCode', win32: 'C:\\Program Files\\ClaudeCode' };
// The permission a chat has with no choice made, by the settings Claude reads
// everywhere, as an id of src/chatPermissions.js. '' where nothing says it or
// something else may decide. A project's own settings are not looked at.
async function claudePermission(settings, managed = MANAGED[process.platform] || '/etc/claude-code') {
  const own = settings.permissions || {}, off = ['disableBypassPermissionsMode', 'disableAutoMode'].map(key => own[key] === 'disable' || settings[key] === 'disable');
  const ruled = await Promise.all([path.join(managed, 'managed-settings.json'), path.join(managed, 'managed-settings.d'), '/Library/Managed Preferences/com.anthropic.claudecode.plist'].map(file => fs.stat(file).then(() => true, error => error.code !== 'ENOENT')));
  const id = { default: 'ask', manual: 'ask', plan: 'plan', acceptEdits: 'edits', auto: 'auto', bypassPermissions: 'bypass' }[own.defaultMode] || '';
  const noPermissions = ['bypass', 'auto'].filter((_, index) => off[index]);
  return { permission: ruled.some(Boolean) || noPermissions.includes(id) ? '' : id, noPermissions };
}

// Current Claude models start at medium. Where a saved level, an environment
// variable or an older model may decide instead, no default is claimed ('').
async function claudeOptions(home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), env = process.env) {
  const settings = await readJson(path.join(home, 'settings.json'));
  const forced = Boolean(env.CLAUDE_CODE_EFFORT_LEVEL || settings.env?.CLAUDE_CODE_EFFORT_LEVEL);
  const saved = Object.entries(settings.modelSettings || {}).filter(([, value]) => value?.effortLevel || value?.maxEffortLevel).map(([name]) => name);
  const catalog = (await reviewModelCatalog()).claude, usual = catalog.map(item => item.id);
  const entry = (known, family) => ({ efforts: CLAUDE_EFFORTS, speeds: [],
    defaultEffort: known && !forced && !settings.maxEffortLevel && !saved.some(name => !family || name.includes(family)) ? 'medium' : '' });
  const picked = String(settings.model || '').replace(/\[1m\]$/iu, '');
  const models = Object.fromEntries(usual.map(id => [id, entry(true, id)]));
  if (models.opus) models.opus.speeds = [CLAUDE_FAST_SPEED];
  return { ...entry(!picked || usual.includes(picked), usual.includes(picked) ? picked : ''), ...await claudePermission(settings), models, configured: String(env.ANTHROPIC_MODEL || settings.model || '') };
}

// The speeds a Codex model lists beyond the standard one, as it lists them. An
// account can have more than Fast. The id goes into a command line.
function codexSpeeds(tiers) {
  const seen = new Set();
  return (Array.isArray(tiers) ? tiers : []).filter(tier => typeof tier?.id === 'string' && /^[a-z][a-z0-9_-]{0,31}$/u.test(tier.id)
    && !['true', 'false', 'default'].includes(tier.id) && !seen.has(tier.id) && seen.add(tier.id)).map(tier => {
    const about = typeof tier.description === 'string' ? tier.description : '';
    const label = typeof tier.name === 'string' ? tier.name.replace(/[\x00-\x1f\x7f]/gu, ' ').trim().slice(0, 40) : '';
    return { id: tier.id, label: label || tier.id, times: /\b(\d+(?:\.\d+)?)x speed\b/iu.exec(about)?.[1] || '', moreUsage: /\bincreased usage\b/iu.test(about) };
  });
}
// What every model takes. Where they differ, no factor is claimed and more usage is.
function sharedSpeeds(lists) {
  return lists[0].filter(speed => lists.every(list => list.some(item => item.id === speed.id))).map(speed => {
    const same = lists.map(list => list.find(item => item.id === speed.id));
    return { ...speed, times: same.every(item => item.times === speed.times) ? speed.times : '', moreUsage: same.some(item => item.moreUsage) };
  });
}

// Codex: its own model list says which levels and speeds each model takes; its
// config.toml says which model and level it starts with.
async function codexOptions(home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')) {
  const [cache, toml] = await Promise.all([readJson(path.join(home, 'models_cache.json')), read(path.join(home, 'config.toml'))]);
  // Only the keys before the first table are the plain defaults.
  const top = toml.split(/^\s*\[/mu)[0];
  const config = key => new RegExp(`^\\s*${key}\\s*=\\s*["']([^"'\\n]*)["']`, 'mu').exec(top)?.[1] || '';
  const saved = config('model_reasoning_effort'), models = {};
  for (const item of (Array.isArray(cache.models) ? cache.models : []).slice(0, 100)) {
    if (typeof item?.slug !== 'string') continue;
    const efforts = (Array.isArray(item.supported_reasoning_levels) ? item.supported_reasoning_levels : [])
      .map(level => level?.effort).filter(value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,31}$/u.test(value));
    // A level saved in config.toml applies to a model picked with --model too.
    const usual = saved || item.default_reasoning_level;
    models[item.slug] = { visible: item.visibility === 'list', efforts, defaultEffort: efforts.includes(usual) ? usual : '',
      speeds: codexSpeeds(item.service_tiers) };
  }
  // Both halves have to be written there, and nothing newer beside them.
  const plain = !config('profile') && !/^\s*(?:approvals_reviewer|default_permissions)\s*=/mu.test(top);
  const permission = plain && { 'read-only on-request': 'read-only', 'workspace-write on-request': 'ask', 'danger-full-access never': 'bypass' }[`${config('sandbox_mode')} ${config('approval_policy')}`] || '';
  const strip = ({ visible, ...entry }) => entry;
  // With no model saved, Codex starts with the first one of its own list. Where
  // that cannot be told, offer what all of them take.
  const first = (Array.isArray(cache.models) ? cache.models : []).filter(item => models[item?.slug]?.visible && Number.isFinite(item.priority)).sort((a, b) => a.priority - b.priority)[0]?.slug || '';
  const every = Object.values(models).filter(item => item.visible);
  const shared = every.length ? { efforts: every[0].efforts.filter(value => every.every(item => item.efforts.includes(value))),
    defaultEffort: '', speeds: sharedSpeeds(every.map(item => item.speeds)) } : NONE;
  const configured = config('profile') ? '' : config('model') || first, own = models[configured];
  return { ...(own ? strip(own) : shared), permission, configured, models: Object.fromEntries(Object.entries(models).map(([id, entry]) => [id, strip(entry)])) };
}

// `account`: the Claude account to read them for ({ dir, env }), if not the usual one.
async function chatStartOptions(account = null) {
  const [claude, codex] = await Promise.all([account ? claudeOptions(account.dir, account.env) : claudeOptions(), codexOptions()]);
  return { claude, codex };
}

// Whether this Claude Code is new enough. A version that cannot be read is not.
function atLeast(version, since) {
  const found = /(\d+)\.(\d+)\.(\d+)/u.exec(String(version || ''))?.slice(1).map(Number);
  if (!found) return false;
  const at = since.findIndex((value, index) => value !== found[index]);
  return at < 0 || found[at] > since[at];
}
const hasCodeMode = version => atLeast(version, CODE_MODE_SINCE), hasUltracode = version => atLeast(version, ULTRACODE_SINCE);
function cliVersion(file, env = process.env) {
  return new Promise(resolve => {
    try { execFile(file, ['--version'], { env, timeout: VERSION_TIMEOUT_MS, windowsHide: true }, (error, stdout) => resolve(error ? '' : String(stdout).trim())); }
    catch { resolve(''); }
  });
}

module.exports = { atLeast, CLAUDE_FAST, CLAUDE_FAST_SPEED, NONE, claudeOptions, codexOptions, chatStartOptions, hasCodeMode, hasUltracode, cliVersion };
