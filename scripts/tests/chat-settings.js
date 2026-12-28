'use strict';
// Effort, speed and Ultracode of a running chat (src/chatSettings.js). The two
// AIs here draw the screens Claude Code 2.1.357 and Codex 0.179.0 draw, and
// keep what a wrong key would do: a message sent, a default saved.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { TerminalCollaboration } = require('../../src/terminalCollaboration');
const { ChatProviders } = require('../../src/chatProviders');
const { sliderOf, logged } = require('../../src/chatSettings');
const { TerminalConversation } = require('../../src/terminalConversation');
const { parseClaude } = require('../../src/agentMonitor');
const { isNonTaskRequest } = require('../../src/terminalReviewTurns');

// As Claude's own /model menu lists them (2.1.357): row, model.
const CLAUDE_MODELS = [['Default (recommended)', 'Opus 5.6'], ['Opus', 'Opus 5.6'], ['Fable', 'Fable 5.2'], ['Sonnet', 'Sonnet 5.6'], ['Haiku', 'Haiku 5.5']];
// Rows its `modelPicker` setting adds; the menu shows ten rows at a time.
const EARLIER = ['Opus 5.5', 'Opus 5', 'Opus 4.8', 'Opus 4.7', 'Opus 4.6', 'Opus 4.5', 'Fable 5.1', 'Fable 5'].map(name => [name, name]);
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const line = (left, right, cols) => left + ' '.repeat(Math.max(1, cols - left.length - right.length)) + right;

class Screen {
  constructor(options) {
    Object.assign(this, { cols: 120, box: '', menu: '', log: [], messages: [], savedDefault: '', keys: [], stuck: false, listed: true, working: false, sequence: 1 }, options);
  }
  // As a terminal host keeps it: the raw output, drawn over itself.
  replay() { return `old output\r\n\x1b[2J\x1b[3J\x1b[H${this.rows().join('\r\n')}`; }
  type(data) {
    this.keys.push(data);
    this.sequence++;
    const keys = data.match(/\x1b\[[ABCD]|[\s\S]/gu);
    // Letters of a command and arrows may come together. A menu that has just
    // opened is not listening yet (`deaf` writes are lost).
    if (this.menu && this.deaf > 0) this.deaf--;
    else if (this.menu) for (const key of keys) this.menuKey(key);
    else for (const key of keys) {
      if (key === '\r') { const text = this.box; this.box = ''; this.enter(text); }
      else if (key === '\x7f') this.box = this.box.slice(0, -1);
      else if (key === '\x1b') this.messages.push('<escape on an empty box>');
      else if (key >= ' ') this.box += key;
    }
  }
}
class Claude extends Screen {
  constructor(options = {}) { super({ effort: 'medium', shownEffort: '', ultracode: false, fast: false, footer: false, suggests: true, session: true, model: 'Opus 5.6', ...options }); this.provider = 'claude'; }
  // Claude wraps its answer itself, under the first row's text.
  answer(command, text) {
    const rows = [''];
    for (const word of text.split(' ')) if (rows.at(-1).length + word.length + 6 > this.cols) rows.push(word); else rows[rows.length - 1] += `${rows.at(-1) && ' '}${word}`;
    this.log.push(`❯ ${command}`.padEnd(this.cols), ...rows.map((row, index) => `${index ? '     ' : '  ⎿  '}${row}`), '');
  }
  enter(text) {
    if (!text) return;
    if (!this.listed || !/^\/(?:effort|fast|model)\b/u.test(text)) { this.messages.push(text); return; }
    if (text === '/model') { this.menu = 'model'; this.mark = this.row ?? 0; return; }
    if (text === '/effort') { this.menu = 'slider'; this.mark = LEVELS.indexOf(this.effort); return; }
    if (text === '/effort ultracode') { this.ultracode = true; return this.answer(text, `Ultracode on (this session only): dynamic workflows on every task. Effort stays ${this.effort}.`); }
    if (text === '/effort ultracode off') { this.ultracode = false; return this.answer(text, `Ultracode off. Effort stays ${this.effort}.`); }
    if (this.refuses) return this.answer(text, this.refuses);
    if (text === '/fast on') { this.fast = true; this.model = 'Opus 5.5'; return this.answer(text, '↯ Fast mode ON · model set to Opus 5.5 · $8/$40 per Mtok · draws from usage credits'); }
    if (text === '/fast off') { this.fast = false; return this.answer(text, 'Fast mode OFF'); }
    this.savedDefault = text;
  }
  menuKey(key) {
    if (this.stuck) return;
    if (this.menu === 'model' || this.menu === 'switch') return this.modelKey(key);
    if (key === '\x1b[C') this.mark = Math.min(4, this.mark + 1);
    else if (key === '\x1b[D') this.mark = Math.max(0, this.mark - 1);
    else if (key === '\x1b') { this.menu = ''; this.answer('/effort', 'Cancelled'); }
    else if (key === 's' && (this.session || this.mark === 4)) { this.menu = ''; this.effort = this.shownEffort = LEVELS[this.mark]; this.answer('/effort', `Set effort level to ${this.effort} (this session only): Comprehensive implementation with extensive testing`); }
    else { this.menu = ''; this.savedDefault = `${key}:${LEVELS[this.mark]}`; }
  }
  get offered() { return this.earlier ? [...CLAUDE_MODELS, ...EARLIER] : CLAUDE_MODELS; }
  modelKey(key) {
    const { length } = this.offered, [, picked] = this.offered[this.mark], asking = this.menu === 'switch';
    const set = () => { this.menu = ''; this.row = this.mark; this.model = picked; this.answer('/model', this.keeps || `Set model to ${picked} for this session only`); };
    if (asking) { if (key === '\r') set(); else { this.menu = ''; this.answer('/model', `Kept model as ${this.model}`); } }
    else if (key === '\x1b[A') this.mark = (this.mark + length - 1) % length;
    else if (key === '\x1b[B') this.mark = (this.mark + 1) % length;
    else if (key === '\x1b') { this.menu = ''; this.answer('/model', `Kept model as ${this.model}`); }
    else if (key === 's' && this.session) { if (this.cached && picked !== this.model) this.menu = 'switch'; else set(); }
    else { this.menu = ''; this.savedDefault = `${key}:${picked}`; }
  }
  modelMenu() {
    const rule = '▔'.repeat(this.cols), narrow = this.cols < 80, from = Math.max(0, this.mark - 9);
    if (this.menu === 'switch') return [rule, '  Switch model?', '  Your next response will be slower and use more tokens', '', `  ❯ 1. Yes, switch to ${this.offered[this.mark][1]}`, '    2. No, go back', '', '  enter to confirm · esc to cancel'];
    const foot = [...(narrow ? [] : ['↑/↓ to navigate']), ...(this.session ? ['s to use this session only'] : []), 'enter to save', 'esc to'].join(' · ');
    return [rule, '  Select model', '  Your pick is the default for new sessions. For other', '  models, use --model.', '',
      ...(from ? [`    ↑ ${from} more`] : []), ...this.offered.map(([row, model], at) => `  ${at === this.mark ? '❯' : ' '} ${at + 1}. ${(row + (at === (this.row ?? 0) ? ' ✔' : '')).padEnd(25)}  ${model}${narrow ? '' : ' · What it is for'}`).slice(from, from + 10), ...(this.offered.length > from + 10 ? [`    ↓ ${this.offered.length - from - 10} more`] : []),
      '', `  ◐ ${this.effort[0].toUpperCase()}${this.effort.slice(1)} effort (default) ←/→ to adjust`, '', '  Use /fast to turn on fast mode (Opus 5.5).', '', ...(narrow ? [`  ${foot}`, '  cancel'] : [`  ${foot} cancel`])];
  }
  slider() {
    const foot = this.session && this.mark === 4 ? ['  ←/→ to adjust · enter to use this session only · esc to cancel'] : this.session ? ['  ←/→ to adjust · s to use this session only · enter to save · esc to cancel'] : ['  ←/→ to adjust · enter to confirm · esc to cancel'];
    const state = `Ultracode  ${this.ultracode ? 'on' : 'off'}`;
    if (this.cols < 50) return ['▔'.repeat(this.cols), '  Effort', '', `             ${this.mark ? '‹ ' : ''}${LEVELS[this.mark]}${this.mark < 4 ? ' ›' : ''}`, '', `             ${state}`, '             tab to toggle', '', '  ←/→ to adjust · s to use this', '  session only · enter to save · esc', '  to cancel'];
    const pad = ' '.repeat(39), at = [1, 10, 20, 29, 39][this.mark];
    return [`${'▔'.repeat(this.cols - 46)} Fast mode is now available · /fast to turn on ▔`, '  Effort', '', `${pad}Faster                             Smarter`, `${pad}${'─'.repeat(at)}▲${'─'.repeat(41 - at)}      ${state}`, `${pad}low     medium     high     xhigh      max      tab to toggle`, '', ...foot];
  }
  rows() {
    const label = [this.ultracode && 'ultracode', this.fast && '↯ /fast'].filter(Boolean).join(' · ');
    const head = [' ▐▛███▛█   Claude Code v2.1.357', `▝▜██████▀  ${this.model}${this.shownEffort ? ` with ${this.shownEffort} effort` : ''} · Claude Team`, ' ▝▝   ▝▝   ~/work', '', ...this.log];
    if (this.menu) return [...head, ...(this.menu === 'slider' ? this.slider() : this.modelMenu())];
    if (this.question) return [...head, '─'.repeat(this.cols), ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No', '', ' Esc to cancel · Tab to amend'];
    const name = /^\/(effort|fast|model)$/u.exec(this.box)?.[1];
    const list = name && this.listed ? [`  ❯ /${name}                         Set it`, '    /code-review                     Review the current diff'] : [];
    return [...head, ...(this.working ? ['✢ Nucleating… (12s · ↓ 1.0k tokens)', ''] : []), ...(this.below ? [] : list),
      // An empty box holds a faint suggestion under the cursor's own cell.
      label ? `${'─'.repeat(this.cols - label.length - 3)} ${label} ─` : '─'.repeat(this.cols), this.box || !this.suggests ? `❯ ${this.box}` : '❯ \x1b[7mT\x1b[27;2mry "fix lint"\x1b[22m', '─'.repeat(this.cols), ...(this.below && list.length ? list : [
      line('  ⏵⏵ auto mode on (shift+tab to cycle)', this.footer ? `◉ ${this.effort} · ${this.ultracode ? 'ultracode · ' : ''}/effort` : '', this.cols)])];
  }
}
const NAMES = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', persistent: 'Persistent', max: 'Max', ultra: 'Ultra' };
class Codex extends Screen {
  constructor(options = {}) { super({ effort: 'low', fast: false, statusRow: true, models: ['GPT-6.3-Astra', 'GPT-6.2-Sol', 'GPT-6.1 Terra'], model: 'GPT-6.3-Astra', ...options }); this.provider = 'codex'; }
  enter(text) {
    if (!text) return;
    if (text === '/model' && this.listed) { this.menu = 'model'; this.mark = this.models.indexOf(this.model); return; }
    if (text === '/fast' && this.listed) { this.fast = !this.fast; this.log.push(`• Service tier set to ${this.fast ? 'priority' : 'default'}`, ''); return; }
    // Codex sends what it does not know as a command; a bare unknown name it leaves in the box.
    if (/^\/[a-z]+$/u.test(text)) { this.log.push(`• Unrecognized command '${text}'. Type "/" for a list of supported commands.`, ''); this.box = text; this.enters = (this.enters || 0) + 1; } else this.messages.push(text);
  }
  list() {
    if (this.menu === 'model') return this.models.map(name => name + (name === this.model ? ' (current)' : ''));
    if (this.menu === 'advanced') return ['Max', 'Ultra'];
    const plain = ['low', 'medium', 'high', 'xhigh', ...(this.model === 'GPT-6.3-Astra' ? ['persistent'] : [])];
    return [...plain.map(level => `${NAMES[level]}${level === 'low' ? ' (default)' : ''}${level === this.effort ? ' (current)' : ''}`), `More reasoning…${plain.includes(this.effort) ? '' : ' (current)'}`];
  }
  // Codex shows `window` rows of a long list, scrolled to the marked one.
  part(rows) {
    const from = Math.max(0, this.mark + 1 - (this.window || rows.length));
    return rows.map((row, index) => [row, index]).slice(from, from + (this.window || rows.length));
  }
  menuKey(key) {
    if (this.stuck) return;
    const rows = this.list(), label = rows[this.mark].replace(/ \(.*/u, ''), level = Object.keys(NAMES).find(id => NAMES[id] === label);
    if (key === '\x1b[A') this.mark = (this.mark + rows.length - 1) % rows.length;
    else if (key === '\x1b[B') this.mark = (this.mark + 1) % rows.length;
    else if (key === '\x1b') { const back = { model: '', level: 'model', advanced: 'level' }[this.menu]; this.menu = back; this.mark = 0; }
    else if (key === '\r' && this.menu === 'model') { this.model = label; this.menu = 'level'; this.mark = Math.max(0, this.list().findIndex(row => row.includes('(current)'))); }
    else if (key === '\r' && label === 'More reasoning…') { this.menu = 'advanced'; this.mark = 0; }
    else if (key === 's' && level) { this.menu = ''; this.effort = level; this.log.push(`• Model changed to ${this.model.toLowerCase()} ${level} for this session only`, ''); }
    else { this.savedDefault = `${JSON.stringify(key)}:${label}`; this.menu = ''; }
  }
  rows() {
    const head = ['  >_ OpenAI Codex (v0.179.0)', '     ~/work', '', ...this.log], rule = '─'.repeat(this.cols);
    if (this.menu) {
      const title = { model: 'Select Model and Effort', level: `Select Reasoning Level for ${this.model}`, advanced: 'Advanced Reasoning' }[this.menu], rows = this.list();
      const opens = this.menu === 'model' || rows[this.mark].startsWith('More');
      return [...head, `  ${title}`, ...(this.menu === 'advanced' ? ['  ⚠ Consumes usage limits faster'] : []), '', ...this.part(rows).map(([row, index]) => `${index === this.mark ? '›' : ' '} ${index < 9 ? `${index + 1}. ` : '    '}${row.padEnd(26)}  What it is for`), '', opens ? '  enter select · esc back' : '  enter default · s session · esc back'];
    }
    const glyph = this.effort === 'ultra' ? '»' : '›', name = /^\/(model|fast)$/u.exec(this.box)?.[1];
    return [...head, ...(name && this.listed ? [`› /${name}  what it does`] : []), rule, `${glyph} ${this.box || 'Ask Codex to do anything'}`, rule,
      ...(this.statusRow ? [`  ${this.model} ${this.effort}${this.fast ? ' fast' : ''} · ~/work`] : [this.ownLine || '                       M A X']), '  ← for agents · ? for shortcuts'];
  }
}

const speeds = [{ id: 'priority', label: 'Fast', times: '2', moreUsage: true }];
const levels = efforts => ({ efforts, defaultEffort: 'low', speeds });
const OPTIONS = {
  claude: { efforts: LEVELS, defaultEffort: 'medium', speeds: [], models: { opus: { efforts: LEVELS, defaultEffort: 'medium', speeds: [] }, sonnet: { efforts: LEVELS, defaultEffort: '', speeds: [] } } },
  codex: { ...levels([]), models: { 'gpt-6.3-astra': levels(['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent']), 'gpt-6.1-terra': levels(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']) } },
};
const NAMED = CLAUDE_MODELS.map(([row, label], at) => ({ id: at ? row.toLowerCase() : 'default', label, row, efforts: LEVELS })).concat(EARLIER.map(([label]) => ({ id: `claude-${label.toLowerCase().replace(/[ .]/gu, '-')}`, label, row: label, efforts: LEVELS, earlier: true, usual: 'high' })));
const CODEX_MODELS = ['GPT-6.3-Astra', 'GPT-6.2-Sol', 'GPT-6.1 Terra'].map(label => ({ id: label.toLowerCase().replace(/ /gu, '-'), label }));
const CLAUDE = { darwin: '/bin/claude', win32: 'C:\\Users\\me\\.local\\bin\\claude.exe' };
function world(directory, ai, { log = '', native = {}, platform = 'darwin', claude = CLAUDE[platform], options = OPTIONS } = {}) {
  const session = { id: 'terminal:1', creationId: 'workspace:one', pid: 100, status: 'running', cols: ai.cols, rows: 40, title: 'zsh' };
  const live = full => ({ ...session, outputSequence: ai.sequence, ...(full ? { replay: ai.replay() } : {}) });
  // Time passes only while the code waits, so a slow computer changes nothing.
  const w = { ai, session, before: null, time: 0, started: Date.now(), refresh: null, native: { available: false, ...native, ...(log ? { source: { file: log } } : {}) }, processes: [{ pid: 101, ancestorPids: [100], provider: ai.provider }] };
  const manager = {
    list: () => [live(false)], get: async (id, full) => id === session.id ? live(full) : null, rawWriteDeliverySupported: () => true,
    write: async (id, data, { expectedOutputSequence } = {}) => {
      await w.before?.(data);
      if (expectedOutputSequence !== undefined && expectedOutputSequence !== ai.sequence) throw Object.assign(new Error('stale'), { code: 'TERMINAL_PROMPT_STALE', deliveryState: 'rejected' });
      ai.type(data); return { ok: true };
    },
    respond: async (id, key) => { ai.type(key); return { ok: true }; },
  };
  w.now = () => w.started + w.time;
  w.app = new TerminalCollaboration({ directory, manager: () => manager, enableControl: false, now: w.now,
    activity: { observe: async (members, frames) => { await w.refresh; w.seen = frames.get(session.id)?.text; return new Map(); } }, completion: { observe: async () => w.native },
    monitor: { scan: () => ({ available: true, processes: w.processes }) },
    chatProviders: new ChatProviders({ platform, options: async () => options, models: async () => ({ codex: CODEX_MODELS }), claudeList: async () => NAMED, env: {}, resolve: () => claude, probe: () => ({ claude, codex: 'C:\\npm\\codex.cmd' }), version: async () => '2.1.357 (Claude Code)' }) });
  w.app.settings.clock = () => w.time;
  w.app.settings.pause = async (ms = 20) => { w.time += ms; await new Promise(setImmediate); };
  w.sync = () => w.app.sync({ groups: [{ id: 'panel', cwd: '/', members: [live(false)] }], frames: [{ id: session.id, creationId: session.creationId, outputSequence: ai.sequence, inputDraft: '', text: w.drawn() }] });
  w.drawn = () => ai.rows().join('\n').replace(/\x1b\[[\d;]*m/gu, '');
  w.target = { groupId: 'panel', targetId: session.id, targetCreationId: session.creationId, targetProviderPid: 101, targetProvider: ai.provider };
  w.read = () => w.app.chatSettings({ operation: 'chat-settings', ...w.target });
  w.set = (name, value, id = randomUUID()) => w.app.chatSetting({ operation: 'chat-setting', id, name, value, ...w.target });
  // Nothing went to the AI, nothing became the person's default, nothing is left open.
  w.clean = () => { assert.deepEqual(ai.messages, []); assert.equal(ai.savedDefault, ''); assert.equal(ai.menu, ''); assert.equal(ai.box, ''); };
  return w;
}

function registerChatSettingsTests({ test }) {
  const scenario = (name, action) => test(`chat settings: ${name}`, async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-chat-settings-'));
    try { await action(directory); } finally { fs.rmSync(directory, { recursive: true, force: true }); }
  });
  const open = async (directory, ai, options) => { const w = world(directory, ai, options); await w.sync(); return w; };

  // Without the model lists that come with every answer.
  const only = ({ model, modelName, models, speeds, hasUltracode, ...rest }) => rest, changed = ({ efforts, defaultEffort, ...rest }) => only(rest);

  for (const cols of [120, 60]) scenario(`Claude's model is changed for this chat only (${cols} columns)`, async directory => {
    const w = await open(directory, new Claude({ cols }));
    const result = await w.set('model', 'sonnet');
    assert.deepEqual([result.ok, result.model, result.modelName, result.error], [true, 'sonnet', 'Sonnet 5.6', '']);
    assert.deepEqual(w.ai.keys, ['/model', '\r', '\x1b[B'.repeat(3), 's'], 'arrows go together, never Enter'); assert.equal(w.ai.model, 'Sonnet 5.6'); w.clean();
    const { length } = w.ai.keys; assert.equal((await w.set('model', 'sonnet')).ok, true); assert.equal(w.ai.keys.length, length, 'the model in use types nothing');
    // Back up the list; the conversation so far has to be read again, which the person knew.
    w.ai.cached = true; const back = await w.set('model', 'fable');
    assert.deepEqual([back.ok, back.modelName, w.ai.model], [true, 'Fable 5.2', 'Fable 5.2']); assert.deepEqual(w.ai.keys.slice(length), ['/model', '\r', '\x1b[A', 's', '\r']); w.clean();
    // What the person reported: with the model changed, Ultracode still goes on.
    assert.deepEqual([(await w.set('ultracode', 'on')).ultracode, (await w.read()).modelName], [true, 'Fable 5.2']); w.clean();
  });
  for (const cols of [120, 60]) scenario(`an earlier model is picked where this chat has them in its menu (${cols} columns)`, async directory => {
    const w = await open(directory, new Claude({ cols, earlier: true }));
    assert.deepEqual((await w.read()).models.filter(item => item.earlier), [], 'started without them: not offered');
    assert.equal((await w.set('model', 'claude-opus-4-6')).code, 'INVALID_REQUEST'); assert.deepEqual(w.ai.keys, []);
    w.processes[0].earlierModels = true;
    assert.deepEqual((await w.read()).models.filter(item => item.earlier).map(item => item.label), EARLIER.map(([name]) => name));
    // The last row is not on the screen at first.
    const result = await w.set('model', 'claude-fable-5');
    assert.deepEqual([result.ok, result.model, result.modelName, w.ai.model], [true, 'claude-fable-5', 'Fable 5', 'Fable 5']); w.clean();
    assert.equal((await w.set('model', 'opus')).ok, true); assert.equal(w.ai.model, 'Opus 5.6'); w.clean();
  });
  scenario('"max" has a footer of its own, and arrows a menu lost are pressed again', async directory => {
    const w = await open(directory, new Claude({ deaf: 1 })), max = await w.set('effort', 'max');
    assert.deepEqual([max.ok, max.effort, w.ai.effort], [true, 'max', 'max']); w.clean();
    assert.equal((await w.set('effort', 'low')).ok, true); assert.equal(w.ai.effort, 'low'); w.clean();
    w.ai.deaf = 1; assert.equal((await w.set('model', 'haiku')).ok, true); assert.equal(w.ai.model, 'Haiku 5.5'); w.clean();
  });
  scenario('a model menu that is not the expected one changes nothing', async directory => {
    const saves = await open(directory, new Claude({ session: false }));
    assert.equal((await saves.set('model', 'haiku')).code, 'UNSUPPORTED'); assert.equal(saves.ai.model, 'Opus 5.6'); saves.clean();
    const kept = await open(directory, new Claude({ keeps: 'Kept model as Opus 5.6' })), refused = await kept.set('model', 'haiku');
    assert.equal(refused.code, 'REFUSED'); assert.match(refused.error, /Kept model/u); kept.clean();
    for (const value of ['default', 'other', '', 'Sonnet 5.6']) assert.equal((await kept.set('model', value)).code, 'INVALID_REQUEST', value);
    const asked = await open(directory, new Claude({ menu: 'model', mark: 0 }));
    assert.equal((await asked.set('effort', 'high')).code, 'QUESTION', 'one the person opened is theirs to answer'); assert.deepEqual(asked.ai.keys, []);
  });
  scenario('Codex\'s model is changed with the level in use, or the new model\'s own', async directory => {
    const w = await open(directory, new Codex({ effort: 'high' }));
    const result = await w.set('model', 'gpt-6.1-terra');
    assert.deepEqual([result.ok, result.model, result.effort, w.ai.model, w.ai.effort], [true, 'gpt-6.1-terra', 'high', 'GPT-6.1 Terra', 'high']); w.clean();
    const other = await open(directory, new Codex({ effort: 'persistent' }));
    const plain = await other.set('model', 'gpt-6.1-terra');
    assert.deepEqual([plain.ok, plain.effort, other.ai.model, other.ai.effort], [true, 'low', 'GPT-6.1 Terra', 'low']); other.clean();
    const ultra = await open(directory, new Codex({ effort: 'ultra' }));
    assert.deepEqual([(await ultra.set('model', 'gpt-6.1-terra')).ok, ultra.ai.model, ultra.ai.effort], [true, 'GPT-6.1 Terra', 'ultra']); ultra.clean();
    // Nothing is known of this one's levels, so Enter could save it as the default.
    assert.equal((await ultra.set('model', 'gpt-6.2-sol')).code, 'UNSUPPORTED'); ultra.clean();
  });
  scenario('reading types nothing and never guesses', async directory => {
    const w = await open(directory, new Claude({ model: 'Sonnet 5.6' }));
    const first = await w.read();
    assert.deepEqual([first.model, first.modelName, first.models.map(item => item.label)], ['sonnet', 'Sonnet 5.6', ['Opus 5.6', 'Fable 5.2', 'Sonnet 5.6', 'Haiku 5.5']]);
    assert.deepEqual(only(first), { ok: true, efforts: LEVELS, defaultEffort: '', effort: '', ultracode: false, speed: '', known: true });
    assert.deepEqual(first.speeds, [{ id: 'fast', label: 'Fast', times: '', extraCost: true, runsOn: 'Opus 5.5', saved: true }], 'Fast can be turned on from every model');
    Object.assign(w.ai, { model: 'Opus 5.6', shownEffort: 'high', ultracode: true, fast: true }); w.ai.sequence++;
    const second = await w.read();
    assert.deepEqual([second.effort, second.ultracode, second.speed, second.defaultEffort], ['high', true, 'fast', 'medium']);
    w.ai.question = true; w.ai.sequence++;
    const asked = await w.read();
    assert.deepEqual([asked.ok, asked.known, asked.speed], [true, false, null], 'the input box is not on the screen');
    assert.equal((await w.app.chatSettings({ ...w.target, targetProviderPid: 999 })).code, 'SESSION_CHANGED');
    assert.deepEqual(w.ai.keys, []);
    const codex = await open(directory, new Codex({ model: 'GPT-6.1 Terra', effort: 'ultra', fast: true }));
    const read = await codex.read();
    assert.deepEqual([read.effort, read.speed, read.efforts.at(-1), read.speeds[0].saved], ['ultra', 'priority', 'ultra', true]);
    codex.ai.statusRow = false; codex.ai.sequence++;
    assert.deepEqual([(await codex.read()).speed, (await codex.read()).effort, (await codex.read()).efforts.length], [null, '', 6], 'its lists stand while the row is covered');
    const unseen = await (await open(directory, new Codex({ statusRow: false }))).read();
    assert.deepEqual([unseen.known, unseen.speed, unseen.effort, unseen.efforts, unseen.speeds], [false, null, '', [], []], 'a model never seen has no lists');
  });

  scenario('the log says the effort when the screen does not', async directory => {
    const file = path.join(directory, 'session.jsonl');
    const row = (at, value) => JSON.stringify({ timestamp: new Date(at).toISOString(), ...value });
    fs.writeFileSync(file, [row(1000, { type: 'assistant', effort: 'high', message: { role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: 'Set effort level to low' }] } }),
      row(2000, { type: 'assistant', isSidechain: true, effort: 'low', message: { role: 'assistant', model: 'claude-haiku-5-5', content: [] } })].join('\n') + '\n');
    assert.deepEqual(await logged('claude', file), { effort: 'high', model: 'Opus 5.6', at: 1000, modelAt: 1000 });
    fs.appendFileSync(file, row(3000, { type: 'user', message: { role: 'user', content: '<local-command-stdout>Set effort level to \x1b[1mmax\x1b[22m (this session only): …</local-command-stdout>' } }) + '\n');
    assert.equal((await logged('claude', file)).effort, 'max');
    // Right after a change the log is still behind: the old value must not come back.
    const w = await open(directory, new Claude({ effort: 'max' }), { log: file });
    assert.equal((await w.read()).effort, 'max');
    assert.equal((await w.set('effort', 'low')).ok, true);
    w.ai.shownEffort = ''; w.ai.log = []; w.ai.sequence++;
    assert.equal((await w.read()).effort, 'low');
    fs.appendFileSync(file, row(w.now() + 1000, { type: 'assistant', effort: 'xhigh', message: { role: 'assistant', model: 'claude-opus-5-6', content: [] } }) + '\n');
    assert.equal((await w.read()).effort, 'xhigh', 'changed in the terminal since');
  });

  for (const [cols, below] of [[120, false], [40, false], [120, true]]) scenario(`Claude's effort is set for this session only (${cols} columns, its command list ${below ? 'below' : 'above'} the box)`, async directory => {
    const w = await open(directory, new Claude({ cols, below })), id = randomUUID();
    const [first, again] = await Promise.all([w.set('effort', 'xhigh', id), w.set('effort', 'xhigh', id)]);
    assert.deepEqual(changed(first), { ok: true, code: '', error: '', effort: 'xhigh', ultracode: false, speed: '' }); assert.deepEqual(again, first);
    assert.deepEqual(w.ai.keys, ['/effort', '\r', '\x1b[C'.repeat(2), 's'], 'never Enter in the slider');
    assert.equal(w.ai.effort, 'xhigh'); w.clean();
    assert.equal((await w.set('effort', 'xhigh', id)).ok, true); assert.equal(w.ai.keys.length, 4, 'the same request later types nothing');
    assert.equal((await w.set('effort', 'low', id)).code, 'INVALID_REQUEST', 'the same id for something else');
    assert.equal((await w.set('effort', 'low')).ok, true); assert.equal(w.ai.effort, 'low'); w.clean();
    assert.equal((await w.set('effort', 'low')).ok, true); assert.equal(w.ai.keys.length, 4 + 4, 'already so: nothing to type');
  });

  // Only Claude's own .exe says its version on Windows; an npm .cmd is not asked.
  scenario('an npm Claude on Windows offers no Ultracode, and its levels are set as anywhere', async directory => {
    const w = await open(directory, new Claude(), { platform: 'win32', claude: 'C:\\npm\\claude.cmd' });
    assert.deepEqual((await w.read()).efforts, LEVELS);
    assert.equal((await w.set('ultracode', 'on')).code, 'INVALID_REQUEST'); assert.deepEqual(w.ai.keys, []);
    assert.equal((await w.set('effort', 'high')).ok, true); assert.deepEqual(w.ai.keys, ['/effort', '\r', '\x1b[C', 's']); w.clean();
  });

  for (const platform of ['darwin', 'win32']) scenario(`Ultracode goes on and off beside the level (${platform})`, async directory => {
    const w = await open(directory, new Claude({ effort: 'high', footer: true, below: true }), { platform });
    const before = await w.read(); assert.deepEqual([before.hasUltracode, before.efforts], [true, LEVELS], 'it is not one of the levels');
    const on = await w.set('ultracode', 'on');
    assert.deepEqual([on.ok, on.effort, on.ultracode], [true, 'high', true]); assert.deepEqual(w.ai.keys, ['/effort', ' ultracode', '\r']);
    w.ai.keys = []; const level = await w.set('effort', 'medium');
    assert.deepEqual([level.ok, level.effort, level.ultracode, w.ai.ultracode], [true, 'medium', true, true], 'another level leaves it on'); assert.deepEqual(w.ai.keys, ['/effort', '\r', '\x1b[D', 's']);
    w.ai.keys = []; const off = await w.set('ultracode', '');
    assert.deepEqual([off.ok, off.effort, off.ultracode], [true, 'medium', false], 'and off keeps the level'); assert.deepEqual(w.ai.keys, ['/effort', ' ultracode off', '\r']);
    w.ai.keys = []; assert.equal((await w.set('ultracode', '')).ok, true); assert.deepEqual(w.ai.keys, []);
    assert.equal((await w.set('effort', 'ultracode')).code, 'INVALID_REQUEST'); w.clean();
  });

  scenario('Claude\'s Fast is typed only when it changes, and a refusal is told in Claude\'s words', async directory => {
    const w = await open(directory, new Claude());
    assert.equal((await w.set('speed', '')).ok, true); assert.deepEqual(w.ai.keys, []);
    const on = await w.set('speed', 'fast');
    assert.deepEqual([on.ok, on.speed], [true, 'fast']); assert.deepEqual(w.ai.keys, ['/fast', ' on', '\r']);
    assert.equal((await w.read()).speed, 'fast');
    assert.equal((await w.set('speed', '')).speed, ''); assert.equal(w.ai.fast, false);
    w.ai.refuses = 'Fast mode requires usage credits';
    const refused = await w.set('speed', 'fast');
    assert.deepEqual([refused.ok, refused.code, refused.speed], [false, 'REFUSED', '']); assert.match(refused.error, /requires usage credits/u);
    w.clean();
  });

  for (const [value, keys] of [['high', ['\x1b[B'.repeat(2), 's']], ['persistent', ['\x1b[B'.repeat(4), 's']],
    ['ultra', ['\x1b[B'.repeat(5), '\r', '\x1b[B', 's']], ['max', ['\x1b[B'.repeat(5), '\r', 's']]]) scenario(`Codex's effort ${value} is found by its words and set for this session only`, async directory => {
    const w = await open(directory, new Codex());
    const result = await w.set('effort', value);
    assert.deepEqual([result.ok, result.effort, w.ai.effort, w.ai.model], [true, value, value, 'GPT-6.3-Astra']);
    assert.deepEqual(w.ai.keys, ['/model', '\r', '\r', ...keys]); w.clean();
    assert.equal((await w.set('effort', 'low')).ok, true, 'and back, from the "»" box too'); assert.equal(w.ai.effort, 'low'); w.clean();
  });

  scenario('a long Codex list is scrolled to the model, also past its numbered rows', async directory => {
    const models = ['GPT-6.3-Astra', ...Array.from({ length: 9 }, (_, at) => `GPT-X${at}`), 'GPT-6.1 Terra', 'GPT-Y'];
    for (const cols of [120, 60]) {
      const w = await open(directory, new Codex({ models, window: 8, cols }));
      assert.deepEqual([(await w.set('model', 'gpt-6.1-terra')).ok, w.ai.model, w.ai.effort], [true, 'GPT-6.1 Terra', 'low']); w.clean();
      assert.deepEqual([(await w.set('effort', 'high')).ok, w.ai.model, w.ai.effort], [true, 'GPT-6.1 Terra', 'high'], 'and its level from there'); w.clean();
      assert.deepEqual([(await w.set('model', 'gpt-6.3-astra')).ok, w.ai.model], [true, 'GPT-6.3-Astra']); w.clean();
    }
  });
  scenario('a Codex model further down its list is never changed', async directory => {
    const w = await open(directory, new Codex({ model: 'GPT-6.1 Terra' }));
    assert.equal((await w.set('effort', 'medium')).ok, true);
    assert.deepEqual([w.ai.model, w.ai.effort], ['GPT-6.1 Terra', 'medium']); w.clean();
    assert.equal((await w.set('effort', 'persistent')).code, 'INVALID_REQUEST', 'not a level of this model');
  });

  scenario('Codex\'s speed command toggles, so its state is read first', async directory => {
    const w = await open(directory, new Codex());
    assert.equal((await w.set('speed', 'priority')).speed, 'priority');
    assert.equal((await w.set('speed', 'priority')).ok, true); assert.deepEqual(w.ai.keys, ['/fast', '\r'], 'typed once, without arguments');
    assert.equal((await w.set('speed', '')).speed, ''); assert.equal(w.ai.fast, false); w.clean();
    // The status row can be a moment behind Codex's own word.
    const rows = w.ai.rows.bind(w.ai); w.ai.rows = () => rows().map(row => row.replace(/ (?:low|max) · ~/u, ' low · ~'));
    assert.equal((await w.set('effort', 'max')).effort, 'max'); assert.equal((await w.read()).effort, 'max');
    const other = await open(directory, new Codex({ fast: true }));
    other.ai.rows = () => Codex.prototype.rows.call(other.ai).map(row => row.replace(' fast ·', ' turbo ·')); other.ai.sequence++;
    const result = await other.set('speed', '');
    assert.deepEqual([result.code, result.speed], ['SCREEN', null], 'a speed that is not in the list is not called standard'); assert.deepEqual(other.ai.keys, []);
  });

  // An unknown command would go to the model as a message.
  scenario('a Codex speed is typed by its own command only, whatever its name says', async directory => {
    const named = tiers => ({ ...OPTIONS, codex: { ...OPTIONS.codex, models: { 'gpt-6.3-astra': { ...OPTIONS.codex.models['gpt-6.3-astra'], speeds: tiers.map(([id, label]) => ({ id, label, times: '', moreUsage: true })) } } } });
    for (const label of ['New', 'Compact', 'Quit', 'Fast']) {
      const w = await open(directory, new Codex(), { options: named([['turbo', label], ['constructor', label], ['priority', 'Fast']]) });
      assert.deepEqual((await w.read()).speeds.map(item => item.id), ['priority'], 'one with no known command is not offered');
      assert.equal((await w.set('speed', 'turbo')).code, 'INVALID_REQUEST'); assert.deepEqual(w.ai.keys, []); w.clean();
    }
    // Fast under another name is still /fast; one that is on already is named, and not turned off by a guess.
    const other = await open(directory, new Codex(), { options: named([['priority', 'Quit']]) });
    await other.set('speed', 'priority'); assert.equal(other.ai.keys[0], '/fast');
    const on = await open(directory, new Codex({ fast: true }), { options: named([['turbo', 'Fast']]) });
    assert.deepEqual([(await on.read()).speed, (await on.read()).speeds.length, (await on.set('speed', '')).code], ['turbo', 1, 'UNSUPPORTED']); assert.deepEqual(on.ai.keys, []);
  });

  for (const [AI, name, value] of [[Codex, 'speed', 'priority'], [Codex, 'effort', 'high'], [Claude, 'speed', 'fast'], [Claude, 'effort', 'high'], [Claude, 'ultracode', 'on']]) scenario(`a command ${AI.name} does not list is not submitted (${value})`, async directory => {
    const w = await open(directory, new AI({ listed: false }));
    const result = await w.set(name, value);
    assert.deepEqual([result.ok, result.code], [false, 'UNSUPPORTED']);
    assert.ok(!w.ai.keys.includes('\r'), 'no Enter'); assert.equal(w.ai.keys.length, 2, 'typed, then taken back');
    w.clean();
  });

  scenario('nothing is typed while the AI works, asks, or holds a draft', async directory => {
    for (const [change, code] of [[{ working: true }, 'BUSY'], [{ question: true }, 'QUESTION'], [{ box: '쓰던 글' }, 'DRAFT'], [{ menu: 'slider', mark: 1 }, 'QUESTION']]) {
      const w = await open(directory, new Claude(change));
      assert.equal((await w.set('effort', 'high')).code, code); assert.deepEqual(w.ai.keys, []);
    }
    const busy = await open(directory, new Claude(), { native: { available: true, state: 'working' } });
    assert.equal((await busy.set('effort', 'high')).code, 'BUSY');
    const menu = await open(directory, new Codex({ menu: 'model', mark: 0 }));
    assert.equal((await menu.set('effort', 'high')).code, 'QUESTION'); assert.deepEqual(menu.ai.keys, []);
    const w = await open(directory, new Claude());
    for (const [name, value] of [['effort', 'turbo'], ['effort', ''], ['speed', 'priority'], ['model', 'gpt'], ['folder', 'opus'], ['effort', undefined]]) assert.equal((await w.set(name, value)).code, 'INVALID_REQUEST');
    assert.equal((await w.app.chatSetting({ id: 'x', name: 'effort', value: 'high', ...w.target })).code, 'INVALID_REQUEST');
    assert.equal((await w.app.chatSetting({ id: randomUUID(), name: 'effort', value: 'high', ...w.target, targetCreationId: 'other' })).code, 'SESSION_CHANGED');
    assert.deepEqual(w.ai.keys, []);
  });

  scenario('a menu that is not the expected one is closed again', async directory => {
    const old = await open(directory, new Claude({ session: false }));
    const result = await old.set('effort', 'high');
    assert.deepEqual([result.ok, result.code, result.effort], [false, 'UNSUPPORTED', '']); assert.equal(old.ai.keys.at(-1), '\x1b'); old.clean();
    const less = await open(directory, new Codex());
    const list = less.ai.list; less.ai.list = function levelsLeftOut() { return list.call(this).filter(row => !row.startsWith('High')); };
    assert.equal((await less.set('effort', 'high')).ok, false); less.clean();
    assert.deepEqual(less.ai.keys.slice(-2), ['\x1b', '\x1b'], 'one level at a time');
    const stuck = await open(directory, new Claude({ stuck: true }));
    assert.equal((await stuck.set('effort', 'high')).code, 'MENU_OPEN', 'the person is told when it could not be closed');
    assert.ok(stuck.ai.keys.filter(key => key === '\x1b').length <= Math.ceil(5000 / 120) + 1, `${stuck.ai.keys.length} keys: one Escape per wait of 120 ms`);
    assert.equal(stuck.app.settings.holds('terminal:1'), false);
  });

  scenario('a screen that moves on between the look and the key is looked at again', async directory => {
    const w = await open(directory, new Codex()); let moves = 3;
    w.before = () => { if (moves-- > 0) w.ai.sequence++; };
    assert.equal((await w.set('effort', 'medium')).ok, true); assert.deepEqual(w.ai.keys, ['/model', '\r', '\r', '\x1b[B', 's']); w.clean();
  });

  scenario('Codex\'s drifting dots over an untouched screen neither block nor confuse it', async directory => {
    const w = await open(directory, new Codex()), plain = w.ai.rows.bind(w.ai), get = w.app.manager().get; let turn = 0;
    // It redraws until the first key; every write in between finds a newer screen.
    w.ai.rows = () => w.ai.keys.length ? plain() : ['⣀⣤⣤⣤⣀⣀', ...plain().map((row, index) => `${row.replace('› Ask', '›⠁Ask').padEnd(60 + (turn + index) % 9)}⠂`)];
    w.app.manager().get = async (...args) => { if (!w.ai.keys.length) { turn++; w.ai.sequence++; } return get(...args); };
    w.before = () => { if (!w.ai.keys.length) w.ai.sequence++; };
    const read = await w.read(); assert.deepEqual([read.known, read.effort, read.speed], [true, 'low', '']);
    assert.equal((await w.set('effort', 'high')).ok, true); assert.deepEqual(w.ai.keys.slice(0, 3), ['/model', '\r', '\r']); w.clean();
  });

  scenario('the animation after "ultra" is waited out, not called busy', async directory => {
    const w = await open(directory, new Codex({ effort: 'ultra' })), rows = w.ai.rows.bind(w.ai), get = w.app.manager().get; let until = 0;
    assert.equal((await w.read()).effort, 'ultra');
    // 2.2 s, as measured in Codex 0.179.0; it redraws all the time meanwhile.
    const playing = () => w.time < until;
    w.ai.rows = () => rows().map(row => playing() && / · ~\/work$/u.test(row) ? '            U        L    T    R        A' : row);
    w.app.manager().get = async (...args) => { if (playing()) w.ai.sequence++; return get(...args); };
    until = w.time + 2200; const read = await w.read();
    assert.deepEqual([read.known, read.speed, read.efforts.length, read.speeds.length], [false, null, 7, 1], 'the lists stay while the row is covered');
    w.before = () => assert.equal(playing(), false, 'no key into the animation');
    const result = await w.set('speed', 'priority');
    assert.deepEqual([result.ok, result.speed], [true, 'priority']); assert.deepEqual(w.ai.keys, ['/fast', '\r']); w.clean();
    // Not for ever, and with no key.
    const other = w.ai.keys.length, from = w.time; until = Infinity;
    assert.equal((await w.set('speed', '')).code, 'BUSY'); assert.equal(w.ai.keys.length, other);
    assert.ok(w.time - from >= 3000 && w.time - from < 4000, `looked again for ${w.time - from} ms`);
  });

  scenario('a Codex whose status line is the person\'s own is set by the model its log names', async directory => {
    const file = path.join(directory, 'rollout.jsonl');
    fs.writeFileSync(file, `${JSON.stringify({ timestamp: new Date(1000).toISOString(), type: 'turn_context', payload: { model: 'gpt-6.3-astra', effort: 'low' } })}\n`);
    const w = await open(directory, new Codex({ statusRow: false, ownLine: '  38% context left · main' }), { log: file });
    assert.equal((await w.set('effort', 'high')).ok, true); assert.equal((await w.read()).effort, 'high');
    const typed = w.ai.keys.length; assert.equal((await w.set('speed', 'priority')).code, 'SCREEN', 'a toggle whose state cannot be read'); assert.equal(w.ai.keys.length, typed); w.clean();
  });

  scenario('no message, answer or second change goes in meanwhile, and the panels do not see the menu', async directory => {
    const w = await open(directory, new Claude()), before = w.seen;
    let during = null, read = null, half = null;
    // The menu stays open until all of them have had their turn.
    w.before = data => {
      if (data !== '\x1b[C' || during) return during;
      assert.equal(w.app.settings.holds('terminal:1'), true);
      half = { id: w.session.id, creationId: w.session.creationId, outputSequence: w.ai.sequence, inputDraft: '', text: w.drawn() };
      read = w.read();
      // "sendNow" passes over every other reason to wait.
      during = Promise.all([w.sync().then(() => w.seen), ...[false, true].map(sendNow => w.app.chatSend({ id: randomUUID(), message: '안녕', sendNow, ...w.target })), w.set('speed', 'fast')]);
      return during;
    };
    assert.equal((await w.set('effort', 'high')).ok, true);
    const [seen, sent, now, second] = await during;
    assert.ok(half.text.includes('Smarter')); assert.equal(seen, before, 'the screen before the menu stands');
    assert.deepEqual([sent, now], [{ deferred: true, reason: 'screen' }, { deferred: true, reason: 'screen' }]);
    assert.equal(second.code, 'BUSY'); assert.equal((await read).effort, 'high', 'reading waits for the change');
    // The window's last look at the open menu can come after it closed.
    await w.app.sync({ groups: [{ id: 'panel', cwd: '/', members: [{ ...w.session, outputSequence: w.ai.sequence }] }], frames: [half] });
    assert.equal(w.seen, before);
    await w.sync(); assert.ok(w.seen.includes('Set effort level to high')); w.clean();
  });

  // A slow panel refresh can hold a message back until the change is over. It
  // goes in then, after the last key; never between two of them.
  scenario('a message sent at any key of a change goes in after it or not yet', async directory => {
    const whole = ['/effort', '\r', '\x1b[C', 's'];
    for (const slow of [false, true]) for (let at = 0; at < whole.length; at++) {
      const w = await open(directory, new Claude({ ultracode: true })); let sent = null, over = () => {}, key = 0;
      if (slow) w.refresh = new Promise(resolve => { over = resolve; });
      w.before = data => {
        if (data.startsWith('\x1b[200~')) assert.equal(w.app.settings.holds('terminal:1'), false, 'the terminal is free again');
        else if (key++ === at) { void w.sync(); sent = w.app.chatSend({ id: randomUUID(), message: '안녕', sendNow: true, ...w.target }); }
      };
      const result = await w.set('effort', 'high'); over();
      assert.deepEqual([result.ok, w.ai.effort, w.ai.ultracode], [true, 'high', true]);
      const { ok, deferred } = await sent;
      assert.deepEqual(w.ai.keys, ok ? [...whole, '\x1b[200~안녕\x1b[201~\r'] : whole, `key ${at}`);
      if (slow) assert.equal(ok, true); else assert.ok(ok || deferred);
    }
  });

  // An answered menu and a message kept after a stop get their Enter later,
  // outside the queue, by a frame that can be from before the change.
  scenario('no delayed Enter lands in a menu of the settings', async directory => {
    const w = await open(directory, new Claude()), { app } = w; app.menuPollMs = app.resubmitPollMs = 1;
    const menu = ['▔'.repeat(40), ' Switch account?', ' ❯ Yes', '   No', ' Enter to confirm · Esc to cancel'].join('\n'), rule = '─'.repeat(40);
    const prompt = require('../../renderer/terminal-prompt').detectChatPrompt(menu), marked = prompt.choices.find(choice => choice.current).id;
    const late = async () => {
      const frame = { ...app.frames.get('terminal:1'), at: w.now() + 1000 };
      app.frames.set('terminal:1', { ...frame, text: menu }); const answered = await app.confirmMenu('terminal:1', prompt.fingerprint, marked, randomUUID(), 0);
      app.frames.set('terminal:1', { ...frame, text: [rule, '❯ kept message', rule].join('\n') });
      return [answered, await app.resubmitQueued('terminal:1', { id: randomUUID(), request: 'kept message' })];
    };
    let during = null;
    w.before = data => { if (data === '\x1b[C') return during ??= late(); return undefined; };
    assert.equal((await w.set('effort', 'high')).ok, true);
    assert.deepEqual(await during, [false, false]); assert.deepEqual(w.ai.keys, ['/effort', '\r', '\x1b[C', 's']); w.clean();
    w.before = null; assert.deepEqual(await late(), [true, true], 'and they still go in when nothing is being set');
  });

  scenario('the commands typed for the buttons are not messages of the chat', async directory => {
    const file = path.join(directory, 'commands.jsonl'), rows = [];
    const add = value => rows.push(JSON.stringify({ sessionId: 's', cwd: directory, uuid: randomUUID(), timestamp: new Date(1000 * rows.length + 1).toISOString(), ...value }));
    const command = (name, args, out) => {
      add({ type: 'user', message: { role: 'user', content: `<command-name>/${name}</command-name>\n            <command-message>${name}</command-message>\n            <command-args>${args}</command-args>` } });
      add({ type: 'user', message: { role: 'user', content: `<local-command-stdout>${out}</local-command-stdout>` } });
    };
    command('effort', '', 'Set effort level to high (this session only): …'); command('effort', 'ultracode', 'Ultracode on'); command('effort', 'ultracode off', 'Ultracode off'); command('fast', 'on', 'Fast mode ON'); command('fast', 'off', 'Fast mode OFF');
    add({ type: 'system', subtype: 'local_command', content: '<command-name>/effort</command-name>\n<command-args></command-args>' }); add({ type: 'system', subtype: 'local_command', content: '<local-command-stdout>Cancelled</local-command-stdout>' });
    command('effort', 'high', 'Set effort level to high'); add({ type: 'user', message: { role: 'user', content: '안녕' } });
    fs.writeFileSync(file, `${rows.join('\n')}\n`);
    const chat = new TerminalConversation({ manager: () => null, monitor: {}, completion: {} }), stat = fs.statSync(file);
    assert.deepEqual(chat.parseRange('claude', file, stat, 0, stat.size).filter(row => row.role === 'user').map(row => row.text), ['/effort high', '안녕'], 'the one the person typed stays');
    assert.ok(parseClaude); assert.equal(isNonTaskRequest('<command-name>/effort</command-name><command-args>ultracode off</command-args>'), true);
  });

  test('chat settings: the slider is read by its mark, not by a position', () => {
    for (const cols of [120, 40]) LEVELS.forEach((level, mark) => {
      const slider = sliderOf(Object.assign(new Claude({ cols }), { menu: 'slider', mark }).rows());
      assert.deepEqual([slider.current, slider.session], [level, true]);
    });
    assert.equal(sliderOf(new Claude({ log: ['  Effort', '  ←/→ to adjust'] }).rows()), null);
  });
}

module.exports = { Codex, registerChatSettingsTests };
