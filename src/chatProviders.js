'use strict';
// Which of Claude and Codex a new chat can start on this computer.
// A desktop app does not get the PATH of the user's shell, so a CLI the app
// itself cannot see is looked for once more in their login shell, the shell a
// new chat runs it in. A check that could not finish says "unknown", never
// "not installed".
const { spawn } = require('child_process');
const { PROVIDERS } = require('./providerRegistry');
const { CLAUDE_FAST_SPEED, NONE, ULTRACODE, chatStartOptions, cliVersion, hasCodeMode, hasUltracode } = require('./chatOptions');

const CHAT_START_PROVIDERS = ['claude', 'codex'];
const CACHE_MS = 60_000;
const SHELL_TIMEOUT_MS = 8_000;
const MARK = id => `__whitebox_${id}__`;

// What `command -v` says for each provider in the user's login shell: a path,
// an alias or a function; '' when the shell knows no such command.
// null when the shell did not answer.
function loginShellCommands(shell, { env = process.env, timeoutMs = SHELL_TIMEOUT_MS, run = spawn } = {}) {
  const script = [...CHAT_START_PROVIDERS.map(id => `echo ${MARK(id)}; command -v ${id}`), `echo ${MARK('path')}; echo "$PATH"`, `echo ${MARK('end')}`].join('; ');
  return new Promise(resolve => {
    let child, output = '', settled = false;
    const finish = value => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
    // Its own process group: an interactive shell must not take a terminal
    // Whitebox was started from, and everything it started ends with it.
    const stop = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Already gone. */ } };
    const timer = setTimeout(() => { stop(); finish(null); }, timeoutMs);
    try { child = run(shell, ['-l', '-i', '-c', script], { env: { ...env, TERM: 'dumb' }, stdio: ['ignore', 'pipe', 'ignore'], detached: true }); }
    catch { finish(null); return; }
    child.once('error', () => finish(null));
    child.stdout.on('data', chunk => {
      if (settled) return;
      output += chunk;
      if (output.length > 256 * 1024) { stop(); finish(null); return; }
      const lines = output.split('\n').map(line => line.trim()), at = id => lines.lastIndexOf(MARK(id));
      if (at('end') < 0) return;
      const result = {}, order = [...CHAT_START_PROVIDERS, 'path', 'end'];
      order.slice(0, -1).forEach((id, index) => { result[id] = at(id) < 0 ? '' : lines.slice(at(id) + 1, at(order[index + 1])).join('\n').trim(); });
      finish(result);
    });
    child.once('close', () => finish(null));
  });
}

const entry = value => ({ efforts: value?.efforts || NONE.efforts, defaultEffort: value?.defaultEffort || '', speeds: value?.speeds || NONE.speeds });

class ChatProviders {
  constructor({ isVisible = () => true, platform = process.platform, env = process.env, now = Date.now,
    resolve = require('../bin/panel-provider').resolveProvider, probe = () => require('./agentRunner').probeProviders(),
    shell = () => require('./terminalManager').resolvePosixShell(), shellCommands = loginShellCommands,
    models = () => require('./terminalReviewSettings').reviewModelCatalog(), options = chatStartOptions, version = cliVersion } = {}) {
    Object.assign(this, { models, options, version, isVisible, platform, env, now, resolve, probe, shell, shellCommands });
    this.cached = null; this.checking = null; this.claude = null;
  }
  async check() {
    if (this.platform === 'win32') {
      const found = this.probe();
      this.claude = { file: found.claude || '' };
      return Object.fromEntries(CHAT_START_PROVIDERS.map(id => [id, found[id] ? 'ready' : 'not-installed']));
    }
    this.claude = null;
    const on = (id, PATH) => {
      let file; try { file = this.resolve(id, { ...this.env, PATH }); } catch { return false; }
      if (file && id === 'claude') this.claude = { file, PATH };
      return Boolean(file);
    };
    const result = Object.fromEntries(CHAT_START_PROVIDERS.map(id => [id, on(id, this.env.PATH) ? 'ready' : '']));
    if (Object.values(result).every(Boolean)) return result;
    let commands = null;
    try { commands = await this.shellCommands(this.shell(), { env: this.env }); } catch { /* Reported as unknown. */ }
    for (const id of CHAT_START_PROVIDERS) if (!result[id]) {
      if (!commands) result[id] = 'unknown';
      // A path may be Whitebox's own launcher, which exists without the CLI;
      // an alias or a function is the user's own.
      else result[id] = on(id, commands.path) || commands[id] && !commands[id].startsWith('/') ? 'ready' : 'not-installed';
    }
    return result;
  }
  async states(refresh = false) {
    if (!refresh && this.cached && this.now() - this.cached.at < CACHE_MS) return this.cached.value;
    this.checking ??= this.check().then(value => { this.cached = { at: this.now(), value }; return value; }).finally(() => { this.checking = null; });
    return this.checking;
  }
  // Model names to offer; an unreadable list is empty and never stops a chat.
  async modelLists() {
    try { return await this.models() || {}; } catch { return {}; }
  }
  // '' when it cannot be told. On Windows only Claude's own .exe is asked; Code
  // Mode needs that build anyway.
  async claudeVersion() {
    const claude = this.claude;
    if (!claude?.file || this.platform === 'win32' && !/\.exe$/iu.test(claude.file)) return '';
    claude.version ??= Promise.resolve(this.version(claude.file, claude.PATH ? { ...this.env, PATH: claude.PATH } : this.env)).catch(() => '');
    return claude.version;
  }
  async list({ refresh = false } = {}) {
    const [states, models, options] = await Promise.all([this.states(refresh === true), this.modelLists(), Promise.resolve().then(() => this.options()).catch(() => ({}))]);
    const version = await this.claudeVersion(), codeMode = hasCodeMode(version), ultracode = hasUltracode(version);
    const choices = (id, value) => {
      const listed = entry(value);
      return id === 'claude' && ultracode && listed.efforts.includes('xhigh') ? { ...listed, efforts: [...listed.efforts, ULTRACODE] } : listed;
    };
    return CHAT_START_PROVIDERS.map(id => {
      const reason = this.isVisible(id) ? states[id] : 'hidden';
      return { id, label: PROVIDERS[id].label, available: reason === 'ready' || reason === 'unknown', reason, ...choices(id, options[id]), codeMode: id === 'claude' && codeMode,
        models: (models[id] || []).map(model => ({ ...model, ...choices(id, options[id]?.models?.[model.id]) })) };
    });
  }
  // The same lists for the model a running chat uses now, by the name its AI
  // shows ("Opus 5.6", "GPT-6.1 Terra"). A speed changed in a running chat is
  // saved for new sessions by both AIs.
  async running(id, model) {
    const options = (await Promise.resolve().then(() => this.options()).catch(() => ({})))[id], name = String(model || '').toLowerCase();
    const saved = value => ({ ...value, speeds: value.speeds.map(speed => ({ ...speed, saved: true })) });
    if (id === 'codex') return saved(entry(options?.models?.[name.replace(/\s+/gu, '-')]));
    await this.states();
    const family = Object.keys(options?.models || {}).find(key => name.includes(key));
    const listed = entry(family ? options.models[family] : { ...options, defaultEffort: '' });
    if (listed.efforts.includes('xhigh') && hasUltracode(await this.claudeVersion())) listed.efforts = [...listed.efforts, ULTRACODE];
    return saved({ ...listed, speeds: [CLAUDE_FAST_SPEED] });
  }
  // Whether the provider, or the picked model, lists what was asked for.
  async accepts(id, { model = '', effort = '', speed = '', codeMode = false }) {
    const provider = (await this.list()).find(item => item.id === id);
    const chosen = model ? provider?.models.find(item => item.id === model) : provider;
    return Boolean(provider) && (!codeMode || provider.codeMode) && (!effort || Boolean(chosen?.efforts.includes(effort))) && (!speed || Boolean(chosen?.speeds.some(item => item.id === speed)));
  }
  // '' when a chat may start with it. "Not installed" is checked again first:
  // the person may have installed it since.
  async problem(id) {
    const reason = async refresh => (await this.list({ refresh })).find(item => item.id === id)?.reason;
    let value = await reason(false);
    if (value === 'not-installed') value = await reason(true);
    return value === 'hidden' || value === 'not-installed' ? value : '';
  }
}

module.exports = { CHAT_START_PROVIDERS, ChatProviders, loginShellCommands };
