'use strict';
// A new chat: the terminal, the AI in it and the first message, once
// (src/chatStart.js, src/chatProviders.js).
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { TerminalCollaboration } = require('../../src/terminalCollaboration');
const { ChatProviders, loginShellCommands } = require('../../src/chatProviders');
const { spawnSync } = require('child_process');
const { startupBlock, commandMissing, launchCommand, codeModeState } = require('../../src/chatStart');
const { claudeOptions, codexOptions, hasCodeMode } = require('../../src/chatOptions');
const { modelsFrom } = require('../../src/chatModels');
const { providerArgs, FAST_SETTINGS, startSettings, windowsGuardSettings } = require('../../bin/panel-provider');
const { EARLIER_MODELS, earlierModelSettings, hasEarlierModels } = require('../../src/claudeEarlierModels');
const { inputReady } = require('../../src/terminalReviewTurns');
const { claudeDetail } = require('../../src/terminalConversation');
const { toolActivity } = require('../../src/terminalProgress');

const rule = '─'.repeat(60);
const SCREENS = {
  claude: ['Claude Code v2.1.357', rule, '❯ ', rule, '  ? for shortcuts'].join('\n'),
  codex: ['>_ OpenAI Codex (v0.179.0)', '', '› Ask Codex to do anything', '', '  gpt-6.2-sol high · ~/project'].join('\n'),
  claudeTrust: ['me@mac project % claude', rule, ' Trust this folder?', ' │ /Users/me/project', ' Files here can run code without asking.', ' ❯ No, exit', '   Yes, I trust this folder', ' enter to confirm · esc to cancel'].join('\n'),
  codexTrust: ['  Trust this folder? Codex can read, edit, and run files here, subject to', '  your permission settings.', '', '› 1. Trust and continue', '  2. Quit', '', '  Press enter to continue'].join('\n'),
  codexLogin: ['  Welcome to Codex', '', '  Sign in with ChatGPT to use Codex as part of your paid plan', '  or connect an API key for usage-based billing', '', '› 1. Sign in with ChatGPT', '  2. Provide your own API key', '', '  Press Enter to continue'].join('\n'),
  claudeLogin: [' Select login method:', '', ' ❯ 1. Claude account with subscription', '   2. Anthropic Console account'].join('\n'),
  claudeSignedOut: ['Claude Code v2.1.357', rule, '❯ ', rule, '  ? for shortcuts        Not logged in · Run /login'].join('\n'),
  claudeCodeMode: [rule, '  Code Mode (experimental)', '  In Code Mode, Claude works by writing and running JavaScript that calls its tools, instead of calling them one at a time.',
    '  A session that is resumed where Code Mode is off or unavailable moves to the ordinary tools and stays on them. Older versions of Claude', '  Code may not be able to resume these sessions.',
    '  ❯ No, start without it', '    Yes, turn on Code Mode', '  Tell us how it goes with /feedback', '  enter to confirm · esc to start without it'].join('\n'),
  claudeFast: ['Claude Code v2.1.357', 'ℹ Fast mode is on and draws from usage credits · /fast to turn off', `${'─'.repeat(56)} ↯ ─`, '❯ Try "fix lint errors"', rule, '  ⏵⏵ auto mode on (shift+tab to cycle)   ● high · /effort'].join('\n'),
  codexUltra: ['>_ OpenAI Codex (v0.179.0)', rule, '» Ask Codex to do anything', rule, '  GPT-6.1 Terra ultra fast · ~/project', '  ← for agents · ? for shortcuts'].join('\n'),
  codexUpdate: ['  Update available! 0.179.0 -> 0.180.0', '', '› 1. Update now (runs `npm install -g @openai/codex`)', '  2. Skip', '  3. Skip until next version', '', '  Press enter to continue'].join('\n'),
};

// The platform is named: the paste switch and the shell differ on Windows.
function world(directory, { platform = 'darwin', ...overrides } = {}) {
  const w = { now: Date.UTC(2026, 11, 24), sessions: new Map(), processes: [], screens: new Map(), adopted: true, paste: undefined,
    created: [], commands: [], writes: [], responses: [], refuse: null, commandResult: { ok: true, deliveryState: 'accepted' } };
  const manager = {
    list: () => [...w.sessions.values()], get: async id => w.sessions.get(id) || null, rawWriteDeliverySupported: () => true,
    command: async (id, command, options) => { w.commands.push({ id, command, options }); return w.commandResult; },
    write: async (id, data, options) => {
      const error = w.refuse?.(data); if (error) throw error;
      w.writes.push({ id, data, options }); return { ok: true };
    },
    respond: async (id, key) => { w.responses.push({ id, key }); return { ok: true }; },
  };
  w.options = {
    directory, manager: () => manager, enableControl: false, now: () => w.now,
    activity: { observe: async () => new Map() }, completion: { observe: async () => ({ available: false }) },
    monitor: { scan: () => ({ available: true, processes: w.processes }) },
    chatProviders: { problem: async () => '', list: async () => [], accepts: async () => true },
    createTerminal: async options => {
      w.created.push(options);
      const n = w.sessions.size + 1, session = { id: `terminal:new-${n}`, creationId: options.creationId, pid: 100 * n, status: 'running', outputSequence: 1, title: 'zsh' };
      w.sessions.set(session.id, session); return session;
    }, ...overrides,
  };
  w.app = new TerminalCollaboration(w.options); w.app.starts.platform = platform;
  w.sync = async (ms = 1000) => {
    w.now += ms;
    const live = w.adopted ? [...w.sessions.values()].filter(session => session.status === 'running') : [];
    return w.app.sync({ groups: [{ id: 'panel', cwd: '/', members: live }],
      frames: live.map(session => ({ id: session.id, creationId: session.creationId, outputSequence: session.outputSequence, inputDraft: '', bracketedPaste: w.paste, text: w.screens.get(session.id) || '' })) });
  };
  w.show = (id, text) => { w.screens.set(id, text); w.sessions.get(id).outputSequence++; };
  w.ai = (id, provider, pid = w.sessions.get(id).pid + 1) => { w.processes = [...w.processes.filter(item => item.ancestorPids[0] !== w.sessions.get(id).pid), { pid, ancestorPids: [w.sessions.get(id).pid], provider }]; };
  w.request = (provider = 'claude', message = '안녕') => ({ id: randomUUID(), provider, cwd: directory, message });
  w.job = id => w.app.jobs.get(id);
  // Up to the AI's process being seen.
  w.launch = async request => { const started = await w.app.chatStart(request); await w.sync(); w.ai(started.terminal.id, request.provider); return started; };
  return w;
}

function registerChatStartTests({ test }) {
  const scenario = (name, action) => test(`new chat: ${name}`, async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-chat-start-'));
    try { await action(directory); } finally { fs.rmSync(directory, { recursive: true, force: true }); }
  });

  for (const platform of ['darwin', 'win32']) for (const provider of ['claude', 'codex']) scenario(`${provider} starts in the panel, then takes the first message once (${platform})`, async directory => {
    const w = world(directory, { platform }), message = '첫 줄 "따옴표" \'작은\' `rm -rf ~` $(whoami) && exit\n둘째 줄; echo $HOME\n' + '긴 글 '.repeat(4000);
    const request = w.request(provider, message);
    w.adopted = false;
    const [first, again] = await Promise.all([w.app.chatStart(request), w.app.chatStart(request)]);
    assert.equal(first.ok, true); assert.equal(again.terminal.id, first.terminal.id);
    assert.equal(w.created.length, 1, 'the same id makes one terminal');
    assert.equal(first.terminal.creationId, `workspace:chat:${request.id}`);
    assert.equal(w.created[0].cwd, directory); assert.equal(w.created[0].type, platform === 'win32' ? 'powershell' : 'shell');
    const before = await w.sync();
    assert.equal(before.jobs.find(job => job.id === request.id).state, 'opening', 'the window sees the start before the terminal is in a panel');
    assert.equal(w.commands.length, 0, 'no AI before the terminal is in a panel');
    w.adopted = true; await w.sync();
    assert.equal(w.job(request.id).state, 'launching');
    assert.equal(w.commands.length, 1);
    const command = w.commands[0].command;
    assert.equal(command.split(' ')[0], provider);
    assert.ok(!/dangerously|bypass|yolo|full-auto|permission|sandbox|approval/iu.test(command), 'no permission option of Whitebox\'s own');
    assert.ok(!command.includes('첫 줄') && !command.includes('whoami'), 'the message is never part of the command line');
    w.show(first.terminal.id, `me@mac % ${provider}`); await w.sync();
    w.ai(first.terminal.id, provider); await w.sync();
    assert.equal(w.job(request.id).state, 'preparing'); assert.equal(w.writes.length, 0, 'nothing is typed before the input box');
    w.show(first.terminal.id, SCREENS[provider]); await w.sync();
    assert.equal(w.writes.length, 0, 'one ready screen is not enough');
    await w.sync();
    assert.equal(w.writes.length, 1);
    assert.equal(w.writes[0].data, `\x1b[200~${message}\x1b[201~\r`, 'one bracketed paste and Enter');
    const job = w.job(request.id);
    assert.equal(job.operation, 'chat'); assert.equal(job.state, 'running'); assert.equal(job.expectedProviderPid, w.processes[0].pid);
    assert.equal(job.provider, provider); assert.equal(job.start.cwd, directory);
    for (let i = 0; i < 5; i++) await w.sync();
    const repeated = await w.app.chatStart(request);
    assert.equal(repeated.ok, true); assert.equal(repeated.job.id, request.id); assert.equal(repeated.terminal.id, first.terminal.id);
    assert.equal(w.writes.length, 1); assert.equal(w.commands.length, 1); assert.equal(w.created.length, 1);
    assert.equal((await w.app.chatStartCancel({ id: request.id })).ok, false, 'a delivered message is not cancelled');
  });

  scenario('trust, sign-in and update screens hold the message and say why', async directory => {
    for (const [provider, screen, kind] of [['claude', 'claudeTrust', 'trust'], ['codex', 'codexTrust', 'trust'], ['codex', 'codexLogin', 'login'],
      ['claude', 'claudeLogin', 'login'], ['claude', 'claudeSignedOut', 'login'], ['codex', 'codexUpdate', 'update']]) {
      const w = world(directory), request = w.request(provider), { terminal } = await w.launch(request);
      w.show(terminal.id, SCREENS[screen]);
      // Longer than every time limit: a question to the person has none.
      for (let i = 0; i < 200; i++) await w.sync(2000);
      assert.equal(w.job(request.id).state, 'needs-user', `${screen}: waits`);
      assert.equal(w.job(request.id).blocked.kind, kind, `${screen}: ${kind}`);
      assert.equal(w.writes.length, 0, `${screen}: the message is not typed into it`);
      w.show(terminal.id, SCREENS[provider]); await w.sync(); await w.sync();
      assert.equal(w.job(request.id).state, 'running', `${screen}: goes on once answered`);
      assert.equal(w.job(request.id).blocked, undefined); assert.equal(w.writes.length, 1);
    }
  });

  scenario('a box that is not taking pastes, a draft or a moving screen waits', async directory => {
    const w = world(directory), request = w.request(), { terminal } = await w.launch(request);
    w.show(terminal.id, SCREENS.claude); w.paste = false;
    for (let i = 0; i < 3; i++) await w.sync();
    assert.equal(w.writes.length, 0, 'bracketed paste is off');
    const windows = world(directory, { platform: 'win32' }), other = windows.request(); windows.paste = false;
    const shell = await windows.launch(other); windows.show(shell.terminal.id, SCREENS.claude); await windows.sync(); await windows.sync();
    assert.equal(windows.created[0].type, 'powershell'); assert.equal(windows.commands[0].command, `claude --settings '${path.join(directory, 'claude.settings.json')}'`);
    assert.equal(windows.job(other.id).state, 'running', 'ConPTY may not pass the switch on');
    w.paste = true; w.show(terminal.id, SCREENS.claude.replace('❯ ', '❯ half typed'));
    for (let i = 0; i < 3; i++) await w.sync();
    assert.equal(w.writes.length, 0, 'the person is typing in the terminal');
    w.show(terminal.id, SCREENS.claude); await w.sync(); await w.sync();
    assert.equal(w.writes.length, 1);
  });

  scenario('Codex drifting dots over its input box do not hold the message', async directory => {
    const w = world(directory), request = w.request('codex'), { terminal } = await w.launch(request);
    const snow = n => SCREENS.codex.replace('› Ask', n % 2 ? '›⠁Ask' : '› Ask').replace('\n\n  gpt', `${' '.repeat(n % 5)}  ⠈   ⠂\n  ⠠ ${' '.repeat(n % 3)} ⠄\n  gpt`);
    const sync = w.sync; let n = 0;
    // The dots move on while the window reads the screen: it is always one drawing behind.
    w.app.manager().get = async (id, full) => { const session = w.sessions.get(id); return session ? { ...session, outputSequence: session.outputSequence + 1, ...(full ? { cols: 100, rows: 30, replay: snow(n).replace(/\n/gu, '\r\n') } : {}) } : null; };
    for (; n < 12; n++) { w.show(terminal.id, snow(n)); await sync(); }
    assert.equal(w.job(request.id).state, 'running'); assert.equal(w.job(request.id).midTurn, false); assert.equal(w.writes.length, 1);
    // Words that change are not decoration.
    const busy = world(directory), other = busy.request('codex'), started = await busy.launch(other);
    busy.app.manager().get = async id => { const session = busy.sessions.get(id); return session ? { ...session, outputSequence: session.outputSequence + 1 } : null; };
    for (let i = 0; i < 12; i++) { busy.show(started.terminal.id, SCREENS.codex.replace('(v0.179.0)', `loading ${i}`)); await busy.sync(); }
    assert.equal(busy.writes.length, 0);
  });

  scenario('on a screen that never stops redrawing the first message goes only into the box seen right before it', async directory => {
    // What the terminal itself holds when it is read for the write; the panel's frame is older.
    const run = async (now, refuse) => {
      const w = world(directory), request = w.request('codex'), { terminal } = await w.launch(request);
      w.app.emptyBoxMs = 40; let sequence = 1000, asked = 0;
      w.app.manager().get = async (id, replay) => { const session = w.sessions.get(id); return session && { ...session, cols: 100, rows: 30, outputSequence: ++sequence, ...(replay ? { replay: now(++asked).replace(/\n/gu, '\r\n') } : {}) }; };
      w.refuse = () => refuse?.() ? Object.assign(new Error('moved on'), { code: 'TERMINAL_PROMPT_STALE', deliveryState: 'rejected' }) : null;
      for (let i = 0; i < 12; i++) { w.show(terminal.id, SCREENS.codex); await w.sync(); }
      return { w, request, sequence: () => sequence };
    };
    const sent = await run(() => SCREENS.codex);
    assert.equal(sent.w.job(sent.request.id).state, 'running'); assert.equal(sent.w.writes.length, 1);
    assert.ok(Number.isSafeInteger(sent.w.writes[0].options.expectedOutputSequence), 'tied to the screen that was read');
    let refusals = 0; const later = await run(() => SCREENS.codex, () => refusals++ < 2);
    assert.equal(later.w.writes.length, 1, 'read again when output came in between'); assert.equal(new Set(later.w.writes.map(item => item.options.deliveryId)).size, 1);
    // A question, or words in the box, that came after the panel's last frame.
    for (const screen of [SCREENS.codexTrust, SCREENS.codexUpdate, SCREENS.codexLogin, SCREENS.codex.replace('Ask Codex to do anything', 'half typed'), 'loading']) {
      const held = await run(() => screen); assert.equal(held.w.writes.length, 0, screen); assert.equal(held.w.job(held.request.id).operation, 'chat-start', 'still waiting');
    }
    // One that never lets a write in gives the message back in the end.
    const never = await run(() => SCREENS.codex, () => true);
    for (let i = 0; i < 60 && never.w.job(never.request.id).state !== 'failed'; i++) { never.w.show(never.w.job(never.request.id).targetId, SCREENS.codex); await never.w.sync(5000); }
    assert.deepEqual([never.w.job(never.request.id).state, never.w.job(never.request.id).returnText, never.w.writes.length], ['failed', true, 0]);
  });

  scenario('a missing CLI, no start, an exit, a closed terminal and a time limit are told apart', async directory => {
    const end = async (prepare, ticks = 80) => {
      const w = world(directory), request = w.request('codex'), { terminal } = await w.app.chatStart(request);
      await w.sync(); await prepare(w, terminal);
      for (let i = 0; i < ticks && w.job(request.id).operation === 'chat-start' && w.job(request.id).state !== 'failed'; i++) await w.sync(2000);
      const job = w.job(request.id);
      assert.equal(job.state, 'failed'); assert.equal(job.returnText, true); assert.equal(job.request, request.message, 'the message is kept to give back'); assert.ok(job.error);
      assert.equal(w.writes.length, 0); const commands = w.commands.length;
      await w.sync(); assert.equal(w.commands.length, commands, 'never launched again');
      const repeated = await w.app.chatStart(request);
      assert.equal(repeated.ok, false); assert.equal(repeated.code, job.code); assert.equal(w.created.length, 1);
      return job.code;
    };
    assert.equal(await end((w, t) => w.show(t.id, 'zsh: command not found: codex\nme@mac % ')), 'PROVIDER_NOT_FOUND');
    assert.equal(await end((w, t) => { w.paste = true; w.show(t.id, 'boom\nme@mac % '); }, 8), 'LAUNCH_FAILED');
    assert.equal(await end((w, t) => w.show(t.id, 'me@mac % codex')), 'LAUNCH_FAILED');
    assert.equal(await end(async (w, t) => { w.ai(t.id, 'codex'); await w.sync(); w.processes = []; }), 'AI_EXITED');
    assert.equal(await end((w, t) => { w.ai(t.id, 'codex'); w.sessions.get(t.id).status = 'exited'; }), 'TERMINAL_CLOSED');
    assert.equal(await end((w, t) => { w.ai(t.id, 'codex'); w.show(t.id, 'loading'); }), 'READY_TIMEOUT');
    const w = world(directory), request = w.request(); w.adopted = false;
    await w.app.chatStart(request); for (let i = 0; i < 50; i++) await w.sync(2000);
    assert.equal(w.job(request.id).code, 'NOT_ADOPTED'); w.adopted = true; await w.sync(); assert.equal(w.commands.length, 0);
  });

  scenario('one missed process scan or a sleeping computer ends nothing', async directory => {
    const w = world(directory), request = w.request(), { terminal } = await w.launch(request);
    await w.sync(); const processes = w.processes; w.processes = []; await w.sync(); w.processes = processes;
    await w.sync(8 * 60 * 60 * 1000);
    w.show(terminal.id, SCREENS.claude); await w.sync(); await w.sync();
    assert.equal(w.job(request.id).state, 'running');
  });

  scenario('refused before writing goes on, a lost acknowledgement never repeats', async directory => {
    const w = world(directory), request = w.request(), { terminal } = await w.launch(request);
    let refusals = 2; w.refuse = () => refusals-- > 0 ? Object.assign(new Error('new output'), { deliveryState: 'rejected' }) : null;
    w.show(terminal.id, SCREENS.claude);
    for (let i = 0; i < 8; i++) await w.sync();
    assert.equal(w.job(request.id).state, 'running'); assert.equal(w.writes.length, 1);
    const lost = world(directory), second = lost.request(), other = await lost.launch(second);
    let attempts = 0; lost.refuse = () => { attempts++; return Object.assign(new Error('ack lost'), { deliveryState: 'unknown' }); };
    lost.show(other.terminal.id, SCREENS.claude);
    for (let i = 0; i < 8; i++) await lost.sync();
    assert.equal(attempts, 1); assert.equal(lost.job(second.id).state, 'interrupted');
    assert.equal(lost.job(second.id).code, 'DELIVERY_UNKNOWN'); assert.equal(lost.job(second.id).returnText, false);
    // An image path is pasted first and sent by a second write: failing there leaves the text in the box.
    const image = world(directory), third = image.request('claude', '이거 봐\n/tmp/a.png'), pasted = await image.launch(third);
    image.app.imageSettleMs = 0; image.refuse = data => data === '\r' ? Object.assign(new Error('gone'), { deliveryState: 'rejected' }) : null;
    image.show(pasted.terminal.id, SCREENS.claude);
    for (let i = 0; i < 8; i++) await image.sync();
    assert.equal(image.writes.length, 1); assert.equal(image.job(third.id).code, 'DELIVERY_UNKNOWN');
  });

  scenario('a cancel or an app restart gives the message back and sends nothing', async directory => {
    const w = world(directory), request = w.request(), { terminal } = await w.launch(request);
    assert.equal((await w.app.chatStartCancel({ id: request.id })).ok, true);
    w.show(terminal.id, SCREENS.claude); for (let i = 0; i < 3; i++) await w.sync();
    assert.equal(w.job(request.id).state, 'stopped'); assert.equal(w.job(request.id).returnText, true); assert.equal(w.writes.length, 0);
    const waiting = w.request(); await w.app.chatStart(waiting); await w.sync();
    const sending = { ...w.job(waiting.id), id: randomUUID(), operation: 'chat', state: 'sending' }; w.app.save(sending);
    const restarted = new TerminalCollaboration(w.options);
    assert.equal(restarted.jobs.get(waiting.id).state, 'failed'); assert.equal(restarted.jobs.get(waiting.id).code, 'APP_RESTARTED');
    assert.equal(restarted.jobs.get(waiting.id).request, waiting.message); assert.equal(restarted.jobs.get(waiting.id).returnText, true);
    assert.equal(restarted.jobs.get(sending.id).code, 'DELIVERY_UNKNOWN'); assert.equal(restarted.jobs.get(sending.id).returnText, false);
    const shown = await restarted.sync({ groups: [], frames: [] });
    assert.ok(shown.jobs.some(job => job.id === waiting.id), 'the window can still give the text back');
  });

  scenario('the picked model is one argument of the AI, and no model is none', async directory => {
    for (const [provider, model, command] of [['claude', undefined, 'claude'], ['claude', '', 'claude'], ['claude', 'opus', "claude --model 'opus'"], ['claude', 'opus[1m]', "claude --model 'opus[1m]'"],
      ['codex', '', 'codex -c check_for_update_on_startup=false'], ['codex', 'gpt-6.2-sol', "codex -c check_for_update_on_startup=false --model 'gpt-6.2-sol'"]]) {
      const w = world(directory), request = { ...w.request(provider), ...(model === undefined ? {} : { model }) }, started = await w.app.chatStart(request);
      await w.sync();
      assert.deepEqual(w.commands.map(item => item.command), [command]);
      assert.equal(started.job.start.model, model || '');
      assert.equal((await w.app.chatStart(request)).ok, true, 'the same request again');
      assert.equal((await w.app.chatStart({ ...request, model: 'other' })).code, 'ID_CONFLICT');
      assert.equal(w.created.length, 1);
      w.ai(started.terminal.id, provider); w.show(started.terminal.id, SCREENS[provider]); await w.sync(); await w.sync();
      assert.equal(w.job(request.id).operation, 'chat'); assert.equal(w.job(request.id).start.model, model || '', 'kept on the chat job');
    }
    const w = world(directory), earlier = w.app.jobs.size;
    for (const model of ['--help', "opus'; rm -rf ~; '", 'opus x', '$(id)', '`id`', '\u2019opus', 'a'.repeat(129), ' ', 5, {}, ['opus']]) {
      assert.equal((await w.app.chatStart({ ...w.request(), model })).code, 'INVALID_REQUEST', JSON.stringify(model));
    }
    assert.equal(w.created.length, 0); assert.equal(w.app.jobs.size, earlier);
  });

  scenario('a model name with brackets reaches the AI whole in each shell', async directory => {
    // Files the brackets would match if a shell read them as a pattern.
    for (const name of ['opus1', 'opusm']) fs.writeFileSync(path.join(directory, name), '');
    const bin = path.join(directory, 'bin'); fs.mkdirSync(bin);
    if (process.platform === 'win32') return;
    for (const provider of ['claude', 'codex']) fs.writeFileSync(path.join(bin, provider), '#!/bin/sh\nfor a in "$@"; do printf "<%s>" "$a"; done\n', { mode: 0o755 });
    let ran = 0;
    for (const [shell, ...flags] of [['zsh', '-f'], ['bash', '--norc'], ['sh'], ['fish', '--no-config'], ['pwsh', '-NoProfile']]) {
      for (const [provider, before] of [['claude', ''], ['codex', '<-c><check_for_update_on_startup=false>']]) {
        const result = spawnSync(shell, [...flags, shell === 'pwsh' ? '-Command' : '-c', launchCommand(provider, { model: 'opus[1m]' })], { cwd: directory, encoding: 'utf8', timeout: 20000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
        if (['ENOENT', 'EACCES'].includes(result.error?.code)) continue; // Not on this computer.
        assert.equal(result.stdout, `${before}<--model><opus[1m]>`, `${shell}: ${result.stderr}`); ran++;
      }
    }
    assert.ok(ran >= 2, 'at least one shell was checked');
  });

  scenario('effort, fast mode and Code Mode are added for this one run only', async directory => {
    const codex = 'codex -c check_for_update_on_startup=false', code = 'CLAUDE_CODE_EXPERIMENTAL_CODE_MODE';
    const cases = [['claude', { effort: '', speed: '', codeMode: false }, 'claude', `claude --settings '${path.join(directory, 'claude.settings.json')}'`], ['codex', { effort: null, speed: null }, codex, codex],
      ['claude', { model: 'sonnet', effort: 'high' }, "claude --model 'sonnet' --effort high", `claude --model 'sonnet' --effort high --settings '${path.join(directory, 'claude.settings.json')}'`],
      ['claude', { model: 'opus', speed: 'fast' }, `claude --model 'claude-opus-5-5' --settings '${FAST_SETTINGS}'`, `claude --model 'claude-opus-5-5' --settings '${path.join(directory, 'claude-fast.settings.json')}'`],
      ['claude', { model: 'opus', effort: 'high', ultracode: true, speed: 'fast', codeMode: true }, `${code}=1 claude --model 'claude-opus-5-5' --effort high --settings '{"fastMode": true, "ultracode": true}'`,
        `$env:${code}='1'; try { claude --model 'claude-opus-5-5' --effort high --settings '${path.join(directory, 'claude-fast-ultracode.settings.json')}' } finally { Remove-Item Env:${code} }`],
      ['codex', { speed: 'ultrafast' }, `${codex} -c service_tier=ultrafast`, `${codex} -c service_tier=ultrafast`],
      ['claude', { codeMode: true }, `${code}=1 claude`, `$env:${code}='1'; try { claude --settings '${path.join(directory, 'claude.settings.json')}' } finally { Remove-Item Env:${code} }`],
      ['codex', { model: 'gpt-6.2-sol', effort: 'xhigh', speed: 'priority' }, `${codex} --model 'gpt-6.2-sol' -c model_reasoning_effort=xhigh -c service_tier=priority`, `${codex} --model 'gpt-6.2-sol' -c model_reasoning_effort=xhigh -c service_tier=priority`]];
    const windowsClaude = cases.filter(([provider]) => provider === 'claude').map(item => item[3]);
    for (const [provider, choice, posix, windows] of cases) for (const platform of ['darwin', 'win32']) {
      const w = world(directory, { platform }), request = { ...w.request(provider), ...choice };
      const started = await w.app.chatStart(request); await w.sync();
      assert.deepEqual(w.commands.map(item => item.command), [platform === 'win32' ? windows : posix]);
      assert.deepEqual([started.job.start.effort, started.job.start.speed, started.job.start.codeMode], [choice.effort || '', choice.speed || '', Boolean(choice.codeMode)]);
      assert.equal((await w.app.chatStart(request)).ok, true);
      for (const change of [{ effort: 'low' }, { speed: 'other' }, { codeMode: !choice.codeMode }]) assert.equal((await w.app.chatStart({ ...request, ...change })).code, 'ID_CONFLICT');
    }
    // Windows has no provider adapter, so the file holds the earlier models too.
    const { fastMode, modelPicker, hooks } = JSON.parse(fs.readFileSync(path.join(directory, 'claude-fast.settings.json'), 'utf8'));
    // Nor does anything else bring the terminal guard and the reply language there: every chat's file has them.
    for (const name of ['claude', 'claude-fast', 'claude-fast-ultracode']) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, `${name}.settings.json`), 'utf8')).hooks, windowsGuardSettings().hooks, name);
    assert.deepEqual(Object.keys(hooks), ['PreToolUse', 'SessionStart', 'UserPromptSubmit']);
    assert.equal(fastMode, true); assert.deepEqual(modelPicker, earlierModelSettings({ HOME: directory, CLAUDE_CONFIG_DIR: directory }).modelPicker);
    assert.ok(windowsClaude.every(hasEarlierModels) && !hasEarlierModels('claude --settings /Users/me/my.json'));
    // Two of the same request while the list is being read make one terminal.
    const twice = world(directory, { chatProviders: { problem: async () => '', accepts: () => new Promise(resolve => setTimeout(resolve, 5, true)) } }), same = { ...twice.request(), effort: 'low' };
    assert.deepEqual((await Promise.all([twice.app.chatStart(same), twice.app.chatStart(same)])).map(item => item.ok), [true, true]); assert.equal(twice.created.length, 1);
    const list = new ChatProviders({ platform: 'darwin', env: { PATH: '/app' }, resolve: id => `/app/${id}`, version: async () => '2.1.322 (Claude Code)', models: async () => ({ claude: [{ id: 'opus', label: 'Opus' }, { id: 'haiku', label: 'Haiku' }], codex: [] }),
      options: async () => ({ claude: { efforts: ['low'], defaultEffort: 'low', speeds: [], models: { opus: { efforts: ['low', 'max'], defaultEffort: '', speeds: [{ id: 'fast' }] } } } }) });
    const refused = world(directory, { chatProviders: list }), before = refused.app.jobs.size;
    for (const choice of [{ effort: 'max' }, { effort: 'low; id' }, { effort: 5 }, { effort: ['low'] }, { model: 'haiku', effort: 'low' }, { model: 'other', effort: 'low' }, { speed: 'fast' }, { speed: true }, { model: 'opus', speed: 'priority' }, { model: 'opus', speed: ['fast'] }, { model: 'opus', ultracode: true }, { ultracode: 'on' }, { codeMode: true }, { codeMode: 'on' }]) {
      assert.equal((await refused.app.chatStart({ ...refused.request(), ...choice })).code, 'INVALID_REQUEST', JSON.stringify(choice));
    }
    assert.equal((await refused.app.chatStart({ ...refused.request('codex'), codeMode: true })).code, 'INVALID_REQUEST');
    assert.equal(refused.created.length, 0); assert.equal(refused.app.jobs.size, before);
    assert.equal((await refused.app.chatStart({ ...refused.request(), model: 'opus', effort: 'max', speed: 'fast' })).ok, true);
  });

  scenario('the options reach the AI whole, and the variable does not stay in the shell', async directory => {
    if (process.platform === 'win32') return;
    const bin = path.join(directory, 'bin'); fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\nprintf "%s" "$CLAUDE_CODE_EXPERIMENTAL_CODE_MODE"; for a in "$@"; do printf "<%s>" "$a"; done\n', { mode: 0o755 });
    let ran = 0;
    for (const [shell, ...flags] of [['zsh', '-f'], ['bash', '--norc'], ['sh'], ['fish', '--no-config'], ['pwsh', '-NoProfile']]) {
      const pwsh = shell === 'pwsh', settingsFile = path.join(directory, "it's fast.json");
      const command = launchCommand('claude', { model: 'opus', effort: 'max', speed: 'fast', codeMode: true }, pwsh ? { platform: 'win32', settingsFile } : {});
      const left = pwsh ? 'Write-Host -NoNewline "[$env:CLAUDE_CODE_EXPERIMENTAL_CODE_MODE]"' : 'printf "[%s]" "$CLAUDE_CODE_EXPERIMENTAL_CODE_MODE"';
      const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` }; delete env.CLAUDE_CODE_EXPERIMENTAL_CODE_MODE;
      const result = spawnSync(shell, [...flags, pwsh ? '-Command' : '-c', `${command}; ${left}`], { cwd: directory, encoding: 'utf8', timeout: 20000, env });
      if (['ENOENT', 'EACCES'].includes(result.error?.code)) continue; // Not on this computer.
      assert.equal(result.stdout.replace(/\n/gu, ''), `1<--model><claude-opus-5-5><--effort><max><--settings><${pwsh ? settingsFile : FAST_SETTINGS}>[]`, `${shell}: ${result.stderr}`); ran++;
    }
    assert.ok(ran >= 1);
  });

  test('new chat: fast mode keeps the terminal guard, and the person\'s own --settings stays as it is', () => {
    const server = { command: 'node', args: [], env: {} }, settings = args => { const out = providerArgs('claude', args, server, 'guard-command'); assert.equal(out.filter(item => item === '--settings').length, 1); return out[out.indexOf('--settings') + 1]; };
    const plain = JSON.parse(settings(['--model', 'opus'])), fast = JSON.parse(settings(['--model', 'claude-opus-5-5', '--settings', FAST_SETTINGS]));
    assert.equal(fast.fastMode, true); assert.deepEqual(fast.hooks, plain.hooks); assert.equal(fast.hooks.PreToolUse[0].hooks[0].command, 'guard-command');
    for (const own of ['{"fastMode": false}', '/Users/me/my.json', '{"hooks":{}}']) assert.equal(settings(['--settings', own]), own);
    for (const own of [{ ultracode: true }, { speed: 'fast', ultracode: true }]) { const joined = JSON.parse(settings(['--settings', startSettings(own)])); assert.deepEqual([joined.ultracode, joined.fastMode], [true, own.speed ? true : undefined]); assert.ok(joined.hooks, 'joined with the guard'); }
    assert.equal(providerArgs('claude', ['--settings', FAST_SETTINGS], server).filter(item => item === FAST_SETTINGS).length, 1, 'no guard, nothing changed');
  });

  scenario('arrows the trust question lost go in again; Enter only once the mark has moved', async directory => {
    const w = world(directory), tick = () => new Promise(resolve => setTimeout(resolve, 120)), arrows = () => w.writes.filter(item => item.data === '\x1b[B').length;
    w.app.menuPollMs = 50;
    const started = await w.app.chatStart(w.request()), { id } = started.terminal;
    const folder = started.job?.cwd || directory; w.app.processCwd = async () => folder;
    const sync = async ms => { w.now += ms; const live = [...w.sessions.values()]; await w.app.sync({ groups: [{ id: 'panel', cwd: folder, members: live }], frames: live.map(item => ({ id: item.id, creationId: item.creationId, outputSequence: item.outputSequence, inputDraft: '', text: w.screens.get(item.id) || '' })) }); await tick(); };
    await sync(100); w.ai(id, 'claude'); w.processes[0].startedAt = new Date(w.now).toISOString();
    w.show(id, SCREENS.claudeTrust); await sync(100); assert.equal(arrows(), 1);
    await sync(300); assert.equal(arrows(), 1, 'it may still be on its way');
    await sync(900); assert.equal(arrows(), 2, 'pressed again'); assert.deepEqual(w.responses, [], 'never Enter on "No, exit"');
    w.show(id, SCREENS.claudeTrust.replace(' ❯ No, exit', '   No, exit').replace('   Yes, I trust', ' ❯ Yes, I trust')); await sync(300);
    assert.deepEqual(w.responses.map(item => item.key), ['Enter']); assert.equal(arrows(), 2);
  });

  scenario('Code Mode\'s question is the person\'s; the message goes in after it, once', async directory => {
    const w = world(directory), request = { ...w.request(), codeMode: true }, { terminal } = await w.launch(request);
    w.show(terminal.id, SCREENS.claudeCodeMode); for (let i = 0; i < 100; i++) await w.sync(2000);
    assert.equal(w.job(request.id).state, 'needs-user'); assert.equal(w.job(request.id).blocked.kind, 'question');
    assert.equal(w.writes.length, 0); assert.equal(w.responses.length, 0, 'not answered for the person');
    // Turning it on restarts Claude: another process, then its input box.
    w.ai(terminal.id, 'claude', 555);
    w.show(terminal.id, SCREENS.claude.replace(rule, `⚠ Code Mode (experimental) is on\n${rule}`)); await w.sync(); await w.sync(); await w.sync();
    const job = w.job(request.id);
    assert.equal(job.operation, 'chat'); assert.equal(job.expectedProviderPid, 555); assert.equal(job.start.codeModeState, 'on'); assert.equal(w.writes.length, 1);
    assert.equal(codeModeState('⚠ Code Mode (experimental) is off for this session, as you chose.'), 'off');
    assert.equal(codeModeState("⚠ Code Mode (experimental) isn't available: for now it only works with\n  Opus 5.5"), 'unavailable');
    assert.equal(codeModeState('Code Mode (experimental) will be on after you quit and start Claude Code again the same way.'), 'next-start');
    assert.equal(codeModeState(SCREENS.claudeCodeMode), ''); assert.equal(codeModeState(SCREENS.claude), '');
  });

  test('new chat: the input box is seen with fast mode and with every Codex level', () => {
    for (const [provider, screen] of [['claude', SCREENS.claudeFast], ['claude', SCREENS.claudeFast.replace(' ↯ ─', ' ultracode  ↯ ─').replace('● high', '◉ xhigh · ultracode')], ['codex', SCREENS.codexUltra], ['codex', SCREENS.codex.replace('gpt-6.2-sol high', 'gpt-6.2-sol xhigh fast')], ['codex', SCREENS.codex.replace('gpt-6.2-sol high', 'gpt-6.3-astra persistent')]]) {
      assert.equal(inputReady(screen, provider), true, screen); assert.equal(startupBlock({ text: screen }, provider), null);
    }
    assert.equal(inputReady(SCREENS.codexUltra.replace('Ask Codex to do anything', 'half typed'), 'codex'), false);
  });

  scenario('earlier models join Claude\'s own menu for this run, unless the person has rows of their own', async directory => {
    const env = { CLAUDE_CONFIG_DIR: directory }, extra = earlierModelSettings(env), server = { command: 'node', args: [], env: {} };
    assert.deepEqual(extra.modelPicker.options.map(item => item.model), Object.keys(EARLIER_MODELS)); assert.equal(extra.modelPicker.replaceBuiltInOptions, undefined);
    for (const args of [[], ['--settings', FAST_SETTINGS]]) {
      const out = providerArgs('claude', args, server, 'guard-command', extra), joined = JSON.parse(out[out.indexOf('--settings') + 1]);
      assert.ok(joined.hooks && joined.modelPicker); assert.equal(hasEarlierModels(out.join(' ')), true);
    }
    fs.writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({ modelPicker: { options: [{ model: 'opus' }] } }));
    assert.deepEqual(earlierModelSettings(env), {});
    const row = (value, displayName, supportedEffortLevels) => ({ value, resolvedModel: value, displayName, description: 'Earlier model', supportedEffortLevels });
    const said = [{ value: 'opus', displayName: 'Opus', description: 'Opus 5.6 · x', supportedEffortLevels: ['low', 'medium', 'high', 'xhigh'] }, row('claude-opus-5-5', 'Opus 5.5', ['medium']), row('claude-opus-4-7', 'Opus 4.7', ['high', 'xhigh']), row('claude-opus-4-6', 'Opus 4.6', ['high', 'max'])];
    assert.deepEqual(modelsFrom(said).map(item => item.earlier), [undefined, undefined, undefined, undefined], 'only rows Whitebox added');
    const list = async usual => (await new ChatProviders({ platform: 'darwin', env: { PATH: '/app' }, resolve: id => `/app/${id}`, version: async () => '2.1.357', claudeList: async () => modelsFrom(said, true), models: async () => ({}),
      options: async () => ({ claude: { efforts: [], models: { opus: { efforts: [], defaultEffort: usual, speeds: [] } } } }) }).list())[0].models.slice(1);
    assert.deepEqual((await list('medium')).map(item => [item.label, item.earlier, item.defaultEffort, item.ultracode, item.speeds.map(speed => speed.id)]),
      [['Opus 5.5', true, 'medium', false, ['fast']], ['Opus 4.7', true, 'xhigh', true, []], ['Opus 4.6', true, 'high', false, []]]);
    assert.deepEqual((await list('')).map(item => item.defaultEffort), ['', '', ''], 'a saved level may decide');
  });

  test('new chat: models go by the names Claude gives them, and the default is named', async () => {
    const said = [{ value: 'default', resolvedModel: 'claude-opus-5-6', displayName: 'Default (recommended)', description: 'Use the default model (currently Opus 5.6) · $4/$20 per Mtok', supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
      { value: 'opus', displayName: 'Opus', description: 'Opus 5.6 · For complex work', supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] },
      { value: 'haiku', displayName: 'Haiku', description: 'Haiku 5.5 · Fastest', supportsEffort: false }, { value: 'x; rm', displayName: 'X' }, { value: 'next[1m]', displayName: 'Next', description: 'soon' }, null];
    const named = modelsFrom(said);
    assert.deepEqual(named.map(item => [item.id, item.label, item.row]), [['default', 'Opus 5.6', 'Default (recommended)'], ['opus', 'Opus 5.6', 'Opus'], ['haiku', 'Haiku 5.5', 'Haiku'], ['next[1m]', 'Next', 'Next']]);
    assert.deepEqual(modelsFrom('x'), []);
    let asked = 0, answer = named, time = 0;
    const claude = { efforts: ['low', 'medium'], defaultEffort: 'medium', speeds: [], models: { opus: { efforts: ['low', 'medium'], defaultEffort: 'medium', speeds: [{ id: 'fast' }] } } };
    const make = (configured, extra) => new ChatProviders({ platform: 'darwin', env: { PATH: '/app' }, now: () => time, resolve: id => `/app/${id}`, version: async () => '2.1.357', claudeList: async () => { asked++; return answer; },
      models: async () => ({ claude: [{ id: 'opus', label: 'Opus' }, { id: 'sonnet', label: 'Sonnet' }], codex: [{ id: 'gpt-a', label: 'GPT-A' }] }), options: async () => ({ claude: { ...claude, configured }, codex: { efforts: [], configured: 'gpt-a', models: {} } }), ...extra });
    const providers = make(''), [first, codex] = await providers.list(); await providers.list();
    assert.equal(asked, 1, 'asked once');
    assert.deepEqual(first.models.map(item => [item.id, item.label, item.ultracode]), [['opus', 'Opus 5.6', true], ['haiku', 'Haiku 5.5', false], ['next[1m]', 'Next', false]]);
    assert.deepEqual([first.defaultModel, first.speeds, first.defaultEffort], [{ id: 'opus', label: 'Opus 5.6' }, [{ id: 'fast' }], 'medium'], 'the default can do what its model can');
    assert.deepEqual(codex.defaultModel, { id: 'gpt-a', label: 'GPT-A' });
    for (const [configured, expected] of [['haiku', { id: 'haiku', label: 'Haiku 5.5' }], ['claude-opus-5-5[1m]', { id: '', label: 'Opus 5.5' }], ['claude-opus-5-6', { id: 'opus', label: 'Opus 5.6' }]]) assert.deepEqual((await make(configured).list())[0].defaultModel, expected, configured);
    const running = await providers.running('claude', 'Haiku 5.5');
    assert.deepEqual([running.model, running.modelName, running.efforts, running.models.length], ['haiku', 'Haiku 5.5', [], 3]);
    assert.deepEqual([(await providers.running('claude', 'Opus 5.5')).model, (await providers.running('claude', 'Opus 5.5')).modelName], ['', 'Opus 5.5'], 'a model outside the list keeps its name');
    // No answer: the plain names, and it is asked again after a minute.
    answer = []; asked = 0; const silent = make('');
    assert.deepEqual([(await silent.list())[0].models.map(item => item.label), (await silent.list())[0].defaultModel], [['Opus', 'Sonnet'], { id: '', label: '' }]); assert.equal(asked, 1);
    time += 61_000; answer = named; assert.equal((await silent.list())[0].models[0].label, 'Opus 5.6'); assert.equal(asked, 2);
  });

  scenario('levels and speeds come from the AIs\' own files, which stay as they are', async directory => {
    const file = (name, text) => fs.writeFileSync(path.join(directory, name), text);
    const model = (slug, levels, usual, tiers, visibility = 'list') => ({ slug, visibility, default_reasoning_level: usual, supported_reasoning_levels: levels.map(effort => ({ effort })), service_tiers: tiers });
    const fast = { id: 'priority', name: 'Fast', description: '2x speed, increased usage' }, slower = { ...fast, description: '1.5x speed' }, ultra = { id: 'ultrafast', name: 'Ultrafast', description: 'Quickest' };
    const shown = { id: 'priority', label: 'Fast', times: '2', moreUsage: true };
    file('models_cache.json', JSON.stringify({ models: [model('a', ['low', 'high', 'ultra'], 'low', [fast, ultra, ultra, { id: 'x y' }, { id: "a'b" }, { id: 5 }, null]), model('b', ['low', 'high'], 'high', []), model('c', ['max'], 'max', [], 'hide'), { slug: 'd' }] }));
    const none = await codexOptions(directory);
    assert.deepEqual(none.models.a, { efforts: ['low', 'high', 'ultra'], defaultEffort: 'low', speeds: [shown, { id: 'ultrafast', label: 'Ultrafast', times: '', moreUsage: false }] }, 'every speed the model lists, in its order');
    assert.deepEqual([none.efforts, none.defaultEffort, none.speeds], [['low', 'high'], '', []], 'what every listed model takes'); assert.deepEqual(none.models.d, { efforts: [], defaultEffort: '', speeds: [] });
    file('config.toml', 'model = "a" # mine\nmodel_reasoning_effort = "high"\n[profiles.x]\nmodel = "b"\n');
    const own = await codexOptions(directory);
    assert.deepEqual([own.efforts, own.defaultEffort, own.speeds.map(item => item.id)], [['low', 'high', 'ultra'], 'high', ['priority', 'ultrafast']]);
    file('config.toml', ''); file('models_cache.json', JSON.stringify({ models: [model('a', ['low'], 'low', [fast, ultra]), model('b', ['low'], 'low', [slower])] }));
    assert.deepEqual((await codexOptions(directory)).speeds, [{ ...shown, times: '' }], 'only what all of them have, without a factor they do not share'); assert.equal(own.models.a.defaultEffort, 'high');
    assert.deepEqual(await codexOptions(path.join(directory, 'none')), { efforts: [], defaultEffort: '', speeds: [], permission: '', configured: '', models: {} });
    file('models_cache.json', JSON.stringify({ models: [{ ...model('b', ['low'], 'low', []), priority: 2 }, { ...model('a', ['low', 'high'], 'high', [fast]), priority: 1 }, { ...model('c', ['max'], 'max', [], 'hide'), priority: 0 }] }));
    const listed = await codexOptions(directory); assert.deepEqual([listed.configured, listed.defaultEffort, listed.efforts], ['a', 'high', ['low', 'high']], 'with none saved Codex starts with the first of its list');
    const claude = await claudeOptions(directory, {});
    assert.deepEqual([claude.efforts, claude.defaultEffort, claude.speeds], [['low', 'medium', 'high', 'xhigh', 'max'], 'medium', []]);
    assert.deepEqual(Object.entries(claude.models).filter(([, value]) => value.speeds.length).map(([id, value]) => [id, value.speeds]), [['opus', [{ id: 'fast', label: 'Fast', times: '', extraCost: true, runsOn: 'Opus 5.5' }]]]);
    const saved = JSON.stringify({ model: 'sonnet', modelSettings: { 'claude-sonnet-5-6': { effortLevel: 'high' } } }); file('settings.json', saved);
    const picked = await claudeOptions(directory, {});
    assert.deepEqual([picked.defaultEffort, picked.models.sonnet.defaultEffort, picked.models.haiku.defaultEffort], ['', '', 'medium'], 'a saved level is not called medium');
    assert.equal((await claudeOptions(directory, { CLAUDE_CODE_EFFORT_LEVEL: 'low' })).models.haiku.defaultEffort, '');
    assert.equal(fs.readFileSync(path.join(directory, 'settings.json'), 'utf8'), saved);
    assert.deepEqual(['2.1.323 (Claude Code)', '2.1.357', '2.2.0', '3.0.0', '2.1.322', '2.0.999', '1.9.400', '', null].map(hasCodeMode), [true, true, true, true, false, false, false, false, false]);
    let asked = 0;
    const make = options => new ChatProviders({ platform: 'darwin', env: { PATH: '/app' }, resolve: id => `/app/${id}`, models: async () => ({}), options: async () => { throw new Error('unreadable'); }, version: async () => { asked++; return '2.1.357'; }, ...options });
    const providers = make(), first = await providers.list(); await providers.list();
    assert.deepEqual(first.map(item => [item.id, item.codeMode, item.efforts, item.speeds]), [['claude', true, [], []], ['codex', false, [], []]]); assert.equal(asked, 1);
    assert.equal((await make({ version: async () => { throw new Error('no'); } }).list())[0].codeMode, false);
    const levels = { efforts: ['low', 'xhigh'] };
    for (const [version, offered] of [['2.1.203', true], ['2.1.202', false], ['', false]]) {
      const [claudeEntry, codexEntry] = await make({ version: async () => version, models: async () => ({ claude: [{ id: 'opus' }], codex: [{ id: 'a' }] }), options: async () => ({ claude: { ...levels, models: { opus: levels } }, codex: { ...levels, models: { a: levels } } }) }).list();
      const entries = [claudeEntry, claudeEntry.models[0], codexEntry, codexEntry.models[0]];
      assert.deepEqual(entries.map(item => item.efforts), entries.map(() => levels.efforts), 'never one of the levels');
      assert.deepEqual(entries.map(item => Boolean(item.ultracode)), [offered, offered, false, false], version);
    }
    for (const [claudePath, has] of [['C:\\Users\\me\\.local\\bin\\claude.exe', true], ['C:\\npm\\claude.cmd', false]]) assert.equal((await make({ platform: 'win32', probe: () => ({ claude: claudePath, codex: '' }) }).list())[0].codeMode, has);
  });

  test('new chat: a Code Mode script and the calls it made can be opened', () => {
    const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, rows = [
      { type: 'assistant', uuid: id(1), message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'REPL', input: { code: 'await $`ls`', description: 'List files' } }] } },
      { type: 'user', uuid: id(2), message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'done' }] } },
      { type: 'assistant', uuid: id(3), isVirtual: true, message: { content: [{ type: 'tool_use', id: 'repl_1', name: 'Bash', input: { command: 'ls' } }] } },
      { type: 'user', uuid: id(4), isVirtual: true, toolUseResult: { stdout: 'a.txt', stderr: '' }, message: { content: [{ type: 'tool_result', tool_use_id: 'repl_1', content: '', is_error: false }] } }];
    const bytes = Buffer.from(rows.map(row => JSON.stringify(row)).join('\n') + '\n');
    assert.deepEqual(claudeDetail(bytes, `${id(1)}:0`), { kind: 'tool', input: 'await $`ls`', output: 'done', failed: false });
    assert.deepEqual(claudeDetail(bytes, `${id(3)}:0`), { kind: 'tool', input: 'ls', output: 'a.txt', failed: false });
    assert.deepEqual(toolActivity('REPL', { code: 'secret()', description: 'List files' }), { kind: 'tool', detail: 'List files' });
  });

  scenario('bad requests and hidden or missing AIs make no terminal', async directory => {
    const w = world(directory), good = w.request();
    for (const [change, code] of [[{ id: 'x' }, 'INVALID_REQUEST'], [{ provider: 'gemini' }, 'INVALID_REQUEST'], [{ message: ' \n' }, 'INVALID_REQUEST'],
      [{ message: '\x1b[31m' }, 'INVALID_REQUEST'], [{ message: 'a'.repeat(60001) }, 'INVALID_REQUEST'], [{ cwd: 'relative' }, 'CWD_INVALID'], [{ cwd: path.join(directory, 'none') }, 'CWD_INVALID']]) {
      const result = await w.app.chatStart({ ...good, ...change });
      assert.equal(result.ok, false); assert.equal(result.code, code); assert.equal(result.returnText, true);
    }
    assert.equal((await w.app.chatStart(good)).ok, true);
    assert.equal((await w.app.chatStart({ ...good, message: 'other' })).code, 'ID_CONFLICT');
    for (const [problem, code] of [['hidden', 'PROVIDER_HIDDEN'], ['not-installed', 'PROVIDER_NOT_FOUND']]) {
      const none = world(directory, { chatProviders: { problem: async () => problem } });
      assert.equal((await none.app.chatStart(none.request())).code, code); assert.equal(none.created.length, 0);
    }
    const broken = world(directory, { createTerminal: async () => { throw new Error('no pty'); } });
    const failed = await broken.app.chatStart(broken.request());
    assert.equal(failed.code, 'TERMINAL_CREATE_FAILED'); assert.match(failed.error, /no pty/);
  });

  scenario('the AI list tells ready, missing, hidden and unchecked apart', async () => {
    const make = options => new ChatProviders({ platform: 'darwin', env: { PATH: '/app' }, options: async () => ({}), version: async () => '', shell: () => '/bin/zsh', resolve: (id, env) => { if (!(options.on || {})[env.PATH]?.includes(id)) throw new Error('none'); return `${env.PATH}/${id}`; }, ...options });
    const reasons = async (options, refresh) => Object.fromEntries((await make(options).list({ refresh })).map(item => [item.id, `${item.reason}:${item.available}`]));
    assert.deepEqual(await reasons({ on: { '/app': ['claude', 'codex'] }, shellCommands: async () => assert.fail('the shell is not asked') }), { claude: 'ready:true', codex: 'ready:true' });
    assert.deepEqual(await reasons({ on: { '/app': ['claude'], '/user': ['codex'] }, shellCommands: async () => ({ path: '/user', claude: '', codex: '/user/codex' }) }), { claude: 'ready:true', codex: 'ready:true' });
    assert.deepEqual(await reasons({ shellCommands: async () => ({ path: '/user', claude: 'alias claude=/x/claude', codex: '/home/.whitebox/bin/codex' }) }), { claude: 'ready:true', codex: 'not-installed:false' });
    assert.deepEqual(await reasons({ shellCommands: async () => null, isVisible: id => id !== 'codex' }), { claude: 'unknown:true', codex: 'hidden:false' });
    assert.deepEqual(await reasons({ platform: 'win32', probe: () => ({ claude: 'C:\\claude.exe', codex: '' }) }), { claude: 'ready:true', codex: 'not-installed:false' });
    const listed = await make({ on: { '/app': ['claude', 'codex'] }, models: async () => ({ claude: [{ id: 'opus', label: 'Opus' }], codex: [] }) }).list();
    assert.deepEqual(listed.map(item => item.models), [[{ id: 'opus', label: 'Opus', efforts: [], defaultEffort: '', speeds: [], ultracode: false }], []]);
    const unread = await make({ on: { '/app': ['claude', 'codex'] }, models: async () => { throw new Error('unreadable'); } }).list();
    assert.deepEqual(unread.map(item => [item.reason, item.models]), [['ready', []], ['ready', []]], 'an unreadable list stops nothing');
    let installed = false;
    const later = make({ shellCommands: async () => ({ path: '/user', claude: installed ? 'claude () {' : '', codex: '' }) });
    assert.equal(await later.problem('claude'), 'not-installed'); installed = true; assert.equal(await later.problem('claude'), '', 'checked again before refusing');
    // The person's startup files are not run every minute for a CLI that is missing.
    let asked = 0, clock = 1e9, answer = { path: '/user', claude: '', codex: '' };
    const quiet = make({ now: () => clock, shellCommands: async () => { asked++; return answer; } });
    for (let i = 0; i < 20; i++) { await quiet.list(); clock += 61_000; } assert.equal(asked, 1);
    clock += 30 * 60_000; await quiet.list(); assert.equal(asked, 2, 'looked up again now and then');
    clock += 61_000; answer = { path: '/user', claude: 'claude () {', codex: '' };
    const [, fresh] = await Promise.all([quiet.list(), quiet.list({ refresh: true })]); assert.deepEqual([fresh[0].reason, asked], ['ready', 3], 'at once when asked to, also during another look');
    if (process.platform !== 'win32') {
      const commands = await loginShellCommands('/bin/sh', { env: { PATH: '/usr/bin:/bin', HOME: os.tmpdir() } });
      assert.equal(commands.claude, ''); assert.match(commands.path, /\/bin/);
      assert.equal(await loginShellCommands('/nonexistent-shell'), null);
    }
  });

  test('new chat: screens are read from the current drawing only', () => {
    assert.equal(startupBlock({ text: `${SCREENS.claudeTrust}\n${'welcome\n'.repeat(15)}${SCREENS.claude}` }, 'claude'), null, 'an answered question above the input box');
    assert.equal(startupBlock({ text: SCREENS.codex }, 'codex'), null);
    assert.equal(startupBlock({ text: 'loading' }, 'codex'), null);
    assert.equal(startupBlock({ text: `⚠ The x MCP server is not logged in. Run codex mcp login x\n• Starting MCP servers (0/2) (1s • esc to interrupt)\n${SCREENS.codex}` }, 'codex'), null, 'a warning above the input box');
    for (const text of ['zsh: command not found: claude', 'bash: claude: command not found', 'fish: Unknown command: claude', 'claude executable was not found outside the Whitebox adapter directory',
      "claude : The term 'claude' is not recognized as a name of a cmdlet"]) assert.ok(commandMissing(text, 'claude'), text);
    assert.ok(!commandMissing('zsh: command not found: nvm\nme % claude', 'claude'));
  });
}

module.exports = { registerChatStartTests };
