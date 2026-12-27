'use strict';
// A new Codex chat that only plans: Codex is put in its Plan mode with its own /plan
// before the first message (src/chatStart.js, src/chatSettings.js). The Codex here draws
// what 0.179.0 drew on a real screen, and keeps what came to it as a message and how.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { TerminalCollaboration } = require('../../src/terminalCollaboration');
const { inPlanMode } = require('../../src/chatSettings');
const { launchCommand } = require('../../src/chatStart');
const { parseCodex } = require('../../src/agentMonitor');
const { chatRows } = require('../../src/terminalConversation');
const { applyCodexRow } = require('../../src/terminalReviewCompletion');
const { publicRecord } = require('../../src/terminalReviewEvidence');
const { Codex } = require('./chat-settings');

const HINT = '  ← for agents · ? for shortcuts';
class PlanCodex extends Codex {
  constructor(options = {}) { super({ planning: false, sent: [], ...options }); }
  type(data) {
    const pasted = /^\x1b\[200~([\s\S]*)\x1b\[201~(\r?)$/u.exec(data);
    if (data === '\x1b[Z') { this.sequence++; this.planning = !this.planning; return; }
    if (!pasted) { super.type(data); return; }
    this.keys.push(data); this.sequence++; this.box += pasted[1];
    if (pasted[2]) { const text = this.box; this.box = ''; this.enter(text, true); }
  }
  enter(text, pasted = false) {
    if (text === '/plan' && this.listed && !pasted) { if (!this.ignores) { this.planning = true; this.log.push('• Model changed to gpt-6.3-astra medium for Plan mode.', ''); } return; }
    if (text && (pasted || !text.startsWith('/'))) { this.sent.push({ text, planning: this.planning }); this.log.push(`› ${text.split('\n')[0]}`, ''); return; }
    super.enter(text);
  }
  rows() {
    const rows = super.rows(), mark = this.cols < 60 ? 'Plan mode' : 'Plan mode (⇧tab to cycle)';
    if (this.box === '/plan' && this.listed) rows.splice(rows.findIndex(row => row.startsWith('─')), 0, '› /plan  switch to Plan mode');
    if (this.asks) return [...rows.slice(0, 3), '  Update available! 0.179.0 -> 0.180.0', '', '› 1. Update now', '  2. Skip', '', '  Press enter to continue'];
    const left = this.box ? '' : HINT.slice(0, this.cols < 60 ? 14 : undefined);
    rows[rows.length - 1] = this.planning ? left.padEnd(this.cols - mark.length - 1) + mark : left;
    return rows;
  }
}

function world(directory, ai) {
  const session = { id: 'terminal:new', creationId: '', pid: 100, status: 'running', cols: ai.cols, rows: 40, title: 'zsh' }, created = [], commands = [];
  const live = full => ({ ...session, outputSequence: ai.sequence, ...(full ? { replay: ai.replay() } : {}) });
  const w = { ai, session, created, commands, time: 0, started: Date.now(), before: null, processes: [] };
  const manager = {
    list: () => created.length ? [live(false)] : [], rawWriteDeliverySupported: () => true,
    get: async (id, full) => { if (ai.snow) ai.sequence++; return id === session.id && created.length ? live(full) : null; },
    command: async (_id, command) => { commands.push(command); w.processes = [{ pid: 101, ancestorPids: [100], provider: 'codex' }]; return { ok: true, deliveryState: 'accepted' }; },
    write: async (_id, data, { expectedOutputSequence } = {}) => {
      await w.before?.(data);
      if (expectedOutputSequence !== undefined && expectedOutputSequence !== ai.sequence) throw Object.assign(new Error('stale'), { code: 'TERMINAL_PROMPT_STALE', deliveryState: 'rejected' });
      ai.type(data); await w.after?.(data); return { ok: true };
    },
    respond: async (_id, key) => { ai.type(key); return { ok: true }; },
  };
  const make = () => {
    const app = new TerminalCollaboration({ directory, manager: () => manager, enableControl: false, now: () => w.started + w.time,
      activity: { observe: async () => new Map() }, completion: { observe: async () => ({ available: false }) }, monitor: { scan: () => ({ available: true, processes: w.processes }) },
      chatProviders: { problem: async () => '', list: async () => [], accepts: async () => true, permissionFlags: async (_id, permission) => ({ plan: [], ask: ['--sandbox', 'workspace-write'] })[permission] || null },
      createTerminal: async options => { created.push(options); session.creationId = options.creationId; return live(false); } });
    app.starts.platform = 'darwin'; app.imageSettleMs = 0;
    app.settings.clock = () => w.time; app.settings.pause = async (ms = 20) => { w.time += ms; await new Promise(setImmediate); };
    return app;
  };
  w.app = make(); w.make = make;
  w.sync = async (ms = 1000) => {
    w.time += ms;
    const now = live(false);
    return w.app.sync({ groups: [{ id: 'panel', cwd: '/', members: created.length ? [now] : [] }], frames: created.length ? [{ id: session.id, creationId: session.creationId, outputSequence: ai.sequence, inputDraft: '', bracketedPaste: true, text: ai.rows().join('\n').replace(/\x1b\[[\d;]*m/gu, '') }] : [] });
  };
  w.request = extra => ({ id: randomUUID(), provider: 'codex', cwd: directory, message: '안녕', permission: 'plan', ...extra });
  w.start = async request => { const result = await w.app.chatStart(request); assert.equal(result.ok, true, result.error); await w.sync(); return result; };
  w.job = id => w.app.jobs.get(id);
  w.planned = async id => { while (!w.job(id).start.planned) { await w.sync(); await w.app.starts.clocks.get(id)?.planning; } assert.equal(w.job(id).operation, 'chat-start'); };
  // Until the start is over, whatever the way. What runs beside the queue is waited for.
  w.run = async (id, count = 30) => {
    for (; count > 0 && !['running', 'completed', 'failed', 'interrupted', 'stopped'].includes(w.job(id).state); count--) { await w.sync(); await w.app.starts.clocks.get(id)?.planning; }
    return w.job(id);
  };
  return w;
}

function registerChatPlanModeTests({ test }) {
  const scenario = (name, action) => test(`new chat that only plans: ${name}`, async () => {
    const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-chat-plan-')));
    try { await action(directory); } finally { fs.rmSync(directory, { recursive: true, force: true }); }
  });
  const commands = ai => ai.keys.filter(key => key === '/plan').length;

  for (const [name, options] of [['120 columns', {}], ['44 columns', { cols: 44 }], ['while its screen never stands still', { snow: true }]]) scenario(`Codex is switched first, then takes the message as it is, once (${name})`, async directory => {
    const w = world(directory, new PlanCodex(options)), message = '첫 줄 "따옴표"\n/plan 둘째 줄\n' + '긴 글 '.repeat(4000), request = w.request({ message, effort: 'high' });
    await Promise.all([w.start(request), w.app.chatStart(request)]);
    const job = await w.run(request.id);
    assert.deepEqual([job.operation, job.state, job.error], ['chat', 'running', undefined]);
    assert.deepEqual(w.ai.sent, [{ text: message, planning: true }]);
    assert.deepEqual(w.ai.keys, ['/plan', '\r', `\x1b[200~${message}\x1b[201~\r`]); assert.deepEqual(w.ai.messages, []);
    assert.equal(w.commands[0], 'codex -c check_for_update_on_startup=false -c model_reasoning_effort=high -c plan_mode_reasoning_effort=high', 'the picked level, in Plan mode too; no permission flag');
    for (let i = 0; i < 5; i++) await w.sync();
    assert.equal((await w.app.chatStart(request)).ok, true); assert.deepEqual([w.ai.keys.length, w.created.length, w.commands.length], [3, 1, 1]);
  });

  scenario('without it, or with another permission, nothing is typed but the message', async directory => {
    for (const permission of ['', 'ask']) {
      const w = world(directory, new PlanCodex()), request = w.request({ permission, effort: 'high' });
      await w.start(request); await w.run(request.id);
      assert.deepEqual(w.ai.keys, ['\x1b[200~안녕\x1b[201~\r']); assert.doesNotMatch(w.commands[0], /plan/u);
    }
    assert.doesNotMatch(launchCommand('codex', { permission: 'plan' }), /reasoning/u, 'no level picked: Codex\'s own');
  });

  scenario('no message goes out unless Codex is seen planning', async directory => {
    // What Codex does, and what is left in its input box.
    for (const [name, options] of [['it has no such command', { listed: false }], ['it does nothing', { ignores: true }]]) {
      const w = world(directory, new PlanCodex(options)), request = w.request();
      await w.start(request); const job = await w.run(request.id);
      assert.deepEqual([job.operation, job.state, job.code, job.returnText], ['chat-start', 'failed', 'PLAN_MODE', true], name);
      assert.match(job.error, /메시지를 보내지 않았습니다/u);
      assert.deepEqual([w.ai.sent, w.ai.messages, w.ai.box, commands(w.ai)], [[], [], '', 1], name);
      const { length } = w.ai.keys; for (let i = 0; i < 20; i++) await w.sync();
      assert.equal(w.ai.keys.length, length, 'and nothing is tried again');
    }
    // A terminal host that cannot tie a write to the screen it was meant for.
    const old = world(directory, new PlanCodex()), asked = old.request(); old.app.manager().rawWriteDeliverySupported = () => false;
    await old.start(asked); assert.deepEqual([(await old.run(asked.id, 200)).code, old.ai.keys], ['DELIVERY_FAILED', []], 'not for ever');
    // The terminal does not say whether it took the keys.
    for (const lost of ['/plan', '\r']) {
      const w = world(directory, new PlanCodex()), request = w.request();
      w.before = data => { if (data === lost) throw Object.assign(new Error('no answer'), { deliveryState: 'unknown' }); };
      await w.start(request); const job = await w.run(request.id);
      assert.deepEqual([job.state, job.code, w.ai.sent.length], ['failed', 'PLAN_MODE', 0], JSON.stringify(lost));
    }
  });

  scenario('turned off in the terminal before the message, it is not sent and not turned on again', async directory => {
    const w = world(directory, new PlanCodex()), request = w.request();
    await w.start(request);
    await w.planned(request.id);
    w.ai.type('\x1b[Z'); const job = await w.run(request.id);
    assert.deepEqual([job.state, job.code, job.returnText, w.ai.sent.length, commands(w.ai)], ['failed', 'PLAN_MODE', true, 0, 1]);
    // In the very moment of the write: the terminal refuses it, and the next look sees why.
    const late = world(directory, new PlanCodex()), next = late.request();
    late.before = data => { if (data.startsWith('\x1b[200~') && late.ai.planning) late.ai.type('\x1b[Z'); };
    await late.start(next); assert.deepEqual([(await late.run(next.id)).code, late.ai.sent.length], ['PLAN_MODE', 0]);
    // Between an image and the Enter after it: the text is in the box, so it is not called unsent.
    const image = world(directory, new PlanCodex()), file = path.join(directory, 'a.png'), last = image.request({ message: `봐줘\n${file}` });
    fs.writeFileSync(file, 'x'); image.after = data => { if (data.startsWith('\x1b[200~')) image.ai.type('\x1b[Z'); };
    await image.start(last); const stopped = await image.run(last.id);
    assert.deepEqual([stopped.state, stopped.code, stopped.returnText, image.ai.sent.length], ['interrupted', 'DELIVERY_UNKNOWN', false, 0]);
    image.after = null; image.ai.box = ''; const again = image.request({ message: `봐줘\n${file}` }); // The same, left alone.
    const fine = world(directory, new PlanCodex()); await fine.start(again); assert.equal((await fine.run(again.id)).state, 'running');
    assert.deepEqual(fine.ai.sent, [{ text: again.message, planning: true }]);
  });

  scenario('a question of Codex, or text in the box, comes first', async directory => {
    const w = world(directory, new PlanCodex({ asks: true })), request = w.request();
    await w.start(request); for (let i = 0; i < 100; i++) await w.sync(2000);
    assert.deepEqual([w.job(request.id).state, w.job(request.id).blocked.kind, w.ai.keys.length], ['needs-user', 'update', 0]);
    w.ai.asks = false; w.ai.box = '쓰던 글'; w.ai.sequence++; for (let i = 0; i < 5; i++) await w.sync();
    assert.equal(w.ai.keys.length, 0); w.ai.box = ''; w.ai.sequence++;
    assert.equal((await w.run(request.id)).state, 'running'); assert.deepEqual(w.ai.sent, [{ text: '안녕', planning: true }]);
  });

  scenario('the app ending on the way types nothing twice and sends nothing', async directory => {
    for (const until of ['/plan', '\r', 'planned']) {
      const folder = path.join(directory, randomUUID()); fs.mkdirSync(folder);
      const w = world(folder, new PlanCodex()), request = w.request(); let halt = null;
      w.before = data => data === until ? new Promise(resolve => { halt = resolve; }) : undefined;
      await w.start(request);
      if (until === 'planned') await w.planned(request.id); else while (!halt) { await w.sync(); await new Promise(setImmediate); }
      const typed = commands(w.ai); w.before = null; w.app = w.make();
      const job = w.job(request.id);
      assert.deepEqual([job.state, job.code, job.returnText], ['failed', 'APP_RESTARTED', true], until);
      for (let i = 0; i < 20; i++) await w.sync();
      assert.equal((await w.app.chatStart(request)).ok, false, 'the same request does not start again');
      assert.deepEqual([commands(w.ai), w.ai.sent.length, w.commands.length, w.created.length], [typed, 0, 1, 1], until);
    }
  });

  scenario('cancelled on the way, no message follows', async directory => {
    const w = world(directory, new PlanCodex()), request = w.request(); let halt = null;
    w.before = data => data === '\r' ? new Promise(resolve => { halt = resolve; }) : undefined;
    await w.start(request); while (!halt) { await w.sync(); await new Promise(setImmediate); }
    const { planning } = w.app.starts.clocks.get(request.id);
    assert.equal((await w.app.chatStartCancel({ id: request.id })).ok, true); halt(); await planning;
    for (let i = 0; i < 10; i++) await w.sync();
    assert.deepEqual([w.job(request.id).state, w.ai.sent.length], ['stopped', 0]); assert.equal(w.app.settings.holds(w.session.id), false);
  });

  test('new chat that only plans: only Codex\'s own row says it is planning', () => {
    const view = (last, above = '  GPT-6.1 Terra medium · ~/work') => ({ provider: 'codex', prompt: 1, lines: ['─'.repeat(60), '› Ask Codex to do anything', '─'.repeat(60), above, last, ''] });
    for (const row of [`${HINT}     Plan mode (⇧tab to cycle)`, '  ← for agents                Plan mode', `${HINT}   Plan mode (shift+tab to cycle) · ⚠ 1 warning · f2 to view`, `${' '.repeat(40)}Plan mode (⇧tab to cycle)`]) assert.equal(inPlanMode(view(row)), true, row);
    for (const row of [HINT, `${HINT}   ⚠ 1 warning · f2 to view`, '  Plan mode', '  GPT-6.1 Terra medium · ~/work · Plan mode', '  GPT-6.1 Terra medium · ~/Plan mode', `${HINT}   Plan model`, `${HINT}   No Plan mode here`]) assert.equal(inPlanMode(view(row)), false, row);
    assert.equal(inPlanMode(view(HINT, `${HINT}   Plan mode`)), false, 'the last row only');
    assert.equal(inPlanMode({ ...view(`${HINT}   Plan mode`), provider: 'claude' }), false); assert.equal(inPlanMode({ ...view(`${HINT}   Plan mode`), prompt: -1 }), false);
  });

  // As Codex 0.179.0 logged it.
  const log = (reply, last) => { let at = Date.UTC(2026, 11, 28); const row = (type, payload) => ({ timestamp: new Date(at += 1000).toISOString(), type, payload });
    return [row('session_meta', { id: '01a2b8bd-8a84-7283-999f-997c905daf47', cwd: '/work' }), row('event_msg', { type: 'task_started', turn_id: 'turn', collaboration_mode_kind: 'plan' }),
      row('response_item', { type: 'message', role: 'user', id: 'u', content: [{ type: 'input_text', text: '계획해 줘' }] }),
      ...(reply ? [row('response_item', { type: 'message', role: 'assistant', id: 'a', content: [{ type: 'output_text', text: reply }] })] : []),
      row('event_msg', { type: 'task_complete', turn_id: 'turn', last_agent_message: last })]; };
  const PLAN = '<proposed_plan>\n# 계획\n\n- 하나\n- 둘\n</proposed_plan>', READ = '# 계획\n\n- 하나\n- 둘';
  scenario('the plan is in the chat, its summary and its end, though Codex\'s record of the end leaves it out', async directory => {
    for (const [reply, last, text] of [[`살펴봤습니다.\n${PLAN}`, '살펴봤습니다.\n', `살펴봤습니다.\n${READ}`], [PLAN, null, READ]]) {
      const rows = log(reply, last), file = path.join(directory, 'rollout.jsonl'); fs.writeFileSync(file, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
      const session = parseCodex({ file, mtimeMs: Date.now(), size: fs.statSync(file).size });
      assert.deepEqual(chatRows(session.messages).map(row => [row.role, row.text]), [['user', '계획해 줘'], ['assistant', text]]);
      assert.equal(session.completionObserved, true); assert.match(session.result, /하나/u);
      const state = {}; for (const row of rows) applyCodexRow(state, row);
      assert.deepEqual([state.complete, state.failed, state.answer], [true, false, text], 'a plan alone is an answer');
      assert.ok(rows.map(row => publicRecord(row, 'codex')).some(record => record?.role === 'assistant' && record.text === text));
    }
    // A turn that ended without one still did; a plan of the turn before is not its answer.
    const state = {}; for (const row of [...log(PLAN, null), ...log('', null)]) applyCodexRow(state, row);
    assert.deepEqual([state.complete, state.failed, state.answer], [false, true, '']);
    const quoted = '`<proposed_plan>`은 계획을 감싸는 표시예요.', plain = {}; for (const row of log(quoted, quoted)) applyCodexRow(plain, row);
    assert.deepEqual([plain.complete, plain.answer], [true, quoted]);
  });
}

module.exports = { registerChatPlanModeTests };
