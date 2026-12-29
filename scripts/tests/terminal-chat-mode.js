'use strict';
// Chat panes in the real renderer: a real PTY runs a fixture AI, delivery goes
// through the real TerminalCollaboration backend, and the transcript the pane
// reads is built from the jobs that backend actually delivered.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { TerminalCollaboration } = require('../../src/terminalCollaboration');
const { providerActivity } = require('../../src/terminalActivity');
// A value placed inside JavaScript sent to the renderer: JSON with the
// characters that can end a script or a line escaped (see background-runtime-check.js).
function lit(value) {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new TypeError('JavaScript 리터럴로 직렬화할 수 없는 값입니다.');
  return serialized.replace(/[<>/\u2028\u2029]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function createFixture({ manager, profile, root }) {
  const processes = new Map();
  const providers = new Map();
  const controller = new TerminalCollaboration({ directory: path.join(profile, 'chat-control'), manager: () => Object.assign(manager, { rawWriteDeliverySupported: () => true }), enableControl: false,
    completion: { observe: async () => ({ available: false }) },
    monitor: { scan: () => ({ available: true, processes: [...processes].map(([id, pid]) => ({ pid, ancestorPids: [manager.get(id)?.pid], provider: providers.get(id) || 'codex' })) }) },
    activity: { observe: async (members, frames) => new Map(members.map(member => {
      const text = frames.get(member.id)?.text || '';
      // The context and limits a Codex log records; a weekly window already reset shows 0%.
      const usage = processes.has(member.id) && (providers.get(member.id) || 'codex') === 'codex' ? { context: { used: 42000, window: 100000, percent: 42 },
        limits: { shortWindow: { usedPercent: 12, resetsAt: new Date(Date.now() + 3 * 3600000 + 20 * 60000).toISOString() }, weekly: { usedPercent: 37, resetsAt: new Date(Date.now() - 60000).toISOString() } } } : {};
      // Which profile a Claude terminal runs on, as main reports it (usage-view.js).
      const claude = processes.has(member.id) && providers.get(member.id) === 'claude'
        ? { context: { used: 40000, window: 200000, percent: 20 }, claudeProfileId } : {};
      return [member.id, { provider: processes.has(member.id) ? providers.get(member.id) || 'codex' : '', providerPid: processes.get(member.id) || 0,
        state: providerActivity({ text }), ...usage, ...claude }];
    })) },
  });
  let conversationReads = 0, longHistory = false, bump = 0, claudeProfileId = null;
  const olderCalls = [];
  // Reasoning and speed, as main reads and changes them (contract v1.4).
  const LEVELS = { claude: ['low', 'medium', 'high', 'xhigh', 'max'], codex: ['low', 'medium', 'high', 'ultra', 'persistent'] };
  const SPEEDS = { claude: [{ id: 'fast', label: 'Fast', times: '', extraCost: true, runsOn: 'Opus 5.5' }], codex: [{ id: 'priority', label: 'Fast', times: '2', moreUsage: true }] };
  const chosen = new Map(), settingCalls = [];
  let settingReads = 0, settingFailure = null, settingHold = null, unread = null, model = '';
  const settingsOf = id => { if (!chosen.has(id)) chosen.set(id, { effort: 'medium', ultracode: false, speed: '' }); return chosen.get(id); };
  const MODELS = { claude: [{ id: 'opus', label: 'Opus 5.6' }, { id: 'sonnet', label: 'Sonnet 5.6' }, { id: 'claude-opus-5-5', label: 'Opus 5.5', earlier: true }, { id: 'claude-opus-4-6', label: 'Opus 4.6', earlier: true }], codex: [{ id: 'gpt-fixture', label: 'gpt-fixture' }, { id: 'gpt-other', label: 'gpt-other' }] };
  const modelNow = provider => ({ hasUltracode: provider === 'claude', models: MODELS[provider], model: MODELS[provider].find(item => item.label === model)?.id || '', modelName: model });
  async function setting(payload) {
    const provider = providers.get(payload.targetId), now = settingsOf(payload.targetId);
    assert.equal(payload.targetProviderPid, processes.get(payload.targetId), 'the exact AI process');
    if (payload.operation === 'chat-settings') { settingReads += 1; return { ok: true, known: true, efforts: LEVELS[provider], defaultEffort: 'medium', speeds: SPEEDS[provider], ...modelNow(provider), ...now, ...unread }; }
    settingCalls.push([payload.name, payload.value]);
    if (settingHold) await settingHold;
    if (settingFailure) { const failed = settingFailure; settingFailure = null; if (failed.throws) throw new Error('fixture: no answer'); return { ok: false, ...failed, ...now }; }
    if (payload.name === 'model') { model = MODELS[provider].find(item => item.id === payload.value).label; bump += 1; }
    else if (payload.name === 'speed') now.speed = payload.value;
    else if (payload.name === 'ultracode') now.ultracode = payload.value === 'on';
    else now.effort = payload.value;
    return { ok: true, ...modelNow(provider), ...now };
  }
  return {
    controller, processes, settingCalls,
    get settingReads() { return settingReads; },
    set model(value) { model = value; bump += 1; },
    setSettings(id, value) { Object.assign(settingsOf(id), value); },
    setProvider(id, value) { providers.set(id, value); bump += 1; },
    // The AI's status row is off the screen, as main answers then.
    unreadable(value) { unread = value ? { known: false, efforts: [], defaultEffort: '', speeds: [], effort: '', ultracode: false, speed: null } : null; },
    failSetting(value) { settingFailure = value; },
    holdSetting() { let release; settingHold = new Promise(resolve => { release = resolve; }); return () => { settingHold = null; release(); }; },
    get conversationReads() { return conversationReads; },
    get longHistory() { return longHistory; },
    bump() { bump += 1; },
    set claudeProfileId(value) { claudeProfileId = value; },
    setProvider(id, provider) { providers.set(id, provider); },
    olderCalls,
    // Earlier rows, read back page by page: 40 answers, then the first conversation and a /clear divider.
    older(payload) {
      olderCalls.push(payload.cursor);
      if (payload.cursor === 'page-1') return { messages: Array.from({ length: 40 }, (_, i) => ({ id: `early-${i + 1}`, role: 'assistant', text: `EARLY_${i + 1}`, timestamp: new Date(0).toISOString() })), older: 'page-2' };
      if (payload.cursor === 'page-2') return { messages: [{ id: 'start-1', role: 'user', text: 'START_REQUEST', timestamp: new Date(0).toISOString() }, { id: 'divider:x', role: 'divider', text: '' }], older: null };
      return { messages: [], older: null };
    },
    set longHistory(value) { longHistory = value === true; },
    async collaboration(payload) {
      if (payload.operation === 'chat-send') return controller.chatSend(payload);
      if (payload.operation === 'chat-respond') return controller.chatRespond(payload);
      if (payload.operation === 'chat-stop') return controller.chatStop(payload);
      if (payload.operation === 'chat-code') return controller.chatCode(payload);
      if (payload.operation === 'chat-cancel') return controller.chatCancel(payload);
      if (payload.operation === 'chat-settings' || payload.operation === 'chat-setting') return setting(payload);
      return controller.sync(payload);
    },
    review(payload) {
      if (payload.historyContent) return { entries: [] };
      return { state: 'watching', provider: providers.get(payload.id) || 'codex', providerPid: processes.get(payload.id) };
    },
    // The transcript of this terminal: a greeting, then each delivered request
    // with a tool call and a Markdown answer once the fixture finished it.
    conversation(payload) {
      conversationReads++;
      if (!processes.has(payload.id)) return { available: false, reason: 'provider' };
      const jobs = [...controller.jobs.values()].filter(job => job.targetId === payload.id && job.operation === 'chat');
      const messages = [{ id: 'hello', role: 'assistant', text: '안녕하세요. **FIXTURE_HELLO** 입니다.\n\n- 첫째 항목\n- `code` 항목', timestamp: new Date(0).toISOString() }];
      // A history taller than the pane, for the scroll position on switching.
      if (longHistory) for (let i = 1; i <= 40; i++) messages.push({ id: `long-${i}`, role: 'assistant', text: `LONG_${i}\n\n긴 대화의 ${i}번째 답입니다.`, timestamp: new Date(0).toISOString() });
      for (const job of jobs) {
        const at = new Date(job.sentAt || Date.now()).toISOString();
        messages.push({ id: `${job.id}:u`, role: 'user', text: `<system-reminder>hidden</system-reminder>${job.request}`.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gu, ''), timestamp: at });
        if (['completed'].includes(job.state)) {
          messages.push({ id: `${job.id}:t`, role: 'tool', type: 'tool', title: 'Bash', text: `echo ${job.request}`, timestamp: at });
          messages.push({ id: `${job.id}:a`, role: 'assistant', text: `답: ${job.request}\n\n\`\`\`\nCODE_${job.request}\n\`\`\``, timestamp: at });
        }
      }
      const revision = lit([longHistory, bump, ...jobs.map(job => [job.id, job.state])]);
      if (payload.revision === revision) return { available: true, provider: providers.get(payload.id), providerPid: processes.get(payload.id), revision, unchanged: true, working: false };
      // A chat holding earlier rows asks from its first live row (src/terminalConversation.js).
      const from = payload.from ? messages.findIndex(message => message.id === payload.from) : -1;
      if (from >= 0) return { available: true, provider: providers.get(payload.id), providerPid: processes.get(payload.id), revision, model, working: false, from: payload.from, liveFrom: payload.from, messages: messages.slice(from) };
      return { available: true, provider: providers.get(payload.id), providerPid: processes.get(payload.id), revision, model, working: false, messages, liveFrom: messages[0].id, older: longHistory ? 'page-1' : null };
    },
    async launch(id, waitFor, provider = 'codex') {
      const quote = value => "'" + value.replace(/'/gu, process.platform === 'win32' ? "''" : "'\"'\"'") + "'";
      const script = path.join(root, 'scripts/fixtures/summary-chat-provider.cjs');
      // Electron is a GUI subsystem executable on Windows. PowerShell does not
      // attach its Node-mode stdin to ConPTY; use the console Node from npm.
      const node = process.platform === 'win32'
        ? process.env.npm_node_execpath || require('node:child_process').execFileSync('where.exe', ['node'], { encoding: 'utf8' }).trim().split(/\r?\n/u)[0]
        : process.execPath;
      assert(fs.statSync(node).isFile(), 'fixture needs an actual Node executable');
      const command = process.platform === 'win32'
        ? `& ${quote(node)} ${quote(script)} ${provider}`
        : ` ELECTRON_RUN_AS_NODE=1 ${quote(node)} ${quote(script)} ${provider}`;
      await manager.command(id, command);
      await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('SUMMARY_READY')`, 'fixture provider startup');
      const replay = manager.get(id, true).replay;
      const pid = Number(replay.match(/SUMMARY_READY (\d+)/u)?.[1]); assert(pid);
      processes.set(id, pid);
      providers.set(id, provider);
    },
  };
}

async function run({ evaluate, waitFor, manager, win, fixture }) {
  await require('./chat-motion')({ evaluate, win });
  const id = await evaluate('WhiteboxWorkspace.getState().activeId');
  const pane = `#wbCanvas .wb-pane[data-terminal-id=${lit(id)}]`;
  const q = selector => lit(selector);
  const type = text => evaluate(`(() => { const input = document.querySelector(${q(`${pane} .wb-chat textarea`)}); input.focus(); input.value = ${lit(text)};
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); })()`);
  const log = () => evaluate(`document.querySelector(${q(`${pane} .wb-chat-log`)})?.textContent || ''`);

  assert.equal(await evaluate('document.querySelector("[data-workspace-mode=chat]").disabled'), false, 'the switch is the app\'s own mode: chat can be chosen with only a plain shell');
  assert.equal(await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).hidden`), true, 'the pane chat button is hidden for a plain shell');
  assert.equal(await evaluate('Boolean(document.querySelector("#wbSummary"))'), false, 'the Summary view is gone');
  await fixture.launch(id, waitFor);
  await waitFor(`!document.querySelector(${q(`${pane} [data-chat-terminal]`)}).hidden`, 'the pane chat button appears for the AI terminal');
  assert(await evaluate('Boolean(document.querySelector(".wb-mode-switch .ui-segc"))'), 'actual affectUI mode control mounted');
  const sizeBefore = (({ cols, rows }) => ({ cols, rows }))(manager.get(id));

  await evaluate('document.querySelector("[data-workspace-mode=chat]").click()');
  await waitFor(`document.querySelector(${q(pane)}).classList.contains('is-chat') && !document.querySelector(${q(`${pane} .wb-chat`)}).hidden`, 'the switch turns the AI pane into a chat');
  await waitFor(`(document.querySelector(${q(`${pane} .wb-chat-log`)})?.textContent || '').includes('FIXTURE_HELLO')`, 'the transcript is shown as chat');
  assert(await evaluate(`Boolean(document.querySelector(${q(`${pane} .wb-chat-text strong`)})) && Boolean(document.querySelector(${q(`${pane} .wb-chat-text li code`)}))`), 'assistant Markdown renders bold, lists and inline code');
  assert.notEqual(await evaluate('getComputedStyle(document.querySelector("#wbCanvas")).display'), 'none', 'the chat lives inside the split canvas');
  await waitFor(`document.activeElement === document.querySelector(${q(`${pane} .wb-chat textarea`)})`, 'switching to chat focuses its input');
  assert.equal(await evaluate('document.querySelector("[data-workspace-mode=chat]").getAttribute("aria-pressed")'), 'true');

  await type('CHAT_PING');
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('SUMMARY_REPLY CHAT_PING')`, 'a chat message is delivered to the real PTY and answered');
  await waitFor(`(document.querySelector(${q(`${pane} .wb-chat-log`)})?.textContent || '').includes('CODE_CHAT_PING') && !document.querySelector(${q(`${pane} .is-pending`)})`, 'the answer arrives from the transcript and the sent message leaves the queue');
  // A finished turn is not folded as a whole (2026-12-07): the tool call keeps
  // its own closed row, and opening it shows the command.
  const toolRow = `${pane} .wb-chat-work [data-chat-toggle^="tool:"]`;
  await waitFor(`(document.querySelector(${q(toolRow)})?.textContent || '').includes('echo CHAT_PING')`, 'the tool call keeps its own row');
  assert.equal(await evaluate(`document.querySelector(${q(`${pane} .wb-chat-work.is-turn`)})`), null, 'no fold over the whole turn');
  assert.equal(await evaluate(`document.querySelector(${q(`${pane} .wb-chat-tool-detail`)})`), null, 'the tool row stays closed');
  assert(await evaluate(`Boolean(document.querySelector(${q(`${pane} .wb-chat-footer [data-chat-copy]`)}))`), 'the answer has a copy button');
  await evaluate(`[...document.querySelectorAll(${q(toolRow)})].at(-1).click()`);
  await waitFor(`(document.querySelector(${q(`${pane} .wb-chat-tool-detail`)})?.textContent || '').includes('echo CHAT_PING')`, 'opening the tool row shows its command');
  assert.doesNotMatch(await log(), /hidden/u, 'injected reminders are not shown');

  // A second message while the AI works goes in at once; the AI takes it at its next gap.
  await type('CHAT_HOLD');
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('› CHAT_HOLD')`, 'first message reaches the PTY');
  await type('CHAT_NEXT');
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('CHAT_NEXT')`, 'a message typed while the AI works is typed into it at once', 5000);
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('SUMMARY_REPLY CHAT_NEXT')`, 'and is answered', 15000);

  // "Stop and send" (Ctrl/Cmd+Enter): one Escape ends the running turn, then the message goes in.
  // The long hold (8 s, ended by the Escape), so a slow page still finds the turn running.
  await type('CHAT_LONGHOLD_AGAIN');
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('› CHAT_LONGHOLD_AGAIN')`, 'a long turn is running');
  await evaluate(`(() => { const input = document.querySelector(${q(`${pane} .wb-chat textarea`)}); input.focus(); input.value = 'CHAT_FORCE';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); })()`);
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('SUMMARY_REPLY CHAT_FORCE')`, 'stop and send delivers the message', 15000);
  assert(manager.get(id, true).replay.includes('FIXTURE_INTERRUPTED'), 'the running turn was stopped first');
  assert(!manager.get(id, true).replay.includes('SUMMARY_REPLY CHAT_LONGHOLD_AGAIN'), 'the stopped turn never finished');

  // "멈춤" sits where "멈추고 보내기" was: while the AI works it stops the turn and sends nothing.
  const stopButton = `document.querySelector(${q(`${pane} .wb-chat-stop`)})`;
  const interrupts = () => (manager.get(id, true).replay.match(/FIXTURE_INTERRUPTED/gu) || []).length;
  const interruptsBefore = interrupts();
  await type('CHAT_LONGHOLD_STOP');
  // The turn before can still count as working for a moment, so its 멈춤 is not this turn's.
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('› CHAT_LONGHOLD_STOP')`, 'the long turn is running');
  await waitFor(`${stopButton} && !${stopButton}.hidden && document.querySelector(${q(`${pane} .wb-chat-working`)})`, 'while the AI works the composer shows 멈춤 and the log its working line', 8000);
  assert.equal(await evaluate('document.querySelector(".wb-chat-force")'), null, 'the composer no longer has a stop-and-send button');
  assert.match(await evaluate(`${stopButton}.textContent.trim()`), /^(멈춤|Stop|停止)$/u, 'the button says stop, not the state "Stopped"');
  // The working line is plain text (no bubble) and never shows a bare tool target such as "log".
  let working = null;
  for (let attempt = 0; !working && attempt < 40; attempt++) {
    working = JSON.parse(await evaluate(`JSON.stringify((() => { const row = document.querySelector(${q(`${pane} .wb-chat-working`)}); const style = row && getComputedStyle(row); return row && { text: row.textContent, border: style.borderTopWidth, background: style.backgroundColor }; })())`));
    if (!working) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert(working && /작업 중|Working|工作中/u.test(working.text), JSON.stringify(working));
  assert.equal(working.border, '0px', 'the working line has no bubble border');
  await evaluate(`${stopButton}.click()`);
  for (let attempt = 0; interrupts() === interruptsBefore && attempt < 50; attempt++) await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(interrupts(), interruptsBefore + 1, '멈춤 sends one Escape and the turn stops');
  assert(!manager.get(id, true).replay.includes('SUMMARY_REPLY CHAT_LONGHOLD_STOP'), 'the stopped turn never finished');
  await waitFor(`${stopButton}.hidden`, '멈춤 hides once nothing runs', 8000);

  // Switching views carries what was being typed: terminal → chat composer, chat composer → terminal.
  await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
  await waitFor(`!document.querySelector(${q(pane)}).classList.contains('is-chat')`, 'back to the terminal view');
  await manager.write(id, 'DRAFT_IN_TERMINAL');
  await waitFor(`WhiteboxTerminal.readInputBox(${lit(id)}, 'codex').draft === 'DRAFT_IN_TERMINAL' && WhiteboxTerminal.readInputBox(${lit(id)}, 'codex').atEnd`, 'a draft typed in the terminal box');
  await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
  await waitFor(`document.querySelector(${q(`${pane} .wb-chat textarea`)}).value === 'DRAFT_IN_TERMINAL'`, 'switching to chat brings the terminal draft into the composer');
  await waitFor(`WhiteboxTerminal.readInputBox(${lit(id)}, 'codex').draft === ''`, 'and clears it from the terminal box');
  await evaluate(`(() => { const box = document.querySelector(${q(`${pane} .wb-chat textarea`)}); box.value = 'DRAFT_IN_CHAT'; box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
  await waitFor(`WhiteboxTerminal.readInputBox(${lit(id)}, 'codex').draft === 'DRAFT_IN_CHAT'`, 'switching to the terminal types the chat draft into its box (not sent)');
  assert.equal(await evaluate(`document.querySelector(${q(`${pane} .wb-chat textarea`)}).value`), '', 'and empties the composer');
  assert(!manager.get(id, true).replay.includes('SUMMARY_REPLY DRAFT_IN_CHAT'), 'the carried draft is not sent');
  await manager.write(id, '\x7f'.repeat(20));
  await waitFor(`WhiteboxTerminal.readInputBox(${lit(id)}, 'codex').draft === ''`, 'terminal box cleared for the next steps');
  await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
  await waitFor(`document.querySelector(${q(pane)}).classList.contains('is-chat')`, 'chat again');

  // "/" lists the AI's commands and skills; Enter picks one into the input.
  const input = `document.querySelector(${q(`${pane} .wb-chat textarea`)})`;
  await evaluate(`(() => { const box = ${input}; box.focus(); box.value = '/comp'; box.setSelectionRange(5, 5); box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await waitFor(`!document.querySelector(${q(`${pane} .wb-chat-slash`)}).hidden && (document.querySelector(${q(`${pane} .wb-chat-slash`)}).textContent || '').includes('/compact')`, 'typing "/" lists the commands');
  await evaluate(`${input}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  assert.equal(await evaluate(`${input}.value`), '/compact ', 'Enter picks the command instead of sending');
  assert.equal(await evaluate(`document.querySelector(${q(`${pane} .wb-chat-slash`)}).hidden`), true, 'the list closes after a pick');
  await evaluate(`${input}.value = ''; true`);

  await require('./chat-image-preview')({ evaluate, waitFor, win, root: `${pane} .wb-chat` });

  // Files: a pasted image shows above the text and goes to the AI as a saved path.
  await evaluate(`(() => { const box = ${input}; box.focus(); const data = new DataTransfer(); const c = document.createElement('canvas'); c.width = 300; c.height = 200;
    c.getContext('2d').fillRect(0, 0, 300, 200); const bin = atob(c.toDataURL('image/png').split(',')[1]);
    data.items.add(new File([Uint8Array.from(bin, ch => ch.charCodeAt(0))], 'screen shot.png', { type: 'image/png' }));
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  await waitFor(`(() => { const img = document.querySelector(${q(`${pane} .wb-chat-files .wb-chat-file.is-image img`)}); return Boolean(img && img.complete && img.naturalWidth === 128 && img.src.startsWith('data:image/png')); })()`, 'a pasted image shows as a 128px data: thumbnail (the page allows no blob: images)');
  await evaluate(`(() => { const data = new DataTransfer(); data.items.add(new File(['notes'], 'notes.txt', { type: 'text/plain' }));
    document.querySelector(${q(`${pane} .wb-chat`)}).dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })); })()`);
  await waitFor(`document.querySelectorAll(${q(`${pane} .wb-chat-files .wb-chat-file`)}).length === 2`, 'a dropped file joins it');
  await evaluate(`document.querySelector(${q(`${pane} .wb-chat-files [data-chat-unattach]`)}).click()`);
  assert.equal(await evaluate(`document.querySelectorAll(${q(`${pane} .wb-chat-files .wb-chat-file`)}).length`), 1, '× takes a file out');
  await evaluate(`(() => { const box = ${input}; box.focus(); const data = new DataTransfer();
    data.items.add(new File([new Uint8Array([255, 216, 255])], 'error.jpg', { type: 'image/jpeg' }));
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  await type('FILES_ATTACHED');
  await waitFor(`document.querySelectorAll(${q(`${pane} .wb-chat-files .wb-chat-file`)}).length === 0`, 'sending clears the files');
  const sentText = `[...document.querySelectorAll(${q(`${pane} .wb-chat-msg.is-user`)})].map(node => node.innerText).find(text => text.includes('FILES_ATTACHED')) || ''`;
  await waitFor(sentText, 'the message with its files is sent');
  const sent = await evaluate(sentText);
  const paths = String(sent).match(/(?:[A-Za-z]:\\|\/)\S*[\\/]chat-attachments[\\/]\S+/gu) || [];
  assert.equal(paths.length, 2, `each file goes in as a path: ${sent}`);
  assert(paths.some(file => /notes-[0-9a-f]{8}\.txt$/u.test(file)) && paths.some(file => /error-[0-9a-f]{8}\.jpg$/u.test(file)), 'names keep their stem and extension');
  assert(paths.every(file => fs.existsSync(file)), 'the files are on disk for the AI to open');

  // Messenger layout: the AI's answer is a bubble on the left under its name.
  assert.equal(await evaluate(`document.querySelector(${q(`${pane} .wb-chat-ai .wb-chat-sender`)})?.textContent`), 'Codex', 'the answer bubble names its AI');
  assert.equal(await evaluate(`Boolean(document.querySelector(${q(`${pane} .wb-chat-ai .wb-chat-sender svg[data-logo=codex]`)}))`), true, 'with its mark');
  assert(await evaluate(`(() => { const log = document.querySelector(${q(`${pane} .wb-chat-log`)}).getBoundingClientRect(); const ai = document.querySelector(${q(`${pane} .wb-chat-ai-bubble`)}).getBoundingClientRect(); const me = [...document.querySelectorAll(${q(`${pane} .wb-chat-msg.is-user .wb-chat-bubble`)})].at(-1).getBoundingClientRect(); return ai.left - log.left < 40 && log.right - me.right < 40; })()`), 'the AI bubble sits on the left and mine on the right');

  // A question in the terminal shows in the chat with its options, and is answered there.
  // It is asked from an idle prompt: on a slow machine the files message can
  // still be working, and CHAT_PERMISSION would go in mid-turn instead.
  await waitFor(`(document.querySelector(${q(`${pane} .wb-chat-log`)})?.textContent || '').includes('CODE_FILES_ATTACHED')`, 'the files message is answered first');
  await type('CHAT_PERMISSION');
  await waitFor(`!document.querySelector(${q(`${pane} .wb-chat-notice`)}).hidden`, 'an open terminal question shows in the chat');
  assert.equal(await evaluate(`document.querySelectorAll(${q(`${pane} .wb-chat-notice [data-chat-choice]`)}).length`), 3, 'each option is a button');
  assert(await evaluate(`Boolean(document.querySelector(${q(`${pane} .wb-chat-notice [data-chat-terminal-view]`)}))`), 'the terminal is one click away');
  await evaluate(`document.querySelector(${q(`${pane} .wb-chat-notice [data-chat-choice="proceed"]`)}).click()`);
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('SUMMARY_REPLY CHAT_PERMISSION')`, 'the question answered from the chat');
  await waitFor(`document.querySelector(${q(`${pane} .wb-chat-notice`)}).hidden`, 'the answered question leaves the chat');
  await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
  await waitFor(`!document.querySelector(${q(pane)}).classList.contains('is-chat')`, 'the pane button returns that pane to the terminal');

  assert.deepEqual((({ cols, rows }) => ({ cols, rows }))(manager.get(id)), sizeBefore, 'the PTY keeps its size while shown as chat');

  // The pane button toggles one pane; the chosen view survives a reload.
  await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
  await waitFor(`document.querySelector(${q(pane)}).classList.contains('is-chat')`, 'the pane button turns one pane into a chat');
  await win.reload();
  await waitFor('Boolean(window.WhiteboxWorkspace)', 'reload with a chat pane');
  await evaluate(`${require('./motion-slow-frame')} true`); // MOTION_SLOW_FRAME holds for the new page too
  await waitFor(`document.querySelector(${q(pane)})?.classList.contains('is-chat')`, 'the chat view is kept for the same terminal after reload', 15000);
  // Switching to chat opens at the latest message, even after reading higher up.
  fixture.longHistory = true;
  const chatLog = `document.querySelector(${q(`${pane} .wb-chat-log`)})`;
  const atEnd = `(${chatLog}.scrollHeight > ${chatLog}.clientHeight * 2 && ${chatLog}.scrollHeight - ${chatLog}.scrollTop - ${chatLog}.clientHeight < 4)`;
  await waitFor(`(${chatLog}?.textContent || '').includes('LONG_40') && ${atEnd}`, 'a longer transcript keeps the chat at the latest message', 15000);
  await evaluate(`${chatLog}.dispatchEvent(new WheelEvent('wheel')); ${chatLog}.scrollTop = 0; ${chatLog}.dispatchEvent(new Event('scroll')); true`);
  await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
  await waitFor(`!document.querySelector(${q(pane)}).classList.contains('is-chat')`, 'back to the terminal');
  await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
  await waitFor(`document.querySelector(${q(pane)}).classList.contains('is-chat') && ${atEnd}`, 'switching to chat shows the latest message at the bottom');
  console.log('PASS chat pane: switching to chat opens at the latest message');
  // Off screen for a moment (another panel or view), resized narrower, or shown again: the log stays at the latest message.
  const paneNode = `document.querySelector(${q(pane)})`;
  // A wheel just before the switch, then the real re-layout ("넓게 보기" twice parks every
  // pane and puts it back): showing the log again must not count as the reader's scroll.
  const expand = `document.querySelector(${q(`${pane} [data-expand-terminal]`)}).click()`;
  const park = `(() => { ${chatLog}.dispatchEvent(new WheelEvent('wheel')); ${expand}; return true; })()`;
  await evaluate(park); await evaluate(`new Promise(resolve => setTimeout(resolve, 200)).then(() => { ${expand}; return true; })`);
  assert.ok(await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))).then(() => ${atEnd})`), `a pane parked by a panel switch comes back at the latest message: ${await evaluate(`JSON.stringify({ fromBottom: Math.round(${chatLog}.scrollHeight - ${chatLog}.clientHeight - ${chatLog}.scrollTop), top: ${chatLog}.scrollTop, height: ${chatLog}.clientHeight, pinned: ${chatLog}.closest('.wb-chat').dataset.pinned, kept: ${chatLog}.closest('.wb-chat').dataset.fromBottom })`)}`);
  await evaluate(`${paneNode}.style.width = '300px'; true`);
  assert.ok(await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))).then(() => ${atEnd})`), `a narrower pane (the text re-wraps) stays at the latest message: ${await evaluate(`JSON.stringify({ fromBottom: Math.round(${chatLog}.scrollHeight - ${chatLog}.clientHeight - ${chatLog}.scrollTop), top: ${chatLog}.scrollTop, height: ${chatLog}.clientHeight, pinned: ${chatLog}.closest('.wb-chat').dataset.pinned, kept: ${chatLog}.closest('.wb-chat').dataset.fromBottom })`)}`);
  await evaluate(`${paneNode}.style.width = ''; document.dispatchEvent(new Event('visibilitychange')); true`);
  assert.ok(await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))).then(() => ${atEnd})`), `a wider pane again stays at the latest message: ${await evaluate(`JSON.stringify({ fromBottom: Math.round(${chatLog}.scrollHeight - ${chatLog}.clientHeight - ${chatLog}.scrollTop), top: ${chatLog}.scrollTop, height: ${chatLog}.clientHeight, pinned: ${chatLog}.closest('.wb-chat').dataset.pinned, kept: ${chatLog}.closest('.wb-chat').dataset.fromBottom })`)}`);
  // A reader higher up keeps their place through the same changes.
  const place = await evaluate(`(() => { const log = ${chatLog}; log.dispatchEvent(new WheelEvent('wheel')); log.scrollTop = Math.round((log.scrollHeight - log.clientHeight) / 2); log.dispatchEvent(new Event('scroll')); return log.scrollHeight - log.clientHeight - log.scrollTop; })()`);
  await new Promise(resolve => setTimeout(resolve, 100));
  await evaluate(park); await evaluate(`new Promise(resolve => setTimeout(resolve, 200)).then(() => { ${expand}; return true; })`);
  assert.ok(await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))).then(() => Math.abs(${chatLog}.scrollHeight - ${chatLog}.clientHeight - ${chatLog}.scrollTop - ${place}) < 3)`), 'a reader higher up returns to the same place after a panel switch');
  assert.equal(await evaluate(`getComputedStyle(${chatLog}).overflowX`), 'hidden', 'the chat log never scrolls sideways');
  assert.ok(await evaluate(`${chatLog}.scrollWidth <= ${chatLog}.clientWidth + 1`), 'nothing in the chat log is wider than the log');
  await evaluate(`${chatLog}.dispatchEvent(new WheelEvent('wheel')); ${chatLog}.scrollTop = ${chatLog}.scrollHeight; ${chatLog}.dispatchEvent(new Event('scroll')); true`);
  await waitFor(atEnd, 'back at the latest message');
  // Above the composer: the conversation's context and the 5-hour and weekly limits.
  const usageLine = `document.querySelector(${q(`${pane} .wb-chat-usage`)})`;
  await waitFor(`${usageLine} && !${usageLine}.hidden && /^(컨텍스트 42% · 5시간 12% \\(3시간 (19|20)분 뒤 초기화\\) · 주간 0%|Context 42% · 5h 12% \\(resets in 3h (19|20)m\\) · Weekly 0%)$/.test(${usageLine}.dataset.text)`, 'the usage line holds context, the 5-hour and the weekly limit');
  // Each is a gauge: label, a bar as wide as the share used, and the percent.
  const gauges = JSON.parse(await evaluate(`JSON.stringify([...${usageLine}.querySelectorAll('.wb-gauge')].map(gauge => ({ percent: gauge.querySelector('b').textContent, width: gauge.querySelector('.wb-gauge-bar i').style.width, level: gauge.dataset.level, title: gauge.title })))`));
  assert.deepEqual(gauges.map(gauge => [gauge.percent, gauge.width, gauge.level]), [['42%', '42%', 'ok'], ['12%', '12%', 'ok'], ['0%', '0%', 'ok']], 'three gauges: context, 5-hour and weekly');
  assert.match(gauges[1].title, /(3시간 (19|20)분 뒤 초기화|resets in 3h (19|20)m)/u, 'the reset time is on the 5-hour gauge');
  assert.match(await evaluate(`${usageLine}.querySelectorAll('.wb-gauge')[1].querySelector('.wb-gauge-reset')?.textContent || ''`), /^(3시간 (19|20)분 뒤 초기화|resets in 3h (19|20)m)$/u, 'the 5-hour reset time is shown beside its percent');
  assert.ok(await evaluate(`(() => { const r = ${usageLine}.querySelector('.wb-gauge-reset'); return Boolean(r) && r.getBoundingClientRect().width > 0; })()`), 'the reset time is visible, not only a tooltip');
  console.log('PASS chat pane: a panel switch, a resize or a returning window keeps the reader\'s place; no sideways scroll; usage gauges above the composer');

  // Reading back: reading at the top above already brought in the earlier rows
  // above (page 1); they stay across a refresh (asked from the first live row),
  // and at the top again the next page comes in above while the reader stays where
  // they were, down to the first conversation, a /clear divider and the start mark.
  assert.deepEqual(fixture.olderCalls, ['page-1'], 'scrolling to the top loaded the earlier page once');
  await waitFor(`(${chatLog}?.textContent || '').includes('EARLY_40')`, 'the earlier rows are shown above');
  const reads = fixture.conversationReads;
  fixture.bump();
  for (let attempt = 0; fixture.conversationReads < reads + 2 && attempt < 100; attempt += 1) await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(fixture.conversationReads >= reads + 2, 'the chat read the changed conversation');
  await waitFor(`(${chatLog}?.textContent || '').includes('EARLY_1') && (${chatLog}?.textContent || '').includes('LONG_40')`, 'earlier rows survive a refresh');
  await evaluate(`${chatLog}.dispatchEvent(new WheelEvent('wheel')); ${chatLog}.scrollTop = 0; ${chatLog}.dispatchEvent(new Event('scroll')); true`);
  await waitFor(`(${chatLog}?.textContent || '').includes('START_REQUEST') && Boolean(${chatLog}.querySelector('.wb-chat-divider')) && Boolean(${chatLog}.querySelector('[data-chat-older-state=start]'))`, 'back to the first conversation, a divider and the start mark');
  assert.ok(await evaluate(`${chatLog}.scrollTop`) > 40, 'rows added above keep the reader where they were');
  assert.deepEqual(fixture.olderCalls, ['page-1', 'page-2'], 'each page is asked once');
  console.log('PASS chat pane: reading back loads earlier rows at the top, keeps the place and the rows across refreshes, to the first conversation');

  // Model, reasoning and speed in the composer's row, as on the start screen (chat-controls.js).
  const control = name => `document.querySelector(${q(`${pane} [data-chat-control=${name}]`)})`, settingMenu = `document.querySelector(${q(`${pane} .wb-chat-menu`)})`;
  const controls = () => evaluate(`Object.fromEntries([...document.querySelectorAll(${q(`${pane} [data-chat-control]`)})].filter(node => !node.hidden).map(node => [node.dataset.chatControl, node.textContent]))`);
  const press = name => evaluate(`${control(name)}.click()`);
  const menuKey = value => evaluate(`${settingMenu}.dispatchEvent(new KeyboardEvent('keydown', { key: ${lit(value)}, bubbles: true, cancelable: true }))`);
  const menuRows = () => evaluate(`${settingMenu}.matches(':popover-open') ? [...${settingMenu}.querySelectorAll('[data-chat-row], p')].map(row => [row.dataset.chatRow ?? 'note', row.innerText.replace(/\\s*\\n\\s*/g, ' | '), row.getAttribute('aria-checked')]) : null`);
  const choose = async (name, value) => { await press(name); await evaluate(`${settingMenu}.querySelector('[data-chat-row=${lit(value)}]').click()`); };
  const reading = (name, text) => waitFor(`${control(name)}.textContent === ${lit(text)} && ${control(name)}.getAttribute('aria-disabled') === 'false'`, `${name}: ${text}`);
  const failure = `document.querySelector(${q(`${pane} .wb-chat-setting-error`)})`;
  const locale = await evaluate('WhiteboxI18n.getLocale()');
  await evaluate(`WhiteboxI18n.setLocale('ko'); true`);
  fixture.model = 'gpt-fixture';
  await reading('model', 'gpt-fixture'); await reading('effort', '추론 보통');
  assert.deepEqual(await controls(), { model: 'gpt-fixture', effort: '추론 보통', speed: '속도' }, 'Codex: model, reasoning and a speed menu, no code mode');
  assert.equal(await evaluate(`Boolean(document.querySelector(${q(`${pane} .wb-chat-hint`)}))`), false);
  assert.match(await evaluate(`document.querySelector(${q(`${pane} [data-chat-attach]`)}).title`), /끌어 놓거나|Drop or paste/u, 'the drop hint is the attach button\'s tooltip');
  await press('effort');
  assert.deepEqual((await menuRows()).map(row => [row[0], row[2]]), [['low', 'false'], ['medium', 'true'], ['high', 'false'], ['ultra', 'false'], ['persistent', 'false']], 'every level by its own name, the default too');
  // The model has a menu of its own; nothing is sent to the terminal for it to open.
  await menuKey('Escape'); await press('model');
  assert.deepEqual(await menuRows(), [['gpt-fixture', 'gpt-fixture', 'true'], ['gpt-other', 'gpt-other', 'false'], ['note', '이 대화에만 적용돼요. 바꾸면 새 모델이 지금까지의 대화를 다시 읽어요.', null]]);
  await menuKey('Escape'); await choose('model', 'gpt-other'); await reading('model', 'gpt-other');
  await choose('model', 'gpt-fixture'); await reading('model', 'gpt-fixture');
  assert.deepEqual(fixture.settingCalls.splice(0), [['model', 'gpt-other'], ['model', 'gpt-fixture']]);
  assert(!manager.get(id, true).replay.includes('/model'), 'and no command shows up as a message');
  await press('speed');
  assert.deepEqual(await menuRows(), [['', '표준', 'true'], ['priority', 'Fast | 2배 빠름 · 사용량이 더 들어요', 'false'], ['note', '새로 여는 Codex 대화에도 적용돼요.', null]]);
  await menuKey('Escape');
  const quiet = fixture.settingReads;
  await new Promise(resolve => setTimeout(resolve, 2500));
  assert.equal(fixture.settingReads, quiet, 'nothing is read again while nothing happens');
  await choose('effort', 'medium');
  assert.deepEqual(fixture.settingCalls, [], 'the value it has already sends nothing');
  // While main changes it: the new value with a waiting mark, and a message waits its turn.
  let release = fixture.holdSetting();
  await choose('effort', 'high');
  await waitFor(`${control('effort')}.classList.contains('is-waiting')`, 'the change is on its way');
  assert.deepEqual([await controls(), await evaluate(`[...document.querySelectorAll(${q(`${pane} .wb-chat-bar [data-chat-control]:not([hidden])`)})].map(node => node.getAttribute('aria-disabled'))`)],
    [{ model: 'gpt-fixture', effort: '추론 높음', speed: '속도' }, ['true', 'true', 'true']], 'the pick shows at once');
  await type('CHAT_AFTER_SETTING');
  await waitFor(`document.querySelector(${q(`${pane} .is-pending .wb-chat-status`)})?.textContent.includes('설정을 바꾸고 나서 보낼게요')`, 'the message says what it waits for');
  assert(!manager.get(id, true).replay.includes('CHAT_AFTER_SETTING'), 'and is not typed yet');
  await press('speed'); assert.equal(await menuRows(), null, 'no other change meanwhile');
  // What main types for the change is not the person's draft: switching views carries nothing.
  await evaluate(`${input}.value = 'KEPT_IN_CHAT'; true`);
  await manager.write(id, '/effort');
  await waitFor(`WhiteboxTerminal.readInputBox(${lit(id)}, 'codex').draft === '/effort'`, 'main is typing');
  for (const chat of [false, true]) {
    await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
    await waitFor(`document.querySelector(${q(pane)}).classList.contains('is-chat') === ${chat}`, 'the view switches');
  }
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(await evaluate(`${input}.value`), 'KEPT_IN_CHAT');
  await evaluate(`${input}.value = ''; true`);
  await manager.write(id, '\x7f'.repeat(7));
  await waitFor(`WhiteboxTerminal.readInputBox(${lit(id)}, 'codex').draft === ''`, 'main is done typing');
  release();
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('SUMMARY_REPLY CHAT_AFTER_SETTING')`, 'the message goes out after the change');
  await reading('effort', '추론 높음');
  // A refusal: the reason above the box, the real value on the button; the next change clears it.
  fixture.failSetting({ code: 'DRAFT', error: 'x' });
  await choose('effort', 'ultra');
  await waitFor(`!${failure}.hidden && ${failure}.textContent.includes('쓰던 글이 있어서')`, 'the reason is shown');
  await reading('effort', '추론 높음');
  // A message written during a change that failed, or got no clear answer, waits for the person.
  const pending = () => evaluate(`[...document.querySelectorAll(${q(`${pane} .is-pending`)})].map(row => [row.dataset.state, row.querySelector('.wb-chat-bubble').innerText, row.querySelector('.wb-chat-status').innerText])`);
  const sentOut = text => manager.get(id, true).replay.includes(text);
  const button = name => evaluate(`document.querySelector(${q(`${pane} .is-pending [data-chat-${name}]`)}).click()`);
  const during = async (value, text, answer) => {
    release = fixture.holdSetting(); if (answer) fixture.failSetting(answer);
    await choose('effort', value); await type(text);
    await waitFor(`document.querySelectorAll(${q(`${pane} .is-pending`)}).length > 0`, 'the message waits'); release();
  };
  const isHeld = () => waitFor(`document.querySelector(${q(`${pane} .is-pending[data-state=held]`)})?.innerText.includes('설정을 바꾸지 못해서 아직 보내지 않았어요')`, 'the message is held');
  await during('ultra', 'CHAT_HELD_CANCEL', { code: 'REFUSED', error: 'x (usage credits required)' }); await isHeld();
  assert.match(await evaluate(`${failure}.textContent`), /^AI가 바꾸지 않았어요\. \(usage credits required\)$/u, 'with what the AI said');
  await new Promise(resolve => setTimeout(resolve, 2500));
  assert.equal(sentOut('CHAT_HELD_CANCEL'), false, 'it never goes out by itself');
  await button('discard');
  assert.deepEqual([await pending(), await evaluate(`${input}.value`)], [[], 'CHAT_HELD_CANCEL'], 'cancel puts the text back in the box');
  await evaluate(`${input}.value = ''; true`);
  await during('ultra', 'CHAT_HELD_ANYWAY', { throws: true }); await isHeld();
  assert.equal(sentOut('CHAT_HELD_ANYWAY'), false, 'an unclear answer holds it too');
  await button('send-anyway');
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('SUMMARY_REPLY CHAT_HELD_ANYWAY')`, 'sent when the person says so');
  await reading('effort', '추론 높음');
  // Another change does not let it go; the one it waited for does.
  await during('ultra', 'CHAT_HELD_THEN_DONE', { code: 'NOT_CONFIRMED', error: 'x' }); await isHeld();
  await choose('effort', 'low'); await reading('effort', '추론 낮음');
  await new Promise(resolve => setTimeout(resolve, 1000));
  assert.deepEqual([(await pending()).map(row => row[0]), sentOut('CHAT_HELD_THEN_DONE')], [['held'], false]);
  await choose('effort', 'ultra');
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('SUMMARY_REPLY CHAT_HELD_THEN_DONE')`, 'it goes out once that change is made');
  await reading('effort', 'Ultra');
  assert.equal(await evaluate(`${failure}.hidden`), true, 'a change that works clears the line');
  await choose('speed', 'priority'); await reading('speed', 'Fast');
  assert.deepEqual([await evaluate(`${control('effort')}.classList.contains('is-costly')`), await evaluate(`${control('speed')}.classList.contains('is-costly')`)], [true, true], 'what costs more is in the accent');
  // While the AI works they are readable but cannot be pressed.
  await type('CHAT_HOLD_SETTING');
  await waitFor(`${control('effort')}.title.includes('작업이 끝나면')`, 'the tooltip says why', 8000);
  await press('effort'); assert.equal(await menuRows(), null, 'a press opens nothing while the AI works');
  await waitFor(`!${failure}.hidden && ${failure}.classList.contains('is-hint') && ${failure}.textContent.includes('작업이 끝나면')`, 'but says why');
  // Changed in the terminal meanwhile: read when the turn is over.
  fixture.setSettings(id, { effort: 'low' });
  await waitFor(`WhiteboxTerminal.readTerminal(${lit(id)}).includes('SUMMARY_REPLY CHAT_HOLD_SETTING')`, 'the turn ends');
  await reading('effort', '추론 낮음');
  assert.equal(await evaluate(`${failure}.hidden`), true, 'until it can be changed again');
  assert.deepEqual(fixture.settingCalls.splice(0), [['effort', 'high'], ['effort', 'ultra'], ['effort', 'ultra'], ['effort', 'ultra'], ['effort', 'ultra'], ['effort', 'low'], ['effort', 'ultra'], ['speed', 'priority']]);
  // The status row off the screen for a moment: what was shown stays, and it is read again soon.
  fixture.unreadable(true);
  let before = fixture.settingReads; fixture.model = 'gpt-other';
  await reading('model', 'gpt-other');
  for (let attempt = 0; fixture.settingReads < before + 2 && attempt < 50; attempt++) await new Promise(resolve => setTimeout(resolve, 100));
  assert(fixture.settingReads >= before + 2, 'read again by itself');
  assert.deepEqual(await controls(), { model: 'gpt-other', effort: '추론 낮음', speed: 'Fast' }, 'not taken for the standard speed');
  fixture.unreadable(false); fixture.setSettings(id, { effort: '', speed: '' });
  await reading('speed', '속도'); await reading('effort', '추론 보통');
  // Claude's Fast costs money and stays on for new chats: it is asked first, and off is one press.
  fixture.setSettings(id, { effort: 'medium', ultracode: false, speed: '' });
  fixture.setProvider(id, 'claude'); fixture.model = 'Sonnet 5.6';
  await waitFor(`!${control('fast')}.hidden && ${control('speed')}.hidden`, 'Claude has a Fast button instead of the menu');
  await reading('effort', '추론 보통');
  await press('fast');
  assert.deepEqual(await menuRows(), [['fast', 'Fast 켜기 | Opus 5.5로 바뀌고, 요금제와 별도로 추가 요금이 들어요. | 새로 여는 Claude 대화에도 켜진 채로 시작해요.', null]]);
  await menuKey('Escape');
  assert.deepEqual([await menuRows(), fixture.settingCalls.length], [null, 0], 'opening the question and closing it sends nothing');
  // Nothing is chosen at first, so pressing twice in any way never turns it on.
  const realKey = (keyCode, char) => { for (const type of ['keyDown', ...(char ? ['char'] : []), 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: type === 'char' ? char : keyCode }); };
  const settled = () => new Promise(resolve => setTimeout(resolve, 200));
  for (const [name, code, char] of [['Enter', 'Return', '\r'], ['Space', 'Space', ' ']]) {
    win.webContents.focus(); await evaluate(`${control('fast')}.focus()`);
    realKey(code, char); await settled(); assert(await menuRows(), `${name} opens the question`);
    assert.equal(await evaluate(`${settingMenu}.querySelector('.is-active')`), null, 'no row is active');
    realKey(code, char); await settled(); assert.equal(fixture.settingCalls.length, 0, `${name} twice turns nothing on`);
    await menuKey('Escape');
  }
  const at = await evaluate(`(() => { const box = ${control('fast')}.getBoundingClientRect(); return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }; })()`);
  for (const clickCount of [1, 2]) for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...at, button: 'left', clickCount });
  await settled(); assert.equal(fixture.settingCalls.length, 0, 'a double click turns nothing on');
  await menuKey('Escape');
  await press('fast'); await evaluate(`${settingMenu}.querySelector('[data-chat-row]').dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))`); await menuKey('Enter');
  assert.equal(fixture.settingCalls.length, 0, 'nor does pointing at the row and Enter');
  // Read before it goes on: with reduced motion (Windows CI) the knob moves at once.
  const knob = () => evaluate(`getComputedStyle(${control('fast')}.querySelector('.wb-chat-switch'), '::before').transform`), offKnob = await knob();
  await menuKey('ArrowDown'); await menuKey('Enter');
  await waitFor(`${control('fast')}.classList.contains('is-costly') && ${control('fast')}.getAttribute('aria-disabled') === 'false'`, 'Fast is on');
  await settled(); assert.notEqual(await knob(), offKnob, 'its switch stands on the other side'); assert.equal(await evaluate(`${control('fast')}.getAttribute('aria-pressed')`), 'true');
  assert.equal(await evaluate(`document.activeElement === ${control('fast')}`), true, 'picked by keyboard, the focus stays on the button');
  await press('fast'); await waitFor(`!${control('fast')}.classList.contains('is-costly') && ${control('fast')}.getAttribute('aria-disabled') === 'false'`, 'off');
  await choose('fast', 'fast'); await waitFor(`${control('fast')}.classList.contains('is-costly') && ${control('fast')}.getAttribute('aria-disabled') === 'false'`, 'on by a click on the row');
  await press('fast');
  await waitFor(`!${control('fast')}.classList.contains('is-costly') && ${control('fast')}.getAttribute('aria-disabled') === 'false'`, 'off again at one press');
  // Earlier models are on a page of their own; the one in use is on the first one too.
  const modelPage = () => menuRows().then(rows => rows.filter(row => row[0] !== 'note').map(row => row[0]));
  const modelBefore = await evaluate(`${control('model')}.textContent`);
  await press('model'); assert.deepEqual(await modelPage(), ['opus', 'sonnet', 'earlier']);
  await menuKey('End'); await menuKey('Enter'); assert.deepEqual(await modelPage(), ['back', 'claude-opus-5-5', 'claude-opus-4-6']);
  await menuKey('ArrowLeft'); assert.deepEqual(await modelPage(), ['opus', 'sonnet', 'earlier']);
  await menuKey('ArrowRight'); await menuKey('ArrowDown'); await menuKey('Enter'); await reading('model', 'Opus 4.6');
  await press('model'); assert.deepEqual(await modelPage(), ['opus', 'sonnet', 'claude-opus-4-6', 'earlier']); await menuKey('Escape');
  const known = { 'Opus 5.6': 'opus', 'Sonnet 5.6': 'sonnet' }[modelBefore]; await choose('model', known || 'opus'); await reading('model', known ? modelBefore : 'Opus 5.6');
  fixture.settingCalls.splice(0, Infinity, ...fixture.settingCalls.filter(([name]) => name !== 'model'));
  // Ultracode is a switch under the levels: the level stays, and so does it when the level changes.
  await press('effort');
  assert.deepEqual((await menuRows()).at(-1), ['ultracode', 'Ultracode | 여러 에이전트로 나눠서 끝까지 처리해요 | 사용량이 많이 들어요', 'false']); await menuKey('Escape');
  await choose('effort', 'ultracode'); await reading('effort', '추론 보통 · Ultracode');
  await choose('effort', 'high'); await reading('effort', '추론 높음 · Ultracode');
  await press('effort'); assert.deepEqual((await menuRows()).filter(row => row[2] === 'true').map(row => row[0]), ['high', 'ultracode'], 'both are marked'); await menuKey('Escape');
  assert.deepEqual(fixture.settingCalls.splice(0), [['speed', 'fast'], ['speed', ''], ['speed', 'fast'], ['speed', ''], ['ultracode', 'on'], ['effort', 'high']]);
  // In a narrow pane nothing leaves the box and no value is cut.
  for (const width of [1200, 420, 300, 220, 170]) {
    await evaluate(`${paneNode}.style.maxWidth = '${width}px'; true`);
    assert.deepEqual(await evaluate(`(() => { const box = document.querySelector(${q(`${pane} form`)}).getBoundingClientRect();
      return [...document.querySelectorAll(${q(`${pane} .wb-chat-bar > *`)})].filter(node => node.getClientRects().length).filter(node => { const at = node.getBoundingClientRect(); return at.right > box.right || at.left < box.left || at.bottom > box.bottom; }).map(node => node.className); })()`), [], `the row fits a ${width}px pane`);
  }
  await evaluate(`${paneNode}.style.maxWidth = ''; true`);
  fixture.setProvider(id, 'codex');
  await evaluate(`WhiteboxI18n.setLocale(${lit(locale)}); true`);
  // The window of its own runs the same chat, so its page loads the same parts.
  const page = name => fs.readFileSync(path.join(__dirname, '../../renderer', name), 'utf8');
  for (const part of ['provider-logos.js', 'chat-render.js', 'chat-image-viewer.js', 'chat-composer.js', 'chat-controls.js', 'chat-policy.js', 'terminal-chat.js', 'styles-terminal-chat.css']) for (const name of ['index.html', 'detached.html']) assert(page(name).includes(`"${part}"`), `${name} loads ${part}`);
  console.log('PASS chat pane: reasoning and speed are shown, changed only as main confirms, refused with a reason, and Claude\'s Fast is asked first');

  // On glass the conversation passes below the pane's bar; a card that floats over the chat does not.
  const layers = await evaluate(`(() => { const was = [WhiteboxLook.getLook(), WhiteboxLook.getColors()], bar = document.querySelector(${q(`${pane} > header`)}), chat = document.querySelector(${q(`${pane} > .wb-chat`)});
    const at = bar.getBoundingClientRect(), x = at.left + at.width / 2, y = at.top + at.height / 2, top = () => { const hit = document.elementFromPoint(x, y); return hit?.closest('.wb-chat-policy-card') ? 'card' : bar.contains(hit) ? 'bar' : hit?.className || 'nothing'; };
    const card = document.createElement('div'), drop = chat.querySelector('.wb-chat-drop'), out = {}; card.className = 'wb-chat-policy-card'; card.style.cssText = 'left:' + (x - 60) + 'px;top:' + (at.top - 20) + 'px;width:120px;height:' + (at.height + 60) + 'px';
    try { for (const look of ['classic', 'glass']) { WhiteboxLook.setLook(look); const alone = top(); chat.append(card); out[look] = [alone, top()]; card.remove(); }
      const hidden = drop.hidden; drop.hidden = false; out.drop = drop.getBoundingClientRect().top >= bar.getBoundingClientRect().bottom; drop.hidden = hidden;
    } finally { card.remove(); WhiteboxLook.setLook(was[0]); WhiteboxLook.setColors(was[1]); } return out; })()`);
  assert.deepEqual(layers, { classic: ['bar', 'card'], glass: ['bar', 'card'], drop: true }, 'a floating card lies over the bar of its pane in both looks');
  console.log('PASS chat pane: a card that floats over the conversation covers the pane bar, in the classic look and on glass');

  await evaluate(`document.querySelector(${q(`${pane} [data-chat-terminal]`)}).click()`);
  await waitFor(`!document.querySelector(${q(pane)}).classList.contains('is-chat') && document.querySelector(${q(`${pane} .wb-chat`)}).hidden`, 'the pane button returns it to the terminal');
  assert(fixture.conversationReads > 0);
  console.log('PASS chat pane: switch and pane toggle, transcript bubbles with Markdown and folded tools, guarded delivery to the real PTY (mid-turn, stop and send), / command list, messenger bubbles, terminal questions, unchanged PTY size, reload persistence');
  // Under npm stdout is a pipe (asynchronous); let the line reach it before the caller exits the app.
  await new Promise(resolve => process.stdout.write('', resolve));
}

module.exports = { createFixture, run };
