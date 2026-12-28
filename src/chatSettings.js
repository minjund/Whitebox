'use strict';
// The model, reasoning effort, speed and Ultracode of a chat that is already running:
// read from the AI's own screen and log, and changed through the AI's own
// commands, for this conversation only where the AI has such a choice.
//
// Whitebox types into someone's terminal here, so every key follows a look at
// the screen as it is now, drawn from the terminal's own output. Rows are found
// by their words. Enter is given to a command only when the AI's own command
// list shows that command and the input box holds exactly it: text the AI does
// not know as a command would go to the model as a message. Codex takes no
// arguments, and a number key there saves the choice as the default, so only
// arrows and "s" (this session only) are used.
const fs = require('fs/promises');
const { exactProcess } = require('./terminalReview');
const { scanProcesses } = require('./processMonitor');
const { inputBox, inputReady, readinessText } = require('./terminalReviewTurns');
const { lineModel } = require('./terminalConversation');
const { undecorated } = require('./chatStart');

const PROVIDERS = ['claude', 'codex'];
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const CODEX_LEVELS = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', persistent: 'Persistent', max: 'Max', ultra: 'Ultra' };
// Codex's command for each speed it can list. The names in its list come from a file and
// are only shown: one that says "new" or "quit" is never typed.
const CODEX_SPEED_COMMANDS = { priority: 'fast', ultrafast: 'ultrafast' };
const speedCommand = id => Object.hasOwn(CODEX_SPEED_COMMANDS, id) ? CODEX_SPEED_COMMANDS[id] : '';
const MAX_REPLAY = 512 * 1024, LOG_TAIL = 1024 * 1024, MAX_RECEIPTS = 256;
// The AIs draw an answer to a key within a few ms, so the looks are close together.
const POLL_MS = 20, RETRY_MS = 240, ESCAPE_MS = 120, TOTAL_MS = 20_000, CLOSE_MS = 5_000;
// Codex's snow redraws all the time until something is typed. A command's
// letters go in once its words have stood still this long.
const STILL_MS = 600;
// Codex says a level is set before its status row shows it (after "ultra" and
// "max" it plays an animation first).
const LAG_MS = 5_000;
// That animation covers the status row for about 2 s. A screen that is only
// unsettled is looked at again this long before it is called busy.
const SETTLE_MS = 3_000;
const ESCAPE = '\x1b', UP = '\x1b[A', DOWN = '\x1b[B', RIGHT = '\x1b[C', LEFT = '\x1b[D';
const ERRORS = {
  INVALID_REQUEST: '이 대화에서 고를 수 없는 값입니다.',
  SESSION_CHANGED: '이 대화의 AI 세션이 바뀌었습니다.',
  SCREEN: '터미널 화면을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.',
  BUSY: 'AI가 작업 중입니다. 답변이 끝난 뒤 바꿔 주세요.',
  QUESTION: 'AI가 답을 기다리는 질문이 있습니다. 먼저 답해 주세요.',
  DRAFT: '터미널 입력창에 쓰던 글이 있어 바꾸지 않았습니다.',
  UNSUPPORTED: '이 AI에서는 여기서 바꿀 수 없습니다.',
  REFUSED: 'AI가 바꾸지 않았습니다.',
  NOT_CONFIRMED: '바뀌었는지 확인하지 못했습니다. 터미널을 확인해 주세요.',
  MENU_OPEN: '터미널에 설정 메뉴나 입력한 글이 남아 있습니다. 터미널에서 닫아 주세요.',
  FAILED: '설정을 바꾸지 못했습니다.',
};
class Stop extends Error { constructor(code, detail = '') { super(code); this.code = code; this.detail = String(detail || '').slice(0, 300); } }

const flat = lines => lines.join(' ').replace(/\s+/gu, ' ').trim();
const count = (text, pattern) => [...text.matchAll(pattern)].length;
const isRule = line => /^\s*─{4,}/u.test(line || '');

// --- What a drawn screen says -------------------------------------------------
// The terminal's raw output, drawn again at its size.
async function draw(replay, cols, rows, provider) {
  const { Terminal } = require('@xterm/headless');
  const terminal = new Terminal({ cols: cols || 100, rows: rows || 30, scrollback: 400, allowProposedApi: true });
  try {
    await new Promise(resolve => terminal.write(String(replay || '').slice(-MAX_REPLAY), resolve));
    return viewOf(terminal.buffer.active, provider);
  } finally { terminal.dispose(); }
}
function viewOf(buffer, provider) {
  // Rows under the last drawn one are not part of the screen.
  let length = buffer.length;
  while (length > 1 && !buffer.getLine(length - 1)?.translateToString(true).trim()) length--;
  const plain = provider === 'codex' ? row => row && { length: row.length, translateToString: (...range) => undecorated(row.translateToString(...range), provider), getCell: col => { const cell = row.getCell(col); return cell && /[\u2800-\u28ff]/u.test(cell.getChars()) ? { getChars: () => '', getWidth: () => 1 } : cell; } } : row => row;
  const start = Math.max(0, length - 300);
  const lines = Array.from({ length: length - start }, (_, row) => (plain(buffer.getLine(start + row))?.translateToString(true) || '').replace(/\s+$/u, ''));
  // Claude's box stands between two rules; its command list opens above or
  // below it with a "❯" of its own.
  const prompt = provider === 'claude' ? lines.findLastIndex((line, row) => /^❯/u.test(line) && isRule(lines[row - 1]) && lines.slice(row + 1).some(isRule))
    : lines.findLastIndex(line => /^\s*[›»❯]/u.test(line));
  const listed = row => provider === 'claude' && prompt >= 0 && row - start > prompt && /^\s{2,}❯\s/u.test(lines[row - start] || '');
  const drawn = { length: Math.max(length, buffer.baseY + buffer.cursorY + 1), baseY: buffer.baseY, cursorX: buffer.cursorX, cursorY: buffer.cursorY,
    getLine: row => listed(row) ? { length: 0, translateToString: () => '', getCell: () => undefined } : plain(buffer.getLine(row)) };
  const view = { provider, lines, prompt, visibleFrom: Math.max(0, buffer.baseY - start), box: inputBox(drawn, provider), ready: inputReady(readinessText(drawn), provider) };
  view.menu = menuOf(view);
  view.question = view.menu ? null : require('../renderer/terminal-prompt').detectChatPrompt(lines.join('\n'));
  view.idle = !view.menu && !view.question && view.box.found && !view.box.draft && view.ready;
  return view;
}

// Claude's effort slider. Wide: the levels under a line with ▲ on the current
// one. Narrow: only the current one, "‹ medium ›". "max" is for this session only
// with Enter too, and says only that; "s" does the same there.
function sliderOf(lines) {
  const tail = lines.slice(-16), title = tail.findLastIndex(line => /^\s*Effort\s*$/u.test(line));
  if (title < 0) return null;
  const rest = tail.slice(title + 1), words = flat(rest);
  if (!/←\/→ to adjust/u.test(words) || !/esc to cancel/u.test(words)) return null;
  let current = '';
  const mark = rest.findIndex(line => line.includes('▲'));
  if (mark >= 0) {
    const at = rest[mark].indexOf('▲');
    const near = [...(rest[mark + 1] || '').matchAll(/[a-z]+/gu)].filter(match => LEVELS.includes(match[0]))
      .map(match => ({ level: match[0], off: Math.abs(match.index + (match[0].length - 1) / 2 - at), half: match[0].length / 2 })).sort((a, b) => a.off - b.off)[0];
    if (near && near.off <= near.half + 1) current = near.level;
  } else current = rest.map(line => /^\s*(?:‹\s*)?([a-z]+)(?:\s*›)?\s*$/u.exec(line)?.[1]).find(word => LEVELS.includes(word)) || '';
  return { kind: 'slider', current, session: /\b(?:s|enter) to use this session only\b/u.test(words) };
}
// A Codex menu: numbered rows, "›" on the marked one.
const CODEX_TITLES = /^\s*(Select Model and Effort|Select Reasoning Level for (.+?)|Advanced Reasoning)\s*$/u;
function codexMenuOf(lines) {
  const tail = lines.slice(-44), at = tail.findLastIndex(line => CODEX_TITLES.test(line));
  if (at < 0) return null;
  const rest = tail.slice(at + 1), words = flat(rest), [, title, model = ''] = CODEX_TITLES.exec(tail[at]);
  if (!/\besc back\b/u.test(words)) return null;
  const rows = [];
  for (const line of rest) {
    // From the tenth on a row has no number, only its place.
    const row = /^\s*([›»❯])?\s*\d{1,2}\.\s+(\S.*?)(?:\s{2,}.*)?$/u.exec(line) || title.startsWith('Select Model') && /^([›»❯])?\s{5,6}(?<=^.{6})(\S.*?)(?:\s{2,}.*)?$/u.exec(line);
    if (row) rows.push({ marked: Boolean(row[1]), current: row[2].includes('(current)'), label: row[2].replace(/\s*\((?:current|default)\)/gu, '').trim() });
  }
  return { kind: title.startsWith('Select Model') ? 'model' : title.startsWith('Advanced') ? 'advanced' : 'level', model, rows, session: /\bs session\b/u.test(words), opens: /\benter select\b/u.test(words) };
}
// Claude's /model menu, and the question it asks when the conversation so far
// has to be read again by the new model.
function claudeModelMenuOf(lines) {
  const tail = lines.slice(-44), at = tail.findLastIndex(line => /^\s*(?:Select model|Switch model\?)\s*$/u.test(line));
  if (at < 0) return null;
  const rest = tail.slice(at + 1), words = flat(rest), rows = [];
  if (!/\besc to cancel\b/u.test(words)) return null;
  for (const line of rest) {
    const row = /^\s*(❯)?\s*\d{1,2}\.\s+(\S.*?)(\s+✔)?(?:\s{2,}\S.*)?$/u.exec(line);
    if (row) rows.push({ marked: Boolean(row[1]), current: Boolean(row[3]), label: row[2] });
  }
  const effort = /\b(low|medium|high|xhigh|max) effort\b/iu.exec(words)?.[1].toLowerCase() || '';
  return { kind: /Switch/u.test(tail[at]) ? 'switch' : 'model', rows, effort, session: /\bs to use this session only\b/u.test(words) };
}
// A menu of the settings commands. `kind` "other" is one this file does not
// know how to use, only how to close.
function menuOf({ provider, lines }) {
  if (provider === 'codex') {
    const menu = codexMenuOf(lines);
    if (menu) return menu;
    const last = lines.slice(-14);
    return /\besc (?:to go )?back\b/iu.test(flat(last.slice(-3))) && /reasoning|model/iu.test(flat(last)) ? { kind: 'other' } : null;
  }
  const known = sliderOf(lines) || claudeModelMenuOf(lines);
  if (known) return known;
  const last = lines.slice(-14), foot = flat(last.slice(-3));
  return /\besc to (?:cancel|close|go back)\b/iu.test(foot) && /fast mode|usage credits|ultracode|effort level/iu.test(flat(last)) ? { kind: 'other' } : null;
}
// The AI's own command list, open over the input box, offers `/name`.
function offers(view, name) {
  if (view.prompt < 1) return false;
  const row = view.provider === 'claude' ? new RegExp(`^\\s{2,}❯\\s+/${name}(?:\\s{2,}\\S|\\s*$)`, 'u') : new RegExp(`^\\s*[›»❯]\\s*/${name}\\s{2,}\\S`, 'u');
  return view.lines.slice(Math.max(0, view.prompt - 24)).some((line, at) => at !== Math.min(24, view.prompt) && row.test(line));
}

function claudeState(view) {
  const rule = view.box.found && view.prompt > 0 && isRule(view.lines[view.prompt - 1]) ? view.lines[view.prompt - 1] : null;
  const below = view.prompt >= 0 ? view.lines.slice(view.prompt + 1) : [];
  const footer = rule === null ? '' : below.map(line => /[○◔◐◕●◉◈◎]\s+(low|medium|high|xhigh|max)(?:\s+·\s+ultracode)?\s+·\s+\/effort/u.exec(line)?.[1]).find(Boolean) || '';
  const top = view.lines.findLastIndex(line => /Claude Code v\d/u.test(line));
  const head = top >= view.visibleFrom ? view.lines.slice(top, top + 3).map(line => /\b((?:Fable|Opus|Sonnet|Haiku) \d[\d.]*)(?: with (low|medium|high|xhigh|max)(?=\s+e))?/u.exec(line)).find(Boolean) : null;
  return { found: rule !== null, ultracode: Boolean(rule && /\bultracode\b/u.test(rule)), speed: rule === null ? null : rule.includes('↯') ? 'fast' : '',
    effort: footer, header: head?.[2] || '', model: head?.[1] || '' };
}
// "GPT-6.3-Astra low fast · ~/work", older "gpt-6.2-sol high · Fast · ~/work".
function codexState(view) {
  const none = { found: false, model: '', effort: '', words: null };
  if (view.menu || view.prompt < 0) return none;
  for (const line of view.lines.slice(view.prompt + 1).reverse()) {
    const parts = line.trim().split(/\s+·\s+/u), folder = parts.findIndex(part => /^(?:~|\/|[A-Za-z]:\\)/u.test(part));
    if (folder < 1) continue;
    const first = /^([\w.:-]+(?: [A-Z][\w.-]*)?)(?:\s+(none|minimal|low|medium|high|xhigh|max|ultra|persistent))?(?:\s+([a-z][a-z0-9-]*))?$/u.exec(parts[0]);
    if (first) return { found: true, model: first[1], effort: first[2] || '', words: [first[3], ...parts.slice(1, folder)].filter(Boolean).map(word => word.toLowerCase()) };
  }
  return none;
}
// Codex is in its Plan mode: the last row says so at its right end, "← for agents ·
// ? for shortcuts      Plan mode (⇧tab to cycle)", alone there while the box holds text.
// The row above it can end with a folder or a title of the same name.
const inPlanMode = view => view.provider === 'codex' && view.prompt >= 0
  && /^(?:\s*[←?]\s.*\S\s{2,}|\s{8,})Plan mode(?:\s\([^)]*\))?(?:\s+·\s.*)?$/u.test(view.lines.slice(view.prompt + 1).findLast(line => line.trim()) || '');
// What the command just run answered under its echo ("⎿ …").
function claudeAnswer(view) {
  const echo = view.lines.findLastIndex((line, row) => row < view.prompt && /^❯ \/(?:effort|fast|model)\b/u.test(line));
  if (echo < 0 || !/^\s*⎿/u.test(view.lines[echo + 1] || '')) return '';
  const rows = [view.lines[echo + 1].replace(/^\s*⎿\s*/u, '')];
  for (let row = echo + 2; row < view.prompt && /^ {5}\S/u.test(view.lines[row]); row++) rows.push(view.lines[row]);
  return flat(rows);
}
const echoes = view => view.lines.slice(0, Math.max(0, view.prompt)).filter(line => /^❯ \/(?:effort|fast|model)\b/u.test(line)).length;

// The last effort and model the session log names, and when.
async function logged(provider, file) {
  const result = { effort: '', model: '', at: 0, modelAt: 0 };
  let text = '';
  try {
    const handle = await fs.open(file, 'r');
    try {
      const { size } = await handle.stat(), length = Math.min(size, LOG_TAIL), bytes = Buffer.alloc(length);
      await handle.read(bytes, 0, length, size - length);
      text = bytes.toString('utf8');
    } finally { await handle.close(); }
  } catch { return result; }
  for (const line of text.split('\n').reverse()) {
    if (result.effort && result.model) break;
    if (provider === 'codex' ? !line.includes('"type":"turn_context"') : !/"type":"assistant"|<local-command-stdout>/u.test(line)) continue;
    let row; try { row = JSON.parse(line); } catch { continue; }
    if (row.isSidechain) continue;
    let effort = '';
    const named = result.model;
    if (provider === 'codex') { result.model ||= String(row.payload?.model || ''); effort = String(row.payload?.effort || ''); }
    else {
      result.model ||= lineModel('claude', line);
      const said = row.type !== 'assistant' && [row.message?.content, row.content].find(value => typeof value === 'string');
      if (row.type === 'assistant') effort = typeof row.effort === 'string' ? row.effort : '';
      else if (said && said.startsWith('<local-command-stdout>')) effort = saidEffort(said.replace(/\x1b\[[0-9;]*m/gu, ''));
    }
    if (!named && result.model) result.modelAt = Date.parse(row.timestamp) || 0;
    if (!result.effort && effort) Object.assign(result, { effort, at: Date.parse(row.timestamp) || 0 });
  }
  return result;
}
const saidEffort = text => /(?:Set effort level to|Effort stays|Set model to .{1,80}? with) (low|medium|high|xhigh|max)\b/u.exec(text)?.[1] || '';

// --- Reading and changing -----------------------------------------------------
class ChatSettings {
  constructor(collaboration, { providers }) {
    this.collaboration = collaboration; this.providers = providers;
    // Terminals whose settings are being changed; nothing else types there.
    this.changing = new Map();
    // The output up to which a finished change may still be seen half way.
    this.settled = new Map();
    // What the terminal confirmed last, until its screen or log says otherwise.
    this.confirmed = new Map();
    this.receipts = new Map();
    // The model each Codex showed last, for its lists while the row is covered.
    this.models = new Map();
  }
  holds(id) { return this.changing.has(id); }
  // A frame drawn while a menu of ours was open is not a question to anyone.
  passing(frame) {
    if (this.changing.has(frame.id)) return true;
    const settled = this.settled.get(frame.id);
    return Boolean(settled && settled.creationId === frame.creationId && frame.outputSequence < settled.sequence);
  }
  pause(ms = POLL_MS) { return new Promise(resolve => setTimeout(resolve, ms)); }
  clock() { return performance.now(); }

  async resolve({ groupId, targetId, targetCreationId, targetProviderPid, targetProvider } = {}) {
    if ([groupId, targetId].some(value => typeof value !== 'string' || !/^[a-zA-Z0-9:._-]{1,200}$/u.test(value)) || typeof targetCreationId !== 'string'
      || !Number.isSafeInteger(targetProviderPid) || !PROVIDERS.includes(targetProvider)) throw new Stop('INVALID_REQUEST');
    const { collaboration } = this;
    let member; try { ({ member } = collaboration.member(groupId, targetId)); } catch { throw new Stop('SESSION_CHANGED'); }
    const live = await collaboration.manager().get(targetId, false);
    if (!live || live.status !== 'running' || live.creationId !== targetCreationId || live.creationId !== member.creationId || live.pid !== member.pid) throw new Stop('SESSION_CHANGED');
    const child = exactProcess(live, await scanProcesses(collaboration.monitor));
    // One scan can miss the AI; that is no proof that it is gone.
    if (!child) throw new Stop('SCREEN');
    if (child.pid !== targetProviderPid || child.provider !== targetProvider) throw new Stop('SESSION_CHANGED');
    return { id: targetId, provider: targetProvider, creationId: targetCreationId, pid: live.pid, child, key: `${targetId}|${targetCreationId}|${child.pid}`, view: null };
  }
  async look(run) {
    const manager = this.collaboration.manager(), same = live => live && live.status === 'running' && live.creationId === run.creationId && live.pid === run.pid;
    let live = await manager.get(run.id, false);
    if (!same(live)) throw new Stop('SESSION_CHANGED');
    if (run.view && run.view.sequence === live.outputSequence) return run.view;
    live = await manager.get(run.id, true);
    if (!same(live)) throw new Stop('SESSION_CHANGED');
    run.view = { ...await draw(live.replay, live.cols, live.rows, run.provider), sequence: live.outputSequence };
    return run.view;
  }
  // Everything known about the chat now. Nothing is typed.
  async state(run) {
    const view = await this.look(run), native = await this.collaboration.completion.observe(run.child).catch(() => ({}));
    const log = native?.source?.file ? await logged(run.provider, native.source.file) : { effort: '', model: '', at: 0, modelAt: 0 };
    const mine = this.confirmed.get(run.key) || {};
    const remembered = mine.effort && mine.at >= log.at ? mine.effort : log.effort;
    const onScreen = run.provider === 'claude' ? claudeState(view) : codexState(view);
    if (onScreen.model) {
      this.models.delete(run.key); this.models.set(run.key, onScreen.model);
      if (this.models.size > MAX_RECEIPTS) this.models.delete(this.models.keys().next().value);
    }
    // Claude names its model in the banner it drew at the start only; its log is newer.
    const name = run.provider === 'claude' ? mine.model && mine.modelAt >= log.modelAt ? mine.model : log.model || onScreen.model : onScreen.model || this.models.get(run.key) || log.model;
    const account = run.provider === 'claude' ? await this.collaboration.claudeAccount(this.collaboration.completion.claudeProfile?.(run.child)) : null;
    // The lists of the account it runs on; the usual one is what the app itself finds.
    const lists = { ...await this.providers.running(run.provider, name, { earlier: run.child.earlierModels === true, ...(account && !account.isDefault ? { account } : {}) }) }, listed = lists.speeds || [];
    const justSet = mine.effort && mine.at >= log.at && this.collaboration.now() - mine.at < LAG_MS ? mine.effort : '';
    let speed = null;
    if (run.provider === 'claude') speed = onScreen.speed;
    else if (onScreen.found) {
      const tier = listed.find(item => onScreen.words.some(word => word === item.label.toLowerCase() || word === item.id));
      // A word this account's list does not explain is not called standard.
      speed = tier ? tier.id : onScreen.words.length ? null : '';
    } else if (typeof mine.speed === 'string') speed = mine.speed;
    // A speed there is no known command for is named while it is on, and not offered.
    if (run.provider === 'codex') lists.speeds = listed.filter(item => speedCommand(item.id) || item.id === speed);
    return { view, native, lists, effort: justSet || onScreen.effort || remembered || onScreen.header || '', ultracode: onScreen.ultracode === true, speed, known: onScreen.found };
  }
  async read(payload) {
    const none = { ok: false, model: '', modelName: '', models: [], efforts: [], defaultEffort: '', speeds: [], hasUltracode: false, effort: '', ultracode: false, speed: null, known: false };
    try {
      await this.changing.get(payload?.targetId);
      const { lists, effort, ultracode, speed, known } = await this.state(await this.resolve(payload));
      return { ok: true, ...lists, effort, ultracode, speed, known };
    } catch (error) { return { ...none, ...failure(error) }; }
  }

  // Answers within about TOTAL_MS + CLOSE_MS, whatever the terminal does.
  set(payload) {
    const { id, name, value } = payload || {};
    const refuse = code => Promise.resolve({ effort: '', ultracode: false, speed: null, ...failure(new Stop(code)) });
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(id || '') || !['model', 'effort', 'speed', 'ultracode'].includes(name) || typeof value !== 'string' || ['model', 'effort'].includes(name) && !value) return refuse('INVALID_REQUEST');
    const request = JSON.stringify([name, value, payload.groupId, payload.targetId, payload.targetCreationId, payload.targetProviderPid, payload.targetProvider]);
    const known = this.receipts.get(id);
    if (known) return known.request === request ? known.result : refuse('INVALID_REQUEST');
    const result = this.change(payload);
    this.receipts.set(id, { request, result });
    if (this.receipts.size > MAX_RECEIPTS) this.receipts.delete(this.receipts.keys().next().value);
    return result;
  }
  // Holds the terminal for a change by Whitebox: the input box is empty, the AI
  // idle and nothing asked, and until release() no message or answer goes in.
  // `fits(state)` throws for what this conversation does not offer.
  async take(payload, id, fits, { ms = TOTAL_MS, seen = () => {}, action = 'chatSetting' } = {}) {
    const { collaboration } = this;
    let run = null, release = () => {};
    // In the queue: no message or answer is being delivered while it is
    // checked, and none is after, as the terminal is held from here on.
    const check = last => collaboration.serialize(async () => {
      const target = await this.resolve(payload);
      if (this.changing.has(target.id) || collaboration.switches.holds(target.id)) throw new Stop('BUSY');
      const state = await this.state(target);
      seen(state);
      const { view, native } = state;
      if (view.question || view.menu) throw new Stop('QUESTION');
      if (view.box.draft || collaboration.frames.get(target.id)?.inputDraft) throw new Stop('DRAFT');
      const running = [...collaboration.jobs.values()].some(job => job.targetId === target.id && ['opening', 'launching', 'preparing', 'starting', 'sending', 'running'].includes(job.state));
      if (running || native?.available && native.state === 'working') throw new Stop('BUSY');
      // A status row that stays away is the person's own status line: the log
      // may still name the model.
      if (!view.idle || !state.known && !last) throw Object.assign(new Stop(view.box.found ? 'BUSY' : 'SCREEN'), { unsettled: true });
      fits(state);
      if (!collaboration.manager().rawWriteDeliverySupported?.()) throw new Stop('UNSUPPORTED');
      run = Object.assign(target, { receipt: id, keys: 0, typed: '', until: this.clock() + ms, state });
      this.changing.set(run.id, new Promise(resolve => { release = resolve; }));
    }, action);
    // Waits between the looks leave the queue to the panels and messages.
    for (const until = this.clock() + SETTLE_MS; !run;) {
      const last = this.clock() > until;
      try { await check(last); } catch (error) {
        if (!error.unsettled || last) throw error;
        await this.pause(RETRY_MS);
      }
    }
    return { run, release: () => {
      if (run.view) this.settled.set(run.id, { creationId: run.creationId, sequence: run.view.sequence });
      this.changing.delete(run.id); release();
    } };
  }
  async change({ id, name, value, ...payload }) {
    let run = null, release = () => {}, failed = null, state = { effort: '', ultracode: false, speed: null };
    try {
      ({ run, release } = await this.take(payload, id, ({ lists }) => {
        const list = name === 'model' ? lists.models.map(item => item.id) : name === 'effort' ? lists.efforts : name === 'ultracode' ? ['', ...(lists.hasUltracode ? ['on'] : [])] : ['', ...lists.speeds.map(item => item.id)];
        // Codex names its model on the screen only; without it there is no list.
        if (!list.includes(value)) throw new Stop((name === 'model' ? list : lists.efforts).length ? 'INVALID_REQUEST' : 'SCREEN');
      }, { seen: now => { state = now; } }));
      if (name === 'model') await (run.provider === 'claude' ? this.setClaudeModel(run, value) : this.setCodexModel(run, value));
      else if (name === 'speed') await this.setSpeed(run, value);
      else if (name === 'ultracode') await this.setUltracode(run, value === 'on');
      else if (run.provider === 'claude') await this.setClaudeEffort(run, value);
      else await this.setCodexEffort(run, value);
    } catch (error) { failed = error; }
    if (!run) return { effort: state.effort, ultracode: state.ultracode, speed: state.speed, ...failure(failed) };
    try {
      if (!await this.close(run).catch(() => false) && failed?.code !== 'SESSION_CHANGED') failed = new Stop('MENU_OPEN');
      state = await this.state(run).catch(() => ({ effort: '', ultracode: false, speed: null }));
    } finally { release(); }
    const { model, modelName, models, efforts, defaultEffort, speeds, hasUltracode } = state.lists || {};
    const now = { ...(state.lists ? { model, modelName, models, efforts, defaultEffort, speeds, hasUltracode } : {}), effort: state.effort, ultracode: state.ultracode, speed: state.speed };
    if (failed) return { ...now, ...failure(failed) };
    if (name === 'model') now.model = value; else if (name === 'speed') now.speed = value; else if (name === 'ultracode') now.ultracode = value === 'on'; else now.effort = value;
    return { ok: true, code: '', error: '', ...now };
  }
  remember(run, value) { this.confirmed.set(run.key, { ...this.confirmed.get(run.key), ...value, ...(value.effort ? { at: this.collaboration.now() } : {}), ...(value.model ? { modelAt: this.collaboration.now() } : {}) }); }

  // Keys go in only while the screen is still the one that was looked at.
  async press(run, keys, view, guarded = true) {
    try {
      await this.collaboration.manager().write(run.id, keys, { deliveryId: `chat-setting:${run.receipt}:${run.keys++}`, ...(guarded ? { expectedOutputSequence: view.sequence } : {}) });
      return true;
    } catch (error) {
      if (error.code === 'TERMINAL_PROMPT_STALE') return false;
      throw new Stop(error.deliveryState === 'unknown' ? 'NOT_CONFIRMED' : 'FAILED', error.message);
    }
  }
  // The first look that passes `test`; with `keys`, those are pressed on it.
  // `letters`: only text for an empty input box, never Enter or a menu key.
  async when(run, test, { keys = '', ms = 4000, code = 'REFUSED', letters = false } = {}) {
    const until = Math.min(run.until, this.clock() + ms);
    let words = null, since = 0;
    for (;;) {
      const view = await this.look(run), now = view.lines.join('\n');
      if (now !== words) { words = now; since = this.clock(); }
      if (test(view) && (!keys || await this.press(run, keys, view)
        || letters && run.provider === 'codex' && this.clock() - since >= STILL_MS && await this.press(run, keys, view, false))) return view;
      if (this.clock() > until) throw new Stop(code);
      await this.pause();
    }
  }
  // Types `/name args` and runs it. See the top of this file.
  async command(run, name, args = '') {
    if (!/^[a-z][a-z0-9-]{0,31}$/u.test(name) || args && run.provider !== 'claude') throw new Stop('UNSUPPORTED');
    run.typed = `/${name}`;
    await this.when(run, view => view.idle, { keys: run.typed, code: 'SCREEN', letters: true });
    const listed = view => !view.menu && view.box.draft === `/${name}` && offers(view, name);
    if (args) {
      run.typed = `/${name} ${args}`;
      await this.when(run, listed, { keys: ` ${args}`, code: 'UNSUPPORTED' });
    }
    const view = await this.when(run, args ? now => !now.menu && now.box.draft === run.typed : listed, { keys: '\r', code: 'UNSUPPORTED' });
    run.echoes = echoes(view);
  }
  // Leaves the input box empty and no menu of ours open. Escape is pressed on a
  // menu only: on an empty box it means something else to both AIs.
  async close(run) {
    const until = this.clock() + CLOSE_MS;
    for (;;) {
      const view = await this.look(run);
      if (view.idle) return true;
      const typed = run.typed && view.box.draft && !view.menu && !view.question && run.typed.startsWith(view.box.draft) ? view.box.draft : '';
      const pressed = (view.menu || typed) && await this.press(run, view.menu ? ESCAPE : '\x7f'.repeat(typed.length), view);
      if (this.clock() > until) return false;
      // A menu that only redraws is not pressed without end.
      await this.pause(pressed ? ESCAPE_MS : POLL_MS);
      for (let waits = pressed ? 30 : 0; waits > 0 && (await this.look(run)).sequence === view.sequence; waits--) await this.pause();
    }
  }

  // Turns on Codex's Plan mode for a new chat (src/chatStart.js), whose first message
  // comes after. Codex has no option or setting to start in it. Nothing here is a
  // message: `/plan` runs only where Codex lists it as a command. `typed`: something
  // went into the terminal, so it is not to be tried again.
  async startPlanning({ job, live, child }) {
    const run = { id: live.id, provider: 'codex', creationId: live.creationId, pid: live.pid, child, view: null, receipt: `plan:${job.id}`, keys: 0, typed: '', until: this.clock() + TOTAL_MS };
    if (this.changing.has(run.id)) return { ok: false, typed: false, error: ERRORS.BUSY };
    let release, failed = null;
    this.changing.set(run.id, new Promise(resolve => { release = resolve; }));
    try {
      if (!this.collaboration.manager().rawWriteDeliverySupported?.()) throw new Stop('UNSUPPORTED');
      if (!inPlanMode(await this.look(run))) {
        await this.command(run, 'plan');
        await this.when(run, view => view.idle && inPlanMode(view), { ms: 8000, code: 'NOT_CONFIRMED' });
      }
    } catch (error) { failed = error; }
    try { if (failed && run.keys) await this.close(run); } catch { /* What failed first is what is told. */ }
    if (run.view) this.settled.set(run.id, { creationId: run.creationId, sequence: run.view.sequence });
    this.changing.delete(run.id); release();
    return { ok: !failed, typed: run.keys > 0, error: failed ? failure(failed).error : '' };
  }

  // A Claude command that answers without a menu.
  async claudeCommand(run, name, args, done) {
    await this.command(run, name, args);
    const until = Math.min(run.until, this.clock() + 8000);
    for (let answered = 0; ;) {
      const view = await this.look(run);
      if (view.idle && done(claudeState(view))) return view;
      // It answered and nothing changed: say what it said.
      if (view.idle && echoes(view) > run.echoes && claudeAnswer(view) && this.clock() - (answered ||= this.clock()) > 1000) throw new Stop('REFUSED', claudeAnswer(view));
      if (this.clock() > until) throw new Stop('NOT_CONFIRMED');
      await this.pause();
    }
  }
  // Beside the level, which stays: "Ultracode on (this session only): … Effort stays medium."
  async setUltracode(run, on) {
    if (run.state.ultracode === on) return;
    const view = await this.claudeCommand(run, 'effort', on ? 'ultracode' : 'ultracode off', now => now.found && now.ultracode === on);
    const effort = saidEffort(claudeAnswer(view));
    if (effort) this.remember(run, { effort });
  }
  async setClaudeEffort(run, value) {
    const { effort } = run.state;
    if (effort === value) return;
    await this.command(run, 'effort');
    const slider = view => view.menu?.kind === 'slider' && view.menu.session && view.menu.current ? view.menu : null;
    const { efforts } = run.state.lists;
    await this.when(run, slider, { code: 'UNSUPPORTED' });
    await this.move(run, view => {
      const from = slider(view)?.current;
      return from && { from, to: value, by: efforts.indexOf(value) - efforts.indexOf(from), keys: [LEFT, RIGHT] };
    });
    await this.when(run, now => slider(now)?.current === value, { keys: 's' });
    const said = new RegExp(`^Set effort level to ${value} \\(this session only\\)`, 'u');
    await this.when(run, now => now.idle && echoes(now) > run.echoes && said.test(claudeAnswer(now)), { code: 'NOT_CONFIRMED' });
    this.remember(run, { effort: value });
  }
  // Picked for this conversation only. The question about reading the conversation
  // again is answered with yes: the person chose the model knowing it.
  async setClaudeModel(run, value) {
    const { models, model } = run.state.lists, { label, row = label } = models.find(item => item.id === value);
    if (model === value) return;
    await this.command(run, 'model');
    const menu = view => view.menu?.kind === 'model' && view.menu.session ? view.menu : null, marked = view => view.menu.rows.find(item => item.marked)?.label;
    await this.when(run, view => menu(view)?.rows.some(item => item.marked), { code: 'UNSUPPORTED' });
    // The menu has the models in the order Claude named them, after its own default.
    await this.mark(run, menu, row, true, ['Default (recommended)', ...models.map(item => item.row || item.label)]);
    const { menu: { effort } } = await this.when(run, view => menu(view) && marked(view) === row, { keys: 's' });
    const said = /^Set model to (.+?) for this session only/u;
    const done = view => view.idle && echoes(view) > run.echoes && claudeAnswer(view);
    const asked = view => view.menu?.kind === 'switch' && marked(view) === `Yes, switch to ${label}`;
    if (asked(await this.when(run, view => done(view) || asked(view), { ms: 8000, code: 'NOT_CONFIRMED' }))) await this.when(run, asked, { keys: '\r' });
    const answer = claudeAnswer(await this.when(run, done, { ms: 8000, code: 'NOT_CONFIRMED' }));
    if (!said.test(answer)) throw new Stop('REFUSED', answer);
    this.remember(run, { model: label, ...(effort ? { effort } : {}) });
  }
  // Codex asks for the level with the model: the one in use where the new model
  // has it, else the model's own default.
  async setCodexModel(run, value) {
    const { lists, effort, known } = run.state, target = lists.models.find(item => item.id === value);
    if (lists.model === value && known) return;
    await this.setCodexEffort(run, target.efforts.includes(effort) ? effort : target.defaultEffort || target.efforts[0], target);
  }
  async setSpeed(run, value) {
    const { speed, lists } = run.state;
    // Codex's command toggles, so a state that cannot be read is not touched.
    if (speed === null) throw new Stop('SCREEN');
    if (speed === value) return;
    if (run.provider === 'claude') return void await this.claudeCommand(run, 'fast', value ? 'on' : 'off', now => now.speed === value);
    const tier = lists.speeds.find(item => item.id === (value || speed)), said = /Service tier set to ([a-z][a-z0-9_-]*)/gu;
    const before = count(flat(run.state.view.lines), said), command = speedCommand(tier?.id);
    if (!command) throw new Stop('UNSUPPORTED');
    await this.command(run, command);
    await this.when(run, view => {
      if (!view.idle) return false;
      const now = codexState(view), all = [...flat(view.lines).matchAll(said)];
      const shown = now.found && (value ? now.words.includes(tier.label.toLowerCase()) : !now.words.length);
      return shown || !now.found && all.length > before && all.at(-1)[1] === (value || 'default');
    }, { ms: 8000, code: 'NOT_CONFIRMED' });
    this.remember(run, { speed: value });
  }
  async setCodexEffort(run, value, target = null) {
    if (!target && run.state.effort === value && run.state.known) return;
    // With a single level Enter on the model would save it as the default.
    if ((target || run.state.lists).efforts.length < 2 || !CODEX_LEVELS[value]) throw new Stop('UNSUPPORTED');
    const said = /Model changed to (\S+) (\S+) for this session only/gu, before = count(flat(run.state.view.lines), said);
    await this.command(run, 'model');
    const marked = menu => menu.rows.find(row => row.marked);
    const model = view => view.menu?.kind === 'model' && view.menu.opens && (target || view.menu.rows.some(row => row.current)) ? view.menu : null;
    const first = await this.when(run, view => model(view) && marked(view.menu), { code: 'UNSUPPORTED' });
    const own = target?.label || first.menu.rows.find(row => row.current).label;
    await this.mark(run, model, own, true);
    await this.when(run, view => { const row = model(view) && marked(view.menu); return row && (target || row.current) && row.label === own; }, { keys: '\r' });
    const level = view => view.menu?.kind === 'level' && view.menu.model === own ? view.menu : null;
    const shown = await this.when(run, view => level(view) && marked(view.menu));
    let menu = level, label = CODEX_LEVELS[value];
    if (!shown.menu.rows.some(row => row.label === label)) {
      const more = shown.menu.rows.find(row => /^More reasoning/u.test(row.label))?.label;
      if (!more) throw new Stop('REFUSED');
      await this.mark(run, level, more);
      await this.when(run, view => level(view)?.opens && marked(view.menu)?.label === more, { keys: '\r' });
      menu = view => view.menu?.kind === 'advanced' ? view.menu : null;
      const advanced = await this.when(run, view => menu(view) && marked(view.menu));
      if (!advanced.menu.rows.some(row => row.label === label)) throw new Stop('REFUSED');
    }
    await this.mark(run, menu, label);
    await this.when(run, view => menu(view)?.session && marked(view.menu)?.label === label, { keys: 's' });
    await this.when(run, view => {
      if (!view.idle) return false;
      const all = [...flat(view.lines).matchAll(said)];
      const now = codexState(view);
      return now.effort === value && (!target || now.model === own) || all.length > before && all.at(-1)[2] === value;
    }, { ms: 6000, code: 'NOT_CONFIRMED' });
    if (target) { this.models.delete(run.key); this.models.set(run.key, own); }
    this.remember(run, { effort: value });
  }
  // Moves the mark of an open menu onto a row. `more`: a long list shows a part of
  // itself, so a row not seen yet may be further down; `order` tells how far.
  async mark(run, menu, label, more = false, order = []) {
    let leap = order.includes(label);
    await this.move(run, view => {
      const rows = menu(view)?.rows || [], from = rows.findIndex(row => row.marked), at = rows.findIndex(row => row.label === label);
      if (from < 0) return null;
      if (at < 0 && !more) throw new Stop('REFUSED');
      const known = order.indexOf(rows[from].label);
      if (at < 0 && leap && known >= 0) return { from: rows[from].label, to: label, by: order.indexOf(label) - known, keys: [UP, DOWN], tried: () => { leap = false; } };
      // To the last row that shows, then on by one.
      const to = at >= 0 ? at : rows.length - 1;
      return { from: rows[from].label, to: at < 0 && from === to ? null : rows[to].label, by: to - from || (at < 0 ? 1 : 0), done: at === from, keys: [UP, DOWN] };
    });
  }
  // `where(view)` says { from, to, by }: what is marked, what the next arrows, pressed
  // at once, reach (null: something else), and how many. A menu that has just opened
  // can lose them, so they are counted again from where the mark stands.
  async move(run, where) {
    for (let step = 0; step < 48; step++) {
      let now = null;
      await this.when(run, view => { now = where(view); return now; });
      if (now.done ?? now.from === now.to) return;
      const { from, to, by, keys, tried } = now;
      await this.when(run, view => where(view)?.from === from, { keys: keys[by > 0 ? 1 : 0].repeat(Math.abs(by)) });
      tried?.();
      try { await this.when(run, view => { const next = where(view); return next && (to === null ? next.from !== from : next.from === to); }, { ms: 1500 }); }
      catch (error) { if (error.code !== 'REFUSED' || this.clock() > run.until) throw error; }
    }
    throw new Stop('REFUSED');
  }
}
function failure(error) {
  const code = error instanceof Stop ? error.code : 'FAILED', detail = error instanceof Stop ? error.detail : error?.message;
  return { ok: false, code, error: ERRORS[code] + (detail ? ` (${detail})` : '') };
}

module.exports = { ChatSettings, ERRORS, Stop, draw, sliderOf, codexMenuOf, claudeState, codexState, logged, offers, inPlanMode };
