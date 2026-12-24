'use strict';
// Motion of the chat pane (docs/MOTION.md, CHAT rows) in the real workspace page:
// the real terminal-chat.js, chat-render.js, motion.js and styles over a
// conversation this check controls. A list of what plays is read right after each
// change, so "nothing" means nothing was started, not that it was over already.
const assert = require('node:assert/strict');

module.exports = async function chatMotionChecks({ evaluate, win }) {
  const { debugger: cdp } = win.webContents, attached = cdp.isAttached();
  if (!attached) cdp.attach('1.3');
  const media = value => cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  const run = body => evaluate(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms)), frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const now = () => new Date().toISOString(), old = '2020-01-01T00:00:00.000Z';
    const say = (id, text, role = 'assistant', extra = {}) => ({ id, role, text, title: role === 'tool' ? 'Bash' : '', timestamp: now(), ...extra });
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:0;top:0;width:700px;height:600px;z-index:99';
    host.innerHTML = '<div class="wb-pane" style="position:relative;width:700px;height:600px"><header style="height:40px"><button data-chat-terminal="cm"></button></header><div class="wb-terminal-mount"></div></div>';
    document.querySelector('#terminalWorkspace').append(host);
    const paneNode = host.firstElementChild, panes = new Map([['cm', { node: paneNode }]]);
    const state = { result: { available: true, revision: 'r0', messages: [], older: null, liveFrom: '' }, activity: { state: 'idle' }, screen: '', send: { ok: true, job: { state: 'running' } }, questions: [], detail: null, rev: 0, older: null };
    const session = { status: 'running', creationId: 'c1', pid: 1 };
    const api = { terminalConversation: async () => ({ ...state.result }), terminalConversationOlder: async () => state.older, terminalConversationDetail: () => state.detail(), hookQuestions: async () => state.questions,
      terminalCollaboration: async () => state.send, slashCommands: async () => [{ name: 'compact', insert: '/compact', description: 'c', source: 'builtin' }, { name: 'context', insert: '/context', description: 'x', source: 'builtin' }], terminalWrite: async () => {}, answerHookQuestion: async () => {} };
    const ticks = [], timer = window.setInterval; let chat;
    window.setInterval = callback => { ticks.push(callback); return 0; };
    try {
      chat = window.WhiteboxTerminalChat({ root: host, api, t: value => value, esc: value => String(value ?? '').replace(/[&<>"']/gu, c => '&#' + c.charCodeAt(0) + ';'), session: () => session,
        member: () => ({ creationId: 'c1', pid: 1, providerPid: 2, provider: 'claude', activity: { sessionId: 's1', ...state.activity } }), panes: () => panes, visibleIds: () => ['cm'], activeId: () => 'cm', groupId: () => 'g',
        readTerminal: () => state.screen, readInputBox: () => ({ found: true, draft: '', atEnd: true }), focusTerminal() {}, save() {}, report() {} });
    } finally { window.setInterval = timer; }
    const $ = selector => host.querySelector(selector), log = () => $('.wb-chat-log');
    // What this change started: "<class>: <first words>", with ~ when it also travels.
    const plays = () => (host.querySelector('.wb-chat')?.getAnimations({ subtree: true }) || []).filter(item => !(item instanceof CSSTransition) && !(item instanceof CSSAnimation) && item.playState === 'running')
      .map(item => { const node = item.effect.target; return (item.effect.getKeyframes().some(frame => frame.translate) ? '~' : '') + (node.className.baseVal ?? node.className).split(' ').filter(name => !['wb-chat-msg', 'is-ai', 'motion-pop'].includes(name)).join('.').replace(/wb-chat-?/gu, '') + (node.matches('.wb-chat, .wb-chat-badge-chevron, .wb-chat-stop') ? '' : ': ' + node.textContent.trim().slice(0, 14)); }).sort();
    // Until everything has ended by itself: a busy computer shows the first frame late, so the length says nothing about the end.
    const rest = async () => {
      const left = () => host.getAnimations({ subtree: true }).filter(item => item.playState === 'running' && item.effect.getTiming().iterations !== Infinity);
      await frame();
      for (const end = performance.now() + 10000; performance.now() < end; await wait(16)) if (!left().length) return;
      throw new Error('Never came to rest: ' + JSON.stringify({ visible: document.visibilityState, clock: document.timeline.currentTime, now: performance.now(), left: left().map(item => ({ on: item.effect.target.className, pending: item.pending, start: item.startTime, at: item.currentTime })) }));
    };
    const poll = async messages => { if (messages) Object.assign(state.result, { messages, liveFrom: messages[0]?.id || '', revision: 'r' + ++state.rev }); ticks[0](); await wait(0); await wait(0); return plays(); };
    const press = () => $('[data-chat-terminal]').click(), settle = rest;
    const open = async messages => { Object.assign(state.result, { messages, liveFrom: messages[0]?.id || '', revision: 'r' + ++state.rev }); press(); await wait(0); const first = plays(); await frame(); await poll(); await settle(); return first; };
    const past = count => Array.from({ length: count }, (_, i) => say('p' + i, 'PAST ' + i + '\\n\\nline', i % 4 ? 'assistant' : 'user', { timestamp: old }));
    const bottom = () => Math.round(log().scrollHeight - log().clientHeight - log().scrollTop);
    const type = text => { const input = $('textarea'); input.value = text; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); };
    const toggle = key => [...host.querySelectorAll('[data-chat-toggle]')].find(item => item.dataset.chatToggle === key);
    try { ${body} } finally { chat.forget('cm'); host.remove(); }
  })()`);
  try {
    await media('no-preference');
    // An old conversation: the chat comes over the terminal, its messages are just there. So are older ones loaded above.
    const opened = await run(`const seen = []; seen.push(await open(past(40)), log().textContent.includes('PAST 39'), bottom()); seen.push(await poll(), await poll(past(40)));
      state.result.older = 'page'; await poll(past(40)); state.older = { messages: [say('e1', 'EARLY', 'assistant', { timestamp: old })], older: null };
      const at = bottom(); $('[data-chat-older]').click(); await wait(0); await wait(0); seen.push(log().textContent.includes('EARLY'), plays(), bottom() === at);
      seen.push(host.querySelector('.wb-chat-column').outerHTML.includes('style=')); return seen;`);
    assert.deepEqual(opened, [[''], true, 0, [], [], true, [], true, false]);
    // One new message plays once; its text growing, a redraw, a refresh and the end of the turn do not start it again.
    const streamed = await run(`const rows = [...past(9), say('u', 'ASK', 'user')], seen = []; await open(rows); state.result.working = true;
      seen.push(await poll([...rows, say('a', 'ANSW')]));
      const first = $('.wb-chat-turn:last-of-type .wb-chat-ai'); for (const item of first.getAnimations()) item.currentTime = 70; const mid = Number(getComputedStyle(first).opacity); await poll([...rows, say('a', 'ANSWER grows')]);
      const next = $('.wb-chat-turn:last-of-type .wb-chat-ai'); const on = Number(getComputedStyle(next).opacity); seen.push(first !== next, mid > .2 && on >= mid - .05 && on < 1); await settle();
      seen.push(await poll([...rows, say('a', 'ANSWER grows more')]), await poll([...rows, say('a', 'ANSWER grows more'), say('b', 'SECOND')])); await settle();
      state.result.working = false; seen.push(await poll([...rows, say('a', 'ANSWER grows more'), say('b', 'SECOND')]), bottom()); return seen;`);
    assert.deepEqual(streamed, [['ai: ClaudeANSW', 'stop', 'working: 작업 중'], true, true, [], ['is-answer: SECOND'], [], 0]);
    // The reader's place: at the end, and higher up, nothing shifts while a row fades in.
    const scroll = await run(`const rows = past(40), seen = []; await open(rows);
      const trace = async () => { const places = new Set(), end = performance.now() + 260; while (performance.now() < end) { places.add(log().scrollTop + '/' + log().scrollHeight); await frame(); } return places.size; };
      rows.push(say('n1', 'NEW ONE')); seen.push(await poll(rows), bottom(), await trace(), bottom());
      log().dispatchEvent(new WheelEvent('wheel')); log().scrollTop -= 500; log().dispatchEvent(new Event('scroll')); await frame(); const away = bottom();
      rows.push(say('n2', 'NEW TWO')); seen.push(await poll(rows), bottom() === away, await trace(), bottom() === away); return seen;`);
    assert.deepEqual(scroll, [['is-answer: NEW ONE'], 0, 1, 0, ['is-answer: NEW TWO'], true, 1, true]);
    // A sent message arrives once: sending, sent, held by the AI and logged are the same message. The same words sent again are a new one.
    const sent = await run(`const rows = past(9), seen = []; await open(rows); type('HELLO'); seen.push(plays(), $('textarea').value); await wait(0); await wait(0); seen.push($('.is-pending').dataset.state, plays()); await settle();
      seen.push(await poll()); state.result.working = true; state.result.waiting = [{ text: 'HELLO', timestamp: now() }]; await poll(rows); await settle();
      state.result.waiting = []; rows.push(say('h', 'HELLO', 'user')); seen.push(await poll(rows), Boolean($('.is-pending')));
      type('HELLO'); seen.push(plays()); await settle(); state.result.waiting = [{ text: 'FROM PHONE', timestamp: now() }]; seen.push(await poll(rows)); await settle();
      state.result.waiting = []; rows.push(say('ph', 'FROM PHONE', 'user')); seen.push(await poll(rows)); return seen;`);
    assert.deepEqual(sent, [['is-user.is-pending: HELLO보내는 중…'], '', 'sent', ['is-user.is-pending: HELLO보냈어요'], [], [], false, ['is-user.is-pending: HELLO보내는 중…'], ['is-user.is-pending: FROM PHONE작업 중'], []]);
    // The working and background lines come once, whatever is written in them, and their marks keep their beat.
    const work = await run(`const rows = past(9), seen = []; await open(rows); state.activity = { state: 'working', turn: { since: Date.now() - 5000 }, progress: { kind: 'read' }, background: { items: [{ label: 'dev', state: 'running', kind: 'command' }] } };
      const beat = () => [...log().querySelectorAll('i')].flatMap(item => item.getAnimations()).filter(item => item instanceof CSSAnimation).map(item => item.startTime);
      chat.render(); seen.push(plays()); await settle(); seen.push(beat()); state.activity.progress = { kind: 'test' }; chat.render(); seen.push(plays(), beat());
      rows.push(say('t', 'ls', 'tool')); await poll(rows); await settle(); state.activity = { state: 'idle' }; chat.render(); seen.push(plays(), Boolean($('.wb-chat-working')), $('.wb-chat-stop').hidden); return seen;`);
    assert.deepEqual(work, [['background: 백그라운드에서 1개 돌고 ', 'stop', 'working: 파일 읽는 중·5초'], [0, 0], [], [0, 0], [], false, true]);
    // Tool rows: a merge is not an arrival; opening and closing plays for the person's press only; a result that comes later fades in.
    const tools = await run(`const rows = [...past(9), say('u', 'ASK', 'user'), say('n', 'NOTE'), say('t1', 'one', 'tool', { more: true })], seen = []; await open(rows);
      let answer; state.detail = () => new Promise(resolve => { answer = () => resolve({ available: true, kind: 'tool', input: 'one', output: 'RESULT' }); });
      rows.push(say('t2', 'two', 'tool')); seen.push(await poll(rows)); toggle('group:t1').click(); seen.push(plays()); await settle();
      rows.push(say('t3', 'three', 'tool')); seen.push(await poll(rows)); await settle();
      const row = () => toggle('tool:t1'), top = row().getBoundingClientRect().top; row().click(); seen.push(plays(), Math.abs(row().getBoundingClientRect().top - top) < 1); await settle();
      answer(); await wait(0); await wait(0); seen.push(plays(), $('.is-output').textContent); await settle();
      rows.push(say('z', 'LAST')); seen.push(await poll(rows)); await settle(); row().click(); seen.push(plays()); return seen;`);
    assert.deepEqual(tools, [[], ['badge-chevron', 'rail: BashoneBashtwo'], ['work: Bashthree'], ['badge-chevron', 'detail-status: 전체 내용을 불러오는 중…', 'tool-detail: one'], true, ['detail-label: 결과', 'tool-detail.is-output: RESULT'], 'RESULT', ['is-answer: LAST'], ['badge-chevron']]);
    // The question card: once per question, gone at once; picking an answer is only a pick.
    const asks = await run(`await open(past(9)); const seen = [], q = (key, text) => ({ provider: 'claude', sessionId: 's1', key, questions: [{ question: text, multiSelect: true, options: [{ label: 'A' }, { label: 'B' }] }] });
      const ask = async list => { state.questions = list; ticks[0](); await wait(0); await wait(0); return plays(); };
      seen.push(await ask([q('k1', 'FIRST?')])); await settle(); $('[data-chat-hook]').click(); seen.push(plays(), $('[data-chat-hook]').getAttribute('aria-pressed'));
      seen.push(await ask([q('k2', 'SECOND?')])); await settle(); seen.push(await ask([]), $('.wb-chat-notice').hidden, getComputedStyle($('.wb-chat-notice')).display); return seen;`);
    assert.deepEqual(asks, [['~notice: AI가 묻고 있어요터미널로'], [], 'true', ['q-foot: 답 보내기', 'q-head: AI가 묻고 있어요터미널로', 'q: SECOND?AB'], [], true, 'none']);
    // The "/" list, the files and the drop mark.
    const composer = await run(`await open(past(9)); const seen = [], input = $('textarea'), box = $('.wb-chat-slash'), slide = () => box.getAnimations().length;
      const write = async text => { input.focus(); input.value = text; input.setSelectionRange(text.length, text.length); input.dispatchEvent(new Event('input', { bubbles: true })); await wait(0); await wait(0); };
      await write('/c'); await frame(); seen.push(box.hidden, slide() > 0); await settle(); await write('/co'); await frame(); seen.push(slide(), box.querySelectorAll('button').length); const tall = box.offsetHeight;
      await write('hi'); await frame(); seen.push(box.hidden, box.offsetHeight === tall, getComputedStyle(box).pointerEvents, input.value); await rest(); seen.push(getComputedStyle(box).display);
      const drop = (name, type = 'text/plain') => { const data = new DataTransfer(); data.items.add(new File(['x'], name, { type })); $('.wb-chat').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })); return plays(); };
      seen.push(drop('a.txt')); await settle(); seen.push(drop('b.txt')); await settle(); $('[data-chat-unattach]').click(); seen.push(host.querySelectorAll('.wb-chat-file').length, plays()); return seen;`);
    assert.deepEqual(composer, [false, true, 0, 2, true, true, 'none', 'hi', 'none', ['file: TXTa.txt1 KB×'], ['file: TXTb.txt1 KB×'], 1, ['~file: TXTb.txt1 KB×']]);
    // Shown again (terminal and back, or a pane laid out again): what came meanwhile is not news; the next message is.
    const again = await run(`const rows = past(9), seen = []; await open(rows); press(); seen.push($('.wb-chat').hidden, getComputedStyle($('.wb-chat')).display);
      rows.push(say('m1', 'MEANWHILE')); seen.push(await open(rows)); rows.push(say('m2', 'NOW')); seen.push(await poll(rows)); await settle();
      const other = document.createElement('div'); host.append(other); other.append(paneNode); chat.render(); seen.push(plays()); rows.push(say('m3', 'PARKED')); seen.push(await poll(rows)); rows.push(say('m4', 'AFTER')); seen.push(await poll(rows));
      for (let index = 0; index < 7; index++) { press(); await wait(20); } await settle(); seen.push($('.wb-chat').hidden, plays()); return seen;`);
    assert.deepEqual(again, [true, 'none', [''], ['is-answer: NOW'], [], [], ['is-answer: AFTER'], true, []]);
    // An empty conversation: its first message arrives, an old one resumed in it does not. The words that stand in for a log come once.
    const empty = await run(`const seen = []; await open([]); seen.push($('.wb-chat-empty').textContent.length > 0, await poll(past(12)));
      seen.push(await poll([])); await settle(); seen.push(await poll([]), (await poll([say('f', 'FIRST', 'user')])).map(item => item.slice(0, 14))); return seen;`);
    assert.deepEqual(empty, [true, [], ['empty: 아직 대화가 없어요. 아래'], [], ['is-user: FIRST']]);
    // Reduced motion: the same steps, nothing moves.
    await media('reduce');
    const reduced = await run(`const rows = [...past(9), say('u', 'ASK', 'user'), say('t', 'one', 'tool')], seen = []; seen.push(...await open(rows)); rows.push(say('a', 'NEW')); seen.push(...await poll(rows)); type('HI'); seen.push(...plays(), bottom());
      toggle('tool:t').click(); seen.push(...plays()); state.activity = { state: 'working' }; chat.render(); seen.push(...plays(), getComputedStyle($('.wb-chat-working i')).animationName, getComputedStyle($('.wb-chat')).opacity); return seen;`);
    assert.deepEqual(reduced, [0, 'none', '1']);
  } finally {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
    if (!attached) cdp.detach();
  }
  console.log('PASS chat motion: an old conversation, older rows, redraws and a sent message never replay; one new row fades in once without moving the reader; reduced motion shows final states');
};
