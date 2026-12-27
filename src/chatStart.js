'use strict';
// A new chat: a terminal, the chosen AI in it, and the first message once.
// The main process owns the whole start, so a renderer reload neither loses
// nor repeats the message. Each start is one job of TerminalCollaboration
// (operation 'chat-start'); once the AI's own input box is seen empty, the job
// with the same id becomes an ordinary 'chat' job through the same guarded
// delivery as every chat message. The message is never part of a command line.
const fs = require('fs');
const path = require('path');
const { exactProcess } = require('./terminalReview');
const { inputReady } = require('./terminalReviewTurns');
const { scanProcesses } = require('./processMonitor');
const { detectChatPrompt, stripTerminalControls } = require('../renderer/terminal-prompt');
const { CHAT_START_PROVIDERS } = require('./chatProviders');
const { normalizeReviewSettings } = require('./terminalReviewSettings');
const { CLAUDE_FAST } = require('./chatOptions');
const { guardHookCommand, guardSettings, startSettings, windowsGuardSettings } = require('../bin/panel-provider');
const { earlierModelSettings } = require('./claudeEarlierModels');
const { accountCommand, accountEnv, claudeWord, posixQuote, powershellQuote } = require('./claudeAccounts');

const MAX_CHARS = 60000;
// How long the new terminal may take to appear in a panel.
const ADOPT_MS = 90_000;
// The AI's process after its command was typed; a slow shell profile runs first.
const LAUNCH_MS = 45_000;
// The shell's own prompt back for this long without an AI: it did not start.
const SHELL_BACK_MS = 10_000;
// The AI's input box, not counting time spent on a question to the person.
const READY_MS = 120_000;
// A screen that is neither ready nor known is shown to the person after this.
const UNKNOWN_SCREEN_MS = 20_000;
// Whitebox answers the panel folder's trust question itself; one that stays is the person's.
const TRUST_GRACE_MS = 4_000;
// A scan can miss a live process; only a lasting absence is an exit.
const EXIT_MS = 5_000;
// One step counts for at most this much, so a reload or a sleeping computer
// does not use up a limit.
const MAX_STEP_MS = 5_000;
// The input box must still be ready on a later screen: a starting CLI draws it
// before it reads from it.
const READY_SETTLE_MS = 800;
// A ready screen whose words have not changed for this long takes the message
// even while something decorative keeps redrawing on it: the terminal is then read
// once more right before the write, which is tied to that very screen.
const STILL_MS = 3_000;

const ERRORS = {
  INVALID_REQUEST: '새 채팅 요청이 올바르지 않습니다.',
  ID_CONFLICT: '새 채팅 식별자가 다른 요청에 사용되었습니다.',
  PROVIDER_HIDDEN: '설정에서 숨긴 AI는 실행할 수 없습니다.',
  PROVIDER_NOT_FOUND: '이 컴퓨터에서 선택한 AI를 찾지 못했습니다. 설치한 뒤 다시 시도해 주세요.',
  ACCOUNT_NOT_FOUND: '선택한 Claude 계정을 이 컴퓨터에서 찾지 못했습니다.',
  ACCOUNT_LOGIN: '선택한 Claude 계정은 다시 로그인해야 합니다.',
  PERMISSION_UNAVAILABLE: '선택한 권한은 이 컴퓨터의 AI에서 쓸 수 없습니다. 권한을 다시 골라 주세요.',
  CWD_INVALID: '작업 폴더를 찾지 못했습니다.',
  TERMINAL_CREATE_FAILED: '새 터미널을 만들지 못했습니다.',
  NOT_ADOPTED: '새 터미널의 패널 연결을 확인하지 못해 AI를 실행하지 않았습니다.',
  TERMINAL_CLOSED: '터미널이 종료되어 메시지를 보내지 않았습니다.',
  LAUNCH_FAILED: 'AI가 시작되지 않아 메시지를 보내지 않았습니다. 터미널을 확인해 주세요.',
  AI_EXITED: 'AI가 준비 중에 종료되어 메시지를 보내지 않았습니다. 터미널을 확인해 주세요.',
  READY_TIMEOUT: 'AI의 입력창이 준비되지 않아 메시지를 보내지 않았습니다. 터미널을 확인해 주세요.',
  PLAN_MODE: '계획 모드가 켜진 것을 확인하지 못해 메시지를 보내지 않았습니다. 터미널을 확인해 주세요.',
  APP_RESTARTED: '앱이 다시 시작되어 메시지를 보내지 않았습니다.',
  DELIVERY_FAILED: '메시지를 전달하지 못했습니다.',
  DELIVERY_UNKNOWN: '메시지가 전달됐는지 확인하지 못했습니다. 터미널에서 확인해 주세요. 자동으로 다시 보내지 않았습니다.',
  CANCELLED: '',
};
const ENDED = ['completed', 'failed', 'interrupted', 'stopped'];

const tail = (text, count) => {
  const lines = stripTerminalControls(text).split('\n').map(line => line.trimEnd());
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return lines.slice(-count).join('\n');
};
// Codex can draw drifting braille dots over its whole screen, input box
// included (0.179's snow). They are not its spinner, which is words.
const undecorated = (text, provider) => provider === 'codex' ? String(text || '').replace(/[\u2800-\u28ff]/gu, ' ').replace(/[ \t]+$/gmu, '') : String(text || '');
const boxReady = (frame, provider) => inputReady(undecorated(frame.readinessText ?? frame.text, provider), provider);
function screenKind(text) {
  if (/\btrust\b[^\n]*\b(?:folder|repository|director(?:y|ies)|files|worktree|hooks)\b/iu.test(text)) return 'trust';
  if (/\b(?:log ?in|login|sign(?:ing)? in|sign-in|API key|device code)\b/iu.test(text)) return 'login';
  if (/\bupdate (?:available|now)\b|\bskip until next version\b/iu.test(text)) return 'update';
  return '';
}
// What the AI's screen waits for from the person before it takes a message:
// { kind, question }, or null. A question Whitebox answers itself is null.
function startupBlock(frame, provider) {
  const prompt = detectChatPrompt(frame.text);
  if (prompt) {
    if (prompt.kind === 'continue') return null;
    if (prompt.kind === 'code') return { kind: 'login', question: '' };
    const words = [prompt.title, prompt.question, prompt.detail, ...prompt.choices.map(choice => choice.label)].join('\n');
    return { kind: screenKind(words) || 'question', question: String(prompt.question || '').slice(0, 400) };
  }
  if (boxReady(frame, provider)) {
    // Claude takes a message while signed out and only answers with an error.
    return provider === 'claude' && /Not logged in\s*·|Please run \/login/u.test(tail(frame.text, 12)) ? { kind: 'login', question: '' } : null;
  }
  // Warnings above an input box ("… is not logged in") are not a question.
  if (/^\s*[❯›»](?!\s*\d+\.)/mu.test(tail(frame.text, 15))) return null;
  const kind = screenKind(tail(frame.text, 24));
  return kind ? { kind, question: '' } : null;
}
// The shell's or Whitebox's launcher's own words for a missing command: `word` is
// what was typed (a wrapper's name can hold a dot, which is no pattern here).
function commandMissing(text, word) {
  const provider = word.replace(/[\\^$.*+?()[\]{}|]/gu, '\\$&');
  const flat = tail(text, 30).replace(/\s+/gu, ' ');
  return new RegExp(`command not found: ${provider}\\b|\\b${provider}: (?:command )?not found|Unknown command: '?${provider}\\b|\\benv: ['‘]?${provider}['’]?: No such file|${provider} executable was not found outside|['‘"]${provider}['’"][^.]{0,40}(?:is not recognized|인식되지)`, 'iu').test(flat);
}

// The model the person picked: '' for the CLI's own default, null when it is
// not a model name.
function chosenModel(provider, value) {
  if (value === undefined || value === null || value === '') return '';
  return normalizeReviewSettings({ models: { [provider]: value } }).models[provider] || null;
}
// What is typed into the shell. A model name can hold [ ] ("opus[1m]"), a file
// pattern to zsh, bash and PowerShell. Single quotes keep it one plain word in
// each of them and in fish; the name itself never holds a quote.
// Everything here lasts for this one process; no settings file is touched.
// `more`: further arguments for Claude, each one word of its own. `word`: the
// command that is Claude there (claudeWord). `permissionFlags` are plain words.
function launchCommand(provider, { model = '', effort = '', speed = '', ultracode = false, codeMode = false, permission = '', permissionFlags = [] } = {}, { platform = process.platform, settingsFile = '', more = [], word = provider } = {}) {
  // Codex's own "Update available" question would hold the first message.
  if (provider === 'codex') return ['codex -c check_for_update_on_startup=false', model && `--model '${model}'`,
    effort && `-c model_reasoning_effort=${effort}`,
    // Plan mode has a level of its own, and would leave the picked one.
    effort && permission === 'plan' && `-c plan_mode_reasoning_effort=${effort}`, speed && `-c service_tier=${speed}`, ...permissionFlags].filter(Boolean).join(' ');
  const windows = platform === 'win32', fast = speed === 'fast', name = fast ? CLAUDE_FAST.model : model;
  // Windows PowerShell drops the double quotes inside an argument, so there the
  // settings are a file, as they are for a wrapper (commandFor).
  const own = startSettings({ speed, ultracode }), settings = windows ? settingsFile && `'${settingsFile.replace(/'/gu, "''")}'` : settingsFile ? posixQuote(settingsFile) : own && `'${own}'`;
  const command = [word, name && `--model '${name}'`, effort && `--effort ${effort}`, ...permissionFlags, settings && `--settings ${settings}`,
    ...more.map(windows ? powershellQuote : posixQuote)].filter(Boolean).join(' ');
  if (!codeMode) return command;
  // The variable is gone from the shell once this Claude exits.
  return windows ? `$env:${CODE_MODE_ENV}='1'; try { ${command} } finally { Remove-Item Env:${CODE_MODE_ENV} }` : `${CODE_MODE_ENV}=1 ${command}`;
}
// What Claude says about Code Mode above its input box: on, off because the
// person said no, not to be had here, or only from its next start.
function codeModeState(text) {
  const flat = stripTerminalControls(text).replace(/\s+/gu, ' ');
  if (/Code Mode \(experimental\) isn['’]t available/u.test(flat)) return 'unavailable';
  if (/Code Mode \(experimental\) will be on after/u.test(flat)) return 'next-start';
  return /Code Mode \(experimental\) is (on|off)\b/u.exec(flat)?.[1] || '';
}

// Codex is put in its Plan mode by a command of its own before the first message;
// Claude starts in it (permissionFlags).
const plansFirst = job => job.provider === 'codex' && job.start.permission === 'plan';

const CODE_MODE_ENV = 'CLAUDE_CODE_EXPERIMENTAL_CODE_MODE';

class ChatStarts {
  constructor(collaboration, { providers, platform = process.platform }) {
    this.collaboration = collaboration; this.providers = providers; this.platform = platform;
    this.creating = new Map(); this.clocks = new Map();
  }
  end(job, state, code, error = '', returnText = true) {
    Object.assign(job, { state, code, error: ERRORS[code] + (error ? ` (${error})` : ''), returnText, finishedAt: this.collaboration.now() });
    delete job.blocked;
    this.clocks.delete(job.id);
    this.collaboration.save(job);
  }
  // An app restart: a start before its delivery sent nothing; one that was
  // being delivered may have gone in. Neither is repeated.
  restore(job) {
    if (job.operation === 'chat-start') this.end(job, 'failed', 'APP_RESTARTED');
    else if (job.start && job.state === 'sending') this.end(job, 'interrupted', 'DELIVERY_UNKNOWN', '', false);
    else return false;
    return true;
  }
  async start(payload) {
    const { id, provider, cwd } = payload || {}, collaboration = this.collaboration;
    const refuse = code => ({ ok: false, id, code, error: ERRORS[code], returnText: true });
    const message = typeof payload?.message === 'string' ? payload.message.replace(/\r\n?/gu, '\n') : '';
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(id || '') || !CHAT_START_PROVIDERS.includes(provider)
      || !message.trim() || message.length > MAX_CHARS || /[\x00-\x08\x0b-\x1f\x7f]/u.test(message)) return refuse('INVALID_REQUEST');
    const model = chosenModel(provider, payload.model);
    const absent = value => value === undefined || value === null || value === false || value === '';
    const effort = absent(payload.effort) ? '' : payload.effort, speed = absent(payload.speed) ? '' : payload.speed, codeMode = payload.codeMode === true, ultracode = payload.ultracode === true;
    if (model === null || typeof effort !== 'string' || typeof speed !== 'string' || !absent(payload.codeMode) && !codeMode || !absent(payload.ultracode) && !ultracode) return refuse('INVALID_REQUEST');
    // The Claude account it runs on; none asked for: whatever `claude` uses by itself.
    const accountId = absent(payload.account) ? '' : payload.account;
    // What it may do without asking; '' leaves that to the CLI's own settings.
    const permission = absent(payload.permission) ? '' : payload.permission;
    let permissionFlags = [], command = '';
    if (accountId && provider !== 'claude' || typeof permission !== 'string') return refuse('INVALID_REQUEST');
    if (!collaboration.jobs.has(id)) {
      const account = accountId ? await collaboration.claudeAccount(accountId) : null;
      if (accountId && !account?.signedIn) return refuse(account ? 'ACCOUNT_LOGIN' : 'ACCOUNT_NOT_FOUND');
      if (account?.wrapper) command = claudeWord(account);
      if ((effort || speed || ultracode || codeMode) && !await this.providers.accepts(provider, { model, effort, speed, ultracode, codeMode, account })) return refuse('INVALID_REQUEST');
      if (permission) permissionFlags = await this.providers.permissionFlags(provider, permission, account);
      if (!permissionFlags) return refuse('PERMISSION_UNAVAILABLE');
    }
    // Read after that wait: the same request may have come twice meanwhile.
    const known = collaboration.jobs.get(id);
    if (known) {
      if (!known.start || known.request !== message || known.provider !== provider || known.start.cwd !== cwd || (known.start.model || '') !== model
        || (known.start.effort || '') !== effort || (known.start.speed || '') !== speed || Boolean(known.start.ultracode) !== ultracode || Boolean(known.start.codeMode) !== codeMode || (known.start.account || '') !== accountId || (known.start.permission || '') !== permission) return refuse('ID_CONFLICT');
      return this.creating.get(id) || this.result(known);
    }
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd) || !fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) return refuse('CWD_INVALID');
    // Recorded before anything is awaited: the same id never makes a second terminal.
    const job = { id, operation: 'chat-start', sourceId: '', targetId: '', groupId: '', provider, request: message, state: 'creating',
      createdAt: collaboration.now(), start: { cwd, model, effort, speed, ultracode, codeMode, ...(accountId ? { account: accountId } : {}), ...(command ? { command } : {}), ...(permission ? { permission, permissionFlags } : {}), creationId: `workspace:chat:${id}` } };
    collaboration.jobs.set(id, job); collaboration.save(job);
    const created = this.create(job, payload).finally(() => this.creating.delete(id));
    this.creating.set(id, created);
    return created;
  }
  async create(job, { cols, rows } = {}) {
    const problem = await this.providers.problem(job.provider);
    if (job.state === 'creating' && problem) this.end(job, 'failed', problem === 'hidden' ? 'PROVIDER_HIDDEN' : 'PROVIDER_NOT_FOUND');
    if (job.state !== 'creating') return this.result(job);
    let terminal = null;
    try {
      terminal = await this.collaboration.createTerminal({ type: this.platform === 'win32' ? 'powershell' : 'shell', cwd: job.start.cwd,
        creationId: job.start.creationId, cols: Number(cols) || 100, rows: Number(rows) || 30 });
      if (!terminal?.id || terminal.creationUnavailable || terminal.status !== 'running') throw new Error(terminal?.error || terminal?.status || 'no terminal');
    } catch (error) {
      if (job.state === 'creating') this.end(job, 'failed', 'TERMINAL_CREATE_FAILED', String(error?.message || error));
      return this.result(job);
    }
    job.targetId = terminal.id;
    // A cancel may have come while the shell was starting.
    if (job.state === 'creating') job.state = 'opening';
    this.collaboration.save(job);
    return this.result(job, terminal);
  }
  async result(job, terminal = null) {
    if (!terminal && job.targetId) {
      const live = await Promise.resolve(this.collaboration.manager().get(job.targetId)).catch(() => null);
      if (live?.creationId === job.start.creationId) terminal = live;
    }
    const ok = !(['failed', 'interrupted', 'stopped'].includes(job.state));
    return { ok, id: job.id, job, terminal, ...(ok ? {} : { code: job.code || '', error: job.error || '', returnText: job.returnText === true }) };
  }
  // Runs in the collaboration queue, so it never overlaps a delivery.
  cancel(id) {
    const job = this.collaboration.jobs.get(id);
    if (!job?.start) return { ok: false, code: 'INVALID_REQUEST', error: ERRORS.INVALID_REQUEST };
    if (job.operation !== 'chat-start' || ENDED.includes(job.state)) return { ok: false, job };
    this.end(job, 'stopped', 'CANCELLED');
    return { ok: true, job };
  }
  async advance() {
    for (const job of [...this.collaboration.jobs.values()]) {
      if (job.operation !== 'chat-start' || job.state === 'creating' || ENDED.includes(job.state)) continue;
      const clock = this.clocks.get(job.id) || { waited: 0, missing: 0, unknown: 0, trust: 0, shellBack: 0, readyAt: 0 };
      const now = this.collaboration.now();
      clock.step = Math.min(MAX_STEP_MS, Math.max(0, now - (clock.at ?? now))); clock.at = now;
      this.clocks.set(job.id, clock);
      try { await this.step(job, clock, now); }
      // The terminal host may be reconnecting: look again on the next refresh.
      catch (error) { job.start.lastError = String(error?.message || error); clock.waited += clock.step; this.expire(job, clock); }
    }
    for (const id of this.clocks.keys()) if (this.collaboration.jobs.get(id)?.operation !== 'chat-start') this.clocks.delete(id);
  }
  setState(job, state, blocked = null) {
    if (job.state === state && JSON.stringify(job.blocked || null) === JSON.stringify(blocked)) return;
    job.state = state;
    if (blocked) job.blocked = blocked; else delete job.blocked;
    this.collaboration.save(job);
  }
  expire(job, clock) {
    if (job.state === 'opening') { if (clock.waited > ADOPT_MS) this.end(job, 'failed', 'NOT_ADOPTED'); }
    else if (job.state === 'launching') { if (clock.waited > LAUNCH_MS) this.end(job, 'failed', 'LAUNCH_FAILED'); }
    else if (clock.waited > READY_MS) this.end(job, 'failed', job.start.lastError ? 'DELIVERY_FAILED' : 'READY_TIMEOUT', job.start.lastError);
  }
  async step(job, clock, now) {
    const collaboration = this.collaboration, { start } = job;
    // It ends by itself, whatever the terminal does.
    if (clock.planning) { clock.waited += clock.step; return undefined; }
    const live = await collaboration.manager().get(job.targetId, false);
    if (!live || live.creationId !== start.creationId || live.status !== 'running' || start.pid && live.pid && live.pid !== start.pid) return this.end(job, 'failed', 'TERMINAL_CLOSED');
    if (!start.pid && live.pid) start.pid = live.pid;
    const group = [...collaboration.groups.values()].find(item => item.members.some(member => member.id === live.id && member.creationId === live.creationId));
    if (job.state === 'opening') {
      if (!group) { clock.waited += clock.step; return this.expire(job, clock); }
      return this.launch(job, clock, live);
    }
    const snapshot = await scanProcesses(collaboration.monitor);
    const child = exactProcess(live, snapshot), frame = collaboration.frames.get(live.id);
    const current = frame && frame.creationId === live.creationId && now - frame.at <= 10000 ? frame : null;
    if (!child || child.provider !== job.provider) return this.withoutAi(job, clock, snapshot, current);
    clock.missing = 0;
    if (start.providerPid !== child.pid) {
      if (!start.providerPid) clock.waited = 0;
      start.providerPid = child.pid; clock.readyAt = 0;
      this.setState(job, 'preparing'); collaboration.save(job);
    }
    if (!group || !current) { clock.readyAt = 0; clock.waited += clock.step; return this.expire(job, clock); }
    const blocked = startupBlock(current, job.provider);
    clock.trust = blocked?.kind === 'trust' ? clock.trust + clock.step : 0;
    if (blocked) {
      clock.readyAt = 0; clock.unknown = 0;
      if (blocked.kind !== 'trust' || clock.trust >= TRUST_GRACE_MS) this.setState(job, 'needs-user', blocked);
      return undefined;
    }
    // Claude and Codex turn on bracketed paste for their input box and a shell
    // turns it off while a command runs: without it the box is not up yet, and
    // a message of several lines would go in line by line. Windows' console
    // layer may keep that switch to itself, so there only the screen counts.
    if (this.platform !== 'win32' && current.bracketedPaste === false || current.inputDraft || !boxReady(current, job.provider)) {
      const working = /esc to interrupt|Starting MCP servers/iu.test(tail(current.text, 15));
      clock.readyAt = 0; clock.waited += clock.step; clock.unknown = working ? 0 : clock.unknown + clock.step;
      this.setState(job, clock.unknown >= UNKNOWN_SCREEN_MS ? 'needs-user' : 'preparing', clock.unknown >= UNKNOWN_SCREEN_MS ? { kind: 'unknown', question: '' } : null);
      return this.expire(job, clock);
    }
    clock.unknown = 0;
    if (start.codeMode) { const state = codeModeState(current.text); if (state) start.codeModeState = state; }
    this.setState(job, 'preparing');
    clock.readyAt ||= current.at;
    const words = undecorated(current.text, job.provider);
    if (clock.words !== words) { clock.words = words; clock.stillAt = current.at; }
    if (current.at - clock.readyAt < READY_SETTLE_MS) return undefined;
    if (plansFirst(job)) {
      // Whether Codex plans is read from the terminal itself right before the write.
      if (start.planned) return this.deliver(job, clock, group, live, child, true);
      // A try that typed nothing comes back here, so the waiting has to end some time.
      clock.waited += clock.step; this.expire(job, clock);
      return ENDED.includes(job.state) ? undefined : this.plan(job, clock, live, child);
    }
    // The write is tied to the screen just read, so a question that comes up
    // in between never receives the message.
    if (current.outputSequence === live.outputSequence) return this.deliver(job, clock, group, live, child, false);
    if (current.at - clock.stillAt >= STILL_MS) return this.deliver(job, clock, group, live, child, true);
    clock.waited += clock.step;
    return this.expire(job, clock);
  }
  // Not in the queue: the panels go on refreshing meanwhile, and the terminal is held
  // (src/chatSettings.js). It is tried again only when nothing was typed. A start that
  // the app's end cut off here is over (restore), so nothing is typed twice.
  plan(job, clock, live, child) {
    const { start } = job;
    clock.planning = this.collaboration.settings.startPlanning({ job, live, child }).catch(error => ({ ok: false, typed: true, error: String(error?.message || error) })).then(result => {
      clock.planning = null;
      if (job.operation !== 'chat-start' || ENDED.includes(job.state)) return;
      if (!result.ok && result.typed) { this.end(job, 'failed', 'PLAN_MODE', result.error); return; }
      if (result.ok) start.planned = true; else start.lastError = result.error;
      this.collaboration.save(job);
    });
  }
  // The whole line for the shell. `more`: as in launchCommand().
  commandFor(provider, start, account = null, more = []) {
    // Elsewhere the provider adapter adds the terminal guard, the reply language and
    // the earlier models; Windows has no adapter, so there this file brings them.
    // A settings file of the person's own is used instead, as the adapter does.
    // Nor does the adapter touch the settings of a wrapper (src/claudeWrappers.js),
    // which joins what it is given with its own.
    const wrapped = Boolean(account?.wrapper), inFile = (this.platform === 'win32' || wrapped) && provider === 'claude' && !more.includes('--settings'), earlier = inFile ? earlierModelSettings(account ? accountEnv(account) : process.env) : {};
    // The name says whether the earlier models are in it (hasEarlierModels).
    const name = [earlier.modelPicker ? 'claude' : 'claude-own-models', start.speed === 'fast' && 'fast', start.ultracode && 'ultracode'].filter(Boolean).join('-');
    const guard = this.platform === 'win32' ? windowsGuardSettings : () => guardSettings(guardHookCommand());
    const settings = inFile ? { ...JSON.parse(startSettings(start) || '{}'), ...earlier, ...guard() } : {};
    const settingsFile = Object.keys(settings).length ? path.join(this.collaboration.directory, `${name}.settings.json`) : '';
    if (settingsFile) fs.writeFileSync(settingsFile, JSON.stringify(settings));
    const command = launchCommand(provider, start, { platform: this.platform, settingsFile, more, word: provider === 'claude' ? claudeWord(account) : provider });
    return account ? accountCommand(account, command, this.platform) : command;
  }
  async launch(job, clock, live) {
    // Saved before the command is typed: a restart never types it again.
    clock.waited = 0; this.setState(job, 'launching');
    let sent = null, reason = '';
    const account = job.start.account ? await this.collaboration.claudeAccount(job.start.account) : null;
    if (job.start.account && !account) return this.end(job, 'failed', 'ACCOUNT_NOT_FOUND');
    // Its command may have gone meanwhile: `claude` alone would come up signed out.
    if (job.start.command && !account?.wrapper) return this.end(job, 'failed', 'ACCOUNT_LOGIN');
    try {
      sent = await this.collaboration.manager().command(live.id, this.commandFor(job.provider, job.start, account), { deliveryId: `chat-start:${job.id}` });
    } catch (error) { reason = String(error?.message || error); }
    if (!sent || sent.ok === false || sent.deliveryState === 'unknown') this.end(job, 'failed', 'LAUNCH_FAILED', reason);
  }
  withoutAi(job, clock, snapshot, frame) {
    clock.readyAt = 0;
    if (!snapshot.available) { clock.waited += clock.step; return this.expire(job, clock); }
    if (job.start.providerPid) {
      clock.missing += clock.step;
      return clock.missing >= EXIT_MS ? this.end(job, 'failed', 'AI_EXITED') : undefined;
    }
    if (frame && commandMissing(frame.text, job.start.command || job.provider)) return this.end(job, 'failed', 'PROVIDER_NOT_FOUND');
    clock.waited += clock.step;
    clock.shellBack = frame?.bracketedPaste === true ? clock.shellBack + clock.step : 0;
    return clock.shellBack >= SHELL_BACK_MS ? this.end(job, 'failed', 'LAUNCH_FAILED') : this.expire(job, clock);
  }
  async deliver(job, clock, group, live, child, redrawing) {
    const collaboration = this.collaboration;
    const result = await collaboration.chatSendNow({ id: job.id, groupId: group.id, targetId: live.id, message: job.request,
      targetCreationId: live.creationId, targetProviderPid: child.pid, targetProvider: child.provider, sendNow: redrawing, planning: plansFirst(job) }, job);
    if (result.ok) { this.clocks.delete(job.id); return; }
    if (result.deferred) { clock.waited += clock.step; this.expire(job, clock); return; }
    if (result.uncertain) { this.end(result.job, 'interrupted', 'DELIVERY_UNKNOWN', '', false); return; }
    // Refused before anything was written (new output came first): the start
    // goes on and the next ready screen is tried.
    job.start.lastError = result.job.error;
    collaboration.jobs.set(job.id, job);
    // Turned off in the terminal since. It is not turned on again over that.
    if (result.code === 'PLAN_MODE') { this.end(job, 'failed', 'PLAN_MODE'); return; }
    collaboration.save(job);
    clock.readyAt = 0; clock.waited += clock.step; this.expire(job, clock);
  }
}

module.exports = { ChatStarts, undecorated, boxReady, tail, startupBlock, commandMissing, launchCommand, codeModeState, ERRORS };
