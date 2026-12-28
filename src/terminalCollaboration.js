'use strict';

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { exactProcess } = require('./terminalReview');
const { completedTurn, completionStamp, inputReady, isNonTaskRequest, sameSlashCommand } = require('./terminalReviewTurns');
const { ProcessMonitor, scanProcesses } = require('./processMonitor');
const { TerminalReviewCompletion } = require('./terminalReviewCompletion');
const { inPlanMode } = require('./chatSettings');
const safeId = value => /^[a-zA-Z0-9:._-]{1,200}$/u.test(value || '');
// Chat targets: Claude and Codex are confirmed from their own logs,
// Gemini and Grok from their own input prompt and turn markers on screen.
const CHAT_PROVIDERS = ['claude', 'codex', 'gemini', 'grok'];
// A refresh slower than this is reported with its step times.
const SLOW_SYNC_MS = 2000;
// How long a new terminal may take to appear in its panel before its AI is not started.
// A busy app took ~55 s once; the phone page shows "Starting…" for 90 s.
const NEW_TERMINAL_ADOPT_MS = 90000;
// These CLIs take a message typed while they work at their next gap.
const MID_TURN_PROVIDERS = ['claude', 'codex'];
// A chat message goes in as one bracketed paste; the terminal takes 128K
// characters at a time. Longer than the transcript's 8000-character record is
// fine: sameRequest matches such a request by its start.
const CHAT_MAX_CHARS = 60000;
// A line that is only an image file's absolute path (a chat attachment).
const IMAGE_PATH_LINE = /^(?:\/|[A-Za-z]:\\)[^\n]*\.(?:png|jpe?g|gif|webp)$/imu;
// Claude shows this in its input box while a message typed mid-turn still waits
// for the turn's next gap; it is gone once the turn has taken the message in.
const CLAUDE_QUEUED_HINT = /Press up to edit queued messages/u;
function claudeHasQueued(frame, now) {
  if (!frame || now - frame.at > 10000) return false;
  return CLAUDE_QUEUED_HINT.test(String(frame.text || '').split('\n').slice(-30).join('\n'));
}
// Claude records a bracketed paste wrapped in <pasted_content id="…"> tags and
// the parser bounds request text at 8000 characters. Compare what was typed.
const typedText = value => String(value || '').replace(/<\/?pasted_content(?:\s+id="[^"]*")?\s*>/gu, '').replace(/\s+/gu, ' ').trim();
function sameRequest(recorded, sent) {
  const a = typedText(recorded), b = typedText(sent);
  // A skill sent as `/skill args` is logged as `/plugin:skill` in tags.
  return Boolean(a) && (a === b || String(recorded).length >= 8000 && a.length > 40 && b.startsWith(a.slice(0, -40))
    || sameSlashCommand(recorded, sent));
}

const FINISHED_JOB_STATES = new Set(['completed', 'failed', 'interrupted', 'stopped']);
// Finished jobs are kept for the panel display (last 80), review relay records
// and CLI `wait`; older ones are removed from memory and disk.
const RETAINED_FINISHED_JOBS = 200;
const FINISHED_JOB_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
// A job that just finished stays readable for a CLI `wait` (at most 60s) and
// the next panel sync, whatever the count or age limits say.
const FINISHED_JOB_GRACE_MS = 10 * 60 * 1000;
// Arrows a menu has not followed after this long were lost.
const MENU_LOST_MS = 1000;
const MAX_CHAT_PROMPT_RECEIPTS = 256;
const jobStamp = job => Math.max(Number(job.finishedAt) || 0, Number(job.sentAt) || 0, Number(job.createdAt) || 0);
// A delivered job ends on evidence only: its finished turn, a stop, a changed
// session, or an AI that shows no sign of work. Elapsed time alone never ends
// a turn that is still working; a long task keeps its job (and the queue
// behind it) until it finishes.
const STALLED_JOB_MS = 15 * 60 * 1000;
// An idle AI whose finished turn never matched this send releases the queue
// sooner than a stall. Both the session log and the screen must say idle.
const IDLE_UNMATCHED_JOB_MS = 3 * 60 * 1000;
// One process scan can miss the AI; only a lasting absence ends the job.
const MISSING_PROCESS_GRACE_MS = 30 * 1000;
const STALLED_JOB_ERROR = '15분 동안 상대 AI의 작업 신호를 확인하지 못했습니다. 상대 터미널을 확인하세요. 자동 재전송하지 않습니다.';
const IDLE_UNMATCHED_JOB_ERROR = '상대 AI가 입력을 기다리고 있지만 이 요청의 완료 기록을 찾지 못했습니다. 터미널에서 확인해 주세요. 자동 재전송하지 않습니다.';

// Local CLI requests are scoped to the explicit renderer workspace roster.
// No cwd guessing, global terminal discovery, shell input, or screen clicking.
class TerminalCollaboration {
  constructor({ manager, directory, createTerminal = options => manager().create(options), onTerminalClosed = () => {}, monitor = new ProcessMonitor({ scanTtlMs: 1500 }), completion = new TerminalReviewCompletion(), activity = null, backgroundSnapshot = () => null, now = Date.now, enableControl = true, viewers = null, onSlow = () => {}, onLog = () => {}, chatProviders = null, isProviderVisible = () => true, accounts = null, accountSwitches = null }) {
    Object.assign(this, { manager, directory, monitor, completion, now, viewers, onSlow, accounts });
    // The operation now holding the queue, so a stale roster can say what it waits on.
    this.running = null;
    this.createTerminal = createTerminal;
    this.onTerminalClosed = onTerminalClosed;
    this.activity = activity || new (require('./terminalActivity').TerminalActivity)({ completion, now, backgroundSnapshot, onLog });
    this.activityAt = new Map();
    this.providers = chatProviders || new (require('./chatProviders').ChatProviders)({ isVisible: isProviderVisible });
    this.starts = new (require('./chatStart').ChatStarts)(this, { providers: this.providers });
    this.settings = new (require('./chatSettings').ChatSettings)(this, { providers: this.providers });
    this.switches = new (require('./claudeAccountSwitch').AccountSwitches)(this, { store: accountSwitches || new (require('./accountSwitchStore').AccountSwitchStore)({ file: path.join(directory, 'account-switches.json') }) });
    this.control = enableControl ? new (require('./terminalPanelControl').TerminalPanelControl)(this) : null;
    this.groups = new Map(); this.frames = new Map(); this.jobs = new Map(); this.connected = new Map(); this.chatPromptReceipts = new Set(); this.continuedLogins = new Set(); this.settledJobs = new Map(); this.pinnedJobIds = new Set(); this.queue = Promise.resolve(); this.restoredConnections = []; this.accessSnapshots = new Map();
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.helper = path.join(directory, 'panel-agent.cjs');
    fs.copyFileSync(path.join(__dirname, '../bin/panel-agent.js'), this.helper);
    for (const name of fs.readdirSync(directory).filter(name => /^[a-zA-Z0-9_-]+\.access\.json$/u.test(name))) {
      try { const record = JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8')); if (safeId(record.id) && record.providerPid && record.token) this.restoredConnections.push(record); } catch { /* Invalid connections stay disconnected. */ }
    }
    // The terminal guard hook remembers which panel members it told its agent
    // about (bin/terminal-guard-hook.js). A record whose connection is gone is
    // only clutter.
    for (const name of fs.readdirSync(directory).filter(name => /^[a-zA-Z0-9_-]+\.seen\.json$/u.test(name))) {
      if (!fs.existsSync(path.join(directory, name.replace(/\.seen\.json$/u, '.access.json')))) fs.rmSync(path.join(directory, name), { force: true });
    }
    // What a Claude was started with (bin/panel-provider.js), left by one that did not end by itself.
    for (const name of fs.readdirSync(directory).filter(name => /^\d+\.launch\.json$/u.test(name))) {
      try { process.kill(Number.parseInt(name, 10), 0); } catch (error) { if (error.code === 'ESRCH') fs.rmSync(path.join(directory, name), { force: true }); }
    }
    // Restart never replays an uncertain delivery.
    for (const name of fs.readdirSync(directory).filter(name => /^[a-f0-9-]{36}\.job\.json$/u.test(name))) {
      try {
        const job = JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
        if (!safeId(job.id)) continue;
        if (FINISHED_JOB_STATES.has(job.state)) this.settledJobs.set(job.id, Math.min(this.now(), jobStamp(job)));
        else if (!this.starts.restore(job)) { Object.assign(job, { state: 'interrupted', error: '앱이 다시 시작되어 전달 상태를 재확인해야 합니다. 자동으로 재전송하지 않았습니다.' }); this.save(job); }
        this.jobs.set(job.id, job);
      } catch { /* Malformed local records are never executed. */ }
    }
    this.pruneJobs();
  }
  // Removes old finished jobs from memory and disk. The request file goes
  // first: poll() treats a request without an in-memory job as new, so a job
  // is forgotten only once its request can no longer be replayed.
  pruneJobs() {
    const now = this.now(), finished = [];
    for (const job of this.jobs.values()) {
      if (!FINISHED_JOB_STATES.has(job.state)) { this.settledJobs.delete(job.id); continue; }
      if (!this.settledJobs.has(job.id)) this.settledJobs.set(job.id, now);
      finished.push(job);
    }
    finished.sort((a, b) => jobStamp(b) - jobStamp(a));
    finished.forEach((job, index) => {
      if (this.pinnedJobIds.has(job.id) || now - this.settledJobs.get(job.id) < FINISHED_JOB_GRACE_MS) return;
      if (index < RETAINED_FINISHED_JOBS && now - jobStamp(job) < FINISHED_JOB_MAX_AGE_MS) return;
      try {
        fs.rmSync(this.file(job.id, 'request'), { force: true });
        fs.rmSync(this.file(job.id, 'job'), { force: true });
      } catch { return; /* Keep the record so its request is never replayed. */ }
      this.jobs.delete(job.id); this.settledJobs.delete(job.id);
    });
  }
  file(id, suffix) { if (!safeId(id)) throw new Error('잘못된 연결 ID입니다.'); return path.join(this.directory, `${suffix === 'access' ? Buffer.from(id).toString('base64url') : id}.${suffix}.json`); }
  write(file, value) { const tmp = `${file}.tmp`; fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 }); fs.renameSync(tmp, file); }
  save(job) { this.write(this.file(job.id, 'job'), job); }
  // One operation at a time: membership, sends and stops read the same state.
  serialize(action, name = 'operation') {
    const next = this.queue.then(async () => {
      const running = { name, startedAt: this.now() };
      this.running = running;
      try { return await action(); } finally { if (this.running === running) this.running = null; }
    });
    this.queue = next.catch(() => {});
    return next;
  }
  sync(payload) { return this.serialize(() => this.update(payload), 'sync'); }
  // Why the roster is stale: its age, and what holds the queue if anything.
  staleness() {
    const now = this.now(), age = this.updatedAt ? Math.round((now - this.updatedAt) / 1000) : null;
    const busy = this.running ? `; ${this.running.name} has run for ${Math.round((now - this.running.startedAt) / 1000)}s` : '';
    const slow = this.lastSlow && now - this.lastSlow.at < 10 * 60 * 1000 ? `; last slow refresh ${this.lastSlow.ms}ms: ${this.lastSlow.steps.join(', ')}` : '';
    const stall = this.rendererStall && now - this.rendererStall.at < 10 * 60 * 1000 ? `; window refresh was stuck at ${this.rendererStall.step} for ${Math.round(this.rendererStall.ms / 1000)}s` : '';
    return `${age === null ? 'never refreshed' : `last refresh ${age}s ago`}${busy}${slow}${stall}`;
  }
  async update({ groups = [], frames = [], chatJobs = [], stalled = null } = {}) {
    // The window's previous refresh never finished; keep where it stuck for the stale message.
    if (stalled && typeof stalled.step === 'string') this.rendererStall = { step: stalled.step.slice(0, 40), ms: Number(stalled.ms) || 0, at: this.now() };
    // Step times, reported when a refresh is slow enough for the roster to go stale.
    const startedAt = this.now(), steps = [];
    let stepAt = startedAt;
    const step = name => { const at = this.now(); steps.push(`${name} ${at - stepAt}ms`); stepAt = at; };
    // Polling membership uses the host's event-fed metadata cache. Repeated
    // remote get calls queue behind shell launches on the host connection.
    const manager = this.manager();
    const inventory = typeof manager.list === 'function' ? await manager.list() : null;
    const liveById = inventory ? new Map(inventory.map(item => [item.id, item])) : null;
    step('host list');
    this.groups = new Map();
    for (const group of groups.slice(0, 100)) {
      if (!safeId(group.id) || !path.isAbsolute(group.cwd || '')) continue;
      const members = [], surfaces = [];
      for (const member of (group.members || []).slice(0, 64)) {
        if (!safeId(member.id) || !/^[a-zA-Z0-9:._-]{1,240}$/u.test(member.creationId || '') || surfaces.some(item => item.id === member.id)) continue;
        const live = liveById ? liveById.get(member.id) : await manager.get(member.id, false);
        const stopped = live?.creationId === member.creationId && !live.pid && ['stopped', 'exited', 'failed'].includes(live.status);
        surfaces.push({ id: member.id, creationId: member.creationId, pid: stopped ? null : member.pid ?? null,
          title: String(member.title || live?.title || '').slice(0, 120), status: live?.status || 'removed' });
        if (live && live.creationId === member.creationId && live.pid === member.pid && live.status === 'running') members.push({ id: live.id, creationId: live.creationId, pid: live.pid, outputSequence: live.outputSequence, title: String(member.title || live.title).slice(0, 120) });
      }
      this.groups.set(group.id, { id: group.id, name: String(group.name || '').slice(0, 120), cwd: group.cwd, members, surfaces,
        project: String(group.project || '').slice(0, 120), projectId: String(group.projectId || '').slice(0, 120), panelName: String(group.panelName || '').slice(0, 120) });
    }
    const currentMembers = new Map([...this.groups.values()].flatMap(group => group.members).map(member => [member.id, member]));
    for (const [id, frame] of this.frames) {
      const member = currentMembers.get(id);
      if (!member || frame.creationId !== member.creationId || frame.pid !== member.pid) this.frames.delete(id);
    }
    for (const frame of frames.slice(0, 256)) {
      const member = currentMembers.get(frame.id);
      // Whitebox's own settings menu is open there (src/chatSettings.js): the
      // screen before it stands, so it is no question and no finished turn.
      if (member && this.settings.passing(frame)) {
        const stored = this.frames.get(frame.id);
        if (stored) stored.at = this.now();
        continue;
      }
      // An unchanged pane sends only its identity. When it still matches the
      // stored screen exactly, that screen is current again: refresh its time.
      if (member && frame.unchanged === true && typeof frame.text !== 'string') {
        const stored = this.frames.get(frame.id);
        if (stored && stored.creationId === member.creationId && frame.creationId === member.creationId
          && stored.pid === member.pid && stored.outputSequence === frame.outputSequence) stored.at = this.now();
        continue;
      }
      if (member && frame.creationId === member.creationId && typeof frame.text === 'string') this.frames.set(frame.id, {
        ...frame, pid: member.pid, text: frame.text.slice(-24000), readinessText: typeof frame.readinessText === 'string' ? frame.readinessText.slice(-24000) : undefined, at: this.now(),
      });
    }
    step('members');
    const snapshot = await scanProcesses(this.monitor);
    step('process scan');
    const activity = await this.activity.observe([...currentMembers.values()], this.frames, snapshot);
    step(`activity (${currentMembers.size} terminals)`);
    for (const record of this.restoredConnections.splice(0)) {
      const member = [...this.groups.values()].flatMap(group => group.members).find(item => item.id === record.id && item.creationId === record.creationId && item.pid === record.pid);
      const child = member && exactProcess({ ...member, status: 'running' }, snapshot);
      if (child?.pid === record.providerPid) this.connected.set(record.id, record);
    }
    for (const group of this.groups.values()) for (const member of group.members) {
      const child = exactProcess({ ...member, status: 'running' }, snapshot), frame = this.frames.get(member.id);
      member.provider = child?.provider || '';
      member.providerPid = child?.pid || null;
      member.ready = Boolean(child && frame && frame.creationId === member.creationId && frame.outputSequence === member.outputSequence
        && this.now() - frame.at <= 10000 && !frame.inputDraft && inputReady(frame.readinessText ?? frame.text, child.provider));
      member.activity = activity.get(member.id);
      // When it was observed (kept apart from the stored roster): the phone does
      // not take an old observation as now.
      this.activityAt.set(member.id, this.now());
      if (child?.provider === 'claude' && member.outputSequence === frame?.outputSequence) await this.continueLogin(member, child, frame);
      if (['claude', 'codex'].includes(child?.provider) && frame && member.outputSequence === frame.outputSequence) await this.continueStart(group, member, child, frame);
    }
    for (const [id, connection] of this.connected) {
      const group = [...this.groups.values()].find(group => group.members.some(member => member.id === id));
      const member = group?.members.find(item => item.id === id && item.creationId === connection.creationId);
      if (!member || member.pid !== connection.pid || member.providerPid !== connection.providerPid) { this.connected.delete(id); this.accessSnapshots.delete(id); await fs.promises.rm(this.file(id, 'access'), { force: true }); continue; }
      if (connection.groupId !== group.id) { connection.groupId = group.id; connection.token = randomUUID(); }
      await this.writeAccess(id, connection, group);
    }
    // Membership is an app-owned binding, never an AI instruction or hook.
    for (const group of this.groups.values()) for (const member of group.members) {
      if (!this.connected.has(member.id)) await this.connectNow(group.id, member.id);
    }
    step('access files');
    this.updatedAt = this.now();
    await this.control?.start();
    await this.poll();
    await this.starts.advance();
    await this.switches.advance();
    step(`jobs (${this.jobs.size})`);
    if (this.now() - startedAt > SLOW_SYNC_MS) {
      this.lastSlow = { at: this.now(), ms: this.now() - startedAt, steps };
      try { this.onSlow(this.lastSlow); } catch { /* reporting must not break the refresh */ }
    }
    // The chat pane still waits for these replies; keep their jobs.
    this.pinnedJobIds = new Set((Array.isArray(chatJobs) ? chatJobs : []).slice(0, 100).map(request => request?.id).filter(id => typeof id === 'string'));
    this.pruneJobs();
    const visible = new Set([...this.groups.values()].flatMap(group => group.members.map(member => member.id)));
    // A terminal the phone asked for has no source terminal; its panel adopts it.
    const jobs = new Map([...this.jobs.values()].filter(job => visible.has(job.sourceId) || visible.has(job.targetId)
      || job.origin === 'phone' && this.groups.has(job.groupId)
      // A new chat's terminal is not in a panel yet, or its window was reloaded first.
      || job.operation === 'chat-start').slice(-80).map(job => [job.id, job]));
    // The display window must not hide a delivery needed to archive a reply.
    // Look up only exact, app-owned submissions; missing records never authorize replay.
    for (const request of (Array.isArray(chatJobs) ? chatJobs : []).slice(0, 100)) {
      const member = currentMembers.get(request?.targetId);
      if (!/^[a-f0-9-]{36}$/u.test(request?.id || '') || !member || member.creationId !== request.targetCreationId) continue;
      if (!snapshot.available) continue;
      const job = this.jobs.get(request.id);
      if (job?.operation === 'chat-start') { jobs.set(request.id, job); continue; }
      const matches = job?.operation === 'chat' && job.targetId === member.id
        && job.expectedCreationId === request.targetCreationId && job.expectedProviderPid === request.targetProviderPid
        && job.expectedProvider === request.targetProvider;
      // One scan that misses the AI is not a changed session: poll() ends a job whose
      // AI stays missing past its grace. Only a different AI process ends it here.
      if (!member.providerPid) { if (matches) jobs.set(request.id, job); continue; }
      const sameProcess = member.providerPid === request.targetProviderPid && member.provider === request.targetProvider;
      jobs.set(request.id, matches && sameProcess ? job : { id: request.id, operation: 'chat', state: 'interrupted',
        error: sameProcess ? '전송 기록을 확인하지 못했습니다. 터미널에서 확인해 주세요. 자동으로 재전송하지 않았습니다.'
          : 'AI 세션이 종료되거나 바뀌었습니다. 자동 전송하지 않았습니다.' });
    }
    return { jobs: [...jobs.values()], connected: [...this.connected.keys()], panels: [...this.groups.values()].map(group => ({ id: group.id, name: group.name, members: group.members.map(member => { const accountSwitch = this.switches.look(member.id, member.creationId); return { ...member, ...(accountSwitch ? { accountSwitch } : {}), connected: this.connected.has(member.id), connectionError: '' }; }) })) };
  }
  async writeAccessFile(file, value) {
    const tmp = file + '.tmp';
    await fs.promises.writeFile(tmp, JSON.stringify(value), { mode: 0o600 });
    await fs.promises.rename(tmp, file);
    return fs.promises.stat(file);
  }
  async writeAccess(id, connection, group) {
    const value = { ...connection, id, helper: this.helper, scope: 'whitebox-panel', groupName: group.name, members: group.members };
    const signature = JSON.stringify(value), previous = this.accessSnapshots.get(id), now = this.now();
    const age = now - (previous?.at ?? 0);
    // Keep the CLI's 30s freshness check alive without rewriting an unchanged
    // roster every second. Changes to membership/token/readiness publish now.
    const file = this.file(id, 'access');
    if (previous?.signature === signature && age >= 0 && age < 5000) {
      // Another app instance or profile recovery may replace the access file.
      // An unchanged local signature must not leave its foreign token in place.
      const stat = await fs.promises.stat(file).catch(() => null);
      if (stat && stat.ino === previous.ino && stat.mtimeMs === previous.mtimeMs && stat.size === previous.size) return;
    }
    const stat = await this.writeAccessFile(file, { ...value, updatedAt: now });
    this.accessSnapshots.set(id, { signature, at: now, ino: stat.ino, mtimeMs: stat.mtimeMs, size: stat.size });
  }
  member(groupId, id) {
    const group = this.groups.get(groupId), member = group?.members.find(item => item.id === id);
    if (!member) throw new Error('같은 패널의 실행 중인 터미널만 연결할 수 있습니다.');
    return { group, member };
  }
  // An explicit "send anyway" accepts a frame whose output sequence moved on:
  // a working AI repaints its spinner continuously, so sequence equality
  // would never hold. Identity and freshness are still required.
  async target(groupId, id, immediate = false) {
    const { member } = this.member(groupId, id);
    if (this.settings.holds(id)) throw Object.assign(new Error('이 대화의 설정을 바꾸는 중입니다. 잠시 후 다시 시도해 주세요.'), { code: 'TERMINAL_FRAME_STALE' });
    const live = await this.manager().get(id, false);
    if (!live || live.creationId !== member.creationId || live.pid !== member.pid || live.status !== 'running') throw new Error('터미널 실행 세션이 바뀌었습니다.');
    const child = exactProcess(live, await scanProcesses(this.monitor));
    if (!child) throw Object.assign(new Error('이 터미널에서 AI(Claude, Codex, Gemini, Grok)를 먼저 실행해 주세요.'), { code: 'AI_PROCESS_MISSING' });
    const frame = this.frames.get(id);
    if (!frame || frame.creationId !== member.creationId || this.now() - frame.at > 10000 || !immediate && frame.outputSequence !== live.outputSequence) throw Object.assign(new Error('터미널의 최신 입력 상태를 확인한 후 다시 시도해 주세요.'), { code: 'TERMINAL_FRAME_STALE' });
    return { member, live, child, frame };
  }
  async send(groupId, id, message, deliveryId, expected = null, submit = true, immediate = false, redrawing = false) {
    if (this.switches.holds(id)) throw new Error('이 대화의 Claude 계정을 바꾸는 중입니다. 잠시 후 다시 시도해 주세요.');
    const target = await this.target(groupId, id, immediate);
    if (expected?.targetCreationId && (expected.targetCreationId !== target.live.creationId || expected.targetProviderPid !== target.child.pid || expected.targetProvider !== target.child.provider)) throw new Error('목록 조회 이후 상대 AI 세션이 바뀌었습니다. list를 다시 조회해 주세요.');
    if (target.frame.inputDraft || immediate && require('../renderer/terminal-prompt').detectChatPrompt(target.frame.text)
      || !immediate && !inputReady(target.frame.readinessText ?? target.frame.text, target.child.provider)) throw new Error('상대가 작업 중이거나 입력 중인 글이 있습니다. 입력창이 비어 있고 답변이 끝났을 때 다시 요청해 주세요.');
    const native = await this.completion.observe(target.child);
    if (!immediate && native.available && native.state === 'working') throw new Error('상대 AI가 아직 작업 중입니다.');
    const live = await this.manager().get(id, false);
    if (!live || live.creationId !== target.member.creationId || live.pid !== target.member.pid
      || exactProcess(live, await scanProcesses(this.monitor))?.pid !== target.child.pid) throw new Error('터미널 실행 세션이 바뀌었습니다.');
    if (!this.manager().rawWriteDeliverySupported?.()) throw new Error('현재 터미널 호스트는 안전한 협업 전달을 지원하지 않습니다.');
    // One guarded write prevents an intervening draft between paste and Enter.
    // A pasted image path is turned into an attached image ("[Image #1]") while
    // the AI reads the file, and an Enter arriving meanwhile is dropped: the
    // message then sat in the input box. Enter follows once the image is in.
    const image = submit && IMAGE_PATH_LINE.test(message);
    const text = `\x1b[200~${message}\x1b[201~${submit && !image ? '\r' : ''}`;
    const planning = expected?.planning === true;
    if (redrawing) await this.writeToEmptyBox(target, text, deliveryId, planning);
    else await this.manager().write(id, text, { deliveryId, ...(immediate ? {} : { expectedOutputSequence: target.frame.outputSequence }) });
    if (image) {
      await new Promise(resolve => setTimeout(resolve, this.imageSettleMs ?? 1500));
      // Without this Enter the message is still in the input box: not "never sent".
      try {
        if (planning) await this.stillPlanning(target);
        await this.manager().write(id, '\r', { deliveryId: `${deliveryId}:enter` });
      } catch (error) { throw Object.assign(error, { pasted: true }); }
    }
    return { baseline: native.requestId || '', stamp: completionStamp(target.frame.text, target.child.provider), provider: target.child.provider, providerPid: target.child.pid, creationId: target.member.creationId, pid: target.member.pid };
  }
  mustPlan(view) {
    if (!inPlanMode(view)) throw Object.assign(new Error('Codex가 계획 모드가 아니어서 메시지를 넣지 않았습니다.'), { code: 'PLAN_MODE' });
  }
  async stillPlanning({ member, live, child }) {
    this.mustPlan(await this.settings.look({ id: member.id, provider: child.provider, creationId: member.creationId, pid: live.pid, view: null }));
  }
  // The first message of a chat whose screen never stops redrawing (Codex's snow): the
  // panel's frame is always a little old, so the terminal itself is read here, and the
  // write is refused by the terminal when anything came after that. A question, a menu
  // or text in the box stops it; nothing was written then.
  // `planning`: Codex must be in its Plan mode on that same screen.
  async writeToEmptyBox({ member, live, child }, text, deliveryId, planning = false) {
    const run = { id: member.id, provider: child.provider, creationId: member.creationId, pid: live.pid, view: null };
    const until = performance.now() + (this.emptyBoxMs ?? 3000);
    for (let count = 0; ; count += 1) {
      const view = await this.settings.look(run);
      if (!view.idle || view.question || view.menu || view.box.draft) throw new Error('AI의 입력창이 비어 있지 않아 메시지를 넣지 않았습니다.');
      if (planning) this.mustPlan(view);
      try { return await this.manager().write(run.id, text, { deliveryId: `${deliveryId}:${count}`, expectedOutputSequence: view.sequence }); }
      catch (error) { if (error.code !== 'TERMINAL_PROMPT_STALE' || performance.now() > until) throw error; }
    }
  }
  chatSend(payload) { return this.serialize(() => this.chatSendNow(payload), 'chatSend'); }
  // `starting`: the new chat this message opens (src/chatStart.js). Its job is
  // replaced by the chat job of the same id when the delivery begins.
  async chatSendNow(payload, starting = null) {
    const { id, groupId, targetId, message, targetCreationId, targetProviderPid, targetProvider } = payload || {};
    if (!/^[a-f0-9-]{36}$/u.test(id || '') || !safeId(groupId) || !safeId(targetId)
      || typeof message !== 'string' || !message.trim() || message.length > CHAT_MAX_CHARS || /[\x00-\x08\x0b-\x1f\x7f]/u.test(message)
      || typeof targetCreationId !== 'string' || !Number.isSafeInteger(targetProviderPid) || targetProviderPid <= 0
      || !CHAT_PROVIDERS.includes(targetProvider)) throw new Error('올바른 채팅 요청과 실행 세션이 필요합니다.');
    const existing = this.jobs.get(id);
    if (existing && existing !== starting) {
      if (existing.operation !== 'chat' || existing.targetId !== targetId || existing.groupId !== groupId
        || existing.request !== message || existing.expectedCreationId !== targetCreationId
        || existing.expectedProviderPid !== targetProviderPid || existing.expectedProvider !== targetProvider) throw new Error('채팅 전송 식별자가 다른 요청에 사용되었습니다.');
      return { ok: ['running', 'completed'].includes(existing.state), job: existing };
    }
    // Kept in the chat until the other account's Claude is ready.
    if (this.switches.holds(targetId)) return { deferred: true, reason: 'account' };
    const interrupt = payload.interrupt === true;
    let target;
    // A working provider redraws constantly, so the frame is checked against
    // the live output only for an idle send (below).
    try { target = await this.target(groupId, targetId, true); }
    // A deferred send stays queued in the chat; `reason` tells the user what it waits for.
    // A missed process scan is as transient as a lagging frame.
    catch (error) { if (['TERMINAL_FRAME_STALE', 'AI_PROCESS_MISSING'].includes(error.code)) return { deferred: true, reason: 'screen' }; throw error; }
    if (target.live.creationId !== targetCreationId || target.child.pid !== targetProviderPid || target.child.provider !== targetProvider) throw new Error('채팅을 작성한 AI 세션이 바뀌었습니다.');
    if (target.frame.inputDraft) return { deferred: true, reason: 'draft' };
    if (require('../renderer/terminal-prompt').detectChatPrompt(target.frame.text)) return { deferred: true, reason: 'prompt' };
    const native = await this.completion.observe(target.child);
    const running = [...this.jobs.values()].filter(job => job.targetId === targetId && job.operation === 'chat' && ['sending', 'running'].includes(job.state));
    // While Claude or Codex works, a message typed into it is taken in at the
    // next gap (between tool calls), as when the person types in the terminal.
    // A starting chat's input box was already seen empty and idle.
    const busy = !starting && (running.length > 0 || !inputReady(target.frame.readinessText ?? target.frame.text, target.child.provider)
      || native.available && native.state === 'working');
    // Gemini and Grok drop text typed mid-turn; they still wait for the answer.
    if (busy && !interrupt && payload.sendNow !== true && !MID_TURN_PROVIDERS.includes(target.child.provider)) {
      return { deferred: true, reason: running.length ? 'previous' : 'working' };
    }
    const immediate = busy || interrupt || payload.sendNow === true;
    if (!immediate && target.frame.outputSequence !== target.live.outputSequence) return { deferred: true, reason: 'screen' };
    // Persist before the first write. A lost acknowledgement is never replayed.
    const job = { id, operation: 'chat', sourceId: targetId, targetId, groupId, request: message,
      expectedCreationId: targetCreationId, expectedProviderPid: targetProviderPid, expectedProvider: targetProvider,
      immediate, midTurn: busy && !interrupt, interrupted: busy && interrupt, state: 'sending', createdAt: this.now(), sentAt: this.now(),
      ...(starting ? { provider: starting.provider, start: starting.start } : {}) };
    this.jobs.set(id, job); this.save(job);
    // "Stop and send": one Escape ends the current turn, then the message goes in.
    if (busy && interrupt) {
      await this.manager().respond(targetId, 'Escape', { deliveryId: `chat-stop:${randomUUID()}` });
      for (const item of running) { Object.assign(item, { state: 'stopped', error: '', finishedAt: this.now() }); this.save(item); }
      await new Promise(resolve => setTimeout(resolve, this.interruptSettleMs ?? 800));
    }
    let uncertain = false, code = '';
    try { Object.assign(job, await this.send(groupId, targetId, message, `chat:${id}`, payload, true, immediate, Boolean(starting) && immediate), { state: 'running' }); }
    catch (error) {
      uncertain = error.deliveryState === 'unknown' || error.pasted === true; code = error.code || '';
      Object.assign(job, { state: error.deliveryState === 'unknown' ? 'interrupted' : 'failed', error: String(error.message || error) });
    }
    this.save(job);
    return { ok: job.state === 'running', job, ...(starting ? { uncertain, code } : {}) };
  }
  // A new chat (src/chatStart.js). Making its terminal does not hold the queue:
  // the panels go on refreshing meanwhile.
  chatStart(payload) { return this.starts.start(payload); }
  chatStartCancel(payload) { return this.serialize(async () => this.starts.cancel(payload?.id), 'chatStartCancel'); }
  // One of this computer's Claude accounts by its id (src/claudeAccounts.js), or null.
  async claudeAccount(id) { return id && this.accounts ? this.accounts.get(id) : null; }
  // `account`: the one the answer is for; '' when that one is not here.
  async chatProviders(payload) {
    const account = await this.claudeAccount(payload?.account);
    return { providers: await this.providers.list({ refresh: payload?.refresh === true, account }), account: account?.id || '' };
  }
  // The running chat's effort, speed and Ultracode (src/chatSettings.js).
  chatSettings(payload) { return this.settings.read(payload); }
  chatSetting(payload) { return this.settings.set(payload); }
  // Another Claude account for a running chat (src/claudeAccountSwitch.js).
  accountPlan(payload) { return this.switches.plan(payload); }
  accountSwitch(payload) { return this.switches.start(payload); }
  accountBack(payload) { return this.switches.back(payload); }
  accountReopen(payload) { return this.switches.reopen(payload); }
  chatRespond(payload) {
    return this.serialize(async () => {
      const { groupId, targetId, targetCreationId, targetProviderPid, targetProvider, fingerprint, choiceId } = payload || {};
      // A dialog can keep redrawing (Claude's permission prompt does), so the frame must be
      // fresh, not unchanged; the same question on it is the guard.
      const target = await this.target(groupId, targetId, true);
      if (target.live.creationId !== targetCreationId || target.child.pid !== targetProviderPid || target.child.provider !== targetProvider) throw new Error('승인을 요청한 AI 세션이 바뀌었습니다.');
      const prompt = require('../renderer/terminal-prompt').detectChatPrompt(target.frame.text);
      const choice = prompt?.fingerprint === fingerprint && prompt.choices?.find(item => item.id === choiceId);
      if (!choice) throw new Error('승인 요청이 바뀌었거나 처리되었습니다.');
      // The same dialog can come again (/login twice): for a drawn dialog the
      // answer is unique to this drawing of it, so only a repeat before it
      // changes is refused.
      const drawn = prompt.kind === 'codex-edit-approval' ? '' : String(target.frame.outputSequence);
      const receipt = JSON.stringify([targetId, targetCreationId, targetProviderPid, fingerprint, drawn]);
      if (this.chatPromptReceipts.has(receipt)) throw new Error('이미 응답한 승인 요청입니다. 터미널을 확인해 주세요.');
      this.chatPromptReceipts.add(receipt);
      if (this.chatPromptReceipts.size > MAX_CHAT_PROMPT_RECEIPTS) this.chatPromptReceipts.delete(this.chatPromptReceipts.values().next().value);
      const deliveryId = `chat-approval:${require('crypto').createHash('sha256').update(JSON.stringify([targetId, targetCreationId, targetProviderPid, fingerprint, choiceId, drawn])).digest('hex')}`;
      if (prompt.kind === 'menu') {
        // Arrows first; Enter only once a fresh frame shows the mark on that row.
        if (choice.steps) await this.manager().write(targetId, (choice.steps > 0 ? '\x1b[B' : '\x1b[A').repeat(Math.abs(choice.steps)), { deliveryId, expectedOutputSequence: target.live.outputSequence });
        this.choosing = this.confirmMenu(targetId, fingerprint, choiceId, deliveryId, choice.steps ? this.now() : 0).catch(() => false);
        return { ok: true };
      }
      await this.manager().respond(targetId, choice.key, { deliveryId, expectedOutputSequence: target.live.outputSequence });
      return { ok: true, requiresText: choice.requiresText === true };
    }, 'chatRespond');
  }
  // Claude's "Login successful. Press Enter to continue" waits on an Enter that
  // says nothing: a chat message was held behind it and never went in. It is
  // given once per drawing of that screen, only while the screen is current.
  async continueLogin(member, child, frame) {
    if (require('../renderer/terminal-prompt').detectChatPrompt(frame.text)?.kind !== 'continue') return;
    const receipt = JSON.stringify([member.id, member.creationId, child.pid, frame.outputSequence]);
    if (this.continuedLogins.has(receipt)) return;
    this.continuedLogins.add(receipt);
    if (this.continuedLogins.size > MAX_CHAT_PROMPT_RECEIPTS) this.continuedLogins.delete(this.continuedLogins.values().next().value);
    await this.manager().respond(member.id, 'Enter', { deliveryId: `chat-continue:${randomUUID()}`, expectedOutputSequence: frame.outputSequence }).catch(() => {});
  }
  // A Claude or Codex just started in the panel's own folder asks to trust it
  // first (src/startupTrust.js): answered "trust" once per AI process, only
  // when that process works in the panel's folder.
  async continueStart(group, member, child, frame) {
    const { startupTrust, processCwd, samePath, START_TRUST_MS } = require('./startupTrust');
    const plan = startupTrust(frame.text, child.provider);
    if (!plan || !group?.cwd) return;
    const started = Date.parse(child.startedAt);
    if (!(Number.isFinite(started) && this.now() - started >= 0 && this.now() - started < START_TRUST_MS)) return;
    const receipt = JSON.stringify(['trust', member.id, member.creationId, child.pid]);
    if (this.continuedLogins.has(receipt)) return;
    const cwd = await (this.processCwd || processCwd)(child.pid);
    if (!samePath(cwd, group.cwd)) return;
    this.continuedLogins.add(receipt);
    if (this.continuedLogins.size > MAX_CHAT_PROMPT_RECEIPTS) this.continuedLogins.delete(this.continuedLogins.values().next().value);
    const deliveryId = `start-trust:${randomUUID()}`;
    if (plan.kind === 'enter') {
      await this.manager().respond(member.id, 'Enter', { deliveryId, expectedOutputSequence: frame.outputSequence }).catch(() => {});
      return;
    }
    const move = (steps, { outputSequence }, id) => this.manager().write(member.id, (steps > 0 ? '\x1b[B' : '\x1b[A').repeat(Math.abs(steps)), { deliveryId: id, expectedOutputSequence: outputSequence }).then(() => true, () => false);
    if (plan.steps && !await move(plan.steps, frame, deliveryId)) return;
    // A question that has just come up can lose the arrows: they go in again while
    // the same screen still stands with its mark elsewhere.
    let tries = 0;
    const again = async now => {
      const next = startupTrust(now.text, child.provider);
      if (++tries <= 3 && next?.fingerprint === plan.fingerprint && next.steps) await move(next.steps, now, `${deliveryId}:${tries}`);
    };
    // Enter once a later frame shows the mark on that row; not awaited (frames come through sync()).
    this.confirmMenu(member.id, plan.fingerprint, plan.choiceId, deliveryId, plan.steps ? this.now() : 0, again).catch(() => false);
  }
  // Outside the queue: the frames it waits for arrive through sync().
  async confirmMenu(targetId, fingerprint, choiceId, deliveryId, since, again = null) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const frame = this.frames.get(targetId);
      if (frame && frame.at > since) {
        const prompt = require('../renderer/terminal-prompt').detectChatPrompt(frame.text);
        if (prompt?.kind !== 'menu' || prompt.fingerprint !== fingerprint) return false;
        if (prompt.choices.find(item => item.id === choiceId)?.current) {
          const live = await this.manager().get(targetId, false);
          // Its frame is from before a settings change that runs now: an Enter would land in that menu.
          if (this.settings.holds(targetId)) return false;
          await this.manager().respond(targetId, 'Enter', { deliveryId: `${deliveryId}:enter`, expectedOutputSequence: live?.outputSequence ?? frame.outputSequence });
          return true;
        }
        if (again && frame.at - since >= MENU_LOST_MS) { await again(frame); since = frame.at; }
      }
      await new Promise(resolve => setTimeout(resolve, this.menuPollMs ?? 300));
    }
    return false;
  }
  // The sign-in code typed in the chat. It goes to the terminal only: no job,
  // file or message keeps it, and no error repeats it.
  chatCode(payload) {
    return this.serialize(async () => {
      const { groupId, targetId, targetCreationId, targetProviderPid, targetProvider, code } = payload || {};
      if (typeof code !== 'string' || !/^[\x21-\x7e]{4,2000}$/u.test(code)) throw new Error('코드를 다시 확인해 주세요.');
      const target = await this.target(groupId, targetId);
      if (target.live.creationId !== targetCreationId || target.child.pid !== targetProviderPid || target.child.provider !== targetProvider) throw new Error('로그인하려는 AI 세션이 바뀌었습니다.');
      if (require('../renderer/terminal-prompt').detectChatPrompt(target.frame.text)?.kind !== 'code') throw new Error('지금은 로그인 코드를 받는 화면이 아니에요.');
      const deliveryId = `chat-code:${randomUUID()}`;
      await this.manager().write(targetId, `\x1b[200~${code}\x1b[201~`, { deliveryId, expectedOutputSequence: target.live.outputSequence });
      await new Promise(resolve => setTimeout(resolve, this.codeSettleMs ?? 400));
      await this.manager().write(targetId, '\r', { deliveryId: `${deliveryId}:enter` });
      return { ok: true };
    }, 'chatCode');
  }
  // The user's explicit stop for the request they sent from a chat pane. A
  // working provider redraws constantly, so this sends one Escape guarded by
  // the exact terminal/provider identity rather than a frozen output frame.
  chatStop(payload) {
    // 멈추고 보내기 for a message Claude should still hold: the screen main has
    // may be from just before Claude showed it waiting, the moment the button
    // appeared from a newer one. A missing hint is only believed after a short
    // look at the screens that follow, outside the queue those screens come in by.
    const asksKeep = typeof payload?.keepJobId === 'string' && payload?.targetProvider === 'claude' && safeId(payload?.targetId);
    const settled = asksKeep && !claudeHasQueued(this.frames.get(payload.targetId), this.now()) ? this.awaitClaudeQueued(payload.targetId) : null;
    return Promise.resolve(settled).then(() => this.serialize(async () => {
      const { groupId, targetId, targetCreationId, targetProviderPid, targetProvider } = payload || {};
      if (!safeId(groupId) || !safeId(targetId) || typeof targetCreationId !== 'string'
        || !Number.isSafeInteger(targetProviderPid) || targetProviderPid <= 0 || !CHAT_PROVIDERS.includes(targetProvider)) throw new Error('올바른 실행 세션이 필요합니다.');
      const { member } = this.member(groupId, targetId);
      const live = await this.manager().get(targetId, false);
      const child = live && exactProcess(live, await scanProcesses(this.monitor));
      if (!live || live.status !== 'running' || live.creationId !== member.creationId || live.pid !== member.pid
        || live.creationId !== targetCreationId || child?.pid !== targetProviderPid || child.provider !== targetProvider) throw new Error('멈추려는 AI 세션이 바뀌었습니다.');
      if (this.settings.holds(targetId)) throw new Error('멈출 작업이 없습니다.');
      const running = [...this.jobs.values()].filter(job => job.targetId === targetId && job.operation === 'chat' && ['sending', 'running'].includes(job.state));
      const native = await this.completion.observe(child);
      if (!running.length && !(native.available && native.state === 'working') && member.activity?.state !== 'working') throw new Error('멈출 작업이 없습니다.');
      // "멈추고 보내기" on a message sent mid-turn: the turn stops and that message
      // stays. Claude takes a queued message right after Escape; Codex (and Claude
      // when its turn had just ended) puts it back in its input box, where one
      // Enter sends it. Once Claude has taken
      // the message into its turn ("Press up to edit queued messages" is gone),
      // that turn is the one answering it: Escape would stop it, so none is sent.
      const keep = typeof payload.keepJobId === 'string' ? running.find(job => job.id === payload.keepJobId && job.midTurn) : null;
      if (typeof payload.keepJobId === 'string' && targetProvider === 'claude' && !claudeHasQueued(this.frames.get(targetId), this.now())) return { ok: false, taken: true, stopped: [] };
      // Grok Build ignores Escape mid-turn; its own cancel is Ctrl+C on an empty prompt.
      if (targetProvider === 'grok') await this.manager().write(targetId, '\x03', { deliveryId: `chat-stop:${randomUUID()}` });
      else await this.manager().respond(targetId, 'Escape', { deliveryId: `chat-stop:${randomUUID()}` });
      const stopped = running.filter(job => job !== keep);
      for (const job of stopped) { Object.assign(job, { state: 'stopped', error: '', finishedAt: this.now() }); this.save(job); }
      // Outside the queue: the frames it waits for arrive through sync().
      // Claude also puts it back in the box when the turn had just ended as Escape came.
      if (keep && ['codex', 'claude'].includes(targetProvider)) this.resubmitting = this.resubmitQueued(targetId, keep).catch(() => false);
      return { ok: true, stopped: stopped.map(job => job.id), kept: keep ? keep.id : '' };
    }, 'chatStop'));
  }
  async awaitClaudeQueued(targetId) {
    const until = Date.now() + (this.queuedWaitMs ?? 2500);
    while (Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, this.queuedPollMs ?? 100));
      if (claudeHasQueued(this.frames.get(targetId), this.now())) return true;
    }
    return false;
  }
  // A message sent mid-turn and taken back out of the AI's queue in the chat
  // (renderer/terminal-chat.js cancelSent): its job ends without an answer.
  chatCancel(payload) {
    return this.serialize(async () => {
      const { groupId, targetId, jobId, targetCreationId, targetProviderPid, targetProvider } = payload || {};
      if (!safeId(groupId) || !safeId(targetId) || !/^[a-f0-9-]{36}$/u.test(jobId || '') || typeof targetCreationId !== 'string'
        || !Number.isSafeInteger(targetProviderPid) || !CHAT_PROVIDERS.includes(targetProvider)) throw new Error('올바른 취소 요청이 필요합니다.');
      const job = this.jobs.get(jobId);
      if (!job || job.operation !== 'chat' || job.targetId !== targetId || job.expectedCreationId !== targetCreationId
        || job.expectedProviderPid !== targetProviderPid || job.expectedProvider !== targetProvider) throw new Error('취소할 메시지를 찾지 못했습니다.');
      if (job.state !== 'running' || !job.midTurn) return { ok: false, job };
      Object.assign(job, { state: 'stopped', cancelled: true, error: '', finishedAt: this.now() });
      this.save(job);
      return { ok: true, job };
    }, 'chatCancel');
  }
  // Enter only when a fresh frame shows the kept message back in an otherwise
  // idle input box; anything else is left for the person to see.
  async resubmitQueued(targetId, job) {
    const since = this.now(), start = String(job.request || '').replace(/\s+/gu, ' ').trim().slice(0, 24);
    for (let attempt = 0; attempt < 20 && start; attempt++) {
      await new Promise(resolve => setTimeout(resolve, this.resubmitPollMs ?? 300));
      const frame = this.frames.get(targetId);
      if (!frame || frame.at < since + 300) continue;
      const lines = String(frame.readinessText ?? frame.text ?? '').split('\n');
      let prompt = -1;
      for (let row = 0; row < lines.length; row++) if (/^\s*[›❯»]/u.test(lines[row])) prompt = row;
      // The box runs to Claude's closing rule or Codex's next blank row.
      const end = lines.findIndex((line, row) => row > prompt && (!line.trim() || /^\s*[─━]{8,}\s*$/u.test(line)));
      const box = prompt >= 0 ? lines.slice(prompt, end > prompt ? end : prompt + 12).join(' ').replace(/^\s*[›❯»]\s?/u, '').replace(/\s+/gu, ' ') : '';
      if (!box.includes(start)) continue;
      if (this.settings.holds(targetId)) return false; // As in confirmMenu.
      await this.manager().write(targetId, '\r', { deliveryId: `chat-resubmit:${job.id}` });
      return true;
    }
    return false;
  }
  // A new Claude or Codex terminal in a panel, asked for from the phone page
  // (same Tailscale user). Same path as `whitebox new-terminal`: the panel
  // adopts the shell first, then the provider is started once; a lost launch
  // acknowledgement is never replayed.
  remoteCreate({ groupId, provider } = {}) {
    return this.serialize(async () => {
      if (!['claude', 'codex'].includes(provider) || !safeId(groupId)) throw new Error('Choose Claude or Codex and a panel.');
      if (!this.updatedAt || this.now() - this.updatedAt > 30000) throw new Error('Whitebox screen is not ready. Check that the app is open.');
      const group = this.groups.get(groupId);
      if (!group) throw new Error('That panel is gone; open the list again.');
      const pending = [...this.jobs.values()].filter(job => job.groupId === groupId && job.operation === 'new' && ['queued', 'starting', 'sending'].includes(job.state)).length;
      if (pending >= 2) throw new Error('A new terminal is still starting in this panel. Wait for it first.');
      if (group.members.length + pending >= 64) throw new Error('This panel supports at most 64 terminals.');
      const id = randomUUID();
      const job = { id, operation: 'new', origin: 'phone', sourceId: '', targetId: '', groupId, provider, request: '', state: 'queued', createdAt: this.now() };
      this.jobs.set(id, job); this.save(job);
      try {
        const terminal = await this.createTerminal({ type: process.platform === 'win32' ? 'powershell' : 'shell', cwd: group.cwd, creationId: `workspace:collaboration:${id}`, cols: 100, rows: 30 });
        if (!terminal?.id || terminal.creationUnavailable || terminal.status !== 'running') throw new Error('새 터미널의 실행 상태를 확인하지 못했습니다.');
        Object.assign(job, { terminal, targetId: terminal.id, state: 'starting' });
      } catch (error) { Object.assign(job, { state: 'failed', error: String(error.message || error) }); }
      this.save(job);
      if (job.state === 'failed') throw new Error(job.error);
      return { id, surfaceId: job.targetId, panel: group.name, provider };
    }, 'remoteCreate');
  }
  connect(groupId, sourceId) { return this.serialize(() => this.connectNow(groupId, sourceId), 'connect'); }
  async connectNow(groupId, sourceId) {
    const { member } = this.member(groupId, sourceId);
    const connection = this.connected.get(sourceId) || { groupId, creationId: member.creationId, pid: member.pid, providerPid: member.providerPid, token: randomUUID(), connectedAt: this.now(), state: 'connected' };
    this.connected.set(sourceId, connection);
    await this.writeAccess(sourceId, connection, this.groups.get(groupId));
    return { ok: true };
  }
  async poll() {
    for (const name of fs.readdirSync(this.directory).filter(name => /^[a-f0-9-]{36}\.request\.json$/u.test(name) && !this.jobs.has(name.slice(0, 36))).slice(0, 100)) {
      const file = path.join(this.directory, name);
      if (fs.statSync(file).size > 24000) continue;
      let request; try { request = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
      if (name !== `${request.id}.request.json` || this.jobs.has(request.id)) continue;
      const job = { id: request.id, operation: request.operation, sourceId: request.sourceId, targetId: request.targetId, groupId: request.groupId, request: String(request.message || '').trim(), state: 'queued', createdAt: this.now() };
      this.jobs.set(job.id, job); this.save(job);
      try {
        const connection = this.connected.get(request.sourceId);
        if (!connection || connection.token !== request.token || connection.groupId !== request.groupId) throw new Error('협업 연결이 만료됐습니다. 앱에서 다시 연결해 주세요.');
        const { group } = this.member(request.groupId, request.sourceId);
        if (request.operation === 'new') {
          if (!['claude', 'codex'].includes(request.provider)) throw new Error('지원하지 않는 AI입니다.');
          const terminal = await this.createTerminal({ type: process.platform === 'win32' ? 'powershell' : 'shell', cwd: group.cwd, creationId: `workspace:collaboration:${job.id}`, cols: 100, rows: 30 });
          if (!terminal?.id || terminal.creationUnavailable || terminal.status !== 'running') throw new Error('새 터미널의 실행 상태를 확인하지 못했습니다.');
          // The renderer must adopt the PTY into this panel before the provider
          // adapter identifies itself and attaches its panel MCP tools.
          Object.assign(job, { terminal, targetId: terminal.id, provider: request.provider, state: 'starting' });
        } else {
          if (request.operation !== 'ask' || !job.request || job.request.length > 8000 || /[\x00-\x08\x0b-\x1f\x7f]/u.test(job.request)) throw new Error('올바른 작업 요청을 입력해 주세요.');
          if (job.targetId === job.sourceId) throw new Error('자기 터미널로 전달할 수 없습니다.');
          if ([...this.jobs.values()].some(item => item.id !== job.id && item.targetId === job.targetId && ['sending', 'running'].includes(item.state))) throw new Error('상대에게 전달한 작업이 아직 진행 중입니다.');
          Object.assign(job, { state: 'sending', sentAt: this.now() }); this.save(job);
          Object.assign(job, await this.send(job.groupId, job.targetId, job.request, `collaboration:${job.id}`, request), { state: 'running' });
        }
      } catch (error) { Object.assign(job, { state: error.deliveryState === 'unknown' ? 'interrupted' : 'failed', error: String(error.message || error) }); }
      this.save(job);
    }
    for (const job of this.jobs.values()) if (job.operation === 'new' && job.state === 'starting') {
      try {
        const live = await this.manager().get(job.targetId, false);
        if (!live || live.creationId !== job.terminal.creationId || live.pid !== job.terminal.pid || live.status !== 'running') throw new Error('새 터미널의 실행 세션이 바뀌었습니다.');
        const group = this.groups.get(job.groupId);
        if (job.origin === 'phone' ? !group : !group?.members.some(member => member.id === job.sourceId)) throw new Error('생성 요청을 보낸 터미널이 패널에서 이동했습니다.');
        if (!group.members.some(member => member.id === live.id && member.creationId === live.creationId)) {
          if (this.now() - job.createdAt > NEW_TERMINAL_ADOPT_MS) throw new Error('새 터미널의 패널 연결을 확인하지 못했습니다. 자동 재시작하지 않습니다.');
          continue;
        }
        // Persist the launch boundary before writing. Restart must never replay
        // a command whose acknowledgement was lost.
        job.state = 'sending'; this.save(job);
        // Codex's "Update available" screen at start would hold the new session
        // (asked from the phone or by another AI) until someone answered it.
        const launch = job.provider === 'codex' ? 'codex -c check_for_update_on_startup=false' : job.provider;
        const result = await this.manager().command(live.id, launch, { deliveryId: `collaboration-launch:${job.id}` });
        if (result?.ok === false || result?.deliveryState === 'unknown') throw Object.assign(new Error('AI 실행 명령의 전달 상태를 확인하지 못했습니다.'), { deliveryState: result.deliveryState });
        Object.assign(job, { state: 'completed', answer: `새 터미널 ${live.id}에서 ${job.provider} 실행을 요청했습니다. list-panels에서 ready를 확인한 다음 ask 하세요.` });
      } catch (error) { Object.assign(job, { state: error.deliveryState === 'unknown' ? 'interrupted' : 'failed', error: String(error.message || error) }); }
      this.save(job);
    }
    for (const job of this.jobs.values()) if (job.state === 'running') {
      const now = this.now();
      if (!Number.isFinite(job.progressAt)) job.progressAt = Number(job.sentAt) || now;
      try {
        // Observing needs identity and a fresh frame, not an unchanged one: a
        // working AI repaints its spinner, so its frame rarely equals the live
        // output sequence. A pane moved to another panel is still the target.
        const groupId = [...this.groups.values()].find(group => group.members.some(member => member.id === job.targetId))?.id || job.groupId;
        const target = await this.target(groupId, job.targetId, true);
        delete job.missingSince;
        if (target.child.pid !== job.providerPid || target.live.creationId !== job.creationId) throw new Error('상대의 AI 세션이 바뀌었습니다.');
        const current = target.frame.outputSequence === target.live.outputSequence;
        const screenReady = !target.frame.inputDraft && inputReady(target.frame.readinessText ?? target.frame.text, target.child.provider);
        if (isNonTaskRequest(job.request)) {
          // Slash commands never produce a provider turn record. Release the
          // target once its own input prompt is back, so later chat requests
          // are not deferred behind a command that already finished.
          if (now - job.sentAt >= 2000 && target.frame.at > job.sentAt + 1000 && current && screenReady) Object.assign(job, { state: 'completed', answer: '', finishedAt: now });
          else if (!screenReady) job.progressAt = now;
          else if (now - job.progressAt > STALLED_JOB_MS) Object.assign(job, { state: 'interrupted', error: STALLED_JOB_ERROR, finishedAt: now });
          this.save(job); continue;
        }
        const native = await this.completion.observe(target.child);
        const evidence = native.available
          ? native.state === 'completed' && (native.requestId !== job.baseline && native.requestAt >= job.sentAt && sameRequest(native.request, job.request)
            // "Send anyway" while the AI works: Claude absorbs the message into
            // the running turn as a queued command, with no new user row.
            || job.immediate === true && job.baseline && native.requestId === job.baseline && native.completedAt >= job.sentAt
            // A send that reached Claude mid-turn for any other reason is
            // absorbed the same way; Claude logs it as that turn's queued
            // command. Without this the job waits out the 15-minute limit and
            // holds every later queued message.
            || native.completedAt >= job.sentAt && (native.absorbed || []).some(item => item.at >= job.sentAt - 2000 && sameRequest(item.text, job.request))) ? native.evidence : ''
          : completedTurn(target.frame.text, job.request, job.provider, job.stamp, { exactRequest: true });
        // Esc in the terminal ends this exact turn without an answer.
        const abortedHere = native.available && native.state === 'interrupted' && native.requestId && native.requestId !== job.baseline
          && native.requestAt >= job.sentAt - 2000 && sameRequest(native.request, job.request);
        const prompt = require('../renderer/terminal-prompt').detectChatPrompt(target.frame.text);
        // Work in progress or a question for the user keeps the job alive, however long it runs.
        const working = native.available && native.state === 'working' || !screenReady || Boolean(prompt);
        const idle = !working && (!native.available || native.inputWaiting !== false);
        if (evidence) Object.assign(job, { state: 'completed', answer: evidence, finishedAt: now });
        else if (abortedHere && native.failed) Object.assign(job, { state: 'interrupted', error: 'AI가 답 없이 작업을 끝냈어요(오류나 사용량 한도). 터미널에서 확인해 주세요. 자동 재전송하지 않았어요.', finishedAt: now });
        else if (abortedHere) Object.assign(job, job.operation === 'chat' ? { state: 'stopped', error: '', finishedAt: now }
          : { state: 'interrupted', error: '상대 터미널에서 작업이 중단됐습니다. 자동 재전송하지 않습니다.', finishedAt: now });
        else if (working) { job.progressAt = now; delete job.idleSince; }
        else if (idle && native.available && now - (job.idleSince ??= now) >= IDLE_UNMATCHED_JOB_MS) Object.assign(job, { state: 'interrupted', error: IDLE_UNMATCHED_JOB_ERROR, finishedAt: now });
        else if (now - job.progressAt > STALLED_JOB_MS) Object.assign(job, { state: 'interrupted', error: STALLED_JOB_ERROR, finishedAt: now });
      } catch (error) {
        // A stale frame or one missed process scan is transient; a missing
        // member or replaced process is not. Without observations the job
        // ends only after it has shown no work for the stall limit.
        const transient = error.code === 'TERMINAL_FRAME_STALE'
          || error.code === 'AI_PROCESS_MISSING' && now - (job.missingSince ??= now) < MISSING_PROCESS_GRACE_MS;
        if (!transient) Object.assign(job, { state: 'interrupted', error: error.message, finishedAt: now });
        else if (now - job.progressAt > STALLED_JOB_MS) Object.assign(job, { state: 'interrupted', error: STALLED_JOB_ERROR, finishedAt: now });
      }
      this.save(job);
    }
  }
}
module.exports = { SLOW_SYNC_MS, TerminalCollaboration, RETAINED_FINISHED_JOBS, FINISHED_JOB_GRACE_MS };
