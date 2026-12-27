'use strict';
// Which of Claude and Codex a new chat can start on this computer.
// A desktop app does not get the PATH of the user's shell, so a CLI the app
// itself cannot see is looked for once more in their login shell, the shell a
// new chat runs it in. A check that could not finish says "unknown", never
// "not installed".
const { spawn } = require('child_process');
const { PROVIDERS } = require('./providerRegistry');
const { CLAUDE_FAST, CLAUDE_FAST_SPEED, NONE, chatStartOptions, cliVersion, hasCodeMode, hasUltracode } = require('./chatOptions');
const { claudeModels } = require('./chatModels');
const { claudeModelLabel } = require('./terminalConversation');
const { accountEnv, claudeFile } = require('./claudeAccounts');
const { cliHelp, permissionChoices } = require('./chatPermissions');

const CHAT_START_PROVIDERS = ['claude', 'codex'];
// Asking the login shell runs the person's startup files, so its answer is kept longer.
const CACHE_MS = 60_000, SHELL_MS = 30 * 60_000, MODELS_MS = 10 * 60_000;
// The lists do not wait for a slow --help (a CLI's first run); a start does.
const HELP_WAIT_MS = 3_000, HELP_RETRY_MS = 5_000;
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
    models = () => require('./terminalReviewSettings').reviewModelCatalog(), options = chatStartOptions, version = cliVersion, claudeList = claudeModels, help = cliHelp } = {}) {
    Object.assign(this, { models, options, version, claudeList, help, isVisible, platform, env, now, resolve, probe, shell, shellCommands });
    this.cached = null; this.asked = null; this.checking = null; this.claude = null; this.codex = null; this.named = new Map(); this.helps = new Map();
  }
  // `refresh`: the person asked to look again, or a chat is about to start without it.
  async check(refresh = false) {
    if (this.platform === 'win32') {
      const found = this.probe();
      this.claude = { file: found.claude || '' }; this.codex = { file: found.codex || '' };
      return Object.fromEntries(CHAT_START_PROVIDERS.map(id => [id, found[id] ? 'ready' : 'not-installed']));
    }
    this.claude = null; this.codex = null;
    const on = (id, PATH) => {
      let file; try { file = this.resolve(id, { ...this.env, PATH }); } catch { return false; }
      if (file) this[id] = { file, PATH };
      return Boolean(file);
    };
    const result = Object.fromEntries(CHAT_START_PROVIDERS.map(id => [id, on(id, this.env.PATH) ? 'ready' : '']));
    if (Object.values(result).every(Boolean)) return result;
    if (refresh || !this.asked || this.now() - this.asked.at >= SHELL_MS) {
      let answer = null;
      try { answer = await this.shellCommands(this.shell(), { env: this.env }); } catch { /* Reported as unknown. */ }
      this.asked = answer && { at: this.now(), answer };
    }
    const commands = this.asked?.answer;
    for (const id of CHAT_START_PROVIDERS) if (!result[id]) {
      if (!commands) result[id] = 'unknown';
      // A path may be Whitebox's own launcher, which exists without the CLI;
      // an alias or a function is the user's own.
      else result[id] = on(id, commands.path) || commands[id] && !commands[id].startsWith('/') ? 'ready' : 'not-installed';
    }
    return result;
  }
  // `late`: what was known last is enough, and is looked up again meanwhile.
  async states(refresh = false, late = false) {
    if (!refresh && this.cached && this.now() - this.cached.at < CACHE_MS) return this.cached.value;
    // A look that began before this one may answer with what the shell said long ago.
    if (refresh && this.checking) await this.checking.catch(() => {});
    this.checking ??= this.check(refresh).then(value => { this.cached = { at: this.now(), value }; return value; }).finally(() => { this.checking = null; });
    if (late && this.cached) { this.checking.catch(() => {}); return this.cached.value; }
    return this.checking;
  }
  // Model names to offer; an unreadable list is empty and never stops a chat.
  async modelLists() {
    try { return await this.models() || {}; } catch { return {}; }
  }
  // The Claude that can be asked something, with its environment. On Windows only
  // its own .exe is asked; Code Mode needs that build anyway. An account with a
  // wrapper is asked through that (claudeFile).
  askable(account = null) {
    const claude = this.claude;
    return !claude?.file || !claudeFile(account, claude.file, this.platform) ? null : { claude, env: claude.PATH ? { ...this.env, PATH: claude.PATH } : this.env };
  }
  // The permissions a chat can be started with (src/chatPermissions.js), by the
  // CLI's own --help: [] when it has none of them, null when it could not be read,
  // which is not the same. Read again now and then, as an update may change them,
  // and soon after a failure. `again`: at once after one. `wait`: how long the
  // caller has; the reading goes on for the next one.
  async permissions(id, { again = false, wait = 0 } = {}) {
    const { file, PATH } = this[id] || {};
    if (!file) return null;
    const key = `${id}:${file}`, last = this.helps.get(key);
    if (!last || this.now() >= last.until || again && last.failed) {
      const asked = { until: this.now() + MODELS_MS, failed: false };
      const says = option => Promise.resolve().then(() => this.help(file, PATH ? { ...this.env, PATH } : this.env, this.platform, option)).catch(() => '');
      asked.list = says('--help').then(async text => {
        // Codex's Plan mode goes by its version. One that could not be read is asked for again soon.
        const version = text && id === 'codex' ? await says('--version') : '';
        if (!text || id === 'codex' && !version) Object.assign(asked, { failed: true, until: this.now() + HELP_RETRY_MS });
        return text ? permissionChoices(id, text, version) : null;
      });
      this.helps.set(key, asked);
    }
    const { list } = this.helps.get(key);
    if (!wait) return list;
    let timer;
    return Promise.race([list, new Promise(resolve => { timer = setTimeout(resolve, wait, null); })]).finally(() => clearTimeout(timer));
  }
  // The flags of a choice; null when it is not offered or that cannot be told: a
  // chat never starts without the permission that was asked for.
  async permissionFlags(id, permission, account = null) {
    if (!permission) return [];
    const [options] = await Promise.all([this.startOptions(account), this.states()]);
    if (options[id]?.noPermissions?.includes(permission)) return null;
    const flags = async again => (await this.permissions(id, { again }))?.find(item => item.id === permission)?.flags;
    return await flags(false) || await flags(true) || null;
  }
  // '' when it cannot be told.
  async claudeVersion() {
    const { claude, env } = this.askable() || {};
    if (!claude) return '';
    claude.version ??= Promise.resolve(this.version(claude.file, env)).catch(() => '');
    return claude.version;
  }
  // Claude's own list, asked again now and then: an update brings new models. []
  // when it did not answer; that is not kept as long. Each account has its own.
  async claudeNamed(account = null) {
    const { claude, env } = this.askable(account) || {}, key = account?.id || '', file = claude && claudeFile(account, claude.file, this.platform);
    if (!file) return [];
    const last = this.named.get(key)?.file === file ? this.named.get(key) : null;
    if (!last || this.now() >= last.until) {
      const named = { file, until: this.now() + MODELS_MS }, before = last?.list;
      named.list = Promise.resolve().then(() => this.claudeList(file, account ? accountEnv(account, env) : env, account?.wrapper ? { wrapped: true } : {})).catch(() => []).then(list => { if (!list.length) named.until = this.now() + CACHE_MS; return list; });
      this.named.set(key, named);
      // The list from before does until the new one is here.
      const old = await before;
      if (old?.length) return old;
    }
    return this.named.get(key).list;
  }
  startOptions(account) {
    return Promise.resolve().then(() => this.options(account && { dir: account.dir, env: accountEnv(account, this.env) })).catch(() => ({}));
  }
  // The model a chat runs with when none is picked: { id, label }, `id` '' when
  // it is not one of the listed ones, `label` '' when it is not known.
  defaultModel(id, configured, models, recommended) {
    const wanted = String(configured || ''), same = item => item.id.toLowerCase() === wanted.toLowerCase();
    if (id === 'codex') { const found = models.find(same); return { id: found?.id || '', label: found?.label || wanted }; }
    const label = !wanted || wanted === 'default' ? recommended?.label || '' : models.find(same)?.label || claudeModelLabel(wanted.replace(/\[1m\]$/iu, '')) || '';
    const found = wanted && models.find(same) || label && models.find(item => item.label === label);
    return { id: found?.id || '', label };
  }
  // `account`: the Claude account these are for (src/claudeAccounts.js); null for the usual one.
  async list({ refresh = false, late = false, account = null } = {}) {
    const [states, models, options] = await Promise.all([this.states(refresh === true, late), this.modelLists(), this.startOptions(account)]);
    const [version, named, ...allowed] = await Promise.all([this.claudeVersion(), this.claudeNamed(account), ...CHAT_START_PROVIDERS.map(id => this.permissions(id, { wait: HELP_WAIT_MS }))]), codeMode = hasCodeMode(version), newEnough = hasUltracode(version);
    const choices = (id, value) => {
      const listed = entry(value);
      return { ...listed, ultracode: id === 'claude' && newEnough && listed.efforts.includes('xhigh') };
    };
    return CHAT_START_PROVIDERS.map((id, at) => {
      const reason = this.isVisible(id) ? states[id] : 'hidden';
      const offered = id === 'claude' && named.length ? named.filter(item => item.id !== 'default') : models[id] || [];
      // What Claude says of a model's levels is newer than the list kept here.
      const list = offered.map(({ efforts, usual, ...model }) => {
        if (model.earlier) {
          // Its own usual level, unless a saved one may decide for its family.
          const decided = !options[id]?.models?.[model.id.split('-')[1]]?.defaultEffort;
          return { ...model, ...choices(id, { efforts, defaultEffort: !decided && efforts?.includes(usual) ? usual : '', speeds: model.id === CLAUDE_FAST.model ? [CLAUDE_FAST_SPEED] : [] }) };
        }
        const known = options[id]?.models?.[model.id] || (efforts ? { ...options[id], speeds: [] } : undefined);
        return { ...model, ...choices(id, efforts ? { ...known, efforts, defaultEffort: efforts.includes(known.defaultEffort) ? known.defaultEffort : '' } : known) };
      });
      const usual = this.defaultModel(id, options[id]?.configured, list, named.find(item => item.id === 'default')), own = list.find(item => item.id === usual.id);
      return { id, label: PROVIDERS[id].label, available: reason === 'ready' || reason === 'unknown', reason,
        ...(own ? { efforts: own.efforts, defaultEffort: own.defaultEffort, speeds: own.speeds, ultracode: own.ultracode } : choices(id, options[id])), codeMode: id === 'claude' && codeMode, defaultModel: usual, models: list,
        // Not there at all while they are not known.
        ...(allowed[at] ? { permissions: allowed[at].filter(item => !options[id]?.noPermissions?.includes(item.id)).map(item => ({ id: item.id, danger: item.danger })) } : {}), defaultPermission: options[id]?.permission || '' };
    });
  }
  // The same lists for the model a running chat uses now, by the name its AI
  // shows ("Opus 5.6", "GPT-6.1 Terra"). A speed changed in a running chat is
  // saved for new sessions by both AIs.
  // `earlier`: this chat's own menu has the earlier models too.
  async running(id, model, { earlier = false, account = null } = {}) {
    const [all, listed] = await Promise.all([this.startOptions(account), this.list({ late: true, account })]);
    const options = all[id], name = String(model || '').toLowerCase(), slug = name.replace(/\s+/gu, '-'), { models } = listed.find(item => item.id === id);
    const now = models.find(item => [item.label.toLowerCase(), item.id.toLowerCase()].some(value => value === name || value === slug));
    const saved = value => ({ ...value, model: now?.id || '', modelName: now?.label || String(model || ''), models: models.filter(item => earlier || !item.earlier || item === now), speeds: value.speeds.map(speed => ({ ...speed, saved: true })) });
    if (id === 'codex') return saved({ ...entry(options?.models?.[slug]), hasUltracode: false });
    const family = Object.keys(options?.models || {}).find(key => name.includes(key));
    const known = entry(family ? options.models[family] : { ...options, defaultEffort: '' });
    if (now) Object.assign(known, { efforts: now.efforts, defaultEffort: now.defaultEffort });
    known.hasUltracode = known.efforts.includes('xhigh') && hasUltracode(await this.claudeVersion());
    return saved({ ...known, speeds: [CLAUDE_FAST_SPEED] });
  }
  // Whether the provider, or the picked model, lists what was asked for.
  async accepts(id, { model = '', effort = '', speed = '', ultracode = false, codeMode = false, account = null }) {
    const provider = (await this.list({ account })).find(item => item.id === id);
    const chosen = model ? provider?.models.find(item => item.id === model) : provider;
    return Boolean(provider) && (!codeMode || provider.codeMode) && (!ultracode || Boolean(chosen?.ultracode)) && (!effort || Boolean(chosen?.efforts.includes(effort))) && (!speed || Boolean(chosen?.speeds.some(item => item.id === speed)));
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
