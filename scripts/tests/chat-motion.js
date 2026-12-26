'use strict';
// Motion of the chat pane (docs/MOTION.md, CHAT rows) in the real workspace page:
// the real terminal-chat.js, chat-render.js, motion.js and styles over a
// conversation this check controls. A list of what plays is read right after each
// change, so "nothing" means nothing was started, not that it was over already.
//
// No check here may depend on how long a frame takes (try MOTION_SLOW_FRAME=250):
// `done` lets the program finish a step without a frame or a timer passing, so what
// began is read in the same step; a middle moment is set, not waited for; `rest` is
// the end.
const assert = require('node:assert/strict');

module.exports = async function chatMotionChecks({ evaluate, win }) {
  const { debugger: cdp } = win.webContents, attached = cdp.isAttached();
  if (!attached) cdp.attach('1.3');
  const media = value => cdp.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  const run = body => evaluate(`(async () => {${require('./motion-slow-frame')}
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms)), frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    // Everything this page's program does by itself after a change: its answers here are all at hand, so no time passes.
    const done = async () => { for (let i = 0; i < 200; i++) await null; };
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
    // What this change started: "<class>: <first words>", with ~ when it also travels. "glide" is the
    // conversation moving up or down as a whole, "+" and "-" a row making or giving back room.
    const plays = () => [...new Set((host.querySelector('.wb-chat')?.getAnimations({ subtree: true }) || []).filter(item => !(item instanceof CSSTransition) && !(item instanceof CSSAnimation) && item.playState === 'running')
      .map(item => { const node = item.effect.target, first = item.effect.getKeyframes()[0], away = parseFloat(String(first.translate || '').split(' ')[1]) || 0;
        const name = (node.className.baseVal ?? node.className).split(' ').filter(part => !['wb-chat-msg', 'is-ai', 'motion-pop'].includes(part)).join('.').replace(/wb-chat-?/gu, '') + (node.matches('.wb-chat, .wb-chat-badge-chevron, .wb-chat-stop, .wb-chat-footer') ? '' : ': ' + node.textContent.trim().slice(0, 14));
        return first.opacity === undefined && first.translate ? 'glide' : first.marginBottom ? (first.clipPath ? '+' : '-') : (first.translate ? '~' : '') + name; }))].sort();
    // Until everything has ended by itself: a busy computer shows the first frame late, so the length says nothing about the end.
    const left = () => host.getAnimations({ subtree: true }).filter(item => item.playState === 'running' && item.effect.getTiming().iterations !== Infinity);
    const rest = async () => {
      await frame();
      for (const end = performance.now() + 10000; performance.now() < end; await wait(16)) if (!left().length && !pictures()) return;
      throw new Error('Never came to rest: ' + JSON.stringify({ visible: document.visibilityState, clock: document.timeline.currentTime, now: performance.now(), left: left().map(item => ({ on: item.effect.target.className, pending: item.pending, start: item.startTime, at: item.currentTime })) }));
    };
    // On to the next step where the end is not what is looked at: everything is put at its end, which costs a frame and not a motion.
    const settle = async () => { for (const item of [...left(), ...[...document.querySelectorAll(PICTURE)].flatMap(node => [...node.getAnimations(), ...node.shadowRoot.getAnimations()])]) item.finish(); await new Promise(resolve => requestAnimationFrame(resolve)); };
    // Pictures of what has just gone (WhiteboxMotion.leave): over the page, never in it.
    const PICTURE = 'body > [aria-hidden=true][popover]', pictures = () => document.querySelectorAll(PICTURE).length;
    const poll = async messages => { if (messages) Object.assign(state.result, { messages, liveFrom: messages[0]?.id || '', revision: 'r' + ++state.rev }); ticks[0](); await done(); return plays(); };
    const press = () => $('[data-chat-terminal]').click();
    const open = async messages => { Object.assign(state.result, { messages, liveFrom: messages[0]?.id || '', revision: 'r' + ++state.rev }); press(); await done(); const first = plays(); await frame(); await poll(); await settle(); return first; };
    const past = count => Array.from({ length: count }, (_, i) => say('p' + i, 'PAST ' + i + '\\n\\nline', i % 4 ? 'assistant' : 'user', { timestamp: old }));
    // The height fields are integers, while scrollTop is fractional.
    const bottom = () => {
      const pixels = Math.round(log().scrollHeight - log().clientHeight - log().scrollTop);
      return Math.abs(pixels) <= 1 ? 0 : pixels;
    };
    const type = text => { const input = $('textarea'); input.value = text; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); };
    const toggle = key => [...host.querySelectorAll('[data-chat-toggle]')].find(item => item.dataset.chatToggle === key);
    try { ${body} } finally { chat.forget('cm'); host.remove(); }
  })()`);
  try {
    await media('no-preference');
    // An old conversation: the chat comes over the terminal, its messages are just there. So are older ones loaded above.
    const opened = await run(`const seen = []; seen.push(await open(past(40)), log().textContent.includes('PAST 39'), bottom()); seen.push(await poll(), await poll(past(40)));
      state.result.older = 'page'; await poll(past(40)); state.older = { messages: [say('e1', 'EARLY MESSAGE', 'assistant', { timestamp: old })], older: null };
      const at = bottom(); $('[data-chat-older]').click(); await done(); seen.push(log().textContent.includes('EARLY'), plays(), bottom() === at);
      seen.push(host.querySelector('.wb-chat-column').outerHTML.includes('style=')); return seen;`);
    assert.deepEqual(opened, [['', 'column: 대화 시작PAST 0lin'], true, 0, [], [], true, ['more: 대화 시작', 'turn: ClaudeEARLY ME'], true, false]);
    // One new message plays once; its text growing, a redraw, a refresh and the end of the turn do not start it again.
    const streamed = await run(`const rows = [...past(9), say('u', 'ASK', 'user')], seen = []; await open(rows); state.result.working = true;
      seen.push(await poll([...rows, say('a', 'ANSW')]));
      const first = $('.wb-chat-turn:last-of-type .wb-chat-ai'); for (const item of first.getAnimations()) item.currentTime = 70; const mid = Number(getComputedStyle(first).opacity); await poll([...rows, say('a', 'ANSWER grows')]);
      const next = $('.wb-chat-turn:last-of-type .wb-chat-ai'); const on = Number(getComputedStyle(next).opacity); seen.push(first !== next, mid > .2 && on >= mid - .05 && on < 1); await settle();
      seen.push(await poll([...rows, say('a', 'ANSWER grows more')]), await poll([...rows, say('a', 'ANSWER grows more'), say('b', 'SECOND')])); await settle();
      state.result.working = false; seen.push(await poll([...rows, say('a', 'ANSWER grows more'), say('b', 'SECOND')]), bottom()); return seen;`);
    assert.deepEqual(streamed, [['ai: ClaudeANSW', 'glide', 'stop', 'working: 작업 중'], true, true, [], ['glide', 'is-answer: SECOND'], ['footer'], 0]);
    // The reader's place: at the end, and higher up, nothing shifts while a row fades in.
    const scroll = await run(`const rows = past(40), seen = []; await open(rows);
      const trace = async () => { const places = new Set(), end = performance.now() + 260; while (performance.now() < end) { places.add(log().scrollTop + '/' + log().scrollHeight); await frame(); } return places.size; };
      rows.push(say('n1', 'NEW ONE')); seen.push(await poll(rows), bottom(), await trace(), bottom());
      log().dispatchEvent(new WheelEvent('wheel')); log().scrollTop -= 500; log().dispatchEvent(new Event('scroll')); await frame(); const row = () => Math.round(host.querySelectorAll('.wb-chat-turn')[6].getBoundingClientRect().top), away = row();
      rows.push(say('n2', 'NEW TWO')); seen.push(await poll(rows), row() === away, await trace(), row() === away); return seen;`);
    assert.deepEqual(scroll, [['glide', 'is-answer: NEW ONE'], 0, 1, 0, ['~is-answer: NEW TWO'], true, 1, true]);
    // A reader higher up: the row at the top of the screen stays where it is, whatever comes or changes around it.
    const reader = await run(`const seen = [], tall = 'line\\n\\n'.repeat(14), away = () => { log().dispatchEvent(new WheelEvent('wheel')); log().dispatchEvent(new Event('scroll')); };
      const base = Array.from({ length: 14 }, (_, i) => [say('u' + i, 'ASK ' + i, 'user', { timestamp: old }), say('n' + i, 'NOTE ' + i, 'assistant', { timestamp: old }), say('t' + i, 'tool ' + i, 'tool', { timestamp: old }), say('a' + i, 'ANSWER ' + i + '\\n\\n' + 'text\\n\\n'.repeat(4), 'assistant', { timestamp: old })]).flat();
      const find = text => [...host.querySelectorAll('.wb-chat-msg, .wb-chat-work')].findLast(item => item.textContent.trim().startsWith(text)), y = text => find(text).getBoundingClientRect().top - log().getBoundingClientRect().top;
      const go = async (text, top) => { log().dispatchEvent(new WheelEvent('wheel')); log().scrollTop += y(text) - top; away(); await frame(); await settle(); return y(text); };
      const check = async (name, text, was, change) => { await change(); await frame(); const now = y(text); await rest(); seen.push([name, Math.abs(now - was) < 1 && Math.abs(y(text) - was) < 1 || [was, now, y(text)]]); };
      let rows = [...base]; await open(rows); state.result.older = 'page'; await poll(rows);
      await check('below', 'ANSWER 7', await go('ANSWER 7', 10), () => poll(rows = [...rows, say('b1', tall)]));
      await check('below, many', 'ANSWER 7', y('ANSWER 7'), async () => { for (let i = 0; i < 25; i++) await poll(rows = [...rows, say('m' + i, 'MANY ' + i)]); });
      state.older = { messages: [say('e1', 'EARLY ' + tall, 'assistant', { timestamp: old })], older: null };
      await check('older above', 'ANSWER 7', y('ANSWER 7'), async () => { $('[data-chat-older]').click(); await done(); });
      await check('older above and one below in one redraw', 'ANSWER 7', y('ANSWER 7'), () => { rows = [say('e0', 'EARLIER ' + tall, 'assistant', { timestamp: old }), say('e1', 'EARLY ' + tall, 'assistant', { timestamp: old }), ...rows, say('b9', tall)]; return poll(rows); });
      seen.push(['both are there', log().textContent.includes('EARLIER') && Boolean(rows.at(-1).id === 'b9')]);
      const grow = (id, text) => { rows = rows.map(row => row.id === id ? { ...row, text } : row); return poll(rows); };
      await check('a row above grows, one comes below', 'ANSWER 7', y('ANSWER 7'), () => { rows = [...rows, say('b2', tall)]; return grow('a3', 'ANSWER 3 ' + tall); });
      await check('a row above shrinks', 'ANSWER 7', y('ANSWER 7'), () => grow('a3', 'ANSWER 3'));
      await check('the row itself grows', 'ANSWER 7', await go('ANSWER 7', -30), () => grow('a7', 'ANSWER 7 ' + tall));
      await check('the row itself shrinks', 'ANSWER 7', y('ANSWER 7'), () => grow('a7', 'ANSWER 7 less\\n\\ntext\\n\\ntext'));
      await go('NOTE 6', -5); await check('the row is gone', 'ANSWER 6', y('ANSWER 6'), () => poll(rows = rows.filter(row => row.id !== 'n6')));
      await go('Bash' + 'tool 9', 2); await check('the row joins a group', 'ANSWER 9', y('ANSWER 9'), () => poll(rows = rows.map(row => row.id === 'n9' ? say('n9', 'more', 'tool', { timestamp: old }) : row)));
      state.detail = async () => ({ available: true, kind: 'tool', input: 'one', output: tall });
      await go('ANSWER 5', 40); await check('a tool row above is opened', 'ANSWER 5', y('ANSWER 5'), async () => { chat.render(); await poll(rows); });
      await go('Bash' + 'tool 5', 60); toggle('tool:t5').click(); await done(); await rest(); await go('ANSWER 5', 30);
      await check('under an opened row', 'ANSWER 5', y('ANSWER 5'), () => poll(rows = [...rows, say('b3', tall)]));
      const pane = $('.wb-pane'); await go('ANSWER 7', 12);
      await check('another width', 'ANSWER 7', y('ANSWER 7'), async () => { pane.style.width = '420px'; await frame(); });
      await check('and back', 'ANSWER 7', y('ANSWER 7'), async () => { pane.style.width = '700px'; await frame(); });
      await check('another height', 'ANSWER 7', y('ANSWER 7'), async () => { pane.style.height = '420px'; await frame(); pane.style.height = '600px'; await frame(); });
      await check('laid out again', 'ANSWER 7', y('ANSWER 7'), async () => { const other = document.createElement('div'); host.append(other); other.append(pane); chat.render(); await frame(); await poll(rows = [...rows, say('b4', tall)]); });
      press(); await rest(); press(); await frame(); await rest(); seen.push(['terminal and back: the latest', bottom() === 0]);
      await poll(rows = [...rows, say('b5', tall)]); seen.push(['at the latest it follows', bottom() === 0]); return seen;`);
    assert.deepEqual(reader.filter(([, right]) => right !== true), []);
    assert.equal(reader.length, 19);
    // A sent message arrives once: sending, sent, held by the AI and logged are the same message. The same words sent again are a new one.
    const sent = await run(`const rows = past(9), seen = []; await open(rows); type('HELLO'); seen.push(plays(), $('textarea').value); await done(); seen.push($('.is-pending').dataset.state, plays()); await settle();
      seen.push(await poll()); state.result.working = true; state.result.waiting = [{ text: 'HELLO', timestamp: now() }]; await poll(rows); await settle();
      state.result.waiting = []; rows.push(say('h', 'HELLO', 'user')); seen.push(await poll(rows), Boolean($('.is-pending')));
      type('HELLO'); seen.push(plays()); await settle(); state.result.waiting = [{ text: 'FROM PHONE', timestamp: now() }]; seen.push(await poll(rows)); await settle();
      state.result.waiting = []; rows.push(say('ph', 'FROM PHONE', 'user')); seen.push(await poll(rows)); return seen;`);
    assert.deepEqual(sent, [['glide', 'is-user.is-pending: HELLO보내는 중…'], '', 'sent', ['glide', 'is-user.is-pending: HELLO보냈어요'], [], ['bubble: HELLO'], false, ['bubble: HELLO', 'glide', 'is-user.is-pending: HELLO보내는 중…'], ['~is-user.is-pending: FROM PHONE작업 중'], ['bubble: FROM PHONE']]);
    // The working and background lines come once, whatever is written in them, and their marks keep their beat.
    const work = await run(`const rows = past(9), seen = []; await open(rows); state.activity = { state: 'working', turn: { since: Date.now() - 5000 }, progress: { kind: 'read' }, background: { items: [{ label: 'dev', state: 'running', kind: 'command' }] } };
      const beat = () => [...log().querySelectorAll('i')].flatMap(item => item.getAnimations()).filter(item => item instanceof CSSAnimation).map(item => item.startTime);
      chat.render(); seen.push(plays()); await settle(); seen.push(beat()); state.activity.progress = { kind: 'test' }; chat.render(); seen.push(plays(), beat());
      rows.push(say('t', 'ls', 'tool')); await poll(rows); await settle(); state.activity = { state: 'idle', background: state.activity.background }; chat.render(); seen.push(plays(), pictures(), Boolean($('.wb-chat-working')), $('.wb-chat-stop').hidden); return seen;`);
    assert.deepEqual(work, [['background: 백그라운드에서 1개 돌고 ', 'glide', 'stop', 'working: 파일 읽는 중·5초'], [0, 0], ['~working-doing: 테스트 실행 중'], [0, 0], [], 2, false, true]);
    // Tool rows: a merge is not an arrival; opening and closing plays for the person's press only; a result that comes later fades in.
    const tools = await run(`const rows = [...past(9), say('u', 'ASK', 'user'), say('n', 'NOTE'), say('t1', 'one', 'tool', { more: true })], seen = []; await open(rows);
      let answer; state.detail = () => new Promise(resolve => { answer = () => resolve({ available: true, kind: 'tool', input: 'one', output: 'RESULT' }); });
      rows.push(say('t2', 'two', 'tool')); seen.push(await poll(rows)); toggle('group:t1').click(); seen.push(plays()); await settle();
      rows.push(say('t3', 'three', 'tool')); seen.push(await poll(rows)); await settle();
      const row = () => toggle('tool:t1'), top = row().getBoundingClientRect().top; row().click(); seen.push(plays(), Math.abs(row().getBoundingClientRect().top - top) < 1); await settle();
      answer(); await done(); seen.push(plays(), $('.is-output').textContent); await settle();
      rows.push(say('z', 'LAST')); seen.push(await poll(rows)); await settle(); row().click(); seen.push(plays(), pictures(), host.querySelectorAll('.is-output').length);
      // Closed where there can be no picture (it is out of sight): its room is given back at once, no empty stretch.
      await settle(); row().click(); await done(); await rest(); log().dispatchEvent(new WheelEvent('wheel')); log().style.maxHeight = '0px'; row().click(); seen.push(plays().filter(item => item === '-'), pictures()); return seen;`);
    assert.deepEqual(tools, [[], ['+', 'badge-chevron', 'work: Bashone', 'work: Bashtwo'], ['~badge-label: 명령 3개 실행', '~work: Bashthree'], ['+', 'badge-chevron', 'detail-status: 전체 내용을 불러오는 중…', 'tool-detail: one'], true, ['+', 'detail-label: 결과', 'tool-detail.is-output: RESULT'], 'RESULT', ['~is-answer: LAST'], ['-', 'badge-chevron'], 1, 0, [], 0]);
    // A row that opens or closes stays where it was pressed, what is under it moves with the room it takes, and
    // the motion ends exactly at the finished layout; opened and closed in the middle it goes on from there.
    const rooms = await run(`state.detail = async () => ({ available: true, kind: 'tool', input: 'one', output: 'RESULT' });
      const rows = [...past(9), say('u', 'ASK', 'user'), say('t1', 'one', 'tool', { more: true }), say('z', 'LAST'), ...past(12).map((row, i) => ({ ...row, id: 'q' + i }))], seen = []; await open(rows);
      const row = () => toggle('tool:t1'), under = () => [...host.querySelectorAll('.wb-chat-msg.is-ai')].find(item => item.textContent === 'LAST'), y = node => node.getBoundingClientRect().top;
      log().dispatchEvent(new WheelEvent('wheel')); log().scrollTop += y(row()) - y(log()) - 100; log().dispatchEvent(new Event('scroll')); await frame();
      // Held at that moment while a frame passes (the log puts itself right in one), then it goes on from there.
      const at = async ms => { await done(); const held = host.querySelector('.wb-chat').getAnimations({ subtree: true }).filter(item => item.playState === 'running' && item.effect.getTiming().iterations === 1); for (const item of held) { item.pause(); item.currentTime = ms; } await frame(); const seen = [Math.round(y(row()) * 10) / 10, y(under())]; for (const item of held) { item.play(); item.currentTime = ms; } return seen; };
      const closed = [Math.round(y(row()) * 10) / 10, y(under())];
      row().click(); const early = await at(1), mid = await at(60), late = await at(175); await rest(); const end = [Math.round(y(row()) * 10) / 10, y(under())];
      seen.push([early, mid, late, end].every(item => item[0] === closed[0]), early[1] - closed[1] < 12, closed[1] < mid[1] && mid[1] < late[1], Math.abs(end[1] - late[1]) < 2);
      row().click(); const back = await at(1), half = await at(60); row().click(); const turned = await at(1); seen.push(Math.abs(back[1] - end[1]) < 12, half[1] < end[1] && half[1] > closed[1], Math.abs(turned[1] - half[1]) < 12); await rest(); seen.push(Math.abs(y(under()) - end[1]) < .5);
      row().click(); await rest(); seen.push(Math.abs(y(under()) - closed[1]) < .5, Math.abs(y(row()) - closed[0]) < .5); return seen;`);
    assert.deepEqual(rooms, Array(10).fill(true));
    // The conversation glides from where it was, also when the next message comes in the middle; the wheel ends it at once.
    const glides = await run(`const rows = past(40), seen = []; await open(rows); const y = () => host.querySelectorAll('.wb-chat-turn')[8].getBoundingClientRect().top;
      const move = () => host.querySelector('.wb-chat').getAnimations({ subtree: true }).filter(item => item.playState === 'running' && String(item.effect.getKeyframes()[0].translate || '').startsWith('0px')), put = ms => { for (const item of move()) item.currentTime = ms; };
      const start = y(); rows.push(say('n1', 'ONE')); await poll(rows); put(0); seen.push(Math.abs(y() - start) < 1); put(50); const mid = y(); rows.push(say('n2', 'TWO')); await poll(rows); put(0); seen.push(mid < start, Math.abs(y() - mid) < 6);
      log().dispatchEvent(new WheelEvent('wheel')); seen.push(move().length, bottom());
      // The lag is read in the step that adds a message, so slow frames can only make it smaller, never miss it.
      // Quickly one after another it never lags further behind than one glide, and ends at the latest message.
      await wait(450); let most = 0; for (let i = 0; i < 12; i++) { const at = log().scrollTop; rows.push(say('q' + i, 'QUICK ' + i)); await poll(rows); for (const item of move()) most = Math.max(most, Math.abs(parseFloat(getComputedStyle(item.effect.target).translate.split(' ')[1]) || 0)); await wait(0); }
      seen.push(most > 0 && most <= 160, bottom()); await rest(); seen.push(move().length, bottom());
      // The waits of 450 ms only outlast the 400 ms a hand still counts after it let go: longer is fine.
      // Not while the person holds the log or has text in it selected; the selection stays.
      const more = async id => { rows.push(say(id, 'MORE ' + id)); await poll(rows); const count = move().length; await settle(); return count; };
      log().dispatchEvent(new PointerEvent('pointerdown')); await wait(450); seen.push(await more('h1')); window.dispatchEvent(new PointerEvent('pointerup')); await wait(450); seen.push(await more('h2') > 0);
      // However the press ends: the window left, a drag taken over or dropped elsewhere, or no end seen at all.
      for (const end of [new Event('blur'), new PointerEvent('pointercancel'), new DragEvent('dragend'), new PointerEvent('pointermove', { buttons: 0 })]) { log().dispatchEvent(new PointerEvent('pointerdown')); await wait(450); window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1 })); const held = await more('e' + rows.length); window.dispatchEvent(end); await wait(450); seen.push(held === 0 && await more('e' + rows.length) > 0); }
      const text = host.querySelectorAll('.wb-chat-text')[20]; getSelection().selectAllChildren(text); const chosen = String(getSelection()); seen.push(await more('h3'), chosen.length > 0 && String(getSelection()) === chosen); getSelection().removeAllRanges(); return seen;`);
    assert.deepEqual(glides, [true, true, true, 0, 0, true, 0, 0, 0, 0, true, true, true, true, true, 0, true]);
    // The question card: once per question, gone at once; picking an answer is only a pick.
    const asks = await run(`await open(past(9)); const seen = [], q = (key, text) => ({ provider: 'claude', sessionId: 's1', key, questions: [{ question: text, multiSelect: true, options: [{ label: 'A' }, { label: 'B' }] }] });
      const ask = async list => { state.questions = list; ticks[0](); await done(); return plays(); };
      seen.push(await ask([q('k1', 'FIRST?')])); await settle(); const pick = $('[data-chat-hook]'); pick.click(); seen.push(plays(), $('[data-chat-hook]').getAttribute('aria-pressed'), pick === $('[data-chat-hook]'), $('[data-chat-hook-send]').disabled);
      // The same words asked again are another question: nothing of the first is kept, no pick, no focus, no element.
      const words = [q('k2', 'SECOND?')]; $('[data-chat-hook]').focus(); const first = $('[data-chat-hook]');
      seen.push(await ask(words)); await settle(); const mine = $('[data-chat-hook]'); mine.click(); $('[data-chat-hook]').focus(); await ask([q('k3', 'SECOND?')]);
      const next = $('[data-chat-hook]'); seen.push(first.isConnected, mine.isConnected, next.dataset.chatHook, next.getAttribute('aria-pressed'), document.activeElement === next, $('[data-chat-hook-send]').disabled);
      mine.click(); seen.push($('[data-chat-hook]').getAttribute('aria-pressed')); await settle(); await rest(); seen.push(await ask([]), pictures() > 0, $('.wb-chat-notice').hidden, getComputedStyle($('.wb-chat-notice')).display); return seen;`);
    assert.deepEqual(asks, [['glide', '~notice: AI가 묻고 있어요터미널로'], [], 'true', true, false, ['q-foot: 답 보내기', 'q-head: AI가 묻고 있어요터미널로', 'q: SECOND?AB'], false, false, 'k3', 'false', false, true, 'false', ['glide'], true, true, 'none']);
    // The "/" list, the files and the drop mark.
    const composer = await run(`await open(past(9)); const seen = [], input = $('textarea'), box = $('.wb-chat-slash'), slide = () => box.getAnimations().length;
      const write = async text => { input.focus(); input.value = text; input.setSelectionRange(text.length, text.length); input.dispatchEvent(new Event('input', { bubbles: true })); await done(); };
      await write('/c'); seen.push(box.hidden, slide() > 0); await settle(); await write('/co'); seen.push(slide(), box.querySelectorAll('button').length); const tall = box.offsetHeight;
      await write('hi'); seen.push(box.hidden, box.offsetHeight === tall, getComputedStyle(box).pointerEvents, input.value); await rest(); seen.push(getComputedStyle(box).display);
      await write('/c'); const second = box.querySelectorAll('button')[1]; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); seen.push(second === box.querySelectorAll('button')[1] && second.getAttribute('aria-selected'));
      const mark = () => box.getAnimations({ subtree: true }).filter(item => item.id === 'travel').length, arrow = key => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      seen.push(mark()); /* back where the eye still sees it: nothing to travel */ for (let i = 0; i < 9; i++) arrow('ArrowDown'); seen.push(mark(), box.querySelector('[aria-selected=true]').dataset.slash); await rest(); await write('/com'); seen.push(mark()); await write('hi'); await rest();
      const drop = (name, type = 'text/plain') => { const data = new DataTransfer(); data.items.add(new File(['x'], name, { type })); $('.wb-chat').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })); return plays(); };
      seen.push(drop('a.txt')); await settle(); seen.push(drop('b.txt')); await settle(); await rest(); $('[data-chat-unattach]').click(); seen.push(host.querySelectorAll('.wb-chat-file').length, plays(), pictures()); return seen;`);
    assert.deepEqual(composer, [false, true, 0, 2, true, true, 'none', 'hi', 'none', 'true', 1, 0, '0', 0, ['file: TXTa.txt1 KB×'], ['file: TXTb.txt1 KB×'], 1, ['glide'], 1]);
    // Shown again (terminal and back, or a pane laid out again): what came meanwhile is not news; the next message is.
    const again = await run(`const rows = past(9), seen = []; await open(rows); press(); seen.push($('.wb-chat').hidden, getComputedStyle($('.wb-chat')).pointerEvents); await rest(); seen.push(getComputedStyle($('.wb-chat')).display);
      rows.push(say('m1', 'MEANWHILE')); seen.push(await open(rows)); rows.push(say('m2', 'NOW')); seen.push(await poll(rows)); await settle();
      const other = document.createElement('div'); host.append(other); other.append(paneNode); chat.render(); seen.push(plays()); rows.push(say('m3', 'PARKED')); seen.push(await poll(rows)); rows.push(say('m4', 'AFTER')); seen.push(await poll(rows));
      for (let index = 0; index < 7; index++) { press(); await wait(20); } await settle(); seen.push($('.wb-chat').hidden, plays()); return seen;`);
    assert.deepEqual(again, [true, 'none', 'none', [''], ['glide', 'is-answer: NOW'], [], [], ['glide', 'is-answer: AFTER'], true, []]);
    // An empty conversation: its first message arrives, an old one resumed in it does not. The words that stand in for a log come once.
    const empty = await run(`const seen = []; await open([]); seen.push($('.wb-chat-empty').textContent.length > 0, await poll(past(12)));
      seen.push(await poll([])); await settle(); seen.push(await poll([]), (await poll([say('f', 'FIRST', 'user')])).map(item => item.slice(0, 14))); return seen;`);
    assert.deepEqual(empty, [true, [], ['empty: 아직 대화가 없어요. 아래'], [], ['~is-user: FIRS']]);
    // Light and dark spread over a chat that goes on: a message arrives and is typed meanwhile, and the colours are right after it.
    const theme = await run(`const rows = past(40), seen = [], root = document.documentElement, first = WhiteboxTheme.getTheme(), other = first === 'light' ? 'dark' : 'light'; await open(rows); const ink = () => getComputedStyle($('.wb-chat')).backgroundColor, was = ink();
      WhiteboxTheme.setTheme(other); for (const end = performance.now() + 10000; root.dataset.theme !== other && performance.now() < end;) await wait(5); rows.push(say('th', 'DURING')); seen.push(await poll(rows), bottom()); type('WHILE'); seen.push($('.is-pending') !== null, $('textarea').value);
      for (const end = performance.now() + 10000; root.dataset.motionSpread !== undefined && performance.now() < end;) await wait(10); await rest(); seen.push(root.dataset.theme === other, ink() !== was, bottom());
      WhiteboxTheme.setTheme(first); for (const end = performance.now() + 10000; (root.dataset.theme !== first || root.dataset.motionSpread !== undefined) && performance.now() < end;) await wait(10); seen.push(ink() === was, bottom()); return seen;`);
    assert.deepEqual(theme, [['glide', 'is-answer: DURING'], 0, true, '', true, true, 0, true, 0]);
    // Reduced motion: the same steps, nothing moves.
    await media('reduce');
    const reduced = await run(`const rows = [...past(9), say('u', 'ASK', 'user'), say('t', 'one', 'tool')], seen = []; seen.push(...await open(rows)); rows.push(say('a', 'NEW')); seen.push(...await poll(rows)); type('HI'); seen.push(...plays(), bottom());
      toggle('tool:t').click(); seen.push(...plays()); toggle('tool:t').click(); seen.push(...plays(), pictures()); state.activity = { state: 'working' }; chat.render(); seen.push(...plays(), getComputedStyle($('.wb-chat-working i')).animationName, getComputedStyle($('.wb-chat')).opacity); return seen;`);
    assert.deepEqual(reduced, [0, 0, 'none', '1']);
  } finally {
    await cdp.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => {});
    if (!attached) cdp.detach();
  }
  console.log('PASS chat motion: an old conversation, older rows, redraws and a sent message never replay; one new row fades in once without moving the reader; reduced motion shows final states');
};
