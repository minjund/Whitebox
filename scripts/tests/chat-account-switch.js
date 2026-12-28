'use strict';
// Another Claude account for a running chat (src/claudeAccountSwitch.js), in a
// real shell on a real terminal with claude-stub.js. Every home is temporary; no
// real Claude folder or login is read. PowerShell's line is checked as text in
// chat-accounts.js.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

if (process.platform === 'win32') { console.log('SKIP account switch in a real shell: macOS and Linux only'); process.exit(0); }
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-account-switch-')));
// No start file of this computer's owner runs in the test's shells.
Object.assign(process.env, { HOME: path.join(base, 'shell-home'), ZDOTDIR: path.join(base, 'shell-home') });
fs.mkdirSync(process.env.HOME); fs.writeFileSync(path.join(process.env.HOME, '.zshrc'), "PROMPT='test %% '\n");
delete process.env.CLAUDE_CONFIG_DIR; delete process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR;

const { Terminal } = require('@xterm/headless');
const { TerminalManager } = require('../../src/terminalManager');
const { ProcessMonitor } = require('../../src/processMonitor');
const { readinessText, inputBox } = require('../../src/terminalReviewTurns');
const { AgentMonitor } = require('../../src/agentMonitor');
const { stubApp } = require('./claude-stub-app');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = file => fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
// The host adds only the wire to these writes; the manager itself guards them.
const manager = Object.assign(new TerminalManager({ storeFile: path.join(base, 'terminals.json') }), { rawWriteDeliverySupported: () => true });
const monitor = new ProcessMonitor({ scanTtlMs: 150 });

async function world(name, { odd = {}, claude = 'claude', message = '첫 질문', idle = false, folder = "work it's", shell = '' } = {}) {
  const root = path.join(base, name.replace(/\W+/gu, '-')), home = stubApp({ root, manager, monitor }), cwd = path.join(root, folder);
  fs.mkdirSync(cwd, { recursive: true });
  for (const [account, value] of Object.entries(odd)) home.set(account, value);
  const w = { root, ...home, cwd, restart: () => Object.assign(w, home.make()) };
  w.restart();
  const usual = process.env.SHELL;
  if (shell) process.env.SHELL = shell;
  const creating = manager.create({ type: 'shell', cwd, creationId: `workspace:${randomUUID()}`, cols: 100, rows: 32 });
  if (shell) { if (usual === undefined) delete process.env.SHELL; else process.env.SHELL = usual; }
  const terminal = await creating;
  const command = text => manager.command(terminal.id, text, { deliveryId: randomUUID() });
  await command(` export HOME='${home.home}' PATH='${home.bin}':'${home.tools}':"$PATH"; clear`);
  w.command = command; w.terminal = terminal;
  w.frame = async () => {
    const live = await manager.get(terminal.id, true), screen = new Terminal({ cols: 100, rows: 32, scrollback: 500, allowProposedApi: true });
    await new Promise(resolve => screen.write(live.replay || '', resolve));
    const buffer = screen.buffer.active, text = Array.from({ length: buffer.length }, (_, row) => buffer.getLine(row).translateToString(true)).join('\n').trimEnd();
    const frame = { id: live.id, creationId: live.creationId, outputSequence: live.outputSequence, text, readinessText: readinessText(buffer), bracketedPaste: screen.modes.bracketedPasteMode, inputDraft: inputBox(buffer, 'claude').draft };
    screen.dispose(); return frame;
  };
  w.tick = async () => {
    const live = await manager.get(terminal.id, false), frame = await w.frame();
    const synced = await w.app.sync({ groups: [{ id: 'panel', name: 'p', cwd, members: [{ id: live.id, creationId: live.creationId, pid: live.pid }] }], frames: [frame] });
    return Object.assign(w, { member: synced.panels[0].members[0], text: frame.text });
  };
  w.until = async (label, test, ms = 25_000) => {
    for (const end = Date.now() + ms; ;) {
      await w.tick();
      if (await test(w)) return w.member;
      if (Date.now() > end) throw new Error(`${name}: ${label}\n${JSON.stringify(w.member?.accountSwitch)}\n${w.text}`);
      await wait(120);
    }
  };
  w.target = () => ({ groupId: 'panel', targetId: terminal.id, targetCreationId: terminal.creationId, targetProviderPid: w.member.providerPid, targetProvider: 'claude' });
  w.ready = () => w.until('the input box', () => w.member.ready && w.member.activity?.claudeProfileId);
  w.say = text => w.app.chatSend({ ...w.target(), id: randomUUID(), message: text });
  w.ask = async text => { const count = w.transcripts().flatMap(json).filter(row => row.type === 'assistant').length; let sent; await w.until(`${text} sent`, async () => (sent = await w.say(text)).ok || (assert.equal(sent.deferred, true, JSON.stringify(sent)), false)); await w.until(`an answer to ${text}`, () => w.text.includes(`❯ ${text}`) && w.member.ready && w.transcripts().flatMap(json).filter(row => row.type === 'assistant').length > count); };
  w.transcripts = (account = '') => Object.entries(home.dirs).filter(([key]) => !account || key === account).flatMap(([, dir]) => {
    const projects = path.join(dir, 'projects');
    return fs.readdirSync(projects).flatMap(name => fs.readdirSync(path.join(projects, name)).map(file => path.join(projects, name, file)));
  });
  // What the chat pane shows, as [role, text]; a change of the account as [event, names].
  w.read = () => w.reader.read({ id: terminal.id, creationId: terminal.creationId });
  w.shown = async () => {
    const view = await w.read(); let { older } = view, rows = view.messages;
    while (older) { const page = await w.reader.older({ id: terminal.id, creationId: terminal.creationId, cursor: older }); rows = [...page.messages, ...rows]; older = page.older; }
    assert.equal(new Set(rows.map(row => row.id)).size, rows.length, 'no row twice');
    return rows.map(row => row.kind === 'account-switch' ? `${row.from.name || '-'}>${row.to.name || '-'}` : row.role === 'divider' ? '---' : row.text);
  };
  // The app's lists and totals of this home.
  w.listed = () => {
    const lists = new AgentMonitor({ home: home.home, runsDir: path.join(root, 'runs'), accountSwitches: w.app.switches.store.finished() }), { sessions, summary } = lists.scanNow();
    return { ids: sessions.map(item => item.externalId).sort(), total: summary.totals.usage.total, sessions };
  };
  w.sid = file => path.basename(file, '.jsonl');
  w.plan = account => w.app.accountPlan({ ...w.target(), account: home.ids[account] || account });
  // The refreshes go on meanwhile, as in the app.
  w.change = async (account, id = randomUUID()) => {
    let done = false; const result = w.app.accountSwitch({ ...w.target(), id, account: home.ids[account] || account }).finally(() => { done = true; });
    while (!done) { await w.tick(); await wait(80); }
    return result;
  };
  w.state = () => w.member.accountSwitch;
  w.over = state => w.until(`the change is ${state}`, () => ['done', 'undone', 'returned', 'failed'].includes(w.state()?.state)).then(() => assert.equal(w.state().state, state, `${name}: ${JSON.stringify(w.state())}\n${w.text}`));
  await w.until('the shell', () => /test %|\$ ?$/u.test(w.text) || w.text.trim());
  if (idle) return w;
  await command(claude); await w.ready();
  if (message) await w.ask(message);
  return w;
}

const scenarios = {
  async 'the conversation goes on, the first transcript is untouched, one message is sent once'() {
    const w = await world('context', { claude: "claude --model opus --effort high --permission-mode plan --add-dir ../work\\ it\\'s" });
    const [first] = w.transcripts('standard'), before = fs.readFileSync(first), sessionId = json(first).at(-1).sessionId;
    // From the process list alone: the folder with a space is told by its being there.
    assert.deepEqual(await w.plan('work'), { ok: true, dropped: [], fresh: false });
    const oldPid = w.member.providerPid, id = randomUUID(), result = await w.change('work', id);
    assert.equal(result.ok, true, JSON.stringify(result));
    const message = { ...w.target(), targetProviderPid: oldPid, id: randomUUID(), message: '아직 아니에요' };
    assert.deepEqual(await w.app.chatSend(message), { deferred: true, reason: 'account' }, 'nothing is typed until the other Claude is ready');
    await w.over('done');
    assert.equal(w.member.activity.claudeProfileId, w.ids.work);
    assert.notEqual(w.member.providerPid, oldPid);
    const run = w.runs().at(-1), copy = run.args[run.args.indexOf('--session-id') + 1];
    assert.deepEqual(run, { args: ['--model', 'opus', '--effort', 'high', '--resume', first, '--fork-session', '--session-id', copy, '--permission-mode', 'plan', '--add-dir', w.cwd], print: false, dir: w.dirs.work, codeMode: null });
    assert.equal(w.transcripts('work').length, 0, 'the copy is written with the first message');
    // Until then the first conversation is in the lists, and the change ends it in the chat.
    assert.deepEqual(w.listed().ids, [sessionId]); assert.equal(w.listed().total, 13);
    assert.deepEqual(await w.shown(), ['첫 질문', 'reply 1 from .claude', '->work']);
    w.restart(); assert.deepEqual(await w.shown(), ['첫 질문', 'reply 1 from .claude', '->work'], 'also when the app was closed in between');
    await w.ready(); await w.ask('둘째 질문');
    const twice = ['첫 질문', 'reply 1 from .claude', '->work', '둘째 질문', 'reply 2 from .claude-work'];
    assert.deepEqual(await w.shown(), twice); w.restart(); assert.deepEqual(await w.shown(), twice); await w.ready();
    assert.deepEqual([w.listed().ids, w.listed().total], [[copy], 26], 'one conversation, each message counted once');
    const [second] = w.transcripts('work'), asked = json(second).filter(row => row.type === 'user').map(row => row.message.content);
    assert.equal(path.basename(second), `${copy}.jsonl`);
    assert.deepEqual(asked, ['첫 질문', '둘째 질문'], 'with what came before, once');
    assert.deepEqual(fs.readFileSync(first), before, 'the first transcript is as it was');
    const saved = JSON.parse(fs.readFileSync(path.join(w.root, 'switches.json'), 'utf8')).switches;
    assert.equal([first, second].some(file => /"account-switch"|계정을/u.test(fs.readFileSync(file, 'utf8'))), false, 'the change is in no transcript');
    assert.deepEqual([saved.length, saved[0].from.sessionId, saved[0].to.sessionId, saved[0].after], [1, sessionId, copy, json(first).findLast(row => row.type === 'assistant').uuid]);
    assert.equal(fs.statSync(path.join(w.root, 'switches.json')).mode & 0o777, 0o600);
    assert.equal((await w.app.accountSwitch({ ...w.target(), id, account: w.ids.work })).ok, false, 'an id is not used twice');
    // And back: the default folder is used by leaving the variable unset.
    assert.equal((await w.change('standard')).ok, true); await w.over('done');
    assert.equal(w.runs().at(-1).dir, null); await w.ready(); await w.ask('셋째 질문');
    assert.deepEqual(json(w.transcripts('standard').find(file => file !== first)).filter(row => row.type === 'user').map(row => row.message.content), ['첫 질문', '둘째 질문', '셋째 질문']);
    assert.deepEqual(fs.readFileSync(first), before);
    const third = w.transcripts('standard').find(file => file !== first);
    assert.deepEqual(await w.shown(), [...twice, 'work>-', '셋째 질문', 'reply 3 from .claude']);
    assert.deepEqual([w.listed().ids, w.listed().total], [[w.sid(third)], 39], 'there and back is still one');
    // Without its copy a transcript stands for itself again.
    fs.renameSync(third, `${third}.away`); assert.deepEqual([w.listed().ids, w.listed().total], [[copy], 26]);
    fs.renameSync(second, `${second}.away`); assert.deepEqual([w.listed().ids, w.listed().total], [[sessionId], 13]);
    fs.renameSync(second.concat('.away'), second); fs.renameSync(third.concat('.away'), third);
    // Used again by itself, the first is a conversation of its own; what both hold still counts once.
    fs.appendFileSync(first, `${JSON.stringify({ ...json(first).findLast(row => row.type === 'user'), uuid: randomUUID(), message: { role: 'user', content: '따로' } })}\n`);
    assert.deepEqual([w.listed().ids, w.listed().total], [[sessionId, w.sid(third)].sort(), 39]);
    // The shell itself was never put on an account.
    await w.command('/exit'); await w.until('the shell again', () => !w.member.providerPid);
    await w.command('echo "[${CLAUDE_CONFIG_DIR-unset}]"'); await w.until('its own environment', () => w.text.includes('[unset]'));
  },
  async 'a chat without a message starts anew on the other account'() {
    const w = await world('fresh', { message: '', claude: 'claude --model sonnet' });
    assert.equal((await w.plan('work')).fresh, true);
    assert.equal((await w.change('work')).ok, true); await w.over('done');
    const { args, dir } = w.runs().at(-1);
    assert.deepEqual([args.includes('--resume'), args.slice(0, 2), dir], [false, ['--model', 'sonnet'], w.dirs.work]);
  },
  async 'changed again before a message: the conversation is not lost and nothing is copied twice'() {
    const w = await world('again'), [first] = w.transcripts('standard');
    fs.writeFileSync(path.join(w.dirs.out, '.credentials.json'), fs.readFileSync(path.join(w.dirs.work, '.credentials.json'))); // A third account.
    await w.change('work'); await w.over('done'); await w.ready();
    await w.change('out'); await w.over('done'); await w.ready();
    assert.equal(w.runs().at(-1).args[w.runs().at(-1).args.indexOf('--resume') + 1], first, 'from the transcript that holds it');
    assert.deepEqual(await w.shown(), ['첫 질문', 'reply 1 from .claude', '->out']);
    // A failure on the way goes back to the account in use, with the same conversation.
    w.set('work', { crashes: true }); await w.change('work'); await w.over('returned'); await w.ready();
    assert.deepEqual([w.member.activity.claudeProfileId, w.runs().at(-1).args[w.runs().at(-1).args.indexOf('--resume') + 1]], [w.ids.out, first]);
    // Back where it began: that very conversation goes on, as if nothing had been changed.
    await w.change('standard'); await w.until('back', () => w.state().state === 'undone'); await w.ready(); await w.ask('이어서');
    assert.deepEqual([w.transcripts().length, await w.shown()], [1, ['첫 질문', 'reply 1 from .claude', '이어서', 'reply 2 from .claude']]);
    assert.deepEqual([w.listed().ids, w.listed().total], [[w.sid(first)], 26]);
  },
  async 'a compacted conversation: the part before it is still there to read and to count'() {
    const w = await world('compact'), [first] = w.transcripts('standard'), sessionId = w.sid(first), rows = json(first);
    // As Claude writes and copies it (2.1.357): only from the boundary on, with one earlier answer.
    const base = { sessionId, timestamp: new Date().toISOString(), cwd: w.cwd, isSidechain: false }, boundary = { ...base, type: 'system', subtype: 'compact_boundary', uuid: randomUUID(), content: 'Conversation compacted' };
    fs.appendFileSync(first, [boundary, { ...base, type: 'user', uuid: randomUUID(), isCompactSummary: true, message: { role: 'user', content: 'This session is being continued from a previous conversation that ran out of context. Summary.' } }].map(row => `${JSON.stringify(row)}\n`).join(''));
    await w.ask('둘째 질문'); await w.change('work'); await w.over('done'); await w.ready();
    const copy = w.app.switches.store.finished()[0].to, all = json(first), kept = [...all.slice(rows.length), rows.find(row => row.type === 'assistant')], now = { ...base, sessionId: copy.sessionId, timestamp: new Date(Date.now() + 1000).toISOString() };
    fs.mkdirSync(path.dirname(copy.file), { recursive: true });
    fs.writeFileSync(copy.file, [kept[0], kept[1], kept.at(-1), ...kept.slice(2, -1), { type: 'user', uuid: randomUUID(), message: { role: 'user', content: '셋째 질문' } }].map(row => `${JSON.stringify({ ...now, ...row, sessionId: copy.sessionId })}\n`).join(''));
    const shown = await w.shown(), at = text => shown.indexOf(text);
    assert.deepEqual([shown[0], shown.filter(text => text === 'reply 1 from .claude').length, shown.includes('---')], ['첫 질문', 1, false], JSON.stringify(shown));
    assert.ok(at('둘째 질문') < at('->work') && at('->work') < at('셋째 질문'), JSON.stringify(shown));
    assert.deepEqual([w.listed().ids, w.listed().total], [[copy.sessionId], json(first).filter(row => row.type === 'assistant').length * 13]);
  },
  async 'a long folder name, which Claude cuts: the conversation is found and goes along'() {
    const w = await world('long', { folder: ['a', 'b', 'c', 'd'].map(letter => letter.repeat(60)).join('/') }), [first] = w.transcripts('standard');
    assert.match(path.dirname(first), /-tryan9$/u); { const plan = await w.plan('work'); assert.equal(plan.fresh, false, JSON.stringify(plan)); }
    { const result = await w.change('work'); assert.equal(result.ok, true, JSON.stringify(result)); } await w.over('done'); await w.ready();
    assert.equal(w.runs().at(-1).args[w.runs().at(-1).args.indexOf('--resume') + 1], first);
    assert.deepEqual(w.listed().ids, [w.sid(first)]); await w.ask('둘째 질문');
    const [second] = w.transcripts('work');
    assert.deepEqual(json(second).filter(row => row.type === 'user').map(row => row.message.content), ['첫 질문', '둘째 질문']);
    assert.deepEqual([w.listed().ids, w.listed().total], [[w.sid(second)], 26], 'the copy is found by its id as well');
    assert.deepEqual(await w.shown(), ['첫 질문', 'reply 1 from .claude', '->work', '둘째 질문', 'reply 2 from .claude-work']);
    await w.change('standard'); await w.over('done'); await w.ready(); await w.ask('셋째 질문'); assert.equal(w.listed().total, 39);
  },
  async 'a conversation whose transcript is gone or unreadable stays where it is'() {
    const w = await world('lost'), [first] = w.transcripts('standard'), pid = w.member.providerPid, away = path.join(w.root, 'away');
    const stays = async (code, label) => {
      assert.equal((await w.plan('work')).code, code, label); assert.equal((await w.change('work')).code, code, label);
      await w.tick(); assert.deepEqual([w.member.providerPid, w.state(), w.runs().length], [pid, undefined, 1], label);
    };
    fs.renameSync(first, away); await stays('TRANSCRIPT', 'gone');
    // Without Claude's note of its last prompt, what was sent from here tells.
    const session = path.join(w.dirs.standard, 'sessions', `${pid}.json`), { promptedAt, ...older } = JSON.parse(fs.readFileSync(session, 'utf8'));
    assert.ok(promptedAt); fs.writeFileSync(session, JSON.stringify(older)); await stays('TRANSCRIPT', 'gone, from an older Claude');
    fs.renameSync(away, first);
    if (process.getuid() !== 0) { fs.chmodSync(first, 0); await stays('TRANSCRIPT', 'unreadable'); fs.chmodSync(first, 0o600); }
    // In another folder of the same home it is still the same conversation.
    const other = path.join(w.dirs.standard, 'projects/other', path.basename(first)); fs.mkdirSync(path.dirname(other)); fs.renameSync(first, other);
    assert.deepEqual([(await w.plan('work')).ok, (await w.plan('work')).fresh], [true, false]); fs.renameSync(other, first);
    // It went to another folder (/cd): Claude started again here would work in the wrong one.
    fs.mkdirSync(path.join(w.cwd, 'sub')); await w.command('/cd sub'); await w.until('moved', () => JSON.parse(fs.readFileSync(session, 'utf8')).cwd.endsWith('/sub')); await w.ready();
    await stays('FOLDER_LEFT', 'in another folder');
  },
  async 'a transcript that moves while Claude leaves is found again; one that vanishes leads back'() {
    const w = await world('moves', { odd: { standard: { movesOnExit: true } } }), [first] = w.transcripts('standard');
    await w.change('work'); await w.over('done'); await w.ready(); await w.ask('둘째 질문');
    assert.notEqual(w.transcripts('standard')[0], first); assert.equal(w.runs().at(-1).args[w.runs().at(-1).args.indexOf('--resume') + 1], w.transcripts('standard')[0]);
    assert.deepEqual([w.listed().ids, w.listed().total], [[w.sid(w.transcripts('work')[0])], 26]);
    const gone = await world('vanishes', { odd: { standard: { losesOnExit: true } } });
    assert.equal((await gone.change('work')).code, 'TRANSCRIPT');
    await gone.until('it ends', () => ['returned', 'failed'].includes(gone.state()?.state)); assert.equal(gone.transcripts('work').length, 0, 'nothing started anew on the other account');
  },
  async 'commands that Claude writes into the transcript while leaving are no use of it'() {
    const w = await world('exit-rows', { odd: { standard: { exitRows: true }, work: { exitRows: true } } }), [first] = w.transcripts('standard');
    await w.change('work'); await w.over('done'); await w.ready(); await w.ask('둘째 질문');
    assert.match(fs.readFileSync(first, 'utf8'), /command-name>\/exit/u);
    assert.deepEqual([w.listed().ids, w.listed().total], [[w.sid(w.transcripts('work')[0])], 26], 'listed once');
    await w.change('standard'); await w.over('done'); await w.ready(); await w.ask('셋째 질문');
    assert.deepEqual([w.listed().ids.length, w.listed().total], [1, 39]);
    const shown = await w.shown(); assert.deepEqual(shown.map(text => text.replace(/^reply \d+/u, 'reply')), ['첫 질문', 'reply from .claude', '->work', '둘째 질문', 'reply from .claude-work', 'work>-', '셋째 질문', 'reply from .claude']);
  },
  async 'a screen nobody knows is the person\'s to look at: no clock ends it, and there is a way back'() {
    const w = await world('strange', { odd: { work: { question: 'strange' } } }), { now } = w.app;
    const later = async (seconds, from = 0) => { for (let at = from; at <= seconds; at += 5) { w.app.now = () => now() + at * 1000; await w.tick(); } };
    await w.change('work'); await w.until('the screen', () => w.text.includes('never seen') && w.member.providerPid);
    await later(30); assert.deepEqual([w.state().state, w.state().blocked], ['needs-user', { kind: 'unknown', question: '' }]);
    const pid = w.member.providerPid; await later(400, 35);
    assert.deepEqual([w.state().state, w.member.providerPid], ['needs-user', pid], 'long after every limit it still runs');
    // Answered at last, the change goes on.
    await manager.write(w.terminal.id, 'x', { deliveryId: randomUUID() }); w.app.now = () => now() + 400_000; await w.over('done'); w.app.now = now; await w.ready();
    // Or given up, from any wait.
    const back = () => w.app.accountBack({ switchId: w.state().id, targetId: w.terminal.id });
    assert.equal((await back()).ok, false, 'only while it waits');
    await w.ask('둘째 질문'); w.set('work', {}); w.set('standard', { question: 'account' });
    await w.change('standard'); await w.until('the question', () => w.state().state === 'needs-user'); const count = w.runs().length;
    assert.equal((await back()).ok, true); await w.over('returned'); assert.equal(w.state().code, 'DECLINED');
    assert.equal(w.runs().length, count + 1); assert.equal((await w.ready()).activity.claudeProfileId, w.ids.work); await w.ask('셋째 질문');
    assert.equal(w.transcripts('work').length, 1, 'in the same conversation');
    // The first account asks something on the way back: only the wait ends, that Claude runs on.
    w.set('work', { question: 'account' }); w.set('standard', { crashes: true });
    await w.change('standard'); await w.until('asked on the way back', () => w.state().state === 'needs-user' && w.state().leg === 'back'); const { providerPid } = w.member;
    assert.equal((await back()).ok, true); await w.tick(); assert.deepEqual([w.state().state, w.member.providerPid], ['returned', providerPid]);
  },
  async 'signed out, gone, unknown and the same account are refused before anything is typed'() {
    const w = await world('refused'), pid = w.member.providerPid, keys = (await manager.get(w.terminal.id, false)).outputSequence;
    for (const [account, code] of [['out', 'ACCOUNT_LOGIN'], ['0'.repeat(12), 'ACCOUNT_NOT_FOUND'], [w.dirs.work, 'ACCOUNT_NOT_FOUND'], ['standard', 'SAME_ACCOUNT']]) {
      assert.equal((await w.plan(account)).code, code); assert.equal((await w.change(account)).code, code);
    }
    // The other account cannot open the conversation.
    w.set('work', { refuses: true }); assert.equal((await w.change('work')).code, 'TRIAL'); w.set('work', {});
    fs.rmSync(w.dirs.work, { recursive: true }); assert.equal((await w.change('work')).code, 'ACCOUNT_NOT_FOUND');
    await w.tick();
    assert.deepEqual([w.member.providerPid, w.state(), (await manager.get(w.terminal.id, false)).outputSequence], [pid, undefined, keys]);
  },
  async 'work, a draft, a question or something in the background makes the change wait'() {
    const w = await world('busy'), pid = w.member.providerPid;
    await manager.write(w.terminal.id, 'half a th', { deliveryId: randomUUID() }); await w.until('a draft', () => w.text.includes('❯ half a th'));
    assert.equal((await w.change('work')).code, 'DRAFT');
    await manager.write(w.terminal.id, '\x7f'.repeat(9), { deliveryId: randomUUID() }); await w.ready();
    // A server it left running: the session says so while the input box is empty.
    const session = path.join(w.dirs.standard, 'sessions', `${pid}.json`), metadata = JSON.parse(fs.readFileSync(session, 'utf8'));
    fs.writeFileSync(session, JSON.stringify({ ...metadata, status: 'shell', statusUpdatedAt: Date.now() }));
    assert.equal((await w.change('work')).code, 'BACKGROUND');
    fs.writeFileSync(session, JSON.stringify({ ...metadata, status: 'busy' }));
    assert.ok(['BUSY', 'BACKGROUND'].includes((await w.change('work')).code));
    await w.tick(); assert.deepEqual([w.member.providerPid, w.state()], [pid, undefined]);
  },
  async 'a question on leaving is closed and the first account goes on'() {
    const w = await world('leaving', { odd: { standard: { asksToLeave: true } } }), pid = w.member.providerPid;
    const result = await w.change('work'); await w.tick();
    assert.deepEqual([result.ok, w.state().state, w.state().code], [false, 'returned', 'EXIT']);
    await w.ready(); assert.equal(w.member.providerPid, pid); await w.ask('계속할게요');
  },
  async 'a Claude that does not start leads back to the first account, without bypassed permissions'() {
    // One shell says on the screen that it reads a line; the bash of macOS does not.
    await Promise.all(['/bin/bash', '/bin/zsh'].filter(file => fs.existsSync(file)).map(async shell => {
      const w = await world(`crash-${path.basename(shell)}`, { shell, odd: { work: { crashes: true } }, claude: 'claude --dangerously-skip-permissions --effort low --append-system-prompt be nice' });
      const { pid } = await manager.get(w.terminal.id, false), running = (await monitor.scanAsync(true)).activityRows.find(row => row.pid === pid);
      assert.ok(String(running.name).endsWith(path.basename(shell)), `${running.name} is the shell of this one`);
      assert.deepEqual((await w.plan('work')).dropped, [{ kind: 'flag', name: '--append-system-prompt' }, { kind: 'bypass', name: '' }]);
      const [first] = w.transcripts('standard'), sessionId = path.basename(first, '.jsonl');
      assert.equal((await w.change('work')).ok, true); await w.over('returned');
      assert.ok(['LAUNCH_FAILED', 'AI_EXITED'].includes(w.state().code), 'seen for a moment or not at all');
      assert.deepEqual(w.runs().at(-1).args, ['--model', 'opus', '--effort', 'low', '--resume', sessionId, '--permission-mode', 'default']);
      assert.equal(w.runs().at(-1).dir, null);
      await w.ready(); await w.ask('그대로 이어요'); assert.equal(w.transcripts().length, 1, 'the same conversation');
    }));
  },
  async 'neither account starts: the terminal stays, and the first one can be opened again'() {
    const w = await world('both', { odd: { work: { crashes: true } } });
    w.set('standard', { crashes: true });
    await w.change('work'); await w.over('failed');
    assert.equal(w.state().reopen, true); assert.ok(['LAUNCH_FAILED', 'AI_EXITED'].includes(w.state().code));
    const count = w.runs().length; await wait(400); await w.tick(); assert.equal(w.runs().length, count, 'nothing starts by itself');
    w.set('standard', {});
    assert.equal((await w.app.accountReopen({ switchId: w.state().id, targetId: w.terminal.id })).ok, true); await w.over('returned');
    await w.ready(); await w.ask('다시 왔어요');
    assert.equal((await w.app.accountReopen({ switchId: w.state().id, targetId: w.terminal.id })).ok, false, 'only after a failure');
  },
  async 'an account with a command of its own: the change goes there and back, whether that command stays or becomes Claude'() {
    // As a company's wrapper does: its own settings joined with those it is given, then either
    // it turns into Claude or it stays above it. It fails while the file `down` is there.
    const script = (stays, claude) => `#!${process.execPath}
      const fs = require('fs'), args = process.argv.slice(2), at = args.indexOf('--settings');
      if (fs.existsSync(__filename + '.down')) { console.error('gateway is down'); process.exit(1); }
      const text = at < 0 ? '{}' : args.splice(at, 2)[1], given = JSON.parse(text.startsWith('{') ? text : fs.readFileSync(text, 'utf8'));
      const line = ['--settings', JSON.stringify({ ...given, env: { ANTHROPIC_BASE_URL: 'http://gate' } }), ...args];
      if (!${stays}) process.execve('${claude}', ['claude', ...line], process.env);
      const child = require('child_process').spawn('claude', line, { stdio: 'inherit' });
      process.on('SIGINT', () => {}); for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal)); child.on('exit', code => process.exit(code ?? 1));`;
    await Promise.all([true, false].map(async stays => {
      const w = await world(`wrapped-${stays}`, { idle: true });
      const file = w.wrap('gate', script(stays, path.join(w.bin, 'claude')));
      await w.command('claude --permission-mode plan'); await w.ready(); await w.ask('첫 질문');
      const [first] = w.transcripts('standard'), row = async () => (await monitor.scanAsync(true)).activityRows.find(item => item.pid === w.member.providerPid);
      assert.deepEqual(await w.plan('gate'), { ok: true, dropped: [], fresh: false });
      // The command does not come up: back to the first account, the permission as it was.
      fs.writeFileSync(`${file}.down`, ''); assert.equal((await w.change('gate')).code, 'TRIAL'); fs.rmSync(`${file}.down`);
      w.set('gate', { crashes: true }); await w.change('gate'); await w.over('returned');
      assert.ok(['LAUNCH_FAILED', 'AI_EXITED'].includes(w.state().code)); assert.equal((await w.ready()).activity.claudeProfileId, w.ids.standard);
      assert.deepEqual(w.runs().at(-1).args.slice(-2), ['--permission-mode', 'plan']);
      w.set('gate', {}); { const result = await w.change('gate'); assert.equal(result.ok, true, JSON.stringify(result)); } await w.over('done');
      assert.equal((await w.ready()).activity.claudeProfileId, w.ids.gate); await w.ask('둘째 질문');
      const { args, dir } = w.runs().at(-1), settings = JSON.parse(args[args.indexOf('--settings') + 1]);
      assert.deepEqual([dir, args[args.indexOf('--resume') + 1], args.slice(-2)], [w.dirs.gate, first, ['--permission-mode', 'plan']]);
      assert.deepEqual([settings.env.ANTHROPIC_BASE_URL, JSON.stringify(settings.hooks).includes('--whitebox-terminal-guard')], ['http://gate', true]);
      // The Claude below the shell is found, not the command above it.
      const shell = (await manager.get(w.terminal.id, false)).pid, claude = await row(), parent = (await monitor.scanAsync(true)).activityRows.find(item => item.pid === claude.parentPid);
      assert.equal(claude.parentPid === shell, !stays, `${claude.commandLine}`);
      if (stays) { assert.match(parent.commandLine, /claude-gate/u); assert.equal(parent.parentPid, shell); }
      // And back again: nothing of the command goes along, and no bypass that nobody asked for.
      assert.deepEqual((await w.plan('standard')).dropped.filter(item => item.kind === 'bypass'), []);
      await w.change('standard'); await w.over('done'); await w.ready(); await w.ask('셋째 질문');
      const last = w.runs().at(-1); assert.equal(last.dir, null);
      assert.deepEqual([last.args.includes('--settings'), last.args.slice(-2), last.args.some(item => /bypass|dangerously/u.test(item))], [false, ['--permission-mode', 'plan'], false]);
      assert.deepEqual(await w.shown(), ['첫 질문', 'reply 1 from .claude', '->gate', '둘째 질문', 'reply 2 from .claude-gate', 'gate>-', '셋째 질문', 'reply 3 from .claude']);
    }));
  },
  async 'signed out by the word of Claude itself, or another account than asked for'() {
    const w = await world('login', { odd: { work: { signedOut: true } } });
    await w.change('work'); await w.over('returned'); assert.equal(w.state().code, 'ACCOUNT_LOGIN');
    assert.equal((await w.ready()).activity.claudeProfileId, w.ids.standard);
    // A `claude` of the person's own that always uses one folder.
    fs.renameSync(path.join(w.bin, 'claude'), path.join(w.bin, 'real')); w.set('work', {});
    fs.writeFileSync(path.join(w.bin, 'claude'), `#!/bin/sh\nunset CLAUDE_CONFIG_DIR\nexec '${path.join(w.bin, 'real')}' "$@"\n`, { mode: 0o755 });
    await w.change('work'); await w.over('returned'); assert.equal(w.state().code, 'WRONG_ACCOUNT');
  },
  async "Claude's account question is the person's: it waits, a message is not typed into it, a no leads back"() {
    const w = await world('question', { odd: { work: { question: 'account', newId: true } } });
    await w.change('work'); await w.until('the question', () => w.state().state === 'needs-user');
    assert.equal(w.state().blocked.kind, 'account');
    const { now } = w.app; w.app.now = () => now() + 60 * 60_000; await w.tick(); w.app.now = () => now() + 61 * 60_000; await w.tick(); w.app.now = now;
    assert.equal(w.state().state, 'needs-user', 'however long');
    assert.equal((await w.say('여기 넣지 마세요')).reason, 'account'); assert.ok(w.text.includes('belongs to another account'));
    await manager.write(w.terminal.id, '2', { deliveryId: randomUUID() }); await w.over('returned');
    assert.equal(w.state().code, 'DECLINED'); await w.ready();
    // Yes: the copy may get an id of its own.
    await w.change('work'); await w.until('the question', () => w.state().state === 'needs-user');
    await manager.write(w.terminal.id, '1', { deliveryId: randomUUID() }); await w.over('done'); await w.ready(); await w.ask('좋아요');
    const saved = JSON.parse(fs.readFileSync(path.join(w.root, 'switches.json'), 'utf8')).switches.at(-1);
    assert.equal(saved.to.file, w.transcripts('work')[0], 'the transcript it really writes');
  },
  async 'the app restarts in between: nothing is typed, the change is completed or offered to be undone'() {
    const w = await world('restart', { odd: { work: { question: 'account' } } });
    await w.change('work'); await w.until('the question', () => w.state().state === 'needs-user');
    const count = w.runs().length;
    w.restart(); await w.until('still asked', () => w.state()?.state === 'needs-user');
    await manager.write(w.terminal.id, '1', { deliveryId: randomUUID() }); await w.over('done');
    assert.equal(w.runs().length, count, 'the running Claude was only looked at');
    // The Claude is gone when the app is back.
    await w.change('standard'); w.restart(); const record = w.app.switches.store.all().at(-1);
    Object.assign(record, { state: 'launching', restored: true }); await w.until('Claude', () => w.member.providerPid && w.text.includes('auto mode on'));
    // Nothing was sent on the other account, so the first conversation itself goes on.
    await w.over('undone');
    w.set('work', { question: 'account' }); await w.change('work'); await w.until('the question', () => w.state().state === 'needs-user'); w.restart(); await w.tick();
    await manager.write(w.terminal.id, '2', { deliveryId: randomUUID() }); await w.over('failed');
    assert.deepEqual([w.state().code, w.state().reopen], ['APP_RESTARTED', true]);
  },
};

(async () => {
  const only = process.argv[2], names = Object.keys(scenarios).filter(name => !only || name.includes(only)), failed = [];
  // Each has a home, a shell and an app of its own.
  const queue = [...names];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const name = queue.shift(), at = Date.now();
      try { await scenarios[name](); console.log(`PASS account switch: ${name} (${Date.now() - at} ms)`); }
      catch (error) { failed.push(name); console.error(`FAIL account switch: ${name}\n${error.stack}`); }
    }
  }));
  await manager.dispose(); fs.rmSync(base, { recursive: true, force: true });
  process.exit(failed.length ? 1 : 0);
})();
