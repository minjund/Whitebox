'use strict';
// Another Claude account for a chat that is already running. Claude Code cannot
// change its account while it runs, so in the same terminal it is ended and
// started again on the other account's folder with a copy of the conversation:
//
//   plan()     what would be carried, before the person agrees
//   start()    the checks, and a trial read of the conversation by the other account
//   leave()    /exit, typed as the settings commands are (src/chatSettings.js)
//   launch()   `claude --resume <transcript> --fork-session` on the other account
//   step()     on every refresh until its input box is ready, or back on the first one
//
// Without --fork-session the other account would write into the first one's
// transcript; with it that file is only read. Nothing here answers a question
// Claude asks: an account question waits for the person, however long. No message
// is typed here either. The chat holds what was written until the new Claude is ready.
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { exactProcess } = require('./terminalReview');
const { scanProcesses } = require('./processMonitor');
const { startupBlock, commandMissing, boxReady, tail } = require('./chatStart');
const { Stop, ERRORS: SETTING_ERRORS } = require('./chatSettings');
const { askClaude } = require('./chatModels');
const { accountEnv, claudeFile, claudeWord } = require('./claudeAccounts');
const { claudeProfileId } = require('./claudeHomes');
const { launchWords, readLaunch } = require('./claudeLaunchArgs');
const { ENDED } = require('./accountSwitchStore');
const { findTranscript, isMessage, leftFolder, transcriptFile } = require('./claudeTranscripts');

const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const LOG_TAIL = 4 * 1024 * 1024;
const TRIAL_MS = 20_000;
// From /exit to the shell's own prompt; hooks of the person's may run first.
const LEAVE_MS = 15_000, POLL_MS = 60, SHELL_STILL_MS = 400, ASKED_MS = 1_000;
const LAUNCH_MS = 45_000, SHELL_BACK_MS = 10_000, READY_MS = 120_000, UNKNOWN_SCREEN_MS = 20_000, EXIT_MS = 5_000, MAX_STEP_MS = 5_000, SETTLE_MS = 800;
const PERMISSIONS = ['default', 'manual', 'plan', 'acceptEdits', 'auto', 'dontAsk'];
const SHELLS = ['shell', 'powershell'];
const ERRORS = {
  ...SETTING_ERRORS,
  BUSY: 'AI가 작업 중입니다. 답변이 끝난 뒤 바꿔 주세요.',
  BACKGROUND: '이 대화가 시작한 백그라운드 작업이 아직 돌고 있습니다. 끝난 뒤 바꿔 주세요.',
  SWITCHING: '계정을 바꾸는 중입니다.',
  ACCOUNT_NOT_FOUND: '고른 Claude 계정의 폴더를 찾을 수 없습니다.',
  ACCOUNT_LOGIN: '고른 Claude 계정은 다시 로그인해야 합니다.',
  SAME_ACCOUNT: '이미 그 계정을 쓰고 있습니다.',
  ACCOUNT_UNKNOWN: '이 대화가 지금 쓰는 Claude 계정을 확인하지 못했습니다.',
  TERMINAL_UNSUPPORTED: '이 종류의 터미널에서는 실행 중인 대화의 계정을 바꿀 수 없습니다.',
  TRANSCRIPT: '이 대화의 기록 파일을 찾거나 읽지 못했습니다.',
  FOLDER_LEFT: '이 대화는 Claude를 켠 폴더를 떠나 다른 폴더에서 일하고 있습니다.',
  TRIAL: '고른 계정에서 이 대화를 열지 못했습니다.',
  EXIT: '지금 실행 중인 Claude를 끝내지 못했습니다.',
  LAUNCH_FAILED: '고른 계정에서 Claude가 켜지지 않았습니다.',
  AI_EXITED: '고른 계정의 Claude가 준비 중에 꺼졌습니다.',
  READY_TIMEOUT: '고른 계정의 Claude가 준비되지 않았습니다.',
  WRONG_ACCOUNT: 'Claude가 고른 계정이 아닌 다른 계정으로 켜졌습니다.',
  DECLINED: '계정을 바꾸지 않기로 했습니다.',
  TERMINAL_CLOSED: '터미널이 닫혔습니다.',
  APP_RESTARTED: '계정을 바꾸는 중에 앱이 다시 시작되었습니다.',
};
const ACCOUNT_QUESTION = /belongs to (?:another|a different) account/iu;

// Reads what the switch has to know of a transcript: the last message (the place
// of the change), whether there is any, and the permission mode in force. Throws
// when it cannot be read: nothing is claimed about a conversation nobody saw.
function readTranscript(file) {
  const result = { after: '', fresh: true, permission: '' };
  const fd = fs.openSync(file, 'r');
  let text = '', whole = true;
  try {
    const { size } = fs.fstatSync(fd), length = Math.min(size, LOG_TAIL), bytes = Buffer.alloc(length);
    fs.readSync(fd, bytes, 0, length, size - length);
    whole = length === size; text = bytes.toString('utf8');
  } finally { fs.closeSync(fd); }
  for (const line of text.split('\n').reverse()) {
    if (result.after && result.permission) break;
    if (!line.startsWith('{')) continue;
    let row; try { row = JSON.parse(line); } catch { continue; }
    if (!result.permission && typeof row.permissionMode === 'string' && !row.isSidechain) result.permission = row.permissionMode;
    if (!result.after && isMessage(row)) result.after = row.uuid;
  }
  result.fresh = whole && !result.after;
  return result;
}
// The mode in Claude's own footer; the transcript learns of a change only later.
function screenPermission(lines) {
  const foot = lines.slice(-6).join('\n');
  return /\bbypass permissions on\b/iu.test(foot) ? 'bypassPermissions' : /\bplan mode on\b/iu.test(foot) ? 'plan' : /\baccept edits on\b/iu.test(foot) ? 'acceptEdits'
    : /\bauto mode on\b/iu.test(foot) ? 'auto' : /\bmanual mode on\b/iu.test(foot) ? 'default' : '';
}

// What the other account's Claude is started with, and what is left behind:
// `dropped` is [{ kind, name }], each shown to the person before they agree.
// A resumed conversation takes its permission mode from the account's own
// default, which may allow more than this chat did, so it is always named.
async function carry({ state, launch, transcript, codeMode, target, providers }) {
  const dropped = launch.dropped.map(name => ({ kind: 'flag', name }));
  const { lists } = state, permission = screenPermission(state.view.lines) || transcript.permission || launch.permission;
  const mode = PERMISSIONS.includes(permission) ? permission : 'default';
  const bypass = launch.bypass || permission === 'bypassPermissions';
  if (bypass) dropped.push({ kind: 'bypass', name: '' });
  const claude = (await providers.list({ account: target })).find(item => item.id === 'claude');
  const same = lists.model && claude?.models.find(item => item.id === lists.model && item.label === lists.modelName) || claude?.models.find(item => item.label === lists.modelName);
  if (!same && lists.modelName) dropped.push({ kind: 'model', name: lists.modelName });
  const chosen = same || claude, effort = state.effort && chosen?.efforts.includes(state.effort) ? state.effort : '';
  if (state.effort && !effort) dropped.push({ kind: 'effort', name: state.effort });
  const own = !launch.args.includes('--settings'), ultracode = state.ultracode && own && chosen?.ultracode === true;
  if (state.ultracode && !ultracode) dropped.push({ kind: 'ultracode', name: 'Ultracode' });
  // Paid apart from the plan, and agreed to on the first account only.
  if (state.speed === 'fast') dropped.push({ kind: 'fast', name: 'Fast' });
  if (codeMode && !claude?.codeMode) dropped.push({ kind: 'codeMode', name: 'Code Mode' });
  return { dropped,
    launch: { model: same?.id || (!lists.modelName && claude?.models.some(item => item.id === launch.model) ? launch.model : ''), effort, ultracode, speed: '', codeMode: Boolean(codeMode && claude?.codeMode), permission: mode, args: launch.args },
    back: { model: lists.model || '', effort: state.effort || '', ultracode: state.ultracode && own, speed: state.speed === 'fast' && own ? 'fast' : '', codeMode: Boolean(codeMode), permission: mode, args: launch.args } };
}
// Claude's arguments after the model, level and settings.
function resumeArgs({ permission, args }, conversation) {
  return [...conversation, ...(permission ? ['--permission-mode', permission] : []), ...args];
}

class AccountSwitches {
  constructor(collaboration, { store, platform = process.platform, ask = askClaude, words = launchWords, kill = (pid, signal) => process.kill(pid, signal), pause = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    Object.assign(this, { collaboration, store, platform, ask, words, kill, pause, clocks: new Map(), receipts: new Map(), leaving: new Set() });
    // Under way when the app stopped: only looked at from here on, never typed for.
    for (const record of store.all()) if (!ENDED.includes(record.state)) record.restored = true;
  }
  active(terminalId) { return this.store.all().find(item => item.terminalId === terminalId && !ENDED.includes(item.state)) || null; }
  // Messages wait meanwhile, and so does everything else that types there.
  holds(terminalId) { return Boolean(this.active(terminalId)); }
  // The last change of this terminal as its pane shows it.
  look(terminalId, creationId) {
    const record = this.store.all().filter(item => item.terminalId === terminalId && item.creationId === creationId).at(-1);
    if (!record) return null;
    const { id, state, leg, before, to, code = '', error = '', blocked = null, providerPid = 0, oldPid = 0, at } = record, side = ({ account, name }) => ({ account, name });
    return { id, state, leg, from: side(before), to: side(to), code, error, blocked, providerPid, oldPid, at, reopen: state === 'failed' && code !== 'TERMINAL_CLOSED' };
  }
  save(record, change = {}) { Object.assign(record, change); this.store.save(record); }

  // --- Before anything is changed ---------------------------------------------
  // `run`: the chat as ChatSettings.resolve() found it, `state` what it shows.
  async examine(run, state, accountId) {
    const { collaboration } = this, { providers, completion } = collaboration;
    const live = await collaboration.manager().get(run.id, false);
    if (run.provider !== 'claude' || !SHELLS.includes(live?.type) || run.child.pid === live.pid) throw new Stop('TERMINAL_UNSUPPORTED');
    const target = await collaboration.claudeAccount(accountId);
    if (!target) throw new Stop('ACCOUNT_NOT_FOUND');
    if (!target.signedIn) throw new Stop('ACCOUNT_LOGIN');
    const { metadata, claudeHome } = await completion.claudeSession(run.child), current = claudeHome && await collaboration.claudeAccount(claudeProfileId(claudeHome));
    if (!metadata || !current) throw new Stop('ACCOUNT_UNKNOWN');
    if (current.id === target.id) throw new Stop('SAME_ACCOUNT');
    if (this.background(run.id, metadata)) throw new Stop('BACKGROUND');
    const { source, unsent, transcript } = this.conversation(run, metadata, claudeHome, current);
    const read = await this.words(run.child, await scanProcesses(collaboration.monitor), { directory: collaboration.directory, platform: this.platform });
    // Nothing is claimed about flags that could not be read.
    if (!read) throw new Stop('SCREEN');
    const launch = readLaunch(read.words, { exact: read.exact, cwd: metadata.cwd, directory: collaboration.directory, platform: this.platform });
    if (launch.worktree) throw new Stop('FOLDER_LEFT');
    const carried = await carry({ state, launch, transcript, codeMode: this.codeMode(run, launch), target, providers });
    // Back where the conversation still is: it is simply resumed there.
    const home = Boolean(unsent) && source.account === target.id;
    const again = transcript.fresh ? [] : unsent ? ['--resume', source.file, '--fork-session', '--session-id', metadata.sessionId] : ['--resume', metadata.sessionId];
    return { target, current, source, unsent, home, again, cwd: metadata.cwd, transcript, ...carried };
  }
  // The transcript that holds this conversation: { source, unsent, transcript }.
  // It starts anew on the other account only when there is nothing to lose. A
  // conversation with messages whose file is not found or not readable stays here.
  conversation(run, metadata, claudeHome, current) {
    const { sessionId, cwd } = metadata, expected = transcriptFile(claudeHome, metadata);
    try {
      const own = findTranscript(expected), said = this.said(run, metadata) || !own && this.sentHere(run);
      // Changed a moment ago and nothing sent since: this account has no transcript
      // yet, and the conversation is still the one it was to go on from.
      const unsent = !own && !said && this.store.finished().findLast(item => item.to.sessionId === sessionId && !item.fresh);
      const file = unsent ? findTranscript(unsent.from.file) : own;
      if (!file && (said || unsent)) throw new Stop('TRANSCRIPT');
      const source = unsent ? { ...unsent.from, file } : { account: current.id, name: current.name, sessionId, file: file || expected };
      const transcript = file ? readTranscript(file) : { after: '', fresh: true, permission: '' };
      if (said && transcript.fresh) throw new Stop('TRANSCRIPT');
      // The first account's file tells of its own folder only.
      if (own && leftFolder(own, cwd)) throw new Stop('FOLDER_LEFT');
      return { source, unsent, transcript };
    } catch (error) { throw error instanceof Stop ? error : new Stop('TRANSCRIPT'); }
  }
  // Whether anyone wrote to this conversation: by Claude's own note of its last
  // prompt (none after /clear, which begins another one), or by its usage seen here.
  said(run, { sessionId, promptedAt }) {
    const member = [...this.collaboration.groups.values()].flatMap(group => group.members).find(item => item.id === run.id);
    return Boolean(promptedAt) || member?.activity?.conversationId === sessionId;
  }
  // The same without any transcript, for a Claude that keeps no such note.
  sentHere(run) {
    return [...this.collaboration.jobs.values()].some(job => job.operation === 'chat' && job.targetId === run.id && job.expectedProviderPid === run.child.pid
      && ['sending', 'running', 'completed'].includes(job.state) && !String(job.request).startsWith('/'));
  }
  // Work this chat left running would end with its Claude. The turn itself is over
  // by now, so a session that still calls itself busy has some.
  background(id, { status }) {
    const member = [...this.collaboration.groups.values()].flatMap(group => group.members).find(item => item.id === id);
    return Number(member?.activity?.background?.count) > 0 || ['shell', 'busy'].includes(status);
  }
  codeMode(run) {
    const start = [...this.collaboration.jobs.values()].find(job => job.targetId === run.id && job.start?.creationId === run.creationId && job.start.providerPid === run.child.pid)?.start;
    if (start) return start.codeMode === true && !['off', 'unavailable'].includes(start.codeModeState);
    const before = this.store.all().filter(item => item.terminalId === run.id && item.creationId === run.creationId && item.providerPid === run.child.pid).at(-1);
    return Boolean(before && (before.leg === 'back' ? before.back : before.launch)?.codeMode);
  }
  // For the page that asks the person. Nothing is typed.
  async plan(payload) {
    try {
      if (this.holds(payload?.targetId)) throw new Stop('SWITCHING');
      const { settings } = this.collaboration, run = await settings.resolve(payload), state = await settings.state(run);
      const { dropped, transcript } = await this.examine(run, state, payload.account);
      return { ok: true, dropped, fresh: transcript.fresh };
    } catch (error) { return refusal(error); }
  }
  // One change per id: a repeated request answers the same.
  start(payload) {
    const { id } = payload || {};
    if (!ID.test(id || '')) return Promise.resolve(refusal(new Stop('INVALID_REQUEST')));
    const key = JSON.stringify([payload.account, payload.targetId, payload.targetCreationId, payload.targetProviderPid]), known = this.receipts.get(id);
    if (known) return known.key === key ? known.result : Promise.resolve(refusal(new Stop('INVALID_REQUEST')));
    if (this.store.get(id)) return Promise.resolve(refusal(new Stop('INVALID_REQUEST')));
    const result = this.change(payload);
    this.receipts.set(id, { key, result });
    if (this.receipts.size > 256) this.receipts.delete(this.receipts.keys().next().value);
    return result;
  }
  async change({ id, account, ...payload }) {
    let held = null, record = null;
    try {
      if (this.holds(payload.targetId)) throw new Stop('SWITCHING');
      const { settings } = this.collaboration;
      held = await settings.take(payload, id, () => {}, { ms: TRIAL_MS + LEAVE_MS + 10_000, action: 'accountSwitch' });
      const { run } = held, found = await this.examine(run, run.state, account);
      if (!found.transcript.fresh) await this.tryOut(found);
      const side = item => ({ account: item.id, name: item.name, isDefault: item.isDefault });
      record = { id, terminalId: run.id, creationId: run.creationId, pid: run.pid, state: 'leaving', leg: 'to', at: this.collaboration.now(), cwd: found.cwd,
        fresh: found.transcript.fresh, after: found.transcript.after, oldPid: run.child.pid,
        // `from` holds the conversation; `before` is the Claude that ran, and how it is opened again.
        from: { account: found.source.account, name: found.source.name, sessionId: found.source.sessionId, file: found.source.file }, before: { ...side(found.current), conversation: found.again },
        to: { ...side(found.target), sessionId: found.home ? found.source.sessionId : randomUUID(), file: '' }, home: found.home, replaces: found.unsent?.id || '',
        launch: found.launch, back: found.back, dropped: found.dropped };
      this.leaving.add(id); this.save(record);
      await this.leave(run);
      await this.launch(record);
      return { ok: true, switch: this.look(run.id, run.creationId) };
    } catch (error) {
      // The first Claude still runs, or the shell stands where it was.
      if (record && !ENDED.includes(record.state)) await this.failLeaving(record, held.run, error);
      return refusal(error);
    } finally { this.leaving.delete(id); held?.release(); }
  }
  // The other account's Claude reads the conversation once, without a message to
  // the model and without a transcript of its own: one it cannot read is refused
  // while the first is still untouched.
  async tryOut({ target, source: { file }, cwd }) {
    const { providers } = this.collaboration, claude = providers.askable?.(target);
    if (!claude) return;
    if (!await this.ask(claudeFile(target, claude.claude.file, this.platform), accountEnv(target, claude.env, this.platform), { ...(target.wrapper ? { wrapped: true } : {}), cwd, args: ['--resume', file, '--fork-session'], timeoutMs: TRIAL_MS })) throw new Stop('TRIAL');
  }

  // --- The change itself ------------------------------------------------------
  async leave(run) {
    const { settings, monitor } = this.collaboration, until = settings.clock() + LEAVE_MS;
    await settings.command(run, 'exit');
    let words = '', since = settings.clock(), asking = 0;
    for (;;) {
      await this.pause(POLL_MS);
      const live = await this.collaboration.manager().get(run.id, false);
      if (!live || live.status !== 'running' || live.pid !== run.pid || live.creationId !== run.creationId) throw new Stop('SESSION_CHANGED');
      const snapshot = await scanProcesses(monitor, true), child = exactProcess(live, snapshot);
      if (child && child.pid !== run.child.pid) throw new Stop('SESSION_CHANGED');
      const now = String(live.outputSequence);
      if (now !== words) { words = now; since = settings.clock(); }
      if (snapshot.available && !child && this.shellFree(run.pid, snapshot) && settings.clock() - since >= SHELL_STILL_MS) return;
      // It asks something before it leaves: that is not answered for the person.
      if (child) asking = (await settings.look(run)).question ? asking || settings.clock() : 0;
      if (settings.clock() > until || asking && settings.clock() - asking > ASKED_MS) throw new Stop('EXIT');
    }
  }
  // The shell has its terminal to itself again. Windows says nothing of that;
  // there the quiet screen after Claude's end has to do.
  shellFree(pid, snapshot) {
    const rows = snapshot.activityRows, shell = Array.isArray(rows) && rows.find(row => row.pid === pid);
    if (!shell || !Number.isFinite(shell.foreground)) return this.platform === 'win32' || !Array.isArray(rows);
    // A shell started inside it, where Claude was run, has the terminal then.
    const owner = rows.filter(row => row.pgid === shell.foreground);
    return shell.foreground === shell.pgid || owner.some(row => /^-?(?:.*\/)?(?:zsh|bash|sh|fish|dash|ksh|pwsh)$/u.test(String(row.name || '')) && !/^[RT]/u.test(row.stat || ''));
  }
  // /exit was not confirmed. What it may have opened is closed again; the first
  // Claude goes on where it still runs.
  async failLeaving(record, run, error) {
    const { settings, monitor } = this.collaboration, code = error instanceof Stop ? error.code : 'FAILED';
    const live = await Promise.resolve(this.collaboration.manager().get(run.id, false)).catch(() => null), child = live && exactProcess(live, await scanProcesses(monitor, true));
    if (record.state === 'leaving' && child?.pid === run.child.pid) {
      run.until = settings.clock() + 5000;
      const view = await settings.look(run).catch(() => null);
      // A question of Claude's own about leaving: Escape is its "stay".
      if (view && !view.idle && view.question) await settings.press(run, '\x1b', view).catch(() => {});
      else await settings.close(run).catch(() => {});
      return this.end(record, 'returned', code);
    }
    if (!live || live.status !== 'running' || live.pid !== run.pid) return this.end(record, 'failed', 'TERMINAL_CLOSED');
    if (record.state === 'leaving') return this.end(record, 'failed', code);
    return this.goBack(record, code);
  }
  end(record, state, code = '', error = '') {
    this.clocks.delete(record.id);
    this.save(record, { state, code, error: code ? ERRORS[code] + (error ? ` (${String(error).slice(0, 300)})` : '') : '', blocked: null, restored: false });
  }
  // Types the line that starts Claude on the account of this leg.
  async launch(record) {
    const { collaboration } = this, back = record.leg === 'back', side = back ? record.before : record.to;
    const account = await collaboration.claudeAccount(side.account);
    if (!account) throw new Stop('ACCOUNT_NOT_FOUND');
    record.command = claudeWord(account);
    // Claude may have moved its file while it left.
    if (!back && !record.fresh) {
      this.save(record, { state: 'launching' }); // From here a failure leads back.
      let file = ''; try { file = findTranscript(record.from.file); } catch { /* Not to be told: as good as gone. */ }
      if (!file) throw new Stop('TRANSCRIPT');
      record.from = { ...record.from, file };
    }
    const conversation = back ? record.before.conversation : record.home ? ['--resume', record.from.sessionId]
      : record.fresh ? ['--session-id', record.to.sessionId] : ['--resume', record.from.file, '--fork-session', '--session-id', record.to.sessionId];
    const start = back ? record.back : record.launch;
    const command = collaboration.starts.commandFor('claude', start, account, resumeArgs(start, conversation));
    this.clocks.delete(record.id);
    const live = await collaboration.manager().get(record.terminalId, false);
    // Saved before it is typed: a restarted app never types it again. Screens up to
    // here are the one before it, which may still show an empty input box.
    this.save(record, { state: 'launching', providerPid: 0, blocked: null, sequence: Number(live?.outputSequence) || 0 });
    const sent = await collaboration.manager().command(record.terminalId, command, { deliveryId: `account-switch:${record.id}:${record.leg}:${record.tries = (record.tries || 0) + 1}` });
    // It may have been typed: the refreshes tell.
    if (sent?.deliveryState === 'unknown') return;
    if (!sent || sent.ok === false) throw new Stop('LAUNCH_FAILED', sent?.error);
  }
  // Back to the first account, as it was. The reason of the change that failed
  // stays for the person to read.
  async goBack(record, code, child = null) {
    if (record.leg === 'back') return this.end(record, 'failed', record.code || code);
    this.save(record, { leg: 'back', code, error: ERRORS[code] || '', blocked: null });
    try {
      await this.stopOther(record, child);
      await this.launch(record);
    } catch (error) { this.end(record, 'failed', code, error.detail); }
  }
  // Ends the Claude this switch started, if it runs, and waits for the shell: a
  // line typed into anything else would be lost, or taken as something else.
  async stopOther(record, child = null) {
    const { collaboration } = this, gone = async () => {
      const live = await collaboration.manager().get(record.terminalId, false), snapshot = await scanProcesses(collaboration.monitor, true);
      return snapshot.available && !exactProcess(live, snapshot) && this.shellFree(record.pid, snapshot);
    };
    for (let tries = 0; tries < 60; tries++) {
      if (child && tries % 20 === 0) {
        if (this.platform === 'win32') await collaboration.manager().write(record.terminalId, '\x03\x03', { deliveryId: `account-switch-stop:${record.id}:${tries}` }).catch(() => {});
        else try { this.kill(child.pid, 'SIGTERM'); } catch { /* It ended meanwhile. */ }
      }
      if (await gone()) return;
      await this.pause(100);
    }
    throw new Stop('EXIT');
  }
  // The person's way out while Claude waits for them, however long: the change is
  // given up. Where it already leads back, that Claude runs and only the wait ends.
  back(payload) {
    return this.collaboration.serialize(async () => {
      const record = this.store.get(payload?.switchId), { collaboration } = this;
      try {
        if (!record || record.state !== 'needs-user' || record.terminalId !== payload.targetId) throw new Stop('INVALID_REQUEST');
        const live = await collaboration.manager().get(record.terminalId, false), snapshot = await scanProcesses(collaboration.monitor, true);
        if (!live || live.status !== 'running' || live.pid !== record.pid || live.creationId !== record.creationId || !snapshot.available) throw new Stop('SESSION_CHANGED');
        if (record.leg === 'back') this.end(record, 'returned', record.code || 'DECLINED');
        else { record.restored = false; await this.goBack(record, 'DECLINED', exactProcess(live, snapshot)); }
        return { ok: true, switch: this.look(record.terminalId, record.creationId) };
      } catch (error) { return refusal(error); }
    }, 'accountBack');
  }
  // The person's own wish after both accounts failed, or a restart in between.
  reopen(payload) {
    return this.collaboration.serialize(async () => {
      const record = this.store.get(payload?.switchId), { collaboration } = this;
      try {
        if (!record || record.state !== 'failed' || record.terminalId !== payload.targetId) throw new Stop('INVALID_REQUEST');
        const live = await collaboration.manager().get(record.terminalId, false), snapshot = await scanProcesses(collaboration.monitor, true);
        if (!live || live.status !== 'running' || live.pid !== record.pid || live.creationId !== record.creationId) throw new Stop('SESSION_CHANGED');
        if (exactProcess(live, snapshot)) throw new Stop('SESSION_CHANGED');
        if (!snapshot.available || !this.shellFree(record.pid, snapshot)) throw new Stop('BUSY');
        record.leg = 'back';
        try { await this.launch(record); } catch (error) { this.end(record, 'failed', record.code || 'LAUNCH_FAILED', error.detail); throw error; }
        return { ok: true, switch: this.look(record.terminalId, record.creationId) };
      } catch (error) { return refusal(error); }
    }, 'accountReopen');
  }

  // --- On every refresh, inside the collaboration queue -----------------------
  async advance() {
    for (const record of this.store.all()) {
      if (ENDED.includes(record.state) || this.leaving.has(record.id)) continue;
      const clock = this.clocks.get(record.id) || { waited: 0, missing: 0, shellBack: 0, unknown: 0, readyAt: 0 }, now = this.collaboration.now();
      clock.step = Math.min(MAX_STEP_MS, Math.max(0, now - (clock.at ?? now))); clock.at = now;
      this.clocks.set(record.id, clock);
      try { await this.step(record, clock, now); }
      // The terminal host may be reconnecting: looked at again on the next refresh.
      catch (error) { console.warn('account switch:', error?.message || error); }
    }
  }
  waiting(record, state, blocked = null) {
    if (record.state !== state || JSON.stringify(record.blocked || null) !== JSON.stringify(blocked)) this.save(record, { state, blocked });
  }
  // A failure while going there leads back; one while going back ends it.
  fail(record, code, child = null) {
    if (record.restored) return this.end(record, 'failed', 'APP_RESTARTED');
    return this.goBack(record, code, child);
  }
  async step(record, clock, now) {
    const { collaboration } = this, live = await collaboration.manager().get(record.terminalId, false);
    // After a restart the terminals come back one by one.
    if (!live && record.restored && (clock.waited += clock.step) < READY_MS) return undefined;
    if (!live || live.creationId !== record.creationId || live.status !== 'running' || live.pid !== record.pid) return this.end(record, 'failed', 'TERMINAL_CLOSED');
    const snapshot = await scanProcesses(collaboration.monitor), child = exactProcess(live, snapshot);
    const stored = collaboration.frames.get(live.id), frame = stored && stored.creationId === live.creationId && now - stored.at <= 10_000 && stored.outputSequence > (record.sequence || 0) ? stored : null;
    if (!child || child.provider !== 'claude') return this.withoutClaude(record, clock, snapshot, frame);
    clock.missing = 0;
    // The app stopped before the first Claude had ended: nothing was changed.
    if (child.pid === record.oldPid) return record.restored ? this.end(record, 'returned', 'APP_RESTARTED') : undefined;
    if (record.providerPid !== child.pid) { clock.waited = 0; clock.readyAt = 0; this.save(record, { providerPid: child.pid }); }
    // Once the person was asked to look at the terminal, no clock ends what they may be reading or answering.
    const wait = limit => { clock.readyAt = 0; if (record.state === 'needs-user') { clock.waited = 0; return undefined; } clock.waited += clock.step; return clock.waited > limit ? this.fail(record, 'READY_TIMEOUT', child) : undefined; };
    if (!frame) return wait(READY_MS);
    const asked = ACCOUNT_QUESTION.test(tail(frame.text, 30)), blocked = asked && !boxReady(frame, 'claude') ? { kind: 'account', question: '' } : startupBlock(frame, 'claude');
    if (blocked) {
      clock.readyAt = 0; clock.unknown = 0;
      if (blocked.kind === 'account') record.asked = true;
      // Signed out after all, by Claude's own word.
      if (blocked.kind === 'login' && boxReady(frame, 'claude') && record.leg === 'to') return this.fail(record, 'ACCOUNT_LOGIN', child);
      // The person's to answer, however long it takes.
      return this.waiting(record, 'needs-user', blocked);
    }
    if (this.platform !== 'win32' && frame.bracketedPaste === false || frame.inputDraft || !boxReady(frame, 'claude')) {
      clock.unknown += clock.step;
      const unknown = clock.unknown >= UNKNOWN_SCREEN_MS;
      this.waiting(record, unknown ? 'needs-user' : 'preparing', unknown ? { kind: 'unknown', question: '' } : null);
      return wait(READY_MS);
    }
    clock.unknown = 0;
    this.waiting(record, 'preparing');
    const { metadata, claudeHome } = await collaboration.completion.claudeSession(child);
    if (!metadata) return wait(READY_MS);
    const profile = claudeProfileId(claudeHome), wanted = record.leg === 'back' ? record.before.account : record.to.account;
    if (record.restored && record.leg === 'to' && profile === record.before.account) return this.end(record, 'returned', 'APP_RESTARTED');
    if (profile !== wanted) return this.fail(record, 'WRONG_ACCOUNT', child);
    clock.readyAt ||= frame.at;
    if (frame.at - clock.readyAt < SETTLE_MS) return undefined;
    if (record.leg === 'back') return this.end(record, 'returned', record.code || 'APP_RESTARTED');
    // Its own answer to the account question may have given the copy another id.
    record.to = { ...record.to, sessionId: metadata.sessionId, file: transcriptFile(claudeHome, metadata) }; // Found by its id later, wherever Claude puts it.
    const replaced = this.store.get(record.replaces);
    if (replaced) this.end(replaced, 'undone');
    return this.end(record, record.home ? 'undone' : 'done');
  }
  withoutClaude(record, clock, snapshot, frame) {
    clock.readyAt = 0;
    if (!snapshot.available) return undefined;
    clock.waited += clock.step;
    if (record.restored) { clock.missing += clock.step; return clock.missing >= EXIT_MS ? this.end(record, 'failed', 'APP_RESTARTED') : undefined; }
    if (record.providerPid) {
      clock.missing += clock.step;
      return clock.missing >= EXIT_MS ? this.fail(record, record.asked ? 'DECLINED' : 'AI_EXITED') : undefined;
    }
    // zsh and newer bashes say on the screen that they read a line. The bash of macOS,
    // sh and dash do not; there the terminal is the shell's own again.
    const shell = Array.isArray(snapshot.activityRows) && snapshot.activityRows.find(row => row.pid === record.pid);
    const back = frame?.bracketedPaste === true || Boolean(shell) && Number.isFinite(shell.foreground) && shell.foreground === shell.pgid;
    clock.shellBack = back ? clock.shellBack + clock.step : 0;
    return frame && commandMissing(frame.text, record.command || 'claude') || clock.shellBack >= SHELL_BACK_MS || clock.waited > LAUNCH_MS ? this.fail(record, 'LAUNCH_FAILED') : undefined;
  }
}
function refusal(error) {
  const code = error instanceof Stop && ERRORS[error.code] ? error.code : 'FAILED', detail = error instanceof Stop ? error.detail : String(error?.message || error).slice(0, 300);
  return { ok: false, code, error: ERRORS[code] + (detail ? ` (${detail})` : '') };
}

module.exports = { AccountSwitches, ERRORS, carry, readTranscript, resumeArgs, screenPermission };
